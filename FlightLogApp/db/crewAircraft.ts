// Crew-flottan (2026-11-27): helikoptertyperna man lagt till via Add aircraft (List = förvalen HKP 14/15/16,
// Search = pilotens smart search). Egen tabell crew_aircraft, aldrig pilotens aircraft_registry.
import { getDatabase } from './database';
import { parseCredit, serializeCredit } from '../utils/photoCredit';
import type { CrewAircraftPreset } from '../constants/crewAircraft';

type Row = {
  type: string; model: string; maker: string; image: string; credit: string; source: string;
  cruise_kt: number; vne_kt: number; max_kt: number; mtow_kg: number; empty_kg: number; rotor_m: number;
  engines: string; ceiling_ft: number; range_nm: number; endurance_h: number;
  fuel_l: number; consumption: number; consumption_unit: string; spec_sources?: string; wiki_title?: string;
};

const fromRow = (r: Row): CrewAircraftPreset => ({
  type: r.type, model: r.model, maker: r.maker, image: r.image, credit: parseCredit(r.credit), source: r.source,
  cruiseKt: r.cruise_kt, vneKt: r.vne_kt, maxKt: r.max_kt, mtowKg: r.mtow_kg, emptyKg: r.empty_kg, rotorM: r.rotor_m,
  engines: r.engines, ceilingFt: r.ceiling_ft, rangeNm: r.range_nm, enduranceH: r.endurance_h,
  fuelL: r.fuel_l || 0, consumption: r.consumption || 0, consumptionUnit: r.consumption_unit || '',
  specSources: r.spec_sources || '', wikiTitle: r.wiki_title || '',
});

/** Tillagda typer, senast tillagd först. */
export async function getCrewAircraft(): Promise<CrewAircraftPreset[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<Row>(`SELECT * FROM crew_aircraft ORDER BY created_at DESC, rowid DESC`);
  return rows.map(fromRow);
}

/** Lägger till (eller ersätter) en typ i crew-flottan. */
/** Sparar senaste källkontrollen (info-knappen) för en tillagd typ. */
export async function setCrewAircraftSources(type: string, json: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(`UPDATE crew_aircraft SET spec_sources = ? WHERE type = ?`, [json, type]);
}

export async function upsertCrewAircraft(p: CrewAircraftPreset): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO crew_aircraft (type, model, maker, image, credit, source, cruise_kt, vne_kt, max_kt, mtow_kg, empty_kg, rotor_m, engines, ceiling_ft, range_nm, endurance_h, fuel_l, consumption, consumption_unit, wiki_title)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(type) DO UPDATE SET model = excluded.model, maker = excluded.maker, image = excluded.image, credit = excluded.credit,
       source = excluded.source, cruise_kt = excluded.cruise_kt, vne_kt = excluded.vne_kt, max_kt = excluded.max_kt,
       mtow_kg = excluded.mtow_kg, empty_kg = excluded.empty_kg, rotor_m = excluded.rotor_m, engines = excluded.engines,
       ceiling_ft = excluded.ceiling_ft, range_nm = excluded.range_nm, endurance_h = excluded.endurance_h,
       fuel_l = excluded.fuel_l, consumption = excluded.consumption, consumption_unit = excluded.consumption_unit,
       wiki_title = CASE WHEN excluded.wiki_title <> '' THEN excluded.wiki_title ELSE crew_aircraft.wiki_title END`,
    [p.type, p.model, p.maker, p.image, serializeCredit(p.credit), p.source, p.cruiseKt || 0, p.vneKt || 0, p.maxKt || 0,
      p.mtowKg || 0, p.emptyKg || 0, p.rotorM || 0, p.engines || '', p.ceilingFt || 0, p.rangeNm || 0, p.enduranceH || 0,
      p.fuelL || 0, p.consumption || 0, p.consumptionUnit || '', p.wikiTitle || ''],
  );
}
