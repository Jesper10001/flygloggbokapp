// TILLFÄLLIGT (ta bort före release): utvecklarknappar längst ner i Settings (pilot + drönare) som byter underlaget
// till Flight load mot en testpilot (services/devLoadProfiles). Loggboken rörs inte. Gå till dashboarden efter valet.
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/colors';
import { DEV_LOAD_PROFILES, useDevLoadStore } from '../services/devLoadProfiles';

export function DevLoadProfiles() {
  const profile = useDevLoadStore((st) => st.profile);
  const set = useDevLoadStore((st) => st.set);
  const rows = [{ key: null, title: 'Real logbook', sub: 'Flight load from your own flights.' }, ...DEV_LOAD_PROFILES];
  return (
    <View style={s.box}>
      <Text style={s.eyebrow}>DEVELOPER · FLIGHT LOAD TEST PILOTS</Text>
      <Text style={s.note}>Replaces only what Flight load and Stressfactor read. Your logbook is not changed. Resets when the app restarts.</Text>
      {rows.map((r) => {
        const on = profile === r.key;
        return (
          <TouchableOpacity key={r.key ?? 'real'} style={[s.row, on && s.rowOn]} activeOpacity={0.75} onPress={() => set(r.key as any)}
            accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={18} color={on ? Colors.primary : Colors.textSecondary} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.title}>{r.title}</Text>
              <Text style={s.sub}>{r.sub}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  box: { marginHorizontal: 16, marginBottom: 28, padding: 14, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.warning + '80', gap: 8 },
  eyebrow: { color: Colors.warning, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2, fontFamily: 'Menlo' },
  note: { color: Colors.textSecondary, fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 10, backgroundColor: Colors.card },
  rowOn: { borderWidth: 1, borderColor: Colors.primary },
  title: { color: Colors.textPrimary, fontSize: 14, fontWeight: '700' },
  sub: { color: Colors.textSecondary, fontSize: 12, lineHeight: 16 },
});
