// Test av delningen av en flygning med sin second pilot (services/flightShare.ts): paketet tål resan genom
// länk och fil, rollerna vänds rätt, besättningsraden i remarks tas bort, flygplanet matchas mot mottagarens
// Fleet, och skräp eller påhittade värden i en inkommande länk stoppas.
// Kör: node scripts/test-flight-share.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const src = fs.readFileSync(path.join(__dirname, '..', 'services/flightShare.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'require', js)(mod, mod.exports, () => ({}));
const S = mod.exports;

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? '  ok:' : '  FEL:', m); };

const alex = { name: 'Alex Lindqvist', initials: 'AL' };
const flight = {
  id: 77, date: '2026-10-29', aircraft_type: 'AW139', registration: 'SE-JRA', dep_place: 'ESSA', dep_utc: '12:30', arr_place: 'ESGG', arr_utc: '13:50',
  dep_place_raw: 'ESSA', arr_place_raw: 'ESGG', total_time: 1.3333, ifr: 1.3333, vfr: 0, night: 0.5, nvg: 0, flight_rules: 'IFR', flight_type: 'normal',
  stop_place: '', multi_pilot: 1.3333, single_pilot: 0, pic: 1.3333, co_pilot: 0, dual: 0, picus: 0, spic: 0, instructor: 0, ferry_pic: 0, observer: 0, relief_crew: 0,
  second_pilot: 'Sam Berg', second_pilot_role: 'COP', extra_pilots: '', landings_day: 1, landings_night: 0, takeoffs_day: 1, takeoffs_night: 0,
  tng_count: 0, app_2d: 0, app_3d: 1, holds: 0, max_fl: 90, pilot_flying: 1.3333,
  remarks: 'Flight SK123 Göteborg\nESGG ILS 21\nSIC: Sam Berg', photo_uri: 'file:///private/x.jpg', book_id: 3,
};

console.log('Paketet: länk och fil ger samma flygning tillbaka');
const p = S.buildSharePayload(flight, alex);
ok(p.f.total_time === 1.3333 && p.f.landings_day === 1 && p.f.app_3d === 1, 'tider, landningar och inflygningar följer med');
ok(!('photo_uri' in p.f) && !('book_id' in p.f) && !('id' in p.f) && !('pilot_flying' in p.f), 'foto, bok, id och pilot flying skickas inte');
const link = S.toShareLink(p);
ok(link.startsWith('https://blades-app.com/f#d=') && link.length < 1300, `webblänken är kort nog (${link.length} tecken)`);
ok(S.toAppLink(p).startsWith('blades://shared-flight?d=') && S.toAppLink(p).split('d=')[1] === link.split('#d=')[1], 'appens länk bär samma data som webblänken');
ok(/^[A-Za-z0-9_-]+$/.test(link.split('#d=')[1]), 'datadelen är ren base64url (webbsidan släpper bara igenom sådan)');
const viaLink = S.decodeSharedFlight(link);
ok(viaLink.ok && JSON.stringify(viaLink.payload) === JSON.stringify(p), 'länken läses tillbaka exakt');
const viaFile = S.decodeSharedFlight(S.toShareFileText(p));
ok(viaFile.ok && JSON.stringify(viaFile.payload) === JSON.stringify(p), 'filen läses tillbaka exakt');
ok(viaLink.payload.f.remarks.includes('Göteborg'), 'å, ä och ö klarar resan');
ok(S.shareFileName(p) === 'Blades flight ESSA-ESGG 2026-10-29.bladesflight', 'filnamnet');
ok(S.shareTitle(p).startsWith('Blades flight ESSA → ESGG, 29 Oct 2026'), 'delningsraden: ' + S.shareTitle(p));
ok(S.shareTitle({ ...p, from: { name: '', initials: '' }, f: { ...p.f, date: 'x' } }) === 'Blades flight ESSA → ESGG, x', 'delningsraden utan namn och med udda datum');

