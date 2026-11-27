// Förvalen i crew-listan (HKP 14/15/16) kompletteras med pilotens smart search (2026-11-27, användarbeslut): fält
// som saknar källa i constants/crewAircraft (0) fylls med smart searchens värden, precis som när en farkost läggs
// till i pilotens Fleet. Källsatta värden och användarens egna (HKP 15:s marschfart och uthållighet) rörs aldrig:
// crewSpec visar förvalets värde först och smart searchens bara där förvalet har 0.
// Samma regler som pilotens bakgrundsberikning: tyst, bara med AI-samtycke och Blade coins kvar, en gång per typ.
import { CREW_AIRCRAFT, crewTypeKey, type CrewAircraftPreset } from '../constants/crewAircraft';
import { getCrewAircraft, upsertCrewAircraft } from '../db/crewAircraft';
import { getSetting, setSetting } from '../db/flights';
import { lookupAircraft, type AircraftLookupResult } from './aircraftLookup';
import { hasAiConsent } from './aiConsent';
import { hasTokenQuota } from '../utils/tokenGate';

type NumKey = 'cruiseKt' | 'vneKt' | 'mtowKg' | 'emptyKg' | 'fuelL' | 'ceilingFt' | 'rangeNm' | 'enduranceH' | 'consumption';
const FROM_LOOKUP: [NumKey, (r: AircraftLookupResult) => number][] = [
  ['cruiseKt', (r) => r.cruise_speed_kts], ['vneKt', (r) => r.vne_kt], ['mtowKg', (r) => r.mtow_kg], ['emptyKg', (r) => r.empty_weight_kg],
  ['fuelL', (r) => r.fuel_capacity_l], ['ceilingFt', (r) => r.ceiling_ft], ['rangeNm', (r) => r.range_nm],
  ['enduranceH', (r) => r.endurance_h], ['consumption', (r) => r.consumption],
];
/** Fälten i pilotens Fleet-kort som förvalet saknar källa för. */
export const presetGaps = (p: CrewAircraftPreset) => FROM_LOOKUP.filter(([k]) => !(Number(p[k]) > 0)).map(([k]) => k);

const running = new Set<string>();

/** Fyller ett tillagt förvals luckor med smart search. true = något sparades. */
export async function fillPresetGaps(type: string): Promise<boolean> {
  const preset = CREW_AIRCRAFT.find((p) => crewTypeKey(p.type) === crewTypeKey(type));
  if (!preset || !presetGaps(preset).length) return false;
  const flag = `crew_gapfill:${preset.type}`;
  if (running.has(flag) || (await getSetting(flag).catch(() => null)) === '1') return false;
  if (!hasTokenQuota() || !(await hasAiConsent())) return false; // bakgrundsjobb frågar aldrig om samtycke
  running.add(flag);
  try {
    const row = (await getCrewAircraft()).find((a) => crewTypeKey(a.type) === crewTypeKey(preset.type));
    if (!row) return false;
    const r = await lookupAircraft(`${preset.maker} ${preset.model}`, { background: true });
    if (r.needs_manual) return false;
    const next: CrewAircraftPreset = { ...row };
    for (const [k, get] of FROM_LOOKUP) if (!(Number(preset[k]) > 0) && Number(get(r)) > 0) next[k] = Number(get(r));
    if (!preset.consumption && r.consumption > 0) next.consumptionUnit = r.consumption_unit || 'l/h';
    await upsertCrewAircraft(next);
    await setSetting(flag, '1').catch(() => {});
    return true;
  } catch {
    return false;
  } finally {
    running.delete(flag);
  }
}

/** Alla tillagda förval (Fleet öppnas): fyller de som inte fyllts än. */
export async function fillAllPresetGaps(added: CrewAircraftPreset[]): Promise<boolean> {
  let any = false;
  for (const a of added) {
    const p = CREW_AIRCRAFT.find((x) => crewTypeKey(x.type) === crewTypeKey(a.type));
    if (p && a.source === p.source && (await fillPresetGaps(p.type))) any = true;
  }
  return any;
}
