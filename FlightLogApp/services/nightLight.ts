// Night illumination (vädersidan, fas 1 2026-11-24): hur ljus nästa (eller pågående) natt blir vid stationen.
// Betyget Poor/Okay/Good/Great kommer ur månen (belyst andel × hur högt den står), skymningen och molnen ur TAF:en,
// med dimrisken ur METAR:ens temperatur/daggpunkt som tak. Markljus (städer) är fas 2 och räknas inte än.
// Månens och solens läge räknas lokalt: port av SunCalc (https://github.com/mourner/suncalc),
// BSD-2-Clause © Volodymyr Agafonkin (krediterad under Settings → Acknowledgements, som utils/sun.ts).
// Ren logik utan React; testas av scripts/test-night-light.cjs. Design: artifact "Night illumination och TAF-kort".
import { num } from './weather';
import { tafStateAt } from './wxPage';

const PI = Math.PI, rad = PI / 180, e = rad * 23.4397;
const toDays = (ms: number) => ms / 86400000 - 0.5 + 2440588 - 2451545;
const raOf = (l: number, b: number) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
const decOf = (l: number, b: number) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
type Eq = { ra: number; dec: number; dist?: number };
function sunCoords(d: number): Eq {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + PI;
  return { dec: decOf(L, 0), ra: raOf(L, 0) };
}
function moonCoords(d: number): Eq {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * Math.sin(M), b = rad * 5.128 * Math.sin(F);
  return { ra: raOf(l, b), dec: decOf(l, b), dist: 385001 - 20905 * Math.cos(M) };
}
function altitude(c: Eq, ms: number, lat: number, lon: number): number {
  const d = toDays(ms), phi = rad * lat;
  const H = rad * (280.16 + 360.9856235 * d) - rad * -lon - c.ra;
  return Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H)) / rad;
}
export const sunAltAt = (ms: number, lat: number, lon: number) => altitude(sunCoords(toDays(ms)), ms, lat, lon);
export const moonAltAt = (ms: number, lat: number, lon: number) => altitude(moonCoords(toDays(ms)), ms, lat, lon);
/** fraction = belyst andel 0–1; phase 0 = ny, 0.25 = första kvarter, 0.5 = full, 0.75 = sista kvarter. */
export function moonIllumination(ms: number): { fraction: number; phase: number } {
  const d = toDays(ms), s = sunCoords(d), m = moonCoords(d), sd = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sd * Math.sin(phi), m.dist! - sd * Math.cos(phi));
  const ang = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  return { fraction: (1 + Math.cos(inc)) / 2, phase: 0.5 + (0.5 * inc * (ang < 0 ? -1 : 1)) / PI };
}
export function moonPhaseName(fraction: number, phase: number): string {
  if (fraction < 0.03) return 'New moon';
  if (fraction > 0.97) return 'Full moon';
  const w = phase < 0.5 ? 'Waxing' : 'Waning';
  if (fraction < 0.4) return `${w} crescent`;
  if (fraction < 0.6) return phase < 0.5 ? 'First quarter' : 'Last quarter';
  return `${w} gibbous`;
}

// ── Moln: hur mycket av månljuset som når ned (andel). Från designen: BKN stänger ute det mesta. ──
export type Cover = 'SKC' | 'FEW' | 'SCT' | 'BKN' | 'OVC';
const TRANS: Record<Cover, number> = { SKC: 1, FEW: 1, SCT: 0.75, BKN: 0.25, OVC: 0.08 };
const ORDER: Cover[] = ['SKC', 'FEW', 'SCT', 'BKN', 'OVC'];
/** Det tätaste lagret. CAVOK/NSC/SKC/CLR/NCD = klart, OVX (vertikal sikt) = mulet. Inga moln angivna = null. */
export function coverOf(clouds: any): Cover | null {
  if (!Array.isArray(clouds) || !clouds.length) return null;
  let best = -1;
  for (const c of clouds) {
    const k = c?.cover === 'OVX' ? 4 : ORDER.indexOf(c?.cover);
    if (k > best) best = k;
    if (['CAVOK', 'NSC', 'SKC', 'CLR', 'NCD'].includes(c?.cover)) best = Math.max(best, 0);
  }
  return best >= 0 ? ORDER[best] : null;
}

