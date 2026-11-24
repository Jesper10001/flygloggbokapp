// Night illumination-kortet på vädersidan (under prognosen). Modellen i services/nightLight.ts.
// Uppifrån: betyget (Poor/Okay/Good/Great) med fyrstegsmätaren och en rad om varför, en remsa över natten
// (färg per kvart, månens upp-/nedgång) och fyra datapunkter: Moon (ritad som den syns), Cloud, Twilight, Fog risk.
// Färgerna är dagsbarens "Pale sun"-familj (utils/sunTimeline.ts SUN) plus betygsfärgerna från designen.
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Colors } from '../../constants/colors';
import { pad2 } from '../../services/weather';
import type { NightLight, Rating, Cover } from '../../services/nightLight';
import { RATINGS } from '../../services/nightLight';
import type { WxTz } from '../../services/wxPage';

const MONO = 'JetBrainsMono';
const SUB = '#6E93B5';
const MOON = '#EEDDB0';
export const RATING_COLOR: Record<Rating, string> = { Great: '#9FE6C8', Good: '#8FA8FF', Okay: '#E0A48A', Poor: '#FF4D6A' };
const COVER_TXT: Record<Cover, string> = { SKC: 'clear sky', FEW: 'few clouds', SCT: 'scattered cloud', BKN: 'broken cloud', OVC: 'overcast' };

const hm = (ms: number, tz: WxTz) => {
  const d = new Date(ms);
  return tz === 'utc' ? `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}z` : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

// Månen som den syns: belyst del till höger när den växer, till vänster när den avtar.
function MoonIcon({ fraction, phase, size = 30 }: { fraction: number; phase: number; size?: number }) {
  const r = size / 2 - 1, c = size / 2, rx = r * Math.abs(2 * fraction - 1);
  const waxing = phase < 0.5, big = fraction > 0.5;
  const d = waxing
    ? `M${c},${c - r} A${r},${r} 0 0 1 ${c},${c + r} A${rx},${r} 0 0 ${big ? 1 : 0} ${c},${c - r}Z`
    : `M${c},${c - r} A${r},${r} 0 0 0 ${c},${c + r} A${rx},${r} 0 0 ${big ? 0 : 1} ${c},${c - r}Z`;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Circle cx={c} cy={c} r={r} fill="#1B2C4A" stroke="#2A4268" />
      {fraction > 0.01 ? <Path d={d} fill={MOON} /> : null}
    </Svg>
  );
}

