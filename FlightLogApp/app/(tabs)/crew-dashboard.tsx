// Crew-dashboarden (helikopterbesättning): samma uppbyggnad som pilotens och drönarens dashboard. Väder vid dragning
// nedåt (närmaste station från positionen, som drönaren), WORKLOAD-panelen med Flight load (samma beräkning,
// crew-tid), senaste flygningarna som karusell och Log flight-raden: Import CSV · Log flight · Logbook.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, useWindowDimensions, RefreshControl, Animated } from 'react-native';
import { DashboardGlobe } from '../../components/DashboardGlobe';
import { GlobalMapButton } from '../../components/GlobalMapButton';
import { AirportQuickSearch } from '../../components/AirportQuickSearch';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { LoadRing, loadZoneColor, LOAD_MAX } from '../../components/WorkloadGauge';
import { StressInfoButton } from '../../components/StressInfo';
import { FONT_LED7 } from '../../components/logflight/tokens';
import { WxCard, WxFetchingRow, WxNotFoundRow } from '../../components/WxCard';
import { AirportPickerModal } from '../../components/AirportPickerModal';
import { fetchDecodedWxNear, type DecodedWx } from '../../services/weather';
import { useTabBarSpace } from '../../components/GlassTabBar';
import { AutoHeightPager } from '../../components/AutoHeightPager';
import { workloadIndex } from '../../utils/workload';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { getCrewStressHours } from '../../db/crew';
import { CrewLatestFlightCard } from '../../components/crew/CrewLatestFlightCard';
import { fmtHM } from '../../utils/crewStats';
import { CREW_COLORS } from '../../constants/crew';
import { UpdateAvailableModal } from '../../components/UpdateAvailableModal';
import { UpdateReadyDialog } from '../../components/UpdateReadyDialog';
import { UpdateAppliedModal } from '../../components/UpdateAppliedModal';

const GLASS_R = 27;
const tapHaptic = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };

type Zone = 'low' | 'light' | 'normal' | 'elevated' | 'high' | 'critical';
function zoneOf(index: number): Zone {
  return index <= 29 ? 'low' : index <= 69 ? 'light' : index <= 130 ? 'normal' : index <= 169 ? 'elevated' : index <= 200 ? 'high' : 'critical';
}

