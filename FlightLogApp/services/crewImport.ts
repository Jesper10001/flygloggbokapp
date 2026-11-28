// Smart import för crew-loggboken (2026-11-27): CSV eller Excel (alla flikar) → AI:n beskriver filens layout utifrån
// ett utdrag → tolkningsmotorn (services/crewImportEngine.ts) läser alla rader på enheten. Samma upplägg som pilotens
// och drönarens import: AI:n ser bara ett litet urval rader, aldrig hela filen, och inget sparas före Save.
//
// Säkerhetsnät: igenkänningen på enheten (Flygtidsuppföljning och kända kolumnnamn) körs alltid också. Den som ger
// bäst resultat används: flest flikar vars egen summa stämmer, sedan flest pass. Saknas AI (inget samtycke, slut på
// coins, inget nät, Android utan coins) används igenkänningen ensam, och importen fungerar som förut.
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as XLSX from 'xlsx';
import { callAnthropicJson, callAnthropicRaw } from './anthropicClient';
import { readTextSmart } from './import';
import { isTokenQuotaError } from '../utils/tokenGate';
import {
  applyCrewSpec, crewSample, csvToSheet, localCrewSpec, sanitizeSpec, unmappedDataColumns, FTU_IGNORED,
  type CrewImportResult, type CrewImportSpec, type CrewSheet,
} from './crewImportEngine';

export type CrewFile = { name: string; sheets: CrewSheet[] };

