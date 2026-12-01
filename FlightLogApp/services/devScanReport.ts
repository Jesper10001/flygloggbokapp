// Rapporten från "Dev scan logbook" (store/devScanStore): frågeformuläret, svaren om ringarna och allt tekniskt
// från skanningen — uppslagens rutnät, raderna som Claude läste och efter användarens ändringar, frågorna,
// kontrollen av ringarna, AI-anropen (modell, tid, tokens, prompttext) och Claudes råa svar per uppslag.
// Texten kopieras och skickas till Claude Code för analys. Ren logik (testas i scripts/test-dev-scan.cjs).

export interface DevQuestion {
  id: string;
  text: string;
  options?: string[];
  multi?: boolean;
  free?: boolean;
}

// Fokus på om ringarna satt på rätt cell (2026-12-01, användarens önskan).
export const DEV_QUESTIONS: DevQuestion[] = [
  { id: 'overall', text: 'How well did Blades read the pages overall?', options: ['1 · Poor', '2', '3', '4', '5 · Great'] },
  { id: 'rings_right', text: 'How often did the red ring sit on the right cell?', options: ['Always', 'Mostly', 'About half', 'Rarely', 'Never'] },
  { id: 'ring_errors', text: 'When a ring was wrong, how was it off?', multi: true,
    options: ['One row up', 'One row down', 'One column off', 'On an empty cell', 'Whole page shifted', 'Too big or too small', 'It never was'] },
  { id: 'text_matches', text: 'Did the question text talk about the cell that was ringed?', options: ['Always', 'Mostly', 'Sometimes', 'Rarely'] },
  { id: 'false_red', text: 'Cells marked red that were easy to read', options: ['None', 'A few', 'Many'] },
  { id: 'missed', text: 'Wrong values that were not marked red', options: ['None', 'A few', 'Many'] },
  { id: 'photo', text: 'The photo', multi: true,
    options: ['Flat and sharp', 'Pages curved', 'Shadow or glare', 'Taken at an angle', 'Blurry', 'Part of the page cut off'] },
  { id: 'speed', text: 'Compared with typing it in yourself', options: ['Much faster', 'Faster', 'About the same', 'Slower'] },
  { id: 'notes', text: 'Anything else?', free: true },
];

export type DevAnswers = Record<string, string | string[]>;

export interface DevReportInput {
  meta: Record<string, string | number | null | undefined>;
  answers: DevAnswers;
  pages: any[];                                   // PageState + visionWords, alignScore
  rows: any[];                                    // ScanRow
  issues: any[];                                  // Issue + state
  cellChecks: Record<string, any>;
  verdicts: Record<string, any>;
  adjusted?: Record<string, any>;                 // "Adjust ring": Blades ring och användarens
  calls: any[];
  columnChecks: any[];                            // columnTotals per uppslag
  rawReads: Record<number, any>;
}

const r3 = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 1000) / 1000 : n);
const rect = (r: any) => (r && typeof r === 'object' ? [r3(r.x), r3(r.y), r3(r.w), r3(r.h)] : null);
const j = (v: unknown) => JSON.stringify(v);
const pageNo = (pg: any, i: number) => (pg?.pageNumbers?.left ? `p. ${pg.pageNumbers.left}–${pg.pageNumbers.right ?? pg.pageNumbers.left + 1}` : `spread ${i + 1}`);
// Fält som appen fyller i själv (vfr, flight_rules, simulatortypen FFS) är inga ändringar användaren gjort.
const NOISE = new Set(['field_issues', 'ditto', 'needs_review', 'review_reason', 'remarks_suggestion', 'time_mismatch', 'timeOptions', 'capped', 'vfr', 'flight_rules', 'sim_category']);

