// Play på kartorna: en flygning spelas upp med Best weeks lager (ReplayKit). Används av Visited airports
// (AirportMapWidget, till eller från flygplatsen, startar utzoomat) och Global map (GlobalMapModal, bara därifrån,
// startar inzoomat med farkosten på banan som rullar iväg innan kartan zoomar ut).
//
// Tidslinjen i sekunder, pre = tiden på banan (0 i Visited airports):
//   0 … pre            farkosten dyker upp på banan och rullar (bara med roll)
//   pre                föräldern ramar in båda flygplatserna (GlobalAirportMap fitTo)
//   pre+1 … pre+5,8    flygningen, fram till början av finalen (eller in över platsen)
//   pre+5,8 … +3,2     landningen (design 2026-11-23, artifact Xbqp4hTxLnfjQ1qZvt5oB2): föräldern zoomar in på
//                      ankomsten (replayLandFit). Med banedata flygs finalen mot den bana som den loggade
//                      inflygningen anger ("ESDF ILS 19" i remarks) eller som bäst passar kursen in; sättning på
//                      tröskeln och utrullning. Loggad inflygning ritas ut (fjäder för ILS/LOC/GLS/PAR/SRA,
//                      FAF, centrumlinje) och skylten (replayChip) säger typen och skedet. Utan banedata: en
//                      sjunkande sväng över platsen och sättning på punkten.
//   … total            landningsringar, sedan avslutar föräldern
import { Polyline, Polygon, Circle } from 'react-native-maps';
import type { Flight } from '../types/flight';
import { getAircraftCategory } from '../db/flights';
import { getRunwayGeo } from '../constants/runwayGeo';
import { ALL_APPROACHES } from './logflight/ApproachFlow';
import { ReplayAircraft, RippleMarker, StopMarker, gcPoint, gcPath, gcCourse, ease, clamp, angLerp } from './milestones/ReplayKit';
import { toLatLng, headingDeg, lerpPt, nmBetween, type GeoPt } from './milestones/MilestoneMap';

export type ReplayApproach = { app: string; cat: string; dim: '2d' | '3d' };
export type ReplayLand =
  | { kind: 'rwy'; thr: GeoPt; stop: GeoPt; entry: GeoPt; far: GeoPt; hdg: number; ident: string; app: ReplayApproach | null }
  | { kind: 'point'; spiral: GeoPt[]; at: GeoPt };

export type ReplayFlight = {
  icao: string;          // flygplatsen vars kort Play sitter på
  flight: Flight;
  depIcao: string; arrIcao: string;
  dep: GeoPt; arr: GeoPt;
  heli: boolean;
  nm: number;            // från startpunkten (banan eller flygplatsen) till landningens början
  roll: { from: GeoPt; to: GeoPt; heading: number } | null;   // startrullningen på banan (Global map)
  land: ReplayLand;
};

const FLY_START = 1, FLY_LEN = 4.8, LAND_LEN = 3.2;
const FLY_END = (pre: number) => pre + FLY_START + FLY_LEN;
export const replayTotal = (pre: number) => FLY_END(pre) + LAND_LEN + 1;
const FINAL_NM = 4;      // finalen börjar 4 NM före tröskeln
const SPIRAL_NM = 0.6;   // svängen över platsen utan banedata

const angDiff = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
const norm360 = (h: number) => ((h % 360) + 360) % 360;
/** Punkt nm NM bort i riktningen brg (grader), platt approximation (räcker för några NM). */
function offsetPt(p: GeoPt, brg: number, nm: number): GeoPt {
  const r = (brg * Math.PI) / 180;
  return { lat: p.lat + (nm / 60) * Math.cos(r), lon: p.lon + ((nm / 60) * Math.sin(r)) / Math.cos((p.lat * Math.PI) / 180) };
}
const rwyNum = (s: string) => s.replace(/^0+(?=\d)/, '').toUpperCase();