/** Välj och läs en CSV- eller Excel-fil (alla flikar). null = avbrutet. */
export async function pickCrewFile(): Promise<CrewFile | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/plain', 'text/tab-separated-values', 'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.oasis.opendocument.spreadsheet', '*/*'],
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  return readCrewFile(a.uri, a.name ?? 'import');
}

export async function readCrewFile(uri: string, name: string): Promise<CrewFile> {
  if (/\.(xlsx|xlsm|xls|ods)$/i.test(name)) {
    const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const wb = XLSX.read(b64, { type: 'base64' });
    const sheets = wb.SheetNames.map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }) as unknown[][] }))
      .filter((s) => s.rows.some((r) => (r || []).some((c) => c !== '' && c != null)));
    if (!sheets.length) throw new Error('The workbook has no data.');
    return { name, sheets };
  }
  const text = await readTextSmart(uri); // UTF-8 med Windows-1252-reserv (å/ä/ö i äldre exporter)
  if (!text.trim()) throw new Error('The file is empty.');
  return { name, sheets: [csvToSheet(text, name.replace(/\.[^.]+$/, '') || 'CSV')] };
}

// ── AI:ns layoutbeskrivning ───────────────────────────────────────────────────
const LAYOUT_PROMPT = `Du är expert på loggböcker för besättningsmedlemmar som inte är piloter: crew chief, uppdragsspecialist (US), tekniker i flygtjänst (TIF), dörrskytt, prickskytt, vinschoperatör, ytbärgare, loadmaster, sjukvårdare. Militära (Försvarsmakten, US Army/Navy/USAF/USMC, NATO), polis, räddning (SAR/HEMS/brand) och egna Excel-mallar.

Du får ett UTDRAG ur filen (en CSV eller alla flikar i en arbetsbok). Rader visas som "r<rad>: <kolumnindex>=<värde> | …"; tomma celler och nollor i datarader är utelämnade, långa texter kapade med "…", "… (N rows not shown)" = överhoppade rader. Fliknamnen visas i sin helhet. Appen läser sedan ALLA rader lokalt med din beskrivning: beskriv bara LAYOUTEN.

Svara med ENBART kompakt JSON (inga radbrytningar eller indrag), utelämna nycklar som inte behövs:
{"format":"kort namn","sheets":{"<flik>":"flights|drone|ignore"},"date":{"col":"<k>","order":"DMY|MDY|YMD|","fill_down":true},"total":{"col":"<k>"} eller {"sum_cols":["<k>"]},"time_unit":"hours|minutes|day_fraction","columns":{"<k>":"<fält>"},"aircraft_cols":["<k>"],"kind_cols":{"<k>":"TRAINING|EXERCISE|OPERATION|TASKING|INSTRUCTOR|STUDENT|CHECK"},"seat_cols":{"<k>":"LEFT|RIGHT|MIDDLE|RAMP"},"rounds":[{"col":"<k>","weapon":"door|marksman|any","side":"LEFT|RIGHT","blank":true}],"crew_cols":[{"col":"<k>","role":"PIC|SIC|MS|TECH|DG|MKS|HOIST|MED"}],"crew_sep":"/","remarks_cols":["<k>"],"keep_cols":["<k>"],"summary":{"col":"<k>","rows":[{"starts_with":"<text>","kind":"brought_forward|period_total|grand_total|skip"}]},"owner_role":"CC|DG|MKS|HOIST|LM|MS|OTHER","values":{"pass_kind":{"<värde>":"TRAINING"},"seat":{"<värde>":"LEFT"},"role":{"<värde>":"CC"}},"warnings":[]}

<k> = rubriktexten EXAKT som i rubrikraden (utan "…"), eller "#<index>" om kolumnen saknar textrubrik (tom, eller ett tal/datum från en formel). Använd "#<index>" BARA när kolumnen har samma index i alla flikar; har den en underrubrik (t.ex. "LESSONS LEARNED/…") skriver du underrubrikens text i stället, även om den är kapad. Rubrikraden kan ligga en bit ner. En underrubrik några rader under, i en kolumn utan rubrik (t.ex. "LESSONS LEARNED/…"), räknas också. Flikar kan ha olika kolumner: ta med alla som finns i någon flik.

FÄLT (columns):
Tider i timmar (aldrig mer än passet): night, nvg (NVG/NG), imc (instrument/IMC/väder/hood), t_pax, t_troop, t_patrol, t_police, t_door (tid med dörrskytte), t_mks (tid med prickskytte), t_rope (firning/fast rope), t_medical (sjukvård/sjuktransport), t_sling (hänglast), t_bambi (brandbalja/Bambi bucket), transport_any (tid med folk ombord utan uppdelning).
Antal: live_rounds (dörrskytte), marksman_rounds, rappels, fast_ropes, ladders, fries, hoist_operator (vinschningar som operatör), hoist_swimmer (som ytbärgare/rescue swimmer), casevac, medevac (patienter), sling_loads (lyft/cykler), bambi_drops (fällningar/cykler), ld_day, ld_night, ld_snow_day, ld_snow_night, ld_pin_day, ld_pin_night, formation_no, formation_size.
Text: aircraft_type, registration (individ/tail number), dep_place, arr_place, route ("ESCF-ESGJ"), remarks (fritext).
Övrigt: role (filägarens roll per rad, t.ex. duty symbol), seat (plats som text), pass_kind (passets slag som text), day_part, formation (ja/nej eller LEAD/WING), formation_pos, training (ja/nej), crew_names (hela besättningen i en cell, "Namn (ROLL); …"), door_blank/mks_blank (ja = lösa skott), start_time/end_time (klockslag när flygtid saknas).
total = passets hela tid; finns bara delar (t.ex. Day + Night) → sum_cols. En kolumn i sum_cols får OCKSÅ ha ett fält i columns (t.ex. Night → night).

STRUKTURER: aircraft_cols = en kolumn per farkosttyp med passets tid i (rubriken blir typen). kind_cols = en kolumn per slags pass med tid i (störst tid vinner). seat_cols = en kolumn per plats med tid i. rounds = skott per sida/vapen; "any"+blank = lösa skott. crew_cols = övrig besättning per roll (PIC befälhavare/aircraft commander, SIC andrepilot/copilot, MS uppdragsspecialist/crew chief, TECH tekniker i flygtjänst (TIF), DG dörrskytt, MKS prickskytt, HOIST vinsch, MED sjukvård); crew_sep = tecknet mellan flera i samma cell, "" om en per cell eller namn med komma. remarks_cols = passets namn och fritext, i ordning (ta alltid med kolumnen med passets namn: appen läser själv förbandsflygning ur orden rote, grupp, 3grp, 4grp, förband, formation, så lägg inte den kolumnen som formation). keep_cols = kolumner värda att spara som "Rubrik: värde" (inte summeringar, formler, hjälpkolumner).

RADER: summary = rader som inte är pass, igenkända på textens början i summary.col: brought_forward (timmar före filen: "Från 2018", "Brought forward"), period_total (flikens summa för passen i fliken), grand_total (summa inklusive tidigare timmar), skip (annat, t.ex. "Längsta/Medel"). fill_down = true om pass utan datum står under ett pass med datum och gäller samma dag. order gäller tvetydiga datum (Excel-serienummer 20000–80000 tolkas alltid rätt; ÅÅMMDD = "YMD"). time_unit "day_fraction" om tiderna är Excel-klockslag (0.0625 = 1:30). sheets: "drone" för drönarflygningar (UAV/MRPAS/RPAS), "ignore" för sammanställningar och tomma flikar.

REGLER: En kolumn används EN gång (utom sum_cols, se ovan). En kolumn med namn/initialer blir aldrig tid eller antal. Tid per slag är tid, antal skott/cykler/patienter är antal. Osäker: utelämna hellre än gissa. warnings: högst 3 korta meningar PÅ ENGELSKA om sådant användaren behöver veta om sin fil (antaganden, konstiga värden, flikar som hoppas över). Varna inte för kapade texter eller rader i utdraget, för kolumner du medvetet utelämnar, för drönarflikar eller ignorerade flikar, eller för sådant appen redan hanterar: summeringsrader, pass utan datum under ett pass med datum, och tidigare timmar (appen tar brought_forward bara från fliken med de äldsta passen, så inget räknas två gånger). Använd inte ord som column, mapping eller JSON.`;

// Försvarsmaktens mall: tas bara med när utdraget ser ut så (sparar tokens för alla andra filer).
const FTU_PROMPT = `

KÄNDA KONVENTIONER, Flygtidsuppföljning (Försvarsmakten): rubrikraden har "TOTAL HKP TID" (total). Kolumnen med passets namn har filägarens initialer som rubrik → "#1". Datumkolumnens rubrik är en formel → "#0". HKP 16/HKP 15/HKP 14 = aircraft_cols. POLIS = t_police, TRUPPTRANSPORT = t_troop, PATRULL = t_patrol, PAXTRANSPORT = t_pax, SJUKVÅRD = t_medical, BRANDBALJA = t_bambi, HÄNGLAST = t_sling, INSTRUMENT = imc, PRICKSKYTE/PRICKSKYTTE = t_mks, DÖRRSKYTTE = t_door, NVG = nvg, TRUPP & PAX = transport_any. Träning TRAINING, Instruktör INSTRUCTOR, Elev STUDENT, Kontroll CHECK, Helibeg TASKING (beställning), Insats/Skarp situation OPERATION, Övning (uppdrag) EXERCISE. Vänster bak LEFT, Höger bak RIGHT (seat_cols). Vänsterskytt door LEFT, Högerskytt door RIGHT, HKP-skytt door RIGHT, PSK-skytt marksman, Lösammo any+blank. VINSCH hoist_operator, BB-CYKLER bambi_drops, Hänglastcykel sling_loads, Flygmaskin registration. BFH PIC, STM SIC, TIF/US MS (initialer med "/"). owner_role MS. Brownout/Whiteout, Farligt gods och Heldag tas inte med. "Total tid" grand_total, "Från <år>" brought_forward, "Övning/Uppdrag/Pass" period_total, "Längsta/Medel" skip; summary.col "#1". fill_down true. Flik "UAV" med MRPAS = drone.`;

/** AI:ns beskrivning av filen, kontrollerad. Kastar vid fel (anroparen faller då tillbaka på igenkänningen). */
export async function aiCrewSpec(file: CrewFile, onUsage?: (tokens: number) => void): Promise<CrewImportSpec> {
  const sample = crewSample(file.sheets);
  const raw = await callAnthropicJson<any>({
    system: LAYOUT_PROMPT + (/TOTAL HKP TID|=HKP ?\d|Flygtidsuppf/i.test(sample) ? FTU_PROMPT : ''),
    // Layouten är en riktig analys (flikar med olika kolumner, summeringsrader, kolumner per val): utan tänkande
    // missade modellen nya kolumner i provkörningarna (2026-11-27). Tankeorden ryms i maxTokens.
    thinking: { type: 'adaptive' },
    maxTokens: 8000,
    timeoutMs: 120000,
    onUsage: (u) => onUsage?.(u.inputTokens + u.outputTokens),
    userContent: `File name: ${file.name}\n\n${sample}`,
  });
  return sanitizeSpec(raw, file.sheets);
}

