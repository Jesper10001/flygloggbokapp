// Test av den stående cellrutan i skanningen och kamerans större ram (2026-12-01, skiss BBTMbNtJ8fLkcwe8PBnRJn):
// den digitala utritningen i läsbar storlek som man sveper i sidled (fast rubrikrad, raden markerad över hela
// uppslaget, sidknapparna och "Back to the cell"), kortet med fotobiten under och fältet ovanför tangentbordet;
// visningen utan rättning ligger kvar liggande. Kameran: ramen nästan kant till kant, inga paneler.
// Kör: node scripts/test-portrait-crossref.cjs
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
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };

const SS = load('services/logbook/scanSpread.ts');
const RS = load('services/logbook/renderSpread.ts');
const L = [['date', 'Date'], ['aircraft_type', 'Type'], ['registration', 'Reg'], ['dep_place', 'Place'], ['dep_utc', 'UTC'], ['arr_place', 'Place'], ['arr_utc', 'UTC'], ['total_time', 'Total time']];
const R = [['night', 'Night'], ['pic', 'PIC'], ['dual', 'Dual'], ['landings_day', 'Day'], ['landings_night', 'Night'], ['remarks', 'Remarks']];
const cols = [];
L.forEach(([field, label], i) => cols.push({ field, label, left: 0.02 + i * 0.058, right: 0.02 + (i + 1) * 0.058 }));
R.forEach(([field, label], i) => cols.push({ field, label, left: 0.51 + i * 0.075, right: 0.51 + (i + 1) * 0.075 }));
const grid = { tableTop: 0.2, tableBottom: 0.9, rowsPerPage: 12, columns: cols, source: 'scanner', spine: 0.5 };
const row = (k, i, d) => ({ key: k, page: 0, rowIndex: i, data: { date: '2025-01-27', aircraft_type: 'A109', registration: 'KIL026', dep_place: 'ESND', dep_utc: '00:22', arr_place: 'ESND', arr_utc: '01:02', total_time: '1.7', dual: '1.7', ...d }, original: {} });
const book = SS.scanSpreadAsLogbook([row('r9', 9, {})], grid, { left: 58, right: 59 }, 12, true);
const opts = { template: book.template, spread: book.spread, rowsPerSpread: book.spread.rowsPerSpread, pilotName: '', timeFormat: 'decimal', interactive: false, onlyThisPageTotal: true, tapCells: true };

console.log('1. Utritningen i stående läge (scroll)');
const fit = RS.renderSpreadHTML({ ...opts, centerVertical: true });
const scr = RS.renderSpreadHTML({ ...opts, scroll: true, margin: 14 });
ok('liggande som förut: uppslaget passas in i bredden, ingen svepkod', /width=\d+, user-scalable=yes/.test(fit) && !fit.includes('window.__scrollMode = true') && fit.includes('min-height: 100vh'));
ok('stående: läsbar storlek (skala 1), man sveper i sidled', scr.includes('width=device-width, initial-scale=1, maximum-scale=2.5, user-scalable=yes') && /body \{ width: \d+px; \} \.page \{ margin: 14px; \}/.test(scr) && !scr.includes('min-height: 100vh'));
ok('rubrikraden ligger fast överst (varje rubrikrad får sin topp)', scr.includes('table.lb thead th { position: sticky; z-index: 3; }') && scr.includes("cells[j].style.top = top + 'px';"));
ok('tomma gruppceller i rubriken täcker raderna under', scr.includes('table.lb thead th.grp--empty { background: #FCF8EE; }'));
ok('raden med den valda cellen markeras över hela uppslaget', scr.includes('tr.m-row:not(.struck) td') && scr.includes("t.parentElement.classList.add('m-row')") && scr.includes("document.querySelectorAll('tr.m-row')"));
ok('den valda cellen rullas fram mitt i vyn', scr.includes("window.__scrollMode ? { block: 'center', inline: 'center' } : { block: 'nearest', inline: 'nearest' }"));
ok('vyn säger vilken sida som syns och om cellen syns', scr.includes("W.postMessage(JSON.stringify({ type: 'view', side: side, selVisible: vis }))") && scr.includes('window.__goSide = function') && scr.includes('window.__showSel = function'));

