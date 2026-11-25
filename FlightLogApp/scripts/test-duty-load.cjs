// Test av Flight load i passläget (utils/workload: dutyState, dutyHistory) med testpiloterna i
// services/devLoadProfiles.ts. Kör: node scripts/test-duty-load.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const load = (file, req) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, req || require);
  return M.exports;
};
const W = load('utils/workload.ts');
const P = load('services/devLoadProfiles.ts', (m) => (m === 'zustand' ? { create: () => () => ({}) } : require(m)));
const today = '2026-11-25';
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('  FEL:', msg); } else console.log('  ok:', msg); };
const st = (k) => W.dutyState(P.devLoadDaily(k, today), today);
const old = (k) => { const h = W.stressHoursFromDaily(P.devLoadDaily(k, today), today); return W.workloadIndex(h.recent14, h.yearAvg14, h.historyDays); };

console.log('1. HEMS 7/14 · 7/21');
const h = st('hems');
ok(h && h.on && h.day === 5 && h.usualDays === 7, `på pass, dag 5 av 7 (${JSON.stringify(h && { day: h.day, of: h.usualDays })})`);
ok(h.index >= 85 && h.index <= 115, `vanligt pass ≈ 100 % (${h.index} %, 14-dagarsräkningen ger ${old('hems')} %)`);
const hv = st('hems_heavy');
ok(hv.on && hv.index > 130 && hv.shortRest && hv.restBefore === 8, `tungt pass efter kort vila: ${hv.index} %, vila ${hv.restBefore} d (kort)`);
const off = st('hems_off');
ok(off && !off.on && off.restDay === 4 && off.last.days === 7, `ledig, vilodag 4 efter ett 7-dagarspass (14-dagarsräkningen ger ${old('hems_off')} %)`);
ok(off.last.index >= 85 && off.last.index <= 120, `senaste passet ≈ vanligt (${off.last.index} %)`);

console.log('2. Andra scheman');
const o = st('offshore');
ok(o && o.on && o.day === 10 && o.usualDays === 14, `offshore 14/14: dag 10 av 14`);
ok(st('line') === null, 'linjepilot: inget passläge (14-dagarsräkningen gäller)');
ok(st('new') === null, 'ny pilot: inget passläge');

console.log('3. Pass som pågår men utan flygning idag');
const d = P.devLoadDaily('hems', today);
delete d[today];
const g = W.dutyState(d, today);
ok(g && g.on && g.day === 5, 'dag utan uppdrag mitt i passet räknas som passdag');
const tomorrow3 = '2026-11-29';  // passet (start 21/11) är då 9 dagar > vanliga 7 → ledig
const g2 = W.dutyState(P.devLoadDaily('hems', today), tomorrow3);
ok(g2 && !g2.on && g2.restDay === 4, `fyra dagar efter sista flygningen: ledig, vilodag ${g2 && g2.restDay}`);

console.log('4. Stressfactor-historiken');
const rows = W.dutyHistory(P.devLoadDaily('hems_heavy', today), '2026-09-01', '2026-11-30', today);
ok(rows.length >= 4 && rows[rows.length - 1].ongoing && rows[rows.length - 1].shortRest, `${rows.length} pass, sista pågår efter kort vila`);
ok(rows.slice(0, -1).every((r) => r.index > 70 && r.index < 130), 'de vanliga passen hamnar i Normal');

console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
process.exit(fails ? 1 : 0);
