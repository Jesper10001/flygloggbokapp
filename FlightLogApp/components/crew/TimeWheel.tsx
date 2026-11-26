// Tidshjulen i crew-loggbokens Log flight (2026-11-26): timmar (0–30) och minuter (0–59) dras upp och ner
// var för sig och snäpper på plats, som larmväljaren i iPhone. Ren JS (ScrollView + snapToInterval), inget
// nytt native-paket. Valt värde står stort i ljusa raden i mitten; raderna över och under är dämpade.
import { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, type NativeSyntheticEvent, type NativeScrollEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { FONT_LED7 } from '../logflight/tokens';

const ROW = 22;
const VISIBLE = 3; // en rad över och en under den valda

function Wheel({ max, value, onChange, label, onGrab, onRelease }: {
  max: number; value: number; onChange: (v: number) => void; label: string; onGrab?: () => void; onRelease?: () => void;
}) {
  const ref = useRef<ScrollView>(null);
  const [live, setLive] = useState(value);
  const dragging = useRef(false);
  const lastLive = useRef(value);
  const items = useRef(Array.from({ length: max + 1 }, (_, i) => String(i).padStart(2, '0'))).current;

  // Värdet ändras utifrån (Repeat, redigering) → rulla dit utan animation.
  useEffect(() => {
    if (dragging.current) return;
    setLive(value); lastLive.current = value;
    ref.current?.scrollTo({ y: value * ROW, animated: false });
  }, [value]);

  const idx = (e: NativeSyntheticEvent<NativeScrollEvent>) => Math.max(0, Math.min(max, Math.round(e.nativeEvent.contentOffset.y / ROW)));
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    dragging.current = false; onRelease?.();
    const i = idx(e);
    setLive(i);
    if (i !== value) onChange(i);
  };

  return (
    <View style={{ width: 44, height: ROW * VISIBLE }}>
      <ScrollView ref={ref} showsVerticalScrollIndicator={false} nestedScrollEnabled
        snapToInterval={ROW} decelerationRate="fast" scrollEventThrottle={16}
        contentOffset={{ x: 0, y: value * ROW }}
        contentContainerStyle={{ paddingVertical: ROW * ((VISIBLE - 1) / 2) }}
        onScrollBeginDrag={() => { dragging.current = true; onGrab?.(); }}
        onScroll={(e) => { const i = idx(e); if (i !== lastLive.current) { lastLive.current = i; setLive(i); Haptics.selectionAsync().catch(() => {}); } }}
        onMomentumScrollEnd={settle}
        onScrollEndDrag={(e) => { if (!(e.nativeEvent.velocity && Math.abs(e.nativeEvent.velocity.y) > 0.05)) settle(e); }}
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
  const m = min % 60;
  return (
    <View style={{ height: ROW * VISIBLE, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, alignSelf: 'stretch' }}>
      {/* Ljusa raden i mitten */}
      <View pointerEvents="none" style={{
        position: 'absolute', left: 4, right: 4, top: ROW * ((VISIBLE - 1) / 2) - 1, height: ROW + 2,
        borderRadius: 8, backgroundColor: Colors.primary + '1A', borderWidth: 1, borderColor: Colors.primary + '44',
      }} />
      <Wheel max={30} value={h} label="Hours" onChange={(v) => onChange(v * 60 + m)} onGrab={onGrab} onRelease={onRelease} />
      <Text style={{ fontFamily: FONT_LED7, fontSize: 20, fontWeight: '800', color: '#FFFFFF', marginTop: -2 }}>:</Text>
      <Wheel max={59} value={m} label="Minutes" onChange={(v) => onChange(h * 60 + v)} onGrab={onGrab} onRelease={onRelease} />
    </View>
  );
}
