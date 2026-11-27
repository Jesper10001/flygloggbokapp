// Import av crew-flygningar från CSV eller Excel (services/crewCsv.ts). Flöde: välj fil → se vad som hittades
// (antal flygningar, period, timmar, NVG, skott, vilka kolumner som känns igen) → Import. Inget sparas före Import.
// Flygningar som redan finns (samma datum, typ och tid på minuten) hoppas över, så samma fil kan importeras två gånger.
import { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { FONT_MONO } from '../components/logbook-page/tokens';
import { FONT_LED7 } from '../components/logflight/tokens';
import { parseCrewCsv, pickCrewFile, type CrewCsvResult } from '../services/crewCsv';
import { getCrewFlights, insertCrewFlights, type CrewFlightInput } from '../db/crew';
import { useCrewFlightStore } from '../store/crewFlightStore';
import { fmtHM } from '../utils/crewStats';

const FIELD_LABEL: Record<string, string> = {
  date: 'Date', aircraft_type: 'Aircraft type', registration: 'Registration', total_time: 'Flight time', night: 'Night', nvg: 'NVG',
  training: 'Training', formation: 'Formation', formation_pos: 'Lead / wing', role: 'Role', seat: 'Seat', marksman_rounds: 'Marksman rounds',
  live_rounds: 'Door gunnery rounds', rappels: 'Rappels', fast_ropes: 'Fast ropes', ladders: 'Ladder', fries: 'FRIES', hoist_operator: 'Hoists (operator)', hoist_swimmer: 'Hoists (rescue swimmer)', casevac: 'CASEVAC patients', medevac: 'MEDEVAC patients', sling_loads: 'Sling load drops', bambi_drops: 'Bambi bucket drops', crew_names: 'Crew', remarks: 'Remarks',
};
const key = (f: { date: string; aircraft_type: string; total_time: number }) => `${f.date}|${(f.aircraft_type || '').toUpperCase()}|${Math.round((f.total_time || 0) * 60)}`;

export default function CrewImportScreen() {
  const router = useRouter();
  const reload = useCrewFlightStore((s) => s.load);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const [res, setRes] = useState<(CrewCsvResult & { fresh: CrewFlightInput[]; dups: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);

  const pick = async () => {
    setError(null); setDone(null);
    try {
      const f = await pickCrewFile();
      if (!f) return;
      setBusy(true);
      const parsed = parseCrewCsv(f.text);
      const existing = new Set((await getCrewFlights()).map(key));
      const fresh = parsed.rows.filter((r) => !existing.has(key(r)));
      setFile(f.name);
      setRes({ ...parsed, fresh, dups: parsed.rows.length - fresh.length });
      if (!parsed.rows.length) setError('No flights found. The file needs at least a date column and a flight time column.');
    } catch (e: any) {
      setError(e?.message ?? 'The file could not be read.');
    } finally { setBusy(false); }
  };

  const doImport = async () => {
    if (!res?.fresh.length) return;
    setBusy(true);
    try {
      const n = await insertCrewFlights(res.fresh);
      await reload();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setDone(n);
    } catch (e: any) {
      setError(e?.message ?? 'Import failed.');
    } finally { setBusy(false); }
  };

  const rows = res?.fresh ?? [];
  const dates = rows.map((r) => r.date).sort();
  const sum = (k: keyof CrewFlightInput) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      <View style={st.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={12} style={{ position: 'absolute', left: 16, bottom: 12 }} accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={Colors.textSecondary} />
        </TouchableOpacity>
        <Text style={st.title}>Import crew flights</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
        {done != null ? (
          <View style={[st.card, { alignItems: 'center', gap: 10, paddingVertical: 26 }]}>
            <Ionicons name="checkmark-circle" size={44} color={Colors.success} />
            <Text style={{ fontFamily: 'Georgia', fontSize: 22, fontWeight: '700', color: Colors.textPrimary }}>{done} flights imported</Text>
            <Text style={{ color: Colors.textSecondary, fontSize: 13, textAlign: 'center' }}>They are in your crew logbook now. You can remove them again under Settings → Remove imported flights.</Text>
            <TouchableOpacity style={st.primary} onPress={() => { router.back(); setTimeout(() => router.push('/(tabs)/crew-log' as any), 250); }}>
              <Text style={st.primaryText}>Open logbook</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={[st.card, { gap: 10 }]}>
              <Text style={st.lead}>Bring the hours you already have. A CSV or Excel file with one flight per row works, with column names in English or Swedish.</Text>
              <Text style={st.small}>Needed: <Text style={st.em}>Date</Text> and <Text style={st.em}>Flight time</Text> (1:25 or 1.4). Recognised too: Aircraft, Registration, Night, NVG, Formation, Lead/Wing, Role, Seat, Marksman, Door gunnery, Rappel, Fast rope, Ladder, FRIES, Hoist operator, Rescue swimmer, CASEVAC, MEDEVAC, Sling load, Bambi bucket, Crew, Remarks. Other columns are kept in remarks.</Text>
              <TouchableOpacity style={st.pick} onPress={pick} disabled={busy} activeOpacity={0.85}>
                {busy ? <ActivityIndicator color={Colors.primary} /> : <Ionicons name="document-attach-outline" size={20} color={Colors.primary} />}
                <Text style={st.pickText}>{file ? 'Choose another file' : 'Choose file'}</Text>
              </TouchableOpacity>
              {file ? <Text style={[st.small, { textAlign: 'center' }]}>{file}</Text> : null}
            </View>

            {error ? (
              <View style={[st.card, { borderColor: Colors.warning + '66', backgroundColor: Colors.warning + '12' }]}>
                <Text style={{ color: Colors.warning, fontSize: 13, lineHeight: 18 }}>{error}</Text>
              </View>
            ) : null}

            {res && res.rows.length > 0 && (
              <>
                <View style={st.card}>
                  <Text style={st.cap}>FOUND IN THE FILE</Text>
                  <View style={{ flexDirection: 'row', marginTop: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={st.big}>{rows.length}</Text>
                      <Text style={st.cap8}>NEW FLIGHTS</Text>
                    </View>
                    <View style={{ flex: 1, alignItems: 'flex-end' }}>
                      <Text style={st.big}>{fmtHM(sum('total_time'))}</Text>
                      <Text style={st.cap8}>HOURS</Text>
                    </View>
                  </View>
                  {dates.length ? <Text style={[st.small, { marginTop: 8 }]}>{dates[0]} – {dates[dates.length - 1]}</Text> : null}
                  <View style={st.strip}>
                    {[['NVG', fmtHM(sum('nvg'))], ['NIGHT', fmtHM(sum('night'))], ['ROUNDS', String(sum('marksman_rounds') + sum('live_rounds'))], ['FORMATION', String(sum('formation'))]].map(([l, v], i) => (
                      <View key={l} style={[st.cell, i > 0 && { borderLeftWidth: 1, borderLeftColor: Colors.separator }]}>
                        <Text style={{ fontFamily: FONT_LED7, fontSize: 14, fontWeight: '800', color: Colors.textPrimary }}>{v}</Text>
                        <Text style={st.cap8}>{l}</Text>
                      </View>
                    ))}
                  </View>
                  {res.dups > 0 ? <Text style={[st.small, { marginTop: 8 }]}>{res.dups} flights are already in your logbook and are skipped.</Text> : null}
                  {res.skipped > 0 ? <Text style={[st.small, { marginTop: 4 }]}>{res.skipped} rows have no date or no flight time and are skipped.</Text> : null}
                </View>

                <View style={st.card}>
                  <Text style={st.cap}>COLUMNS</Text>
                  {res.columns.map((c) => (
                    <View key={c.header} style={st.colRow}>
                      <Text style={st.colHead} numberOfLines={1}>{c.header}</Text>
                      <Ionicons name="arrow-forward" size={12} color={Colors.textMuted} />
                      <Text style={[st.colField, c.field === 'remarks' && !FIELD_LABEL[c.header] && { color: Colors.textMuted }]} numberOfLines={1}>{FIELD_LABEL[c.field] ?? c.field}</Text>
                    </View>
                  ))}
                </View>

                <TouchableOpacity style={[st.primary, !rows.length && { opacity: 0.45 }]} onPress={doImport} disabled={busy || !rows.length} activeOpacity={0.85}>
                  <Text style={st.primaryText}>{rows.length ? `Import ${rows.length} flights` : 'Nothing new to import'}</Text>
                </TouchableOpacity>
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  header: { paddingTop: Platform.OS === 'ios' ? 18 : 8, paddingBottom: 12, alignItems: 'center', justifyContent: 'flex-end', backgroundColor: Colors.surface, borderBottomWidth: 0.5, borderBottomColor: Colors.separator, minHeight: 56 },
  title: { fontFamily: 'Georgia', fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
  card: { backgroundColor: Colors.surface, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, padding: 14 },
  lead: { color: Colors.textPrimary, fontSize: 14, lineHeight: 20 },
  small: { color: Colors.textSecondary, fontSize: 12, lineHeight: 17 },
  em: { color: Colors.textPrimary, fontWeight: '700' },
  pick: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: Colors.primary + '66', backgroundColor: Colors.primary + '14', marginTop: 4 },
  pickText: { color: Colors.primary, fontSize: 15, fontWeight: '700' },
  cap: { fontFamily: FONT_MONO, fontSize: 9, fontWeight: '700', letterSpacing: 1.2, color: Colors.textSecondary },
  cap8: { fontFamily: FONT_MONO, fontSize: 8, fontWeight: '700', letterSpacing: 1, color: Colors.textMuted },
  big: { fontFamily: FONT_LED7, fontSize: 28, fontWeight: '800', color: Colors.primary },
  strip: { flexDirection: 'row', marginTop: 12, borderTopWidth: 1, borderTopColor: Colors.separator },
  cell: { flex: 1, alignItems: 'center', paddingTop: 9, gap: 2 },
  colRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: 0.5, borderBottomColor: Colors.separator },
  colHead: { flex: 1, color: Colors.textPrimary, fontSize: 13, fontFamily: FONT_MONO },
  colField: { flex: 1, color: Colors.primary, fontSize: 13, fontWeight: '600', textAlign: 'right' },
  primary: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 15, alignSelf: 'stretch' },
  primaryText: { color: Colors.textInverse, fontSize: 16, fontWeight: '700' },
});
