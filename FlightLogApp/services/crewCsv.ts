// CSV-export för crew-loggboken (crewCsvText, shareCrewCsv) och de gamla tolkningsingångarna (parseCrewCsv,
// parseFtuWorkbook), som nu går genom tolkningsmotorn i services/crewImportEngine.ts. Själva importen (fil, AI,
// rapport) ligger i services/crewImport.ts och app/crew-import.tsx. Allt här testas av scripts/test-crew.cjs.
import * as FileSystem from 'expo-file-system/legacy';
import { shareFileAsync } from './shareFile';
import type { CrewFlight, CrewFlightInput, CrewMember } from '../db/crew';
import { applyCrewSpec, csvToSheet, localCrewSpec, parseAnyDate, parseDuration, splitCsvLine, type CrewSheet } from './crewImportEngine';

// Tolkningen sker i services/crewImportEngine.ts (samma motor som den AI-styrda importen). Här finns de gamla
// ingångarna kvar: en CSV med kända kolumnnamn och Flygtidsuppföljningens Excel, båda igenkända på enheten.
export { splitCsvLine };

/** "1:25", "1.4", "1,4", "85 min" → decimaltimmar. */
export function parseHours(v: string): number {
  return parseDuration(v);
}

/** 2026-11-26, 26/11/2026, 26.11.2026, 2026/11/26, 26-11-26 → ISO. Tomt om det inte går. */
export function parseDate(v: string): string {
  return parseAnyDate(v);
}

export type CrewCsvResult = { rows: CrewFlightInput[]; skipped: number; columns: { header: string; field: string }[] };

/** En CSV med kända kolumnnamn (engelska eller svenska, Blades egen export). Okända kolumner hamnar i remarks. */
export function parseCrewCsv(text: string): CrewCsvResult {
  const sheet = csvToSheet(text);
  const spec = localCrewSpec([sheet]);
  if (!spec) return { rows: [], skipped: 0, columns: [] };
  const r = applyCrewSpec([sheet], spec);
  return { rows: r.rows, skipped: r.noDate.length + r.noTime.length, columns: r.columns.map((c) => ({ header: c.header, field: c.field === 'keep' ? 'remarks' : c.field })) };
}

const HEAD = ['Date', 'Aircraft', 'Registration', 'From', 'To', 'Total', 'Night', 'NVG', 'Training', 'Formation', 'Position', 'Role', 'Seat',
  'Marksman rounds', 'Door gunnery rounds', 'Rappels', 'Fast ropes', 'Ladder', 'FRIES', 'Landings day', 'Landings night', 'Snow day', 'Snow night', 'Pinnacle day', 'Pinnacle night', 'Hoists (operator)', 'Hoists (rescue swimmer)', 'CASEVAC patients', 'MEDEVAC patients', 'Sling load drops', 'Bambi bucket drops', 'Time of day', 'Crew', 'Remarks',
  'Instrument', 'Pass', 'Pax time', 'Troops time', 'Patrol time', 'Police time', 'Door gunnery time', 'Marksman time', 'Medical time', 'Sling load time', 'Bambi bucket time', 'Door gunnery blank', 'Marksman blank', 'Rope time'];
