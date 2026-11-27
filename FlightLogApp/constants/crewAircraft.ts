// Förvalda helikoptertyper i crew-loggboken (användarbeslut 2026-11-26): HKP 14 (NH90), HKP 15 (AW109 LUH),
// HKP 16 (UH-60M). Hämtade 2026-11-26 på samma sätt som appens Fleet-berikning:
//   • bild + kredit: services/wikiPhoto.ts wikiPagePhoto (ledbilden, bara fria licenser, kredit krävs)
//   • spec: artikelns specifikationsmall (Aircraft specs) på engelska Wikipedia, källa per typ nedan.
// Värdena gäller typen som Wikipedia beskriver den (NH90 TTH, AW109 Power, UH-60M), inte en svensk version.
// Saknas ett värde i källan står det som 0 och visas som "—" — inget är gissat.
import type { PhotoCredit } from '../utils/photoCredit';

export type CrewAircraftPreset = {
  type: string;        // det som sparas på flygningen
  model: string;       // visas efter typen: "HKP 14 · NH90"
  maker: string;
  image: string;
  credit: PhotoCredit | null; // null = ingen fri bild hittades (smart search)
  source: string;      // Wikipedia-artikeln specen kommer från ('' = smart search)
  cruiseKt: number; vneKt: number; maxKt: number; mtowKg: number; emptyKg: number; rotorM: number;
  engines: string; ceilingFt: number; rangeNm: number; enduranceH: number;
  // Samma fält som pilotens Fleet-kort (2026-11-27): bränslekapacitet i liter och förbrukning (enhet l/h eller kg/h).
  fuelL: number; consumption: number; consumptionUnit: string;
  userFields?: string[]; // fält med användarens egna värden (info-knappen visar dem som "Your value")
  sources?: Partial<Record<string, { label: string; url: string }>>; // källa per fält (info-knappen)
  specSources?: string;  // senaste källkontrollen mot Wikipedia för sökta typer (JSON, services/wikiSpecs)
  wikiTitle?: string;    // Wikipedia-titeln smart search angav (källkontrollens första sökord)
  userVals?: Partial<Record<string, number>>; // användarens egna värden (pennan i Fleet), vinner över allt annat
};
const WP_NH90 = { label: 'Wikipedia · NHIndustries NH90', url: 'https://en.wikipedia.org/wiki/NHIndustries_NH90' };
const SV_NH90 = { label: 'Svenska Wikipedia · hkp 14', url: 'https://sv.wikipedia.org/wiki/NHIndustries_NH90' };
const AIRBUS_NH90 = { label: 'Airbus · NH90 technical information', url: 'https://www.airbus.com/en/products-services/helicopters/military-helicopters/nh90/nh90-technical-information' };
const WP_AW109 = { label: 'Wikipedia · AgustaWestland AW109', url: 'https://en.wikipedia.org/wiki/AgustaWestland_AW109' };
const SV_AW109 = { label: 'Svenska Wikipedia · hkp 15', url: 'https://sv.wikipedia.org/wiki/AgustaWestland_AW109' };
const WP_UH60 = { label: 'Wikipedia · Sikorsky UH-60 Black Hawk (UH-60M)', url: 'https://en.wikipedia.org/wiki/Sikorsky_UH-60_Black_Hawk' };
const SIK_UH60 = { label: 'Sikorsky · UH-60M brochure', url: 'https://lockheedmartin.com/content/dam/lockheed-martin/rms/documents/black-hawk/26-09010_UH-60M_Brochure_10.6.26.pdf' };