/** Banan som ligger närmast kursen mot ankomsten, i den riktning man startar: rullningen från tröskeln och halvvägs. */
function runwayRoll(icao: string, dep: GeoPt, arr: GeoPt): ReplayFlight['roll'] {
  const rws = getRunwayGeo(icao);
  if (!rws.length) return null;
  const course = headingDeg(dep, arr);
  let best: ReplayFlight['roll'] = null, bestD = 999;
  for (const r of rws) {
    const b = headingDeg(r.le, r.he);
    for (const [s, e, h] of [[r.le, r.he, b], [r.he, r.le, b + 180]] as const) {
      const d = angDiff(h, course);
      if (d < bestD) { bestD = d; best = { from: lerpPt(s, e, 0.08), to: lerpPt(s, e, 0.55), heading: norm360(h) }; }
    }
  }
  return best;
}

/** Den loggade inflygningen till ankomsten ur remarks ("ESDF ILS 19", "ESSA LNAV/VNAV 26"), annars null. */
export function arrivalApproach(remarks: string | null | undefined, arrIcao: string): { app: ReplayApproach; rwy?: string } | null {
  const apps = [...ALL_APPROACHES].sort((a, b) => b.app.length - a.app.length);   // längsta först (ILS CAT II före ILS)
  for (const raw of (remarks || '').split('\n')) {
    const line = raw.trim().toUpperCase();
    if (!line.startsWith(arrIcao + ' ')) continue;
    const rest = line.slice(arrIcao.length + 1).trim();
    const hit = apps.find((a) => rest === a.app.toUpperCase() || rest.startsWith(a.app.toUpperCase() + ' '));
    if (!hit) continue;
    const rwy = rest.slice(hit.app.length).trim().match(/^(\d{1,2}[LCR]?)$/)?.[1];
    return { app: { app: hit.app, cat: hit.cat, dim: hit.dim }, rwy };
  }
  return null;
}

/** Landningen: bana (loggad eller den som passar kursen in) eller en sväng över platsen när banedata saknas. */
function buildLand(arrIcao: string, from: GeoPt, arr: GeoPt, remarks: string | null | undefined): ReplayLand {
  const rws = getRunwayGeo(arrIcao);
  const logged = arrivalApproach(remarks, arrIcao);
  if (rws.length) {
    const course = headingDeg(from, arr);
    let best: { thr: GeoPt; far: GeoPt; hdg: number; ident: string; score: number } | null = null;
    for (const r of rws) {
      const b = headingDeg(r.le, r.he);
      for (const [thr, far, h, ident] of [[r.le, r.he, b, r.leIdent], [r.he, r.le, b + 180, r.heIdent]] as const) {
        // Loggad bana vinner; annars den vars landningsriktning ligger närmast kursen in
        const match = logged?.rwy && rwyNum(String(ident)) === rwyNum(logged.rwy) ? -1000 : 0;
        const score = match + angDiff(norm360(h), course);
        if (!best || score < best.score) best = { thr, far, hdg: norm360(h), ident: String(ident), score };
      }
    }
    if (best) {
      return {
        kind: 'rwy', thr: best.thr, far: best.far, hdg: best.hdg, ident: best.ident,
        entry: offsetPt(best.thr, best.hdg + 180, FINAL_NM), stop: lerpPt(best.thr, best.far, 0.5),
        app: logged?.app ?? null,
      };
    }
  }
  // Ingen banedata: in från kursens håll till en sjunkande sväng som krymper mot punkten
  const brgIn = headingDeg(arr, from);
  const spiral: GeoPt[] = [];
  for (let k = 0; k <= 32; k++) spiral.push(offsetPt(arr, brgIn - (k / 32) * 290, SPIRAL_NM * (1 - k / 32)));
  return { kind: 'point', spiral, at: arr };
}

export async function buildReplay(icao: string, flight: Flight, dep: GeoPt, arr: GeoPt, withRoll: boolean): Promise<ReplayFlight> {
  const depIcao = (flight.dep_place || '').trim().toUpperCase(), arrIcao = (flight.arr_place || '').trim().toUpperCase();
  const heli = (await getAircraftCategory(flight.aircraft_type || '').catch(() => '')) === 'helicopter';
  const roll = withRoll ? runwayRoll(depIcao, dep, arr) : null;
  const start = roll ? roll.to : dep;
  const land = buildLand(arrIcao, start, arr, flight.remarks);
  const entry = land.kind === 'rwy' ? land.entry : land.spiral[0];
  return { icao, flight, depIcao, arrIcao, dep, arr, heli, nm: nmBetween(start, entry), roll, land };
}