const PASS_OUT: Record<string, string> = { TRAINING: 'Training', EXERCISE: 'Exercise', OPERATION: 'Operation', TASKING: 'Tasking', INSTRUCTOR: 'Instructor', STUDENT: 'Student', CHECK: 'Check' };
const cell = (v: string | number) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const hm = (h: number) => { const t = Math.round((Number(h) || 0) * 60); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

export function crewCsvText(flights: CrewFlight[], parseCrewFn: (j: string) => CrewMember[]): string {
  const lines = [HEAD.join(',')];
  for (const f of [...flights].sort((a, b) => a.date.localeCompare(b.date))) {
    const crew = parseCrewFn(f.crew).map((m) => (m.seat ? `${m.name} (${m.seat})` : m.name)).join('; ');
    lines.push([f.date, f.aircraft_type, f.registration, f.dep_place ?? '', f.arr_place ?? '', hm(f.total_time), hm(f.night), hm(f.nvg), f.training ? 'Yes' : 'No',
      f.formation ? 'Yes' : 'No', f.formation_pos, f.role, f.seat, f.marksman_rounds, f.live_rounds, f.rappels, f.fast_ropes, f.ladders || 0, f.fries || 0, f.ld_day || 0, f.ld_night || 0, f.ld_snow_day || 0, f.ld_snow_night || 0, f.ld_pin_day || 0, f.ld_pin_night || 0, f.hoist_operator || 0, f.hoist_swimmer || 0, f.casevac || 0, f.medevac || 0, f.sling_loads || 0, f.bambi_drops || 0, f.day_part ? f.day_part.charAt(0) + f.day_part.slice(1).toLowerCase() : '', crew, f.remarks,
      hm(f.imc), PASS_OUT[f.pass_kind] ?? '', hm(f.t_pax), hm(f.t_troop), hm(f.t_patrol), hm(f.t_police), hm(f.t_door), hm(f.t_mks), hm(f.t_medical), hm(f.t_sling), hm(f.t_bambi),
      f.door_blank ? 'Yes' : 'No', f.mks_blank ? 'Yes' : 'No', hm(f.t_rope)]
      .map(cell).join(','));
  }
  return lines.join('\n');
}

// ── Flygtidsuppföljning (Excel, 2026-11-27) ─────────────────────────────────
// En uppdragsspecialists egen Excel-mall (services/crewImportEngine ftuSpec): en flik per period, rubrikraden innehåller
// "TOTAL HKP TID", summeringsraderna Total tid / Från <år> / Övning/Uppdrag/Pass och ett pass per rad. Det här är den
// gamla ingången med samma resultatform; importen använder motorn direkt (services/crewImport).
export type FtuSheet = CrewSheet;
export type FtuResult = {
  rows: CrewFlightInput[];
  sheets: { name: string; flights: number; hours: number; fileHours: number }[]; // fileHours = flikens periodrad
  broughtForward: number;  // "Från <år>" i den äldsta fliken: timmar före filens första pass
  broughtForwardValues: Record<string, number> | null;
  broughtForwardType: string;
  sameDay: number;         // pass som ärvde datumet från raden ovanför
  capped: number;          // tider längre än passet
  callsigns: number;       // unika callsigns i besättningskolumnerna
  uavRows: number;         // rader i en UAV-flik (drönarflygningar, importeras inte här)
};

export function parseFtuWorkbook(sheets: FtuSheet[]): FtuResult | null {
  const spec = localCrewSpec(sheets);
  if (!spec || spec.format !== 'Flygtidsuppföljning') return null;
  const r = applyCrewSpec(sheets, spec);
  if (!r.rows.length) return null;
  return {
    rows: r.rows,
    sheets: r.sheets.filter((s) => s.use === 'flights').map((s) => ({ name: s.name, flights: s.flights, hours: s.hours, fileHours: s.fileHours ?? 0 })),
    broughtForward: r.broughtForward?.hours ?? 0,
    broughtForwardValues: r.broughtForward && r.broughtForward.hours > 0 ? r.broughtForward.values : null,
    broughtForwardType: r.broughtForward?.type ?? '',
    sameDay: r.meta.filter((m) => m.inherited).length,
    capped: r.meta.reduce((n, m) => n + m.capped.length, 0),
    callsigns: new Set(r.callsigns.map((c) => c.name)).size,
    uavRows: r.droneRows,
  };
}

// ── Filer ───────────────────────────────────────────────────────────────────

export async function shareCrewCsv(text: string): Promise<void> {
  const uri = `${FileSystem.cacheDirectory}Blades-crew-logbook-${new Date().toISOString().slice(0, 10)}.csv`;
  await FileSystem.writeAsStringAsync(uri, text);
  await shareFileAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Export crew logbook' });
}
