// Claudes osäkerhet där bara ett alternativ är möjligt blir ingen röd cell (Dev scan-rapporterna 2026-12-01:
// "Could be 11:31 or 11:81", "Could be 16:32 or 16:52" med ankomst 18:06 och 1.6 h, "Could be 17 or 27" mellan
// den 26:e och 28:e). Värdet som lästes står kvar; frågan behövs inte. Ren logik (scripts/test-scan-issue-rules.cjs).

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

/**
 * Är tvivlet om ett klockslag avgjort? Ja om det lästa är det enda möjliga alternativet: de andra är inga klockslag
 * (11:81), eller bara det lästa stämmer med den andra tiden och flygtiden (±6 min).
 */
export function timeDoubtSettled(
  field: 'dep_utc' | 'arr_utc', row: { dep_utc?: string; arr_utc?: string; total_time?: string }, reason: string,
): boolean {
  const cur = norm(String(row[field] ?? ''));
  if (!cur || !validClock(cur)) return false;
  const others = clockCandidates(reason).filter((c) => c !== cur);
  if (!others.length) return false;                                  // inget alternativ att väga mot
  const valid = others.filter(validClock);
  if (!valid.length) return true;                                   // alternativen är inga klockslag
  const other = norm(String(row[field === 'dep_utc' ? 'arr_utc' : 'dep_utc'] ?? ''));
  const total = parseFloat(String(row.total_time ?? '').replace(',', '.'));
  if (!validClock(other) || !(total > 0)) return false;
  const fits = (c: string) => {
    let d = field === 'dep_utc' ? minutes(other) - minutes(c) : minutes(c) - minutes(other);
    if (d < 0) d += 24 * 60;
    return Math.abs(d / 60 - total) <= 0.1;
  };
  return fits(cur) && !valid.some(fits);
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
