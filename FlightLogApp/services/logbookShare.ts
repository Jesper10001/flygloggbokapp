// Loggboksfilen på telefonen (2026-12-01, services/logbookPackage.ts har formatet):
// - Utvecklaren: "Scan a logbook to share" samlar varje sparad del av skanningen i en fil (i stället för i den egna
//   loggboken), och filen delas härifrån (AirDrop, Meddelanden, Spara i Filer).
// - Mottagaren: Settings → Import → "Open a shared flight or logbook" (eller importens filval) läser filen,
//   app/logbook-receive.tsx visar loggboken och receiveLogbook sparar den med skanningens egen kod.

import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import { create } from 'zustand';
import { shareFileAsync } from './shareFile';
import { decodeSharedFlight, type DecodeResult } from './flightShare';
import { saveScanRows, matchScanRows, type ScanRow } from './scanImport';
import { saveScannedTemplate } from './logbook/bookFromScan';
import { enrichFleetInBackground } from './fleetEnrich';
import { addAircraftTypeToRegistry, updateAircraftCruiseSpeed, updateAircraftEndurance, getAllAircraftTypes } from '../db/flights';
import { addPart, newPackage, packageFileName, parseLogbookPackage, type LogbookPackage, type LogbookPart } from './logbookPackage';

const DIR = `${FileSystem.documentDirectory}dev-share/`;
const MAX_BYTES = 40 * 1024 * 1024;
export const packagePath = (id: string) => `${DIR}${id}.json`;

export async function readSharePackage(id: string): Promise<LogbookPackage | null> {
  try { return parseLogbookPackage(await FileSystem.readAsStringAsync(packagePath(id))); } catch { return null; }
}

export async function writeSharePackage(id: string, pkg: LogbookPackage): Promise<void> {
  await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
  await FileSystem.writeAsStringAsync(packagePath(id), JSON.stringify(pkg));
}

/** En sparad del av skanningen läggs till i filen. Returnerar filens flygningar efteråt. */
export async function appendSharePart(id: string, title: string, part: LogbookPart): Promise<LogbookPackage> {
  const pkg = addPart((await readSharePackage(id)) ?? newPackage(title), part);
  await writeSharePackage(id, pkg);
  return pkg;
}

export async function deleteSharePackage(id: string): Promise<void> {
  await FileSystem.deleteAsync(packagePath(id), { idempotent: true }).catch(() => {});
}

/** Delningsrutan med loggboken som fil. */
export async function shareLogbookFile(id: string): Promise<boolean> {
  const pkg = await readSharePackage(id);
  if (!pkg) return false;
  const path = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}${packageFileName(pkg.title)}`;
  await FileSystem.writeAsStringAsync(path, JSON.stringify(pkg));
  await shareFileAsync(path, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Blades logbook' });
  return true;
}

/** En fil som Blades-loggbok, eller null. */
export async function readLogbookFile(uri: string, size?: number | null): Promise<LogbookPackage | null> {
  if ((size ?? 0) > MAX_BYTES) return null;
  try {
    const text = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
    return text.length > MAX_BYTES ? null : parseLogbookPackage(text);
  } catch { return null; }
}

// Filen som ska tas emot (mottagarskärmen läser den härifrån).
export const useLogbookReceiveStore = create<{ pending: LogbookPackage | null; setPending: (p: LogbookPackage | null) => void }>((set) => ({
  pending: null,
  setPending: (p) => set({ pending: p }),
}));

export type PickedShare = { kind: 'flight'; res: DecodeResult } | { kind: 'logbook'; pkg: LogbookPackage };

/** Välj en delad fil: en flygning (.bladesflight) eller en hel loggbok. null = avbrutet. */
export async function pickSharedFile(): Promise<PickedShare | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  const pkg = await readLogbookFile(a.uri, a.size);
  if (pkg) return { kind: 'logbook', pkg };
  if ((a.size ?? 0) > 100000) return { kind: 'flight', res: { ok: false, reason: 'unreadable' } as DecodeResult };
  try {
    const text = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.UTF8 });
    return { kind: 'flight', res: decodeSharedFlight(text) };
  } catch {
    return { kind: 'flight', res: { ok: false, reason: 'unreadable' } as DecodeResult };
  }
}

export interface ReceiveSummary { saved: number; skipped: number; duplicates: number; types: number }

/**
 * Lägger till loggboken: nya flygplanstyper först (med uppgifterna ur rapporten), sedan varje del med skanningens
 * egen sparning. Flygningar som redan finns i loggboken hoppas över (samma kontroll som skanningen gör).
 * Bokens format blir mallen "Scanned logbook" (förvald när man skapar sin digitala loggbok).
 */
export async function receiveLogbook(pkg: LogbookPackage, onProgress?: (done: number, total: number) => void): Promise<ReceiveSummary> {
  const sum: ReceiveSummary = { saved: 0, skipped: 0, duplicates: 0, types: 0 };
  const known = new Set((await getAllAircraftTypes().catch(() => [])).map((t: any) => String(t.aircraft_type ?? t.type ?? '').toUpperCase()));
  const added: string[] = [];
  for (const part of pkg.parts) {
    for (const t of part.types) {
      if (known.has(t.type)) continue;
      known.add(t.type);
      await addAircraftTypeToRegistry(t.type, t.speed, t.endurance, t.crew, t.category, t.engine).catch(() => {});
      if (t.speed > 0) await updateAircraftCruiseSpeed(t.type, t.speed).catch(() => {});
      if (t.endurance > 0) await updateAircraftEndurance(t.type, t.endurance).catch(() => {});
      added.push(t.type);
    }
  }
  const total = pkg.parts.length;
  let templateSaved = false;
  for (let i = 0; i < pkg.parts.length; i++) {
    const part = pkg.parts[i];
    const match = await matchScanRows(part.rows, part.timeBasis).catch(() => null);
    const inLogbook: Record<string, number> = {};
    const rows: ScanRow[] = part.rows.map((r) => {
      const hit = match?.dups[r.key]?.logged?.id;
      if (hit && !r.skip) { inLogbook[r.key] = hit; return { ...r, skip: true }; }
      return r;
    });
    const s = await saveScanRows(rows, { unknownIcaos: new Set(), pageNumbers: part.pageNumbers, timeBasis: part.timeBasis, inLogbook });
    sum.saved += s.saved; sum.skipped += s.skipped; sum.duplicates += s.duplicates;
    if (!templateSaved && part.template?.grid && part.template.rows.length) {
      await saveScannedTemplate(part.template).then(() => { templateSaved = true; }).catch(() => {});
    }
    onProgress?.(i + 1, total);
  }
  sum.types = added.length;
  // Bilder och uppgifter för de nya typerna hämtas i bakgrunden (som efter en skanning).
  if (added.length) enrichFleetInBackground(added).catch(() => {});
  return sum;
}
