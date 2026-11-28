// Logbook-fliken i crew-läget, byggd av pilotens delar så att den ser likadan ut:
//   List  = ListViews rubrik, sök och filterchips + pilotens YearMonthAccordion (år → månad) med en crew-rad
//           (CrewFlightRow) som följer FlightCardRow: datumchip i serif, mono-rader, samma Badge, tid till höger.
//   Fleet = FleetViews rubrik och karusell + ett kort per helikoptertyp i FleetCards stil (Stat-celler,
//           registreringar med prickad linje). Inga bilder lånas från pilotens Fleet: loggböckerna hålls isär.
// Crew har ingen fysisk loggbok, så Book (uppslagen, skanning) finns inte här.
// Blades introduction (2026-11-28): ?view=list|fleet väljer vy; exempelpasset ur Log flight ligger överst med ljuset
// logrow-c<id> och dess månad fälls ut; Fleet-kortet lyses upp (crew-fleet). Tom loggbok → DEMO-passen (useCrewData).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, useWindowDimensions, Image, Animated, Dimensions, Alert } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '../../constants/colors';
import { FONT_SERIF, FONT_MONO, NIGHT_BADGE, NVG_BADGE } from '../logbook-page/tokens';
import { Badge } from '../logbook-page/FlightCardRow';
import { SegmentedToggle, type ToggleOption } from '../logbook-page/SegmentedToggle';
import { ActivityCalendarView } from '../insights/ActivitySection';
import { crewHighlight, crewPlace, crewPassName, crewPassParts, crewCardMain } from '../../utils/crewHighlight';
import { dayPartLabel, passKindLabel } from '../../constants/crew';
import { ct, useCrewSv } from '../../utils/crewLang';
import { YearMonthAccordion } from '../logbook-page/YearMonthAccordion';
import { LogbookEmptyCTA } from '../logbook-page/LogbookEmptyCTA';
import { Stat } from '../logbook-page/FleetCard';
import { dayOfMonth, weekdayShort } from '../logbook-page/flightDisplay';
import { useTabBarSpace } from '../GlassTabBar';
import { AutoHeightPager } from '../AutoHeightPager';
import { useTimeFormat } from '../../hooks/useTimeFormat';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { parseCrew, type CrewFlight } from '../../db/crew';
import { fmtHM, type TypeStat } from '../../utils/crewStats';
import { crewPreset, crewSpec, crewTypeKey, type CrewAircraftPreset } from '../../constants/crewAircraft';
import { CrewAddAircraft } from './CrewAddAircraft';
import { FleetSpecInfoButton, type SpecField } from '../FleetSpecInfo';
import { setCrewAircraftSources, setCrewAircraftUserVals, deleteCrewAircraft, renameCrewAircraft } from '../../db/crewAircraft';
import { fillAllPresetGaps } from '../../services/crewPresetFill';
import { PhotoCreditLabel } from '../PhotoCreditLabel';
import { ensureAircraftCutout } from '../../services/aircraftCutout';
import { cardTouchProps, fleetScrollProps, useFleetHoldOpacity } from '../logbook-page/fleetHold';
import { crewDateLabel } from './CrewLatestFlightCard';
import { TourSpot } from '../TourSpot';
import { TOUR_EXAMPLE_ID } from '../../constants/tourDemoData';
import { useCrewData, useCrewTourExample } from '../../hooks/useCrewData';

type LogView = 'list' | 'fleet';
const OPTIONS: ToggleOption<LogView>[] = [{ key: 'list', icon: 'list' }, { key: 'fleet', icon: 'grid-outline' }];
const FILTERS: [string, string][] = [['all', 'All'], ['nvg', 'NVG'], ['night', 'Night'], ['formation', 'Formation'], ['shooting', 'Fire'], ['rope', 'Rope'], ['winch', 'Winch'], ['dustoff', 'Dust off'], ['cargo', 'Cargo'], ['training', 'Training']];
/** Vilka flygningar varje filterchip visar. Bara chips med minst en flygning visas (användarbeslut 2026-11-28). */
const FILTER_TEST: Record<string, (f: CrewFlight) => boolean> = {
  nvg: (f) => f.nvg > 0,
  night: (f) => f.night > 0,
  formation: (f) => !!f.formation,
  shooting: (f) => f.marksman_rounds > 0 || f.live_rounds > 0,
  rope: (f) => f.rappels > 0 || f.fast_ropes > 0 || (f.ladders || 0) > 0 || (f.fries || 0) > 0,
  winch: (f) => f.hoist_operator > 0 || f.hoist_swimmer > 0,
  dustoff: (f) => f.casevac > 0 || f.medevac > 0,
  cargo: (f) => f.sling_loads > 0 || f.bambi_drops > 0,
  training: (f) => !!f.training,
};

