// Fleet-vy: flygna modeller, sorterade senast-flugen (nuvarande först). Swipebar karusell (en farkost i taget).
// Varianter av samma modell (EC135T1, EC135T2) delar en sida som familj (FleetFamilyPage); familjerna räknas
// fram när flottan laddas (services/aircraftFamily.ts) och sparas, utom för typer användaren själv valt.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { Colors } from '../../constants/colors';
import { getAllAircraftTypes, addAircraftTypeToRegistry, persistAircraftFleetLookup, setAircraftFamily, type AircraftRegistryEntry } from '../../db/flights';
import { computeFamilies } from '../../services/aircraftFamily';
import { FleetFamilyPage, FleetTypeFooter } from './FleetFamilyPage';
import { useTourStore } from '../../store/tourStore';
import { useProfileStore } from '../../store/profileStore';
import { DEMO_AIRCRAFT } from '../../constants/tourDemoData';
import { enrichAircraftFleet } from '../../services/aircraftLookup';
import { hasTokenQuota } from '../../utils/tokenGate';
import { AircraftModal } from '../AircraftModal';
import { FONT_SERIF, FONT_MONO } from './tokens';
import { FleetCard } from './FleetCard';
import { FleetEmptyPreview } from './FleetEmptyPreview';
import { useTabBarSpace } from '../GlassTabBar';
import { AutoHeightPager } from '../AutoHeightPager';
import { fleetScrollProps } from './fleetHold';
import { TourSpot } from '../TourSpot';

const PAGE_W = Dimensions.get('window').width - 28; // karusell-sidbredd (matchar tidigare fullbreddskort)

