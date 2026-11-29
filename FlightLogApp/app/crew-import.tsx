// Import av crew-flygningar från CSV eller Excel (2026-11-27, smart import som pilot- och drönarlägets): rubrik +
// streckat uppladdningskort, How it works och filformaten före filval → laddskärmen med Blade-myntet medan filen läses
// → rapporten (components/import/ImportReport, samma som pilot och drönare): sammanfattning, "What we found",
// "Before you save" och "In this file" → Save. Inget sparas före Save.
//
// Läsningen (services/crewImport): AI:n beskriver filens layout utifrån ett utdrag (kräver samtycke och coins), och
// tolkningsmotorn läser alla rader på enheten. Kända mallar (Flygtidsuppföljning) där varje flik stämmer med sin egen
// summa läses helt på enheten utan AI. Utan AI (nej till samtycke, slut på coins, inget nät) används igenkänningen.
//
// Före Save: flygningar som redan finns i crew-loggboken (samma datum, typ och tid på minuten) lämnas utanför, datum
// som bryter filens ordning (troligen felskrivna) får ett förslag, kapade tider och flikarnas egna summor visas, och
// timmar före filen ("Från <år>", "Brought forward") kan läggas till som tidigare erfarenhet (backfill).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, Animated, Easing, Platform } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { homeRoute } from '../store/appModeStore';
import { Colors } from '../constants/colors';
import { pickCrewFile, readCrewImport, generateCrewImportSummary, type CrewFile, type CrewReadOutcome } from '../services/crewImport';
import { dateOrderIssues, type CrewImportResult } from '../services/crewImportEngine';
import { getCrewFlights, insertCrewFlights, type CrewFlight, type CrewFlightInput } from '../db/crew';
import { useCrewFlightStore } from '../store/crewFlightStore';
import { getCrewBackfill, setCrewBackfill, ZERO_CREW_BACKFILL, type CrewBackfill } from '../db/crewBackfill';
import { fmtHM } from '../utils/crewStats';
import { askAiConsent } from '../services/aiConsent';
import { hasTokenQuota, tokensToCoins } from '../utils/tokenGate';
import { HowItWorks } from '../components/HowItWorks';
import { BladeProgress } from '../components/BladeProgress';
import {
  ReportHero, AnalysisCard, SectionLabel, CheckGroup, CheckItem, ReviewFlightRow, TotalsGrid, ListRow, SaveFooter, FOOTER_SPACE,
  periodOf, useCheckNav, dayMonth, reviewForAi,
  type ReportTheme, type CheckStatus, type ReviewGroup, type ReviewFlight,
} from '../components/import/ImportReport';

// Rapportens färger (samma som pilotimporten).
const T: ReportTheme = {
  bg: Colors.background, card: Colors.card, elevated: Colors.elevated, border: Colors.cardBorder, separator: Colors.separator,
  text: Colors.textPrimary, text2: Colors.textSecondary, muted: Colors.textMuted,
  accent: Colors.primary, success: Colors.success, warning: Colors.warning, danger: Colors.danger, onAccent: Colors.textInverse,
};
const HOW_IT_WORKS = [
  { t: 'Pick your file', d: 'A CSV or an Excel workbook with your flight hours, in any layout. Every tab is read, also when the tabs have different columns.' },
  { t: 'AI recognises the layout', d: 'Claude looks at a small sample and works out the dates, times, aircraft, kind of flight, rounds, crew and summary rows. Every flight is then read on your device. Known templates like Flygtidsuppföljning are recognised on your device without coins.' },
  { t: 'Review before saving', d: 'You see the flights, hours and anything to check first: tab totals, odd dates, times longer than the flight. Nothing is saved until you tap Save.' },
];
const ACCEPTED_FORMATS = [
  { icon: 'grid-outline', t: '.xlsx / .xls', d: 'Excel workbooks, all tabs, also Flygtidsuppföljning' },
  { icon: 'document-text-outline', t: '.csv / .txt', d: 'comma, semicolon, tab or pipe separated' },
];

// Fälten som rapporten visar dem (kolumnlistan och kapade tider).
const FIELD_LABEL: Record<string, string> = {
  date: 'Date', total_time: 'Flight time', night: 'Night', nvg: 'NVG', imc: 'Instrument', t_pax: 'Pax time', t_troop: 'Troops time', t_patrol: 'Patrol time',
  t_police: 'Police time', t_door: 'Door gunnery time', t_mks: 'Marksman time', t_rope: 'Rope time', t_medical: 'Medical time', t_sling: 'Sling load time',
  t_bambi: 'Bambi bucket time', transport_any: 'Pax & troops time', live_rounds: 'Door gunnery rounds', marksman_rounds: 'Marksman rounds', rappels: 'Rappels',
  fast_ropes: 'Fast ropes', ladders: 'Ladder', fries: 'FRIES', hoist_operator: 'Hoists (operator)', hoist_swimmer: 'Hoists (rescue swimmer)', casevac: 'CASEVAC patients',
  medevac: 'MEDEVAC patients', sling_loads: 'Sling load cycles', bambi_drops: 'Bambi bucket cycles', ld_day: 'Landings day', ld_night: 'Landings night',
  ld_snow_day: 'Snow landings day', ld_snow_night: 'Snow landings night', ld_pin_day: 'Pinnacle landings day', ld_pin_night: 'Pinnacle landings night',
  formation_no: 'Formation no.', formation_size: 'Formation size', aircraft_type: 'Aircraft type', registration: 'Registration', dep_place: 'From', arr_place: 'To',
  route: 'Route', remarks: 'Remarks', keep: 'Kept in remarks', role: 'Your role', seat: 'Seat', pass_kind: 'Kind of flight', day_part: 'Time of day',
  formation: 'Formation', formation_pos: 'Lead / wing', training: 'Training', crew_names: 'Crew', door_blank: 'Door gunnery blank', mks_blank: 'Marksman blank',
  start_time: 'Start time', end_time: 'End time',
};
const PASS_LABEL: Record<string, string> = { TRAINING: 'Training', EXERCISE: 'Exercise', OPERATION: 'Operation', TASKING: 'Tasking', INSTRUCTOR: 'Instructor', STUDENT: 'Student', CHECK: 'Check' };
const ROLE_LABEL: Record<string, string> = { PIC: 'PIC', SIC: 'SIC', MS: 'Crew (MS)', TECH: 'Technician', DG: 'Door gunner', MKS: 'Marksman', HOIST: 'Hoist', MED: 'Medic' };
function fieldLabel(f: string): string {
  const [a, b, c, d] = f.split(':');
  if (a === 'pass') return `Kind of flight: ${PASS_LABEL[b] ?? b}`;
  if (a === 'seat') return `Seat: ${b.charAt(0) + b.slice(1).toLowerCase()}`;
  if (a === 'crew') return `Crew: ${ROLE_LABEL[b] ?? b}`;
  if (a === 'rounds') {
    if (c === 'blank' || d === 'blank') return 'Blank rounds';
    return `${b === 'marksman' ? 'Marksman' : 'Door gunnery'} rounds${c === 'LEFT' ? ' (left)' : c === 'RIGHT' ? ' (right)' : ''}`;
  }
  return FIELD_LABEL[f] ?? f;
}

