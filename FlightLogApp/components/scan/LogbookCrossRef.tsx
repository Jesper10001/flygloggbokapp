// "View as logbook" i skanningsrapporten: de skannade uppslagen ritade som loggbok, i liggande helskärm som
// "Dina böcker", med samma kolumner och rader som de fotade uppslagen (services/logbook/scanSpread.ts). Alla
// uppslag i skanningen finns med — svep mellan dem; vyn öppnar på uppslaget man tryckte på. Man lägger
// pappersboken bredvid och jämför. Nederst står vilket uppslag man är på.

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet, FlatList, useWindowDimensions, Image, TextInput, ScrollView, Keyboard, AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets, SafeAreaProvider } from 'react-native-safe-area-context';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import type { ScanRow } from '../../services/scanImport';
import type { PageGrid, GridColumn, Rect } from '../../services/scanGeometry';
import { scanSpreadAsLogbook, fieldOfColumn, gridColumnOf, columnKinds } from '../../services/logbook/scanSpread';
import { cellRect, cellRectIn } from '../../services/scanGeometry';
import { dittoSource } from '../../services/scanDitto';
import { inputValue, parseInput, shapeInput, label as fieldLabel, PLACE, UPPER, DURATION, CLOCK, COUNT } from '../../services/scanFields';
import { searchAirports } from '../../db/icao';
import { SpreadWebView } from '../logbook/SpreadWebView';
import { RingAdjuster } from './RingAdjuster';
import { cleanReason, norm as checkNorm, type CellCheck } from '../../services/scanCellCheck';

export interface ScannedSpread {
  page: number;                                         // uppslagets index i skanningen
  rows: ScanRow[];                                      // uppslagets rader (strukna visas överstrukna när man redigerar)
  grid: PageGrid | null;
  pageNumbers: { left: number | null; right: number | null };
}

// Ändra celler direkt i boken (nya Scan report): osäkra celler är röda, ändrade blå. Tryck på en cell → en
// ruta överst med en bit av fotot (cellen inringad, grannarna bredvid), vad Claude är osäker på och ett fält.
// Den första osäkra cellen väljs själv (kolumnvis vänster→höger, uppifrån och ned, med början längst upp till
// vänster eller i flygningen man tryckte på ögat för); när en cell är klar hoppar vyn till nästa, även till
// nästa uppslag.
export interface CrossRefEditing {
  cellState: (rowKey: string, field: string) => 'open' | 'changed' | null;
  issueFor: (rowKey: string, field: string) => { id: string; reason: string; options?: string[] } | null;
  photo: (page: number) => { uri: string; width: number; height: number } | null;
  onSave: (rowKey: string, field: string, value: string) => void;   // värdet i lagrat format (parseInput)
  onLooksRight: (issueId: string) => void;
  onChoose: (rowKey: string, field: string, value: string) => void;   // svarsalternativ (lagrat format)
  optionsFor: (rowKey: string, field: string) => string[];             // svarsalternativ utan fråga (t.ex. platser)
  // En kolumn som appen inte sparar (utan rubrik, eller "Other type of flight time"): användaren väljer vad den
  // är. gridIndex = kolumnen i uppslagets rutnät; fromKey = other_times-nyckeln vars värden flyttas till fältet.
  onNameColumn?: (page: number, gridIndex: number, field: string, fromKey: string | null) => void;
  // "Discard flight": raden stryks (sparas inte, t.ex. överstruken text som lästes som en flygning) eller tas tillbaka.
  onDiscard?: (rowKey: string, discard: boolean) => void;
  // Kontrollen av den röda ringen (services/scanCellCheck.ts): var cellen faktiskt står på fotot, och hur många
  // rader flygningens celler hittades bort från sin rad (övriga ringar på raden följer med).
  checkFor?: (rowKey: string, field: string) => CellCheck | null;
  rowShiftFor?: (rowKey: string) => number;
  // Dev scan logbook (store/devScanStore): svaret om ringen satt på rätt cell, per cell.
  ringVerdict?: (rowKey: string, field: string) => RingAnswer | null;
  onRingVerdict?: (v: {
    verdict: RingAnswer | null; page: number; rowKey: string; field: string; rowIndex: number; shownRow: number;
    check: string; open: boolean; value: string; rect: number[] | null;
  }) => void;
  // Dev scan logbook: "Adjust ring" — var ringen skulle ha suttit ([x, y, w, h] i fotots andelar), per cell.
  ringAdjusted?: (rowKey: string, field: string) => number[] | null;
  onRingAdjust?: (v: { page: number; rowKey: string; field: string; rowIndex: number; check: string; blades: number[]; fixed: number[] | null }) => void;
}
const toRect = (a: number[]): Rect => ({ x: a[0], y: a[1], w: a[2], h: a[3] });
const q3 = (n: number) => Math.round(n * 1000) / 1000;
const fromRect = (r: Rect) => [q3(r.x), q3(r.y), q3(r.w), q3(r.h)];
type RingAnswer = 'right' | 'wrong' | 'unsure';
const RING_ANSWERS: { v: RingAnswer; label: string }[] = [{ v: 'right', label: 'Right cell' }, { v: 'wrong', label: 'Wrong cell' }, { v: 'unsure', label: "Can't tell" }];

// Korta namn på knapparna när man väljer vad en kolumn är.
const KIND_LABEL: Record<string, string> = { se_time: 'SE time', me_time: 'ME time', sim: 'FSTD', tng_count: 'Touch-and-goes' };
const kindLabel = (f: string) => KIND_LABEL[f] ?? fieldLabel(f);

type CrossRefProps = {
  spreads: ScannedSpread[];
  initialPage: number;                 // uppslaget man tryckte på
  initialRowKey?: string;              // ögat på ett flight card: börja i den flygningens första osäkra cell
  rowsPerPage: number;
  timeFormat: 'decimal' | 'hhmm';
  onClose: () => void;
  editing?: CrossRefEditing;
};

// Helskärmen är en Modal som vrids till liggande. Fönstrets mått (useWindowDimensions) och appens safe area
// uppdateras inte alltid när en Modal vrids — vyn blev då mörk (boken ritades bara i liggande) eller ritades
// med stående bredd. Därför: egen SafeAreaProvider i Modalen (marginaler för just den), och bredd och höjd
// mäts på vyns egen yta (onLayout).
export function LogbookCrossRef(p: CrossRefProps) {
  const closeRef = useRef<() => void>(p.onClose);
  return (
    <Modal visible animationType="fade" supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']} onRequestClose={() => closeRef.current()}>
      <SafeAreaProvider>
        <CrossRefBody {...p} closeRef={closeRef} />
      </SafeAreaProvider>
    </Modal>
  );
}

