// Claudes osäkerhet där bara ett alternativ är möjligt blir ingen röd cell (Dev scan-rapporterna 2026-12-01:
// "Could be 11:31 or 11:81", "Could be 16:32 or 16:52" med ankomst 18:06 och 1.6 h, "Could be 17 or 27" mellan
// den 26:e och 28:e). Värdet som lästes står kvar; frågan behövs inte. Ren logik (scripts/test-scan-issue-rules.cjs).
// Dev scan-rapport 4 (2026-12-01, scripts/test-scan-report4.cjs): "Unclear digits" på ett klockslag som stämmer med
// den andra tiden och flygtiden, och "5 or 8" på en totaltid som klockslagen bekräftar, är inga frågor; en tid Claude
// tvekade om som ligger mer än 0.3 h fel frågas med förslaget som behåller minuterna (hourFixes).

/** Klockslag i en text: "11:31", "1131", "11.31" → "11:31" (bara form, inte giltighet). */
export function clockCandidates(text: string): string[] {
  const out: string[] = [];
  for (const m of String(text ?? '').matchAll(/(?<!\d)(\d{1,2})[:.]?(\d{2})(?!\d)/g)) {
    const hh = m[1].padStart(2, '0'), mm = m[2];
    out.push(`${hh}:${mm}`);
  }
  return [...new Set(out)];
}

export const validClock = (t: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(t);
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
};

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const norm = (t: string) => clockCandidates(t)[0] ?? '';

type TimeRow = { dep_utc?: string; arr_utc?: string; total_time?: string };
const totalOf = (row: TimeRow) => parseFloat(String(row.total_time ?? '').replace(',', '.'));

/** Ett klockslag i fältet som stämmer med radens andra klockslag och flygtiden (±6 min, över midnatt räknas). */
function clockFits(field: 'dep_utc' | 'arr_utc', row: TimeRow, c: string): boolean {
  const other = norm(String(row[field === 'dep_utc' ? 'arr_utc' : 'dep_utc'] ?? ''));
  const total = totalOf(row);
  if (!validClock(c) || !validClock(other) || !(total > 0)) return false;
  let d = field === 'dep_utc' ? minutes(other) - minutes(c) : minutes(c) - minutes(other);
  if (d < 0) d += 24 * 60;
  return Math.abs(d / 60 - total) <= 0.1;
}

/**
 * Är tvivlet om ett klockslag avgjort? Ja om det lästa är det enda möjliga alternativet: de andra är inga klockslag
 * (11:81), eller bara det lästa stämmer med den andra tiden och flygtiden (±6 min). Utan alternativ i texten
 * ("Unclear digits"): avgjort när det lästa stämmer med den andra tiden och flygtiden och de inte själva är osäkra
 * (vagueOk, som anroparen avgör).
 */
export function timeDoubtSettled(field: 'dep_utc' | 'arr_utc', row: TimeRow, reason: string, vagueOk = false): boolean {
  const cur = norm(String(row[field] ?? ''));
  if (!cur || !validClock(cur)) return false;
  const others = clockCandidates(reason).filter((c) => c !== cur);
  if (!others.length) return vagueOk && clockFits(field, row, cur);   // inget alternativ att väga mot
  const valid = others.filter(validClock);
  if (!valid.length) return true;                                   // alternativen är inga klockslag
  return clockFits(field, row, cur) && !valid.some((c) => clockFits(field, row, c));
}

/** Timmar från avgång till ankomst (över midnatt räknas), eller null. */
export function clockSpan(dep: string, arr: string): number | null {
  const a = norm(String(dep ?? '')), b = norm(String(arr ?? ''));
  if (!validClock(a) || !validClock(b)) return null;
  let d = minutes(b) - minutes(a);
  if (d < 0) d += 24 * 60;
  return d / 60;
}

