// Test av ringen på bokens tryckta linjer (2026-12-01, services/scanLines.ts, Dev scan-rapport 4): avkodningen,
// linjeprofilen och kanterna på syntetiska remsor (handstil, ditto-tecken, en delningslinje inne i cellen, svaga
// och suddiga linjer, inga linjer), hela vägen från ett syntetiskt uppslag med rapportens kolumner till ringens
// nya läge, och att appen använder ringen. Riktiga foton finns inte här — de kommer med "Send photos" i Dev scan.
// Kör: node scripts/test-scan-lines.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const UPNG = require(path.join(ROOT, 'node_modules/@pdf-lib/upng')).default;

// Det syntetiska fotot som ImageManipulator "beskär" i testet.
let PHOTO = null;
const manip = {
  SaveFormat: { PNG: 'png', JPEG: 'jpeg' },
  manipulateAsync: async (_uri, actions) => {
    const crop = actions.find((a) => a.crop)?.crop;
    const resize = actions.find((a) => a.resize)?.resize;
    let w = crop.width, h = crop.height;
    let get = (x, y) => PHOTO.px[(crop.originY + y) * PHOTO.w + crop.originX + x];
    if (resize) {
      const s = resize.width / w, W0 = w, g0 = get;
      w = resize.width; h = Math.round(h * s);
      get = (x, y) => g0(Math.min(W0 - 1, Math.floor(x / s)), Math.min(crop.height - 1, Math.floor(y / s)));
    }
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = get(x, y), i = (y * w + x) * 4;
      rgba[i] = v; rgba[i + 1] = v; rgba[i + 2] = v; rgba[i + 3] = 255;
    }
    return { width: w, height: h, base64: Buffer.from(UPNG.encode([rgba.buffer], w, h, 0)).toString('base64') };
  },
};

const loaded = new Map();
const PURE = new Set(['services/scanLines.ts', 'services/scanGeometry.ts', 'services/devScanReport.ts']);
const load = (file) => {
  const abs = path.join(ROOT, file);
  if (loaded.has(abs)) return loaded.get(abs);
  const js = ts.transpileModule(fs.readFileSync(abs, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  loaded.set(abs, M.exports);
  const req = (m) => {
    if (m === 'expo-image-manipulator') return manip;
    if (m === '@pdf-lib/upng') return { __esModule: true, default: UPNG };   // som paketet laddas i appen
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
const near = (a, b, tol) => a != null && Math.abs(a - b) <= tol;

const S = load('services/scanLines.ts');
const G = load('services/scanGeometry.ts');

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

console.log('1. Avkodningen');
{
  const bytes = Uint8Array.from({ length: 301 }, () => Math.floor(rnd() * 256));
  for (const n of [301, 300, 299]) {
    const b64 = Buffer.from(bytes.subarray(0, n)).toString('base64');
    ok(`base64 → bytes (${n} bytes${b64.endsWith('=') ? ', med =' : ''})`, Buffer.from(S.b64ToBytes(b64)).equals(Buffer.from(bytes.subarray(0, n))));
  }
  const url = Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  ok('url-säker base64', Buffer.from(S.b64ToBytes(url)).equals(Buffer.from(bytes)));
  const rgba = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0]);
  const png = Buffer.from(UPNG.encode([rgba.buffer], 2, 2, 0)).toString('base64');
  const g = S.pngToGray(png, UPNG);
  ok('PNG → gråskala (vitt, svart, rött, genomskinligt = papper)', g && g.w === 2 && g.h === 2 && g.px[0] === 255 && g.px[1] === 0 && Math.abs(g.px[2] - 76) <= 1 && g.px[3] === 255, g && JSON.stringify([...g.px]));
  ok('trasig bild → null', S.pngToGray('aGVq', UPNG) === null);
}

// En remsa på 240 × 100 punkter med tre tabellrader (som remsan runt en cell): papper med brus, cellens linjer,
// radlinjer, och valfritt handstil, ditto-tecken eller fler linjer.
function strip({ w = 240, h = 100, lines = [60, 160], dark = 150, bg = 225, noise = 6, strokes = 0, ditto = null, blur = 1, extra = [] } = {}) {
  const px = new Float32Array(w * h).fill(bg);
  for (let i = 0; i < px.length; i++) px[i] += (rnd() - 0.5) * 2 * noise;
  const vline = (x, v) => { for (let y = 0; y < h; y++) for (let d = 0; d < 2; d++) { const xx = Math.round(x) + d; if (xx >= 0 && xx < w) px[y * w + xx] = v + (rnd() - 0.5) * 8; } };
  for (const x of lines) vline(x, dark);
  for (const [x, v] of extra) vline(x, v);
  for (const yb of [0, 33, 66, 99]) for (let x = 0; x < w; x++) for (let d = 0; d < 2; d++) if (yb + d < h) px[(yb + d) * w + x] = dark;
  for (let s = 0; s < strokes; s++) {
    const row = Math.floor(rnd() * 3), x = Math.floor(lines[0] + 5 + rnd() * (lines[1] - lines[0] - 10)), y0 = row * 33 + 8;
    for (let y = y0; y < y0 + 16; y++) for (let d = 0; d < 3; d++) px[y * w + x + d] = 60;
  }
  if (ditto != null) for (let row = 0; row < 3; row++) for (let y = row * 33 + 10; y < row * 33 + 24; y++) for (const dx of [0, 6]) for (let d = 0; d < 2; d++) px[y * w + ditto + dx + d] = 70;
  let g = px;
  for (let b = 0; b < blur; b++) {
    const o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let d = -1; d <= 1; d++) { const xx = x + d; if (xx >= 0 && xx < w) { s += g[y * w + xx]; n++; } } o[y * w + x] = s / n; }
    g = o;
  }
  return { w, h, px: Uint8Array.from(g, (v) => Math.max(0, Math.min(255, Math.round(v)))) };
}
const BANDS = [[2, 32], [35, 65], [68, 98]];
const fit = (img, L, R) => S.fitEdges(S.lineProfile(img, BANDS, 6), L, R);
const isCell = (f, a, b) => f && f.how === 'pair' && near(f.left, a, 1) && near(f.right, b, 1);

