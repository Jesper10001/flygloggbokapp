// CSV-import och -export för crew-loggboken. Tolkningen (parseCrewCsv) och exporten (crewCsvText) är ren logik och
// testas av scripts/test-crew.cjs; fil-delarna (välja, läsa, dela) ligger längst ner.
//
// Importen känner igen kolumnnamn på engelska och svenska (Date/Datum, Aircraft/Typ, Night/Mörker, NVG, Marksman/
// Prickskytte, Live fire/Skarpskytte, Rappel/Firning, Fast rope, Formation/Förband …). Okända kolumner hamnar i
// remarks som "Kolumn: värde", så inget försvinner. Rader utan datum eller utan tid hoppas över och räknas.
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as XLSX from 'xlsx';
import { shareFileAsync } from './shareFile';
import type { CrewFlight, CrewFlightInput, CrewMember } from '../db/crew';

type Field = keyof CrewFlightInput | 'crew_names';

// Normaliserat kolumnnamn → fält.
const ALIASES: [Field, string[]][] = [
  ['date', ['date', 'datum', 'flightdate', 'dag']],
  ['aircraft_type', ['aircraft', 'aircrafttype', 'type', 'typ', 'luftfartyg', 'flygplanstyp', 'helikopter', 'hkp', 'model']],
  ['registration', ['registration', 'reg', 'registrering', 'tailnumber', 'tail', 'ident', 'individ']],
  ['dep_place', ['from', 'dep', 'departure', 'depplace', 'departureplace', 'avgång', 'avgang', 'från', 'fran']],
  ['arr_place', ['to', 'arr', 'arrival', 'arrplace', 'arrivalplace', 'ankomst', 'till', 'destination']],
  ['day_part', ['timeofday', 'daypart', 'tidpådygnet', 'dygnstid']],
  ['total_time', ['total', 'totaltime', 'flighttime', 'time', 'flygtid', 'tid', 'hours', 'timmar', 'blocktime', 'duration']],
  ['night', ['night', 'natt', 'nighttime', 'mörker', 'morker', 'darkness', 'mörkertid']],
  ['nvg', ['nvg', 'nvgtime', 'nvgtid', 'nightvision', 'mörkerglasögon', 'bv']],
  ['training', ['training', 'övning', 'ovning', 'utbildning', 'type of flight', 'flighttype']],
  ['formation', ['formation', 'förband', 'forband', 'förbandsflygning', 'forbandsflygning']],
  ['formation_pos', ['position', 'formationposition', 'leadwing', 'leadtrail', 'plats i förband', 'förbandsplats']],
  ['role', ['role', 'roll', 'function', 'funktion', 'crewrole', 'besättningsroll']],
  ['seat', ['seat', 'säte', 'sate', 'position i hkp', 'door', 'dörr']],
  ['marksman_rounds', ['marksman', 'marksmanrounds', 'marksmanshots', 'prickskytte', 'prickskytteskott', 'sniper', 'sniperrounds']],
  ['live_rounds', ['livefire', 'liverounds', 'livefirerounds', 'skarpskytte', 'skarpskott', 'skott', 'rounds', 'roundsfired', 'gunnery', 'doorgunnery', 'doorgunneryrounds', 'doorgun', 'dörrskytte']],
  ['hoist_operator', ['hoistoperator', 'hoistsoperator', 'hoists', 'hoist', 'winch', 'winchoperator', 'vinsch', 'vinschoperatör', 'vinschningar']],
  ['casevac', ['casevac', 'casevacpatients', 'dustoffcasevac']],
  ['medevac', ['medevac', 'medevacpatients', 'dustoffmedevac']],
  ['sling_loads', ['slingload', 'slingloads', 'slingloaddrops', 'sling', 'underhängande last', 'lastkrok']],
  ['bambi_drops', ['bambibucket', 'bambibucketdrops', 'bambi', 'bambidrops', 'waterbucket', 'vattenbombning', 'vattensäck']],
  ['hoist_swimmer', ['swimmer', 'rescueswimmer', 'hoistsrescueswimmer', 'hoistsswimmer', 'hoistswimmer', 'winchswimmer', 'simmare', 'räddningssimmare']],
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
  ['imc', ['instrument', 'imc', 'ifr', 'instrumenttime', 'instrumenttid']],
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
  ['remarks', ['remarks', 'anmärkning', 'anmarkning', 'notes', 'kommentar', 'comment']],
];
const norm = (s: string) => s.toLowerCase().replace(/[\s_\-./()]/g, '');
const ALIAS_MAP = new Map<string, Field>();
for (const [f, list] of ALIASES) for (const a of list) ALIAS_MAP.set(norm(a), f);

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