console.log('Omvända roller');
let r = S.reverseRoles(p);
ok(r.role === 'co_pilot' && !r.fi && r.secondPilotRole === 'PIC', 'PIC med SIC bredvid → mottagaren SIC, avsändaren PIC');
ok(r.remarks === 'Flight SK123 Göteborg\nESGG ILS 21', 'besättningsraden borta ur remarks, resten kvar');
r = S.reverseRoles(S.buildSharePayload({ ...flight, pic: 0, co_pilot: 1.3333, second_pilot_role: 'PIC' }, alex));
ok(r.role === 'pic' && r.secondPilotRole === 'COP', 'SIC med PIC bredvid → mottagaren PIC, avsändaren SIC');
r = S.reverseRoles(S.buildSharePayload({ ...flight, pic: 0, dual: 1.3333, second_pilot_role: 'FI' }, alex));
ok(r.role === 'pic' && r.fi && r.secondPilotRole === '', 'elev med FI bredvid → mottagaren PIC + FI');
r = S.reverseRoles(S.buildSharePayload({ ...flight, instructor: 1.3333, second_pilot_role: '' }, alex));
ok(r.role === 'dual' && r.secondPilotRole === 'FI', 'instruktör utan angiven roll bredvid → mottagaren Dual, avsändaren FI');
r = S.reverseRoles(S.buildSharePayload({ ...flight, second_pilot_role: 'PICUS' }, alex));
ok(r.role === 'picus' && r.secondPilotRole === 'PIC', 'PIC med PICUS bredvid → mottagaren PICUS');
r = S.reverseRoles(S.buildSharePayload({ ...flight, second_pilot_role: '' }, alex));
ok(r.role === 'co_pilot', 'PIC utan angiven roll bredvid → mottagaren SIC');

console.log('Formuläret till Log flight');
r = S.reverseRoles(p);
const form = S.toFormValues(p, r, 'Alex Lindqvist', { type: 'A139', registration: 'SE-JRA' });
ok(form.landings_day === '1' && form.takeoffs_day === '1' && form.app_3d === '1', 'landningar, starter och inflygningar som avsändarens');
ok(form.pilot_flying === '' && form.pic === '0' && form.co_pilot === '0', 'pilot flying tom (appen fyller i), rolltider nollade');
ok(form.second_pilot === 'Alex Lindqvist' && form.second_pilot_role === 'PIC', 'avsändaren som second pilot med sin roll');
ok(form.aircraft_type === 'A139' && form.flight_rules === 'IFR' && form.night === '0.5', 'valt flygplan, regler och natt');
const split = S.toFormValues(S.buildSharePayload({ ...flight, ifr: 0.5, vfr: 0, flight_rules: 'VFR' }, alex), r, 'x', { type: 'A', registration: 'B' });
ok(split.flight_rules === 'Y' && split.vfr === '0.83', `delad flygning får Y och resten som VFR (${split.flight_rules}, ${split.vfr})`);

console.log('Flygplanet mot mottagarens Fleet');
const fleet = [{ registration: 'SE-JRA', aircraft_type: 'A139', n: 212 }, { registration: 'SE-JRB', aircraft_type: 'A139', n: 40 }, { registration: 'SE-HEM', aircraft_type: 'H145', n: 3 }];
let m = S.matchAircraft({ type: 'A139', registration: 'se-jra' }, fleet);
ok(m.type.kind === 'exact' && m.registration.kind === 'exact', 'samma typ och registrering → ingen fråga');
m = S.matchAircraft({ type: 'AW139', registration: 'SE-JRA' }, fleet);
ok(m.registration.kind === 'exact' && m.type.kind === 'ask' && m.type.similar[0].value === 'A139' && /SE-JRA/.test(m.type.similar[0].note || '') && !m.type.sentKnown, 'annan typ på en registrering du har → din typ föreslås');
m = S.matchAircraft({ type: 'A139', registration: 'SEJRA' }, fleet);
ok(m.type.kind === 'exact' && m.registration.kind === 'ask' && m.registration.similar[0].value === 'SE-JRA', 'registrering utan bindestreck → din föreslås');
m = S.matchAircraft({ type: 'A-139', registration: 'SE-JRZ' }, fleet);
ok(m.type.kind === 'ask' && m.type.similar[0].value === 'A139' && m.registration.kind === 'ask' && m.registration.similar.map((x) => x.value).join() === 'SE-JRA,SE-JRB', 'typ skriven annorlunda och en registrering ett tecken ifrån');
m = S.matchAircraft({ type: 'A139', registration: 'SE-XYZ' }, fleet);
ok(m.type.kind === 'exact' && m.registration.kind === 'ask' && m.registration.similar.length === 0, 'ny registrering som inte liknar något → bara lägga till eller välja själv');
m = S.matchAircraft({ type: 'B738', registration: 'SE-RPA' }, fleet);
ok(m.type.kind === 'ask' && m.type.similar.length === 0 && m.registration.kind === 'ask' && m.registration.similar.length === 0, 'helt nytt flygplan → båda kan läggas till');
m = S.matchAircraft({ type: 'A109', registration: 'KILO39' }, [{ registration: 'KIL039', aircraft_type: 'A109', n: 60 }]);
ok(m.type.kind === 'exact' && m.registration.kind === 'ask' && m.registration.similar[0].value === 'KIL039', 'O och 0 räknas som samma (KILO39 / KIL039)');
m = S.matchAircraft({ type: 'A109', registration: 'SE-HEM' }, fleet);
ok(m.type.kind === 'ask' && m.type.similar[0].value === 'H145' && m.type.sentKnown === false, 'registreringen finns under en annan typ → den typen först');
const empty = S.matchAircraft({ type: 'B738', registration: 'SE-RPA' }, []);
ok(empty.type.kind === 'exact' && empty.registration.kind === 'exact', 'tom Fleet → ingen fråga');

