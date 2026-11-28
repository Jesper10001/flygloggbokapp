// Settings i crew-läget — TVILLING till pilotens (app/(tabs)/settings.tsx) och drönarens Settings (2026-11-27,
// användarbeslut: "i princip exakt likadant, minus det som inte behövs"). Samma rubrik, profilkort, Upgrade- och
// Blade coins-kort, samma hopfällbara sektioner (General, Import, Export, Security, About) med samma rader och
// samma loggboksväljare. Crew-anpassat:
//   General  — Flight album (crew-album), Change log (crew_audit_log), Language (bara crew-momenten).
//   Import   — Import CSV/Excel (även Flygtidsuppföljning), Backfill missing hours, Imported data (ta bort).
//   Export   — Export CSV (alla crew-flygningar).
//   Security — samma rader som pilot/drönare (Face ID, position, AI, iCloud, kryptering, Manage app data).
// Utelämnat: gratisgränsens mätare (crew har ingen gräns), Time format (crew visar alltid h:mm), pilotcertifikat,
// skanning, loggbokssidor/CV och delade flygningar. Blades introduction (2026-11-28) startas längst ner, som hos piloten.
// Android-filen (CREW_ONLY): inga köp, ingen iCloud, ingen promokod och ingen loggboksväljare.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, Alert, LayoutAnimation, Linking, TouchableOpacity, Switch, ActivityIndicator, AppState, StyleSheet } from 'react-native';
import * as Application from 'expo-application';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Colors } from '../../constants/colors';
import { FONT_SERIF } from '../../components/logbook-page/tokens';
import { useTabBarSpace } from '../../components/GlassTabBar';
import { Card, Row, CollapsibleSectionHeader } from '../../components/settings/SettingsUi';
import { ModeToggleRow, IntroductionButton } from '../../components/settings/ModeToggleRow';
import { ICloudSyncRow } from '../../components/settings/ICloudSyncRow';
import { UpgradeCard, CoinsCard, type PlanTheme } from '../../components/PlanCoinsSection';
import { CoinInfoDialog } from '../../components/CoinInfoDialog';
import { SignatureView, type SignatureData } from '../../components/SignaturePad';
import { useAppModeStore, settingsRoute, type AppMode } from '../../store/appModeStore';
import { useProfileStore, type MainRole, type SubRole } from '../../store/profileStore';
import { getSetting, setSetting } from '../../db/flights';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { deleteImportedCrewFlights, getImportedCrewCount, parseCrew } from '../../db/crew';
import { crewCsvText, shareCrewCsv } from '../../services/crewCsv';
import { useVersionStore } from '../../store/versionStore';
import { useFlightStore } from '../../store/flightStore';
import { useTokenQuotaStore } from '../../store/tokenQuotaStore';
import { coinShopAvailable } from '../../services/coinPacks';
import { refreshEntitlement } from '../../services/purchases';
import { redeemAndApply } from '../../services/promo';
import { useAppLockStore } from '../../store/appLockStore';
import { useAiConsentStore } from '../../store/aiConsentStore';
import { requestAiConsent } from '../../services/aiConsent';
import { useCrewLang } from '../../utils/crewLang';
import { CREW_ONLY, BIOMETRIC, BIOMETRIC_TITLE } from '../../constants/crewOnly';
import { TourSpot } from '../../components/TourSpot';
import { beginTour } from '../../store/tourStore';

type Section = 'logbook' | 'import' | 'export' | 'app' | 'about';