const dupKey = (f: { date: string; aircraft_type: string; total_time: number }) => `${f.date}|${(f.aircraft_type || '').toUpperCase().replace(/\s+/g, '')}|${Math.round((f.total_time || 0) * 60)}`;
const GROUP_ICON: Record<string, keyof typeof Ionicons.glyphMap> = { dups: 'copy-outline', order: 'calendar-outline', capped: 'cut-outline', sameday: 'return-down-forward-outline', formation: 'git-network-outline' };

type Review = { groups: ReviewGroup[]; order: Map<number, { suggestion: string; prev: string; next: string }> };

/** Flygningarna att se över under "Before you save" (och som AI:ns text länkar till). */
function buildReview(res: CrewImportResult, dups: Map<number, CrewFlight>): Review {
  const base = (i: number): ReviewFlight => {
    const r = res.rows[i], m = res.meta[i];
    return { idx: i, date: r.date, route: m.label || r.aircraft_type || 'Flight', sub: [r.aircraft_type, r.registration, `${fmtHM(r.total_time)} h`].filter(Boolean).join(' · '), detail: '' };
  };
  const groups: ReviewGroup[] = [];
  const order = new Map<number, { suggestion: string; prev: string; next: string }>();
  const issues = dateOrderIssues(res.rows, res.meta);
  if (issues.length) {
    const one = issues.length === 1;
    issues.forEach((x) => order.set(x.idx, { suggestion: x.suggestion, prev: x.prev, next: x.next }));
    groups.push({
      id: 'order', todo: true, title: 'Dates out of order',
      about: `${one ? 'This date breaks' : 'These dates break'} the order of your file and ${one ? 'is' : 'are'} probably mistyped. Use the suggested date, keep ${one ? 'it' : 'them'} as written, or leave ${one ? 'it' : 'them'} out.`,
      flights: issues.map((x) => ({ ...base(x.idx), detail: x.prev && x.next ? `Between ${dayMonth(x.prev)} and ${dayMonth(x.next)} in your file` : `Next to ${dayMonth(x.prev || x.next)} in your file` })),
    });
  }
  const capped = res.meta.map((m, i) => ({ m, i })).filter(({ m }) => m.capped.length > 0);
  if (capped.length) {
    const one = capped.length === 1;
    groups.push({
      id: 'capped', todo: true, title: 'Times longer than the flight',
      about: `${one ? 'A time was' : 'Times were'} longer than the flight itself, so ${one ? 'it is' : 'they are'} cut to the flight time. Check against your file.`,
      flights: capped.map(({ m, i }) => ({
        ...base(i),
        detail: m.capped.map((c) => `${fieldLabel(c.field)} ${fmtHM(c.from)} → ${c.used ? fmtHM(c.to) : 'not used'}`).join(' · '),
      })),
    });
  }
  if (dups.size) {
    const one = dups.size === 1;
    groups.push({
      id: 'dups', todo: false, title: 'Already in your logbook',
      about: `Same date, aircraft type and flight time as ${one ? 'a flight' : 'flights'} in your crew logbook, so ${one ? "it's" : "they're"} left out and nothing is counted twice. Tap Include if ${one ? 'it is' : 'one is'} a different flight.`,
      flights: [...dups.entries()].sort((a, b) => a[0] - b[0]).map(([i, f]) => ({ ...base(i), detail: `In your logbook: ${[f.aircraft_type, `${fmtHM(f.total_time)} h`, f.source === 'import' ? 'imported' : ''].filter(Boolean).join(' · ')}` })),
    });
  }
  const same = res.meta.map((m, i) => ({ m, i })).filter(({ m }) => m.inherited);
  if (same.length) {
    const one = same.length === 1;
    groups.push({
      id: 'sameday', todo: false, title: 'Flights without their own date',
      about: `${one ? 'This flight has' : 'These flights have'} no date in your file and ${one ? 'takes' : 'take'} the date of the flight above, as the file is written.`,
      flights: same.map(({ i }) => ({ ...base(i), detail: `Same day as the row above (${res.meta[i].sheet})` })),
    });
  }
  // Förbandsflygning ur passets namn eller anteckning (rote, grupp, 3grp, förband …), 2026-11-28.
  const fmn = res.meta.map((m, i) => ({ m, i })).filter(({ m }) => !!m.formationWord);
  if (fmn.length) {
    const one = fmn.length === 1;
    const words = [...new Set(fmn.map(({ m }) => m.formationWord!))].slice(0, 5).map((w) => `"${w}"`).join(', ');
    groups.push({
      id: 'formation', todo: false, title: 'Formation flights from the names',
      about: `${one ? 'This flight says' : 'These flights say'} ${words} in the name or notes, so ${one ? 'it is' : 'they are'} logged as formation ${one ? 'flight' : 'flights'}. Your place in the formation isn't read; you can set it later with Edit.`,
      flights: fmn.map(({ m, i }) => ({ ...base(i), detail: `Read "${m.formationWord}"` })),
    });
  }
  return { groups, order };
}

