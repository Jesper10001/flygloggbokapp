// En hel loggbok som fil (2026-12-01): utvecklaren skannar en testanvändares pappersloggbok ("Scan a logbook to
// share", bara dev) och skickar filen; testanvändaren tar emot den och får hela loggboken i appen. Filen innehåller
// de granskade raderna precis som skanningen sparar dem (ScanRow), del för del, med sidnummer, tidsbas, nya
// flygplanstyper och bokens format. Mottagaren sparar dem med samma kod som en egen skanning (saveScanRows), så
// resultatet blir detsamma som om hen skannat själv. Bara pilotloggbok.
// Ren logik (format, kontroll, sammanfattning, rundturens siffror); testas i scripts/test-dev-share.cjs.

import type { ScanRow } from './scanImport';
import type { PageGrid } from './scanGeometry';

export const LOGBOOK_FORMAT = 'blades-logbook';

export interface SharedType { type: string; speed: number; endurance: number; crew: string; category: string; engine: string }
export interface LogbookPart {
  at: string;                                                  // när delen lades till
  rows: ScanRow[];
  pageNumbers: { left: number | null; right: number | null }[];   // per uppslag i delen (ScanRow.page)
  timeBasis: 'utc' | 'local';
  types: SharedType[];                                         // nya flygplanstyper med uppgifterna ur rapporten
  template: { rows: ScanRow[]; grid: PageGrid | null; rowsPerPage: number } | null;   // bokens format
}
export interface LogbookPackage { format: typeof LOGBOOK_FORMAT; v: 1; kind: 'pilot'; title: string; created: string; parts: LogbookPart[] }

export function newPackage(title: string, now: Date = new Date()): LogbookPackage {
  return { format: LOGBOOK_FORMAT, v: 1, kind: 'pilot', title: title.trim() || 'Logbook', created: now.toISOString(), parts: [] };
}

export const addPart = (pkg: LogbookPackage, part: LogbookPart): LogbookPackage => ({ ...pkg, parts: [...pkg.parts, part] });

const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const okRow = (r: any): r is ScanRow => isObj(r) && typeof r.key === 'string' && isObj(r.data) && Number.isFinite(Number(r.page));

/** Läser en fil som loggbok. null = inte en Blades-loggbok (eller trasig). Rader som inte går att läsa hoppas över. */
export function parseLogbookPackage(text: string): LogbookPackage | null {
  let j: any;
  try { j = JSON.parse(String(text ?? '').replace(/^﻿/, '')); } catch { return null; }
  if (!isObj(j) || j.format !== LOGBOOK_FORMAT || Number(j.v) !== 1 || j.kind !== 'pilot' || !Array.isArray(j.parts)) return null;
  const parts: LogbookPart[] = j.parts.filter(isObj).map((p: any) => ({
    at: String(p.at ?? ''),
    rows: (Array.isArray(p.rows) ? p.rows : []).filter(okRow).map((r: any) => ({ ...r, page: Number(r.page), rowIndex: Number(r.rowIndex) || 0, original: isObj(r.original) ? r.original : {}, skip: !!r.skip })),
    pageNumbers: Array.isArray(p.pageNumbers) ? p.pageNumbers.map((x: any) => ({ left: Number.isFinite(Number(x?.left)) && x?.left != null ? Number(x.left) : null, right: Number.isFinite(Number(x?.right)) && x?.right != null ? Number(x.right) : null })) : [],
    timeBasis: p.timeBasis === 'local' ? 'local' : 'utc',
    types: (Array.isArray(p.types) ? p.types : []).filter((t: any) => isObj(t) && typeof t.type === 'string' && t.type.trim())
      .map((t: any) => ({ type: String(t.type).toUpperCase(), speed: Number(t.speed) || 0, endurance: Number(t.endurance) || 0, crew: String(t.crew ?? ''), category: String(t.category ?? ''), engine: String(t.engine ?? '') })),
    template: isObj(p.template) && Array.isArray(p.template.rows) ? { rows: p.template.rows.filter(okRow), grid: isObj(p.template.grid) ? p.template.grid as PageGrid : null, rowsPerPage: Number(p.template.rowsPerPage) || 0 } : null,
  }));
  return { format: LOGBOOK_FORMAT, v: 1, kind: 'pilot', title: String(j.title ?? '').trim() || 'Logbook', created: String(j.created ?? ''), parts };
}

const num = (v: unknown) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const OFF_AIRPORT = /^ZZ/i;

export interface PackageSummary {
  flights: number;
  hours: number;
  first: string | null;
  last: string | null;
  types: { type: string; flights: number; hours: number }[];
  airports: number;
  topAirport: { code: string; visits: number } | null;
  parts: number;
  spreads: number;
}