export default function CrewSettingsScreen() {
  const router = useRouter();
  const tabSpace = useTabBarSpace();
  const appMode = useAppModeStore((s) => s.mode);
  const setMode = useAppModeStore((s) => s.setMode);
  const flights = useCrewFlightStore((s) => s.flights);
  const load = useCrewFlightStore((s) => s.load);
  const { isPremium, isMax, setIsPremium } = useFlightStore();
  const [imported, setImported] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [expanded, setExpanded] = useState<Section | null>(null);
  const [showCoinInfo, setShowCoinInfo] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [signature, setSignature] = useState<SignatureData | null>(null);
  const [locGranted, setLocGranted] = useState(false);
  const planTheme: PlanTheme = { card: Colors.card, border: Colors.cardBorder, text: Colors.textPrimary, label: Colors.textSecondary, accent: Colors.primary };
  const appLockEnabled = useAppLockStore((s) => s.enabled);
  const appLockAvailable = useAppLockStore((s) => s.available);
  const updateAvailable = useVersionStore((s) => s.updateAvailable);
  const appVersion = Application.nativeApplicationVersion ?? '1.0.0';
  // Språk (General): bara crew-läget och bara momenten (utils/crewLang), resten av appen är kvar på engelska.
  const sv = useCrewLang((s) => s.sv);
  const setSv = useCrewLang((s) => s.setSv);

  // Öppna + scrolla fram en sektion via param (t.ex. Manage app data → "Export first"), som pilotens Settings.
  const { expand, t: expandNonce } = useLocalSearchParams<{ expand?: string; t?: string }>();
  const scrollRef = useRef<ScrollView>(null);
  const importSectionY = useRef(0);
  const appSectionY = useRef(0);
  useEffect(() => {
    if (expand === 'export' || expand === 'app' || expand === 'logbook' || expand === 'import') {
      setExpanded(expand);
      const y = expand === 'import' ? importSectionY.current : expand === 'app' ? appSectionY.current : 0;
      setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true }), 360);
    }
  }, [expand, expandNonce]); // nonce: rundturen kan öppna samma sektion igen
  // Lägesbyte medan sidan ligger kvar monterad → alla sektioner stängda (= pilot/drönare).
  const prevAppMode = useRef(appMode);
  useEffect(() => { if (prevAppMode.current !== appMode) { prevAppMode.current = appMode; setExpanded(null); } }, [appMode]);

  useFocusEffect(useCallback(() => {
    useCrewLang.getState().load();
    useTokenQuotaStore.getState().load();
    useVersionStore.getState().check().catch(() => {}); // App Store-koll (strypt 1/min) → About-badge
    load();
    getImportedCrewCount().then(setImported).catch(() => {});
    Location.getForegroundPermissionsAsync().then((p) => setLocGranted(p.granted)).catch(() => {});
    (async () => {
      const first = (await getSetting('profile_first_name')) ?? '';
      const last = (await getSetting('profile_last_name')) ?? '';
      setProfileName(`${first} ${last}`.trim());
      try { const sg = await getSetting('pilot_signature'); setSignature(sg ? JSON.parse(sg) : null); } catch { setSignature(null); }
    })().catch(() => {});
  }, [load]));

  // Platstillstånd ändras utanför appen → uppdatera växeln när appen blir aktiv igen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') Location.getForegroundPermissionsAsync().then((p) => setLocGranted(p.granted)).catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const toggleSection = (s: Section) => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setExpanded(expanded === s ? null : s); };

  // ── Security (= pilotens) ──
  const toggleAppLock = async (next: boolean) => {
    if (next && !appLockAvailable) { Alert.alert(`${BIOMETRIC_TITLE} unavailable`, CREW_ONLY ? 'Set up a fingerprint or face unlock on your device, then try again.' : 'Set up Face ID or Touch ID for your device, then try again.'); return; }
    await useAppLockStore.getState().setEnabled(next);
  };
  const aiConsent = useAiConsentStore((s) => s.consent);
  useEffect(() => { useAiConsentStore.getState().load(); }, []);
  const toggleAi = async (next: boolean) => {
    if (next) await requestAiConsent();
    else await useAiConsentStore.getState().setConsent('declined');
  };
  const toggleLocation = async (next: boolean) => {
    try {
      if (next) {
        const cur = await Location.getForegroundPermissionsAsync();
        if (cur.granted) { setLocGranted(true); return; }
        if (cur.canAskAgain) { const r = await Location.requestForegroundPermissionsAsync(); if (r.granted) { setLocGranted(true); return; } }
        Linking.openSettings();
      } else Linking.openSettings();
    } catch { /* ignore */ }
  };

  // Crew-läget rör inte profilen (pilot eller drönare). Byter man härifrån till den loggbok profilen inte gäller
  // byts profilen som i pilotens Settings: den sparade profilen för det läget, annars standard (fixed/commercial).
  const switchTo = async (target: AppMode) => {
    if (target !== 'crew') {
      const want: MainRole = target === 'drone' ? 'pilot-unmanned' : 'pilot-manned';
      const cur = useProfileStore.getState().profile;
      if (cur && cur.mainRole !== want) {
        let extra: { mainRole: string; subRole: string }[] = [];
        try { extra = JSON.parse((await getSetting('additional_profiles')) || '[]'); } catch { extra = []; }
        const saved = extra.find((p) => p.mainRole === want);
        const rest = extra.filter((p) => p.mainRole !== cur.mainRole && p.mainRole !== want);
        await setSetting('additional_profiles', JSON.stringify([...rest, { mainRole: cur.mainRole, subRole: cur.subRole }]));
        await useProfileStore.getState().setProfile({ mainRole: want, subRole: (saved?.subRole as SubRole) ?? (want === 'pilot-unmanned' ? 'commercial' : 'fixed') });
      }
    }
    await setMode(target);
    // Stanna på Settings i det nya läget (som pilot/drönare gör), explicit route så det dolda ankaret undviks.
    requestAnimationFrame(() => router.replace(settingsRoute(target) as any));
  };

  const exportCsv = async () => {
    if (exporting) return;
    if (!flights.length) { Alert.alert('Nothing to export', 'Your crew logbook has no flights yet.'); return; }
    setExporting(true);
    try { await shareCrewCsv(crewCsvText(flights, parseCrew)); }
    catch (e: any) { Alert.alert('Export failed', e?.message ?? 'Try again.'); }
    finally { setExporting(false); }
  };

  const openImported = () => {
    if (!imported) { Alert.alert('Imported data', 'No crew flights have been imported from a file yet.'); return; }
    Alert.alert('Imported data', `${imported} crew ${imported === 1 ? 'flight came' : 'flights came'} from a file. Flights you logged yourself and your previous experience are kept if you remove them.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: `Remove ${imported} imported`, style: 'destructive', onPress: async () => { await deleteImportedCrewFlights(); await load(); setImported(0); } },
    ]);
  };

  const checkVersion = () => {
    useVersionStore.getState().check().catch(() => {}).then(() => {
      const vs = useVersionStore.getState();
      if (vs.updateAvailable) {
        Alert.alert('Update available', 'A new version is available.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'App Store', onPress: () => Linking.openURL(vs.storeUrl) },
        ]);
      } else Alert.alert('Version', 'You are on the latest version.');
    });
  };
  const badge = updateAvailable ? (
    <View style={{ backgroundColor: Colors.primary + '22', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
      <Text style={{ fontSize: 9, fontWeight: '700', color: Colors.primary }}>Update available</Text>
    </View>
  ) : undefined;

  return (
    <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: tabSpace + 40 }}>
      {/* Header (= pilotens) */}
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text style={{ fontFamily: FONT_SERIF, fontSize: 26, fontWeight: '600', color: Colors.textPrimary }}>Settings</Text>
      </View>

      {/* ── A. Profilkort + Upgrade + Blade coins (= pilotens design "D"). Coins används av smart search i Fleet. ── */}
      <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 10 }}>
        <TouchableOpacity
          style={{ height: 54, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 12,
            backgroundColor: Colors.card, borderRadius: 14, borderWidth: 1, borderColor: Colors.cardBorder }}
          activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Profile, ${profileName || 'Your name'}`}
          onPress={() => router.push('/settings/profile')}>
          {signature ? (
            <>
              <View style={{ flex: 1 }}>
                <Text style={st.profileLbl}>Profile</Text>
                <Text style={{ fontSize: 15, fontWeight: '600', color: Colors.textPrimary, marginTop: 2 }} numberOfLines={1}>{profileName || 'Your name'}</Text>
              </View>
              <View style={{ maxWidth: 110, overflow: 'hidden', alignItems: 'flex-end' }}>
                <SignatureView data={signature} height={26} color={Colors.textSecondary} />
              </View>
            </>
          ) : (
            <>
              <Text style={st.profileLbl}>Profile</Text>
              <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: Colors.textPrimary, textAlign: 'right' }} numberOfLines={1}>{profileName || 'Your name'}</Text>
            </>
          )}
          <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
        </TouchableOpacity>
        {!CREW_ONLY ? (
          <>
            <UpgradeCard T={planTheme} />
            <CoinsCard T={planTheme} onInfo={() => setShowCoinInfo(true)} />
          </>
        ) : null}
      </View>

      {/* ── C. General ── */}
      <CollapsibleSectionHeader expanded={expanded === 'logbook'} onPress={() => toggleSection('logbook')}>General</CollapsibleSectionHeader>
      {expanded === 'logbook' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="images-outline" iconColor={Colors.gold} title="Flight album" subtitle="Photos & videos from your crew flights"
            onClick={() => router.push('/crew-album' as any)} separatorColor={Colors.background} />
          <Row icon="time" iconColor={Colors.primary} title="Audit log" subtitle="All changes logged"
            onClick={() => router.push('/crew-audit' as any)} separatorColor={Colors.background} />
          {/* Språket: samma växel som pilotens Time format-rad */}
          <Row icon="language-outline" iconColor={Colors.primary} title="Language" subtitle="Missions, seats and Log flight"
            pressable={false} border={false} separatorColor={Colors.background}
            right={
              <View style={st.toggle}>
                {([[false, 'English'], [true, 'Svenska']] as const).map(([v, label]) => (
                  <TouchableOpacity key={label} onPress={() => setSv(v)} activeOpacity={0.7} accessibilityRole="radio" accessibilityState={{ selected: sv === v }}
                    style={[st.toggleBtn, sv === v && { backgroundColor: Colors.primary }]}>
                    <Text style={[st.toggleText, sv === v && { color: Colors.textInverse }]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            } />
        </Card>
      )}

      {/* ── D. Import ── */}
      <View onLayout={(e) => { importSectionY.current = e.nativeEvent.layout.y; }}>
        <CollapsibleSectionHeader expanded={expanded === 'import'} onPress={() => toggleSection('import')}>Import</CollapsibleSectionHeader>
      </View>
      {expanded === 'import' && (
        <View>
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="document-attach-outline" iconColor={Colors.primary} title="Import CSV or Excel" subtitle="Your flight hours, also Flygtidsuppföljning"
            onClick={() => router.push('/crew-import' as any)} separatorColor={Colors.background} />
          <Row icon="create-outline" iconColor={Colors.primary} title="Backfill missing hours" subtitle="Hours from before your first flight"
            onClick={() => router.push('/crew-backfill' as any)} separatorColor={Colors.background} />
          <Row icon="folder-open-outline" iconColor={Colors.primary} title="Imported data"
            subtitle={imported ? `${imported} ${imported === 1 ? 'flight' : 'flights'} from a file · review and delete` : 'Review and delete your imports'}
            onClick={openImported} border={false} separatorColor={Colors.background} />
        </Card>
        <TourSpot id="import-rows" radius={16} inset={2} />
        </View>
      )}

      {/* ── E. Export ── */}
      <CollapsibleSectionHeader expanded={expanded === 'export'} onPress={() => toggleSection('export')}>Export</CollapsibleSectionHeader>
      {expanded === 'export' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="cloud-upload-outline" iconColor={Colors.primary} title="Export CSV"
            subtitle={flights.length ? `All of your crew data, Blades format` : 'No flights yet'}
            right={exporting ? <ActivityIndicator size="small" color={Colors.primary} /> : undefined}
            onClick={exportCsv} border={false} separatorColor={Colors.background} />
        </Card>
      )}

      {/* ── F. Security (= pilotens) ── */}
      <View onLayout={(e) => { appSectionY.current = e.nativeEvent.layout.y; }}>
        <CollapsibleSectionHeader expanded={expanded === 'app'} onPress={() => toggleSection('app')}>Security</CollapsibleSectionHeader>
      </View>
      {expanded === 'app' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="finger-print-outline" iconColor={Colors.primary} title={`Require ${BIOMETRIC} to open`}
            subtitle={appLockAvailable ? (appLockEnabled ? `On · ${BIOMETRIC} required to open the app` : 'Off') : (CREW_ONLY ? 'Set up a fingerprint or face unlock to enable' : 'Set up Face ID / Touch ID to enable')}
            right={<Switch value={appLockEnabled} disabled={!appLockAvailable} onValueChange={toggleAppLock} trackColor={{ false: Colors.elevated, true: Colors.primary }} />}
            pressable={false} separatorColor={Colors.background} />
          <Row icon="location-outline" iconColor={Colors.primary} title="Allow app to show my position"
            subtitle={locGranted ? 'On' : 'Off · used to find nearby airports'}
            right={<Switch value={locGranted} onValueChange={toggleLocation} trackColor={{ false: Colors.elevated, true: Colors.primary }} />}
            pressable={false} separatorColor={Colors.background} />
          <Row icon="sparkles-outline" iconColor={Colors.primary} title="AI features"
            subtitle={aiConsent === 'granted' ? 'On · aircraft look-ups via Anthropic' : "Off · you'll be asked before anything is sent"}
            right={<Switch value={aiConsent === 'granted'} onValueChange={toggleAi} trackColor={{ false: Colors.elevated, true: Colors.primary }} />}
            pressable={false} separatorColor={Colors.background} />
          {!CREW_ONLY ? <ICloudSyncRow flat /> : null}
          <Row icon="lock-closed-outline" iconColor={Colors.primary} title="Encryption" subtitle="Protected by iOS · optional AES-256"
            onClick={() => router.push('/settings/encryption')} separatorColor={Colors.background} />
          <Row icon="folder-open-outline" iconColor={Colors.primary} title="Manage app data" subtitle="See your data · delete one logbook at a time"
            onClick={() => router.push('/settings/manage-data')} border={false} separatorColor={Colors.background} />
        </Card>
      )}

      {/* ── G. About (= pilotens): versionen till höger på rubriken ── */}
      <CollapsibleSectionHeader expanded={expanded === 'about'} onPress={() => toggleSection('about')}
        right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ fontSize: 13, color: Colors.textMuted, fontFamily: 'Menlo' }}>{appVersion}</Text>{badge}</View>}>About</CollapsibleSectionHeader>
      {expanded === 'about' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="information-circle-outline" iconColor={Colors.textSecondary} title="Version" subtitle={appVersion} onClick={checkVersion} right={badge} separatorColor={Colors.background} />
          <Row icon="help-buoy-outline" iconColor={Colors.textSecondary} title="Support" subtitle="FAQ and contact form" onClick={() => Linking.openURL('https://blades-app.com/support')} separatorColor={Colors.background} />
          <Row icon="globe-outline" iconColor={Colors.textSecondary} title="blades-app.com" subtitle="News, guides & support" onClick={() => Linking.openURL('https://blades-app.com')} separatorColor={Colors.background} />
          <Row icon="document-text-outline" iconColor={Colors.textSecondary} title="Privacy policy" onClick={() => Linking.openURL('https://blades-app.com/privacy.html')} separatorColor={Colors.background} />
          <Row icon="ribbon-outline" iconColor={Colors.textSecondary} title="Acknowledgements" subtitle="Open data, open-source software & licenses"
            onClick={() => router.push('/settings/acknowledgements' as any)} border={CREW_ONLY ? false : true} separatorColor={Colors.background} />
          {/* Promokoden använder Alert.prompt, som bara finns på iOS: döljs i Android-filen. */}
          {!CREW_ONLY ? (
            <Row icon="pricetag-outline" iconColor={Colors.textSecondary} title="Redeem promo code" border={false} separatorColor={Colors.background}
              onLongPress={() => {
                Alert.alert('Remove promo access?', 'This removes promo-based Blades Premium from this device. You can redeem a code again anytime.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: async () => {
                    await setSetting('promo_premium', '0').catch(() => {});
                    setIsPremium(false);
                    refreshEntitlement().catch(() => {});
                    Alert.alert('Promo removed', 'Promo Premium has been removed from this device.');
                  } },
                ]);
              }}
              onClick={() => {
                Alert.prompt('Redeem promo code', 'Enter your code for Blades Premium, Blades Max or Blade coins.', async (code?: string) => {
                  const c = (code ?? '').trim();
                  if (!c) return;
                  const res = await redeemAndApply(c);
                  Alert.alert(res.title, res.body);
                }, 'plain-text');
              }} />
          ) : null}
        </Card>
      )}

      {/* Loggbok och layout: samma kort och ark som i pilot- och drönarläget. Android-filen har bara crew. */}
      {!CREW_ONLY ? <ModeToggleRow mode="crew" onConfirmSwitch={switchTo} /> : null}
      {/* Blades introduction för crew (= pilotens och drönarens knapp) */}
      <IntroductionButton onPress={() => beginTour('crew')} />
      <View style={{ height: 34 }} />

      {/* Blade coins — förklarande popup (= pilotens) */}
      <CoinInfoDialog visible={showCoinInfo} onClose={() => setShowCoinInfo(false)} shopHint={(isPremium || isMax) && coinShopAvailable()} />
    </ScrollView>
  );
}

// = pilotens makeSettingsStyles (toggle) och profilkortets etikett.
const st = StyleSheet.create({
  profileLbl: { fontSize: 11, fontWeight: '700', letterSpacing: 2.2, textTransform: 'uppercase', color: Colors.textSecondary },
  toggle: { flexDirection: 'row', backgroundColor: Colors.elevated, borderRadius: 8, padding: 3, gap: 3, borderWidth: 0.5, borderColor: Colors.border, width: 150 },
  toggleBtn: { flex: 1, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  toggleText: { color: Colors.textMuted, fontSize: 12, fontWeight: '700' },
});
