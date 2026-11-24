// Play på kartorna: en flygning spelas upp med Best weeks lager (ReplayKit). Används av Visited airports
// (AirportMapWidget) och Global map (GlobalMapModal). Design 2026-11-24 (artifact Hn6EHQxheL9hnyjwvvziAH),
// byggd på landningsdesignen 2026-11-23 (artifact Xbqp4hTxLnfjQ1qZvt5oB2).
//
// Uppspelningen är en kedja av delar (grupper), var och en med egna segment:
//   dep    start på avgångsbanan, alltid inzoomat (flygplan: uppställd + startrullning; helikopter: lyfter)
//   leg    etapp till nästa plats; kameran ramar in sträckan. Etapperna delar 4,8 s efter längd, minst 1,2 s var.
//   stop   stopp ur remarks ("ESSB LA - ILS 30"): Low approach, Touch & go, Pickup/Drop off, Hot refuel,
//          var och en med sitt förfarande (flygplan och helikopter skiljer sig). Kameran zoomar in.
//   arr    landningen: finalen mot den loggade banan ("ESSA ILS 19") eller den som passar kursen, sättning och
//          utrullning; utan banedata en sjunkande sväng över platsen.
// Föräldern ramar in den del som börjar inom 0,35 s (replayFit) och visar skylten (replayChip). Banorna ritas
// vid alla flygplatser i rutten under hela uppspelningen; den som används lyser cyan.
import { Polyline, Polygon, Circle } from 'react-native-maps';
import type { Flight } from '../types/flight';
import { getAircraftCategory } from '../db/flights';
import { getAirportCoordinates } from '../db/icao';
import { getRunwayGeo, runwayCorners, type RunwayGeo } from '../constants/runwayGeo';
import { ALL_APPROACHES } from './logflight/ApproachFlow';
import { ReplayAircraft, RippleMarker, StopMarker, gcPoint, gcCourse, clamp } from './milestones/ReplayKit';
import { toLatLng, headingDeg, lerpPt, nmBetween, type GeoPt } from './milestones/MilestoneMap';

export type ReplayApproach = { app: string; cat: string; dim: '2d' | '3d' };
export type StopKind = 'LA' | 'TNG' | 'PU' | 'DO' | 'HR';
type RwEnd = { thr: GeoPt; far: GeoPt; hdg: number; ident: string; rw: RunwayGeo; icao: string };
type Pose = { p: GeoPt; heading: number; lift: number; touch?: number; ring?: number };
export type ReplayChipInfo = { code: string; text: string; approach: boolean; tag?: string };
type Seg = { t0: number; dur: number; f: (u: number) => Pose; chip: ReplayChipInfo | null | ((u: number) => ReplayChipInfo | null) };
type Group = {
  type: 'dep' | 'leg' | 'stop' | 'arr'; t0: number; t1: number; fit: GeoPt[];
  rwKey?: string;                                   // banan som lyser under delen
  approach?: { thr: GeoPt; hdg: number; entry: GeoPt; feather: boolean } | null;
  touchAt?: GeoPt | null;                           // landningsringarna
};

export type ReplayFlight = {
  icao: string;          // flygplatsen vars kort Play sitter på
  flight: Flight;
  depIcao: string; arrIcao: string;
  dep: GeoPt; arr: GeoPt;
  heli: boolean;
  places: { icao: string; p: GeoPt }[];            // avgång, stoppen, ankomst
  runways: { icao: string; rws: RunwayGeo[] }[];
  segs: Seg[]; groups: Group[];
  total: number;
  marks: number[];       // stoppens lägen 0–1 på flygkortets förloppslinje
  trail: { t: number; p: GeoPt }[];
};

const LEG_TOTAL = 5.2, LEG_MIN = 1.6;
const CAM_LEAD = 0.9;     // kameran börjar glida mot nästa del så här långt innan (s)
export const REPLAY_CAM_MS = 1300;   // kamerans glidning mellan delarna (ms)
const FINAL_NM = 4;      // finalen börjar 4 NM före tröskeln
const SPIRAL_NM = 0.6;   // svängen över platsen utan banedata
const LIFT = 6;          // ReplayAircraft lift vid full höjd
const MAX_FULL_STOPS = 3;

// Inflygningar med fjäder (localizer/kursriktning)
const FEATHER_CATS = new Set(['ILS', 'LOC', 'GLS', 'PAR', 'Radar']);