/** Fälten som ändrats från Claudes läsning till det användaren lämnade. */
export function rowChanges(original: Record<string, any>, data: Record<string, any>): string[] {
  const keys = [...new Set([...Object.keys(original ?? {}), ...Object.keys(data ?? {})])].filter((k) => !NOISE.has(k));
  const norm = (v: any) => (v == null || v === '' || v === '0' || v === 0 ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return keys.filter((k) => norm(original?.[k]) !== norm(data?.[k])).map((k) => `${k}: ${j(norm(original?.[k]))} → ${j(norm(data?.[k]))}`);
}

/**
 * Hur Blades ring låg mot där den skulle ha legat: mittens förskjutning i andelar av den rätta cellens bredd och
 * höjd (+ = Blades låg till höger/nedanför) och storleken som kvot. Ex. "center off x +0.42 cell, y -0.05 cell · size w 0.96 h 1.10".
 */
export function ringDelta(blades: number[] | null | undefined, fixed: number[] | null | undefined): string {
  if (!blades || !fixed || blades.length < 4 || fixed.length < 4 || !(fixed[2] > 0) || !(fixed[3] > 0)) return '-';
  const f2 = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
  const dx = ((blades[0] + blades[2] / 2) - (fixed[0] + fixed[2] / 2)) / fixed[2];
  const dy = ((blades[1] + blades[3] / 2) - (fixed[1] + fixed[3] / 2)) / fixed[3];
  return `center off x ${f2(dx)} cell, y ${f2(dy)} cell · size w ${(blades[2] / fixed[2]).toFixed(2)} h ${(blades[3] / fixed[3]).toFixed(2)}`;
}

/** Svaren om ringarna: totalt och per kontrollstatus (ok/moved/found/missing/none). */
export function verdictSummary(verdicts: Record<string, any>): { total: string; byCheck: string } {
  const list = Object.values(verdicts ?? {});
  const n = (v: string, src = list) => src.filter((x: any) => x.verdict === v).length;
  const total = `right ${n('right')} · wrong ${n('wrong')} · can't tell ${n('unsure')} (of ${list.length})`;
  const checks = [...new Set(list.map((x: any) => x.check ?? 'none'))].sort();
  const byCheck = checks.map((c) => {
    const sub = list.filter((x: any) => (x.check ?? 'none') === c);
    return `${c}: ${n('right', sub)}/${sub.length} right`;
  }).join(' · ');
  return { total, byCheck: byCheck || '-' };
}

export function buildDevScanReport(inp: DevReportInput): string {
  const out: string[] = [];
  const push = (...l: string[]) => out.push(...l);
  push('BLADES DEV SCAN REPORT v1');
  for (const [k, v] of Object.entries(inp.meta)) if (v != null && v !== '') push(`${k}: ${v}`);

  push('', '## QUESTIONNAIRE');
  for (const q of DEV_QUESTIONS) {
    const a = inp.answers[q.id];
    const val = Array.isArray(a) ? (a.length ? a.join(', ') : '-') : a ? (q.free ? j(a) : a) : '-';
    push(`${q.id} (${q.text}): ${val}`);
  }

  const vs = verdictSummary(inp.verdicts);
  push('', '## RING VERDICTS (answered in the cell box)', `summary: ${vs.total}`, `by check status: ${vs.byCheck}`);
  const vlist = Object.values(inp.verdicts ?? {}).sort((a: any, b: any) => a.page - b.page || a.rowIndex - b.rowIndex || String(a.field).localeCompare(String(b.field)));
  for (const v of vlist as any[]) {
    push(`s${v.page + 1} r${v.rowIndex} ${v.field}: ${v.verdict.toUpperCase()} · check ${v.check} · shown row ${v.shownRow} · ${v.open ? 'red' : 'not red'} · value ${j(v.value)} · ring ${j(v.rect)}`);
  }

  push('', '## RING ADJUSTMENTS (Adjust ring: where the ring should have been)');
  const adj = Object.values(inp.adjusted ?? {}) as any[];
  if (!adj.length) push('none');
  for (const a of adj.sort((x, y) => x.page - y.page || x.rowIndex - y.rowIndex)) {
    const d = ringDelta(a.blades, a.fixed);
    push(`s${a.page + 1} r${a.rowIndex} ${a.field}: check ${a.check} · blades ${j(a.blades)} · should be ${j(a.fixed)} · ${d}`);
  }

  push('', '## SPREADS');
  inp.pages.forEach((pg: any, i: number) => {
    const g = pg.grid;
    push(`### s${i + 1} · ${pageNo(pg, i)} · status ${pg.status}${pg.error ? ` (${pg.error})` : ''} · photo ${pg.width}x${pg.height}${pg.cropped ? ' cropped' : ''}${pg.oriented ? ' oriented' : ''} · vision words ${pg.visionWords ?? '-'} · align score ${r3(pg.alignScore) ?? '-'} · printed date format ${pg.printedDateFormat ? j(pg.printedDateFormat) : '-'}`);
    if (g) {
      push(`grid: source ${g.source} · table ${r3(g.tableTop)}–${r3(g.tableBottom)} · rows/page ${g.rowsPerPage} · spine ${r3(g.spine ?? 0.5)} · measured rows ${(g.rowCenters?.left?.length ?? 0) + (g.rowCenters?.right?.length ?? 0)} · slopes ${j(g.rowSlopes ? { l: r3(g.rowSlopes.left?.slope), r: r3(g.rowSlopes.right?.slope) } : null)}${g.xform ? ` · xform ${j({ ax: r3(g.xform.ax), bx: r3(g.xform.bx), ay: r3(g.xform.ay), by: r3(g.xform.by) })}` : ''}`);
      push(`columns: ${j(g.columns.map((c: any) => [c.field ?? null, c.label ?? '', r3(c.left), r3(c.right)]))}`);
    } else push('grid: none');
    if (pg.totals) push(`printed totals: ${j(pg.totals)}`);
    const cc = (inp.columnChecks[i] ?? []).map((c: any) => `${c.field} ${c.ok ? 'ok' : `OFF rows ${r3(c.sum)} vs printed ${r3(c.printed)}`}`);
    if (cc.length) push(`column checks: ${cc.join(' · ')}`);
  });

  push('', '## ROWS (Claude read → after your changes)');
  const rows = [...inp.rows].sort((a, b) => a.page - b.page || a.rowIndex - b.rowIndex);
  for (const r of rows) {
    const d = r.data ?? {};
    const base = ['date', 'aircraft_type', 'registration', 'dep_place', 'dep_utc', 'arr_place', 'arr_utc', 'total_time']
      .map((k) => d[k]).filter((v) => v != null && v !== '').join(' ');
    const ch = rowChanges(r.original ?? {}, d);
    const fi = (d.field_issues ?? []).map((x: any) => `${x.field}${x.confidence != null ? ` ${r3(x.confidence)}` : ''}${x.read_as ? ` read_as ${j(x.read_as)}` : ''} ${j(x.reason ?? '')}`);
    push(`s${r.page + 1} r${r.rowIndex}${r.skip ? ' DISCARDED' : ''} [${r.key}] ${base}`);
    if (ch.length) push(`  changed: ${ch.join(' · ')}`);
    if (fi.length) push(`  claude flagged: ${fi.join(' · ')}`);
    if (d.ditto?.length) push(`  ditto: ${d.ditto.join(', ')}`);
  }

  push('', '## QUESTIONS (issues)');
  for (const i of inp.issues) {
    push(`${i.id} · ${i.kind} · s${i.page + 1} ${i.field}${i.rowKey ? ` [${i.rowKey}]` : ''} · ${i.state}${i.confidence != null ? ` · conf ${r3(i.confidence)}` : ''}${i.readAs ? ` · read_as ${j(i.readAs)}` : ''} · ${j(i.reason || i.title || '')}${i.suggestions?.length ? ` · options ${j(i.suggestions.map((s: any) => s.value))}` : ''}${i.group ? ` · group of ${i.group.members.length}` : ''}`);
  }

  push('', '## RING CHECKS (services/scanCellCheck.ts)');
  const checks = Object.entries(inp.cellChecks ?? {});
  const count = (s: string) => checks.filter(([, c]: any) => c.status === s).length;
  const onLines = checks.filter(([, c]: any) => c.snapped).length;
  push(`summary: ok ${count('ok')} · moved ${count('moved')} · found ${count('found')} · missing ${count('missing')} · pending ${count('pending')} · on the printed lines ${onLines} of ${checks.filter(([, c]: any) => c.snap).length}`);
  // Linjesökningen (services/scanLines.ts): hur ringen flyttades i sidled, i cellbredder.
  const snapText = (c: any) => !c.snap ? '' : c.snap.how === 'none' ? ' · lines: not found (ring kept)'
    : ` · lines: ${c.snap.how} · moved x ${c.snap.dx >= 0 ? '+' : ''}${Number(c.snap.dx).toFixed(2)} cell · width ${Number(c.snap.dw).toFixed(2)} · shown ${j(rect(c.snapped))}`;
  for (const [k, c] of checks as any[]) push(`${k}: ${c.status} by ${c.by} · row ${c.row}${c.written != null ? ` · written ${j(c.written)}` : ''} · rect ${j(rect(c.rect))}${snapText(c)}`);

  push('', '## AI CALLS');
  let tin = 0, tout = 0;
  inp.calls.forEach((c: any, n: number) => {
    tin += c.inputTokens ?? 0; tout += c.outputTokens ?? 0;
    push(`${n + 1}. ${c.kind}${c.page != null ? ` s${c.page + 1}` : ''} · ${c.model} · ${(c.ms / 1000).toFixed(1)} s · in ${c.inputTokens ?? '?'} / out ${c.outputTokens ?? '?'} tok (max ${c.maxTokens}) · ${c.images} image(s) ${c.imageKB} KB · system ${c.systemChars} chars #${c.systemHash} · ${c.ok ? 'ok' : `FAILED ${c.error ?? ''}`}`);
    push(`   user text: ${j(c.userText)}`);
    if (c.response) push(`   answer: ${c.response}`);
  });
  push(`tokens: in ${tin} · out ${tout} · ≈ ${Math.round((tin + tout) / 200)} coins`);

  push('', '## RAW READING (Claude\'s answer per spread)');
  for (const [i, res] of Object.entries(inp.rawReads ?? {})) push(`s${Number(i) + 1}: ${j(res)}`);

  push('', 'END');
  return out.join('\n');
}
