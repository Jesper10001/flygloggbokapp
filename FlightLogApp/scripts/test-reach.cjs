// Test av räckvidden (utils/reach.ts): storcirkelavstånd, vindtriangeln, formen med och utan vind, bränsleenheter och
// farkoster ur Fleet. Kör: node scripts/test-reach.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const src = fs.readFileSync(path.join(__dirname, '..', 'utils', 'reach.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const M = { exports: {} };
new Function('module', 'exports', 'require', js)(M, M.exports, () => ({}));
const R = M.exports;

let fails = 0;
const near = (label, got, want, tol) => { const ok = Math.abs(got - want) <= tol; if (!ok) fails++; console.log(`  ${ok ? 'ok' : 'FEL'}: ${label} → ${Math.round(got * 100) / 100}${ok ? '' : ` (väntat ${want} ± ${tol})`}`); };
const ok = (label, cond) => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}`); };

console.log('1. Storcirkeln');
const ESSL = [58.4062, 15.6806], ESSA = [59.6519, 17.9186], EVRA = [56.9236, 23.9711];
near('ESSL–ESSA i NM', R.distanceNm(...ESSL, ...ESSA), 101, 2);
near('ESSL–EVRA i NM (storcirkel)', R.distanceNm(...ESSL, ...EVRA), 280.5, 1);
near('kurs ESSL → EVRA', R.bearingDeg(...ESSL, ...EVRA), 105, 1);
const back = R.destination(...ESSL, R.bearingDeg(...ESSL, ...ESSA), R.distanceNm(...ESSL, ...ESSA));
near('destination tillbaka till ESSA (lat)', back.latitude, ESSA[0], 0.01);
near('destination tillbaka till ESSA (lon)', back.longitude, ESSA[1], 0.01);

console.log('2. Vindtriangeln');
const t = R.windTriangle(110, { dir: 230, kt: 12 }, 108);
near('GS mot Riga med 230/12', t.gs, 115.9, 0.3);
near('kompassriktning (rättvisande)', t.heading, 113.3, 0.3);
near('medvind 6 kt (head < 0)', t.head, -6.4, 0.2);
near('sidvind 10 kt från höger', t.cross, 10.2, 0.2);
near('rakt i motvind: TAS − vind', R.windTriangle(110, { dir: 230, kt: 12 }, 230).gs, 98, 0.01);
near('rakt i medvind: TAS + vind', R.windTriangle(110, { dir: 230, kt: 12 }, 50).gs, 122, 0.01);
near('variabel vind = motvind åt alla håll', R.windTriangle(110, { dir: null, kt: 5 }, 77).gs, 105, 0.01);
ok('för stark sidvind → GS 0', R.windTriangle(40, { dir: 90, kt: 60 }, 0).gs === 0);

console.log('3. Formen');
const ac = R.reachAircraft({ type: 'R44', tas: 110, fuelL: 176, burn: 57, burnUnit: 'l/h', enduranceH: 0, engineType: 'Piston' });
const p = { ac, wind: { dir: 230, kt: 12 }, onBoard: 176, reserveMin: 30 };
const { usableH, totalH } = R.reachTimes(p);
near('tid att flyga med 30 min kvar (h)', usableH, 2.588, 0.002);
near('tid i tanken (h)', totalH, 3.088, 0.002);
const span = R.reachSpan(p);
near('motvind 253 NM', span.lo, 253.6, 0.5);
near('medvind 316 NM', span.hi, 315.7, 0.5);
const calm = R.reachShape(...ESSL, { ...p, wind: { dir: null, kt: 0 } });
const radii = calm.map((q) => R.distanceNm(...ESSL, q.latitude, q.longitude));
ok(`utan vind en cirkel (${Math.round(Math.min(...radii))}–${Math.round(Math.max(...radii))} NM)`, Math.max(...radii) - Math.min(...radii) < 0.5);
const shape = R.reachShape(...ESSL, p);
ok('72 punkter (var 5:e grad)', shape.length === 72);
const edge = shape.map((q) => R.reachLeg(...ESSL, q.latitude, q.longitude, p));
ok('varje punkt på konturen nås precis med reserven kvar', edge.every((l) => Math.abs(l.spareH) < 0.01));
const d50 = R.distanceNm(...ESSL, shape[10].latitude, shape[10].longitude), d230 = R.distanceNm(...ESSL, shape[46].latitude, shape[46].longitude);
ok(`längre i medvind (050°: ${Math.round(d50)}) än i motvind (230°: ${Math.round(d230)})`, d50 > d230 + 50);

console.log('4. En flygplats');
const leg = R.reachLeg(...ESSL, ...EVRA, p);
ok(`Riga inom räckhåll med vinden (ETA ${R.fmtHM(leg.etaH)}, kvar ${R.fmtHM(leg.leftH)}, marginal ${R.fmtHM(leg.spareH)})`, leg.inReach && R.fmtHM(leg.etaH) === '2:25' && leg.leftH > 0.5);
ok('Riga utom räckhåll i 12 kt rak motvind åt alla håll', !R.reachLeg(...ESSL, ...EVRA, { ...p, wind: { dir: null, kt: 12 } }).inReach);
ok('mindre bränsle ombord → kortare', R.reachSpan({ ...p, onBoard: 120 }).hi < span.hi);

console.log('5. Enheter och farkoster');
near('176 L Avgas i kg', R.litresTo(176, 'kg', R.DENSITY.avgas), 126.7, 0.1);
near('176 L Avgas i lb', R.litresTo(176, 'lb', R.DENSITY.avgas), 279.4, 0.2);
near('176 L i US gallons', R.litresTo(176, 'gal', 0.72), 46.5, 0.05);
const jet = R.reachAircraft({ type: 'H145', tas: 132, fuelL: 900, burn: 200, burnUnit: 'kg/h', enduranceH: 0, engineType: 'Turboshaft' });
ok('jet: kg/h räknas om till liter (200 kg/h = 250 L/h), Jet A-1', jet && Math.abs(jet.burn - 250) < 0.01 && jet.fuelName === 'Jet A-1');
const endo = R.reachAircraft({ type: 'X', tas: 100, fuelL: 0, burn: 0, burnUnit: '', enduranceH: 3.5, engineType: '' });
ok('bara uthållighet: räknas i minuter', endo && endo.fuel === 210 && endo.burn === 60 && endo.density === 0);
ok('utan marschfart eller bränsledata: ingen räckvidd', R.reachAircraft({ type: 'Y', tas: 0, fuelL: 100, burn: 30, burnUnit: 'l/h', enduranceH: 0, engineType: '' }) === null
  && R.reachAircraft({ type: 'Z', tas: 100, fuelL: 0, burn: 0, burnUnit: '', enduranceH: 0, engineType: '' }) === null);

console.log('6. Kopplingen i kartan');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const panel = rd('components/ReachPanel.tsx'), results = rd('components/ReachResults.tsx'), modal = rd('components/GlobalMapModal.tsx'), stack = rd('components/MapControlStack.tsx'), map = rd('components/GlobalAirportMap.tsx');
ok('ingen native Modal eller Alert i popuprutan/resultatet (kartans Modal fryser annars)', ![panel, results].some((t) => /\bModal\b|Alert\./.test(t.replace(/\/\/.*$/gm, ''))));
ok('Reach ensam ovanför kartknapparna, bara när onReach finns (inte drönarläget)', stack.includes('{onReach ? (') && /appMode === 'drone' \? null/.test(modal));
ok('News är en knapp med text uppe till höger, inte längre vid kartknapparna', modal.includes('accessibilityLabel="News"') && modal.includes('<Text style={styles.propsToggleTxt}>News</Text>') && !/onNews=\{/.test(modal));
ok('ⓘ ligger på egen rad under Properties', modal.indexOf('accessibilityLabel="About the airport data"') > modal.indexOf('<Text style={styles.propsToggleTxt}>News</Text>'));
ok('kartan ritas om vid ny räckvidd (reachKey i kartnyckeln)', modal.includes("+ reachKey,") && modal.includes('typeSel, reachKey]'));
ok('formen och rutterna ritas på kartan', map.includes('key="reach-shape"') && map.includes('reachLines?.map'));
ok('Fly to öppnar appens befintliga Fly to', /onFlyTo=\{\(row\) => \{ setFocusAirport\(row\); setFlyToFrozen\(false\); setFlyToMetar\(null\); setFlyTo\(true\); \}\}/.test(modal));
ok('min position som standard, sökbar flygplats som alternativ', panel.includes("useEffect(() => { if (!initial) locateMe(); }") && panel.includes('searchAirports(q, 3)'));
ok('flygplatserna räknas ur kartans filtrerade urval', /for \(const r of typedSeed\)/.test(modal.slice(modal.indexOf('const reachEval'))));

console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
process.exit(fails ? 1 : 0);