const angDiff = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
const norm360 = (h: number) => ((h % 360) + 360) % 360;
const turnTo = (a: number, b: number, e: number) => a + (((((b - a) % 360) + 540) % 360) - 180) * e;
const ss = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
const easeIn = (t: number) => t * t;
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Punkt nm NM bort i riktningen brg (grader), platt approximation (räcker för några NM). */
function offsetPt(p: GeoPt, brg: number, nm: number): GeoPt {
  const r = (brg * Math.PI) / 180;
  return { lat: p.lat + (nm / 60) * Math.cos(r), lon: p.lon + ((nm / 60) * Math.sin(r)) / Math.cos((p.lat * Math.PI) / 180) };
}
const rwyNum = (s: string) => String(s).replace(/^0+(?=\d)/, '').toUpperCase().replace(/[LCR]$/, '');
const rwKeyOf = (e: RwEnd) => `${e.icao}-${e.rw.leIdent}/${e.rw.heIdent}`;

/** Banänden att använda: loggad bana vinner (numret räcker, 19 → 19L/19R, då den längsta), annars den vars
 *  riktning ligger närmast kursen. */
function pickRunway(icao: string, logged: string | undefined, course: number): RwEnd | null {
  let best: (RwEnd & { s: number }) | null = null;
  for (const rw of getRunwayGeo(icao)) {
    const b = headingDeg(rw.le, rw.he);
    for (const [thr, far, h, ident] of [[rw.le, rw.he, b, rw.leIdent], [rw.he, rw.le, b + 180, rw.heIdent]] as const) {
      const id = String(ident);
      const m = logged && rwyNum(id) === rwyNum(logged)
        ? (id.toUpperCase() === logged.toUpperCase() ? -100000 : -10000 - (rw.lengthM || 0) / 10) : 0;
      const s = m + angDiff(norm360(h), course);
      if (!best || s < best.s) best = { thr, far, hdg: norm360(h), ident: id, rw, icao, s };
    }
  }
  return best;
}

/** "ILS 19" / "LNAV/VNAV 26" → inflygningen och ev. bana. */
function parseApproach(rest: string): { app: ReplayApproach; rwy?: string } | null {
  const r = rest.trim().toUpperCase();
  const hit = [...ALL_APPROACHES].sort((a, b) => b.app.length - a.app.length)   // längsta först (ILS CAT II före ILS)
    .find((a) => r === a.app.toUpperCase() || r.startsWith(a.app.toUpperCase() + ' '));
  if (!hit) return null;
  const rwy = r.slice(hit.app.length).trim().match(/^(\d{1,2}[LCR]?)$/)?.[1];
  return { app: { app: hit.app, cat: hit.cat, dim: hit.dim }, rwy };
}

/** Den loggade inflygningen till ankomsten ur remarks ("ESDF ILS 19", "ESSA LNAV/VNAV 26"), annars null. */
export function arrivalApproach(remarks: string | null | undefined, arrIcao: string): { app: ReplayApproach; rwy?: string } | null {
  for (const raw of (remarks || '').split('\n')) {
    const line = raw.trim().toUpperCase();
    if (!line.startsWith(arrIcao + ' ')) continue;
    const a = parseApproach(line.slice(arrIcao.length + 1));
    if (a) return a;
  }
  return null;
}

type StopLine = { icao: string; kind: StopKind; approach: { app: ReplayApproach; rwy?: string } | null };
/** Stoppen i remarks i den ordning raderna står (som Log flight skriver dem): "ESSB LA - ILS 30", "ESCF PU". */
export function replayStops(remarks: string | null | undefined): StopLine[] {
  const out: StopLine[] = [];
  for (const raw of (remarks || '').split('\n')) {
    const m = raw.trim().match(/^([A-Z0-9]{2,4})\s+(TnG|LA|PU\/DO|PU|DO|HR)\b(?:\s+-\s+(.+))?$/i);
    if (!m) continue;
    const t = m[2].toUpperCase();
    const kind: StopKind = t === 'TNG' ? 'TNG' : t === 'LA' ? 'LA' : t === 'HR' ? 'HR' : t === 'DO' ? 'DO' : 'PU';
    out.push({ icao: m[1].toUpperCase(), kind, approach: m[3] ? parseApproach(m[3]) : null });
  }
  return out;
}

const KIND: Record<StopKind, { label: string; tag: string }> = {
  LA: { label: 'Low approach', tag: 'LOW APPROACH' }, TNG: { label: 'Touch & go', tag: 'TOUCH & GO' },
  PU: { label: 'Pickup', tag: 'PICKUP' }, DO: { label: 'Drop off', tag: 'DROP OFF' }, HR: { label: 'Hot refuel', tag: 'HOT REFUEL' },
};

