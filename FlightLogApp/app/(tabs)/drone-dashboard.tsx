// Drönar-dashboard — VISUELL TVILLING till manned (app/(tabs)/index.tsx). Samma
// sektioner i samma ordning: stressindikator (workload-telemetripanel) →
// Latest flight-karusell → log-flight-rad (scan · B-logga · fysisk bok) → fotokarusell
// → glob (heatmap + ripples). Navy via DR (= NavyColors) + användarens accent.
// Fonter = manned dashboard: Georgia (serif) · Menlo (mono) · DSEG7 (LED).

import { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, useWindowDimensions, Image,
  Dimensions, Alert, Animated, RefreshControl, Modal, Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useDroneScanStart } from '../../components/DroneScanChooser';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { LoadRing, StressFactorChip, DutyChip, loadZoneColor, LOAD_MAX } from '../../components/WorkloadGauge';
import { DraftBanner } from '../../components/DraftBanner';
import { StressInfoButton } from '../../components/StressInfo';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';

import { DR, accentSoft, accentLine } from '../../constants/droneTheme';
import { Colors } from '../../constants/colors'; // stress-panelen använder EXAKT manned-tokens (paritet)
import { useDroneAccentStore } from '../../store/droneAccentStore';
import { useDroneFlightStore } from '../../store/droneFlightStore';
import { maybeStartIntroTour, useTourStore } from '../../store/tourStore';
import { TourSpot, useTourScrollTo } from '../../components/TourSpot';
// Knappraden i klart glas: rundad som flikraden (knapparna är ca 54 pt höga).
const GLASS_R = 27;
// Samma lätta vibration som pilotlägets skanningsknapp, på alla tre knapparna.
const tapHaptic = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
import { DEMO_DRONE_FLIGHTS, DEMO_DRONE_STATS } from '../../constants/tourDemoData';
import { getDroneStressHours, getDroneStressDaily, getDroneFlights, droneModeLabel, type DroneFlight } from '../../db/drones';
import { isPhotoSyncAvailable, hasPendingSync, hasUnfinishedReview, getAssetDisplay } from '../../services/dronePhotoSync';
import { decimalToHHMM, decimalToMMSS } from '../../hooks/useTimeFormat';
import { useTranslation } from '../../hooks/useTranslation';
import { FONT_LED7, ledGlow } from '../../components/logflight/tokens';
import { categoryLabel } from '../../constants/droneCategories';
import { DroneDashboardGlobe } from '../../components/DroneDashboardGlobe';
import { GlobalMapModal } from '../../components/GlobalMapModal';
import { UpdateAvailableModal } from '../../components/UpdateAvailableModal';
import { UpdateReadyDialog } from '../../components/UpdateReadyDialog';
import { UpdateAppliedModal } from '../../components/UpdateAppliedModal';
import { AirportQuickSearch } from '../../components/AirportQuickSearch';
import { AirportPickerModal } from '../../components/AirportPickerModal';
import { fetchDecodedWxNear, type DecodedWx } from '../../services/weather';
import { WxCard, WxFetchingRow, WxNotFoundRow } from '../../components/WxCard';
import { useTabBarSpace } from '../../components/GlassTabBar';
import { workloadIndex, stressSeries, stressFactorSummary, hasFlightsIn, dutyState, dutyHistory, stressZone, type DutyState, type StressZone as FactorZone } from '../../utils/workload';
import { AutoHeightPager } from '../../components/AutoHeightPager';

const SERIF = 'Georgia';
const MONO = 'Menlo';

// ── Stress-helpers (klon av manned) ─────────────────────────────────────────
type StressZone = 'low' | 'light' | 'normal' | 'elevated' | 'high' | 'critical';
type StressData = { index: number; zone: StressZone; hours14: number; baseline14: number; advice: string; duty?: boolean };

// Passläget (= pilot, utils/workload dutyState).
function withDuty(st: StressData, duty: DutyState | null): StressData {
  if (!duty?.on) return st;
  return { ...st, index: duty.index, zone: stressZone(duty.index) as StressZone, hours14: duty.hours, baseline14: duty.usualByDay, duty: true };
}

