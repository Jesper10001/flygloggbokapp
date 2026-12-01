// Test av "View as logbook" i skanningen (2026-12-01): celler går att ändra direkt i boken, även i kolumner som
// skanningen inte kopplade till något fält. Användaren väljer vad kolumnen är (gissningen först), kolumnen får
// fältet i rutnätet och boken ritas om med rätt rubrik och värden. Härledda kolumner (Single-pilot SE/ME, Total
// time of flight, FSTD) ändrar fältet de räknas fram ur. "Discard flight" stryker en rad (överstruken i boken,
// utanför sidans summa, går att ta tillbaka) och "Previous" går tillbaka till cellen man var på innan.
// Kör: node scripts/test-scan-column-edit.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const loaded = new Map();
const PURE = new Set(['utils/airportCodes.ts', 'services/logbook/renderSpread.ts', 'services/logbook/scanSpread.ts', 'services/logbook/paginate.ts', 'constants/logbookTemplates.ts', 'services/scanFields.ts', 'services/scanGeometry.ts']);
const load = (file) => {
  const abs = path.join(ROOT, file);
  if (loaded.has(abs)) return loaded.get(abs);
  const js = ts.transpileModule(fs.readFileSync(abs, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  loaded.set(abs, M.exports);
  const req = (m) => {
    if (!m.startsWith('.')) return {};
    if (m.endsWith('.json')) return { __esModule: true, default: JSON.parse(fs.readFileSync(path.resolve(path.dirname(abs), m), 'utf8')) };
    const base = path.relative(ROOT, path.resolve(path.dirname(abs), m));
    const hit = ['.ts', '.tsx', '/index.ts'].map((e) => base + e).find((f) => fs.existsSync(path.join(ROOT, f)));
    return hit && PURE.has(hit) ? load(hit) : {};
  };
  new Function('module', 'exports', 'require', js)(M, M.exports, req);
  loaded.set(abs, M.exports);
  return M.exports;
};
const SS = load('services/logbook/scanSpread.ts');
const G = load('services/scanGeometry.ts');

let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };

// Ett EASA-uppslag som i skärmdumpen: vänster sida datum … natt, höger sida PIC, Co-pilot, Dual, en kolumn utan
// rubrik (Instructor i boken), FSTD, en till utan rubrik, landningar och anmärkningar.
const L = [['date', 'Date'], ['aircraft_type', 'Type'], ['registration', 'Reg'], ['dep_place', 'Place'], ['dep_utc', 'UTC'],
  ['arr_place', 'Place'], ['arr_utc', 'UTC'], ['total_time', 'Total time'], ['ifr', 'IFR'], ['night', 'Night']];
const R = [['pic', 'PIC'], ['co_pilot', 'Co-pilot'], ['dual', 'Dual'], [null, ''], ['sim', 'FSTD'], [null, ''],
  ['landings_day', 'Day'], ['landings_night', 'Night'], ['remarks', 'Remarks']];
const cols = [];
L.forEach(([field, label], i) => cols.push({ field, label, left: 0.02 + i * 0.047, right: 0.02 + (i + 1) * 0.047 }));
R.forEach(([field, label], i) => cols.push({ field, label, left: 0.51 + i * 0.052, right: 0.51 + (i + 1) * 0.052 }));
const grid = { tableTop: 0.2, tableBottom: 0.9, rowsPerPage: 12, columns: cols, source: 'scanner', spine: 0.5 };
const row = (k, i, d) => ({ key: k, page: 0, rowIndex: i, data: { date: '2025-10-20', aircraft_type: 'A109', registration: 'KIL032', total_time: '2.5', co_pilot: '2.5', ...d }, original: {} });
const rows = [row('r7', 7, { instructor: '' }), row('r8', 8, { other_times: { other_flight_time: 0.4 }, other_time_labels: { other_flight_time: 'AR landings' } })];

(async () => {
  console.log('1. Fält per kolumn (det som går att ändra i rutan)');
  ok('Single-pilot SE ändrar se_time', SS.fieldOfColumn({ id: 'x', label: 'SE', flightKey: 'sp_se' }) === 'se_time');
  ok('Single-pilot ME ändrar me_time', SS.fieldOfColumn({ id: 'x', label: 'ME', flightKey: 'sp_me' }) === 'me_time');
  ok('Total time of flight ändrar total_time', SS.fieldOfColumn({ id: 'x', label: 'Total', flightKey: 'tt_total' }) === 'total_time');
  ok('FSTD ändrar sim', SS.fieldOfColumn({ id: 'x', label: 'FSTD', flightKey: 'fstd' }) === 'sim');
  ok('Examiner, Safety pilot, Touch-and-goes och Via går att ändra',
    ['examiner', 'safety_pilot', 'tng_count', 'stop_place'].every((f) => SS.fieldOfColumn({ id: 'x', label: f, flightKey: f }) === f));
  ok('en kolumn utan fält har inget fält', SS.fieldOfColumn({ id: 'x', label: '' }) === null);
  ok('"Other type of flight time" har inget fält (väljs som en kolumn utan fält)', SS.fieldOfColumn({ id: 'x', label: 'AR landings', flightKey: 'other_flight_time' }) === null);

  console.log('2. Kolumnen utan rubrik i uppslaget');
  const book = SS.scanSpreadAsLogbook(rows, grid, { left: 76, right: 77 }, 12);
  ok('boken ritas från fotot', book.fromPhoto === true);
  const right = book.template.right_columns;
  const blank = right[3];
  ok('kolumnen efter Dual saknar fält och rubrik', blank && !blank.flightKey && blank.label === '', JSON.stringify(blank));
  const gi = SS.gridColumnOf(grid, blank.id);
  ok('kolumnen hittas i rutnätet (index 13 = fjärde på höger sida)', gi === 13, String(gi));
  ok('ett okänt kolumn-id ger null', SS.gridColumnOf(grid, 'date') === null && SS.gridColumnOf(null, 'c3') === null);
  const k = SS.columnKinds(book.template, blank.id);
  ok('gissningen efter Dual är Instructor, och den står först', k.guess === 'instructor' && k.kinds[0] === 'instructor', JSON.stringify(k));
  ok('fält som uppslaget redan har föreslås inte', !k.kinds.some((f) => ['pic', 'co_pilot', 'dual', 'sim', 'ifr', 'night', 'landings_day', 'landings_night'].includes(f)), k.kinds.join(','));
  const second = right[5];
  const k2 = SS.columnKinds(book.template, second.id);
  ok('den andra tomma kolumnen (efter FSTD) har ingen gissning', k2.guess === null && k2.kinds.length > 5, JSON.stringify(k2));
  const named = SS.columnKinds({ ...book.template, right_columns: right.map((c, i) => (i === 3 ? { ...c, label: 'NVG' } : c)) }, blank.id);
  ok('en rubrik vinner över läget (NVG)', named.guess === 'nvg' && named.kinds[0] === 'nvg');
  const engine = SS.columnKinds({ ...book.template, right_columns: right.map((c, i) => (i === 3 ? { ...c, label: 'Multi-engine' } : c)) }, blank.id);
  ok('Multi-engine gissas som ME time, inte Multi-pilot', engine.guess === 'me_time', String(engine.guess));

  console.log('3. Användaren väljer Instructor → boken ritas om');
  const g2 = { ...grid, columns: grid.columns.map((c, j) => (j === gi ? { ...c, field: 'instructor' } : c)) };
  const rows2 = rows.map((r) => (r.key === 'r7' ? { ...r, data: { ...r.data, instructor: '2.5' } } : r));
  const book2 = SS.scanSpreadAsLogbook(rows2, g2, { left: 76, right: 77 }, 12);
  const col2 = book2.template.right_columns[3];
  ok('samma kolumn-id (cellen går att välja igen)', col2.id === blank.id, col2.id);
  ok('kolumnen heter Instructor och visar fältet', col2.label === 'Instructor' && col2.flightKey === 'instructor' && col2.format === 'decimal', JSON.stringify(col2));
  ok('cellen går nu att ändra direkt', SS.fieldOfColumn(col2) === 'instructor');
  const slot = book2.slotKeys.indexOf('r7');
  ok('värdet står på rad 7', String(book2.spread.flights[slot].instructor) === '2.5');
  ok('sidans summa räknar kolumnen', book2.spread.total_this_page.instructor === 2.5, JSON.stringify(book2.spread.total_this_page));
  ok('Instructor föreslås inte längre för den andra tomma kolumnen', !SS.columnKinds(book2.template, second.id).kinds.includes('instructor'));

  console.log('4. Fotobiten för en kolumn utan fält');
  const rect = G.cellRectIn(grid, 7, grid.columns[gi]);
  ok('cellens ruta ligger i kolumnen', Math.abs(rect.x - grid.columns[gi].left) < 1e-9 && Math.abs(rect.w - (grid.columns[gi].right - grid.columns[gi].left)) < 1e-9);
  ok('och på rad 7', rect.y > grid.tableTop && rect.y < grid.tableBottom && rect.h > 0, JSON.stringify(rect));

  console.log('5. Koden: rutan och rapporten');
  const ui = fs.readFileSync(path.join(ROOT, 'components/scan/LogbookCrossRef.tsx'), 'utf8');
  const rv = fs.readFileSync(path.join(ROOT, 'app/flight/scan-review.tsx'), 'utf8');
  ok('rutan frågar vad kolumnen är', ui.includes("Blades doesn't save this column yet") && ui.includes('nameColumn(f)'));
  ok('efter valet väljs samma cell igen (med fältet)', /setRenamed\(\{ page: sel\.page, slot: sel\.slot, colId: sel\.colId \}\)/.test(ui) && ui.includes('selectAt(bi, renamed.slot, renamed.colId)'));
  ok('fotobiten använder kolumnen i rutnätet', ui.includes('cellRectIn(grid, ri, col)'));
  ok('Not now stänger utan att välja', ui.includes('>Not now<'));
  ok('rapporten tar emot valet', rv.includes('onNameColumn: nameColumn') && rv.includes('const nameColumn = (page: number, gi: number, field: string, fromKey: string | null)'));
  ok('valet läggs i bokens kolumner (skrivs inte över av nästa uppslag)', /bookGridRef\.current = \{ \.\.\.book, columns: book\.columns\.map/.test(rv));
  ok('värden från "Other type of flight time" flyttas till fältet', rv.includes('r.data.other_times?.[fromKey]'));

  console.log('6. Discard flight: strukna rader');
  const r3 = [row('a', 2, { total_time: '1.5', co_pilot: '1.5' }), row('b', 3, { total_time: '1.6', co_pilot: '1.6' }), { ...row('c', 4, { total_time: '0.9', co_pilot: '0.9' }), skip: true }];
  const plain = SS.scanSpreadAsLogbook(r3, grid, { left: 76, right: 77 }, 12);
  ok('utan redigering visas strukna rader inte (som förut)', !plain.slotKeys.includes('c') && plain.struck.length === 0);
  const kept = SS.scanSpreadAsLogbook(r3, grid, { left: 76, right: 77 }, 12, true);
  const ci = kept.slotKeys.indexOf('c');
  ok('med redigering står den strukna raden kvar på sin rad', ci === 3, String(ci));
  ok('och är markerad som struken', JSON.stringify(kept.struck) === '[3]', JSON.stringify(kept.struck));
  ok('sidans summa räknar inte den strukna raden', kept.spread.total_this_page.tt_total === 3.1 && kept.spread.total_this_page.co_pilot === 3.1, JSON.stringify(kept.spread.total_this_page));
  const tie = SS.scanSpreadAsLogbook([{ ...row('x', 5, {}), skip: true }, row('y', 5, {})], grid, { left: 76, right: 77 }, 12, true);
  ok('samma tryckta rad: flygningen som sparas får raden, den strukna nästa', tie.slotKeys[4] === 'y' && tie.slotKeys[5] === 'x', JSON.stringify(tie.slotKeys.slice(3, 7)));
  const R2 = load('services/logbook/renderSpread.ts');
  if (R2.renderSpreadHTML) {
    const html = R2.renderSpreadHTML({ template: kept.template, spread: kept.spread, rowsPerSpread: kept.spread.rowsPerSpread, pilotName: '', timeFormat: 'decimal', interactive: false, onlyThisPageTotal: true, struckRows: kept.struck, tapCells: true });
    ok('boken ritar raden överstruken', (html.match(/class="row[^"]*struck/g) || []).length === 1 && html.includes('tr.struck td'));
  } else ok('renderSpread laddas', false);

  console.log('7. Koden: Discard flight och Previous');
  ok('knappen Discard flight finns och stryker raden', ui.includes('>Discard flight<') && ui.includes('ed.onDiscard(sel.rowKey, true)'));
  ok('efter Discard går vyn vidare till nästa osäkra cell', /ed\.onDiscard\(sel\.rowKey, true\);\s*unpick\(\);\s*if \(bi >= 0\) setAdvance/.test(ui));
  ok('en struken rad har Restore flight i stället', ui.includes('>Restore flight<') && ui.includes('ed.onDiscard(sel.rowKey, false)'));
  ok('en struken rad har inget fält att skriva i (listen vid tangentbordet visas inte)', ui.includes('{!portrait && sel?.field && selRow && !selSkip && !adjusting && (') && ui.includes('{portrait && sel?.field && selRow && !selSkip && !adjusting && ('));
  ok('Previous finns när man varit på en cell innan', ui.includes('const prevEl = hist.length > 0 ? (') && ui.includes('>Previous<') && ui.includes('(sel ? hist.length > 0 : !!lastPos.current)'));
  ok('Previous lägger inte till cellen man lämnar (ingen ping-pong)', ui.includes('if (backing.current) { backing.current = false; return; }'));
  ok('boken får de strukna raderna', ui.includes('struckRows={ed ? item.struck : undefined}'));
  ok('rapporten stryker raden (skip, som bockrutan)', rv.includes('onDiscard: discardRow') && rv.includes("setRows((prev) => prev.map((r) => (r.key === rowKey ? { ...r, skip: discard } : r)))"));

  console.log('8. Helskärmen i liggande läge (2026-12-01: mörk, eller stående bredd i liggande)');
  ok('Modalen har en egen SafeAreaProvider', /<Modal visible[\s\S]*?<SafeAreaProvider>\s*<CrossRefBody/.test(ui));
  ok('bredd och höjd mäts på vyns egen yta (onLayout), inte fönstret', ui.includes('const width = box?.w ?? win.width, height = box?.h ?? win.height;') && ui.includes('<View style={s.root} onLayout={(e) => {'));
  ok('låset upprepas tills den uppmätta ytan ligger ned', ui.includes('const d = sizeRef.current;') && !ui.includes("Dimensions.get('window')"));
  ok('boken visas ändå om vridningen inte går (Rotate)', ui.includes('const showBook = portrait || landscape || upright;') && ui.includes('>Rotate<'));

  console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
  process.exit(fails ? 1 : 0);
})();
