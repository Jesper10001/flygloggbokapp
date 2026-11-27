// "LATEST FLIGHT" för crew-dashboarden, design A (användarbeslut 2026-11-27, artifact 5eQFd1NsoH1reVyMuy4HeE): samma
// gradientkort och rader som pilotens LatestFlightCard, men passet i fokus i stället för helikoptern.
//  1. Rubrikraden: LATEST FLIGHT —— datum (övriga kort: datumet till vänster) och kameran (lägg till media).
//  2. Passets namn i serif (utils/crewHighlight crewPassName) och flygtiden till höger, som pilotens rutt och tid.
//  3. Mörker, slag och plats ("100% NVG · INSTRUCTOR") till vänster och besättningen, liten, till höger.
//  4. Passets delar som en tunn kant (del av pass, crewPassParts), i samma färg som remsans moment-ruta.
//  5. Guldremsan: Farkost (liten, som registreringen i pilotkortet) · Pass · momentet · Plats · Förband, bara med innehåll.
import { View, Text, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/colors';
import type { CrewFlight } from '../../db/crew';
import { parseCrew } from '../../db/crew';
import { crewPreset } from '../../constants/crewAircraft';
import { FONT_SERIF, FONT_MONO, NIGHT_BADGE, NVG_BADGE } from '../logbook-page/tokens';
import { Badge } from '../logbook-page/FlightCardRow';
import { useTimeFormat } from '../../hooks/useTimeFormat';
import { crewPassName, crewPassParts, crewCardMain, formationLabel, crewPlace } from '../../utils/crewHighlight';
import { seatShort, dayPartLabel, passKindLabel, crewRoleShort, CREW_COLORS } from '../../constants/crew';
import { ct, useCrewSv } from '../../utils/crewLang';
import { fmtHM } from '../../utils/crewStats';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function crewDateLabel(iso: string): string {
  const [y, m, d] = (iso || '').split('-').map(Number);
  if (!y || !m || !d) return iso || '';
  return `${String(d).padStart(2, '0')} ${MON[m - 1]} ${String(y).slice(2)}`;
}

export function CrewLatestFlightCard({ flight: f, accent, onPress, onAddPhoto, showLabel = true }: {
  flight: CrewFlight; accent: string; onPress: () => void;
  onAddPhoto?: (flight: CrewFlight) => void; // kameran i rubrikraden (bara utan befintligt media)
  showLabel?: boolean;
}) {
  const { formatTime, timeFormat } = useTimeFormat();
  const sv = useCrewSv(); // ritas om vid språkbyte
  const crew = parseCrew(f.crew);
  const type = crewPreset(f.aircraft_type)?.type ?? (f.aircraft_type || '—');
  const kind = f.pass_kind ? passKindLabel(f.pass_kind, sv) : '';
  const name = crewPassName(f, ct, (k) => passKindLabel(k, sv));
  const parts = crewPassParts(f);
  const main = crewCardMain(f, ct);
  const pct = (h: number) => Math.round(Math.min(1, h / (f.total_time || 1)) * 100);
  // Rad 3: mörker, instrument och slag.
  const dark = f.nvg > 0 ? `${pct(f.nvg)}% NVG` : f.night > 0 ? `${pct(f.night)}% ${ct('NIGHT')}` : '';
  const darkColor = f.nvg > 0 ? CREW_COLORS.nvg : f.night > 0 ? CREW_COLORS.night : Colors.textSecondary;
  const meta = [dark, f.imc > 0 ? `IMC ${fmtHM(f.imc)}` : '', kind.toUpperCase(), crewPlace(f)].filter(Boolean).join(' · ');
  const shown = crew.slice(0, 3);
  const more = crew.length - shown.length;
  const form = formationLabel(f);
  const strip = ([
    [ct('AIRCRAFT'), type, Colors.textPrimary],
    kind ? ['PASS', kind, Colors.textPrimary] : null,
    main ? [main.label, main.value, main.color] : null,
    f.seat ? [ct('SEAT'), seatShort(f.seat), Colors.textPrimary] : null,
    form && main?.label !== ct('FORMATION') ? [ct('FORMATION'), form.toUpperCase(), Colors.textPrimary] : null,
  ] as ([string, string, string] | null)[]).filter(Boolean) as [string, string, string][];
  const dateText = `${crewDateLabel(f.date)}${f.day_part ? ` · ${dayPartLabel(f.day_part)}` : ''}`;

  return (
    <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 }}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: accent + '55' }}>
        <LinearGradient colors={[accent + '22', Colors.surface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', height: '100%', position: 'absolute' }} />
        {/* 1. rubrikraden */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 3, minHeight: 34 }}>
          {showLabel
            ? <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase', color: accent }}>Latest flight</Text>
            : <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{dateText}</Text>}
          <View style={{ flex: 1, height: 1, backgroundColor: accent + '33' }} />
          {showLabel && <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{dateText}</Text>}
          {/* Kameran (= pilotens): 44 pt tryckyta som drar in kanten, så att raden inte blir högre. */}
          {onAddPhoto && !f.photo_uri ? (
            <TouchableOpacity onPress={() => onAddPhoto(f)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Add media to this flight"
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -12, marginRight: -10, marginLeft: -6 }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gold + '1F', borderWidth: 1, borderColor: Colors.gold + '80' }}>
                <Ionicons name="camera-outline" size={14} color={Colors.gold} />
              </View>
            </TouchableOpacity>
          ) : null}
        </View>
        {/* 2. passets namn + flygtid */}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 }}>
          <Text numberOfLines={1} ellipsizeMode="tail" style={{ flex: 1, fontFamily: FONT_SERIF, fontSize: 25, fontWeight: '600', lineHeight: 31, color: Colors.textPrimary }}>{name}</Text>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 16, fontWeight: '700', color: Colors.textPrimary }}>{timeFormat === 'decimal' ? `${formatTime(f.total_time)}h` : formatTime(f.total_time)}</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, color: Colors.textMuted }}>{ct('FLIGHT TIME')}</Text>
          </View>
        </View>
        {/* 3. mörker och slag · besättningen */}
        {meta || shown.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 4, paddingHorizontal: 14, paddingTop: 3, paddingBottom: 9 }}>
            {meta ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}>
                {/* Pilotens märken (FlightCardRow Badge): kikare för NVG, måne för mörker. */}
                {f.nvg > 0 ? <Badge color={NVG_BADGE} mci="binoculars" /> : f.night > 0 ? <Badge color={NIGHT_BADGE} ion="moon" /> : null}
                <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.4, color: darkColor }}>{meta}</Text>
              </View>
            ) : <View />}
            {shown.length ? (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 9, flexShrink: 1 }}>
                {shown.map((m, i) => (
                  <View key={`${m.name}-${i}`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, flexShrink: 1 }}>
                    {m.seat ? <Text style={{ fontFamily: FONT_MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 0.8, color: Colors.gold + 'B3' }}>{crewRoleShort(m.seat, sv)}</Text> : null}
                    <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', color: Colors.textSecondary, flexShrink: 1 }}>{m.name}</Text>
                  </View>
                ))}
                {more > 0 ? <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', color: Colors.textMuted }}>+{more}</Text> : null}
              </View>
            ) : null}
          </View>
        ) : <View style={{ height: 8 }} />}
        {/* 4. passets delar: tunn kant ovanför remsan (grå = tid utan moment) */}
        <View style={{ flexDirection: 'row', height: 4, backgroundColor: 'rgba(127,168,200,0.14)' }}
          accessibilityLabel={parts.length ? `Parts of the flight: ${parts.map((p) => `${Math.round(p.frac * 100)} percent`).join(', ')}` : undefined}>
          {parts.map((p) => <View key={p.key} style={{ width: `${Math.round(p.frac * 1000) / 10}%`, backgroundColor: p.color }} />)}
        </View>
        {/* 5. guldremsan */}
        <View style={{ flexDirection: 'row' }}>
          {strip.map(([k, v, c], i) => (
            <View key={`${k}-${i}`} style={{ flex: 1, paddingVertical: 7, paddingHorizontal: 6, borderLeftWidth: i ? 1 : 0, borderLeftColor: accent + '22', alignItems: 'center' }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontFamily: FONT_MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: Colors.gold }}>{k}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', color: c, marginTop: 2 }}>{v}</Text>
            </View>
          ))}
        </View>
      </TouchableOpacity>
    </View>
  );
}
