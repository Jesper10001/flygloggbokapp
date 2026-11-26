// Insights i crew-läget, förslag B "Kabinen i centrum" (användarbeslut 2026-11-26). Samma kortstil som pilotens
// Insights (HeroTotals, mono-rubriker som HoursBank, LED-siffror, hårlinjer):
//   1. TOTAL CREW TIME: pilotens HeroTotals med crew-siffrorna (inkl. valbar period).
//   2. YOUR SEAT: kabinen ovanifrån (samma ritning som sätesväljaren, components/crew/SeatMap) som värmekarta,
//      andel av timmarna per säte, och timmarna per säte i remsan under.
//   3. THIS YEAR: en rad per moment (NVG, natt, skott, firning + fast rope, vinsch, patienter, cargo-drops, förband) med årets siffra, ändringen
//      mot samma period förra året och en kurva över de senaste 12 månaderna.
//   4. Your role och Aircraft types (fördelning av timmarna).
// Allt räknas i utils/crewStats.ts.
import { useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import Svg, { Path, Circle } from 'react-native-svg';
import { useInsightsTheme } from '../insights/insightsTheme';
import { HeroTotals } from '../insights/HeroTotals';
import { FONT_LED7 } from '../logflight/tokens';
import { useTabBarSpace } from '../GlassTabBar';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { fmtHM, type Bucket } from '../../utils/crewStats';
import { CREW_COLORS, roleLong } from '../../constants/crew';
import { crewTypeLabel } from '../../constants/crewAircraft';
import { SeatHeat } from './SeatMap';

const MONO = 'JetBrainsMono';
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

/** Kurva över 12 månader: yta + linje + markerad slutpunkt. */
function Spark({ values, color }: { values: number[]; color: string }) {
  const w = 86, h = 28;
  const max = Math.max(...values, 0.0001);
  const pts = values.map((v, i) => [i * (w / Math.max(1, values.length - 1)), h - 3 - (v / max) * (h - 6)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <Path d={`${d} L${w} ${h} L0 ${h} Z`} fill={color} fillOpacity={0.14} />
      <Path d={d} fill="none" stroke={color} strokeWidth={1.6} />
      {last ? <Circle cx={last[0]} cy={last[1]} r={2.6} fill={color} /> : null}
    </Svg>
  );
}

export function CrewInsights() {
  const C = useInsightsTheme();
  const S = useCrewFlightStore((s) => s.stats);
  const load = useCrewFlightStore((s) => s.load);
  const tabSpace = useTabBarSpace();
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (S.flights === 0) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 40 }}>
        <Ionicons name="analytics-outline" size={40} color={C.muted} />
        <Text style={{ color: C.text2, fontSize: 15, fontWeight: '700' }}>No flights yet</Text>
        <Text style={{ color: C.muted, fontSize: 12.5, textAlign: 'center' }}>Log a crew flight to see your hours, rounds, NVG and formation build up here.</Text>
      </View>
    );
  }

  const seatHours = (k: string) => S.seats.find((b) => b.key === k)?.hours ?? 0;
  const seatPct = Object.fromEntries(['LEFT', 'MIDDLE', 'RIGHT', 'RAMP'].map((k) => [k, pct(seatHours(k), S.total)]));
  const roundsYtd = S.marksmanYtd + S.liveYtd;
  const ropesYtd = S.rappelsYtd + S.fastRopesYtd;
  const hoistsYtd = S.hoistOpYtd + S.hoistSwimYtd;
  const formYtd = S.months.filter((m) => m.ym.startsWith(String(new Date().getFullYear()))).reduce((a, m) => a + m.formation, 0);
  const delta = (cur: number, prev: number) => {
    if (prev <= 0) return cur > 0 ? { text: 'new this year', up: true } : null;
    const d = Math.round(((cur - prev) / prev) * 100);
    return { text: `${d >= 0 ? '+' : '−'}${Math.abs(d)}% vs last year`, up: d >= 0 };
  };
  const rows: { name: string; color: string; value: string; unit: string; series: number[]; d: ReturnType<typeof delta> }[] = [
    { name: 'NVG', color: CREW_COLORS.nvg, value: fmtHM(S.nvgYtd), unit: 'h', series: S.months.map((m) => m.nvg), d: delta(S.nvgYtd, S.prev.nvg) },
    { name: 'Night', color: CREW_COLORS.night, value: fmtHM(S.nightYtd), unit: 'h', series: S.months.map((m) => m.night), d: delta(S.nightYtd, S.prev.night) },
    { name: 'Rounds fired', color: CREW_COLORS.marksman, value: String(roundsYtd), unit: '', series: S.months.map((m) => m.rounds), d: delta(roundsYtd, S.prev.rounds) },
    { name: 'Rappel + fast rope', color: CREW_COLORS.rappel, value: String(ropesYtd), unit: '', series: S.months.map((m) => m.ropes), d: delta(ropesYtd, S.prev.ropes) },
    { name: 'Hoists', color: CREW_COLORS.winch, value: String(hoistsYtd), unit: '', series: S.months.map((m) => m.hoists), d: delta(hoistsYtd, S.prev.hoists) },
    { name: 'Patients', color: CREW_COLORS.dustoff, value: String(S.patientsYtd), unit: '', series: S.months.map((m) => m.patients), d: delta(S.patientsYtd, S.prev.patients) },
    { name: 'Cargo drops', color: CREW_COLORS.cargo, value: String(S.dropsYtd), unit: '', series: S.months.map((m) => m.drops), d: delta(S.dropsYtd, S.prev.drops) },
    { name: 'Formation', color: CREW_COLORS.formation, value: String(formYtd), unit: 'fl', series: S.months.map((m) => m.formation), d: delta(formYtd, S.prev.formation) },
  ];

  const Card = ({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) => (
    <View style={[st.card, { backgroundColor: C.card, borderColor: C.border }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 13 }}>
        <Text style={[st.head, { color: C.text2 }]}>{title}</Text>
        {sub ? <Text style={[st.cap, { color: C.muted }]}>{sub}</Text> : null}
      </View>
      {children}
    </View>
  );
  const Split = ({ buckets, label, color }: { buckets: Bucket[]; label: (k: string) => string; color: string }) => (
    <View style={{ paddingHorizontal: 14, paddingBottom: 14, paddingTop: 10, gap: 9 }}>
      {buckets.slice(0, 6).map((b) => {
        const p = pct(b.hours, S.total);
        return (
          <View key={b.key} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>{label(b.key)}</Text>
              <Text style={{ fontFamily: MONO, fontSize: 11, color: C.text2 }}>{fmtHM(b.hours)} · {b.flights} fl · <Text style={{ color }}>{p}%</Text></Text>
            </View>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: C.elevated, overflow: 'hidden' }}>
              <View style={{ width: `${Math.max(2, p)}%`, height: 6, borderRadius: 3, backgroundColor: color }} />
            </View>
          </View>
        );
      })}
    </View>
  );

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, paddingBottom: tabSpace + 40, gap: 16 }}>
      <HeroTotals data={S} title="TOTAL CREW TIME" />

      {/* Sätet: kabinen som värmekarta */}
      <Card title="YOUR SEAT" sub="SHARE OF HOURS">
        <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 }}>
          <SeatHeat pct={seatPct} />
        </View>
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.separator }}>
          {['RIGHT', 'LEFT', 'MIDDLE', 'RAMP'].map((k, i) => (
            <View key={k} style={{ flex: 1, alignItems: 'center', paddingVertical: 9, gap: 3, borderLeftWidth: i ? 1 : 0, borderLeftColor: C.separator }}>
              <Text style={{ fontFamily: MONO, fontSize: 12, fontWeight: '700', color: C.text }}>{fmtHM(seatHours(k))}</Text>
              <Text style={[st.cap8, { color: C.muted }]}>{k}</Text>
            </View>
          ))}
        </View>
      </Card>

      {/* I år: en rad per moment med kurva och jämförelse */}
      <Card title="THIS YEAR" sub="12 MONTHS">
        <View style={{ paddingTop: 6 }}>
          {rows.map((r, i) => (
            <View key={r.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 14, borderTopWidth: i ? 1 : 0, borderTopColor: C.separator }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>{r.name}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
                  <Text style={{ fontFamily: FONT_LED7, fontSize: 16, fontWeight: '800', color: r.color }}>{r.value}</Text>
                  {r.unit ? <Text style={{ fontFamily: MONO, fontSize: 10, fontWeight: '700', color: C.muted }}>{r.unit}</Text> : null}
                </View>
                {r.d ? <Text style={{ fontFamily: MONO, fontSize: 8.5, fontWeight: '700', color: r.d.up ? C.success : C.danger, marginTop: 2 }}>{r.d.text}</Text> : null}
              </View>
              <Spark values={r.series} color={r.color} />
            </View>
          ))}
        </View>
      </Card>

      <Card title="YOUR ROLE" sub={`TRAINING ${pct(S.training, S.total)}%`}>
        <Split buckets={S.roles} label={roleLong} color={C.gold} />
      </Card>

      <Card title="AIRCRAFT TYPES">
        <Split buckets={S.types.map((t) => ({ key: t.type, hours: t.hours, flights: t.flights }))} label={crewTypeLabel} color={C.primary} />
      </Card>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  head: { fontFamily: MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.4 }, // = HoursBank
  cap: { fontFamily: MONO, fontSize: 9, fontWeight: '700', letterSpacing: 1.2 },
  cap8: { fontFamily: MONO, fontSize: 8, fontWeight: '700', letterSpacing: 1 },
});