function CrossRefBody(p: CrossRefProps & { closeRef: MutableRefObject<() => void> }) {
  // Stående när man rättar celler (2026-12-01, skiss BBTMbNtJ8fLkcwe8PBnRJn): den digitala utritningen i läsbar
  // storlek överst (svep i sidled över uppslaget), kortet med fotobiten och frågan under, fältet ovanför
  // tangentbordet. Bara visningen ("View as logbook" utan rättning) ligger kvar liggande.
  const portrait = !!p.editing;
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);   // vyns egen yta (onLayout)
  const width = box?.w ?? win.width, height = box?.h ?? win.height;
  const sizeRef = useRef({ w: width, h: height });
  sizeRef.current = { w: width, h: height };
  const [ready, setReady] = useState(false);       // dölj boken tills orienteringen lagt sig (ingen stående blixt)
  const [leaving, setLeaving] = useState(false);
  const listRef = useRef<FlatList>(null);

  const books = useMemo(
    () => p.spreads.map((sp) => ({ sp, ...scanSpreadAsLogbook(sp.rows, sp.grid, sp.pageNumbers, p.rowsPerPage, !!p.editing) })),
    [p.spreads, p.rowsPerPage, !!p.editing], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const startIdx = Math.max(0, books.findIndex((b) => b.sp.page === p.initialPage));
  const [idx, setIdx] = useState(startIdx);
  const cur = books[Math.min(idx, books.length - 1)];
  // Vald cell (redigeringsläget) och dess värde i fältet.
  // gridIndex: kolumnen i fotots rutnät (för fotobiten och för att namnge en kolumn utan fält).
  const [sel, setSel] = useState<{ page: number; rowKey: string; field: string | null; colLabel: string; slot: number; colId: string;
    gridIndex: number | null; fromKey: string | null } | null>(null);
  // Efter en rättad cell: hoppa till nästa när rapporten räknat om vilka celler som är osäkra.
  const [advance, setAdvance] = useState<{ bi: number; slot: number; colId: string } | null>(null);
  const [allDone, setAllDone] = useState(false);
  const [stayed, setStayed] = useState(false);   // "Stay": rutan döljs så att man kan dubbelkolla sina rättningar
  const [draft, setDraft] = useState('');
  const [bad, setBad] = useState(false);
  const [clearSel, setClearSel] = useState(0);
  const ed = p.editing;
  const rowOf = (page: number, key: string) => p.spreads.find((x) => x.page === page)?.rows.find((r) => r.key === key) ?? null;
  const marksOf = (b: (typeof books)[number]) => {
    if (!ed) return undefined;
    const m: Record<string, 'unsure' | 'changed'> = {};
    const cols = [...b.template.left_columns, ...b.template.right_columns];
    b.slotKeys.forEach((key, i) => {
      if (!key) return;
      for (const c of cols) {
        const f = fieldOfColumn(c);
        const st = f ? ed.cellState(key, f) : null;
        if (st) m[`${i}:${c.id}`] = st === 'open' ? 'unsure' : 'changed';
      }
    });
    return m;
  };
  const marksBy = useMemo(() => books.map(marksOf), [books, ed]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (b: (typeof books)[number], slot: number, colId: string) => {
    const key = b.slotKeys[slot];
    const col = [...b.template.left_columns, ...b.template.right_columns].find((c) => c.id === colId);
    const row = key ? rowOf(b.sp.page, key) : null;
    if (!row || !col) return;
    const field = fieldOfColumn(col);
    const gridIndex = b.fromPhoto ? gridColumnOf(b.sp.grid, colId) : null;
    const fromKey = !field && col.flightKey && /^other/.test(col.flightKey) ? col.flightKey : null;
    setSel({ page: b.sp.page, rowKey: row.key, field, colLabel: col.label, slot, colId, gridIndex, fromKey });
    setDraft(field ? inputValue(row.data, field, p.timeFormat) : '');
    setBad(false);
  };
  // De osäkra cellerna i ett uppslag i den ordning de rättas: kolumnvis vänster→höger, uppifrån och ned.
  const openCells = (bi: number) => {
    const b = books[bi], m = marksBy[bi];
    if (!b || !m) return [] as { slot: number; colId: string; rowKey: string; field: string }[];
    const out: { slot: number; colId: string; rowKey: string; field: string }[] = [];
    const seen = new Set<string>();
    for (const c of [...b.template.left_columns, ...b.template.right_columns]) {
      const f = fieldOfColumn(c);
      if (!f) continue;
      b.slotKeys.forEach((key, i) => {
        if (!key || m[`${i}:${c.id}`] !== 'unsure' || seen.has(`${key}|${f}`)) return;
        seen.add(`${key}|${f}`);
        out.push({ slot: i, colId: c.id, rowKey: key, field: f });
      });
    }
    return out;
  };
  // Välj en cell i ett uppslag (byter uppslag vid behov) och markera den i boken.
  const [selTick, setSelTick] = useState(0);
  const selectAt = (bi: number, slot: number, colId: string) => {
    if (bi !== idx) {
      setIdx(bi);
      try { listRef.current?.scrollToIndex({ index: bi, animated: true }); } catch { /* listan inte klar */ }
    }
    pick(books[bi], slot, colId);
    setSelTick((n) => n + 1);
  };
  // Nästa osäkra cell efter en position: först resten av uppslaget, sedan följande uppslag, sist från början.
  const selectNext = (bi: number, after: { slot: number; colId: string } | null) => {
    const order = (i: number) => openCells(i);
    const here = order(bi);
    let from = 0;
    if (after) {
      const cols = [...books[bi].template.left_columns, ...books[bi].template.right_columns].map((c) => c.id);
      const pos = (c: { slot: number; colId: string }) => cols.indexOf(c.colId) * 10000 + c.slot;
      const k = here.findIndex((c) => pos(c) > pos(after));
      from = k < 0 ? here.length : k;
    }
    // Klar med uppslaget → alltid vidare till nästa uppslag (även om det inte har något osäkert), och där till dess
    // första osäkra cell.
    if (after && !here.slice(from).length && bi < books.length - 1) {
      const nb = bi + 1, first = order(nb)[0];
      if (first) selectAt(nb, first.slot, first.colId);
      else { setIdx(nb); setSel(null); try { listRef.current?.scrollToIndex({ index: nb, animated: true }); } catch { /* listan inte klar */ } }
      return true;
    }
    const tries: { bi: number; list: ReturnType<typeof openCells> }[] = [{ bi, list: here.slice(from) }];
    for (let j = 1; j < books.length; j++) tries.push({ bi: (bi + j) % books.length, list: order((bi + j) % books.length) });
    tries.push({ bi, list: here.slice(0, from) });
    for (const t of tries) if (t.list.length) { selectAt(t.bi, t.list[0].slot, t.list[0].colId); return true; }
    return false;
  };
  const unpick = () => { setSel(null); setBad(false); setClearSel((n) => n + 1); };
  // En kolumn utan fält: välj vad den är (gäller hela kolumnen), sedan står fältet för cellen öppet.
  const selBook = sel ? books.find((b) => b.sp.page === sel.page) ?? null : null;
  const selSkip = !!(sel && rowOf(sel.page, sel.rowKey)?.skip);   // den valda flygningen är struken
  const naming = !!(sel && !sel.field && sel.gridIndex != null && ed?.onNameColumn && selBook && !selSkip);
  const kinds = naming && sel && selBook ? columnKinds(selBook.template, sel.colId) : { kinds: [] as string[], guess: null };
  const [renamed, setRenamed] = useState<{ page: number; slot: number; colId: string } | null>(null);
  const nameColumn = (field: string) => {
    if (!sel || sel.gridIndex == null || !ed?.onNameColumn) return;
    Haptics.selectionAsync().catch(() => {});
    ed.onNameColumn(sel.page, sel.gridIndex, field, sel.fromKey);
    setRenamed({ page: sel.page, slot: sel.slot, colId: sel.colId });
  };
  // "Discard flight": raden stryks och vyn går vidare till nästa osäkra cell. "Restore flight" tar tillbaka den
  // (cellen står kvar vald, nu med fältet).
  const discard = () => {
    if (!sel || !ed?.onDiscard) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    const bi = books.findIndex((x) => x.sp.page === sel.page);
    ed.onDiscard(sel.rowKey, true);
    unpick();
    if (bi >= 0) setAdvance({ bi, slot: sel.slot, colId: sel.colId });
  };
  const restore = () => {
    if (!sel || !ed?.onDiscard) return;
    Haptics.selectionAsync().catch(() => {});
    ed.onDiscard(sel.rowKey, false);
  };
  // "Previous": cellerna man varit på, i ordning (även de som redan är rättade eller strukna). Tillbaka tar bort
  // den senaste; att välja en ny cell lägger till den man lämnar.
  type Pos = { page: number; rowKey: string; colId: string };
  const [hist, setHist] = useState<Pos[]>([]);
  const lastPos = useRef<Pos | null>(null);
  const backing = useRef(false);
  useEffect(() => {
    if (!sel) return;
    const pos = { page: sel.page, rowKey: sel.rowKey, colId: sel.colId };
    const last = lastPos.current;
    lastPos.current = pos;
    if (backing.current) { backing.current = false; return; }
    if (last && !(last.page === pos.page && last.rowKey === pos.rowKey && last.colId === pos.colId)) setHist((h) => [...h.slice(-49), last]);
  }, [sel?.page, sel?.rowKey, sel?.colId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Utan vald cell ("Nothing left to check") går Previous till cellen man just var på.
  const goPrev = () => {
    const prev = sel ? hist[hist.length - 1] : lastPos.current;
    if (!prev) return;
    if (sel) setHist((h) => h.slice(0, -1));
    const bi = books.findIndex((b) => b.sp.page === prev.page);
    const slot = bi >= 0 ? books[bi].slotKeys.indexOf(prev.rowKey) : -1;
    const hasCol = bi >= 0 && [...books[bi].template.left_columns, ...books[bi].template.right_columns].some((c) => c.id === prev.colId);
    if (slot < 0 || !hasCol) return;
    Haptics.selectionAsync().catch(() => {});
    backing.current = true;
    setAllDone(false);
    setStayed(false);
    selectAt(bi, slot, prev.colId);
  };
  // Kolumnen har fått sitt fält (boken ritas om med nya rubriken) → samma cell igen, nu med fältet att skriva i.
  useEffect(() => {
    if (!renamed) return;
    setRenamed(null);
    const bi = books.findIndex((b) => b.sp.page === renamed.page);
    if (bi >= 0) selectAt(bi, renamed.slot, renamed.colId);
  }, [renamed, books]); // eslint-disable-line react-hooks/exhaustive-deps
  const selRow = sel ? rowOf(sel.page, sel.rowKey) : null;
  // Ett ditto-tecken ("-::-") i cellen: raden ovanför där värdet står utskrivet ringas också in.
  const selSrc = sel && selRow ? dittoSource(p.spreads.find((x) => x.page === sel.page)?.rows ?? [], selRow, sel.field) : null;
  const selIssue = sel?.field && ed ? ed.issueFor(sel.rowKey, sel.field) : null;
  const selOpen = !!(sel?.field && ed && ed.cellState(sel.rowKey, sel.field) === 'open');
  // Kontrollen av ringen: cellen där den hittades, raden den står på och det som står skrivet där.
  const selCheck = sel?.field && ed?.checkFor ? ed.checkFor(sel.rowKey, sel.field) : null;
  const selShift = sel && ed?.rowShiftFor ? ed.rowShiftFor(sel.rowKey) : 0;
  const rowShown = selRow ? (selCheck && selCheck.row > 0 && selCheck.status !== 'pending' ? selCheck.row : selRow.rowIndex + selShift) : 0;
  const checked = !!selCheck && (selCheck.status === 'ok' || selCheck.status === 'moved' || selCheck.status === 'found');
  // Står något annat på fotot än det som lästes: det sägs i frågan och blir första förslaget ovanför tangentbordet.
  const seen = (() => {
    const f = sel?.field;
    if (!f || !selRow || !selCheck || selCheck.written == null || selRow.data.ditto?.includes(f)) return { note: '', opt: null as string | null };
    const cur = String((selRow.data as any)[f] ?? '');
    const numeric = DURATION.has(f) || CLOCK.has(f) || COUNT.has(f) || f === 'date';
    const w = selCheck.written;
    if (!w) return { note: checkNorm(cur, numeric) ? ' The cell looks empty on your photo.' : '', opt: null };
    const stored = parseInput(f, w, p.timeFormat);
    const alike = stored != null && (DURATION.has(f)
      ? Math.abs((parseFloat(stored) || 0) - (parseFloat(cur) || 0)) < 0.01
      : checkNorm(stored, numeric) === checkNorm(cur, numeric));
    return alike ? { note: '', opt: null } : { note: ` On your photo it says "${w}".`, opt: stored || null };
  })();
  const unchanged = !!(sel?.field && selRow && draft === inputValue(selRow.data, sel.field, p.timeFormat));
  const commit = () => {
    if (!sel?.field || !ed || !selRow) { unpick(); return; }
    const bi = books.findIndex((x) => x.sp.page === sel.page);
    if (unchanged) {
      if (selOpen && selIssue) ed.onLooksRight(selIssue.id);
    } else {
      const v = parseInput(sel.field, draft, p.timeFormat);
      if (v == null) { setBad(true); return; }
      ed.onSave(sel.rowKey, sel.field, v);
    }
    unpick();
    if (bi >= 0) setAdvance({ bi, slot: sel.slot, colId: sel.colId });
  };
  // Ett svarsalternativ ovanför tangentbordet: spara det och gå vidare till nästa osäkra cell.
  const choose = (value: string) => {
    if (!sel?.field || !ed) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const bi = books.findIndex((x) => x.sp.page === sel.page);
    ed.onChoose(sel.rowKey, sel.field, value);
    unpick();
    if (bi >= 0) setAdvance({ bi, slot: sel.slot, colId: sel.colId });
  };
  // Svarsalternativen: frågans eller cellens förslag; för platser sökträffar på det man skriver.
  const [hits, setHits] = useState<string[]>([]);
  // Dev scan logbook: satt ringen på rätt cell? Ringen som visades sparas med svaret (fotots andelar).
  const ringNow = sel?.field && ed?.ringVerdict ? ed.ringVerdict(sel.rowKey, sel.field) : null;
  // Blades ring för den valda cellen (fotots andelar): kontrollens cell lagd på bokens linjer, kontrollens cell,
  // annars rutnätets.
  const ringRectNow = (): Rect | null => {
    if (!sel?.field || !selRow) return null;
    const grid = p.spreads.find((x) => x.page === sel.page)?.grid ?? null;
    const col = sel.gridIndex != null ? grid?.columns[sel.gridIndex] ?? null : null;
    const ri = selRow.rowIndex + (selCheck?.rect ? 0 : selShift);
    return selCheck?.snapped ?? selCheck?.rect ?? (grid ? (col ? cellRectIn(grid, ri, col) : cellRect(grid, ri, sel.field)) : null);
  };
  const selAdj = sel?.field && ed?.ringAdjusted ? ed.ringAdjusted(sel.rowKey, sel.field) : null;
  const [adjusting, setAdjusting] = useState(false);
  const openAdjust = () => { if (!ringRectNow()) return; Keyboard.dismiss(); setAdjusting(true); };
  const answerRing = (v: RingAnswer) => {
    if (!sel?.field || !selRow || !ed?.onRingVerdict) return;
    Haptics.selectionAsync().catch(() => {});
    const r = ringRectNow();
    const q = (n: number) => Math.round(n * 1000) / 1000;
    ed.onRingVerdict({
      verdict: ringNow === v ? null : v, page: sel.page, rowKey: sel.rowKey, field: sel.field, rowIndex: selRow.rowIndex,
      shownRow: rowShown, check: selCheck?.status ?? 'none', open: selOpen, value: String((selRow.data as any)[sel.field] ?? ''),
      rect: r ? [q(r.x), q(r.y), q(r.w), q(r.h)] : null,
    });
  };
  const baseOpts = sel?.field && ed
    ? [...new Set([...(seen.opt ? [seen.opt] : []), ...(selIssue?.options?.length ? selIssue.options : ed.optionsFor(sel.rowKey, sel.field))])]
    : [];
  const typing = !!(sel?.field && PLACE.has(sel.field) && !unchanged && draft.trim().length >= 2);
  useEffect(() => {
    if (!typing) { setHits([]); return; }
    let alive = true;
    searchAirports(draft.trim(), 5).then((h: any[]) => { if (alive) setHits(h.map((x) => String(x.icao).toUpperCase()).filter((c) => c && c !== draft.trim().toUpperCase()).slice(0, 5)); }).catch(() => {});
    return () => { alive = false; };
  }, [typing, draft]);
  const chipOpts = typing && hits.length ? hits : baseOpts;
  // Tangentbordets höjd: raden med alternativ ligger precis ovanför bokstäverna.
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const a = Keyboard.addListener('keyboardWillShow', (e) => setKb(e.endCoordinates.height));
    const b = Keyboard.addListener('keyboardWillHide', () => setKb(0));
    const c = Keyboard.addListener('keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    return () => { a.remove(); b.remove(); c.remove(); };
  }, []);
  useEffect(() => {
    if (!advance) return;
    setAdvance(null);
    if (!selectNext(advance.bi, advance)) setAllDone(true);
  }, [advance, marksBy]); // eslint-disable-line react-hooks/exhaustive-deps

  // Vid öppning: välj den första osäkra cellen (i flygningen man tryckte på ögat för, annars i uppslaget).
  // Väntar tills vyn ligger ned (och rotationen lagt sig): fältet får fokus direkt, och ett tangentbord som
  // kommer upp under rotationen blir kvar i stående läge.
  const autoPicked = useRef(false);
  useEffect(() => {
    if (!ready || !ed || autoPicked.current || (!portrait && !(width > height))) return;
    const t = setTimeout(() => {
      autoPicked.current = true;
      if (p.initialRowKey) {
        const bi = books.findIndex((b) => b.slotKeys.includes(p.initialRowKey!));
        const first = bi >= 0 ? openCells(bi).find((c) => c.rowKey === p.initialRowKey) : null;
        if (first) { selectAt(bi, first.slot, first.colId); return; }
      }
      if (!selectNext(startIdx, null)) setAllDone(true);
    }, 550);
    return () => clearTimeout(t);
  }, [ready, width, height]); // eslint-disable-line react-hooks/exhaustive-deps
  const openCount = cur && ed ? Object.values(marksBy[Math.min(idx, books.length - 1)] ?? {}).filter((m) => m === 'unsure').length : 0;

  const label = (b: (typeof books)[number]) => (b.sp.pageNumbers.left ? `p. ${b.spread.page_left}–${b.spread.page_right}` : `Spread ${b.sp.page + 1}`);

  // Liggande medan boken visas. Ett enda låsanrop kan nekas medan helskärmen visas (eller något annat stängs), och
  // då blev vyn stående och mörk: låset upprepas tills skärmen ligger ned. Lyckas det inte ritas boken ändå,
  // med en knapp som försöker vrida igen — aldrig en tom skärm.
  const [rotTick, setRotTick] = useState(0);
  const [upright, setUpright] = useState(false);
  useEffect(() => {
    if (portrait) { ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {}); return; }
    const lock = () => { ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {}); };
    lock();
    let n = 0;
    const iv = setInterval(() => {
      const d = sizeRef.current;
      if (d.w > d.h || ++n > 12) { clearInterval(iv); return; }
      lock();
    }, 250);
    const late = setTimeout(() => setUpright(true), 1800);
    return () => { clearInterval(iv); clearTimeout(late); };
  }, [rotTick]);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 260);
    // Tillbaka från bakgrunden: liggande igen.
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setRotTick((n) => n + 1); });
    return () => { clearTimeout(t); sub.remove(); };
  }, []);

  // Håll uppslaget kvar vid breddändring (rotation).
  useEffect(() => {
    const t = setTimeout(() => { try { listRef.current?.scrollToIndex({ index: idx, animated: false }); } catch { /* listan inte klar */ } }, 60);
    return () => clearTimeout(t);
  }, [width]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stäng: töm boken, lås stående (vänta aldrig på lockAsync) och stäng strax efter.
  p.closeRef.current = () => close();
  const close = () => {
    setLeaving(true);
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    setTimeout(p.onClose, 230);
  };
  const go = (to: number) => {
    const n = Math.max(0, Math.min(books.length - 1, to));
    setIdx(n);
    setSel(null);
    try { listRef.current?.scrollToIndex({ index: n, animated: true }); } catch { /* listan inte klar */ }
  };

  const landscape = width > height;
  const showBook = portrait || landscape || upright;
  // Plats för frågan ovanför listen på tangentbordet: kortets fasta delar (avstånd överst 6, ram 2, marginaler 12,
  // platsraden 26 + 5, luft 2 = 53) och i Dev scan ringraden (22 + 3) dras av; en rad text är 16 pt. Högst 2 rader
  // i Dev scan, 3 annars, minst 1. Fotobiten är 56 pt hög och ryms bredvid.
  const [dockH, setDockH] = useState(57);
  const roomAbove = kb > 0 ? height - kb - dockH : height - dockH - insets.bottom;
  const reasonLines = Math.max(1, Math.min(ed?.onRingVerdict ? 2 : 3, Math.floor((roomAbove - 53 - (ed?.onRingVerdict ? 25 : 0)) / 16)));
  // Var cellen är: sidan (vänster eller höger i uppslaget), raden och kolumnen.
  const selWhere = (() => {
    if (!sel || !selBook || !selRow) return null;
    const left = selBook.template.left_columns.some((c) => c.id === sel.colId);
    const pn = selBook.sp.pageNumbers;
    const page = left ? pn.left : (pn.right ?? (pn.left != null ? pn.left + 1 : null));
    return {
      page, side: left ? 'left' : 'right', row: rowShown, rows: selBook.spread.rowsPerSpread ?? p.rowsPerPage,
      col: sel.field ? fieldLabel(sel.field) : sel.colLabel || 'Column without a name',
    };
  })();
  const whereText = selWhere
    ? `${selWhere.page != null ? `Page ${selWhere.page} ${selWhere.side}` : `${selWhere.side === 'left' ? 'Left' : 'Right'} page`} · Row ${selWhere.row} of ${selWhere.rows} · ${selWhere.col}`
    : '';   // stående bara om vridningen inte gick
  const many = books.length > 1;

  // ── Stående (rättning) ──
  // Förloppet överst: hur många osäkra celler som fanns när vyn öppnades och hur många som är kvar.
  const remaining = ed ? marksBy.reduce((a, m) => a + Object.values(m ?? {}).filter((x) => x === 'unsure').length, 0) : 0;
  const startOpen = useRef<number | null>(null);
  if (startOpen.current == null && ed && ready) startOpen.current = remaining;
  const total = Math.max(startOpen.current ?? remaining, remaining);
  const done = total - remaining;
  const pagesLabel = (b: (typeof books)[number]) => (b.sp.pageNumbers.left ? `Pages ${b.spread.page_left}–${b.spread.page_right}` : `Spread ${b.sp.page + 1}`);
  // Vilken sida av uppslaget som syns och om den valda cellen syns (SpreadWebView onView): sidknapparna 58 | 59 och
  // "Back to the cell".
  const [view, setView] = useState<{ side: 'left' | 'right'; selVisible: boolean | null }>({ side: 'left', selVisible: null });
  useEffect(() => { setView({ side: 'left', selVisible: null }); }, [idx]);
  const [goSideReq, setGoSideReq] = useState<{ side: 'left' | 'right'; n: number } | null>(null);
  const [showSelTick, setShowSelTick] = useState(0);
  // Tangentbordet upp eller ned: boken får en annan höjd, och den valda cellen rullas fram igen.
  useEffect(() => {
    if (!portrait || !sel) return;
    const t = setTimeout(() => setShowSelTick((n) => n + 1), 320);
    return () => clearTimeout(t);
  }, [kb]); // eslint-disable-line react-hooks/exhaustive-deps
  // Fältet öppnas inte av sig självt (man kan svara med förslagen eller Looks right utan tangentbord), men skrev man
  // i förra cellen öppnas det i nästa också.
  const wantKb = useRef(false);
  const tight = kb > 0 && height < 760;   // liten skärm med tangentbord: lägre fotobit, kortare fråga
  const snipW = Math.max(160, width - insets.left - insets.right - 24 - 24 - 2);
  const snipH = tight ? 56 : 80;

  // Delar av rutan som är desamma i liggande och stående.
  const whereEl = selWhere ? (
    <View style={[s.whereBox, portrait && s.whereBoxP]} accessibilityRole="text" accessibilityLabel={`Page ${selWhere.page ?? ''} ${selWhere.side}, row ${selWhere.row} of ${selWhere.rows}, column ${selWhere.col}`}>
      <WhereItem label="PAGE" value={selWhere.page != null ? String(selWhere.page) : '–'} sub={selWhere.side} first />
      <WhereItem label="ROW" value={String(selWhere.row)} sub={`of ${selWhere.rows}`} />
      <WhereItem label="COLUMN" value={selWhere.col} grow />
    </View>
  ) : null;
  const prevEl = hist.length > 0 ? (
    <TouchableOpacity onPress={goPrev} style={s.topBtn} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="button" accessibilityLabel="Previous" accessibilityHint="Goes back to the cell you checked before this one">
      <Ionicons name="chevron-back" size={14} color="#FFFFFF" />
      <Text style={s.topBtnText}>Previous</Text>
    </TouchableOpacity>
  ) : null;
  const discardEl = ed?.onDiscard ? (selSkip ? (
    <TouchableOpacity onPress={restore} style={[s.topBtn, s.restoreBtn, portrait && s.topBtnP]} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="button">
      <Ionicons name="arrow-undo" size={14} color={Colors.primary} />
      <Text style={[s.topBtnText, { color: Colors.primary }]}>Restore flight</Text>
    </TouchableOpacity>
  ) : (
    <TouchableOpacity onPress={discard} style={[s.topBtn, s.discardBtn, portrait && s.topBtnP]} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="button" accessibilityHint="This row is not saved. You can restore it.">
      <Ionicons name="trash-outline" size={14} color={Colors.danger} />
      <Text style={[s.topBtnText, { color: Colors.danger }]}>Discard flight</Text>
    </TouchableOpacity>
  )) : null;
  // Nyckel per cell: fotobiten byggs om från början för varje vald cell, så att den aldrig visar förra cellens bild.
  const snippetEl = sel && selRow ? (
    <CellSnippet key={`${sel.page}|${sel.rowKey}|${sel.field ?? sel.colId}`} photo={ed?.photo(sel.page) ?? null} grid={p.spreads.find((x) => x.page === sel.page)?.grid ?? null}
      rowIndex={selRow.rowIndex + (selCheck?.rect ? 0 : selShift)} field={sel.field} danger={selOpen} srcRowIndex={selSrc?.rowIndex ?? null}
      col={sel.gridIndex != null ? p.spreads.find((x) => x.page === sel.page)?.grid?.columns[sel.gridIndex] ?? null : null}
      override={selAdj ? toRect(selAdj) : selCheck?.snapped ?? selCheck?.rect ?? null} rowOnly={!selAdj && selCheck?.status === 'missing'}
      badge={selAdj ? 'adjusted' : checked ? 'checked' : selCheck?.status === 'pending' ? 'pending' : null}
      w={portrait ? snipW : undefined} h={portrait ? snipH : undefined} label={portrait ? 'YOUR PAGE' : undefined} />
  ) : null;
  // Frågan, ringraden (Dev scan), kolumnvalet och OK.
  const infoEl = (lines: number) => (sel && selRow ? (
    <>
      {selSkip ? (
        <Text style={[s.editReason, portrait && s.editReasonP]} numberOfLines={2}>Discarded. This row isn't saved. Restore it if it is a real flight.</Text>
      ) : sel.field ? (
        <Text style={[s.editReason, portrait && s.editReasonP, selOpen && { color: Colors.danger }]} numberOfLines={lines}>
          {selSrc ? <Text style={{ color: Colors.primary }}>{`Same as row ${selSrc.rowIndex}. `}</Text> : null}
          {bad ? "That doesn't look right for this column. Check the value."
            : selOpen && selIssue ? `Claude is unsure: ${cleanReason(selIssue.reason)}${seen.note}${selCheck?.status === 'missing' && !selAdj ? " The cell couldn't be pinned down on your photo, so the dashed box is Blades' best guess." : ''}`
            : seen.note ? `From your photo.${seen.note}` : 'From your photo. Change it if it is wrong.'}
        </Text>
      ) : naming ? (
        <Text style={[s.editReason, portrait && s.editReasonP]} numberOfLines={2}>Blades doesn't save this column yet. What is in it? You choose once, for the whole column.</Text>
      ) : (
        <Text style={[s.editReason, portrait && s.editReasonP]} numberOfLines={2}>This column is worked out from the flight. Change it under Edit flight in the report.</Text>
      )}
      {ed?.onRingVerdict && sel.field && !selSkip && (
        <View style={s.ringRow}>
          <Text style={s.ringLabel}>RING ON THE RIGHT CELL?</Text>
          {RING_ANSWERS.map(({ v, label: l }) => {
            const on = ringNow === v;
            return (
              <TouchableOpacity key={v} onPress={() => answerRing(v)} hitSlop={{ top: 6, bottom: 6 }}
                style={[s.ringChip, on && (v === 'right' ? s.ringOk : v === 'wrong' ? s.ringBad : s.ringMid)]}
                accessibilityRole="radio" accessibilityState={{ checked: on }}>
                <Text style={[s.ringChipText, on && v === 'right' && s.ringChipTextOn]}>{l}</Text>
              </TouchableOpacity>
            );
          })}
          {ed.onRingAdjust && ed.photo(sel.page) && (
            <TouchableOpacity onPress={openAdjust} hitSlop={{ top: 6, bottom: 6 }} style={[s.ringChip, s.adjustChip]} accessibilityRole="button"
              accessibilityHint="Opens the photo big so you can move and resize the ring">
              <Ionicons name="move" size={11} color={'#7FE6F5'} />
              <Text style={s.ringChipText}>{selAdj ? 'Adjusted' : 'Adjust ring'}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      {naming && (
        <View style={s.editRow}>
          <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={s.kindChips}>
            {kinds.kinds.map((f) => (
              <TouchableOpacity key={f} onPress={() => nameColumn(f)} style={[s.kindChip, f === kinds.guess && s.kindChipGuess]}
                accessibilityRole="button" accessibilityLabel={`This column is ${kindLabel(f)}`}>
                <Text style={[s.kindChipText, f === kinds.guess && s.kindChipGuessText]}>{kindLabel(f)}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <TouchableOpacity onPress={unpick} style={s.editCancel} accessibilityRole="button"><Text style={s.editCancelText}>Not now</Text></TouchableOpacity>
        </View>
      )}
      {((!sel.field && !naming) || selSkip) && (
        <TouchableOpacity onPress={unpick} style={[s.editCancel, { alignSelf: 'flex-start' }]}><Text style={s.editCancelText}>OK</Text></TouchableOpacity>
      )}
    </>
  ) : null);

  return (
    <>
      <View style={s.root} onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w > 0 && h > 0) setBox((b) => (b && Math.abs(b.w - w) < 0.5 && Math.abs(b.h - h) < 0.5 ? b : { w, h }));
      }}>
        {portrait ? (
          <View style={[s.pHeader, { paddingTop: insets.top + 4, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
            <TouchableOpacity onPress={close} style={s.pRound} accessibilityRole="button" accessibilityLabel="Back to the scan report">
              <Ionicons name="close" size={20} color="#DCE9F5" />
            </TouchableOpacity>
            <View style={{ flex: 1, gap: 6 }} accessibilityRole="progressbar"
              accessibilityLabel={remaining > 0 ? `Cell ${Math.min(total, done + 1)} of ${total} to check` : 'All cells checked'}>
              <View style={s.pHeadRow}>
                <Text style={s.pCount}>{remaining > 0 ? `CHECK ${Math.min(total, done + 1)} OF ${total}` : total > 0 ? 'ALL CHECKED' : 'NOTHING TO CHECK'}</Text>
                <Text style={s.pPages} numberOfLines={1}>{cur ? pagesLabel(cur) : ''}</Text>
              </View>
              <View style={s.pTrack}><View style={[s.pFill, { width: `${total > 0 ? Math.round((done / total) * 100) : 100}%` }]} /></View>
            </View>
            {(sel ? hist.length > 0 : !!lastPos.current) ? (
              <TouchableOpacity onPress={goPrev} style={s.pRound} accessibilityRole="button" accessibilityLabel="Previous" accessibilityHint="Goes back to the cell you checked before this one">
                <Ionicons name="chevron-back" size={20} color="#DCE9F5" />
              </TouchableOpacity>
            ) : <View style={{ width: 40 }} />}
          </View>
        ) : (
          <View style={[s.header, { paddingLeft: insets.left + 6, paddingRight: insets.right + 6, paddingTop: landscape ? 0 : insets.top }]}>
            <TouchableOpacity onPress={close} style={s.iconBtn} accessibilityLabel="Back to the scan report">
              <Ionicons name="chevron-back" size={22} color={Colors.primary} />
            </TouchableOpacity>
            <View style={s.headerCenter}>
              <Text style={s.title} numberOfLines={1}>
                {cur ? label(cur) : ''} · as read by Blades{many ? `  ·  ${idx + 1} / ${books.length}` : ''}
              </Text>
              <Text style={s.sub} numberOfLines={1}>
                {ed
                  ? `${openCount === 0 ? (allDone ? 'All unsure cells checked' : 'Nothing unsure on this spread') : openCount === 1 ? '1 unsure cell, in red' : `${openCount} unsure cells, in red`} · Tap any cell to change it.`
                  : cur?.fromPhoto ? 'Same columns and rows as your photo. Compare it with your paper logbook.' : 'Compare it with your paper logbook.'}
                {many ? ' Swipe for the next spread.' : ''}
              </Text>
            </View>
            <View style={s.iconBtn} />
          </View>
        )}

        {ready && !leaving && !portrait && !landscape && upright && (
          <View style={s.rotBar}>
            <Ionicons name="phone-landscape-outline" size={18} color={Colors.primary} />
            <Text style={s.rotText}>Turn your phone sideways to see the spread bigger.</Text>
            <TouchableOpacity onPress={() => setRotTick((n) => n + 1)} style={s.rotBtn} accessibilityRole="button" accessibilityHint="Turns the view sideways">
              <Text style={s.rotBtnText}>Rotate</Text>
            </TouchableOpacity>
          </View>
        )}
        <View style={{ flex: 1 }}>
          {ready && !leaving && showBook && (
            <FlatList
              ref={listRef}
              data={books}
              keyExtractor={(b) => String(b.sp.page)}
              horizontal pagingEnabled showsHorizontalScrollIndicator={false}
              scrollEnabled={!portrait}
              initialScrollIndex={startIdx}
              getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
              initialNumToRender={1} maxToRenderPerBatch={2} windowSize={3}
              onMomentumScrollEnd={(e) => { const n = Math.round(e.nativeEvent.contentOffset.x / width); if (n !== idx) { setIdx(n); setSel(null); } }}
              renderItem={({ item, index }) => (
                <View style={{ width, flex: 1 }}>
                  <SpreadWebView spread={item.spread} template={item.template} pilotName="" timeFormat={p.timeFormat}
                    width={width} interactive={false} centerVertical={!portrait} onlyThisPageTotal
                    marks={marksBy[index]} struckRows={ed ? item.struck : undefined} onCell={ed ? (r, c) => { setAllDone(false); setStayed(false); pick(item, r, c); } : undefined} clearSel={clearSel}
                    selectCell={sel && sel.page === item.sp.page ? { r: sel.slot, c: sel.colId, n: selTick } : null}
                    scroll={portrait} margin={portrait ? 14 : undefined}
                    onView={portrait && index === idx ? setView : undefined}
                    goSide={portrait && index === idx ? goSideReq : null}
                    showSel={portrait && index === idx ? showSelTick : 0} />
                </View>
              )}
            />
          )}
          {portrait && ready && !leaving && cur && (
            <>
              {sel && sel.page === cur.sp.page && view.selVisible === false && (
                <TouchableOpacity onPress={() => setShowSelTick((n) => n + 1)} style={s.pBack} accessibilityRole="button" accessibilityLabel="Back to the cell">
                  <Ionicons name="chevron-back" size={15} color={Colors.primary} />
                  <Text style={s.pBackText}>Back to the cell</Text>
                </TouchableOpacity>
              )}
              <View style={s.pPill}>
                {(['left', 'right'] as const).map((sd) => {
                  const on = view.side === sd;
                  const n = sd === 'left' ? cur.spread.page_left : cur.spread.page_right;
                  return (
                    <TouchableOpacity key={sd} onPress={() => setGoSideReq({ side: sd, n: Date.now() })} style={[s.pPillItem, on && s.pPillOn]}
                      accessibilityRole="button" accessibilityState={{ selected: on }}
                      accessibilityLabel={`${sd === 'left' ? 'Left' : 'Right'} page${cur.sp.pageNumbers.left ? ` ${n}` : ''}`}>
                      <Text style={[s.pPillText, on && s.pPillTextOn]}>{cur.sp.pageNumbers.left ? String(n) : sd === 'left' ? 'Left' : 'Right'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          )}
        </View>

        {(!portrait || many) && (
          <View style={[s.footer, { paddingBottom: portrait ? 6 : insets.bottom + 6, paddingLeft: insets.left, paddingRight: insets.right }]}>
            {many && (
              <TouchableOpacity style={s.arrow} onPress={() => go(idx - 1)} disabled={idx <= 0} accessibilityLabel="Previous spread">
                <Ionicons name="chevron-back" size={18} color={idx <= 0 ? Colors.textMuted : Colors.textSecondary} />
              </TouchableOpacity>
            )}
            <Text style={s.where} numberOfLines={1} accessibilityLiveRegion="polite">
              {cur ? (many ? `Spread ${idx + 1} of ${books.length}  ·  ${label(cur)}` : label(cur)) : ''}
            </Text>
            {many && (
              <TouchableOpacity style={s.arrow} onPress={() => go(idx + 1)} disabled={idx >= books.length - 1} accessibilityLabel="Next spread">
                <Ionicons name="chevron-forward" size={18} color={idx >= books.length - 1 ? Colors.textMuted : Colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Stående: kortet under boken — var cellen står, fotobiten med cellen inringad, frågan, Discard flight. */}
        {portrait && sel && selRow && (
          <View style={[s.pCard, { marginLeft: insets.left + 12, marginRight: insets.right + 12, borderColor: selSkip ? Colors.cardBorder : selOpen ? Colors.danger + 'BB' : Colors.primary }]}>
            {whereEl}
            {snippetEl}
            {infoEl(tight ? 2 : 3)}
            {kb === 0 && discardEl && <View style={s.pActions}>{discardEl}</View>}
          </View>
        )}
        {/* Plats för fältet längst ned (det ligger ovanpå, ovanför tangentbordet). */}
        {portrait && <View style={{ height: (sel?.field && selRow && !selSkip && !adjusting ? dockH : insets.bottom) + kb + 8 }} />}
      </View>

      {/* Liggande: vald cell (design A, 2026-12-01; omgjord samma dag): rad 1 över hela kortet med var cellen är (sida,
          rad, kolumn) och knapparna; rad 2 med fotobiten och frågan (+ ringraden i Dev scan). Frågans rader räknas ut
          efter platsen ovanför listen på tangentbordet, så att inget hamnar bakom den. */}
      {!portrait && sel && selRow && (
        <View style={[s.edit, { left: insets.left + 8, right: insets.right + 8, borderColor: selSkip ? Colors.cardBorder : selOpen ? Colors.danger + 'BB' : Colors.primary }]}>
          <View style={s.editTop}>
            {whereEl}
            <View style={{ flex: 1 }} />
            {prevEl}
            {discardEl}
          </View>
          <View style={s.editBody}>
            {snippetEl}
            <View style={{ flex: 1, gap: 3 }}>
              {infoEl(reasonLines)}
            </View>
          </View>
        </View>
      )}

      {/* Stående: förslagen och fältet ovanför tangentbordet (utan tangentbord längst ned). Fältet öppnas med ett
          tryck; förslagen och Looks right fungerar utan tangentbord. */}
      {portrait && sel?.field && selRow && !selSkip && !adjusting && (
        <View onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); if (h > 0 && h !== dockH) setDockH(h); }}
          style={[s.pDock, { bottom: kb, paddingLeft: insets.left + 12, paddingRight: insets.right + 12, paddingBottom: kb > 0 ? 7 : Math.max(8, insets.bottom) }]}>
          {(chipOpts.length > 0 || !unchanged) && (
            <View style={s.pChipsRow}>
              {chipOpts.length > 0 ? (
                <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={s.pChips}>
                  <Text style={s.kbLabel}>{typing && hits.length ? 'AIRPORTS' : 'TRY'}</Text>
                  {chipOpts.map((o) => (
                    <TouchableOpacity key={o} onPress={() => choose(o)} style={s.kbChip} accessibilityRole="button" accessibilityLabel={`Use ${o}`}>
                      <Text style={s.kbChipText}>{o}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : <View style={{ flex: 1 }} />}
              {!unchanged && <Text style={s.was} numberOfLines={1}>Was {inputValue(selRow.data, sel.field, p.timeFormat) || 'empty'}</Text>}
            </View>
          )}
          <View style={s.pInputRow}>
            {kb > 0 && (
              <TouchableOpacity onPress={() => { wantKb.current = false; Keyboard.dismiss(); }} style={s.dockX} accessibilityRole="button" accessibilityLabel="Hide the keyboard">
                <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
              </TouchableOpacity>
            )}
            <View style={{ flex: 1 }}>
              {/* Nyckel per cell: rätt tangentbord (siffror eller bokstäver) för varje ny cell. */}
              <TextInput key={`${sel.page}|${sel.rowKey}|${sel.field}`} value={draft} onChangeText={(t) => { setDraft(shapeInput(sel.field!, t)); setBad(false); }}
                style={[s.pInput, kb > 0 && s.pInputOn]} autoFocus={wantKb.current} onFocus={() => { wantKb.current = true; }}
                keyboardType={keyboardFor(sel.field, p.timeFormat)}
                autoCapitalize={PLACE.has(sel.field) || UPPER.has(sel.field) ? 'characters' : 'sentences'} autoCorrect={false} returnKeyType="done" onSubmitEditing={commit}
                accessibilityLabel={fieldLabel(sel.field)} accessibilityHint="Opens the keyboard to change the value" placeholder="Empty" placeholderTextColor={Colors.textMuted} />
              {kb === 0 && unchanged && (
                <View pointerEvents="none" style={s.pTapHint}><Text style={s.pTapHintText}>Tap to edit</Text></View>
              )}
            </View>
            <TouchableOpacity onPress={commit} style={[s.dockSave, s.dockSaveP]} accessibilityRole="button">
              <Text style={s.editSaveText}>{unchanged ? (selOpen ? 'Looks right' : 'Done') : 'Save'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Listen på tangentbordet: Cancel, fältet (stort), det som stod innan, förslagen och Save. Utan tangentbord
          ligger den längst ned. */}
      {!portrait && sel?.field && selRow && !selSkip && !adjusting && (
        <View onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); if (h > 0 && h !== dockH) setDockH(h); }} style={[s.dock, { bottom: kb, paddingLeft: insets.left + 12, paddingRight: insets.right + 12, paddingBottom: kb > 0 ? 7 : Math.max(7, insets.bottom) }]}>
          <TouchableOpacity onPress={unpick} style={s.dockX} accessibilityRole="button" accessibilityLabel="Cancel">
            <Ionicons name="close" size={18} color={Colors.textSecondary} />
          </TouchableOpacity>
          {/* Nyckel per cell: fältet byggs om vid varje ny cell så att rätt tangentbord (siffror eller bokstäver)
              kommer upp direkt — iOS byter inte tangentbord på ett fält som redan har fokus. */}
          <TextInput key={`${sel.page}|${sel.rowKey}|${sel.field}`} value={draft} onChangeText={(t) => { setDraft(shapeInput(sel.field!, t)); setBad(false); }} style={s.dockInput} autoFocus
            keyboardType={keyboardFor(sel.field, p.timeFormat)}
            autoCapitalize={PLACE.has(sel.field) || UPPER.has(sel.field) ? 'characters' : 'sentences'} autoCorrect={false} returnKeyType="done" onSubmitEditing={commit}
            accessibilityLabel={fieldLabel(sel.field)} placeholder="Empty" placeholderTextColor={Colors.textMuted} />
          {!unchanged && <Text style={s.was} numberOfLines={1}>Was {inputValue(selRow.data, sel.field, p.timeFormat) || 'empty'}</Text>}
          {chipOpts.length > 0 ? (
            <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={s.kbChips}>
              <Text style={s.kbLabel}>{typing && hits.length ? 'AIRPORTS' : 'SUGGESTIONS'}</Text>
              {chipOpts.map((o) => (
                <TouchableOpacity key={o} onPress={() => choose(o)} style={s.kbChip} accessibilityRole="button" accessibilityLabel={`Use ${o}`}>
                  <Text style={s.kbChipText}>{o}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : <View style={{ flex: 1 }} />}
          <TouchableOpacity onPress={commit} style={s.dockSave} accessibilityRole="button">
            <Text style={s.editSaveText}>{unchanged ? (selOpen ? 'Looks right' : 'Done') : 'Save'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Inget kvar att rätta: en liten ruta mitt på skärmen. Boken går fortfarande att trycka på runt om. */}
      {ed && allDone && !stayed && !sel && (
        <View style={s.doneWrap} pointerEvents="box-none">
          <View style={s.doneCard} accessibilityLiveRegion="polite">
            <View style={s.doneIcon}><Ionicons name="checkmark" size={22} color="#0A1628" /></View>
            <Text style={s.doneTitle}>Nothing left to check</Text>
            <View style={s.doneBtns}>
              {lastPos.current && (
                <TouchableOpacity onPress={goPrev} style={[s.stayBtn, { flexDirection: 'row', gap: 4, paddingHorizontal: 16 }]} accessibilityRole="button" accessibilityLabel="Previous" accessibilityHint="Goes back to the cell you checked last">
                  <Ionicons name="chevron-back" size={16} color="#FFFFFF" />
                  <Text style={s.stayBtnText}>Previous</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => setStayed(true)} style={s.stayBtn} accessibilityRole="button" accessibilityHint="Stay here to double-check your corrections">
                <Text style={s.stayBtnText}>Stay</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={close} style={s.doneBtn} accessibilityRole="button">
                <Text style={s.doneBtnText}>Back to report</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Dev scan: "Adjust ring" — fotot stort, dra och ändra storlek på ringen. */}
      {adjusting && sel?.field && selRow && ed?.onRingAdjust && ed.photo(sel.page) && ringRectNow() && (
        <RingAdjuster photo={ed.photo(sel.page)!} blades={ringRectNow()!} start={selAdj ? toRect(selAdj) : ringRectNow()!}
          where={whereText} insets={insets} onCancel={() => setAdjusting(false)}
          onSave={(r) => {
            const b = ringRectNow()!;
            ed.onRingAdjust!({ page: sel.page, rowKey: sel.rowKey, field: sel.field!, rowIndex: selRow.rowIndex, check: selCheck?.status ?? 'none', blades: fromRect(b), fixed: fromRect(r) });
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            setAdjusting(false);
          }} />
      )}
    </>
  );
}

// Platsraden i rutan: en liten rubrik och ett stort värde (PAGE 70 left · ROW 1 of 12 · COLUMN Registration).
function WhereItem({ label: l, value, sub, first, grow }: { label: string; value: string; sub?: string; first?: boolean; grow?: boolean }) {
  return (
    <View style={[s.whereItem, !first && s.whereDivider, grow ? { flexShrink: 1 } : { flexShrink: 0 }]}>
      <Text style={s.whereLabel}>{l}</Text>
      <Text style={[s.whereValue, grow && { flexShrink: 1 }]} numberOfLines={1}>{value}{sub ? <Text style={s.whereSub}>{` ${sub}`}</Text> : null}</Text>
    </View>
  );
}

// Tangentbordet efter kolumnen: siffror för tider, klockslag, landningar och datum; bokstäver för platser,
// typ, registrering, namn och anmärkningar.
function keyboardFor(field: string, timeFormat: 'decimal' | 'hhmm') {
  if (DURATION.has(field)) return timeFormat === 'hhmm' ? 'numbers-and-punctuation' as const : 'decimal-pad' as const;
  if (CLOCK.has(field) || COUNT.has(field)) return 'number-pad' as const;
  if (field === 'date') return 'numbers-and-punctuation' as const;
  return 'default' as const;
}

// En bit av fotot: cellen (inringad) med lite av grannarna runt om, i fotots egna proportioner.
// Ett ditto-tecken: biten sträcker sig upp till raden där värdet står utskrivet, som ringas in i blått.
const SNIP_H = 56, SNIP_W = 190, SNIP_H_MAX = 56;   // ditto: båda raderna skalas in i samma höjd
// Kolumnen i rutnätet (col) när den är känd — även en kolumn utan fält; annars kolumnen för fältet.
// override: ringen där kontrollen hittade cellen (services/scanCellCheck.ts). rowOnly: cellen gick inte att hitta
// på fotot — raden markeras i stället för en ring kring en gissad cell.
// badge: kontrollens resultat i fotobitens hörn (CHECKED / CHECKING… / ADJUSTED i Dev scan).
// w/h: bitens storlek (stående: kortets hela bredd, 80 pt hög); label: liten etikett uppe till vänster (YOUR PAGE).
function CellSnippet({ photo, grid, rowIndex, field, danger, srcRowIndex, col, override, rowOnly, badge, w = SNIP_W, h = SNIP_H, label: tag }: {
  photo: { uri: string; width: number; height: number } | null; grid: ScannedSpread['grid']; rowIndex: number; field: string | null; danger: boolean;
  srcRowIndex?: number | null; col?: GridColumn | null; override?: Rect | null; rowOnly?: boolean; badge?: 'checked' | 'pending' | 'adjusted' | null;
  w?: number; h?: number; label?: string;
}) {
  const hMax = Math.max(h, SNIP_H_MAX);
  const at = (ri: number) => (!photo || !grid ? null : col ? cellRectIn(grid, ri, col) : field ? cellRect(grid, ri, field) : null);
  const rect = photo && override ? override : at(rowIndex);
  const src = srcRowIndex ? at(srcRowIndex) : null;
  if (!photo || !rect) {
    return (
      <View style={[s.snip, { width: w, height: h, alignItems: 'center', justifyContent: 'center' }]}>
        <Ionicons name="image-outline" size={18} color={Colors.textMuted} />
        <Text style={s.snipNone}>No photo of this cell</Text>
      </View>
    );
  }
  const W = photo.width, H = photo.height;
  const top = src ? Math.min(src.y, rect.y) : rect.y;
  const y1 = Math.max(0, top - rect.h * 0.7), y2 = Math.min(1, rect.y + rect.h * 1.7);
  // Utan källa: fast höjd. Med källa: högre bit (till ett tak), och skalan så att båda raderna får plats.
  const boxH = src ? Math.min(hMax, Math.max(h, (y2 - y1) * H * (h / Math.max(1, rect.h * 3.4 * H)))) : h;
  const scale = boxH / Math.max(1, (y2 - y1) * H);
  const cx = (rect.x + rect.w / 2) * W * scale;
  const left = Math.min(0, Math.max(w - W * scale, w / 2 - cx));
  const ring = (r: { x: number; y: number; w: number; h: number }, color: string, dashed = false) => (
    <View style={{
      position: 'absolute', left: left + r.x * W * scale - 2, top: (r.y - y1) * H * scale - 2,
      width: r.w * W * scale + 4, height: r.h * H * scale + 4, borderRadius: 5, borderWidth: 2,
      borderColor: color, borderStyle: dashed ? 'dashed' : 'solid',
    }} />
  );
  // Cellen (2026-12-01, användarens val efter den blå radmarkeringen): ljusblå fyllning och kant runt just cellen,
  // med 5 % marginal (cellens linjer kommer med), streckad när cellen inte kunde pekas ut på fotot.
  const mark = (r: { x: number; y: number; w: number; h: number }, dashed: boolean) => {
    const px = r.w * 0.05, py = r.h * 0.05;
    return (
      <View style={{
        position: 'absolute', left: left + (r.x - px) * W * scale, top: (r.y - py - y1) * H * scale,
        width: (r.w + 2 * px) * W * scale, height: (r.h + 2 * py) * H * scale, borderRadius: 5, borderWidth: 2,
        borderColor: Colors.primary, borderStyle: dashed ? 'dashed' : 'solid', backgroundColor: 'rgba(0,200,232,0.2)',
      }} />
    );
  };
  return (
    <View style={[s.snip, { width: w, height: boxH }]} accessibilityLabel={`${src ? `Your handwriting in this cell, and the row ${srcRowIndex} it repeats, from the photo` : 'Your handwriting in this cell, from the photo'}${danger ? '. Claude is unsure of it.' : ''}`}>
      <Image source={{ uri: photo.uri }} style={{ position: 'absolute', width: W * scale, height: H * scale, left, top: -y1 * H * scale }} />
      {src && rect.y > src.y && (
        // Tunn linje från den utskrivna cellen ner till ditto-tecknet.
        <View style={{ position: 'absolute', left: left + (rect.x + rect.w / 2) * W * scale - 1, width: 2, borderRadius: 1, backgroundColor: Colors.primary + 'AA',
          top: (src.y + src.h - y1) * H * scale + 2, height: Math.max(0, (rect.y - src.y - src.h) * H * scale - 4) }} />
      )}
      {src && ring(src, Colors.primary)}
      {mark(rect, !!rowOnly)}
      {tag ? <View style={s.snipTag}><Text style={s.snipTagText}>{tag}</Text></View> : null}
      {badge && (
        <View style={s.snipBadge} accessibilityLabel={badge === 'checked' ? 'Checked on your photo' : badge === 'pending' ? 'Checking your photo' : 'You adjusted the ring'}>
          {badge === 'checked' && <Ionicons name="checkmark" size={10} color={Colors.success} />}
          {badge === 'adjusted' && <Ionicons name="move" size={10} color="#7FE6F5" />}
          <Text style={[s.snipBadgeText, { color: badge === 'checked' ? Colors.success : badge === 'adjusted' ? '#7FE6F5' : Colors.textSecondary }]}>
            {badge === 'checked' ? 'CHECKED' : badge === 'pending' ? 'CHECKING…' : 'ADJUSTED'}
          </Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  // Stående (rättning)
  pHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 8, backgroundColor: Colors.background },
  pRound: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: Colors.cardBorder, backgroundColor: 'rgba(255,255,255,0.04)', alignItems: 'center', justifyContent: 'center' },
  pHeadRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  pCount: { fontFamily: 'JetBrainsMono', fontSize: 10.5, fontWeight: '700', letterSpacing: 1.4, color: '#9DB6CC' },
  pPages: { flexShrink: 1, fontSize: 12, color: Colors.textSecondary },
  pTrack: { height: 4, borderRadius: 2, backgroundColor: Colors.cardBorder, overflow: 'hidden' },
  pFill: { height: 4, borderRadius: 2, backgroundColor: Colors.primary },
  pPill: { position: 'absolute', right: 12, bottom: 10, flexDirection: 'row', gap: 2, padding: 3, borderRadius: 14, backgroundColor: 'rgba(10,22,40,0.86)' },
  pPillItem: { minWidth: 34, height: 24, paddingHorizontal: 9, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pPillOn: { backgroundColor: Colors.primary },
  pPillText: { color: '#9DB6CC', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  pPillTextOn: { color: '#0A1628', fontWeight: '800' },
  pBack: { position: 'absolute', left: 10, bottom: 10, height: 32, paddingLeft: 8, paddingRight: 12, borderRadius: 16, borderWidth: 1, borderColor: '#00A8C8', backgroundColor: 'rgba(10,22,40,0.92)', flexDirection: 'row', alignItems: 'center', gap: 4 },
  pBackText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  pCard: { marginTop: 8, padding: 12, gap: 10, borderRadius: 16, borderWidth: 1, backgroundColor: '#0F1E3A' },
  whereBoxP: { height: 34, alignSelf: 'stretch', borderRadius: 10 },
  editReasonP: { fontSize: 13, lineHeight: 17 },
  pActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  topBtnP: { height: 30, paddingHorizontal: 12, borderRadius: 15 },
  pDock: { position: 'absolute', left: 0, right: 0, gap: 7, paddingTop: 7, backgroundColor: '#0F1E3A', borderTopWidth: 1, borderTopColor: Colors.cardBorder },
  pChipsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34 },
  pChips: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pInput: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, backgroundColor: 'rgba(6,16,30,0.9)', color: '#FFFFFF', fontSize: 21, fontWeight: '800', letterSpacing: 0.4, paddingHorizontal: 12 },
  pInputOn: { borderWidth: 1.5, borderColor: Colors.primary },
  pTapHint: { position: 'absolute', right: 12, top: 0, bottom: 0, justifyContent: 'center' },
  pTapHintText: { color: Colors.textSecondary, fontSize: 12 },
  dockSaveP: { height: 44, borderRadius: 22, paddingHorizontal: 18 },
  snipTag: { position: 'absolute', left: 4, top: 4, height: 16, paddingHorizontal: 6, borderRadius: 8, backgroundColor: 'rgba(10,22,40,0.86)', justifyContent: 'center' },
  snipTagText: { color: '#DCE7F2', fontSize: 8.5, fontWeight: '800', letterSpacing: 0.8 },
  editBody: { flexDirection: 'row', gap: 12 },
  edit: { position: 'absolute', top: 6, gap: 5, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, backgroundColor: '#0F1E3A', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
  editLabel: { color: Colors.textSecondary, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  editTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  whereBox: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, height: 26, borderRadius: 9, backgroundColor: 'rgba(255,255,255,0.06)' },
  whereItem: { flexDirection: 'row', alignItems: 'baseline', gap: 5, paddingHorizontal: 10 },
  whereDivider: { borderLeftWidth: 1, borderLeftColor: 'rgba(127,168,200,0.28)' },
  whereLabel: { color: '#8FA8C0', fontSize: 8.5, fontWeight: '800', letterSpacing: 1.1 },
  whereValue: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  whereSub: { color: Colors.textSecondary, fontSize: 11, fontWeight: '600' },
  dock: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 7, backgroundColor: '#0F1E3A', borderTopWidth: 1, borderTopColor: Colors.cardBorder },
  dockX: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: Colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  dockInput: { width: 240, height: 42, borderRadius: 12, borderWidth: 1.5, borderColor: Colors.primary, backgroundColor: 'rgba(6,16,30,0.9)', color: '#FFFFFF', fontSize: 20, fontWeight: '800', letterSpacing: 0.4, paddingHorizontal: 12 },
  dockSave: { height: 42, paddingHorizontal: 22, borderRadius: 21, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  was: { color: Colors.textSecondary, fontSize: 12.5, maxWidth: 110 },
  adjustChip: { flexDirection: 'row', gap: 4, borderColor: Colors.primary, backgroundColor: Colors.primary + '1F' },
  snipBadge: { position: 'absolute', left: 4, bottom: 4, height: 16, paddingHorizontal: 5, borderRadius: 8, backgroundColor: 'rgba(10,22,40,0.88)', flexDirection: 'row', alignItems: 'center', gap: 2 },
  snipBadgeText: { fontSize: 8.5, fontWeight: '800', letterSpacing: 0.7 },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  ringLabel: { color: Colors.textMuted, fontSize: 9.5, fontWeight: '800', letterSpacing: 1, marginRight: 2 },
  ringChip: { height: 22, paddingHorizontal: 10, borderRadius: 13, borderWidth: 1, borderColor: Colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  ringOk: { backgroundColor: Colors.success, borderColor: Colors.success },
  ringBad: { backgroundColor: Colors.danger, borderColor: Colors.danger },
  ringMid: { backgroundColor: 'rgba(255,255,255,0.14)' },
  ringChipText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  ringChipTextOn: { color: '#0A1628', fontWeight: '800' },
  topBtn: { height: 26, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, borderRadius: 14, borderWidth: 1, borderColor: Colors.cardBorder, backgroundColor: 'rgba(255,255,255,0.05)' },
  topBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  discardBtn: { borderColor: Colors.danger + '99', backgroundColor: Colors.danger + '14' },
  restoreBtn: { borderColor: Colors.primary + '99', backgroundColor: Colors.primary + '14' },
  editReason: { color: Colors.textSecondary, fontSize: 12, lineHeight: 16 },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editInput: { flex: 1, minWidth: 80, height: 38, borderRadius: 10, borderWidth: 1, borderColor: Colors.primary, backgroundColor: 'rgba(10,22,40,0.7)', color: '#FFFFFF', fontSize: 16, fontWeight: '700', paddingHorizontal: 10 },
  editCancel: { height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: Colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  editCancelText: { color: '#FFFFFF', fontSize: 13 },
  editSave: { height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  editSaveText: { color: '#0A1628', fontSize: 13, fontWeight: '800' },
  doneWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  doneCard: { alignItems: 'center', gap: 10, paddingVertical: 18, paddingHorizontal: 28, borderRadius: 18, backgroundColor: '#0F1E3A', borderWidth: 1, borderColor: Colors.success + '66', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
  doneIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.success, alignItems: 'center', justifyContent: 'center' },
  doneTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  doneBtns: { flexDirection: 'row', gap: 10, marginTop: 2 },
  stayBtn: { height: 38, paddingHorizontal: 22, borderRadius: 19, borderWidth: 1, borderColor: Colors.cardBorder, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  stayBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  doneBtn: { height: 38, paddingHorizontal: 22, borderRadius: 19, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  doneBtnText: { color: '#0A1628', fontSize: 14, fontWeight: '800' },
  kindChips: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 4 },
  kindChip: { height: 34, paddingHorizontal: 13, borderRadius: 17, borderWidth: 1, borderColor: Colors.primary + '88', backgroundColor: Colors.primary + '14', alignItems: 'center', justifyContent: 'center' },
  kindChipGuess: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  kindChipText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  kindChipGuessText: { color: '#0A1628', fontWeight: '800' },
  kbBar: { position: 'absolute', left: 0, right: 0, backgroundColor: '#0F1E3A', borderTopWidth: 1, borderTopColor: Colors.cardBorder },
  kbChips: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  kbLabel: { color: Colors.textSecondary, fontSize: 9.5, fontWeight: '800', letterSpacing: 1, marginRight: 2 },
  kbChip: { height: 34, paddingHorizontal: 16, borderRadius: 17, borderWidth: 1, borderColor: Colors.primary, backgroundColor: Colors.primary + '1F', alignItems: 'center', justifyContent: 'center' },
  kbChipText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },
  snip: { width: SNIP_W, height: SNIP_H, borderRadius: 8, overflow: 'hidden', backgroundColor: '#E2DAC6' },
  snipNone: { color: Colors.textMuted, fontSize: 11, marginTop: 3 },
  root: { flex: 1, backgroundColor: Colors.background },
  rotBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: Colors.surface, borderBottomWidth: 0.5, borderBottomColor: Colors.border },
  rotText: { flex: 1, color: Colors.textSecondary, fontSize: 13, lineHeight: 18 },
  rotBtn: { height: 34, paddingHorizontal: 16, borderRadius: 17, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  rotBtnText: { color: '#0A1628', fontSize: 13, fontWeight: '800' },
  header: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 0.5, borderBottomColor: Colors.border, backgroundColor: Colors.surface },
  iconBtn: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1, alignItems: 'center' },
  title: { color: Colors.textPrimary, fontSize: 15, fontWeight: '800', letterSpacing: 0.2 },
  sub: { color: Colors.textSecondary, fontSize: 11, marginTop: 1 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 6, backgroundColor: Colors.surface, borderTopWidth: 0.5, borderTopColor: Colors.border },
  arrow: { width: 38, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.cardBorder },
  // Samma knapp som "Transcribe" i Dina böcker.
  where: { color: Colors.textSecondary, fontSize: 13, fontWeight: '700', letterSpacing: 0.3, paddingHorizontal: 18, minWidth: 0, flexShrink: 1, textAlign: 'center', fontVariant: ['tabular-nums'] },
  useOff: { backgroundColor: 'transparent', borderColor: Colors.cardBorder, borderStyle: 'dashed' },
  useOn: { backgroundColor: Colors.success + '14', borderColor: Colors.success + '66' },
});