export const CREW_AIRCRAFT: CrewAircraftPreset[] = [
  {
    type: 'HKP 14', model: 'NH90', maker: 'NHIndustries',
    image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/18/NH90_-_RIAT_2018_%2845206723701%29.jpg/960px-NH90_-_RIAT_2018_%2845206723701%29.jpg',
    credit: { text: 'Photo: Airwolfhound from Hertfordshire, UK · CC BY-SA 2.0 · Wikimedia Commons', url: 'https://commons.wikimedia.org/wiki/File:NH90_-_RIAT_2018_(45206723701).jpg' },
    source: 'https://en.wikipedia.org/wiki/NHIndustries_NH90',
    // max 300 km/h = 162 kt; tak 6000 m = 19 685 ft; 2 × 1845 kW (engelska Wikipedia).
    // Kompletterat 2026-11-27 ur tillverkarens tekniska data (airbus.com/…/nh90/nh90-technical-information):
    // max cruise 300 km/h vid 10 000 kg = 162 kt, räckvidd 982 km på intern bränsle = 530 NM, uthållighet 5 h,
    // tomvikt 6 400 kg, MTOW 10 600 kg. VNE publiceras varken av Airbus, Leonardo eller Wikipedia → 0 ("—").
    cruiseKt: 162, vneKt: 0, maxKt: 162, mtowKg: 10600, emptyKg: 6400, rotorM: 16.3,
    engines: '2 × 1845 kW', ceilingFt: 19685, rangeNm: 530, enduranceH: 5,
    // Intern bränsle 2 543 l (svenska Wikipedias faktaruta, data avser hkp 14). Förbrukning publiceras inte → 0.
    fuelL: 2543, consumption: 0, consumptionUnit: 'l/h',
    sources: { cruiseKt: AIRBUS_NH90, ceilingFt: WP_NH90, mtowKg: AIRBUS_NH90, emptyKg: AIRBUS_NH90, fuelL: SV_NH90, rangeNm: AIRBUS_NH90, enduranceH: AIRBUS_NH90 },
  },
  {
    type: 'HKP 15', model: 'AW109 LUH', maker: 'AgustaWestland',
    image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4e/RAF_A109.jpg/960px-RAF_A109.jpg',
    credit: { text: 'Photo: Tim Felce · CC BY-SA 2.0 · Wikimedia Commons', url: 'https://commons.wikimedia.org/wiki/File:RAF_A109.jpg' },
    source: 'https://en.wikipedia.org/wiki/AgustaWestland_AW109',
    // Ändrat 2026-11-26 (användaren): marschfart 120 kt (användarens värde för hkp 15), MTOW 3175 kg och tak
    // 5600 m = 18 373 ft ur svenska Wikipedias faktaruta för hkp 15 (sv.wikipedia.org/wiki/AgustaWestland_AW109);
    // räckvidd = ferry range 932 km = 503 NM (engelska Wikipedia, AW109 Power); uthållighet 3 h (användarens värde
    // för hkp 15; airforce-technology.com:s 4 h 51 min gäller civila AW109 Power). Övriga värden som förut (engelska Wikipedia).
    cruiseKt: 120, vneKt: 168, maxKt: 168, mtowKg: 3175, emptyKg: 1590, rotorM: 11.0,
    engines: '2 × 418 kW', ceilingFt: 18373, rangeNm: 503, enduranceH: 3,
    // Bränslekapacitet och förbrukning: ingen källa för AW109 Power/LUH (Wikipedia saknar fälten, Leonardos
    // siffror gäller Trekker med tre tankval) → 0 tills ett källvärde finns.
    fuelL: 0, consumption: 0, consumptionUnit: 'l/h', userFields: ['cruiseKt', 'enduranceH'],
    sources: { vneKt: WP_AW109, mtowKg: SV_AW109, emptyKg: WP_AW109, ceilingFt: SV_AW109, rangeNm: WP_AW109 },
  },
  {
    type: 'HKP 16', model: 'UH-60M', maker: 'Sikorsky',
    image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2e/National-Guard-UH-60-Black-Hawk-operations-at-Fort-McCoy.jpg/960px-National-Guard-UH-60-Black-Hawk-operations-at-Fort-McCoy.jpg',
    credit: { text: 'Photo: 147th Aviation Regiment · Public domain · Wikimedia Commons', url: 'https://commons.wikimedia.org/wiki/File:National-Guard-UH-60-Black-Hawk-operations-at-Fort-McCoy.jpg' },
    source: 'https://en.wikipedia.org/wiki/Sikorsky_UH-60_Black_Hawk',
    // MTOW 22 000 lb = 9979 kg; rotor 53 ft = 16.2 m; 2 × 1902 shp (engelska Wikipedia, Specifications UH-60M).
    // Kompletterat 2026-11-27: tomvikt 12 457 lb = 5650 kg ur Sikorskys UH-60M-broschyr (lockheedmartin.com,
    // 26-09010_UH-60M_Brochure); räckvidd = combat range 320 NM (engelska Wikipedia, UH-60M; fältet range är tomt
    // där). Uthållighet publiceras inte av Sikorsky/Lockheed eller Wikipedia → 0 ("—") tills ett källvärde finns.
    cruiseKt: 152, vneKt: 193, maxKt: 159, mtowKg: 9979, emptyKg: 5650, rotorM: 16.2,
    engines: '2 × 1902 shp', ceilingFt: 19000, rangeNm: 320, enduranceH: 0,
    // Bränsle: 360 US gal anges av tredjepartssidor men tillverkarens dokument gick inte att kontrollera; Wikipedias
    // fält är tomma → 0. Förbrukning publiceras inte → 0.
    fuelL: 0, consumption: 0, consumptionUnit: 'l/h',
    sources: { vneKt: WP_UH60, cruiseKt: WP_UH60, ceilingFt: WP_UH60, mtowKg: WP_UH60, emptyKg: SIK_UH60, rangeNm: WP_UH60 },
  },
];

