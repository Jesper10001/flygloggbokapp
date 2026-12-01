// Test av kontrollen av de röda ringarna i skanningen (2026-12-01, services/scanCellCheck.ts): Vision i cellen
// (kontroll 1), utsnittet till Claude (kontroll 2), hur Claudes svar fästs mot rutnätet, Claudes egna
// "Column 4, row 10" ur frågetexten, och att appen och proxyn är överens om verktyget, taket och priset.
// Kör: node scripts/test-scan-cell-check.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const loaded = new Map();
const PURE = new Set(['services/scanCellCheck.ts', 'services/scanGeometry.ts']);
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
const C = load('services/scanCellCheck.ts');
const G = load('services/scanGeometry.ts');

let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };
const near = (a, b) => Math.abs(a - b) < 1e-9;

// Högersidan i exemplet: PIC, Co-Pilot, Dual, AR, två tomma, FSTD, Day, Night, Remarks; vänstersidan datum … natt.
const L = ['date', 'aircraft_type', 'registration', 'dep_place', 'dep_utc', 'arr_place', 'arr_utc', 'total_time', 'ifr', 'night'];
const R = ['pic', 'co_pilot', 'dual', null, null, null, 'sim', 'landings_day', 'landings_night', 'remarks'];
const cols = [];
L.forEach((f, i) => cols.push({ field: f, label: f, left: 0.02 + i * 0.047, right: 0.02 + (i + 1) * 0.047 }));
R.forEach((f, i) => cols.push({ field: f, label: f || '', left: 0.51 + i * 0.047, right: 0.51 + (i + 1) * 0.047 }));
const grid = { tableTop: 0.2, tableBottom: 0.8, rowsPerPage: 12, columns: cols, source: 'scanner', spine: 0.5 };
const CO = cols.findIndex((c) => c.field === 'co_pilot');
const DUAL = cols.findIndex((c) => c.field === 'dual');
const cell = (row, ci) => G.cellRectIn(grid, row, cols[ci]);
const word = (text, row, ci) => { const r = cell(row, ci); return { text, x: r.x + r.w * 0.25, y: r.y + r.h * 0.2, w: r.w * 0.5, h: r.h * 0.6 }; };
const target = (o) => ({ rowKey: 'f10', field: 'co_pilot', rowIndex: 10, col: CO, value: '1.4', alts: ['14'], numeric: true, hasHint: false, ...o });
const pageRows = [
  { rowKey: 'f9', rowIndex: 9, values: { dual: '1.6', co_pilot: '' } },
  { rowKey: 'f10', rowIndex: 10, values: { co_pilot: '1.4', dual: '' } },
  { rowKey: 'f11', rowIndex: 11, values: { co_pilot: '1.2', dual: '' } },
];

