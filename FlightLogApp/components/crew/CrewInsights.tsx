// Insights i crew-läget: samma kortstil som pilotens Insights (HeroTotals, mono-etiketter, LED-siffror), men med
// det en helikopterbesättning vill följa: total tid, mörker (natt och NVG), skott (prickskytte och skarpskytte),
// förbandsflygning (LEAD/TRAIL), säte i helikoptern, firning och fast rope, roller, övning mot skarpt och typer.
// Allt räknas i utils/crewStats.ts.
import { useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useInsightsTheme } from '../insights/insightsTheme';
import { HeroTotals } from '../insights/HeroTotals';
import { FONT_LED7 } from '../logflight/tokens';
import { useTabBarSpace } from '../GlassTabBar';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { fmtHM, type Bucket } from '../../utils/crewStats';
import { CREW_COLORS, seatLabel, roleLong } from '../../constants/crew';
import { crewTypeLabel } from '../../constants/crewAircraft';

const MONO = 'JetBrainsMono';
const MON1 = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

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

  const Card = ({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) => (
    <View style={[st.card, { backgroundColor: C.card, borderColor: C.border }]}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 12 }}>
        <Text style={[st.head, { color: C.text2 }]}>{title}</Text>
        {sub ? <Text style={[st.cap8, { color: C.muted }]}>{sub}</Text> : null}
      </View>
      {children}
    </View>
  );
  const Big = ({ label, value, unit, color, align = 'flex-start', size = 26 }: { label: string; value: string; unit?: string; color?: string; align?: 'flex-start' | 'flex-end' | 'center'; size?: number }) => (
    <View style={{ flex: 1, padding: 14, gap: 3, alignItems: align }}>
      <Text style={[st.cap, { color: C.muted }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <Text style={{ fontFamily: FONT_LED7, fontWeight: '800', fontSize: size, color: color ?? C.text }}>{value}</Text>
        {unit ? <Text style={{ fontFamily: MONO, fontSize: 11, fontWeight: '700', color: C.primary }}>{unit}</Text> : null}
      </View>
    </View>
  );
  const Strip = ({ cells }: { cells: { l: string; v: string; c?: string }[] }) => (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.separator }}>
      {cells.map((s, i) => (
        <View key={s.l} style={{ flex: 1, paddingVertical: 9, paddingHorizontal: 6, alignItems: 'center', gap: 2, borderLeftWidth: i ? 1 : 0, borderLeftColor: C.separator }}>
          <Text style={{ fontFamily: FONT_LED7, fontWeight: '800', fontSize: 14, color: s.c ?? C.text }}>{s.v}</Text>
          <Text style={[st.cap8, { color: C.muted }]}>{s.l}</Text>
        </View>
      ))}
    </View>
  );
  // Staplar per månad (de senaste 12). value = höjd, part = ljusare del i stapeln (t.ex. mörker av timmarna).
  const Bars = ({ values, part, color, partColor }: { values: number[]; part?: number[]; color: string; partColor?: string }) => {
    const max = Math.max(...values, 0.0001);
    return (
      <View style={{ paddingHorizontal: 14, paddingBottom: 12, paddingTop: 10 }}>
        <View style={{ height: 70, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
          {values.map((v, i) => (
            <View key={i} style={{ flex: 1, height: `${Math.max(v > 0 ? 4 : 1, (v / max) * 100)}%`, borderRadius: 3, backgroundColor: v > 0 ? color + '55' : C.elevated, overflow: 'hidden', justifyContent: 'flex-end' }}>
              {part && part[i] > 0 ? <View style={{ height: `${Math.min(100, (part[i] / Math.max(v, 0.0001)) * 100)}%`, backgroundColor: partColor ?? color }} /> : null}
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 4, marginTop: 4 }}>
          {S.months.map((m) => <Text key={m.ym} style={{ flex: 1, textAlign: 'center', fontFamily: MONO, fontSize: 8, color: C.muted }}>{MON1[Number(m.ym.slice(5)) - 1]}</Text>)}
        </View>
      </View>
    );
  };
  // Fördelning (säte, roll, typ): rad per hink med andel av timmarna.
  const Split = ({ buckets, label, color }: { buckets: Bucket[]; label: (k: string) => string; color: string }) => (
    <View style={{ paddingHorizontal: 14, paddingBottom: 14, paddingTop: 8, gap: 9 }}>
      {buckets.length === 0 ? <Text style={{ color: C.muted, fontSize: 12 }}>Nothing logged yet.</Text> : buckets.slice(0, 6).map((b) => {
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

  const dark = S.months.reduce((n, m) => n + m.dark, 0);
  const rounds = S.marksman + S.live;
  const formTotal = S.lead + S.trail;

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, paddingBottom: tabSpace + 40, gap: 16 }}>
      {/* Total tid: pilotens HeroTotals-kort med crew-siffrorna (inkl. valbar period) */}
      <HeroTotals data={S} title="TOTAL CREW TIME" />

      {/* Mörker */}
      <Card title="DARKNESS" sub={`${pct(Math.max(S.night, S.nvg), S.total)}% OF YOUR TIME`}>
        <View style={{ flexDirection: 'row' }}>
          <Big label="NVG" value={fmtHM(S.nvg)} unit="h" color={CREW_COLORS.nvg} />
          <Big label="NIGHT" value={fmtHM(S.night)} unit="h" color={CREW_COLORS.night} align="flex-end" />
        </View>
        <Bars values={S.months.map((m) => m.hours)} part={S.months.map((m) => m.dark)} color={C.primary} partColor={CREW_COLORS.nvg} />
        <Strip cells={[{ l: 'NVG THIS YEAR', v: fmtHM(S.nvgYtd), c: CREW_COLORS.nvg }, { l: 'NIGHT THIS YEAR', v: fmtHM(S.nightYtd), c: CREW_COLORS.night }, { l: 'DARK, 12 MO', v: fmtHM(dark) }]} />
      </Card>

      {/* Skott */}
      <Card title="ROUNDS FIRED" sub={`${rounds} IN TOTAL`}>
        <View style={{ flexDirection: 'row' }}>
          <Big label="MARKSMAN" value={String(S.marksman)} color={CREW_COLORS.marksman} />
          <Big label="LIVE FIRE" value={String(S.live)} color={CREW_COLORS.live} align="flex-end" />
        </View>
        {rounds > 0 && (
          <View style={{ marginHorizontal: 14, height: 8, borderRadius: 4, flexDirection: 'row', overflow: 'hidden', backgroundColor: C.elevated }}>
            <View style={{ flex: S.marksman || 0.0001, backgroundColor: CREW_COLORS.marksman }} />
            <View style={{ flex: S.live || 0.0001, backgroundColor: CREW_COLORS.live }} />
          </View>
        )}
        <Bars values={S.months.map((m) => m.rounds)} color={CREW_COLORS.marksman} />
        <Strip cells={[{ l: 'MARKSMAN, YEAR', v: String(S.marksmanYtd), c: CREW_COLORS.marksman }, { l: 'LIVE FIRE, YEAR', v: String(S.liveYtd), c: CREW_COLORS.live }]} />
      </Card>

      {/* Förbandsflygning */}
      <Card title="FORMATION" sub={`${pct(S.formationHours, S.total)}% OF YOUR TIME`}>
        <View style={{ flexDirection: 'row' }}>
          <Big label="FLIGHTS" value={String(S.formationFlights)} color={CREW_COLORS.formation} />
          <Big label="HOURS" value={fmtHM(S.formationHours)} unit="h" align="flex-end" />
        </View>
        {formTotal > 0 && (
          <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 6 }}>
            <View style={{ height: 22, borderRadius: 11, flexDirection: 'row', overflow: 'hidden', backgroundColor: C.elevated }}>
              {S.lead > 0 && <View style={{ flex: S.lead, backgroundColor: CREW_COLORS.formation, justifyContent: 'center', paddingLeft: 10 }}><Text style={st.barText}>LEAD {S.lead}</Text></View>}
              {S.trail > 0 && <View style={{ flex: S.trail, backgroundColor: CREW_COLORS.formation + '66', justifyContent: 'center', alignItems: 'flex-end', paddingRight: 10 }}><Text style={[st.barText, { color: C.text }]}>TRAIL {S.trail}</Text></View>}
            </View>
          </View>
        )}
      </Card>

      {/* Säte */}
      <Card title="YOUR SEAT" sub="SHARE OF HOURS">
        <Split buckets={S.seats} label={seatLabel} color={C.primary} />
      </Card>

      {/* Insättningar */}
      <Card title="INSERTIONS">
        <View style={{ flexDirection: 'row' }}>
          <Big label="RAPPEL" value={String(S.rappels)} color={CREW_COLORS.rappel} />
          <Big label="FAST ROPE" value={String(S.fastRopes)} color={CREW_COLORS.fastRope} align="flex-end" />
        </View>
        <Strip cells={[{ l: 'RAPPEL, YEAR', v: String(S.rappelsYtd), c: CREW_COLORS.rappel }, { l: 'FAST ROPE, YEAR', v: String(S.fastRopesYtd), c: CREW_COLORS.fastRope }]} />
      </Card>

      {/* Roller + övning/skarpt */}
      <Card title="YOUR ROLE" sub={`TRAINING ${pct(S.training, S.total)}%`}>
        <Split buckets={S.roles} label={roleLong} color={C.gold} />
        <Strip cells={[{ l: 'OPERATIONAL', v: fmtHM(S.operational) }, { l: 'TRAINING', v: fmtHM(S.training), c: CREW_COLORS.training }]} />
      </Card>

      {/* Typer */}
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
  barText: { fontFamily: MONO, fontSize: 9.5, fontWeight: '800', letterSpacing: 1, color: '#06122A' },
});
