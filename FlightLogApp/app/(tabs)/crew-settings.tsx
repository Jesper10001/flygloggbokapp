// Settings i crew-läget: pilotens byggstenar (components/settings/SettingsUi: hopfällbara sektionsrubriker,
// transparenta kort och rader) och samma rubrik, men bara det crew-loggboken har: import (CSV/Excel), ta bort
// importerade flygningar, export (CSV) och loggboksväljaren (Pilot | Drone | Crew).
// Ingen skanning, inga fysiska böcker och ingen Essential-layout för crew.
import { useCallback, useState } from 'react';
import { View, Text, ScrollView, Alert, LayoutAnimation } from 'react-native';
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

type Section = 'import' | 'export';

export default function CrewSettingsScreen() {
  const router = useRouter();
  const tabSpace = useTabBarSpace();
  const setMode = useAppModeStore((s) => s.setMode);
  const flights = useCrewFlightStore((s) => s.flights);
  const stats = useCrewFlightStore((s) => s.stats);
  const load = useCrewFlightStore((s) => s.load);
  const [imported, setImported] = useState(0);
  const [open, setOpen] = useState<Section | null>(null);
  useFocusEffect(useCallback(() => { load(); getImportedCrewCount().then(setImported).catch(() => {}); }, [load]));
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

      <CollapsibleSectionHeader expanded={open === 'import'} onPress={() => toggle('import')}>Import</CollapsibleSectionHeader>
      {open === 'import' && (
        <Card backgroundColor="transparent" borderColor="transparent">
          <Row icon="document-attach-outline" iconColor={Colors.primary} title="Import CSV/Excel" subtitle="Date, aircraft, time, NVG, rounds, crew …"
            onClick={() => router.push('/crew-import' as any)} separatorColor={Colors.background} />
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

      {/* Loggbok och layout: samma rad och ark som i pilot- och drönarläget. */}
      <ModeToggleRow mode="crew" onConfirmSwitch={switchTo} />

      <Text style={{ color: Colors.textMuted, fontSize: 12, lineHeight: 17, marginHorizontal: 24, marginTop: 14 }}>
        The crew logbook is separate from your pilot and drone logbooks. Its hours never count towards your pilot time.
      </Text>
    </ScrollView>
  );
}
