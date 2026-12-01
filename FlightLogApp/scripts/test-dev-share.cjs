// Test (2026-12-01): utvecklarverktygen syns bara för utvecklarens profil, "Scan a logbook to share" (en annans
// loggbok skannas till en fil), mottagandet av filen (presentation, sparas med skanningens egen kod, rundturen)
// och rundturen "Test user tour" med användarens egna siffror. Exempelnamnen här är påhittade.
// Kör: node scripts/test-dev-share.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const load = (file, stubs = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, (m) => stubs[m] ?? (m === 'zustand' ? { create: (f) => { let st; const api = { getState: () => st, setState: (p) => { st = { ...st, ...(typeof p === 'function' ? p(st) : p) }; } }; st = f(api.setState, api.getState); const hook = (sel) => (sel ? sel(st) : st); Object.assign(hook, api); return hook; } } : {}));
  return M.exports;
};
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };

console.log('1. Utvecklarverktygen bara för utvecklarens profil');
const DU = load('services/devUser.ts', { '../db/flights': { getSetting: async () => '' } });
ok('rätt förnamn, efternamn och callsign', DU.isDevProfile('Jesper', 'Toreld', 'TOJ'));
ok('skiftläge och mellanslag spelar ingen roll', DU.isDevProfile('  jesper ', 'TORELD', 'toj'));
ok('fel callsign → inga verktyg', !DU.isDevProfile('Jesper', 'Toreld', 'JT'));
ok('bara namnet → inga verktyg', !DU.isDevProfile('Jesper', 'Toreld', ''));
ok('annan användare → inga verktyg', !DU.isDevProfile('Anna', 'Berg', 'AB'));
const duSrc = read('services/devUser.ts');
ok('namnet står inte i klartext i appen', !/jesper|toreld/i.test(duSrc.replace(/\/\/.*$/gm, '')) && !/['"]toj['"]/i.test(duSrc));
const st = read('app/(tabs)/settings.tsx');
ok('verktygen visas efter profilen, inte efter TestFlight-kanalen', st.includes('const devTools = useDevUserStore((st) => st.dev);') && st.includes('{devTools && (') && !st.includes('DEV_TOOLS'));
ok('profilen läses om när Inställningar visas och när profilen sparas', st.includes('refreshDevUser().catch(() => {});') && read('app/settings/profile.tsx').includes('await refreshDevUser().catch(() => false);'));
ok('och vid start', read('app/_layout.tsx').includes('await refreshDevUser().catch(() => false);') && read('app/_layout.tsx').includes('await hydrateDevShare().catch(() => null);'));
ok('Dev scan logbook, Scan a logbook to share, Test user tour och Replay onboarding', ['>Dev scan logbook<', '>Scan a logbook to share<', '>Test user tour<', '>Replay onboarding<'].every((x) => st.includes(x)));

console.log('2. Filen');
const P = load('services/logbookPackage.ts');
const row = (k, d) => ({ key: k, page: 0, rowIndex: 1, data: { date: '2025-01-27', aircraft_type: 'A109', registration: 'SE-JXA', dep_place: 'ESND', arr_place: 'ESNZ', total_time: '1.7', night: '1.7', ...d }, original: {}, skip: false });
let pkg = P.newPackage('Anna Berg', new Date('2026-12-01T10:00:00Z'));
pkg = P.addPart(pkg, { at: 'x', rows: [row('0:1:0', {}), row('0:2:1', { date: '2025-02-03', aircraft_type: 'AS32', dep_place: 'ESNZ', arr_place: 'ZZZZ', total_time: '2.5', night: '' }), { ...row('0:3:2', {}), skip: true }],
  pageNumbers: [{ left: 58, right: 59 }], timeBasis: 'utc', types: [{ type: 'as32', speed: 140, endurance: 3, crew: 'mp', category: 'helicopter', engine: 'me' }], template: null });
const back = P.parseLogbookPackage(JSON.stringify(pkg));
ok('fram och tillbaka som text', back && back.title === 'Anna Berg' && back.parts.length === 1 && back.parts[0].rows.length === 3 && back.parts[0].types[0].type === 'AS32');
ok('annat än en Blades-loggbok → null', P.parseLogbookPackage('{"format":"x"}') === null && P.parseLogbookPackage('hej') === null && P.parseLogbookPackage(JSON.stringify({ ...pkg, kind: 'drone' })) === null && P.parseLogbookPackage(JSON.stringify({ ...pkg, v: 2 })) === null);
ok('trasiga rader hoppas över', P.parseLogbookPackage(JSON.stringify({ ...pkg, parts: [{ ...pkg.parts[0], rows: [null, { key: 1 }, row('a', {})] }] })).parts[0].rows.length === 1);
const S = P.summarize(back);
ok('sammanfattningen: strukna rader räknas inte', S.flights === 2 && S.hours === 4.2 && S.first === '2025-01-27' && S.last === '2025-02-03', JSON.stringify(S));
ok('flygplanstyper och flygplatser (ZZZZ räknas inte)', S.types.length === 2 && S.types[0].type === 'AS32' && S.airports === 2 && S.topAirport.code === 'ESNZ' && S.spreads === 1);
ok('filnamnet (filtypen som öppnar Blades)', P.packageFileName('Anna Berg') === 'Blades logbook - Anna Berg.bladeslogbook' && P.packageFileName('a/b:c') === 'Blades logbook - abc.bladeslogbook');

console.log('3. Skanna till filen (dev)');
const rv = read('app/flight/scan-review.tsx');
ok('delningsläget: ingen historik och inget lärs in (som Dev scan)', rv.includes('const share = useRef(isShareScan()).current;') && rv.includes('const fresh = dev || share;') && rv.includes('noHistory: fresh') && !/noHistory: dev\b/.test(rv));
const shareBranch = rv.slice(rv.indexOf('    if (share) {'), rv.indexOf('    try {\n      // Nya flygplanstyper'));
ok('delen läggs i filen, inte i loggboken', shareBranch.includes('await appendSharePart(sess.id, sess.title, {') && !shareBranch.includes('saveScanRows(') && !shareBranch.includes('saveLearnedCorrections('));
ok('filen får raderna, sidnumren, tidsbasen, nya typer och bokens format', ['rows,', 'pageNumbers: pages.map((p) => p.pageNumbers),', 'timeBasis,', 'types: newTypes.map(', 'template: best ?'].every((x) => shareBranch.includes(x)));
ok('hela bokens delar bockas av som vanligt', shareBranch.includes('useScanBookStore.getState().sessionSaved(doneIds, kept.length'));
ok('knappen heter Add to the logbook file', rv.includes("share ? 'Add to the logbook file'"));
ok('hela boken visar att det skannas till en fil', read('app/import/scan-book.tsx').includes("logbook to a file. Nothing goes into your own logbook."));
ok('egen påbörjad skanning måste bli klar först', st.includes('Finish your own scan first'));
ok('dela, stoppa och ta bort filen', st.includes('shareLogbookFile(shareSess.id)') && st.includes("updateShareSession({ scanning: false })") && st.includes('deleteSharePackage(shareSess.id)'));
const ds = read('store/devShareStore.ts');
ok('läget gäller bara utvecklarens profil', ds.includes('export const isShareScan = () => isDevUser() && !!useDevShareStore.getState().session?.scanning;'));

console.log('4. Ta emot');
const ls = read('services/logbookShare.ts');
ok('samma sparning som en egen skanning', ls.includes('await saveScanRows(rows, { unknownIcaos: new Set(), pageNumbers: part.pageNumbers, timeBasis: part.timeBasis, inLogbook });'));
ok('flygningar som redan finns hoppas över', ls.includes('matchScanRows(part.rows, part.timeBasis)') && ls.includes("return { ...r, skip: true };"));
ok('nya typer till Fleet med uppgifterna, bilder i bakgrunden', ls.includes('addAircraftTypeToRegistry(t.type, t.speed, t.endurance, t.crew, t.category, t.engine)') && ls.includes('enrichFleetInBackground(added)'));
ok('bokens format blir mallen för den digitala loggboken', ls.includes('saveScannedTemplate(part.template)'));
ok('Settings: en flygning eller en hel loggbok', st.includes('title="Open a shared flight or logbook"') && st.includes("if (picked.kind === 'logbook') {"));
ok('importens filval känner också igen loggboken', read('app/import/index.tsx').includes("const pkg = await readLogbookFile(file.uri).catch(() => null);"));
const rc = read('app/logbook-receive.tsx');
ok('presentationen: flygningar, timmar, typer, flygplatser, period', ['label="FLIGHTS"', 'label="HOURS"', 'label="AIRCRAFT TYPES"', 'label="AIRPORTS"', 'MOST FLOWN'].every((x) => rc.includes(x)));
ok('bara pilotloggboken', rc.includes("const pilot = mode === 'manned';") && rc.includes('This is a pilot logbook.'));
ok('efteråt: rundturen', rc.includes('>Take the tour<') && rc.includes('beginLogbookTour()'));
ok('skärmen finns i navigatorn', read('app/_layout.tsx').includes('<Stack.Screen name="logbook-receive"'));

console.log('5. Rundturen (Test user tour)');
const steps = read('constants/tourSteps.ts');
const logbookSteps = steps.slice(steps.indexOf('  logbook: ['));
ok('sju stopp genom den egna loggboken, inga exempel', (logbookSteps.match(/stop: \d/g) || []).length === 7 && !logbookSteps.includes('logDemo') && !logbookSteps.includes('focusToday'));
ok('Visited airports och Insights finns med', logbookSteps.includes("spots: ['dash-globe']") && logbookSteps.includes("tab: '/(tabs)/insights'") && logbookSteps.includes("spots: ['pilot-fleet']"));
const V = P.tourVars([{ id: 5, date: '2025-01-27', dep_place: 'ESND', arr_place: 'ESNZ', total_time: 1.7, night: 1.7, pic: 0, aircraft_type: 'A109' }, { id: 9, date: '2025-02-03', dep_place: 'ESNZ', arr_place: 'ESND', total_time: 2.5, night: 0, pic: 2.5, aircraft_type: 'A109' }]);
ok('användarens egna siffror', V.flights === '2' && V.hours === '4.2' && V.latestId === '9' && V.latestRoute === 'ESNZ → ESND' && V.latestDateLong === '3 Feb 2025' && V.topType === 'A109' && V.airports === '2', JSON.stringify(V));
ok('texterna fylls i', P.fillVars('{flights} flights and {hours} hours{x}', V) === '2 flights and 4.2 hours');
ok('tusental med mellanslag', P.hoursText(1284.3) === '1 284');
const th = read('components/TourHost.tsx');
ok('rundturen fyller i titel, text och ljus', th.includes('fillVars(step.title, useTourStore.getState().vars)') && th.includes('fillVars(step.body, useTourStore.getState().vars)') && th.includes('const ids = spotsOf(step);'));
ok('loggboken öppnas på den senaste flygningens månad', th.includes('step.focusLatest ? useTourStore.getState().vars.latestDate'));
ok('den senaste flygningen lyses upp i listan', read('components/logbook-page/FlightCardRow.tsx').includes("st.mode === 'logbook' ? st.vars.latestId"));
ok('globen och Fleet har ljus', read('app/(tabs)/index.tsx').includes('<TourSpot id="dash-globe"') && read('components/logbook-page/FleetView.tsx').includes('<TourSpot id="pilot-fleet" />'));
ok('sista kortet: nästa steg för en mottagen loggbok', th.includes("} else if (mode === 'logbook') {") && th.includes("'Build your digital logbook'"));

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
