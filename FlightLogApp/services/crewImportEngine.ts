// Tolkningsmotorn för crew-importen (2026-11-27): läser ALLA rader i en CSV eller i alla flikar i en Excel-arbetsbok
// utifrån en beskrivning av filens layout (CrewImportSpec). Beskrivningen kommer från AI:n (services/crewImport.ts,
// som bara ser ett utdrag) eller från igenkänningen på enheten (localCrewSpec: kända kolumnnamn på engelska och
// svenska och Flygtidsuppföljningens mall). Själva tolkningen sker alltid här, lokalt och utan nät.
//
// Ren logik utan databas eller React Native, så att scripts/test-crew.cjs kan köra den i Node.
//
// Layouten som stöds (allt valfritt utom datum och flygtid):
//  • rubrikraden var som helst bland de första raderna, underrubriker strax under/ovanför (t.ex. "Lessons learned")
//  • flikar med olika kolumner (kolumnerna hittas på rubriktexten i varje flik), flikar med drönarflygningar
//  • summeringsrader (Total, Från <år>, periodens summa) som hoppas över, används som kontroll eller blir backfill
//  • tom datumcell = samma datum som raden ovanför (fill_down)
//  • en kolumn per farkosttyp, per slags pass och per plats med tid i (största tiden vinner)
//  • skott per sida och vapen, lösa skott, besättning per roll med flera initialer i samma cell
//  • tider som decimaltimmar, H:MM, minuter eller Excel-klockslag (bråkdel av dygn)
import type { CrewFlightInput, CrewMember } from '../db/crew';

export type CrewSheet = { name: string; rows: unknown[][] };

// ── Fälten ────────────────────────────────────────────────────────────────────
export const TIME_FIELDS = ['night', 'nvg', 'imc', 't_pax', 't_troop', 't_patrol', 't_police', 't_door', 't_mks', 't_rope', 't_medical', 't_sling', 't_bambi'] as const;
export type TimeField = typeof TIME_FIELDS[number];
const COUNT_FIELDS = ['live_rounds', 'marksman_rounds', 'rappels', 'fast_ropes', 'ladders', 'fries', 'hoist_operator', 'hoist_swimmer', 'casevac', 'medevac',
  'sling_loads', 'bambi_drops', 'ld_day', 'ld_night', 'ld_snow_day', 'ld_snow_night', 'ld_pin_day', 'ld_pin_night', 'formation_no', 'formation_size'] as const;
type CountField = typeof COUNT_FIELDS[number];
const TEXT_FIELDS = ['aircraft_type', 'registration', 'dep_place', 'arr_place', 'route', 'remarks'] as const;
const OTHER_FIELDS = ['total_time', 'transport_any', 'start_time', 'end_time', 'role', 'seat', 'pass_kind', 'day_part', 'formation', 'formation_pos',
  'training', 'crew_names', 'door_blank', 'mks_blank'] as const;
export const CREW_FIELDS = [...TIME_FIELDS, ...COUNT_FIELDS, ...TEXT_FIELDS, ...OTHER_FIELDS] as const;
export type CrewField = typeof CREW_FIELDS[number];
const TRANSPORT: TimeField[] = ['t_pax', 't_troop', 't_patrol', 't_police'];

export const PASS_KIND_KEYS = ['TRAINING', 'EXERCISE', 'OPERATION', 'TASKING', 'INSTRUCTOR', 'STUDENT', 'CHECK'] as const;
export type PassKindKey = typeof PASS_KIND_KEYS[number];
export const SEAT_KEYS = ['LEFT', 'RIGHT', 'MIDDLE', 'RAMP'] as const;
export type SeatKey = typeof SEAT_KEYS[number];
/** Roller för övrig besättning (constants/crew CREW_ROLE_OPTS), i den ordning de sparas: andra US överst, sedan PIC och SIC. */
export const MEMBER_ROLES = ['MS', 'PIC', 'SIC', 'TECH', 'DG', 'MKS', 'HOIST', 'MED'] as const;
export type MemberRole = typeof MEMBER_ROLES[number];
/** Filägarens egen roll (constants/crew CREW_ROLES, MS = uppdragsspecialist). */
export const OWNER_ROLES = ['CC', 'DG', 'MKS', 'HOIST', 'LM', 'MS', 'OTHER'] as const;
export type TimeUnit = 'hours' | 'minutes' | 'day_fraction';
export type SheetUse = 'flights' | 'drone' | 'ignore';
export type SummaryKind = 'brought_forward' | 'period_total' | 'grand_total' | 'skip';

/** Kolumn: rubriktexten som den står, eller "#3" = kolumn 3 (0-baserat) när rubriken saknas eller är ett tal. */
export type ColRef = string;

export interface CrewImportSpec {
  format: string;                                    // "Flygtidsuppföljning", "US Army aircrew log" …
  source: 'ai' | 'local';
  sheets?: Record<string, SheetUse>;                 // saknas = flights om flikens rubrikrad hittas
  date: { col: ColRef; order?: 'DMY' | 'MDY' | 'YMD' | ''; fill_down?: boolean };
  total?: { col?: ColRef; sum_cols?: ColRef[] };     // flygtiden, eller summan av flera kolumner (t.ex. Day + Night)
  time_unit?: TimeUnit;                              // för tal i tidskolumnerna; H:MM-text tolkas alltid
  columns: Record<ColRef, CrewField>;                // en kolumn → ett fält
  aircraft_cols?: ColRef[];                          // en kolumn per farkosttyp med tid i, rubriken = typen
  kind_cols?: Record<ColRef, PassKindKey>;           // en kolumn per slags pass med tid i
  seat_cols?: Record<ColRef, SeatKey>;               // en kolumn per plats med tid i
  rounds?: { col: ColRef; weapon: 'door' | 'marksman' | 'any'; side?: 'LEFT' | 'RIGHT'; blank?: boolean }[];
  crew_cols?: { col: ColRef; role: MemberRole }[];   // namn/callsigns per roll
  crew_sep?: string;                                 // mellan flera i samma cell ("/"), '' = en per cell
  remarks_cols?: ColRef[];                           // fritext → anteckningar (" · " emellan), i ordning
  keep_cols?: ColRef[];                              // kolumner utan fält som sparas som "Rubrik: värde" i anteckningarna
  summary?: { col?: ColRef; rows: { starts_with: string; kind: SummaryKind }[] };
  owner_role?: string;                               // filägarens roll när den inte står per rad
  values?: { pass_kind?: Record<string, PassKindKey>; seat?: Record<string, SeatKey>; role?: Record<string, string> };
  warnings?: string[];
}

export type CappedTime = { field: string; from: number; to: number; used: boolean };
export interface CrewRowMeta {
  sheet: string; row: number; inherited: boolean; capped: CappedTime[]; label: string;
  formationWord?: string;   // ordet i passets namn/anteckning som gjorde passet till förbandsflygning ("rote", "3grp" …)
}
export interface CrewSheetResult {
  name: string; use: SheetUse | 'none'; flights: number; hours: number;
  fileHours: number | null;   // flikens egen summa (periodrad, eller totalen minus Från-raden)
  headerRow: number; firstDate: string; lastDate: string; droneRows: number;
}
export interface CrewImportResult {
  rows: CrewFlightInput[];
  meta: CrewRowMeta[];                               // samma index som rows
  sheets: CrewSheetResult[];
  broughtForward: { hours: number; values: Record<string, number>; type: string; sheet: string } | null;
  noDate: { sheet: string; row: number; total: number; label: string }[];   // tid men inget datum (sparas inte)
  noTime: { sheet: string; row: number; date: string; label: string }[];    // datum men ingen tid (inställda pass m.m.)
  callsigns: { name: string; role: string; flights: number }[];
  droneRows: number;
  columns: { header: string; field: string; sheets: string[] }[];           // hur kolumnerna lästes
  warnings: string[];
}

// ── Celler ────────────────────────────────────────────────────────────────────
const nh = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const cleanRef = (s: string) => nh(String(s).replace(/(…|\.\.\.)\s*$/, ''));
const isIndexRef = (r: string) => /^#\d{1,3}$/.test(r.trim());
const colLetter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : colLetter(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
// En etikett börjar med ett ord: "Total tid:" och "Totalt" men inte "Totalförsvarsövning".
const startsWord = (label: string, p: string) =>
  label.startsWith(p) && (label.length === p.length || /[^a-zåäöæøü0-9]$/i.test(p) || !/[a-zåäöæøü0-9]/i.test(label[p.length]));
const textOf = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  return String(v).replace(/\s+/g, ' ').trim();
};
export const numOf = (v: unknown): number => {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const s = String(v ?? '').replace(/[\s ]/g, '').replace(',', '.');
  if (!s) return 0;
  const x = parseFloat(s);
  return isNaN(x) ? 0 : x;
};
const intOf = (v: unknown) => { const x = Math.round(numOf(v)); return x > 0 ? x : 0; };
const yes = (v: string) => /^(1|y|yes|ja|j|x|true|sant|training|övning|ovning|utb|utbildning)$/i.test((v || '').trim());

