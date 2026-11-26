// Inline flygplats-snabbsökning för globmenyn: sökrutan ÄR knappen (samma stil som övriga menyknappar),
// träffar dyker upp i en dropdown nedanför. Väljer man en → kompakt popup på dashboarden (flygplatskort +
// bank-snippet + avstånd/magnetisk kurs) — inte helskärm. Ersätter den tidigare helskärms-lookupen.
import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Modal, Pressable, ScrollView, StyleSheet, Keyboard, ActivityIndicator, Dimensions, Platform, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { Colors } from '../constants/colors';
import { searchAirports, getNearbyAirports } from '../db/icao';
import { getLastFlownAircraftType, getAircraftPerf, getAllAircraftTypes } from '../db/flights';
import type { IcaoAirport } from '../types/flight';
import { fetchAirportMetar, categoryColor, type AirportMetar } from '../services/weather';
import { useRegulationStandardStore } from '../store/regulationStandardStore';
import { useFlightStore } from '../store/flightStore';
import { presentPaywall } from '../services/purchases';
import { useRouter } from 'expo-router';
import { AirportInfoCard } from './AirportInfoCard';
import { RouteStatsCard } from './RouteStatsCard';
import { AirportInfoPanel } from './AirportInfoPanel';
import { MapWxPanel } from './MapWxPanel';
import { useAirportInfo, useAirportInfoStore } from '../store/airportInfoStore';
import { AirportRunwaySnippet } from './AirportRunwaySnippet';
import { displayCode } from '../utils/airportCodes';

// ── Geo (storcirkel) ─────────────────────────────────────────────────────────
const R_NM = 3440.065; // jordradie i nautiska mil
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;
const norm360 = (d: number) => ((d % 360) + 360) % 360;
const FUEL_DENS = 0.72;     // kg/L (ungefär, Avgas) för enhetsväxling L↔kg
const L_PER_GAL = 3.785411; // US gallon

function distanceNM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R_NM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function initialBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = toRad(lat1), p2 = toRad(lat2), dl = toRad(lon2 - lon1);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return norm360(toDeg(Math.atan2(y, x)));
}
function fmtEte(hours: number): string {
  const totalMin = Math.max(0, Math.round(hours * 60));
  return `${Math.floor(totalMin / 60)}:${String(totalMin % 60).padStart(2, '0')}`;
}

// Lokal magnetisk deklination via kompassen: trueHeading − magHeading (oberoende av hur telefonen hålls).
// EN giltig avläsning räcker. null om otillgänglig → visa sann kurs (°T).
async function readDeclination(): Promise<number | null> {
  return new Promise((resolve) => {
    let settled = false;
    let sub: Location.LocationSubscription | null = null;
    const finish = (v: number | null) => { if (settled) return; settled = true; sub?.remove(); resolve(v); };
    Location.watchHeadingAsync((h) => {
      const t = h.trueHeading, m = h.magHeading;
      if (t != null && t >= 0 && m != null && m >= 0) finish(((t - m + 540) % 360) - 180); // → [-180,180)
    }).then((s) => { sub = s; if (settled) s.remove(); }).catch(() => finish(null));
    setTimeout(() => finish(null), 3000);
  });
}

type Perf = { type: string; cruiseKts: number; fuelBurn: number; fuelUnit: string };