export function FleetView({ accent, headerRight }: { accent: string; headerRight?: React.ReactNode }) {
  const [fleetState, setFleet] = useState<AircraftRegistryEntry[]>([]);
  // Blades introduction: visa en DEMO-fleet när rundturen kör och fleet annars är tom. Inget rör DB.
  const tourDemo = useTourStore((s) => s.demo);
  const fleet = tourDemo ? DEMO_AIRCRAFT : fleetState;
  // Onboarding-val (helikopter/fixed wing) → styr vilket preview-kort tomtillståndet visar.
  const profileSubRole = useProfileStore((s) => s.profile?.subRole);
  const previewKind: 'rotary' | 'fixed' = profileSubRole === 'rotary' ? 'rotary' : 'fixed';
  const [adding, setAdding] = useState(false);
  const [pageIdx, setPageIdx] = useState(0);
  const carouselRef = useRef<ScrollView>(null);
  const tabSpace = useTabBarSpace(); // flytande glas-flikrad täcker botten
  const scrollToKey = useRef<string | null>(null); // sätts efter add → karusellen scrollar till den nya farkosten

  const load = useCallback(() => {
    getAllAircraftTypes().then(async (list) => {
      const changes = computeFamilies(list);
      for (const [type, family] of changes) await setAircraftFamily(type, family).catch(() => {});
      setFleet(list.map((a) => (changes.has(a.aircraft_type) ? { ...a, family: changes.get(a.aircraft_type) } : a)));
    }).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const sorted = [...fleet].sort((a, b) => (b.last_flown || '').localeCompare(a.last_flown || ''));
  // En sida per familj (en typ utan familj är sin egen sida), i ordningen den senast flugna medlemmen ger.
  const pages: { key: string; family: string; members: AircraftRegistryEntry[] }[] = [];
  for (const ac of sorted) {
    const fam = (ac.family || '').trim();
    const page = fam ? pages.find((p) => p.family === fam) : undefined;
    if (page) page.members.push(ac);
    else pages.push({ key: fam ? `fam:${fam}` : ac.aircraft_type, family: fam, members: [ac] });
  }
  const renderPage = (p: (typeof pages)[number], big = false) => (p.members.length > 1
    ? <FleetFamilyPage key={p.key} family={p.family} members={p.members} accent={accent} onSaved={load} />
    : (
      <View key={p.key} style={{ gap: 10 }}>
        <FleetCard ac={p.members[0]} accent={accent} big={big} onSaved={load} />
        <FleetTypeFooter ac={p.members[0]} onSaved={load} />
      </View>
    ));

  // Efter att en ny farkost lagts till (och listan laddats om): scrolla karusellen till den.
  useEffect(() => {
    const key = scrollToKey.current;
    if (!key || pages.length < 2) return;
    const idx = pages.findIndex((p) => p.members.some((a) => a.aircraft_type === key));
    if (idx < 0) return;
    scrollToKey.current = null;
    setPageIdx(idx);
    setTimeout(() => carouselRef.current?.scrollTo({ x: idx * PAGE_W, animated: true }), 80);
  }, [sorted]);
  const totalRegs = fleet.reduce((s, a) => s + (a.reg_count || 0), 0);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: Colors.separator }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ fontFamily: FONT_SERIF, fontSize: 26, fontWeight: '600', color: Colors.textPrimary, flex: 1 }}>Fleet</Text>
          {headerRight}
        </View>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, color: Colors.textMuted, letterSpacing: 0.4, marginTop: 2 }}>
          {fleet.length} types · {totalRegs} registrations
        </Text>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, paddingBottom: tabSpace + 28 }} {...fleetScrollProps}>
        {/* Rundturen för en mottagen loggbok: flottan (första kortet). */}
        {sorted.length > 0 && <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: 14, height: 300 }}><TourSpot id="pilot-fleet" /></View>}
        {sorted.length === 0 ? (
          <FleetEmptyPreview kind={previewKind} accent={accent} />
        ) : pages.length === 1 ? (
          // En enda sida → fyll hela bredden (som förr).
          renderPage(pages[0], true)
        ) : (
          // Flera → swipebar karusell (en farkost i taget, senast flugen först).
          <>
            {/* Höjden följer kortet som visas → konstant avstånd till prickarna och Add aircraft (AutoHeightPager). */}
            <AutoHeightPager ref={carouselRef} pageWidth={PAGE_W} pagingEnabled decelerationRate="fast" {...fleetScrollProps}
              onMomentumScrollEnd={(e) => { fleetScrollProps.onMomentumScrollEnd(e); setPageIdx(Math.round(e.nativeEvent.contentOffset.x / PAGE_W)); }}>
              {pages.map((p) => renderPage(p))}
            </AutoHeightPager>
            {/* Sid-indikator (aktiv = accent, längre) */}
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 12 }}>
              {pages.map((p, i) => (
                <View key={p.key} style={{ width: i === pageIdx ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === pageIdx ? accent : Colors.border }} />
              ))}
            </View>
          </>
        )}

        {sorted.length === 0 ? (
          // Tomt: samma CTA-stil som loggbokens tomtillstånds-knappar (ram + accent-botten + chevron), inget +.
          <TouchableOpacity onPress={() => setAdding(true)} activeOpacity={0.85}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: accent + '55', backgroundColor: accent + '14' }}>
            <Text style={{ flex: 1, fontSize: 14.5, fontWeight: '700', color: Colors.textPrimary }}>Add your first aircraft</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={() => setAdding(true)} activeOpacity={0.8}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14, paddingVertical: 13, borderRadius: 13, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface }}>
            <Ionicons name="add" size={18} color={accent} />
            <Text style={{ fontSize: 14, fontWeight: '700', color: accent }}>Add aircraft</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      <AircraftModal
        visible={adding}
        editMode={false}
        initialType=""
        initialSpeedKts={0}
        initialEnduranceH={0}
        initialCrewType=""
        initialCategory=""
        initialEngineType=""
        onSave={async (type, speedKts, endH, crewType, category, engineType) => {
          await addAircraftTypeToRegistry(type, speedKts, endH, crewType, category, engineType);
          setAdding(false);
          scrollToKey.current = type.trim().toUpperCase(); // navigera karusellen till den nya farkosten
          load();
          // Auto-hämta spec + bild DIREKT för manuellt tillagd farkost (token-styrt). CSV-import har sin
          // egen sekventiella hämtning efter import och påverkas inte av detta.
          const key = type.trim().toUpperCase();
          if (key && hasTokenQuota()) {
            enrichAircraftFleet(key, { background: true }).then((r) => persistAircraftFleetLookup(key, r)).then(load).catch(() => {});
          }
        }}
        onClose={() => setAdding(false)}
      />
    </View>
  );
}
