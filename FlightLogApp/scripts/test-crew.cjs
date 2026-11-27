// Test av crew-loggboken: statistiken (utils/crewStats.ts) och CSV-importen/-exporten (services/crewCsv.ts).
// Kör: node scripts/test-crew.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const stub = () => new Proxy(function () {}, { get: () => stub(), apply: () => undefined });
const load = (file) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, (m) => (m.startsWith('.') ? {} : stub()));
  return M.exports;
};
const { crewStats, darkHours, fmtHM, crewProfiles, daysAgoLabel } = load('utils/crewStats.ts');
const { parseCrewCsv, crewCsvText, parseHours, parseDate } = load('services/crewCsv.ts');

let fails = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`  ${ok ? 'ok' : 'FEL'}: ${label}${ok ? '' : ` → ${JSON.stringify(got)}, väntat ${JSON.stringify(want)}`}`);
};
const near = (label, got, want) => eq(label, Math.round(got * 100) / 100, Math.round(want * 100) / 100);

const row = (o) => ({ date: '', aircraft_type: '', registration: '', total_time: 0, night: 0, nvg: 0, training: 0, formation: 0, formation_pos: '',
  role: '', seat: '', marksman_rounds: 0, live_rounds: 0, rappels: 0, fast_ropes: 0, ...o });

console.log('1. Statistiken');
const today = new Date(2026, 10, 26);
const S = crewStats([
  row({ date: '2026-11-20', aircraft_type: 'HKP16', registration: '161236', total_time: 1.5, nvg: 1, night: 1.2, formation: 1, formation_pos: 'LEAD', role: 'DG', seat: 'RIGHT', live_rounds: 300, fast_ropes: 6 }),
  row({ date: '2026-10-02', aircraft_type: 'hkp16', registration: '161240', total_time: 2, formation: 1, formation_pos: 'TRAIL', role: 'DG', seat: 'LEFT', marksman_rounds: 40, training: 1 }),
  row({ date: '2025-06-10', aircraft_type: 'HKP14', total_time: 1, role: 'CC', seat: 'MIDDLE', rappels: 4 }),
], today);
near('total', S.total, 4.5);
near('i år', S.ytd, 3.5);
near('senaste 3 mån', S.m3, 3.5);
near('NVG', S.nvg, 1);
eq('skott', [S.marksman, S.live, S.marksmanYtd, S.liveYtd], [40, 300, 40, 300]);
eq('förband', [S.formationFlights, S.lead, S.trail], [2, 1, 1]);
near('förbandstimmar', S.formationHours, 3.5);
eq('firning / fast rope', [S.rappels, S.fastRopes, S.rappelsYtd], [4, 6, 0]);
near('övning', S.training, 2);
eq('typer slås ihop oavsett versaler', S.types.map((t) => [t.type, t.flights, t.regs.length]), [['HKP16', 2, 2], ['HKP14', 1, 0]]);
eq('säten sorterade efter timmar', S.seats.map((b) => b.key), ['LEFT', 'RIGHT', 'MIDDLE']);
eq('12 månader, äldst först', [S.months.length, S.months[0].ym, S.months[11].ym], [12, '2025-12', '2026-11']);
near('mörker i november = max(natt, NVG)', S.months[11].dark, 1.2);
near('mörker kan inte bli mer än flygtiden', darkHours({ total_time: 1, night: 3, nvg: 2 }), 1);
eq('förra året samma period (inget i datan)', [S.prev.nvg, S.prev.rounds], [0, 0]);
const P = crewStats([row({ date: '2025-03-01', total_time: 1, nvg: 0.5, live_rounds: 100, formation: 1, rappels: 2 }), row({ date: '2025-12-01', total_time: 1, nvg: 1 })], today);
eq('förra året till och med samma dag', [P.prev.nvg, P.prev.rounds, P.prev.formation, P.prev.ropes], [0.5, 100, 1, 2]);
const W = crewStats([row({ date: '2026-11-02', total_time: 1, hoist_operator: 3, hoist_swimmer: 1 }), row({ date: '2025-02-01', total_time: 1, hoist_operator: 2 }), row({ date: '2026-10-01', total_time: 1 })], today);
eq('vinsch: totalt, i år, förra året, månad', [W.hoistOp, W.hoistSwim, W.hoistOpYtd, W.prev.hoists, W.months[11].hoists, W.types.length], [5, 1, 3, 2, 4, 0]);
const D = crewStats([row({ date: '2026-11-03', total_time: 1, casevac: 2, medevac: 1, sling_loads: 4, bambi_drops: 6 }), row({ date: '2025-01-05', total_time: 1, medevac: 3, bambi_drops: 1 })], today);
eq('dust off och cargo: totalt, i år, förra året, månad', [D.casevac, D.medevac, D.patientsYtd, D.prev.patients, D.sling, D.bambi, D.dropsYtd, D.prev.drops, D.months[11].patients, D.months[11].drops], [2, 4, 3, 3, 4, 7, 10, 1, 3, 10]);
const PR = crewProfiles([row({ date: '2026-11-20', total_time: 1, nvg: 1, rappels: 3 }), row({ date: '2026-03-02', total_time: 1, marksman_rounds: 50, nvg: 0.5 }), row({ date: '2025-06-01', total_time: 1, hoist_operator: 2 })], today);
eq('profiler: bara genomförda, senast överst', PR.map((p) => p.key), ['nvg', 'rappel', 'marksman', 'hoist']);
eq('profiler: årets total, månader, dagar sedan', [PR[0].ytd, PR[0].months[10], PR[0].months[2], PR[3].ytd, PR[0].daysAgo, daysAgoLabel(1)], [1.5, true, true, 0, 6, 'Yesterday']);
const { crewMissionTitle } = load('utils/crewHighlight.ts');
eq('passets namn', [crewMissionTitle({ medevac: 2 }), crewMissionTitle({ marksman_rounds: 5, live_rounds: 9 }), crewMissionTitle({ casevac: 1, sling_loads: 2 }), crewMissionTitle({ fast_ropes: 3 }), crewMissionTitle({})],
  ['MEDEVAC', 'Fire', 'Dust off / Cargo', 'Fast rope', null]);
