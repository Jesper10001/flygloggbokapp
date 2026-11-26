// "LATEST FLIGHT" för crew-dashboarden, byggt som pilotens LatestFlightCard: samma gradientkort, rubrikrad
// (LATEST FLIGHT —— datum), stor serif-rad med flygtiden till höger, nattraden med månen, en klartextrad och
// 5-cellsremsan med guldetiketter. Anpassat för crew:
//   • serif-raden är helikoptertypen i vitt (där piloten har ICAO → ICAO), utan nattoning eller glöd.
//   • nattraden: andel i mörker, NVG-tid, förband och skott.
//   • klartextraden: roll och säte, sedan besättningen.
//   • remsan: ROLE · SEAT · FORMATION · NVG · ROUNDS.
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '../../constants/colors';
import type { CrewFlight } from '../../db/crew';
import { parseCrew } from '../../db/crew';
import { seatShort, seatLabel, roleLong, formationPos } from '../../constants/crew';
import { crewPreset } from '../../constants/crewAircraft';
import { FONT_SERIF, FONT_MONO, NIGHT_FILL } from '../logbook-page/tokens';
import { useTimeFormat } from '../../hooks/useTimeFormat';
import { darkHours, fmtHM } from '../../utils/crewStats';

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
  const preset = crewPreset(f.aircraft_type);
  const rounds = (f.marksman_rounds || 0) + (f.live_rounds || 0);
  const dark = darkHours(f);
  const darkPct = f.total_time > 0 ? Math.round((dark / f.total_time) * 100) : 0;
  const caption = [
    darkPct > 0 ? `${darkPct}% dark` : '',
    f.nvg > 0 ? `NVG ${fmtHM(f.nvg)}` : '',
    f.formation ? `Formation${f.formation_pos ? ` ${formationPos(f.formation_pos).toLowerCase()}` : ''}` : '',
    f.rappels > 0 ? `${f.rappels} rappel` : '',
    f.fast_ropes > 0 ? `${f.fast_ropes} fast rope` : '',
    f.hoist_operator > 0 ? `${f.hoist_operator} hoist${f.hoist_operator > 1 ? 's' : ''}` : '',
    f.hoist_swimmer > 0 ? `${f.hoist_swimmer}× rescue swimmer` : '',
    f.casevac + f.medevac > 0 ? `${f.casevac + f.medevac} patient${f.casevac + f.medevac > 1 ? 's' : ''}` : '',
    f.sling_loads > 0 ? `${f.sling_loads} sling load` : '',
    f.bambi_drops > 0 ? `${f.bambi_drops} bucket drop${f.bambi_drops > 1 ? 's' : ''}` : '',
    f.training ? 'Training' : '',
  ].filter(Boolean).join(' · ');
  const who = [roleLong(f.role), f.seat ? `${seatLabel(f.seat).toLowerCase()} seat` : ''].filter(Boolean).join(' · ');
  const strip: [string, string, boolean][] = [
    ['Role', f.role || '—', true],
    ['Seat', f.seat ? seatShort(f.seat) : '—', false],
    ['Formation', f.formation ? (formationPos(f.formation_pos) || 'YES') : '—', false],
    ['NVG', f.nvg > 0 ? fmtHM(f.nvg) : '—', false],
    ['Rounds', rounds ? String(rounds) : '—', false],
  ];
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
        {/* typ + tid (= rutt + block) */}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 6 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONT_SERIF, fontSize: 30, fontWeight: '600', color: Colors.textPrimary }}>{preset?.type ?? (f.aircraft_type || 'Helicopter')}</Text>
            {preset ? <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 11, fontWeight: '700', color: accent }}>{preset.model}</Text> : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 17, fontWeight: '700', color: Colors.textPrimary }}>{timeFormat === 'decimal' ? `${formatTime(f.total_time)}h` : formatTime(f.total_time)}</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9, color: Colors.textMuted }}>FLIGHT TIME</Text>
          </View>
        </View>
        {/* nattraden (= pilotens natt-caption) */}
        {caption ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingBottom: 8 }}>
            <Ionicons name={darkPct > 0 ? 'moon' : 'sunny-outline'} size={11} color={NIGHT_FILL} />
            <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.4, color: NIGHT_FILL }}>{caption}</Text>
          </View>
        ) : null}
        {/* klartextraden (= pilotens flygplatsnamn) */}
        <Text numberOfLines={1} style={{ fontSize: 11.5, color: Colors.textSecondary, paddingHorizontal: 14, paddingBottom: 10 }}>
          {[f.dep_place || f.arr_place ? (f.dep_place && f.arr_place && f.dep_place !== f.arr_place ? `${f.dep_place} → ${f.arr_place}` : (f.dep_place || f.arr_place)) : '', who, crew.length ? `with ${crew.map((m) => (m.seat && m.seat !== 'WINGMAN' ? `${m.name} (${m.seat})` : m.name)).join(', ')}` : ''].filter(Boolean).join(' · ') || 'Crew flight'}
        </Text>
        {/* 5-cellsremsa */}
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: accent + '33' }}>
          {strip.map(([k, v, hot], i) => (
            <View key={k} style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 6, borderLeftWidth: i ? 1 : 0, borderLeftColor: accent + '22', alignItems: 'center' }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontFamily: FONT_MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: Colors.gold }}>{k}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', color: hot ? accent : Colors.textPrimary, marginTop: 3 }}>{v}</Text>
            </View>
          ))}
        </View>
      </TouchableOpacity>
    </View>
  );
}
