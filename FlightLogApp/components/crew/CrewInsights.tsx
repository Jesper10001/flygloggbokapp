// Insights i crew-läget, förslag B "Kabinen i centrum" (användarbeslut 2026-11-26). Samma kortstil som pilotens
// Insights (HeroTotals, mono-rubriker som HoursBank, LED-siffror, hårlinjer):
//   1. TOTAL CREW TIME: pilotens HeroTotals med crew-siffrorna (inkl. valbar period).
//   1b. HOURS BANK: pilotens kort (HoursBankView) med crew-fälten och intervallen All/3M/6M/1Y/This yr (CrewHoursBank).
//   2. YOUR SEAT: kabinen ovanifrån (samma ritning som sätesväljaren, components/crew/SeatMap) som värmekarta,
//      andel av timmarna per säte, och timmarna per säte i remsan under.
//   3. PROFILES (förslag C, 2026-11-26): alla typer av profiler man genomfört, senast genomförd överst, med årets
//      total, årets månader som rutor och hur många dagar sedan senast (utils/crewStats crewProfiles).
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
import { fmtHM, crewProfiles, daysAgoLabel, type ProfileKey } from '../../utils/crewStats';
import { CREW_COLORS } from '../../constants/crew';
import { SeatHeat } from './SeatMap';
import { CrewHoursBank } from './CrewHoursBank';
import { ct, useCrewSv } from '../../utils/crewLang';

const MONO = 'JetBrainsMono';
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

// Profilens färg (samma som i Log flight och loggboken).
const PROFILE_COLOR: Record<ProfileKey, string> = {
  nvg: CREW_COLORS.nvg, night: CREW_COLORS.night, formation: CREW_COLORS.formation, marksman: CREW_COLORS.marksman, door: CREW_COLORS.live,
  rappel: CREW_COLORS.rappel, fastrope: CREW_COLORS.fastRope, ladder: CREW_COLORS.rappel, fries: CREW_COLORS.rappel, hoist: CREW_COLORS.winch, swimmer: CREW_COLORS.winch,
  casevac: CREW_COLORS.dustoff, medevac: CREW_COLORS.dustoff, sling: CREW_COLORS.cargo, bambi: CREW_COLORS.cargo,
};

export function CrewInsights() {
  const C = useInsightsTheme();
  const S = useCrewFlightStore((s) => s.stats);
  const flights = useCrewFlightStore((s) => s.flights);
  useCrewSv(); // profilernas namn och sätena följer crew-språket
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
  // Profilerna: alla typer man genomfört, senast genomförd överst (utils/crewStats crewProfiles).
  const profiles = crewProfiles(flights);
  const curM = new Date().getMonth();

  const Card = ({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) => (
    <View style={[st.card, { backgroundColor: C.card, borderColor: C.border }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 13 }}>
        <Text style={[st.head, { color: C.text2 }]}>{title}</Text>
        {sub ? <Text style={[st.cap, { color: C.muted }]}>{sub}</Text> : null}
      </View>
      {children}
    </View>
  );

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, paddingBottom: tabSpace + 40, gap: 16 }}>
      <HeroTotals data={S} title="TOTAL CREW TIME" />
      <CrewHoursBank />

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

      {/* Profiler (förslag C): årets total, årets månader som rutor, dagar sedan senast. Senast genomförd överst. */}
      {profiles.length ? (
        <Card title="PROFILES" sub="THIS YEAR">
          <View style={{ paddingTop: 4 }}>
            {profiles.map((p, i) => {
              const color = PROFILE_COLOR[p.key];
              const value = p.unit === 'h' ? fmtHM(p.ytd) : String(p.ytd);
              const active = p.months.filter(Boolean).length;
              return (
                <View key={p.key} style={{ paddingVertical: 11, paddingHorizontal: 14, gap: 7, borderTopWidth: i ? 1 : 0, borderTopColor: C.separator }}>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                    <Text style={{ flex: 1, color: C.text, fontSize: 14, fontWeight: '600' }}>{ct(p.name)}</Text>
                    <Text style={{ fontFamily: FONT_LED7, fontSize: 18, fontWeight: '800', color: p.ytd ? color : C.muted }}>{value}</Text>
                    {p.unit ? <Text style={{ fontFamily: MONO, fontSize: 10, fontWeight: '700', color: C.muted, marginLeft: 3 }}>{p.unit}</Text> : null}
                  </View>
                  {/* Årets månader: fylld = profilen flögs den månaden; kommande månader streckade */}
                  <View style={{ flexDirection: 'row', gap: 2, height: 6 }}>
                    {p.months.map((on, m) => (
                      <View key={m} style={{ flex: 1, borderRadius: 2, backgroundColor: on ? color : m > curM ? 'transparent' : C.elevated,
                        borderWidth: m > curM ? 1 : 0, borderStyle: 'dashed', borderColor: C.border }} />
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={[st.cap8, { color: C.muted }]}>{active} OF {curM + 1} MONTHS</Text>
                    <Text style={[st.cap8, { color: p.daysAgo <= 30 ? C.success : p.daysAgo <= 90 ? C.gold : C.danger }]}>{daysAgoLabel(p.daysAgo).toUpperCase()}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  head: { fontFamily: MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.4 }, // = HoursBank
  cap: { fontFamily: MONO, fontSize: 9, fontWeight: '700', letterSpacing: 1.2 },
  cap8: { fontFamily: MONO, fontSize: 8, fontWeight: '700', letterSpacing: 1 },
});
