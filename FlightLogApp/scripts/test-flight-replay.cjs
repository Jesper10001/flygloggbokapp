// Test av Plays tidslinje (components/FlightReplay.tsx): stopp ur remarks, banval, kamerans delar och skylten.
// Riktig bangeometri (assets/runway-geo.json), kartkomponenterna ersatta. Kör: node scripts/test-flight-replay.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const root = path.join(__dirname, '..');
const load = (f, req) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(root, f), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const m = { exports: {} }; new Function('module', 'exports', 'require', js)(m, m.exports, req); return m.exports;
};
const RWY = load('constants/runwayGeo.ts', (p) => (p.endsWith('.json') ? { __esModule: true, default: require(path.join(root, 'assets/runway-geo.json')) } : {}));
const MM = {
  toLatLng: (p) => ({ latitude: p.lat, longitude: p.lon }),
  nmBetween: (a, b) => { const R = 3440.065, t = Math.PI / 180; const dLat = (b.lat - a.lat) * t, dLon = (b.lon - a.lon) * t; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); },
  headingDeg: (a, b) => { const k = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180); return (Math.atan2((b.lon - a.lon) * k, b.lat - a.lat) * 180) / Math.PI; },
  lerpPt: (a, b, f) => ({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }),
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gcPoint = (a, b, f) => MM.lerpPt(a, b, f);
const RK = { clamp, gcPoint, gcCourse: (a, b, f) => MM.headingDeg(gcPoint(a, b, clamp(f - 0.002, 0, 1)), gcPoint(a, b, clamp(f + 0.002, 0, 1))) };
const COORDS = { ESSB: [59.3544, 17.9417], ESKN: [58.7886, 16.9122], ESCF: [58.4023, 15.5257], ESSA: [59.6519, 17.9186], ZZZB: [59.0, 17.0], ESOW: [59.5894, 16.6336], ESSU: [59.3509, 16.7084] };
const FR = load('components/FlightReplay.tsx', (p) => {
  if (p.includes('runwayGeo')) return RWY;
  if (p.includes('MilestoneMap')) return MM;
  if (p.includes('ReplayKit')) return RK;
  if (p.includes('db/flights')) return { getAircraftCategory: async (t) => (t === 'A109' ? 'helicopter' : 'airplane') };
  if (p.includes('db/icao')) return { getAirportCoordinates: async (cs) => cs.filter((c) => COORDS[c]).map((c) => ({ icao: c, name: c, lat: COORDS[c][0], lon: COORDS[c][1] })) };
  if (p.includes('ApproachFlow')) return { ALL_APPROACHES: [{ app: 'ILS', dim: '3d', cat: 'ILS' }, { app: 'ILS CAT II', dim: '3d', cat: 'ILS' }, { app: 'LNAV/VNAV', dim: '3d', cat: 'RNP' }, { app: 'VOR', dim: '2d', cat: 'VOR' }] };
  if (p.includes('jsx-runtime')) return { jsx: () => null, jsxs: () => null, Fragment: 'F' };
  return {};
});
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('  FEL:', msg); } };
const P = (ic) => ({ lat: COORDS[ic][0], lon: COORDS[ic][1] });
const fl = (over) => ({ id: 1, date: '2026-11-24', dep_place: 'ESCF', arr_place: 'ESSA', aircraft_type: 'A109', remarks: 'ESSB LA - ILS 30\nESSA ILS 19', ...over });
const chips = (r) => { const out = []; for (let t = 0; t <= r.total; t += 0.05) { const c = FR.replayChip(r, t); const s = c ? `${c.code} · ${c.text}` : '–'; if (out[out.length - 1] !== s) out.push(s); } return out; };
const sane = (r, name) => {
  let prevKey = null, keys = 0;
  for (let t = 0; t <= r.total; t += 0.02) {
    const fit = FR.replayFit(r, t);
    if (fit.key !== prevKey) { keys++; prevKey = fit.key; }
    ok(fit.pts.length > 0 && fit.pts.every((p) => isFinite(p.lat) && isFinite(p.lon)), `${name}: kameran har punkter vid ${t.toFixed(2)}`);
  }
  ok(r.trail.every((x) => isFinite(x.p.lat) && isFinite(x.p.lon)), `${name}: spåret är ändligt`);
  return keys;
};

