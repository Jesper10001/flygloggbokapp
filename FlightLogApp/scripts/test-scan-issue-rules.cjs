// Test av åtgärderna efter de två Dev scan-rapporterna 2026-12-01: färre onödiga röda celler (bara ett möjligt
// klockslag/datum, typfrågan A109 = A109, saknat landsprefix), skannerns kolumner i sidled (Vision bara vid stor
// avvikelse), ringkontrollen (ett utsnitt för närliggande kolumner, rutor i pixlar, svaret loggat), den blå
// cellmarkeringen, rapporten (vfr/flight_rules bort, alla frågor som visats) och fritextrutan ovanför tangentbordet.
// Kör: node scripts/test-scan-issue-rules.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const loaded = new Map();
const PURE = new Set(['services/scanIssueRules.ts', 'services/scanCellCheck.ts', 'services/scanGeometry.ts', 'services/scanAlign.ts', 'services/devScanReport.ts']);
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
  new Function('module', 'exports', 'require', 'process', js)(M, M.exports, req, { env: {} });
  loaded.set(abs, M.exports);
  return M.exports;
};
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };

const R = load('services/scanIssueRules.ts');
const C = load('services/scanCellCheck.ts');
const G = load('services/scanGeometry.ts');
const A = load('services/scanAlign.ts');
const D = load('services/devScanReport.ts');

console.log('1. Klockslag: bara ett möjligt');
ok('"11:31 or 11:81" → 81 minuter finns inte', R.timeDoubtSettled('dep_utc', { dep_utc: '11:31', arr_utc: '13:07', total_time: '1.6' }, 'Could be 11:31 or 11:81'));
ok('"16:32 or 16:52" med ankomst 18:06 och 1.6 h → bara 16:32 stämmer', R.timeDoubtSettled('dep_utc', { dep_utc: '16:32', arr_utc: '18:06', total_time: '1.6' }, 'Could be 16:32 or 16:52'));
ok('när båda stämmer med flygtiden → frågan står kvar', !R.timeDoubtSettled('dep_utc', { dep_utc: '16:32', arr_utc: '18:06', total_time: '1.6' }, 'Could be 16:32 or 16:30'));
ok('när det andra alternativet stämmer bättre → frågan står kvar', !R.timeDoubtSettled('dep_utc', { dep_utc: '16:52', arr_utc: '18:06', total_time: '1.6' }, 'Could be 16:52 or 16:32'));
ok('"Doesn\'t match total time" (inga alternativ) → frågan står kvar', !R.timeDoubtSettled('arr_utc', { dep_utc: '08:06', arr_utc: '10:09', total_time: '1.5' }, "Doesn't match total time"));
ok('över midnatt räknas rätt', R.timeDoubtSettled('arr_utc', { dep_utc: '23:30', arr_utc: '00:30', total_time: '1.0' }, 'Could be 00:30 or 00:50'));

console.log('2. Datum: bara ett möjligt mellan grannraderna');
ok('"17 or 27" mellan den 26:e och 28:e → 27', R.dateDoubtSettled('2025-08-27', '2025-08-26', '2025-08-28', 'Could be 17 or 27'));
ok('när alternativet också ryms → frågan står kvar', !R.dateDoubtSettled('2025-08-27', '2025-08-10', '2025-08-28', 'Could be 17 or 27'));
ok('det lästa ligger utanför grannarna → frågan står kvar', !R.dateDoubtSettled('2025-08-17', '2025-08-26', '2025-08-28', 'Could be 17 or 27'));
ok('hela datum i texten', R.dateDoubtSettled('2025-08-27', '2025-08-26', null, 'Could be 2025-08-17'));
ok('utan alternativ → frågan står kvar', !R.dateDoubtSettled('2025-08-27', '2025-08-26', '2025-08-28', 'Hard to read'));

console.log('3. Saknat landsprefix är ingen osäkerhet');
ok('"Prefix SE- missing" på registreringen', R.prefixOnlyDoubt('registration', 'Prefix SE- missing'));
ok('andra skäl räknas inte', !R.prefixOnlyDoubt('registration', 'Could be KIL028') && !R.prefixOnlyDoubt('dep_place', 'prefix'));
const ocr = read('services/ocr.ts');
ok('prompten: flagga inte ett saknat prefix', ocr.includes('flagga INTE att ett prefix saknas'));