/** Flygtid: tal (enligt unit), "1:25", "1:25:00", "1h 25m", "85 min", "PT1H25M", "1,5". Decimaltimmar. */
export function parseDuration(v: unknown, unit: TimeUnit = 'hours'): number {
  if (v == null || v === '') return 0;
  const scale = (x: number) => (unit === 'minutes' ? x / 60 : unit === 'day_fraction' ? x * 24 : x);
  if (typeof v === 'number') return isFinite(v) && v > 0 ? scale(v) : 0;
  if (v instanceof Date) return isNaN(v.getTime()) ? 0 : v.getHours() + v.getMinutes() / 60;
  const s = String(v).trim().toLowerCase();
  if (!s) return 0;
  let m = /^(\d+):(\d{1,2})(?::\d{2})?$/.exec(s);
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  m = /^(\d+(?:[.,]\d+)?)\s*h(?:ours?|rs?|r)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/.exec(s);
  if (m) return parseFloat(m[1].replace(',', '.')) + (m[2] ? Number(m[2]) / 60 : 0);
  m = /^(\d+)\s*m(?:in(?:utes?)?)?$/.exec(s);
  if (m) return Number(m[1]) / 60;
  m = /^pt(?:(\d+)h)?(?:(\d+)m)?$/.exec(s);
  if (m && (m[1] || m[2])) return Number(m[1] || 0) + Number(m[2] || 0) / 60;
  const x = parseFloat(s.replace(/\s/g, '').replace(',', '.'));
  return isNaN(x) || x <= 0 ? 0 : scale(x);
}

/** Klockslag → timmar på dygnet: 1400, "14:00", "1400", 0.5833 (Excel). NaN om det inte går. */
export function parseClock(v: unknown): number {
  if (v == null || v === '') return NaN;
  if (typeof v === 'number') {
    if (v >= 0 && v < 1) return v * 24;
    if (Number.isInteger(v) && v >= 0 && v <= 2400 && v % 100 < 60) return Math.floor(v / 100) + (v % 100) / 60;
    return NaN;
  }
  const s = String(v).trim();
  const m = /^(\d{1,2})[:.h]?(\d{2})$/.exec(s);
  if (m && Number(m[1]) <= 24 && Number(m[2]) < 60) return Number(m[1]) + Number(m[2]) / 60;
  return NaN;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, maj: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, okt: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  januari: 1, februari: 2, mars: 3, juni: 6, juli: 7, augusti: 8, oktober: 10,
};
const pad = (n: number) => String(n).padStart(2, '0');
function ymd(y: number, m: number, d: number): string {
  if (!(y >= 1950 && y <= 2100 && m >= 1 && m <= 12 && d >= 1)) return '';
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= dim ? `${y}-${pad(m)}-${pad(d)}` : '';
}
const fullYear = (y: string) => {
  if (y.length === 4) return Number(y);
  const n = Number(y), now = new Date().getFullYear() % 100;
  return n <= now + 1 ? 2000 + n : 1900 + n;
};

/** Datum i alla vanliga former → ISO. Excel-serienummer, Date, ÅÅÅÅ-MM-DD, D/M/Å och M/D/Å (order avgör när det är
 *  tvetydigt; en del över 12 avgör alltid), ÅÅMMDD, ÅÅÅÅMMDD och månadsnamn (engelska och svenska). Tomt om det inte går. */
export function parseAnyDate(v: unknown, order: 'DMY' | 'MDY' | 'YMD' | '' = ''): string {
  if (v == null || v === '') return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === 'number') {
    if (!isFinite(v)) return '';
    if (v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10);
    if (Number.isInteger(v)) return parseAnyDate(String(v), order);
    return '';
  }
  const s = String(v).trim();
  if (!s) return '';
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/.exec(s);
  if (m) return ymd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/.exec(s) ?? /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})[\sT]/.exec(s);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]), y = fullYear(m[3]);
    const mdy = a > 12 ? false : b > 12 ? true : order === 'MDY';
    return mdy ? ymd(y, a, b) : ymd(y, b, a);
  }
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return ymd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{2})(\d{2})(\d{2})$/.exec(s);
  if (m) return order === 'DMY' ? ymd(fullYear(m[3]), Number(m[2]), Number(m[1])) : order === 'MDY' ? ymd(fullYear(m[3]), Number(m[1]), Number(m[2])) : ymd(fullYear(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{5})$/.exec(s);
  if (m && Number(m[1]) > 20000 && Number(m[1]) < 80000) return parseAnyDate(Number(m[1]));
  m = /^(\d{1,2})[\s-]+([a-zåäö]{3,9})\.?[\s-,]+(\d{2}|\d{4})$/i.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return ymd(fullYear(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]));
  m = /^([a-zåäö]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(s);
  if (m && MONTHS[m[1].toLowerCase()]) return ymd(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]));
  return '';
}

// ── CSV → flik ────────────────────────────────────────────────────────────────
export function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === delim && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
/** En CSV som en flik. Avgränsaren: "sep=;" om den står först, annars den som delar flest av de första raderna i lika
 *  många kolumner (minst två). Titelrader utan avgränsare och kommatecken i fritext avgör alltså inte. */
export function csvToSheet(text: string, name = 'CSV'): CrewSheet {
  let lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  let delim = '';
  const sep = /^sep=(.)\s*$/i.exec(lines[0] ?? '');
  if (sep) { delim = sep[1]; lines = lines.slice(1); }
  lines = lines.filter((l) => l.trim() !== '');
  if (!delim) {
    const probe = lines.slice(0, 30);
    let best = ',', bestScore = -1;
    for (const d of [';', '\t', ',', '|']) {
      const freq = new Map<number, number>();
      for (const l of probe) { const c = splitCsvLine(l, d).length; if (c >= 2) freq.set(c, (freq.get(c) ?? 0) + 1); }
      for (const [cols, n] of freq) {
        const score = n * 1000 + cols;
        if (score > bestScore) { bestScore = score; best = d; }
      }
    }
    delim = best;
  }
  return { name, rows: lines.map((l) => splitCsvLine(l, delim)) };
}

// ── Kolumnerna i en flik ──────────────────────────────────────────────────────
type Resolved = { hdr: number; firstData: number; idx: (ref: ColRef) => number; headerText: (i: number) => string };

/** Alla kolumner i specen i prioritetsordning. Summeringskolumnen och flygtidens delar (sum_cols) ingår inte: de får
 *  dela kolumn med ett fält (etiketten med anteckningarna, Night med mörkertiden när flygtiden är Day + Night). */
function orderedRefs(spec: CrewImportSpec): string[] {
  return [spec.date.col, spec.total?.col ?? '', ...Object.keys(spec.columns), ...(spec.aircraft_cols ?? []),
    ...Object.keys(spec.kind_cols ?? {}), ...Object.keys(spec.seat_cols ?? {}), ...(spec.rounds ?? []).map((r) => r.col), ...(spec.crew_cols ?? []).map((c) => c.col),
    ...(spec.remarks_cols ?? []), ...(spec.keep_cols ?? [])].filter(Boolean);
}

/** Alla rubriktexter i specen (inte "#n"). */
function refsOf(spec: CrewImportSpec): string[] {
  const out: string[] = [spec.date.col, spec.total?.col ?? '', ...(spec.total?.sum_cols ?? []), ...Object.keys(spec.columns), ...(spec.aircraft_cols ?? []),
    ...Object.keys(spec.kind_cols ?? {}), ...Object.keys(spec.seat_cols ?? {}), ...(spec.rounds ?? []).map((r) => r.col), ...(spec.crew_cols ?? []).map((c) => c.col),
    ...(spec.remarks_cols ?? []), ...(spec.keep_cols ?? []), spec.summary?.col ?? ''];
  return [...new Set(out.filter((r) => r && !isIndexRef(r)))];
}
const cellIs = (cell: unknown, ref: string): 0 | 1 | 2 => {
  if (cell == null || cell === '') return 0;
  const c = nh(textOf(cell));
  if (!c) return 0;
  if (c === ref) return 2;
  if (ref.length >= 6 && c.startsWith(ref)) return 1;
  return 0;
};

/** Rubrikraden: raden bland de första 30 som innehåller flest av specens rubriker. */
function findHeader(rows: unknown[][], refs: string[]): { row: number; score: number } {
  const wanted = refs.map(cleanRef).filter(Boolean);
  let best = { row: -1, score: 0 };
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const r = rows[i] || [];
    const score = wanted.filter((w) => r.some((c) => cellIs(c, w) > 0)).length;
    if (score > best.score) best = { row: i, score };
  }
  return best;
}

function resolveSheet(rows: unknown[][], spec: CrewImportSpec, refs: string[]): Resolved | null {
  const onlyIndex = refs.length === 0;
  const h = onlyIndex ? { row: -1, score: 0 } : findHeader(rows, refs);
  const need = Math.min(2, refs.length);
  if (!onlyIndex && h.score < need) return null;
  const hdr = h.row;
  const header = rows[hdr] || [];
  const cache = new Map<string, number>();
  const exactOrPrefix = (r: unknown[], want: string, onlyEmptyHeader: boolean) => {
    let pre = -1;
    for (let i = 0; i < r.length; i++) {
      if (onlyEmptyHeader && textOf(header[i])) continue;
      const k = cellIs(r[i], want);
      if (k === 2) return i;
      if (k === 1 && pre < 0) pre = i;
    }
    return pre;
  };
  // Första dataraden: första raden under rubriken med ett datum i datumkolumnen.
  const dateIdx = (() => {
    const ref = spec.date.col;
    if (isIndexRef(ref)) return Number(ref.slice(1));
    return hdr >= 0 ? exactOrPrefix(header, cleanRef(ref), false) : -1;
  })();
  let firstData = hdr + 1;
  if (dateIdx >= 0) {
    for (let i = hdr + 1; i < Math.min(rows.length, hdr + 40); i++) {
      if (parseAnyDate((rows[i] || [])[dateIdx], spec.date.order || '')) { firstData = i; break; }
    }
  }
  const rawIdx = (ref: ColRef): number => {
    if (!ref) return -1;
    if (isIndexRef(ref)) return Number(ref.trim().slice(1));
    const want = cleanRef(ref);
    if (cache.has(want)) return cache.get(want)!;
    let at = hdr >= 0 ? exactOrPrefix(header, want, false) : -1;
    // Underrubriker mellan rubriken och första dataraden, och rader strax ovanför, i kolumner utan egen rubrik.
    for (let i = hdr + 1; at < 0 && i < Math.min(firstData, hdr + 7); i++) at = exactOrPrefix(rows[i] || [], want, true);
    for (let i = hdr - 1; at < 0 && i >= Math.max(0, hdr - 3); i--) at = exactOrPrefix(rows[i] || [], want, true);
    cache.set(want, at);
    return at;
  };
  // Varje kolumn i fliken används bara en gång, i specens prioritetsordning (datum, tid, fält … anteckningar sist).
  // Ett kolumnnummer ("#37") som i den här fliken pekar på en kolumn som redan används (t.ex. STM) hoppas över.
  const fixed = new Map<string, number>();
  const claimed = new Set<number>();
  for (const ref of orderedRefs(spec)) {
    const key = isIndexRef(ref) ? ref.trim() : cleanRef(ref);
    if (fixed.has(key)) continue;
    const i = rawIdx(ref);
    if (i >= 0 && claimed.has(i)) { fixed.set(key, -1); continue; }
    fixed.set(key, i);
    if (i >= 0) claimed.add(i);
  }
  const idx = (ref: ColRef): number => {
    if (!ref) return -1;
    const key = isIndexRef(ref) ? ref.trim() : cleanRef(ref);
    return fixed.has(key) ? fixed.get(key)! : rawIdx(ref);
  };
  // Rubriken som den står i fliken; kolumner utan textrubrik (t.ex. en formel med dagens datum) heter "Column A".
  const headerText = (i: number) => {
    const t = textOf(header[i]);
    if (t && typeof header[i] === 'string') return t;
    return `Column ${colLetter(i)}`;
  };
  return { hdr, firstData, idx, headerText };
}