console.log('Namnet på second pilot');
ok(S.pickSecondPilotName(alex, ['HES', 'al']) === 'al', 'mottagaren skriver redan initialerna → de används');
ok(S.pickSecondPilotName(alex, ['HES']) === 'Alex Lindqvist', 'okänd → hela namnet');
// Avsändaren väljer hur mottagaren ser dem: namn eller callsign (2026-11-27).
const me = { name: 'Alex Lindqvist', callsign: 'VIPER' };
ok(JSON.stringify(S.senderFor(me, 'callsign')) === JSON.stringify({ name: 'VIPER', initials: 'VIPER' }), 'callsign valt → callsign i namnfältet (även äldre appar visar det)');
ok(JSON.stringify(S.senderFor(me, 'name')) === JSON.stringify({ name: 'Alex Lindqvist', initials: '' }), 'namn valt → bara namnet');
ok(S.pickSecondPilotName(S.senderFor(me, 'callsign'), ['Alex Lindqvist']) === 'VIPER', 'mottagaren får callsign även om den känner namnet');
ok(S.pickSecondPilotName(S.senderFor(me, 'name'), ['VIPER']) === 'Alex Lindqvist', 'mottagaren får namnet även om den känner callsign');
ok(S.senderFor({ name: '', callsign: 'VIPER' }, 'name').name === 'VIPER', 'bara callsign i profilen → callsign');
ok(S.senderFor({ name: 'Alex Lindqvist', callsign: '' }, 'callsign').name === 'Alex Lindqvist', 'callsign valt men tomt → namnet');
const viaCs = S.decodeSharedFlight(S.toShareLink(S.buildSharePayload(flight, S.senderFor(me, 'callsign'))));
ok(viaCs.ok && viaCs.payload.from.name === 'VIPER', 'callsign tål resan genom länken');

console.log('Skräp och påhittade värden');
ok(S.decodeSharedFlight('').reason === 'empty', 'tom text');
ok(S.decodeSharedFlight('blades://shared-flight?d=%%%').ok === false, 'trasig länk');
ok(S.decodeSharedFlight('{"app":"other","kind":"flight","v":1}').reason === 'not-a-flight', 'annan app');
ok(S.decodeSharedFlight(JSON.stringify({ ...p, v: 2 })).reason === 'newer', 'nyare version');
ok(S.decodeSharedFlight(JSON.stringify({ ...p, f: { ...p.f, flight_type: 'sim' } })).reason === 'incomplete', 'simulatorpass tas inte emot');
ok(S.decodeSharedFlight(JSON.stringify({ ...p, f: { ...p.f, date: '2026-13-45' } })).reason === 'incomplete', 'omöjligt datum');
ok(S.decodeSharedFlight('x'.repeat(30000)).reason === 'unreadable', 'för stor');
const evil = S.decodeSharedFlight(JSON.stringify({ ...p, from: { name: 'A'.repeat(500) + '\u0000', initials: 7 },
  f: { ...p.f, total_time: 1, night: 500, landings_day: -3, takeoffs_day: 1e9, dep_utc: '99:99', aircraft_type: 'X'.repeat(300), remarks: 'a\u0007b\nc', second_pilot_role: 'ADMIN', extra_pilots: '[{"role":"PIC","name":"Z"},{"role":"x","name":""}]', injected: 'DROP TABLE' } }));
ok(evil.ok, 'paketet läses, men städat');
const e = evil.payload;
ok(e.from.name.length === 60 && e.from.initials === '', 'namn kapat, fel typ blir tom');
ok(e.f.night === 1 && e.f.landings_day === 0 && e.f.takeoffs_day === 99 && e.f.dep_utc === '', 'tider och antal hålls inom rimliga gränser');
ok(e.f.aircraft_type.length === 24 && e.f.remarks === 'ab\nc' && e.f.second_pilot_role === '' && !('injected' in e.f), 'text kapad, styrtecken borta, okända fält borta');
ok(e.f.extra_pilots === '[{"role":"PIC","name":"Z"}]', 'fler piloter städade');
ok(S.canShareFlight(flight) && !S.canShareFlight({ flight_type: 'sim', total_time: 2 }) && !S.canShareFlight({ flight_type: 'summary', total_time: 9 }), 'sim och summarader delas inte');

