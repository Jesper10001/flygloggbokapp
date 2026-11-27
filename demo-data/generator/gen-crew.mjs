// Testfil för crew-importen (2026-11-27): en PÅHITTAD loggbok för en hoist operator / flight engineer på räddnings-
// och transporthelikopter, i en helt annan layout än Försvarsmaktens Flygtidsuppföljning, så att AI-läsningen prövas.
// Inga riktiga personer: besättningen är påhittade tre-bokstavs-callsigns.
//
// Layouten (det AI:n ska klara): titelrad + exportrad före rubriken, semikolon, DD.MM.ÅÅÅÅ, tider som H:MM, ingen
// totalkolumn (Day + Night = passet), en "Brought forward"-rad överst, en "Page total"-rad mitt i, "Total this file"-rad sist
// (= filens pass) och "Total to date" (med Brought forward), andra passet samma dag utan datum, passets slag som text (Training/SAR/Exercise/Tasking/Check),
// skott per dörr och lösa skott, besättning per roll (Other crew med "/").
// Med flit: ett felskrivet år (2023 bland pass från 2024) och en NVG-tid längre än passet.
// Kör: node demo-data/generator/gen-crew.mjs → demo-data/blades-demo-crew-hoist-operator.csv
import { writeFileSync } from 'node:fs';

