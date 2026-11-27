// Backfill för crew-loggboken (2026-11-27, som pilotens db/backfill.ts): tidigare erfarenhet som klumpsumma per fält.
// Lagras som SYNLIGA rader i crew_flights med source = 'backfill' och remarks "Blades previous experience", daterade
// dagen före första riktiga crew-flygningen. Raderna är själva källan (ingen settings-JSON): statistiken räknar dem i
// totalerna men aldrig i år/perioder/antal flygningar/profiler (utils/crewStats), Flight load hoppar över dem (db/crew).
// En rad bär lösa skott separat (door_blank/mks_blank = 1), eftersom en rad bara kan ha ett läge per skyttedel.
import { getDatabase } from './database';
import { emptyCrewFlight, insertCrewFlight, type CrewFlight, type CrewFlightInput } from './crew';

export const CREW_BF_REMARK = 'Blades previous experience';

export type CrewBackfill = {
  total: number; night: number; nvg: number; imc: number;
  t_pax: number; t_troop: number; t_patrol: number; t_police: number;
  t_door: number; t_mks: number; t_rope: number; t_medical: number; t_sling: number; t_bambi: number;
  door_live: number; door_blank: number; mks_live: number; mks_blank: number;
  rappels: number; fast_ropes: number; ladders: number; fries: number;
  hoist_operator: number; hoist_swimmer: number; casevac: number; medevac: number;
  sling_loads: number; bambi_drops: number;
  ld_day: number; ld_night: number; ld_snow_day: number; ld_snow_night: number; ld_pin_day: number; ld_pin_night: number;
};
export type CrewBackfillKey = keyof CrewBackfill;
export const ZERO_CREW_BACKFILL: CrewBackfill = {
  total: 0, night: 0, nvg: 0, imc: 0, t_pax: 0, t_troop: 0, t_patrol: 0, t_police: 0, t_door: 0, t_mks: 0, t_rope: 0, t_medical: 0, t_sling: 0, t_bambi: 0,
  door_live: 0, door_blank: 0, mks_live: 0, mks_blank: 0, rappels: 0, fast_ropes: 0, ladders: 0, fries: 0, hoist_operator: 0, hoist_swimmer: 0,
  casevac: 0, medevac: 0, sling_loads: 0, bambi_drops: 0, ld_day: 0, ld_night: 0, ld_snow_day: 0, ld_snow_night: 0, ld_pin_day: 0, ld_pin_night: 0,
};
// Fält som heter likadant på raden (allt utom total och skotten).
const SAME: CrewBackfillKey[] = ['night', 'nvg', 'imc', 't_pax', 't_troop', 't_patrol', 't_police', 't_door', 't_mks', 't_rope', 't_medical', 't_sling', 't_bambi',
  'rappels', 'fast_ropes', 'ladders', 'fries', 'hoist_operator', 'hoist_swimmer', 'casevac', 'medevac', 'sling_loads', 'bambi_drops',
  'ld_day', 'ld_night', 'ld_snow_day', 'ld_snow_night', 'ld_pin_day', 'ld_pin_night'];

/** Summan av en uppsättning crew-rader i backfillens fält (används för "Logged" och för att läsa backfillen). */
export function sumCrewFields(rows: Pick<CrewFlight, 'total_time' | 'live_rounds' | 'marksman_rounds' | 'door_blank' | 'mks_blank'>[]): CrewBackfill {
  const o = { ...ZERO_CREW_BACKFILL };
  for (const r of rows as any[]) {
    o.total += Number(r.total_time) || 0;
    for (const k of SAME) o[k] += Number(r[k]) || 0;
    if (r.door_blank) o.door_blank += Number(r.live_rounds) || 0; else o.door_live += Number(r.live_rounds) || 0;
    if (r.mks_blank) o.mks_blank += Number(r.marksman_rounds) || 0; else o.mks_live += Number(r.marksman_rounds) || 0;
  }
  return o;
}

/** Dagen före första riktiga crew-flygningen; idag om loggboken är tom. */
async function bfDate(): Promise<string> {
  const db = await getDatabase();
  const r = await db.getFirstAsync<{ d: string | null }>(`SELECT MIN(date) AS d FROM crew_flights WHERE source != 'backfill' AND date != ''`);
  const first = r?.d;
  if (!first) return new Date().toISOString().slice(0, 10);
  const d = new Date(first + 'T00:00:00Z');
  if (isNaN(d.getTime())) return first;
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export async function getCrewBackfillRows(): Promise<CrewFlight[]> {
  const db = await getDatabase();
  return db.getAllAsync<CrewFlight>(`SELECT * FROM crew_flights WHERE source = 'backfill' ORDER BY id`);
}
export async function getCrewBackfill(): Promise<{ values: CrewBackfill; aircraftType: string }> {
  const rows = await getCrewBackfillRows();
  return { values: sumCrewFields(rows), aircraftType: rows.find((r) => r.aircraft_type)?.aircraft_type ?? '' };
}

/** Ersätter backfillen. Allt noll → raderna tas bort. aircraftType = farkosttypen timmarna hör till ('' = ingen). */
export async function setCrewBackfill(v: CrewBackfill, aircraftType = ''): Promise<void> {
  const db = await getDatabase();
  const clean = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Math.max(0, Number(x) || 0)])) as CrewBackfill;
  const date = await bfDate();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM crew_flights WHERE source = 'backfill'`);
    const base = (): CrewFlightInput => ({ ...emptyCrewFlight(), date, aircraft_type: aircraftType.trim().toUpperCase(), remarks: CREW_BF_REMARK, source: 'backfill' });
    const main = base();
    main.total_time = clean.total;
    for (const k of SAME) (main as any)[k] = clean[k];
    main.live_rounds = Math.round(clean.door_live);
    main.marksman_rounds = Math.round(clean.mks_live);
    const anyMain = clean.total > 0 || SAME.some((k) => clean[k] > 0) || main.live_rounds > 0 || main.marksman_rounds > 0;
    if (anyMain) await insertCrewFlight(main);
    if (clean.door_blank > 0 || clean.mks_blank > 0) {
      const b = base();
      b.live_rounds = Math.round(clean.door_blank); b.door_blank = clean.door_blank > 0 ? 1 : 0;
      b.marksman_rounds = Math.round(clean.mks_blank); b.mks_blank = clean.mks_blank > 0 ? 1 : 0;
      await insertCrewFlight(b);
    }
  });
}

/** Flyttar backfill-raderna till dagen före första flygningen (efter import eller en tidigare flygning). */
export async function syncCrewBackfillDate(): Promise<void> {
  const db = await getDatabase();
  const has = await db.getFirstAsync<{ c: number }>(`SELECT COUNT(*) AS c FROM crew_flights WHERE source = 'backfill'`);
  if (!has?.c) return;
  const date = await bfDate();
  await db.runAsync(`UPDATE crew_flights SET date = ? WHERE source = 'backfill' AND date != ?`, [date, date]);
}
