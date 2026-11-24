// Skylten under Plays landning (components/FlightReplay.tsx replayChip): inflygningens typ eller banan och skedet,
// t.ex. "ILS 19 · On glide path 3°" eller "RWY 26 · Touchdown". Cyan när en loggad inflygning flygs, annars neutral.
// Design 2026-11-23, artifact Xbqp4hTxLnfjQ1qZvt5oB2. tag (2026-11-24): liten rad ovanför texten som säger vilken
// del man är på, t.ex. "STOP 1 · ESSB · LOW APPROACH".
import { View, Text } from 'react-native';
import { FONT_MONO } from './logbook-page/tokens';

export function ReplayChip({ code, text, approach, tag, top }: { code: string; text: string; approach: boolean; tag?: string; top: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top, left: 12, right: 12, alignItems: 'center', zIndex: 17 }}>
      <View accessibilityRole="text" accessibilityLabel={`${tag ? `${tag}, ` : ''}${code}, ${text}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 14,
          backgroundColor: 'rgba(10,22,40,0.88)', borderWidth: 1, borderColor: approach ? 'rgba(0,200,232,0.45)' : 'rgba(255,255,255,0.22)' }}>
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, backgroundColor: approach ? '#00C8E8' : 'rgba(255,255,255,0.14)' }}>
          <Text style={{ fontFamily: FONT_MONO, fontSize: 12, fontWeight: '800', letterSpacing: 1, color: approach ? '#06121F' : '#FFFFFF' }}>{code}</Text>
        </View>
        <View style={{ gap: 1 }}>
          {tag ? <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 1.2, color: '#FFB830' }}>{tag}</Text> : null}
          <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>{text}</Text>
        </View>
      </View>
    </View>
  );
}
