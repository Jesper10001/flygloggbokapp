import { takePendingOpenFile, openFileRoute } from '../../services/openFile';
import { useAcarsScanStart } from '../../components/AcarsScanChooser';
import { useEffect, useState, useMemo, useRef, useCallback, Fragment } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, Image, Modal, Pressable, Dimensions, useWindowDimensions,
  StyleSheet, RefreshControl, Animated, Easing,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useFlightStore } from '../../store/flightStore';
import { useAppModeStore } from '../../store/appModeStore';
import { maybeStartIntroTour } from '../../store/tourStore';
import { Colors } from '../../constants/colors';
import { AirportMapWidget } from '../../components/AirportMapWidget';
import { PlacesToPinNotice } from '../../components/PlacesToPinNotice';
import { GlobalMapButton } from '../../components/GlobalMapButton';
import { GlobalMapModal } from '../../components/GlobalMapModal';
import { DashboardGlobe } from '../../components/DashboardGlobe';
import { UpdateAvailableModal } from '../../components/UpdateAvailableModal';
import { UpdateReadyDialog } from '../../components/UpdateReadyDialog';
import { UpdateAppliedModal } from '../../components/UpdateAppliedModal';
import { useTourStore } from '../../store/tourStore';
import { TourSpot, useTourScrollTo } from '../../components/TourSpot';
import { DEMO_FLIGHTS, DEMO_STATS } from '../../constants/tourDemoData';
import { AirportQuickSearch } from '../../components/AirportQuickSearch';
import { useTimeFormat, decimalToHHMM } from '../../hooks/useTimeFormat';
import { FONT_LED7 } from '../../components/logflight/tokens';
import { FlightShareCard } from '../../components/FlightShareCard';
import { BestWeekMapModal } from '../../components/BestWeekMapModal';
import { BWCardCompact } from '../../components/milestones/BWCardCompact';
import { LXCardCompact } from '../../components/milestones/LXCardCompact';
import { FlightCardRow } from '../../components/logbook-page/FlightCardRow';
import { LatestFlightCard } from '../../components/logbook-page/LatestFlightCard';
import { GlassDialog, DialogIcon } from '../../components/GlassDialog';
import { canShareFlight } from '../../services/flightShare';
import { payloadForFlight, shareFlightLink, shareFlightFile, getShareIdentity, shareNeedsChoice, type ShareIdentity } from '../../services/flightShareActions';
import type { ShareAs } from '../../services/flightShare';
import { useBestWeekDetails, useLongestXcLegs } from '../../hooks/useMilestoneDetails';
import { PremiumModal } from '../../components/PremiumModal';
import { monthShort } from '../../utils/dateLabels';
import { getStressHours, getStressDaily, getSetting, updateFlightNight } from '../../db/flights';
import { hasPendingSync, hasUnfinishedReview, latestAlbumCovers, onAlbumChanged } from '../../services/photoSync';
import { useVersionStore } from '../../store/versionStore';
import { usePendingPlaceStore } from '../../store/pendingPlaceStore';
import { useNightUpdateStore } from '../../store/nightUpdateStore';
import { getDashboardSpreadPrompt, setAckedSpread, type SpreadPrompt } from '../../db/digitalBooks';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { setScanImage, SCAN_OPEN } from '../../store/scanStore';
import { ScanSpeedDial } from '../../components/ScanSpeedDial';
// Dashboardens knapprad i klart glas: rundad som flikraden (knapparna är ca 54 pt höga).
const GLASS_R = 27;
// Samma lätta vibration som skanningsknappen när dess val öppnas.
const tapHaptic = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
import { useLogbookScanStart } from '../../components/LogbookScanChooser';
import { askAiConsent } from '../../services/aiConsent';
import { batchPlaceNames, getAirportCoordinates, isOffAirportCode, getAirportByIcao } from '../../db/icao';
import { fetchDecodedWx, fetchDecodedWxNear, type DecodedWx } from '../../services/weather';
import { WxCard, WxFetchingRow, WxNotFoundRow } from '../../components/WxCard';
import * as Location from 'expo-location';
import { AirportPickerModal } from '../../components/AirportPickerModal';
import { formatDate, isValidTime } from '../../utils/format';
import { computeSunWindow } from '../../utils/flightTime';

let runwayData: Record<string, number[]> = {};
try { runwayData = require('../../assets/runways.json'); } catch {}

// Hälsningsfrasen ("Good afternoon …") är tillfälligt dold och ersatt av vädret överst.
// Koden för hälsningen finns kvar (greeting/greetingStyle) — sätt denna till true för att återaktivera.
const SHOW_GREETING = false;

// Färgkod för hur aktuell METAR/TAF är: grön=ny, orange=på väg ut, röd=utgången.
// Samma nyanser som stressindikatorns zoner (zoneColor) så dashboarden matchar.
import { useTranslation } from '../../hooks/useTranslation';
import { useThemeStore } from '../../store/themeStore';
import type { Flight } from '../../types/flight';
import { LoadRing, StressFactorChip, loadZoneColor, LOAD_MAX } from '../../components/WorkloadGauge';
import { StressInfoButton } from '../../components/StressInfo';
import { DraftBanner } from '../../components/DraftBanner';
import * as Haptics from 'expo-haptics';
import { useTabBarSpace } from '../../components/GlassTabBar';
import { workloadIndex, stressSeries, stressFactorSummary, hasFlightsIn, type StressZone as FactorZone } from '../../utils/workload';
import { AutoHeightPager } from '../../components/AutoHeightPager';

// ── Stress helpers ──────────────────────────────────────────────────────────

type StressZone = 'low' | 'light' | 'normal' | 'elevated' | 'high' | 'critical';
type StressData = { index: number; zone: StressZone; hours14: number; baseline14: number; advice: string };

// Index via utils/workload: utan eget snitt (första veckorna) 100 % i stället för max, sedan gradvis verkligt.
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

// Zonfärger delas med drönardashboarden (components/WorkloadGauge).
function zoneColor(zone: StressZone): string {
  return loadZoneColor(zone);
}
// ── StressRing ──────────────────────────────────────────────────────────────

