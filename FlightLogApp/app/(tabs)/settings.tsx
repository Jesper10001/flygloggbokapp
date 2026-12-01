import { SCAN_OPEN } from '../../store/scanStore';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, ActivityIndicator, TextInput, Switch, Linking, LayoutAnimation, Modal, Pressable, AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useDevUserStore, refreshDevUser } from '../../constants/devTools';
import { useDevShareStore, startShareSession, updateShareSession, endShareSession } from '../../store/devShareStore';
import { pickSharedFile, useLogbookReceiveStore, writeSharePackage, shareLogbookFile, deleteSharePackage } from '../../services/logbookShare';
import { newPackage } from '../../services/logbookPackage';
import { beginLogbookTour } from '../../services/logbookTour';
import { useScanBookStore } from '../../store/scanBookStore';
import * as Location from 'expo-location';
import * as Application from 'expo-application';
import { FONT_SERIF } from '../../components/logbook-page/tokens';
import { useFlightStore } from '../../store/flightStore';
import { useTokenQuotaStore } from '../../store/tokenQuotaStore';
import { coinShopAvailable } from '../../services/coinPacks';
import { UpgradeCard, CoinsCard, type PlanTheme } from '../../components/PlanCoinsSection';
import { CoinInfoDialog } from '../../components/CoinInfoDialog';
import { ExportPagesDialog } from '../../components/ExportPagesDialog';
import { Colors } from '../../constants/colors';
import { FREE_TIER_LIMIT } from '../../constants/easa';
import { exportToCSV } from '../../services/export';
import { exportLogbookPages, getLogbookSpreadCount } from '../../services/logbook/exportPages';
import { exportDroneToCSV } from '../../services/droneExport';
import { getFlightCount } from '../../db/flights';
import { listDigitalBooks } from '../../db/digitalBooks';
import { useTranslation } from '../../hooks/useTranslation';
import { useTimeFormatStore } from '../../store/timeFormatStore';
import { useThemeStore } from '../../store/themeStore';
import { useAppModeStore } from '../../store/appModeStore';
import { useTourStore, beginTour } from '../../store/tourStore';
import { NEW_PAYWALLS } from '../../constants/paywalls';
import { TourPress } from '../../components/TourPress';
import { TourSpot } from '../../components/TourSpot';
import { useToastStore } from '../../components/Toast';
import { usePilotTypeStore } from '../../store/pilotTypeStore';
import { useProfileStore, type SubRole } from '../../store/profileStore';
import { PremiumModal } from '../../components/PremiumModal';
import { refreshEntitlement } from '../../services/purchases';
import { redeemAndApply } from '../../services/promo';
import { PromoRedeemDialog } from '../../components/PromoCodeField';
import { clearDroneRegistryCategories, getDroneFlightCount, listCertificates } from '../../db/drones';
import { getSetting, setSetting } from '../../db/flights';
import { SignatureView, type SignatureData } from '../../components/SignaturePad';
import { ModeToggleRow, IntroductionButton } from '../../components/settings/ModeToggleRow';

import { useSharedFlightStore } from '../../store/sharedFlightStore';
import { useVersionStore } from '../../store/versionStore';
import { useRegulationStandardStore } from '../../store/regulationStandardStore';
import { ICloudSyncRow } from '../../components/settings/ICloudSyncRow';
import { useAppLockStore } from '../../store/appLockStore';
import { useAiConsentStore } from '../../store/aiConsentStore';
import { requestAiConsent } from '../../services/aiConsent';
import { useTabBarSpace } from '../../components/GlassTabBar';
import { SectionHeader, Card, Row, CollapsibleSectionHeader } from '../../components/settings/SettingsUi';
// ── Design components (från Claude Design handoff) ─────────────────────────