export default function CrewDashboardScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const accent = Colors.primary;
  const frame = { borderColor: accent + '55', backgroundColor: accent + '14' };
  const flights = useCrewFlightStore((s) => s.flights);
  const stats = useCrewFlightStore((s) => s.stats);
  const load = useCrewFlightStore((s) => s.load);
  const [stress, setStress] = useState({ index: 100, zone: 'normal' as Zone, h14: 0, avg14: 0 });
  const [page, setPage] = useState(0);
  const [wx, setWx] = useState<DecodedWx | null>(null);
  const [wxLoading, setWxLoading] = useState(false);
  const [wxMissed, setWxMissed] = useState(false);
  const [wxPickerOpen, setWxPickerOpen] = useState(false);
  const tabSpace = useTabBarSpace();
  const scrollRef = useRef<ScrollView>(null);
  // Globen och kartmenyn (= pilotens dashboard): enkel-tryck på globen fäller ut Global map + flygplatssökning.
  // Ingen "Visited airports" och inga pilotdata (noLogbook): crew-loggboken har inga platser.
  const [globeGrabbed, setGlobeGrabbed] = useState(false);
  const [globeMenuOpen, setGlobeMenuOpen] = useState(false);
  const globeMenuAnim = useRef(new Animated.Value(0)).current;
  const kbShift = useRef(new Animated.Value(0)).current; // uppflytt när sökrutan fokuseras
  useEffect(() => {
    Animated.timing(globeMenuAnim, { toValue: globeMenuOpen ? 1 : 0, duration: globeMenuOpen ? 240 : 160, useNativeDriver: true }).start();
  }, [globeMenuOpen, globeMenuAnim]);

  useFocusEffect(useCallback(() => {
    load();
    getCrewStressHours().then((h) => {
      const index = workloadIndex(h.recent14, h.yearAvg14, h.historyDays);
      setStress({ index, zone: zoneOf(index), h14: h.recent14, avg14: h.yearAvg14 });
    }).catch(() => {});
    return () => { setWx(null); setWxMissed(false); }; // göm vädret när man lämnar dashboarden (= pilot)
  }, [load]));

  // Besättningen flyger sällan mellan kända flygplatser → väder för närmaste station från positionen (= drönaren).
  const loadWeatherNear = useCallback(async () => {
    setWxLoading(true); setWxMissed(false);
    let found: DecodedWx | null = null;
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        found = await fetchDecodedWxNear(p.coords.latitude, p.coords.longitude);
      }
    } catch { found = null; }
    setWx(found); setWxMissed(!found); setWxLoading(false);
  }, []);

  const recent = flights.slice(0, 5);
  const zc = loadZoneColor(stress.zone);
  const rounds = stats.marksmanYtd + stats.liveYtd;

  return (
    <View style={{ flex: 1 }}>
    <Animated.View style={{ flex: 1, transform: [{ translateY: kbShift }] }}>
    <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 16, paddingBottom: tabSpace + 12 }}
      scrollEnabled={!globeGrabbed}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} tintColor="transparent" onRefresh={async () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
        await loadWeatherNear();
      }} />}>
      {/* ── WORKLOAD (= pilot/drönare) ── */}
      <View style={s.telPanel}>
        {wx
          ? <WxCard wx={wx} loading={wxLoading} byPosition onPress={() => setWxPickerOpen(true)} />
          : wxLoading ? <WxFetchingRow accent={accent} />
          : wxMissed ? <WxNotFoundRow accent={accent} />
          : null}
        <View style={s.telGaugeHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={s.telGaugeLabel}>WORKLOAD</Text>
            <Text style={[s.telGaugeLabel, { color: Colors.gold }]}>CREW</Text>
          </View>
          {!wx && !wxLoading && !wxMissed && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={s.wxFetchHint}>Fetch WX</Text><Ionicons name="arrow-down" size={13} color={Colors.textMuted} />
            </View>
          )}
        </View>
        <View style={s.telPctRow}>
          <LoadRing value={stress.index} pct={Math.min(stress.index, LOAD_MAX) / LOAD_MAX} color={zc} zone={stress.zone} size={110}>
            <StressInfoButton style={{ position: 'absolute', left: 0, bottom: 0 }} />
          </LoadRing>
          <View style={{ flex: 1, gap: 6 }}>
            {[
              { l: 'TOTAL', v: fmtHM(stats.total), c: Colors.primary },
              { l: 'YTD', v: fmtHM(stats.ytd), c: Colors.primary },
              { l: '14D / AVG', v: `${fmtHM(stress.h14)} / ${fmtHM(stress.avg14)}`, c: zc },
            ].map((m) => (
              <View key={m.l} style={s.telReadout}>
                <Text style={s.telReadoutLabel}>{m.l}</Text>
                <Text style={[s.telReadoutValue, { color: m.c }]}>{m.v}</Text>
              </View>
            ))}
          </View>
        </View>
        {/* Årets nyckeltal för besättningen: NVG, skott, förband. */}
        <View style={s.yearRow}>
          {[
            { l: 'NVG YTD', v: fmtHM(stats.nvgYtd), c: CREW_COLORS.nvg },
            { l: 'ROUNDS YTD', v: String(rounds), c: CREW_COLORS.marksman },
            { l: 'FORMATION', v: String(stats.formationFlights), c: CREW_COLORS.formation },
          ].map((m, i) => (
            <View key={m.l} style={[s.yearCell, i > 0 && { borderLeftWidth: 1, borderLeftColor: Colors.cardBorder }]}>
              <Text style={[s.yearVal, { color: m.c }]}>{m.v}</Text>
              <Text style={s.telReadoutLabel}>{m.l}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Allt ovanför globen ligger i ett högre lager (= pilotens zIndex 2): globens canvas är större än sin plats
          och bleeder uppåt, och skulle annars fånga trycken på Log flight-raden. */}
      <View style={{ zIndex: 2 }}>
      {/* ── Senaste flygningarna ── */}
      {recent.length > 0 ? (
        // Karusellen: samma mått som pilotens LatestFlightCarousel (helbredd, AutoHeightPager, prickar).
        <View style={{ marginHorizontal: -12, marginTop: -6 }}>
          <AutoHeightPager pageWidth={width} snapToInterval={width} decelerationRate="fast"
            onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}>
            {recent.map((f, i) => (
              <CrewLatestFlightCard key={f.id} flight={f} accent={accent} showLabel={i === 0} onPress={() => router.push(`/crew-flight/add?id=${f.id}` as any)} />
            ))}
          </AutoHeightPager>
          {recent.length > 1 && (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 2 }}>
              {recent.map((_, i) => <View key={i} style={{ width: page === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: page === i ? accent : Colors.border }} />)}
            </View>
          )}
        </View>
      ) : (
        <View style={s.empty}>
          <Ionicons name="people-outline" size={28} color={Colors.textMuted} />
          <Text style={s.emptyTitle}>Your crew logbook is empty</Text>
          <Text style={s.emptySub}>Log your first flight, or import your hours from a CSV or Excel file.</Text>
        </View>
      )}

      {/* ── Log flight-raden (= pilot): Import CSV · Log flight · Logbook ── */}
      <View style={s.logRow}>
        <TouchableOpacity style={[s.sideBtn, frame]} activeOpacity={0.85} onPress={() => { tapHaptic(); router.push('/crew-import' as any); }}
          accessibilityRole="button" accessibilityLabel="Import CSV">
          <Ionicons name="document-text-outline" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity style={[s.addBtn, frame]} onPress={() => { tapHaptic(); router.push('/crew-flight/add' as any); }} activeOpacity={0.9}>
          <Text style={s.addBtnText}>Log flight</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.sideBtn, frame]} onPress={() => { tapHaptic(); router.push('/(tabs)/crew-log' as any); }} activeOpacity={0.85}
          accessibilityRole="button" accessibilityLabel="Logbook">
          <Ionicons name="book" size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      </View>

      {/* ── Globen + kartmenyn (= pilot), utan Visited airports ── */}
      <View style={{ marginTop: 8, marginHorizontal: -12, alignItems: 'center', zIndex: 1 }}>
        <View style={{ width: '100%', alignItems: 'center' }}>
          <DashboardGlobe noLogbook onGrab={setGlobeGrabbed} onTap={() => setGlobeMenuOpen((v) => !v)} />
          <Animated.View pointerEvents={globeMenuOpen ? 'auto' : 'none'}
            style={{
              position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center',
              opacity: globeMenuAnim,
              transform: [{ translateY: globeMenuAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            }}>
            <View style={{ width: '82%', maxWidth: 320, gap: 10 }}>
              <TouchableOpacity onPress={() => setGlobeMenuOpen(false)} activeOpacity={0.85} hitSlop={10}
                style={{ alignSelf: 'flex-start', width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,11,22,0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' }}>
                <Ionicons name="close" size={18} color="#fff" />
              </TouchableOpacity>
              <GlobalMapButton asButton noLogbook />
              <AirportQuickSearch noLogbook onPick={() => setGlobeMenuOpen(false)}
                onFocusShift={(dy) => Animated.timing(kbShift, { toValue: -dy, duration: 260, useNativeDriver: true }).start()} />
            </View>
          </Animated.View>
        </View>
      </View>

      {/* Uppdateringsrutorna (= pilot och drönare): "update available", "ready" och "applied". */}
      <UpdateAvailableModal />
      <UpdateReadyDialog />
      <UpdateAppliedModal />
      <AirportPickerModal visible={wxPickerOpen} onClose={() => setWxPickerOpen(false)} initialIcao={wx?.metarStation ?? wx?.tafStation ?? null} />
    </ScrollView>
    </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  telPanel: { backgroundColor: 'transparent', borderWidth: 0, padding: 4, gap: 14, marginBottom: 14 },
  telGaugeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 20 },
  telGaugeLabel: { fontSize: 9, fontWeight: '700', color: Colors.textSecondary, letterSpacing: 1.2, fontFamily: 'Menlo' },
  wxFetchHint: { fontSize: 13, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary, fontFamily: 'ChakraPetch-SemiBold' },
  telPctRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  telReadout: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 5, paddingHorizontal: 10, backgroundColor: Colors.background + 'CC', borderRadius: 8, borderWidth: 1, borderColor: Colors.cardBorder },
  telReadoutLabel: { fontSize: 10, fontWeight: '700', color: Colors.textMuted, letterSpacing: 1, fontFamily: 'Menlo' },
  telReadoutValue: { fontSize: 16, fontWeight: '800', fontFamily: FONT_LED7 },
  yearRow: { flexDirection: 'row', backgroundColor: Colors.background + 'CC', borderRadius: 10, borderWidth: 1, borderColor: Colors.cardBorder },
  yearCell: { flex: 1, alignItems: 'center', paddingVertical: 8, gap: 3 },
  yearVal: { fontSize: 17, fontWeight: '800', fontFamily: FONT_LED7 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 22, paddingHorizontal: 30, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.cardBorder },
  emptyTitle: { color: Colors.textPrimary, fontSize: 15, fontWeight: '700' },
  emptySub: { color: Colors.textSecondary, fontSize: 12.5, textAlign: 'center', lineHeight: 17 },
  logRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 16 },
  sideBtn: { width: 56, alignItems: 'center', justifyContent: 'center', borderRadius: GLASS_R, borderWidth: 1 },
  addBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16, borderRadius: GLASS_R, borderWidth: 1 },
  addBtnText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
});
