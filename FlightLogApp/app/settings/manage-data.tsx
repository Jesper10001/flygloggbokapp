// "Manage app data": vad som finns i varje loggbok och radering av EN loggbok i taget (2026-11-27, användarbeslut):
// pilot, drönare och crew var för sig, aldrig alla tre på en gång. En radering rör aldrig profilen, inställningarna
// eller onboardingen, så man stannar kvar här med de andra loggböckerna orörda. Det som delas (profil, egna platser)
// visas för sig och raderas inte. Android-filen (CREW_ONLY) visar bara crew-loggboken.
import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { getUserDataInventory, type DataInventory, type LogbookPart } from '../../db/appData';
import { wipeLogbook } from '../../services/wipeData';
import { useFlightStore } from '../../store/flightStore';
import { useDroneFlightStore } from '../../store/droneFlightStore';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { useToastStore } from '../../components/Toast';
import { useICloudStore } from '../../store/icloudStore';
import { settingsRoute } from '../../store/appModeStore';
import { CREW_ONLY } from '../../constants/crewOnly';

type Part = { key: LogbookPart; title: string; icon: keyof typeof Ionicons.glyphMap; rows: { label: string; value: number }[]; flights: number; noun: string };

function partsOf(inv: DataInventory): Part[] {
  const all: Part[] = [
    {
      key: 'pilot', title: 'Pilot logbook', icon: 'airplane-outline', flights: inv.flights, noun: 'pilot flights',
      rows: [
        { label: 'Flights', value: inv.flights },
        { label: 'Aircraft', value: inv.aircraft },
        { label: 'Logbooks', value: inv.logbooks },
        { label: 'Custom export templates', value: inv.templates },
        { label: 'Flights with photos & videos', value: inv.mediaPilot },
      ],
    },
    {
      key: 'drone', title: 'Drone logbook', icon: 'hardware-chip-outline', flights: inv.droneFlights, noun: 'drone flights',
      rows: [
        { label: 'Flights', value: inv.droneFlights },
        { label: 'Drones', value: inv.drones },
        { label: 'Certificates', value: inv.certificates },
        { label: 'Logbooks', value: inv.droneBooks },
        { label: 'Flights with photos & videos', value: inv.mediaDrone },
      ],
    },
    {
      key: 'crew', title: 'Crew logbook', icon: 'people-outline', flights: inv.crewFlights, noun: 'crew flights',
      rows: [
        { label: 'Flights', value: inv.crewFlights },
        { label: 'Aircraft', value: inv.crewAircraft },
        { label: 'Flights with photos & videos', value: inv.mediaCrew },
      ],
    },
  ];
  return CREW_ONLY ? all.filter((p) => p.key === 'crew') : all;
}