// Etapp: kort sträcka = mjuk kurva (Bézier) som går ut i startriktningen och in på finalen; lång sträcka =
// storcirkel där nosen vrids från startriktningen och in mot finalen i ändarna.
type Leg = { L: number; at: (s: number) => { p: GeoPt; heading: number }; pts: GeoPt[] };
function makeLeg(A: GeoPt, hA: number, B: GeoPt, hB: number): Leg {
  const L = nmBetween(A, B);
  if (L > 150) {
    return {
      L, pts: [A, gcPoint(A, B, 0.5), B],
      at: (s) => {
        let h = gcCourse(A, B, s);
        h = turnTo(h, hA, 1 - ss(s / 0.06));
        h = turnTo(h, hB, ss((s - 0.94) / 0.06));
        return { p: gcPoint(A, B, s), heading: norm360(h) };
      },
    };
  }
  const k = Math.min(L * 0.38, 22);
  const P1 = offsetPt(A, hA, k), P2 = offsetPt(B, hB + 180, k);
  const bez = (t: number): GeoPt => {
    const m = 1 - t;
    return {
      lat: m * m * m * A.lat + 3 * m * m * t * P1.lat + 3 * m * t * t * P2.lat + t * t * t * B.lat,
      lon: m * m * m * A.lon + 3 * m * m * t * P1.lon + 3 * m * t * t * P2.lon + t * t * t * B.lon,
    };
  };
  const N = 80, pts: GeoPt[] = [A], cum = [0];
  for (let i = 1; i <= N; i++) { pts.push(bez(i / N)); cum.push(cum[i - 1] + nmBetween(pts[i - 1], pts[i])); }
  const total = cum[N] || 1;
  const byS = (s: number): GeoPt => {
    const d = clamp(s, 0, 1) * total;
    let i = 1; while (i < N && cum[i] < d) i++;
    return lerpPt(pts[i - 1], pts[i], (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1));
  };
  return { L: total, pts: [A, bez(0.25), bez(0.5), bez(0.75), B], at: (s) => ({ p: byS(s), heading: headingDeg(byS(Math.max(0, s - 0.004)), byS(Math.min(1, s + 0.004))) }) };
}

// Hur stoppet eller ankomsten nås: bana (final från entry mot tröskeln) eller punkt (in från kursens håll).
type Target = { kind: 'rwy'; end: RwEnd; entry: GeoPt; approach: ReplayApproach | null } | { kind: 'point'; at: GeoPt; entry: GeoPt; hdg: number };
function targetFor(icao: string, at: GeoPt, from: GeoPt, logged: { app: ReplayApproach; rwy?: string } | null): Target {
  const course = headingDeg(from, at);
  const end = pickRunway(icao, logged?.rwy, course);
  if (end) return { kind: 'rwy', end, entry: offsetPt(end.thr, end.hdg + 180, FINAL_NM), approach: logged?.app ?? null };
  return { kind: 'point', at, entry: offsetPt(at, course + 180, 1.2), hdg: course };
}

