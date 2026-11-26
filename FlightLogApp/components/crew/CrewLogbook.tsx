// Logbook-fliken i crew-läget, byggd av pilotens delar så att den ser likadan ut:
//   List  = ListViews rubrik, sök och filterchips + pilotens YearMonthAccordion (år → månad) med en crew-rad
//           (CrewFlightRow) som följer FlightCardRow: datumchip i serif, mono-rader, samma Badge, tid till höger.
//   Fleet = FleetViews rubrik och karusell + ett kort per helikoptertyp i FleetCards stil (Stat-celler,
//           registreringar med prickad linje). Inga bilder lånas från pilotens Fleet: loggböckerna hålls isär.
// Crew har ingen fysisk loggbok, så Book (uppslagen, skanning) finns inte här.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, useWindowDimensions, Image, Animated, Dimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '../../constants/colors';
import { FONT_SERIF, FONT_MONO, NIGHT_BADGE, NVG_BADGE } from '../logbook-page/tokens';
import { SegmentedToggle, type ToggleOption } from '../logbook-page/SegmentedToggle';
import { ActivityCalendarView } from '../insights/ActivitySection';
import { YearMonthAccordion } from '../logbook-page/YearMonthAccordion';
import { LogbookEmptyCTA } from '../logbook-page/LogbookEmptyCTA';
import { Badge } from '../logbook-page/FlightCardRow';
import { Stat } from '../logbook-page/FleetCard';
import { dayOfMonth, weekdayShort } from '../logbook-page/flightDisplay';
import { useTabBarSpace } from '../GlassTabBar';
import { AutoHeightPager } from '../AutoHeightPager';
import { useTimeFormat } from '../../hooks/useTimeFormat';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { parseCrew, type CrewFlight } from '../../db/crew';
import { fmtHM, type TypeStat } from '../../utils/crewStats';
import { seatShort, CREW_COLORS, formationPos } from '../../constants/crew';
import { crewPreset, crewTypeLabel, type CrewAircraftPreset } from '../../constants/crewAircraft';
import { PhotoCreditLabel } from '../PhotoCreditLabel';
import { ensureAircraftCutout } from '../../services/aircraftCutout';
import { cardTouchProps, fleetScrollProps, useFleetHoldOpacity } from '../logbook-page/fleetHold';
import { crewDateLabel } from './CrewLatestFlightCard';

type LogView = 'list' | 'fleet';
const OPTIONS: ToggleOption<LogView>[] = [{ key: 'list', icon: 'list' }, { key: 'fleet', icon: 'grid-outline' }];
const FILTERS: [string, string][] = [['all', 'All'], ['nvg', 'NVG'], ['night', 'Night'], ['formation', 'Formation'], ['shooting', 'Fire'], ['rope', 'Rope'], ['winch', 'Winch'], ['dustoff', 'Dust off'], ['cargo', 'Cargo'], ['training', 'Training']];

export function CrewLogbook() {
  const accent = Colors.primary;
  const load = useCrewFlightStore((s) => s.load);
  const [view, setView] = useState<LogView>('list');
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const toggle = <SegmentedToggle options={OPTIONS} value={view} onChange={setView} accent={accent} />;
  return view === 'list' ? <CrewList headerRight={toggle} /> : <CrewFleet headerRight={toggle} />;
}

