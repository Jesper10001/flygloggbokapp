// "LATEST FLIGHT" för crew-dashboarden, byggt som pilotens LatestFlightCard: samma gradientkort, rubrikrad
// (LATEST FLIGHT —— datum), stor serif-rad med flygtiden till höger. Innehållet = förslag C (användarbeslut
// 2026-11-26, artifact 8rwvJxGbGTkJciDLEPH1HT): rubriken = passets moment (crewMissionTitle, annars typen), huvudsaken
// stort i momentets färg, övriga moment + plats i en textrad och guldremsan (typ, säte, förband, NVG/natt, wingman).
import { View, Text, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '../../constants/colors';
import type { CrewFlight } from '../../db/crew';
import { parseCrew } from '../../db/crew';
import { crewPreset } from '../../constants/crewAircraft';
import { FONT_SERIF, FONT_MONO } from '../logbook-page/tokens';
import { useTimeFormat } from '../../hooks/useTimeFormat';
import { crewHighlight, crewPlace, crewMissionTitle, formationLabel } from '../../utils/crewHighlight';
import { seatShort, dayPartLabel } from '../../constants/crew';
import { ct, useCrewSv } from '../../utils/crewLang';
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
  useCrewSv(); // ritas om vid språkbyte (momenten, sätet och dygnsdelen)
  const crew = parseCrew(f.crew);
  const type = crewPreset(f.aircraft_type)?.type ?? (f.aircraft_type || 'Helicopter');
  // Rubriken = passets moment ("Dust off / Cargo", "MEDEVAC"); utan moment = helikoptertypen.
  const title = crewMissionTitle(f, ct) ?? type;
  const { main, rest } = crewHighlight(f);
  const form = formationLabel(f);
  const dark = f.nvg > 0 ? `NVG ${fmtHM(f.nvg)}` : f.night > 0 ? `Night ${fmtHM(f.night)}` : '';
  // Textraden: övriga moment (förband och mörker står i remsan) och platsen.
  const line = [...rest.filter((r) => r !== form && r !== dark), crewPlace(f)].filter(Boolean).join(' · ');
  // Guldremsan (som förut) men bara med rutor som har innehåll: typ alltid, sedan säte, förband, NVG/natt, wingman.
  const strip: [string, string][] = ([
    ['Aircraft', type],
    f.seat ? ['Seat', seatShort(f.seat)] : null,
    form ? ['Formation', form.toUpperCase()] : null,
    f.nvg > 0 ? ['NVG', fmtHM(f.nvg)] : f.night > 0 ? ['Night', fmtHM(f.night)] : null,
    crew.length ? ['Wingman', crew.map((m) => m.name).join(', ')] : null,
  ] as ([string, string] | null)[]).filter(Boolean) as [string, string][];
  return (
    <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 }}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: accent + '55' }}>
        <LinearGradient colors={[accent + '22', Colors.surface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', height: '100%', position: 'absolute' }} />
        {/* header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 }}>
          {showLabel
            ? <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase', color: accent }}>Latest flight</Text>
            : <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{crewDateLabel(f.date)}{f.day_part ? ` · ${dayPartLabel(f.day_part)}` : ''}</Text>}
          <View style={{ flex: 1, height: 1, backgroundColor: accent + '33' }} />
          {showLabel && <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{crewDateLabel(f.date)}{f.day_part ? ` · ${dayPartLabel(f.day_part)}` : ''}</Text>}
        </View>
        {/* passets namn + tid */}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 4, gap: 10 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ flex: 1, fontFamily: FONT_SERIF, fontSize: 30, fontWeight: '600', color: Colors.textPrimary }}>{title}</Text>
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
        {line ? <Text numberOfLines={1} style={{ fontSize: 12, color: Colors.textSecondary, paddingHorizontal: 14, paddingBottom: 10 }}>{line}</Text> : <View style={{ height: 6 }} />}
        {/* guldremsan */}
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: accent + '33' }}>
          {strip.map(([k, v], i) => (
            <View key={k} style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 6, borderLeftWidth: i ? 1 : 0, borderLeftColor: accent + '22', alignItems: 'center' }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontFamily: FONT_MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: Colors.gold }}>{k}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', color: Colors.textPrimary, marginTop: 3 }}>{v}</Text>
            </View>
          ))}
        </View>
      </TouchableOpacity>
    </View>
  );
}
