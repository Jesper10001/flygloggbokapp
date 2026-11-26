// Förbandsväljaren i crew-loggbokens Log flight (2026-11-26): helikoptrarna ovanifrån i kolonn flank vänster,
// flygriktning åt höger. Man trycker på den helikopter man satt i; nummer 1 = LEAD, övriga = TRAIL.
//   1 längst fram till höger · 2 snett bakom till vänster i flygriktningen (uppåt i bilden) · 3 rakt bakom 1 osv.
// Rutan visar de fyra första; resten (upp till nummer 20) ligger längre bak och nås genom att dra rutan åt höger
// eller trycka på pilen bakåt. Inget val av förbandets storlek (användarbeslut).
// Helikoptern är samma symbol som flyger mellan avgång och ankomst i pilotens Log flight (assets/Pilot-helicopter.PNG),
// tonad med tintColor och vriden så nosen pekar åt höger. Platsen glöder i rubrikraden: "LEAD" eller "TRAIL #7".
import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Image, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { FONT_MONO } from '../logbook-page/tokens';

export const FORMATION_MAX = 20;
const GLYPH = require('../../assets/Pilot-helicopter.PNG');
const ASPECT = 0.30;      // rutans höjd / bredd (lägre än förut; helikoptrarna är lika stora, mätta i bredd)
const ROW_GAP = 0.0975;   // höjdskillnad mellan de två raderna i rutans bredd
const STEP = 0.21;        // avstånd mellan helikoptrarna i rutans bredd
const FRONT = 0.20;       // nummer 1 sitter 20 % från högerkanten
const SIZE = 0.19;        // tryckytans storlek i rutans bredd

export function FormationPicker({ no, onChange }: { no: number; onChange: (no: number) => void }) {
  const [w, setW] = useState(0);
  const [boxH, setBoxH] = useState(0);
  const [atBack, setAtBack] = useState(false);
  const ref = useRef<ScrollView>(null);
  const sel = no >= 1 && no <= FORMATION_MAX ? no : 0;
  const h = boxH || w * ASPECT; // innerhöjden (utan ramen) så att innehållet aldrig blir högre än rutan
  const step = w * STEP;
  const contentW = w + (FORMATION_MAX - 4) * step;
  // Startläge: längst fram (nummer 1–4 syns). Vald plats längre bak → rulla så att den syns.
  const offsetFor = (k: number) => Math.max(0, contentW - w - Math.max(0, k - 4) * step);
  const didInit = useRef(false);
  useEffect(() => {
    if (!w || didInit.current) return;
    didInit.current = true;
    requestAnimationFrame(() => ref.current?.scrollTo({ x: offsetFor(sel), animated: false }));
  }, [w]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (k: number) => { Haptics.selectionAsync().catch(() => {}); onChange(k); };
  const back = (x: number) => ref.current?.scrollTo({ x: Math.max(0, x - w * 0.8), animated: true });
  const scrollX = useRef(0);

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 22 }}>
        <Text style={{ color: Colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 }}>Your helicopter</Text>
        {sel ? (
          <Text style={{
            fontFamily: FONT_MONO, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, color: Colors.primary,
            textShadowColor: Colors.primary + 'AA', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 8,
          }}>{sel === 1 ? 'LEAD' : `TRAIL #${sel}`}</Text>
        ) : null}
      </View>
      <View onLayout={(e) => { setW(e.nativeEvent.layout.width); setBoxH(e.nativeEvent.layout.height - 2); }}
        style={{ width: '100%', aspectRatio: 1 / ASPECT, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated, overflow: 'hidden' }}>
        {w ? (
          // Bara i sidled: ingen höjd att rulla i, ingen studs uppåt/nedåt.
          <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} nestedScrollEnabled
            alwaysBounceVertical={false} directionalLockEnabled bounces={false} style={{ height: h }}
            scrollEventThrottle={32} decelerationRate="fast"
            onScroll={(e) => { scrollX.current = e.nativeEvent.contentOffset.x; const b = scrollX.current < 4; if (b !== atBack) setAtBack(b); }}
            contentContainerStyle={{ width: contentW, height: h }}>
            {Array.from({ length: FORMATION_MAX }, (_, i) => i + 1).map((k) => {
              const on = sel === k;
              const tint = on ? Colors.primary : Colors.textMuted;
              const cx = contentW - FRONT * w - (k - 1) * step;
              const cy = h / 2 + (k % 2 ? 0.5 : -0.5) * ROW_GAP * w - 0.01 * w; // nummer 1, 3 … nedre raden
              const s = SIZE * w;
              return (
                <TouchableOpacity key={k} onPress={() => pick(k)} activeOpacity={0.75}
                  accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`Helicopter ${k}${k === 1 ? ', lead' : ''}`}
                  style={{ position: 'absolute', left: cx - s / 2, top: cy - s / 2, width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
                  <Image source={GLYPH} resizeMode="contain" style={{ width: '67%', height: '100%', transform: [{ rotate: '90deg' }], tintColor: tint }} />
                  <Text style={{ position: 'absolute', bottom: -2, fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '800', color: tint }}>{k}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}
        <Text pointerEvents="none" style={{ position: 'absolute', right: 10, top: 7, fontFamily: FONT_MONO, fontSize: 8, fontWeight: '700', letterSpacing: 1, color: Colors.textMuted }}>DIRECTION ▸</Text>
        {/* Pilen bakåt: visar helikoptrarna längre bak i förbandet (upp till 20). Göms när man är längst bak. */}
        {w && !atBack ? (
          <TouchableOpacity onPress={() => back(scrollX.current)} activeOpacity={0.7} accessibilityLabel="Show helicopters further back"
            hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
            style={{ position: 'absolute', left: 6, top: '50%', marginTop: -15, width: 30, height: 30, borderRadius: 15,
              alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.card + 'E6', borderWidth: 1, borderColor: Colors.border }}>
            <Ionicons name="chevron-back" size={18} color={Colors.primary} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}
