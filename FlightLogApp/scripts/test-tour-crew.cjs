// Test av Blades introduction för crew (2026-11-28): stoppen (constants/tourSteps.ts), att varje ljuspunkt och
// fokusram som rundturen pekar på finns i crew-skärmarna, exempelpasset och DEMO-passen (constants/tourCrewDemo.ts).
// Kör: node scripts/test-tour-crew.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const loaded = new Map();
const PURE = new Set(['constants/tourSteps.ts', 'constants/tourDemoData.ts', 'constants/tourCrewDemo.ts', 'utils/crewStats.ts', 'constants/crew.ts', 'utils/workload.ts']);
const load = (file) => {
  const abs = path.join(ROOT, file);
  if (loaded.has(abs)) return loaded.get(abs);
  const js = ts.transpileModule(fs.readFileSync(abs, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  loaded.set(abs, M.exports);
  const req = (m) => {
    if (!m.startsWith('.')) return {};
    const base = path.relative(ROOT, path.resolve(path.dirname(abs), m));
    const hit = ['.ts', '.tsx', '/index.ts'].map((e) => base + e).find((f) => fs.existsSync(path.join(ROOT, f)));
    return hit && PURE.has(hit) ? load(hit) : {};
  };
  new Function('module', 'exports', 'require', js)(M, M.exports, req);
  loaded.set(abs, M.exports);
  return M.exports;
};
const { TOURS, TOUR_STOPS, TOUR_SECONDS } = load('constants/tourSteps.ts');
const { TOUR_EXAMPLE_ID } = load('constants/tourDemoData.ts');
const { demoCrewFlights, makeTourExampleCrewFlight, demoCrewStressHours, TOUR_CREW } = load('constants/tourCrewDemo.ts');
const { crewStats, crewProfiles } = load('utils/crewStats.ts');

let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

console.log('1. Stoppen');
const crew = TOURS.crew;
ok('crew-rundturen finns', Array.isArray(crew) && crew.length > 0);
const stops = [...new Set(crew.map((s) => s.stop))];
ok(`sju stopp i ordning (${stops.join(',')})`, JSON.stringify(stops) === JSON.stringify(Array.from({ length: TOUR_STOPS }, (_, i) => i + 1)));
ok('stoppen ökar aldrig baklänges', crew.every((s, i) => i === 0 || s.stop >= crew[i - 1].stop));
ok('sista steget är "You\'re ready"', crew[crew.length - 1].final === true && crew.filter((s) => s.final).length === 1);
ok('exakt ett loggningsexempel, på crew-Log flight', crew.filter((s) => s.logDemo).length === 1 && crew.find((s) => s.logDemo).page === '/crew-flight/add');
const secs = crew.reduce((a, s) => a + s.seconds, 0);
const pilotSecs = TOURS.pilot.reduce((a, s) => a + s.seconds, 0);
ok(`ungefär lika lång som pilotens (${secs} s mot ${pilotSecs} s, frågan lovar ${TOUR_SECONDS} s)`, Math.abs(secs - pilotSecs) <= 8 && Math.abs(secs - TOUR_SECONDS) <= 8);
ok('alla flikar är crew-flikar', crew.every((s) => s.tab.startsWith('/(tabs)/crew-')), crew.map((s) => s.tab).join(' '));
ok('unika nycklar', new Set(crew.map((s) => s.key)).size === crew.length);
ok('varje kort med text har en rubrik och högst 160 tecken', crew.filter((s) => !s.final && !s.logDemo).every((s) => s.title && s.body && s.body.length <= 160),
  crew.filter((s) => s.body && s.body.length > 160).map((s) => `${s.key}: ${s.body.length}`).join(', '));
ok('säger flight time, aldrig "crew time" eller "you crew" (besättningen flyger också)', crew.every((s) => !/crew time|you crew/i.test(`${s.title} ${s.body}`)));
ok('inga ord som bara gäller piloten (scan, ACARS, Book, PDF)', crew.every((s) => !/\b(scan|ACARS|PDF|Book lays)\b/i.test(`${s.title} ${s.body}`)));

console.log('2. Ljuspunkterna finns i skärmarna');
const files = ['app/(tabs)/crew-dashboard.tsx', 'app/(tabs)/_layout.tsx', 'components/crew/CrewLogbook.tsx', 'components/crew/CrewInsights.tsx', 'app/(tabs)/crew-settings.tsx'];
const src = files.map(read).join('\n');
for (const step of crew) {
  for (const id of step.spots ?? []) {
    const lit = id.startsWith('logrow-c') ? src.includes('id={`logrow-c${f.id}`}') && id === `logrow-c${TOUR_EXAMPLE_ID}` : src.includes(`id="${id}"`);
    ok(`${step.key}: TourSpot "${id}"`, lit);
  }
}
ok('Log flight-raden rullas fram för båda knapparna', read('app/(tabs)/crew-dashboard.tsx').includes("s2.spots.includes('dash-log') || s2.spots.includes('dash-9line')"));
ok('Insights rullar fram totalerna och profilerna', /useTourScrollTo\('insights-top'/.test(src) && /useTourScrollTo\('crew-profiles'/.test(src));
ok('Settings: rundturen kan öppna Import igen (nonce)', read('app/(tabs)/crew-settings.tsx').includes('[expand, expandNonce]'));
ok('Logbook läser ?view=list|fleet', read('components/crew/CrewLogbook.tsx').includes("params.view === 'list' || params.view === 'fleet'"));
ok('Insights och nästa steg säger flight time', read('components/crew/CrewInsights.tsx').includes('TOTAL FLIGHT TIME') && !/crew time|you crew/i.test(read('components/TourHost.tsx')));
ok('dashboarden har bara WORKLOAD (ingen CREW-etikett)', !read('app/(tabs)/crew-dashboard.tsx').includes('>CREW</Text>'));
ok('Settings har knappen för rundturen', read('app/(tabs)/crew-settings.tsx').includes("beginTour('crew')"));
ok('dashboarden frågar efter onboarding', read('app/(tabs)/crew-dashboard.tsx').includes("maybeStartIntroTour('crew')"));
ok('onboardingen (crew) sätter frågan', read('components/onboarding/NewOnboarding.tsx').includes("markIntroTourPending('crew')"));
ok('crew-Log flight öppnas som push under rundturen', /name="crew-flight\/add" options=\{\{[^}]*presentation: tourPresentation/.test(read('app/_layout.tsx')));

console.log('3. Exemplet i Log flight');
const add = read('app/crew-flight/add.tsx');
const demoBody = add.slice(add.indexOf('// ── Blades introduction: exempelpasset'), add.indexOf('const dateLabel'));
const focusIds = [...demoBody.matchAll(/focus\('(lc-[a-z]+)'\)/g)].map((m) => m[1]);
ok(`exemplet ramar in ${focusIds.length} fält`, focusIds.length >= 7);
for (const id of new Set(focusIds)) ok(`fokusram "${id}" finns i formuläret`, add.includes(`<TourPress id="${id}"`));
const scrollKeys = [...demoBody.matchAll(/demoY\.current\.([a-zA-Z]+)/g)].map((m) => m[1]);
for (const k of new Set(scrollKeys)) ok(`rullmål "${k}" mäts (onLayout)`, add.includes(`at('${k}')`));
ok('exemplet sparar inget (inga databasanrop i demon)', !/insertCrewFlight|updateCrewFlight|deleteCrewFlight|\bsave\(\)/.test(demoBody));
ok('formReady sätts bara under rundturen och inte vid redigering', /if \(editId \|\| !useTourStore\.getState\(\)\.active\) return;\s*useTourStore\.getState\(\)\.setFormReady\(true\)/.test(add));
const phases = [...demoBody.matchAll(/say\((\d+),/g)].map((m) => Number(m[1]));
const PH = Number(/const PHASES = (\d+)/.exec(demoBody)?.[1]);
ok(`bildtexterna 1…${PH} i ordning`, JSON.stringify(phases) === JSON.stringify(Array.from({ length: PH }, (_, i) => i + 1)));
// Exemplets tid ≈ summan av väntetiderna (paus räknas inte). Ska rymmas i stegets sekunder.
const waits = [...demoBody.matchAll(/await wait\((\d+)\)/g)].map((m) => Number(m[1])).reduce((a, b) => a + b, 0);
const loops = (TOUR_CREW.minEnd - TOUR_CREW.minStart) / 5 * 140 + 7 * 110 + 6 * 110 + (TOUR_CREW.ldNight - 1) * 450; // loopar räknas en gång ovan
const demoMs = waits + loops;
const step = crew.find((s) => s.logDemo);
ok(`exemplet tar ca ${Math.round(demoMs / 100) / 10} s (stegets ${step.seconds} s)`, demoMs / 1000 <= step.seconds + 2 && demoMs / 1000 >= step.seconds - 6);

const ex = makeTourExampleCrewFlight();
ok('exempelpasset har rundturens id', ex.id === TOUR_EXAMPLE_ID);
ok('2:10, hela passet i mörker, 80 % NVG', Math.round(ex.total_time * 60) === 130 && ex.night === ex.total_time && Math.abs(ex.nvg - ex.total_time * 0.8) < 1e-9);
ok('200 skott, dörrskyttet 35 % av passet, två landningar i mörker', ex.live_rounds === 200 && Math.abs(ex.t_door / ex.total_time - 0.35) < 1e-9 && ex.ld_night === 2);
ok('övning (EXERCISE) räknas som träning', ex.pass_kind === 'EXERCISE' && ex.training === 1);
ok('ingen besättning i exemplet (formuläret fyller inte i den)', ex.crew === '');
const sEx = crewStats([ex]);
ok('exemplet räknas rätt i statistiken', Math.abs(sEx.total - 130 / 60) < 1e-9 && sEx.live === 200 && sEx.seats[0]?.key === 'RIGHT');

console.log('4. DEMO-passen (tom loggbok)');
const today = new Date(2026, 10, 28);
const demo = demoCrewFlights(today);
ok(`ett års pass (${demo.length})`, demo.length >= 20 && demo.length <= 30);
ok('negativa id, inget krockar med exemplet', demo.every((f) => f.id < 0 && f.id !== TOUR_EXAMPLE_ID) && new Set(demo.map((f) => f.id)).size === demo.length);
ok('nyast först', demo.every((f, i) => i === 0 || f.date <= demo[i - 1].date));
ok('inga pass i framtiden', demo.every((f) => f.date <= '2026-11-28'));
const keys = Object.keys(ex).sort().join(',');
ok('alla fält finns på varje pass', demo.every((f) => Object.keys(f).sort().join(',') === keys));
const S = crewStats(demo, today);
ok(`statistiken har innehåll (${S.total.toFixed(1)} h, i år ${S.ytd.toFixed(1)} h)`, S.total > 20 && S.ytd > 10 && S.ytd <= S.total);
ok('två typer i Fleet (HKP 16 och HKP 14)', JSON.stringify(S.types.map((t) => t.type).sort()) === JSON.stringify(['HKP 14', 'HKP 16']));
ok('alla fyra säten används', ['LEFT', 'MIDDLE', 'RIGHT', 'RAMP'].every((k) => S.seats.some((b) => b.key === k && b.hours > 0)));
const P = crewProfiles(demo, today);
const cats = { time: 0, cycles: 0, rounds: 0 };
for (const p of P) cats[p.unit === 'h' ? 'time' : p.unit === 'rounds' ? 'rounds' : 'cycles']++;
ok(`profilerna har tid, cykler och skott (${cats.time}/${cats.cycles}/${cats.rounds})`, cats.time >= 4 && cats.cycles >= 4 && cats.rounds >= 2);
ok('prickarna får alla tre färger (inom 30, inom 90, äldre)', P.some((p) => p.daysAgo <= 30) && P.some((p) => p.daysAgo > 30 && p.daysAgo <= 90) && P.some((p) => p.daysAgo > 90));
const h = demoCrewStressHours(demo, today);
const { workloadIndex } = load('utils/workload.ts');
const idx = workloadIndex(h.recent14, h.yearAvg14, h.historyDays);
ok(`Flight load i normalzonen 70–130 (14 d ${h.recent14.toFixed(1)} h, snitt ${h.yearAvg14.toFixed(2)} h, ${h.historyDays} d → ${idx})`, idx >= 70 && idx <= 130 && h.historyDays >= 290);
ok('samma lista vid nytt anrop samma dag (cache)', demoCrewFlights(today) === demo);
const names = demo.flatMap((f) => (f.crew ? JSON.parse(f.crew).map((m) => m.name) : []));
ok('besättningen är påhittade efternamn', names.every((n) => /^[A-ZÅÄÖ]{3,6}$/.test(n)));

console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
process.exit(fails ? 1 : 0);