(async () => {
  // Användarens flygning: ESCF → ESSB (LA, ILS 30) → ESSA (ILS 19), helikopter
  let r = await FR.buildReplay('ESCF', fl({}), P('ESCF'), P('ESSA'));
  ok(r.heli, 'A109 är helikopter');
  ok(JSON.stringify(r.groups.map((g) => g.type)) === JSON.stringify(['dep', 'leg', 'stop', 'leg', 'arr']), 'delar: start, etapp, stopp, etapp, landning');
  const c = chips(r);
  console.log('  ESCF–ESSB(LA)–ESSA heli', r.total.toFixed(1), 's:', c.join(' | '));
  ok(c.includes('ILS 30 · On glide path 3°'), 'stoppet flygs som ILS 30');
  ok(c.includes('ESSB · Go around'), 'LA slutar med go-around');
  ok(c.some((x) => /^ILS 19[LR] · On glide path/.test(x)), 'ILS 19 hittar 19L/19R på Arlanda');
  ok(r.groups[4].rwKey === 'ESSA-01L/19R', `längsta 19-banan väljs (${r.groups[4].rwKey})`);
  ok(r.runways.map((x) => x.icao).join() === 'ESCF,ESSB,ESSA', 'banor ritas vid alla tre');
  ok(r.marks.length === 1 && r.marks[0] > 0.3 && r.marks[0] < 0.8, 'en stoppmarkering på förloppslinjen');
  ok(r.total > 11 && r.total < 18, `längden rimlig (${r.total.toFixed(1)} s)`);
  ok(sane(r, 'heli LA') === 5, 'kameran byter fem gånger (en per del)');
  ok(FR.replayChip(r, 0.1).text === 'Ready', 'startar på banan');

  // Flygplan, alla stopptyper
  for (const k of ['TnG', 'PU', 'DO', 'HR', 'LA']) {
    const rr = await FR.buildReplay('ESCF', fl({ aircraft_type: 'AT72', remarks: `ESSB ${k}\nESSA ILS 19` }), P('ESCF'), P('ESSA'));
    const cc = chips(rr);
    sane(rr, `flygplan ${k}`);
    const want = { TnG: 'RWY 30 · Touch & go', PU: 'ESSB · Pickup', DO: 'ESSB · Drop off', HR: 'ESSB · Hot refuel', LA: 'ESSB · Go around' }[k];
    ok(cc.some((x) => x.endsWith(want.split(' · ')[1])), `${k}: skylten "${want}" (${cc.join(' | ')})`);
    if (k === 'TnG') console.log('  flygplan TnG', rr.total.toFixed(1), 's:', cc.join(' | '));
  }
  // Utan stopp
  r = await FR.buildReplay('ESSA', fl({ remarks: '' }), P('ESCF'), P('ESSA'));
  ok(r.groups.length === 3 && r.marks.length === 0, 'utan stopp: start, etapp, landning');
  sane(r, 'utan stopp');
  // Stopp utan banedata och stopp utan position
  r = await FR.buildReplay('ESCF', fl({ remarks: 'ZZZB PU\nXXXX LA\nESSA ILS 19' }), P('ESCF'), P('ESSA'));
  ok(r.groups.filter((g) => g.type === 'stop').length === 1, 'stopp utan position hoppas över');
  ok(chips(r).includes('ZZZB · Over the field'), 'stopp utan banedata: in över platsen');
  sane(r, 'utan banedata');
  // Fler än tre stopp: resten korta överflygningar utan egen kameradel
  r = await FR.buildReplay('ESCF', fl({ aircraft_type: 'AT72', remarks: 'ESKN TnG\nESSU TnG\nESOW LA\nESSB TnG\nESSA ILS 19' }), P('ESCF'), P('ESSA'));
  const st = r.groups.filter((g) => g.type === 'stop');
  ok(st.length === 4 && st[3].fit.length === 0 && st[3].t1 - st[3].t0 < 1, 'fjärde stoppet är en kort överflygning');
  sane(r, 'fyra stopp');
  console.log('  fyra stopp', r.total.toFixed(1), 's');
  console.log(fails ? `${fails} fel` : 'Alla tester gick igenom');
  process.exit(fails ? 1 : 0);
})();