console.log('2. SpreadWebView');
const wv = read('components/logbook/SpreadWebView.tsx');
ok('scroll går till utritningen och sidledsrullningen syns', wv.includes('tapCells: !!onCell, scroll })') && wv.includes('showsHorizontalScrollIndicator={scroll}') && wv.includes('directionalLockEnabled={scroll}'));
ok('sidknapparna och Back to the cell styr vyn', wv.includes('window.__goSide && window.__goSide(') && wv.includes("window.__showSel && window.__showSel(); true;") && wv.includes("m?.type === 'view' && onView"));

console.log('3. Cellrutan');
const ui = read('components/scan/LogbookCrossRef.tsx');
ok('stående när man rättar, visningen utan rättning ligger kvar liggande', ui.includes('const portrait = !!p.editing;') && ui.includes('if (portrait) { ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)') && ui.includes('ScreenOrientation.OrientationLock.LANDSCAPE'));
ok('första cellen väljs även stående', ui.includes('(!portrait && !(width > height))'));
ok('boken sveps inuti (listan med uppslag bläddras med pilarna)', ui.includes('scrollEnabled={!portrait}') && ui.includes('scroll={portrait} margin={portrait ? 14 : undefined}'));
ok('förloppet överst: CHECK n OF N', ui.includes('`CHECK ${Math.min(total, done + 1)} OF ${total}`') && ui.includes("'ALL CHECKED'"));
ok('sidknapparna 58 | 59 och Back to the cell', ui.includes('setGoSideReq({ side: sd, n: Date.now() })') && ui.includes('view.selVisible === false') && ui.includes('>Back to the cell<'));
ok('kortet under boken: platsen, fotobiten, frågan, Discard', ui.includes('{whereEl}\n            {snippetEl}\n            {infoEl(tight ? 2 : 3)}') && ui.includes('{kb === 0 && discardEl && <View style={s.pActions}>{discardEl}</View>}'));
ok('fotobiten i kortets bredd med YOUR PAGE', ui.includes("w={portrait ? snipW : undefined} h={portrait ? snipH : undefined} label={portrait ? 'YOUR PAGE' : undefined}") && ui.includes('const left = Math.min(0, Math.max(w - W * scale, w / 2 - cx));'));
ok('fältet öppnas med ett tryck; skrev man i förra cellen öppnas det i nästa', ui.includes('autoFocus={wantKb.current} onFocus={() => { wantKb.current = true; }}') && ui.includes('>Tap to edit<'));
ok('förslagen och Looks right fungerar utan tangentbord', ui.includes("{typing && hits.length ? 'AIRPORTS' : 'TRY'}") && ui.includes("{unchanged ? (selOpen ? 'Looks right' : 'Done') : 'Save'}"));
ok('tangentbordet kan fällas ned', ui.includes('wantKb.current = false; Keyboard.dismiss();') && ui.includes('accessibilityLabel="Hide the keyboard"'));
ok('boken får plats ovanför kortet och fältet (fältet ligger ovanpå)', ui.includes('(sel?.field && selRow && !selSkip && !adjusting ? dockH : insets.bottom) + kb + 8'));
ok('cellen rullas fram igen när tangentbordet kommer eller går', ui.includes('setShowSelTick((n) => n + 1), 320)'));
ok('liggande som förut: rutan överst och listen vid tangentbordet', ui.includes('{!portrait && sel && selRow && (') && ui.includes('autoFocus\n'));

console.log('4. Kameran');
const cam = read('app/import/scan-camera.tsx');
ok('ramen nästan kant till kant, plats överst och nederst för knapparna', cam.includes('const guideInsets: [number, number, number, number] = [TOP_BAR, padR + 6, bottomBar, padL + 6];') && cam.includes('const bottomBar = padB + 44 + 8;'));
ok('inga paneler: mörka toner mot sidorna', !cam.includes('PANEL_BG') && !cam.includes('s.leftPanel') && (cam.match(/<LinearGradient pointerEvents="none"/g) || []).length === 2);
ok('stäng och lampa ovanför ramen, tagna uppslag och Done under', cam.includes('style={[s.glass, { left: padL, top: 6 }]}') && cam.includes('{ right: padR, top: 6 }') && cam.includes('<View style={[s.bottomRow, { bottom: padB, right: padR }]}>'));
ok('avtryckaren mitt på höger sida av ramen', cam.includes('<View style={[s.shutterCol, { right: padR, top: TOP_BAR, bottom: bottomBar }]} pointerEvents="box-none">'));
ok('kontrollerna som brickor som blir gröna', cam.includes('<View style={[s.checkPill, on && s.checkPillOn]}>'));

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