(async () => {
  console.log('1. Jämförbar form');
  ok('1.4 → 14, 0.8 → 8, 0 → tomt', C.norm('1.4', true) === '14' && C.norm('0.8', true) === '8' && C.norm('0', true) === '');
  ok('klockslag och datum som siffror', C.norm('12:29', true) === '1229' && C.norm('2025-09-24', true) === '20250924');
  ok('registrering som bokstäver och siffror', C.norm('kilo-24', false) === 'KILO24');

  console.log('2. Kontroll 1: Vision i cellen');
  const w10 = [word('1.4', 10, CO)];
  const a = C.visionCheck(grid, w10, target(), pageRows);
  ok('värdet står i den inringade cellen → ringen stämmer', a && a.status === 'ok' && a.row === 10 && near(a.rect.y, cell(10, CO).y), JSON.stringify(a));
  const b = C.visionCheck(grid, [word('1,4', 11, CO)], target({ value: '1.4' }), pageRows.map((p) => (p.rowKey === 'f11' ? { ...p, values: { co_pilot: '' } } : p)));
  ok('cellen tom, värdet en rad ned → ringen flyttas dit', b && b.status === 'moved' && b.row === 11 && near(b.rect.y, cell(11, CO).y), JSON.stringify(b));
  const c = C.visionCheck(grid, [word('1.4', 11, CO)], target(), pageRows.map((p) => (p.rowKey === 'f11' ? { ...p, values: { co_pilot: '1.4' } } : p)));
  ok('grannraden är en annan flygning med samma värde → oklart (Claude)', c === null, JSON.stringify(c));
  ok('något annat står i cellen → oklart (Claude)', C.visionCheck(grid, [word('1.9', 10, CO)], target(), pageRows) === null);
  ok('värdet både över och under → oklart', C.visionCheck(grid, [word('1.4', 9, CO), word('1.4', 11, CO)], target(), pageRows.map((p) => ({ ...p, values: {} }))) === null);
  const d = C.visionCheck(grid, [word('1.4', 10, DUAL)], target(), pageRows);
  ok('värdet i kolumnen bredvid på samma rad → ringen flyttas dit', d && d.status === 'moved' && d.row === 10 && near(d.rect.x, cell(10, DUAL).x), JSON.stringify(d));
  const e = C.visionCheck(grid, [word('1.4', 10, DUAL)], target(), pageRows.map((p) => (p.rowKey === 'f10' ? { ...p, values: { co_pilot: '1.4', dual: '1.4' } } : p)));
  ok('radens egen grannkolumn har samma värde → oklart', e === null);
  ok('tom läsning i en tom cell utan förslag → stämmer', C.visionCheck(grid, [word('x', 1, 0)], target({ value: '', alts: [] }), pageRows)?.status === 'ok');
  ok('tom läsning men Claude föreslår ett värde → oklart', C.visionCheck(grid, [word('x', 1, 0)], target({ value: '', alts: [], hasHint: true }), pageRows) === null);
  ok('inga Vision-ord på uppslaget → oklart', C.visionCheck(grid, [], target(), pageRows) === null);

  console.log('3. Kontroll 2: utsnittet till Claude');
  const plan = C.cropFor(grid, CO);
  ok('kolumnen och grannarna på samma sida (PIC … tomma), inte vänstersidan', plan && plan.cols.length === 4 && plan.cols.every((i) => cols[i].left >= 0.5) && plan.cols.includes(CO), JSON.stringify(plan && plan.cols));
  const rh = (grid.tableBottom - grid.tableTop) / 12;
  ok('rubriken ovanför rad 1 och Total this page under rad 12 är med', plan.rect.y < grid.tableTop - rh * 2 && plan.rect.y + plan.rect.h > grid.tableBottom + rh, JSON.stringify(plan.rect));
  const pct = (r) => ({ left: ((r.x - plan.rect.x) / plan.rect.w) * 100, top: ((r.y - plan.rect.y) / plan.rect.h) * 100, right: ((r.x + r.w - plan.rect.x) / plan.rect.w) * 100, bottom: ((r.y + r.h - plan.rect.y) / plan.rect.h) * 100 });
  const at10 = C.placeAnswer(grid, plan, pct(cell(10, CO)), 10);
  ok('Claudes ruta på rad 10 → rutnätets cell på rad 10', at10 && at10.row === 10 && near(at10.rect.y, cell(10, CO).y) && near(at10.rect.x, cell(10, CO).x), JSON.stringify(at10));
  const frac = pct(cell(10, CO));
  const asFrac = C.placeAnswer(grid, plan, { left: frac.left / 100, top: frac.top / 100, right: frac.right / 100, bottom: frac.bottom / 100 }, 10);
  ok('bråk (0–1) i stället för procent tolkas också', asFrac && asFrac.row === 10);
  const off = C.placeAnswer(grid, plan, pct(cell(10, CO)), 9);
  ok('Claude räknade rad 9 men rutan ligger på rad 10 i rutnätet → ringen där rutan är, raden Claude räknade', !!off && off.row === 9 && near(off.rect.y, cell(10, CO).y), JSON.stringify(off));
  ok('trasig ruta → ingen ring', C.placeAnswer(grid, plan, { left: 50, top: 50, right: 50, bottom: 50 }, 10) === null && C.placeAnswer(grid, plan, undefined, 10) === null);
  const txt = C.planText(grid, plan, 1, [{ id: 'c1', t: target() }], pageRows, (f, l) => f || l || 'no header', (f, v) => String(v ?? ''));
  ok('texten nämner kolumnerna i ordning och vår läsning rad för rad', /columns from left to right: 1 pic \| 2 co_pilot \| 3 dual/.test(txt) && txt.includes('10: 1.4') && txt.includes('9: -'), txt.split('\n').slice(0, 2).join(' / '));
  ok('och cellen som ska letas upp', txt.includes('- c1: column 2 (co_pilot), row 10. We read "1.4".'));

  console.log('4. Frågetexten utan Claudes egen rad och kolumn');
  ok('"Column 4, row 10: the 4 could be a 9." → "The 4 could be a 9."', C.cleanReason('Column 4, row 10: the 4 could be a 9.') === 'The 4 could be a 9.', C.cleanReason('Column 4, row 10: the 4 could be a 9.'));
  ok('"Row 10, column 4 could be 1.6" → "Could be 1.6"', C.cleanReason('Row 10, column 4 could be 1.6') === 'Could be 1.6', C.cleanReason('Row 10, column 4 could be 1.6'));
  ok('"Row 10: unclear" → "Unclear"', C.cleanReason('Row 10: unclear') === 'Unclear');
  const same = 'Claude flagged the same thing on 3 rows: "Could be 1.6"';
  ok('annan text lämnas', C.cleanReason(same) === same);

  console.log('5. Koden: appen och proxyn');
  const svc = fs.readFileSync(path.join(ROOT, 'services/scanCellCheck.ts'), 'utf8');
  const rv = fs.readFileSync(path.join(ROOT, 'app/flight/scan-review.tsx'), 'utf8');
  const ui = fs.readFileSync(path.join(ROOT, 'components/scan/LogbookCrossRef.tsx'), 'utf8');
  const gate = fs.readFileSync(path.join(ROOT, 'utils/tokenGate.ts'), 'utf8');
  const PX = path.join(ROOT, '..', 'proxy', 'src');
  const qw = fs.readFileSync(path.join(PX, 'quotaWeight.ts'), 'utf8');
  const sp = fs.readFileSync(path.join(PX, 'scanPass.ts'), 'utf8');
  const cap = Number((svc.match(/MAX_TOKENS_CAP = (\d+)/) || [])[1]);
  const pcap = Number((qw.match(/CELL_CHECK_MAX_TOKENS = (\d+)/) || [])[1]);
  ok('samma verktygsnamn i appen och proxyn', svc.includes("CELL_CHECK_TOOL = 'locate_cells'") && qw.includes("CELL_CHECK_TOOL = 'locate_cells'"));
  ok('appens tak ryms i proxyns', cap > 0 && pcap > 0 && cap <= pcap, `${cap} / ${pcap}`);
  ok('passet täcker kontrollen men räknar den inte som en läsning', sp.includes('if (!isScanCall(body) && !isCellCheckCall(body)) return false;') && /noteScanRead[\s\S]*?if \(!isScanCall\(body\)\) return;/.test(sp));
  ok('35 coins per uppslag i appen och proxyn', /SCAN_COINS_PER_SPREAD = 35;/.test(gate) && /SCAN_COINS_PER_SPREAD = 35;/.test(sp));
  ok('kontrollen körs per läst uppslag, Vision först och Claude för resten', rv.includes('runCellCheck(idx)') && rv.includes('visionCheck(grid, words, t, pageRows)') && rv.includes('await locateCells('));
  ok('fel hos Claude: ringarna ritas som förut (inget hittas på)', rv.includes('if (ai[k]) n[k] = ai[k]; else delete n[k];'));
  ok('rutan använder kontrollens cell och visar raden när cellen inte hittas', ui.includes("override={selAdj ? toRect(selAdj) : selCheck?.rect ?? null} rowOnly={!selAdj && selCheck?.status === 'missing'}"));
  ok('rutan visar raden där cellen hittades och CHECKED på fotobiten', ui.includes('row: rowShown,') && ui.includes("badge === 'checked' ? 'CHECKED'"));
  ok('frågetexten utan Claudes egen rad/kolumn', ui.includes('cleanReason(selIssue.reason)'));
  ok('bakgrundsanrop utan samtyckesruta', svc.includes('consentPrompt: false'));

  console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
  process.exit(fails ? 1 : 0);
})();
