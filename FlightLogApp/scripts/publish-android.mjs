// Android-filen (bara crew, kanal android-crew) får samma kod som App Store-versionen (production), utan att grenarna
// blandas: grenen android-crew innehåller bara sin byggprofil i eas.json. Den lånas tillfälligt in i main när
// fingeravtrycket jämförs och när paketet laddas upp, och main:s eas.json läggs alltid tillbaka (även vid fel och Ctrl-C).
//
//   Körs automatiskt av:  node scripts/publish-update.mjs production        (hoppa över med --no-android)
//   Fristående:           node scripts/publish-android.mjs [--dry-run]
//       → publicerar koden som ligger på production (App Store) till Android, t.ex. om Android-steget
//         misslyckades efter att iPhone-uppdateringen gått ut.
//
// Paketet byggs från arbetskatalogen, så den måste vara exakt den commit som production-uppdateringen kom från.
// Samma kontroller som iPhone-paketet i publish-update.mjs: inga nycklar, proxy och Sentry med, källkartor till Sentry.
// Kräver de inbyggda delarna ett nytt Android-bygge (annat fingeravtryck) avbryts det innan något publiceras.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRANCH = 'android-crew'; // git-gren, byggprofil, EAS-kanal och EAS-gren heter likadant
const easPath = path.join(root, 'eas.json');
// Under dist/ (står redan i .gitignore). .gitignore ingår i fingeravtrycket och får därför inte ändras för det här.
const out = path.join(root, 'dist', 'android-update');

// main:s eas.json medan Android-profilen är inlånad. Läggs tillbaka i finally och vid avslut/avbrott.
let borrowed = null;
const restoreEas = () => {
  if (borrowed !== null) { writeFileSync(easPath, borrowed); borrowed = null; }
};
process.on('exit', () => { restoreEas(); rmSync(out, { recursive: true, force: true }); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));

