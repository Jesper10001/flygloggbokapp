// Test av skanningspasset och kontrollen av de röda ringarna i proxyn (2026-12-01): 35 coins per uppslag, passet
// täcker både läsningen (emit_flights) och kontrollen (locate_cells), men bara läsningen räknas av mot passet.
// Kör: node scripts/test-scanpass.cjs   (TypeScript från appens node_modules)
const fs = require('fs');
const path = require('path');
const ts = require(path.join(__dirname, '..', '..', 'FlightLogApp', 'node_modules', 'typescript'));
const SRC = path.join(__dirname, '..', 'src');
const loaded = new Map();
const load = (name) => {
  if (loaded.has(name)) return loaded.get(name);
  const js = ts.transpileModule(fs.readFileSync(path.join(SRC, name + '.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  loaded.set(name, M.exports);
  new Function('module', 'exports', 'require', js)(M, M.exports, (m) => (m.startsWith('./') ? load(m.slice(2)) : {}));
  loaded.set(name, M.exports);
  return M.exports;
};
const Q = load('quotaWeight');
const P = load('scanPass');
let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };
const img = { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'x' } };
const call = (tool, max, withImage = true) => ({ max_tokens: max, tools: [{ name: tool }], tool_choice: { type: 'tool', name: tool }, messages: [{ role: 'user', content: withImage ? [img] : [{ type: 'text', text: 'x' }] }] });
const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, m }; };

(async () => {
  console.log('1. Anropen känns igen');
  ok('läsningen är en skanningsläsning', Q.isScanCall(call('emit_flights', 16000)));
  ok('kontrollen är en kontroll, inte en läsning', Q.isCellCheckCall(call('locate_cells', 2000)) && !Q.isScanCall(call('locate_cells', 2000)));
  ok('kontroll utan bild räknas inte', !Q.isCellCheckCall(call('locate_cells', 2000, false)));
  ok('kontroll med för högt tak räknas inte', !Q.isCellCheckCall(call('locate_cells', 4000)));
  ok('ett annat verktyg räknas inte', !Q.isCellCheckCall(call('emit_flights', 2000)));

  console.log('2. Priset');
  ok('35 coins per uppslag', P.SCAN_COINS_PER_SPREAD === 35);
  ok('100 coins räcker till 2 uppslag (förut 3)', P.scanReach(0, 0, 100 * 200) === 2, String(P.scanReach(0, 0, 100 * 200)));

  console.log('3. Passet');
  const store = kv();
  await P.grantScanPass(store, 'dev', 2);
  ok('passet täcker läsningen', await P.scanPassCovers(store, 'dev', call('emit_flights', 16000)));
  ok('passet täcker kontrollen', await P.scanPassCovers(store, 'dev', call('locate_cells', 2000)));
  ok('passet täcker inte annat', !(await P.scanPassCovers(store, 'dev', call('something', 2000))));
  await P.noteScanRead(store, 'dev', call('locate_cells', 2000));
  ok('kontrollen räknas inte av', JSON.parse(store.m.get('scanpass:dev')).reads === 0);
  await P.noteScanRead(store, 'dev', call('emit_flights', 16000));
  await P.noteScanRead(store, 'dev', call('emit_flights', 16000));
  ok('två läsningar räknas av', JSON.parse(store.m.get('scanpass:dev')).reads === 2);
  ok('slut på passet: varken läsning eller kontroll täcks', !(await P.scanPassCovers(store, 'dev', call('emit_flights', 16000))) && !(await P.scanPassCovers(store, 'dev', call('locate_cells', 2000))));

  console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
  process.exit(fails ? 1 : 0);
})();