export function CrewLogbook() {
  const accent = Colors.primary;
  const load = useCrewFlightStore((s) => s.load);
  const [view, setView] = useState<LogView>('list');
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // Djuplänk till en vy (rundturen: ?view=list och ?view=fleet; t = nonce så samma vy kan väljas igen).
  const params = useLocalSearchParams<{ view?: string; t?: string }>();
  useEffect(() => {
    if (params.view === 'list' || params.view === 'fleet') setView(params.view);
  }, [params.view, params.t]);
  const toggle = <SegmentedToggle options={OPTIONS} value={view} onChange={setView} accent={accent} />;
  return view === 'list' ? <CrewList headerRight={toggle} /> : <CrewFleet headerRight={toggle} />;
}

function CrewList({ headerRight }: { headerRight: React.ReactNode }) {
  const router = useRouter();
  const accent = Colors.primary;
  const { flights: logFlights } = useCrewData();
  // Rundturens exempelpass överst (bara i minnet, försvinner när rundturen slutar).
  const tourExample = useCrewTourExample();
  const flights = useMemo(
    () => (tourExample ? [tourExample, ...logFlights].sort((a, b) => b.date.localeCompare(a.date)) : logFlights),
    [tourExample, logFlights],
  );
  // Exempelpassets år och månad fälls ut (YearMonthAccordion: månadsnyckeln har månaden nollbaserad).
  const exYear = tourExample ? Number(tourExample.date.slice(0, 4)) : null;
  const exMonthKey = tourExample ? `${exYear}-${Number(tourExample.date.slice(5, 7)) - 1}` : null;
  useCrewSv(); // filterchipsen och raderna följer crew-språket
  const tabSpace = useTabBarSpace();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');

  // Bara filter som har minst en flygning; "All" bara när det finns något annat att välja. Försvinner det valda
  // filtrets sista flygning (raderad, ändrad) går listan tillbaka till All.
  const chips = useMemo(() => {
    const has = FILTERS.filter(([k]) => k !== 'all' && flights.some(FILTER_TEST[k]));
    return has.length ? [FILTERS[0], ...has] : [];
  }, [flights]);
  useEffect(() => {
    if (filter !== 'all' && !chips.some(([k]) => k === filter)) setFilter('all');
  }, [chips, filter]);
  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const test = filter === 'all' ? null : FILTER_TEST[filter];
    return flights.filter((f) => {
      if (test && !test(f)) return false;
      if (ql) {
        const hay = `${f.aircraft_type} ${f.registration} ${f.role} ${f.seat} ${f.remarks} ${parseCrew(f.crew).map((m) => m.name).join(' ')}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      return true;
    });
  }, [flights, q, filter]);
  const forceOpen = !!q.trim() || filter !== 'all';
  const calendarFlights = useMemo(() => flights.filter((f) => f.source !== 'backfill'), [flights]);
  const open = (f: CrewFlight) => router.push(`/crew-flight/detail/${f.id}` as any);

  return (
    <View style={{ flex: 1 }}>
      {/* Rubrik, sök och filterchips: samma som ListView */}
      <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: Colors.separator }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <Text style={{ fontFamily: FONT_SERIF, fontSize: 26, fontWeight: '600', color: Colors.textPrimary, flex: 1 }}>Logbook</Text>
          {headerRight}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 9 }}>
          <Ionicons name="search" size={16} color={Colors.textMuted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search aircraft, crew, role…" placeholderTextColor={Colors.textMuted}
            autoCapitalize="characters" style={{ flex: 1, color: Colors.textPrimary, fontSize: 13.5, padding: 0 }} />
          {q ? <TouchableOpacity onPress={() => setQ('')}><Ionicons name="close" size={15} color={Colors.textMuted} /></TouchableOpacity> : null}
        </View>
        {chips.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 10 }}>
          {chips.map(([k, label]) => {
            const sel = filter === k;
            return (
              <TouchableOpacity key={k} onPress={() => setFilter(k)} activeOpacity={0.8}
                style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: sel ? accent : Colors.border, backgroundColor: sel ? accent : Colors.surface }}>
                <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6, color: sel ? Colors.background : Colors.textSecondary }}>{ct(label)}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView> : null}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: tabSpace + 28 }} keyboardShouldPersistTaps="handled">
        {filtered.length === 0 ? (
          flights.length === 0 ? <LogbookEmptyCTA accent={accent} mode="crew" /> : (
            <View style={{ alignItems: 'center', paddingVertical: 50, paddingHorizontal: 20 }}>
              <Ionicons name="airplane-outline" size={44} color={Colors.textMuted} />
              <Text style={{ fontFamily: FONT_MONO, fontSize: 12, color: Colors.textMuted, marginTop: 10, textAlign: 'center' }}>
                {q.trim() ? `No flights match "${q.trim()}"` : 'No flights match this filter'}
              </Text>
            </View>
          )
        ) : (
          <YearMonthAccordion<CrewFlight> flights={filtered} accent={accent} filter={filter === 'rope' ? 'rope' : filter} photoMode={false}
            forceOpen={forceOpen} onOpenFlight={open} expandYear={exYear} expandMonthKey={exMonthKey}
            renderRow={(f) => <CrewFlightRow flight={f} accent={accent} onPress={() => open(f)} />} />
        )}
        {/* Aktivitetskalendern längst ner (= pilotens loggbok), bara i ofiltrerad vy. Bara crew-flygningar, utan
            backfill-raden (tidigare erfarenhet som klumpsumma, 2026-11-28): den är ingen flygdag, ska inte bli
            "Most all time" och ska inte göra alla andra månader mörka i den utfällda kalendern (som pilotens summary-rader). */}
        {filter === 'all' && !q.trim() && calendarFlights.length > 0 && (
          <View style={{ paddingHorizontal: 14, marginTop: 14 }}>
            <ActivityCalendarView items={calendarFlights} onOpenFlight={(id) => router.push(`/crew-flight/detail/${id}` as any)}
              renderDayRow={(f, first, openIt) => <CrewDayRow flight={f} first={first} onPress={openIt} />} />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

/** En crew-flygning i listan, byggd som pilotens FlightCardRow. Innehållet = förslag C (användarbeslut 2026-11-26):
 *  tunn kant i huvudsakens färg, dag, typen och huvudsaken i klartext (+ förband/NVG), tiden till höger. */
// En crew-flygning i listan (design A, användarbeslut 2026-11-27, artifact 7MsWHvcV4cvugjM3fTT92J): byggd som pilotens
// FlightCardRow med Latest flight-kortets innehåll. Kanten till vänster = passets delar (del av pass) uppifrån, i
// samma färg som momentet; datumchip; passets namn med pilotens märken (IMC, mörker, NVG, media); slag · farkost ·
// moment; tiden och besättningens antal till höger.
function CrewFlightRow({ flight: f, onPress }: { flight: CrewFlight; accent: string; onPress: () => void }) {
  const { formatTime } = useTimeFormat();
  const sv = useCrewSv();
  const name = crewPassName(f, ct, (k) => passKindLabel(k, sv));
  const parts = crewPassParts(f);
  const partsRest = parts.length ? Math.max(0, 1 - parts.reduce((a, p) => a + p.frac, 0)) : 0;
  const main = crewCardMain(f, ct);
  const type = crewPreset(f.aircraft_type)?.type ?? (f.aircraft_type || '');
  const kind = f.pass_kind ? passKindLabel(f.pass_kind, sv).toUpperCase() : '';
  // Tider: "NVG 1:00", antal: "220 ROUNDS".
  const moment = main ? (main.value.includes(':') ? `${main.label} ${main.value}` : `${main.value} ${main.label}`) : '';
  const crewN = parseCrew(f.crew).length;
  const place = crewPlace(f);
  const sub = [kind, type].filter(Boolean).join(' · ');
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11, paddingLeft: 10, paddingRight: 13, borderTopWidth: 1, borderTopColor: Colors.separator }}>
      {/* Kanten ritas absolut inne i en tom 3 px-kolumn: höjd i procent i en kolumn utan fast höjd fick raden att
          växa sig flera skärmar hög (notes 268). Nu följer kanten bara radens höjd och delarna fördelas med flex. */}
      <View style={{ width: 3, alignSelf: 'stretch' }}>
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(127,168,200,0.16)' }}>
          {parts.map((p) => <View key={p.key} style={{ flex: p.frac, backgroundColor: p.color }} />)}
          {partsRest > 0.001 ? <View style={{ flex: partsRest }} /> : null}
        </View>
      </View>
      <View style={{ width: 30, alignItems: 'center' }}>
        <Text style={{ fontFamily: FONT_SERIF, fontSize: 20, fontWeight: '600', color: Colors.textPrimary, lineHeight: 22 }}>{dayOfMonth(f.date)}</Text>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 8, fontWeight: '700', letterSpacing: 0.7, color: Colors.textMuted, textTransform: 'uppercase', marginTop: 2 }}>{weekdayShort(f.date)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONT_MONO, fontSize: 13.5, fontWeight: '700', color: Colors.textPrimary, letterSpacing: 0.2 }}>{name}</Text>
          {f.imc > 0 ? <Badge color={Colors.primary} label="IMC" /> : null}
          {f.night > 0 ? <Badge color={NIGHT_BADGE} ion="moon" /> : null}
          {f.nvg > 0 ? <Badge color={NVG_BADGE} mci="binoculars" /> : null}
          {f.photo_uri ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.textMuted + '1F', borderColor: Colors.textMuted + '55', borderWidth: 1, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 4 }}>
              <Ionicons name={f.media_type === 'video' ? 'videocam' : 'image'} size={9} color={Colors.textMuted} />
            </View>
          ) : null}
        </View>
        <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textMuted, marginTop: 3 }}>
          {kind ? <Text style={{ fontWeight: '700', color: Colors.textSecondary }}>{kind}</Text> : null}
          {kind && type ? ' · ' : ''}{type}
          {moment ? <Text>{sub ? ' · ' : ''}<Text style={{ fontWeight: '700', color: main!.color }}>{moment}</Text></Text> : null}
          {!sub && !moment && place ? place : ''}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 14, fontWeight: '700', color: Colors.textPrimary }}>{formatTime(f.total_time)}</Text>
        {crewN > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }} accessibilityLabel={`${crewN} crew`}>
            <Ionicons name="people-outline" size={9} color={Colors.textMuted} />
            <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: '700', color: Colors.textMuted }}>{crewN}</Text>
          </View>
        ) : f.day_part ? <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.5, color: Colors.textMuted, textTransform: 'uppercase' }}>{dayPartLabel(f.day_part)}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={15} color={Colors.textMuted} />
      {f.id === TOUR_EXAMPLE_ID ? <TourSpot id={`logrow-c${f.id}`} radius={12} inset={2} /> : null}
    </TouchableOpacity>
  );
}

/** En rad i aktivitetskalenderns dagsruta, design A (användarbeslut 2026-11-28, artifact MZ8W6UGoFGpKdxJS11kHgZ): samma
 *  innehåll som loggboksraden utan datum. Kanten = passets delar i färg, passets namn med pilotens märken (IMC, mörker,
 *  NVG), under det syfte · farkost · viktigaste momentet i sin färg; tiden till höger som i dagsrutans rubrik. */
function CrewDayRow({ flight: f, first, onPress }: { flight: CrewFlight; first: boolean; onPress: () => void }) {
  const sv = useCrewSv();
  const name = crewPassName(f, ct, (k) => passKindLabel(k, sv));
  const parts = crewPassParts(f);
  const partsRest = parts.length ? Math.max(0, 1 - parts.reduce((a, p) => a + p.frac, 0)) : 0;
  const main = crewCardMain(f, ct);
  const type = crewPreset(f.aircraft_type)?.type ?? (f.aircraft_type || '');
  const kind = f.pass_kind ? passKindLabel(f.pass_kind, sv).toUpperCase() : '';
  const moment = main ? (main.value.includes(':') ? `${main.label} ${main.value}` : `${main.value} ${main.label}`) : '';
  const lead = [kind, type].filter(Boolean);
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${name}, ${(f.total_time || 0).toFixed(1)} hours`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, borderTopWidth: first ? 0 : 1, borderTopColor: Colors.separator }}>
      {/* Kanten ritas absolut i en tom 3 px-kolumn (aldrig höjd i procent, se CrewFlightRow). */}
      <View style={{ width: 3, alignSelf: 'stretch' }}>
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(127,168,200,0.16)' }}>
          {parts.map((p) => <View key={p.key} style={{ flex: p.frac, backgroundColor: p.color }} />)}
          {partsRest > 0.001 ? <View style={{ flex: partsRest }} /> : null}
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONT_MONO, fontSize: 13.5, fontWeight: '700', color: Colors.textPrimary }}>{name}</Text>
          {f.imc > 0 ? <Badge color={Colors.primary} label="IMC" /> : null}
          {f.night > 0 ? <Badge color={NIGHT_BADGE} ion="moon" /> : null}
          {f.nvg > 0 ? <Badge color={NVG_BADGE} mci="binoculars" /> : null}
        </View>
        {lead.length || moment ? (
          <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textMuted }}>
            {kind ? <Text style={{ fontWeight: '700', color: Colors.textSecondary }}>{kind}</Text> : null}
            {kind && type ? ' · ' : ''}{type}
            {moment ? <Text>{lead.length ? ' · ' : ''}<Text style={{ fontWeight: '700', color: main!.color }}>{moment}</Text></Text> : null}
          </Text>
        ) : null}
      </View>
      <Text style={{ fontFamily: FONT_MONO, fontSize: 14, fontWeight: '700', color: Colors.textPrimary }}>{(f.total_time || 0).toFixed(1)}h</Text>
      <Ionicons name="chevron-forward" size={14} color={Colors.textMuted} />
    </TouchableOpacity>
  );
}