const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
const npx = (args, { env = process.env, capture = false } = {}) => {
  const r = spawnSync('npx', args, {
    cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  return r;
};
const npxOk = (args, opts) => {
  const r = npx(args, opts);
  if (r.status !== 0) throw new Error(`npx ${args.slice(0, 2).join(' ')} misslyckades`);
  return r.stdout ?? '';
};

// eas-cli skriver ibland en rad text före JSON trots --json (t.ex. "Environment variables … loaded"). JSON börjar på
// första rad som inleds med { eller [.
const parseJson = (s) => {
  const i = (s ?? '').search(/^[[{]/m);
  return i < 0 ? null : JSON.parse(s.slice(i));
};

function withAndroidEas(androidEas, fn) {
  borrowed = readFileSync(easPath, 'utf8');
  writeFileSync(easPath, androidEas);
  try { return fn(); } finally { restoreEas(); }
}

/** Commit och meddelande för en uppdateringsgrupp (production behåller preview-gruppens commit vid ompublicering). */
export function groupInfo(group) {
  const r = npx(['eas-cli', 'update:view', group, '--json'], { capture: true }); // update:view saknar --non-interactive
  const text = r.stdout ?? '';
  return {
    commit: text.match(/"gitCommitHash":\s*"([0-9a-f]{40})"/)?.[1] ?? null,
    message: text.match(/"message":\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? '',
  };
}

/**
 * Förbereder Android-uppdateringen för en commit: koden, Android-filens fingeravtryck och paketet kontrolleras.
 * Inget laddas upp här — kastar ett fel med förklaring om något inte stämmer. Returnerar upload(message).
 */
export function prepareAndroid(commit, { notesId = null } = {}) {
  const androidEas = git(['show', `${BRANCH}:FlightLogApp/eas.json`]).stdout;
  if (!androidEas) throw new Error(`hittade inte eas.json på grenen ${BRANCH}.`);
  const buildEnv = JSON.parse(androidEas).build?.[BRANCH]?.env;
  if (!buildEnv) throw new Error(`grenen ${BRANCH} saknar byggprofilen ${BRANCH} i eas.json.`);

  // 1. Arbetskatalogen ska vara exakt den kod som App Store-uppdateringen byggdes från.
  if (!commit) throw new Error('uppdateringen saknar commit, så det går inte att veta vilken kod Android ska få.');
  const short = commit.slice(0, 7);
  if (git(['cat-file', '-e', `${commit}^{commit}`]).status !== 0) throw new Error(`commit ${short} finns inte i det här repot.`);
  // scripts/ följer inte med i appen och får skilja sig (t.ex. en nyare version av det här skriptet).
  if (git(['diff', '--quiet', commit, '--', '.', ':(exclude)scripts']).status !== 0) {
    throw new Error(`koden här skiljer sig från ${short}, som App Store-uppdateringen byggdes från. Committa eller lägg undan ändringarna och stå på ${short} (git status, git log).`);
  }
  // Expo Router tar med alla filer i app/, även ocommittade.
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', 'app']).stdout.trim();
  if (untracked) throw new Error(`det finns ocommittade filer i app/ som skulle följa med:\n  ${untracked.split('\n').join('\n  ')}`);

  // 2. Senaste Android-filen och dess fingeravtryck (de inbyggda delarna) mot koden här.
  const list = npx(['eas-cli', 'build:list', '--platform', 'android', '--build-profile', BRANCH, '--status', 'finished',
    '--limit', '1', '--json', '--non-interactive'], { capture: true });
  let build;
  try { build = parseJson(list.stdout)?.[0]; } catch { build = null; }
  if (!build?.id) throw new Error(`hittade inget färdigt Android-bygge med profilen ${BRANCH}.`);
  const fp = withAndroidEas(androidEas, () => npx(['eas-cli', 'fingerprint:compare', '--build-id', build.id,
    '--environment', 'production', '--json', '--non-interactive'], { capture: true }));
  let hashes;
  try { const d = parseJson(fp.stdout); hashes = [d?.fingerprint1?.hash, d?.fingerprint2?.hash]; } catch { hashes = null; }
  if (!hashes?.[0] || !hashes[1]) throw new Error('kunde inte jämföra fingeravtrycket mot Android-filen.');
  if (hashes[0] !== hashes[1]) {
    throw new Error(`de inbyggda delarna har ändrats sedan Android-filen byggdes (${build.id.slice(0, 8)}), så uppdateringen skulle inte nå den. Det behövs ett nytt Android-bygge från grenen ${BRANCH} först.`);
  }
  const runtime = build.runtime?.version ?? hashes[0];

  // 3. Paketet: Android-profilens env, inget ur .env eller skalet.
  const env = { ...process.env, ...buildEnv, EXPO_NO_DOTENV: '1', NODE_ENV: 'production' };
  for (const k of Object.keys(env)) if (k.startsWith('EXPO_PUBLIC_') && !(k in buildEnv)) delete env[k];
  rmSync(out, { recursive: true, force: true });
  npxOk(['expo', 'export', '--platform', 'android', '--output-dir', out, '--source-maps', '--clear'], { env });

  const bundles = [];
  const maps = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.map')) maps.push(p);
      else if (/\.(hbc|js)$/.test(name)) bundles.push(p);
    }
  };
  walk(out);
  if (!bundles.length || !existsSync(path.join(out, 'metadata.json'))) throw new Error('exporten saknar JS-paket eller metadata.json.');
  const text = bundles.map((f) => readFileSync(f).toString('latin1')).join('\n');
  const mapText = maps.map((f) => readFileSync(f).toString('latin1')).join('\n');
  const leaks = [
    [/sk-ant-[A-Za-z0-9_-]{8,}/, 'en Anthropic-nyckel'],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'en privat nyckel'],
  ].filter(([re]) => re.test(text) || re.test(mapText)).map(([, what]) => what);
  const dotenv = path.join(root, '.env');
  if (existsSync(dotenv)) {
    const publicValues = new Set(Object.values(buildEnv));
    for (const line of readFileSync(dotenv, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
      if (value.length >= 12 && !publicValues.has(value) && (text.includes(value) || mapText.includes(value))) leaks.push(`värdet av ${m[1]} ur .env`);
    }
  }
  if (leaks.length) throw new Error(`paketet innehåller ${leaks.join(' och ')}.`);
  const host = (u) => { try { return new URL(u).host; } catch { return ''; } };
  const notesEntry = notesId == null ? null
    : (JSON.parse(readFileSync(path.join(root, 'constants', 'updateNotes.json'), 'utf8')).updates ?? []).find((e) => e.id === notesId);
  const missing = [
    [host(buildEnv.EXPO_PUBLIC_PROXY_URL), 'proxyadressen'],
    [host(buildEnv.EXPO_PUBLIC_SENTRY_DSN), 'Sentry-adressen'],
    ...(notesEntry?.notes?.[0] ? [[notesEntry.notes[0], `raderna ur updateNotes.json (post ${notesId})`]] : []),
  ].filter(([v]) => !v || !text.includes(v)).map(([, what]) => what);
  if (missing.length) throw new Error(`paketet saknar ${missing.join(', ')}.`);
  console.log(`\nAndroid-kontroll OK: koden = ${short}, fingeravtrycket stämmer med Android-filen ${build.id.slice(0, 8)}, ${bundles.length} paket och ${maps.length} källkartor, inga nycklar.`);
  if (build.expirationDate) {
    const days = Math.floor((Date.parse(build.expirationDate) - Date.now()) / 86400000);
    if (days <= 14) console.log(`Obs: nedladdningslänken till Android-filen går ut ${build.expirationDate.slice(0, 10)}. De som redan installerat påverkas inte.`);
  }

  return {
    runtime,
    upload(message) {
      // EAS_NO_VCS: den inlånade eas.json gör arbetskatalogen "smutsig", och eas.json kräver annars en ren commit.
      withAndroidEas(androidEas, () => npxOk(['eas-cli', 'update', '--branch', BRANCH, '--message', message, '--platform', 'android',
        '--environment', 'production', '--skip-bundler', '--input-dir', out, '--non-interactive'], { env: { ...env, EAS_NO_VCS: '1' } }));
      // Källkartor till Sentry (samma projekt som iPhone). Ett fel här stoppar inget — kraschen syns då utan fil och rad.
      const sentryPlugin = (JSON.parse(readFileSync(path.join(root, 'app.json'), 'utf8')).expo?.plugins ?? [])
        .find((p) => Array.isArray(p) && p[0] === '@sentry/react-native')?.[1] ?? {};
      const up = maps.length ? spawnSync('npx', ['eas-cli', 'env:exec', 'production',
        `npx sentry-expo-upload-sourcemaps ${path.relative(root, out)}`, '--non-interactive'], {
        cwd: root, stdio: 'inherit',
        env: { ...env, SENTRY_ORG: sentryPlugin.organization, SENTRY_PROJECT: sentryPlugin.project, SENTRY_URL: sentryPlugin.url },
      }) : { status: 1 };
      if (up.status !== 0) console.warn('\nVarning: Android-källkartorna kom inte fram till Sentry. Uppdateringen fungerar, men krascher visas utan fil och rad.');
      rmSync(out, { recursive: true, force: true });
    },
  };
}

// Fristående: koden som ligger på production (App Store) till Android.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes('--dry-run');
  const latest = npx(['eas-cli', 'update:list', '--branch', 'production', '--limit', '1', '--json', '--non-interactive'], { capture: true });
  const group = (latest.stdout ?? '').match(/"group":\s*"([0-9a-f-]{36})"/)?.[1];
  if (!group) { console.error('Hittade ingen uppdatering på production.'); process.exit(1); }
  const info = groupInfo(group);
  const notesId = Number(info.message.match(/\[notes (\d+)\]/)?.[1] ?? NaN);
  console.log(`Android får production-gruppen ${group} (commit ${info.commit?.slice(0, 7) ?? '?'}).`);
  let android;
  try { android = prepareAndroid(info.commit, { notesId: Number.isFinite(notesId) ? notesId : null }); }
  catch (e) { console.error(`\nAvbrutet, inget publicerat: Android ${e.message}`); process.exit(1); }
  if (dryRun) { console.log('Torrkörning: inget laddades upp.'); process.exit(0); }
  try { android.upload(`Android: ${info.message || 'samma som production'} (${group.slice(0, 8)})`); }
  catch (e) { console.error(`\nAndroid-uppladdningen misslyckades: ${e.message}`); process.exit(1); }
  console.log(`\nKlart: Android-filen får uppdateringen (runtime ${android.runtime.slice(0, 8)}) nästa gång appen startar med nät.`);
}