// ── Filter för "Closest airport to me" ─────────────────────────────────────────
type WxFilter = 'all' | 'vfr' | 'mvfr' | 'ifr' | 'lifr';
type TypeFilter = 'all' | 'airport' | 'small' | 'heliport' | 'military';
// Kategorierna (VFR/MVFR/IFR/LIFR) är definierade i statute miles/fot (US NWS). FAA-piloter ser
// sikten i sm; EASA/CAA i km (samma trösklar, enhetskonverterade). Molnbas alltid i fot.
function buildWxOptions(sm: boolean): { key: string; label: string; sub?: string }[] {
  const vis = sm
    ? { vfr: 'vis > 5 sm', mvfr: 'vis 3–5 sm', ifr: 'vis 1–3 sm', lifr: 'vis < 1 sm' }
    : { vfr: 'vis > 8 km', mvfr: 'vis 5–8 km', ifr: 'vis 1.6–5 km', lifr: 'vis < 1.6 km' };
  return [
    { key: 'all', label: 'All' },
    { key: 'vfr', label: 'Only VFR', sub: `(${vis.vfr}, ceiling > 3000 ft)` },
    { key: 'mvfr', label: 'Lowest MVFR', sub: `(${vis.mvfr}, ceiling 1000–3000 ft)` },
    { key: 'ifr', label: 'Lowest IFR', sub: `(${vis.ifr}, ceiling 500–1000 ft)` },
    { key: 'lifr', label: 'Lowest LIFR', sub: `(${vis.lifr}, ceiling < 500 ft)` },
  ];
}
const TYPE_OPTIONS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'airport', label: 'Airports' }, // large + medium slås ihop
  { key: 'small', label: 'Airfields' },
  { key: 'heliport', label: 'Heliports' },
  { key: 'military', label: 'Air Bases' },
];
const WX_SHORT: Record<WxFilter, string> = { all: 'All', vfr: 'VFR', mvfr: 'MVFR', ifr: 'IFR', lifr: 'LIFR' };
const TYPE_SHORT: Record<TypeFilter, string> = { all: 'All', airport: 'Airports', small: 'Airfields', heliport: 'Heliports', military: 'Air Bases' };
const WX_RANK: Record<string, number> = { VFR: 3, MVFR: 2, IFR: 1, LIFR: 0 }; // bäst → sämst
// Militär "Air base" finns ej som DB-fält → namnbaserad heuristik (som kartans militärlager i praktiken).
const MIL_RE = /air\s?base|air force base|\bAFB\b|\bRAF\b|naval air|\bNAS\b|\bNAF\b|military/i;

function matchesTypeFilter(a: IcaoAirport, f: TypeFilter): boolean {
  if (f === 'all') return true;
  if (f === 'military') return MIL_RE.test(a.name || '');
  if (f === 'airport') return (a.type || '') === 'large' || (a.type || '') === 'medium'; // large + medium
  return (a.type || '') === f;
}
// Väderfiltret = lägsta acceptabla kategori (VFR bäst). null-kategori (ingen METAR) → faller ut när filter aktivt.
function matchesWxFilter(cat: string | null | undefined, f: WxFilter): boolean {
  if (f === 'all') return true;
  if (!cat) return false;
  if (f === 'vfr') return cat === 'VFR';
  const r = WX_RANK[cat] ?? -1;
  if (f === 'mvfr') return r >= 2;
  if (f === 'ifr') return r >= 1;
  if (f === 'lifr') return r >= 0; // tillåt ner till LIFR = alla flygplatser med en giltig kategori
  return true;
}

// Kartrutans höjd i popupen (väderraden i flygplatskortet är borta → kartan fick ~30 pt till)
const MAP_H = 345;

