// Räckvidd (Global map → Reach, 2026-11-29): vilka flygplatser man når på bränslet ombord, raka vägen (storcirkel) till
// varje flygplats med vinden på just den kursen, och landar med minst den reserv man valt. Ren logik utan React eller
// databas, så att scripts/test-reach.cjs kan räkna på den.
//
// Formen på kartan: från startpunkten i varje riktning så långt man hinner med farten över marken åt det hållet.
// Utan vind en cirkel; med vind längre i medvind och kortare i motvind (ovallik runt startpunkten).

export type ReachAircraft = {
  type: string;        // namnet som visas (Fleet-typen)
  tas: number;         // marschfart, knop
  fuel: number;        // tankens volym i bas-enheten (liter, eller minuter för en farkost med bara uthållighet)
  burn: number;        // förbrukning per timme i bas-enheten
  density: number;     // kg per liter (Avgas 0,72, Jet A-1 0,80); 0 = bara tid (inga bränsleenheter)
  fuelName: string;    // 'Avgas', 'Jet A-1' eller '' (bara tid)
};

export type FuelUnit = 'L' | 'kg' | 'lb' | 'gal';
export const FUEL_UNITS: { key: FuelUnit; name: string }[] = [
  { key: 'L', name: 'Litres' }, { key: 'kg', name: 'Kilograms' }, { key: 'lb', name: 'Pounds' }, { key: 'gal', name: 'US gallons' },
];
const LB_PER_KG = 2.20462;
const L_PER_USGAL = 3.78541;
export const DENSITY = { avgas: 0.72, jet: 0.8 };

/** Mängd i liter → vald enhet (kg/lb via densiteten, US gallons via volym). */
export function litresTo(l: number, unit: FuelUnit, density: number): number {
  if (unit === 'kg') return l * density;
  if (unit === 'lb') return l * density * LB_PER_KG;
  if (unit === 'gal') return l / L_PER_USGAL;
  return l;
}
export function fmtFuel(l: number, unit: FuelUnit, density: number): string {
  const v = litresTo(l, unit, density);
  return `${unit === 'gal' ? v.toFixed(1) : Math.round(v)} ${unit}`;
}

/** Jetbränsle för turbin/jet eller förbrukning i kg/h; annars Avgas. */
export function isJetFuel(engineType: string, burnUnit: string): boolean {
  return /turb|jet|fan|shaft/i.test(engineType || '') || /kg/i.test(burnUnit || '');
}

/**
 * Farkosten ur Fleet. Kräver marschfart och antingen tank + förbrukning (bränsle i liter) eller uthållighet (då räknas
 * "bränslet" i minuter och enhetsvalet visas inte). Förbrukning i kg/h räknas om till liter med densiteten.
 * null = för lite data för att räkna räckvidd.
 */
export function reachAircraft(p: { type: string; tas: number; fuelL: number; burn: number; burnUnit: string; enduranceH: number; engineType: string }): ReachAircraft | null {
  if (!(p.tas > 0)) return null;
  const jet = isJetFuel(p.engineType, p.burnUnit);
  const density = jet ? DENSITY.jet : DENSITY.avgas;
  const burnL = /kg/i.test(p.burnUnit || '') ? p.burn / density : /gal/i.test(p.burnUnit || '') ? p.burn * L_PER_USGAL : p.burn;
  if (p.fuelL > 0 && burnL > 0) return { type: p.type, tas: p.tas, fuel: p.fuelL, burn: burnL, density, fuelName: jet ? 'Jet A-1' : 'Avgas' };
  if (p.enduranceH > 0) return { type: p.type, tas: p.tas, fuel: Math.round(p.enduranceH * 60), burn: 60, density: 0, fuelName: '' };
  return null;
}

const R_NM = 3440.065; // jordens radie i nautiska mil
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const norm360 = (d: number) => ((d % 360) + 360) % 360;

/** Storcirkelavstånd i NM. */
export function distanceNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = rad(lat1), p2 = rad(lat2), dp = rad(lat2 - lat1), dl = rad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(a)));
}
/** Kurs (rättvisande) vid avgång längs storcirkeln, 0–360. */
export function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = rad(lat1), p2 = rad(lat2), dl = rad(lon2 - lon1);
  return norm360(deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))));
}
/** Punkten man når från (lat, lon) längs kursen brg efter d NM (storcirkel). */
export function destination(lat: number, lon: number, brg: number, d: number): { latitude: number; longitude: number } {
  const p1 = rad(lat), l1 = rad(lon), b = rad(brg), dr = d / R_NM;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(dr) + Math.cos(p1) * Math.sin(dr) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(dr) * Math.cos(p1), Math.cos(dr) - Math.sin(p1) * Math.sin(p2));
  return { latitude: deg(p2), longitude: ((deg(l2) + 540) % 360) - 180 };
}

