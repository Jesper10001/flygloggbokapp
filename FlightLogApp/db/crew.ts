// Crew-loggboken (helikopterbesättning): flygningar i egen tabell crew_flights (db/database.ts).
// Statistiken räknas i utils/crewStats.ts (ren logik, testas av scripts/test-crew.cjs).
import { getDatabase } from './database';
import { computeStressHours, loadDailyHours, type StressHours } from './stress';

export type CrewMember = { name: string; seat: string };

export type CrewFlight = {
  id: number;
  date: string;
  aircraft_type: string;
  registration: string;
  dep_place: string;     // avgång som den skrevs (ICAO/IATA/fritext), '' = ej angiven
  arr_place: string;     // ankomst, samma format
  total_time: number;
  night: number;
  nvg: number;
  training: number;      // 1 = övning/utbildning, 0 = skarp flygning
  formation: number;     // 1 = förbandsflygning
  formation_pos: string; // 'LEAD' | 'TRAIL' | '' (äldre 'WING' = TRAIL)
  formation_no: number;  // din plats i förbandet, 1 = lead, upp till 20; 0 = okänt
  formation_size: number; // antal helikoptrar i förbandet (väljs inte längre, äldre flygningar 2–4); 0 = okänt
  role: string;          // din roll: CC, DG, MKS, HOIST, LM, OTHER
  seat: string;          // ditt säte: LEFT, RIGHT, CABIN, RAMP, COCKPIT
  crew: string;          // JSON: CrewMember[]
  marksman_rounds: number;
  live_rounds: number;
  rappels: number;
  fast_ropes: number;
  ladders: number;        // Rope: stege (ladder)
  fries: number;          // Rope: FRIES
  ld_day: number; ld_night: number;           // landningar dag / mörker
  ld_snow_day: number; ld_snow_night: number; // varav snö
  ld_pin_day: number; ld_pin_night: number;   // varav stöttning (pinnacle)
  hoist_operator: number; // vinschningar du körde
  hoist_swimmer: number;  // gånger du själv vinschades (rescue swimmer)
  casevac: number;        // Dust off: patienter CASEVAC
  medevac: number;        // Dust off: patienter MEDEVAC
  sling_loads: number;    // Cargo: drops med sling load
  bambi_drops: number;    // Cargo: drops med Bambi bucket
  photo_uri: string;      // bild/video (fil i dokumentmappen crew_media/), '' = ingen
  media_type: string;     // 'image' | 'video'
  day_part: string;       // 'MORNING' | 'FORENOON' | 'AFTERNOON' | 'NIGHT' | '' (när på dygnet; ordnar pass samma dag)
  // Uppdragstid i decimaltimmar (2026-11-27): var och en högst total_time, får överlappa varandra.
  imc: number;            // instrumenttid (villkor, som night/nvg)
  t_pax: number; t_troop: number; t_patrol: number; t_police: number; // Transport
  t_door: number; t_mks: number;   // Skytte: dörrskytte, prickskytte
  t_rope: number;                  // Firning (rappel, fast rope, ladder, FRIES) som del av passet
  t_medical: number;               // Sjuktransport (även utan patient)
  t_sling: number; t_bambi: number; // Last: hänglast, brandbalja
  door_blank: number; mks_blank: number; // 1 = skotten var lös ammunition
  pass_kind: string;      // TRAINING | EXERCISE | OPERATION | TASKING | INSTRUCTOR | STUDENT | CHECK | ''
  remarks: string;
  source: string;        // 'manual' | 'import'
  created_at?: string;
  updated_at?: string;
};

export type CrewFlightInput = Omit<CrewFlight, 'id' | 'created_at' | 'updated_at'>;

/** Uppdragstiderna (decimaltimmar), i samma ordning som i Log flight. */
export const MISSION_TIME_COLS = ['t_pax', 't_troop', 't_patrol', 't_police', 't_door', 't_mks', 't_rope', 't_medical', 't_sling', 't_bambi'] as const;
export type MissionTimeCol = typeof MISSION_TIME_COLS[number];
/** Tomma värden för de nya fälten (CSV-importen och andra som bygger en rad från grunden). */
export const CREW_EXTRA_ZERO = {
  imc: 0, t_pax: 0, t_troop: 0, t_patrol: 0, t_police: 0, t_door: 0, t_mks: 0, t_rope: 0, t_medical: 0, t_sling: 0, t_bambi: 0,
  door_blank: 0, mks_blank: 0, pass_kind: '',
};
/** En tom crew-rad (alla fält noll/tomma); källan anges av den som skapar raden. */
export const emptyCrewFlight = (): CrewFlightInput => ({
  date: '', aircraft_type: '', registration: '', dep_place: '', arr_place: '', total_time: 0, night: 0, nvg: 0, training: 0, formation: 0, formation_pos: '', formation_no: 0, formation_size: 0,
  role: '', seat: '', crew: '', marksman_rounds: 0, live_rounds: 0, rappels: 0, fast_ropes: 0, ladders: 0, fries: 0, ld_day: 0, ld_night: 0, ld_snow_day: 0, ld_snow_night: 0, ld_pin_day: 0, ld_pin_night: 0,
  hoist_operator: 0, hoist_swimmer: 0, casevac: 0, medevac: 0, sling_loads: 0, bambi_drops: 0, photo_uri: '', media_type: 'image', day_part: '', remarks: '', source: 'manual', ...CREW_EXTRA_ZERO,
});
/** Syften där passet räknas som övning (training = 1); Insats och Helibeg är skarpa. */
export const isTrainingKind = (k: string) => ['TRAINING', 'EXERCISE', 'INSTRUCTOR', 'STUDENT', 'CHECK'].includes(k);