function PremiumPill() {
  return (
    <View style={{
      paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6,
      backgroundColor: Colors.gold + '25',
    }}>
      <Text style={{ color: Colors.gold, fontSize: 10, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' }}>
        Premium
      </Text>
    </View>
  );
}

// ── Huvudskärm ─────────────────────────────────────────────────────────────

export default function SettingsScreen() {
  const styles = makeSettingsStyles();
  const router = useRouter();
  const { t } = useTranslation();
  const { timeFormat, setTimeFormat } = useTimeFormatStore();
  const { theme, setTheme } = useThemeStore();
  const { mode: appMode, setMode: setAppMode } = useAppModeStore();
  const { isPremium, isMax, flightCount, manualFlightCount, loadFlights, loadStats, setIsPremium } = useFlightStore();
  const pilotType = usePilotTypeStore((s) => s.pilotType);
  const setPilotType = usePilotTypeStore((s) => s.setPilotType);
  const { standard, setStandard } = useRegulationStandardStore();
  const profile = useProfileStore((s) => s.profile);
  const setProfile = useProfileStore((s) => s.setProfile);
  const [exportingCSV, setExportingCSV] = useState(false);
  const [exportingPages, setExportingPages] = useState(false);
  const [pagesModal, setPagesModal] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);   // kodrutan med det tredelade fältet (components/PromoCodeField)
  const [pagesTotal, setPagesTotal] = useState(0);
  const [pagesChoice, setPagesChoice] = useState<number | 'whole' | 'custom'>(3);
  const [pagesCustom, setPagesCustom] = useState('');
  const [showPremiumModal, setShowPremiumModal] = useState(false);
  const [premiumFeatureName, setPremiumFeatureName] = useState('');
  const [stdOpen, setStdOpen] = useState(false); // regelverks-dropdown (EASA/FAA/CAA/Other)
  const [expandedSection, setExpandedSection] = useState<'logbook' | 'import' | 'export' | 'app' | 'about' | null>(null);
  const [locGranted, setLocGranted] = useState(false);
  const [showCoinInfo, setShowCoinInfo] = useState(false);
  const planTheme: PlanTheme = { card: Colors.card, border: Colors.cardBorder, text: Colors.textPrimary, label: Colors.textSecondary, accent: Colors.primary };
  const appLockEnabled = useAppLockStore((s) => s.enabled);
  const appLockAvailable = useAppLockStore((s) => s.available);
  // Uppdaterings-koll: prenumerera REAKTIVT (så About-badgen dyker upp när App Store-kollen är klar) och
  // kör check() vid fokus (nedan). check() slår mot Apples publika lookup och är strypt till max 1/min.
  const updateAvailable = useVersionStore((s) => s.updateAvailable);
  const appVersion = Application.nativeApplicationVersion ?? '1.0.0';
  // Öppna en viss sektion via param (t.ex. från "Manage app data" → "Export first").
  const { expand } = useLocalSearchParams<{ expand?: string }>();
  // Scrolla fram sektionen när den öppnas via param (bl.a. Blades introduction → Import/App).
  const scrollRef = useRef<ScrollView>(null);
  const tabSpace = useTabBarSpace(); // flytande glas-flikrad täcker botten
  const importSectionY = useRef(0);
  const appSectionY = useRef(0);
  useEffect(() => {
    if (expand === 'export' || expand === 'app' || expand === 'logbook' || expand === 'import') {
      setExpandedSection(expand);
      const y = expand === 'import' ? importSectionY.current : expand === 'app' ? appSectionY.current : 0;
      setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true }), 360);
    } else {
      // Ingen sektion vald (rundturens settings-översikt) → börja högst upp.
      setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: true }), 120);
    }
  }, [expand]);
  // Pilot↔drönare-byte ska ge en REN settings-vy: kollapsa alla sektioner när läget ändras medan sidan
  // ligger kvar monterad (bevarat tab-state). Ref-skydd → körs ej vid första mount (så deep-link-`expand`
  // ovan inte skrivs över).
  const prevAppMode = useRef(appMode);
  useEffect(() => {
    if (prevAppMode.current !== appMode) { prevAppMode.current = appMode; setExpandedSection(null); }
  }, [appMode]);
  const isDrone = appMode === 'drone';
  const isPilot = !isDrone;

  // Profildata — laddas från settings-DB
  const [profileName, setProfileName] = useState('');
  // Import → "Open a shared flight or logbook": en .bladesflight-fil går till flygningens mottagarskärm, en hel
  // loggbok (services/logbookShare.ts) till loggbokens.
  const openSharedFlightFile = async () => {
    const picked = await pickSharedFile().catch(() => null);
    if (!picked) return;   // avbrutet
    if (picked.kind === 'logbook') {
      useLogbookReceiveStore.getState().setPending(picked.pkg);
      router.push('/logbook-receive' as any);
      return;
    }
    const res = picked.res;
    if (res.ok) useSharedFlightStore.getState().setPending(res.payload);
    // En fil som inte går att läsa visas som ett besked på samma skärm.
    router.push((res.ok ? '/shared-flight' : `/shared-flight?problem=${res.reason}`) as any);
  };
  // ── Utvecklarverktygen (bara utvecklarens profil, services/devUser.ts) ──
  const devTools = useDevUserStore((st) => st.dev);
  const shareSess = useDevShareStore((st) => st.session);
  // "Scan a logbook to share": någon annans pappersloggbok skannas till en fil i stället för till den egna loggboken.
  const startShareScan = () => {
    const proj = useScanBookStore.getState().project;
    if (proj && proj.photos.some((ph) => ph.savedIn == null)) {
      Alert.alert('Finish your own scan first', 'Your own logbook scan has spreads left. Finish it or remove it under Import → Logbook scan → Whole logbook, then start the shared one.');
      return;
    }
    Alert.prompt('Whose logbook?', 'The name the file and the receiver see, for example "Anna Berg".', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Start', onPress: async (name?: string) => {
        const sess = await startShareSession(name ?? '');
        await writeSharePackage(sess.id, newPackage(sess.title)).catch(() => {});
        setTimeout(() => router.push('/import/scan-book' as any), 250);
      } },
    ], 'plain-text');
  };
  const shareFileNow = async () => {
    if (!shareSess) return;
    if (!shareSess.flights) { Alert.alert('Nothing in the file yet', 'Scan and save at least one part of the logbook first.'); return; }
    const ok = await shareLogbookFile(shareSess.id).catch(() => false);
    if (!ok) Alert.alert("Couldn't find the file", 'Start a new shared scan.');
  };
  const finishShare = () => {
    if (!shareSess) return;
    Alert.alert('Stop scanning to the file?', `Scans go into your own logbook again. ${shareSess.title}'s file is kept, so you can still share it.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Stop', onPress: () => { updateShareSession({ scanning: false }).catch(() => {}); } },
    ]);
  };
  const deleteShare = () => {
    if (!shareSess) return;
    Alert.alert(`Delete ${shareSess.title}'s file?`, `The ${shareSess.flights} scanned flights are removed from this phone. Copies you have shared are not affected.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteSharePackage(shareSess.id); await endShareSession(); } },
    ]);
  };
  const [signature, setSignature] = useState<SignatureData | null>(null); // pilotsignatur → visas till höger i profilkortet
  const [profileInitials, setProfileInitials] = useState('');
  const [userProfile, setUserProfile] = useState('');
  const [profileCredentials, setProfileCredentials] = useState('');
  const [hasOtherModeData, setHasOtherModeData] = useState(false);
  const [certCount, setCertCount] = useState(0);
  const [certLabels, setCertLabels] = useState('');
  const [additionalProfiles, setAdditionalProfiles] = useState<Array<{ mainRole: string; subRole: string }>>([]);
  // AI-tokenförbrukning (delad store — samma siffra som gate-kollarna i övriga appen)

  useFocusEffect(useCallback(() => {
    refreshDevUser().catch(() => {});
    useRegulationStandardStore.getState().load();
    useTokenQuotaStore.getState().load();
    useFlightStore.getState().loadFlights();
    useVersionStore.getState().check().catch(() => {}); // App Store-koll (strypt 1/min) → About-badge

    Location.getForegroundPermissionsAsync().then((p) => setLocGranted(p.granted)).catch(() => {});
    (async () => {
      const first = (await getSetting('profile_first_name')) ?? '';
      const last = (await getSetting('profile_last_name')) ?? '';
      const initials = (await getSetting('profile_initials')) ?? '';
      const creds = (await getSetting('profile_credentials')) ?? '';
      setProfileName(`${first} ${last}`.trim());
      setProfileInitials(initials || `${first[0] ?? ''}${last[0] ?? ''}`.toUpperCase() || '?');
      setProfileCredentials(creds);
      try { const sg = await getSetting('pilot_signature'); setSignature(sg ? JSON.parse(sg) : null); } catch { setSignature(null); }
      const { profile } = useProfileStore.getState();
      setUserProfile(profile ? t(`profile_${profile.subRole}` as any) : '');
      const otherHasData = isDrone
        ? (await getFlightCount()) > 0
        : (await getDroneFlightCount()) > 0;
      setHasOtherModeData(otherHasData);
      const certs = await listCertificates();
      setCertCount(certs.length);
      const labels = certs.slice(0, 3).map(c => c.cert_type).join(', ');
      setCertLabels(labels + (certs.length > 3 ? ` +${certs.length - 3}` : ''));
      // Load additional profiles
      const addJson = (await getSetting('additional_profiles')) ?? '';
      if (addJson) {
        try {
          setAdditionalProfiles(JSON.parse(addJson));
        } catch {
          setAdditionalProfiles([]);
        }
      }
    })();
  }, []));

  // Platstillstånd ändras i iOS-inställningar (utanför appen) → uppdatera togglen när appen blir aktiv igen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        Location.getForegroundPermissionsAsync().then((p) => setLocGranted(p.granted)).catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  // ── Handlers ──

  const toggleSection = (section: 'logbook' | 'import' | 'export' | 'app' | 'about') => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedSection(expandedSection === section ? null : section);
  };

  // App-lås (Face ID): påslag verifierar biometrik + kräver en lyckad auth innan det aktiveras.
  const toggleAppLock = async (next: boolean) => {
    if (next && !appLockAvailable) {
      Alert.alert('Face ID unavailable', 'Set up Face ID or Touch ID for your device, then try again.');
      return;
    }
    await useAppLockStore.getState().setEnabled(next);
  };

  // AI-samtycke: påslag visar samma dialog som första AI-anropet (användaren ser vad som skickas och till vem);
  // avslag gäller direkt — nästa AI-funktion frågar igen.
  const aiConsent = useAiConsentStore((s) => s.consent);
  useEffect(() => { useAiConsentStore.getState().load(); }, []);
  const toggleAi = async (next: boolean) => {
    if (next) await requestAiConsent();
    else await useAiConsentStore.getState().setConsent('declined');
  };

  // Platstillstånd kan inte slås av inifrån appen (iOS) → begär vid påslag, annars/vid avslag → Inställningar.
  const toggleLocation = async (next: boolean) => {
    try {
      if (next) {
        const cur = await Location.getForegroundPermissionsAsync();
        if (cur.granted) { setLocGranted(true); return; }
        if (cur.canAskAgain) {
          const r = await Location.requestForegroundPermissionsAsync();
          if (r.granted) { setLocGranted(true); return; }
        }
        Linking.openSettings();
      } else {
        Linking.openSettings();
      }
    } catch { /* ignore */ }
  };

  const handleExportCSV = async () => {
    setExportingCSV(true);
    try {
      if (isDrone) await exportDroneToCSV();
      else {
        await exportToCSV(standard === 'other' ? 'easa' : standard); // 'other' → EASA-format i CSV
        Alert.alert(
          'Logbook Exported',
          'Your logbook has been exported as a CSV file with all your data.',
          [{ text: 'OK' }]
        );
      }
    } catch (e: any) { Alert.alert(t('export_failed'), e.message); }
    finally { setExportingCSV(false); }
  };

  const openPagesExport = async () => {
    try {
      const total = await getLogbookSpreadCount();
      if (total === 0) { Alert.alert(t('export_logbook_pages'), t('dlb_export_empty')); return; }
      setPagesTotal(total);
      setPagesChoice(total < 3 ? 'whole' : 3);
      setPagesCustom(String(total));
      setPagesModal(true);
    } catch (e: any) { Alert.alert(t('export_failed'), e.message); }
  };
  // Exporterar antingen ett antal uppslag (3/5/10/custom, aktiv bok) eller HELA en vald bok.
  const doPagesExport = async (mode: number | 'whole', bookId?: number) => {
    setExportingPages(true);
    try {
      const total = await getLogbookSpreadCount(bookId);
      if (total === 0) { Alert.alert(t('export_logbook_pages'), t('dlb_export_empty')); return; }
      const count = mode === 'whole' ? total : Math.max(1, Math.min(mode, total));
      await exportLogbookPages(count, bookId);
    } catch (e: any) { Alert.alert(t('export_failed'), e.message); }
    finally { setExportingPages(false); }
  };
  const runPagesExport = async () => {
    setPagesModal(false);
    if (pagesChoice === 'whole') {
      // Hela loggboken → fråga VILKEN bok bara om det finns flera i appen.
      const books = await listDigitalBooks().catch(() => []);
      if (books.length > 1) {
        Alert.alert(t('export_logbook_pages'), 'Which logbook do you want to export?', [
          ...books.map((b) => ({ text: b.name || `Logbook ${b.id}`, onPress: () => doPagesExport('whole', b.id) })),
          { text: t('cancel'), style: 'cancel' as const },
        ]);
      } else {
        doPagesExport('whole', books[0]?.id);
      }
      return;
    }
    const raw = pagesChoice === 'custom' ? parseInt(pagesCustom || '0', 10) : pagesChoice;
    doPagesExport(Math.max(1, raw || 1));
  };

  const switchPilotType = async (next: 'commercial' | 'military' | 'hobby') => {
    if (next === pilotType) return;
    await setPilotType(next);
  };

  const switchMode = async (target: 'manned' | 'drone') => {
    await setAppMode(target);
    // Navigera EXPLICIT till respektive dashboard, EFTER att layouten re-renderat/remountat
    // (rAF). '/(tabs)' löser sig annars till ankaret 'index' som är href:null i drönarläge → svart.
    const dest = target === 'drone' ? '/(tabs)/drone-dashboard' : '/(tabs)';
    requestAnimationFrame(() => router.replace(dest as any));
  };

  const switchProfile = async (mainRole: 'pilot-manned' | 'pilot-unmanned', subRole: SubRole) => {
    // Save current profile to additional_profiles before switching
    if (profile) {
      // Remove any existing profile from the same mainRole to ensure only one per category
      const currentProfiles = additionalProfiles.filter(
        p => p.mainRole !== profile.mainRole
      );
      const newAdditional = [...currentProfiles, { mainRole: profile.mainRole, subRole: profile.subRole }];
      await setSetting('additional_profiles', JSON.stringify(newAdditional));
      setAdditionalProfiles(newAdditional);
    }

    // Switch to new profile and mode before navigating
    await setProfile({ mainRole, subRole });
    const targetMode = mainRole === 'pilot-unmanned' ? 'drone' : 'manned';
    await setAppMode(targetMode);

    // Stanna kvar på SETTINGS i det nya läget (lättare skärm än dashboarden → mjukare byte; och
    // href:null-ankaret undviks genom att navigera explicit till rätt settings-route).
    const dest = targetMode === 'drone' ? '/(tabs)/drone-settings' : '/(tabs)/settings';
    requestAnimationFrame(() => router.replace(dest as any));
  };

  // ── Render ──

  return (
    <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: tabSpace + 40 }}>
      {/* Header */}
      {/* Header */}
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text style={{ fontFamily: FONT_SERIF, fontSize: 26, fontWeight: '600', color: Colors.textPrimary }}>
          {t('tab_settings')}
        </Text>
      </View>

      {/* ── A. Profilkort ── */}
      {/* Profil + Blades Premium — design "D" (handoff): profilkort + slank guld-strip, gap 10. */}
      <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 10 }}>
        {/* Profil-rad (kort) — nedbantad till ~samma storlek som Blades Premium-stripen (höjd/radie/padding),
            men BEHÅLLER "PROFILE" + namn staplade till vänster och signaturen till höger. */}
        <TouchableOpacity
          style={{ height: 54, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 12,
            backgroundColor: Colors.card, borderRadius: 14, borderWidth: 1, borderColor: Colors.cardBorder }}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Profile, ${profileName || t('your_name')}`}
          onPress={() => router.push('/settings/profile')}
        >
          {signature ? (
            // Med signatur: "PROFILE" + namn staplade till vänster, signaturen till höger.
            <>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 2.2, textTransform: 'uppercase', color: Colors.textSecondary }}>
                  Profile
                </Text>
                <Text style={{ fontSize: 15, fontWeight: '600', color: Colors.textPrimary, marginTop: 2 }} numberOfLines={1}>
                  {profileName || t('your_name')}
                </Text>
              </View>
              <View style={{ maxWidth: 110, overflow: 'hidden', alignItems: 'flex-end' }}>
                <SignatureView data={signature} height={26} color={Colors.textSecondary} />
              </View>
            </>
          ) : (
            // Utan signatur: "PROFILE" till vänster, namnet till höger (fyller signaturens plats).
            <>
              <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 2.2, textTransform: 'uppercase', color: Colors.textSecondary }}>
                Profile
              </Text>
              <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: Colors.textPrimary, textAlign: 'right' }} numberOfLines={1}>
                {profileName || t('your_name')}
              </Text>
            </>
          )}
          <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
        </TouchableOpacity>

        {/* Uppgradering uppåt + Blade coins (components/PlanCoinsSection, samma i drönarläget). Hanteringen av abonnemanget ligger på profilsidan. */}
        <UpgradeCard T={planTheme} />
        <CoinsCard T={planTheme} onInfo={() => setShowCoinInfo(true)} />
      </View>

      {/* ── Fria flygningar-mätare: manuellt loggade flygningar mot gratisgränsen (importerade räknas ej).
          Döljs helt för premium/MAX — där är flygningar obegränsade, så mätaren fyller ingen funktion. ── */}
      {(() => {
        if (isPremium || isMax) return null;
        const used = manualFlightCount;
        const limit = FREE_TIER_LIMIT;
        const left = Math.max(0, limit - used);
        const pct = isPremium ? 100 : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
        return (
          <View style={{ paddingHorizontal: 20, paddingVertical: 10 }}>
            <View style={{ gap: 5 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: Colors.textSecondary }}>Flights logged</Text>
                <Text style={{ fontSize: 12, color: Colors.textSecondary, fontFamily: 'Menlo', fontWeight: '600' }}>
                  {isPremium ? `${used} · ∞` : `${used} / ${limit}`}
                </Text>
              </View>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: Colors.elevated, overflow: 'hidden' }}>
                <View style={{ height: 4, borderRadius: 2, width: `${pct}%`, backgroundColor: Colors.textMuted }} />
              </View>
              <Text style={{ fontSize: 10.5, color: Colors.textMuted }}>
                {isPremium
                  ? 'Premium · unlimited flights'
                  : `${left} more you can add for free`}
              </Text>
            </View>
          </View>
        );
      })()}

      {/* Logbook Wrapped flyttad till Insights (mellan Hours bank och Projections). */}

{/* ── C. Loggbok ── */}
      <CollapsibleSectionHeader expanded={expandedSection === 'logbook'} onPress={() => toggleSection('logbook')}>
        General
      </CollapsibleSectionHeader>
      {expandedSection === 'logbook' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          {/* Drone pilot type selector */}
          {isDrone && (
            <View style={{ paddingHorizontal: 16, paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: 'transparent' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                <Ionicons name="layers-outline" size={18} color={Colors.primary} />
                <Text style={{ fontSize: 15, fontWeight: '600', color: Colors.textPrimary }}>
                  {t('pilot_type_title') ?? 'Pilot Type'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginLeft: 30 }}>
                {(['commercial', 'military', 'hobby'] as const).map((type) => (
                  <TouchableOpacity
                    key={type}
                    onPress={() => switchPilotType(type)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 6,
                      backgroundColor: pilotType === type ? Colors.primary : Colors.elevated,
                      borderWidth: 1,
                      borderColor: pilotType === type ? Colors.primary : Colors.border,
                    }}
                  >
                    <Text style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: pilotType === type ? Colors.textInverse : Colors.textPrimary,
                      textTransform: 'capitalize',
                    }}>
                      {type.charAt(0).toUpperCase() + type.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
          {isDrone && (
            <Row icon="hardware-chip-outline" iconColor={Colors.primary} title={t('manage_drones')} subtitle={t('manage_drones_sub')} onClick={() => router.push('/settings/drones')} separatorColor={Colors.background} />
          )}
          {isPilot && <Row icon="location" iconColor={Colors.info} title={t('manage_airports')} subtitle={t('add_custom_icao')} onClick={() => router.push('/settings/airport')} separatorColor={Colors.background} />}
          {isPilot && <Row icon="images-outline" iconColor={Colors.gold} title={t('flight_album')} subtitle={t('flight_album_sub')} onClick={() => router.push('/settings/album')} separatorColor={Colors.background} />}
          <Row icon="time" iconColor={Colors.primary} title={t('audit_log')} subtitle={t('all_changes_logged')} onClick={() => router.push('/settings/auditlog')} separatorColor={Colors.background} />

          {/* Preferenser (flyttade hit från App security) */}
          <Row icon="time-outline" iconColor={Colors.primary} title={t('time_format')} subtitle={t('time_format_sub')}
            right={
              <View style={styles.toggle}>
                <TouchableOpacity style={[styles.toggleBtn, timeFormat === 'decimal' && styles.toggleBtnActive]} onPress={() => setTimeFormat('decimal')} activeOpacity={0.7}>
                  <Text style={[styles.toggleText, timeFormat === 'decimal' && styles.toggleTextActive]}>1.5</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.toggleBtn, timeFormat === 'hhmm' && styles.toggleBtnActive]} onPress={() => setTimeFormat('hhmm')} activeOpacity={0.7}>
                  <Text style={[styles.toggleText, timeFormat === 'hhmm' && styles.toggleTextActive]}>1:30</Text>
                </TouchableOpacity>
              </View>
            } pressable={false}
            separatorColor={Colors.background}
          />
          {isPilot && (
            <>
              <Row icon="globe-outline" iconColor={Colors.primary} title="Pilot Certification Standard"
                subtitle={standard === 'easa' ? 'EASA (EU)' : standard === 'faa' ? 'FAA (USA)' : standard === 'caa' ? 'CAA (UK)' : 'Other'}
                right={<Ionicons name={stdOpen ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.primary} />}
                onClick={() => setStdOpen((o) => !o)} border={false} separatorColor={Colors.background}
              />
              {stdOpen && (
                <View style={styles.stdOptions}>
                  {([['easa', 'EASA · EU'], ['faa', 'FAA · USA'], ['caa', 'CAA · UK'], ['other', 'Other']] as const).map(([k, label], i) => (
                    <TouchableOpacity key={k} onPress={() => { setStandard(k); setStdOpen(false); }} activeOpacity={0.7}
                      style={[styles.stdOption, i > 0 && { borderTopWidth: 1, borderTopColor: Colors.separator }]}>
                      <Text style={[styles.stdOptionText, standard === k && { color: Colors.primary, fontWeight: '700' }]}>{label}</Text>
                      {standard === k ? <Ionicons name="checkmark" size={16} color={Colors.primary} /> : null}
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </>
          )}
        </Card>
      )}

      {/* ── D. Import ── */}
      <View onLayout={(e) => { importSectionY.current = e.nativeEvent.layout.y; }}>
        <CollapsibleSectionHeader expanded={expandedSection === 'import'} onPress={() => toggleSection('import')} tourPressId="import-section">
          {t('import_section') ?? 'IMPORT'}
        </CollapsibleSectionHeader>
      </View>
      {expandedSection === 'import' && (
        <View>
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row
            icon="document-attach-outline" iconColor={Colors.primary}
            title={t('import_csv_title')}
            subtitle={t('import_csv_sub')}
            onClick={() => router.push('/import')}
            separatorColor={Colors.background}
          />
          {/* Scan logbook images — "coming soon" i riktiga byggen, öppen i dev (SCAN_OPEN). */}
          {isPilot && (SCAN_OPEN ? <Row
            icon="camera-outline" iconColor={Colors.primary}
            title={t('import_scan_title')}
            subtitle="Photograph your paper logbook"
            onClick={() => router.push('/import/scan')}
            separatorColor={Colors.background}
          /> : <Row
            icon="camera-outline" iconColor={Colors.textMuted}
            title={t('import_scan_title')}
            subtitle={t('coming_soon')}
            right={<Text style={styles.soonPill}>SOON</Text>}
            pressable={false}
            separatorColor={Colors.background}
          />)}
          <Row
            icon="create-outline" iconColor={Colors.primary}
            title={t('import_manual_title')}
            subtitle={t('import_manual_sub')}
            onClick={() => router.push('/import/manual')}
            separatorColor={Colors.background}
            tourPressId="import-manual"
          />
          {/* Delad flygning som fil (.bladesflight): samma mottagarskärm som länken från AirDrop. */}
          {isPilot && <Row
            icon="download-outline" iconColor={Colors.primary}
            title="Open a shared flight or logbook"
            subtitle="A flight from your second pilot, or a whole logbook"
            onClick={openSharedFlightFile}
            separatorColor={Colors.background}
          />}
          <Row
            icon="folder-open-outline" iconColor={Colors.primary}
            title="Imported data"
            subtitle="Review and delete your imports"
            onClick={() => router.push('/import/history')}
            border={false}
            separatorColor={Colors.background}
            tourPressId="import-history"
          />
        </Card>
        {/* Blades introduction: stoppet "Bring your hours" lyser upp vägarna in. */}
        <TourSpot id="import-rows" radius={16} inset={2} />
        </View>
      )}

      {/* ── E. Data & Export ── */}
      <CollapsibleSectionHeader expanded={expandedSection === 'export'} onPress={() => toggleSection('export')}>
        {t('export') ?? 'DATA & EXPORT'}
      </CollapsibleSectionHeader>
      {expandedSection === 'export' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          {/* Export to PDF → Pilot CV: ett CV man bygger själv, med totalerna och valfria loggbokssidor. */}
          {isPilot && <Row
            icon="document-text-outline" iconColor={Colors.primary}
            title={t('export_to_pdf')} subtitle="Your pilot CV, with your totals and logbook pages"
            onClick={() => router.push('/export-cv' as any)}
            separatorColor={Colors.background}
          />}
          {isPilot && <Row
            icon="book-outline" iconColor={Colors.primary}
            title={t('export_logbook_pages')} subtitle={t('export_logbook_pages_sub')}
            right={exportingPages ? <ActivityIndicator size="small" color={Colors.primary} /> : undefined}
            onClick={openPagesExport}
            separatorColor={Colors.background}
          />}
          <Row
            icon="cloud-upload-outline" iconColor={Colors.primary}
            title={t('export_to_csv')} subtitle="All of your data, Blades format"
            right={exportingCSV ? <ActivityIndicator size="small" color={Colors.primary} /> : undefined}
            onClick={handleExportCSV}
            separatorColor={Colors.background}
          />
          <Row
            icon="options-outline" iconColor={Colors.primary}
            title={t('custom_csv_title')} subtitle={t('custom_csv_sub')}
            onClick={() => router.push('/settings/custom-export')}
            separatorColor={Colors.background}
          />
        </Card>
      )}

      {/* ── F. App security ── */}
      <View onLayout={(e) => { appSectionY.current = e.nativeEvent.layout.y; }}>
        <CollapsibleSectionHeader expanded={expandedSection === 'app'} onPress={() => toggleSection('app')}>
          Security
        </CollapsibleSectionHeader>
      </View>
      {expandedSection === 'app' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          {/* Säkerhetsposter direkt (ingen extra Security-dropdown). */}
          <Row icon="finger-print-outline" iconColor={Colors.primary} title="Require Face ID to open"
            subtitle={appLockAvailable ? (appLockEnabled ? 'On · Face ID required to open the app' : 'Off') : 'Set up Face ID / Touch ID to enable'}
            right={<Switch value={appLockEnabled} disabled={!appLockAvailable} onValueChange={toggleAppLock} trackColor={{ false: Colors.elevated, true: Colors.primary }} />}
            pressable={false}
            separatorColor={Colors.background}
          />
          <Row icon="location-outline" iconColor={Colors.primary} title="Allow app to show my position"
            subtitle={locGranted ? 'On' : 'Off · used to find nearby airports'}
            right={<Switch value={locGranted} onValueChange={toggleLocation} trackColor={{ false: Colors.elevated, true: Colors.primary }} />}
            pressable={false}
            separatorColor={Colors.background}
          />
          <Row icon="sparkles-outline" iconColor={Colors.primary} title="AI features"
            subtitle={aiConsent === 'granted' ? 'On · scans, imports & look-ups via Anthropic' : "Off · you'll be asked before anything is sent"}
            right={<Switch value={aiConsent === 'granted'} onValueChange={toggleAi} trackColor={{ false: Colors.elevated, true: Colors.primary }} />}
            pressable={false}
            separatorColor={Colors.background}
          />
          <ICloudSyncRow flat />
          <Row icon="lock-closed-outline" iconColor={Colors.primary} title="Encryption"
            subtitle="Protected by iOS · optional AES-256"
            onClick={() => router.push('/settings/encryption')}
            separatorColor={Colors.background}
            tourPressId="app-security"
          />
          <Row icon="folder-open-outline" iconColor={Colors.primary} title="Manage app data"
            subtitle="See your data · delete one logbook at a time"
            onClick={() => router.push('/settings/manage-data')}
            border={false}
            separatorColor={Colors.background}
          />
        </Card>
      )}

      {/* ── G. Om — dropdown som övriga sektioner; app-versionen visas till höger på headern. ── */}
      <CollapsibleSectionHeader
        expanded={expandedSection === 'about'}
        onPress={() => toggleSection('about')}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontSize: 13, color: Colors.textMuted, fontFamily: 'Menlo' }}>{appVersion}</Text>
            {updateAvailable && (
              <View style={{ backgroundColor: Colors.primary + '22', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                <Text style={{ fontSize: 9, fontWeight: '700', color: Colors.primary }}>{t('update_available')}</Text>
              </View>
            )}
          </View>
        }
      >
        {t('about')}
      </CollapsibleSectionHeader>
      {expandedSection === 'about' && (
      <Card backgroundColor="transparent" borderColor="transparent">
        <Row icon="information-circle-outline" iconColor={Colors.textSecondary} title={t('version')} subtitle={appVersion} separatorColor={Colors.background}
          right={
            updateAvailable ? (
              <View style={{ backgroundColor: Colors.primary + '22', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                <Text style={{ fontSize: 9, fontWeight: '700', color: Colors.primary }}>{t('update_available')}</Text>
              </View>
            ) : undefined
          }
          onClick={() => {
            // Kör en färsk koll (strypt 1/min) och agera på resultatet.
            useVersionStore.getState().check().catch(() => {}).then(() => {
              if (useVersionStore.getState().updateAvailable) {
                Alert.alert(t('update_available'), t('update_available_sub'), [
                  { text: t('cancel'), style: 'cancel' },
                  { text: 'App Store', onPress: () => Linking.openURL(useVersionStore.getState().storeUrl) },
                ]);
              } else {
                Alert.alert(t('version'), t('version_up_to_date') ?? 'You are on the latest version.');
              }
            });
          }}
        />
        {/* Supportsidan på hemsidan (FAQ + formulär som når supportinkorgen), inte ett mejl. */}
        <Row icon="help-buoy-outline" iconColor={Colors.textSecondary} title={t('support')} subtitle="FAQ and contact form" separatorColor={Colors.background}
          onClick={() => Linking.openURL('https://blades-app.com/support')}
        />
        <Row icon="globe-outline" iconColor={Colors.textSecondary} title="blades-app.com" separatorColor={Colors.background}
          subtitle={t('website_sub')}
          onClick={() => Linking.openURL('https://blades-app.com')}
        />
        <Row icon="document-text-outline" iconColor={Colors.textSecondary} title={t('privacy_policy')} separatorColor={Colors.background}
          onClick={() => Linking.openURL('https://blades-app.com/privacy.html')}
        />
        <Row icon="ribbon-outline" iconColor={Colors.textSecondary} title="Acknowledgements" subtitle="Open data, open-source software & licenses" separatorColor={Colors.background}
          onClick={() => router.push('/settings/acknowledgements')}
        />
        <Row icon="pricetag-outline" iconColor={Colors.textSecondary} title="Redeem promo code" border={false}
          onLongPress={() => {
            Alert.alert('Remove promo access?', 'This removes promo-based Blades Premium from this device. You can redeem a code again anytime.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Remove', style: 'destructive', onPress: async () => {
                await setSetting('promo_premium', '0').catch(() => {});
                setIsPremium(false);
                refreshEntitlement().catch(() => {}); // återställer till ev. riktigt RevenueCat-köp
                Alert.alert('Promo removed', 'Promo Premium has been removed from this device.');
              } },
            ]);
          }}
          onClick={() => setPromoOpen(true)}
        />
      </Card>
      )}

      {/* Loggbok och layout: kort som visar vad man använder + ark för att byta (Pilot|Drone, Full|Essential). */}
      <ModeToggleRow
        mode={isDrone ? 'drone' : 'manned'}
        onConfirmSwitch={(target) => {
          // Crew rör inte profilen: bara läget byts, och Settings i crew-läget öppnas.
          if (target === 'crew') {
            setAppMode('crew').then(() => requestAnimationFrame(() => router.replace('/(tabs)/crew-settings' as any)));
            return;
          }
          if (target === 'drone') {
            const ex = additionalProfiles.find(p => p.mainRole === 'pilot-unmanned');
            switchProfile('pilot-unmanned', (ex?.subRole as SubRole) ?? 'commercial');
          } else {
            const ex = additionalProfiles.find(p => p.mainRole === 'pilot-manned');
            switchProfile('pilot-manned', (ex?.subRole as SubRole) ?? 'fixed');
          }
        }}
      />

      {/* Blades introduction — centrerad pillerknapp (design C2). */}
      <IntroductionButton onPress={() => beginTour(isDrone ? 'drone' : 'pilot')} />
      <View style={{ marginTop: 6, marginBottom: devTools ? 10 : 28, alignItems: 'center' }}>
      </View>

      {/* Utvecklarverktyg, bara för utvecklarens profil (services/devUser.ts): Dev scan logbook, Scan a logbook to
          share, Test user tour och Replay onboarding. */}
      {devTools && (
        <View style={styles.devBox}>
          <Text style={styles.devEyebrow}>DEVELOPER · ONLY ON YOUR PROFILE</Text>
          <TouchableOpacity style={styles.devRow} onPress={() => router.push('/dev/scan' as any)} accessibilityRole="button">
            <Ionicons name="scan-outline" size={18} color={Colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.devTitle}>Dev scan logbook</Text>
              <Text style={styles.devSub}>Scan without saving, then rate it and send the report.</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
          <View style={styles.devLine} />
          {/* Scan a logbook to share: skanna en testanvändares loggbok till en fil och skicka den. */}
          {!shareSess ? (
            <TouchableOpacity style={styles.devRow} onPress={startShareScan} accessibilityRole="button">
              <Ionicons name="share-outline" size={18} color={Colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.devTitle}>Scan a logbook to share</Text>
                <Text style={styles.devSub}>Scan someone's whole paper logbook into a file instead of your own logbook, then send it to them.</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          ) : (
            <View style={[styles.devRow, { alignItems: 'flex-start' }]}>
              <Ionicons name="share-outline" size={18} color={Colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, gap: 8 }}>
                <View>
                  <Text style={styles.devTitle}>{shareSess.title}'s logbook</Text>
                  <Text style={styles.devSub}>
                    {shareSess.flights} {shareSess.flights === 1 ? 'flight' : 'flights'} from {shareSess.parts} {shareSess.parts === 1 ? 'part' : 'parts'} in the file. {shareSess.scanning ? 'Scans go into this file, not your logbook.' : 'Scans go into your own logbook again.'}
                  </Text>
                </View>
                <View style={styles.devActions}>
                  <TouchableOpacity style={styles.devChip} accessibilityRole="button"
                    onPress={() => { if (!shareSess.scanning) updateShareSession({ scanning: true }).catch(() => {}); router.push('/import/scan-book' as any); }}>
                    <Text style={styles.devChipText}>{shareSess.scanning ? 'Scan more' : 'Scan to the file again'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.devChip, styles.devChipMain]} onPress={shareFileNow} accessibilityRole="button">
                    <Text style={[styles.devChipText, { color: '#0A1628' }]}>Share the file</Text>
                  </TouchableOpacity>
                  {shareSess.scanning ? (
                    <TouchableOpacity style={styles.devChip} onPress={finishShare} accessibilityRole="button">
                      <Text style={styles.devChipText}>Stop</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity style={styles.devChip} onPress={deleteShare} accessibilityRole="button">
                    <Text style={[styles.devChipText, { color: Colors.danger }]}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
          <View style={styles.devLine} />
          {/* Test user tour: rundturen som den som tar emot en loggbok får, på din egen loggbok. */}
          <TouchableOpacity style={styles.devRow} onPress={() => { beginLogbookTour().catch(() => {}); }} accessibilityRole="button">
            <Ionicons name="map-outline" size={18} color={Colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.devTitle}>Test user tour</Text>
              <Text style={styles.devSub}>The tour someone gets after receiving a logbook, run on your own logbook.</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
          <View style={styles.devLine} />
          <TouchableOpacity style={styles.devRow} onPress={() => router.push('/onboarding?preview=1' as any)} accessibilityRole="button">
            <Ionicons name="play-back-outline" size={18} color={Colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.devTitle}>Replay onboarding</Text>
              <Text style={styles.devSub}>See the onboarding as a new user does. Nothing is saved.</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>
      )}


      {/* Blade-coins — förklarande popup */}
      <CoinInfoDialog visible={showCoinInfo} onClose={() => setShowCoinInfo(false)} shopHint={(isPremium || isMax) && coinShopAvailable()} />

      <PremiumModal visible={showPremiumModal} onClose={() => setShowPremiumModal(false)} feature={premiumFeatureName} />

      {/* ── Export logbook pages: välj antal siduppslag ── */}
      <ExportPagesDialog
        visible={pagesModal}
        onClose={() => setPagesModal(false)}
        choice={pagesChoice}
        onChoice={setPagesChoice}
        custom={pagesCustom}
        onCustom={setPagesCustom}
        total={pagesTotal}
        onExport={runPagesExport}
        text={{ title: t('export_logbook_pages'), choose: t('dlb_export_choose'), whole: 'Whole logbook', customPages: 'Custom pages', of: t('dlb_export_max'), note: t('dlb_export_note'), exportBtn: t('dlb_export_btn') }}
      />

      <PromoRedeemDialog visible={promoOpen} onClose={() => setPromoOpen(false)} />
    </ScrollView>
  );
}

// ── Switch mode-knapp ──────────────────────────────────────────────────────


// ── Styles ──────────────────────────────────────────────────────────────────

function makeSettingsStyles() { return StyleSheet.create({
  devActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  devChip: { height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: Colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  devChipMain: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  devChipText: { color: Colors.textPrimary, fontSize: 13, fontWeight: '700' },
  devBox: { marginHorizontal: 16, marginBottom: 28, paddingTop: 12, paddingHorizontal: 14, paddingBottom: 4, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.cardBorder, backgroundColor: 'rgba(255,255,255,0.03)' },
  devEyebrow: { color: Colors.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 1.3, marginBottom: 2 },
  devRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 44 },
  devTitle: { color: Colors.textPrimary, fontSize: 15, fontWeight: '700' },
  devSub: { color: Colors.textSecondary, fontSize: 12.5, lineHeight: 17, marginTop: 1 },
  devLine: { height: 0.5, backgroundColor: Colors.border },
  toggle: {
    flexDirection: 'row', backgroundColor: Colors.elevated,
    borderRadius: 8, padding: 3, gap: 3,
    borderWidth: 0.5, borderColor: Colors.border, width: 150,
  },
  toggleBtn: {
    flex: 1, paddingVertical: 6, paddingHorizontal: 4,
    borderRadius: 6, alignItems: 'center', justifyContent: 'center',
  },
  toggleBtnActive: { backgroundColor: Colors.primary },
  toggleText: { color: Colors.textMuted, fontSize: 12, fontWeight: '700' },
  toggleTextActive: { color: Colors.textInverse },
  // Regelverks-dropdown (ersätter toggeln): utfällbar lista under raden.
  stdOptions: { marginHorizontal: 16, marginBottom: 12, backgroundColor: Colors.elevated, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
  stdOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 14 },
  stdOptionText: { color: Colors.textPrimary, fontSize: 14, fontWeight: '500' },
  soonPill: { fontSize: 9, fontWeight: '700', letterSpacing: 0.8, color: Colors.textMuted, borderWidth: 1, borderColor: Colors.cardBorder, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 3, overflow: 'hidden' },
}); }
