// Test (2026-12-01) av: datumformatet (loggboksguiden frågar hur piloten skriver datum, boken visar dem så, och
// skanningen läser bokens tryckta format och inställningen), cellrutan i design A (platsraden PAGE/ROW/COLUMN,
// fältet i listen vid tangentbordet, "Was …") och "Adjust ring" i Dev scan (dra/ändra storlek, rapportens skillnad).
// Kör: node scripts/test-cellbox-dates.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const loaded = new Map();
const PURE = new Set(['constants/logbookTemplates.ts', 'services/logbook/renderSpread.ts', 'utils/airportCodes.ts', 'services/devScanReport.ts', 'components/scan/RingAdjuster.tsx']);
const load = (file) => {
  const abs = path.join(ROOT, file);
  if (loaded.has(abs)) return loaded.get(abs);
  const js = ts.transpileModule(fs.readFileSync(abs, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  const M = { exports: {} };
  loaded.set(abs, M.exports);
  const req = (m) => {
    if (m === 'react-native') return { StyleSheet: { create: (x) => x }, PanResponder: { create: () => ({ panHandlers: {} }) } };
    if (!m.startsWith('.')) return {};
    if (m.endsWith('constants/colors')) return { Colors: new Proxy({}, { get: () => '#000000' }) };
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
const near = (a, b) => Math.abs(a - b) < 1e-9;

const T = load('constants/logbookTemplates.ts');
const RS = load('services/logbook/renderSpread.ts');
const RA = load('components/scan/RingAdjuster.tsx');
const DR = load('services/devScanReport.ts');

console.log('1. Bokens datumformat');
ok('formaten finns (dd/mm/yy först)', T.DATE_FORMATS[0].id === 'dmy2' && T.DATE_FORMATS[0].label === 'dd/mm/yy' && T.DATE_FORMATS.some((d) => d.id === 'iso'));
ok('läses ur custom_cols som text och objekt', T.bookDateFormat('{"@date":"dmy2"}') === 'dmy2' && T.bookDateFormat({ '@date': 'mdy' }) === 'mdy');
ok('okänt eller saknat format → null', T.bookDateFormat('{"@date":"xyz"}') === null && T.bookDateFormat('{}') === null && T.bookDateFormat('trasig') === null);
const tpl = T.getTemplate('easa-pilot-logbook');
const dated = T.withCustomCols(tpl, { '@date': 'dmy2' });
const dcol = [...dated.left_columns, ...dated.right_columns].find((c) => c.format === 'date');
ok('bokens datumkolumn får formatet', dcol && dcol.date_format === 'dmy2', JSON.stringify(dcol));
ok('andra kolumner rörs inte', [...dated.left_columns, ...dated.right_columns].filter((c) => c.format !== 'date').every((c) => !c.date_format || c.date_format === undefined));
ok('utan inställning: som förut', T.withCustomCols(tpl, {}) === tpl);
const html = RS.renderSpreadHTML({ template: dated, spread: { spread_number: 1, page_left: 70, page_right: 71, flights: [{ date: '2024-11-12', aircraft_type: 'A109', tt_total: 1.4 }], rowsPerSpread: 12, total_this_page: {}, brought_forward: {}, total_to_date: {} }, rowsPerSpread: 12, pilotName: '', timeFormat: 'decimal' });
ok('boken visar 12/11/24 för 2024-11-12', html.includes('12/11/24') && !html.includes('2024-11-12'));
for (const f of ['app/logbook/index.tsx', 'app/logbook/fill.tsx', 'components/logbook-page/BookView.tsx', 'services/logbook/exportPages.ts']) {
  ok(`${f} använder den gemensamma withCustomCols`, read(f).includes('return withCustomCols(template, customCols);'));
}

console.log('2. Loggboksguiden frågar');
const flow = read('components/logbook/BookSetupFlow.tsx');
ok('steget Dates finns', flow.includes("type Step = 'same' | 'layout' | 'dates' |") && flow.includes("How do you write dates in your logbook?"));
ok('första boken: efter mallen', flow.includes("? [...(pickLayout ? ['layout' as Step] : []), 'dates', 'latest',"));
ok('en bok till: när den inte är som den förra', flow.includes("...(pickLayout && same === true ? [] : ['dates' as Step])"));
ok('måste väljas innan man går vidare', flow.includes("if (step === 'dates' && !dateFmt) cta = { ...cta, label: 'Choose one', disabled: true };"));
ok('sparas med boken (ny, flera böcker, ändra)', flow.includes('customCols: dateCols,') && flow.includes('custom_cols: JSON.stringify(customCols),') && flow.includes('dateFmt ? { ...rest, [BOOK_DATE_KEY]: dateFmt } : rest'));
ok('syns i sammanfattningen och översikten med Change', flow.includes("label: 'Dates',") && flow.includes("to: 'dates' as Step"));
ok('följer med när man lämnar flödet', flow.includes('totalsMode, paper, overrides, dateFmt,'));

console.log('3. Skanningen läser datumen efter formatet');
const ocr = read('services/ocr.ts');
const rv = read('app/flight/scan-review.tsx');
ok('prompten: läs det tryckta formatet och tolka datumen efter det', ocr.includes('DATUM (VIKTIGT):') && ocr.includes('dd/mm/yy → "12/11/24" = 2024-11-12') && ocr.includes('Piloten följer inte alltid det tryckta formatet'));
ok('svaret har date_format', ocr.includes("date_format: { type: 'string' },") && ocr.includes("dateFormat: typeof parsed.date_format === 'string'"));
ok('pilotens inställning skickas med som ledtråd', ocr.includes('PILOTENS DATUMFORMAT:') && rv.includes('dateFormat: fresh ? undefined : bookDateRef.current'));
ok('inställningen läses ur den aktiva digitala loggboken (inte i Dev scan)', rv.includes('dateFormatLabel(bookDateFormat(b.custom_cols))') && rv.includes('if (fresh) return;'));

console.log('4. Cellrutan, design A');
const ui = read('components/scan/LogbookCrossRef.tsx');
ok('platsraden: PAGE, ROW, COLUMN', ui.includes('<WhereItem label="PAGE"') && ui.includes('<WhereItem label="ROW"') && ui.includes('<WhereItem label="COLUMN"'));
ok('sidan räknas från kolumnens sida i uppslaget', ui.includes("const left = selBook.template.left_columns.some((c) => c.id === sel.colId);") && ui.includes("side: left ? 'left' : 'right'"));
ok('fältet ligger i listen på tangentbordet, 20 pt', ui.includes('style={[s.dock, { bottom: kb,') && /dockInput: \{[^}]*fontSize: 20/.test(ui));
ok('det som stod innan visas när man ändrar', ui.includes("{!unchanged && <Text style={s.was} numberOfLines={1}>Was "));
ok('förslagen i samma list, Save/Looks right längst till höger', ui.includes("{typing && hits.length ? 'AIRPORTS' : 'SUGGESTIONS'}") && ui.includes("{unchanged ? (selOpen ? 'Looks right' : 'Done') : 'Save'}"));
ok('CHECKED på fotobiten', ui.includes("badge={selAdj ? 'adjusted' : checked ? 'checked' : selCheck?.status === 'pending' ? 'pending' : null}"));
ok('den gamla listen med bara förslag är borta', !ui.includes('s.kbBar,'));

console.log('4b. Kortet ryms ovanför listen (2026-12-01: ringraden doldes, platsen kortades)');
ok('platsen och knapparna på en egen rad över hela kortet, fotobiten och frågan under (liggande; delarna delas med stående sedan 2026-12-01)', ui.includes('<View style={s.editTop}>\n            {whereEl}') && ui.includes('<View style={s.editBody}>\n            {snippetEl}') && ui.includes('<View style={[s.whereBox, portrait && s.whereBoxP]}'));
ok('sidan och raden kortas aldrig, kolumnen får krympa sist', ui.includes('grow ? { flexShrink: 1 } : { flexShrink: 0 }') && ui.includes('<WhereItem label="COLUMN" value={selWhere.col} grow />'));
ok('frågans rader räknas ut efter platsen ovanför listen', ui.includes('{infoEl(reasonLines)}') && ui.includes('numberOfLines={lines}') && ui.includes('Math.floor((roomAbove - 53 - (ed?.onRingVerdict ? 25 : 0)) / 16)'));
ok('listens höjd mäts', ui.includes('if (h > 0 && h !== dockH) setDockH(h);'));
ok('förslagen gör inte listen högre', /kbChips: \{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 \}/.test(ui));
const fit = (screenH, kbH, dockH, dev) => {
  const room = screenH - kbH - dockH;
  const lines = Math.max(1, Math.min(dev ? 2 : 3, Math.floor((room - 53 - (dev ? 25 : 0)) / 16)));
  const body = Math.max(56, lines * 16 + (dev ? 3 + 22 : 0));
  return 6 + 2 + 12 + 26 + 5 + body <= room;
};
ok('iPhone i liggande (393 pt, tangentbord 223): kortet slutar ovanför listen, även i Dev scan', fit(393, 223, 57, true) && fit(393, 223, 57, false));
ok('iPhone SE i liggande (375 pt, tangentbord 209): också', fit(375, 209, 57, true) && fit(375, 209, 57, false));

console.log('5. Adjust ring (Dev scan)');
const body = RA.dragRect({ x: 0.2, y: 0.3, w: 0.05, h: 0.02 }, 'body', 0.01, -0.005);
ok('dra hela ringen flyttar den', near(body.x, 0.21) && near(body.y, 0.295) && near(body.w, 0.05) && near(body.h, 0.02));
const edge = RA.dragRect({ x: 0.97, y: 0.3, w: 0.02, h: 0.02 }, 'body', 0.1, 0);
ok('ringen stannar på fotot', near(edge.x, 0.98));
const br = RA.dragRect({ x: 0.2, y: 0.3, w: 0.05, h: 0.02 }, 'br', 0.01, 0.01);
ok('nedre högra hörnet gör ringen större', near(br.x, 0.2) && near(br.w, 0.06) && near(br.h, 0.03));
const tl = RA.dragRect({ x: 0.2, y: 0.3, w: 0.05, h: 0.02 }, 'tl', 0.2, 0.2);
ok('ett hörn kan inte vända ringen', tl.w > 0 && tl.h > 0 && near(tl.x + tl.w, 0.25));
const crop = RA.cropAround({ x: 0.4, y: 0.5, w: 0.05, h: 0.02 }, 4000, 3000, 760, 260);
ok('utsnittet innehåller ringen och fyller ytan', crop.x <= 0.4 && crop.x + crop.w >= 0.45 && crop.y <= 0.5 && crop.y + crop.h >= 0.52 && Math.abs(crop.w * 4000 * crop.scale - 760) < 1);
ok('knappen finns i raden om ringen', ui.includes("{selAdj ? 'Adjusted' : 'Adjust ring'}") && ui.includes('<RingAdjuster photo='));
ok('Save ring sparar Blades ring och din', ui.includes('blades: fromRect(b), fixed: fromRect(r)') && rv.includes('setAdjusted(`${v.rowKey}|${v.field}`'));
ok('rapporten: skillnaden i andelar av cellen', DR.ringDelta([0.20, 0.30, 0.05, 0.02], [0.18, 0.30, 0.05, 0.02]) === 'center off x +0.40 cell, y +0.00 cell · size w 1.00 h 1.00');
const rep = DR.buildDevScanReport({ meta: {}, answers: {}, pages: [], rows: [], issues: [], cellChecks: {}, verdicts: {}, calls: [], columnChecks: [], rawReads: {},
  adjusted: { k: { page: 0, rowKey: 'k', field: 'registration', rowIndex: 1, check: 'found', blades: [0.2, 0.3, 0.05, 0.02], fixed: [0.18, 0.3, 0.05, 0.02] } } });
ok('rapporten har avsnittet RING ADJUSTMENTS', rep.includes('## RING ADJUSTMENTS') && rep.includes('s1 r1 registration: check found · blades [0.2,0.3,0.05,0.02] · should be [0.18,0.3,0.05,0.02] · center off x +0.40 cell'));

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
