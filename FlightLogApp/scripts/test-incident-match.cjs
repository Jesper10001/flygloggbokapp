// Test av incident-nyheternas flygplatsmatchning (services/incidentMatch.ts) mot den riktiga flygplatsdatan
// (assets/icao-airports.dat). Kandidaterna väljs som db/icao.ts getNewsAirportCandidates gör i SQL.
// Fallen är verkliga misstag: San Francisco → gräsbana i Argentina (2026-11-25), KJRO → fel fält, m.fl.
// Kör: node scripts/test-incident-match.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const load = (file) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, require);
  return M.exports;
};
const { pickNewsAirport, candidateTerms } = load('services/incidentMatch.ts');
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'icao-airports.dat'), 'utf8'));
const rows = seed.map(([icao, name, country, region, lat, lon, iata, alt, type, municipality]) => ({ icao, name, country, iata: iata || '', type: type || '', municipality: municipality || '' }));

// Samma urval som SQL:en: exakta koder, eller ord i namn/ort (i landet om det är känt); kommersiella först, högst 400.
function candidates(inc) {
  const { codes, words } = candidateTerms(inc);
  const cc = inc.country ? inc.country.toUpperCase() : null;
  const hit = rows.filter((r) => codes.some((c) => r.icao.toUpperCase() === c || (r.iata && r.iata.toUpperCase() === c))
    || (words.some((w) => r.name.toUpperCase().includes(w.toUpperCase()) || r.municipality.toUpperCase().includes(w.toUpperCase())) && (!cc || r.country === cc)));
  const tr = (t) => (t === 'large' ? 0 : t === 'medium' ? 1 : 2);
  hit.sort((a, b) => (a.iata ? 0 : 1) - (b.iata ? 0 : 1) || tr(a.type) - tr(b.type) || a.name.length - b.name.length);
  return hit.slice(0, 400);
}

let fails = 0;
const check = (label, inc, want) => {
  const got = pickNewsAirport(inc, candidates(inc));
  const okk = (got?.icao ?? null) === want;
  if (!okk) fails++;
  console.log(`  ${okk ? 'ok' : 'FEL'}: ${label} → ${got ? `${got.icao} (${got.signals.join('+')})` : 'ingen nål'}${okk ? '' : `, väntat ${want}`}`);
};

console.log('1. Äldre data (bara namn + ICAO, ingen typ)');
check('San Francisco International + KSFO', { airport: 'San Francisco International Airport', icao: 'KSFO' }, 'KSFO');
check('San Francisco utan kod och land: hellre ingen nål än AR-0328', { airport: 'San Francisco International Airport' }, null);

console.log('2. Nytt format (IATA, stad, land, typ, bevis)');
check('SFO, US, airline', { airport: 'San Francisco International Airport', icao: 'KSFO', iata: 'SFO', city: 'San Francisco', country: 'US', kind: 'airline', evidence: 'rejected takeoff at SFO' }, 'KSFO');
check('SFO utan koder, bara namn + land', { airport: 'San Francisco International Airport', city: 'San Francisco', country: 'US', kind: 'airline', evidence: 'San Francisco International' }, 'KSFO');
check('Kuwait International', { airport: 'Kuwait International Airport', icao: 'OKBK', iata: 'KWI', city: 'Kuwait City', country: 'KW', kind: 'airline', evidence: 'Kuwait International Airport' }, 'OKBK');
check('Kilimanjaro med fel kod KJRO', { airport: 'Kilimanjaro International Airport', icao: 'KJRO', city: 'Arusha', country: 'TZ', kind: 'airline', evidence: 'Kilimanjaro' }, 'HTKJ');
check('Heathrow', { airport: 'London Heathrow Airport', iata: 'LHR', city: 'London', country: 'GB', kind: 'airline', evidence: 'Heathrow' }, 'EGLL');
check('Riyadh (namnet skiljer sig från fältets)', { airport: 'King Khalid International Airport', city: 'Riyadh', country: 'SA', kind: 'airline', evidence: 'Riyadh' }, 'OERK');
check('Ramstein, militärt', { airport: 'Ramstein Air Base', icao: 'ETAR', city: 'Ramstein', country: 'DE', kind: 'military', evidence: 'Ramstein Air Base' }, 'ETAR');

console.log('3. Spärrarna');
check('Bevis saknas (stod inte i källan) → ingen nål', { airport: 'San Francisco International Airport', icao: 'KSFO', country: 'US', kind: 'airline', evidence: null }, null);
check('Beviset nämner en annan plats → ingen nål', { airport: 'San Francisco International Airport', icao: 'KSFO', country: 'US', kind: 'airline', evidence: 'over Iraq' }, null);
check('San Francisco i Argentina för ett trafikflyg → ingen nål (gräsbana utan IATA)', { airport: 'San Francisco Airport', city: 'San Francisco', country: 'AR', kind: 'airline', evidence: 'San Francisco' }, null);
check('Kod i fel land → ingen nål', { airport: 'San Francisco International Airport', icao: 'KSFO', country: 'AR', kind: 'airline', evidence: 'SFO' }, null);

check('Bara stad + land i en stad med flera stora fält → ingen nål', { airport: 'London airport', city: 'London', country: 'GB', kind: 'airline', evidence: 'London' }, null);

console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
process.exit(fails ? 1 : 0);