function CrewFleet({ headerRight }: { headerRight: React.ReactNode }) {
  const accent = Colors.primary;
  const { width } = useWindowDimensions();
  const { stats } = useCrewData(); // DEMO-passens typer under rundturen när loggboken är tom
  const fleet = useCrewFlightStore((s) => s.aircraft);
  const tabSpace = useTabBarSpace();
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const loadAircraft = useCrewFlightStore((s) => s.loadAircraft);
  // Förval som lades till innan luckorna fylldes (t.ex. HKP 16 från notes 251) kompletteras när Fleet visas.
  useEffect(() => { fillAllPresetGaps(fleet).then((ok) => { if (ok) loadAircraft(); }).catch(() => {}); }, [fleet.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typer man har flygtid i + typer man lagt till (Add aircraft → List/Search, även utan timmar). Specen kommer ur
  // crew-flottan (db/crewAircraft) eller förvalen; "HKP16" och "HKP 16" räknas som samma typ. Senast flugen först,
  // tillagda utan flygningar sist (senast tillagd först).
  const types = useMemo(() => {
    const byKey = new Map<string, { t: TypeStat; preset: CrewAircraftPreset | null }>();
    for (const t of stats.types) {
      if (!(t.hours > 0)) continue;
      const preset = crewSpec(t.type, fleet);
      const key = preset?.type ?? t.type;
      const cur = byKey.get(key);
      if (!cur) { byKey.set(key, { t: { ...t, type: key }, preset }); continue; }
      const a = cur.t;
      cur.t = { ...a, hours: a.hours + t.hours, flights: a.flights + t.flights, nvg: a.nvg + t.nvg, rounds: a.rounds + t.rounds, ropes: a.ropes + t.ropes, hoists: a.hoists + t.hoists, patients: a.patients + t.patients, drops: a.drops + t.drops,
        formation: a.formation + t.formation, last: t.last > a.last ? t.last : a.last, first: !a.first || (t.first && t.first < a.first) ? t.first : a.first, regs: [] };
    }
    const flown = [...byKey.values()].sort((a, b) => (b.t.last || '').localeCompare(a.t.last || ''));
    const keys = new Set(flown.map((x) => crewTypeKey(x.t.type)));
    const unflown = fleet.filter((a) => !keys.has(crewTypeKey(a.type))).map((a) => ({
      t: { type: a.type, hours: 0, flights: 0, first: '', last: '', nvg: 0, rounds: 0, ropes: 0, hoists: 0, patients: 0, drops: 0, formation: 0, regs: [] } as TypeStat,
      preset: a as CrewAircraftPreset | null,
    }));
    return [...flown, ...unflown];
  }, [stats.types, fleet]);
  const pageW = width - 28;

  return (
    <View style={{ flex: 1 }}>
      {/* Rubrik: samma som FleetView */}
      <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: Colors.separator }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ fontFamily: FONT_SERIF, fontSize: 26, fontWeight: '600', color: Colors.textPrimary, flex: 1 }}>Fleet</Text>
          {headerRight}
        </View>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, color: Colors.textMuted, letterSpacing: 0.4, marginTop: 2 }}>{types.length} {types.length === 1 ? 'type' : 'types'}</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, paddingBottom: tabSpace + 28 }} {...fleetScrollProps}>
        {types.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: 44, paddingHorizontal: 22 }}>
            <Text style={{ fontFamily: FONT_SERIF, fontSize: 19, fontWeight: '600', color: Colors.textPrimary, textAlign: 'center' }}>No helicopters yet</Text>
            <Text style={{ fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginTop: 4 }}>Add the helicopters you fly. They then show up in Log flight.</Text>
          </View>
        ) : types.length === 1 ? (
          <View>
            <TypeCard t={types[0].t} preset={types[0].preset} accent={accent} />
            <TourSpot id="crew-fleet" radius={16} inset={2} />
          </View>
        ) : (
          <>
            <View>
            <AutoHeightPager pageWidth={pageW} pagingEnabled decelerationRate="fast" {...fleetScrollProps}
              onMomentumScrollEnd={(e) => { fleetScrollProps.onMomentumScrollEnd(e); setPage(Math.round(e.nativeEvent.contentOffset.x / pageW)); }}>
              {types.map((x) => <TypeCard key={x.t.type} t={x.t} preset={x.preset} accent={accent} />)}
            </AutoHeightPager>
            <TourSpot id="crew-fleet" radius={16} inset={2} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 12 }}>
              {types.map((x, i) => <View key={x.t.type} style={{ width: i === page ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === page ? accent : Colors.border }} />)}
            </View>
          </>
        )}

        {/* Add aircraft (= pilotens FleetView): tomt → CTA, annars knappen under karusellen. Väljaren: List / Search. */}
        {types.length === 0 ? (
          <TouchableOpacity onPress={() => setAdding(true)} activeOpacity={0.85} accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: accent + '55', backgroundColor: accent + '14' }}>
            <Text style={{ flex: 1, fontSize: 14.5, fontWeight: '700', color: Colors.textPrimary }}>Add your first aircraft</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={() => setAdding(true)} activeOpacity={0.8} accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14, paddingVertical: 13, borderRadius: 13, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface }}>
            <Ionicons name="add" size={18} color={accent} />
            <Text style={{ fontSize: 14, fontWeight: '700', color: accent }}>Add aircraft</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
      <CrewAddAircraft visible={adding} onClose={() => setAdding(false)} />
    </View>
  );
}