// ── Värden ────────────────────────────────────────────────────────────────────
const PASS_WORDS: Record<string, PassKindKey> = {
  training: 'TRAINING', exercise: 'EXERCISE', operation: 'OPERATION', tasking: 'TASKING', instructor: 'INSTRUCTOR', student: 'STUDENT', check: 'CHECK',
  träning: 'TRAINING', övning: 'EXERCISE', insats: 'OPERATION', helibeg: 'TASKING', instruktör: 'INSTRUCTOR', elev: 'STUDENT', kontroll: 'CHECK',
};
const PASS_PREFIX: [RegExp, PassKindKey][] = [[/^träning|^training|^trng/, 'TRAINING'], [/^instruktör|^instructor|^ip\b/, 'INSTRUCTOR'], [/^elev|^student/, 'STUDENT'],
  [/^kontroll|^check|^eval/, 'CHECK'], [/^helibeg|^tasking|^request/, 'TASKING'], [/^insats|^operation|^mission|^skarp|^live op/, 'OPERATION'], [/^övning|^exercise|^exer/, 'EXERCISE']];
function passKindOf(v: string, map?: Record<string, PassKindKey>): string {
  const s = v.trim().toLowerCase();
  if (!s) return '';
  if (map) for (const [k, val] of Object.entries(map)) if (k.trim().toLowerCase() === s) return val;
  return PASS_WORDS[s] ?? PASS_PREFIX.find(([re]) => re.test(s))?.[1] ?? '';
}
function seatOf(v: string, map?: Record<string, SeatKey>): string {
  if (map) for (const [k, val] of Object.entries(map)) if (k.trim().toLowerCase() === v.trim().toLowerCase()) return val;
  const u = v.trim().toUpperCase();
  return /^(L|LEFT|VÄNSTER|VANSTER|L DOOR|LEFT DOOR|LEFT REAR|VÄNSTER BAK)$/.test(u) ? 'LEFT'
    : /^(R|RIGHT|HÖGER|HOGER|R DOOR|RIGHT DOOR|RIGHT REAR|HÖGER BAK)$/.test(u) ? 'RIGHT'
      : /^(M|MIDDLE|MITTEN|MITT|CABIN|KABIN|CENTER|CENTRE)$/.test(u) ? 'MIDDLE' : /^(RAMP|RAMPEN|TAIL|AFT)$/.test(u) ? 'RAMP' : u;
}
function dayPartOf(v: string): string {
  const u = v.trim().toUpperCase();
  return ['MORNING', 'FORENOON', 'AFTERNOON', 'NIGHT'].includes(u) ? u : /^(MORGON)/.test(u) ? 'MORNING' : /^(FÖRMIDDAG|FORMIDDAG)/.test(u) ? 'FORENOON'
    : /^(EFTERMIDDAG)/.test(u) ? 'AFTERNOON' : /^(NATT|KVÄLL|KVALL|EVENING)/.test(u) ? 'NIGHT' : '';
}
// Initialer/callsigns skrivs med versaler; längre namn som de står.
const callsignCase = (s: string) => (/^[A-Za-zÅÄÖÆØÜåäöæøü]{1,5}$/.test(s) ? s.toUpperCase() : s);
const ROLE_ORDER = (r: string) => { const i = (MEMBER_ROLES as readonly string[]).indexOf(r); return i < 0 ? 99 : i; };

export function emptyCrewRow(): CrewFlightInput {
  return {
    date: '', aircraft_type: '', registration: '', dep_place: '', arr_place: '', total_time: 0, night: 0, nvg: 0, training: 0, formation: 0, formation_pos: '',
    formation_no: 0, formation_size: 0, role: '', seat: '', crew: '', marksman_rounds: 0, live_rounds: 0, rappels: 0, fast_ropes: 0, ladders: 0, fries: 0,
    ld_day: 0, ld_night: 0, ld_snow_day: 0, ld_snow_night: 0, ld_pin_day: 0, ld_pin_night: 0, hoist_operator: 0, hoist_swimmer: 0, casevac: 0, medevac: 0,
    sling_loads: 0, bambi_drops: 0, photo_uri: '', media_type: 'image', day_part: '', remarks: '', source: 'import',
    imc: 0, t_pax: 0, t_troop: 0, t_patrol: 0, t_police: 0, t_door: 0, t_mks: 0, t_rope: 0, t_medical: 0, t_sling: 0, t_bambi: 0, door_blank: 0, mks_blank: 0, pass_kind: '',
  } as CrewFlightInput;
}

// ── Förbandsflygning ur anteckningen (användarbeslut 2026-11-28) ────────────────
// Ord i passets namn eller anteckning som betyder förbandsflygning: rote, grupp/3grp/4grp (tregrupp), förband, och
// engelska formation/fmn/2-ship. Platsen i förbandet läses inte (den väljs i Log flight). Hela ord, inte delar av
// ord: "förbandsövning" (övning med förbandet) och "trupp" räknas inte.
const FORMATION_TOKENS: RegExp[] = [
  /^rote(n|r|rna)?$/, /^rotar(na)?$/, /^rot(e)?flyg(ning|ningar|ningen)?$/, /^rotepass(et)?$/,
  /^\d*grp$/, /^\d*grupp(en|er|erna)?$/, /^(två|tva|tre|fyr|fyra)grupp(en|er)?$/, /^grupp(flyg|flygning|flygningar|pass)$/,
  /^f(ö|o)rband(et|en)?$/, /^f(ö|o)rbandsflyg(ning|ningar|ningen)?$/,
  /^formation(s)?$/, /^fmn$/, /^\d+ship$/,
];
/** Ordet som gör passet till förbandsflygning, eller '' (ingen träff). */
export function formationWord(text: string): string {
  const low = String(text ?? '').toLowerCase();
  const ship = /(?:^|[^a-z0-9])([2-9])\s*-?\s*ship(?![a-z])/.exec(low);
  if (ship) return `${ship[1]}-ship`;
  for (const tok of low.split(/[^a-z0-9åäöæøüé]+/)) {
    if (tok && FORMATION_TOKENS.some((re) => re.test(tok))) return tok;
  }
  return '';
}

type RawRounds = { doorLive: number; left: number; right: number; mksLive: number; blankDoor: number; blankMks: number; blankAny: number };
// col* = skott som kom från vanliga kolumner (Rounds, Marksman …), före sida/vapen-kolumnerna.
type Mapped = {
  f: CrewFlightInput; rounds: RawRounds; capped: CappedTime[]; notes: string[]; members: CrewMember[]; label: string; transportAny: number;
  col: { live: number; mks: number; doorBlank: boolean; mksBlank: boolean };
  formationWord: string;
};