const COLS = ['date', 'aircraft_type', 'registration', 'dep_place', 'arr_place', 'total_time', 'night', 'nvg', 'training', 'formation', 'formation_pos', 'formation_no', 'formation_size',
  'role', 'seat', 'crew', 'marksman_rounds', 'live_rounds', 'rappels', 'fast_ropes', 'ladders', 'fries', 'ld_day', 'ld_night', 'ld_snow_day', 'ld_snow_night', 'ld_pin_day', 'ld_pin_night', 'hoist_operator', 'hoist_swimmer', 'casevac', 'medevac', 'sling_loads', 'bambi_drops', 'photo_uri', 'media_type', 'day_part', 'remarks', 'source',
  ...MISSION_TIME_COLS, 'imc', 'door_blank', 'mks_blank', 'pass_kind'] as const;

const NUM = new Set([...MISSION_TIME_COLS, 'imc', 'door_blank', 'mks_blank', 'total_time', 'night', 'nvg', 'training', 'formation', 'formation_no', 'formation_size', 'marksman_rounds', 'live_rounds', 'rappels', 'fast_ropes', 'ladders', 'fries', 'ld_day', 'ld_night', 'ld_snow_day', 'ld_snow_night', 'ld_pin_day', 'ld_pin_night', 'hoist_operator', 'hoist_swimmer', 'casevac', 'medevac', 'sling_loads', 'bambi_drops']);
// Värdena i kolumnordning: tal blir tal (0 om saknas), text blir text ('' om saknas).
const values = (f: CrewFlightInput) => COLS.map((c) => {
  const v = (f as any)[c];
  return NUM.has(c) ? (Number(v) || 0) : (v == null ? '' : String(v));
});

export function parseCrew(json: string): CrewMember[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((m) => m && typeof m.name === 'string').map((m) => ({ name: m.name, seat: String(m.seat ?? '') })) : [];
  } catch { return []; }
}

export async function getCrewFlights(): Promise<CrewFlight[]> {
  const db = await getDatabase();
  // Nyast först; samma dag ordnas efter när på dygnet (natt sist på dagen = överst), sedan inmatningsordning.
  return db.getAllAsync<CrewFlight>(`SELECT * FROM crew_flights ORDER BY date DESC,
    CASE day_part WHEN 'NIGHT' THEN 4 WHEN 'AFTERNOON' THEN 3 WHEN 'FORENOON' THEN 2 WHEN 'MORNING' THEN 1 ELSE 0 END DESC, id DESC`);
}

export async function getCrewFlight(id: number): Promise<CrewFlight | null> {
  const db = await getDatabase();
  return db.getFirstAsync<CrewFlight>(`SELECT * FROM crew_flights WHERE id = ?`, [id]);
}

export async function insertCrewFlight(f: CrewFlightInput): Promise<number> {
  const db = await getDatabase();
  const r = await db.runAsync(
    `INSERT INTO crew_flights (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`,
    values(f),
  );
  return r.lastInsertRowId;
}

// Ändringsloggen (Settings → Change log, 2026-11-27): ett värde som text så som det visas, tider i h:mm.
const AUDIT_SKIP = new Set(['photo_uri', 'media_type', 'source']);
const HOUR_COLS = new Set(['total_time', 'night', 'nvg', 'imc', 't_pax', 't_troop', 't_patrol', 't_police', 't_door', 't_mks', 't_rope', 't_medical', 't_sling', 't_bambi']);
const auditText = (col: string, v: unknown): string => {
  if (v == null || v === '') return '';
  if (HOUR_COLS.has(col)) { const m = Math.round((Number(v) || 0) * 60); return m ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : ''; }
  if (col === 'crew') { try { return (JSON.parse(String(v)) as CrewMember[]).map((c) => (c.seat ? `${c.name} (${c.seat})` : c.name)).join(', '); } catch { return String(v); } }
  if (typeof v === 'number') return v ? String(Math.round(v * 100) / 100) : '';
  return String(v);
};

