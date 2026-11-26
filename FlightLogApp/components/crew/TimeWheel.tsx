// Tidshjulen i crew-loggbokens Log flight (2026-11-26): timmar (0–30) och minuter i femtal (00–55) dras upp och ner
// var för sig och snäpper på plats, som larmväljaren i iPhone. Ren JS (ScrollView + snapToInterval), inget
// nytt native-paket. Valt värde står stort i ljusa raden i mitten; raderna över och under är dämpade.
import { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, type NativeSyntheticEvent, type NativeScrollEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { FONT_LED7 } from '../logflight/tokens';

const ROW = 22;
const VISIBLE = 3; // en rad över och en under den valda

function Wheel({ max, step = 1, value, onChange, label, onGrab, onRelease }: {
  max: number; step?: number; value: number; onChange: (v: number) => void; label: string; onGrab?: () => void; onRelease?: () => void;
}) {
  const ref = useRef<ScrollView>(null);
  const [live, setLive] = useState(value);
  const dragging = useRef(false);
  const momentum = useRef(false);
  const endTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLive = useRef(value);
  const items = useRef(Array.from({ length: max + 1 }, (_, i) => String(i * step).padStart(2, '0'))).current;

  // Värdet ändras utifrån (Repeat, redigering) → rulla dit utan animation.
  useEffect(() => {
    if (dragging.current) return;
    setLive(value); lastLive.current = value;
    ref.current?.scrollTo({ y: value * ROW, animated: false });
  }, [value]);

  const idx = (e: NativeSyntheticEvent<NativeScrollEvent>) => Math.max(0, Math.min(max, Math.round(e.nativeEvent.contentOffset.y / ROW)));
  // Landa alltid exakt på en rad: om hjulet stannat mellan två rader (släppt utan fart, eller snäppningen
  // avbröts) rullas det till närmaste rad. Utan det kunde hjulet bli stående halvvägs.
  const settle = (y: number) => {
    dragging.current = false; momentum.current = false; onRelease?.();
    const i = Math.max(0, Math.min(max, Math.round(y / ROW)));
    if (Math.abs(y - i * ROW) > 0.5) ref.current?.scrollTo({ y: i * ROW, animated: true });
    setLive(i); lastLive.current = i;
    if (i !== value) onChange(i);
  };
  useEffect(() => () => { if (endTimer.current) clearTimeout(endTimer.current); }, []);

  return (
    <View style={{ width: 44, height: ROW * VISIBLE }}>
      <ScrollView ref={ref} showsVerticalScrollIndicator={false} nestedScrollEnabled
        snapToInterval={ROW} decelerationRate="fast" scrollEventThrottle={16}
        contentOffset={{ x: 0, y: value * ROW }}
        contentContainerStyle={{ paddingVertical: ROW * ((VISIBLE - 1) / 2) }}
        onScrollBeginDrag={() => { if (endTimer.current) clearTimeout(endTimer.current); dragging.current = true; momentum.current = false; onGrab?.(); }}
        onMomentumScrollBegin={() => { momentum.current = true; if (endTimer.current) clearTimeout(endTimer.current); }}
        onScroll={(e) => { const i = idx(e); if (i !== lastLive.current) { lastLive.current = i; setLive(i); Haptics.selectionAsync().catch(() => {}); } }}
        onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.y)}
        onScrollEndDrag={(e) => {
          // Släppt: kommer ingen fart (momentum) inom kort landar hjulet där det är, på närmaste rad.
          const y = e.nativeEvent.contentOffset.y;
          if (endTimer.current) clearTimeout(endTimer.current);
          endTimer.current = setTimeout(() => { if (!momentum.current) settle(y); }, 120);
        }}
        accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min: 0, max, now: value }}
        onAccessibilityAction={(e) => {
          const d = e.nativeEvent.actionName === 'increment' ? 1 : e.nativeEvent.actionName === 'decrement' ? -1 : 0;
          if (d) onChange(Math.max(0, Math.min(max, value + d)));
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}>
        {items.map((t, i) => {
          const d = Math.abs(i - live);
          return (
            <View key={t} style={{ height: ROW, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{
                fontFamily: FONT_LED7, fontWeight: '800', fontSize: d === 0 ? 22 : 15,
                color: d === 0 ? '#FFFFFF' : Colors.textMuted, opacity: d === 0 ? 1 : d === 1 ? 0.8 : 0.35,
              }}>{t}</Text>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Timmar och minuter. `min` = total tid i minuter; onChange får nya totalen. */
export function TimeWheel({ min, onChange, onGrab, onRelease }: {
  min: number; onChange: (min: number) => void; onGrab?: () => void; onRelease?: () => void;
}) {
  const h = Math.min(30, Math.floor(min / 60));
  // Minuterna i femtal (användarbeslut): äldre flygningar med t.ex. 1:23 visas på närmaste femtal och
  // behåller sin tid tills man drar i ett hjul.
  const m5 = Math.min(11, Math.round((min % 60) / 5));
  return (
    <View style={{ height: ROW * VISIBLE, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, alignSelf: 'stretch' }}>
      {/* Ljusa raden i mitten */}
      <View pointerEvents="none" style={{
        position: 'absolute', left: 4, right: 4, top: ROW * ((VISIBLE - 1) / 2) - 1, height: ROW + 2,
        borderRadius: 8, backgroundColor: Colors.primary + '1A', borderWidth: 1, borderColor: Colors.primary + '44',
      }} />
      <Wheel max={30} value={h} label="Hours" onChange={(v) => onChange(v * 60 + m5 * 5)} onGrab={onGrab} onRelease={onRelease} />
      <Text style={{ fontFamily: FONT_LED7, fontSize: 20, fontWeight: '800', color: '#FFFFFF', marginTop: -2 }}>:</Text>
      <Wheel max={11} step={5} value={m5} label="Minutes" onChange={(v) => onChange(h * 60 + v * 5)} onGrab={onGrab} onRelease={onRelease} />
    </View>
  );
}