/** En rad → en flygning (utan datum). total = redan tolkad flygtid. */
function mapRow(r: unknown[], spec: CrewImportSpec, R: Resolved, total: number, unit: TimeUnit): Mapped {
  const f = emptyCrewRow();
  f.total_time = total;
  if (spec.owner_role) f.role = spec.owner_role;
  const cell = (ref: ColRef) => { const i = R.idx(ref); return i >= 0 ? r[i] : undefined; };
  const notes: string[] = [], extras: string[] = [], remarks: string[] = [];
  let transportAny = 0;
  let passFromCol = '';
  let formationCol = false;   // en förbandskolumn med värde vinner över orden i anteckningen
  for (const [ref, field] of Object.entries(spec.columns)) {
    const raw = cell(ref);
    const v = textOf(raw);
    if (!v) continue;
    if (field === 'formation' || field === 'formation_pos') formationCol = true;
    if ((TIME_FIELDS as readonly string[]).includes(field)) { (f as any)[field] = parseDuration(raw, unit); continue; }
    if ((COUNT_FIELDS as readonly string[]).includes(field)) { (f as any)[field] = (f as any)[field] + intOf(raw); continue; }
    switch (field) {
      case 'aircraft_type': f.aircraft_type = v.toUpperCase(); break;
      case 'registration': f.registration = v.toUpperCase(); break;
      case 'dep_place': f.dep_place = v; break;
      case 'arr_place': f.arr_place = v; break;
      case 'route': { const p = v.split(/\s*(?:-|–|—|>|→|\/)\s*/).filter(Boolean); if (p[0]) f.dep_place = p[0]; if (p.length > 1) f.arr_place = p[p.length - 1]; break; }
      case 'remarks': remarks.push(v); break;
      case 'transport_any': transportAny = parseDuration(raw, unit); break;
      case 'role': {
        const m = spec.values?.role ? Object.entries(spec.values.role).find(([k]) => k.trim().toLowerCase() === v.toLowerCase())?.[1] : undefined;
        f.role = (m ?? v).trim().toUpperCase(); break;
      }
      case 'seat': f.seat = seatOf(v, spec.values?.seat); break;
      case 'pass_kind': passFromCol = passKindOf(v, spec.values?.pass_kind); break;
      case 'day_part': f.day_part = dayPartOf(v); break;
      case 'training': f.training = yes(v) ? 1 : 0; break;
      case 'formation': {
        const u = v.toUpperCase();
        if (u === 'LEAD' || u === 'WING' || u === 'TRAIL') { f.formation = 1; f.formation_pos = u === 'LEAD' ? 'LEAD' : 'TRAIL'; } else f.formation = yes(v) ? 1 : 0;
        break;
      }
      case 'formation_pos': { const u = v.toUpperCase(); if (u.startsWith('L')) f.formation_pos = 'LEAD'; else if (u.startsWith('W') || u.startsWith('T')) f.formation_pos = 'TRAIL'; break; }
      case 'door_blank': case 'mks_blank': f[field] = yes(v) || /^(blank|lös|los)$/i.test(v) ? 1 : 0; break;
      case 'crew_names': {
        // "Lindqvist (PIC); Berg (CP)": semikolon eller | mellan namnen, annars komma.
        const parts = /[;|]/.test(v) ? v.split(/[;|]/) : v.split(',');
        const crew: CrewMember[] = parts.map((p) => p.trim()).filter(Boolean).map((p) => {
          const m = /^(.*?)\s*\((\w+)\)$/.exec(p);
          return m ? { name: m[1], seat: m[2].toUpperCase() } : { name: p, seat: '' };
        });
        f.crew = crew.length ? JSON.stringify(crew) : '';
        break;
      }
      default: break; // total_time, start_time, end_time: tolkas utanför
    }
  }
  const col = { live: f.live_rounds, mks: f.marksman_rounds, doorBlank: !!f.door_blank, mksBlank: !!f.mks_blank };
  // Farkosten: en kolumn per typ med tid i → typen med störst tid.
  if (!f.aircraft_type && spec.aircraft_cols?.length) {
    let best = 0;
    for (const ref of spec.aircraft_cols) {
      const i = R.idx(ref);
      if (i < 0) continue;
      const x = parseDuration(r[i], unit);
      if (x > best) { best = x; f.aircraft_type = R.headerText(i).toUpperCase(); }
    }
  }
  // Passets slag: kolumnen med störst tid, annars en textkolumn.
  let kb = 0;
  for (const [ref, kind] of Object.entries(spec.kind_cols ?? {})) { const x = numOf(cell(ref)); if (x > kb) { kb = x; f.pass_kind = kind; } }
  if (!f.pass_kind && passFromCol) f.pass_kind = passFromCol;
  if (f.pass_kind) f.training = ['OPERATION', 'TASKING'].includes(f.pass_kind) ? 0 : 1;
  // Platsen: kolumnen med störst tid.
  let sb = 0;
  for (const [ref, seat] of Object.entries(spec.seat_cols ?? {})) { const x = numOf(cell(ref)); if (x > sb) { sb = x; f.seat = seat; } }
  // Skott: sida och vapen; lösa skott får egen rad i loggboken bara om skyttedelen saknar skarpa.
  const rounds: RawRounds = { doorLive: 0, left: 0, right: 0, mksLive: 0, blankDoor: 0, blankMks: 0, blankAny: 0 };
  for (const rd of spec.rounds ?? []) {
    const x = numOf(cell(rd.col));
    if (!(x > 0)) continue;
    if (rd.blank) { if (rd.weapon === 'door') rounds.blankDoor += x; else if (rd.weapon === 'marksman') rounds.blankMks += x; else rounds.blankAny += x; continue; }
    if (rd.weapon === 'marksman') rounds.mksLive += x;
    else { rounds.doorLive += x; if (rd.side === 'LEFT') rounds.left += x; else if (rd.side === 'RIGHT') rounds.right += x; }
  }
  if (rounds.doorLive) f.live_rounds += Math.round(rounds.doorLive);
  if (rounds.mksLive) f.marksman_rounds += Math.round(rounds.mksLive);
  if (!f.seat && (rounds.left || rounds.right)) f.seat = rounds.left >= rounds.right ? 'LEFT' : 'RIGHT';
  const blankTo = (n: number, prefer: 'door' | 'marksman' | 'any') => {
    const b = Math.round(n);
    if (!b) return;
    if ((prefer !== 'marksman') && !f.live_rounds) { f.live_rounds = b; f.door_blank = 1; return; }
    if ((prefer !== 'door') && !f.marksman_rounds) { f.marksman_rounds = b; f.mks_blank = 1; return; }
    notes.push(`Blank rounds: ${b}`);
  };
  blankTo(rounds.blankDoor, 'door'); blankTo(rounds.blankMks, 'marksman'); blankTo(rounds.blankAny, 'any');
  // Besättningen per roll; flera i samma cell med crew_sep.
  const members: CrewMember[] = [];
  const sep = spec.crew_sep ?? '/';
  for (const c of spec.crew_cols ?? []) {
    const v = textOf(cell(c.col));
    if (!v) continue;
    const names = sep ? v.split(sep) : [v];
    for (const n of names.map((x) => x.trim()).filter(Boolean)) members.push({ name: callsignCase(n), seat: c.role });
  }
  if (members.length) {
    const sorted = members.map((m, i) => ({ m, i })).sort((a, b) => ROLE_ORDER(a.m.seat) - ROLE_ORDER(b.m.seat) || a.i - b.i).map((x) => x.m);
    const prev: CrewMember[] = f.crew ? (() => { try { return JSON.parse(f.crew); } catch { return []; } })() : [];
    f.crew = JSON.stringify([...prev, ...sorted]);
  }
  // Anteckningar: fritextkolumnerna, noteringar och kolumner som sparas som "Rubrik: värde".
  for (const ref of spec.remarks_cols ?? []) { const v = textOf(cell(ref)); if (v) remarks.push(v); }
  const keepVals: string[] = [];
  for (const ref of spec.keep_cols ?? []) {
    const i = R.idx(ref);
    const v = i >= 0 ? textOf(r[i]) : '';
    if (v && v !== '0') { extras.push(`${isIndexRef(ref) ? R.headerText(i) : ref}: ${v}`); keepVals.push(v); }
  }
  f.remarks = [[...remarks, ...notes].filter(Boolean).join(' · '), ...extras].filter(Boolean).join(' | ');
  if (f.formation_pos && !f.formation) f.formation = 1;
  // Förbandsflygning ur passets namn/anteckning (rote, 3grp, förband …) när filen inte har en egen förbandskolumn.
  let fw = '';
  if (!formationCol && !f.formation) {
    fw = formationWord([...remarks, ...keepVals].join(' '));
    if (fw) f.formation = 1;
  }
  const label = (spec.remarks_cols ?? []).map((ref) => textOf(cell(ref))).find(Boolean) ?? remarks[0] ?? '';
  return { f, rounds, capped: [], notes, members, label, transportAny, col, formationWord: fw };
}

/** Tider får aldrig vara längre än passet. Transport utan uppdelning (TRUPP & PAX) blir Pax när inget annat finns. */
function capTimes(m: Mapped) {
  const { f } = m;
  const total = f.total_time;
  for (const k of TIME_FIELDS) {
    const v = f[k];
    if (v > total + 0.001) { m.capped.push({ field: k, from: v, to: total, used: true }); f[k] = total; }
  }
  if (m.transportAny > 0) {
    const none = !TRANSPORT.some((k) => f[k] > 0);
    if (none) {
      if (m.transportAny > total + 0.001) m.capped.push({ field: 'transport_any', from: m.transportAny, to: total, used: true });
      f.t_pax = Math.min(m.transportAny, total);
    } else if (m.transportAny > total + 0.001) m.capped.push({ field: 'transport_any', from: m.transportAny, to: total, used: false });
  }
}

// Inbyggda summeringsrader (även om specen missar dem): rader utan eget datum vars text börjar så här.
const BUILTIN_SUMMARY: [RegExp, SummaryKind][] = [
  [/^(från|from|fr\.o\.m\.?)\s+\d{4}|^brought forward\b|^b\/f(?![a-z])|^previous (total|experience)\b|^tidigare (timmar|erfarenhet)\b/, 'brought_forward'],
  [/^(total|totalt|totals|summa|sum|grand total|page total|carried forward|subtotal|delsumma|längsta|medel|average)(?![a-zåäöæøü0-9])|^c\/f(?![a-z])/, 'skip'],
];

