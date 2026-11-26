import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Redirect, Tabs, useRouter } from 'expo-router';
import { useAppVariantStore } from '../../store/appVariantStore';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/colors';
import { Text, View, TouchableOpacity, Image } from 'react-native';
import { useTranslation } from '../../hooks/useTranslation';
import { useFlightStore } from '../../store/flightStore';
import { useThemeStore } from '../../store/themeStore';
import { useAppModeStore } from '../../store/appModeStore';
import { getSetting, getManualFlightCount } from '../../db/flights';
import { getDroneFlightCount } from '../../db/drones';
import { FREE_TIER_LIMIT, FREE_TIER_LIMIT_DRONE } from '../../constants/easa';
import { FlightLimitModal } from '../../components/FlightLimitModal';
import { TourSpot } from '../../components/TourSpot';
import { GlassTabBar } from '../../components/GlassTabBar';
import { AppBackground } from '../../components/AppBackground';
import { useLayoutEpochStore } from '../../store/layoutEpochStore';
import { useDroneAccentStore } from '../../store/droneAccentStore';

const PAGE_SIZE = 12; // flygningar per blad

export default function TabsLayout() {
  const { t } = useTranslation();
  const { flightCount, isPremium, isMax } = useFlightStore();
  const { mode } = useAppModeStore();
  const _theme = useThemeStore(s => s.theme);
  const [scanBadge, setScanBadge] = useState(false);
  const isDrone = mode === 'drone';
  const isCrew = mode === 'crew';
  const isPilot = mode === 'manned';
  const router = useRouter();
  const variant = useAppVariantStore((st) => st.variant);
  const accent = useDroneAccentStore((s) => s.color);
  const loadAccent = useDroneAccentStore((s) => s.load);
  useEffect(() => { loadAccent(); }, [loadAccent]);

  // Gratisgräns nådd → visa uppmaning till Premium istället för att öppna Log Flight.
  const [limitModal, setLimitModal] = useState<null | 'pilot' | 'drone'>(null);
  const premium = isPremium || isMax;

  // Kollar mot databasen vid tryck (färsk siffra) → free-användaren stoppas vid gränsen.
  const openLogFlight = async () => {
    if (!premium) {
      const n = await getManualFlightCount().catch(() => 0);
      if (n >= FREE_TIER_LIMIT) { setLimitModal('pilot'); return; }
    }
    router.push('/flight/add');
  };
  const openDroneFlight = async () => {
    if (!premium) {
      const n = await getDroneFlightCount().catch(() => 0);
      if (n >= FREE_TIER_LIMIT_DRONE) { setLimitModal('drone'); return; }
    }
    router.push('/drone-flight/add');
  };

  useEffect(() => {
    (async () => {
      const saved = await getSetting('scan_page_start_count');
      const startCount = parseInt(saved ?? '0', 10) || 0;
      setScanBadge(flightCount - startCount >= PAGE_SIZE);
    })();
  }, [flightCount]);

  // Blades Essential har egna skärmar: alla vägar in i flikarna (t.ex. efter en sparad flygning) går dit.
  // Crew har ingen Essential-layout.
  if (variant === 'essential' && !isCrew) return <Redirect href="/essential" />;

  return (
    // Bakgrunden (navy-gradient) ritas en gång bakom alla flikar; scener och header är genomskinliga.
    <View style={{ flex: 1 }}>
    <AppBackground accent={isDrone ? accent : Colors.primary} />
    <Tabs
      // Efter skanningskameran (liggande) ritas flikarnas innehåll om från början, så ingen text blir kvar
      // klippt eller suddig (store/layoutEpochStore). Fliken man står på behålls.
      screenLayout={({ children }: { children: ReactNode }) => <EpochRemount>{children}</EpochRemount>}
      // Lägesbytet navigerar EXPLICIT till rätt dashboard (settings/drone-settings, deferred
      // efter re-render) → ingen remount-key behövs. /(tabs) löser sig till manned-ankaret
      // 'index'; drönarläget navigeras explicit till '/(tabs)/drone-dashboard'.
      // Flytande glas-flikrad: innehållet rullar under den (skärmarna lägger useTabBarSpace() i botten).
      tabBar={(props) => (
        <GlassTabBar {...props} activeTint={isDrone ? accent : Colors.primary} inactiveTint="#C9D9EA" />
      )}
      screenOptions={{
        sceneStyle: { backgroundColor: 'transparent' },
        headerShown: true,
        headerTitle: '',
        headerStyle: { backgroundColor: 'transparent', height: 50 },
        headerShadowVisible: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          href: isPilot ? undefined : null,
          title: t('tab_dashboard'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="bar-chart" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="log"
        options={{
          href: isPilot ? undefined : null,
          title: t('tab_logbook'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="list" size={size} color={color} />
          ),
        }}
      />
      {/* Center-logga = "+ Log flight" (manned). Dold i drönarläge (där drone-fab är center). */}
      <Tabs.Screen
        name="scan"
        options={{
          href: isPilot ? undefined : null,
          title: '',
          tabBarButton: isPilot
            ? () => <LogFlightButton premium={isPremium || isMax} onPress={openLogFlight} />
            : undefined,
        }}
      />
      <Tabs.Screen
        name="insights"
        options={{
          href: isPilot ? undefined : null,
          title: t('tab_transcription'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="analytics-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="drone-dashboard"
        options={{
          href: isDrone ? undefined : null,
          title: t('tab_dashboard'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="bar-chart" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="drone-log"
        options={{
          href: isDrone ? undefined : null,
          title: t('tab_logbook'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="list" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="drone-fab"
        options={{
          href: isDrone ? undefined : null,
          title: '',
          tabBarButton: isDrone
            ? () => <DroneFabButton premium={isPremium || isMax} onPress={openDroneFlight} />
            : undefined,
        }}
      />
      <Tabs.Screen
        name="drone-insights"
        options={{
          href: isDrone ? undefined : null,
          title: t('tab_transcription'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="analytics-outline" size={size} color={color} />
          ),
        }}
      />
      {/* Book flyttad till settings ("Your logbook") för manned-paritet — ej tab */}
      <Tabs.Screen
        name="drone-book"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="drone-prep"
        options={{
          href: null,
          title: t('tab_prep_flight'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="compass" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          href: isPilot ? undefined : null,
          title: t('tab_settings'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="settings-outline" size={size} color={color} />
          ),
        }}
      />
      {/* ── Crew (helikopterbesättning): samma fem flikar som pilot och drönare ── */}
      <Tabs.Screen
        name="crew-dashboard"
        options={{
          href: isCrew ? undefined : null,
          title: t('tab_dashboard'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="bar-chart" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="crew-log"
        options={{
          href: isCrew ? undefined : null,
          title: t('tab_logbook'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="list" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="crew-fab"
        options={{
          href: isCrew ? undefined : null,
          title: '',
          tabBarButton: isCrew
            ? () => <DroneFabButton premium={isPremium || isMax} onPress={() => router.push('/crew-flight/add' as any)} />
            : undefined,
        }}
      />
      <Tabs.Screen
        name="crew-insights"
        options={{
          href: isCrew ? undefined : null,
          title: t('tab_transcription'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="analytics-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="crew-settings"
        options={{
          href: isCrew ? undefined : null,
          title: t('tab_settings'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="settings-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="drone-settings"
        options={{
          href: isDrone ? undefined : null,
          title: t('tab_settings'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="settings-outline" size={size} color={color} />
          ),
        }}
      />
    </Tabs>
    <FlightLimitModal
      visible={limitModal !== null}
      kind={limitModal ?? 'pilot'}
      limit={limitModal === 'drone' ? FREE_TIER_LIMIT_DRONE : FREE_TIER_LIMIT}
      onClose={() => setLimitModal(null)}
      onGoPremium={() => { setLimitModal(null); router.push('/settings/premium'); }}
    />
    </View>
  );
}

function LogFlightButton({ onPress }: { premium: boolean; onPress: () => void }) {
  // ALLTID cyan B-logga (oförändrad i free/premium) — guld-varianten används inte längre.
  const h = 52; // ryms i glas-kapseln (TAB_BAR_HEIGHT 62)
  const w = h * (1536 / 1024);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} hitSlop={{ top: 6, bottom: 6, left: 0, right: 0 }}
        style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Image source={require('../../assets/cyanfloatingb.png')}
          style={{ height: h, width: w }} resizeMode="contain" />
        <TourSpot id="fab" radius={22} inset={3} />
      </TouchableOpacity>
    </View>
  );
}

// Drönar-center = SAMMA B-logga som manned — ALLTID cyan (visuell paritet, oförändrad vid premium).
function DroneFabButton({ onPress }: { premium: boolean; onPress: () => void }) {
  const h = 52; // ryms i glas-kapseln (TAB_BAR_HEIGHT 62)
  const w = h * (1536 / 1024);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} hitSlop={{ top: 6, bottom: 6, left: 0, right: 0 }}
        style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Image source={require('../../assets/cyanfloatingb.png')}
          style={{ height: h, width: w }} resizeMode="contain" />
        <TourSpot id="fab" radius={22} inset={3} />
      </TouchableOpacity>
    </View>
  );
}

// Nyckeln byts när kameran har vridit tillbaka till stående → innehållet monteras om.
function EpochRemount({ children }: { children: ReactNode }) {
  const epoch = useLayoutEpochStore((st) => st.epoch);
  return <Fragment key={epoch}>{children}</Fragment>;
}