eq('månadsserier', [P.months[0].ym, P.months[0].nvg], ['2025-12', 1]);
eq('tom loggbok', [crewStats([], today).total, crewStats([], today).flights], [0, 0]);
eq('fmtHM', [fmtHM(1.5), fmtHM(0), fmtHM(0.999)], ['1:30', '0:00', '1:00']);

console.log('2. Tolkning av tider och datum');
eq('tider', [parseHours('1:25'), parseHours('1,5'), parseHours('90 min'), parseHours('')], [1 + 25 / 60, 1.5, 1.5, 0]);
eq('datum', [parseDate('2026-11-26'), parseDate('26/11/2026'), parseDate('26.11.26'), parseDate('20261126'), parseDate('igår')], ['2026-11-26', '2026-11-26', '2026-11-26', '2026-11-26', '']);

console.log('3. CSV-import (svenska kolumner, semikolon)');
const sv = parseCrewCsv([
  'Datum;Typ;Registrering;Flygtid;Mörker;NVG;Förband;Position;Roll;Säte;Prickskytte;Skarpskytte;Firning;Fastrope;Besättning;Okänd',
  '2026-11-20;hkp16;161236;1:30;0:40;1:00;Ja;Lead;DG;Right;0;300;0;6;Lindqvist (PIC); Berg (CP)',
  '2026-11-21;HKP16;;;;;;;;;;;;;;',
  ';HKP16;;1:00',
].join('\n'));
eq('en flygning, två hoppas över', [sv.rows.length, sv.skipped], [1, 2]);
const r = sv.rows[0];
eq('fälten', [r.aircraft_type, r.registration, r.total_time, r.formation, r.formation_pos, r.role, r.seat, r.live_rounds, r.fast_ropes], ['HKP16', '161236', 1.5, 1, 'LEAD', 'DG', 'RIGHT', 300, 6]);
near('natt', r.night, 40 / 60);
eq('besättningen med platser', JSON.parse(r.crew), [{ name: 'Lindqvist', seat: 'PIC' }]);
eq('källa', r.source, 'import');

