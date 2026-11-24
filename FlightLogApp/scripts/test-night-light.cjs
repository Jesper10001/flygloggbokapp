// Test av Night illumination (services/nightLight.ts) och TAF-radernas värden (services/wxPage.ts cards).
// Kör: node scripts/test-night-light.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const load = (file, req) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, req);
  return M.exports;
};
const weather = load('services/weather.ts', (p) => (p === '../db/icao' ? {} : require(p)));
const wxPage = load('services/wxPage.ts', (p) => (p === './weather' ? weather : require(p)));
const N = load('services/nightLight.ts', (p) => (p === './weather' ? weather : p === './wxPage' ? wxPage : require(p)));

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('  FEL:', msg); } else console.log('  ok:', msg); };
const T = (d, h, m = 0, mo = 10, y = 2026) => Date.UTC(y, mo, d, h, m);
const ESCF = [58.4024, 15.5257];

console.log('1. Månfaser mot kända datum (USNO): full 2024-01-25 17:54Z, ny 2024-01-11 11:57Z, första kvarter 2024-01-18 03:52Z');
ok(N.moonIllumination(Date.UTC(2024, 0, 25, 17, 54)).fraction > 0.99, 'fullmåne > 99 %');
ok(N.moonIllumination(Date.UTC(2024, 0, 11, 11, 57)).fraction < 0.01, 'nymåne < 1 %');
{ const q = N.moonIllumination(Date.UTC(2024, 0, 18, 3, 52)); ok(Math.abs(q.fraction - 0.5) < 0.05 && q.phase < 0.5, `första kvarter ≈ 50 % och växande (${(q.fraction * 100).toFixed(1)} %)`); }
ok(N.moonPhaseName(0.3, 0.8) === 'Waning crescent' && N.moonPhaseName(0.99, 0.5) === 'Full moon', 'fasnamn');

console.log('2. Molntäcke');
ok(N.coverOf([{ cover: 'FEW', base: 3000 }, { cover: 'BKN', base: 1200 }]) === 'BKN', 'tätaste lagret');
ok(N.coverOf([{ cover: 'CAVOK' }]) === 'SKC' && N.coverOf([{ cover: 'OVX' }]) === 'OVC' && N.coverOf([]) === null, 'CAVOK = klart, OVX = mulet, inget = okänt');

console.log('3. Natten vid ESCF');
const clear = { fcsts: [{ timeFrom: T(24, 12) / 1000, clouds: [{ cover: 'CAVOK' }] }], validTimeFrom: T(24, 12) / 1000, validTimeTo: T(25, 18) / 1000 };
const ovc = { ...clear, fcsts: [{ timeFrom: T(24, 12) / 1000, clouds: [{ cover: 'OVC', base: 800 }] }] };
const n1 = N.nightIllumination(...ESCF, T(24, 13), clear, null);
ok(n1 && !n1.ongoing && n1.start > T(24, 14) && n1.start < T(24, 16), 'natten börjar på eftermiddagen i november (civil skymning ~15:30z)');
ok(n1.end > T(25, 5) && n1.end < T(25, 7), 'och slutar på morgonen');
ok(n1.fog === null, 'ingen METAR → ingen dimrisk');
const n2 = N.nightIllumination(...ESCF, T(24, 13), ovc, null);
ok(N.RATINGS.indexOf(n2.rating) <= N.RATINGS.indexOf(n1.rating) && n2.rating === 'Poor', `mulet ger Poor (${n2.rating}, klart ${n1.rating})`);
ok(n2.cloud.main === 'OVC' && n2.cloud.source === 'taf', 'molnen från TAF:en');
// Pågående natt: räknas från nu
const n3 = N.nightIllumination(...ESCF, T(24, 22), clear, null);
ok(n3.ongoing && n3.slots[0].at >= T(24, 21, 45), 'pågående natt räknas från nu');
// Midnattssol: Kiruna i juni
ok(N.nightIllumination(67.82, 20.34, Date.UTC(2026, 5, 21, 12), null, null) === null, 'midnattssol → ingen natt');
// Fullmåne och klart → Great; hög dimrisk tar ned till Good
const fm = Date.UTC(2024, 0, 25, 12);
const clr24 = { fcsts: [{ timeFrom: fm / 1000 - 3600, clouds: [{ cover: 'SKC' }] }], validTimeTo: fm / 1000 + 30 * 3600 };
const g = N.nightIllumination(...ESCF, fm, clr24, null);
ok(g.rating === 'Great' && g.moon.name === 'Full moon', `fullmåne + klart = Great (${g.rating}, ${g.moon.name})`);
const fog = N.nightIllumination(...ESCF, fm, clr24, { temp: -1, dewp: -3, wspd: 4, clouds: [{ cover: 'SKC' }] });
ok(fog.fog.risk === 'HIGH' && fog.rating === 'Good' && fog.capped, 'spridning 2° + klart + svag vind → HIGH, taket Good');
const lo = N.nightIllumination(...ESCF, fm, clr24, { temp: 5, dewp: -5, wspd: 12, clouds: [] });
ok(lo.fog.risk === 'LOW' && !lo.capped, 'stor spridning → LOW');
// Utan TAF: METAR:ens moln
const m = N.nightIllumination(...ESCF, fm, null, { temp: 5, dewp: -5, clouds: [{ cover: 'BKN', base: 2000 }] });
ok(m.cloud.source === 'metar' && m.cloud.main === 'BKN', 'utan TAF: METAR:ens moln');
ok(N.nightIllumination(NaN, 15, fm, null, null) === null, 'saknar läge → null');