function StressRing({ stress, size = 120, ready = false }: { stress: StressData; size?: number; ready?: boolean }) {
  const targetPct = Math.min(stress.index, LOAD_MAX) / LOAD_MAX;
  const color = zoneColor(stress.zone);

  // Animera ÖKNINGEN (prev → nytt index) efter en loggad flight; visa slutvärde direkt vid
  // första laddningen/reload (ingen uppräkning från 0).
  const animVal = useRef(new Animated.Value(1)).current;
  const [displayPct, setDisplayPct] = useState(targetPct);
  const [displayIndex, setDisplayIndex] = useState(stress.index);
  const prev = useRef({ pct: 0, index: 0 });
  const inited = useRef(false);

  useEffect(() => {
    if (!ready) return;
    if (!inited.current) {
      inited.current = true;
      prev.current = { pct: targetPct, index: stress.index };
      setDisplayPct(targetPct); setDisplayIndex(stress.index);
      return;
    }
    if (prev.current.index === stress.index) return;
    const fp = prev.current.pct, fi = prev.current.index;
    animVal.setValue(0);
    const listener = animVal.addListener(({ value }) => {
      setDisplayPct(fp + (targetPct - fp) * value);
      setDisplayIndex(Math.round(fi + (stress.index - fi) * value));
    });
    Animated.timing(animVal, { toValue: 1, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: false })
      .start(({ finished }) => { if (finished) prev.current = { pct: targetPct, index: stress.index }; });
    return () => animVal.removeListener(listener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stress.index, ready]);

  return (
    <LoadRing value={displayIndex} pct={displayPct} color={color} zone={stress.zone} size={size}>
      {/* Info nere till vänster om cirkeln → förklarar hur Flight load räknas. */}
      <StressInfoButton style={{ position: 'absolute', left: 0, bottom: 0 }} />
    </LoadRing>
  );
}

// ── FlightRow (compact, for Latest Ops) ─────────────────────────────────────

const MONTH_ABBR = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// Slå ihop sol-fönstrets segment till binär dag/natt (skymning räknas som dag).
type DNSeg = { startFrac: number; endFrac: number; night: boolean };
function toDayNight(segs: { startFrac: number; endFrac: number; kind: 'day' | 'twilight' | 'night' }[]): DNSeg[] {
  const out: DNSeg[] = [];
  for (const s of segs) {
    const night = s.kind === 'night';
    const last = out[out.length - 1];
    if (last && last.night === night) last.endFrac = s.endFrac;
    else out.push({ startFrac: s.startFrac, endFrac: s.endFrac, night });
  }
  return out;
}

function LatestFlightRow({ flight, onPress, isLast, placeNames, onPhotoPress }: { flight: Flight; onPress: () => void; isLast?: boolean; placeNames?: Record<string, string>; onPhotoPress?: (f: Flight) => void }) {
  const ls = makeDashStyles();
  const { formatTime } = useTimeFormat();
  const f = flight;
  const day = f.date?.split('-')[2] ?? '??';
  const mIdx = parseInt(f.date?.split('-')[1] ?? '0') - 1;
  const depName = placeNames?.[f.dep_place?.toUpperCase()] ?? f.dep_place;
  const arrName = placeNames?.[f.arr_place?.toUpperCase()] ?? f.arr_place;

  // Dag/natt-färgning av rutt-strecket (cyan = dag, guld = natt) längs storcirkeln.
  const [sunSegs, setSunSegs] = useState<DNSeg[] | null>(null);
  useEffect(() => {
    let alive = true;
    const dep = f.dep_place?.toUpperCase();
    const arr = f.arr_place?.toUpperCase();
    if (!dep || !arr || !f.date || !f.dep_utc || !f.arr_utc || !isValidTime(f.dep_utc) || !isValidTime(f.arr_utc)) {
      setSunSegs(null); return;
    }
    getAirportCoordinates([dep, arr]).then((rows) => {
      if (!alive) return;
      const a = rows.find(r => r.icao === dep);
      const b = rows.find(r => r.icao === arr);
      if (!a || !b) { setSunSegs(null); return; }
      const win = computeSunWindow([{ depLat: a.lat, depLon: a.lon, arrLat: b.lat, arrLon: b.lon, depUtc: f.dep_utc, arrUtc: f.arr_utc }], f.date);
      setSunSegs(win ? toDayNight(win.segments) : null);
    }).catch(() => {});
    return () => { alive = false; };
  }, [f.id, f.dep_place, f.arr_place, f.dep_utc, f.arr_utc, f.date]);

  return (
    <TouchableOpacity
      style={[ls.latestRow, !isLast && { borderBottomWidth: 0.5, borderBottomColor: Colors.separator }]}
      onPress={onPress} activeOpacity={0.7}
    >
      <View style={ls.latestDate}>
        <Text style={ls.latestDay}>{day}</Text>
        <Text style={ls.latestMonth}>{MONTH_ABBR[mIdx] ?? ''}</Text>
      </View>
      <View style={{ flex: 1, marginLeft: 10, gap: 4 }}>
        {/* Route bar */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: 11, fontWeight: '800', color: Colors.textPrimary }} numberOfLines={1}>{depName}</Text>
          <View style={{ width: 60, height: 4, borderRadius: 2, flexDirection: 'row', overflow: 'hidden', backgroundColor: Colors.separator }}>
            {(() => {
              // Nattandel = LOGGAD nattid / total (loggbokens sanning) — INTE en färsk sol-omräkning,
              // som kan visa fel (t.ex. 100% natt) om flygningens dep/arr-tider inte är exakt UTC.
              // Position (natt i början/slutet) tas från sol-profilen när den finns.
              const nf = f.total_time > 0 ? Math.max(0, Math.min(1, (f.night ?? 0) / f.total_time)) : 0;
              if (nf <= 0) return <View style={{ width: '100%', height: 4, backgroundColor: Colors.primary }} />;
              if (nf >= 1) return <View style={{ width: '100%', height: 4, backgroundColor: Colors.gold }} />;
              const nightAtStart = sunSegs && sunSegs.length > 0 ? sunSegs[0].night : true;
              const nightSeg = <View style={{ width: `${nf * 100}%`, height: 4, backgroundColor: Colors.gold }} />;
              const daySeg = <View style={{ width: `${(1 - nf) * 100}%`, height: 4, backgroundColor: Colors.primary }} />;
              return nightAtStart ? <>{nightSeg}{daySeg}</> : <>{daySeg}{nightSeg}</>;
            })()}
          </View>
          <Text style={{ fontSize: 11, fontWeight: '800', color: Colors.textPrimary }} numberOfLines={1}>{arrName}</Text>
        </View>
        {/* Meta */}
        <Text style={ls.latestMeta}>{f.registration}</Text>
      </View>
      <Text style={ls.latestTime}>{formatTime(f.total_time)}</Text>
      {f.photo_uri ? (
        <TouchableOpacity
          style={{ width: 24, height: 24, borderRadius: 5, overflow: 'hidden', marginLeft: 6 }}
          onPress={() => onPhotoPress?.(f)}
          activeOpacity={0.8}
        >
          <Image source={{ uri: f.photo_uri }} style={{ width: 24, height: 24 }} resizeMode="cover" />
        </TouchableOpacity>
      ) : null}
    </TouchableOpacity>
  );
}


// ── Main screen ─────────────────────────────────────────────────────────────

function MiniRunways({ icao, size = 20 }: { icao: string; size?: number }) {
  const headings = runwayData[icao];
  if (!headings || headings.length === 0) return null;
  const groups: { heading: number; offset: number }[] = [];
  const used = new Set<number>();
  for (let i = 0; i < headings.length; i++) {
    if (used.has(i)) continue;
    const parallel: number[] = [i];
    for (let j = i + 1; j < headings.length; j++) {
      if (used.has(j)) continue;
      const diff = Math.abs(headings[i] - headings[j]);
      if (Math.min(diff, 360 - diff) < 30) { parallel.push(j); used.add(j); }
    }
    used.add(i);
    const avg = headings[parallel[0]];
    for (let k = 0; k < parallel.length; k++) {
      groups.push({ heading: avg, offset: (k - (parallel.length - 1) / 2) * 3 });
    }
  }
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {groups.map((g, i) => {
        const rad = (g.heading - 90) * Math.PI / 180;
        return (
          <View key={i} style={{
            position: 'absolute', width: 1.5, height: size * 0.76,
            backgroundColor: '#D4A84B', borderRadius: 1,
            transform: [{ translateX: -Math.sin(rad) * g.offset }, { translateY: Math.cos(rad) * g.offset }, { rotate: `${g.heading}deg` }],
          }} />
        );
      })}
    </View>
  );
}

const SAMPLE_CARDS = [
  { id: 's1', image: require('../../assets/sample-photos/samplealbum.jpg'), dep: 'EDDM', arr: 'EDDS', date: '2026.03.14', ac: 'AS350', time: '1:24' },
  { id: 's3', image: require('../../assets/sample-photos/sample3.jpg'), dep: 'LOWI', arr: 'LSZH', date: '2026.01.22', ac: 'EC135', time: '0:48' },
];

function PhotoCard({ imageSource, dep, arr, meta, cardW, onPress, mediaType = 'image' }: {
  imageSource: any; dep: string; arr: string; meta: string; cardW: number; onPress?: () => void; mediaType?: 'image' | 'video';
}) {
  const [thumbnailUri, setThumbnailUri] = useState<string | null>(null);

  useEffect(() => {
    if (mediaType === 'video' && imageSource?.uri) {
      (async () => {
        try {
          const { uri } = await VideoThumbnails.getThumbnailAsync(imageSource.uri, { time: 0 });
          setThumbnailUri(uri);
        } catch (err) {
          console.warn('Failed to generate thumbnail:', err);
        }
      })();
    }
  }, [mediaType, imageSource?.uri]);

  const displaySource = mediaType === 'video' && thumbnailUri ? { uri: thumbnailUri } : imageSource;

  return (
    <TouchableOpacity style={{ width: cardW, height: 140, borderRadius: 14, overflow: 'hidden' }} onPress={onPress} activeOpacity={0.9} disabled={!onPress}>
      <Image source={displaySource} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      {mediaType === 'video' && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.3)' }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play" size={24} color="#000" />
          </View>
        </View>
      )}
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <View style={{ alignItems: 'center' }}>
            <MiniRunways icao={dep} size={18} />
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800', fontFamily: 'Georgia', letterSpacing: 0.5 }}>{dep}</Text>
          </View>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 3 }}>
            <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.5)' }} />
            <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.3)' }} />
            <Ionicons name="airplane" size={10} color="rgba(255,255,255,0.7)" />
            <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.3)' }} />
            <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.5)' }} />
          </View>
          <View style={{ alignItems: 'center' }}>
            <MiniRunways icao={arr} size={18} />
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800', fontFamily: 'Georgia', letterSpacing: 0.5 }}>{arr}</Text>
          </View>
        </View>
        <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 9, fontFamily: 'Georgia' }}>{meta}</Text>
        <Text style={{ color: Colors.gold + 'aa', fontSize: 7, fontWeight: '900', letterSpacing: 2, fontFamily: 'Georgia', marginTop: 4 }}>BLADES</Text>
      </View>
    </TouchableOpacity>
  );
}

