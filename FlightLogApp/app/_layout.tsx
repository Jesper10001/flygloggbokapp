import { refreshDevUser } from '../services/devUser';
import { hydrateDevShare } from '../store/devShareStore';
import { isFileUrl, savePendingOpenFile, openFileRoute } from '../services/openFile';
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Linking, ActivityIndicator, AppState, Image, Alert, Platform } from 'react-native';
import { Stack, useRouter, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import * as Font from 'expo-font';
import { getDatabase } from '../db/database';
import { installAlertGuard } from '../services/alertGuard';
import { runEncryptionSelfTest } from '../db/sqlite';
import { seedIcaoAirports } from '../db/icao';
import { getSetting, setSetting } from '../db/flights';
import { checkPromoEntitlement } from '../services/promo';
import { loadDeviceId } from '../services/anthropicClient';
import { configurePurchases, refreshEntitlement } from '../services/purchases';
import { Colors } from '../constants/colors';
import { useLanguageStore } from '../store/languageStore';
import { useTimeFormatStore } from '../store/timeFormatStore';
import { useAltitudeUnitStore } from '../store/altitudeUnitStore';
import { useThemeStore } from '../store/themeStore';
import { useAppModeStore, homeRoute } from '../store/appModeStore';
import { useAppVariantStore } from '../store/appVariantStore';
import { useFlightStore } from '../store/flightStore';
import { useOperatorStore } from '../store/operatorStore';
import { usePilotTypeStore } from '../store/pilotTypeStore';
import { useProfileStore } from '../store/profileStore';
import { CREW_ONLY } from '../constants/crewOnly';
import { cleanupDittoEntries } from '../db/ocrLearned';
import { mergeRegistrationTwinsOnce } from '../db/registrationTwins';
import { logLogbookDiagnostics } from '../services/logbook/diagnostics';
import { useTokenQuotaStore } from '../store/tokenQuotaStore';
import { useRegulationStandardStore } from '../store/regulationStandardStore';
import { useVersionStore } from '../store/versionStore';
import * as ScreenOrientation from 'expo-screen-orientation';
import { ToastHost } from '../components/Toast';
import { SavedFlightNotice } from '../components/SavedFlightNotice';
import { FleetDoneHost } from '../components/FleetDoneModal';
import { SplashOverlay } from '../components/SplashOverlay';
import { SilentUpdates } from '../components/SilentUpdates';
import { TourHost } from '../components/TourHost';
import { PaywallHost } from '../components/PaywallHost';
import { CoinShopHost } from '../components/CoinShopSheet';
import { useAiConsentStore } from '../store/aiConsentStore';
import { backfillPhotoCredits } from '../services/photoCreditBackfill';
import { AppLockGate } from '../components/AppLockGate';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { useAppLockStore } from '../store/appLockStore';
import { useTourStore } from '../store/tourStore';
import { useICloudStore } from '../store/icloudStore';
import { isEnabled as icloudEnabled, hasRestorableBackup, restoreNow as icloudRestore } from '../services/icloudSync';
import type { BackupManifest } from '../services/backupManifest';
import { initCrashReporting } from '../services/crashReporting';
import { startJsWatchdog, setWatchdogScreen, noteInteraction } from '../services/jsWatchdog';

// Kraschrapporter (Sentry) — bara release-byggen med DSN; se services/crashReporting.ts.
initCrashReporting();
// Vakten för JavaScript-tråden (frysningar som iPhonens frysningsdetektering inte ser); se services/jsWatchdog.ts.
startJsWatchdog();

// Erbjud återställning från en hittad iCloud-backup vid nyinstallation. Returnerar true om data
// återställdes (→ hoppa onboarding och gå direkt in i appen).
function offerICloudRestore(m: BackupManifest): Promise<boolean> {
  const when = (() => { try { return new Date(m.createdAt).toLocaleDateString(); } catch { return ''; } })();
  return new Promise<boolean>((resolve) => {
    Alert.alert(
      'Restore from iCloud?',
      `We found an iCloud backup from ${m.device}${when ? ` (${when})` : ''}. Restore all your data to this device?`,
      [
        { text: 'Set up as new', style: 'cancel', onPress: () => resolve(false) },
        {
          text: 'Restore',
          onPress: async () => {
            try { await icloudRestore(); resolve(true); }
            catch (e: any) {
              Alert.alert('Restore failed', e?.message ?? 'Could not restore from iCloud. You can try again later from Settings.');
              resolve(false);
            }
          },
        },
      ],
      { cancelable: false },
    );
  });
}

// Systemrutor väntar medan en karta eller delningsrutan är öppen (services/alertGuard.ts).
installAlertGuard();

export default function RootLayout() {
  const router = useRouter();
  // Vakten vet vilken skärm som visas (bara vägen, utan id:n).
  const pathname = usePathname();
  useEffect(() => { setWatchdogScreen(pathname); }, [pathname]);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [initError, setInitError] = useState<string | null>(null); // start-fel (t.ex. DB kunde inte öppnas)
  const [retryNonce, setRetryNonce] = useState(0);                  // ökas av "Try again" → kör om init
  const { loadLanguage } = useLanguageStore();
  const { loadTimeFormat } = useTimeFormatStore();
  const { loadTheme, theme } = useThemeStore();
  const { loadMode } = useAppModeStore();
  const { forceUpdate, storeUrl, check: checkVersion } = useVersionStore();
  // Blades introduction: medan rundturen körs öppnas dess sidor som PUSH (ej native-modal), så att
  // rundturskortet (root-överlägg) alltid ligger överst. Normalt (utan rundtur) är de modaler.
  const tourActive = useTourStore((s) => s.active);
  // Log flight öppnas som push medan rundturen kör (kortet ligger då alltid överst) och förblir push tills
  // rundturen stängt sidan — presentationen byts aldrig på en sida som redan visas.
  const tourPageOpen = useTourStore((s) => s.pageOpen);
  const tourPresentation = tourActive || tourPageOpen ? 'card' : 'modal';
  const tourGesture = !(tourActive || tourPageOpen); // ingen svep-tillbaka på sidan rundturen håller öppen

  // Auto-backup till iCloud när appen går till bakgrunden (om synk är på). Bara lokala fil-ops körs
  // synkront — själva uppladdningen sköter iOS efteråt. Debouncad 60 s. Tyst vid fel.
  useEffect(() => {
    let last = 0;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'background') return;
      // Rundturens tillfälliga exempel-flygning ska aldrig hamna i backupen → vänta tills den är städad.
      if (useTourStore.getState().demoFlight) return;
      const now = Date.now();
      if (now - last < 60000) return;
      last = now;
      (async () => {
        try {
          if (!(await icloudEnabled())) return;
          const st = useICloudStore.getState();
          if (st.busy) return;
          await st.backupNow();
        } catch { /* tyst i bakgrunden */ }
      })();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    // Lås rotation till portrait som default — bara transkriberingsvyn
    // släpper till landscape
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => { /* ignore */ });
    const init = async () => {
      setInitError(null);
      try {
        // Ladda designtypsnitten (milestone-korten m.fl.). Variabel-fonterna
        // registreras under stabila family-namn så de kan användas direkt.
        await Font.loadAsync({
          Fraunces: require('../assets/fonts/Fraunces-Variable.ttf'),
          'Fraunces-Italic': require('../assets/fonts/Fraunces-Italic-Variable.ttf'),
          JetBrainsMono: require('../assets/fonts/JetBrainsMono-Variable.ttf'),
          SpaceGrotesk: require('../assets/fonts/SpaceGrotesk-Variable.ttf'),
          DSEG7Classic: require('../assets/fonts/DSEG7Classic-Bold.ttf'),
          ChakraPetch: require('../assets/fonts/ChakraPetch-SemiBold.ttf'),
          'ChakraPetch-SemiBold': require('../assets/fonts/ChakraPetch-SemiBold.ttf'),
          // Android (2026-11-28): Georgia, Menlo och Courier New finns bara på iPhone; utan dem blir rubriker och
          // siffror vanlig Roboto. Appens egna typsnitt registreras under samma namn, bara på Android, så att samma
          // stilar (fontFamily: 'Georgia' / 'Menlo') ger serif och mono även där. iPhone använder systemets.
          ...(Platform.OS === 'android' ? {
            Georgia: require('../assets/fonts/Fraunces-Variable.ttf'),
            Menlo: require('../assets/fonts/JetBrainsMono-Variable.ttf'),
            'Courier New': require('../assets/fonts/JetBrainsMono-Variable.ttf'),
          } : {}),
        }).catch(() => { /* fonter ej kritiska – fall back till system */ });
        setFontsLoaded(true);

        await getDatabase();
        // App-lås (Face ID) laddas tidigt så låsskärmen kan visas innan innehåll renderas.
        await useAppLockStore.getState().load().catch(() => {});
        // DEV-ONLY: verifierar att SQLCipher är aktivt och att fel nyckel avvisas. Loggar [crypto] ... i konsolen.
        if (__DEV__) runEncryptionSelfTest();
        // Enhetens id (Keychain) måste finnas innan något anrop till proxyn eller RevenueCat (anthropicClient).
        await loadDeviceId().catch(() => null);
        // Promo-kod (gratis Premium): cache-först (snabbt/offline) → server-verifiering i bakgrunden.
        // Servern (proxyns KV) är sanningskällan → revocera en testare genom att ta bort KV-nyckeln.
        // promo_premium: '1' = Premium från en kod, 'max' = Blades Max från en kod.
        const promoVal = await getSetting('promo_premium').catch(() => null);
        const promoCached = promoVal === '1' || promoVal === 'max';
        if (promoVal === 'max') useFlightStore.getState().setTier('max');
        else if (promoCached) useFlightStore.getState().setIsPremium(true);
        // Bara en riktig promokod cachas som promo_premium — en RevenueCat-prenumeration får inte ligga kvar som
        // "promo" offline efter att den gått ut (RevenueCat-SDK:n sköter prenumerationen). Äldre proxy utan
        // promo-fält → som förut.
        checkPromoEntitlement().then(async (res) => {
          if (!res) return;
          const promo = res.promo ?? res.premium;
          // Bara uppåt från free: en Max-nivå från RevenueCat ska inte skrivas om till Premium.
          if (res.promoTier === 'max' && !useFlightStore.getState().isMax) useFlightStore.getState().setTier('max');
          else if (res.premium && !useFlightStore.getState().isPremium) useFlightStore.getState().setIsPremium(true);
          if (promo) await setSetting('promo_premium', res.promoTier === 'max' ? 'max' : '1').catch(() => {});
          else if (promoCached) {
            await setSetting('promo_premium', '0').catch(() => {});
            if (!res.premium) useFlightStore.getState().setIsPremium(false);
          }
        }).catch(() => {});
        const { isPremium } = useFlightStore.getState();
        await seedIcaoAirports(isPremium);
        await loadLanguage();
        await loadTimeFormat();
        await useAltitudeUnitStore.getState().load(); // m/ft för drönarens Max alt
        await loadTheme();
        await loadMode();
        await useOperatorStore.getState().loadOperatorId();
        await usePilotTypeStore.getState().load();
        await useProfileStore.getState().load();
        // Utvecklarverktygen syns bara för utvecklarens profil; delningsläget för en skannad loggbok överlever omstarter.
        await refreshDevUser().catch(() => false);
        await hydrateDevShare().catch(() => null);
        await cleanupDittoEntries();
        // Registreringar som finns sparade både med nolla och med bokstaven O (KIL026 och KILO26) slås ihop en
        // gång, före första skärmen så att Fleet och listorna är rätt direkt. Får aldrig fälla starten.
        await mergeRegistrationTwinsOnce().catch(() => {});
        if (__DEV__) logLogbookDiagnostics(); // felsökning: loggbokstotaler till Metro-terminalen (bara i dev)
        useTokenQuotaStore.getState().load(); // fire-and-forget — får inte blockera app-starten på nätverk
        // RevenueCat (IAP): konfigurera + synka premium-läget. Fire-and-forget, tyst om native-modulen
        // eller nyckeln saknas (då styr promo/servern premium). Får aldrig blockera eller fälla starten.
        configurePurchases().then(() => refreshEntitlement()).catch(() => {});
        useRegulationStandardStore.getState().load(); // EASA/FAA-val → styr insights hours bank m.m.
        useAiConsentStore.getState().load(); // AI-samtycke (Settings-reglaget + spärren före AI-anrop)
        // Fotokredit för Wikimedia-bilder som sparades innan krediten fanns — i bakgrunden efter starten.
        setTimeout(() => { backfillPhotoCredits().catch(() => {}); }, 8000);
        // Versionskollen (App Store + proxyn) i bakgrunden: på ett segt nät, t.ex. medan en EAS Update hämtas,
        // höll den annars kvar starten i upp till 8 s. "Update available" och "Update required" visas när den är klar.
        checkVersion().catch(() => {});
        const { mode } = useAppModeStore.getState();
        await useThemeStore.getState().applyForMode(mode);
        const onboarded = await getSetting('has_onboarded');
        // Appen startades av en delad flygning (blades://shared-flight?d=…, via AirDrop eller blades-app.com/f):
        // navigeringen nedan ersätter länkens skärm, så den öppnas igen ovanpå dashboarden. När appen redan är igång
        // sköter expo-router länken själv. Gäller även Android-filen (crew), 2026-12-01.
        const openSharedFromLaunch = async () => {
          const first = await Linking.getInitialURL().catch(() => null);
          // En fil som öppnats i Blades (Meddelanden, AirDrop, Filer, services/openFile.ts): öppnas ovanpå startsidan,
          // eller sparas tills onboardingen är klar.
          if (first && isFileUrl(first)) {
            if (!onboarded) { await savePendingOpenFile(first); return; }
            setTimeout(() => router.push(openFileRoute(first) as any), 400);
            return;
          }
          if (!onboarded) return;
          // Appens egen länk eller webblänken https://blades-app.com/f#d=… (universal link, bygge 20/21).
          const share = !!first && (/^blades:\/\/\/?shared-flight\b/i.test(first) || /^https?:\/\/(www\.)?blades-app\.com\/f\b/i.test(first));
          const m = share ? first!.match(/[?&#]d=([^&#]+)/) : null;
          if (m) setTimeout(() => router.push(`/shared-flight?d=${m[1]}` as any), 400);
        };
        // Wait for layout to mount before navigating
        await new Promise(r => setTimeout(r, 500));
        // Nyinstallation/enhetsbyte: finns en iCloud-backup → erbjud att hämta hem allt INNAN onboarding
        // (annars skulle man sätta upp en profil och sedan skriva över den vid restore).
        // Android-filen (constants/crewOnly): alltid crew, ingen iCloud-återställning, ingen Essential.
        if (CREW_ONLY) {
          if (useAppModeStore.getState().mode !== 'crew') await useAppModeStore.getState().setMode('crew');
          router.replace((onboarded ? homeRoute('crew') : '/onboarding') as any);
          await openSharedFromLaunch();
          return;
        }
        if (!onboarded) {
          // Max 6 s: iCloud-nedladdningen kan hänga utan nät (NSFileCoordinator) → onboarding blockeras aldrig.
          const backup = await Promise.race([
            hasRestorableBackup().catch(() => null),
            new Promise<null>((r) => setTimeout(() => r(null), 6000)),
          ]);
          if (backup && await offerICloudRestore(backup)) {
            const m2 = useAppModeStore.getState().mode;
            // Flikarna skickar vidare till Essential om den återställda säkerhetskopian använder den.
            await useAppVariantStore.getState().load();
            router.replace(homeRoute(m2) as any);
            return;
          }
        }
        // Drönarläge → navigera EXPLICIT till drönar-dashboarden. '/(tabs)' löser sig annars
        // till ankaret 'index' (manned, href:null i drönarläge) → svart skärm vid omstart.
        await useAppVariantStore.getState().load();
        const essential = useAppVariantStore.getState().variant === 'essential';
        // Crew har ingen Essential-layout → alltid crew-flikarna.
        const dest = !onboarded ? '/onboarding' : essential && mode !== 'crew' ? '/essential' : homeRoute(mode);
        router.replace(dest as any);
        await openSharedFromLaunch();
      } catch (err: any) {
        // Startfel (oftast DB kunde inte öppnas — korrupt fil eller SQLCipher-nyckel saknas).
        // Visa en recovery-vy i stället för att hänga kvar på splash för alltid.
        console.error('DB init error:', err);
        // Extra kryptering på men nyckeln finns inte på enheten (än) → eget besked (se dbKey.DbKeyMissingError).
        setInitError(err?.code === 'DB_KEY_MISSING' ? 'DB_KEY_MISSING' : String(err?.message ?? err ?? 'Unknown error'));
        setFontsLoaded(true); // så vi lämnar splash-gaten och kan rendera recovery-vyn
      }
    };
    init();
  }, [retryNonce]);

  if (forceUpdate) {
    return (
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <StatusBar style={'light'} />
        <View style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: Colors.primary + '22', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
          <Ionicons name="arrow-up-circle" size={32} color={Colors.primary} />
        </View>
        <Text style={{ fontSize: 22, fontWeight: '800', color: Colors.textPrimary, textAlign: 'center', marginBottom: 8 }}>
          Update required
        </Text>
        <Text style={{ fontSize: 14, color: Colors.textSecondary, textAlign: 'center', lineHeight: 20, marginBottom: 24 }}>
          This version is no longer supported. Update the app to continue.
        </Text>
        <TouchableOpacity
          style={{ backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32 }}
          onPress={() => Linking.openURL(storeUrl)}
          activeOpacity={0.85}
        >
          <Text style={{ color: Colors.textInverse, fontSize: 16, fontWeight: '700' }}>Open App Store</Text>
        </TouchableOpacity>
      </GestureHandlerRootView>
    );
  }

  // Startfel (t.ex. databasen kunde inte öppnas): visa en recovery-vy med "Try again" i stället
  // för att fastna på splash. Datan ligger kvar på enheten — omstart eller iCloud-restore är vägen ut.
  if (initError) {
    return (
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <StatusBar style={'light'} />
        <View style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: Colors.danger + '22', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
          <Ionicons name="warning" size={32} color={Colors.danger} />
        </View>
        <Text style={{ fontSize: 22, fontWeight: '800', color: Colors.textPrimary, textAlign: 'center', marginBottom: 8 }}>
          {initError === 'DB_KEY_MISSING' ? 'Your logbook is locked' : "Couldn't start"}
        </Text>
        <Text style={{ fontSize: 14, color: Colors.textSecondary, textAlign: 'center', lineHeight: 20, marginBottom: 24 }}>
          {initError === 'DB_KEY_MISSING'
            ? "It uses extra encryption, and its key isn't on this iPhone yet. If you use iCloud Keychain, check that it's turned on, wait a minute, then try again. Your data is still on this device."
            : "The app couldn't open your logbook database. Your data is still on this device. Try again, or restart the app. If it keeps failing, you can restore from an iCloud backup after reinstalling."}
        </Text>
        <TouchableOpacity
          style={{ backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32 }}
          onPress={() => setRetryNonce((n) => n + 1)}
          activeOpacity={0.85}
        >
          <Text style={{ color: Colors.textInverse, fontSize: 16, fontWeight: '700' }}>Try again</Text>
        </TouchableOpacity>
      </GestureHandlerRootView>
    );
  }

  // Vänta med att montera navigatorn tills typsnitten registrerats — annars hinner skärmar
  // (dashboardens LED/serif-text m.fl.) renderas med system-fallback och ritas inte om när fonten
  // laddats klart. Native-splashen matchar denna navy-yta → sömlös övergång. fontsLoaded sätts alltid
  // (även om laddningen fallerar) så detta kan aldrig fastna.
  if (!fontsLoaded) {
    return (
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#0A1628', alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar style={'light'} />
        <Image source={require('../assets/logo-splashscreen.png')} style={{ width: 380, height: 380 }} resizeMode="contain" />
      </GestureHandlerRootView>
    );
  }

  return (
    // onTouchStart noterar senaste tryck åt vakten (tar inte över beröringen)
    <GestureHandlerRootView style={{ flex: 1 }} key={theme} onTouchStart={noteInteraction}>
      <StatusBar style={'light'} />
      <ErrorBoundary>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: Colors.surface },
          headerTintColor: Colors.textPrimary,
          headerTitleStyle: { fontWeight: '700' },
          headerBackTitle: '',
          contentStyle: { backgroundColor: Colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="essential/index" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="essential/logbook" options={{ headerShown: false }} />
        <Stack.Screen name="essential/security" options={{ headerShown: false }} />
        <Stack.Screen name="essential/settings" options={{ headerShown: false }} />
        <Stack.Screen name="essential/export-pages" options={{ headerShown: false }} />
        <Stack.Screen name="flight/detail/[id]" options={{ headerShown: false, presentation: tourPresentation }} />
        <Stack.Screen name="milestones/best-week" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="milestones/longest-xc" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="milestones/best-week-map" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="milestones/longest-xc-map" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="stressfactor" options={{ headerShown: false, presentation: 'modal' }} />
        {/* Pilot CV (Export to PDF): push, så att delningsrutan öppnas från en vanlig skärm. */}
        <Stack.Screen name="export-cv" options={{ headerShown: false }} />
        <Stack.Screen name="bulk-edit" options={{ headerShown: false }} />
        {/* Genomskinlig: i pilotläget visas inget här, Log flight öppnas direkt över skärmen man var på. */}
        <Stack.Screen name="shared-flight" options={{ headerShown: false, presentation: 'transparentModal', animation: 'fade' }} />
        <Stack.Screen name="logbook-receive" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        <Stack.Screen name="open-file" options={{ headerShown: false, presentation: 'transparentModal', animation: 'fade' }} />
        {/* Helskärmarna börjar stående och vrids av FullscreenShell när in-toningen är klar (setOptions), så att
            Insights bakom aldrig roterar under toningen. */}
        <Stack.Screen name="projections-full" options={{ headerShown: false, animation: 'fade', animationDuration: 220, gestureEnabled: false, orientation: 'portrait_up' }} />
        <Stack.Screen name="licence-full" options={{ headerShown: false, animation: 'fade', animationDuration: 220, gestureEnabled: false, orientation: 'portrait_up' }} />
        <Stack.Screen name="flight/add" options={{ headerShown: false, presentation: tourPresentation, gestureEnabled: tourGesture }} />
        <Stack.Screen name="flight/review" options={{ title: 'Review OCR data', presentation: 'modal' }} />
        <Stack.Screen name="flight/scan-review" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="import/index" options={{ title: 'Import logbook', presentation: 'modal' }} />
        <Stack.Screen name="import/scan" options={{ title: 'Logbook scan', presentation: 'modal' }} />
        <Stack.Screen name="dev/scan" options={{ title: 'Dev scan logbook', presentation: 'modal' }} />
        <Stack.Screen name="import/scan-book" options={{ title: 'Whole logbook', headerBackTitle: 'Back' }} />
        {/* Ingen orientation här: skärmen vrider sig själv med expo-screen-orientation. Med orientation: 'landscape'
            nekades återgången till stående när kameran stängdes, och appen blev kvar liggande. */}
        <Stack.Screen name="import/scan-camera" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="import/scan-crop" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="import/manual" options={{ title: 'Block import', presentation: tourPresentation }} />
        <Stack.Screen name="import/history" options={{ title: 'Imported data', presentation: tourPresentation }} />
        <Stack.Screen name="drone-import/index" options={{ title: 'Import CSV', presentation: 'modal' }} />
        <Stack.Screen name="drone-import/history" options={{ title: 'Imported data', presentation: tourPresentation }} />
        <Stack.Screen name="drone-import/manual" options={{ title: 'Block import', presentation: tourPresentation }} />
        <Stack.Screen name="photo-sync" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="settings/airport" options={{ title: 'Manage airports', presentation: 'modal' }} />
        <Stack.Screen name="settings/album" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="settings/drones" options={{ title: 'Manage drones', presentation: 'modal' }} />
        <Stack.Screen name="settings/certificates" options={{ title: 'Certificates', presentation: 'modal' }} />
        <Stack.Screen name="currency" options={{ title: 'Current today?', presentation: 'modal' }} />
        <Stack.Screen name="drone-flight/add" options={{ title: 'Log drone flight', presentation: tourPresentation, gestureEnabled: tourGesture }} />
        <Stack.Screen name="drone-flight/[id]" options={{ headerShown: false, presentation: tourPresentation }} />
        <Stack.Screen name="drone-album" options={{ headerShown: false }} />
        {/* Rundturen (crew) öppnar Log flight som push, som pilotens och drönarens: kortet ligger då alltid överst. */}
        <Stack.Screen name="crew-flight/add" options={{ headerShown: false, presentation: tourPresentation, gestureEnabled: tourGesture }} />
        <Stack.Screen name="crew-flight/detail/[id]" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="crew-9line" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="crew-import" options={{ headerShown: false, presentation: 'modal' }} />
        {/* Imported data (= pilotens import/history): Backfill missing hours som undermeny överst, sedan importerna. */}
        <Stack.Screen name="crew-imported" options={{ title: 'Imported data', presentation: 'modal' }} />
        <Stack.Screen name="crew-audit" options={{ title: 'Change log', presentation: 'modal' }} />
        <Stack.Screen name="crew-album" options={{ headerShown: false }} />
        <Stack.Screen name="settings/auditlog" options={{ title: 'Change log', presentation: 'modal' }} />
        <Stack.Screen name="settings/custom-export" options={{ title: 'Custom export', presentation: 'modal' }} />
        <Stack.Screen name="settings/premium" options={{ title: 'Premium', headerShown: false }} />
        {/* Modal som de andra settings-sidorna (dras ned för att stänga). RevenueCats Customer Center och paywall
            visas från rotvyn och syns inte ovanpå ett modalfönster → profilsidan stängs först (SubscriptionPanel closeFirst). */}
        <Stack.Screen name="settings/profile" options={{ title: 'Profile', presentation: 'modal' }} />
        <Stack.Screen name="settings/logbook-books" options={{ title: 'Physical logbooks', presentation: 'modal' }} />
        <Stack.Screen name="settings/icloud" options={{ title: 'iCloud Storage', presentation: 'modal' }} />
        <Stack.Screen name="settings/encryption" options={{ title: 'Encryption', presentation: 'modal' }} />
        <Stack.Screen name="settings/manage-data" options={{ title: 'Manage app data', presentation: 'modal' }} />
        <Stack.Screen name="settings/acknowledgements" options={{ title: 'Acknowledgements', presentation: 'modal' }} />
        <Stack.Screen name="transcribe" options={{ title: 'Transcribe' }} />
        <Stack.Screen name="logbook/index" options={{ headerShown: false }} />
        <Stack.Screen name="logbook/create-custom" options={{ title: 'Create custom logbook' }} />
        <Stack.Screen name="drone-logbook/index" options={{ headerShown: false }} />
        <Stack.Screen name="logbook/fill" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="mode-picker" options={{ headerShown: false }} />
        <Stack.Screen name="wrapped" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      </Stack>
      </ErrorBoundary>
      <ToastHost />
      <SavedFlightNotice />
      <FleetDoneHost />
      <SplashOverlay />
      <SilentUpdates />
      <TourHost />
      <PaywallHost />
      <CoinShopHost />
      <AppLockGate />
    </GestureHandlerRootView>
  );
}
