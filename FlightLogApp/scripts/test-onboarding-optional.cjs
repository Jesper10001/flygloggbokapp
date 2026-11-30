// Test av onboardingens frivilliga import och promokoden (2026-11-30, design X3cTUw5N7V1Vwg8Zv9MUi6):
// importen öppnas ovanpå dashboarden (aldrig ovanpå betalväggen), Skip for now finns på timmarna och i importerna,
// alla vägar ut ur importen landar på dashboarden, en promokod går vidare av sig själv (även coins) när kodrutan
// stängts, och första sidan hämtar senaste uppdateringen och startar om innan man svarat på något.
// Kör: node scripts/test-onboarding-optional.cjs
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let fails = 0;
const ok = (label, cond) => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}`); };

const onb = read('components/onboarding/NewOnboarding.tsx');
const pay = read('components/onboarding/OnboardingPaywall.tsx');
const skip = read('components/onboarding/OnboardingImportSkip.tsx');
const tour = read('store/tourStore.ts');
const applied = read('components/UpdateAppliedModal.tsx');

console.log('1. Importen öppnas ovanpå dashboarden');
const iHold = onb.indexOf('holdIntroPrompt(true);'), iRep = onb.indexOf("router.replace('/(tabs)');\n      setTimeout(() => {"), iPush = onb.indexOf('navRouter.push(`${dest}?from=onboarding` as any);');
ok('frågan om rundturen hålls, dashboarden ersätter onboardingen, sedan importen ovanpå', iHold > 0 && iRep > iHold && iPush > iRep);
ok('ingen import pushas längre ovanpå onboardingen', !onb.includes('if (dest) router.push(`${dest}?from=onboarding` as any)'));
ok('frågan släpps efter överlämningen och vid fel', onb.includes('setTimeout(() => holdIntroPrompt(false), 600);') && /catch \(e\) \{[\s\S]{0,80}holdIntroPrompt\(false\);/.test(onb));
ok('maybeStartIntroTour väntar medan den hålls', /export async function maybeStartIntroTour[\s\S]{0,60}if \(introHold\) return;/.test(tour));

console.log('2. Skip for now');
ok('timmarna: riktig knapp "Skip for now", ingen "I\'ll do this later"', onb.includes("<Text style={s.skipText}>Skip for now</Text>") && !onb.includes(">I'll do this later<"));
const screens = { 'app/import/scan.tsx': 'scan', 'app/import/index.tsx': 'file', 'app/import/manual.tsx': 'totals', 'app/drone-import/index.tsx': 'file', 'app/drone-import/manual.tsx': 'totals' };
for (const [f, kind] of Object.entries(screens)) ok(`${f}: OnboardingImportSkip kind="${kind}"`, read(f).includes(`<OnboardingImportSkip kind="${kind}"`));
ok('Skip for now stänger importen (dashboarden ligger under)', skip.includes('onPress={() => router.back()}') && skip.includes("headerLeft: show ?"));
ok('allt bara när sidan öppnats från onboardingen', skip.includes("return from === 'onboarding';") && skip.includes('if (!fromOnboarding) return null;'));

console.log('3. Save landar på dashboarden');
ok('filimport och Block import (pilot) går till dashboarden via dismissAll', ['app/import/index.tsx', 'app/import/manual.tsx'].every((f) => read(f).includes("from === 'onboarding' ? leaveToDashboard() : router.back()")));
ok('leaveToDashboard = dismissAll, annars replace', /if \(router\.canDismiss\(\)\) router\.dismissAll\(\);\s*else router\.replace\('\/\(tabs\)'\);/.test(skip));
ok('skanningens Save från onboardingen: dismissAll, inte replace', /if \(getScanFromOnboarding\(\)\) setScanFromOnboarding\(false\);\s*router\.dismissAll\(\);/.test(read('app/flight/scan-review.tsx')));

console.log('4. Promokoden går vidare av sig själv');
ok('alla koder (Premium, Max, coins) går vidare efter ~1 s', pay.includes('setPromoOk(r.title);') && pay.includes('leaveTimer.current = setTimeout(() => onDone(result), 1100);') && pay.includes("r.kind === 'max' || r.kind === 'premium' ? { tier: r.kind, trialDays: 0 } : null"));
ok('coins stannar inte längre kvar med en rad', !pay.includes('else setNote(`${r.title}. ${r.body}`);'));
ok('bekräftelsen ersätter Not now, knapparna spärras medan den går vidare', pay.includes('{promoOk ? (') && pay.includes('disabled={!!busy || !!promoOk}'));
ok('timern rensas om betalväggen försvinner', pay.includes('useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);'));
ok('raden under bekräftelsen säger vart appen tar en', onb.includes("nextText={nextText} onDone={(r) => finalize(where, r)}") && onb.includes("'Taking you to the logbook scan…'"));

console.log('5. Första sidan hämtar senaste uppdateringen');
ok('kollar och hämtar på första sidan', onb.includes('await Updates.checkForUpdateAsync();') && onb.includes('if (res.isAvailable) await Updates.fetchUpdateAsync();'));
ok('startar om bara inom 12 s och innan man tryckt på något', onb.includes('if (touched.current || Date.now() - openedAt.current > 12000) return;') && onb.includes('Updates.reloadAsync()') && onb.includes('const tap = () => { touched.current = true;'));
ok('inte i förhandsvisningen, för den som lägger till en loggbok eller i dev', onb.includes('const updateOnFirstPage = !preview && !returning && !__DEV__ && Updates.isEnabled;'));
ok('ny användare får ingen "Blades was updated" direkt efter onboardingen (pilot, drönare, crew)', (onb.match(/if \(!returning\) await markCurrentUpdateSeen\(\)/g) || []).length === 2 && applied.includes('export async function markCurrentUpdateSeen()'));

console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
process.exit(fails ? 1 : 0);
