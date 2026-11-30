// Test av Global map → Air Bases → Specific → Types (2026-11-29): typlistan räknas bara ur baser som syns på kartan,
// sökförslagen följer samma urval, varje typ i det riktiga lagret (efter proxyns filter) har en bas i flygplatsdatan
// som inte är stängd, och att välja en typ flyttar kartan till närmaste bas.
// Kör: node scripts/test-map-types.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const loaded = new Map();
const PURE = new Set(['utils/milAirbases.ts', 'constants/continents.ts']);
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
const MB = load('utils/milAirbases.ts');

let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };

(async () => {
  console.log('1. Listan och sökningen följer baserna som syns');
  MB.setLayer({ v: 't', compiled: { ru: '', eu: '', world: '' }, fam: { EC225: 'EC225', 'Su-30SM': 'Su-30' }, desc: {},
    bases: {
      HELI: { n: 'Heli base', r: '', s: 'world', c: 'XX', ops: [{ o: 'XX', c: '', u: [], g: [['heli', ['EC225']]] }] },
      FTR1: { n: 'Fighter base', r: '', s: 'world', c: 'XX', ops: [{ o: 'XX', c: '', u: [], g: [['fighter', ['Su-30SM']]] }] },
      FTR2: { n: 'Fighter base 2', r: '', s: 'world', c: 'XX', ops: [{ o: 'XX', c: '', u: [], g: [['fighter', ['Su-30SM']]] }] },
    } });
  ok('hela lagret: två familjer', MB.typeFamilies().length === 2);
  const onlyFighters = MB.typeFamiliesIn(new Set(['FTR1', 'FTR2']));
  ok('bara fighterbaserna syns → bara Su-30, två baser', JSON.stringify(onlyFighters.map((f) => [f.name, f.bases])) === JSON.stringify([['Su-30', 2]]));
  ok('sökningen följer urvalet (EC225 finns inte bland fighterbaserna)', MB.suggestFamilies('ec', 8, new Set(['FTR1'])).length === 0 && MB.suggestFamilies('ec').length === 1);
  ok('en okänd nyckel räknas inte', MB.typeFamiliesIn(new Set(['NOPE'])).length === 0);

  console.log('2. Riktiga lagret (proxyns filter) mot flygplatsdatan');
  const { filterLayer } = await import(path.join(ROOT, '..', 'proxy', 'src', 'osint.mjs'));
  const layer = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'proxy', 'data', 'osint-airbases.json'), 'utf8'));
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'proxy', 'config', 'osint_exclusions.json'), 'utf8'));
  const bases = filterLayer(layer.bases, cfg);
  // Som proxyn: fam/desc bara för typer på baserna som skickas
  const fam = {};
  for (const b of Object.values(bases)) for (const op of b.ops) for (const [, tps] of op.g) for (const t of tps) if (layer.fam?.[t]) fam[t] = layer.fam[t];
  MB.setLayer({ v: layer.v, compiled: layer.compiled, bases, fam, desc: {} });
  const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icao-airports.dat'), 'utf8'));
  const S = new Map(seed.map((r) => [r[0], r]));
  const visible = new Set(Object.keys(bases).filter((k) => S.has(k) && S.get(k)[8] !== 'closed'));
  const all = MB.typeFamilies();
  const shown = MB.typeFamiliesIn(visible);
  const shownKeys = new Set(shown.map((f) => `${f.role}|${f.name}`));
  const hidden = all.filter((f) => !shownKeys.has(`${f.role}|${f.name}`));
  ok(`${Object.keys(bases).length} baser efter filtret, ${visible.size} syns (finns i flygplatsdatan och är inte stängda)`, visible.size > 600);
  ok(`alla ${shown.length} typer i listan har minst en synlig bas`, shown.every((f) => f.bases > 0));
  ok(`typer som bara fanns på dolda baser tas bort ur listan (${hidden.length}: ${hidden.map((f) => f.name).join(', ') || 'inga'})`, shown.length + hidden.length === all.length);
  const natoLike = new Set([...cfg.nato, ...cfg.nato_territories, ...cfg.extra_excluded_countries]);
  ok('ingen bas i ett Natoland, territorium eller uteslutet land', Object.values(bases).every((b) => !natoLike.has(b.c)));
  ok('inget Nato- eller Ukrainaförband utanför ockuperat område', Object.values(bases).every((b) => b.ops.every((op) => !cfg.nato.includes(op.o) && !cfg.nato_operator_labels.includes(op.o))));

  console.log('3. Kartan flyttas till närmaste bas');
  const modal = fs.readFileSync(path.join(ROOT, 'components', 'GlobalMapModal.tsx'), 'utf8');
  const map = fs.readFileSync(path.join(ROOT, 'components', 'GlobalAirportMap.tsx'), 'utf8');
  ok('listan och knappens antal räknas ur typePool', modal.includes('const fams = poolFamilies;') && modal.includes('new Set(poolFamilies.map((f) => f.name)).size'));
  ok('vald typ → regionkommando till närmaste bas (5°)', /kind: 'region', region: \{ latitude: best\[4\], longitude: best\[5\], latitudeDelta: 5, longitudeDelta: 5 \}/.test(modal));
  ok('kartan kör kommandot först när den är redo, och bara en gång', map.includes('onMapReady={() => { mapReady.current = true;') && map.includes('if (CAM_DONE.has(cmd.key)) return;') && map.includes("cmd.kind === 'region'"));

  console.log('4. Filterraden (2026-11-29): News bredvid Favorites, ⓘ under Properties, Reach borttagen');
  const iFav = modal.indexOf('onPress={toggleFavMode}'), iNews = modal.indexOf('accessibilityLabel="News"'), iClear = modal.indexOf('accessibilityLabel="Clear all filters"');
  ok('ordningen Favorites · News · Clear', iFav > 0 && iNews > iFav && iClear > iNews);
  ok('News har Favorites mått och samma bredd', /style=\{\[styles\.favBtn, \{ borderColor: 'rgba\(255,255,255,0\.3\)', justifyContent: 'center' \}, favBtnW \? \{ width: favBtnW \} : null\]\}/.test(modal));
  ok('ingen News-knapp vid kartknapparna', !/onNews=\{/.test(modal));
  ok('ⓘ på egen rad efter filterraden', modal.indexOf('accessibilityLabel="About the airport data"') > iClear);
  ok('Reach helt borttagen (användarbeslut)', !/[Rr]each/.test(modal) && !fs.existsSync(path.join(ROOT, 'components', 'ReachPanel.tsx')) && !fs.existsSync(path.join(ROOT, 'utils', 'reach.ts')) && !/reachShape|onReach/.test(map + fs.readFileSync(path.join(ROOT, 'components', 'MapControlStack.tsx'), 'utf8')));

  console.log('5. Kartstilsväljaren (design C, 2026-11-29)');
  const stack = fs.readFileSync(path.join(ROOT, 'components', 'MapControlStack.tsx'), 'utf8');
  ok('lagerknappen fäller ut väljaren (ingen direktväxling kvar)', stack.includes('onPress={() => onLayersOpen(!layersOpen)}') && !/onToggleLayer|LayerIcon\b/.test(stack + modal));
  ok('väljaren har Satellite och Dark map med kartbild och bock på den valda', /label: 'Satellite', Thumb: SatelliteThumb/.test(stack) && /label: 'Dark map', Thumb: DarkMapThumb/.test(stack) && stack.includes('{on ? <CheckIcon /> : null}'));
  ok('väljaren ligger i kapselns rad (inte utanför ramen, tryck når den på Android)', /flexDirection: 'row', alignItems: 'flex-end', gap: 8 \}\} pointerEvents="box-none">\s*\{layersOpen \? <LayerChooser/.test(stack));
  ok('val → byter stil och stänger väljaren', modal.includes('onPickLayer={(sat) => { setSatellite(sat); setLayersOpen(false); }}'));
  ok('väljaren stängs när kartan rör sig eller knapparna döljs', modal.includes('setLayersOpen(false); // kartan rör sig') && modal.includes('useEffect(() => { if (!showMapCtrls) setLayersOpen(false); }, [showMapCtrls]);'));
  ok('ingen Modal/Alert i kartknapparna (kartfrysningsregeln)', !/\bModal\b|Alert\.|GlassDialog/.test(stack));

  console.log('6. Visited airports: samma kartstilsknapp som Global map (2026-11-30)');
  const visited = fs.readFileSync(path.join(ROOT, 'components', 'AirportMapWidget.tsx'), 'utf8');
  ok('Visited airports använder MapStyleButton (samma ikon och väljare)', visited.includes("import { MapStyleButton } from './MapControlStack';") && /<MapStyleButton style=\{\{ position: 'absolute', bottom: 24, right: 16 \}\}/.test(visited));
  ok('gamla Map/Satellite-pillret borta från Visited airports', !/\{satellite \? 'Map' : 'Satellite'\}/.test(visited) && !visited.includes('setMapBtnW'));
  ok('MapStyleButton och kapseln delar LayerChooser och LayersIcon', (stack.match(/<LayerChooser /g) || []).length === 2 && (stack.match(/<LayersIcon \/>/g) || []).length === 2);
  ok('val stänger väljaren; den fälls ihop när kartan rör sig, en flygplats väljs, Play startar eller kartan stängs',
    visited.includes('onPick={(sat) => { setSatellite(sat); setLayersOpen(false); }}') && visited.includes('onRegionChange={() => setLayersOpen(false)}')
    && visited.includes('if (selectedAirport || replayOn || !modalVisible) setLayersOpen(false);'));
  ok('Zoom-knappen ligger ovanför den större knappen', visited.includes("bottom: 24 + 48 + 10, right: 16"));
  const snippet = fs.readFileSync(path.join(ROOT, 'components', 'AirportRunwaySnippet.tsx'), 'utf8'); // Find airport + Closest to me
  ok('Find airport och Closest to me behåller sin gamla knapp (användarbeslut)', /\{sat \? 'Map' : 'Satellite'\}/.test(snippet) && !snippet.includes('MapStyleButton'));

  console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
  process.exit(fails ? 1 : 0);
})();
