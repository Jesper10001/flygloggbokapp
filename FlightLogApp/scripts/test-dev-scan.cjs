// Test av "Dev scan logbook" och "Replay onboarding" (2026-12-01): rapporten (services/devScanReport.ts) och att
// dev-skanningen inte tar hänsyn till loggboken eller tidigare skanningar, inte sparar eller lär in något, och att
// verktygen bara syns i TestFlight-bygget.
// Kör: node scripts/test-dev-scan.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const load = (file) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, () => ({}));
  return M.exports;
};
const R = load('services/devScanReport.ts');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };

console.log('1. Rapporten');
const grid = { tableTop: 0.2, tableBottom: 0.8, rowsPerPage: 12, spine: 0.5, source: 'scanner', columns: [{ field: 'date', label: 'Date', left: 0.02, right: 0.08 }, { field: 'co_pilot', label: 'Co-pilot', left: 0.6, right: 0.65 }] };
const rows = [
  { key: '0:10:0', page: 0, rowIndex: 10, skip: false, original: { date: '2025-09-24', co_pilot: '1.9', registration: 'KILO24' }, data: { date: '2025-09-24', co_pilot: '1.4', registration: 'KILO24', field_issues: [{ field: 'co_pilot', confidence: 0.4, reason: 'could be 1.4' }] } },
  { key: '0:11:1', page: 0, rowIndex: 11, skip: true, original: { date: '2025-09-25' }, data: { date: '2025-09-25' } },
];
const verdicts = {
  '0:10:0|co_pilot': { verdict: 'right', page: 0, rowKey: '0:10:0', field: 'co_pilot', rowIndex: 10, shownRow: 10, check: 'found', open: true, value: '1.4', rect: [0.6, 0.7, 0.05, 0.05] },
  '0:10:0|date': { verdict: 'wrong', page: 0, rowKey: '0:10:0', field: 'date', rowIndex: 10, shownRow: 10, check: 'none', open: true, value: '2025-09-24', rect: null },
};
const text = R.buildDevScanReport({
  meta: { generated: '2026-12-01T12:00:00Z', model: 'claude-sonnet-5-5' },
  answers: { overall: '4', rings_right: 'Mostly', ring_errors: ['One row down', 'On an empty cell'], notes: 'Row 10 was off' },
  pages: [{ status: 'done', width: 4032, height: 3024, grid, pageNumbers: { left: 72, right: 73 }, totals: { total_this_page: 17.2 }, visionWords: 412, alignScore: 0.61 }],
  rows,
  issues: [{ id: 'v1', kind: 'value', page: 0, rowKey: '0:10:0', field: 'co_pilot', reason: 'Column 4, row 10: could be 1.4', confidence: 0.4, suggestions: [{ value: '1.4' }], state: 'changed' }],
  cellChecks: { '0:10:0|co_pilot': { status: 'found', by: 'claude', row: 10, written: '1.4', rect: { x: 0.6, y: 0.7, w: 0.05, h: 0.05 } } },
  verdicts,
  calls: [
    { kind: 'read', page: 0, model: 'claude-sonnet-5-5', ms: 21400, inputTokens: 5800, outputTokens: 3100, maxTokens: 16000, systemChars: 18000, systemHash: 'abcd1234', userText: 'Extrahera alla flygningar', imageKB: 812, images: 1, ok: true },
    { kind: 'cell_check', page: 0, model: 'claude-sonnet-5-5', ms: 3200, inputTokens: 900, outputTokens: 200, maxTokens: 410, systemChars: 1200, systemHash: 'ffff0000', userText: 'Image 1: columns', imageKB: 60, images: 1, ok: true },
  ],
  columnChecks: [[{ page: 0, field: 'total_time', sum: 17.2, printed: 17.2, ok: true }, { page: 0, field: 'co_pilot', sum: 13, printed: 13.7, ok: false }]],
  rawReads: { 0: { flights: [{ date: '2025-09-24' }] } },
});
ok('börjar med rubriken och metadata', text.startsWith('BLADES DEV SCAN REPORT v1') && text.includes('model: claude-sonnet-5-5'));
ok('frågeformuläret med flerval och fritext', text.includes('rings_right (How often did the red ring sit on the right cell?): Mostly') && text.includes('One row down, On an empty cell') && text.includes('"Row 10 was off"'));
ok('obesvarade frågor står som -', /speed \(Compared with typing it in yourself\): -/.test(text));
ok('svaren om ringarna summeras, även per kontrollstatus', text.includes("right 1 · wrong 1 · can't tell 0 (of 2)") && text.includes('found: 1/1 right') && text.includes('none: 0/1 right'));
ok('varje svar med ringen', text.includes('s1 r10 co_pilot: RIGHT · check found') && text.includes('s1 r10 date: WRONG · check none'));
ok('uppslagets rutnät och kolumner', text.includes('grid: source scanner · table 0.2–0.8 · rows/page 12') && text.includes('[["date","Date",0.02,0.08],["co_pilot","Co-pilot",0.6,0.65]]'));
ok('kolumnkontrollen med det som inte gick ihop', text.includes('co_pilot OFF rows 13 vs printed 13.7'));
ok('raden: Claudes läsning → ändringen, och det Claude flaggade', text.includes('co_pilot: "1.9" → "1.4"') && text.includes('claude flagged: co_pilot 0.4'));
ok('struken rad märks', text.includes('s1 r11 DISCARDED'));
ok('frågorna med status och förslag', text.includes('v1 · value · s1 co_pilot [0:10:0] · changed · conf 0.4') && text.includes('options ["1.4"]'));
ok('ringkontrollen', text.includes('summary: ok 0 · moved 0 · found 1') && text.includes('0:10:0|co_pilot: found by claude · row 10 · written "1.4" · rect [0.6,0.7,0.05,0.05]'));
ok('AI-anropen med tokens, prompttext och hash', text.includes('1. read s1 · claude-sonnet-5-5 · 21.4 s · in 5800 / out 3100 tok') && text.includes('#abcd1234') && text.includes('user text: "Extrahera alla flygningar"'));
ok('tokens totalt och ungefär coins', text.includes('tokens: in 6700 · out 3300 · ≈ 50 coins'));
ok('Claudes råa svar per uppslag', text.includes('s1: {"flights":[{"date":"2025-09-24"}]}') && text.trim().endsWith('END'));
ok('rowChanges: 0 och tomt räknas lika', R.rowChanges({ pic: '0', a: '' }, { pic: '', a: undefined }).length === 0);