/** "1:25", "1.4", "1,4", "85 min" → decimaltimmar. */
export function parseHours(v: string): number {
  const s = (v || '').trim();
  if (!s) return 0;
  let m = /^(\d+):(\d{1,2})(?::\d{2})?$/.exec(s);
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  m = /^(\d+)\s*min$/i.exec(s);
  if (m) return Number(m[1]) / 60;
  const x = parseFloat(s.replace(',', '.'));
  return isNaN(x) ? 0 : x;
}

/** 2026-11-26, 26/11/2026, 26.11.2026, 2026/11/26, 26-11-26 → ISO. Tomt om det inte går. */
export function parseDate(v: string): string {
  const s = (v || '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}

// De nya fälten (2026-11-27) tomma; samma som CREW_EXTRA_ZERO i db/crew men här så att tolkningen saknar databasberoende.
const EXTRA = (): Pick<CrewFlightInput, 'imc' | 't_pax' | 't_troop' | 't_patrol' | 't_police' | 't_door' | 't_mks' | 't_rope' | 't_medical' | 't_sling' | 't_bambi' | 'door_blank' | 'mks_blank' | 'pass_kind'> => ({
  imc: 0, t_pax: 0, t_troop: 0, t_patrol: 0, t_police: 0, t_door: 0, t_mks: 0, t_rope: 0, t_medical: 0, t_sling: 0, t_bambi: 0, door_blank: 0, mks_blank: 0, pass_kind: '',
});
const TIME_FIELDS = ['imc', 't_pax', 't_troop', 't_patrol', 't_police', 't_door', 't_mks', 't_rope', 't_medical', 't_sling', 't_bambi'] as const;
const PASS_EN: Record<string, string> = { training: 'TRAINING', exercise: 'EXERCISE', operation: 'OPERATION', tasking: 'TASKING', instructor: 'INSTRUCTOR', student: 'STUDENT', check: 'CHECK',
  träning: 'TRAINING', övning: 'EXERCISE', insats: 'OPERATION', helibeg: 'TASKING', instruktör: 'INSTRUCTOR', elev: 'STUDENT', kontroll: 'CHECK' };

const yes = (v: string) => /^(1|y|yes|ja|j|x|true|sant|training|övning|ovning|utb|utbildning)$/i.test((v || '').trim());
const int = (v: string) => { const x = parseInt((v || '').replace(/\s/g, ''), 10); return isNaN(x) || x < 0 ? 0 : x; };

export type CrewCsvResult = { rows: CrewFlightInput[]; skipped: number; columns: { header: string; field: string }[] };

export function parseCrewCsv(text: string): CrewCsvResult {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (!lines.length) return { rows: [], skipped: 0, columns: [] };
  const first = lines[0];
  const delim = [';', '\t', ',', '|'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const headers = splitCsvLine(first, delim);
  const fields = headers.map((h) => ALIAS_MAP.get(norm(h)) ?? null);
  const columns = headers.map((h, i) => ({ header: h, field: fields[i] ?? 'remarks' }));
  const rows: CrewFlightInput[] = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line, delim);
    const r: CrewFlightInput = {
      date: '', aircraft_type: '', registration: '', dep_place: '', arr_place: '', total_time: 0, night: 0, nvg: 0, training: 0, formation: 0, formation_pos: '', formation_no: 0, formation_size: 0,
      role: '', seat: '', crew: '', marksman_rounds: 0, live_rounds: 0, rappels: 0, fast_ropes: 0, ladders: 0, fries: 0, ld_day: 0, ld_night: 0, ld_snow_day: 0, ld_snow_night: 0, ld_pin_day: 0, ld_pin_night: 0, hoist_operator: 0, hoist_swimmer: 0, casevac: 0, medevac: 0, sling_loads: 0, bambi_drops: 0, photo_uri: '', media_type: 'image', day_part: '', remarks: '', source: 'import', ...EXTRA(),
    };
    const extra: string[] = [];
    headers.forEach((h, i) => {
      const v = cells[i] ?? '';
      const f = fields[i];
      if (!v) return;
      switch (f) {
        case 'date': r.date = parseDate(v); break;
        case 'aircraft_type': r.aircraft_type = v.toUpperCase(); break;
        case 'registration': r.registration = v.toUpperCase(); break;
        case 'dep_place': r.dep_place = v.trim(); break;
        case 'arr_place': r.arr_place = v.trim(); break;
        case 'total_time': r.total_time = parseHours(v); break;
        case 'night': r.night = parseHours(v); break;
        case 'nvg': r.nvg = parseHours(v); break;
        case 'training': r.training = yes(v) ? 1 : 0; break;
        case 'formation': {
          const u = v.trim().toUpperCase();
          if (u === 'LEAD' || u === 'WING' || u === 'TRAIL') { r.formation = 1; r.formation_pos = u === 'LEAD' ? 'LEAD' : 'TRAIL'; } else r.formation = yes(v) ? 1 : 0;
          break;
        }
        case 'formation_pos': { const u = v.trim().toUpperCase(); if (u.startsWith('L')) r.formation_pos = 'LEAD'; else if (u.startsWith('W') || u.startsWith('T')) r.formation_pos = 'TRAIL'; break; }
        case 'role': r.role = v.trim().toUpperCase(); break;
        case 'seat': { const u = v.trim().toUpperCase(); r.seat = /^(L|LEFT|VÄNSTER|VANSTER|L DOOR|LEFT DOOR)$/.test(u) ? 'LEFT' : /^(R|RIGHT|HÖGER|HOGER|R DOOR|RIGHT DOOR)$/.test(u) ? 'RIGHT' : /^(M|MIDDLE|MITTEN|MITT|CABIN|KABIN)$/.test(u) ? 'MIDDLE' : /^(RAMP|RAMPEN)$/.test(u) ? 'RAMP' : u; break; }
        case 'marksman_rounds': r.marksman_rounds = int(v); break;
        case 'live_rounds': r.live_rounds = int(v); break;
        case 'rappels': r.rappels = int(v); break;
        case 'fast_ropes': r.fast_ropes = int(v); break;
        case 'ladders': r.ladders = int(v); break;
        case 'fries': r.fries = int(v); break;
        case 'ld_day': case 'ld_night': case 'ld_snow_day': case 'ld_snow_night': case 'ld_pin_day': case 'ld_pin_night': r[f] = int(v); break;
        case 'hoist_operator': r.hoist_operator = int(v); break;
        case 'hoist_swimmer': r.hoist_swimmer = int(v); break;
        case 'casevac': r.casevac = int(v); break;
        case 'medevac': r.medevac = int(v); break;
        case 'sling_loads': r.sling_loads = int(v); break;
        case 'bambi_drops': r.bambi_drops = int(v); break;
        case 'crew_names': {
          // "Lindqvist (PIC); Berg (CP)" — semikolon eller | mellan namnen, annars komma.
          const parts = /[;|]/.test(v) ? v.split(/[;|]/) : v.split(',');
          const crew: CrewMember[] = parts.map((p) => p.trim()).filter(Boolean).map((p) => {
            const m = /^(.*?)\s*\((\w+)\)$/.exec(p);
            return m ? { name: m[1], seat: m[2].toUpperCase() } : { name: p, seat: '' };
          });
          r.crew = crew.length ? JSON.stringify(crew) : '';
          break;
        }
        case 'day_part': { const u = v.trim().toUpperCase(); r.day_part = ['MORNING', 'FORENOON', 'AFTERNOON', 'NIGHT'].includes(u) ? u : /^(MORGON)/.test(u) ? 'MORNING' : /^(FÖRMIDDAG|FORMIDDAG)/.test(u) ? 'FORENOON' : /^(EFTERMIDDAG)/.test(u) ? 'AFTERNOON' : /^(NATT|KVÄLL|KVALL)/.test(u) ? 'NIGHT' : ''; break; }
        case 'remarks': r.remarks = v; break;
        case 'imc': case 't_pax': case 't_troop': case 't_patrol': case 't_police': case 't_door': case 't_mks': case 't_rope': case 't_medical': case 't_sling': case 't_bambi': r[f] = parseHours(v); break;
        case 'door_blank': case 'mks_blank': r[f] = yes(v) || /^(blank|lös|los)$/i.test(v.trim()) ? 1 : 0; break;
        case 'pass_kind': r.pass_kind = PASS_EN[v.trim().toLowerCase()] ?? ''; break;
        default: extra.push(`${h}: ${v}`);
      }
    });
    if (r.formation_pos && !r.formation) r.formation = 1;
    if (r.night > r.total_time) r.night = r.total_time;
    if (r.nvg > r.total_time) r.nvg = r.total_time;
    for (const k of TIME_FIELDS) if (r[k] > r.total_time) r[k] = r.total_time;
    if (r.pass_kind) r.training = ['OPERATION', 'TASKING'].includes(r.pass_kind) ? 0 : 1;
    if (extra.length) r.remarks = [r.remarks, ...extra].filter(Boolean).join(' | ');
    if (!r.date || !(r.total_time > 0)) { skipped++; continue; }
    rows.push(r);
  }
  return { rows, skipped, columns };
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
// En uppdragsspecialists egen Excel-mall: en flik per period, rubrikraden innehåller "TOTAL HKP TID", direkt under
// den tre summeringsrader (Total tid, Från <år>, Övning/Uppdrag/Pass) och sedan ett pass per rad. Tom datumcell =
// samma datum som raden ovanför. Kolumnen efter datumet är passets namn. Tider i decimaltimmar.
// Kontrollen: summan av passen per flik ska vara lika med fliken egen periodrad (Övning/Uppdrag/Pass). "Från <år>"
// är timmar från tiden före filen; de finns inte som pass och redovisas bara.
// Tolkningar (användarbeslut): HKP-skytt = högerskytt (dörrskytte höger), TRUPP & PAX = tid (aldrig längre än passet),
// Helibeg = beställning (TASKING), Brandbalja = Bambi bucket, initialerna i BFH/STM/TIF-US = callsigns.
export type FtuSheet = { name: string; rows: unknown[][] };
export type FtuResult = {
  rows: CrewFlightInput[];
  sheets: { name: string; flights: number; hours: number; fileHours: number }[]; // fileHours = flikens periodrad
  broughtForward: number;  // "Från <år>" i den äldsta fliken: timmar före filens första pass
  // Samma rad fält för fält (nycklar = db/crewBackfill CrewBackfill) och farkosttypen med flest timmar, för backfill.
  broughtForwardValues: Record<string, number> | null;
  broughtForwardType: string;
  sameDay: number;         // pass som ärvde datumet från raden ovanför
  capped: number;          // tider längre än passet som kortades
  callsigns: number;       // unika callsigns i besättningskolumnerna
  uavRows: number;         // rader i en UAV-flik (drönarflygningar, importeras inte här)
};
const low = (v: unknown) => String(v ?? '').trim().toLowerCase();
const numOf = (v: unknown) => { if (typeof v === 'number') return v; const x = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(x) ? 0 : x; };
/** Excel-datum (serienummer), Date eller text → ISO. */
function ftuDate(v: unknown): string {
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const s = String(v ?? '').trim();
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s); // Excel-exportens m/d/yy
  if (us) { const y = us[3].length === 2 ? `20${us[3]}` : us[3]; return `${y}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`; }
  return parseDate(s);
}
const FTU_TIME: Record<string, 't_police' | 't_troop' | 't_patrol' | 't_pax' | 't_medical' | 't_bambi' | 't_sling' | 'imc' | 't_mks' | 't_door' | 'nvg'> = {
  polis: 't_police', trupptransport: 't_troop', patrull: 't_patrol', paxtransport: 't_pax', sjukvård: 't_medical', brandbalja: 't_bambi',
  hänglast: 't_sling', instrument: 'imc', prickskyte: 't_mks', prickskytte: 't_mks', dörrskytte: 't_door', nvg: 'nvg',
};
const FTU_KIND: [RegExp, string][] = [[/^träning/, 'TRAINING'], [/^instruktör/, 'INSTRUCTOR'], [/^elev/, 'STUDENT'], [/^kontroll/, 'CHECK'], [/^helibeg/, 'TASKING'], [/^insats/, 'OPERATION'], [/^övning/, 'EXERCISE']];

export function parseFtuWorkbook(sheets: FtuSheet[]): FtuResult | null {
  const out: FtuResult = { rows: [], sheets: [], broughtForward: 0, broughtForwardValues: null, broughtForwardType: '', sameDay: 0, capped: 0, callsigns: 0, uavRows: 0 };
  const callsigns = new Set<string>();
  let oldestFirst = '';
  for (const sh of sheets) {
    const hi = sh.rows.slice(0, 12).findIndex((r) => (r || []).some((c) => low(c) === 'total hkp tid'));
    if (hi < 0) {
      // UAV-fliken: rubriken "MRPAS" och datumrader (yymmdd) under. Räknas bara.
      if (sh.rows.slice(0, 6).some((r) => (r || []).some((c) => low(c) === 'mrpas'))) out.uavRows += sh.rows.filter((r) => /^\d{6}$/.test(String((r || [])[0] ?? (r || [])[1] ?? '').trim()) || /^\d{6}$/.test(String((r || [])[1] ?? '').trim())).length;
      continue;
    }
    const H = (sh.rows[hi] || []).map(low);
    const col = (name: string) => H.indexOf(name);
    const ti = col('total hkp tid');
    const types = H.map((h, i) => (/^hkp\s*\d+/.test(h) && i < ti ? i : -1)).filter((i) => i >= 0);
    // Lessons learned står i en rad under rubriken, i kolumnen efter besättningen.
    let li = -1;
    for (const r of sh.rows.slice(hi, hi + 6)) { const j = (r || []).findIndex((c) => /^lessons learned/i.test(String(c ?? '').trim())); if (j >= 0) { li = j; break; } }
    let fileHours = 0, hours = 0, flights = 0, lastDate = '';
    for (let ri = hi + 1; ri < sh.rows.length; ri++) {
      const r = sh.rows[ri] || [];
      const label = low(r[1]);
      if (/^total tid/.test(label)) continue;
      if (/^från /.test(label)) {
        if (!oldestFirst || sh.name < oldestFirst) {
          oldestFirst = sh.name;
          out.broughtForward = numOf(r[ti]);
          // Raden fält för fält (samma tolkning som passen; TRUPP & PAX räknas inte, den överlappar Pax/Trupp).
          const v = (h: string) => numOf(r[col(h)]);
          const t: Record<string, number> = { total: numOf(r[ti]) };
          H.forEach((h, i) => { const k = FTU_TIME[h]; if (k && i !== ti && numOf(r[i]) > 0) t[k] = numOf(r[i]); });
          t.door_live = Math.round(v('vänsterskytt') + v('högerskytt') + v('hkp-skytt'));
          t.mks_live = Math.round(v('psk-skytt'));
          t.door_blank = Math.round(v('lösammo'));
          t.bambi_drops = Math.round(v('bb-cykler'));
          t.sling_loads = Math.round(v('hänglastcykel'));
          t.hoist_operator = Math.round(v('vinsch'));
          out.broughtForwardValues = t.total > 0 ? t : null;
          let bt = 0; out.broughtForwardType = '';
          for (const i of types) { const x = numOf(r[i]); if (x > bt) { bt = x; out.broughtForwardType = String(sh.rows[hi][i]).trim().toUpperCase(); } }
        }
        continue;
      }
      if (/^övning\/uppdrag\/pass/.test(label)) { fileHours = numOf(r[ti]); continue; }
      const total = numOf(r[ti]);
      if (!(total > 0)) continue;
      let date = ftuDate(r[0]);
      if (!date) { date = lastDate; if (date) out.sameDay++; }
      if (!date) continue;
      lastDate = date;
      const f: CrewFlightInput = {
        date, aircraft_type: '', registration: '', dep_place: '', arr_place: '', total_time: total, night: 0, nvg: 0, training: 0, formation: 0, formation_pos: '', formation_no: 0, formation_size: 0,
        role: 'MS', seat: '', crew: '', marksman_rounds: 0, live_rounds: 0, rappels: 0, fast_ropes: 0, ladders: 0, fries: 0, ld_day: 0, ld_night: 0, ld_snow_day: 0, ld_snow_night: 0, ld_pin_day: 0, ld_pin_night: 0,
        hoist_operator: 0, hoist_swimmer: 0, casevac: 0, medevac: 0, sling_loads: 0, bambi_drops: 0, photo_uri: '', media_type: 'image', day_part: '', remarks: '', source: 'import', ...EXTRA(),
      };
      // Farkosten: kolumnen med tid (största om flera).
      let best = 0;
      for (const i of types) { const v = numOf(r[i]); if (v > best) { best = v; f.aircraft_type = String(sh.rows[hi][i]).trim().toUpperCase(); } }
      const cap = (v: number) => { if (v > total + 0.001) { out.capped++; return total; } return v; };
      H.forEach((h, i) => { const k = FTU_TIME[h]; if (k && i !== ti) { const v = numOf(r[i]); if (v > 0) f[k] = cap(v); } });
      // TRUPP & PAX är tid med folk ombord: läggs som Pax när filen saknar annan transporttid.
      const tp = numOf(r[col('trupp & pax')]);
      if (tp > 0 && !(f.t_pax + f.t_troop + f.t_patrol + f.t_police)) f.t_pax = cap(tp);
      else if (tp > total + 0.001) out.capped++;
      // Passets syfte: kolumnen med störst tid.
      let kb = 0;
      H.forEach((h, i) => { const k = FTU_KIND.find(([re]) => re.test(h)); const v = numOf(r[i]); if (k && v > kb) { kb = v; f.pass_kind = k[1]; } });
      f.training = f.pass_kind ? (['OPERATION', 'TASKING'].includes(f.pass_kind) ? 0 : 1) : 0;
      // Säte: Vänster bak / Höger bak.
      const vl = numOf(r[col('vänster bak')]), vh = numOf(r[col('höger bak')]);
      if (vl > 0 || vh > 0) f.seat = vl >= vh ? 'LEFT' : 'RIGHT';
      // Skott: vänster-/högerskytt och HKP-skytt (= höger) är dörrskytte, PSK-skytt prickskytte, lösammo lösa skott.
      const left = numOf(r[col('vänsterskytt')]), right = numOf(r[col('högerskytt')]) + numOf(r[col('hkp-skytt')]);
      f.live_rounds = Math.round(left + right);
      if (!f.seat && (left || right)) f.seat = left >= right ? 'LEFT' : 'RIGHT';
      f.marksman_rounds = Math.round(numOf(r[col('psk-skytt')]));
      const blank = Math.round(numOf(r[col('lösammo')]));
      const notes: string[] = [];
      if (blank > 0) {
        if (!f.live_rounds) { f.live_rounds = blank; f.door_blank = 1; } else if (!f.marksman_rounds) { f.marksman_rounds = blank; f.mks_blank = 1; } else notes.push(`Blank rounds: ${blank}`);
      }
      f.bambi_drops = Math.round(numOf(r[col('bb-cykler')]));
      f.sling_loads = Math.round(numOf(r[col('hänglastcykel')]));
      f.hoist_operator = Math.round(numOf(r[col('vinsch')]));
      const reg = r[col('flygmaskin')];
      if (reg !== undefined && String(reg).trim()) f.registration = String(reg).trim().toUpperCase();
      // Besättningen: BFH = PIC, STM = SIC, TIF/US = MS; flera initialer med snedstreck.
      const crew: CrewMember[] = [];
      ([['tif/us', 'MS'], ['bfh', 'PIC'], ['stm', 'SIC']] as const).forEach(([h, seat]) => {
        const v = String(r[col(h)] ?? '').trim();
        if (col(h) < 0 || !v) return;
        v.split('/').map((x) => x.trim().toUpperCase()).filter(Boolean).forEach((name) => { crew.push({ name, seat }); callsigns.add(name); });
      });
      f.crew = crew.length ? JSON.stringify(crew) : '';
      const name = String(r[1] ?? '').trim();
      const lesson = li >= 0 ? String(r[li] ?? '').trim() : '';
      f.remarks = [name, lesson, ...notes].filter(Boolean).join(' · ');
      out.rows.push(f);
      hours += total; flights++;
    }
    out.sheets.push({ name: sh.name, flights, hours, fileHours });
  }
  if (!out.rows.length) return null;
  out.callsigns = callsigns.size;
  return out;
}

// ── Filer ───────────────────────────────────────────────────────────────────

/** Välj och läs en CSV- eller Excel-fil. null = avbrutet. En Excel-fil i Flygtidsuppföljningens form tolkas
 *  dessutom flik för flik (ftu); annars används första fliken som CSV. */
export async function pickCrewFile(): Promise<{ name: string; text: string; ftu?: FtuResult | null } | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/plain', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '*/*'], copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  const name = a.name ?? 'import';
  if (/\.xlsx?$/i.test(name)) {
    const b64 = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 });
    const wb = XLSX.read(b64, { type: 'base64' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const ftu = parseFtuWorkbook(wb.SheetNames.map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }) as unknown[][] })));
    return { name, text: ws ? XLSX.utils.sheet_to_csv(ws) : '', ftu };
  }
  return { name, text: await FileSystem.readAsStringAsync(a.uri) };
}

export async function shareCrewCsv(text: string): Promise<void> {
  const uri = `${FileSystem.cacheDirectory}Blades-crew-logbook-${new Date().toISOString().slice(0, 10)}.csv`;
  await FileSystem.writeAsStringAsync(uri, text);
  await shareFileAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Export crew logbook' });
}
