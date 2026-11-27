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
};

export const CREW_AIRCRAFT: CrewAircraftPreset[] = [
  {
    type: 'HKP 14', model: 'NH90', maker: 'NHIndustries',
    image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/18/NH90_-_RIAT_2018_%2845206723701%29.jpg/960px-NH90_-_RIAT_2018_%2845206723701%29.jpg',
    credit: { text: 'Photo: Airwolfhound from Hertfordshire, UK · CC BY-SA 2.0 · Wikimedia Commons', url: 'https://commons.wikimedia.org/wiki/File:NH90_-_RIAT_2018_(45206723701).jpg' },
    source: 'https://en.wikipedia.org/wiki/NHIndustries_NH90',
    // max 300 km/h = 162 kt; räckvidd 800 km = 432 NM; tak 6000 m = 19 685 ft; 2 × 1845 kW
    cruiseKt: 0, vneKt: 0, maxKt: 162, mtowKg: 10600, emptyKg: 6400, rotorM: 16.3,
    engines: '2 × 1845 kW', ceilingFt: 19685, rangeNm: 432, enduranceH: 5,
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
  },
  {
    type: 'HKP 16', model: 'UH-60M', maker: 'Sikorsky',
    image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2e/National-Guard-UH-60-Black-Hawk-operations-at-Fort-McCoy.jpg/960px-National-Guard-UH-60-Black-Hawk-operations-at-Fort-McCoy.jpg',
    credit: { text: 'Photo: 147th Aviation Regiment · Public domain · Wikimedia Commons', url: 'https://commons.wikimedia.org/wiki/File:National-Guard-UH-60-Black-Hawk-operations-at-Fort-McCoy.jpg' },
    source: 'https://en.wikipedia.org/wiki/Sikorsky_UH-60_Black_Hawk',
    // MTOW 22 000 lb = 9979 kg; rotor 53 ft = 16.2 m; 2 × 1902 shp
    cruiseKt: 152, vneKt: 193, maxKt: 159, mtowKg: 9979, emptyKg: 0, rotorM: 16.2,
    engines: '2 × 1902 shp', ceilingFt: 19000, rangeNm: 0, enduranceH: 0,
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
  return added.find((p) => norm(p.type) === n) ?? crewPreset(type);
}
export const crewTypeKey = norm;