console.log('2. Cellens kanter i en remsa (linjerna på 60–61 och 160–161: mitten 60.5 och 160.5)');
ok('Claudes kolumn 10 punkter för långt åt höger', isCell(fit(strip(), 70, 170), 60.5, 160.5), JSON.stringify(fit(strip(), 70, 170)));
ok('Claudes kolumn 25 punkter för långt åt vänster', isCell(fit(strip(), 35, 135), 60.5, 160.5));
ok('med 30 handskrivna streck i cellerna', isCell(fit(strip({ strokes: 30 }), 70, 170), 60.5, 160.5));
ok('med ditto-tecken (-11-) på samma ställe i alla tre raderna', isCell(fit(strip({ ditto: 105 }), 70, 170), 60.5, 160.5));
ok('med en delningslinje inne i cellen (timmar | minuter)', isCell(fit(strip({ extra: [[115, 150]] }), 70, 170), 60.5, 160.5));
ok('svaga linjer (ljusgrå)', isCell(fit(strip({ dark: 205 }), 70, 170), 60.5, 160.5));
ok('suddigt foto', isCell(fit(strip({ dark: 195, blur: 2 }), 70, 170), 60.5, 160.5));
ok('brusigt foto', isCell(fit(strip({ noise: 15 }), 70, 170), 60.5, 160.5));
ok('en smal grannkolumn till höger tas inte', isCell(fit(strip({ lines: [60, 140, 160] }), 50, 150), 60.5, 140.5));
ok('inga linjer (skugga, för suddigt) → ringen står kvar', fit(strip({ lines: [] }), 70, 170) === null);
{
  const f = fit(strip({ lines: [60] }), 70, 170);
  ok('bara vänsterlinjen syns → ringen flyttas efter den, bredden behålls', f && f.how === 'left' && near(f.left, 60.5, 1) && near(f.right, 160.5, 1), JSON.stringify(f));
}
ok('två lika bra svar på olika ställen → ringen står kvar', fit(strip({ lines: [60, 100, 160, 200] }), 80, 180) === null);
ok('linjer med fel avstånd (inte cellens bredd) → ringen står kvar', fit(strip({ lines: [60, 200] }), 70, 170) === null);

console.log('3. Tabellraderna i remsan');
ok('rad 1 → 1–3, rad 5 → 4–6, sista raden → 10–12', JSON.stringify(S.bandRows(1, 12)) === '[1,2,3]' && JSON.stringify(S.bandRows(5, 12)) === '[4,5,6]' && JSON.stringify(S.bandRows(12, 12)) === '[10,11,12]');
ok('en sida med två rader', JSON.stringify(S.bandRows(2, 2)) === '[1,2]');

