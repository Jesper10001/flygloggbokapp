// "LATEST FLIGHT" för crew-dashboarden, byggt som pilotens LatestFlightCard: samma gradientkort, rubrikrad
// (LATEST FLIGHT —— datum), stor serif-rad med flygtiden till höger. Innehållet = förslag C (användarbeslut
// 2026-11-26, artifact 8rwvJxGbGTkJciDLEPH1HT): typen utan modell, huvudsaken stort i momentets färg
// (utils/crewHighlight) och resten i en kort textrad (förband, NVG, övriga moment, plats, wingman).
import { View, Text, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '../../constants/colors';
import type { CrewFlight } from '../../db/crew';
import { parseCrew } from '../../db/crew';
import { crewPreset } from '../../constants/crewAircraft';
import { FONT_SERIF, FONT_MONO } from '../logbook-page/tokens';
import { useTimeFormat } from '../../hooks/useTimeFormat';
import { crewHighlight, crewPlace } from '../../utils/crewHighlight';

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
  const type = crewPreset(f.aircraft_type)?.type ?? (f.aircraft_type || 'Helicopter');
  const { main, rest } = crewHighlight(f);
  const line = [...rest, crewPlace(f), crew.length ? `with ${crew.map((m) => m.name).join(', ')}` : ''].filter(Boolean).join(' · ');
  return (
    <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 }}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: accent + '55' }}>
        <LinearGradient colors={[accent + '22', Colors.surface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', height: '100%', position: 'absolute' }} />
        {/* header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 }}>
          {showLabel
            ? <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase', color: accent }}>Latest flight</Text>
            : <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{crewDateLabel(f.date)}</Text>}
          <View style={{ flex: 1, height: 1, backgroundColor: accent + '33' }} />
          {showLabel && <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{crewDateLabel(f.date)}</Text>}
        </View>
        {/* typ + tid */}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 4 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT_SERIF, fontSize: 30, fontWeight: '600', color: Colors.textPrimary }}>{type}</Text>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 17, fontWeight: '700', color: Colors.textPrimary }}>{timeFormat === 'decimal' ? `${formatTime(f.total_time)}h` : formatTime(f.total_time)}</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9, color: Colors.textMuted }}>FLIGHT TIME</Text>
          </View>
        </View>
        {/* huvudsaken stort */}
        {main ? (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingHorizontal: 14, paddingBottom: 4 }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 26, fontWeight: '800', color: main.color }}>{main.value}</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 10, fontWeight: '700', letterSpacing: 1.5, color: Colors.textSecondary }}>{main.label}</Text>
          </View>
        ) : null}
        {/* resten på en rad */}
        <Text numberOfLines={1} style={{ fontSize: 12, color: Colors.textSecondary, paddingHorizontal: 14, paddingBottom: 13, paddingTop: main ? 0 : 2 }}>
          {line || 'Day flight'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}
