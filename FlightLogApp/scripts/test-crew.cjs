// Test av crew-loggboken: statistiken (utils/crewStats.ts) och CSV-importen/-exporten (services/crewCsv.ts).
// Kör: node scripts/test-crew.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const stub = () => new Proxy(function () {}, { get: () => stub(), apply: () => undefined });
// Relativa importer laddas på riktigt när filen finns och är ren logik (t.ex. crewCsv → crewImportEngine); annat stubbas.
const loaded = new Map();
const load = (file) => {
  const abs = path.join(__dirname, '..', file);
  if (loaded.has(abs)) return loaded.get(abs);
  const js = ts.transpileModule(fs.readFileSync(abs, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const M = { exports: {} };
  loaded.set(abs, M.exports);
  const req = (m) => {
    if (!m.startsWith('.')) return stub();
    const base = path.relative(path.join(__dirname, '..'), path.resolve(path.dirname(abs), m));
    const hit = ['.ts', '.tsx', '/index.ts'].map((e) => base + e).find((f) => fs.existsSync(path.join(__dirname, '..', f)));
    if (!hit || !PURE.has(hit)) return {};
    return load(hit);
  };
  new Function('module', 'exports', 'require', js)(M, M.exports, req);
  loaded.set(abs, M.exports);
  return M.exports;
};
const PURE = new Set(['services/crewImportEngine.ts', 'utils/crewStats.ts', 'constants/crew.ts']);
const { crewStats, darkHours, fmtHM, crewProfiles, daysAgoLabel, passHours } = load('utils/crewStats.ts');
const { parseCrewCsv, crewCsvText, parseHours, parseDate, parseFtuWorkbook } = load('services/crewCsv.ts');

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
eq('egna värden (pennan) vinner över förvalet', (() => { const x = crewSpec('HKP 16', [{ type: 'HKP 16', model: 'UH-60M', source: 'https://en.wikipedia.org/wiki/Sikorsky_UH-60_Black_Hawk', userVals: { cruiseKt: 140, emptyKg: 0 } }]); return [x.cruiseKt, x.emptyKg, x.vneKt]; })(), [140, 0, 193]);
eq('egna värden på sökt typ', crewSpec('NH90', [{ type: 'NH90', model: 'NH90 TTH', rangeNm: 400, userVals: { rangeNm: 432 } }]).rangeNm, 432);

console.log('7. Crew-språket: bara momenten, säten och dygnsdelar');
{
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', 'utils/crewLang.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const state = { sv: true };
  const zustand = { create: (f) => { Object.assign(state, f((p) => Object.assign(state, p), () => state), { sv: true }); const h = () => state.sv; h.getState = () => state; return h; } };
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, (m) => (m === 'zustand' ? zustand : {}));
  const { ct, dayPartSv } = M.exports;
  eq('svenska', ['Fire', 'Marksman', 'Door gunnery', 'Rope', 'Rappel', 'Fast rope', 'Winch', 'Operator', 'Rescue swimmer', 'Dust off', 'CASEVAC', 'MEDEVAC', 'Cargo', 'Sling load', 'Bambi bucket', 'LEFT', 'Middle', 'Right', 'Ramp', 'Night', 'Formation'].map(ct),
    ['Skytte', 'Prickskytte', 'Dörrskytte', 'Firning', 'Firning med rep', 'Fast rope', 'Vinsch', 'Operatör', 'Ytbärgare', 'Sjuktransport', 'CASEVAC', 'MEDEVAC', 'Last', 'Hänglast', 'Brandbalja', 'VÄNSTER', 'Mitten', 'Höger', 'Ramp', 'Mörker', 'Förband']);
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


console.log('10. Uppdragstid, Pass och Skarp/Lös (CSV tur och retur)');
{
  const csv = 'Date,Total,Instrument,Pass,Pax time,Troops time,Door gunnery rounds,Door gunnery time,Door gunnery blank\n2026-11-20,1:30,0:20,Helibeg,0:45,2:00,300,1:00,Yes';
  const r = parseCrewCsv(csv).rows[0];
  near('instrument', r.imc, 20 / 60);
  eq('pass + training', [r.pass_kind, r.training], ['TASKING', 0]);
  near('pax', r.t_pax, 0.75);
  near('trupp kapad till passet', r.t_troop, 1.5);
  eq('lös dörrskytte', [r.live_rounds, r.door_blank], [300, 1]);
  const full = { ...r, id: 1, crew: '' };
  const back = parseCrewCsv(crewCsvText([full], () => [])).rows[0];
  eq('tur och retur', [back.pass_kind, back.door_blank, Math.round(back.t_pax * 60), Math.round(back.t_door * 60), Math.round(back.imc * 60)], ['TASKING', 1, 45, 60, 20]);
  const P = crewProfiles([row({ date: '2026-11-20', live_rounds: 300, door_blank: 1, marksman_rounds: 40, t_pax: 0.5 })], new Date(2026, 10, 26));
  eq('ett kort per vapen, varav lösa', P.filter((p) => ['door', 'marksman', 'pax'].includes(p.key)).map((p) => [p.key, p.ytd, p.blank ? p.blank.ytd : null]), [['pax', 0.5, null], ['marksman', 40, 0], ['door', 300, 300]]);
  eq('timmar per pass', passHours([row({ total_time: 1, pass_kind: 'EXERCISE' }), row({ total_time: 2, pass_kind: 'TRAINING' }), row({ total_time: 0.5, pass_kind: 'EXERCISE' })]),
    [{ key: 'TRAINING', hours: 2 }, { key: 'EXERCISE', hours: 1.5 }]);
}

console.log('11. Flygtidsuppföljning (påhittat exempel, inga riktiga namn)');
{
  const H = ['Minuter', '', 'HKP 16', 'HKP 15', 'POLIS', 'TRUPPTRANSPORT', 'INSTRUMENT', 'DÖRRSKYTTE', 'TOTAL HKP TID', 'Träning', 'Helibeg', 'Övning (uppdrag)', 'NVG', 'Vänster bak', 'Höger bak', 'TRUPP & PAX', 'Vänsterskytt', 'HKP-skytt', 'PSK-skytt', 'Lösammo', 'Flygmaskin', 'BFH', 'STM', 'TIF/US', ''];
  const blank = () => H.map(() => '');
  const at = (o) => { const r = blank(); for (const [k, v] of Object.entries(o)) r[k === 'A' ? 0 : k === 'B' ? 1 : k === 'L' ? H.length - 1 : H.indexOf(k)] = v; return r; };
  const rows = [
    blank(), blank(), H,
    at({ B: 'Total tid:', 'TOTAL HKP TID': 12.4 }), at({ B: 'Från 2018:', 'TOTAL HKP TID': 8 }), at({ B: 'Övning/Uppdrag/Pass', 'TOTAL HKP TID': 4.4, L: 'LESSONS LEARNED/Beskrivning' }),
    at({ A: 45000, B: 'DSK tillämpat', 'HKP 15': 1.5, DÖRRSKYTTE: 1.5, 'TOTAL HKP TID': 1.5, 'Övning (uppdrag)': 1.5, 'TRUPP & PAX': 5, 'HKP-skytt': 900, BFH: 'AAA', STM: 'BBB', 'TIF/US': 'CCC/DDD', L: 'Bra pass' }),
    at({ B: 'Trupptransport', 'HKP 16': 1.2, POLIS: 0.4, TRUPPTRANSPORT: 1.2, INSTRUMENT: 0.3, 'TOTAL HKP TID': 1.2, Helibeg: 1.2, 'Vänster bak': 1.2, Lösammo: 200, Flygmaskin: 7 }),
    at({ A: 45001, B: 'NVG rote', 'HKP 16': 1.7, 'TOTAL HKP TID': 1.7, Träning: 1.7, NVG: 1.7, 'Höger bak': 1.7, 'PSK-skytt': 60 }),
    at({ A: 45002, B: 'Inställt', 'TOTAL HKP TID': 0 }),
  ];
  const r = parseFtuWorkbook([{ name: '2023', rows }, { name: 'UAV', rows: [[''], ['Datum (yymmdd)', 'MRPAS'], ['', 'Typ'], ['260209', 'UAV06A']] }]);
  eq('pass och kontroll', [r.rows.length, r.sheets[0].flights, Math.round(r.sheets[0].hours * 10) / 10, r.sheets[0].fileHours, r.broughtForward], [3, 3, 4.4, 4.4, 8]);
  eq('datum + samma dag', [r.rows.map((x) => x.date), r.sameDay], [['2023-03-15', '2023-03-15', '2023-03-16'], 1]);
  eq('farkost + individ', r.rows.map((x) => [x.aircraft_type, x.registration]), [['HKP 15', ''], ['HKP 16', '7'], ['HKP 16', '']]);
  const [a, b, c] = r.rows;
  eq('HKP-skytt = högerskytt', [a.live_rounds, a.seat, a.t_door, a.door_blank], [900, 'RIGHT', 1.5, 0]);
  eq('TRUPP & PAX som tid, kapad', [a.t_pax, r.capped], [1.5, 1]);
  eq('syfte', r.rows.map((x) => [x.pass_kind, x.training]), [['EXERCISE', 1], ['TASKING', 0], ['TRAINING', 1]]);
  eq('transport + instrument + lösa', [b.t_police, b.t_troop, b.t_pax, b.imc, b.live_rounds, b.door_blank, b.seat], [0.4, 1.2, 0, 0.3, 200, 1, 'LEFT']);
  eq('prickskytte + NVG', [c.marksman_rounds, c.nvg, c.seat], [60, 1.7, 'RIGHT']);
  eq('besättning (callsigns)', [JSON.parse(a.crew), r.callsigns], [[{ name: 'CCC', seat: 'MS' }, { name: 'DDD', seat: 'MS' }, { name: 'AAA', seat: 'PIC' }, { name: 'BBB', seat: 'SIC' }], 4]);
  eq('namn + lessons learned', a.remarks, 'DSK tillämpat · Bra pass');
  eq('UAV-fliken räknas', r.uavRows, 1);
  eq('inte formatet', parseFtuWorkbook([{ name: 'x', rows: [['Date', 'Total'], ['2026-01-01', 1]] }]), null);
}

console.log('12. Backfill (tidigare erfarenhet)');
{
  const { sumCrewFields } = load('db/crewBackfill.ts');
  const today = new Date(2026, 10, 26);
  const real = row({ date: '2026-11-20', total_time: 2, nvg: 1, live_rounds: 100, aircraft_type: 'HKP 15' });
  const bfMain = row({ date: '2026-11-19', total_time: 400, nvg: 50, live_rounds: 5000, aircraft_type: 'HKP 15', source: 'backfill' });
  const bfBlank = row({ date: '2026-11-19', live_rounds: 300, door_blank: 1, source: 'backfill' });
  const S = crewStats([real, bfMain, bfBlank], today);
  eq('antal flygningar utan backfill', S.flights, 1);
  near('total med backfill', S.total, 402);
  near('i år och 3 mån utan backfill', S.ytd + S.m3, 4);
  eq('månader utan backfill', Object.values(S.monthly), [2]);
  near('farkosttypen får timmarna', S.types[0].hours, 402);
  eq('typens flygningar utan backfill', S.types[0].flights, 1);
  eq('profiler hoppar över backfill i år', crewProfiles([real, bfMain], today).find((p) => p.key === 'door').ytd, 100);
  eq('profilens total för alla år tar med backfill', (() => { const p = crewProfiles([real, bfMain, row({ date: '2024-03-01', live_rounds: 40 })], today).find((x) => x.key === 'door'); return [p.total, p.ytd, p.last]; })(), [5140, 100, '2026-11-20']);
  eq('1Y = senaste året', (() => { const p = crewProfiles([row({ date: '2026-02-01', t_pax: 1 }), row({ date: '2025-12-01', t_pax: 2 }), row({ date: '2025-11-20', t_pax: 4 })], today).find((x) => x.key === 'pax'); return [p.ytd, p.y1, p.total]; })(), [1, 3, 7]);
  eq('profil som inte flugits i år har total men 0 i år', (() => { const p = crewProfiles([row({ date: '2023-05-01', imc: 1.5 })], today).find((x) => x.key === 'imc'); return [p.total, p.ytd]; })(), [1.5, 0]);
  const v = sumCrewFields([bfMain, bfBlank]);
  eq('backfillens fält', [v.total, v.nvg, v.door_live, v.door_blank], [400, 50, 5000, 300]);
  // Filens "Från <år>"-rad blir värden för backfillen
  const H = ['', '', 'HKP 16', 'NVG', 'TRUPPTRANSPORT', 'TOTAL HKP TID', 'Vänsterskytt', 'Högerskytt', 'Lösammo', 'BB-CYKLER'];
  const r = parseFtuWorkbook([{ name: '2019', rows: [H, ['', 'Total tid:', 10, 1, 1, 10], ['', 'Från 2018:', 8, 2, 3, 8, 500, 400, 50, 7], ['', 'Övning/Uppdrag/Pass', 2, 0, 0, 2], [45000, 'Pass', 2, '', '', 2]] }]);
  eq('från-raden fält för fält', [r.broughtForward, r.broughtForwardType, r.broughtForwardValues.nvg, r.broughtForwardValues.t_troop, r.broughtForwardValues.door_live, r.broughtForwardValues.door_blank, r.broughtForwardValues.bambi_drops],
    [8, 'HKP 16', 2, 3, 900, 50, 7]);
}

console.log('13. Smart import: tolkningsmotorn med en layout från AI:n (påhittade filer)');
{
  const E = load('services/crewImportEngine.ts');
  eq('datum i olika former', [E.parseAnyDate('12-Mar-2024'), E.parseAnyDate('Mar 12, 2024'), E.parseAnyDate('5 maj 2024'), E.parseAnyDate(260209, 'YMD'), E.parseAnyDate(45316), E.parseAnyDate('03/04/2025', 'MDY'), E.parseAnyDate('03/04/2025'), E.parseAnyDate('31/02/2025'), E.parseAnyDate(8.8)],
    ['2024-03-12', '2024-03-12', '2024-05-05', '2026-02-09', '2024-01-25', '2025-03-04', '2025-04-03', '', '']);
  eq('tider i olika former', [E.parseDuration('2:10'), E.parseDuration('1h 30m'), E.parseDuration('PT1H15M'), E.parseDuration(90, 'minutes'), E.parseDuration(0.0625, 'day_fraction'), E.parseDuration('0')], [2 + 10 / 60, 1.5, 1.25, 1.5, 1.5, 0]);
  // Brittisk SAR-vinschman: två flikar, Brought forward, Day + Night som flygtid, H:MM, kapten med namn, tom årssumma.
  const sheet = (year, bf, fl) => ({ name: String(year), rows: [['Winchman Logbook'], [''], ['Date', 'Aircraft', 'Reg', 'Captain', 'Duty', 'Day', 'Night', 'NVG', 'Winch Lifts', 'Rescues', 'Details'],
    ['Brought forward', '', '', '', '', ...bf, ''], ...fl, ['Total this year', '', '', '', '', '', '', '', '', '', '']] });
  const sar = [
    sheet(2023, ['412:30', '88:15', '61:40', 730, 41], [['05-Mar-2023', 'AW189', 'G-ABCD', 'Smith, J', 'Winchman', '2:10', '', '', '6', '1', 'Cliff rescue'], ['05-Mar-2023', 'AW189', 'G-ABCD', 'Jones, K', 'Winch Op', '', '1:20', '1:20', '4', '', 'NVG training']]),
    sheet(2024, ['419:35', '90:15', '63:40', 751, 44], [['11-Jan-2024', 'S-92', 'G-WXYZ', 'Smith, J', 'Winchman', '1:30', '', '', '5', '', 'Hi-line']]),
  ];
  const aiRaw = {
    format: 'SAR winchman logbook', sheets: { 2023: 'flights', 2024: 'flights', Nope: 'flights' }, date: { col: 'Date', order: 'DMY', fill_down: false },
    total: { sum_cols: ['Day', 'Night'] }, columns: { Aircraft: 'aircraft_type', Reg: 'registration', NVG: 'nvg', 'Winch Lifts': 'hoist_operator', Details: 'remarks', Duty: 'bogus', Night: 'night', Reg2: 'registration' },
    crew_cols: [{ col: 'Captain', role: 'pic' }], crew_sep: '', keep_cols: ['Rescues'], owner_role: 'hoist',
    summary: { col: 'Date', rows: [{ starts_with: 'Brought forward', kind: 'brought_forward' }, { starts_with: 'Total this year', kind: 'period_total' }] },
  };
  const spec = E.sanitizeSpec(aiRaw, sar);
  eq('okänd flik, okänt fält och dubbelt fält tas bort; Night får vara både del av flygtiden och mörkertid', [Object.keys(spec.sheets), spec.columns.Duty, spec.columns.Night, spec.columns.Reg2, spec.owner_role, spec.crew_cols[0].role], [['2023', '2024'], undefined, 'night', undefined, 'HOIST', 'PIC']);
  const r = E.applyCrewSpec(sar, spec);
  eq('pass och flygtid = Day + Night', [r.rows.length, r.rows.map((x) => Math.round(x.total_time * 60))], [3, [130, 80, 90]]);
  eq('mörkertiden ur samma Night-kolumn', r.rows.map((x) => Math.round(x.night * 60)), [0, 80, 0]);
  eq('besättning med hela namn (inget skiljetecken)', JSON.parse(r.rows[0].crew), [{ name: 'Smith, J', seat: 'PIC' }]);
  eq('kolumn utan fält sparas i anteckningen', r.rows[0].remarks, 'Cliff rescue | Rescues: 1');
  eq('tom årssumma är ingen kontroll', r.sheets.map((s) => s.fileHours), [null, null]);
  eq('brought forward ur äldsta fliken, fält för fält', [Math.round(r.broughtForward.hours * 60), r.broughtForward.sheet, r.broughtForward.values.hoist_operator, Math.round(r.broughtForward.values.nvg * 60)], [500 * 60 + 45, '2023', 730, 61 * 60 + 40]);
  eq('callsigns', r.callsigns.map((c) => [c.name, c.role, c.flights]), [['Smith, J', 'PIC', 2], ['Jones, K', 'PIC', 1]]);
  let threw = false; try { E.sanitizeSpec({ columns: { A: 'nvg' } }, sar); } catch { threw = true; }
  eq('utan datum och flygtid används igenkänningen i stället', threw, true);

  // Kolumnnummer som i en annan flik pekar på en kolumn som redan används hoppas över (STM blev anteckning i testet mot AI:n).
  const H1 = ['', 'X', 'TOTAL', 'BFH', 'STM', 'Notes'], H2 = ['', 'X', 'TOTAL', 'BFH', 'Notes', 'STM'];
  const two = [{ name: 'a', rows: [H1, [45000, 'Pass A', 1, 'AAA', 'BBB', 'Bra']] }, { name: 'b', rows: [H2, [45001, 'Pass B', 2, 'CCC', 'Kort', 'DDD']] }];
  const s2 = E.sanitizeSpec({ date: { col: '#0' }, total: { col: 'TOTAL' }, crew_cols: [{ col: 'BFH', role: 'PIC' }, { col: 'STM', role: 'SIC' }], remarks_cols: ['#1', '#5'] }, two);
  const r2 = E.applyCrewSpec(two, s2);
  eq('#5 är Notes i ena fliken men STM i den andra', r2.rows.map((x) => x.remarks), ['Pass A · Bra', 'Pass B']);
  eq('STM blir ändå besättning', r2.rows.map((x) => JSON.parse(x.crew).map((m) => m.name)), [['AAA', 'BBB'], ['CCC', 'DDD']]);

  // Summeringsrader och fill_down: "Totalt" utan datum är ingen flygning, "Totalförsvarsövning" utan datum är det.
  const fd = [{ name: 's', rows: [['Datum', 'Pass', 'Tid'], ['2024-03-01', 'NVG', '1:30'], ['', 'Totalförsvarsövning', '2:00'], ['', 'Totalt', '3:30'], ['2024-03-05', 'Inställt', ''], ['2024-03-05', 'Lyft', '1,0']] }];
  const s3 = E.sanitizeSpec({ date: { col: 'Datum', fill_down: true }, total: { col: 'Tid' }, remarks_cols: ['Pass'] }, fd);
  const r3 = E.applyCrewSpec(fd, s3);
  eq('fill_down och inbyggda summeringsrader', [r3.rows.map((x) => [x.date, x.remarks]), r3.meta.map((m) => m.inherited), r3.noTime.length], [[['2024-03-01', 'NVG'], ['2024-03-01', 'Totalförsvarsövning'], ['2024-03-05', 'Lyft']], [false, true, false], 1]);

  // Excel-klockslag (bråkdel av dygn) känns igen även när AI:n säger timmar.
  const uav = [{ name: 'u', rows: [['Datum', 'Totaltid'], [260209, 0.0625], [260210, 0.05], [260211, 0.0833]] }];
  const r4 = E.applyCrewSpec(uav, E.sanitizeSpec({ date: { col: 'Datum', order: 'YMD' }, total: { col: 'Totaltid' } }, uav));
  eq('Excel-klockslag blir timmar', [r4.rows.map((x) => Math.round(x.total_time * 60)), r4.warnings.length], [[90, 72, 120], 1]);

  // Datum i fel ordning: fel år får ett förslag, ett datum utan rimligt förslag flaggas ändå.
  const seq = ['2024-04-20', '2024-04-22', '2025-04-25', '2024-04-29', '2024-05-02', '2023-06-20', '2024-05-10'].map((d) => ({ date: d }));
  const meta = seq.map(() => ({ sheet: 's', row: 0, inherited: false, capped: [], label: '' }));
  eq('datum i fel ordning', E.dateOrderIssues(seq, meta).map((x) => [x.date, x.suggestion]), [['2025-04-25', '2024-04-25'], ['2023-06-20', '']]);
  eq('fallande ordning fungerar också', E.dateOrderIssues([...seq].reverse(), meta).map((x) => x.date), ['2023-06-20', '2025-04-25']);
  const may = ['2023-05-24', '2023-05-25', '2023-06-20', '2023-05-26', '2023-06-28', '2023-06-29'].map((d) => ({ date: d }));
  eq('fel månad: raden med en rimlig rättning flaggas, inte grannen', E.dateOrderIssues(may, may.map(() => meta[0])).map((x) => [x.date, x.suggestion]), [['2023-05-26', '2023-06-26']]);
  const small = ['2024-01-10', '2024-01-12', '2024-01-11', '2024-01-15'].map((d) => ({ date: d }));
  eq('en dags omkastning är ingen avvikelse', E.dateOrderIssues(small, small.map(() => meta[0])).length, 0);

  // Utdraget till AI:n: kolumnindex, inga nollor, kapade texter, alla flikar.
  const sample = E.crewSample([{ name: 'Flik 1', rows: [['Date', 'Total', 'Notes'], ['2024-01-01', 0, 'En mycket lång anteckning som inte ska skickas i sin helhet'], ['2024-01-02', 1.25, '']] }, { name: 'UAV', rows: [['x']] }]);
  eq('utdraget', [sample.includes('r0: 0=Date | 1=Total | 2=Notes'), sample.includes('1=0'), /En mycket lång anteckning so…/.test(sample), sample.includes('"UAV"')], [true, false, true, true]);

  // Avgränsaren: titelrad utan semikolon och kommatecken i anteckningarna avgör inte.
  const titled = E.csvToSheet('CREW LOGBOOK - Hoist operator\nExported, from my sheet\n\nDate;Day;Night;Remarks\n01.03.2024;1:30;;Hoist trg, deck\n02.03.2024;0:40;0:20;Ice rescue, night\n03.03.2024;1:00;;Fast rope');
  eq('semikolon trots titelrad och komma i fritext', [titled.rows[2], titled.rows[3]], [['Date', 'Day', 'Night', 'Remarks'], ['01.03.2024', '1:30', '', 'Hoist trg, deck']]);

  // Känd mall: kolumner med data som specen inte täcker (då frågas AI:n).
  const ftuH = ['Minuter', '', 'HKP 16', 'TOTAL HKP TID', 'NVG', 'Ny kolumn', 'Heldag'];
  const ftu = [{ name: '2025', rows: [ftuH, [45000, 'Pass', 1, 1, 1, 7, 1]] }];
  const fs2 = E.localCrewSpec(ftu);
  eq('okända kolumner i en känd mall', E.unmappedDataColumns(ftu, fs2, E.FTU_IGNORED), ['Ny kolumn']);
}

console.log('14. Latest flight-kortet, design A: passets namn, delar och moment');
{
  const H = load('utils/crewHighlight.ts');
  const base = { total_time: 1, night: 0, nvg: 0, formation: 0, formation_pos: '', marksman_rounds: 0, live_rounds: 0, rappels: 0, fast_ropes: 0 };
  eq('importerat pass: namnet ur anteckningen', H.crewPassName({ ...base, source: 'import', remarks: 'NVG instruction · lessons learned här' }), 'NVG instruction');
  eq('manuellt pass med moment: momentet', H.crewPassName({ ...base, source: 'manual', remarks: 'Lång anteckning om allt som hände på passet idag', marksman_rounds: 40 }), 'Marksman');
  eq('kort anteckning utan moment', H.crewPassName({ ...base, remarks: 'Hoist trg, deck' }), 'Hoist trg, deck');
  eq('bara passets slag', H.crewPassName({ ...base, remarks: '', pass_kind: 'TRAINING' }, (s) => s, (k) => (k === 'TRAINING' ? 'Training' : k)), 'Training');
  eq('inget alls', H.crewPassName({ ...base }), 'Crew flight');
  eq('delar: trupp hela passet', H.crewPassParts({ ...base, total_time: 1.4, t_troop: 1.4 }).map((p) => [p.key, Math.round(p.frac * 100)]), [['t_troop', 100]]);
  eq('delar som överlappar skalas till hela kanten', H.crewPassParts({ ...base, total_time: 1, t_pax: 0.8, t_door: 0.6 }).map((p) => Math.round(p.frac * 100)), [57, 43]);
  eq('delar utan moment: NVG-andelen', H.crewPassParts({ ...base, total_time: 1.5, nvg: 1.4 }).map((p) => [p.key, Math.round(p.frac * 100)]), [['nvg', 93]]);
  eq('ingen del', H.crewPassParts({ ...base }), []);
  eq('moment: skott först, i prickskyttets färg', (({ label, value, color }) => [label, value, color])(H.crewCardMain({ ...base, marksman_rounds: 220, t_mks: 1.1 })), ['ROUNDS', '220', '#FF4D6A']);
  eq('moment: längsta delen av passet', (({ label, value }) => [label, value])(H.crewCardMain({ ...base, total_time: 1.4, t_troop: 1.4, t_pax: 0.5 })), ['TROOPS', '1:24']);
  eq('moment: NVG när inget annat finns', (({ label, value }) => [label, value])(H.crewCardMain({ ...base, nvg: 1 })), ['NVG', '1:00']);
  eq('delens färg = momentets färg', H.crewPassParts({ ...base, total_time: 1.4, t_troop: 1.4 })[0].color, H.crewCardMain({ ...base, total_time: 1.4, t_troop: 1.4 }).color);
}

console.log('15. Rollernas namn: US på svenska, fullt namn i flight detail');
{
  const C = load('constants/crew.ts');
  eq('MS kort på svenska', C.crewRoleShort('MS', true), 'US');
  eq('MS kort på engelska', C.crewRoleShort('MS', false), 'MS');
  eq('TIF kort på svenska', C.crewRoleShort('TECH', true), 'TIF');
  eq('MS fullt namn på svenska', C.roleLong('MS', true), 'Uppdragsspecialist');
  eq('MS fullt namn på engelska', C.roleLong('MS', false), 'Mission specialist');
  eq('utan svenskt namn: engelska', C.roleLong('CC', true), 'Crew chief');
  eq('okänd roll: koden', C.roleLong('XYZ', true), 'XYZ');
}

console.log('16. Förbandsflygning ur passets namn vid import (rote, grupp, 3grp, förband)');
{
  const E = load('services/crewImportEngine.ts');
  eq('orden som betyder förband', ['NVG rote 2', 'Nav 3grp', '4grp lågflyg', 'TTP grupp', 'Tregrupp NVG', 'Förband TTP', 'forbandsflygning', 'Formation trg', '2-ship lead', 'KAO 3.grp'].map(E.formationWord),
    ['rote', '3grp', '4grp', 'grupp', 'tregrupp', 'förband', 'forbandsflygning', 'formation', '2-ship', 'grp']);
  eq('ord som inte är förband', ['Förbandsövning', 'Trupptransport', 'PSK 3.hkpskv', 'NVG KAO', 'Gruppchef', 'Rotorbroms', ''].map(E.formationWord), ['', '', '', '', '', '', '']);
  const file = [{ name: 's', rows: [['Datum', 'Pass', 'Tid', 'Övrigt'],
    ['2026-10-01', 'NVG rote', '1:00', ''], ['2026-10-02', 'Nav', '1:00', '3grp'], ['2026-10-03', 'Förbandsövning', '1:00', ''], ['2026-10-04', 'PSK', '1:00', '']] }];
  const r = E.applyCrewSpec(file, E.sanitizeSpec({ date: { col: 'Datum' }, total: { col: 'Tid' }, remarks_cols: ['Pass'], keep_cols: ['Övrigt'] }, file));
  eq('förband ur passets namn och ur en sparad kolumn', [r.rows.map((x) => x.formation), r.meta.map((m) => m.formationWord ?? '')], [[1, 1, 0, 0], ['rote', '3grp', '', '']]);
  eq('platsen i förbandet läses inte', r.rows.map((x) => [x.formation_pos, x.formation_no]), [['', 0], ['', 0], ['', 0], ['', 0]]);
  // En egen förbandskolumn vinner (Blades egen CSV: Formation = No även om passet heter "rote").
  const own = [{ name: 's', rows: [['Datum', 'Pass', 'Tid', 'Förband'], ['2026-10-01', 'NVG rote', '1:00', 'No'], ['2026-10-02', 'Nav', '1:00', 'Yes'], ['2026-10-03', 'Grupp', '1:00', '']] }];
  const r2 = E.applyCrewSpec(own, E.sanitizeSpec({ date: { col: 'Datum' }, total: { col: 'Tid' }, remarks_cols: ['Pass'], columns: { 'Förband': 'formation' } }, own));
  eq('förbandskolumnen vinner, tom cell läser namnet', r2.rows.map((x) => x.formation), [0, 1, 1]);
}

console.log('17. Aktivitetskalendern: utan backfill, dagsrutan design A');
{
  // Backfill-raden (tidigare erfarenhet som klumpsumma) är ingen flygdag: den får inte bli "Most all time" eller göra
  // alla andra månader mörka i den utfällda kalendern (färgen räknas mot största månaden).
  const src = fs.readFileSync(path.join(__dirname, '..', 'components/crew/CrewLogbook.tsx'), 'utf8');
  eq('dagsrutan visar passets rad (design A) med namn, delar och moment', [/renderDayRow=\{\(f, first, openIt\) => <CrewDayRow/.test(src), /function CrewDayRow[\s\S]*crewPassName\(f[\s\S]*crewPassParts\(f\)[\s\S]*crewCardMain\(f/.test(src)], [true, true]);
  eq('kalendern får passen utan backfill', [/calendarFlights = useMemo\(\(\) => flights\.filter\(\(f\) => f\.source !== 'backfill'\)/.test(src), /<ActivityCalendarView items=\{calendarFlights\}/.test(src)], [true, true]);
}

console.log('18. Imported data som hos piloten');
{
  const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const settings = rd('app/(tabs)/crew-settings.tsx'), page = rd('app/crew-imported.tsx'), layout = rd('app/_layout.tsx');
  eq('Settings → Import: bara Import och Imported data (Backfill ligger på sidan)', [settings.includes("router.push('/crew-imported' as any)"), settings.includes('title="Backfill missing hours"'), settings.includes('openImported')], [true, false, false]);
  eq('sidan har Backfill överst och importerna per tillfälle med radera', [/<CrewBackfillMissingHours defaultOpen=\{backfill === '1'\}/.test(page), page.includes("flights.filter((f) => f.source === 'import')") && page.includes('at - prevT > 120000'), page.includes('deleteCrewFlightsByIds(b.ids')], [true, true, true]);
  eq('egen sida i stacken med rubriken Imported data, gamla crew-backfill borta', [layout.includes('name="crew-imported" options={{ title: \'Imported data\''), layout.includes('name="crew-backfill"'), fs.existsSync(path.join(__dirname, '..', 'app/crew-backfill.tsx'))], [true, false, false]);
  const links = ['app/crew-import.tsx', 'app/crew-flight/detail/[id].tsx', 'components/TourHost.tsx'].map((f) => rd(f).includes("'/crew-imported?backfill=1'"));
  eq('importen, backfill-raden och rundturen öppnar Backfill på sidan', links, [true, true, true]);
}

console.log('19. Profilerna: 3M, 6M, YTD, 1Y, TOTAL; plats och pass under, halvringen, procent upprätt');
{
  const today = new Date(2026, 10, 26);
  const P = crewProfiles([row({ date: '2026-11-20', total_time: 1, nvg: 1 }), row({ date: '2026-07-01', total_time: 1, nvg: 2 }),
    row({ date: '2026-03-02', total_time: 1, nvg: 4 }), row({ date: '2025-12-01', total_time: 1, nvg: 8 })], today).find((p) => p.key === 'nvg');
  eq('NVG per period [3M, 6M, YTD, 1Y, TOTAL]', [P.m3, P.m6, P.ytd, P.y1, P.total], [1, 3, 7, 15, 15]);
  const S = crewStats([row({ date: '2026-11-20', total_time: 1 }), row({ date: '2026-07-01', total_time: 2 })], today);
  eq('3M/6M samma gräns som totalerna överst (LAST 3/6 MO)', [S.m3, S.m6], [1, 3]);
  const ins = fs.readFileSync(path.join(__dirname, '..', 'components/crew/CrewInsights.tsx'), 'utf8');
  eq('växeln: 3M 6M YTD 1Y TOTAL, inga svenska etiketter', [/label: '3M'[\s\S]*label: '6M'[\s\S]*label: 'YTD'[\s\S]*label: '1Y'[\s\S]*label: 'TOTAL'/.test(ins), ins.includes("'I ÅR'")], [true, false]);
  const seat = fs.readFileSync(path.join(__dirname, '..', 'components/crew/SeatPassCards.tsx'), 'utf8');
  eq('Pass = halvringen (design C), plats och pass under Profiler', [ins.includes('<PassHalfRing kinds={kinds} />'), ins.includes('PassOval'),
    ins.indexOf('<PassHalfRing') > ins.indexOf("'PROFILER'"), ins.indexOf('<SeatUpright') > ins.indexOf("'PROFILER'")], [true, false, true, true]);
  eq('procenten i sätena står upprätt (ingen rotate på procenttexten)', [/<SvgText x=\{c\.x \+ COL_W \/ 2\} y=\{COL_Y \+ 18\} textAnchor="middle"/.test(seat), /rotate\(-90[^>]*>\{`\$\{p\}%`\}/.test(seat)], [true, false]);
}

console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
process.exit(fails ? 1 : 0);