/** Rubriken på flygkortet under uppspelningen: "25/01/24 · LAST FLIGHT FROM ETHB" (till/från flygplatsen man tryckte på). */
export function replayCaption(r: ReplayFlight): string {
  const [y, m, d] = String(r.flight.date || '').split('-');
  const date = y && m && d ? `${d}/${m}/${y.slice(-2)}` : '';
  const dir = r.arrIcao === r.icao ? 'TO' : 'FROM';
  return `${date ? `${date} · ` : ''}LAST FLIGHT ${dir} ${r.icao}`;
}

/** Hur långt flygningen har kommit (0–1), för flygkortets förloppslinje (flygningen och landningen). */
export const replayProgress = (t: number, pre: number) => clamp((t - pre - FLY_START) / (FLY_LEN + LAND_LEN), 0, 1);

const landU = (t: number, pre: number) => clamp((t - FLY_END(pre)) / LAND_LEN, 0, 1);
const TOUCH = 0.68;      // andel av landningen då sättningen sker (på banan)

/** Föräldern zoomar in på landningen från strax före finalen: punkterna som ska rymmas, annars null. */
export function replayLandFit(r: ReplayFlight, t: number, pre: number): GeoPt[] | null {
  if (t < FLY_END(pre) - 0.35) return null;
  if (r.land.kind === 'rwy') return [r.land.entry, r.land.thr, r.land.far];
  const a = r.land.at, d = SPIRAL_NM * 1.3;
  return [offsetPt(a, 0, d), offsetPt(a, 90, d), offsetPt(a, 180, d), offsetPt(a, 270, d)];
}

// Inflygningar med fjäder (localizer/kursriktning) och de med glidbana (3D)
const FEATHER_CATS = new Set(['ILS', 'LOC', 'GLS', 'PAR', 'Radar']);

/** Skylten under landningen: inflygningens typ och skedet ("ILS 19 · On glide path 3°"), annars null. */
export function replayChip(r: ReplayFlight, t: number, pre: number): { code: string; text: string; approach: boolean } | null {
  if (t < FLY_END(pre) - 0.2) return null;
  const u = landU(t, pre);
  if (r.land.kind === 'point') {
    return u < 0.85 ? { code: r.arrIcao, text: 'Descending over the field', approach: false } : { code: r.arrIcao, text: 'Landed', approach: false };
  }
  const { app, ident } = r.land;
  if (u >= 0.92) return { code: r.arrIcao, text: 'Landed', approach: false };
  if (u >= TOUCH) return { code: `RWY ${ident}`, text: 'Touchdown', approach: false };
  if (app) {
    const code = `${app.app} ${ident}`;
    if (u < 0.18) return { code, text: FEATHER_CATS.has(app.cat) ? 'Localizer captured' : 'Established on final', approach: true };
    return { code, text: app.dim === '3d' ? 'On glide path 3°' : 'On final', approach: true };
  }
  return { code: `RWY ${ident}`, text: 'Final', approach: false };
}

