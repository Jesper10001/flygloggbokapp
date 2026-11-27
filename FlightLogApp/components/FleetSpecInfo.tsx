// Info-knappen på Fleet-korten (användarbeslut 2026-11-27): popup som säger varifrån varje värde kommer (källa,
// ditt eget, AI-uppskattning från smart search eller saknas), att man kan ändra värdena själv med pennan (pilot),
// och vad fälten används till i appen. Delas av pilotens FleetCard och crew-loggbokens typkort.
import { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/colors';
import { GlassDialog, DialogIcon } from './GlassDialog';

export type SpecStatus = 'source' | 'user' | 'ai' | 'missing';
export type SpecRow = { label: string; status: SpecStatus };

const STATUS: Record<SpecStatus, { text: string; color: string }> = {
  source: { text: 'Published source', color: Colors.success },
  user: { text: 'Your value', color: Colors.primary },
  ai: { text: 'AI estimate', color: Colors.warning },
  missing: { text: 'Not available', color: Colors.textMuted },
};

// Vad varje fält används till. Bara det appen faktiskt räknar med; övriga är uppslagsvärden på kortet.
const USES: [string, string][] = [
  ['Cruise', 'Flight time to an airport in Find airport, and the distance you have flown in Wrapped.'],
  ['Consumption', 'Fuel needed for that leg in Find airport.'],
  ['Endurance', 'Log flight asks if a flight longer than this was a hot refuel. Imports flag legs longer than endurance × cruise.'],
  ['VNE, Ceiling, MTOW, Empty, Fuel, Range', 'Shown on the card for reference. They are not used in any calculation.'],
];

export function FleetSpecInfoButton({ rows, editable, uses = USES, accent = Colors.primary, style }: {
  rows: SpecRow[]; editable: boolean; uses?: [string, string][]; accent?: string; style?: ViewStyle;
}) {
  const [open, setOpen] = useState(false);
  const ai = rows.filter((r) => r.status === 'ai').map((r) => r.label);
  const missing = rows.filter((r) => r.status === 'missing').map((r) => r.label);
  const p = { color: Colors.textSecondary, fontSize: 13.5, lineHeight: 20 } as const;
  const b = { color: Colors.textPrimary, fontWeight: '700' as const };
  return (
    <>
      <TouchableOpacity onPress={() => setOpen(true)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="About these values"
        style={[{ width: 28, height: 28, borderRadius: 8, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center' }, style]}>
        <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
      </TouchableOpacity>
      <GlassDialog visible={open} onClose={() => setOpen(false)} icon={<DialogIcon name="information-circle" color={accent} />}
        eyebrow="About these values" title="Where the specs come from" align="left"
        primary={{ label: 'Got it', onPress: () => setOpen(false) }}>
        <ScrollView style={{ alignSelf: 'stretch', maxHeight: 420, marginTop: 10 }} showsVerticalScrollIndicator>
          <Text style={p}>
            {ai.length ? <>Some values were not published anywhere, so smart search <Text style={b}>estimated them with AI</Text>: {ai.join(', ')}. </> : null}
            {missing.length ? <>Not available yet: {missing.join(', ')}. </> : null}
            {!ai.length && !missing.length ? 'Every value on this card has a known origin. ' : null}
            {editable ? <>Tap the <Text style={b}>pencil</Text> to change any value. What you enter is kept, even if the specs are fetched again.</> : null}
          </Text>

          <View style={{ marginTop: 12, gap: 6 }}>
            {rows.map((r) => (
              <View key={r.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: Colors.textPrimary, fontSize: 12.5, fontWeight: '700', width: 98 }}>{r.label}</Text>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: STATUS[r.status].color }} />
                <Text style={{ color: Colors.textSecondary, fontSize: 12.5, flex: 1 }}>{STATUS[r.status].text}</Text>
              </View>
            ))}
          </View>

          <Text style={[p, { marginTop: 16 }]}><Text style={b}>What the app uses them for</Text></Text>
          <View style={{ marginTop: 6, gap: 8 }}>
            {uses.map(([k, v]) => (
              <Text key={k} style={[p, { fontSize: 12.5, lineHeight: 18 }]}><Text style={b}>{k}: </Text>{v}</Text>
            ))}
          </View>
          <Text style={{ color: Colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 14 }}>
            AI estimates can be wrong. Check them against your flight manual before you rely on them.
          </Text>
        </ScrollView>
      </GlassDialog>
    </>
  );
}
