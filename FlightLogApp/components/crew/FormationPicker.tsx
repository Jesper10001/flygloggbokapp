// Förbandsväljaren i crew-loggbokens Log flight (2026-11-26): upp till fyra helikoptrar ovanifrån i kolonn flank
// vänster, flygriktning åt höger. Man trycker på den helikopter man satt i; nummer 1 = LEAD, övriga = TRAIL.
//   1 längst fram till höger · 2 snett bakom till vänster i flygriktningen (uppåt i bilden) · 3 rakt bakom 1, längre
//   bak än 2 · 4 till 3 som 2 till 1.
// Helikoptern är samma symbol som flyger mellan avgång och ankomst i pilotens Log flight (assets/Pilot-helicopter.PNG),
// tonad med tintColor och vriden så nosen pekar åt höger. Platsen glöder nere till höger: "LEAD" eller "TRAIL #3".
import { View, Text, TouchableOpacity, Image } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { FONT_MONO } from '../logbook-page/tokens';
import { SlideToggle } from '../logflight/SlideToggle';

// Position i procent av rutan (320 × 120).
const POS: Record<number, [number, number]> = { 1: [80, 58], 2: [59, 32], 3: [38, 58], 4: [17, 32] };
const GLYPH = require('../../assets/Pilot-helicopter.PNG');

export function FormationPicker({ no, size, onChange }: {
  no: number; size: number; onChange: (no: number, size: number) => void;
}) {
  const n = size >= 2 && size <= 4 ? size : 4;
  const sel = no >= 1 && no <= n ? no : 0;
  const pick = (k: number) => { Haptics.selectionAsync().catch(() => {}); onChange(k, n); };
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: Colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 }}>Your helicopter</Text>
        <SlideToggle options={[{ value: '2', label: '2' }, { value: '3', label: '3' }, { value: '4', label: '4' }]} value={String(n)}
          onChange={(v) => { const k = Number(v); onChange(sel > k ? k : sel, k); }} />
      </View>
      <View style={{ width: '100%', aspectRatio: 320 / 120, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated, overflow: 'hidden' }}>
        <Text style={{ position: 'absolute', right: 10, top: 7, fontFamily: FONT_MONO, fontSize: 8, fontWeight: '700', letterSpacing: 1, color: Colors.textMuted }}>DIRECTION ▸</Text>
        {[1, 2, 3, 4].slice(0, n).map((k) => {
          const on = sel === k;
          const tint = on ? Colors.primary : Colors.textMuted;
          const [x, y] = POS[k];
          return (
            <TouchableOpacity key={k} onPress={() => pick(k)} activeOpacity={0.75}
              accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`Helicopter ${k}${k === 1 ? ', lead' : ''}`}
              style={{ position: 'absolute', left: `${x - 9.5}%`, top: `${y - 25}%`, width: '19%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Image source={GLYPH} resizeMode="contain" style={{ width: '67%', height: '100%', transform: [{ rotate: '90deg' }], tintColor: tint }} />
              <Text style={{ position: 'absolute', bottom: -2, fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '800', color: tint }}>{k}</Text>
            </TouchableOpacity>
          );
        })}
        {sel ? (
          <Text style={{
            position: 'absolute', right: 12, bottom: 8, fontFamily: FONT_MONO, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, color: Colors.primary,
            textShadowColor: Colors.primary + 'AA', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 8,
          }}>{sel === 1 ? 'LEAD' : `TRAIL #${sel}`}</Text>
        ) : null}
      </View>
    </View>
  );
}
