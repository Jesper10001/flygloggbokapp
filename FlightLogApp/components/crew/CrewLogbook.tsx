// Logbook-fliken i crew-läget, byggd av pilotens delar så att den ser likadan ut:
//   List  = ListViews rubrik, sök och filterchips + pilotens YearMonthAccordion (år → månad) med en crew-rad
//           (CrewFlightRow) som följer FlightCardRow: datumchip i serif, mono-rader, samma Badge, tid till höger.
//   Fleet = FleetViews rubrik och karusell + ett kort per helikoptertyp i FleetCards stil (Stat-celler,
//           registreringar med prickad linje). Inga bilder lånas från pilotens Fleet: loggböckerna hålls isär.
// Crew har ingen fysisk loggbok, så Book (uppslagen, skanning) finns inte här.
import { useCallback, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '../../constants/colors';
import { FONT_SERIF, FONT_MONO, NIGHT_BADGE, NVG_BADGE } from '../logbook-page/tokens';
import { SegmentedToggle, type ToggleOption } from '../logbook-page/SegmentedToggle';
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
import { CREW_AIRCRAFT, crewPreset, crewTypeLabel, type CrewAircraftPreset } from '../../constants/crewAircraft';
import { PhotoCreditLabel } from '../PhotoCreditLabel';
import { Image } from 'react-native';
import { crewDateLabel } from './CrewLatestFlightCard';

type LogView = 'list' | 'fleet';
const OPTIONS: ToggleOption<LogView>[] = [{ key: 'list', icon: 'list' }, { key: 'fleet', icon: 'grid-outline' }];
const FILTERS: [string, string][] = [['all', 'All'], ['nvg', 'NVG'], ['night', 'Night'], ['formation', 'Formation'], ['shooting', 'Shooting'], ['rope', 'Rappel / Fast rope'], ['training', 'Training']];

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
      if (filter === 'training' && !f.training) return false;
      if (ql) {
        const hay = `${f.aircraft_type} ${f.registration} ${f.role} ${f.seat} ${f.remarks} ${parseCrew(f.crew).map((m) => m.name).join(' ')}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      return true;
    });
  }, [flights, q, filter]);
  const forceOpen = !!q.trim() || filter !== 'all';
  const open = (f: CrewFlight) => router.push(`/crew-flight/add?id=${f.id}` as any);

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
          {f.training ? <Badge color={CREW_COLORS.training} label="TRN" /> : null}
        </View>
        <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textMuted, marginTop: 3 }}>
          <Text style={{ color: accent, fontWeight: '700' }}>{f.role || '—'}</Text>
          {f.seat ? ` · ${seatShort(f.seat)}` : ''}{f.registration ? ` · ${f.registration}` : ''}{crew.length ? ` · ${crew.map((m) => m.name).join(', ')}` : ''}
        </Text>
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
  // Förvalen (HKP 14/15/16) finns alltid i Fleet, med bild och spec; egna typer läggs till när de flugits.
  // Flugna typer först (senast flugen först), sedan förval som inte flugits än.
  const types = useMemo(() => {
    const out: { t: TypeStat; preset: CrewAircraftPreset | null }[] = [];
    const used = new Set<string>();
    for (const p of CREW_AIRCRAFT) {
      const hit = stats.types.filter((t) => crewPreset(t.type)?.type === p.type);
      hit.forEach((h) => used.add(h.type));
      const t: TypeStat = hit.reduce<TypeStat>((a, h) => ({
        ...a, hours: a.hours + h.hours, flights: a.flights + h.flights, nvg: a.nvg + h.nvg, rounds: a.rounds + h.rounds,
        formation: a.formation + h.formation, last: h.last > a.last ? h.last : a.last, regs: [...a.regs, ...h.regs],
      }), { type: p.type, hours: 0, flights: 0, last: '', nvg: 0, rounds: 0, formation: 0, regs: [] });
      out.push({ t, preset: p });
    }
    for (const t of stats.types) if (!used.has(t.type)) out.push({ t, preset: null });
    return out.sort((a, b) => (b.t.last || '').localeCompare(a.t.last || ''));
  }, [stats.types]);
  const regs = types.reduce((n, x) => n + x.t.regs.length, 0);
  const pageW = width - 28;

  return (
    <View style={{ flex: 1 }}>
      {/* Rubrik: samma som FleetView */}
      <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: Colors.separator }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ fontFamily: FONT_SERIF, fontSize: 26, fontWeight: '600', color: Colors.textPrimary, flex: 1 }}>Fleet</Text>
          {headerRight}
        </View>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, color: Colors.textMuted, letterSpacing: 0.4, marginTop: 2 }}>{types.length} types · {regs} registrations</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, paddingBottom: tabSpace + 28 }}>
        {types.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: 44, paddingHorizontal: 22 }}>
            <Text style={{ fontFamily: FONT_SERIF, fontSize: 19, fontWeight: '600', color: Colors.textPrimary, textAlign: 'center' }}>No helicopters yet</Text>
            <Text style={{ fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginTop: 4 }}>Your fleet builds itself from your flights: log a flight with an aircraft type and it shows up here.</Text>
          </View>
        ) : types.length === 1 ? (
          <TypeCard t={types[0].t} preset={types[0].preset} accent={accent} />
        ) : (
          <>
            <AutoHeightPager pageWidth={pageW} pagingEnabled decelerationRate="fast"
              onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / pageW))}>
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

/** Typkort i FleetCards stil: banner (förvalens bild med kredit), modell + timmar i serif, Stat-grupper och
 *  registreringar. Förvalen har Performance och Specs ur Wikipedia (constants/crewAircraft). */
function TypeCard({ t, preset, accent }: { t: TypeStat; preset: CrewAircraftPreset | null; accent: string }) {
  const n = (v: number, d = 0) => (v ? v.toLocaleString('en-US', { maximumFractionDigits: d }).replace(/,/g, ' ') : '');
  const specGroups: { g: string; icon: keyof typeof Ionicons.glyphMap; items: { label: string; value: string; unit: string }[] }[] = preset ? [
    { g: 'Performance', icon: 'speedometer-outline', items: [
      { label: 'Cruise', value: n(preset.cruiseKt), unit: 'kt' },
      { label: 'VNE', value: n(preset.vneKt), unit: 'kt' },
      { label: 'Max', value: n(preset.maxKt), unit: 'kt' },
    ] },
    { g: 'Weights', icon: 'barbell-outline', items: [
      { label: 'MTOW', value: n(preset.mtowKg), unit: 'kg' },
      { label: 'Empty', value: n(preset.emptyKg), unit: 'kg' },
      { label: 'Rotor', value: n(preset.rotorM, 1), unit: 'm' },
    ] },
    { g: 'Range & endurance', icon: 'navigate-outline', items: [
      { label: 'Range', value: n(preset.rangeNm), unit: 'NM' },
      { label: 'Endurance', value: n(preset.enduranceH, 1), unit: 'h' },
      { label: 'Ceiling', value: n(preset.ceilingFt), unit: 'ft' },
    ] },
  ] : [];
  const groups: { g: string; icon: keyof typeof Ionicons.glyphMap; items: { label: string; value: string; unit: string }[] }[] = [
    ...specGroups,
    { g: 'Crew time', icon: 'time-outline', items: [
      { label: 'Flights', value: String(t.flights), unit: '' },
      { label: 'NVG', value: fmtHM(t.nvg), unit: 'h' },
      { label: 'Formation', value: String(t.formation), unit: 'fl' },
    ] },
    { g: 'Rounds fired', icon: 'locate-outline', items: [
      { label: 'Rounds', value: String(t.rounds), unit: '' },
      { label: 'Last flown', value: t.last ? crewDateLabel(t.last) : '—', unit: '' },
    ] },
  ];
  return (
    <View style={{ backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border, borderRadius: 18, overflow: 'hidden' }}>
      <View style={{ position: 'relative' }}>
        <View style={{ height: 110, overflow: 'hidden', backgroundColor: Colors.elevated }}>
          {preset ? <Image source={{ uri: preset.image }} style={{ position: 'absolute', left: 0, right: 0, top: -20, height: 170 }} resizeMode="cover" /> : null}
          <LinearGradient colors={[Colors.card + '00', Colors.card + '88', Colors.card]} locations={[0.38, 0.78, 1]}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} pointerEvents="none" />
          {!preset ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <MaterialCommunityIcons name="helicopter" size={30} color={Colors.textMuted} />
            </View>
          ) : null}
        </View>
        {preset ? <PhotoCreditLabel credit={preset.credit} /> : null}
      </View>
      <View style={{ paddingHorizontal: 15, paddingBottom: 14, paddingTop: 13 }}>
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
        <View style={{ marginTop: 13, paddingTop: 12, borderTopWidth: 1, borderTopColor: Colors.separator }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 7 }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: Colors.textMuted }}>Registrations</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9, fontWeight: '700', color: Colors.textSecondary }}>{t.regs.length}</Text>
          </View>
          {t.regs.length === 0 ? (
            <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textMuted }}>No registrations flown yet</Text>
          ) : t.regs.slice(0, 8).map((r) => (
            <View key={r.reg} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingVertical: 3 }}>
              <Text style={{ fontFamily: FONT_MONO, fontSize: 13, fontWeight: '700', color: Colors.textSecondary, letterSpacing: 0.3 }}>{r.reg}</Text>
              <View style={{ flex: 1, borderBottomWidth: 1, borderStyle: 'dotted', borderColor: Colors.border, transform: [{ translateY: -3 }] }} />
              <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: Colors.textMuted }}>{fmtHM(r.hours)} h</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