/** Hela filen med en layoutbeskrivning. */
export function applyCrewSpec(sheets: CrewSheet[], spec: CrewImportSpec): CrewImportResult {
  const res: CrewImportResult = { rows: [], meta: [], sheets: [], broughtForward: null, noDate: [], noTime: [], callsigns: [], droneRows: 0, columns: [], warnings: [...(spec.warnings ?? [])] };
  const refs = refsOf(spec);
  const order = spec.date.order || '';
  const unitBase: TimeUnit = spec.time_unit ?? 'hours';
  const calls = new Map<string, { name: string; role: string; flights: number }>();
  const colUse = new Map<string, { header: string; field: string; sheets: Set<string> }>();
  const bfBySheet: { sheet: string; first: string; hours: number; values: Record<string, number>; type: string }[] = [];
  for (const sh of sheets) {
    const use = spec.sheets?.[sh.name];
    const base: CrewSheetResult = { name: sh.name, use: use ?? 'none', flights: 0, hours: 0, fileHours: null, headerRow: -1, firstDate: '', lastDate: '', droneRows: 0 };
    if (use === 'ignore') { res.sheets.push(base); continue; }
    if (use === 'drone') {
      base.droneRows = sh.rows.filter((r) => (r || []).slice(0, 3).some((c) => /^\d{6}$/.test(textOf(c)) || (typeof c === 'number' && c > 20000 && c < 80000) || /^\d{4}-\d{2}-\d{2}/.test(textOf(c)))).length;
      res.droneRows += base.droneRows;
      res.sheets.push(base);
      continue;
    }
    const R = resolveSheet(sh.rows, spec, refs);
    if (!R) { res.sheets.push(base); continue; }
    base.use = 'flights';
    base.headerRow = R.hdr;
    const di = R.idx(spec.date.col);
    const ti = spec.total?.col ? R.idx(spec.total.col) : -1;
    const sumIdx = (spec.total?.sum_cols ?? []).map((c) => R.idx(c)).filter((i) => i >= 0);
    const si = spec.columns ? Object.entries(spec.columns).find(([, f]) => f === 'start_time')?.[0] : undefined;
    const ei = spec.columns ? Object.entries(spec.columns).find(([, f]) => f === 'end_time')?.[0] : undefined;
    const sIdx = si ? R.idx(si) : -1, eIdx = ei ? R.idx(ei) : -1;
    const sumCol = spec.summary?.col ? R.idx(spec.summary.col) : -1;
    if (di < 0 || (ti < 0 && !sumIdx.length && (sIdx < 0 || eIdx < 0))) { base.use = 'none'; res.sheets.push(base); continue; }
    // Enheten för tal: Excel-klockslag (bråkdel av dygn) känns igen på att nästan alla tider är under 0,1.
    let unit = unitBase;
    if (unit === 'hours' && ti >= 0) {
      const vals: number[] = [];
      for (let i = R.hdr + 1; i < sh.rows.length; i++) { const v = (sh.rows[i] || [])[ti]; if (typeof v === 'number' && v > 0 && parseAnyDate((sh.rows[i] || [])[di], order)) vals.push(v); }
      if (vals.length >= 3 && vals.filter((v) => v < 0.1).length >= vals.length * 0.8) {
        unit = 'day_fraction';
        res.warnings.push(`Times on "${sh.name}" are clock values, read as hours and minutes.`);
      } else if (vals.length >= 3 && vals.every((v) => Number.isInteger(v) && v >= 10) && vals.sort((a, b) => a - b)[Math.floor(vals.length / 2)] >= 30) {
        unit = 'minutes';
        res.warnings.push(`Times on "${sh.name}" look like minutes and were read as minutes.`);
      }
    }
    const totalOf = (r: unknown[]): number => {
      let t = ti >= 0 ? parseDuration(r[ti], unit) : 0;
      if (!(t > 0) && sumIdx.length) t = sumIdx.reduce((s, i) => s + parseDuration(r[i], unit), 0);
      if (!(t > 0) && sIdx >= 0 && eIdx >= 0) {
        const a = parseClock(r[sIdx]), b = parseClock(r[eIdx]);
        if (!isNaN(a) && !isNaN(b)) { let d = b - a; if (d < 0) d += 24; if (d > 0 && d < 20) t = d; }
      }
      return Math.round(t * 1e6) / 1e6;
    };
    // Kolumnerna som faktiskt hittades i fliken (rapportens kolumnlista).
    const note = (ref: ColRef, field: string) => {
      const i = R.idx(ref);
      if (i < 0) return;
      const header = isIndexRef(ref) ? R.headerText(i) : ref.replace(/(…|\.\.\.)\s*$/, '').trim();
      const k = `${nh(header)}|${field}`;
      if (!colUse.has(k)) colUse.set(k, { header, field, sheets: new Set() });
      colUse.get(k)!.sheets.add(sh.name);
    };
    note(spec.date.col, 'date');
    if (spec.total?.col) note(spec.total.col, 'total_time');
    (spec.total?.sum_cols ?? []).forEach((c) => note(c, 'total_time'));
    Object.entries(spec.columns).forEach(([c, f]) => note(c, f));
    (spec.aircraft_cols ?? []).forEach((c) => note(c, 'aircraft_type'));
    Object.entries(spec.kind_cols ?? {}).forEach(([c, k]) => note(c, `pass:${k}`));
    Object.entries(spec.seat_cols ?? {}).forEach(([c, k]) => note(c, `seat:${k}`));
    (spec.rounds ?? []).forEach((rd) => note(rd.col, `rounds:${rd.weapon}${rd.side ? ':' + rd.side : ''}${rd.blank ? ':blank' : ''}`));
    (spec.crew_cols ?? []).forEach((c) => note(c.col, `crew:${c.role}`));
    (spec.remarks_cols ?? []).forEach((c) => note(c, 'remarks'));
    (spec.keep_cols ?? []).forEach((c) => note(c, 'keep'));

    let lastDate = '';
    let grand: number | null = null, period: number | null = null, bfHours: number | null = null;
    let bfRow: unknown[] | null = null;
    const startAt = R.hdr + 1;
    for (let ri = startAt; ri < sh.rows.length; ri++) {
      const r = sh.rows[ri] || [];
      if (!r.some((c) => textOf(c) !== '')) continue;
      const ownDate = parseAnyDate(r[di], order);
      // Summeringsrader: specens (i dess kolumn) och de inbyggda (bara rader utan eget datum).
      if (!ownDate) {
        const labels = (sumCol >= 0 ? [r[sumCol]] : []).concat(r.slice(0, 3)).map((c) => nh(textOf(c))).filter(Boolean);
        const specKind = (spec.summary?.rows ?? []).find((s) => { const p = nh(s.starts_with); return p && labels.some((l) => startsWord(l, p)); })?.kind;
        const kind = specKind ?? BUILTIN_SUMMARY.find(([re]) => labels.some((l) => re.test(l)))?.[1];
        if (kind) {
          const t = totalOf(r);
          // En tom summeringsrad (formel utan värde) är ingen kontroll.
          if (kind === 'brought_forward') { if (bfHours == null && t > 0) { bfHours = t; bfRow = r; } }
          else if (kind === 'period_total') { if (t > 0) period = t; }
          else if (kind === 'grand_total') { if (t > 0) grand = t; }
          continue;
        }
      }
      // Rader under rubriken som själva är rubriker (text där tiden ska stå) hoppas över tyst.
      if (ti >= 0 && typeof r[ti] === 'string' && r[ti] && !/\d/.test(String(r[ti]))) continue;
      const total = totalOf(r);
      if (!(total > 0)) {
        if (ownDate && r.some((c, i) => i !== di && textOf(c) !== '' && textOf(c) !== '0')) {
          res.noTime.push({ sheet: sh.name, row: ri, date: ownDate, label: (spec.remarks_cols ?? []).map((c) => { const i = R.idx(c); return i >= 0 ? textOf(r[i]) : ''; }).find(Boolean) ?? '' });
        }
        continue;
      }
      let date = ownDate;
      let inherited = false;
      if (!date && spec.date.fill_down && lastDate) { date = lastDate; inherited = true; }
      const m = mapRow(r, spec, R, total, unit);
      if (!date) { res.noDate.push({ sheet: sh.name, row: ri, total, label: m.label }); continue; }
      lastDate = date;
      m.f.date = date;
      capTimes(m);
      for (const mem of m.members) {
        const k = `${mem.name}|${mem.seat}`;
        const c = calls.get(k) ?? { name: mem.name, role: mem.seat, flights: 0 };
        c.flights++;
        calls.set(k, c);
      }
      res.rows.push(m.f);
      res.meta.push({ sheet: sh.name, row: ri, inherited, capped: m.capped, label: m.label, ...(m.formationWord ? { formationWord: m.formationWord } : {}) });
      base.flights++; base.hours += total;
      if (!base.firstDate || date < base.firstDate) base.firstDate = date;
      if (!base.lastDate || date > base.lastDate) base.lastDate = date;
    }
    base.fileHours = period ?? (grand != null ? (bfHours != null ? Math.round((grand - bfHours) * 1e6) / 1e6 : grand) : null);
    if (bfRow && bfHours && bfHours > 0) {
      const m = mapRow(bfRow, spec, R, bfHours, unit);
      capTimes(m);
      bfBySheet.push({ sheet: sh.name, first: base.firstDate || '9999', hours: bfHours, values: bfValues(m), type: m.f.aircraft_type });
    }
    res.sheets.push(base);
  }
  // Timmar före filen: Från-raden i fliken med de äldsta flygningarna (i nyare flikar är den bara föregående flikar).
  const bf = bfBySheet.sort((a, b) => a.first.localeCompare(b.first))[0];
  if (bf) res.broughtForward = { hours: bf.hours, values: bf.values, type: bf.type, sheet: bf.sheet };
  res.callsigns = [...calls.values()].sort((a, b) => ROLE_ORDER(a.role) - ROLE_ORDER(b.role) || b.flights - a.flights || a.name.localeCompare(b.name));
  res.columns = [...colUse.values()].map((c) => ({ header: c.header, field: c.field, sheets: [...c.sheets] }));
  return res;
}