// Index via utils/workload (= pilot): utan eget snitt 100 % i stället för max, sedan gradvis verkligt.
function computeStress(recent14: number, yearAvg14: number, historyDays = 0): StressData {
  const index = workloadIndex(recent14, yearAvg14, historyDays);
  const zone: StressZone =
    index <= 29 ? 'low' : index <= 69 ? 'light' : index <= 130 ? 'normal'
    : index <= 169 ? 'elevated' : index <= 200 ? 'high' : 'critical';
  const adviceMap: Record<StressZone, string> = {
    low: 'Low activity. Consider a refresher if returning to ops.',
    light: 'Below average activity. Ideal time to refresh skills and techniques.',
    normal: 'Balanced workload. Maintaining currency well.',
    elevated: 'Above average. Ensure adequate rest between flights.',
    high: 'High workload. Monitor fatigue and plan recovery days.',
    critical: 'Very high workload. Consider reducing tempo to manage fatigue risk.',
  };
  return { index, zone, hours14: recent14, baseline14: yearAvg14, advice: adviceMap[zone] };
}
// Zonfärger = EXAKT manned (delas via components/WorkloadGauge), inte DR/accent → identisk stress-panel.
function zoneColor(zone: StressZone): string {
  return loadZoneColor(zone);
}

function StressRing({ stress, size = 110, rest }: { stress: StressData; size?: number; rest?: { day: number; usual: number } | null }) {
  return (
    <LoadRing value={stress.index} pct={Math.min(stress.index, LOAD_MAX) / LOAD_MAX} color={zoneColor(stress.zone)} zone={stress.zone} size={size} rest={rest}>
      {/* Info nere till vänster om cirkeln → förklarar hur Flight load räknas. */}
      <StressInfoButton duty={!!rest || !!stress.duty} style={{ position: 'absolute', left: 0, bottom: 0 }} />
    </LoadRing>
  );
}

function relDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  const now = new Date();
  const days = Math.round((now.setHours(0, 0, 0, 0) - d.getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} d ago`;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

export default function DroneDashboardScreen() {
  const router = useRouter();
  const droneScan = useDroneScanStart();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const accent = useDroneAccentStore((s) => s.color);
  // Log flight-radens ram (variant B): tunn kant + svag ton i accentfärgen.
  const frame = { borderColor: accent + '55', backgroundColor: accent + '14' };
  const loadAccent = useDroneAccentStore((s) => s.load);
  const { flights: realDroneFlights, stats: realDroneStats, loadFlights, loadStats } = useDroneFlightStore();
  // Blades introduction: DEMO-flygningar + demo-stats när rundturen kör och drönar-loggboken annars är tom.
  const tourDemo = useTourStore((st2) => st2.demo);
  const flights = tourDemo ? DEMO_DRONE_FLIGHTS : realDroneFlights;
  const stats = tourDemo ? DEMO_DRONE_STATS : realDroneStats;
  const [stressRaw, setStress] = useState<StressData>(computeStress(0, 0));
  const [duty, setDuty] = useState<DutyState | null>(null);   // passläget (null = inget passmönster)
  const stress = useMemo(() => withDuty(stressRaw, duty), [stressRaw, duty]);
  // Stressfactor-knappen (som pilot): snittet av Flight load de senaste 60 dagarna + kurvan i knappen.
  const [factor, setFactor] = useState<{ zone: FactorZone; values: number[]; active: boolean }>({ zone: 'normal', values: [], active: false });
  const [latestPage, setLatestPage] = useState(0); // aktiv sida i latest-flight-karusellen (= manned prickar)
  const [globeGrabbed, setGlobeGrabbed] = useState(false); // pausa scroll medan globen snurras (= manned)
  const [globeMenuOpen, setGlobeMenuOpen] = useState(false); // enkel-tap → kart-val-meny (= manned)
  const [globalMapOpen, setGlobalMapOpen] = useState(false);
  const globeMenuAnim = useRef(new Animated.Value(0)).current;
  const kbShift = useRef(new Animated.Value(0)).current; // temporär uppflytt när flygplatssökrutan fokuseras
  const [wx, setWx] = useState<DecodedWx | null>(null);   // METAR/TAF för närmaste station från positionen
  const [wxLoading, setWxLoading] = useState(false);
  const [wxMissed, setWxMissed] = useState(false); // senaste hämtningen gav inget väder → "No weather found"-raden
  const [wxPickerOpen, setWxPickerOpen] = useState(false);

  // Drönare flyger inte mellan flygplatser → hämta väder för NÄRMASTE station från nuvarande position.
  const loadWeatherNear = useCallback(async () => {
    setWxLoading(true);
    setWxMissed(false);
    let found: DecodedWx | null = null;
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        found = await fetchDecodedWxNear(p.coords.latitude, p.coords.longitude);
      }
    } catch { found = null; }
    setWx(found);
    setWxMissed(!found);
    setWxLoading(false);
  }, []);
  useEffect(() => {
    Animated.timing(globeMenuAnim, { toValue: globeMenuOpen ? 1 : 0, duration: globeMenuOpen ? 240 : 160, useNativeDriver: true }).start();
  }, [globeMenuOpen, globeMenuAnim]);

  useFocusEffect(useCallback(() => {
    loadAccent();
    loadFlights();
    loadStats();
    getDroneStressHours().then((h) => setStress(computeStress(h.recent14, h.yearAvg14, h.historyDays))).catch(() => {});
    getDroneStressDaily().then((daily) => {
      const from = new Date(Date.now() - 59 * 86400000).toISOString().slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);
      const series = stressSeries(daily, from, today);
      const d = dutyState(daily, today);
      setDuty(d);
      if (d) {
        const vals = dutyHistory(daily, new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10), today, today).slice(-6).map((r) => r.index);
        const avg = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 100;
        setFactor({ zone: stressZone(avg), values: vals, active: vals.length > 0 });
        return;
      }
      setFactor({ zone: stressFactorSummary(series).zone, values: series.map((p) => p.index), active: hasFlightsIn(daily, from, today) });
    }).catch(() => {});
    return () => { setWx(null); setWxMissed(false); }; // göm vädret när man lämnar dashboarden (= manned)
  }, [loadAccent, loadFlights, loadStats]));

  // Blades introduction — starta den guidade rundturen automatiskt EN gång efter onboarding
  // (flaggan sätts där). maybeStartIntroTour rensar flaggan och no-op:ar annars.
  useFocusEffect(useCallback(() => { maybeStartIntroTour('drone'); }, []));

  const tabSpace = useTabBarSpace(); // flytande glas-flikrad täcker botten
  const dashScrollRef = useRef<ScrollView>(null);
  // Blades introduction: stopp 1 visar översikten högst upp, stopp 2 rullar fram Log flight-knappen.
  useTourScrollTo('dash-stats', dashScrollRef, 100000);
  const onLogRowLayout = useTourScrollTo('dash-log', dashScrollRef, 170);
  const onScanRowLayout = useTourScrollTo('dash-scan', dashScrollRef, 170);

  const recent = flights.slice(0, 5);
  const zc = zoneColor(stress.zone);

  // Inget tom-läge: full dashboard visas även utan flygningar (nollor + placeholders), likt pilotläget.
  // Workload visar 0, latest-karusellen döljs (recent.length>0), fotokarusell/glob/log-rad renderas.


  return (
    <View style={{ flex: 1 }}>
    <Animated.View style={{ flex: 1, transform: [{ translateY: kbShift }] }}>
    <ScrollView ref={dashScrollRef} style={s.screen} contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 16, paddingBottom: tabSpace + 12 }} scrollEnabled={!globeGrabbed} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} tintColor="transparent" onRefresh={async () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); // tydlig vibration när pull triggar (= manned)
        await loadWeatherNear();
      }} />}>
      {/* ── 1. Stressindikator (workload-telemetripanel, klon av manned) ── */}
      <View style={s.telPanel}>
        <TourSpot id="dash-stats" radius={18} inset={2} />
        {/* Väder ovanför WORKLOAD (närmaste station från positionen): kortet när det är hämtat, annars raden
            "hämtar" eller "inget hittades". Innan man dragit ner står bara "Fetch WX ↓" på WORKLOAD-raden. = pilot */}
        {wx
          ? <WxCard wx={wx} loading={wxLoading} byPosition onPress={() => setWxPickerOpen(true)} />
          : wxLoading ? <WxFetchingRow accent={accent} />
          : wxMissed ? <WxNotFoundRow accent={accent} />
          : null}
        <View style={s.telGaugeHeader}>
          {/* Vänster: WORKLOAD-etikett + zon bredvid varandra (= pilot) */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={s.telGaugeLabel}>WORKLOAD</Text>
            {factor.active && <StressFactorChip zone={factor.zone} values={factor.values} onPress={() => router.push({ pathname: '/stressfactor', params: { mode: 'drone' } })} />}
            {duty && <DutyChip off={!duty.on} text={duty.on ? `ON DUTY · DAY ${duty.day}/${duty.usualDays}` : `OFF DUTY · REST DAY ${duty.restDay}`} />}
          </View>
          {/* Höger: "Fetch WX ↓" längst till höger (bara tills man dragit ner; sedan tar raden/kortet ovanför över) = pilot */}
          {!wx && !wxLoading && !wxMissed && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={s.wxFetchHint}>Fetch WX</Text><Ionicons name="arrow-down" size={13} color={Colors.textMuted} />
            </View>
          )}
        </View>
        {/* Ring + readouts */}
        <View style={s.telPctRow}>
          <StressRing stress={stress} size={110} rest={duty && !duty.on ? { day: duty.restDay, usual: duty.usualRest } : null} />
          <View style={{ flex: 1, gap: 6 }}>
            {[
              { l: 'TOTAL', v: decimalToHHMM(stats?.total_time ?? 0), c: Colors.primary },
              { l: 'YTD', v: decimalToHHMM(stats?.year_to_date ?? 0), c: Colors.primary },
              duty && !duty.on
                ? { l: 'LAST / USUAL', v: `${decimalToHHMM(duty.last.hours)} / ${decimalToHHMM(duty.usualHours)}`, c: zoneColor(stressZone(duty.last.index) as StressZone) }
                : { l: duty?.on ? 'DUTY / USUAL' : '14D / AVG', v: `${decimalToHHMM(stress.hours14)} / ${decimalToHHMM(stress.baseline14)}`, c: zc },
            ].map((m) => (
              <View key={m.l} style={s.telReadout}>
                <Text style={s.telReadoutLabel}>{m.l}</Text>
                <Text style={[s.telReadoutValue, { color: m.c }]}>{m.v}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>

      {/* ── 2. Latest flight-karusell ── */}
      {recent.length > 0 && (
        <View style={{ marginTop: 16 }}>
          {/* Höjden följer kortet som visas → konstant avstånd till sidprickarna (= pilot, AutoHeightPager). */}
          <AutoHeightPager pageWidth={width - 24} pagingEnabled snapToInterval={width - 24} decelerationRate="fast"
            onMomentumScrollEnd={(e) => setLatestPage(Math.round(e.nativeEvent.contentOffset.x / (width - 24)))}>
            {recent.map((f, idx) => (
              <DroneLatestFlightCard key={f.id} flight={f} accent={accent} showLabel={idx === 0} onPress={() => router.push(`/drone-flight/${f.id}`)}
                onAddPhoto={(fl) => router.push(`/drone-flight/add?id=${fl.id}&addPhoto=1`)} />
            ))}
          </AutoHeightPager>
          {recent.length > 1 && (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 2 }}>
              {recent.map((_, i) => <View key={i} style={{ width: latestPage === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: latestPage === i ? accent : DR.border }} />)}
            </View>
          )}
        </View>
      )}

      {droneScan.chooser}
      {/* ── 3. Log-flight-rad: scan · B-logga · fysisk bok (= manned) ── */}
      <View style={s.logRow} onLayout={(e) => { onLogRowLayout(e); onScanRowLayout(e); }}>
        {/* Variant B som pilotläget: tunn ram + svag ton i den valda accentfärgen, rundad som glaset. */}
        <TouchableOpacity style={[s.sideBtn, frame]} activeOpacity={0.85} onPress={() => { tapHaptic(); droneScan.start(); }} accessibilityRole="button" accessibilityLabel="Scan">
          <Ionicons name="scan-outline" size={22} color="#FFFFFF" />
          <TourSpot id="dash-scan" radius={GLASS_R} inset={0} />
        </TouchableOpacity>
        <TouchableOpacity style={[s.addBtn, frame]} onPress={() => { tapHaptic(); router.push('/drone-flight/add'); }} activeOpacity={0.9}>
          <Text style={[s.addBtnText, { color: '#FFFFFF' }]}>{t('log_new_flight') ?? 'Log flight'}</Text>
          <TourSpot id="dash-log" radius={GLASS_R} inset={0} />
        </TouchableOpacity>
        <TouchableOpacity style={[s.sideBtn, frame]} onPress={() => { tapHaptic(); router.push('/drone-logbook?recent=1'); }} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Your logbooks">
          <Ionicons name="book" size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
      {/* Ofullständigt utkast från Log Flight ("Save as draft") → fortsätt där man slutade (= pilot). */}
      <DraftBanner mode="drone" onOpen={() => router.push('/drone-flight/add?draft=1')} />

      {/* ── 4. Fotokarusell ── (högre zIndex än globen så att globen bleeder UPP bakom
              karusellen och touch över karusellen aldrig griper globen — = manned) */}
      <View style={{ marginTop: 16, zIndex: 2 }}>
        <DronePhotoCarousel accent={accent} />
      </View>

      {/* ── 5. Glob (heatmap + ripples, drönar-GPS) + kart-val-meny (= manned) ──
              Lägre zIndex än bildkarusellen → globen bleeder UPP bakom karusellen, inte framför. */}
      <View style={{ marginTop: 8, marginHorizontal: -12, alignItems: 'center', zIndex: 1 }}>
        <View style={{ width: '100%', alignItems: 'center' }}>
          <DroneDashboardGlobe onGrab={setGlobeGrabbed} onTap={() => setGlobeMenuOpen((v) => !v)} />
          <Animated.View
            pointerEvents={globeMenuOpen ? 'auto' : 'none'}
            style={{
              position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
              alignItems: 'center', justifyContent: 'center',
              opacity: globeMenuAnim,
              transform: [{ translateY: globeMenuAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            }}
          >
            <View style={{ width: '82%', maxWidth: 320, gap: 10 }}>
              <TouchableOpacity onPress={() => setGlobeMenuOpen(false)} activeOpacity={0.85} hitSlop={10}
                style={{ alignSelf: 'flex-start', width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,11,22,0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' }}>
                <Ionicons name="close" size={18} color="#fff" />
              </TouchableOpacity>
              <MapMenuButton accent={accent} icon="globe" title="Global map" sub="All the worlds airports & airfields"
                onPress={() => { setGlobeMenuOpen(false); setGlobalMapOpen(true); }} />
              <AirportQuickSearch accent={accent} onPick={() => setGlobeMenuOpen(false)}
                onFocusShift={(dy) => Animated.timing(kbShift, { toValue: -dy, duration: 260, useNativeDriver: true }).start()} />
            </View>
          </Animated.View>
        </View>
      </View>

      {/* Återanvända kartor (identiska med manned) */}
      <GlobalMapModal visible={globalMapOpen} onClose={() => setGlobalMapOpen(false)} />
      <AirportPickerModal visible={wxPickerOpen} onClose={() => setWxPickerOpen(false)} initialIcao={wx?.metarStation ?? wx?.tafStation ?? null} />
      {/* Mjuk "uppdatering finns"-popup (dyker upp vid app-öppning, går att trycka bort). */}
      <UpdateAvailableModal />
      <UpdateReadyDialog />
      <UpdateAppliedModal />
    </ScrollView>
    </Animated.View>
    </View>
  );
}

// Kart-val-knapp i globmenyn (= manned AirportMapWidget/GlobalMapButton-pill, DR-accent).
function MapMenuButton({ accent, icon, title, sub, onPress }: { accent: string; icon: any; title: string; sub: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85}
      style={{ width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: 'rgba(6,11,22,0.85)', borderWidth: 1, borderColor: accent + '66' }}>
      <View style={{ width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: accent + '22' }}>
        <Ionicons name={icon} size={18} color={accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: accent, fontSize: 14, fontWeight: '800' }}>{title}</Text>
        <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '500', marginTop: 1 }}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.5)" />
    </TouchableOpacity>
  );
}

// Latest flight-hero — klon av LatestFlightCard med drönar-data.
function DroneLatestFlightCard({ flight: f, accent, showLabel, onPress, onAddPhoto }: {
  flight: DroneFlight; accent: string; showLabel: boolean; onPress: () => void;
  onAddPhoto?: (flight: DroneFlight) => void; // snabbknapp för media (visas bara utan befintligt media)
}) {
  const d = new Date((f.date || '') + 'T00:00:00');
  const dateLabel = isNaN(d.getTime()) ? '' :
    `${String(d.getDate()).padStart(2, '0')} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
  const strip: [string, string][] = [
    ['Category', f.category ? categoryLabel(f.category) : '—'],
    ['Drone', f.registration || f.drone_type || '—'],
    ['Mode', droneModeLabel(f, '/')], // delad tid → "VLOS/BVLOS"
    ['Mission', f.mission_type || '—'],
    ['Night', f.is_night ? 'Yes' : 'No'],
  ];
  return (
    <View style={{ paddingHorizontal: 2, paddingBottom: 4 }}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: accent + '55' }}>
        <LinearGradient colors={[accent + '22', DR.surface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', height: '100%', position: 'absolute' }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 }}>
          {/* Senaste kortet: rubriken till vänster och datumet till höger. Övriga kort: datumet till vänster (= pilot). */}
          {showLabel
            ? <Text style={{ fontFamily: MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase', color: accent }}>Latest flight</Text>
            : <Text style={{ fontFamily: MONO, fontSize: 10, color: DR.text3 }}>{dateLabel}</Text>}
          <View style={{ flex: 1, height: 1, backgroundColor: accent + '33' }} />
          {showLabel && <Text style={{ fontFamily: MONO, fontSize: 10, color: DR.text3 }}>{dateLabel}</Text>}
          {/* Add media: rund kameraikon längst till höger (= pilotens LatestFlightCard), visas bara utan media.
              Tryckytan är 44 pt och drar in headerns kant (negativa marginaler) så att kortets höjd inte ändras. */}
          {onAddPhoto && !f.photo_uri && !f.photo_local_id && (
            <TouchableOpacity onPress={() => onAddPhoto(f)} activeOpacity={0.7}
              accessibilityRole="button" accessibilityLabel="Add media to this flight"
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -15, marginRight: -10, marginLeft: -4 }}>
              <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gold + '1F', borderWidth: 1, borderColor: Colors.gold + '80' }}>
                <Ionicons name="camera-outline" size={15} color={Colors.gold} />
              </View>
            </TouchableOpacity>
          )}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 6 }}>
          <Text style={{ fontFamily: SERIF, fontSize: 20, fontWeight: '600', color: DR.text }} numberOfLines={1}>{f.mission_type || 'Flight'}</Text>
          <View style={{ flex: 1 }} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: MONO, fontSize: 17, fontWeight: '700', color: DR.text }}>{decimalToMMSS(f.total_time || 0)}</Text>
            <Text style={{ fontFamily: MONO, fontSize: 9, color: DR.muted }}>FLIGHT TIME</Text>
          </View>
        </View>
        <Text numberOfLines={1} style={{ fontSize: 11.5, color: DR.text3, paddingHorizontal: 14, paddingBottom: 10 }}>
          {(f.registration || f.drone_type || '—')} · {f.location || '—'}
        </Text>
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: accent + '33' }}>
          {strip.map(([k, v], i) => (
            <View key={k} style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 4, borderLeftWidth: i ? 1 : 0, borderLeftColor: accent + '22', alignItems: 'center' }}>
              <Text style={{ fontFamily: MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: DR.warning }}>{k}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontFamily: MONO, fontSize: 10, fontWeight: '700', color: DR.text, marginTop: 3 }}>{v}</Text>
            </View>
          ))}
        </View>
      </TouchableOpacity>
    </View>
  );
}