export async function buildReplay(icao: string, flight: Flight, dep: GeoPt, arr: GeoPt): Promise<ReplayFlight> {
  const depIcao = (flight.dep_place || '').trim().toUpperCase(), arrIcao = (flight.arr_place || '').trim().toUpperCase();
  const heli = (await getAircraftCategory(flight.aircraft_type || '').catch(() => '')) === 'helicopter';
  // Stoppen med kända positioner (de utan position hoppas över)
  const raw = replayStops(flight.remarks);
  const coords = raw.length ? await getAirportCoordinates([...new Set(raw.map((s) => s.icao))]).catch(() => []) : [];
  const stops = raw.flatMap((s) => {
    const c = coords.find((x) => x.icao.toUpperCase() === s.icao);
    return c ? [{ ...s, p: { lat: c.lat, lon: c.lon } as GeoPt }] : [];
  });

  const segs: Seg[] = [], groups: Group[] = [];
  let T = 0;
  const seg = (dur: number, f: Seg['f'], chip: Seg['chip']) => { segs.push({ t0: T, dur, f, chip }); T += dur; };
  const open = (g: Omit<Group, 't0' | 't1'>): Group => { const gr: Group = { ...g, t0: T, t1: T }; groups.push(gr); return gr; };
  const close = (g: Group) => { g.t1 = T; };
  const move = (a: GeoPt, b: GeoPt, l0: number, l1: number, e: (u: number) => number = (u) => u): Seg['f'] => {
    const hd = headingDeg(a, b);
    return (u) => ({ p: lerpPt(a, b, e(u)), heading: hd, lift: mix(l0, l1, u) * LIFT });
  };
  const hold = (p: GeoPt, heading: number, lift: number): Seg['f'] => () => ({ p, heading, lift: lift * LIFT });

  // Helikopterns stopp (och alla stopp utan banedata): hovra, sätta ned, stå, lyfta
  const heliStop = (kind: StopKind, at: GeoPt, h: number, out: GeoPt, code: string, tag: string, rwCode: string) => {
    if (kind === 'LA') {
      seg(0.7, hold(at, h, 0.08), { code: rwCode, tag, text: 'Low approach', approach: false });
      seg(1.4, move(at, out, 0.08, 0.6, easeIn), { code, tag, text: 'Go around', approach: false });
    } else if (kind === 'TNG') {
      seg(0.5, (u) => ({ p: at, heading: h, lift: 0.08 * (1 - u) * LIFT, touch: u }), { code: rwCode, tag, text: 'Touchdown', approach: false });
      seg(0.5, (u) => ({ p: at, heading: h, lift: 0.12 * u * LIFT }), { code: rwCode, tag, text: 'Touch & go', approach: false });
      seg(1.4, move(at, out, 0.12, 0.6, easeIn), { code, tag, text: 'Take-off', approach: false });
    } else {
      const dwell = kind === 'HR' ? 2.0 : 1.1;
      seg(0.5, (u) => ({ p: at, heading: h, lift: 0.08 * (1 - u) * LIFT, touch: u }), { code, tag, text: 'Touchdown', approach: false });
      seg(dwell, (u) => ({ p: at, heading: h, lift: 0, ring: u }), { code, tag, text: KIND[kind].label, approach: false });
      seg(0.4, (u) => ({ p: at, heading: h, lift: 0.15 * u * LIFT }), { code, tag, text: 'Lift-off', approach: false });
      seg(1.4, move(at, out, 0.15, 0.6, easeIn), { code, tag, text: 'Take-off', approach: false });
    }
  };

  // 1. Start: alltid på avgångsbanan (den som passar kursen mot första platsen)
  const firstNext = stops[0]?.p ?? arr;
  const depEnd = pickRunway(depIcao, undefined, headingDeg(dep, firstNext));
  let P0: GeoPt, h0: number;
  {
    const tag = `${depIcao} · DEPARTURE`;
    if (depEnd) {
      const lined = lerpPt(depEnd.thr, depEnd.far, 0.06);
      const start = lerpPt(depEnd.thr, depEnd.far, heli ? 0.35 : 0.6);
      P0 = start; h0 = depEnd.hdg;
      const g = open({ type: 'dep', fit: [offsetPt(depEnd.thr, depEnd.hdg + 180, 0.6), depEnd.thr, depEnd.far], rwKey: rwKeyOf(depEnd) });
      seg(0.6, hold(lined, h0, 0), { code: `RWY ${depEnd.ident}`, tag, text: heli ? 'Ready' : 'Lined up', approach: false });
      if (heli) seg(1.9, (u) => ({ p: lerpPt(lined, start, ss(u)), heading: depEnd.hdg, lift: 0.3 * ss(u) * LIFT }), { code: depIcao, tag, text: 'Lift-off', approach: false });
      else seg(2.0, (u) => ({ p: lerpPt(lined, start, easeIn(u)), heading: depEnd.hdg, lift: (u > 0.7 ? (0.15 * (u - 0.7)) / 0.3 : 0) * LIFT }), { code: `RWY ${depEnd.ident}`, tag, text: 'Take-off', approach: false });
      close(g);
    } else {
      P0 = dep; h0 = headingDeg(dep, firstNext);
      const hd = h0;
      const g = open({ type: 'dep', fit: [offsetPt(dep, 0, 1.2), offsetPt(dep, 90, 1.2), offsetPt(dep, 180, 1.2), offsetPt(dep, 270, 1.2)] });
      seg(0.5, hold(dep, hd, 0), { code: depIcao, tag, text: heli ? 'Ready' : 'Departure', approach: false });
      seg(1.0, (u) => ({ p: dep, heading: hd, lift: 0.3 * ss(u) * LIFT }), { code: depIcao, tag, text: heli ? 'Lift-off' : 'Take-off', approach: false });
      close(g);
    }
  }

  // Planen i ordning: etapp, stopp, etapp, …, landning. Etappernas tid bestäms när alla längder är kända.
  type Plan = { leg: Leg; a0: number } | { build: () => void };
  const plans: Plan[] = [];
  let cur = P0, curH = h0, curLift = heli ? 0.3 : 0.15;

  stops.forEach((s, i) => {
    const full = i < MAX_FULL_STOPS;
    const kind: StopKind = full ? s.kind : 'LA';
    const tgt = targetFor(s.icao, s.p, cur, s.approach);
    plans.push({ leg: makeLeg(cur, curH, tgt.entry, tgt.kind === 'rwy' ? tgt.end.hdg : tgt.hdg), a0: curLift });
    // Var stoppet sker och åt vilket håll farkosten lämnar det
    let out: GeoPt, outH: number, stopPt: GeoPt;
    if (tgt.kind === 'rwy') {
      const e = tgt.end;
      stopPt = heli ? ((kind === 'LA' || kind === 'TNG') ? lerpPt(e.thr, e.far, 0.18) : offsetPt(lerpPt(e.thr, e.far, 0.5), e.hdg + 90, 0.12)) : e.thr;
      out = offsetPt(heli ? stopPt : e.far, e.hdg, heli ? 1.1 : 1.3); outH = e.hdg;
    } else {
      stopPt = tgt.at; out = offsetPt(tgt.at, tgt.hdg, 1.2); outH = tgt.hdg;
    }
    const tag = `STOP ${i + 1} · ${s.icao} · ${KIND[s.kind].tag}`;
    plans.push({ build: () => {
      if (!full) {   // fler än tre stopp: kort överflygning utan inzoomning
        const g = open({ type: 'stop', fit: [] });
        seg(0.8, move(tgt.entry, out, 0.35, 0.6), { code: s.icao, tag, text: KIND[s.kind].label, approach: false });
        close(g); return;
      }
      if (tgt.kind === 'rwy') {
        const e = tgt.end, rid = e.ident, app = tgt.approach;
        const feather = !!app && FEATHER_CATS.has(app.cat);
        const g = open({ type: 'stop', fit: [tgt.entry, e.thr, e.far, out], rwKey: rwKeyOf(e), approach: app ? { thr: e.thr, hdg: e.hdg, entry: tgt.entry, feather } : null, touchAt: kind === 'LA' ? null : stopPt });
        const appChip = (u: number): ReplayChipInfo => app
          ? { code: `${app.app} ${rid}`, tag, text: u < 0.2 ? (feather ? 'Localizer captured' : 'Established on final') : (app.dim === '3d' ? 'On glide path 3°' : 'On final'), approach: true }
          : { code: `RWY ${rid}`, tag, text: 'Final', approach: false };
        const S = (x: number) => lerpPt(e.thr, e.far, x);
        if (!heli) {
          seg(1.8, move(tgt.entry, e.thr, 0.35, 0.05), appChip);
          if (kind === 'LA') {
            seg(0.8, move(e.thr, S(0.75), 0.05, 0.09), { code: `RWY ${rid}`, tag, text: 'Low approach', approach: false });
            seg(1.4, move(S(0.75), out, 0.09, 0.6, easeIn), { code: s.icao, tag, text: 'Go around', approach: false });
          } else if (kind === 'TNG') {
            const f = move(e.thr, S(0.32), 0.05, 0);
            seg(0.7, (u) => ({ ...f(u), touch: u }), { code: `RWY ${rid}`, tag, text: 'Touchdown', approach: false });
            seg(0.6, move(S(0.32), S(0.72), 0, 0.02), { code: `RWY ${rid}`, tag, text: 'Touch & go', approach: false });
            seg(1.4, move(S(0.72), out, 0.02, 0.6, easeIn), { code: s.icao, tag, text: 'Take-off', approach: false });
          } else {
            const at = S(0.45), dwell = kind === 'HR' ? 2.0 : 1.1, f = move(e.thr, at, 0.05, 0, easeOut);
            g.touchAt = at;
            seg(0.9, (u) => ({ ...f(u), touch: u }), { code: `RWY ${rid}`, tag, text: 'Touchdown', approach: false });
            seg(dwell, (u) => ({ p: at, heading: e.hdg, lift: 0, ring: u }), { code: s.icao, tag, text: KIND[kind].label, approach: false });
            seg(1.6, (u) => ({ p: lerpPt(at, out, easeIn(u)), heading: e.hdg, lift: (u < 0.45 ? 0 : (0.6 * (u - 0.45)) / 0.55) * LIFT }), { code: s.icao, tag, text: 'Take-off', approach: false });
          }
        } else {
          seg(1.9, move(tgt.entry, stopPt, 0.35, 0.08, easeOut), appChip);
          heliStop(kind, stopPt, headingDeg(tgt.entry, stopPt), out, s.icao, tag, `RWY ${rid}`);
        }
        close(g);
      } else {
        // Ingen banedata: in mot platsen, LA vänder lågt, övriga landar på punkten
        const g = open({ type: 'stop', fit: [tgt.entry, offsetPt(tgt.at, 0, 1), offsetPt(tgt.at, 90, 1), offsetPt(tgt.at, 180, 1), offsetPt(tgt.at, 270, 1)], touchAt: kind === 'LA' ? null : tgt.at });
        seg(1.8, move(tgt.entry, tgt.at, 0.35, 0.08, easeOut), { code: s.icao, tag, text: 'Over the field', approach: false });
        heliStop(kind, tgt.at, tgt.hdg, out, s.icao, tag, s.icao);
        close(g);
      }
    } });
    cur = out; curH = outH; curLift = 0.6;
  });

  // Ankomsten
  const arrTgt = targetFor(arrIcao, arr, cur, arrivalApproach(flight.remarks, arrIcao));
  const spiralStart = offsetPt(arr, headingDeg(arr, cur), SPIRAL_NM);
  if (arrTgt.kind === 'rwy') plans.push({ leg: makeLeg(cur, curH, arrTgt.entry, arrTgt.end.hdg), a0: curLift });
  else plans.push({ leg: makeLeg(cur, curH, spiralStart, headingDeg(cur, arr)), a0: curLift });
  plans.push({ build: () => {
    const tag = `${arrIcao} · ARRIVAL`;
    if (arrTgt.kind === 'rwy') {
      const e = arrTgt.end, rid = e.ident, app = arrTgt.approach;
      const feather = !!app && FEATHER_CATS.has(app.cat);
      const touchP = heli ? lerpPt(e.thr, e.far, 0.15) : e.thr;
      const g = open({ type: 'arr', fit: [arrTgt.entry, e.thr, e.far], rwKey: rwKeyOf(e), approach: { thr: e.thr, hdg: e.hdg, entry: arrTgt.entry, feather }, touchAt: touchP });
      seg(2.2, move(arrTgt.entry, touchP, 0.35, heli ? 0.06 : 0.05, heli ? easeOut : undefined), (u) => app
        ? { code: `${app.app} ${rid}`, tag, text: u < 0.18 ? (feather ? 'Localizer captured' : 'Established on final') : (app.dim === '3d' ? 'On glide path 3°' : 'On final'), approach: true }
        : { code: `RWY ${rid}`, tag, text: 'Final', approach: false });
      let endP = touchP;
      if (heli) seg(0.9, (u) => ({ p: touchP, heading: e.hdg, lift: 0.06 * (1 - u) * LIFT, touch: u }), { code: `RWY ${rid}`, tag, text: 'Touchdown', approach: false });
      else {
        endP = lerpPt(e.thr, e.far, 0.5);
        const f = move(e.thr, endP, 0.05, 0, easeOut);
        seg(1.0, (u) => ({ ...f(u), touch: u }), { code: `RWY ${rid}`, tag, text: 'Touchdown', approach: false });
      }
      seg(0.9, hold(endP, e.hdg, 0), { code: arrIcao, tag, text: 'Landed', approach: false });
      close(g);
    } else {
      const brgIn = headingDeg(arr, spiralStart);
      const spiral: GeoPt[] = [];
      for (let k = 0; k <= 32; k++) spiral.push(offsetPt(arr, brgIn - (k / 32) * 290, SPIRAL_NM * (1 - k / 32)));
      const endH = headingDeg(spiral[31], spiral[32]);
      const d = SPIRAL_NM * 1.3;
      const g = open({ type: 'arr', fit: [offsetPt(arr, 0, d), offsetPt(arr, 90, d), offsetPt(arr, 180, d), offsetPt(arr, 270, d)], touchAt: arr });
      seg(2.4, (u) => {
        const k = Math.min(spiral.length - 1, u * (spiral.length - 1)), i = Math.min(spiral.length - 2, Math.floor(k));
        return { p: lerpPt(spiral[i], spiral[i + 1], k - i), heading: headingDeg(spiral[i], spiral[i + 1]), lift: 0.35 * (1 - u) * LIFT };
      }, { code: arrIcao, tag, text: 'Descending over the field', approach: false });
      seg(0.4, (u) => ({ p: arr, heading: endH, lift: 0, touch: u }), { code: arrIcao, tag, text: 'Touchdown', approach: false });
      seg(0.9, hold(arr, endH, 0), { code: arrIcao, tag, text: 'Landed', approach: false });
      close(g);
    }
  } });

  // Etapperna delar LEG_TOTAL efter längd (minst LEG_MIN); sedan byggs allt i ordning
  const legs = plans.filter((p): p is { leg: Leg; a0: number } => 'leg' in p);
  const sumL = legs.reduce((s, l) => s + l.leg.L, 0) || 1;
  for (const pl of plans) {
    if ('leg' in pl) {
      const { leg, a0 } = pl;
      const g = open({ type: 'leg', fit: leg.pts });
      const dur = Math.max(LEG_MIN, (LEG_TOTAL * leg.L) / sumL);
      const legLift = (u: number) => (u < 0.3 ? a0 + (1 - a0) * ss(u / 0.3) : u > 0.6 ? 1 - 0.65 * ss((u - 0.6) / 0.4) : 1);
      // Farten in i och ut ur etappen nära finalens och startens fart (≈ 2,3 NM/s, finalens 4 NM på 1,8 s), så att farkosten saktar in
      // mjukt mot finalen och accelererar mjukt efter starten i stället för att hoppa i fart.
      const vEnd = clamp((2.3 * dur) / Math.max(0.1, leg.L), 0.15, 1);
      const sOf = (u: number) => { const u2 = u * u, u3 = u2 * u; return (u3 - 2 * u2 + u) * vEnd + (-2 * u3 + 3 * u2) + (u3 - u2) * vEnd; };
      seg(dur, (u) => { const a = leg.at(clamp(sOf(u), 0, 1)); return { p: a.p, heading: a.heading, lift: legLift(u) * LIFT }; }, null);
      close(g);
    } else pl.build();
  }
  T += 0.4;   // landningsringarna hinner synas innan föräldern avslutar
  groups[groups.length - 1].t1 = T;

  const r: ReplayFlight = {
    icao, flight, depIcao, arrIcao, dep, arr, heli,
    places: [{ icao: depIcao, p: dep }, ...stops.map((s) => ({ icao: s.icao, p: s.p })), { icao: arrIcao, p: arr }],
    runways: [...new Set([depIcao, ...stops.map((s) => s.icao), arrIcao])].map((ic) => ({ icao: ic, rws: getRunwayGeo(ic) })).filter((x) => x.rws.length > 0),
    segs, groups, total: T,
    marks: groups.filter((g) => g.type === 'stop').map((g) => (g.t0 + g.t1) / 2 / T),
    trail: [],
  };
  for (let x = 0; x <= T; x += 0.05) r.trail.push({ t: x, p: replayPose(r, x).p });
  return r;
}