// "What we found" utan AI (samma form som AI:ns: en mening, sedan CHECK/OK-rader med länkar till grupperna).
function localAnalysis(res: CrewImportResult, review: Review, known: boolean, format: string): string {
  const lines: string[] = [];
  const tabs = res.sheets.filter((s) => s.use === 'flights' && s.fileHours != null);
  const bad = tabs.filter((s) => Math.abs(s.hours - (s.fileHours ?? 0)) >= 0.05);
  const g = (id: string) => review.groups.find((x) => x.id === id);
  const order = g('order'), capped = g('capped');
  if (bad.length) lines.push(`CHECK: **${bad.length === 1 ? bad[0].name : `${bad.length} tabs`}** ${bad.length === 1 ? "doesn't" : "don't"} add up to the tab's own total.`);
  if (order) lines.push(`CHECK: [[order|${order.flights.length} ${order.flights.length === 1 ? 'flight' : 'flights'}]] ${order.flights.length === 1 ? 'has a date' : 'have dates'} that break the order of your file.`);
  if (capped) lines.push(`CHECK: [[capped|${capped.flights.length} ${capped.flights.length === 1 ? 'flight' : 'flights'}]] had times longer than the flight, so they were cut.`);
  if (tabs.length && !bad.length && lines.length < 3) lines.push(`OK: Every tab matches its own total${known && format ? ` in your **${format}**` : ''}.`);
  if (res.broughtForward && lines.length < 3) lines.push(`OK: **${fmtHM(res.broughtForward.hours)} h** from before the file can be added as previous experience.`);
  const head = lines.some((l) => l.startsWith('CHECK')) ? 'Almost everything looks right, but some things need a look.' : 'Your crew logbook is ready to save.';
  return [head, ...lines.slice(0, 3)].join('\n');
}