console.log('4. CSV-import (engelska, komma, okänd kolumn till remarks)');
const en = parseCrewCsv('Date,Aircraft,Total,NVG,Training,Marksman,Mission\n26/11/2026,UH-60M,2.0,0.5,yes,25,CSAR\n');
eq('fält', [en.rows[0].date, en.rows[0].aircraft_type, en.rows[0].total_time, en.rows[0].nvg, en.rows[0].training, en.rows[0].marksman_rounds], ['2026-11-26', 'UH-60M', 2, 0.5, 1, 25]);
eq('okänd kolumn i remarks', en.rows[0].remarks, 'Mission: CSAR');

console.log('5. Export → import ger samma flygning');
const flight = { id: 1, ...row({ date: '2026-11-20', aircraft_type: 'HKP16', registration: '161236', total_time: 1.5, nvg: 1, night: 1, formation: 1, formation_pos: 'TRAIL', role: 'MKS', seat: 'LEFT', marksman_rounds: 40, live_rounds: 0, rappels: 2, fast_ropes: 0, ladders: 3, fries: 4, ld_day: 3, ld_night: 1, ld_snow_day: 2, ld_snow_night: 0, ld_pin_day: 1, ld_pin_night: 1, hoist_operator: 4, hoist_swimmer: 1, casevac: 1, medevac: 2, sling_loads: 3, bambi_drops: 5, day_part: 'AFTERNOON', dep_place: 'ESCF', arr_place: 'ESPA' }), crew: JSON.stringify([{ name: 'A. Berg', seat: 'PIC' }, { name: 'C. Holm', seat: 'CP' }]), remarks: 'Night, "range" 3', source: 'manual' };
const parseCrew = (j) => (j ? JSON.parse(j) : []);
const back = parseCrewCsv(crewCsvText([flight], parseCrew)).rows[0];
eq('tur och retur', [back.date, back.aircraft_type, back.total_time, back.nvg, back.formation_pos, back.role, back.seat, back.marksman_rounds, back.rappels, back.remarks, JSON.parse(back.crew)],
  ['2026-11-20', 'HKP16', 1.5, 1, 'TRAIL', 'MKS', 'LEFT', 40, 2, 'Night, "range" 3', [{ name: 'A. Berg', seat: 'PIC' }, { name: 'C. Holm', seat: 'CP' }]]);
eq('tur och retur: stege och FRIES', [back.ladders, back.fries], [3, 4]);
eq('tur och retur: landningar', [back.ld_day, back.ld_night, back.ld_snow_day, back.ld_snow_night, back.ld_pin_day, back.ld_pin_night], [3, 1, 2, 0, 1, 1]);
eq('tur och retur: vinsch, dust off, cargo och rutt', [back.hoist_operator, back.hoist_swimmer, back.casevac, back.medevac, back.sling_loads, back.bambi_drops, back.dep_place, back.arr_place, back.day_part], [4, 1, 1, 2, 3, 5, 'ESCF', 'ESPA', 'AFTERNOON']);

console.log('6. Crew-flottan: tillagd typ först, sedan förvalen');
const { crewSpec } = load('constants/crewAircraft.ts');
const added = [{ type: 'NH90', model: 'NH90 TTH', maker: 'NHIndustries' }, { type: 'HKP 16', model: 'Egen', maker: 'X' }];
eq('tillagd sökt typ', crewSpec('nh 90', added)?.model, 'NH90 TTH');
eq('tillagd ersätter förvalet', crewSpec('HKP16', added)?.model, 'Egen');
eq('flugen förvalstyp utan att vara tillagd', crewSpec('hkp15', [])?.model, 'AW109 LUH');
eq('okänd typ', crewSpec('R44', added), null);
eq('luckor fylls ur raden, källvärden vinner', (() => { const src = 'https://en.wikipedia.org/wiki/Sikorsky_UH-60_Black_Hawk'; const x = crewSpec('HKP 16', [{ type: 'HKP 16', source: src, emptyKg: 1, enduranceH: 2.3, fuelL: 1360, consumption: 600, consumptionUnit: 'l/h', cruiseKt: 150 }]); return [x.emptyKg, x.enduranceH, x.fuelL, x.consumption, x.cruiseKt]; })(), [5650, 2.3, 1360, 600, 152]);
eq('tillagd ur listan följer förvalets aktuella spec', crewSpec('HKP 16', [{ type: 'HKP 16', model: 'UH-60M', source: 'https://en.wikipedia.org/wiki/Sikorsky_UH-60_Black_Hawk', emptyKg: 0 }])?.emptyKg, 5650);