/** Vind: varifrån den blåser (grader) och styrka i knop. dir null = variabel (räknas som motvind åt alla håll). */
export type Wind = { dir: number | null; kt: number };

/**
 * Vindtriangeln på kursen track: fart över marken, kompassriktning att styra (rättvisande) och vinden längs/tvärs
 * kursen (head > 0 = motvind, cross > 0 = från höger). Klarar farkosten inte sidvinden blir gs 0.
 */
export function windTriangle(tas: number, wind: Wind, track: number): { gs: number; heading: number; head: number; cross: number } {
  if (!(wind.kt > 0)) return { gs: tas, heading: track, head: 0, cross: 0 };
  if (wind.dir == null) return { gs: Math.max(0, tas - wind.kt), heading: track, head: wind.kt, cross: 0 };
  const rel = rad(wind.dir - track);
  const head = wind.kt * Math.cos(rel);
  const cross = wind.kt * Math.sin(rel);
  if (Math.abs(cross) >= tas) return { gs: 0, heading: track, head, cross };
  const wca = Math.asin(cross / tas);
  const gs = tas * Math.cos(wca) - head;
  return { gs: Math.max(0, gs), heading: norm360(track + deg(wca)), head, cross };
}

export type ReachParams = { ac: ReachAircraft; wind: Wind; onBoard: number; reserveMin: number };
/** Tid att flyga (timmar) med reserven kvar, och tiden bränslet räcker totalt. */
export function reachTimes(p: ReachParams): { usableH: number; totalH: number; reserve: number } {
  const reserve = (p.ac.burn * p.reserveMin) / 60;
  const onBoard = Math.min(p.onBoard, p.ac.fuel);
  return { usableH: Math.max(0, (onBoard - reserve) / p.ac.burn), totalH: Math.max(0, onBoard / p.ac.burn), reserve };
}
/** Räckvidden rakt i motvind och rakt i medvind (NM). */
export function reachSpan(p: ReachParams): { lo: number; hi: number } {
  const { usableH } = reachTimes(p);
  const w = p.wind.kt > 0 ? p.wind.kt : 0;
  if (p.wind.dir == null) return { lo: Math.max(0, p.ac.tas - w) * usableH, hi: Math.max(0, p.ac.tas - w) * usableH };
  return { lo: Math.max(0, p.ac.tas - w) * usableH, hi: (p.ac.tas + w) * usableH };
}
/** Räckviddens kontur från (lat, lon): en punkt per `step` grader, raka vägen i varje riktning. */
export function reachShape(lat: number, lon: number, p: ReachParams, step = 5): { latitude: number; longitude: number }[] {
  const { usableH } = reachTimes(p);
  const out: { latitude: number; longitude: number }[] = [];
  for (let b = 0; b < 360; b += step) out.push(destination(lat, lon, b, windTriangle(p.ac.tas, p.wind, b).gs * usableH));
  return out;
}

export type ReachLeg = { dist: number; track: number; gs: number; heading: number; head: number; cross: number; etaH: number; leftH: number; spareH: number; inReach: boolean };
/** En flygplats: raka vägen dit, farten över marken på kursen, flygtiden, bränsle kvar (tid) och marginal över reserven. */
export function reachLeg(fromLat: number, fromLon: number, toLat: number, toLon: number, p: ReachParams): ReachLeg {
  const dist = distanceNm(fromLat, fromLon, toLat, toLon);
  const track = bearingDeg(fromLat, fromLon, toLat, toLon);
  const t = windTriangle(p.ac.tas, p.wind, track);
  const { usableH, totalH } = reachTimes(p);
  const etaH = t.gs > 0 ? dist / t.gs : Infinity;
  return { dist, track, gs: t.gs, heading: t.heading, head: t.head, cross: t.cross, etaH, leftH: totalH - etaH, spareH: usableH - etaH, inReach: etaH <= usableH };
}

/** "2:35" ur timmar. */
export function fmtHM(h: number): string {
  if (!isFinite(h)) return '–';
  const m = Math.max(0, Math.round(h * 60));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}