export function AirportQuickSearch({ accent = Colors.primary, onPick, onFocusShift, noLogbook = false }: {
  accent?: string;
  noLogbook?: boolean; // crew-loggboken: ingen flygtid/bränsle från pilotens flygplan, bara avstånd och kurs
  onPick?: () => void;               // anropas när en flygplats valts (t.ex. stäng globmenyn)
  onFocusShift?: (dy: number) => void; // be dashboarden flytta upp sig så sökrutan syns över tangentbordet
}) {
  const insets = useSafeAreaInsets();
  // FAA-standard → sikt i statute miles; EASA/CAA → km (molnbas alltid i fot).
  const regStandard = useRegulationStandardStore((s) => s.standard);
  const wxOptions = useMemo(() => buildWxOptions(regStandard === 'faa'), [regStandard]);
  // Väderfiltret är en Blades Premium-funktion → RevenueCat-paywallen (inte den gamla egna sidan).
  const isPremium = useFlightStore((s) => s.isPremium);
  const router = useRouter();
  const promptWeatherPremium = () => { presentPaywall('Weather filter'); };
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<IcaoAirport[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<IcaoAirport | null>(null);
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const [decl, setDecl] = useState<number | null>(null);
  const [locState, setLocState] = useState<'idle' | 'loading' | 'denied' | 'ready'>('idle');
  const [perf, setPerf] = useState<Perf | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rowRef = useRef<View>(null);
  const [focused, setFocused] = useState(false);
  const [kbH, setKbH] = useState(0);
  const naturalBottom = useRef(0); // sökrutans nederkant i naturligt läge (mätt vid fokus, före uppflytt)
  const [courseMode, setCourseMode] = useState<'mag' | 'true'>('mag'); // tryck på COURSE växlar
  const [fuelDisp, setFuelDisp] = useState<'L' | 'kg' | 'gal'>('L');    // tryck på CONSUMPTION cyklar
  useEffect(() => { if (perf) setFuelDisp(perf.fuelUnit === 'kg/h' ? 'kg' : 'L'); }, [perf]);
  const [metar, setMetar] = useState<AirportMetar | null>(null); // rapporteras från kortet → vind till snippeten
  const [fleetList, setFleetList] = useState<Perf[]>([]);        // fleet för att byta beräknings-farkost
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showInfo, setShowInfo] = useState(false); // Airport Info över kartrutan
  const [showWx, setShowWx] = useState(false);     // väderkortet över kartrutan (Weather)
  const info = useAirportInfo(selected?.icao);
  useEffect(() => { useAirportInfoStore.getState().load(); }, []);
  useEffect(() => { setShowInfo(false); setShowWx(false); }, [selected]);
  const [showMap, setShowMap] = useState(false); // MapView monteras bara medan popupen är öppen (avmonteras FÖRE stängning)
  const [snippetFrozen, setSnippetFrozen] = useState(false); // fryser marker-tracking strax före avmontering
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [wxFilter, setWxFilter] = useState<WxFilter>('all');     // väderfilter för Closest-knappen
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all'); // typfilter för Closest-knappen
  const [openFilter, setOpenFilter] = useState<'wx' | 'type' | null>(null); // vilken filter-dropdown är öppen
  const [finding, setFinding] = useState(false); // "Closest airport to me" laddar
  const [closestMode, setClosestMode] = useState(false); // valdes via Closest-knappen → visa position/rutt/cirkel

  // Följ tangentbordshöjden.
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKbH(e.endCoordinates?.height ?? 0));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKbH(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  // Minimal uppflytt: flytta bara upp så mycket att sökrutan hamnar PRECIS ovanför tangentbordet (inget
  // gap under). Träfflistan öppnas uppåt (över rutan) så den inte hamnar bakom tangentbordet. MARGIN =
  // litet andrum mellan ruta och tangentbord.
  useEffect(() => {
    if (!focused) { onFocusShift?.(0); return; }
    if (kbH <= 0) return;
    const MARGIN = 10;
    const screenH = Dimensions.get('window').height;
    const overlap = naturalBottom.current + MARGIN - (screenH - kbH);
    onFocusShift?.(Math.max(0, overlap));
  }, [focused, kbH]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debouncad sökning: alla flygplatser (ICAO/IATA/namn).
  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    debounce.current = setTimeout(async () => {
      // nameMinLen=2 → sök på flygplatsnamn redan från 2 tecken (= Log Flight dep/arr-sökningen).
      try { setResults(await searchAirports(q, 2)); } catch { setResults([]); } finally { setSearching(false); }
    }, 250);
    return () => { if (debounce.current) clearTimeout(debounce.current); };
  }, [query]);

  // Hämta position + deklination en gång (återanvänds för alla uppslag).
  const ensureLocation = async () => {
    if (locState !== 'idle') return;
    setLocState('loading');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { setLocState('denied'); return; }
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setPos({ lat: p.coords.latitude, lon: p.coords.longitude });
      setLocState('ready');
      readDeclination().then(setDecl).catch(() => {});
    } catch { setLocState('denied'); }
  };

  // Hämtar position direkt (returnerar koordinaterna) — för "Closest airport to me".
  const getPositionNow = async (): Promise<{ lat: number; lon: number } | null> => {
    if (pos) return pos;
    setLocState('loading');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { setLocState('denied'); return null; }
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const c = { lat: p.coords.latitude, lon: p.coords.longitude };
      setPos(c); setLocState('ready');
      readDeclination().then(setDecl).catch(() => {});
      return c;
    } catch { setLocState('denied'); return null; }
  };

  // "Closest airport to me": närmaste flygplats som matchar TYP- och VÄDER-filtren → öppnar kortet.
  const findClosest = async () => {
    if (finding) return;
    setFinding(true);
    try {
      const c = await getPositionNow();
      if (!c) { Alert.alert('Location needed', 'Enable location access to find the closest airport.'); return; }
      // Expanderande sökning: ingen fast maxradie. Ringar utåt (~165 → ~3000 km) tills en flygplats som
      // matchar TYP- och VÄDER-filtren hittas. METAR-kontrollen görs närmast-först och redan kollade
      // flygplatser hoppas över mellan ringarna (network-snålt), med ett tak på antal väderuppslag.
      const RINGS_DEG = [1.5, 4, 9, 18, 30]; // grader (lat) → växande sökradie
      const WX_CHECK_CAP = 60;               // max antal METAR-uppslag totalt (räcker längre ut i glesa väderlägen)
      let chosen: IcaoAirport | null = null;
      let anyTypeCandidate = false;
      const wxChecked = new Set<string>();
      for (const deg of RINGS_DEG) {
        const cands = (await getNearbyAirports(c.lat, c.lon, 120, deg))
          .filter((a) => (a.type || '') !== 'closed') // stängda flygplatser visas aldrig i Closest to me
          .filter((a) => matchesTypeFilter(a, typeFilter));
        if (cands.length) anyTypeCandidate = true;
        if (wxFilter === 'all') {
          if (cands.length) { chosen = cands[0]; break; } // redan sorterade på avstånd → närmast
          continue; // inga i denna ring → expandera
        }
        // Väderfilter: kontrollera de närmaste (ännu ej kollade) kandidaterna tills en matchar.
        // Med typfiltret "All" består de närmaste kandidaterna ofta av heliports/småfält UTAN egen METAR
        // (matchar aldrig) → de skulle äta upp hela väderbudgeten innan en riktig flygplats nås. Begränsa
        // därför väderkollen till typer som faktiskt kan rapportera METAR (large/medium/small). För ett
        // explicit valt typfilter respekteras användarens val som förut.
        const wxCands = typeFilter === 'all'
          ? cands.filter((a) => { const t = a.type || ''; return t === 'large' || t === 'medium' || t === 'small'; })
          : cands;
        for (const a of wxCands) {
          if (wxChecked.has(a.icao)) continue;
          if (wxChecked.size >= WX_CHECK_CAP) break;
          try {
            const m = await fetchAirportMetar(a.icao);
            wxChecked.add(a.icao); // markera som kollad ENBART när uppslaget faktiskt gick igenom
            if (matchesWxFilter(m?.category, wxFilter)) { chosen = a; break; }
          } catch { /* nätfel → markera INTE som kollad, prova igen i nästa (större) ring */ }
        }
        if (chosen || wxChecked.size >= WX_CHECK_CAP) break;
      }
      if (!chosen) {
        if (!anyTypeCandidate) Alert.alert('No airport found', 'No airport matching the Type filter was found, even searching far out.');
        else Alert.alert('No weather match', 'No airport currently meets the weather filter, even searching far out. Try a lower weather minimum.');
        return;
      }
      pick(chosen, { fromClosest: true });
    } catch (e: any) {
      Alert.alert('Error', e?.message ?? 'Could not find the closest airport.');
    } finally {
      setFinding(false);
    }
  };

  // Prestanda för beräkningarna. Läses om vid VARJE uppslag så att ändringar i Fleet (t.ex. cruise)
  // slår igenom direkt — behåller användarens valda typ (annars senast flugna).
  const refreshPerf = async () => {
    if (noLogbook) return;
    try {
      const type = perf?.type ?? (await getLastFlownAircraftType());
      if (!type) return;
      const p = await getAircraftPerf(type);
      setPerf({ type, ...p });
    } catch { /* utan perf visas bara avstånd + kurs */ }
  };

  // Hela flottan → låter användaren byta vilken farkost beräkningen baseras på. Läses om varje gång
  // så väljaren visar färska specar efter Fleet-redigeringar.
  const openFleetPicker = async () => {
    if (noLogbook) return;
    try {
      const all = await getAllAircraftTypes();
      setFleetList(all
        .filter((a) => a.cruise_speed_kts > 0) // behöver cruise för att kunna räkna flygtid
        .map((a) => ({ type: a.aircraft_type, cruiseKts: a.cruise_speed_kts, fuelBurn: a.fuel_burn, fuelUnit: a.fuel_burn_unit || 'l/h' })));
    } catch { /* tom lista → ingen picker */ }
    setPickerOpen(true);
  };

  const pick = (a: IcaoAirport, opts?: { fromClosest?: boolean }) => {
    Keyboard.dismiss();
    setQuery(''); setResults([]);
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    setSnippetFrozen(false);
    setClosestMode(!!opts?.fromClosest);
    setSelected(a);
    setShowMap(true);
    onPick?.();
    ensureLocation();
    refreshPerf();
  };

  // Robust stängning i tre steg: (1) frys marker-tracking, (2) avmontera MapView nästa frame,
  // (3) stäng modalen strax efter. Att riva react-native-maps med aktiv tracksViewChanges mitt i
  // modalens fade kraschar native-kartan på iOS.
  const closeSelected = () => {
    setSnippetFrozen(true);
    requestAnimationFrame(() => {
      setShowMap(false);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      closeTimer.current = setTimeout(() => { setSelected(null); setMetar(null); closeTimer.current = null; }, 90);
    });
  };
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  const showDropdown = query.trim().length >= 2;

  // Avstånd + kurs (+ flygtid/förbrukning från senaste flygplanet) till vald flygplats.
  const nav = selected && pos
    ? (() => {
        const d = distanceNM(pos.lat, pos.lon, selected.lat, selected.lon);
        const tb = initialBearing(pos.lat, pos.lon, selected.lat, selected.lon);
        const magBrg = decl != null ? norm360(tb - decl) : null;
        let ete: string | null = null, fuelL: number | null = null;
        if (perf && perf.cruiseKts > 0) {
          const hours = d / perf.cruiseKts;
          ete = fmtEte(hours);
          if (perf.fuelBurn > 0) {
            const qtyNative = perf.fuelBurn * hours;
            fuelL = perf.fuelUnit === 'kg/h' ? qtyNative / FUEL_DENS : qtyNative; // normalisera till liter
          }
        }
        return { d, trueBrg: tb, magBrg, ete, fuelL };
      })()
    : null;

  // Kurs enligt toggle (mag om deklination finns, annars true). Förbrukning i vald enhet (L/kg/gal).
  const fmtQty = (v: number) => (v < 10 ? v.toFixed(1) : String(Math.round(v)));
  const course = nav ? (courseMode === 'mag' && nav.magBrg != null ? { v: nav.magBrg, s: 'M' } : { v: nav.trueBrg, s: 'T' }) : null;
  const fuel = nav && nav.fuelL != null
    ? (fuelDisp === 'kg' ? { v: nav.fuelL * FUEL_DENS, u: 'kg' } : fuelDisp === 'gal' ? { v: nav.fuelL / L_PER_GAL, u: 'gal' } : { v: nav.fuelL, u: 'L' })
    : null;

  return (
    <View style={{ width: '100%' }}>
      {/* Sökrutan = knappen (samma mått/stil som övriga menyknappar) */}
      <View ref={rowRef} style={[styles.searchRow, { borderColor: accent + '66' }]}>
        <View style={[styles.iconBox, { backgroundColor: accent + '22' }]}>
          <Ionicons name="search" size={18} color={accent} />
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="Find airport — ICAO / IATA"
          placeholderTextColor="rgba(255,255,255,0.5)"
          style={styles.input}
          onFocus={() => {
            // Mät sökrutans NATURLIGA nederkant (uppflytt är 0 vid fokus) → effekten räknar minimal uppflytt.
            rowRef.current?.measureInWindow((_x, y, _w, h) => { naturalBottom.current = y + h; setFocused(true); });
          }}
          onBlur={() => setFocused(false)}
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => { setQuery(''); Keyboard.dismiss(); }} hitSlop={10}>
            <Ionicons name="close-circle" size={16} color="rgba(255,255,255,0.5)" />
          </TouchableOpacity>
        )}
      </View>

      {/* "Closest airport to me" + väder-/typ-filter (filtren styr Closest-knappen). */}
      <View style={styles.filterRow}>
        <TouchableOpacity style={[styles.closestBtn, { borderColor: accent + '66' }]} activeOpacity={0.85} onPress={findClosest} disabled={finding}>
          {finding ? <ActivityIndicator size="small" color={accent} /> : <Ionicons name="navigate" size={15} color={accent} />}
          <Text style={styles.closestTxt} numberOfLines={1}>Closest to me</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.filterChip} activeOpacity={0.8}
          onPress={() => { if (!isPremium) { promptWeatherPremium(); return; } setOpenFilter('wx'); }}>
          <Ionicons name="partly-sunny-outline" size={13} color="rgba(255,255,255,0.7)" />
          <Text style={styles.filterChipTxt} numberOfLines={1}>{WX_SHORT[wxFilter]}</Text>
          <Ionicons name={isPremium ? 'chevron-down' : 'lock-closed'} size={12} color="rgba(255,255,255,0.55)" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.filterChip} activeOpacity={0.8} onPress={() => setOpenFilter('type')}>
          <Ionicons name="airplane-outline" size={13} color="rgba(255,255,255,0.7)" />
          <Text style={styles.filterChipTxt} numberOfLines={1}>{TYPE_SHORT[typeFilter]}</Text>
          <Ionicons name="chevron-down" size={12} color="rgba(255,255,255,0.55)" />
        </TouchableOpacity>
      </View>

      {/* Dropdown med träffar (flyter under sökrutan, påverkar inte layouten) */}
      {showDropdown && (
        <View style={styles.dropdown}>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 234 }}>
            {results.length ? results.map((a) => (
              <TouchableOpacity key={a.icao} activeOpacity={0.7} style={styles.row} onPress={() => pick(a)}>
                <Text style={styles.rowIcao}>{displayCode(a.icao)}</Text>
                <View style={styles.rowMid}>
                  <Text style={styles.rowName} numberOfLines={1}>{a.name}</Text>
                  {(a.municipality || a.country) ? (
                    <Text style={styles.rowSub} numberOfLines={1}>{[a.municipality, a.country].filter(Boolean).join(', ')}</Text>
                  ) : null}
                </View>
                {a.iata ? <Text style={styles.rowIata}>{a.iata}</Text> : null}
              </TouchableOpacity>
            )) : (
              <View style={styles.dropEmpty}>
                {searching ? <ActivityIndicator color={accent} /> : <Text style={styles.dropEmptyTxt}>No airports found</Text>}
              </View>
            )}
          </ScrollView>
        </View>
      )}

      {/* Filter-väljare (väder / type) — enkel dropdown-modal */}
      <Modal visible={openFilter !== null} transparent animationType="fade" onRequestClose={() => setOpenFilter(null)}>
        <Pressable style={styles.backdrop} onPress={() => setOpenFilter(null)}>
          <Pressable onPress={() => {}} style={styles.pickerSheet}>
            <Text style={styles.pickerTitle}>{openFilter === 'wx' ? 'Weather' : 'Type'}</Text>
            {(openFilter === 'wx' ? wxOptions : TYPE_OPTIONS).map((o) => {
              const active = openFilter === 'wx' ? wxFilter === o.key : typeFilter === o.key;
              return (
                <TouchableOpacity key={o.key} style={styles.filterOptRow} activeOpacity={0.7}
                  onPress={() => { if (openFilter === 'wx') setWxFilter(o.key as WxFilter); else setTypeFilter(o.key as TypeFilter); setOpenFilter(null); }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.filterOptTxt, active && { color: accent, fontWeight: '800' }]}>{o.label}</Text>
                    {(o as { sub?: string }).sub ? <Text style={styles.filterOptSub}>{(o as { sub?: string }).sub}</Text> : null}
                  </View>
                  {active && <Ionicons name="checkmark" size={18} color={accent} />}
                </TouchableOpacity>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Kompakt popup på dashboarden: kort + bank-snippet + avstånd/kurs (ej helskärm) */}
      <Modal visible={!!selected} transparent animationType="fade" onRequestClose={() => (pickerOpen ? setPickerOpen(false) : closeSelected())}>
        {/* Bakgrunden stänger INTE (en zoomning som hamnar utanför rutan kastade ut en) — bara krysset. */}
        <View style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
          {selected && (
            <View style={styles.popup}>{/* View, inte Pressable: en Pressable tar beröringen före Info-kortets rullista */}
              <AirportInfoCard
                icao={selected.icao}
                name={selected.name}
                country={selected.country}
                iata={selected.iata || undefined}
                alt={selected.alt}
                type={selected.type}
                accent={accent}
                onClose={closeSelected}
                onMetar={setMetar}
                solid
                hideWxRow
              />
              {/* MapView monteras bara medan popupen är öppen; vid stängning avmonteras den FÖRST (placeholder
                  behåller höjden) så native-kartan inte rivs mitt i modalens fade → undviker krasch. */}
              {showInfo && info ? (
                // Airport Info lägger sig exakt över kartrutan (samma höjd) → skärmdump med kort, Info och rutt
                <AirportInfoPanel info={info} infoKey={selected!.icao} accent={accent} height={MAP_H} onMap={() => setShowInfo(false)} solid />
              ) : showWx ? (
                // Väderkortet lägger sig över kartrutan på samma sätt (design: artifact Fcsm4ESifWgX5PVu9ptoGM)
                <MapWxPanel icao={selected.icao} height={MAP_H} onMap={() => setShowWx(false)} country={selected.country} region={selected.region} lon={selected.lon} />
              ) : showMap ? (
                <View>
                  <AirportRunwaySnippet icao={selected.icao} lat={selected.lat} lon={selected.lon} windDir={metar?.windDir ?? null} windSpeed={metar?.windSpeed ?? null} frozen={snippetFrozen} userLat={pos?.lat ?? null} userLon={pos?.lon ?? null} fitUser={closestMode} style={{ height: MAP_H }} />
                  {/* Weather uppe till vänster (prick i flygkategorins färg), AD info uppe till höger — 30 % mindre än förut */}
                  <TouchableOpacity onPress={() => setShowWx(true)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Weather"
                    style={[styles.mapPill, { left: 10, borderColor: (metar?.category ? categoryColor(metar.category) : accent) + '99' }]}>
                    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: metar?.category ? categoryColor(metar.category) : accent }} />
                    <Text style={styles.mapPillTxt}>Weather</Text>
                  </TouchableOpacity>
                  {info && (
                    <TouchableOpacity onPress={() => setShowInfo(true)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Aerodrome info"
                      style={[styles.mapPill, { right: 10, borderColor: accent + '99' }]}>
                      <Ionicons name="information-circle-outline" size={12} color={accent} />
                      <Text style={styles.mapPillTxt}>AD info</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <View style={{ height: MAP_H, borderRadius: 14, borderWidth: 1, borderColor: Colors.cardBorder, backgroundColor: Colors.card }} />
              )}
              <RouteStatsCard
                accent={accent} locState={locState} hasPos={!!pos}
                distanceNm={nav ? nav.d : null} course={course} ete={nav?.ete ?? null} fuel={fuel}
                aircraft={perf && nav?.ete ? perf.type : null}
                onToggleCourse={() => setCourseMode((m) => (m === 'mag' ? 'true' : 'mag'))}
                onToggleFuel={() => setFuelDisp((u) => (u === 'L' ? 'kg' : u === 'kg' ? 'gal' : 'L'))}
                onPickAircraft={openFleetPicker}
                trueNote={!!nav && nav.magBrg == null && locState === 'ready'}
              />
            </View>
          )}
        </View>

        {/* Farkost-väljare som overlay INUTI samma modal (två separata Modaler visas ej ovanpå varandra på iOS). */}
        {pickerOpen && (
          <Pressable onPress={() => setPickerOpen(false)}
            style={[StyleSheet.absoluteFill, styles.pickerOverlay, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
            <Pressable onPress={() => {}} style={styles.pickerSheet}>
              <Text style={styles.pickerTitle}>Calculate for…</Text>
              {fleetList.length === 0 ? (
                <Text style={styles.pickerEmpty}>No aircraft with a cruise speed in your fleet.</Text>
              ) : (
                <ScrollView style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled">
                  {fleetList.map((f) => {
                    const sel = perf?.type === f.type;
                    return (
                      <TouchableOpacity key={f.type} activeOpacity={0.7} style={styles.pickerRow}
                        onPress={() => { setPerf(f); setPickerOpen(false); }}>
                        <Text style={[styles.pickerType, sel && { color: accent }]}>{f.type}</Text>
                        <Text style={styles.pickerSpec}>{f.cruiseKts} kt{f.fuelBurn > 0 ? `  ·  ${f.fuelBurn} ${f.fuelUnit}` : ''}</Text>
                        {sel ? <Ionicons name="checkmark" size={16} color={accent} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </Pressable>
          </Pressable>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  mapPill: { position: 'absolute', top: 10, flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: 11, borderRadius: 14, borderWidth: 1, backgroundColor: 'rgba(10,22,40,0.92)' },
  mapPillTxt: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  searchRow: {
    width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14,
    backgroundColor: 'rgba(6,11,22,0.85)', borderWidth: 1,
  },
  iconBox: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '700', padding: 0 },

  dropdown: {
    // Öppnas UPPÅT (ovanför sökrutan) → hamnar inte bakom tangentbordet när rutan ligger precis ovanför det.
    position: 'absolute', bottom: '100%', left: 0, right: 0, marginBottom: 6, zIndex: 50,
    backgroundColor: 'rgba(6,11,22,0.97)', borderRadius: 12,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  rowIcao: { color: '#fff', fontSize: 14, fontWeight: '800', width: 48, letterSpacing: 0.4, fontFamily: 'Menlo' },
  rowMid: { flex: 1 },
  rowName: { color: '#fff', fontSize: 13, fontWeight: '600' },
  rowSub: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '500', marginTop: 1 },
  rowIata: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '700' },
  dropEmpty: { paddingVertical: 20, alignItems: 'center' },
  dropEmptyTxt: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5 },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'center', paddingHorizontal: 16 },
  popup: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: 10 },

  navCard: { backgroundColor: 'rgba(15,22,38,0.96)', borderRadius: 14, borderWidth: 1, borderColor: Colors.cardBorder, paddingHorizontal: 16, paddingVertical: 14 },
  navCol: { flex: 1, paddingRight: 6 },
  navLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  navLabel: { color: Colors.textMuted, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.4, fontFamily: 'Menlo' },
  navValue: { color: '#fff', fontSize: 19, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  navUnit: { fontSize: 11, fontWeight: '700', color: Colors.textSecondary },
  navCaptionRow: { flexDirection: 'row', marginTop: 10 },
  navFrom: { color: Colors.textMuted, fontSize: 10.5, fontWeight: '600' },
  pickerOverlay: { backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'center', paddingHorizontal: 16 },
  pickerSheet: { width: '100%', maxWidth: 380, alignSelf: 'center', backgroundColor: Colors.surface, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, paddingVertical: 12, paddingHorizontal: 6 },
  pickerTitle: { color: Colors.textPrimary, fontSize: 15, fontWeight: '800', paddingHorizontal: 12, paddingBottom: 8 },
  pickerEmpty: { color: Colors.textMuted, fontSize: 12.5, paddingHorizontal: 12, paddingVertical: 18, textAlign: 'center' },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
  pickerType: { color: Colors.textPrimary, fontSize: 15, fontWeight: '800', fontFamily: 'Menlo', width: 72 },
  pickerSpec: { flex: 1, color: Colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'] },
  navLoading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  navHint: { color: Colors.textSecondary, fontSize: 12.5, fontWeight: '600', flex: 1, lineHeight: 18 },
  trueNote: { color: Colors.textMuted, fontSize: 10.5, fontWeight: '500', marginTop: 10, lineHeight: 14 },

  // Filter-rad under sökrutan
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  closestBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12, backgroundColor: 'rgba(6,11,22,0.85)', borderWidth: 1 },
  closestTxt: { color: '#fff', fontSize: 12, fontWeight: '700', flexShrink: 1 },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12, backgroundColor: 'rgba(6,11,22,0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  filterChipTxt: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  filterOptRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
  filterOptTxt: { color: Colors.textPrimary, fontSize: 15, fontWeight: '600' },
  filterOptSub: { color: Colors.textMuted, fontSize: 11, marginTop: 2 },
});