let s = 20261127;
const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const hm = (min) => (min > 0 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : '');
const dmy = (d) => `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;

const HEAD = ['Date', 'A/C type', 'Tail', 'From', 'To', 'Duty', 'Day', 'Night', 'NVG', 'IMC', 'Sortie', 'Pax', 'Troops', 'Hoist cycles', 'Swimmer',
  'Rappel', 'Fast rope', 'Sling lifts', 'Bambi drops', 'Door gun L', 'Door gun R', 'Blank rds', 'Captain', 'Co-pilot', 'Other crew', 'Remarks'];
const TYPES = [['NH90', ['NH-271', 'NH-274', 'NH-279']], ['AW101', ['AW-612', 'AW-615']], ['H145M', ['HM-33', 'HM-36']]];
const BASES = ['ESGP', 'ESNU', 'ESOW', 'ESSD', 'ESPA'];
const CAPTAINS = ['KRV', 'TOL', 'MEB', 'JAX'], COPILOTS = ['NOV', 'RIK', 'SAL', 'PEX'], CREW = ['HOP', 'WIN', 'DSK', 'ODD', 'LUX', 'BRO'];
const SORTIES = [['Training', 0.4], ['SAR', 0.2], ['Exercise', 0.2], ['Tasking', 0.15], ['Check', 0.05]];
const sortie = () => { let r = rnd(); for (const [k, p] of SORTIES) { if ((r -= p) < 0) return k; } return 'Training'; };
const REMARK = {
  Training: ['Hoist trg, deck', 'NVG low level', 'Winch currency', 'Mountain landings', 'Confined area'],
  SAR: ['Missing hiker, found', 'Vessel, 1 casualty', 'Night search coastline', 'Ice rescue'],
  Exercise: ['Air assault, 12 troops', 'Door gunnery range', 'Fast rope demo', 'Joint exercise'],
  Tasking: ['Police support', 'VIP transport', 'Fire fighting, bucket', 'Cargo to island'],
  Check: ['Annual check', 'Line check'],
};

const rows = [];
const cell = (o) => HEAD.map((h) => o[h] ?? '');
let day = new Date(Date.UTC(2024, 2, 4));
const end = new Date(Date.UTC(2025, 9, 30));
let n = 0;
while (day < end) {
  day = new Date(day.getTime() + Math.floor(2 + rnd() * 9) * 86400000);
  const sorties = rnd() < 0.18 ? 2 : 1;
  for (let k = 0; k < sorties; k++) {
    const [type, tails] = pick(TYPES);
    const kind = sortie();
    const night = rnd() < 0.3;
    const total = 30 + Math.floor(rnd() * 14) * 10;          // 0:30–2:40
    const nightMin = night ? Math.min(total, 30 + Math.floor(rnd() * 8) * 10) : 0;
    const from = pick(BASES);
    const r = {
      Date: k === 0 ? dmy(day) : '',                       // andra passet samma dag: inget datum
      'A/C type': type, Tail: pick(tails), From: from, To: rnd() < 0.7 ? from : pick(BASES),
      Duty: pick(['HO', 'HO', 'FE', 'DG']), Day: hm(total - nightMin), Night: hm(nightMin),
      NVG: night && rnd() < 0.8 ? hm(nightMin) : '', IMC: rnd() < 0.15 ? hm(20 + Math.floor(rnd() * 3) * 10) : '',
      Sortie: kind, Captain: pick(CAPTAINS), 'Co-pilot': pick(COPILOTS),
      'Other crew': rnd() < 0.6 ? [pick(CREW), pick(CREW)].filter((x, i, a) => a.indexOf(x) === i).join('/') : pick(CREW),
      Remarks: pick(REMARK[kind]),
    };
    if (kind === 'SAR' || (kind === 'Training' && rnd() < 0.5)) { r['Hoist cycles'] = String(2 + Math.floor(rnd() * 8)); if (rnd() < 0.5) r.Swimmer = String(1 + Math.floor(rnd() * 3)); }
    if (kind === 'Exercise' && rnd() < 0.5) { r.Troops = hm(Math.min(total, 20 + Math.floor(rnd() * 5) * 10)); if (rnd() < 0.5) r['Fast rope'] = String(4 + Math.floor(rnd() * 8)); else r.Rappel = String(2 + Math.floor(rnd() * 6)); }
    if (kind === 'Exercise' && rnd() < 0.35) { r[rnd() < 0.5 ? 'Door gun L' : 'Door gun R'] = String(100 * (2 + Math.floor(rnd() * 6))); }
    if (kind === 'Training' && rnd() < 0.15) r['Blank rds'] = String(50 * (2 + Math.floor(rnd() * 5)));
    if (kind === 'Tasking') { if (/Fire/.test(r.Remarks)) r['Bambi drops'] = String(6 + Math.floor(rnd() * 14)); else if (/Cargo/.test(r.Remarks)) r['Sling lifts'] = String(2 + Math.floor(rnd() * 6)); else r.Pax = hm(Math.min(total, 30 + Math.floor(rnd() * 4) * 10)); }
    rows.push({ r, total, nightMin });
    n++;
  }
}
// Med flit: ett felskrivet år mitt i 2024, och en NVG-tid längre än passet.
const typo = rows.findIndex((x, i) => i > 20 && x.r.Date && x.r.Date.endsWith('.2024'));
rows[typo].r.Date = rows[typo].r.Date.replace(/2024$/, '2023');
const long = rows.findIndex((x, i) => i > 40 && x.nightMin > 0 && x.nightMin < x.total && x.r.Date);
rows[long].r.NVG = hm(rows[long].total + 40);

const sum = (list, key) => list.reduce((a, x) => a + (key === 'total' ? x.total : key === 'night' ? x.nightMin : 0), 0);
const lines = [
  ['CREW LOGBOOK - Hoist operator / Flight engineer'], ['Exported 2025-11-02 from personal spreadsheet'], [],
  HEAD,
  cell({ Date: 'Brought forward', Day: '386:40', Night: '121:15', NVG: '97:30', IMC: '18:20', 'Hoist cycles': '612', Swimmer: '88', Rappel: '41', 'Fast rope': '73', 'Sling lifts': '154', 'Bambi drops': '230', 'Door gun L': '4200', 'Door gun R': '3900', 'Blank rds': '1500' }),
];
const half = Math.floor(rows.length / 2);
rows.forEach((x, i) => {
  lines.push(cell(x.r));
  if (i === half - 1) { const p = rows.slice(0, half); lines.push(cell({ Date: 'Page total', Day: hm(sum(p, 'total') - sum(p, 'night')), Night: hm(sum(p, 'night')) })); }
});
lines.push(cell({ Date: 'Total this file', Day: hm(sum(rows, 'total') - sum(rows, 'night')), Night: hm(sum(rows, 'night')) }));
// Till dags dato = Brought forward (386:40 dag + 121:15 natt) + filens pass, som i en pappersloggbok.
lines.push(cell({ Date: 'Total to date', Day: hm(386 * 60 + 40 + sum(rows, 'total') - sum(rows, 'night')), Night: hm(121 * 60 + 15 + sum(rows, 'night')) }));
const csv = lines.map((l) => l.map((v) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(';')).join('\n') + '\n';
const out = new URL('../blades-demo-crew-hoist-operator.csv', import.meta.url).pathname;
writeFileSync(out, csv);
console.log(`${n} pass, ${hm(sum(rows, 'total'))} h (${hm(sum(rows, 'total') - sum(rows, 'night'))} dag + ${hm(sum(rows, 'night'))} natt), felskrivet datum på rad ${typo + 6}: ${rows[typo].r.Date}, för lång NVG på ${rows[long].r.Date} → ${out}`);