// Media-kort (= manned PhotoCard): 140px, helbleed bild + botten-overlay med plats-rad, meta och
// BLADES-vattenstämpel. Video → miniatyr + play-knapp. Drönar-platser är fritext (ingen ICAO/bana).
// Default-bild på media-karusellen tills användaren lagt upp egen (delas med pilotläget).
const SAMPLE_ALBUM_URI: string = Image.resolveAssetSource(require('../../assets/sample-photos/samplealbum.jpg')).uri;

function DroneMediaCard({ uri, isVideo, location, landing, meta, cardW, onPress }: {
  uri: string; isVideo: boolean; location: string; landing?: string; meta: string; cardW: number; onPress?: () => void;
}) {
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    if (isVideo && uri) VideoThumbnails.getThumbnailAsync(uri, { time: 0 }).then((r) => setThumb(r.uri)).catch(() => {});
  }, [isVideo, uri]);
  const src = isVideo && thumb ? { uri: thumb } : { uri };
  const route = landing && landing !== location ? `${location} → ${landing}` : (location || 'Drone flight');
  return (
    <TouchableOpacity style={{ width: cardW, height: 140, borderRadius: 14, overflow: 'hidden' }} onPress={onPress} activeOpacity={0.9} disabled={!onPress}>
      <Image source={src} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      {isVideo && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.3)' }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play" size={24} color="#000" />
          </View>
        </View>
      )}
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <Ionicons name="location" size={12} color="rgba(255,255,255,0.85)" />
          <Text numberOfLines={1} style={{ flex: 1, color: '#fff', fontSize: 12, fontWeight: '800', fontFamily: 'Georgia', letterSpacing: 0.5 }}>{route}</Text>
        </View>
        <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 9, fontFamily: 'Georgia' }}>{meta}</Text>
        <Text style={{ color: DR.warning + 'aa', fontSize: 7, fontWeight: '900', letterSpacing: 2, fontFamily: 'Georgia', marginTop: 4 }}>BLADES</Text>
      </View>
    </TouchableOpacity>
  );
}