export function FlightReplayLayer({ r, t, pre, playing, labels = false }: {
  r: ReplayFlight; t: number; pre: number; playing: boolean;
  labels?: boolean;   // koderna vid båda flygplatserna (Global map: utzoomat syns inte alla flygplatser)
}) {
  const start = r.roll ? r.roll.to : r.dep;
  const entry = r.land.kind === 'rwy' ? r.land.entry : r.land.spiral[0];
  const onRunway = !!r.roll && t < pre;
  const f = ease(clamp((t - pre - FLY_START) / FLY_LEN, 0, 1));
  const landing = t >= FLY_END(pre);
  const u = landU(t, pre);
  let p: GeoPt, heading: number, lift: number;
  if (onRunway && r.roll) {
    const x = clamp((t - 0.5) / Math.max(0.1, pre - 0.5), 0, 1);
    p = lerpPt(r.roll.from, r.roll.to, x * x);   // accelererar
    heading = r.roll.heading; lift = 0;
  } else if (!landing) {
    p = gcPoint(start, entry, f);
    const course = gcCourse(start, entry, f);
    heading = r.roll ? angLerp(r.roll.heading, course, ease(clamp(f / 0.08, 0, 1))) : course;
    // Mot slutet vrids nosen mot finalens riktning
    if (r.land.kind === 'rwy') heading = angLerp(heading, r.land.hdg, ease(clamp((f - 0.9) / 0.1, 0, 1)));
    lift = Math.sin(Math.PI * Math.min(0.5, f)) * 6;   // stiger, håller höjden in mot finalen
  } else if (r.land.kind === 'rwy') {
    const L = r.land;
    if (u < TOUCH) { p = lerpPt(L.entry, L.thr, u / TOUCH); lift = 6 * (1 - u / TOUCH); }
    else { const x = (u - TOUCH) / (1 - TOUCH); p = lerpPt(L.thr, L.stop, 1 - (1 - x) * (1 - x)); lift = 0; }   // bromsar in
    heading = L.hdg;
  } else {
    const S = r.land.spiral, k = Math.min(S.length - 1, (u / 0.85) * (S.length - 1));
    const i = Math.min(S.length - 2, Math.floor(k));
    p = u >= 0.85 ? r.land.at : lerpPt(S[i], S[i + 1], k - i);
    heading = u >= 0.85 ? headingDeg(S[S.length - 2], S[S.length - 1]) : headingDeg(S[i], S[i + 1]);
    lift = 6 * (1 - Math.min(1, u / 0.85));
  }
  const showPlane = t >= (r.roll ? 0.15 : 0);
  const touchdown = r.land.kind === 'rwy' ? landing && u >= TOUCH : landing && u >= 0.85;
  const land = r.land;
  const showApproach = t >= FLY_END(pre) - 0.35;
  return (
    <>
      {t >= pre && !landing && (
        <Polyline coordinates={gcPath(start, entry, 0, 1, r.nm).map(toLatLng)} strokeColor="rgba(255,255,255,0.45)" strokeWidth={1.5} lineDashPattern={[5, 6]} zIndex={6} />
      )}
      {f > 0.002 && (
        <Polyline coordinates={gcPath(start, entry, 0, f, r.nm).map(toLatLng)} strokeColor="#67E8F9" strokeWidth={3} lineCap="round" zIndex={7} />
      )}
      {/* Finalen: centrumlinjen, och för en loggad inflygning fjädern (ILS/LOC/GLS/PAR/SRA) och FAF */}
      {showApproach && land.kind === 'rwy' && (() => {
        const far = offsetPt(land.thr, land.hdg + 180, FINAL_NM * 1.35);
        const side = 0.45;
        return (
          <>
            {land.app && FEATHER_CATS.has(land.app.cat) && (
              <Polygon
                coordinates={[land.thr, offsetPt(far, land.hdg - 90, side), offsetPt(far, land.hdg + 90, side)].map(toLatLng)}
                fillColor="rgba(0,200,232,0.13)" strokeColor="rgba(0,200,232,0.4)" strokeWidth={1} zIndex={5} />
            )}
            <Polyline coordinates={[land.thr, far].map(toLatLng)} strokeColor={land.app ? 'rgba(0,200,232,0.75)' : 'rgba(255,255,255,0.45)'} strokeWidth={1.4} lineDashPattern={[6, 6]} zIndex={6} />
            {land.app && <Circle center={toLatLng(land.entry)} radius={110} fillColor="#FFB830" strokeColor="#06101E" strokeWidth={1} zIndex={8} />}
            {landing && <Polyline coordinates={[land.entry, p].map(toLatLng)} strokeColor="#67E8F9" strokeWidth={3} lineCap="round" zIndex={7} />}
          </>
        );
      })()}
      {showApproach && land.kind === 'point' && landing && (
        <Polyline coordinates={land.spiral.slice(0, Math.max(2, Math.ceil((u / 0.85) * land.spiral.length))).map(toLatLng)} strokeColor="#67E8F9" strokeWidth={3} lineCap="round" zIndex={7} />
      )}
      {labels && t >= pre && !landing && <StopMarker p={r.dep} code={r.depIcao} visited pin />}
      {labels && t >= pre && !landing && <StopMarker p={r.arr} code={r.arrIcao} visited pin />}
      {touchdown && <RippleMarker key={`rip-${r.flight.id}`} p={land.kind === 'rwy' ? land.thr : land.at} />}
      {showPlane && (
        <ReplayAircraft p={p} heli={r.heli} heading={heading} spinning={playing && r.heli} lift={lift} />
      )}
    </>
  );
}