function segAt(r: ReplayFlight, t: number): { s: Seg; u: number } {
  const x = clamp(t, 0, r.total);
  let s = r.segs[0];
  for (const g of r.segs) { if (g.t0 <= x) s = g; else break; }
  return { s, u: clamp((x - s.t0) / s.dur, 0, 1) };
}
function replayPose(r: ReplayFlight, t: number): Pose { const { s, u } = segAt(r, t); return s.f(u); }
function groupAt(r: ReplayFlight, t: number): Group {
  let g = r.groups[0];
  for (const x of r.groups) if (x.t0 <= t) g = x;
  return g;
}

export const replayTotal = (r: ReplayFlight | null | undefined) => r?.total ?? 10;
export const replayProgress = (t: number, r: ReplayFlight) => clamp(t / r.total, 0, 1);

/** Kameran: den del som börjar inom CAM_LEAD (inzoomat på banan, stoppen och landningen; etappen inramad). */
export function replayFit(r: ReplayFlight, t: number): { key: string; pts: GeoPt[] } {
  let i = r.groups.indexOf(groupAt(r, Math.min(r.total, t + CAM_LEAD)));
  // Korta överflygningar (fler än tre stopp) zoomar inte: delen före fortsätter gälla
  while (i > 0 && !r.groups[i].fit.length) i--;
  return { key: `${r.flight.id}-g${i}`, pts: r.groups[i].fit };
}