export async function updateCrewFlight(id: number, f: CrewFlightInput): Promise<void> {
  const db = await getDatabase();
  const before = await db.getFirstAsync<Record<string, unknown>>(`SELECT * FROM crew_flights WHERE id = ?`, [id]).catch(() => null);
  if (before) {
    const vals = values(f);
    for (let i = 0; i < COLS.length; i++) {
      const c = COLS[i];
      if (AUDIT_SKIP.has(c)) continue;
      const o = auditText(c, before[c]), n = auditText(c, vals[i]);
      if (o !== n) await db.runAsync(`INSERT INTO crew_audit_log (flight_id, field_name, old_value, new_value) VALUES (?, ?, ?, ?)`, [id, c, o || null, n || null]).catch(() => {});
    }
  }
  await db.runAsync(
    `UPDATE crew_flights SET ${COLS.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [...values(f), id],
  );
}

export async function deleteCrewFlight(id: number): Promise<void> {
  const db = await getDatabase();
  const f = await db.getFirstAsync<CrewFlight>(`SELECT * FROM crew_flights WHERE id = ?`, [id]).catch(() => null);
  if (f) {
    const what = [f.date, f.aircraft_type, auditText('total_time', f.total_time)].filter(Boolean).join(' · ');
    await db.runAsync(`INSERT INTO crew_audit_log (flight_id, field_name, old_value, new_value, reason) VALUES (?, 'flight', ?, NULL, 'Deleted')`, [id, what]).catch(() => {});
  }
  await db.runAsync(`DELETE FROM crew_flights WHERE id = ?`, [id]);
}

export type CrewAuditEntry = { id: number; flight_id: number; field_name: string; old_value: string | null; new_value: string | null; reason: string | null; changed_at: string;
  date?: string; aircraft_type?: string; dep_place?: string; arr_place?: string };
/** Senaste ändringarna (Settings → Change log), nyast först. Raderade flygningar saknar datum ur tabellen. */
export async function getCrewAuditLog(): Promise<CrewAuditEntry[]> {
  const db = await getDatabase();
  return db.getAllAsync<CrewAuditEntry>(
    `SELECT a.*, f.date, f.aircraft_type, f.dep_place, f.arr_place FROM crew_audit_log a
     LEFT JOIN crew_flights f ON f.id = a.flight_id ORDER BY a.changed_at DESC, a.id DESC LIMIT 500`);
}

/** Flera flygningar i en transaktion (CSV-importen). */
export async function insertCrewFlights(rows: CrewFlightInput[]): Promise<number> {
  const db = await getDatabase();
  let n = 0;
  await db.withTransactionAsync(async () => {
    for (const f of rows) {
      await db.runAsync(
        `INSERT INTO crew_flights (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`,
        values(f),
      );
      n++;
    }
  });
  return n;
}

export async function getCrewFlightCount(): Promise<number> {
  const db = await getDatabase();
  const r = await db.getFirstAsync<{ c: number }>(`SELECT COUNT(*) AS c FROM crew_flights`);
  return r?.c ?? 0;
}

/** Underlag för dashboardens Flight load, samma beräkning som pilot- och drönarläget. */
export function getCrewStressHours(): Promise<StressHours> {
  return computeStressHours('crew_flights', "source != 'backfill'");
}
export function getCrewStressDaily(): Promise<Record<string, number>> {
  return loadDailyHours('crew_flights', "source != 'backfill'");
}

/** Antal importerade flygningar (Settings → "Remove imported flights"). */
export async function getImportedCrewCount(): Promise<number> {
  const db = await getDatabase();
  const r = await db.getFirstAsync<{ c: number }>(`SELECT COUNT(*) AS c FROM crew_flights WHERE source = 'import'`);
  return r?.c ?? 0;
}
export async function deleteImportedCrewFlights(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(`DELETE FROM crew_flights WHERE source = 'import'`);
}

/** Raderar en hel import (Imported data, 2026-11-29): passen med de här id:na, i en transaktion. Ändringsloggen får en
 *  rad per import (inte per pass), som pilotens "Delete import". */
export async function deleteCrewFlightsByIds(ids: number[], note = ''): Promise<void> {
  if (!ids.length) return;
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < ids.length; i += 400) {
      const part = ids.slice(i, i + 400);
      await db.runAsync(`DELETE FROM crew_flights WHERE id IN (${part.map(() => '?').join(', ')})`, part);
    }
    await db.runAsync(`INSERT INTO crew_audit_log (flight_id, field_name, old_value, new_value, reason) VALUES (0, 'import', ?, NULL, 'Deleted import')`,
      [note || `${ids.length} flights`]).catch(() => {});
  });
}