/** Från-raden i backfillens fält (db/crewBackfill CrewBackfill): tider, antal och skott per vapen och läge. */
function bfValues(m: Mapped): Record<string, number> {
  const { f, rounds, col } = m;
  const v: Record<string, number> = { total: f.total_time };
  for (const k of TIME_FIELDS) if (f[k] > 0) v[k] = f[k];
  for (const k of COUNT_FIELDS) if (k !== 'live_rounds' && k !== 'marksman_rounds' && k !== 'formation_no' && k !== 'formation_size' && (f as any)[k] > 0) v[k] = (f as any)[k];
  // Skotten ur kolumnerna (inte radens fält, där lösa skott hamnar i en ledig skyttedel): skarpa och lösa var för sig.
  v.door_live = (col.doorBlank ? 0 : col.live) + Math.round(rounds.doorLive);
  v.mks_live = (col.mksBlank ? 0 : col.mks) + Math.round(rounds.mksLive);
  v.door_blank = (col.doorBlank ? col.live : 0) + Math.round(rounds.blankDoor + rounds.blankAny);
  v.mks_blank = (col.mksBlank ? col.mks : 0) + Math.round(rounds.blankMks);
  return v;
}

// ── Datum i fel ordning ───────────────────────────────────────────────────────
// Raderna i en flik står i datumordning. Där ordningen bryts (ett datum mer än några dagar före raden ovanför) är en
// av de två raderna troligen felskriven. Den som flaggas är den vars borttagning återställer ordningen och som har en
// rimlig rättning: grannarnas år (4/25/25 bland pass från april 2024), grannarnas månad (5/26 mellan 6/20 och 6/28),
// eller dag och månad omkastade. Finns ingen rättning flaggas raden ändå, utan förslag. Ärvda datum räknas inte.
export type DateIssue = { idx: number; date: string; prev: string; next: string; suggestion: string };
const dayNo = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000;
const validIso = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !!ymd(Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10)));
function dateFixes(cur: string, prev: string, next: string): string[] {
  const y = cur.slice(0, 4), m = cur.slice(5, 7), d = cur.slice(8, 10);
  const out = [...new Set([prev, next].filter(Boolean).map((x) => `${x.slice(0, 4)}-${m}-${d}`))];
  for (const x of [prev, next].filter(Boolean)) out.push(`${y}-${x.slice(5, 7)}-${d}`);
  out.push(`${y}-${d}-${m}`);
  return [...new Set(out)].filter((x) => x !== cur && validIso(x));
}
export function dateOrderIssues(rows: { date: string }[], meta: CrewRowMeta[], slackDays = 3): DateIssue[] {
  const out: DateIssue[] = [];
  const bySheet = new Map<string, number[]>();
  meta.forEach((m, i) => { if (!m.inherited && validIso(rows[i].date)) { if (!bySheet.has(m.sheet)) bySheet.set(m.sheet, []); bySheet.get(m.sheet)!.push(i); } });
  for (const idxs of bySheet.values()) {
    if (idxs.length < 3) continue;
    let up = 0, down = 0;
    for (let k = 1; k < idxs.length; k++) { const a = rows[idxs[k - 1]].date, b = rows[idxs[k]].date; if (b > a) up++; else if (b < a) down++; }
    const seq = down > up ? [...idxs].reverse() : idxs;
    const ds = seq.map((i) => rows[i].date);
    const flagged = new Set<number>();
    const judge = (c: number) => {
      const prev = c > 0 ? ds[c - 1] : '', next = c < ds.length - 1 ? ds[c + 1] : '';
      const lo = prev ? dayNo(prev) : dayNo(next) - 60, hi = next ? dayNo(next) : dayNo(prev) + 60;
      const restores = lo <= hi + slackDays;
      const fix = restores ? dateFixes(ds[c], prev, next).find((x) => dayNo(x) >= lo - slackDays && dayNo(x) <= hi + slackDays) ?? '' : '';
      const mid = (lo + hi) / 2;
      return { c, prev, next, fix, score: restores ? (fix ? 2 : 1) : 0, dev: Math.abs(dayNo(ds[c]) - mid) };
    };
    for (let k = 0; k < ds.length - 1; k++) {
      if (!(dayNo(ds[k + 1]) < dayNo(ds[k]) - slackDays)) continue;
      if (flagged.has(k) || flagged.has(k + 1)) continue;
      const a = judge(k), b = judge(k + 1);
      const best = a.score !== b.score ? (a.score > b.score ? a : b) : (a.dev >= b.dev ? a : b);
      if (!best.score) continue;
      flagged.add(best.c);
      out.push({ idx: seq[best.c], date: ds[best.c], prev: best.prev, next: best.next, suggestion: best.fix });
    }
  }
  return out.sort((x, y) => x.idx - y.idx);
}

// ── Igenkänning på enheten (utan AI) ──────────────────────────────────────────
const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[\s_\-./()]/g, '');
// Kolumnnamn (normaliserade) → fält, för vanliga CSV:er och Blades egen export.
const ALIASES: [CrewField | 'date', string[]][] = [
  ['date', ['date', 'datum', 'flightdate', 'dag']],
  ['aircraft_type', ['aircraft', 'aircrafttype', 'type', 'typ', 'luftfartyg', 'flygplanstyp', 'helikopter', 'hkp', 'model', 'acft', 'mds']],
  ['registration', ['registration', 'reg', 'registrering', 'tailnumber', 'tail', 'tail#', 'ident', 'individ', 'serial']],
  ['dep_place', ['from', 'dep', 'departure', 'depplace', 'departureplace', 'avgång', 'avgang', 'från', 'fran']],
  ['arr_place', ['to', 'arr', 'arrival', 'arrplace', 'arrivalplace', 'ankomst', 'till', 'destination']],
  ['day_part', ['timeofday', 'daypart', 'tidpådygnet', 'dygnstid']],
  ['total_time', ['total', 'totaltime', 'flighttime', 'time', 'flygtid', 'tid', 'hours', 'timmar', 'blocktime', 'duration', 'hrs', 'totalhkptid']],
  ['night', ['night', 'natt', 'nighttime', 'mörker', 'morker', 'darkness', 'mörkertid']],
  ['nvg', ['nvg', 'nvgtime', 'nvgtid', 'nightvision', 'mörkerglasögon', 'bv', 'ng']],
  ['training', ['training', 'övning', 'ovning', 'utbildning', 'typeofflight', 'flighttype']],
  ['formation', ['formation', 'förband', 'forband', 'förbandsflygning', 'forbandsflygning']],
  ['formation_pos', ['position', 'formationposition', 'leadwing', 'leadtrail', 'platsiförband', 'förbandsplats']],
  ['role', ['role', 'roll', 'function', 'funktion', 'crewrole', 'besättningsroll', 'duty', 'dutysymbol']],
  ['seat', ['seat', 'säte', 'sate', 'positionihkp', 'door', 'dörr']],
  ['marksman_rounds', ['marksman', 'marksmanrounds', 'marksmanshots', 'prickskytte', 'prickskytteskott', 'sniper', 'sniperrounds']],
  ['live_rounds', ['livefire', 'liverounds', 'livefirerounds', 'skarpskytte', 'skarpskott', 'skott', 'rounds', 'roundsfired', 'gunnery', 'doorgunnery', 'doorgunneryrounds', 'doorgun', 'dörrskytte']],
  ['hoist_operator', ['hoistoperator', 'hoistsoperator', 'hoists', 'hoist', 'winch', 'winchoperator', 'vinsch', 'vinschoperatör', 'vinschningar']],
  ['casevac', ['casevac', 'casevacpatients', 'dustoffcasevac']],
  ['medevac', ['medevac', 'medevacpatients', 'dustoffmedevac']],
  ['sling_loads', ['slingload', 'slingloads', 'slingloaddrops', 'sling', 'underhängandelast', 'lastkrok', 'hänglastcykel']],
  ['bambi_drops', ['bambibucket', 'bambibucketdrops', 'bambi', 'bambidrops', 'waterbucket', 'vattenbombning', 'vattensäck', 'bbcykler']],
  ['hoist_swimmer', ['swimmer', 'rescueswimmer', 'hoistsrescueswimmer', 'hoistsswimmer', 'hoistswimmer', 'winchswimmer', 'simmare', 'räddningssimmare', 'ytbärgare']],
  ['rappels', ['rappel', 'rappels', 'firning', 'firningar', 'abseil']],
  ['fast_ropes', ['fastrope', 'fastropes', 'fastrep']],
  ['ladders', ['ladder', 'ladders', 'stege', 'stegar', 'rescueladder']],
  ['fries', ['fries', 'friesdescents', 'frie']],
  ['ld_day', ['landingsday', 'daylandings', 'landingday', 'landningardag', 'landningdag', 'ldgday']],
  ['ld_night', ['landingsnight', 'nightlandings', 'landingnight', 'landningarmörker', 'landningmörker', 'landningarnatt', 'ldgnight']],
  ['ld_snow_day', ['snowday', 'snowlandingsday', 'snödag', 'snölandningdag']],
  ['ld_snow_night', ['snownight', 'snowlandingsnight', 'snömörker', 'snölandningmörker']],
  ['ld_pin_day', ['pinnacleday', 'pinnaclelandingsday', 'stöttningdag']],
  ['ld_pin_night', ['pinnaclenight', 'pinnaclelandingsnight', 'stöttningmörker']],
  ['imc', ['instrument', 'imc', 'ifr', 'instrumenttime', 'instrumenttid', 'wx', 'weather', 'hood']],
  ['pass_kind', ['pass', 'passtype', 'kindofflight', 'purpose', 'syfte', 'passtyp']],
  ['t_pax', ['paxtime', 'paxtransport', 'paxtid']],
  ['t_troop', ['troopstime', 'trooptime', 'trupptransport', 'trupptid']],
  ['t_patrol', ['patroltime', 'patrull', 'patrulltid']],
  ['t_police', ['policetime', 'polis', 'polistid']],
  ['t_door', ['doorgunnerytime', 'dörrskyttetid']],
  ['t_mks', ['marksmantime', 'prickskyttetid']],
  ['t_rope', ['ropetime', 'firningtid', 'ropingtime']],
  ['t_medical', ['medicaltime', 'dustofftime', 'sjukvård', 'sjukvard', 'sjuktransporttid']],
  ['t_sling', ['slingloadtime', 'hänglasttid']],
  ['t_bambi', ['bambibuckettime', 'brandbaljatid']],
  ['door_blank', ['doorgunneryblank', 'dörrskyttelös']],
  ['mks_blank', ['marksmanblank', 'prickskyttelös']],
  ['crew_names', ['crew', 'besättning', 'besattning', 'crewmembers', 'pilots', 'piloter']],
  ['remarks', ['remarks', 'anmärkning', 'anmärkningar', 'anmarkning', 'notes', 'kommentar', 'comment', 'comments']],
];
const ALIAS_MAP = new Map<string, CrewField | 'date'>();
for (const [f, list] of ALIASES) for (const a of list) ALIAS_MAP.set(norm(a), f);