const norm = (s: string) => (s || '').toUpperCase().replace(/[\s-]/g, '');
/** Förvalet för en typ ("HKP16", "hkp 16" och "HKP 16" är samma), eller null. */
export function crewPreset(type: string): CrewAircraftPreset | null {
  const n = norm(type);
  return n ? CREW_AIRCRAFT.find((p) => norm(p.type) === n) ?? null : null;
}
/** "HKP 16 · UH-60M" för förvalen, annars typen som den är. */
export function crewTypeLabel(type: string): string {
  const p = crewPreset(type);
  return p ? `${p.type} · ${p.model}` : type;
}

/** Specen för en typ: först crew-flottan man lagt till (db/crewAircraft), sedan de inbyggda förvalen (äldre
 *  flygningar med HKP 14/15/16 från innan Add aircraft fanns får fortfarande bild och spec). */
export function crewSpec(type: string, added: CrewAircraftPreset[]): CrewAircraftPreset | null {
  const n = norm(type);
  if (!n) return null;
  const a = added.find((p) => norm(p.type) === n);
  const preset = crewPreset(type);
  // Lades typen till ur listan (samma källa som förvalet) gäller alltid förvalets aktuella värden, så rättade
  // eller kompletterade specar når även den som lade till typen tidigare. Sökta typer behåller sina egna.
  // Fält utan källa i förvalet (0) tar smart searchens värde ur raden (services/crewPresetFill), som i pilotens Fleet.
  if (a && preset && a.source === preset.source) {
    const out: CrewAircraftPreset = { ...preset, specSources: a.specSources };
    for (const k of ['cruiseKt', 'vneKt', 'mtowKg', 'emptyKg', 'fuelL', 'ceilingFt', 'rangeNm', 'enduranceH', 'consumption'] as const) {
      if (!(Number(preset[k]) > 0) && Number(a[k]) > 0) out[k] = Number(a[k]);
    }
    if (!(preset.consumption > 0) && a.consumption > 0 && a.consumptionUnit) out.consumptionUnit = a.consumptionUnit;
    return withUserVals(out, a.userVals);
  }
  return a ? withUserVals({ ...a }, a.userVals) : preset;
}
/** Användarens egna värden (pennan på Fleet-kortet) ovanpå förval/sökning; fälten markeras som egna i info-knappen. */
function withUserVals(p: CrewAircraftPreset, vals?: Partial<Record<string, number>>): CrewAircraftPreset {
  if (!vals) return p;
  const keys = Object.keys(vals).filter((k) => typeof vals[k] === 'number');
  if (!keys.length) return p;
  const out: any = { ...p, userVals: vals };
  for (const k of keys) out[k] = vals[k];
  return out;
}
export const crewTypeKey = norm;