const BANNER_H = 110;
const fmtDay = (iso: string) => (iso ? crewDateLabel(iso) : '—');

/** Typkort byggt som pilotens FleetCard: banner med bild och subject lift-urklipp som spiller över kortkanten
 *  (ensureAircraftCutout, döljs medan man håller/drar som hos piloten), modell + timmar i serif, Stat-grupper och
 *  First flight / Last flown längst ner. Ingen registreringslista: crew loggar inte registrering. */
function TypeCard({ t, preset, accent }: { t: TypeStat; preset: CrewAircraftPreset | null; accent: string }) {
  const [cw, setCw] = useState(Dimensions.get('window').width - 28);
  const [aspect, setAspect] = useState(1.5);
  const [cutout, setCutout] = useState<string | null>(null);
  const holdOpacity = useFleetHoldOpacity();
  const image = preset?.image ?? null;
  useEffect(() => {
    let alive = true;
    if (!image) { setCutout(null); return; }
    Image.getSize(image, (w, h) => { if (alive && h > 0) setAspect(w / h); }, () => {});
    ensureAircraftCutout(image).then((r) => { if (alive) setCutout(r.cutout); }).catch(() => {});
    return () => { alive = false; };
  }, [image]);
  // Samma utsnitt som pilotens kort: lätt utzoomning, vertikalt centrerat med liten uppåt-bias.
  const ZOOM = 1.05;
  const imgW = cw * ZOOM;
  const imgH = imgW / (aspect || 1.5);
  const imgStyle = { position: 'absolute' as const, left: -(cw * (ZOOM - 1)) / 2, top: -Math.max(0, imgH - BANNER_H) * 0.42, width: imgW, height: imgH };

  // Info-knappen: förvalens källa per fält (constants/crewAircraft sources), användarens egna värden (HKP 15) och
  // i övrigt kontroll mot typens Wikipedia-artikel (smart search-värden), som i pilotens Fleet.
  const base = crewPreset(t.type);
  const fromList = !!(base && preset && preset.source === base.source);
  const specFields: SpecField[] = preset ? ([
    ['VNE', 'vneKt', 'kt'], ['Cruise', 'cruiseKt', 'kt'], ['Ceiling', 'ceilingFt', 'ft'], ['MTOW', 'mtowKg', 'kg'], ['Empty', 'emptyKg', 'kg'],
    ['Fuel', 'fuelL', 'L'], ['Range', 'rangeNm', 'NM'], ['Endurance', 'enduranceH', 'h'], ['Consumption', 'consumption', preset.consumptionUnit || 'l/h'],
  ] as const).map(([label, key, unit]) => {
    const sourced = fromList && Number(base![key]) > 0;
    const mine = typeof preset.userVals?.[key] === 'number'; // ändrat med pennan
    return { label, key, unit, value: Number(preset[key]) || 0,
      own: mine || (sourced && !!base!.userFields?.includes(key)), source: !mine && sourced ? base!.sources?.[key] : undefined };
  }) : [];
  const wikiQueries = preset ? [preset.wikiTitle || '', `${preset.maker} ${preset.model}`.trim() || t.type, `${t.type} helicopter`] : [];

  // Pennan (2026-11-27, = pilotens FleetCard): redigera värdena och typnamnet; Remove type bara när inga timmar finns.
  // Egna värden sparas separat (crew_aircraft.user_vals) och vinner över förvalet och smart search.
  const reloadStore = () => { const st = useCrewFlightStore.getState(); st.loadAircraft(); st.load(); };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [typeName, setTypeName] = useState(t.type);
  const KEYS = ['vneKt', 'cruiseKt', 'ceilingFt', 'mtowKg', 'emptyKg', 'fuelL', 'rangeNm', 'enduranceH', 'consumption'] as const;
  const spec: CrewAircraftPreset = preset ?? { type: t.type, model: '', maker: '', image: '', credit: null, source: '', cruiseKt: 0, vneKt: 0, maxKt: 0,
    mtowKg: 0, emptyKg: 0, rotorM: 0, engines: '', ceilingFt: 0, rangeNm: 0, enduranceH: 0, fuelL: 0, consumption: 0, consumptionUnit: 'l/h' };
  const startEdit = () => {
    setDraft(Object.fromEntries(KEYS.map((k) => [k, Number(spec[k]) ? String(spec[k]) : ''])));
    setTypeName(t.type);
    setEditing(true);
  };
  const saveEdit = async () => {
    const vals: Partial<Record<string, number>> = { ...(spec.userVals ?? {}) };
    for (const k of KEYS) {
      const raw = (draft[k] ?? '').replace(/\s/g, '').replace(',', '.');
      const v = raw ? parseFloat(raw) : 0;
      if (isNaN(v) || v < 0) { Alert.alert('Invalid value', 'Enter numbers only.'); return; }
      if (Math.abs(v - (Number(spec[k]) || 0)) > 1e-9) vals[k] = v;
    }
    try {
      await setCrewAircraftUserVals(spec, vals);
      const nt = typeName.trim().toUpperCase();
      if (nt && crewTypeKey(nt) !== crewTypeKey(t.type)) await renameCrewAircraft({ ...spec, ...Object.fromEntries(Object.entries(vals)) }, t.type, nt);
      setEditing(false);
      reloadStore();
    } catch (e: any) { Alert.alert('Could not save', e?.message ?? 'Try again.'); }
  };
  const removeType = () => Alert.alert(`Remove ${t.type}?`, 'It is removed from your crew fleet. You can add it again later.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: async () => { await deleteCrewAircraft(t.type).catch(() => {}); setEditing(false); reloadStore(); } },
  ]);

  // Samma fält, ordning och talformat som pilotens FleetCard (2026-11-27): VNE/Cruise/Ceiling, MTOW/Empty/Fuel,
  // Range/Endurance/Consumption. 0 = ingen källa → "—".
  const n = (v: number, d = 0) => (v ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '');
  const groups: { g: string; icon: keyof typeof Ionicons.glyphMap; items: { k?: string; label: string; value: string; unit: string }[] }[] = [
    ...(preset || editing ? [
      { g: 'Performance', icon: 'speedometer-outline' as const, items: [
        { k: 'vneKt', label: 'VNE', value: editing ? (draft.vneKt ?? '') : n(spec.vneKt), unit: 'kt' },
        { k: 'cruiseKt', label: 'Cruise', value: editing ? (draft.cruiseKt ?? '') : n(spec.cruiseKt), unit: 'kt' },
        { k: 'ceilingFt', label: 'Ceiling', value: editing ? (draft.ceilingFt ?? '') : n(spec.ceilingFt), unit: 'ft' },
      ] },
      { g: 'Weights', icon: 'barbell-outline' as const, items: [
        { k: 'mtowKg', label: 'MTOW', value: editing ? (draft.mtowKg ?? '') : n(spec.mtowKg), unit: 'kg' },
        { k: 'emptyKg', label: 'Empty', value: editing ? (draft.emptyKg ?? '') : n(spec.emptyKg), unit: 'kg' },
        { k: 'fuelL', label: 'Fuel', value: editing ? (draft.fuelL ?? '') : n(spec.fuelL), unit: 'L' },
      ] },
      { g: 'Range & endurance', icon: 'navigate-outline' as const, items: [
        { k: 'rangeNm', label: 'Range', value: editing ? (draft.rangeNm ?? '') : n(spec.rangeNm), unit: 'NM' },
        { k: 'enduranceH', label: 'Endurance', value: editing ? (draft.enduranceH ?? '') : n(spec.enduranceH, 1), unit: 'h' },
        { k: 'consumption', label: 'Consumption', value: editing ? (draft.consumption ?? '') : n(spec.consumption), unit: spec.consumptionUnit || 'l/h' },
      ] },
    ] : []),
  ];
  return (
    <View onLayout={(e) => setCw(e.nativeEvent.layout.width)} {...cardTouchProps}
      style={{ backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border, borderRadius: 18, overflow: 'hidden' }}>
      {/* Banner: foto (lager A) + urklipp som spiller över (lager B) — som pilotens FleetCard */}
      <View style={{ position: 'relative' }}>
        <View style={{ height: BANNER_H, overflow: 'hidden', backgroundColor: Colors.elevated }}>
          {image ? <Image source={{ uri: image }} style={imgStyle} /> : null}
          <LinearGradient colors={[Colors.card + '00', Colors.card + '88', Colors.card]} locations={[0.38, 0.78, 1]}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} pointerEvents="none" />
          {!image ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <MaterialCommunityIcons name="helicopter" size={30} color={Colors.textMuted} />
            </View>
          ) : null}
        </View>
        {cutout ? (
          <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 3, overflow: 'visible', opacity: holdOpacity }} pointerEvents="none">
            <Image source={{ uri: cutout }} style={[imgStyle, { shadowColor: Colors.background, shadowOpacity: 0.55, shadowRadius: 8, shadowOffset: { width: 0, height: 8 } }]} />
          </Animated.View>
        ) : null}
        {preset ? <PhotoCreditLabel credit={preset.credit} /> : null}
      </View>

      <View style={{ paddingHorizontal: 15, paddingBottom: 14, paddingTop: cutout ? 26 : 13, position: 'relative', zIndex: 1 }}>
        <View style={{ marginBottom: 3, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: Colors.separator }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
            <View style={{ flex: 1 }}>
              {editing ? (
                <TextInput value={typeName} onChangeText={(v) => setTypeName(v.toUpperCase())} autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Type name"
                  style={{ fontFamily: FONT_SERIF, fontSize: 27, fontWeight: '600', color: Colors.textPrimary, letterSpacing: -0.3, borderBottomWidth: 1, borderBottomColor: accent, paddingVertical: 0 }} />
              ) : (
                <Text numberOfLines={1} style={{ fontFamily: FONT_SERIF, fontSize: 27, fontWeight: '600', color: Colors.textPrimary, letterSpacing: -0.3 }}>{t.type}</Text>
              )}
              {preset ? <Text numberOfLines={1} style={{ fontSize: 12, color: Colors.textMuted, marginTop: 3 }}>{preset.maker} {preset.model}</Text> : null}
            </View>
            <Text style={{ fontFamily: FONT_SERIF, fontSize: 24, fontWeight: '600', color: Colors.textPrimary, letterSpacing: -0.3 }}>
              {fmtHM(t.hours)}<Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', color: accent }}> h</Text>
            </Text>
          </View>
        </View>
        {groups.map((group) => (
          <View key={group.g} style={{ marginTop: 11 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 5 }}>
              <Ionicons name={group.icon} size={11} color={accent} />
              <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', color: accent }}>{group.g}</Text>
            </View>
            <View style={{ flexDirection: 'row' }}>
              {group.items.map((it, i) => <Stat key={it.label} first={i === 0} label={it.label} value={it.value} unit={it.unit} editing={editing}
                onChange={(v) => it.k && setDraft((p) => ({ ...p, [it.k!]: v }))} />)}
            </View>
          </View>
        ))}
        {/* footer: first flight + last flown (= pilotens FleetCard) */}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 11 }}>
          <View style={{ marginRight: 18 }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: Colors.textMuted }}>First flight</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 11, fontWeight: '700', color: Colors.textSecondary, marginTop: 2 }}>{fmtDay(t.first)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: Colors.textMuted }}>Last flown</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 11, fontWeight: '700', color: Colors.textSecondary, marginTop: 2 }}>{fmtDay(t.last)}</Text>
          </View>
          {editing && !(t.hours > 0) ? (
            <TouchableOpacity onPress={removeType} activeOpacity={0.8} accessibilityRole="button"
              style={{ height: 28, paddingHorizontal: 10, borderRadius: 8, backgroundColor: Colors.danger + '1A', borderWidth: 1, borderColor: Colors.danger + '88', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5, marginRight: 8 }}>
              <Ionicons name="trash-outline" size={13} color={Colors.danger} />
              <Text style={{ fontFamily: FONT_MONO, fontSize: 9, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', color: Colors.danger }}>Remove type</Text>
            </TouchableOpacity>
          ) : null}
          {preset && !editing ? <FleetSpecInfoButton fields={specFields} editable wikiQueries={wikiQueries} cached={preset.specSources} accent={accent} style={{ marginRight: 8 }}
            onCache={(json) => { setCrewAircraftSources(preset.type, json).catch(() => {}); }}
            uses={[['All fields', 'Shown on the card for reference. The crew logbook does not calculate with them.']]} /> : null}
          {editing ? (
            <TouchableOpacity onPress={() => setEditing(false)} activeOpacity={0.8} accessibilityLabel="Cancel editing"
              style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center', marginRight: 8 }}>
              <Ionicons name="close" size={15} color={Colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity onPress={() => (editing ? saveEdit() : startEdit())} activeOpacity={0.8} accessibilityLabel={editing ? 'Save aircraft' : 'Edit aircraft'}
            style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: editing ? accent : Colors.elevated, borderWidth: 1, borderColor: editing ? accent : Colors.border, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={editing ? 'checkmark' : 'create-outline'} size={15} color={editing ? Colors.background : Colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}