export type Rating = 'Poor' | 'Okay' | 'Good' | 'Great';
export const RATINGS: Rating[] = ['Poor', 'Okay', 'Good', 'Great'];
const rateOf = (v: number): Rating => (v >= 0.55 ? 'Great' : v >= 0.3 ? 'Good' : v >= 0.12 ? 'Okay' : 'Poor');
export type FogRisk = 'LOW' | 'MEDIUM' | 'HIGH';

export type NightSlot = { at: number; value: number; rating: Rating; moonUp: boolean; cover: Cover | null };
export type NightLight = {
  start: number; end: number;            // ms: solen under −6° (civil) → över −6° igen
  fullDark: [number, number] | null;     // solen under −12° (nautisk)
  ongoing: boolean;                      // natten pågår redan
  rating: Rating; capped: boolean;       // capped = dimrisken satte taket Good
  slots: NightSlot[]; darkestAt: number;
  moon: { fraction: number; phase: number; name: string; upShare: number; maxAlt: number; maxAt: number | null; rise: number | null; set: number | null };
  cloud: { main: Cover | null; source: 'taf' | 'metar' | null; tafEnds: number | null; changes: { at: number; cover: Cover }[] };
  fog: { risk: FogRisk; spread: number; temp: number; dew: number; wind: number } | null;
};

const MIN = 60000, STEP = 15 * MIN;

/**
 * Natten som pågår eller kommer härnäst (inom 24 h) vid lat/lon. null vid midnattssol (ingen natt).
 * taf/metar = aviationweather.gov-objekten (wx.tafObj / wx.metarObj).
 */
