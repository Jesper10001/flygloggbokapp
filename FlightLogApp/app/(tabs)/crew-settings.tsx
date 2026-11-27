// Settings i crew-läget: pilotens byggstenar (components/settings/SettingsUi: hopfällbara sektionsrubriker,
// transparenta kort och rader) och samma rubrik, men bara det crew-loggboken har: import (CSV/Excel), ta bort
// importerade flygningar, export (CSV), About (samma rader som drönarens Settings) och loggboksväljaren.
// Ingen skanning, inga fysiska böcker och ingen Essential-layout för crew.
import { useCallback, useState } from 'react';
import { View, Text, ScrollView, Alert, LayoutAnimation, Linking, TouchableOpacity } from 'react-native';
import * as Application from 'expo-application';
import { useRouter, useFocusEffect } from 'expo-router';
import { Colors } from '../../constants/colors';
import { FONT_SERIF } from '../../components/logbook-page/tokens';
import { useTabBarSpace } from '../../components/GlassTabBar';
import { Card, Row, CollapsibleSectionHeader } from '../../components/settings/SettingsUi';
import { ModeToggleRow } from '../../components/settings/ModeToggleRow';
import { useAppModeStore, settingsRoute, type AppMode } from '../../store/appModeStore';
import { useProfileStore, type MainRole, type SubRole } from '../../store/profileStore';
import { getSetting, setSetting } from '../../db/flights';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { deleteImportedCrewFlights, getImportedCrewCount, parseCrew } from '../../db/crew';
import { crewCsvText, shareCrewCsv } from '../../services/crewCsv';
import { fmtHM } from '../../utils/crewStats';
import { useVersionStore } from '../../store/versionStore';
import { useFlightStore } from '../../store/flightStore';
import { refreshEntitlement } from '../../services/purchases';
import { redeemAndApply } from '../../services/promo';
import { useCrewLang } from '../../utils/crewLang';
import { CREW_ONLY } from '../../constants/crewOnly';

type Section = 'general' | 'import' | 'export' | 'about';