// Hur bra en tolkning är: flikar vars egen summa stämmer väger tyngst, sedan antal pass och timmar. Pass utan datum
// och flikar där summan inte stämmer drar ner.
export function readScore(r: CrewImportResult): number {
  let s = 0;
  for (const sh of r.sheets) if (sh.use === 'flights' && sh.fileHours != null) s += Math.abs(sh.hours - sh.fileHours) < 0.05 ? 10000 : -5000;
  return s + r.rows.length * 10 + Math.min(r.rows.reduce((n, x) => n + x.total_time, 0), 9999) * 0.01 - r.noDate.length * 20;
}

export type CrewReadOutcome = {
  result: CrewImportResult;
  spec: CrewImportSpec;
  tokens: number;        // AI-tokens som gick åt (0 utan AI)
  aiUsed: boolean;       // AI:ns beskrivning användes
  known: boolean;        // känd mall som lästes helt på enheten (ingen AI behövdes)
  aiError: string | null; // AI försöktes men gick inte (nät, coins, oläsbart svar)
};

/** En känd mall som igenkänningen klarar helt: varje flik stämmer med sin egen summa och inga okända kolumner har data.
 *  Då behövs ingen AI för layouten (snabbare, och inga coins). */
function knownAndComplete(file: CrewFile, spec: CrewImportSpec | null, res: CrewImportResult | null): boolean {
  if (!spec || !res || spec.format !== 'Flygtidsuppföljning' || !res.rows.length) return false;
  const tabs = res.sheets.filter((s) => s.use === 'flights');
  if (!tabs.length || !tabs.every((s) => s.fileHours != null && Math.abs(s.hours - s.fileHours) < 0.05)) return false;
  return unmappedDataColumns(file.sheets, spec, FTU_IGNORED).length === 0;
}