export function nightIllumination(lat: number, lon: number, nowMs: number, taf: any, metar: any): NightLight | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const dark = (ms: number) => sunAltAt(ms, lat, lon) < -6;
  // Början: pågår natten, gå bakåt till skymningen (högst 24 h); annars framåt till nästa.
  let start: number | null = null;
  const ongoing = dark(nowMs);
  if (ongoing) {
    start = nowMs;
    for (let t = nowMs; t > nowMs - 24 * 60 * MIN && dark(t - 5 * MIN); t -= 5 * MIN) start = t - 5 * MIN;
  } else {
    for (let t = nowMs; t < nowMs + 24 * 60 * MIN; t += 5 * MIN) if (dark(t)) { start = t; break; }
  }
  if (start == null) return null;
  let end = start + 24 * 60 * MIN;   // polarnatt: högst ett dygn
  for (let t = start; t < start + 24 * 60 * MIN; t += 5 * MIN) if (!dark(t)) { end = t; break; }

  let ndA: number | null = null, ndB: number | null = null;
  for (let t = start; t < end; t += 5 * MIN) if (sunAltAt(t, lat, lon) < -12) { if (ndA == null) ndA = t; ndB = t; }

  // Moln: TAF:ens grundprognos för varje del av natten; efter TAF:ens slut det sista den säger.
  // Utan TAF: METAR:ens moln (gäller nu, så det sägs på kortet). Utan båda: okänt, räknas som klart.
  const tafEnd = num(taf?.validTimeTo) > 0 ? num(taf.validTimeTo) * 1000 : null;
  const hasTaf = Array.isArray(taf?.fcsts) && taf.fcsts.length > 0;
  const metarCover = metar ? coverOf(metar.clouds) : null;
  const coverAt = (ms: number): Cover | null => {
    if (hasTaf) { const s = tafStateAt(taf, Math.min(ms, (tafEnd ?? ms) - 1000) / 1000); const c = s ? coverOf(s.clouds) : null; if (c) return c; }
    return metarCover;
  };

  // Belysningen se fram från nu när natten redan pågår.
  const from = Math.max(start, Math.floor(nowMs / STEP) * STEP);
  const slots: NightSlot[] = [];
  let maxAlt = -90, maxAt: number | null = null, rise: number | null = null, set: number | null = null, prevUp: boolean | null = null;
  for (let t = start; t < end; t += STEP) {
    const ma = moonAltAt(t, lat, lon), up = ma > 0;
    if (prevUp != null && up !== prevUp) { if (up) rise = t; else set = t; }
    prevUp = up;
    if (t < from) continue;
    if (ma > maxAlt) { maxAlt = ma; maxAt = t; }
    const il = moonIllumination(t);
    const moonL = up ? il.fraction * Math.min(1, Math.sin(ma * rad) / Math.sin(30 * rad)) : 0;
    const twi = Math.max(0, Math.min(1, (sunAltAt(t, lat, lon) + 12) / 6)) * 0.8;
    const cover = coverAt(t);
    const value = Math.max(moonL, twi) * TRANS[cover ?? 'SKC'];
    slots.push({ at: t, value, rating: rateOf(value), moonUp: up, cover });
  }
  if (!slots.length) return null;
  // Upp-/nedgång utanför natten: sök ±12 h så att kortet kan säga "Rises 03:10".
  const cross = (t0: number, dir: 1 | -1, wantUp: boolean) => {
    for (let k = 1; k <= 72; k++) { const t = t0 + dir * k * 10 * MIN; if ((moonAltAt(t, lat, lon) > 0) === wantUp) return t; }
    return null;
  };
  const anyUp = slots.some((s) => s.moonUp);
  if (rise == null && !anyUp) rise = cross(end, 1, true);
  if (set == null && slots[slots.length - 1].moonUp) set = cross(end, 1, false);

  const il = moonIllumination(maxAt ?? slots[0].at);
  const upShare = slots.filter((s) => s.moonUp).length / slots.length;

  // Molnen som gäller större delen av natten + när de ändras.
  const counts = new Map<Cover | null, number>();
  slots.forEach((s) => counts.set(s.cover, (counts.get(s.cover) ?? 0) + 1));
  const main = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const changes: { at: number; cover: Cover }[] = [];
  slots.forEach((s, i) => { if (i > 0 && s.cover && s.cover !== slots[i - 1].cover) changes.push({ at: s.at, cover: s.cover }); });

  // Dimrisk ur METAR:en (temperatur − daggpunkt) och om natten blir klar och lugn.
  let fog: NightLight['fog'] = null;
  const temp = num(metar?.temp), dew = num(metar?.dewp);
  if (Number.isFinite(temp) && Number.isFinite(dew)) {
    const spread = temp - dew;
    const wind = Number.isFinite(num(metar?.wspd)) ? num(metar.wspd) : 0;
    const clearShare = slots.filter((s) => s.cover == null || s.cover === 'SKC' || s.cover === 'FEW').length / slots.length;
    const fogNow = typeof metar?.wxString === 'string' && /\b(FG|BR)\b|FZFG|MIFG|BCFG/.test(metar.wxString);
    const risk: FogRisk = fogNow || (spread <= 3 && clearShare >= 0.5 && wind <= 8) ? 'HIGH'
      : spread <= 1 || (spread <= 3 && clearShare > 0) ? 'MEDIUM' : 'LOW';
    fog = { risk, spread, temp, dew, wind };
  }

  // Betyget = medianen (större delen av natten). Hög dimrisk → högst Good.
  const sorted = [...slots].sort((a, b) => a.value - b.value);
  let rating = rateOf(sorted[Math.floor(sorted.length / 2)].value);
  const capped = fog?.risk === 'HIGH' && rating === 'Great';
  if (capped) rating = 'Good';
  const darkestAt = slots.reduce((a, b) => (b.value < a.value ? b : a)).at;

  return {
    start, end, fullDark: ndA != null && ndB != null ? [ndA, ndB] : null, ongoing, rating, capped, slots, darkestAt,
    moon: { fraction: il.fraction, phase: il.phase, name: moonPhaseName(il.fraction, il.phase), upShare, maxAlt, maxAt: maxAlt > 0 ? maxAt : null, rise, set },
    cloud: { main, source: hasTaf ? 'taf' : metarCover ? 'metar' : null, tafEnds: hasTaf && tafEnd != null && tafEnd < end ? tafEnd : null, changes },
    fog,
  };
}
