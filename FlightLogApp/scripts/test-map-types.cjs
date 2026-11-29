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

  console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
  process.exit(fails ? 1 : 0);
})();