/** Läser filen: AI:ns beskrivning (om tillåtet) och igenkänningen på enheten, den bästa vinner. */
export async function readCrewImport(file: CrewFile, opts: { useAi: boolean; onStage?: (stage: 1 | 2 | 3) => void }): Promise<CrewReadOutcome> {
  const local = localCrewSpec(file.sheets);
  const localRes = local ? applyCrewSpec(file.sheets, local) : null;
  let tokens = 0, aiError: string | null = null;
  let ai: { spec: CrewImportSpec; res: CrewImportResult } | null = null;
  if (knownAndComplete(file, local, localRes)) {
    opts.onStage?.(3);
    return { result: localRes!, spec: local!, tokens: 0, aiUsed: false, known: true, aiError: null };
  }
  if (opts.useAi) {
    opts.onStage?.(1);
    try {
      const spec = await aiCrewSpec(file, (t) => { tokens = t; });
      opts.onStage?.(2);
      ai = { spec, res: applyCrewSpec(file.sheets, spec) };
    } catch (e: any) {
      aiError = isTokenQuotaError(e) ? "you're out of Blade coins" : (e?.message ?? 'the AI could not read the file');
    }
  }
  opts.onStage?.(3);
  if (ai && (!localRes || readScore(ai.res) >= readScore(localRes))) return { result: ai.res, spec: ai.spec, tokens, aiUsed: true, known: false, aiError };
  if (local && localRes && localRes.rows.length) {
    // Igenkänningen vann (eller AI saknades): AI:ns noteringar gäller inte den här läsningen.
    return { result: localRes, spec: local, tokens, aiUsed: false, known: false, aiError };
  }
  if (ai) return { result: ai.res, spec: ai.spec, tokens, aiUsed: true, known: false, aiError };
  throw new Error(aiError
    ? `The file could not be read. ${aiError}`
    : 'Blades could not find a date and a flight time column. Turn on AI for imports, or use column names like Date and Total.');
}