// Flygtidsuppföljning (Försvarsmaktens Excel-mall för uppdragsspecialister): rubrikraden har "TOTAL HKP TID".
// Tolkningar (användarbeslut 2026-11-27): HKP-skytt = högerskytt, TRUPP & PAX = tid med folk ombord (Pax när ingen
// annan transporttid finns), Helibeg = beställning (TASKING), Brandbalja = Bambi bucket, BFH/STM/TIF-US = callsigns.
const FTU_COLS: Record<string, CrewField> = {
  polis: 't_police', trupptransport: 't_troop', patrull: 't_patrol', paxtransport: 't_pax', sjukvård: 't_medical', brandbalja: 't_bambi',
  hänglast: 't_sling', instrument: 'imc', prickskyte: 't_mks', prickskytte: 't_mks', dörrskytte: 't_door', nvg: 'nvg',
  vinsch: 'hoist_operator', 'bb-cykler': 'bambi_drops', hänglastcykel: 'sling_loads', flygmaskin: 'registration', 'trupp & pax': 'transport_any',
};
const FTU_KIND: [RegExp, PassKindKey][] = [[/^träning/, 'TRAINING'], [/^instruktör/, 'INSTRUCTOR'], [/^elev/, 'STUDENT'], [/^kontroll/, 'CHECK'], [/^helibeg/, 'TASKING'], [/^insats/, 'OPERATION'], [/^övning/, 'EXERCISE']];
const FTU_ROUNDS: Record<string, { weapon: 'door' | 'marksman' | 'any'; side?: 'LEFT' | 'RIGHT'; blank?: boolean }> = {
  vänsterskytt: { weapon: 'door', side: 'LEFT' }, högerskytt: { weapon: 'door', side: 'RIGHT' }, 'hkp-skytt': { weapon: 'door', side: 'RIGHT' },
  'psk-skytt': { weapon: 'marksman' }, lösammo: { weapon: 'any', blank: true },
};
const FTU_CREW: Record<string, MemberRole> = { 'tif/us': 'MS', bfh: 'PIC', stm: 'SIC' };

function ftuSpec(sheets: CrewSheet[]): CrewImportSpec | null {
  const spec: CrewImportSpec = {
    format: 'Flygtidsuppföljning', source: 'local', sheets: {},
    date: { col: '#0', order: 'MDY', fill_down: true }, total: { col: 'TOTAL HKP TID' },
    columns: {}, aircraft_cols: [], kind_cols: {}, seat_cols: {}, rounds: [], crew_cols: [], crew_sep: '/', remarks_cols: ['#1'],
    summary: { col: '#1', rows: [{ starts_with: 'Total tid', kind: 'grand_total' }, { starts_with: 'Från ', kind: 'brought_forward' }, { starts_with: 'Övning/Uppdrag/Pass', kind: 'period_total' }] },
    owner_role: 'MS',
  };
  let found = false;
  const seen = new Set<string>();
  for (const sh of sheets) {
    const hi = sh.rows.slice(0, 12).findIndex((r) => (r || []).some((c) => nh(c) === 'total hkp tid'));
    if (hi < 0) {
      spec.sheets![sh.name] = sh.rows.slice(0, 6).some((r) => (r || []).some((c) => nh(c) === 'mrpas')) ? 'drone' : 'ignore';
      continue;
    }
    found = true;
    spec.sheets![sh.name] = 'flights';
    const H = sh.rows[hi] || [];
    const ti = H.findIndex((c) => nh(c) === 'total hkp tid');
    H.forEach((c, i) => {
      if (typeof c !== 'string' || !c.trim()) return;
      const text = c.trim(), h = nh(text);
      if (seen.has(h)) return;
      seen.add(h);
      if (/^hkp\s*\d+/.test(h) && i < ti) { spec.aircraft_cols!.push(text); return; }
      if (FTU_COLS[h]) { spec.columns[text] = FTU_COLS[h]; return; }
      const kind = FTU_KIND.find(([re]) => re.test(h));
      if (kind) { spec.kind_cols![text] = kind[1]; return; }
      if (h === 'vänster bak') { spec.seat_cols![text] = 'LEFT'; return; }
      if (h === 'höger bak') { spec.seat_cols![text] = 'RIGHT'; return; }
      if (FTU_ROUNDS[h]) { spec.rounds!.push({ col: text, ...FTU_ROUNDS[h] }); return; }
      if (FTU_CREW[h]) spec.crew_cols!.push({ col: text, role: FTU_CREW[h] });
    });
    // Lessons learned står i en rad under rubriken.
    for (const r of sh.rows.slice(hi, hi + 6)) {
      const c = (r || []).find((x) => typeof x === 'string' && /^lessons learned/i.test(x.trim()));
      if (c && !spec.remarks_cols!.some((x) => nh(x) === nh(c))) spec.remarks_cols!.push(String(c).trim());
    }
  }
  return found ? spec : null;
}

function aliasSpec(sheets: CrewSheet[]): CrewImportSpec | null {
  const spec: CrewImportSpec = { format: '', source: 'local', sheets: {}, date: { col: '' }, total: {}, columns: {}, keep_cols: [] };
  let bestScore = 0;
  for (const sh of sheets) {
    let best = { row: -1, score: 0 };
    for (let i = 0; i < Math.min(sh.rows.length, 30); i++) {
      const score = (sh.rows[i] || []).filter((c) => typeof c === 'string' && ALIAS_MAP.has(norm(c))).length;
      if (score > best.score) best = { row: i, score };
    }
    if (best.score < 2) { spec.sheets![sh.name] = 'ignore'; continue; }
    spec.sheets![sh.name] = 'flights';
    if (best.score > bestScore) bestScore = best.score;
    for (const c of sh.rows[best.row] || []) {
      if (typeof c !== 'string' || !c.trim()) continue;
      const text = c.trim();
      const f = ALIAS_MAP.get(norm(text));
      if (f === 'date') { if (!spec.date.col) spec.date.col = text; }
      else if (f === 'total_time') { if (!spec.total!.col) spec.total!.col = text; }
      else if (f) { if (!Object.values(spec.columns).includes(f) || f === 'remarks') spec.columns[text] = f; }
      else if (!spec.keep_cols!.includes(text)) spec.keep_cols!.push(text);
    }
  }
  if (!spec.date.col || !spec.total!.col) return null;
  return spec;
}

/** Kolumner i Flygtidsuppföljningen som medvetet inte tas med (användarbeslut 2026-11-27). */
export const FTU_IGNORED = ['brownout/whiteout', 'farligt gods', 'heldag'];

/** Rubriker med data (något annat än tomt/0 under rubriken) som specen inte använder. Tom lista = specen täcker filen. */
export function unmappedDataColumns(sheets: CrewSheet[], spec: CrewImportSpec, ignore: string[] = []): string[] {
  const refs = refsOf(spec);
  const all = [spec.date.col, spec.total?.col ?? '', ...(spec.total?.sum_cols ?? []), ...Object.keys(spec.columns), ...(spec.aircraft_cols ?? []),
    ...Object.keys(spec.kind_cols ?? {}), ...Object.keys(spec.seat_cols ?? {}), ...(spec.rounds ?? []).map((r) => r.col), ...(spec.crew_cols ?? []).map((c) => c.col),
    ...(spec.remarks_cols ?? []), ...(spec.keep_cols ?? []), spec.summary?.col ?? ''].filter(Boolean);
  const skip = new Set(ignore.map(nh));
  const out = new Set<string>();
  for (const sh of sheets) {
    const use = spec.sheets?.[sh.name];
    if (use && use !== 'flights') continue;
    const R = resolveSheet(sh.rows, spec, refs);
    if (!R || R.hdr < 0) continue;
    const used = new Set(all.map((r) => R.idx(r)).filter((i) => i >= 0));
    (sh.rows[R.hdr] || []).forEach((c, i) => {
      if (typeof c !== 'string' || !c.trim() || used.has(i) || skip.has(nh(c))) return;
      const data = sh.rows.slice(R.firstData).some((r) => { const t = textOf((r || [])[i]); return t !== '' && t !== '0'; });
      if (data) out.add(c.trim());
    });
  }
  return [...out];
}

/** Igenkänning på enheten: Flygtidsuppföljning, annars kända kolumnnamn. null = okänd layout. */
export function localCrewSpec(sheets: CrewSheet[]): CrewImportSpec | null {
  return ftuSpec(sheets) ?? aliasSpec(sheets);
}