console.log('4. TAF-raderna (värden som på väderkorten)');
const TU = (d, h) => Date.UTC(2026, 10, d, h) / 1000;
const taf = {
  issueTime: '2026-11-15T11:00:00.000Z', validTimeFrom: TU(15, 12), validTimeTo: TU(16, 18),
  fcsts: [
    { timeFrom: TU(15, 12), fcstChange: null, wdir: 190, wspd: 12, visib: '6+', clouds: [{ cover: 'FEW', base: 3000 }] },
    { timeFrom: TU(15, 20), timeBec: TU(15, 22), fcstChange: 'BECMG', wdir: 200, wspd: 18, wgst: 28, visib: 3.73, wxString: '-RA', clouds: [{ cover: 'BKN', base: 1200 }] },
    { timeFrom: TU(16, 0), timeTo: TU(16, 15), fcstChange: 'PROB', probability: 40, visib: 1.86, wxString: 'RA', clouds: [{ cover: 'BKN', base: 900 }] },
    { timeFrom: TU(16, 14), timeBec: TU(16, 16), fcstChange: 'BECMG', wdir: 240, wspd: 10, visib: '6+', wxString: 'NSW', clouds: [{ cover: 'SCT', base: 2500 }] },
  ],
};
const p = wxPage.buildWxPage(null, taf, 'utc', Date.UTC(2026, 10, 15, 15, 11));
p.cards.forEach((c) => console.log('   ', c.tag.padEnd(9), c.span.padEnd(10), String(c.cat).padEnd(5), c.values));
ok(p.cards[0].tag === 'NOW' && p.cards[0].span === 'until 20z' && p.cards[0].values === '190/12 · 10+ km · FEW030', 'NOW: hela läget');
ok(p.cards[1].tag === 'BECOMING' && p.cards[1].values === '200/18G28 · 6 km · -RA · BKN012', 'BECOMING: bara det som ändras');
ok(p.cards[2].tag === 'PROB40' && p.cards[2].temp && p.cards[2].values === '3 km · RA · BKN009', 'PROB40: det gruppen anger');
ok(p.cards[3].values === '240/10 · 10+ km · NSW · SCT025', 'sista BECOMING: vind, sikt, NSW, moln');
ok(wxPage.tafValues({ wdir: 'VRB', wspd: 3, visib: 0.5, clouds: [{ cover: 'OVX', base: 100 }] }) === 'VRB/03 · 800 m · VV001', 'VRB, meter, vertikal sikt');
{ const s = wxPage.tafStateAt(taf, TU(15, 23)); ok(N.coverOf(s.clouds) === 'BKN', 'tafStateAt: BKN efter BECMG-övergången'); }

console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
process.exit(fails ? 1 : 0);