// Media-karusell — exakt samma chrome som manned FlightPhotoCarousel: sida 1 = senaste media,
// sida 2 = åtgärder (Album/Photo sync/Share), sidor 3+ = resten av de 10 senaste. Sidprickar.
function DronePhotoCarousel({ accent }: { accent: string }) {
  const router = useRouter();
  const [page, setPage] = useState(0);
  const [sampleOpen, setSampleOpen] = useState(false); // helskärm för default/sample-bilden
  const [media, setMedia] = useState<{ f: DroneFlight; uri: string; isVideo: boolean }[]>([]);
  const photoSyncOn = isPhotoSyncAvailable();
  const [canSync, setCanSync] = useState(false);
  const [resumeReview, setResumeReview] = useState(false);
  const screenW = Dimensions.get('window').width;
  const GAP = 12;
  const CARD_W = screenW - 24;
  const SNAP = CARD_W + GAP;

  useFocusEffect(useCallback(() => {
    let alive = true;
    if (photoSyncOn) {
      hasPendingSync().then((v) => alive && setCanSync(v)).catch(() => {});
      hasUnfinishedReview().then((v) => alive && setResumeReview(v)).catch(() => {});
    }
    getDroneFlights(100000).then(async (all) => {
      const withMedia = all.filter((f) => f.photo_uri || f.photo_local_id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const out: { f: DroneFlight; uri: string; isVideo: boolean }[] = [];
      for (const f of withMedia) {
        if (out.length >= 10) break;
        if (f.photo_uri) out.push({ f, uri: f.photo_uri, isVideo: f.media_type === 'video' });
        else if (f.photo_local_id) { const d = await getAssetDisplay(f.photo_local_id).catch(() => null); if (d?.uri) out.push({ f, uri: d.uri, isVideo: d.isVideo }); }
      }
      if (alive) setMedia(out);
    }).catch(() => {});
    return () => { alive = false; };
  }, [photoSyncOn]));

  const goSync = () => router.push(resumeReview ? '/photo-sync?mode=drone&resume=1' : '/photo-sync?mode=drone');
  const metaOf = (f: DroneFlight) => [f.date, f.drone_type, `${decimalToHHMM(f.total_time)}h`].filter(Boolean).join(' · ');

  const hasMedia = media.length > 0;
  const latest = media[0];
  const rest = media.slice(1, 10);
  const pageCount = hasMedia ? 2 + rest.length : 2;

  // Åtgärds-sidan (= manned CarouselActions): tre brickor, 44px cirkel-ikoner.
  const tiles: { key: string; icon: any; color: string; label: string; sub?: string; disabled: boolean; onPress: () => void }[] = [
    { key: 'album', icon: 'images-outline', color: DR.warning, label: 'Flight album', disabled: false, onPress: () => router.push('/drone-album') },
    resumeReview
      ? { key: 'sync', icon: 'play-circle-outline', color: DR.warning, label: 'Resume', sub: 'Finish matching', disabled: false, onPress: goSync }
      : { key: 'sync', icon: 'sync-outline', color: accent, label: 'Sync album', sub: photoSyncOn ? (canSync ? undefined : 'Up to date') : 'Unavailable', disabled: !photoSyncOn || !canSync, onPress: goSync },
    { key: 'share', icon: 'share-outline', color: DR.text3, label: 'Share', sub: 'Soon', disabled: true, onPress: () => {} },
  ];

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={SNAP} decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: 0 }}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / SNAP))}>
        {/* Sida 1: senaste media (eller uppmaning att synka/lägga till) */}
        <View style={{ width: CARD_W }}>
          {hasMedia ? (
            <DroneMediaCard uri={latest.uri} isVideo={latest.isVideo} location={latest.f.location} landing={latest.f.landing_location}
              meta={metaOf(latest.f)} cardW={CARD_W} onPress={() => router.push(`/drone-flight/${latest.f.id}`)} />
          ) : (
            // Default-bild tills användaren lagt upp egen media — ren bild; etiketten visas i helskärm.
            <TouchableOpacity activeOpacity={0.9} onPress={() => setSampleOpen(true)}
              style={{ width: CARD_W, height: 140, borderRadius: 14, overflow: 'hidden' }}>
              <Image source={{ uri: SAMPLE_ALBUM_URI }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
            </TouchableOpacity>
          )}
        </View>
        <View style={{ width: GAP }} />
        {/* Sida 2: åtgärder (140px, tre brickor = manned) */}
        <View style={{ width: CARD_W }}>
          {/* Samma stil som Log flight-raden (variant B): tunn ram + svag ton i accentfärgen. */}
          <View style={{ width: CARD_W, height: 140, borderRadius: 18, flexDirection: 'row', overflow: 'hidden', borderWidth: 1, borderColor: accent + '55', backgroundColor: accent + '14' }}>
            {tiles.map((tile, i) => (
              <TouchableOpacity key={tile.key} disabled={tile.disabled} activeOpacity={0.85} onPress={tile.onPress}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 4, borderLeftWidth: i ? 1 : 0, borderLeftColor: accent + '2E', opacity: tile.disabled ? 0.38 : 1 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: tile.color + '1A', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={tile.icon} size={21} color={tile.color} />
                </View>
                <Text style={{ color: DR.text, fontSize: 11.5, fontWeight: '700', textAlign: 'center' }}>{tile.label}</Text>
                {tile.sub ? <Text style={{ color: DR.muted, fontSize: 8.5, fontWeight: '700', marginTop: -4 }}>{tile.sub}</Text> : null}
              </TouchableOpacity>
            ))}
          </View>
        </View>
        {/* Sida 3+: resten av de senaste 10 */}
        {rest.map((m) => (
          <View key={m.f.id} style={{ flexDirection: 'row' }}>
            <View style={{ width: GAP }} />
            <View style={{ width: CARD_W }}>
              <DroneMediaCard uri={m.uri} isVideo={m.isVideo} location={m.f.location} landing={m.f.landing_location}
                meta={metaOf(m.f)} cardW={CARD_W} onPress={() => router.push(`/drone-flight/${m.f.id}`)} />
            </View>
          </View>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 }}>
        {Array.from({ length: pageCount }).map((_, i) => (
          <View key={i} style={{ width: page === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: page === i ? accent : DR.border }} />
        ))}
      </View>

      {/* Helskärm för sample-bilden — etiketten visas bara här, inte i preview. */}
      <Modal visible={sampleOpen} transparent animationType="fade" onRequestClose={() => setSampleOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center' }} onPress={() => setSampleOpen(false)}>
          <View style={{ width: CARD_W, aspectRatio: 4 / 3, borderRadius: 18, overflow: 'hidden' }}>
            <Image source={{ uri: SAMPLE_ALBUM_URI }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
            <Text style={{ position: 'absolute', top: 14, left: 14, right: 14, color: '#fff', fontSize: 13, fontWeight: '700', fontFamily: SERIF, textShadowColor: 'rgba(0,0,0,0.7)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 }}>
              Sample picture, view your flight album here
            </Text>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function CarouselAction({ accent, icon, label, sub, disabled, first, onPress }: {
  accent: string; icon: any; label: string; sub?: string; disabled?: boolean; first?: boolean; onPress: () => void;
}) {
  return (
    <TouchableOpacity activeOpacity={disabled ? 1 : 0.7} onPress={disabled ? undefined : onPress}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, borderLeftWidth: first ? 0 : 1, borderLeftColor: DR.separator, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: accent + '1A', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={21} color={accent} />
      </View>
      <Text style={{ color: DR.text, fontSize: 11.5, fontWeight: '700' }}>{label}</Text>
      {sub ? <Text style={{ color: DR.muted, fontSize: 8.5, fontWeight: '700' }}>{sub}</Text> : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 },
  iconCircle: { width: 72, height: 72, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  emptyTitle: { color: DR.text, fontSize: 18, fontWeight: '800' },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 22 },
  ctaText: { fontSize: 15, fontWeight: '800' },


  // Telemetripanel = EXAKT manned telPanel (index.tsx): fonter/färger/borders identiska.
  telPanel: { backgroundColor: 'transparent', borderWidth: 0, padding: 4, gap: 14, marginBottom: 14 },
  telGaugeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 20 },
  telGaugeLabel: { fontSize: 9, fontWeight: '700', color: Colors.textSecondary, letterSpacing: 1.2, fontFamily: 'Menlo' },
  // "Fetch WX"-hinten — samma stil som manned dashboard (väderkortet ligger i components/WxCard).
  wxFetchHint: { fontSize: 13, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary, fontFamily: 'ChakraPetch-SemiBold' },
  telPctRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  telReadout: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 5, paddingHorizontal: 10, backgroundColor: Colors.background + 'CC', borderRadius: 8, borderWidth: 1, borderColor: Colors.cardBorder },
  telReadoutLabel: { fontSize: 10, fontWeight: '700', color: Colors.textMuted, letterSpacing: 1, fontFamily: 'Menlo' },
  telReadoutValue: { fontSize: 16, fontWeight: '800', fontFamily: FONT_LED7 },
  telAdvice: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 8, borderRadius: 8, borderLeftWidth: 3 },
  telAdviceText: { flex: 1, fontSize: 11, color: Colors.textPrimary, lineHeight: 16 },

  logRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 16 },
  // Variant B (= pilot): ram + ton i accentfärgen sätts i komponenten (frame), rundad som glaset.
  sideBtn: { width: 56, alignItems: 'center', justifyContent: 'center', borderRadius: GLASS_R, borderWidth: 1 },
  addBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16, borderRadius: GLASS_R, borderWidth: 1 },
  addBtnText: { fontSize: 16, fontWeight: '800' },
});
