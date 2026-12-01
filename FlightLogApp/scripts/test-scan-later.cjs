// Test (2026-12-01): "Scan your whole logbook" kan sparas till senare när som helst (också från onboardingen),
// med en ruta som säger var man fortsätter, och en del kan skannas direkt ("Scan part N now").
// Kör: node scripts/test-scan-later.cjs
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0;
const ok = (label, cond) => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}`); };

const book = read('app/import/scan-book.tsx');
const scan = read('app/import/scan.tsx');
const settings = read('app/(tabs)/settings.tsx');

console.log('1. Från onboardingen till hela boken');
ok('from=onboarding följer med till hela boken', scan.includes("from === 'onboarding' ? '/import/scan-book?from=onboarding' : '/import/scan-book'"));
ok('Skip for now innan några foton lagts till', book.includes('<OnboardingImportSkip kind="scan" show={photos.length === 0} />'));

console.log('2. Nu eller senare');
ok('kortet visas så länge något är kvar att skanna', book.includes('{!allSaved && (') && book.includes('<Text style={s.cardTitle}>Now or later</Text>'));
ok('Scan part N now startar nästa del (samma som Start)', book.includes('`Scan part ${nextPart.number} now`') && book.includes('onPress={() => startPart(nextPart)}'));
ok('Save for later öppnar förklaringen', book.includes('onPress={() => setLaterOpen(true)}') && book.includes('>Save for later<'));

console.log('3. Förklaringen');
ok('säger var man fortsätter, och att vägen finns i Inställningar', book.includes('Carry on any time: Settings → Import → Logbook scan → Whole logbook.') && settings.includes("onClick={() => router.push('/import/scan')}"));
ok('nämner fotona och delarna som redan sparats', book.includes('saved on this phone') && book.includes('already in your logbook'));
ok('från onboardingen till dashboarden, annars tillbaka', book.includes('if (fromOnboarding) leaveToDashboard(); else router.back();'));
ok('rutan hinner stängas innan sidan lämnas (iOS)', book.includes('setTimeout(() => { if (fromOnboarding) leaveToDashboard(); else router.back(); }, 400);'));
ok('fotona fortsätter förberedas i bakgrunden (kön i store)', read('store/scanBookStore.ts').includes('const runQueue = async () => {'));

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
