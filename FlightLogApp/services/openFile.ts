// Filer som öppnas i Blades (2026-12-01, kräver bygge 20/21): en delad flygning (.bladesflight) eller en hel
// loggbok (.bladeslogbook) som man trycker på i Meddelanden, Mail, Filer eller får via AirDrop. iOS kopierar filen
// till appens Inbox och lämnar en file://-adress (app.json: CFBundleDocumentTypes + UTExportedTypeDeclarations).
// app/+native-intent.tsx skickar adressen till app/open-file.tsx, som läser filen här och går till samma
// mottagarskärm som Settings → Import → "Open a shared flight or logbook". Innan onboardingen är klar sparas
// adressen och filen öppnas när dashboarden visas första gången.

import * as FileSystem from 'expo-file-system/legacy';
import { getSetting, setSetting } from '../db/flights';
import { parseLogbookPackage } from './logbookPackage';
import { decodeSharedFlight } from './flightShare';
import { useLogbookReceiveStore } from './logbookShare';
import { useSharedFlightStore } from '../store/sharedFlightStore';

const PENDING_KEY = 'pending_open_file';
const MAX_BYTES = 40 * 1024 * 1024;

export const isFileUrl = (u: string | null | undefined) => /^file:\/\//i.test(String(u ?? ''));

/** Vart en öppnad fil ska: en loggbok, en flygning eller ett besked om att filen inte gick att läsa. */
export function routeForText(text: string): { route: string; kind: 'logbook' | 'flight' | 'problem' } {
  const pkg = parseLogbookPackage(text);
  if (pkg) { useLogbookReceiveStore.getState().setPending(pkg); return { route: '/logbook-receive', kind: 'logbook' }; }
  const res = decodeSharedFlight(text);
  if (res.ok) { useSharedFlightStore.getState().setPending(res.payload); return { route: '/shared-flight', kind: 'flight' }; }
  return { route: `/shared-flight?problem=${res.reason}`, kind: 'problem' };
}

/** Läser filen och lägger innehållet där mottagarskärmen hittar det. Kopian i Inbox tas bort efteråt. */
export async function routeForFile(uri: string): Promise<string> {
  let text: string;
  try {
    const info: any = await FileSystem.getInfoAsync(uri);
    if (!info?.exists || (info.size ?? 0) > MAX_BYTES) return '/shared-flight?problem=unreadable';
    text = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
  } catch {
    return '/shared-flight?problem=unreadable';
  }
  const { route } = routeForText(text);
  if (/\/Inbox\//.test(uri)) FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  return route;
}

export async function savePendingOpenFile(uri: string): Promise<void> {
  await setSetting(PENDING_KEY, uri).catch(() => {});
}

/** En fil som öppnades före onboardingen (eller null). Tas bort ur listan när den hämtas. */
export async function takePendingOpenFile(): Promise<string | null> {
  const u = await getSetting(PENDING_KEY).catch(() => null);
  if (!u) return null;
  await setSetting(PENDING_KEY, '').catch(() => {});
  return u;
}

export const openFileRoute = (uri: string) => `/open-file?uri=${encodeURIComponent(uri)}`;