// ── AI:ns beskrivning in → kontrollerad spec ──────────────────────────────────
const str = (v: unknown, max = 160) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const refOk = (v: unknown) => { const s = str(v, 160); return s && (isIndexRef(s) || s.length >= 1) ? s : ''; };
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return (list as readonly string[]).includes(s) ? (s as T) : undefined;
};
const fieldOk = (v: unknown): CrewField | undefined => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return (CREW_FIELDS as readonly string[]).includes(s) ? (s as CrewField) : undefined;
};

/** Kontrollerar AI:ns svar: okända fält, flikar och värden tas bort, en kolumn används bara en gång. Kastar om
 *  datum eller flygtid saknas (då används igenkänningen på enheten i stället). */
export function sanitizeSpec(raw: any, sheets: CrewSheet[]): CrewImportSpec {
  if (!raw || typeof raw !== 'object') throw new Error('No layout in the AI response.');
  const used = new Set<string>();
  const take = (ref: unknown): string => {
    const r = refOk(ref);
    if (!r) return '';
    const k = isIndexRef(r) ? r : cleanRef(r);
    if (used.has(k)) return '';
    used.add(k);
    return r;
  };
  const names = new Set(sheets.map((s) => s.name));
  const spec: CrewImportSpec = { format: str(raw.format ?? raw.detected_format, 80) || 'Crew logbook', source: 'ai', columns: {}, date: { col: '' } };
  if (raw.sheets && typeof raw.sheets === 'object') {
    spec.sheets = {};
    for (const [k, v] of Object.entries(raw.sheets)) if (names.has(k) && ['flights', 'drone', 'ignore'].includes(String(v))) spec.sheets[k] = v as SheetUse;
  }
  const d = raw.date ?? {};
  spec.date = { col: take(d.col), order: (['DMY', 'MDY', 'YMD'] as const).find((o) => o === String(d.order ?? '').toUpperCase()) ?? '', fill_down: d.fill_down === true };
  const t = raw.total ?? {};
  // Flygtidens delar (Day + Night) får också ha ett eget fält (Night → mörkertid), så de "tas" inte.
  spec.total = { col: take(t.col) || undefined, sum_cols: Array.isArray(t.sum_cols) ? [...new Set(t.sum_cols.map(refOk).filter(Boolean) as string[])].slice(0, 6) : undefined };
  const unit = String(raw.time_unit ?? '').toLowerCase();
  if (unit === 'minutes' || unit === 'day_fraction' || unit === 'hours') spec.time_unit = unit;
  if (raw.columns && typeof raw.columns === 'object') {
    const fieldsUsed = new Set<string>();
    for (const [ref, f] of Object.entries(raw.columns)) {
      const field = fieldOk(f);
      if (!field) continue;
      if (field === 'total_time') { if (!spec.total.col) spec.total.col = take(ref) || undefined; continue; }
      if (fieldsUsed.has(field) && !['remarks', 'transport_any'].includes(field)) continue;
      const r = take(ref);
      if (!r) continue;
      spec.columns[r] = field;
      fieldsUsed.add(field);
    }
  }
  if (Array.isArray(raw.aircraft_cols)) spec.aircraft_cols = raw.aircraft_cols.map(take).filter(Boolean).slice(0, 20);
  const mapOf = <T extends string>(o: unknown, list: readonly T[]): Record<string, T> | undefined => {
    if (!o || typeof o !== 'object') return undefined;
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) { const val = oneOf(v, list); const r = val ? take(k) : ''; if (r && val) out[r] = val; }
    return Object.keys(out).length ? out : undefined;
  };
  spec.kind_cols = mapOf(raw.kind_cols, PASS_KIND_KEYS);
  spec.seat_cols = mapOf(raw.seat_cols, SEAT_KEYS);
  if (Array.isArray(raw.rounds)) {
    spec.rounds = raw.rounds.map((x: any) => {
      const weapon = (['door', 'marksman', 'any'] as const).find((w) => w === String(x?.weapon ?? '').toLowerCase());
      const col = weapon ? take(x?.col) : '';
      if (!col || !weapon) return null;
      const side = oneOf(x?.side, ['LEFT', 'RIGHT'] as const);
      return { col, weapon, ...(side ? { side } : {}), ...(x?.blank === true ? { blank: true } : {}) };
    }).filter(Boolean).slice(0, 12);
  }
  if (Array.isArray(raw.crew_cols)) {
    spec.crew_cols = raw.crew_cols.map((x: any) => {
      const roleRaw = String(x?.role ?? '').toUpperCase();
      const role = oneOf(roleRaw === 'CP' ? 'SIC' : roleRaw === 'CC' ? 'MS' : roleRaw, MEMBER_ROLES);
      const col = role ? take(x?.col) : '';
      return col && role ? { col, role } : null;
    }).filter(Boolean).slice(0, 8);
  }
  spec.crew_sep = typeof raw.crew_sep === 'string' ? raw.crew_sep.slice(0, 3) : '/';
  if (Array.isArray(raw.remarks_cols)) spec.remarks_cols = raw.remarks_cols.map(take).filter(Boolean).slice(0, 6);
  if (Array.isArray(raw.keep_cols)) spec.keep_cols = raw.keep_cols.map(take).filter(Boolean).slice(0, 12);
  if (raw.summary && Array.isArray(raw.summary.rows)) {
    const rows = raw.summary.rows.map((x: any) => {
      const kind = (['brought_forward', 'period_total', 'grand_total', 'skip'] as const).find((k) => k === String(x?.kind ?? '').toLowerCase());
      const p = str(x?.starts_with, 60);
      return kind && p ? { starts_with: p, kind } : null;
    }).filter(Boolean).slice(0, 10);
    spec.summary = { col: refOk(raw.summary.col) || undefined, rows };
  }
  const owner = oneOf(raw.owner_role, OWNER_ROLES);
  if (owner) spec.owner_role = owner;
  if (raw.values && typeof raw.values === 'object') {
    spec.values = {};
    const vm = <T extends string>(o: unknown, list: readonly T[]) => {
      if (!o || typeof o !== 'object') return undefined;
      const out: Record<string, T> = {};
      for (const [k, v] of Object.entries(o as Record<string, unknown>)) { const val = oneOf(v, list); if (val && k.trim()) out[k.trim().slice(0, 40)] = val; }
      return Object.keys(out).length ? out : undefined;
    };
    spec.values.pass_kind = vm(raw.values.pass_kind, PASS_KIND_KEYS);
    spec.values.seat = vm(raw.values.seat, SEAT_KEYS);
    spec.values.role = vm(raw.values.role, OWNER_ROLES);
  }
  spec.warnings = Array.isArray(raw.warnings) ? raw.warnings.map((w: unknown) => str(w, 220)).filter(Boolean).slice(0, 8) : [];
  const hasTotal = !!spec.total.col || !!spec.total.sum_cols?.length || (Object.values(spec.columns).includes('start_time') && Object.values(spec.columns).includes('end_time'));
  if (!spec.date.col || !hasTotal) throw new Error('The AI could not find a date and a flight time column.');
  return spec;
}

// ── Utdraget till AI:n ────────────────────────────────────────────────────────
// Varje flik: de första raderna (rubriker och summeringar), några rader utspridda genom resten och de sista. Tomma
// celler utelämnas och varje cell visas med sitt kolumnindex, så att AI:n kan peka på kolumner utan rubrik.
// Långa texter kapas (fritext som lessons learned behöver inte skickas i sin helhet).
export function crewSample(sheets: CrewSheet[], { headRows = 12, spread = 6, tailRows = 2, maxSheets = 6, maxText = 28 } = {}): string {
  // Nollor säger inget om kolumnen och utelämnas (sparar mycket i breda mallar med formler).
  const cellOut = (v: unknown) => {
    if (typeof v === 'number') return v === 0 ? '' : Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
    const s = textOf(v);
    if (s === '0') return '';
    return s.length > maxText ? `${s.slice(0, maxText)}…` : s;
  };
  const rowOut = (r: unknown[], i: number) => {
    const cells = (r || []).map((c, j) => [j, cellOut(c)] as const).filter(([, c]) => c !== '').slice(0, 90);
    return cells.length ? `r${i}: ${cells.map(([j, c]) => `${j}=${c}`).join(' | ')}` : '';
  };
  const parts: string[] = [`${sheets.length === 1 ? 'One sheet' : `${sheets.length} sheets`}: ${sheets.map((s) => `"${s.name}" (${s.rows.length} rows)`).join(', ')}`];
  sheets.forEach((sh, si) => {
    const filled = sh.rows.map((r, i) => i).filter((i) => (sh.rows[i] || []).some((c) => textOf(c) !== ''));
    parts.push(`\n=== Sheet "${sh.name}" ===`);
    if (si >= maxSheets) { filled.slice(0, 3).forEach((i) => parts.push(rowOut(sh.rows[i], i))); parts.push('…'); return; }
    const head = filled.filter((i) => i < headRows);
    const rest = filled.filter((i) => i >= headRows);
    const tail = rest.slice(-tailRows);
    const middle = rest.slice(0, Math.max(0, rest.length - tailRows));
    // Flik två och framåt: färre exempelrader (rubrikerna och summeringarna är det viktiga där).
    const n = si === 0 ? spread : Math.min(spread, 4);
    const picks = middle.length <= n ? middle : Array.from({ length: n }, (_, k) => middle[Math.floor((k * middle.length) / n)]);
    let last = -1;
    for (const i of [...head, ...picks, ...tail]) {
      if (last >= 0 && i > last + 1) parts.push(`… (${i - last - 1} rows not shown)`);
      parts.push(rowOut(sh.rows[i], i));
      last = i;
    }
  });
  return parts.filter(Boolean).join('\n');
}