console.log('4. Granskningen använder reglerna');
const rv = read('app/flight/scan-review.tsx');
ok('klockslag, datum och prefix i frågorna', rv.includes("if (prefixOnlyDoubt(fi.field, fi.reason || '')) continue;") && rv.includes('timeDoubtSettled(fi.field as') && rv.includes('dateDoubtSettled(String(d.date'));
ok('datumets grannar hoppar över strukna rader', rv.includes("const ordered = rows.filter((r) => !r.skip)"));
ok('typfrågan när skrivet och tolkat är samma blir ingen röd cell', rv.includes('written.length === 1 && !similar.length && typeKey(written[0]) === typeKey(g.suggested)'));

console.log('5. Kolumnerna i sidled: skannerns egna, Vision bara vid stor avvikelse');
const layoutCols = ['date', 'aircraft_type', 'registration', 'dep_place', 'dep_utc', 'arr_place', 'arr_utc', 'total_time'];
const truth = { tableTop: 0.3, tableBottom: 0.8, rowsPerPage: 10, source: 'scanner', spine: 0.5,
  columns: layoutCols.map((f, i) => ({ field: f, label: f, left: 0.04 + i * 0.115, right: 0.14 + i * 0.115 })) };
const mk = (dx) => ({ ...truth, columns: truth.columns.map((c) => ({ ...c, left: c.left + dx, right: c.right + dx })) });
const rows = [], words = [];
for (let r = 1; r <= 10; r++) {
  const values = { date: `2023-01-${String(r + 10)}`, registration: `SE-K${String.fromCharCode(64 + r)}X`, dep_place: r % 2 ? 'ESCF' : 'ESDF', arr_place: r % 2 ? 'ESSA' : 'ESGG', arr_utc: `1${r % 10}:4${r % 6}` };
  rows.push({ rowIndex: r, values });
  for (const [field, v] of Object.entries(values)) {
    const cell = G.cellRect(truth, r, field);
    words.push({ text: v, x: cell.x + cell.w * 0.2, y: cell.y + cell.h * 0.2, w: cell.w * 0.6, h: cell.h * 0.6 });
  }
}
const small = A.alignGrid(mk(0.008), rows, words);
ok('liten avvikelse (0.008): kolumnerna står kvar där skannern satte dem', Math.abs(small.grid.columns[0].left - (truth.columns[0].left + 0.008)) < 1e-9 && small.grid.xform.bx === 1 && small.grid.xform.ax === 0, JSON.stringify(small.grid.xform));
const big = A.alignGrid(mk(0.04), rows, words);
ok('stor avvikelse (0.04): Vision rättar kolumnerna', Math.abs(big.grid.columns[0].left - truth.columns[0].left) < 0.01, big.grid.columns[0].left.toFixed(3));
ok('träffarna i sidled räknas ändå', small.matchesX > 0);

