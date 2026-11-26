// "LATEST FLIGHT" för crew-dashboarden: samma kort som pilotens LatestFlightCard (gradient, rubrikrad, serif-rad,
// caption i NIGHT_FILL, 5-cellsremsa med guldetiketter). Helikoptertypen står där piloten har rutten, och
// captionen visar mörker, förband och skott i stället för nattandelen.
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '../../constants/colors';
import type { CrewFlight } from '../../db/crew';
import { parseCrew } from '../../db/crew';
import { seatShort, formationPos } from '../../constants/crew';
import { crewPreset } from '../../constants/crewAircraft';
import { FONT_SERIF, FONT_MONO, NIGHT_FILL } from '../logbook-page/tokens';
import { useTimeFormat } from '../../hooks/useTimeFormat';
import { fmtHM } from '../../utils/crewStats';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function crewDateLabel(iso: string): string {
  const [y, m, d] = (iso || '').split('-').map(Number);
  if (!y || !m || !d) return iso || '';
  return `${String(d).padStart(2, '0')} ${MON[m - 1]} ${String(y).slice(2)}`;
}

export function CrewLatestFlightCard({ flight: f, accent, onPress, showLabel = true }: {
  flight: CrewFlight; accent: string; onPress: () => void; showLabel?: boolean;
}) {
  const { formatTime, timeFormat } = useTimeFormat();
  const crew = parseCrew(f.crew);
  const rounds = (f.marksman_rounds || 0) + (f.live_rounds || 0);
  const caption = [
    f.nvg > 0 ? `NVG ${fmtHM(f.nvg)}` : f.night > 0 ? `Night ${fmtHM(f.night)}` : '',
    f.formation ? `Formation${f.formation_pos ? ` · ${formationPos(f.formation_pos).toLowerCase()}` : ''}` : '',
    rounds > 0 ? `${rounds} rounds` : '',
    f.rappels > 0 ? `${f.rappels} rappel` : '',
    f.fast_ropes > 0 ? `${f.fast_ropes} fast rope` : '',
    f.training ? 'Training' : '',
  ].filter(Boolean).join(' · ');
  const strip: [string, string][] = [
    ['Role', f.role || '—'],
    ['Seat', seatShort(f.seat)],
    ['Model', crewPreset(f.aircraft_type)?.model || f.registration || '—'],
    ['NVG', f.nvg > 0 ? fmtHM(f.nvg) : '—'],
    ['Rounds', rounds ? String(rounds) : '—'],
  ];
  return (
    <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 }}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: accent + '55' }}>
        <LinearGradient colors={[accent + '22', Colors.surface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', height: '100%', position: 'absolute' }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 }}>
          {showLabel
            ? <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase', color: accent }}>Latest flight</Text>
            : <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{crewDateLabel(f.date)}</Text>}
          <View style={{ flex: 1, height: 1, backgroundColor: accent + '33' }} />
          {showLabel && <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{crewDateLabel(f.date)}</Text>}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 6 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT_SERIF, fontSize: 30, fontWeight: '600', color: Colors.textPrimary }}>{f.aircraft_type || 'Helicopter'}</Text>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 17, fontWeight: '700', color: Colors.textPrimary }}>{timeFormat === 'decimal' ? `${formatTime(f.total_time)}h` : formatTime(f.total_time)}</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9, color: Colors.textMuted }}>FLIGHT TIME</Text>
          </View>
        </View>
        {caption ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingBottom: 8 }}>
            <Ionicons name={f.nvg > 0 || f.night > 0 ? 'moon' : 'sunny-outline'} size={11} color={NIGHT_FILL} />
            <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.4, color: NIGHT_FILL }}>{caption}</Text>
          </View>
        ) : null}
        {crew.length ? (
          <Text numberOfLines={1} style={{ fontSize: 11.5, color: Colors.textSecondary, paddingHorizontal: 14, paddingBottom: 10 }}>
            {crew.map((m) => (m.seat ? `${m.name} (${m.seat})` : m.name)).join(' · ')}
          </Text>
        ) : <View style={{ height: 4 }} />}
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: accent + '33' }}>
          {strip.map(([k, v], i) => (
            <View key={k} style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 6, borderLeftWidth: i ? 1 : 0, borderLeftColor: accent + '22', alignItems: 'center' }}>
              <Text style={{ fontFamily: FONT_MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: Colors.gold }}>{k}</Text>
              <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', color: Colors.textPrimary, marginTop: 3 }}>{v}</Text>
            </View>
          ))}
        </View>
      </TouchableOpacity>
    </View>
  );
}
