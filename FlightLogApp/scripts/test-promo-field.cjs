// Test av promokoden i tre fält (2026-12-01, components/PromoCodeField.tsx): BLADESMAX · XXXX · XXXX och
// COINS500 · XXXX · XXXX utan att användaren skriver bindestrecken, inklistrade koder, äldre koder i en eller två
// delar, och att alla ställen där man löser in en kod använder fältet. Exempelkoderna här är påhittade.
// Kör: node scripts/test-promo-field.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'components/PromoCodeField.tsx'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
const M = { exports: {} };
new Function('module', 'exports', 'require', js)(M, M.exports, (m) => (m === 'react-native' ? { StyleSheet: { create: (x) => x, hairlineWidth: 0.5 } } : {}));
const P = M.exports;
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('1. Koden delas i tre delar');
ok('inklistrad med bindestreck', eq(P.splitPromoCode('BLADESMAX-AB12-CD34'), ['BLADESMAX', 'AB12', 'CD34']));
ok('inklistrad utan bindestreck (känt prefix)', eq(P.splitPromoCode('bladesmaxab12cd34'), ['BLADESMAX', 'AB12', 'CD34']));
ok('coins med mellanslag', eq(P.splitPromoCode('COINS500 EF56 GH78'), ['COINS500', 'EF56', 'GH78']));
ok('två delar där sista är åtta tecken', eq(P.splitPromoCode('COINS500-EF56GH78'), ['COINS500', 'EF56', 'GH78']));
ok('bara prefixet följt av bindestreck', eq(P.splitPromoCode('BLADESMAX-'), ['BLADESMAX', '', '']));
ok('en äldre kod i en del lämnas hel', eq(P.splitPromoCode('PILOTFRIEND'), ['PILOTFRIEND', '', '']));
ok('långa tankstreck och små bokstäver', eq(P.splitPromoCode(' coins500 – ef56 — gh78 '), ['COINS500', 'EF56', 'GH78']));

console.log('2. Koden som skickas');
ok('tre delar med bindestreck', P.joinPromoCode(['BLADESMAX', 'AB12', 'CD34']) === 'BLADESMAX-AB12-CD34');
ok('tomma delar lämnas utanför (äldre koder)', P.joinPromoCode(['PILOTFRIEND', '', '']) === 'PILOTFRIEND' && P.joinPromoCode(['A', 'B', '']) === 'A-B');
ok('proxyn får exakt formatet (versaler, bindestreck)', read('../proxy/src/promo.ts').includes("export const normCode = (code: string) => String(code ?? '').trim().toUpperCase();"));

console.log('3. Fältet');
ok('kända prefix hoppar vidare av sig själva', src.includes("const KNOWN_PREFIXES = ['BLADESMAX', 'COINS500'];") && src.includes('if (k && typed === k && !KNOWN_PREFIXES.some((x) => x !== k && x.startsWith(k))) focus(1);'));
ok('del två hoppar vidare efter fyra tecken', src.includes('if (typed.length >= 4) focus(2);'));
ok('backsteg i ett tomt fält går tillbaka', src.includes("e.nativeEvent.key === 'Backspace' && !parts[i] && i > 0"));
ok('bindestreck eller mellanslag delar upp koden', src.includes('if (SEP.test(text) || (i === 0 && typed.length > 12))'));
ok('platshållarna visar formatet, inga riktiga koder', src.includes("box(0, 'BLADESMAX', 1.75)") && src.includes("box(1, 'XXXX', 1)") && !/[A-Z]+-[A-Z0-9]{4}-[A-Z0-9]{4}'/.test(src.replace('BLADESMAX-XXXX-XXXX', '')));
ok('hjälptexten', src.includes('No dashes needed. Pasting the whole code works too.'));

console.log('4. Alla ställen där man löser in en kod');
ok('betalväggen (Premium-sidan)', read('app/settings/premium.tsx').includes('<PromoCodeField value={promoCode} onChange={setPromoCode} onSubmit={applyPromo}'));
ok('onboardingens betalvägg', read('components/onboarding/OnboardingPaywall.tsx').includes('<PromoCodeField value={promoCode}'));
for (const f of ['app/(tabs)/settings.tsx', 'app/(tabs)/drone-settings.tsx', 'app/(tabs)/crew-settings.tsx']) {
  const s = read(f);
  ok(`${f}: samma kodruta i stället för iOS-prompten`, s.includes('<PromoRedeemDialog visible={promoOpen}') && s.includes('setPromoOpen(true)') && !/Alert\.prompt\(\s*'Redeem promo code'/.test(s));
}

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
