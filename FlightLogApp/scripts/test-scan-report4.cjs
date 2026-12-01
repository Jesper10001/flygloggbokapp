// Test av åtgärderna efter Dev scan-rapport 4 (2026-12-01, p. 58–59): en tid Claude tvekade om som ligger mer än
// 0.3 h från flygtiden frågas även när totaltiden är bekräftad (rad 9: 00:22 → 01:02 med 1.7 h, förslaget 23:22),
// "Unclear digits" på en tid som stämmer (rad 10: 08:52) och "5 or 8" på en totaltid som klockslagen bekräftar
// (rad 1: 1.5) blir inga frågor, och Send photos i Dev scan. Ringen på linjerna: scripts/test-scan-lines.cjs.
// Kör: node scripts/test-scan-report4.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'services/scanIssueRules.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const M = { exports: {} };
new Function('module', 'exports', 'require', js)(M, M.exports, () => ({}));
const R = M.exports;
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };

// Raderna ur rapporten.
const r1 = { dep_utc: '09:36', arr_utc: '11:08', total_time: '1.5' };
const r9 = { dep_utc: '00:22', arr_utc: '01:02', total_time: '1.7' };
const r10 = { dep_utc: '08:52', arr_utc: '10:32', total_time: '1.6' };
const r11 = { dep_utc: '08:00', arr_utc: '09:37', total_time: '1.5' };

console.log('1. Rad 9: tiden Claude tvekade om och som ligger en timme fel');
ok('avståndet till flygtiden: 1.03 h (mer än 0.3)', Math.abs(R.clockGap(r9) - 1.033) < 0.01, String(R.clockGap(r9)));
ok('rad 11 (08:00–09:37, 1.5 h) ligger inom 0.3 h → ingen fråga', R.clockGap(r11) < 0.3);
ok('förslaget behåller minuterna: 23:22', JSON.stringify(R.hourFixes('dep_utc', r9)) === '["23:22"]', JSON.stringify(R.hourFixes('dep_utc', r9)));
ok('ankomsten: samma minuter, timmen som stämmer', JSON.stringify(R.hourFixes('arr_utc', { dep_utc: '09:31', arr_utc: '01:11', total_time: '1.7' })) === '["11:11"]');
ok('ingen timme stämmer → inget sådant förslag', R.hourFixes('dep_utc', { dep_utc: '10:00', arr_utc: '10:40', total_time: '1.3' }).length === 0);
ok('över midnatt: 23:22 → 01:02 är 1.7 h', Math.abs(R.clockSpan('23:22', '01:02') - 1.667) < 0.01);
ok('"Overwritten digits" utan alternativ avgör inte rad 9', !R.timeDoubtSettled('dep_utc', r9, 'Overwritten digits', true));
const rv = read('app/flight/scan-review.tsx');
ok('frågan ställs bara när totaltiden är bekräftad, Claude tvekade (< 0.7) och avståndet är över 0.3 h',
  rv.includes('if (!corroborated || !((fi.confidence ?? 0) < 0.7 || fi.read_as) || gap == null || gap <= 0.3) continue;'));
ok('förslagen: samma minuter först, sedan uträknat (högst tre)', rv.includes('const vals = [...new Set([...fixes, ...(computed ? [computed] : [])])].filter((v) => v && v !== cur).slice(0, 3);'));
ok('texten säger vad som inte går ihop', rv.includes('Departure ${d.dep_utc} to arrival ${d.arr_utc} is ${span != null ? span.toFixed(1) : \'?\'} h, but the flight time is ${totalW} h.${fixes.length ? ` ${fixes[0]} would match it.` : \'\'}'));
ok('utan bekräftad totaltid frågar "Times don\'t add up" som förut', rv.includes('if (d.time_mismatch && !addFits && !corroborated) {'));

console.log('2. Rad 10: "Unclear digits" på en tid som stämmer');
ok('08:52 med ankomst 10:32 och 1.6 h → ingen fråga', R.timeDoubtSettled('dep_utc', r10, 'Unclear digits', true));
ok('bara när den andra tiden och flygtiden är säkra (annars frågas den)', !R.timeDoubtSettled('dep_utc', r10, 'Unclear digits', false));
ok('Claudes eget förslag räknas som alternativ', !R.timeDoubtSettled('dep_utc', r10, 'Unclear digits 08:56', true));
ok('tidigare fall som förut: "Doesn\'t match total time" står kvar', !R.timeDoubtSettled('arr_utc', { dep_utc: '08:06', arr_utc: '10:09', total_time: '1.5' }, "Doesn't match total time", true));
ok('appen avgör "säker" ur Claudes osäkerheter på raden', rv.includes("const sureOf = (f: string) => !(d.field_issues ?? []).some((x) => x.field === f && ((x.confidence ?? 0) < 0.7 || !!x.read_as));")
  && rv.includes("sureOf(fi.field === 'dep_utc' ? 'arr_utc' : 'dep_utc') && sureOf('total_time'))) continue;"));

console.log('3. Rad 1: totaltiden "5 or 8"');
ok('1.5 stämmer med 09:36–11:08 (1.53 h), 1.8 gör det inte → ingen fråga', R.totalDoubtSettled(r1, 'Overwritten digit, 5 or 8'));
ok('båda alternativen stämmer → frågan står kvar', !R.totalDoubtSettled({ dep_utc: '09:36', arr_utc: '11:09', total_time: '1.5' }, 'Could be 1.5 or 1.6'));
ok('klockslagen stämmer inte → frågan står kvar', !R.totalDoubtSettled({ dep_utc: '09:36', arr_utc: '11:30', total_time: '1.5' }, 'Overwritten digit, 5 or 8'));
ok('utan alternativ räcker det att klockslagen stämmer', R.totalDoubtSettled(r1, 'Overwritten digit'));
ok('utan klockslag → frågan står kvar', !R.totalDoubtSettled({ total_time: '1.5' }, 'Overwritten digit, 5 or 8'));
ok('decimalkomma i texten', !R.totalDoubtSettled({ dep_utc: '09:36', arr_utc: '11:09', total_time: '1.5' }, 'maybe 1,6'));
ok('i appen: bara när klockslagen själva är säkra, inte simulatorpass', rv.includes("if (fi.field === 'total_time' && !fi.read_as && d.flight_type !== 'sim' && sureOf('dep_utc') && sureOf('arr_utc')")
  && rv.includes('&& totalDoubtSettled(d as any, doubtText)) continue;'));

console.log('4. Send photos i Dev scan');
const fin = read('components/scan/DevScanFinish.tsx');
ok('fotona i en PDF, en sida per uppslag, bilden orörd', fin.includes('const doc = await PDFDocument.create();') && fin.includes("b64.startsWith('iVBOR') ? await doc.embedPng(b64) : await doc.embedJpg(b64)")
  && fin.includes('page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });'));
ok('uppslagets namn i hörnet (s1 p.58-59)', fin.includes('page.drawText(ph.label,') && rv.includes('label: `s${i + 1}${pg.pageNumbers.left != null ?'));
ok('knappen med antalet foton', fin.includes("`Send photos (${photos.length})`") && rv.includes('photos={pages.map((pg, i) => ({ uri: pg.uri,'));
ok('fel visas, knappen låst medan filen görs', fin.includes('disabled={photoBusy}') && fin.includes(`Alert.alert("Couldn't make the file"`));

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