console.log('2. Dev-skanningen tar ingen hänsyn till historik och sparar inget');
const rv = read('app/flight/scan-review.tsx');
const ocr = read('services/ocr.ts');
ok('jämförelsen med loggboken stängs av', rv.includes('const matchRows = (rs: ScanRow[], tb: TimeBasis) => (fresh ? Promise.resolve(EMPTY_SCAN_MATCH) : matchScanRows(rs, tb));') && (rv.match(/matchScanRows\(/g) || []).length === 1);
ok('inga inlärda inställningar skrivs (handstil, regler, tillägg)', !/setSetting\(handKey|setSetting\('scan_value_rules'|setSetting\('scan_time_addition'/.test(rv) && (rv.match(/devSafeSet\(/g) || []).length >= 4);
ok('inga inlärda inställningar läses', rv.includes("(fresh ? null : await getSetting(handKey.current))") && rv.includes("(fresh ? null : await getSetting('scan_value_rules'))") && rv.includes("(fresh ? Promise.resolve(null) : getSetting('scan_time_addition'))"));
ok('flottan, typerna, namnen och bokens layout används inte', rv.includes('if (!fresh) getFleetRegistrationTypes()') && rv.includes('fresh ? Promise.resolve([]) : getAllAircraftTypes()') && rv.includes('getSecondPilotCounts()).then') && rv.includes('!fresh && getScanUseBookLayout() ? getActiveBookLayout()'));
ok('läsningen utan inlärda ledtrådar och utan ordförråd från loggboken', rv.includes('noHistory: fresh') && rv.includes('const fresh = dev || share;') && ocr.includes("opts.noHistory ? '' : await buildContextHint()") && ocr.includes('if (!noHistory) {'));
ok('namnmappningar lärs inte in', rv.includes("rs.field === 'second_pilot' && !fresh) saveLearnedMapping"));
const save = rv.slice(rv.indexOf('const saveReport = async () => {'), rv.indexOf('const saveReport = async () => {') + 400);
ok('Save sparar inget: formuläret i stället (före saveScanRows)', save.includes('if (dev) { Keyboard.dismiss(); setDevForm(true); return; }'));
ok('knappen heter Finish the dev scan', rv.includes("saveLabel={dev ? 'Finish the dev scan' : share ? 'Add to the logbook file' : undefined}") && read('components/scan/ScanReportSimple.tsx').includes('p.saveLabel ??'));
ok('läget slås av när granskningen stängs och vid vanlig skanning', rv.includes('useEffect(() => () => { if (dev) useDevScanStore.getState().stop(); }, [])') && read('app/import/scan.tsx').includes('useDevScanStore.getState().stop()') && read('app/import/scan-book.tsx').includes('useDevScanStore.getState().stop()'));
ok('ett kvarglömt läge gäller högst tre timmar', read('store/devScanStore.ts').includes('const MAX_AGE_MS = 3 * 60 * 60 * 1000;'));

console.log('3. Svaren om ringen i cellrutan');
const ui = read('components/scan/LogbookCrossRef.tsx');
ok('Right cell / Wrong cell / Can\'t tell under frågan', ui.includes("RING ON THE RIGHT CELL?") && ui.includes("{ v: 'right', label: 'Right cell' }") && ui.includes("{ v: 'wrong', label: 'Wrong cell' }"));
ok('bara i dev-skanningen (prop från granskningen)', ui.includes('{ed?.onRingVerdict && sel.field && !selSkip && (') && rv.includes('...(dev ? {'));
ok('svaret sparas med ringen och kontrollens status', ui.includes("check: selCheck?.status ?? 'none'") && ui.includes('rect: r ? [q(r.x), q(r.y), q(r.w), q(r.h)] : null'));
ok('samma knapp igen tar bort svaret', ui.includes('verdict: ringNow === v ? null : v'));

console.log('4. Inställningar: bara i TestFlight-bygget');
const st = read('app/(tabs)/settings.tsx');
const dt = read('constants/devTools.ts');
ok('verktygen syns bara för utvecklarens profil (2026-12-01; förut kanalen preview)', st.includes('{devTools && (') && dt.includes("export { useDevUserStore, isDevUser, refreshDevUser } from '../services/devUser';"));
ok('under Blades introduction', st.indexOf('<IntroductionButton') < st.indexOf('{devTools && ('));
ok('Dev scan logbook och Replay onboarding', st.includes("router.push('/dev/scan' as any)") && st.includes("router.push('/onboarding?preview=1' as any)"));
ok('dev-sidan finns och är registrerad', fs.existsSync(path.join(ROOT, 'app/dev/scan.tsx')) && read('app/_layout.tsx').includes('name="dev/scan"'));
ok('Replay onboarding lämnar över som den riktiga (Skip for now)', read('components/onboarding/NewOnboarding.tsx').includes('if (preview) { if (dest) router.replace(`${dest}?from=onboarding` as any); else router.back(); return; }'));

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
