// Test av "Manage app data" (db/appData wipeLogbookPart): en radering tar bara EN loggbok (pilot, drönare eller crew)
// och lämnar de andra två, profilen, inställningarna och onboardingen (has_onboarded) orörda.
// Kör appens riktiga databaskod (db/database.ts initializeDatabase) mot riktig SQLite (node:sqlite, Node 22.5+).
// Kör: node scripts/test-wipe-logbook.cjs
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..');
const stub = () => new Proxy(function () {}, { get: (t, k) => (k === 'documentDirectory' ? '/tmp/' : stub()), apply: () => undefined });
const transpile = (file) => ts.transpileModule(fs.readFileSync(path.join(ROOT, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function adapter(d) {
  const p = (a) => (Array.isArray(a) ? a : a == null ? [] : [a]).map((v) => (v === undefined ? null : v));
  return {
    execAsync: async (sql) => { d.exec(sql); },
    runAsync: async (sql, params) => { const r = d.prepare(sql).run(...p(params)); return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) }; },
    getFirstAsync: async (sql, params) => d.prepare(sql).get(...p(params)) ?? null,
    getAllAsync: async (sql, params) => d.prepare(sql).all(...p(params)),
    withTransactionAsync: async (fn) => { d.exec('BEGIN'); try { await fn(); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; } },
  };
}
const initMod = { exports: {} };
new Function('exports', 'require', 'module', transpile('db/database.ts') + '\nmodule.exports.__init = initializeDatabase;')(initMod.exports, () => stub(), initMod);

let current = null;
const appMod = { exports: {} };
new Function('exports', 'require', 'module', transpile('db/appData.ts'))(appMod.exports, (m) => (m === './database' ? { getDatabase: async () => current } : stub()), appMod);
const { wipeLogbookPart, getUserDataInventory } = appMod.exports;

const tables = (d) => d.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map((r) => r.name);
const cols = (d, t) => d.prepare(`PRAGMA table_info(${t})`).all();
const count = (d, t, where = '') => d.prepare(`SELECT COUNT(*) c FROM ${t} ${where}`).get().c;

// Varje tabell får 3 rader; bulk_edits och logbook_books får rader för båda lägena/sorterna.
function seed(d) {
  d.exec('PRAGMA foreign_keys = OFF');
  for (const t of tables(d)) {
    const cs = cols(d, t).filter((c) => !(c.pk && /INT/i.test(c.type)));
    for (let i = 1; i <= 3; i++) {
      const vals = cs.map((c) => (/INT/i.test(c.type) ? i + 1 : /REAL|NUM|FLOAT|DOUB/i.test(c.type) ? i + 0.25 : `v_${c.name}_${i}`));
      try { d.prepare(`INSERT INTO ${t} (${cs.map((c) => `"${c.name}"`).join(',')}) VALUES (${cs.map(() => '?').join(',')})`).run(...vals); } catch { /* unik nyckel o.d. */ }
    }
  }
  d.exec("UPDATE bulk_edits SET mode = CASE id WHEN 1 THEN 'pilot' ELSE 'drone' END");
  d.exec("UPDATE bulk_edit_changes SET edit_id = id");
  d.exec("UPDATE logbook_books SET kind = CASE id WHEN 1 THEN 'paper' WHEN 2 THEN 'digital' ELSE 'drone' END");
  d.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('has_onboarded', '1'), ('profile_first_name', 'Test')");
  d.exec("UPDATE icao_airports SET custom = 1 WHERE rowid IN (SELECT rowid FROM icao_airports LIMIT 1)");
  d.exec('PRAGMA foreign_keys = ON');
}

let fails = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`  ${ok ? 'ok' : 'FEL'}: ${label}${ok ? '' : ` → ${JSON.stringify(got)}, väntat ${JSON.stringify(want)}`}`);
};

const OWN = {
  pilot: ['flights', 'flight_photos', 'audit_log', 'aircraft_registry', 'aircraft_aliases', 'custom_templates', 'scan_summaries', 'ocr_learned'],
  drone: ['drone_flights', 'drone_registry', 'drone_certificates'],
  crew: ['crew_flights', 'crew_aircraft', 'crew_audit_log'],
};

(async () => {
  for (const part of ['pilot', 'drone', 'crew']) {
    console.log(`Radera ${part}`);
    const d = new DatabaseSync(':memory:');
    current = adapter(d);
    await initMod.exports.__init(current);
    seed(d);
    const before = Object.fromEntries(tables(d).map((t) => [t, count(d, t)]));
    const inv = await getUserDataInventory();
    eq('inventeringen räknar drönarböcker för sig', [inv.logbooks, inv.droneBooks], [2, 1]);
    await wipeLogbookPart(part);
    const after = Object.fromEntries(tables(d).map((t) => [t, count(d, t)]));
    eq('loggbokens egna tabeller är tomma', OWN[part].filter((t) => t in after).map((t) => after[t]), OWN[part].filter((t) => t in after).map(() => 0));
    const others = Object.entries(OWN).filter(([k]) => k !== part).flatMap(([, ts]) => ts).filter((t) => t in after);
    eq('de andra loggböckernas tabeller är orörda', others.map((t) => after[t]), others.map((t) => before[t]));
    const shared = ['settings', 'favorite_airports', 'icao_airports'].filter((t) => t in after);
    eq('delade tabeller (inställningar, favoriter, platser) är orörda', shared.map((t) => after[t]), shared.map((t) => before[t]));
    eq('onboardingen och profilen finns kvar', [d.prepare("SELECT value FROM settings WHERE key='has_onboarded'").get()?.value, d.prepare("SELECT value FROM settings WHERE key='profile_first_name'").get()?.value], ['1', 'Test']);
    const books = d.prepare('SELECT kind FROM logbook_books ORDER BY id').all().map((r) => r.kind);
    eq('böckerna', books, part === 'pilot' ? ['drone'] : part === 'drone' ? ['paper', 'digital'] : ['paper', 'digital', 'drone']);
    const modes = d.prepare('SELECT mode FROM bulk_edits ORDER BY id').all().map((r) => r.mode);
    eq('ändringshistoriken för många flygningar', modes, part === 'pilot' ? ['drone', 'drone'] : part === 'drone' ? ['pilot'] : ['pilot', 'drone', 'drone']);
    eq('ändringsraderna följer sin ändring', count(d, 'bulk_edit_changes'), part === 'pilot' ? 2 : part === 'drone' ? 1 : 3);
    eq('databasen är hel', d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  }
  console.log(fails ? `\n${fails} FEL` : '\nAlla tester gick igenom');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
