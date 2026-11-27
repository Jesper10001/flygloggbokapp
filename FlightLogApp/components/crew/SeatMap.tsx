// "Your seat" i crew-loggbokens Log flight (förslag A "Kabinplan", 2026-11-26): bara kabinen ovanifrån, inzoomad,
// nosen åt höger. Sett ovanifrån med nosen åt höger ligger helikopterns vänstra sida uppåt i bilden:
//   LEFT = vänster dörr (överkant), MIDDLE = mitten av kabinen, RIGHT = höger dörr (nederkant), RAMP = den sneda bakdelen.
// Ett tryck väljer, ett tryck på valt säte avmarkerar det. Allt ritas i SVG (viewBox 320 × 140) och fälten är tryckbara.
import { View } from 'react-native';
import Svg, { Path, Rect, Line, G, Text as SvgText } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { FONT_MONO } from '../logbook-page/tokens';
import { ct, useCrewSv } from '../../utils/crewLang';

export const VW = 320, VH = 140;
export const HULL = '#2A4E74';
export const HULL_PATH = 'M40 18 H250 Q306 18 306 70 Q306 122 250 122 H40 L14 104 V36 Z';
export const WINDSCREEN_PATH = 'M262 26 Q296 34 296 70 Q296 106 262 114';
export type Zone = { key: string; label: string; rect?: [number, number, number, number]; path?: string; lx: number; ly: number };
export const ZONES: Zone[] = [
  { key: 'LEFT', label: 'LEFT', rect: [92, 26, 148, 28], lx: 166, ly: 40 },
  { key: 'MIDDLE', label: 'MIDDLE', rect: [92, 57, 148, 26], lx: 166, ly: 70 },
  { key: 'RIGHT', label: 'RIGHT', rect: [92, 86, 148, 28], lx: 166, ly: 100 },
  { key: 'RAMP', label: 'RAMP', path: 'M44 26 H86 V114 H44 L22 100 V40 Z', lx: 56, ly: 70 },
];

export function SeatMap({ value, onChange }: { value: string; onChange: (seat: string) => void }) {
  useCrewSv(); // sätena på svenska när det är valt i crew-Settings
  return (
    <View style={{ width: '100%', aspectRatio: VW / VH, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated, overflow: 'hidden' }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${VW} ${VH}`}>
        {/* skrovet: kabin, rundad nos, sned bakdel */}
        <Path d={HULL_PATH} fill={Colors.card} stroke={HULL} strokeWidth={1.5} />
        {/* vindrutan och skottet mot cockpit */}
        <Path d={WINDSCREEN_PATH} fill="none" stroke={HULL} strokeWidth={1.2} />
        <Line x1={248} y1={26} x2={248} y2={114} stroke={HULL} strokeWidth={1} strokeDasharray="3 4" />
        {ZONES.map((z) => {
          const on = value === z.key;
          const fill = on ? Colors.primary + '38' : 'rgba(10,22,40,0.55)';
          const stroke = on ? Colors.primary : Colors.border;
          const press = () => { Haptics.selectionAsync().catch(() => {}); onChange(on ? '' : z.key); };
          return (
            <G key={z.key} onPress={press} accessible accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${z.label.toLowerCase()} seat`}>
              {z.rect
                ? <Rect x={z.rect[0]} y={z.rect[1]} width={z.rect[2]} height={z.rect[3]} rx={6} fill={fill} stroke={stroke} strokeWidth={1.2} />
                : <Path d={z.path!} fill={fill} stroke={stroke} strokeWidth={1.2} />}
              <SvgText x={z.lx} y={z.ly + 3.5} textAnchor="middle" fontFamily={FONT_MONO} fontSize={10} fontWeight="700" letterSpacing={0.8}
                fill={on ? Colors.primary : Colors.textSecondary}>{ct(z.label)}</SvgText>
            </G>
          );
        })}
        <SvgText x={300} y={12} textAnchor="end" fontFamily={FONT_MONO} fontSize={8} fontWeight="700" letterSpacing={1} fill={Colors.textMuted}>NOSE ▸</SvgText>
      </Svg>
    </View>
  );
}

/** Insights: samma kabin som värmekarta. pct per säte (0–100) styr fyllnaden; texten visar säte och andel. */
export function SeatHeat({ pct }: { pct: Record<string, number> }) {
  useCrewSv();
  return (
    <View style={{ width: '100%', aspectRatio: VW / VH }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${VW} ${VH}`}>
        <Path d={HULL_PATH} fill={Colors.card} stroke={HULL} strokeWidth={1.5} />
        <Path d={WINDSCREEN_PATH} fill="none" stroke={HULL} strokeWidth={1.2} />
        {ZONES.map((z) => {
          const p = Math.round(pct[z.key] || 0);
          const fill = `rgba(0,200,232,${(0.08 + (p / 100) * 0.75).toFixed(3)})`;
          const stroke = p >= 40 ? Colors.primary : Colors.border;
          const ramp = !z.rect;
          return (
            <G key={z.key}>
              {z.rect
                ? <Rect x={z.rect[0]} y={z.rect[1]} width={z.rect[2]} height={z.rect[3]} rx={6} fill={fill} stroke={stroke} strokeWidth={1.2} />
                : <Path d={z.path!} fill={fill} stroke={stroke} strokeWidth={1.2} />}
              {ramp ? (
                <>
                  <SvgText x={z.lx} y={z.ly - 3} textAnchor="middle" fontFamily={FONT_MONO} fontSize={9} fontWeight="700" fill="#FFFFFF">{ct(z.label)}</SvgText>
                  <SvgText x={z.lx} y={z.ly + 11} textAnchor="middle" fontFamily={FONT_MONO} fontSize={10} fontWeight="800" fill="#FFFFFF">{`${p}%`}</SvgText>
                </>
              ) : (
                <>
                  <SvgText x={z.rect![0] + 10} y={z.ly + 3.5} fontFamily={FONT_MONO} fontSize={10} fontWeight="700" fill="#FFFFFF">{ct(z.label)}</SvgText>
                  <SvgText x={z.rect![0] + z.rect![2] - 10} y={z.ly + 3.5} textAnchor="end" fontFamily={FONT_MONO} fontSize={11} fontWeight="800" fill="#FFFFFF">{`${p}%`}</SvgText>
                </>
              )}
            </G>
          );
        })}
      </Svg>
    </View>
  );
}
