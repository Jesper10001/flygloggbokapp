// Insights i crew-läget (användarbeslut 2026-11-27, artifact WvNmUxVR9RQ4jNt2DN1fpP): Din plats och Pass bredvid
// varandra, utan rubriker.
//  • SeatUpright: helikoptern ovanifrån med nosen uppåt (samma färger som SeatHeat): vänster, mitten och höger som
//    stående kolumner med namnet längs helikoptern (läses nerifrån och upp) och procenten upprätt överst i varje
//    kolumn (2026-11-29, läses som vanlig text), rampen i stjärten. Fyllnaden följer andelen av timmarna med säte;
//    tiderna per plats står under.
//  • PassHalfRing (design C, 2026-11-29): halvring med passens fördelning, totalen under bågen och en lista med
//    andelen i en färgad ruta per slag.
import { View, Text } from 'react-native';
import Svg, { Path, Rect, G, Text as SvgText } from 'react-native-svg';
import { Colors } from '../../constants/colors';
import { FONT_MONO } from '../logbook-page/tokens';
import { ct, useCrewSv } from '../../utils/crewLang';
import { fmtHM } from '../../utils/crewStats';
import { passKindLabel, PASS_COLORS } from '../../constants/crew';

const HULL = '#2A4E74';
const W = 130, H = 264;
// Kolumnerna (x, bredd) och höjden i kabinen.
const COLS: { key: string; x: number }[] = [{ key: 'LEFT', x: 24 }, { key: 'MIDDLE', x: 52.5 }, { key: 'RIGHT', x: 81 }];
const COL_W = 25, COL_Y = 84, COL_H = 114;
const fillFor = (p: number) => `rgba(0,200,232,${(0.08 + (p / 100) * 0.75).toFixed(3)})`;