console.log('Crew-loggboken (2026-12-01): tider till närmaste 5 min, besättningen, mottagaren själv borta');
ok(S.decodeSharedFlight(S.toAppLink(p)).ok && S.decodeSharedFlight(link).ok, 'både appens länk och webblänken läses');
ok(p.f.second_pilot === 'Sam Berg', 'second pilot följer med i paketet');
ok(S.round5Min(1 + 37 / 60) === 95 && S.round5Min(1 + 38 / 60) === 100 && S.round5Min(1 / 60, true) === 5 && S.round5Min(0, true) === 0 && S.round5Min(2 / 60) === 0, 'avrundning: 1:37 → 1:35, 1:38 → 1:40, minst 5 min för en flygning');
const crewFlight = { ...flight, aircraft_type: 'UH-60M', registration: '161299', dep_place: 'ESSD', arr_place: 'ESKN', dep_place_raw: 'ESSD', arr_place_raw: 'ESKN',
  total_time: 1 + 37 / 60, night: 0.7, nvg: 0.7, landings_day: 2, landings_night: 1, second_pilot: 'Sam Lind', second_pilot_role: 'COP',
  extra_pilots: '[{"role":"PICUS","name":"Robin Ek"}]',
  remarks: 'Exercise north\nSIC: Sam Lind, PICUS: Robin Ek\nWinch operator: Kim Holm, Crew chief: Jo Falk, Rescue swimmer: Mia Ström' };
const cp = S.decodeSharedFlight(S.toShareLink(S.buildSharePayload(crewFlight, { name: 'Alex Berg', initials: 'AB' }))).payload;
const cv = S.toCrewValues(cp, { name: 'Mia Ström', callsign: 'MIA' });
ok(cv.date === '2026-10-29' && cv.type === 'UH-60M' && cv.reg === '161299' && cv.dep === 'ESSD' && cv.arr === 'ESKN', 'datum, typ, registrering, avgång och ankomst');
ok(cv.min === 95 && cv.nightMin === 40 && cv.nvgMin === 40, `flygtid 1:35, natt och NVG 0:40 (${cv.min}/${cv.nightMin}/${cv.nvgMin})`);
ok(cv.ld_day === 2 && cv.ld_night === 1, 'landningar dag 2, mörker 1');
const crewStr = cv.crew.map((c) => `${c.seat}:${c.name}`).join(', ');
ok(crewStr === 'PIC:Alex Berg, SIC:Sam Lind, SIC:Robin Ek, HOIST:Kim Holm, MS:Jo Falk', 'besättningen: ' + crewStr);
ok(!cv.crew.some((c) => c.name === 'Mia Ström'), 'mottagaren själv (namnet) tas bort');
ok(!S.toCrewValues(cp, { name: '', callsign: 'kim holm' }).crew.some((c) => c.name === 'Kim Holm'), 'mottagaren själv (callsign, oavsett skiftläge) tas bort');
const longNight = S.toCrewValues({ ...cp, f: { ...cp.f, total_time: 0.5, night: 0.9 } }, { name: '', callsign: '' });
ok(longNight.min === 30 && longNight.nightMin === 30, 'natt aldrig längre än flygtiden');
const coSender = S.toCrewValues({ ...cp, f: { ...cp.f, pic: 0, co_pilot: cp.f.total_time, second_pilot_role: '' } }, { name: '', callsign: '' });
ok(coSender.crew[0].seat === 'SIC' && coSender.crew[1].seat === 'PIC', 'avsändaren som SIC → second pilot blir PIC');
ok(S.cabinCrewFromRemarks('Note: bring water\nHEMS operator: Lo Berg, Loadmaster: Ann Ek').map((c) => c.seat + ':' + c.name).join('|') === 'MED:Lo Berg|:Ann Ek', 'cabin crew: HEMS → MED, Loadmaster utan roll, fritext rörs inte');
ok(S.crewDuplicate(cv, [{ date: '2026-10-29', dep_place: 'essd', arr_place: 'ESKN', total_time: 1.5 }]) && !S.crewDuplicate(cv, [{ date: '2026-10-29', dep_place: 'ESSD', arr_place: 'ESKN', total_time: 2 }]), 'dubblett: samma datum och rutt, högst 10 min ifrån');

console.log(fails === 0 ? '\n---- inga fel' : `\n---- ${fails} FEL`);
process.exit(fails ? 1 : 0);