console.log('6. Ringkontrollen');
const L = ['date', 'aircraft_type', 'registration', 'dep_place', 'dep_utc', 'arr_place', 'arr_utc', 'total_time', 'ifr', 'night'];
const Rr = ['pic', 'co_pilot', 'dual', null, null, null, 'sim', 'landings_day', 'landings_night', 'remarks'];
const cols = [];
L.forEach((f, i) => cols.push({ field: f, label: f, left: 0.02 + i * 0.047, right: 0.02 + (i + 1) * 0.047 }));
Rr.forEach((f, i) => cols.push({ field: f, label: f || '', left: 0.51 + i * 0.047, right: 0.51 + (i + 1) * 0.047 }));
const grid = { tableTop: 0.2, tableBottom: 0.8, rowsPerPage: 12, columns: cols, source: 'scanner', spine: 0.5 };
const ix = (f) => cols.findIndex((c) => c.field === f);
const groups = C.clusterColumns(grid, [ix('aircraft_type'), ix('registration'), ix('dep_utc'), ix('landings_day')]);
ok('Type, Registration och Departure time i ett utsnitt, landningarna (högersidan) i ett eget', groups.length === 2 && groups[0].length === 3 && groups[1].length === 1, JSON.stringify(groups));
const far = C.clusterColumns(grid, [ix('date'), ix('night')]);
ok('kolumner långt isär får egna utsnitt', far.length === 2);
const plan = C.cropForColumns(grid, groups[0]);
ok('utsnittet täcker alla tre och två grannar på varje sida', plan.cols[0] === ix('date') && plan.cols.includes(ix('arr_utc')) && plan.targets.length === 3, JSON.stringify(plan.cols));
const cell = G.cellRectIn(grid, 10, cols[ix('registration')]);
const R0 = plan.rect;
const pct = { left: ((cell.x - R0.x) / R0.w) * 100, top: ((cell.y - R0.y) / R0.h) * 100, right: ((cell.x + cell.w - R0.x) / R0.w) * 100, bottom: ((cell.y + cell.h - R0.y) / R0.h) * 100 };
const imgPx = { w: 900, h: 700 };
const px = { left: pct.left * 9, top: pct.top * 7, right: pct.right * 9, bottom: pct.bottom * 7 };
const inPx = C.placeAnswer(grid, plan, px, 10, imgPx);
ok('en ruta i pixlar räknas om (rapporten: alla fyra svar kastades)', inPx && inPx.row === 10 && Math.abs(inPx.rect.x - cell.x) < 1e-9, JSON.stringify(inPx));
ok('i procent som förut', C.placeAnswer(grid, plan, pct, 10, imgPx).row === 10);
ok('utan pixelstorlek kastas en ruta i pixlar som förut', C.placeAnswer(grid, plan, px, 10) === null);
const txt = C.planText(grid, plan, 1, [
  { id: 'c1', t: { rowKey: 'a', field: 'registration', rowIndex: 1, col: ix('registration'), value: 'KIL029', alts: [], numeric: false, hasHint: false } },
  { id: 'c2', t: { rowKey: 'b', field: 'dep_utc', rowIndex: 10, col: ix('dep_utc'), value: '11:31', alts: [], numeric: true, hasHint: false } },
], [{ rowKey: 'a', rowIndex: 1, values: { registration: 'KIL029', dep_utc: '12:26' } }], (f, l) => f || l, (f, v) => String(v ?? ''));
ok('texten: läsningen för varje kolumn och varje cell med sin kolumn', txt.includes('Our reading of column 3 (registration)') && txt.includes('Our reading of column 5 (dep_utc)') && txt.includes('- c1: column 3 (registration), row 1.') && txt.includes('- c2: column 5 (dep_utc), row 10.'), txt);
const svc = read('services/scanCellCheck.ts');
ok('högst tio celler per anrop och större svarsbudget', svc.includes('const CELLS_PER_CALL = 10;') && svc.includes('300 + 160 * ids.size'));
ok('prompten: procent, aldrig pixlar', svc.includes('never pixels'));
ok('svaret loggas i Dev scan', svc.includes("log(true, undefined, JSON.stringify(res ?? null).slice(0, 4000));"));

console.log('7. Den blå cellmarkeringen');
const ui = read('components/scan/LogbookCrossRef.tsx');
ok('ljusblå fyllning och kant runt cellen, 5 % marginal', ui.includes('const px = r.w * 0.05, py = r.h * 0.05;') && ui.includes("backgroundColor: 'rgba(0,200,232,0.2)'"));
ok('streckad när cellen inte kunde pekas ut, inte hela raden', ui.includes('{mark(rect, !!rowOnly)}') && !ui.includes('left: 0, right: 0, top: (rect.y - y1)'));

console.log('8. Rapporten');
ok('vfr och flight_rules är inga ändringar', D.rowChanges({ vfr: '', flight_rules: '' }, { vfr: '1.5', flight_rules: 'VFR' }).length === 0);
const rep = D.buildDevScanReport({ meta: {}, answers: {}, pages: [], rows: [], issues: [], cellChecks: {}, verdicts: {}, columnChecks: [], rawReads: {},
  calls: [{ kind: 'cell_check', page: 0, model: 'm', ms: 1000, maxTokens: 900, systemChars: 1, systemHash: 'x', userText: 't', imageKB: 1, images: 1, ok: true, response: '{"cells":[]}' }] });
ok('Claudes svar från ringkontrollen syns', rep.includes('   answer: {"cells":[]}'));
ok('alla frågor som visats följer med, även besvarade', rv.includes("state: !cur ? 'answered (gone)'") && rv.includes('devSeenIssues.current.set(i.id, i)'));

console.log('9. Fritextrutan ovanför tangentbordet');
const fin = read('components/scan/DevScanFinish.tsx');
ok('rullistan ger plats för tangentbordet', fin.includes('automaticallyAdjustKeyboardInsets'));
ok('rutan rullas fram när man skriver (bara när den har fokus)', fin.includes('onFocus={() => { typingNotes.current = true; toEnd(); }}') && fin.includes('if (typingNotes.current) toEnd();'));

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