export default function CrewSettingsScreen() {
  const router = useRouter();
  const tabSpace = useTabBarSpace();
  const setMode = useAppModeStore((s) => s.setMode);
  const flights = useCrewFlightStore((s) => s.flights);
  const stats = useCrewFlightStore((s) => s.stats);
  const load = useCrewFlightStore((s) => s.load);
  const [imported, setImported] = useState(0);
  const [open, setOpen] = useState<Section | null>(null);
  // Språk (General): bara crew-läget och bara momenten (utils/crewLang), resten av appen är kvar på engelska.
  const sv = useCrewLang((s) => s.sv);
  const setSv = useCrewLang((s) => s.setSv);
  useFocusEffect(useCallback(() => { useCrewLang.getState().load(); }, []));
  useFocusEffect(useCallback(() => { load(); getImportedCrewCount().then(setImported).catch(() => {}); }, [load]));
  const updateAvailable = useVersionStore((s) => s.updateAvailable);
  const appVersion = Application.nativeApplicationVersion ?? '1.0.0';
  // Prenumerationsstatus delas av alla lägen (flightStore), bara för promokoden här.
  const setIsPremium = useFlightStore((s) => s.setIsPremium);
  useFocusEffect(useCallback(() => { useVersionStore.getState().check().catch(() => {}); }, []));
  const checkVersion = () => {
    useVersionStore.getState().check().then(() => {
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
  const toggle = (s: Section) => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setOpen(open === s ? null : s); };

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
    if (!flights.length) { Alert.alert('Nothing to export', 'Your crew logbook has no flights yet.'); return; }
    try { await shareCrewCsv(crewCsvText(flights, parseCrew)); } catch (e: any) { Alert.alert('Export failed', e?.message ?? 'Try again.'); }
  };

  const removeImported = () => {
    Alert.alert(`Remove ${imported} imported flights?`, 'Flights you logged yourself are kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => { await deleteImportedCrewFlights(); await load(); setImported(0); } },
    ]);
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: tabSpace + 40 }}>
      {/* Rubrik: samma som pilotens Settings */}
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text style={{ fontFamily: FONT_SERIF, fontSize: 26, fontWeight: '600', color: Colors.textPrimary }}>Settings</Text>
        <Text style={{ fontSize: 12, color: Colors.textMuted, marginTop: 2 }}>Crew logbook · {stats.flights} flights · {fmtHM(stats.total)} h</Text>
      </View>

      {/* General: språket (samma växel som pilotens Time format-rad) */}
      <CollapsibleSectionHeader expanded={open === 'general'} onPress={() => toggle('general')}>General</CollapsibleSectionHeader>
      {open === 'general' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="language-outline" iconColor={Colors.primary} title="Language" subtitle="Missions, seats and time of day"
            pressable={false} border={false} separatorColor={Colors.background}
            right={
              <View style={{ flexDirection: 'row', backgroundColor: Colors.elevated, borderRadius: 8, padding: 3, gap: 3, borderWidth: 0.5, borderColor: Colors.border, width: 150 }}>
                {([[false, 'English'], [true, 'Svenska']] as const).map(([v, label]) => (
                  <TouchableOpacity key={label} onPress={() => setSv(v)} activeOpacity={0.7} accessibilityRole="radio" accessibilityState={{ selected: sv === v }}
                    accessibilityLabel={v ? 'Svenska' : 'English'}
                    style={{ flex: 1, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 6, alignItems: 'center', backgroundColor: sv === v ? Colors.primary : 'transparent' }}>
                    <Text style={{ color: sv === v ? Colors.textInverse : Colors.textMuted, fontSize: 12, fontWeight: '700' }}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            } />
        </Card>
      )}

      <CollapsibleSectionHeader expanded={open === 'import'} onPress={() => toggle('import')}>Import</CollapsibleSectionHeader>
      {open === 'import' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="document-attach-outline" iconColor={Colors.primary} title="Import CSV/Excel" subtitle="Date, aircraft, time, NVG, rounds, crew …"
            onClick={() => router.push('/crew-import' as any)} separatorColor={Colors.background} />
          {/* Backfill (2026-11-27, som pilotens Imported data): timmar från före loggboken som en klumpsumma per fält. */}
          <Row icon="calculator-outline" iconColor={Colors.primary} title="Backfill missing hours" subtitle="Hours from before your first flight, as a lump sum"
            onClick={() => router.push('/crew-backfill' as any)} separatorColor={Colors.background} />
          <Row icon="trash-outline" iconColor={imported ? Colors.danger : Colors.textMuted} title="Remove imported flights"
            subtitle={imported ? `${imported} flights came from a file` : 'No imported flights'}
            onClick={imported ? removeImported : undefined} border={false} separatorColor={Colors.background} />
        </Card>
      )}

      <CollapsibleSectionHeader expanded={open === 'export'} onPress={() => toggle('export')}>Export</CollapsibleSectionHeader>
      {open === 'export' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="share-outline" iconColor={Colors.primary} title="Export CSV" subtitle="Every crew flight, for Excel or a backup"
            onClick={exportCsv} border={false} separatorColor={Colors.background} />
        </Card>
      )}

      {/* About: samma rader som i drönarens Settings; versionen till höger på rubriken. */}
      <CollapsibleSectionHeader expanded={open === 'about'} onPress={() => toggle('about')}
        right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ fontSize: 13, color: Colors.textMuted, fontFamily: 'Menlo' }}>{appVersion}</Text>{badge}</View>}>About</CollapsibleSectionHeader>
      {open === 'about' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="information-circle-outline" iconColor={Colors.textSecondary} title="Version" subtitle={appVersion} onClick={checkVersion} right={badge} separatorColor={Colors.background} />
          <Row icon="help-buoy-outline" iconColor={Colors.textSecondary} title="Support" subtitle="FAQ and contact form" onClick={() => Linking.openURL('https://blades-app.com/support')} separatorColor={Colors.background} />
          <Row icon="globe-outline" iconColor={Colors.textSecondary} title="blades-app.com" subtitle="News, guides & support" onClick={() => Linking.openURL('https://blades-app.com')} separatorColor={Colors.background} />
          <Row icon="document-text-outline" iconColor={Colors.textSecondary} title="Privacy policy" onClick={() => Linking.openURL('https://blades-app.com/privacy.html')} separatorColor={Colors.background} />
          <Row icon="ribbon-outline" iconColor={Colors.textSecondary} title="Acknowledgements" subtitle="Open data, open-source software & licenses" onClick={() => router.push('/settings/acknowledgements' as any)} separatorColor={Colors.background} />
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

      {/* Loggbok och layout: samma rad och ark som i pilot- och drönarläget. Android-filen har bara crew. */}
      {!CREW_ONLY ? <ModeToggleRow mode="crew" onConfirmSwitch={switchTo} /> : null}

      <Text style={{ color: Colors.textMuted, fontSize: 12, lineHeight: 17, marginHorizontal: 24, marginTop: 14 }}>
        The crew logbook is separate from your pilot and drone logbooks. Its hours never count towards your pilot time.
      </Text>
    </ScrollView>
  );
}