export default function ManageDataScreen() {
  const router = useRouter();
  const [inv, setInv] = useState<DataInventory | null>(null);
  const [busy, setBusy] = useState<LogbookPart | null>(null);
  const refresh = useCallback(() => getUserDataInventory().then(setInv).catch(() => setInv(null)), []);
  useEffect(() => { refresh(); }, [refresh]);

  const doWipe = async (p: Part) => {
    setBusy(p.key);
    try {
      await wipeLogbook(p.key);
      // Bara den raderade loggbokens minnes-state laddas om; de andra rörs inte.
      if (p.key === 'pilot') { try { await useFlightStore.getState().loadFlights(); await useFlightStore.getState().loadStats(); } catch { /* ignore */ } }
      if (p.key === 'drone') { try { await useDroneFlightStore.getState().loadFlights(); await useDroneFlightStore.getState().loadStats(); } catch { /* ignore */ } }
      if (p.key === 'crew') { try { await useCrewFlightStore.getState().load(); } catch { /* ignore */ } }
      await refresh();
      // iCloud-backupen tas om direkt (annars låg den raderade loggboken kvar i molnet till nästa backup).
      try { const ic = useICloudStore.getState(); if (ic.enabled) ic.backupNow().catch(() => {}); } catch { /* ignore */ }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      try { useToastStore.getState().show(`${p.title} deleted`); } catch { /* ignore */ }
    } catch (e: any) {
      Alert.alert('Could not delete', e?.message ?? 'Something went wrong. Please try again.');
    } finally { setBusy(null); }
  };

  const confirmFinal = (p: Part) => {
    Alert.alert(
      `Delete ${p.flights.toLocaleString('en-US')} ${p.noun}?`,
      `The ${p.title.toLowerCase()} is erased on this device and in your iCloud backup. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: `Delete ${p.title.toLowerCase()}`, style: 'destructive', onPress: () => doWipe(p) },
      ],
    );
  };

  const onDelete = (p: Part) => {
    const what = p.rows.filter((r) => r.value > 0 && !r.label.startsWith('Flights with')).map((r) => `${r.value.toLocaleString('en-US')} ${r.label.toLowerCase()}`).join(', ');
    const others = (['pilot', 'drone', 'crew'] as LogbookPart[]).filter((k) => k !== p.key && !(CREW_ONLY && k !== 'crew'));
    Alert.alert(
      `Delete the ${p.title.toLowerCase()}?`,
      `This permanently deletes ${what || 'everything in it'}, with their photos and videos.${others.length ? ` Your ${others.join(' and ')} logbook${others.length > 1 ? 's' : ''}, profile and settings are not touched.` : ' Your profile and settings are not touched.'}\n\nWould you like to export it first?`,
      [
        { text: 'Cancel', style: 'cancel' },
        // Till Settings i loggbokens eget läge, med Export utfälld.
        { text: 'Export first', onPress: () => router.replace({ pathname: settingsRoute(p.key === 'pilot' ? 'manned' : p.key) as any, params: { expand: 'export' } }) },
        { text: 'Delete without exporting', style: 'destructive', onPress: () => confirmFinal(p) },
      ],
    );
  };

  const parts = inv ? partsOf(inv) : [];

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.hero}>
          <View style={s.heroBadge}><Ionicons name="folder-open-outline" size={24} color={Colors.primary} /></View>
          <Text style={s.heroTitle}>Your data</Text>
          <Text style={s.heroSub}>Everything you've entered into Blades, stored on this device. Each logbook can be deleted on its own.</Text>
        </View>

        {inv == null ? (
          <View style={[s.card, { padding: 24, alignItems: 'center' }]}><ActivityIndicator color={Colors.primary} /></View>
        ) : parts.map((p) => {
          const empty = p.rows.every((r) => r.value === 0);
          return (
            <View key={p.key} style={{ gap: 8 }}>
              <View style={s.sectionHead}>
                <Ionicons name={p.icon} size={14} color={Colors.textMuted} />
                <Text style={s.sectionTitle}>{p.title.toUpperCase()}</Text>
              </View>
              <View style={s.card}>
                {p.rows.map((r) => (
                  <View key={r.label} style={s.row}>
                    <Text style={s.rowLabel}>{r.label}</Text>
                    <Text style={[s.rowValue, r.value === 0 && { color: Colors.textMuted }]}>{r.value.toLocaleString('en-US')}</Text>
                  </View>
                ))}
                <TouchableOpacity style={[s.deleteRow, (empty || busy != null) && { opacity: 0.45 }]} onPress={() => onDelete(p)} disabled={empty || busy != null}
                  activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`Delete the ${p.title.toLowerCase()}`}>
                  {busy === p.key ? <ActivityIndicator color={Colors.danger} /> : (
                    <>
                      <Ionicons name="trash-outline" size={16} color={Colors.danger} />
                      <Text style={s.deleteText}>{empty ? `${p.title} is empty` : `Delete ${p.title.toLowerCase()}`}</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          );
        })}

        {inv ? (
          <View style={{ gap: 8 }}>
            <View style={s.sectionHead}>
              <Ionicons name="link-outline" size={14} color={Colors.textMuted} />
              <Text style={s.sectionTitle}>{CREW_ONLY ? 'KEPT WHEN YOU DELETE' : 'SHARED BY ALL LOGBOOKS'}</Text>
            </View>
            <View style={s.card}>
              <View style={s.row}>
                <Text style={s.rowLabel}>Profile</Text>
                <Text style={[s.rowValue, { fontFamily: undefined, fontWeight: '600' }]} numberOfLines={1}>{inv.profileName || '—'}</Text>
              </View>
              <View style={[s.row, { borderBottomWidth: 0 }]}>
                <Text style={s.rowLabel}>Custom / off-airport places</Text>
                <Text style={[s.rowValue, inv.customPlaces === 0 && { color: Colors.textMuted }]}>{inv.customPlaces.toLocaleString('en-US')}</Text>
              </View>
            </View>
            <Text style={s.note}>Your profile, settings and places stay when you delete a logbook. Promo codes are tied to your device on our server and are not affected.</Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 20, paddingBottom: 48, gap: 18 },
  hero: { alignItems: 'center', gap: 8, marginBottom: 2, paddingHorizontal: 8 },
  heroBadge: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: Colors.primary + '1A',
    borderWidth: 1, borderColor: Colors.primary + '44', alignItems: 'center', justifyContent: 'center',
  },
  heroTitle: { fontFamily: 'Georgia', fontSize: 23, fontWeight: '400', color: Colors.textPrimary },
  heroSub: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', lineHeight: 19 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 1, color: Colors.textMuted },
  card: { backgroundColor: Colors.card, borderRadius: 16, borderWidth: 1, borderColor: Colors.cardBorder, overflow: 'hidden' },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingVertical: 13, paddingHorizontal: 16, borderBottomWidth: 0.5, borderBottomColor: Colors.separator,
  },
  rowLabel: { fontSize: 14, color: Colors.textPrimary },
  rowValue: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Menlo', flexShrink: 1, textAlign: 'right' },
  deleteRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, backgroundColor: Colors.danger + '12' },
  deleteText: { color: Colors.danger, fontSize: 14.5, fontWeight: '800' },
  note: { fontSize: 11.5, color: Colors.textMuted, lineHeight: 16, paddingHorizontal: 4 },
});