console.log('4. Hela vägen: rapportens uppslag (2000 × 709), Claudes kolumner och linjerna där du flyttade ringarna');
(async () => {
  const W = 2000, H = 709;
  const grid = { tableTop: 0.235, tableBottom: 0.779, rowsPerPage: 12, spine: 0.5, columns: [
    { field: 'date', label: 'date', left: 0.055, right: 0.115 },
    { field: 'aircraft_type', label: 'aircraft_type', left: 0.115, right: 0.16 },
    { field: 'registration', label: 'registration', left: 0.16, right: 0.21 },
    { field: 'dep_place', label: 'dep_place', left: 0.21, right: 0.26 },
    { field: 'dep_utc', label: 'dep_utc', left: 0.26, right: 0.295 },
    { field: 'arr_place', label: 'arr_place', left: 0.295, right: 0.34 },
  ] };
  // Linjerna i boken: där ringarna skulle ha suttit enligt rapporten (Date 0.051, Registration 0.152, Dep time 0.25).
  const truth = [0.051, 0.111, 0.152, 0.202, 0.25, 0.285, 0.332];
  const px = new Uint8Array(W * H);
  for (let i = 0; i < px.length; i++) px[i] = 218 + Math.round((rnd() - 0.5) * 10);
  for (const fx of truth) { const x0 = Math.round(fx * W); for (let y = Math.round(0.2 * H); y < Math.round(0.8 * H); y++) for (let d = -1; d <= 1; d++) px[y * W + x0 + d] = 130; }
  const rh = (grid.tableBottom - grid.tableTop) / 12;
  for (let r = 0; r <= 12; r++) { const y0 = Math.round((grid.tableTop + r * rh) * H); for (let x = 0; x < W; x++) for (let d = 0; d < 2; d++) px[(y0 + d) * W + x] = 140; }
  for (let s = 0; s < 400; s++) {   // handstil
    const x = Math.round((0.06 + rnd() * 0.27) * W), y = Math.round((grid.tableTop + rnd() * 12 * rh) * H);
    for (let yy = y; yy < y + 12 && yy < H; yy++) for (let d = 0; d < 2; d++) px[yy * W + x + d] = 50;
  }
  PHOTO = { w: W, h: H, px };
  const photo = { uri: 'file:///synthetic.png', width: W, height: H };
  const cases = [['date', 1, 0.051, 0.06], ['registration', 10, 0.152, 0.05], ['dep_utc', 10, 0.25, 0.035], ['registration', 5, 0.152, 0.05]];
  for (const [field, row, x, w] of cases) {
    const col = grid.columns.find((c) => c.field === field);
    const r = await S.snapToLines(photo, grid, G.cellRectIn(grid, row, col), row);
    ok(`${field} rad ${row}: ringen på linjerna (x ${x}, bredd ${w})`, near(r.rect.x, x, 0.0015) && near(r.rect.w, w, 0.002) && r.info.how === 'pair',
      `${r.info.how} x ${r.rect.x.toFixed(4)} w ${r.rect.w.toFixed(4)}`);
  }
  {
    const col = grid.columns.find((c) => c.field === 'registration');
    const base = G.cellRectIn(grid, 10, col);
    const r = await S.snapToLines(photo, grid, base, 10);
    ok('flytten i cellbredder står i svaret (Registration: −0.16 cell som i rapporten)', near(r.info.dx, -0.16, 0.03) && near(r.info.dw, 1, 0.05), JSON.stringify(r.info));
    ok('ringens höjd och rad ändras inte', r.rect.y === base.y && r.rect.h === base.h);
  }
  PHOTO = { w: W, h: H, px: new Uint8Array(W * H).fill(220) };
  {
    const col = grid.columns.find((c) => c.field === 'date');
    const base = G.cellRectIn(grid, 3, col);
    const r = await S.snapToLines(photo, grid, base, 3);
    ok('tomt foto → ringen står kvar (how none)', r.info.how === 'none' && r.rect === base);
  }

  console.log('5. I appen');
  const rv = read('app/flight/scan-review.tsx');
  ok('ringkontrollen lägger ringarna på linjerna (Visions först, Claudes efter svaret)', rv.includes("import { snapToLines } from '../../services/scanLines';")
    && rv.includes('const snappedFirst = await snapAll(out, targets);') && rv.includes('Object.assign(ai, await snapAll(ai, rest));'));
  ok('en cell som inte hittades (streckad) centreras också', rv.includes("c.status === 'missing' && col ? cellRectIn(grid, t.rowIndex, col) : null"));
  ok('en gång per cell (sparas med kontrollen)', rv.includes("if (!c || c.status === 'pending' || c.snap) continue;"));
  const cr = read('components/scan/LogbookCrossRef.tsx');
  ok('cellrutan visar ringen på linjerna', cr.includes('return selCheck?.snapped ?? selCheck?.rect ??') && cr.includes('override={selAdj ? toRect(selAdj) : selCheck?.snapped ?? selCheck?.rect ?? null}'));
  ok('Adjust ring och Right/Wrong utgår från ringen som visas', cr.includes('const r = ringRectNow();') && cr.includes('blades={ringRectNow()!}'));
  const svc = read('services/scanCellCheck.ts');
  ok('kontrollen bär ringen på linjerna', svc.includes('snapped?: Rect | null;') && svc.includes('snap?: SnapInfo;'));
  const D = load('services/devScanReport.ts');
  const rep = D.buildDevScanReport({ meta: {}, answers: {}, pages: [], rows: [], issues: [], verdicts: {}, columnChecks: [], rawReads: {}, calls: [],
    cellChecks: { 'a|date': { status: 'found', by: 'claude', row: 1, rect: { x: 0.055, y: 0.239, w: 0.06, h: 0.045 }, snapped: { x: 0.051, y: 0.239, w: 0.06, h: 0.045 }, snap: { how: 'pair', dx: -0.067, dw: 1 } },
      'a|reg': { status: 'ok', by: 'vision', row: 1, rect: { x: 0.16, y: 0.239, w: 0.05, h: 0.045 }, snapped: null, snap: { how: 'none', dx: 0, dw: 1 } } } });
  ok('rapporten visar flytten', rep.includes('lines: pair · moved x -0.07 cell · width 1.00 · shown [0.051,0.239,0.06,0.045]'), rep.split('\n').find((l) => l.startsWith('a|date')));
  ok('rapporten visar när linjerna inte syntes', rep.includes('lines: not found (ring kept)') && rep.includes('on the printed lines 1 of 2'));

  console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