// Actions-sida (sida 2 i karusellen): tre snabbknappar. Sync gråas ut när inget finns att synka.
function CarouselActions({ cardW, canSync, resumeReview, hasPhoto, onAlbum, onSync, onResume, onShare }: {
  cardW: number; canSync: boolean; resumeReview: boolean; hasPhoto: boolean;
  onAlbum: () => void; onSync: () => void; onResume: () => void; onShare: () => void;
}) {
  // Pausad granskning med kvar-jobb → knappen blir "Resume" (fortsätt där man slutade, ingen ny synk).
  const syncTile = resumeReview
    ? { key: 'sync', icon: 'play-circle-outline' as any, color: Colors.gold, label: 'Resume', sub: 'Finish matching', disabled: false, onPress: onResume }
    : { key: 'sync', icon: 'sync-outline' as any, color: Colors.primary, label: 'Sync album', sub: canSync ? undefined : 'Up to date', disabled: !canSync, onPress: onSync };
  const tiles: { key: string; icon: any; color: string; label: string; sub?: string; disabled: boolean; onPress: () => void }[] = [
    { key: 'album', icon: 'images-outline', color: Colors.gold, label: 'Flight album', disabled: false, onPress: onAlbum },
    syncTile,
    { key: 'share', icon: 'share-outline', color: Colors.info, label: 'Share', sub: hasPhoto ? undefined : 'No photos', disabled: !hasPhoto, onPress: onShare },
  ];
  return (
    // Samma stil som Log flight-raden ovanför (variant B): tunn ram + svag ton i accentfärgen, skiljelinjer i samma ton.
    <View style={{ width: cardW, height: 140, borderRadius: 18, flexDirection: 'row', overflow: 'hidden', borderWidth: 1, borderColor: Colors.primary + '55', backgroundColor: Colors.primary + '14' }}>
      {tiles.map((tile, i) => (
        <TouchableOpacity
          key={tile.key}
          disabled={tile.disabled}
          activeOpacity={0.85}
          onPress={tile.onPress}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 4, borderLeftWidth: i ? 1 : 0, borderLeftColor: Colors.primary + '2E', opacity: tile.disabled ? 0.38 : 1 }}
        >
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: tile.color + '1A', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={tile.icon} size={21} color={tile.color} />
          </View>
          <Text style={{ color: Colors.textPrimary, fontSize: 11.5, fontWeight: '700', textAlign: 'center' }}>{tile.label}</Text>
          {tile.sub ? <Text style={{ color: Colors.textMuted, fontSize: 8.5, fontWeight: '700', marginTop: -4 }}>{tile.sub}</Text> : null}
        </TouchableOpacity>
      ))}
    </View>
  );
}

function FlightPhotoCarousel({ placeNames, onPress }: { placeNames: Record<string, string>; onPress: (f: Flight) => void }) {
  const router = useRouter();
  const { formatTime } = useTimeFormat();
  const { flightCount } = useFlightStore();
  const [media, setMedia] = useState<{ flight: Flight; uri: string; isVideo: boolean }[]>([]);
  const [canSync, setCanSync] = useState(false);
  const [resumeReview, setResumeReview] = useState(false);
  const [page, setPage] = useState(0);
  // useWindowDimensions (inte Dimensions.get): bredden följer med om skärmen vridits medan dashboarden låg under
  // en liggande skärm (skanningskameran, boken), annars blev korten kvar i liggande bredd.
  const screenW = useWindowDimensions().width;
  const GAP = 12;
  // Full innehållsbredd (= "Visited airports" + "Global map" tillsammans): skärmbredd minus
  // dashboardens content-padding (12px per sida). SIDE_PAD = 0 → sidorna ligger kant-i-kant
  // med korten nedanför (parenten ger redan 12px), ingen peek.
  const CARD_W = screenW - 24;
  const SNAP = CARD_W + GAP;
  const SIDE_PAD = 0;

  const reload = useCallback(() => {
    // Omslaget för de senaste 10 flygningarna med bilder i flygalbumet, nyast först (samma omslag som albumet visar;
    // services/photoSync latestAlbumCovers). Förut lästes bara flygningens egen bild, en i taget med nedladdning.
    latestAlbumCovers(10).then(setMedia).catch(() => {});
    hasPendingSync().then(setCanSync).catch(() => setCanSync(false));
    hasUnfinishedReview().then(setResumeReview).catch(() => setResumeReview(false));
  }, []);
  useEffect(() => { reload(); }, [flightCount, reload]);
  useEffect(() => onAlbumChanged(reload), [reload]); // synk, borttaget eller nytt omslag → läs om direkt
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const hasFlight = media.length > 0;
  const latest = media[0];
  const rest = media.slice(1, 10); // 2:a–10:e senaste (kort efter action-sidan)
  const pageCount = hasFlight ? 2 + rest.length : 2;
  const [samplePreview, setSamplePreview] = useState<typeof SAMPLE_CARDS[0] | null>(null);

  return (
    <View>
      {/* Sida 1: senaste bilden · Sida 2 (svep vänster): album/sync/share */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={SNAP}
        decelerationRate="fast"
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: SIDE_PAD }}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / SNAP))}
      >
        {/* Sida 1: senaste media (eller exempel om inget finns) */}
        <View style={{ width: CARD_W }}>
          {hasFlight ? (
            <PhotoCard
              imageSource={{ uri: latest.uri }}
              dep={placeNames[latest.flight.dep_place?.toUpperCase()] ?? latest.flight.dep_place}
              arr={placeNames[latest.flight.arr_place?.toUpperCase()] ?? latest.flight.arr_place}
              meta={`${formatDate(latest.flight.date)} · ${latest.flight.aircraft_type} · ${formatTime(latest.flight.total_time)}h`}
              cardW={CARD_W}
              onPress={() => onPress({ ...latest.flight, photo_uri: latest.uri })}
              mediaType={latest.isVideo ? 'video' : 'image'}
            />
          ) : (
            <PhotoCard
              imageSource={SAMPLE_CARDS[0].image}
              dep={SAMPLE_CARDS[0].dep} arr={SAMPLE_CARDS[0].arr}
              meta={`${SAMPLE_CARDS[0].date} · ${SAMPLE_CARDS[0].ac} · ${SAMPLE_CARDS[0].time}`}
              cardW={CARD_W}
              onPress={() => setSamplePreview(SAMPLE_CARDS[0])}
            />
          )}
        </View>
        <View style={{ width: GAP }} />
        {/* Sida 2: tre snabbknappar */}
        <View style={{ width: CARD_W }}>
          <CarouselActions
            cardW={CARD_W}
            canSync={canSync}
            resumeReview={resumeReview}
            hasPhoto={hasFlight}
            onAlbum={() => router.push('/settings/album' as any)}
            onSync={() => router.push('/photo-sync' as any)}
            onResume={() => router.push('/photo-sync?resume=1' as any)}
            onShare={() => router.push('/settings/album?share=1' as any)}
          />
        </View>
        {/* Sida 3+: resten av de senaste 10 (nyast → äldst) */}
        {rest.map((m) => (
          <Fragment key={m.flight.id}>
            <View style={{ width: GAP }} />
            <View style={{ width: CARD_W }}>
              <PhotoCard
                imageSource={{ uri: m.uri }}
                dep={placeNames[m.flight.dep_place?.toUpperCase()] ?? m.flight.dep_place}
                arr={placeNames[m.flight.arr_place?.toUpperCase()] ?? m.flight.arr_place}
                meta={`${formatDate(m.flight.date)} · ${m.flight.aircraft_type} · ${formatTime(m.flight.total_time)}h`}
                cardW={CARD_W}
                onPress={() => onPress({ ...m.flight, photo_uri: m.uri })}
                mediaType={m.isVideo ? 'video' : 'image'}
              />
            </View>
          </Fragment>
        ))}
      </ScrollView>

      {/* Sidindikator (dynamiskt antal) */}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 }}>
        {Array.from({ length: pageCount }).map((_, i) => (
          <View key={i} style={{ width: page === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: page === i ? Colors.primary : Colors.border }} />
        ))}
      </View>

      <Modal visible={!!samplePreview} transparent animationType="fade" onRequestClose={() => setSamplePreview(null)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' }} onPress={() => setSamplePreview(null)}>
          {samplePreview && (
            <View style={{ width: screenW * 0.92, aspectRatio: 3 / 4, borderRadius: 18, overflow: 'hidden' }}>
              <Image source={samplePreview.image} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 18 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <View style={{ alignItems: 'center' }}>
                    <MiniRunways icao={samplePreview.dep} size={24} />
                    <Text style={{ color: '#fff', fontSize: 14, fontWeight: '800', fontFamily: 'Georgia', letterSpacing: 0.5 }}>{samplePreview.dep}</Text>
                  </View>
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: 'rgba(255,255,255,0.5)' }} />
                    <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.3)' }} />
                    <Ionicons name="airplane" size={12} color="rgba(255,255,255,0.7)" />
                    <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.3)' }} />
                    <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: 'rgba(255,255,255,0.5)' }} />
                  </View>
                  <View style={{ alignItems: 'center' }}>
                    <MiniRunways icao={samplePreview.arr} size={24} />
                    <Text style={{ color: '#fff', fontSize: 14, fontWeight: '800', fontFamily: 'Georgia', letterSpacing: 0.5 }}>{samplePreview.arr}</Text>
                  </View>
                </View>
                <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, fontFamily: 'Georgia' }}>
                  {samplePreview.date} · {samplePreview.ac} · {samplePreview.time}
                </Text>
                <Text style={{ color: Colors.gold + 'aa', fontSize: 8, fontWeight: '900', letterSpacing: 2, fontFamily: 'Georgia', marginTop: 6 }}>BLADES</Text>
              </View>
            </View>
          )}
        </Pressable>
      </Modal>
    </View>
  );
}

