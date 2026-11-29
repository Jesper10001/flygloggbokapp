// Ändringslogg för crew-loggboken (2026-11-27, = pilotens app/settings/auditlog): varje ändrat fält när en
// crew-flygning sparas om, och raderade flygningar. Läser bara crew_audit_log (db/crew getCrewAuditLog).
import { useCallback, useState } from 'react';
import { View, Text, FlatList, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/colors';
import { getCrewAuditLog, type CrewAuditEntry } from '../db/crew';

// Fältnamn som i Log flight (engelska, som pilotens logg).
const FIELD_LABELS: Record<string, string> = {
  date: 'Date', aircraft_type: 'Type', registration: 'Reg', dep_place: 'Departure', arr_place: 'Arrival', total_time: 'Flight time',
  night: 'Night', nvg: 'NVG', imc: 'Instrument', training: 'Training', pass_kind: 'Kind of flight', formation: 'Formation',
  formation_pos: 'Position', formation_no: 'Formation no.', formation_size: 'Formation size', role: 'Role', seat: 'Seat', crew: 'Crew',
  marksman_rounds: 'Marksman', live_rounds: 'Door gunnery', door_blank: 'Door blank', mks_blank: 'Marksman blank',
  rappels: 'Rappel', fast_ropes: 'Fast rope', ladders: 'Ladder', fries: 'FRIES', hoist_operator: 'Hoist op.', hoist_swimmer: 'Swimmer',
  casevac: 'CASEVAC', medevac: 'MEDEVAC', sling_loads: 'Sling load', bambi_drops: 'Bambi bucket',
  ld_day: 'Land. day', ld_night: 'Land. night', ld_snow_day: 'Snow day', ld_snow_night: 'Snow night', ld_pin_day: 'Pinnacle day', ld_pin_night: 'Pinnacle night',
  t_pax: 'Pax time', t_troop: 'Troops time', t_patrol: 'Patrol time', t_police: 'Police time', t_door: 'Door time', t_mks: 'Marksman time',
  t_rope: 'Rope time', t_medical: 'Medical time', t_sling: 'Sling time', t_bambi: 'Bambi time', day_part: 'Time of day', remarks: 'Remarks', flight: 'Flight',
};

export default function CrewAuditScreen() {
  const [entries, setEntries] = useState<CrewAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  useFocusEffect(useCallback(() => {
    getCrewAuditLog().then(setEntries).catch(() => setEntries([])).finally(() => setLoading(false));
  }, []));

  if (loading) return <View style={st.center}><ActivityIndicator color={Colors.primary} /></View>;
  if (!entries.length) {
    return (
      <View style={st.center}>
        <Ionicons name="document-text-outline" size={40} color={Colors.textMuted} />
        <Text style={st.emptyText}>No changes logged</Text>
        <Text style={st.emptySubtext}>When you edit or delete a crew flight, every change is listed here.</Text>
      </View>
    );
  }
  return (
    <View style={st.container}>
      <FlatList data={entries} keyExtractor={(e) => String(e.id)} renderItem={({ item }) => <Row e={item} />}
        contentContainerStyle={{ padding: 12, paddingBottom: 32 }} ItemSeparatorComponent={() => <View style={{ height: 8 }} />} />
    </View>
  );
}

function Row({ e }: { e: CrewAuditEntry }) {
  const router = useRouter();
  // En raderad import (Imported data) loggas som en rad: titeln = importens beskrivning (2026-11-29).
  const deleted = e.reason === 'Deleted' || e.reason === 'Deleted import';
  const title = e.date
    ? [e.dep_place && e.arr_place ? `${e.dep_place}→${e.arr_place}` : e.aircraft_type, e.date].filter(Boolean).join(' · ')
    : deleted ? (e.old_value || `Flight #${e.flight_id}`) : `Flight #${e.flight_id}`;
  const when = new Date(e.changed_at.replace(' ', 'T') + 'Z').toLocaleString('sv-SE');
  return (
    <View style={st.row}>
      <View style={st.rowHeader}>
        <Text style={[st.rowFlight, { flex: 1 }]} numberOfLines={1}>{title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={st.rowDate}>{when}</Text>
          {e.date ? (
            <TouchableOpacity onPress={() => router.push(`/crew-flight/add?id=${e.flight_id}` as any)} hitSlop={8} accessibilityLabel="Edit flight">
              <Ionicons name="pencil" size={16} color={Colors.primary} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
      {deleted ? (
        <Text style={[st.oldValue, { textDecorationLine: 'none' }]}>{e.reason === 'Deleted import' ? 'Import deleted' : 'Flight deleted'}</Text>
      ) : (
        <View style={st.rowBody}>
          <Text style={st.fieldName}>{FIELD_LABELS[e.field_name] ?? e.field_name}</Text>
          <View style={st.changeRow}>
            <Text style={st.oldValue} numberOfLines={2}>{e.old_value ?? '–'}</Text>
            <Ionicons name="arrow-forward" size={12} color={Colors.textMuted} />
            <Text style={st.newValue} numberOfLines={2}>{e.new_value ?? '–'}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

// Samma mått och färger som pilotens Change log.
const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10, backgroundColor: Colors.background },
  emptyText: { color: Colors.textPrimary, fontSize: 16, fontWeight: '700' },
  emptySubtext: { color: Colors.textSecondary, fontSize: 13, textAlign: 'center' },
  row: { backgroundColor: Colors.card, borderRadius: 10, padding: 12, borderWidth: 1, borderColor: Colors.cardBorder, gap: 6 },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowFlight: { color: Colors.textPrimary, fontSize: 13, fontWeight: '700' },
  rowDate: { color: Colors.textMuted, fontSize: 11 },
  rowBody: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fieldName: { color: Colors.textSecondary, fontSize: 12, width: 96 },
  changeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  oldValue: { color: Colors.danger, fontSize: 12, textDecorationLine: 'line-through', flexShrink: 1 },
  newValue: { color: Colors.success, fontSize: 12, fontWeight: '600', flexShrink: 1 },
});