/** Rubriken på flygkortet under uppspelningen: "25/01/24 · LAST FLIGHT FROM ETHB" (till/från flygplatsen man tryckte på). */
export function replayCaption(r: ReplayFlight): string {
  const [y, m, d] = String(r.flight.date || '').split('-');
  const date = y && m && d ? `${d}/${m}/${y.slice(-2)}` : '';
  const dir = r.arrIcao === r.icao ? 'TO' : 'FROM';
  return `${date ? `${date} · ` : ''}LAST FLIGHT ${dir} ${r.icao}`;
}

/** Skylten: delens plats och typ (tag) och skedet ("ILS 30 · On glide path 3°"); null under etapperna. */
export function replayChip(r: ReplayFlight, t: number): ReplayChipInfo | null {
  const { s, u } = segAt(r, t);
  return typeof s.chip === 'function' ? s.chip(u) : s.chip;
}

const RW_FILL = 'rgba(10,22,40,0.28)', RW_EDGE = 'rgba(255,255,255,0.92)', RW_ACTIVE = '#00C8E8';

export function FlightReplayLayer({ r, t, playing, labels = false }: {
  r: ReplayFlight; t: number; playing: boolean;
  labels?: boolean;   // koderna vid flygplatserna under etapperna (Global map: utzoomat syns inte alla flygplatser)
}) {
  const pose = replayPose(r, t);
  const g = groupAt(r, t);
  const next = groupAt(r, Math.min(r.total, t + CAM_LEAD));
  const trail = r.trail.filter((x) => x.t <= t).map((x) => x.p);
  trail.push(pose.p);
  const ap = next.approach ?? g.approach ?? null;
  const ringPhase = pose.ring != null ? (pose.ring * 2.5) % 1 : 0;
  return (
    <>
      {/* Banorna vid alla flygplatser i rutten, hela tiden (samma barn hela uppspelningen, bara färgen ändras) */}
      {r.runways.flatMap(({ icao, rws }) => rws.map((rw, i) => {
        const key = `${icao}-${rw.leIdent}/${rw.heIdent}`;
        const active = key === g.rwKey || key === next.rwKey;
        return (
          <Polygon key={`rp-${key}-${i}`} coordinates={runwayCorners(rw)} fillColor={RW_FILL}
            strokeColor={active ? RW_ACTIVE : RW_EDGE} strokeWidth={active ? 2.6 : 1.4} zIndex={5} />
        );
      }))}
      {/* Rutten i förväg (streckad) och det flugna spåret */}
      <Polyline coordinates={r.trail.filter((_, i) => i % 3 === 0).map((x) => toLatLng(x.p))} strokeColor="rgba(255,255,255,0.38)" strokeWidth={1.5} lineDashPattern={[5, 6]} zIndex={6} />
      {trail.length > 1 && <Polyline coordinates={trail.map(toLatLng)} strokeColor="#67E8F9" strokeWidth={3} lineCap="round" zIndex={7} />}
      {/* Finalen vid stoppet eller ankomsten: centrumlinje, och för ILS/LOC/GLS/PAR/Radar fjädern och FAF */}
      {ap && (() => {
        const far = offsetPt(ap.thr, ap.hdg + 180, FINAL_NM * 1.35);
        return (
          <>
            {ap.feather && (
              <Polygon coordinates={[ap.thr, offsetPt(far, ap.hdg - 90, 0.45), offsetPt(far, ap.hdg + 90, 0.45)].map(toLatLng)}
                fillColor="rgba(0,200,232,0.13)" strokeColor="rgba(0,200,232,0.4)" strokeWidth={1} zIndex={5} />
            )}
            <Polyline coordinates={[ap.thr, far].map(toLatLng)} strokeColor="rgba(0,200,232,0.75)" strokeWidth={1.4} lineDashPattern={[6, 6]} zIndex={6} />
            {ap.feather && <Circle center={toLatLng(ap.entry)} radius={110} fillColor="#FFB830" strokeColor="#06101E" strokeWidth={1} zIndex={8} />}
          </>
        );
      })()}
      {/* Marken: guldpuls under Pickup/Drop off/Hot refuel */}
      {pose.ring != null && (
        <Circle center={toLatLng(pose.p)} radius={60 + ringPhase * 260} fillColor="rgba(255,184,48,0.10)"
          strokeColor={`rgba(255,184,48,${(0.9 * (1 - ringPhase)).toFixed(2)})`} strokeWidth={2} zIndex={8} />
      )}
      {labels && g.type === 'leg' && r.places.map((pl, i) => <StopMarker key={`pl-${pl.icao}-${i}`} p={pl.p} code={pl.icao} visited pin />)}
      {g.touchAt && (pose.touch != null || (g.type === 'arr' && t >= g.t1 - 1.4)) && (
        <RippleMarker key={`rip-${r.flight.id}-${r.groups.indexOf(g)}`} p={g.touchAt} />
      )}
      <ReplayAircraft p={pose.p} heli={r.heli} heading={pose.heading} spinning={playing && r.heli} lift={pose.lift} />
    </>
  );
}