function LogFlightButton({ onPress, label, style }: { onPress: () => void; label: string; style?: any }) {
  const s = makeDashStyles();
  return (
    <TouchableOpacity style={[s.addBtn, style]} onPress={onPress} activeOpacity={0.9}>
      {/* Variant B (Claude design "Log flight-knappar"): tunn ram + svag ton i accentfärgen, rundad som glaset. */}
      <Text style={s.addBtnText}>{label}</Text>
      <TourSpot id="dash-log" radius={GLASS_R} inset={0} />
    </TouchableOpacity>
  );
}

// Milestone card footer formatters
function hoursToHM(dec: number): string {
  const h = Math.floor(dec);
  const m = Math.round((dec - h) * 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}
function lxDateShort(iso: string | undefined, language: string): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '—';
  return `${String(d).padStart(2, '0')} ${monthShort(language, m - 1)} ${y}`;
}

// Latest flight-karusell: svep vänster för att bläddra genom de senaste 5 flygningarna
// (samma svep-känsla som fotokarusellen). Sida 1 = senaste (rubrik "Latest flight");
// följande kort saknar rubrik → strecket löper hela vägen till vänster i stället.
function LatestFlightCarousel({ flights, accent, placeNames, onPress, onAddPhoto, onShare, onShareFile }: {
  flights: Flight[]; accent: string; placeNames: Record<string, string>;
  onPress: (flight: Flight) => void; onAddPhoto?: (flight: Flight) => void;
  onShare?: (flight: Flight) => void; onShareFile?: (flight: Flight) => void;
}) {
  const W = useWindowDimensions().width;   // följer skärmen, se FlightPhotoCarousel
  const [page, setPage] = useState(0);
  const recent = flights.slice(0, 5); // de senaste 5 flygningarna

  return (
    <View style={{ marginHorizontal: -12, marginTop: -6 }}>
      {/* Höjden följer kortet som visas → konstant avstånd till sidprickarna (components/AutoHeightPager). */}
      <AutoHeightPager
        pageWidth={W}
        snapToInterval={W}
        decelerationRate="fast"
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
      >
        {recent.map((f, i) => (
          <LatestFlightCard
            key={f.id}
            flight={f}
            accent={accent}
            placeNames={placeNames}
            onPress={() => onPress(f)}
            onAddPhoto={onAddPhoto}
            // Simulatorpass och summarader delas inte → ingen delaknapp på de korten.
            onShare={onShare && canShareFlight(f) ? onShare : undefined}
            onShareFile={onShareFile}
            showLabel={i === 0}
          />
        ))}
      </AutoHeightPager>
      {recent.length > 1 && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 2 }}>
          {recent.map((_, i) => (
            <View key={i} style={{ width: page === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: page === i ? accent : Colors.border }} />
          ))}
        </View>
      )}
    </View>
  );
}