// ── AI:ns sammanfattning ("What we found") ────────────────────────────────────
// Samma form som pilotens (components/import/ImportReport parseAnalysis): en mening, sedan CHECK/OK/FIX-rader.
const SUMMARY_PROMPT = `Du är importassistenten i en loggboksapp för besättningsmedlemmar i helikopter (crew chief, uppdragsspecialist, dörrskytt m.fl.). Användaren har just importerat (eller försökt importera) sin loggbok, och appen har läst den. Skriv en KORT sammanfattning PÅ ENGELSKA till användaren, i vardagsspråk: som till en besättningsmedlem, inte till en utvecklare.

FORMAT (följ exakt, inga andra rader):
- Rad 1: en kort mening, högst 12 ord, utan prefix, som säger hur det gick.
- Sedan 1–3 rader. Varje rad börjar med exakt en av "CHECK: ", "OK: " eller "FIX: ". CHECK-raderna först. Varje rad är EN mening på högst 14 ord.
- Fetstil (**…**) på högst tre ord per rad, bara det viktigaste.
- Ingen rubrik, inga bindestreck i början av raderna, ingen hälsning.

SPRÅK: säg "flights", "hours", "your file", "tabs". Använd INTE ord som parsed, mapped, rows, column, field, CSV, JSON eller format. Upprepa inte antal flygningar, timmar eller datumintervall (de står redan överst) om det inte är själva poängen.

INNEHÅLL: vilken mall filen verkar vara (bara om det är tydligt) och det som avviker. tabs visar varje flik med flygningarnas timmar och flikens egen summa (fileHours): stämmer alla är det en bra OK-rad ("Every tab matches its own total."); stämmer någon inte är det en CHECK. broughtForwardHours = timmar före filens första flygning som kan läggas till som tidigare erfarenhet. droneRows = drönarflygningar som hör hemma i drönarloggboken. Allt ser bra ut: rad 1 och en eller två OK-rader. Importfel: rad 1 säger att filen inte gick att läsa, en CHECK-rad säger den troliga orsaken och en hur man gör en fil som fungerar (en flygning per rad, med datum och flygtid).

LÄNKAR: reviewGroups är saker som appen visar under "Before you save". När en rad handlar om en av dem: skriv det viktigaste som en länk [[id|text]] i stället för **fet**, med id exakt från reviewGroups och en text på högst tre ord (t.ex. "CHECK: [[order|2 flights]] have dates that break the order of your file."). Hitta aldrig på ett id.

ÅTGÄRDER: FIX bara med dessa vägar i fetstil:
- Timmar före filen → "FIX: add them under **Hours from before the file** below"
- Granska i efterhand → "FIX: review it later in **Settings → Imported data**"

Hitta inte på siffror eller andra vägar; använd bara det som skickas in.`;

export interface CrewSummaryInput {
  fileName: string;
  format?: string;
  flights?: number;
  hours?: number;
  period?: string;
  aircraft?: string[];
  tabs?: { name: string; flights: number; hours: number; fileHours: number | null }[];
  broughtForwardHours?: number;
  callsigns?: number;
  droneRows?: number;
  warnings?: string[];
  reviewGroups?: { id: string; title: string; flights: number; about: string; examples: string[] }[];
  error?: string;
}

export async function generateCrewImportSummary(input: CrewSummaryInput): Promise<string> {
  const res = await callAnthropicRaw({
    system: SUMMARY_PROMPT,
    maxTokens: 350,
    timeoutMs: 60000,
    userContent: `Dagens datum: ${new Date().toISOString().slice(0, 10)}.\n\nAnalysresultat (JSON):\n${JSON.stringify(input)}`,
  });
  return res.text.trim();
}