export default function CrewImportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Från onboardingen (crew): ✕ och Open logbook går till crew-flikarna i stället för tillbaka till onboardingen.
  const fromOnboarding = useLocalSearchParams<{ from?: string }>().from === 'onboarding';
  const close = () => (fromOnboarding ? router.replace(homeRoute('crew') as any) : router.back());
  const reload = useCrewFlightStore((s) => s.load);
  const [file, setFile] = useState<CrewFile | null>(null);
  const [out, setOut] = useState<CrewReadOutcome | null>(null);
  const [usedAi, setUsedAi] = useState(false);              // AI var tillåten för den här läsningen (samtycke + coins)
  const [stage, setStage] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [aiSummary, setAiSummary] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [dups, setDups] = useState<Map<number, CrewFlight>>(new Map());
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [dateFix, setDateFix] = useState<Map<number, string>>(new Map());
  // Timmar före filen: null = inte valt än (en sak att se över), true/false = användarens val.
  const [addBf, setAddBf] = useState<boolean | null>(null);
  const [bfExisting, setBfExisting] = useState(0);
  const [bfAdded, setBfAdded] = useState(0);
  const nav = useCheckNav();
  const toggleLeave = (i: number) => setExcluded((p) => { const n = new Set(p); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const toggleFix = (i: number, d: string) => setDateFix((p) => { const n = new Map(p); if (n.get(i) === d) n.delete(i); else n.set(i, d); return n; });

  // Laddskärmen med Blade-myntet (= pilotens och drönarens import).
  const [overlay, setOverlay] = useState<'hidden' | 'busy' | 'done'>('hidden');
  const overlayFade = useRef(new Animated.Value(1)).current;
  const overlayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAt = useRef(0);
  useEffect(() => () => { if (overlayTimer.current) clearTimeout(overlayTimer.current); }, []);
  useEffect(() => {
    if (overlay !== 'busy') { setStepIdx(0); return; }
    const id = setInterval(() => setStepIdx((i) => i + 1), 2000);
    return () => clearInterval(id);
  }, [overlay]);
  const finishOverlay = () => {
    setOverlay('done');
    overlayTimer.current = setTimeout(() => {
      Animated.timing(overlayFade, { toValue: 0, duration: 380, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => setOverlay('hidden'));
    }, 1100);
  };

  const res = out?.result ?? null;
  const review = useMemo<Review>(() => (res ? buildReview(res, dups) : { groups: [], order: new Map() }), [res, dups]);

  const fetchSummary = async (f: CrewFile, o: CrewReadOutcome | null, rv: Review | null, err?: string) => {
    setSummaryLoading(true);
    try {
      const r = o?.result;
      const txt = await generateCrewImportSummary({
        fileName: f.name,
        format: o?.spec.format,
        flights: r?.rows.length,
        hours: r ? Math.round(r.rows.reduce((n, x) => n + x.total_time, 0) * 10) / 10 : undefined,
        period: r ? periodOf(r.rows.map((x) => x.date)) : undefined,
        aircraft: r ? [...new Set(r.rows.map((x) => x.aircraft_type).filter(Boolean))].slice(0, 8) : undefined,
        tabs: r?.sheets.filter((s) => s.use === 'flights').map((s) => ({ name: s.name, flights: s.flights, hours: Math.round(s.hours * 10) / 10, fileHours: s.fileHours == null ? null : Math.round(s.fileHours * 10) / 10 })),
        broughtForwardHours: r?.broughtForward ? Math.round(r.broughtForward.hours * 10) / 10 : undefined,
        callsigns: r ? new Set(r.callsigns.map((c) => c.name)).size : undefined,
        droneRows: r?.droneRows || undefined,
        warnings: r?.warnings,
        reviewGroups: rv ? reviewForAi(rv.groups) : undefined,
        error: err,
      });
      setAiSummary(txt);
    } catch { setAiSummary(''); }
    finally { setSummaryLoading(false); }
  };

  const pick = async () => {
    setError(null); setDone(null);
    // AI läser layouten om användaren tillåter det och har coins; annars känns filen igen på enheten.
    const ai = hasTokenQuota() ? await askAiConsent() : false;
    const f = await pickCrewFile().catch((e: any) => { setError(e?.message ?? 'The file could not be read.'); return null; });
    if (!f) return;
    setFile(f); setOut(null); setUsedAi(ai); setAiSummary(''); setDups(new Map()); setExcluded(new Set()); setDateFix(new Map()); setAddBf(null); setBfAdded(0); nav.reset();
    setStage(0);
    if (overlayTimer.current) clearTimeout(overlayTimer.current);
    startedAt.current = Date.now();
    overlayFade.setValue(1);
    setOverlay('busy');
    try {
      const o = await readCrewImport(f, { useAi: ai, onStage: setStage });
      // Mot loggboken: samma datum, typ och tid på minuten = finns redan (lämnas utanför från början).
      const existing = new Map((await getCrewFlights()).filter((x) => x.source !== 'backfill').map((x) => [dupKey(x), x] as const));
      const d = new Map<number, CrewFlight>();
      o.result.rows.forEach((r, i) => { const hit = existing.get(dupKey(r)); if (hit) d.set(i, hit); });
      setBfExisting((await getCrewBackfill().catch(() => null))?.values.total ?? 0);
      setDups(d); setExcluded(new Set(d.keys()));
      setOut(o);
      if (!o.result.rows.length) {
        setOverlay('hidden');
        setError('No flights were found in the file. It needs a date and a flight time for each flight.');
        return;
      }
      finishOverlay();
      const rv = buildReview(o.result, d);
      // "What we found": AI:ns text när AI får användas och fungerade, annars skriven på enheten.
      if (ai && !o.aiError) fetchSummary(f, o, rv);
      else setAiSummary(localAnalysis(o.result, rv, o.known, o.spec.format));
    } catch (e: any) {
      setOverlay('hidden');
      const msg = e?.message ?? 'The file could not be read.';
      setError(msg);
      if (ai) fetchSummary(f, null, null, msg);
    }
  };

  const rows = res?.rows ?? [];
  const included = rows.length - excluded.size;
  // Ett rättat datum gäller också passen under det som ärvde datumet (samma flik, utan eget datum).
  const parentOf = useMemo(() => {
    const p: number[] = [];
    res?.meta.forEach((m, i) => { p[i] = m.inherited && i > 0 && res.meta[i - 1].sheet === m.sheet ? p[i - 1] : i; });
    return p;
  }, [res]);
  const keptRows = useMemo(() => rows.map((r, i) => ({ r, i })).filter(({ i }) => !excluded.has(i)).map(({ r, i }) => {
    const fix = dateFix.get(i) ?? dateFix.get(parentOf[i] ?? i);
    return fix ? { ...r, date: fix } : r;
  }), [rows, excluded, dateFix, parentOf]);
  const sum = (k: keyof CrewFlightInput) => keptRows.reduce((n, r) => n + (Number(r[k]) || 0), 0);

  const doImport = async () => {
    if (!keptRows.length) return;
    setSaving(true);
    try {
      const n = await insertCrewFlights(keptRows);
      // Efter passen, så att backfill-raden hamnar dagen före det första.
      if (addBf && res?.broughtForward) {
        await setCrewBackfill({ ...ZERO_CREW_BACKFILL, ...(res.broughtForward.values as Partial<CrewBackfill>) }, res.broughtForward.type);
        setBfAdded(res.broughtForward.hours);
      }
      await reload();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setDone(n);
    } catch (e: any) {
      setError(e?.message ?? 'Import failed.');
    } finally { setSaving(false); }
  };

  // ── "Before you save" ──────────────────────────────────────────────────────
  const checks: { key: string; status: CheckStatus; render: (first: boolean) => ReactNode }[] = [];
  if (res) {
    for (const g of review.groups) {
      const key = `review-${g.id}`, n = g.flights.length, status: CheckStatus = g.todo ? 'todo' : 'info';
      checks.push({
        key, status,
        render: (first) => (
          <CheckItem T={T} first={first} icon={GROUP_ICON[g.id] ?? 'search-outline'} title={g.title} status={status}
            statusText={g.todo ? `${n} TO CHECK` : `${n} ${n === 1 ? 'FLIGHT' : 'FLIGHTS'}`} summary={g.about}
            open={!!nav.open[key]} onToggle={() => nav.toggle(key)} highlight={nav.flash === key}>
            {g.flights.slice(0, 40).map((f) => {
              const o = g.id === 'order' ? review.order.get(f.idx) : undefined;
              const fixed = dateFix.get(f.idx);
              const row = <ReviewFlightRow T={T} f={fixed ? { ...f, date: fixed, detail: `Changed from ${dayMonth(f.date)}` } : f} left={excluded.has(f.idx)} onToggleLeave={() => toggleLeave(f.idx)} />;
              if (!o?.suggestion) return <View key={f.idx}>{row}</View>;
              return (
                <View key={f.idx} style={{ gap: 6 }}>
                  {row}
                  <TouchableOpacity onPress={() => { Haptics.selectionAsync().catch(() => {}); toggleFix(f.idx, o.suggestion); }} activeOpacity={0.8}
                    style={[st.fixBtn, fixed && { backgroundColor: Colors.primary + '1F', borderColor: Colors.primary }]} accessibilityRole="button">
                    <Ionicons name={fixed ? 'checkmark-circle' : 'calendar-outline'} size={14} color={fixed ? Colors.primary : Colors.textSecondary} />
                    <Text style={[st.fixText, fixed && { color: Colors.textPrimary }]}>{fixed ? `Using ${dayMonth(o.suggestion)} · tap to undo` : `Use ${dayMonth(o.suggestion)}`}</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
            {n > 40 && <Text style={{ color: T.text2, fontSize: 12.5, textAlign: 'center' }}>+ {n - 40} more {n - 40 === 1 ? 'flight' : 'flights'}</Text>}
          </CheckItem>
        ),
      });
    }
    // Timmar före filen → tidigare erfarenhet (användarbeslut: frågas vid import).
    const bf = res.broughtForward;
    if (bf) {
      const key = 'review-bf', status: CheckStatus = addBf == null ? 'todo' : 'done';
      checks.push({
        key, status,
        render: (first) => (
          <CheckItem T={T} first={first} icon="time-outline" title="Hours from before the file" status={status}
            statusText={addBf == null ? 'CHOOSE' : addBf ? 'ADDED' : 'NOT ADDED'}
            summary={`${fmtHM(bf.hours)} h are carried forward from before the first flight${bf.type ? ` (${bf.type})` : ''}, with NVG, rounds and more, but no flights. Add them as previous experience? They count in your totals, not in this year.`}
            open={!!nav.open[key]} onToggle={() => nav.toggle(key)} highlight={nav.flash === key}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {([[true, 'Add as previous experience'], [false, "Don't add"]] as const).map(([v, label]) => (
                <TouchableOpacity key={label} onPress={() => { Haptics.selectionAsync().catch(() => {}); setAddBf(v); }} activeOpacity={0.8}
                  accessibilityRole="radio" accessibilityState={{ selected: addBf === v }}
                  style={[st.choice, addBf === v && { borderColor: Colors.primary, backgroundColor: Colors.primary + '1F' }]}>
                  <Text style={[st.choiceText, addBf === v && { color: Colors.textPrimary }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {addBf && bfExisting > 0 ? <Text style={[st.bulletDesc, { color: Colors.warning }]}>This replaces the {fmtHM(bfExisting)} h of previous experience you already have.</Text> : null}
          </CheckItem>
        ),
      });
    }
    // Flikarnas egna summor.
    const tabs = res.sheets.filter((s) => s.use === 'flights');
    const withTotal = tabs.filter((s) => s.fileHours != null);
    if (withTotal.length) {
      const bad = withTotal.filter((s) => Math.abs(s.hours - (s.fileHours ?? 0)) >= 0.05).length;
      const key = 'review-tabs', status: CheckStatus = bad ? 'todo' : 'done';
      checks.push({
        key, status,
        render: (first) => (
          <CheckItem T={T} first={first} icon="checkmark-done-outline" title={withTotal.length === 1 ? 'The file’s own total' : 'Tab totals'} status={status}
            statusText={bad ? `${bad} TO CHECK` : 'MATCH'}
            summary={bad ? 'The flights don’t add up to the total written in your file. A row may be missing a time or a date.' : `The flights add up to the total written in ${withTotal.length === 1 ? 'your file' : 'every tab'}.`}
            open={!!nav.open[key]} onToggle={() => nav.toggle(key)} highlight={nav.flash === key}>
            {withTotal.map((s) => {
              const ok = Math.abs(s.hours - (s.fileHours ?? 0)) < 0.05;
              return (
                <View key={s.name} style={st.bulletRow}>
                  <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle'} size={15} color={ok ? Colors.success : Colors.warning} />
                  <Text style={[st.bulletDesc, { flex: 1 }]}><Text style={st.strong}>{s.name}</Text> · {s.flights} flights, {fmtHM(s.hours)} h{ok ? '' : ` · the file says ${fmtHM(s.fileHours ?? 0)} h`}</Text>
                </View>
              );
            })}
          </CheckItem>
        ),
      });
    }
    // Rader som inte blir flygningar.
    if (res.noDate.length || res.noTime.length) {
      const key = 'review-rows', status: CheckStatus = res.noDate.length ? 'todo' : 'info';
      checks.push({
        key, status,
        render: (first) => (
          <CheckItem T={T} first={first} icon="remove-circle-outline" title="Rows that aren’t flights" status={status}
            statusText={String(res.noDate.length + res.noTime.length)}
            summary={[res.noDate.length ? `${res.noDate.length} ${res.noDate.length === 1 ? 'row has' : 'rows have'} a time but no date` : '', res.noTime.length ? `${res.noTime.length} ${res.noTime.length === 1 ? 'row has' : 'rows have'} a date but no time (cancelled?)` : ''].filter(Boolean).join(', ') + '. They are not imported.'}
            open={!!nav.open[key]} onToggle={() => nav.toggle(key)} highlight={nav.flash === key}>
            {[...res.noDate.map((x) => `${x.sheet} · row ${x.row + 1} · ${fmtHM(x.total)} h, no date${x.label ? ` · ${x.label}` : ''}`),
              ...res.noTime.map((x) => `${x.sheet} · row ${x.row + 1} · ${dayMonth(x.date)}, no time${x.label ? ` · ${x.label}` : ''}`)].slice(0, 30).map((t) => (
              <Text key={t} style={st.bulletDesc} numberOfLines={2}>{t}</Text>
            ))}
          </CheckItem>
        ),
      });
    }
    // Besättningen: callsigns som blir personer att välja i Log flight.
    if (res.callsigns.length) {
      const key = 'review-crew';
      const byRole = new Map<string, string[]>();
      res.callsigns.forEach((c) => { if (!byRole.has(c.role)) byRole.set(c.role, []); byRole.get(c.role)!.push(c.name); });
      const unique = new Set(res.callsigns.map((c) => c.name)).size;
      checks.push({
        key, status: 'info',
        render: (first) => (
          <CheckItem T={T} first={first} icon="people-outline" title="Crew" status="info" statusText={String(unique)}
            summary={`${unique} ${unique === 1 ? 'name' : 'names'} from the crew columns become crew you can pick in Log flight, pilots and crew apart.`}
            open={!!nav.open[key]} onToggle={() => nav.toggle(key)} highlight={nav.flash === key}>
            {[...byRole.entries()].map(([role, names]) => (
              <Text key={role} style={st.bulletDesc}><Text style={st.strong}>{ROLE_LABEL[role] ?? role}</Text> · {names.slice(0, 60).join(', ')}{names.length > 60 ? ` +${names.length - 60}` : ''}</Text>
            ))}
          </CheckItem>
        ),
      });
    }
    if (res.droneRows) {
      checks.push({
        key: 'review-drone', status: 'info',
        render: (first) => (
          <CheckItem T={T} first={first} icon="hardware-chip-outline" title="Drone flights" status="info" statusText={String(res.droneRows)}
            summary={`${res.droneRows} drone ${res.droneRows === 1 ? 'flight' : 'flights'} on ${res.sheets.filter((s) => s.use === 'drone').map((s) => `"${s.name}"`).join(', ')} belong in the drone logbook and are not imported here.`} />
        ),
      });
    }
    const notes = [...res.warnings, ...(out?.aiError && usedAi ? [`The AI couldn't read the layout (${out.aiError}), so Blades matched the columns on your device. Check the columns under In this file.`] : [])];
    if (notes.length) {
      checks.push({
        key: 'review-notes', status: 'info',
        render: (first) => (
          <CheckItem T={T} first={first} icon="document-text-outline" title="Notes on your file" status="info" statusText={String(notes.length)}
            summary={`${notes.length} ${notes.length === 1 ? 'note' : 'notes'} from reading your file.`} open={!!nav.open['review-notes']} onToggle={() => nav.toggle('review-notes')}>
            {notes.map((w, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                <Ionicons name="information-circle-outline" size={14} color={T.text2} style={{ marginTop: 1 }} />
                <Text style={{ flex: 1, color: T.text2, fontSize: 12.5, lineHeight: 17 }}>{w}</Text>
              </View>
            ))}
          </CheckItem>
        ),
      });
    }
  }

  const types = [...new Set(keptRows.map((r) => (r.aircraft_type || '').toUpperCase()).filter(Boolean))].sort();
  // Summorna under "In this file": flygningarna, plus timmarna och momenten från före filen när användaren valt att
  // lägga till dem som tidigare erfarenhet (2026-11-27: rutnätet följer valet direkt).
  const bfVals = addBf && res?.broughtForward ? res.broughtForward.values : null;
  const bv = (...ks: string[]) => (bfVals ? ks.reduce((n, k) => n + (Number(bfVals[k]) || 0), 0) : 0);
  const tot = (ks: (keyof CrewFlightInput)[], bfKeys: string[] = ks as string[]) => ks.reduce((n, k) => n + sum(k), 0) + bv(...bfKeys);
  const cats: { label: string; value: string; show: boolean }[] = [
    { label: 'Flight time', value: fmtHM(tot(['total_time'], ['total'])), show: true },
    { label: 'Night', value: fmtHM(tot(['night'])), show: tot(['night']) > 0 },
    { label: 'NVG', value: fmtHM(tot(['nvg'])), show: tot(['nvg']) > 0 },
    { label: 'Instrument', value: fmtHM(tot(['imc'])), show: tot(['imc']) > 0 },
    { label: 'Transport', value: fmtHM(tot(['t_pax', 't_troop', 't_patrol', 't_police'])), show: tot(['t_pax', 't_troop', 't_patrol', 't_police']) > 0 },
    { label: 'Rounds fired', value: String(tot(['marksman_rounds', 'live_rounds'], ['door_live', 'door_blank', 'mks_live', 'mks_blank'])), show: tot(['marksman_rounds', 'live_rounds'], ['door_live', 'door_blank', 'mks_live', 'mks_blank']) > 0 },
    { label: 'Hoists', value: String(tot(['hoist_operator', 'hoist_swimmer'])), show: tot(['hoist_operator', 'hoist_swimmer']) > 0 },
    { label: 'Descents', value: String(tot(['rappels', 'fast_ropes'])), show: tot(['rappels', 'fast_ropes']) > 0 },
    { label: 'Pickups', value: String(tot(['ladders', 'fries'])), show: tot(['ladders', 'fries']) > 0 },
    { label: 'Patients', value: String(tot(['casevac', 'medevac'])), show: tot(['casevac', 'medevac']) > 0 },
    { label: 'Cargo cycles', value: String(tot(['sling_loads', 'bambi_drops'])), show: tot(['sling_loads', 'bambi_drops']) > 0 },
    { label: 'Landings', value: String(tot(['ld_day', 'ld_night'])), show: tot(['ld_day', 'ld_night']) > 0 },
    { label: 'Formation', value: String(sum('formation')), show: sum('formation') > 0 },
  ];
  const showReport = !!res && rows.length > 0 && done == null;
  const format = out ? `${out.spec.format}${out.known ? ' · recognised on your device' : !out.aiUsed ? ' · matched on your device' : ''}` : '';
  const linkIds = useMemo(() => new Set([...review.groups.map((g) => g.id), 'bf', 'tabs', 'rows', 'crew']), [review]);

  const steps = [
    { label: 'Read the file', state: overlay === 'done' || stage > 0 ? 'done' : 'active' },
    { label: 'Recognise the layout', state: overlay === 'done' || stage > 1 ? 'done' : stage === 1 ? 'active' : 'todo' },
    { label: 'Read every flight', state: overlay === 'done' || stage > 2 ? 'done' : stage === 2 ? 'active' : 'todo' },
    { label: 'Check against your logbook', state: overlay === 'done' ? 'done' : stage === 3 ? 'active' : 'todo' },
  ] as const;
  const ANALYZE = ['Finding the header row…', 'Matching the columns…', 'Looking for summary rows…', 'Checking the tabs…'];
  const progressLayer = overlay !== 'hidden' ? (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: overlayFade }]}>
      <BladeProgress
        status={overlay === 'done' ? 'done' : 'busy'}
        safeTop={false}
        eyebrow={overlay === 'done' ? 'IMPORT READY' : 'IMPORTING'}
        title={overlay === 'done' ? (rows.length === 1 ? '1 flight found' : `${rows.length.toLocaleString('en-US')} flights found`) : 'Importing your crew logbook'}
        body={overlay === 'done' ? 'Opening the preview…' : stage === 0 ? `Opening ${file?.name ?? 'the file'}.` : stage === 1 ? ANALYZE[stepIdx % ANALYZE.length] : 'Reading every flight on your device.'}
        steps={steps.map((x) => ({ label: x.label, state: x.state }))}
        progress={stage === 0 ? 0.08 : stage === 1 ? 0.7 : stage === 2 ? 0.85 : 0.95}
        progressMs={stage === 0 ? 1200 : stage === 1 ? 20000 : stage === 2 ? 2500 : 2000}
        startedAt={startedAt.current}
        footnote="Nothing is saved until you approve it."
      />
    </Animated.View>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background, paddingTop: Platform.OS === 'android' ? insets.top : 0 }}>
      {/* Toppen: bara ✕ (modalen har ingen egen rubrikrad) */}
      <View style={{ height: 52, justifyContent: 'center', paddingHorizontal: 12 }}>
        <TouchableOpacity onPress={close} hitSlop={12} style={{ width: 40, height: 40, justifyContent: 'center' }} accessibilityLabel="Close">
          <Ionicons name="close" size={24} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>
      <ScrollView ref={nav.scrollRef} contentContainerStyle={[st.content, showReport && { paddingBottom: FOOTER_SPACE + insets.bottom + 16 }]} keyboardShouldPersistTaps="handled">
        {done != null ? (
          <View style={[st.infoCard, { alignItems: 'center', gap: 10, paddingVertical: 26 }]}>
            <Ionicons name="checkmark-circle" size={44} color={Colors.success} />
            <Text style={{ fontSize: 22, fontWeight: '800', color: Colors.textPrimary }}>{done} {done === 1 ? 'flight' : 'flights'} imported</Text>
            <Text style={{ color: Colors.textSecondary, fontSize: 13, textAlign: 'center', lineHeight: 18 }}>They are in your crew logbook now. You can remove them again under Settings → Imported data.</Text>
            {bfAdded > 0 ? <Text style={{ color: Colors.textSecondary, fontSize: 13, textAlign: 'center', lineHeight: 18 }}>{fmtHM(bfAdded)} h from before the file were added as previous experience.</Text> : null}
            <TouchableOpacity style={st.primary} onPress={() => { if (fromOnboarding) { router.replace('/(tabs)/crew-log' as any); return; } router.back(); setTimeout(() => router.push('/(tabs)/crew-log' as any), 250); }}>
              <Text style={st.primaryText}>Open logbook</Text>
            </TouchableOpacity>
            {/* Äldre timmar som inte finns i filen: klumpsumma per fält (backfill, som i pilotläget). */}
            <TouchableOpacity style={st.chooseOtherBtn} onPress={() => router.push('/crew-imported?backfill=1' as any)} activeOpacity={0.7} hitSlop={8}>
              <Ionicons name="calculator-outline" size={15} color={Colors.primary} />
              <Text style={[st.chooseOtherText, { color: Colors.primary }]}>{bfAdded > 0 ? 'Check previous experience' : 'Hours from before this file? Backfill them'}</Text>
            </TouchableOpacity>
          </View>
        ) : !showReport ? (
          <>
            <View style={{ gap: 4, marginBottom: 2 }}>
              <Text style={st.title}>Import crew logbook</Text>
              <Text style={st.subtitle}>Bring the flight hours you already have, from any spreadsheet. Your totals are right from the first day.</Text>
            </View>
            {/* Uppladdningskortet: hela kortet är tryckytan (= pilotimporten) */}
            <TouchableOpacity style={st.uploadCard} onPress={pick} disabled={overlay !== 'hidden'} activeOpacity={0.9}>
              <View style={st.uploadIconWrap}>
                <Ionicons name="cloud-upload-outline" size={32} color={Colors.primary} />
              </View>
              <Text style={st.uploadTitle}>Choose file</Text>
              <Text style={st.uploadSub}>Excel or CSV, in any layout</Text>
            </TouchableOpacity>

            {error ? (
              <AnalysisCard T={T} failed loading={summaryLoading} text={aiSummary || error} fallback={error} />
            ) : null}

            <HowItWorks steps={HOW_IT_WORKS} />
            <View style={st.infoCard}>
              <Text style={st.infoTitle}>Accepted file formats</Text>
              {ACCEPTED_FORMATS.map((f) => (
                <View key={f.t} style={st.bulletRow}>
                  <Ionicons name={f.icon as any} size={15} color={Colors.primary} />
                  <Text style={st.bulletTerm}>{f.t}</Text>
                  <Text style={[st.bulletDesc, { flex: 1 }]}>{f.d}</Text>
                </View>
              ))}
            </View>
          </>
        ) : (
          <>
            {/* Rapporten (= pilot- och drönarimporten) */}
            <ReportHero T={T} flights={included} time={`${fmtHM(sum('total_time'))} h`} period={periodOf(keptRows.map((r) => r.date))}
              fileName={file?.name ?? ''} format={format} coins={out?.tokens ? tokensToCoins(out.tokens) : 0}
              totalRows={rows.length + res!.noDate.length} mappedRows={rows.length} toCheck={checks.filter((c) => c.status === 'todo').length} />

            <AnalysisCard T={T} loading={summaryLoading} text={summaryLoading ? null : aiSummary}
              linkIds={linkIds} onLink={(id) => nav.go(`review-${id}`)}
              fallback={`The summary isn't available right now. ${rows.length} flights are ready to import.`} />

            {checks.length > 0 && (
              <>
                <SectionLabel T={T}>BEFORE YOU SAVE</SectionLabel>
                <View onLayout={nav.onGroupLayout}>
                  <CheckGroup T={T}>{checks.map((c, i) => <View key={c.key} onLayout={nav.onItemLayout(c.key)}>{c.render(i === 0)}</View>)}</CheckGroup>
                </View>
              </>
            )}

            <SectionLabel T={T}>IN THIS FILE</SectionLabel>
            <View style={{ backgroundColor: T.card, borderRadius: 14, borderWidth: 1, borderColor: T.border, overflow: 'hidden' }}>
              <TotalsGrid T={T} items={cats.filter((c) => c.show).map(({ label, value }) => ({ label, value }))} />
              {bfVals ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 12, marginTop: -4 }}>
                  <Ionicons name="time-outline" size={13} color={Colors.success} />
                  <Text style={{ flex: 1, color: Colors.textSecondary, fontSize: 12, lineHeight: 16 }}>
                    Includes <Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{fmtHM(res!.broughtForward!.hours)} h</Text> and the counts from before the file, added as previous experience.
                  </Text>
                </View>
              ) : null}
              <ListRow T={T} icon="airplane-outline" label="Aircraft types" count={types.length}>
                {() => types.map((a) => (
                  <View key={a} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Ionicons name="airplane" size={13} color={Colors.textMuted} />
                    <Text style={{ flex: 1, color: Colors.textPrimary, fontSize: 13, fontWeight: '700', fontFamily: 'Menlo' }}>{a}</Text>
                  </View>
                ))}
              </ListRow>
              {res!.columns.length ? (
                <ListRow T={T} icon="list-outline" label="How your columns were read" count={res!.columns.length}>
                  {() => res!.columns.map((c) => (
                    <View key={`${c.header}|${c.field}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ flex: 1, color: Colors.textPrimary, fontSize: 12.5, fontFamily: 'Menlo' }} numberOfLines={1}>{c.header}</Text>
                      <Ionicons name="arrow-forward" size={12} color={Colors.textMuted} />
                      <Text style={{ flex: 1, textAlign: 'right', fontSize: 12.5, fontWeight: '600', color: c.field === 'keep' ? Colors.textMuted : Colors.primary }} numberOfLines={1}>{fieldLabel(c.field)}</Text>
                    </View>
                  ))}
                </ListRow>
              ) : null}
            </View>

            <View style={{ gap: 2, marginTop: 2 }}>
              <Text style={st.hint}>Nothing is saved until you tap Save.</Text>
              <TouchableOpacity style={st.chooseOtherBtn} onPress={pick} disabled={saving || overlay !== 'hidden'} activeOpacity={0.7} hitSlop={10}>
                <Ionicons name="swap-horizontal-outline" size={15} color={Colors.textSecondary} />
                <Text style={st.chooseOtherText}>Choose a different file</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
      {showReport ? (
        <SaveFooter T={T} label={included > 0 ? `Save ${included.toLocaleString('en-US')} ${included === 1 ? 'flight' : 'flights'}` : 'Nothing new to save'}
          saving={saving} disabled={included <= 0} onPress={doImport} bottom={insets.bottom} />
      ) : null}
      {progressLayer}
    </View>
  );
}

// Samma mått som pilotimportens introsida (app/import/index.tsx).
const st = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  title: { color: Colors.textPrimary, fontSize: 24, fontWeight: '800' },
  subtitle: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20 },
  uploadCard: { alignItems: 'center', gap: 8, paddingVertical: 26, paddingHorizontal: 18, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Colors.primary + '80', backgroundColor: Colors.primary + '0D' },
  uploadIconWrap: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary + '1A', borderWidth: 1, borderColor: Colors.primary + '33' },
  uploadTitle: { color: Colors.textPrimary, fontSize: 17, fontWeight: '800', marginTop: 2 },
  uploadSub: { color: Colors.textSecondary, fontSize: 12.5, textAlign: 'center', lineHeight: 17 },
  infoCard: { backgroundColor: Colors.card, borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, padding: 14, gap: 12 },
  infoTitle: { color: Colors.textMuted, fontSize: 10.5, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bulletTerm: { color: Colors.textPrimary, fontSize: 13, fontWeight: '700', fontFamily: 'Menlo' },
  bulletDesc: { color: Colors.textSecondary, fontSize: 12.5, lineHeight: 17 },
  strong: { color: Colors.textPrimary, fontWeight: '700' },
  hint: { color: Colors.textMuted, fontSize: 11, textAlign: 'center' },
  chooseOtherBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 6 },
  chooseOtherText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
  primary: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 15, alignSelf: 'stretch' },
  primaryText: { color: Colors.textInverse, fontSize: 16, fontWeight: '700' },
  choice: { flex: 1, minHeight: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated },
  choiceText: { fontSize: 13, fontWeight: '700', textAlign: 'center', color: Colors.textSecondary },
  fixBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', marginLeft: 8, paddingVertical: 7, paddingHorizontal: 11, borderRadius: 8, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated },
  fixText: { color: Colors.textSecondary, fontSize: 12.5, fontWeight: '700' },
});