export default function DashboardScreen() {
  const s = makeDashStyles();
  const router = useRouter();
  const pendingCodes = usePendingPlaceStore((st) => st.codes); // okända dep/arr-koder → "add place"-notiser
  const removePendingCode = usePendingPlaceStore((st) => st.remove);
  const nightUpdates = useNightUpdateStore((st) => st.items); // föreslagna natt-uppdateringar efter placerad plats
  const removeNightUpdate = useNightUpdateStore((st) => st.remove);
  const mode = useAppModeStore((st) => st.mode);
  const _theme = useThemeStore((st) => st.theme); // subscribe to force re-render on theme change
  const { stats: realStats, flights: realFlights, flightCount, isLoading, loadStats, loadFlights, tier, isPremium } = useFlightStore();
  // Blades introduction: visa DEMO-flygningar + demo-stats när rundturen kör och loggboken annars är tom.
  const tourDemo = useTourStore((st2) => st2.demo);
  const flights = tourDemo ? DEMO_FLIGHTS : realFlights;
  const stats = tourDemo ? DEMO_STATS : realStats;
  const { t, language } = useTranslation();
  const [milestonePremium, setMilestonePremium] = useState<string | null>(null);
  const { formatTime } = useTimeFormat();
  const [stress, setStress] = useState<StressData>({ index: 0, zone: 'low', hours14: 0, baseline14: 0, advice: '' });
  const [stressReady, setStressReady] = useState(false);  // sant efter första stress-beräkningen
  // Stressfactor-knappen: snittet av Flight load de senaste 60 dagarna (färgen) + kurvan i knappen.
  const [factor, setFactor] = useState<{ zone: FactorZone; values: number[]; active: boolean }>({ zone: 'normal', values: [], active: false });
  const loadFactor = useCallback(() => {
    getStressDaily().then((daily) => {
      const today = new Date().toISOString().slice(0, 10);
      const from = new Date(Date.now() - 59 * 86400000).toISOString().slice(0, 10);
      const series = stressSeries(daily, from, today);
      setFactor({ zone: stressFactorSummary(series).zone, values: series.map((p) => p.index), active: hasFlightsIn(daily, from, today) });
    }).catch(() => {});
  }, []);
  const [globeGrabbed, setGlobeGrabbed] = useState(false); // pausar sid-scroll medan globen snurras
  const [globeMenuOpen, setGlobeMenuOpen] = useState(false); // enkel-tryck på globen → val-meny
  const globeMenuAnim = useRef(new Animated.Value(0)).current; // 0=dold, 1=synlig → mjuk fade/slide av alla tre knappar samtidigt
  // Globe-menyn: fade + liten slide in/ut (alla tre knappar samtidigt) vid enkel-tryck på globen.
  useEffect(() => {
    Animated.timing(globeMenuAnim, {
      toValue: globeMenuOpen ? 1 : 0,
      duration: globeMenuOpen ? 240 : 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [globeMenuOpen, globeMenuAnim]);
  const kbShift = useRef(new Animated.Value(0)).current; // temporär uppflytt när flygplatssökrutan fokuseras
  const [profileName, setProfileName] = useState('');
  // Dela en flygning med sin second pilot (delaknappen på flygkortet): tryck = länk i delningsrutan (AirDrop),
  // långt tryck = fil. Mottagaren ser vem flygningen kommer från, så utan namn eller callsign i profilen ber vi om
  // det först. Finns både namn och callsign väljer avsändaren hur mottagaren ser dem (2026-11-27, senaste valet förvalt).
  const [shareNeedsName, setShareNeedsName] = useState(false);
  const [sharePending, setSharePending] = useState<{ fl: Flight; how: 'link' | 'file'; id: ShareIdentity } | null>(null);
  const [shareAs, setShareAs] = useState<ShareAs>('name');
  const doShare = async (fl: Flight, how: 'link' | 'file', id: ShareIdentity, as: ShareAs) => {
    const payload = await payloadForFlight(fl as any, id, as).catch(() => null);
    if (!payload) return;
    try { await (how === 'file' ? shareFlightFile(payload) : shareFlightLink(payload)); } catch { /* delningen avbröts */ }
  };
  const shareFlight = async (fl: Flight, how: 'link' | 'file') => {
    const id = await getShareIdentity().catch(() => null);
    if (!id) { setShareNeedsName(true); return; }
    if (shareNeedsChoice(id)) { setShareAs(id.preferred); setSharePending({ fl, how, id }); return; }
    doShare(fl, how, id, id.name ? 'name' : 'callsign');
  };
  const confirmShare = () => {
    const p = sharePending;
    if (!p) return;
    setSharePending(null);
    // Rutan tonar ut innan delningsrutan öppnas (annars kan den ena låsa den andra).
    setTimeout(() => doShare(p.fl, p.how, p.id, shareAs), 320);
  };
  const [placeNames, setPlaceNames] = useState<Record<string, string>>({});
  const [wx, setWx] = useState<DecodedWx | null>(null); // tolkad METAR+TAF (väderkortet överst)
  const [wxLoading, setWxLoading] = useState(false);
  const [wxMissed, setWxMissed] = useState(false); // senaste hämtningen gav inget väder → "No weather found"-raden
  const [wxPickerOpen, setWxPickerOpen] = useState(false); // väder-uppslagsvyn (ändrar EJ väderkortet)
  const [photoPreview, setPhotoPreview] = useState<Flight | null>(null);
  const [showLatestOps, setShowLatestOps] = useState(false);
  const [weekMapVisible, setWeekMapVisible] = useState(false);
  const { updateAvailable, news, check: checkVersion } = useVersionStore();
  const [spreadPrompt, setSpreadPrompt] = useState<SpreadPrompt | null>(null);
  const loadPrompt = useCallback(() => {
    getDashboardSpreadPrompt().then(setSpreadPrompt).catch(() => setSpreadPrompt(null));
  }, []);

  useEffect(() => {
    loadStats();
    loadFlights();
    getStressHours().then(({ recent14, yearAvg14, historyDays }) => { setStress(computeStress(recent14, yearAvg14, historyDays)); setStressReady(true); });
    loadFactor();
    getSetting('profile_first_name').then(v => setProfileName(v ?? ''));
    checkVersion();
    loadPrompt();
  }, []);

  useFocusEffect(useCallback(() => {
    loadStats();
    loadFlights();
    getStressHours().then(({ recent14, yearAvg14, historyDays }) => { setStress(computeStress(recent14, yearAvg14, historyDays)); setStressReady(true); });
    loadFactor();
    loadPrompt();
    // Göm vädret när man LÄMNAR dashboarden (blur) — off-screen, så det syns aldrig försvinna och inget
    // hoppar under scroll. Nästa gång man kommer tillbaka är det redan dolt → måste dra ner och hämta igen.
    return () => { setWx(null); setWxMissed(false); };
  }, [loadStats, loadFlights, loadPrompt]));

  // Blades introduction — starta den guidade rundturen automatiskt EN gång efter onboarding
  // (flaggan sätts där). maybeStartIntroTour rensar flaggan och no-op:ar annars.
  // En fil som öppnades i Blades före onboardingen (services/openFile.ts) öppnas först; rundturen väntar då.
  useFocusEffect(useCallback(() => {
    takePendingOpenFile().then((u) => { if (u) router.push(openFileRoute(u) as any); else maybeStartIntroTour('pilot'); }).catch(() => maybeStartIntroTour('pilot'));
  }, []));

  // Blades introduction — global map-steget styr globen härifrån.
  const tabSpace = useTabBarSpace(); // flytande glas-flikrad täcker botten
  const dashScrollRef = useRef<ScrollView>(null);
  // Väderkortet göms när man rullat förbi det (inget av kortet syns längre), först när rullningen stannat.
  // maintainVisibleContentPosition på rullvyn flyttar sidan lika mycket som kortet tog → det man tittar på
  // står still, och nästa gång man rullar upp är kortet borta (dra ner för att hämta igen, som förut).
  const panelY = useRef(0);   // telemetripanelens överkant i rullvyns innehåll
  const wxBottom = useRef(0); // väderkortets nederkant i panelen
  const hideWxIfPassed = (y: number) => {
    if (wxLoading || (!wx && !wxMissed) || wxBottom.current <= 0) return;
    if (y < panelY.current + wxBottom.current) return;
    setWx(null); setWxMissed(false);
  };
  // Blades introduction: stopp 1 visar översikten högst upp, stopp 2 rullar fram Log flight-knappen.
  useTourScrollTo('dash-stats', dashScrollRef, 100000);
  const onLogRowLayout = useTourScrollTo('dash-log', dashScrollRef, 170);
  const onScanRowLayout = useTourScrollTo('dash-scan', dashScrollRef, 170);
  // Stoppet "Share a flight": Latest flight rullas upp mot mitten av skärmen (ovanför rundturens kort).
  const onShareLayout = useTourScrollTo('dash-share', dashScrollRef, Math.round(Dimensions.get('window').height * 0.3));
  // Rundturen för en mottagen loggbok ("Test user tour"): globen med de besökta flygplatserna.
  const onGlobeLayout = useTourScrollTo('dash-globe', dashScrollRef, 90);

  // Väder hämtas INTE automatiskt — bara när man drar ner sidan (pull-to-refresh = "Fetch WX").
  // Väderkortet är dolt tills dess (då står "Fetch WX ↓" på WORKLOAD-raden). Närmaste-fält-fallbacken sköts
  // inne i servicen. Senaste flygningen som faktiskt HAR en ankomstplats (hoppar simulatorpass/ofullständiga
  // rader utan arr_place — annars försvann "Fetch WX" när den senaste loggade raden var ett sim-pass). Finns
  // ingen alls → GPS-fallback i loadWeather (= drönarläget).
  const lastDest = flights.find((f) => !!f.arr_place)?.arr_place ?? '';
  // Destinationen utan plats (ZZZZ, en egen plats utan koordinater) → vädret hämtas för närmaste station från
  // där användaren är. wxPlace = det som står i raderna "Fetching weather for …" (tomt = "near you").
  const [destPlaced, setDestPlaced] = useState(true);
  useEffect(() => {
    let alive = true;
    if (!lastDest || isOffAirportCode(lastDest)) { setDestPlaced(false); return; }
    getAirportCoordinates([lastDest.toUpperCase()]).then((r) => { if (alive) setDestPlaced(r.length > 0); }).catch(() => { if (alive) setDestPlaced(true); });
    return () => { alive = false; };
  }, [lastDest]);
  const wxPlace = destPlaced ? lastDest : '';
  // Flygplatsens namn till väderraderna (placeNames har bara egna platsers namn; riktiga flygplatser står som kod).
  const [wxPlaceName, setWxPlaceName] = useState('');
  useEffect(() => {
    let alive = true;
    setWxPlaceName('');
    if (wxPlace) getAirportByIcao(wxPlace.toUpperCase()).then((a: any) => { if (alive && a?.name) setWxPlaceName(a.name); }).catch(() => {});
    return () => { alive = false; };
  }, [wxPlace]);
  const wxPlaceLabel = wxPlace ? wxPlaceName || placeNames[wxPlace.toUpperCase()] || wxPlace : '';
  const loadWeather = useCallback(async () => {
    if (mode !== 'manned') { setWx(null); return; }
    setWxLoading(true);
    setWxMissed(false);
    let found: DecodedWx | null = null;
    try {
      if (wxPlace) {
        found = await fetchDecodedWx(wxPlace); // väder för senaste destinationen
      } else {
        // Ingen destination med plats (inga flygningar ännu, senaste var en simulator utan ankomst, eller
        // ZZZZ/egen plats utan koordinater) → väder för närmaste station från min position, som drönarläget.
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          found = await fetchDecodedWxNear(p.coords.latitude, p.coords.longitude);
        }
      }
    } catch { found = null; }
    setWx(found);
    setWxMissed(!found);
    setWxLoading(false);
  }, [mode, wxPlace]);
  // Göm WX igen om destinationen (eller läget) ändras → dra ner för att hämta på nytt.
  useEffect(() => { setWx(null); setWxMissed(false); }, [lastDest, mode]);

  // Stress-readouten animerar ÖKNINGEN efter en loggad flight (prev → nytt värde), inte
  // från 0. Vid mount/reload visas slutvärdet direkt (ingen uppräkning från start).
  const readoutAnim = useRef(new Animated.Value(1)).current;
  const [readoutPct, setReadoutPct] = useState(1);
  const badgeOpacity = useRef(new Animated.Value(0)).current; // "+ h:mm"-badgens opacitet
  const [deltaTotal, setDeltaTotal] = useState(0);            // tillagd totaltid (h) för badgen
  const prevReadout = useRef({ total: 0, ytd: 0, hours14: 0, baseline14: 0 });
  const readoutInited = useRef(false);

  useEffect(() => {
    const target = {
      total: stats?.total_time ?? 0,
      ytd: stats?.year_to_date ?? 0,
      hours14: stress.hours14,
      baseline14: stress.baseline14,
    };
    if (!readoutInited.current) {
      if (!stats || !stressReady) return; // vänta tills BÅDE stats och stress laddats
      readoutInited.current = true;
      prevReadout.current = target;       // första laddningen → slutvärde direkt
      setReadoutPct(1);
      return;
    }
    const p = prevReadout.current;
    if (target.total === p.total && target.ytd === p.ytd && target.hours14 === p.hours14 && target.baseline14 === p.baseline14) return;
    const delta = target.total - p.total;
    readoutAnim.setValue(0);            // värdena kvar på prev tills uppräkningen börjar
    const listener = readoutAnim.addListener(({ value }) => setReadoutPct(value));
    const countUp = Animated.timing(readoutAnim, { toValue: 1, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    if (delta > 0.0001) {
      // Steg 1: visa "+ h:mm" till vänster om totalen i två sekunder (värden kvar på prev).
      // Steg 2: räkna upp alla värden samtidigt som badgen tonar bort i samma takt.
      setDeltaTotal(delta);
      badgeOpacity.setValue(1);
      Animated.sequence([
        Animated.delay(2000),
        Animated.parallel([
          countUp,
          Animated.timing(badgeOpacity, { toValue: 0, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        ]),
      ]).start(({ finished }) => { if (finished) prevReadout.current = target; });
    } else {
      // Ingen ökning (t.ex. redigering/radering) → räkna om direkt, ingen badge.
      badgeOpacity.setValue(0);
      countUp.start(({ finished }) => { if (finished) prevReadout.current = target; });
    }
    return () => readoutAnim.removeListener(listener);
  }, [stats?.total_time, stats?.year_to_date, stress.hours14, stress.baseline14, stressReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const st = stats;
  const zc = zoneColor(stress.zone);

  // ── Milestone cards (side-by-side compact) ──
  // Best Week is wider — it holds more data (7-day breakdown) than Longest XC.
  const milestoneTotalW = Dimensions.get('window').width - 24 - 10;
  const lxCardW = Math.round(milestoneTotalW * 0.44);
  const bwCardW = milestoneTotalW - lxCardW;
  const bestWeek = useBestWeekDetails(st?.best_week_start || undefined);
  const xcLegs = useLongestXcLegs(st?.longest_xc_date || undefined);

  // Interpolerar från föregående värde till nytt (prev + delta·pct) → visar ökningen.
  const animTime = (target: number, prev: number) => decimalToHHMM(prev + (target - prev) * readoutPct);
  const pr = prevReadout.current;
  const latestFlights = flights.slice(0, 5);

  useEffect(() => {
    const icaos = latestFlights.flatMap(f => [f.dep_place, f.arr_place].filter(Boolean));
    if (icaos.length > 0) batchPlaceNames(icaos).then(setPlaceNames);
  }, [flights]);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    const name = profileName || '';
    const g = h < 12 ? t('good_morning') : h < 18 ? t('good_afternoon') : t('good_evening');
    return name ? `${g}, ${name}` : g;
  }, [profileName, t]);

  // Snabb logbook-scan: välj kamera/album → en bild → OCR-granskning.
  const runLogbookScan = async (fromCamera: boolean) => {
    try {
      let result;
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) { Alert.alert(t('permission_required'), t('camera_permission')); return; }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] as any, quality: 0.85 });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] as any, quality: 0.85 });
      }
      if (result.canceled || !result.assets?.[0]) return;
      const uri = result.assets[0].uri;
      const info = await ImageManipulator.manipulateAsync(uri, [], {});
      const actions: ImageManipulator.Action[] = [];
      if (info.height > info.width) actions.push({ rotate: 90 });
      actions.push({ resize: { width: 2000 } });
      const out = await ImageManipulator.manipulateAsync(uri, actions, { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (!out.base64) return;
      setScanImage(out.base64, 'image/jpeg');
      router.push('/flight/review');
    } catch (e: any) {
      Alert.alert(t('error'), e?.message ?? 'Failed');
    }
  };
  const acarsScan = useAcarsScanStart();
  const logbookScan = useLogbookScanStart();
  const quickLogbookScan = useCallback(async () => {
    // Scan är gratis men Blade-coins-mätad: free-användare går via den kvot-hanterade scan-skärmen
    // (fri provpott + köp), premium/max får inline-genvägen direkt från dashboarden.
    if (!isPremium && tier !== 'max') { router.push('/import/scan'); return; }
    if (!(await askAiConsent())) return; // OCR är ett AI-anrop → samtycke innan källvalet
    Alert.alert(t('logbook_scan'), t('scan_source_prompt'), [
      { text: t('camera'), onPress: () => runLogbookScan(true) },
      { text: t('photo_library'), onPress: () => runLogbookScan(false) },
      { text: t('cancel'), style: 'cancel' },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPremium, tier, t, router]);

  const greetingStyle = useMemo(() => ({
    ...s.hudGreeting,
    color: tier === 'max' ? Colors.silver : (tier === 'premium' ? Colors.gold : Colors.textPrimary),
  }), [tier]);

  if (mode !== 'manned') return <View style={s.container} />;

  return (<>
    {/* Yttre vy som ALLTID fyller skärmen. Bakgrunden (gradienten) ligger bakom flik-navigatorn → när inre
        vyn flyttas upp vid tangentbord syns gradienten, aldrig en vit scen. */}
    <View style={{ flex: 1 }}>
    <Animated.View style={{ flex: 1, transform: [{ translateY: kbShift }] }}>
    <ScrollView
      ref={dashScrollRef}
      style={s.container}
      contentContainerStyle={[s.content, { paddingBottom: tabSpace + 32 }]}
      scrollEnabled={!globeGrabbed}
      keyboardShouldPersistTaps="handled"
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      onScrollEndDrag={(e) => { if (!Math.abs(e.nativeEvent.velocity?.y ?? 0)) hideWxIfPassed(e.nativeEvent.contentOffset.y); }}
      onMomentumScrollEnd={(e) => hideWxIfPassed(e.nativeEvent.contentOffset.y)}
      refreshControl={<RefreshControl refreshing={false} onRefresh={async () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); // tydlig vibration när pull triggar
        await loadWeather(); // pull = "Fetch WX"; refreshing=false → ingen native-spinner, bara hint-spinnern nedan
      }} tintColor="transparent" />}
    >
      {/* ── Header ── */}
      {/* Hälsningsfrasen är tillfälligt dold (SHOW_GREETING=false) men koden behålls nedan. */}
      {SHOW_GREETING && <Text style={greetingStyle}>{greeting}</Text>}

      {/* ── App news ── (en ny version visas av UpdateAvailableModal, som kommer tillbaka varje gång appen öppnas) */}
      {news && !updateAvailable && (
        <View style={[s.newsBanner, news.type === 'warning' && { borderColor: Colors.warning + '44', backgroundColor: Colors.warning + '08' }]}>
          <Ionicons name={news.type === 'warning' ? 'alert-circle' : 'information-circle'} size={18} color={news.type === 'warning' ? Colors.warning : Colors.info} />
          <View style={{ flex: 1 }}>
            <Text style={s.newsBannerTitle}>{news.title}</Text>
            <Text style={s.newsBannerBody}>{news.body}</Text>
          </View>
        </View>
      )}

      {/* Notisen ersatt: bok-ikonen i snabbknapparna nedan blir guldfärgad när ett
          uppslag väntar på transkribering (spreadPrompt). */}

      {/* ── Telemetry Panel ── */}
      <View style={s.telPanel} onLayout={(e) => { panelY.current = e.nativeEvent.layout.y; }}>
        <TourSpot id="dash-stats" radius={18} inset={2} />
        {/* Väder ovanför WORKLOAD: kortet när det är hämtat, annars raden "hämtar" eller "inget hittades".
            Innan man dragit ner står bara "Fetch WX ↓" på WORKLOAD-raden. Tryck på kortet → väder-uppslaget. */}
        {mode === 'manned' && (wx || wxLoading || wxMissed) && (
          <View onLayout={(e) => { const l = e.nativeEvent.layout; wxBottom.current = l.y + l.height; }}>
            {wx
              ? <WxCard wx={wx} loading={wxLoading} byPosition={!wxPlace} onPress={() => setWxPickerOpen(true)} />
              // Flygplatsens namn i raden ("Fetching weather for Los Angeles International Airport…"), koden om namnet saknas.
              : wxLoading ? <WxFetchingRow place={wxPlaceLabel} />
              : <WxNotFoundRow place={wxPlaceLabel} />}
          </View>
        )}

        {/* WORKLOAD-rad — "Fetch WX ↓" ligger INLINE här tills man dragit ner sidan. */}
        <View style={s.telGaugeHeader}>
          {/* Vänster: WORKLOAD-etikett + state-text (t.ex. NORMAL) bredvid varandra */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={s.telGaugeLabel}>WORKLOAD</Text>
            {/* Stressfactor: färgad efter de senaste två månaderna → sidan med Flight load över tid. Bara med flygningar under perioden. */}
            {factor.active && <StressFactorChip zone={factor.zone} values={factor.values} onPress={() => router.push('/stressfactor')} />}
          </View>
          {/* Höger: "Fetch WX ↓" längst till höger (bara tills man dragit ner; sedan tar raden/kortet ovanför över) */}
          {mode === 'manned' && !wx && !wxLoading && !wxMissed && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={s.wxFetchHint}>Fetch WX</Text><Ionicons name="arrow-down" size={13} color={Colors.textMuted} />
            </View>
          )}
        </View>

        {/* Percentage display */}
        <View style={s.telPctRow}>
          <StressRing stress={stress} size={110} ready={stressReady} />
          <View style={{ flex: 1, gap: 6 }}>
            {/* Readout rows */}
            {[
              // Alla värden animerar ökningen (prev → nytt) efter en loggad flight.
              { l: 'TOTAL', parts: [animTime(st?.total_time ?? 0, pr.total)], c: Colors.primary },
              { l: 'YTD', parts: [animTime(st?.year_to_date ?? 0, pr.ytd)], c: Colors.primary },
              { l: '14D / AVG', parts: [animTime(stress.hours14, pr.hours14), animTime(stress.baseline14, pr.baseline14)], c: zc },
            ].map(m => (
              <View key={m.l} style={s.telReadout}>
                <Text style={s.telReadoutLabel}>{m.l}</Text>
                {/* Värde till höger; på TOTAL-raden en "+ h:mm"-badge till vänster om totalen */}
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                  {m.l === 'TOTAL' && deltaTotal > 0.0001 && (
                    <Animated.Text style={[s.telReadoutDelta, { opacity: badgeOpacity }]}>+ {decimalToHHMM(deltaTotal)}</Animated.Text>
                  )}
                  {/* Timmar i LED (H:MM); ev. separator i Menlo så "/" renderar korrekt */}
                  <Text style={[s.telReadoutValue, { color: m.c }]}>
                    {m.parts.map((p, i) => (
                      // Explicit fontFamily på varje nod — nästlad <Text> ärver inte alltid LED-fonten på iOS/Fabric.
                      <Text key={i} style={{ fontFamily: FONT_LED7 }}>{i > 0 ? <Text style={s.telReadoutSep}> / </Text> : null}{p}</Text>
                    ))}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Advice/tips-rutan borttagen (test). Koden finns kvar: stress.advice + adviceMap + s.telAdvice/telAdviceText. */}
      </View>

      {/* ── Latest flight (svep vänster → senaste 5 flygningarna) ── */}
      {flights[0] && (
        <View onLayout={onShareLayout}>
        <LatestFlightCarousel
          flights={flights}
          accent={Colors.primary}
          placeNames={placeNames}
          onPress={(f) => router.push(`/flight/detail/${f.id}`)}
          onAddPhoto={(fl) => router.push(`/flight/add?editId=${fl.id}&addPhoto=1` as any)}
          onShare={(fl) => shareFlight(fl, 'link')}
          onShareFile={(fl) => shareFlight(fl, 'file')}
        />
        </View>
      )}

      {/* ── Okänd-plats-notiser: en per okänd dep/arr-kod från senaste sparade flighter ── */}
      {pendingCodes.map((code) => (
        <View key={code} style={s.unknownCard}>
          <Ionicons name="help-circle" size={20} color={Colors.warning} />
          <View style={{ flex: 1 }}>
            <Text style={s.unknownTitle}>{code} does not exist in local database.</Text>
            <Text style={s.unknownSub}>Add place and name?</Text>
          </View>
          <TouchableOpacity
            onPress={() => { removePendingCode(code); router.push(`/settings/airport?addCode=${encodeURIComponent(code)}` as any); }}
            hitSlop={8}
            style={[s.unknownBtn, { backgroundColor: Colors.success + '22', borderColor: Colors.success + '66' }]}
          >
            <Ionicons name="checkmark" size={18} color={Colors.success} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => removePendingCode(code)}
            hitSlop={8}
            style={[s.unknownBtn, { backgroundColor: Colors.danger + '18', borderColor: Colors.danger + '55' }]}
          >
            <Ionicons name="close" size={18} color={Colors.danger} />
          </TouchableOpacity>
        </View>
      ))}

      {/* ── Natt-uppdaterings-notiser: auto-natt ändrades när en plats fick koordinater ── */}
      {nightUpdates.map((u) => (
        <View key={u.flightId} style={[s.unknownCard, { borderColor: Colors.info + '55', backgroundColor: Colors.info + '12' }]}>
          <Ionicons name="moon" size={18} color={Colors.info} />
          <View style={{ flex: 1 }}>
            <Text style={s.unknownTitle}>Update night time for {u.label}</Text>
            <Text style={s.unknownSub}>to {decimalToHHMM(u.newNight)}?</Text>
          </View>
          <TouchableOpacity
            onPress={async () => { await updateFlightNight(u.flightId, u.newNight); removeNightUpdate(u.flightId); loadFlights(); loadStats(); }}
            hitSlop={8}
            style={[s.unknownBtn, { backgroundColor: Colors.success + '22', borderColor: Colors.success + '66' }]}
          >
            <Ionicons name="checkmark" size={18} color={Colors.success} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => removeNightUpdate(u.flightId)}
            hitSlop={8}
            style={[s.unknownBtn, { backgroundColor: Colors.danger + '18', borderColor: Colors.danger + '55' }]}
          >
            <Ionicons name="close" size={18} color={Colors.danger} />
          </TouchableOpacity>
        </View>
      ))}

      {/* ── Log new flight — photolog vänster + fysisk loggbok höger ── */}
      <View style={s.logRow} onLayout={(e) => { onLogRowLayout(e); onScanRowLayout(e); }}>
        {/* Logbook scan är öppen bara när skanningen är lanserad (SCAN_OPEN); annars går knappen direkt till ACARS. */}
        <ScanSpeedDial style={s.sideBtn} accessibilityLabel="Scan" iconColor="#FFFFFF" options={[
          ...(SCAN_OPEN ? [{ key: 'logbook', label: 'Logbook scan', icon: 'book-outline' as const, onPress: logbookScan.start }] : []),
          { key: 'acars', label: 'ACARS scan', icon: 'hardware-chip-outline' as const, onPress: acarsScan.start },
        ]} />
        <LogFlightButton style={{ flex: 1, marginTop: 0, marginBottom: 0 }} onPress={() => { tapHaptic(); router.push('/flight/add'); }} label={t('log_new_flight')} />
        <TouchableOpacity
          style={s.sideBtn}
          onPress={async () => {
            if (spreadPrompt) { await setAckedSpread(spreadPrompt.bookId, spreadPrompt.spreadNumber); setSpreadPrompt(null); }
            tapHaptic();
            router.push('/logbook?recent=1');
          }}
          activeOpacity={0.85}
          accessibilityRole="button" accessibilityLabel="Your logbooks"
        >
          <Ionicons name="book" size={22} color={spreadPrompt ? Colors.gold : '#FFFFFF'} />
        </TouchableOpacity>
      </View>
      {/* Ofullständigt utkast från Log Flight ("Save as draft") → fortsätt där man slutade. */}
      <DraftBanner mode="pilot" onOpen={() => router.push('/flight/add?draft=1')} />
      {acarsScan.chooser}
      {logbookScan.chooser}

      {/* ── Pilot / drone sections ── */}
      {(
        <>
          {/* Flight media first — most relevant day to day. Högre zIndex än globen så att globen,
              när den förstoras/bleeder uppåt, hamnar BAKOM bildkarusellen (inte ovanpå). */}
          <View style={{ marginTop: 16, zIndex: 2 }}>
            <FlightPhotoCarousel placeNames={placeNames} onPress={setPhotoPreview} />
          </View>

          {/* Milestones (Best Week + Longest XC) flyttade till insights botten (MilestonesSection) */}

          {/* Globe-sektion: snurrbar 3D-glob. Enkel-tryck fäller ut tre kart-val; läget cyklas auto.
              Lägre zIndex än bildkarusellen → globen bleeder UPP bakom karusellen, inte framför. */}
          <View onLayout={onGlobeLayout} style={{ marginTop: 8, marginHorizontal: -12, alignItems: 'center', zIndex: 1 }}>
            <TourSpot id="dash-globe" radius={28} inset={0} />
            <View style={{ width: '100%', alignItems: 'center' }}>
              <DashboardGlobe onGrab={setGlobeGrabbed} onTap={() => setGlobeMenuOpen((v) => !v)} />
              {/* Platser utan position: liten notis i globens övre vänstra hörn (hinten står till höger). Rutan den
                  öppnar tar en plats i taget, så globmenyn hålls kort och dess stängknapp syns. */}
              {!globeMenuOpen && <PlacesToPinNotice style={{ position: 'absolute', top: 9, left: 24 }} />}
              {/* Val-meny (enkel-tryck): tre rektangulära kort, centrerade över globen.
                  Alltid monterad men fadar/glider in/ut samtidigt via globeMenuAnim. */}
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
                    {/* Stäng-knapp (överst till vänster om korten) */}
                    <TouchableOpacity
                      onPress={() => setGlobeMenuOpen(false)}
                      activeOpacity={0.85}
                      hitSlop={10}
                      style={{ alignSelf: 'flex-start', width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,11,22,0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' }}
                    >
                      <Ionicons name="close" size={18} color="#fff" />
                    </TouchableOpacity>
                    <AirportMapWidget asButton />
                    <GlobalMapButton asButton />
                    <AirportQuickSearch
                      onPick={() => setGlobeMenuOpen(false)}
                      onFocusShift={(dy) => Animated.timing(kbShift, { toValue: -dy, duration: 260, useNativeDriver: true }).start()}
                    />
                  </View>
              </Animated.View>
            </View>
          </View>

          {st?.best_week_start && (
            <BestWeekMapModal visible={weekMapVisible} onClose={() => setWeekMapVisible(false)} weekStart={st.best_week_start} weekLabel={st.best_week_label} hours={st.best_week_hours} />
          )}
          <PremiumModal visible={!!milestonePremium} onClose={() => setMilestonePremium(null)} feature={milestonePremium ?? undefined} />
          <AirportPickerModal
            visible={wxPickerOpen}
            onClose={() => setWxPickerOpen(false)}
            // Samma station som väderkortet visar: ZZZZ eller en plats utan väder ger annars en tom vädersida.
            initialIcao={wx?.metarStation || wx?.tafStation || wxPlace || null}
          />
        </>
      )}


    </ScrollView>
    </Animated.View>
    </View>

    {photoPreview && (
      <FlightShareCard
        flight={photoPreview}
        depName={placeNames[photoPreview.dep_place?.toUpperCase()] ?? photoPreview.dep_place}
        arrName={placeNames[photoPreview.arr_place?.toUpperCase()] ?? photoPreview.arr_place}
        visible={!!photoPreview}
        onClose={() => setPhotoPreview(null)}
        formatTime={formatTime}
      />
    )}

    {/* Mjuk "uppdatering finns"-popup (dyker upp vid app-öppning, går att trycka bort). */}
    <UpdateAvailableModal />
    <UpdateReadyDialog />
    <UpdateAppliedModal />
    <GlassDialog
      visible={shareNeedsName}
      onClose={() => setShareNeedsName(false)}
      icon={<DialogIcon name="person-outline" />}
      eyebrow="Share flight"
      title="Add your name first"
      body="Your second pilot sees who the flight is from, and gets you as their second pilot. Add your name or callsign in your profile, then share again."
      primary={{ label: 'Open profile', onPress: () => { setShareNeedsName(false); setTimeout(() => router.push('/settings/profile' as any), 240); } }}
      secondary={{ label: 'Not now', onPress: () => setShareNeedsName(false) }}
    />
    {/* Hur mottagaren ser avsändaren: namn eller callsign. Så som det står i deras Log flight. */}
    <GlassDialog
      visible={!!sharePending}
      onClose={() => setSharePending(null)}
      icon={<DialogIcon name="paper-plane-outline" />}
      eyebrow="Share flight"
      title="How should they see you?"
      body="The flight opens in their Log flight with you as their second pilot, written like this."
      primary={{ label: sharePending?.how === 'file' ? 'Share as file' : 'Share', onPress: confirmShare }}
      secondary={{ label: 'Cancel', onPress: () => setSharePending(null) }}
    >
      <View style={{ gap: 8, alignSelf: 'stretch' }}>
        {sharePending ? ([['name', 'Your name', sharePending.id.name], ['callsign', 'Your callsign', sharePending.id.callsign]] as const).map(([key, label, value]) => {
          const on = shareAs === key;
          return (
            <TouchableOpacity key={key} onPress={() => setShareAs(key)} activeOpacity={0.8} accessibilityRole="radio" accessibilityState={{ selected: on }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1,
                borderColor: on ? Colors.primary : 'rgba(255,255,255,0.12)', backgroundColor: on ? Colors.primary + '1A' : 'rgba(255,255,255,0.04)' }}>
              <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? Colors.primary : Colors.textMuted} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: Colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.6 }}>{label.toUpperCase()}</Text>
                <Text style={{ color: Colors.textPrimary, fontSize: 16, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>{value}</Text>
              </View>
            </TouchableOpacity>
          );
        }) : null}
      </View>
    </GlassDialog>
  </>);
}