/** Hur långt klockslagen ligger från flygtiden, i timmar (null utan båda tiderna och en flygtid). */
export function clockGap(row: TimeRow): number | null {
  const span = clockSpan(String(row.dep_utc ?? ''), String(row.arr_utc ?? ''));
  const total = totalOf(row);
  return span == null || !(total > 0) ? null : Math.abs(span - total);
}

/** Samma minuter men en annan timme som stämmer med den andra tiden och flygtiden (00:22 → 23:22). */
export function hourFixes(field: 'dep_utc' | 'arr_utc', row: TimeRow): string[] {
  const cur = norm(String(row[field] ?? ''));
  if (!validClock(cur)) return [];
  const out: string[] = [];
  for (let h = 0; h < 24; h++) {
    const c = `${String(h).padStart(2, '0')}:${cur.slice(3)}`;
    if (c !== cur && clockFits(field, row, c)) out.push(c);
  }
  return out;
}

/**
 * Är tvivlet om totaltiden avgjort? Ja om klockslagen ger just den tiden (±0.1 h) och inget alternativ i texten gör
 * det: tal ("1.8") och enstaka siffror ("5 or 8", insatta på varje siffras plats i det lästa). Utan alternativ räcker
 * det att klockslagen stämmer. Anroparen ser till att klockslagen inte själva är osäkra.
 */
export function totalDoubtSettled(row: TimeRow, reason: string): boolean {
  const cur = String(row.total_time ?? '').replace(',', '.').trim();
  const n = parseFloat(cur);
  const span = clockSpan(String(row.dep_utc ?? ''), String(row.arr_utc ?? ''));
  if (!(n > 0) || span == null) return false;
  const fits = (v: number) => Math.abs(span - v) <= 0.1 + 1e-9;
  if (!fits(n)) return false;
  const text = String(reason ?? '');
  const alts = [...text.matchAll(/(?<![\d.,:])(\d+[.,]\d+)(?![\d.,:])/g)].map((m) => parseFloat(m[1].replace(',', '.')));
  const rest = text.replace(/\d+[.,:]\d+/g, ' ');
  for (const m of rest.matchAll(/(?<![\d:.])(\d)(?![\d:.])/g)) {
    for (let i = 0; i < cur.length; i++) {
      if (/\d/.test(cur[i]) && cur[i] !== m[1]) alts.push(parseFloat(cur.slice(0, i) + m[1] + cur.slice(i + 1)));
    }
  }
  return !alts.filter((v) => Number.isFinite(v) && Math.abs(v - n) > 1e-9).some(fits);
}

const isoOk = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T12:00:00Z`).getTime())
  && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;

/**
 * Är tvivlet om ett datum avgjort? Ja om det lästa ligger mellan grannraderna (datumen ökar nedåt) och inget av
 * alternativen i texten gör det — dagar ("17 or 27") byts in i det lästa datumet, hela datum tas som de står.
 */
export function dateDoubtSettled(cur: string, prev: string | null, next: string | null, reason: string): boolean {
  if (!isoOk(cur) || (!prev && !next)) return false;
  const inside = (d: string) => (!prev || d >= prev) && (!next || d <= next);
  if (!inside(cur)) return false;
  const text = String(reason ?? '');
  const full = [...text.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)].map((m) => m[1]);
  const rest = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  const days = [...rest.matchAll(/(?<![\d:.])(\d{1,2})(?![\d:.])/g)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= 31);
  const cands = [...full, ...days.map((d) => `${cur.slice(0, 8)}${String(d).padStart(2, '0')}`)].filter((d) => isoOk(d) && d !== cur);
  if (!cands.length) return false;
  return !cands.some(inside);
}

/** Claude flaggar att ett landsprefix saknas (SE-, OY- …): registreringar skrivs ofta utan, det är ingen osäkerhet. */
export const prefixOnlyDoubt = (field: string, reason: string) => field === 'registration' && /\bprefix\b|\bnationality\b/i.test(reason ?? '');
