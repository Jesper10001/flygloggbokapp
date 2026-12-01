// Test (2026-12-01, bygge 20/21): filer öppnas direkt i Blades — en delad flygning (.bladesflight) eller en hel
// loggbok (.bladeslogbook) från Meddelanden, Mail, AirDrop eller Filer, utan omvägen via Inställningar.
// Kör: node scripts/test-open-file.cjs
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const transpile = (f, req) => {
  const js = ts.transpileModule(read(f), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  const M = { exports: {} };
  new Function('module', 'exports', 'require', js)(M, M.exports, req);
  return M.exports;
};
let fails = 0;
const ok = (label, cond, info = '') => { if (!cond) fails++; console.log(`  ${cond ? 'ok' : 'FEL'}: ${label}${cond || !info ? '' : ` → ${info}`}`); };

console.log('1. iOS vet att Blades äger filtyperna (app.json, nytt bygge)');
const ios = JSON.parse(read('app.json')).expo.ios.infoPlist;
const docs = ios.CFBundleDocumentTypes || [];
const types = ios.UTExportedTypeDeclarations || [];
const ext = (id) => (types.find((t) => t.UTTypeIdentifier === id)?.UTTypeTagSpecification?.['public.filename-extension'] || []);
ok('dokumenttyperna Blades flight och Blades logbook, Blades som ägare', docs.length === 2 && docs.every((d) => d.LSHandlerRank === 'Owner') && docs.some((d) => d.LSItemContentTypes.includes('com.blades.jointlogbook.flight')) && docs.some((d) => d.LSItemContentTypes.includes('com.blades.jointlogbook.logbook')));
ok('filändelserna bladesflight och bladeslogbook', ext('com.blades.jointlogbook.flight')[0] === 'bladesflight' && ext('com.blades.jointlogbook.logbook')[0] === 'bladeslogbook');
ok('filerna visas som Blades-filer (inte som JSON-text)', types.every((t) => !t.UTTypeConformsTo.includes('public.json') && t.UTTypeConformsTo.includes('public.data')));
ok('iOS kopierar filen till appen', ios.LSSupportsOpeningDocumentsInPlace === false);
ok('filnamnen har ändelserna', read('services/flightShare.ts').includes("export const SHARE_FILE_EXT = 'bladesflight';") && read('services/logbookPackage.ts').includes("export const LOGBOOK_FILE_EXT = 'bladeslogbook';"));

console.log('2. Adressen från iOS');
const NI = transpile('app/+native-intent.tsx', () => ({}));
const f = 'file:///private/var/mobile/Containers/Data/Application/X/Documents/Inbox/Blades%20logbook%20-%20Anna.bladeslogbook';
ok('appen igång: till open-file med adressen', NI.redirectSystemPath({ path: f, initial: false }) === `/open-file?uri=${encodeURIComponent(f)}`);
ok('kallstart: startsidan, filen öppnas när databasen är klar', NI.redirectSystemPath({ path: f, initial: true }) === '/');
ok('andra länkar som förut', NI.redirectSystemPath({ path: 'blades://shared-flight?d=abc', initial: false }) === 'blades://shared-flight?d=abc');
console.log('2b. Universal links för delade flygningar');
ok('appen hör till blades-app.com', JSON.parse(read('app.json')).expo.ios.associatedDomains.includes('applinks:blades-app.com'));
const aasa = JSON.parse(fs.readFileSync(path.join(ROOT, '../website-v5/.well-known/apple-app-site-association'), 'utf8'));
ok('hemsidans fil: bara /f, rätt app', aasa.applinks.details[0].appIDs[0] === '8KLT4DPJ55.com.blades.jointlogbook' && aasa.applinks.details[0].components[0]['/'] === '/f');
ok('filen serveras som JSON', fs.readFileSync(path.join(ROOT, '../website-v5/_headers'), 'utf8').includes('/.well-known/apple-app-site-association\n  Content-Type: application/json'));
ok('webblänken öppnar flygningens mottagarskärm', NI.redirectSystemPath({ path: 'https://blades-app.com/f#d=eyJ2Ijox', initial: false }) === '/shared-flight?d=eyJ2Ijox');
ok('kallstart: startsidan, länken öppnas när databasen är klar', NI.redirectSystemPath({ path: 'https://blades-app.com/f#d=eyJ2Ijox', initial: true }) === '/' && read('app/_layout.tsx').includes('/^https?:\\/\\/(www\\.)?blades-app\\.com\\/f\\b/i.test(first)'));
ok('andra sidor på hemsidan berörs inte', NI.redirectSystemPath({ path: 'https://blades-app.com/faq', initial: false }) === 'https://blades-app.com/faq');
const lay = read('app/_layout.tsx');
ok('kallstart: filen öppnas ovanpå startsidan, eller sparas före onboardingen', lay.includes('if (first && isFileUrl(first)) {') && lay.includes('if (!onboarded) { await savePendingOpenFile(first); return; }') && lay.includes('router.push(openFileRoute(first) as any)'));
ok('open-file finns i navigatorn', lay.includes('<Stack.Screen name="open-file"'));
for (const d of ['app/(tabs)/index.tsx', 'app/(tabs)/crew-dashboard.tsx']) {
  ok(`${d}: en fil från före onboardingen öppnas först`, read(d).includes('takePendingOpenFile().then((u) => { if (u) router.push(openFileRoute(u) as any); else maybeStartIntroTour('));
}

console.log('3. Filen läses och går till rätt mottagare');
let pendingLogbook = null, pendingFlight = null;
const OF = transpile('services/openFile.ts', (m) => {
  if (m === './logbookPackage') return { parseLogbookPackage: (t) => (t.includes('"blades-logbook"') ? { title: 'Anna' } : null) };
  if (m === './flightShare') return { decodeSharedFlight: (t) => (t.includes('"flight"') ? { ok: true, payload: { f: 1 } } : { ok: false, reason: 'not-a-flight' }) };
  if (m === './logbookShare') return { useLogbookReceiveStore: { getState: () => ({ setPending: (p) => { pendingLogbook = p; } }) } };
  if (m === '../store/sharedFlightStore') return { useSharedFlightStore: { getState: () => ({ setPending: (p) => { pendingFlight = p; } }) } };
  return {};
});
ok('en hel loggbok → loggbokens mottagarskärm', OF.routeForText('{"format":"blades-logbook"}').route === '/logbook-receive' && pendingLogbook?.title === 'Anna');
ok('en flygning → flygningens mottagarskärm', OF.routeForText('{"flight":1}').route === '/shared-flight' && pendingFlight?.f === 1);
ok('något annat → ett besked', OF.routeForText('hej').route === '/shared-flight?problem=not-a-flight');
ok('kopian i Inbox tas bort efteråt', read('services/openFile.ts').includes("if (/\\/Inbox\\//.test(uri)) FileSystem.deleteAsync(uri, { idempotent: true })"));
ok('en mottagen loggbok ersätter introduktionsrundturen', read('app/logbook-receive.tsx').includes('clearIntroTourPending().catch(() => {});'));

console.log(fails ? `\n${fails} FEL` : '\nAllt ok');
process.exit(fails ? 1 : 0);