console.log('7. Crew-språket: bara momenten, säten och dygnsdelar');
{
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', 'utils/crewLang.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const state = { sv: true };
  const zustand = { create: (f) => { Object.assign(state, f((p) => Object.assign(state, p), () => state), { sv: true }); const h = () => state.sv; h.getState = () => state; return h; } };
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, (m) => (m === 'zustand' ? zustand : {}));
  const { ct, dayPartSv } = M.exports;
  eq('svenska', ['Fire', 'Marksman', 'Door gunnery', 'Rope', 'Rappel', 'Fast rope', 'Winch', 'Operator', 'Rescue swimmer', 'Dust off', 'CASEVAC', 'MEDEVAC', 'Cargo', 'Sling load', 'Bambi bucket', 'LEFT', 'Middle', 'Right', 'Ramp', 'Night', 'Formation'].map(ct),
    ['Skytte', 'Prickskytte', 'Dörrskytte', 'Firning', 'Firning med rep', 'Fast rope', 'Vinsch', 'Operatör', 'Ytbärgare', 'Sjuktransport', 'CASEVAC', 'MEDEVAC', 'Last', 'Hänglast', 'Bambi bucket', 'VÄNSTER', 'Mitten', 'Höger', 'Ramp', 'Night', 'Formation']);
  eq('dygnsdelar', ['MORNING', 'FORENOON', 'AFTERNOON', 'NIGHT'].map(dayPartSv), ['Morgon', 'Förmiddag', 'Eftermiddag', 'Natt']);
  eq('stege', [ct('Ladder'), ct('FRIES')], ['Stege', 'FRIES']);
  eq('passets namn på svenska', [crewMissionTitle({ hoist_swimmer: 1 }, ct), crewMissionTitle({ casevac: 1, sling_loads: 2 }, ct)], ['Ytbärgare', 'Sjuktransport / Last']);
  state.sv = false;
  eq('engelska', [ct('Fire'), dayPartSv('NIGHT')], ['Fire', null]);
}

console.log('9. Landningar som profiler');
{
  const P = crewProfiles([row({ date: '2026-11-20', ld_day: 3, ld_snow_day: 2, ld_pin_night: 1, ld_night: 1 })], new Date(2026, 10, 26));
  eq('landningsprofiler', P.filter((p) => ['ldDay', 'ldNight', 'snowDay', 'pinNight'].includes(p.key)).map((p) => [p.name, p.ytd, p.daysAgo]),
    [['Landing day', 3, 6], ['Landing night', 1, 6], ['Snow day', 2, 6], ['Pinnacle night', 1, 6]]);
}

console.log('8. Källkontroll mot Wikipedia (specifikationsmallen)');
{
  const { parseAircraftSpecs, sameValue } = load('services/wikiSpecs.ts');
  const uh60 = `{{Aircraft specs
|empty weight lb=12511<ref name="LM M-brochure"/>
|max takeoff weight lb=22000<ref name="LM M-brochure"/>
|cruise speed kts=152
|never exceed speed kts=193
|range nmi=
|combat range nmi=320
|fuel capacity=360 US gal (1,363 L)
|ceiling ft=19000
}}`;
  const nh90 = `{{Aircraft specs
|empty weight kg=6400
|max speed kmh=300
|cruise speed kmh=
|range km=800
|endurance=5 hours
|ceiling m=6000
}}`;
  eq('UH-60M', parseAircraftSpecs(uh60), { vneKt: 193, cruiseKt: 152, ceilingFt: 19000, mtowKg: 9979.0, emptyKg: 5674.9, fuelL: 1363 });
  eq('NH90 (km, m, timmar)', parseAircraftSpecs(nh90), { ceilingFt: 19685, emptyKg: 6400, rangeNm: 432, enduranceH: 5 });
  eq('ingen mall', parseAircraftSpecs('Bara text'), {});
  eq('lika inom avrundning', [sameValue(9979, 9979.0), sameValue(19600, 19685), sameValue(130, 152), sameValue(3, 0)], [true, true, false, false]);
}

console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
process.exit(fails ? 1 : 0);