export function NightCard({ n, tz }: { n: NightLight; tz: WxTz }) {
  const col = RATING_COLOR[n.rating];
  const ri = RATINGS.indexOf(n.rating);
  const m = n.moon;
  const pct = (ms: number) => ((ms - n.slots[0].at) / (n.end - n.slots[0].at)) * 100;
  const hidden = n.cloud.main === 'BKN' || n.cloud.main === 'OVC';
  const moonTxt = m.upShare < 0.1 ? 'No moon' : `${m.name}, ${m.upShare > 0.9 ? 'up all night' : `up ${Math.round(m.upShare * 100)}% of the night`}`;
  const cloudTxt = n.cloud.main ? COVER_TXT[n.cloud.main] + (hidden && m.upShare >= 0.1 ? ' hides it' : '') : 'cloud not known';
  const why = `${moonTxt} · ${cloudTxt}. Darkest around ${hm(n.darkestAt, tz)}.${n.capped ? ' Capped at Good: fog may form.' : ''}`;
  const marks = ([[m.rise, '▲ moon'], [m.set, '▼ moon']] as [number | null, string][])
    .filter(([t]) => t != null && pct(t) > 14 && pct(t) < 86);
  const cloudNote = n.cloud.source == null ? 'No METAR or TAF cloud. Rated as if clear.'
    : n.cloud.source === 'metar' ? 'From the METAR now (no TAF).'
    : [n.cloud.changes.length ? n.cloud.changes.slice(0, 2).map((c) => `${c.cover} from ${hm(c.at, tz)}`).join(', ') : 'From the TAF, through the night',
       n.cloud.tafEnds ? `TAF ends ${hm(n.cloud.tafEnds, tz)}` : ''].filter(Boolean).join('. ');
  const fogCol = n.fog?.risk === 'HIGH' ? RATING_COLOR.Poor : n.fog?.risk === 'MEDIUM' ? RATING_COLOR.Okay : Colors.textPrimary;

  const cells = [
    { label: 'MOON', value: <View style={st.valRow}><MoonIcon fraction={m.fraction} phase={m.phase} /><Text style={st.val}>{Math.round(m.fraction * 100)}%</Text></View>,
      note: `${m.name}${m.maxAt ? ` · ${Math.round(m.maxAlt)}° high at ${hm(m.maxAt, tz)}` : ' · below the horizon'}${m.rise || m.set ? '\n' : ''}${m.rise ? `Rises ${hm(m.rise, tz)}` : ''}${m.rise && m.set ? ' · ' : ''}${m.set ? `Sets ${hm(m.set, tz)}` : ''}` },
    { label: 'CLOUD', value: <Text style={[st.val, hidden && { color: RATING_COLOR.Okay }]}>{n.cloud.main ? (n.cloud.main === 'SKC' ? 'Clear' : n.cloud.main) : '—'}</Text>, note: cloudNote },
    { label: 'TWILIGHT', value: <Text style={st.val}>{hm(n.start, tz)}</Text>,
      note: `Night starts (civil)${n.fullDark ? `\nFully dark ${hm(n.fullDark[0], tz)} – ${hm(n.fullDark[1], tz)}` : ''}` },
    ...(n.fog ? [{ label: 'FOG RISK', value: <Text style={[st.val, { color: fogCol }]}>{n.fog.risk}</Text>,
      note: `Spread ${Math.round(n.fog.spread)}° (${Math.round(n.fog.temp)}/${Math.round(n.fog.dew)})${n.fog.risk === 'HIGH' ? ', clear and calm night' : n.fog.risk === 'MEDIUM' ? ', gaps in the cloud' : ''}` }] : []),
  ];

  return (
    <View style={[st.card, { borderColor: col + '73' }]}>
      <View style={[st.head, { backgroundColor: col + '14' }]}>
        <Text style={st.lbl}>NIGHT ILLUMINATION</Text>
        <Text style={[st.rating, { color: col }]}>{n.rating}</Text>
        <View style={st.meter}>
          {RATINGS.map((r, i) => <View key={r} style={[st.meterBar, i <= ri && { backgroundColor: RATING_COLOR[RATINGS[ri]] }]} />)}
        </View>
        <View style={st.meter}>
          {RATINGS.map((r) => <Text key={r} style={st.meterLbl}>{r.toUpperCase()}</Text>)}
        </View>
        <Text style={st.why}>{why}</Text>
      </View>

      <View style={{ paddingHorizontal: 14, paddingBottom: 10 }}>
        <View style={st.strip}>
          {n.slots.map((s) => <View key={s.at} style={{ flex: 1, backgroundColor: RATING_COLOR[s.rating], opacity: 0.35 + 0.65 * Math.min(1, s.value / 0.6) }} />)}
        </View>
        <View style={{ height: 18 }}>
          <Text style={[st.mark, { left: 0 }]}>{n.ongoing ? 'NOW' : hm(n.start, tz)}</Text>
          <Text style={[st.mark, { right: 0 }]}>{hm(n.end, tz)}</Text>
          {marks.map(([t, l]) => (
            <Text key={l} style={[st.mark, { left: `${pct(t!)}%`, marginLeft: -36, width: 72, textAlign: 'center', color: MOON }]}>{l} {hm(t!, tz)}</Text>
          ))}
        </View>
      </View>

      <View style={st.grid}>
        {cells.map((c, i) => (
          <View key={c.label} style={[st.cell, i % 2 === 0 && { borderRightWidth: 1, borderRightColor: Colors.border }, i >= 2 && { borderTopWidth: 1, borderTopColor: Colors.border }]}>
            <Text style={st.lbl}>{c.label}</Text>
            {c.value}
            <Text style={st.note}>{c.note}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, backgroundColor: Colors.card, overflow: 'hidden' },
  head: { padding: 14, paddingBottom: 12, gap: 8 },
  lbl: { fontFamily: MONO, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, color: Colors.textSecondary },
  rating: { fontFamily: 'Georgia', fontStyle: 'italic', fontWeight: '700', fontSize: 30, lineHeight: 34 },
  meter: { flexDirection: 'row', gap: 4 },
  meterBar: { flex: 1, height: 5, borderRadius: 3, backgroundColor: Colors.border },
  meterLbl: { flex: 1, fontFamily: MONO, fontSize: 8.5, letterSpacing: 0.7, color: SUB },
  why: { fontSize: 12.5, lineHeight: 17, color: Colors.textSecondary },
  strip: { flexDirection: 'row', height: 16, borderRadius: 5, overflow: 'hidden' },
  mark: { position: 'absolute', top: 4, fontFamily: MONO, fontSize: 9, color: SUB },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderTopColor: Colors.border },
  cell: { width: '50%', padding: 12, gap: 5 },
  valRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  val: { fontFamily: MONO, fontSize: 15, fontWeight: '800', color: Colors.textPrimary },
  note: { fontSize: 11, lineHeight: 15, color: Colors.textSecondary },
});
