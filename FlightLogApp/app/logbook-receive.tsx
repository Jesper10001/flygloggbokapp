// En hel loggbok som någon skickat (2026-12-01, services/logbookShare.ts): först en presentation av loggboken
// (flygningar, timmar, period, flygplanstyper, flygplatser), sedan "Add to my logbook" som sparar den med
// skanningens egen kod, och sist rundturen genom den nya loggboken ("Test user tour", läget 'logbook').
// Bara pilotloggboken; flygningar som redan finns hoppas över.

import { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { FONT_SERIF, FONT_MONO } from '../components/logbook-page/tokens';
import { useAppModeStore } from '../store/appModeStore';
import { useFlightStore } from '../store/flightStore';
import { getFlightCount } from '../db/flights';
import { useLogbookReceiveStore, receiveLogbook, type ReceiveSummary } from '../services/logbookShare';
import { summarize, longDate, hoursText } from '../services/logbookPackage';
import { beginLogbookTour } from '../services/logbookTour';
import { clearIntroTourPending } from '../store/tourStore';

export default function LogbookReceiveScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const pkg = useLogbookReceiveStore((s) => s.pending);
  const mode = useAppModeStore((s) => s.mode);
  const { loadFlights, loadStats } = useFlightStore();
  const sum = useMemo(() => (pkg ? summarize(pkg) : null), [pkg]);
  const [have, setHave] = useState<number | null>(null);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ReceiveSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getFlightCount().then(setHave).catch(() => setHave(null)); }, []);

  const close = () => { useLogbookReceiveStore.getState().setPending(null); router.back(); };
  const add = async () => {
    if (!pkg || busy) return;
    setError(null);
    setBusy({ done: 0, total: pkg.parts.length });
    try {
      const r = await receiveLogbook(pkg, (done, total) => setBusy({ done, total }));
      await Promise.all([loadFlights(), loadStats()]).catch(() => {});
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // Rundturen genom den nya loggboken ersätter Blades introduction efter onboardingen.
      clearIntroTourPending().catch(() => {});
      setResult(r);
    } catch (e: any) {
      setError(e?.message ? `Something went wrong: ${e.message}` : 'Something went wrong. Try again.');
    } finally {
      setBusy(null);
    }
  };
  // Rundturen: tillbaka till dashboarden först, sedan startar den (den byter själv flik).
  const tour = () => {
    useLogbookReceiveStore.getState().setPending(null);
    router.dismissAll?.();
    router.navigate('/(tabs)' as any);
    setTimeout(() => { beginLogbookTour().catch(() => {}); }, 600);
  };
  const toLogbook = () => {
    useLogbookReceiveStore.getState().setPending(null);
    router.dismissAll?.();
    router.navigate('/(tabs)/log?view=list' as any);
  };

  const pilot = mode === 'manned';
  const range = sum?.first && sum?.last ? (sum.first === sum.last ? longDate(sum.first) : `${longDate(sum.first)} – ${longDate(sum.last)}`) : '';

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={s.header}>
        <TouchableOpacity onPress={close} style={s.round} accessibilityRole="button" accessibilityLabel="Close">
          <Ionicons name="close" size={20} color="#DCE9F5" />
        </TouchableOpacity>
      </View>

      {!pkg || !sum ? (
        <View style={s.empty}>
          <Ionicons name="document-outline" size={30} color={Colors.textSecondary} />
          <Text style={s.emptyText}>Open the logbook file again from Settings → Import → Open a shared flight or logbook.</Text>
        </View>
      ) : result ? (
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}>
          <View style={s.doneIcon}><Ionicons name="checkmark" size={30} color="#0A1628" /></View>
          <Text style={s.eyebrow}>ADDED TO YOUR LOGBOOK</Text>
          <Text style={s.title}>{result.saved.toLocaleString('en-US').replace(/,/g, ' ')} {result.saved === 1 ? 'flight' : 'flights'} are in Blades</Text>
          <Text style={s.lead}>
            {result.duplicates ? `${result.duplicates} ${result.duplicates === 1 ? 'was' : 'were'} already in your logbook and ${result.duplicates === 1 ? 'was' : 'were'} skipped. ` : ''}
            {result.types ? `${result.types} aircraft ${result.types === 1 ? 'type was' : 'types were'} added to your fleet; photos and specs come in the background. ` : ''}
            Take a short tour of your new logbook: your flights, your fleet, the airports you have been to and where your flying is heading.
          </Text>
          <TouchableOpacity onPress={tour} style={s.primary} accessibilityRole="button">
            <Ionicons name="play" size={16} color="#0A1628" />
            <Text style={s.primaryText}>Take the tour</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={toLogbook} style={s.secondary} accessibilityRole="button">
            <Text style={s.secondaryText}>Go to my logbook</Text>
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}>
          <Text style={s.eyebrow}>A LOGBOOK FOR YOU</Text>
          <Text style={s.title}>{pkg.title}'s logbook</Text>
          {range ? <Text style={s.range}>{range}</Text> : null}

          <View style={s.grid}>
            <Stat label="FLIGHTS" value={sum.flights.toLocaleString('en-US').replace(/,/g, ' ')} />
            <Stat label="HOURS" value={hoursText(sum.hours)} />
            <Stat label="AIRCRAFT TYPES" value={String(sum.types.length)} />
            <Stat label="AIRPORTS" value={String(sum.airports)} />
          </View>

          {sum.types.length > 0 && (
            <View style={s.card}>
              <Text style={s.cardEyebrow}>MOST FLOWN</Text>
              {sum.types.slice(0, 3).map((t) => (
                <View key={t.type} style={s.typeRow}>
                  <Ionicons name="airplane" size={14} color={Colors.primary} />
                  <Text style={s.typeName}>{t.type}</Text>
                  <Text style={s.typeHours}>{hoursText(t.hours)} h · {t.flights} {t.flights === 1 ? 'flight' : 'flights'}</Text>
                </View>
              ))}
              {sum.topAirport ? (
                <View style={s.typeRow}>
                  <Ionicons name="location" size={14} color={Colors.primary} />
                  <Text style={s.typeName}>{sum.topAirport.code}</Text>
                  <Text style={s.typeHours}>most visited · {sum.topAirport.visits} times</Text>
                </View>
              ) : null}
            </View>
          )}

          <Text style={s.note}>
            {sum.spreads ? `Scanned from ${sum.spreads} ${sum.spreads === 1 ? 'spread' : 'spreads'} of the paper logbook. ` : ''}
            {have ? `You already have ${have.toLocaleString('en-US').replace(/,/g, ' ')} ${have === 1 ? 'flight' : 'flights'} in Blades. Flights that are already there are skipped.` : 'The flights go into your pilot logbook, with the aircraft in your fleet and the logbook format ready for your digital logbook.'}
          </Text>

          {!pilot && (
            <View style={s.warn}>
              <Ionicons name="information-circle-outline" size={18} color={Colors.warning} />
              <Text style={s.warnText}>This is a pilot logbook. Switch to the pilot logbook in Settings, then open the file again.</Text>
            </View>
          )}
          {error ? <Text style={[s.note, { color: Colors.danger }]}>{error}</Text> : null}

          <TouchableOpacity onPress={add} disabled={!pilot || !!busy || sum.flights === 0} style={[s.primary, (!pilot || sum.flights === 0) && { opacity: 0.4 }]} accessibilityRole="button">
            {busy ? <ActivityIndicator color="#0A1628" /> : <Ionicons name="download-outline" size={17} color="#0A1628" />}
            <Text style={s.primaryText}>{busy ? (busy.total > 1 ? `Adding part ${Math.min(busy.total, busy.done + 1)} of ${busy.total}…` : 'Adding…') : 'Add to my logbook'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={close} disabled={!!busy} style={s.secondary} accessibilityRole="button">
            <Text style={s.secondaryText}>Not now</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 6 },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: Colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 14 },
  eyebrow: { fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', letterSpacing: 1.6, color: Colors.primary },
  title: { fontFamily: FONT_SERIF, fontSize: 30, lineHeight: 36, fontWeight: '600', color: Colors.textPrimary },
  range: { fontSize: 14, color: Colors.textSecondary, marginTop: -6 },
  lead: { fontSize: 15, lineHeight: 22, color: '#DCE7F2' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexBasis: '47%', flexGrow: 1, padding: 14, borderRadius: 14, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.cardBorder, gap: 4 },
  statValue: { fontFamily: FONT_SERIF, fontSize: 28, fontWeight: '600', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
  statLabel: { fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.2, color: '#8FA8C0' },
  card: { padding: 14, borderRadius: 14, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.cardBorder, gap: 10 },
  cardEyebrow: { fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.2, color: '#8FA8C0' },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  typeName: { color: Colors.textPrimary, fontSize: 15, fontWeight: '800', minWidth: 72 },
  typeHours: { flex: 1, color: Colors.textSecondary, fontSize: 13 },
  note: { fontSize: 13, lineHeight: 19, color: Colors.textSecondary },
  warn: { flexDirection: 'row', gap: 8, padding: 12, borderRadius: 12, backgroundColor: 'rgba(255,184,48,0.08)', borderWidth: 1, borderColor: 'rgba(255,184,48,0.4)' },
  warnText: { flex: 1, color: Colors.textPrimary, fontSize: 13, lineHeight: 18 },
  primary: { height: 52, borderRadius: 26, backgroundColor: Colors.primary, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  primaryText: { color: '#0A1628', fontSize: 16, fontWeight: '800' },
  secondary: { height: 48, borderRadius: 24, borderWidth: 1, borderColor: Colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: Colors.textPrimary, fontSize: 15, fontWeight: '700' },
  doneIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: Colors.success, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 32 },
  emptyText: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
