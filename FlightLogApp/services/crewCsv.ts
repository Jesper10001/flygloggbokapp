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
      role: '', seat: '', crew: '', marksman_rounds: 0, live_rounds: 0, rappels: 0, fast_ropes: 0, ladders: 0, fries: 0, ld_day: 0, ld_night: 0, ld_snow_day: 0, ld_snow_night: 0, ld_pin_day: 0, ld_pin_night: 0, hoist_operator: 0, hoist_swimmer: 0, casevac: 0, medevac: 0, sling_loads: 0, bambi_drops: 0, photo_uri: '', media_type: 'image', day_part: '', remarks: '', source: 'import',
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
        default: extra.push(`${h}: ${v}`);
      }
    });
    if (r.formation_pos && !r.formation) r.formation = 1;
    if (r.night > r.total_time) r.night = r.total_time;
    if (r.nvg > r.total_time) r.nvg = r.total_time;
    if (extra.length) r.remarks = [r.remarks, ...extra].filter(Boolean).join(' | ');
    if (!r.date || !(r.total_time > 0)) { skipped++; continue; }
    rows.push(r);
  }
  return { rows, skipped, columns };
}

const HEAD = ['Date', 'Aircraft', 'Registration', 'From', 'To', 'Total', 'Night', 'NVG', 'Training', 'Formation', 'Position', 'Role', 'Seat',
  'Marksman rounds', 'Door gunnery rounds', 'Rappels', 'Fast ropes', 'Ladder', 'FRIES', 'Landings day', 'Landings night', 'Snow day', 'Snow night', 'Pinnacle day', 'Pinnacle night', 'Hoists (operator)', 'Hoists (rescue swimmer)', 'CASEVAC patients', 'MEDEVAC patients', 'Sling load drops', 'Bambi bucket drops', 'Time of day', 'Crew', 'Remarks'];
const cell = (v: string | number) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const hm = (h: number) => { const t = Math.round((Number(h) || 0) * 60); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

export function crewCsvText(flights: CrewFlight[], parseCrewFn: (j: string) => CrewMember[]): string {
  const lines = [HEAD.join(',')];
  for (const f of [...flights].sort((a, b) => a.date.localeCompare(b.date))) {
    const crew = parseCrewFn(f.crew).map((m) => (m.seat ? `${m.name} (${m.seat})` : m.name)).join('; ');
    lines.push([f.date, f.aircraft_type, f.registration, f.dep_place ?? '', f.arr_place ?? '', hm(f.total_time), hm(f.night), hm(f.nvg), f.training ? 'Yes' : 'No',
      f.formation ? 'Yes' : 'No', f.formation_pos, f.role, f.seat, f.marksman_rounds, f.live_rounds, f.rappels, f.fast_ropes, f.ladders || 0, f.fries || 0, f.ld_day || 0, f.ld_night || 0, f.ld_snow_day || 0, f.ld_snow_night || 0, f.ld_pin_day || 0, f.ld_pin_night || 0, f.hoist_operator || 0, f.hoist_swimmer || 0, f.casevac || 0, f.medevac || 0, f.sling_loads || 0, f.bambi_drops || 0, f.day_part ? f.day_part.charAt(0) + f.day_part.slice(1).toLowerCase() : '', crew, f.remarks]
      .map(cell).join(','));
  }
  return lines.join('\n');
}

// ── Filer ───────────────────────────────────────────────────────────────────

/** Välj och läs en CSV- eller Excel-fil. null = avbrutet. */
export async function pickCrewFile(): Promise<{ name: string; text: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/plain', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '*/*'], copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  const name = a.name ?? 'import';
  if (/\.xlsx?$/i.test(name)) {
    const b64 = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 });
    const wb = XLSX.read(b64, { type: 'base64' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return { name, text: ws ? XLSX.utils.sheet_to_csv(ws) : '' };
  }
  return { name, text: await FileSystem.readAsStringAsync(a.uri) };
}

export async function shareCrewCsv(text: string): Promise<void> {
  const uri = `${FileSystem.cacheDirectory}Blades-crew-logbook-${new Date().toISOString().slice(0, 10)}.csv`;
  await FileSystem.writeAsStringAsync(uri, text);
  await shareFileAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Export crew logbook' });
}