/** Det mottagaren ser innan hen lägger till loggboken. Strukna rader räknas inte. */
export function summarize(pkg: LogbookPackage): PackageSummary {
  const rows = pkg.parts.flatMap((p) => p.rows).filter((r) => !r.skip);
  const dates = rows.map((r) => String(r.data.date ?? '')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const byType = new Map<string, { flights: number; hours: number }>();
  const visits = new Map<string, number>();
  let hours = 0;
  for (const r of rows) {
    const h = num(r.data.total_time);
    hours += h;
    const t = String(r.data.aircraft_type ?? '').toUpperCase().trim();
    if (t) { const e = byType.get(t) ?? { flights: 0, hours: 0 }; e.flights++; e.hours += h; byType.set(t, e); }
    for (const pl of [r.data.dep_place, r.data.arr_place]) {
      const c = String(pl ?? '').toUpperCase().trim();
      if (c && !OFF_AIRPORT.test(c)) visits.set(c, (visits.get(c) ?? 0) + 1);
    }
  }
  const top = [...visits.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    flights: rows.length,
    hours: Math.round(hours * 10) / 10,
    first: dates[0] ?? null,
    last: dates[dates.length - 1] ?? null,
    types: [...byType.entries()].map(([type, e]) => ({ type, flights: e.flights, hours: Math.round(e.hours * 10) / 10 })).sort((a, b) => b.hours - a.hours),
    airports: visits.size,
    topAirport: top ? { code: top[0], visits: top[1] } : null,
    parts: pkg.parts.length,
    spreads: pkg.parts.reduce((a, p) => a + p.pageNumbers.length, 0),
  };
}

/** Filnamnet (utan sökväg): "Blades logbook - Anna Berg.bladeslogbook" — filtypen som öppnar Blades (app.json). */
export const LOGBOOK_FILE_EXT = 'bladeslogbook';
export function packageFileName(title: string): string {
  const safe = String(title ?? '').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `Blades logbook${safe ? ` - ${safe}` : ''}.${LOGBOOK_FILE_EXT}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2025-01-27" → "27 Jan 2025". */
export function longDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : '';
}

/** Timmar som text: 1284.3 → "1 284", 12.5 → "12.5". */
export function hoursText(h: number): string {
  if (!(h > 0)) return '0';
  if (h >= 100) return String(Math.round(h)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return String(Math.round(h * 10) / 10);
}

/**
 * Siffrorna i rundturen för en mottagen loggbok ("Test user tour"): användarens egna flygningar, inga exempel.
 * flights = loggbokens flygningar (nyast först behövs bara för den senaste).
 */
export function tourVars(flights: { id: number; date: string; dep_place?: string | null; arr_place?: string | null; total_time?: number | string | null; night?: number | string | null; pic?: number | string | null; aircraft_type?: string | null }[]): Record<string, string> {
  const real = flights.filter((f) => /^\d{4}-\d{2}-\d{2}/.test(String(f.date ?? '')));
  const sorted = [...real].sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id - b.id);
  const latest = sorted[sorted.length - 1];
  let hours = 0, night = 0, pic = 0;
  const byType = new Map<string, number>();
  const visits = new Map<string, number>();
  for (const f of real) {
    const h = num(f.total_time);
    hours += h; night += num(f.night); pic += num(f.pic);
    const t = String(f.aircraft_type ?? '').toUpperCase().trim();
    if (t) byType.set(t, (byType.get(t) ?? 0) + h);
    for (const pl of [f.dep_place, f.arr_place]) {
      const c = String(pl ?? '').toUpperCase().trim();
      if (c && !OFF_AIRPORT.test(c)) visits.set(c, (visits.get(c) ?? 0) + 1);
    }
  }
  const topType = [...byType.entries()].sort((a, b) => b[1] - a[1])[0];
  const topAirport = [...visits.entries()].sort((a, b) => b[1] - a[1])[0];
  const route = latest ? [latest.dep_place, latest.arr_place].map((x) => String(x ?? '').toUpperCase().trim()).filter(Boolean).join(' → ') : '';
  return {
    flights: String(real.length).replace(/\B(?=(\d{3})+(?!\d))/g, ' '),
    hours: hoursText(hours),
    firstDate: longDate(sorted[0]?.date),
    lastDate: longDate(latest?.date),
    latestId: latest ? String(latest.id) : '',
    latestDate: latest ? String(latest.date).slice(0, 10) : '',
    latestDateLong: longDate(latest?.date),
    latestRoute: route || 'your latest flight',
    types: String(byType.size),
    typesWord: byType.size === 1 ? 'type' : 'types',
    topType: topType?.[0] ?? '',
    topTypeHours: topType ? hoursText(topType[1]) : '0',
    airports: String(visits.size),
    topAirport: topAirport?.[0] ?? '',
    topAirportVisits: topAirport ? String(topAirport[1]) : '0',
    night: hoursText(night),
    pic: hoursText(pic),
  };
}

/** {nyckel} i en text → rundturens värde. Okända nycklar blir tomma. */
export function fillVars(text: string, vars: Record<string, string>): string {
  return String(text ?? '').replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}