// ── Styles ───────────────────────────────────────────────────────────────────

function makeDashStyles() { return StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 32 },

  hudHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  hudLabel: { fontSize: 10, fontWeight: '700', color: Colors.primary, letterSpacing: 1.6, fontFamily: 'Menlo' },
  hudGreeting: { fontSize: 28, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.8, marginBottom: 16, fontFamily: 'Georgia' },
  wxFetchHint: { fontSize: 13, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary, fontFamily: 'ChakraPetch-SemiBold' },

  newsBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: Colors.primary + '08', borderRadius: 12,
    borderWidth: 1, borderColor: Colors.primary + '33',
    padding: 12, marginBottom: 12,
  },
  newsBannerTitle: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
  newsBannerBody: { fontSize: 11, color: Colors.textMuted, marginTop: 1 },
  readyPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, borderWidth: 1,
  },
  readyDot: { width: 6, height: 6, borderRadius: 3, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.8, shadowRadius: 4 },
  readyText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.6, fontFamily: 'Menlo' },

  telPanel: {
    // Genomskinlig (gradienten syns igenom) och utan klippning → vredets glöd vid 0/200 % kapas inte.
    backgroundColor: 'transparent', borderWidth: 0,
    padding: 4, gap: 8, marginBottom: 14,
  },
  telGaugeHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 20,
  },
  telGaugeLabel: {
    fontSize: 9, fontWeight: '700', color: Colors.textSecondary,
    letterSpacing: 1.2, fontFamily: 'Menlo',
  },
  telPctRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  telReadout: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline',
    paddingVertical: 5, paddingHorizontal: 10,
    backgroundColor: Colors.background + 'CC', borderRadius: 8,
    borderWidth: 1, borderColor: Colors.cardBorder,
  },
  telReadoutLabel: { fontSize: 10, fontWeight: '700', color: Colors.textMuted, letterSpacing: 1, fontFamily: 'Menlo' },
  telReadoutValue: { fontSize: 16, fontWeight: '800', fontFamily: FONT_LED7 },
  telReadoutDelta: { fontSize: 16, fontWeight: '800', fontFamily: FONT_LED7, color: Colors.textPrimary },
  telReadoutSep: { fontFamily: 'Menlo', fontWeight: '800', fontSize: 14 },
  telAdvice: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    padding: 8, borderRadius: 8, borderLeftWidth: 3,
  },
  telAdviceText: { flex: 1, fontSize: 11, color: Colors.textPrimary, lineHeight: 16 },

  // Variant B (2026-11-15): stilen från "Create logbook" (tunn ram + svag ton i accentfärgen) men rundad som glaset.
  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: GLASS_R, paddingVertical: 16, marginTop: 16, marginBottom: 6,
    borderWidth: 1, borderColor: Colors.primary + '55', backgroundColor: Colors.primary + '14',
  },
  addBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  physBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: Colors.card, borderRadius: 14, paddingVertical: 16, marginTop: 4, marginBottom: 6,
    borderWidth: 1, borderColor: Colors.primary + '55',
  },
  physBtnText: { color: Colors.primary, fontSize: 16, fontWeight: '800' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 4, marginBottom: 6 },
  actionBtn: {
    flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
    backgroundColor: Colors.card, borderRadius: 14, paddingVertical: 12, minHeight: 60,
    borderWidth: 1, borderColor: Colors.primary + '55',
  },
  actionBtnText: { color: Colors.primary, fontSize: 11, fontWeight: '700' },
  // Log-flight-rad: photolog (vänster) · Log flight (mitten, flex) · fysisk loggbok (höger).
  logRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 16, marginBottom: 0 },
  unknownCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16,
    paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12,
    backgroundColor: Colors.warning + '14', borderWidth: 1, borderColor: Colors.warning + '55',
  },
  unknownTitle: { color: Colors.textPrimary, fontSize: 12.5, fontWeight: '700' },
  unknownSub: { color: Colors.textSecondary, fontSize: 11, fontWeight: '600', marginTop: 1 },
  unknownBtn: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  sideBtn: {
    width: 56, alignItems: 'center', justifyContent: 'center', borderRadius: GLASS_R,
    borderWidth: 1, borderColor: Colors.primary + '55', backgroundColor: Colors.primary + '14',
  },

  sectionHeader: {
    fontSize: 11, fontWeight: '700', color: Colors.textMuted,
    letterSpacing: 1.4, fontFamily: 'Menlo', marginTop: 6, marginBottom: 10,
  },

  card: {
    backgroundColor: Colors.card, borderRadius: 14,
    borderWidth: 1, borderColor: Colors.cardBorder, overflow: 'hidden',
  },

  classGrid: { flexDirection: 'row', gap: 8 },
  classCell: {
    flex: 1, paddingVertical: 14, paddingHorizontal: 8,
    backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.cardBorder,
    borderRadius: 10, alignItems: 'center',
  },
  classCellLabel: { fontSize: 9, fontWeight: '700', color: Colors.textMuted, letterSpacing: 0.8, fontFamily: 'Menlo' },
  classCellValue: { fontSize: 17, fontWeight: '800', marginTop: 4, fontFamily: 'Menlo', fontVariant: ['tabular-nums'] },

  milestoneRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  milestoneCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: Colors.card, borderRadius: 12, padding: 12,
    borderWidth: 1, borderColor: Colors.cardBorder, marginBottom: 8,
  },
  milestoneIcon: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  milestoneLabel: { fontSize: 9, fontWeight: '700', color: Colors.textMuted, letterSpacing: 1, fontFamily: 'Menlo' },
  milestoneValue: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary, marginTop: 1, letterSpacing: -0.1 },

  latestRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14 },
  latestDate: { alignItems: 'center', width: 36 },
  latestDay: { fontSize: 16, fontWeight: '800', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
  latestMonth: { fontSize: 9, fontWeight: '600', color: Colors.textMuted, letterSpacing: 0.4 },
  latestRoute: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.1 },
  latestMeta: { fontSize: 10, color: Colors.textMuted, marginTop: 1 },
  latestTime: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Menlo', fontVariant: ['tabular-nums'] },
}); }