function CrewList({ headerRight }: { headerRight: React.ReactNode }) {
  const router = useRouter();
  const accent = Colors.primary;
  const flights = useCrewFlightStore((s) => s.flights);
  const tabSpace = useTabBarSpace();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return flights.filter((f) => {
      if (filter === 'nvg' && !(f.nvg > 0)) return false;
      if (filter === 'night' && !(f.night > 0)) return false;
      if (filter === 'formation' && !f.formation) return false;
      if (filter === 'shooting' && !(f.marksman_rounds > 0 || f.live_rounds > 0)) return false;
      if (filter === 'rope' && !(f.rappels > 0 || f.fast_ropes > 0)) return false;
      if (filter === 'winch' && !(f.hoist_operator > 0 || f.hoist_swimmer > 0)) return false;
      if (filter === 'dustoff' && !(f.casevac > 0 || f.medevac > 0)) return false;
      if (filter === 'cargo' && !(f.sling_loads > 0 || f.bambi_drops > 0)) return false;
      if (filter === 'training' && !f.training) return false;
      if (ql) {
        const hay = `${f.aircraft_type} ${f.registration} ${f.role} ${f.seat} ${f.remarks} ${parseCrew(f.crew).map((m) => m.name).join(' ')}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      return true;
    });
  }, [flights, q, filter]);
  const forceOpen = !!q.trim() || filter !== 'all';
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
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 10 }}>
          {FILTERS.map(([k, label]) => {
            const sel = filter === k;
            return (
              <TouchableOpacity key={k} onPress={() => setFilter(k)} activeOpacity={0.8}
                style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: sel ? accent : Colors.border, backgroundColor: sel ? accent : Colors.surface }}>
                <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6, color: sel ? Colors.background : Colors.textSecondary }}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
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
            forceOpen={forceOpen} onOpenFlight={open} expandYear={new Date().getFullYear()} expandMonthKey={`${new Date().getFullYear()}-${new Date().getMonth()}`}
            renderRow={(f) => <CrewFlightRow flight={f} accent={accent} onPress={() => open(f)} />} />
        )}
        {/* Aktivitetskalendern längst ner (= pilotens loggbok), bara i ofiltrerad vy. Bara crew-flygningar. */}
        {filter === 'all' && !q.trim() && flights.length > 0 && (
          <View style={{ paddingHorizontal: 14, marginTop: 14 }}>
            <ActivityCalendarView items={flights} onOpenFlight={(id) => router.push(`/crew-flight/detail/${id}` as any)} />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

/** En crew-flygning i listan, byggd som pilotens FlightCardRow. Typ och registrering där piloten har rutten. */
function CrewFlightRow({ flight: f, accent, onPress }: { flight: CrewFlight; accent: string; onPress: () => void }) {
  const { formatTime } = useTimeFormat();
  const crew = parseCrew(f.crew);
  const rounds = (f.marksman_rounds || 0) + (f.live_rounds || 0);
  const ropes = (f.rappels || 0) + (f.fast_ropes || 0);
  const hoists = (f.hoist_operator || 0) + (f.hoist_swimmer || 0);
  const patients = (f.casevac || 0) + (f.medevac || 0);
  const drops = (f.sling_loads || 0) + (f.bambi_drops || 0);
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: Colors.separator }}>
      <View style={{ width: 34, alignItems: 'center' }}>
        <Text style={{ fontFamily: FONT_SERIF, fontSize: 20, fontWeight: '600', color: Colors.textPrimary, lineHeight: 22 }}>{dayOfMonth(f.date)}</Text>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 8, fontWeight: '700', letterSpacing: 0.7, color: Colors.textMuted, textTransform: 'uppercase', marginTop: 2 }}>{weekdayShort(f.date)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <Text style={{ fontFamily: FONT_MONO, fontSize: 14, fontWeight: '700', color: Colors.textPrimary, letterSpacing: 0.3 }}>{f.aircraft_type ? crewTypeLabel(f.aircraft_type) : 'Helicopter'}</Text>
          {f.night > 0 ? <Badge color={NIGHT_BADGE} ion="moon" /> : null}
          {f.nvg > 0 ? <Badge color={NVG_BADGE} mci="binoculars" /> : null}
          {f.formation ? <Badge color={CREW_COLORS.formation} label={formationPos(f.formation_pos) || 'FORM'} /> : null}
          {rounds > 0 ? <Badge color={CREW_COLORS.marksman} mci="target" label={String(rounds)} /> : null}
          {ropes > 0 ? <Badge color={CREW_COLORS.fastRope} mci="arrow-down-bold" label={String(ropes)} /> : null}
          {hoists > 0 ? <Badge color={CREW_COLORS.winch} mci="hook" label={String(hoists)} /> : null}
          {patients > 0 ? <Badge color={CREW_COLORS.dustoff} mci="medical-bag" label={String(patients)} /> : null}
          {drops > 0 ? <Badge color={CREW_COLORS.cargo} mci="package-down" label={String(drops)} /> : null}
          {f.training ? <Badge color={CREW_COLORS.training} label="TRN" /> : null}
        </View>
        <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textMuted, marginTop: 3 }}>
          <Text style={{ color: accent, fontWeight: '700' }}>{f.role || '—'}</Text>
          {f.seat ? ` · ${seatShort(f.seat)}` : ''}{f.registration ? ` · ${f.registration}` : ''}{crew.length ? ` · ${crew.map((m) => m.name).join(', ')}` : ''}
        </Text>
        {/* Platsen (fritext) om den är ifylld */}
        {f.dep_place || f.arr_place ? (
          <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary, marginTop: 2 }}>
            {f.dep_place && f.arr_place && f.dep_place !== f.arr_place ? `${f.dep_place} → ${f.arr_place}` : (f.dep_place || f.arr_place)}
          </Text>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 14, fontWeight: '700', color: Colors.textPrimary }}>{formatTime(f.total_time)}</Text>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 9, color: Colors.textMuted, marginTop: 2 }}>{f.nvg > 0 ? `NVG ${fmtHM(f.nvg)}` : f.night > 0 ? `NIGHT ${fmtHM(f.night)}` : 'DAY'}</Text>
      </View>
      <Ionicons name="chevron-forward" size={15} color={Colors.textMuted} />
    </TouchableOpacity>
  );
}

function CrewFleet({ headerRight }: { headerRight: React.ReactNode }) {
  const accent = Colors.primary;
  const { width } = useWindowDimensions();
  const stats = useCrewFlightStore((s) => s.stats);
  const tabSpace = useTabBarSpace();
  const [page, setPage] = useState(0);
  // Bara typer man har flygtid i. Förvalen (HKP 14/15/16) får bild och spec ur constants/crewAircraft; "HKP16" och
  // "HKP 16" räknas som samma typ. Senast flugen först.
  const types = useMemo(() => {
    const byKey = new Map<string, { t: TypeStat; preset: CrewAircraftPreset | null }>();
    for (const t of stats.types) {
      if (!(t.hours > 0)) continue;
      const preset = crewPreset(t.type);
      const key = preset?.type ?? t.type;
      const cur = byKey.get(key);
      if (!cur) { byKey.set(key, { t: { ...t, type: key }, preset }); continue; }
      const a = cur.t;
      cur.t = { ...a, hours: a.hours + t.hours, flights: a.flights + t.flights, nvg: a.nvg + t.nvg, rounds: a.rounds + t.rounds, ropes: a.ropes + t.ropes, hoists: a.hoists + t.hoists, patients: a.patients + t.patients, drops: a.drops + t.drops,
        formation: a.formation + t.formation, last: t.last > a.last ? t.last : a.last, first: !a.first || (t.first && t.first < a.first) ? t.first : a.first, regs: [] };
    }
    return [...byKey.values()].sort((a, b) => (b.t.last || '').localeCompare(a.t.last || ''));
  }, [stats.types]);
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
            <Text style={{ fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginTop: 4 }}>Your fleet builds itself from your flights: log a flight and the helicopter shows up here.</Text>
          </View>
        ) : types.length === 1 ? (
          <TypeCard t={types[0].t} preset={types[0].preset} accent={accent} />
        ) : (
          <>
            <AutoHeightPager pageWidth={pageW} pagingEnabled decelerationRate="fast" {...fleetScrollProps}
              onMomentumScrollEnd={(e) => { fleetScrollProps.onMomentumScrollEnd(e); setPage(Math.round(e.nativeEvent.contentOffset.x / pageW)); }}>
              {types.map((x) => <TypeCard key={x.t.type} t={x.t} preset={x.preset} accent={accent} />)}
            </AutoHeightPager>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 12 }}>
              {types.map((x, i) => <View key={x.t.type} style={{ width: i === page ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === page ? accent : Colors.border }} />)}
            </View>
          </>
        )}
      </ScrollView>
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

  const n = (v: number, d = 0) => (v ? v.toLocaleString('en-US', { maximumFractionDigits: d }).replace(/,/g, ' ') : '');
  const groups: { g: string; icon: keyof typeof Ionicons.glyphMap; items: { label: string; value: string; unit: string }[] }[] = [
    ...(preset ? [
      { g: 'Performance', icon: 'speedometer-outline' as const, items: [
        { label: 'Cruise', value: n(preset.cruiseKt), unit: 'kt' },
        { label: 'VNE', value: n(preset.vneKt), unit: 'kt' },
        { label: 'Max', value: n(preset.maxKt), unit: 'kt' },
      ] },
      { g: 'Weights', icon: 'barbell-outline' as const, items: [
        { label: 'MTOW', value: n(preset.mtowKg), unit: 'kg' },
        { label: 'Empty', value: n(preset.emptyKg), unit: 'kg' },
        { label: 'Rotor', value: n(preset.rotorM, 1), unit: 'm' },
      ] },
      { g: 'Range & endurance', icon: 'navigate-outline' as const, items: [
        { label: 'Range', value: n(preset.rangeNm), unit: 'NM' },
        { label: 'Endurance', value: n(preset.enduranceH, 1), unit: 'h' },
        { label: 'Ceiling', value: n(preset.ceilingFt), unit: 'ft' },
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
              <Text numberOfLines={1} style={{ fontFamily: FONT_SERIF, fontSize: 27, fontWeight: '600', color: Colors.textPrimary, letterSpacing: -0.3 }}>{t.type}</Text>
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
              {group.items.map((it, i) => <Stat key={it.label} first={i === 0} label={it.label} value={it.value} unit={it.unit} editing={false} onChange={() => {}} />)}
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
        </View>
      </View>
    </View>
  );
}