export function SeatUpright({ pct, hours }: { pct: Record<string, number>; hours: (k: string) => number }) {
  useCrewSv();
  const label = (k: string) => ct(k).toUpperCase();
  const ramp = Math.round(pct.RAMP || 0);
  const a11y = ['LEFT', 'MIDDLE', 'RIGHT', 'RAMP'].map((k) => `${ct(k)} ${Math.round(pct[k] || 0)}%`).join(', ');
  return (
    <View style={{ gap: 10 }}>
      <View style={{ width: W, height: H, alignSelf: 'center' }} accessible accessibilityRole="image" accessibilityLabel={a11y}>
        <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          <Path d="M16 74 Q16 16 65 12 Q114 16 114 74 L114 206 L102 252 L28 252 L16 206 Z" fill={Colors.card} stroke={HULL} strokeWidth={1.6} />
          <Path d="M30 66 Q65 30 100 66" fill="none" stroke={HULL} strokeWidth={1.4} />
          <Path d="M38 76 Q65 54 92 76" fill="none" stroke={HULL} strokeWidth={1.1} opacity={0.7} />
          <Path d="M16 206 L114 206" stroke={HULL} strokeWidth={1.2} />
          <Path d="M24 212 L106 212 L98 246 L32 246 Z" fill={fillFor(ramp)} stroke={ramp >= 40 ? Colors.primary : HULL} strokeWidth={1} />
          {COLS.map((c) => {
            const p = Math.round(pct[c.key] || 0);
            const cx = c.x + COL_W / 2 + 3.5;
            const color = p > 0 ? '#FFFFFF' : Colors.textSecondary;
            return (
              <G key={c.key}>
                <Rect x={c.x} y={COL_Y} width={COL_W} height={COL_H} rx={7} fill={fillFor(p)} stroke={p >= 40 ? '#7FE6F5' : p > 0 ? 'rgba(0,200,232,0.45)' : 'rgba(127,168,200,0.22)'} strokeWidth={p >= 40 ? 1.5 : 1} />
                {/* Namnet längs helikoptern (nerifrån), procenten upprätt överst i kolumnen (100 % lite mindre så att det ryms). */}
                <SvgText x={cx} y={COL_Y + COL_H - 8} transform={`rotate(-90 ${cx} ${COL_Y + COL_H - 8})`} fontFamily={FONT_MONO} fontSize={9} fontWeight="700" letterSpacing={1.1} fill={color}>{label(c.key)}</SvgText>
                <SvgText x={c.x + COL_W / 2} y={COL_Y + 18} textAnchor="middle" fontFamily={FONT_MONO} fontSize={p >= 100 ? 8.5 : 10.5} fontWeight="800" fill={color}>{`${p}%`}</SvgText>
              </G>
            );
          })}
          <SvgText x={65} y={226} textAnchor="middle" fontFamily={FONT_MONO} fontSize={8.5} fontWeight="700" letterSpacing={1.1} fill={ramp > 0 ? '#FFFFFF' : Colors.textSecondary}>{label('RAMP')}</SvgText>
          <SvgText x={65} y={239} textAnchor="middle" fontFamily={FONT_MONO} fontSize={9} fontWeight="800" fill={ramp > 0 ? '#FFFFFF' : Colors.textSecondary}>{`${ramp}%`}</SvgText>
        </Svg>
      </View>
      {/* Tiderna per plats, två och två (mest flugen först i läsordningen vänster, höger, mitten, ramp). */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, borderTopWidth: 1, borderTopColor: Colors.separator, paddingTop: 8 }}>
        {['LEFT', 'RIGHT', 'MIDDLE', 'RAMP'].map((k) => {
          const h = hours(k);
          return (
            <View key={k} style={{ width: '50%', gap: 2 }}>
              <Text style={{ fontFamily: FONT_MONO, fontSize: 13, fontWeight: '700', color: h > 0 ? Colors.textPrimary : Colors.textMuted }}>{fmtHM(h)}</Text>
              <Text style={{ fontFamily: FONT_MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1.1, color: h > 0 ? Colors.textSecondary : Colors.textMuted }}>{label(k)}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

// Pass, design C (användarbeslut 2026-11-29, artifact 29GQMtFG5cgG2Z9hhX5sNg): en halvring med passens fördelning i fasta
// färger per slag (PASS_COLORS), totalen och antalet slag under bågen, och en lista där andelen står i en färgad ruta före
// slaget och tiden till höger. Ringen skalar med kortets bredd (viewBox), så den ryms även på smala telefoner.
const RW = 150, RH = 88, R = 64, RCX = RW / 2, RBASE = 80, RSW = 14;
const ARC = `M${RCX - R} ${RBASE} A${R} ${R} 0 0 1 ${RCX + R} ${RBASE}`;
const ARC_LEN = Math.PI * R;

export function PassHalfRing({ kinds }: { kinds: { key: string; hours: number }[] }) {
  const sv = useCrewSv();
  const total = kinds.reduce((a, k) => a + k.hours, 0);
  if (!(total > 0)) return null;
  const gap = kinds.length > 1 ? 2 : 0;
  let at = 0;
  const segs = kinds.map((k) => {
    const frac = k.hours / total;
    const s = { key: k.key, len: Math.max(1.5, frac * ARC_LEN - gap), start: at, color: PASS_COLORS[k.key] ?? Colors.textSecondary };
    at += frac * ARC_LEN;
    return s;
  });
  const pctOf = (h: number) => Math.round((h / total) * 100);
  const a11y = kinds.map((k) => `${passKindLabel(k.key, sv)} ${pctOf(k.hours)}%`).join(', ');
  return (
    <View style={{ gap: 12 }}>
      <View style={{ width: '100%', maxWidth: 170, aspectRatio: RW / RH, alignSelf: 'center' }} accessible accessibilityRole="image" accessibilityLabel={a11y}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${RW} ${RH}`}>
          <Path d={ARC} fill="none" stroke="rgba(127,168,200,0.12)" strokeWidth={RSW} />
          {segs.map((s) => (
            <Path key={s.key} d={ARC} fill="none" stroke={s.color} strokeWidth={RSW} strokeDasharray={`${s.len} ${ARC_LEN}`} strokeDashoffset={-s.start} />
          ))}
        </Svg>
        {/* Totalen och antalet slag under bågens mitt */}
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' }}>
          <Text style={{ fontFamily: FONT_MONO, fontSize: 24, fontWeight: '800', color: Colors.textPrimary, lineHeight: 27 }}>
            {Math.round(total)}<Text style={{ fontSize: 10, color: Colors.primary }}>h</Text>
          </Text>
          <Text style={{ fontFamily: FONT_MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1.3, color: Colors.textSecondary }}>{`${kinds.length} ${sv ? 'SLAG' : kinds.length === 1 ? 'KIND' : 'KINDS'}`}</Text>
        </View>
      </View>
      <View style={{ gap: 4 }}>
        {kinds.map((k) => {
          const c = PASS_COLORS[k.key] ?? Colors.textSecondary;
          return (
            <View key={k.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 30, borderTopWidth: 1, borderTopColor: Colors.separator }}>
              <View style={{ width: 38, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: c + '1F', borderWidth: 1, borderColor: c + '55' }}>
                <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '800', color: c }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{`${pctOf(k.hours)}%`}</Text>
              </View>
              <Text numberOfLines={1} style={{ flex: 1, color: Colors.textPrimary, fontSize: 12, fontWeight: '600' }}>{passKindLabel(k.key, sv)}</Text>
              <Text style={{ fontFamily: FONT_MONO, fontSize: 10, fontWeight: '700', color: Colors.textSecondary }}>{fmtHM(k.hours)}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
