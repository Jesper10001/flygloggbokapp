// Insights i crew-läget, förslag B "Kabinen i centrum" (användarbeslut 2026-11-26). Samma kortstil som pilotens
// Insights (HeroTotals, mono-rubriker som HoursBank, LED-siffror, hårlinjer):
//   1. TOTAL CREW TIME: pilotens HeroTotals med crew-siffrorna (inkl. valbar period).
//   1b. HOURS BANK: pilotens kort (HoursBankView) med crew-fälten och intervallen All/3M/6M/1Y/This yr (CrewHoursBank).
//   2. YOUR SEAT: kabinen ovanifrån (samma ritning som sätesväljaren, components/crew/SeatMap) som värmekarta,
//      andel av timmarna per säte, och timmarna per säte i remsan under.
//   3. PROFILES (förslag C, 2026-11-26): alla typer av profiler man genomfört, senast genomförd överst, med årets
//      total, årets månader som rutor och hur många dagar sedan senast (utils/crewStats crewProfiles).
// Allt räknas i utils/crewStats.ts.
import { useCallback, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useInsightsTheme } from '../insights/insightsTheme';
import { HeroTotals } from '../insights/HeroTotals';
import { useTabBarSpace } from '../GlassTabBar';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { fmtHM, crewProfiles, daysAgoLabel, passHours } from '../../utils/crewStats';
import { passKindLabel } from '../../constants/crew';
import { SeatHeat } from './SeatMap';
import { CrewHoursBank } from './CrewHoursBank';
import { ct, useCrewSv } from '../../utils/crewLang';

const MONO = 'JetBrainsMono';
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

// Profiles (design B, användarbeslut 2026-11-27): grupperade efter hur länge sedan profilen flögs senast, i en
// enda färg (appens cyan). Bara styrkan skiljer grupperna: full = senaste 30 dagarna, halv = 31–90, svag = äldre.
const GROUPS: { title: string; sv: string; o: number; test: (d: number) => boolean }[] = [
  { title: 'LAST 30 DAYS', sv: 'SENASTE 30 DAGARNA', o: 1, test: (d) => d <= 30 },
  { title: '31–90 DAYS AGO', sv: 'FÖR 31–90 DAGAR SEDAN', o: 0.55, test: (d) => d > 30 && d <= 90 },
  { title: 'OVER 90 DAYS AGO', sv: 'FÖR ÖVER 90 DAGAR SEDAN', o: 0.25, test: (d) => d > 90 },
];
// "Today" / "Idag" osv. när crew-språket är svenska.
const agoSv = (d: number) => (d <= 0 ? 'Idag' : d === 1 ? 'Igår' : `${d} dagar sedan`);
const TIMELINE_MAX = 150; // dagar; äldre hamnar längst till höger

export function CrewInsights() {
  const C = useInsightsTheme();
  const S = useCrewFlightStore((s) => s.stats);
  const flights = useCrewFlightStore((s) => s.flights);
  const sv = useCrewSv(); // profilernas namn, gruppernas rubriker och sätena följer crew-språket
  const load = useCrewFlightStore((s) => s.load);
  const tabSpace = useTabBarSpace();
  const [range, setRange] = useState<'ytd' | '1y' | 'all'>('all');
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
  // Andelen räknas bland timmarna som HAR ett säte (2026-11-27): backfill och importerade pass utan säte skulle
  // annars dra ner summan under 100 %. Hur mycket som saknar säte står under kortet.
  const seatTotal = ['LEFT', 'MIDDLE', 'RIGHT', 'RAMP'].reduce((a, k) => a + seatHours(k), 0);
  const seatPct = Object.fromEntries(['LEFT', 'MIDDLE', 'RIGHT', 'RAMP'].map((k) => [k, pct(seatHours(k), seatTotal)]));
  // Profilerna: alla typer man genomfört, senast genomförd överst (utils/crewStats crewProfiles).
  const profiles = crewProfiles(flights);
  // Profilernas period (2026-11-27): I år, senaste året eller alla år (backfill räknas bara i alla år).
  const valueOf = (p: { ytd: number; y1: number; total: number }) => (range === 'ytd' ? p.ytd : range === '1y' ? p.y1 : p.total);
  const RANGES: { k: 'ytd' | '1y' | 'all'; en: string; sv: string }[] = [{ k: 'ytd', en: 'YTD', sv: 'I ÅR' }, { k: '1y', en: '1Y', sv: '1 ÅR' }, { k: 'all', en: 'ALL', sv: 'TOTALT' }];
  const curM = new Date().getMonth();
  // Pass (2026-11-27): timmar per passets syfte, en färg i olika styrka (som Profiles). Visas när något pass har ett syfte.
  const kinds = passHours(flights).filter((k) => k.key);
  const kindsTotal = kinds.reduce((a, k) => a + k.hours, 0);
  const KIND_O = [1, 0.75, 0.55, 0.4, 0.3, 0.22, 0.15];

  const Card = ({ title, sub, right, children }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode }) => (
    <View style={[st.card, { backgroundColor: C.card, borderColor: C.border }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 13 }}>
        <Text style={[st.head, { color: C.text2 }]}>{title}</Text>
        {right ?? (sub ? <Text style={[st.cap, { color: C.muted }]}>{sub}</Text> : null)}
      </View>
      {children}
    </View>
  );

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, paddingBottom: tabSpace + 40, gap: 16 }}>
      <HeroTotals data={S} title="TOTAL CREW TIME" />
      <CrewHoursBank />

      {/* Sätet: kabinen som värmekarta */}
      <Card title="YOUR SEAT" sub={seatTotal < S.total - 0.05 ? `SHARE OF ${fmtHM(seatTotal)} H WITH A SEAT` : 'SHARE OF HOURS'}>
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

      {/* Profiles (design B, tydligare 2026-11-27): periodväxeln som egen rad överst, tidslinjen "senast flugen" med
          läsbara etiketter, grupprubriker med antal profiler, och korten med namnet på egen rad (inget kapas). */}
      {profiles.length ? (
        <Card title={sv ? 'PROFILER' : 'PROFILES'}>
          <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14, gap: 18 }}>
            {/* Period: I år / 1 år / Totalt (fyller bredden, tydlig vald del) */}
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', backgroundColor: C.elevated, borderRadius: 10, borderWidth: 1, borderColor: C.border, padding: 3, gap: 3 }}>
                {RANGES.map((r) => {
                  const on = range === r.k;
                  return (
                    <TouchableOpacity key={r.k} onPress={() => setRange(r.k)} activeOpacity={0.8}
                      accessibilityRole="radio" accessibilityState={{ selected: on }}
                      style={{ flex: 1, height: 34, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.primary : 'transparent' }}>
                      <Text style={{ fontFamily: MONO, fontSize: 12, fontWeight: '800', letterSpacing: 0.8, color: on ? C.card : C.text2 }}>{sv ? r.sv : r.en}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={{ color: C.text2, fontSize: 12, lineHeight: 16 }}>
                {range === 'ytd' ? (sv ? 'Timmar och antal sedan 1 januari.' : 'Hours and counts since 1 January.')
                  : range === '1y' ? (sv ? 'Timmar och antal de senaste 12 månaderna.' : 'Hours and counts over the last 12 months.')
                  : (sv ? 'Timmar och antal för alla år, även tidigare erfarenhet.' : 'Hours and counts for all years, including previous experience.')}
              </Text>
            </View>

            {/* Tidslinjen: en punkt per profil, placerad efter när den senast flögs */}
            <View>
              <Text style={[st.lbl, { color: C.text2, marginBottom: 8 }]}>{sv ? 'SENAST FLUGEN' : 'LAST FLOWN'}</Text>
              <View style={{ height: 18 }}>
                <View style={{ position: 'absolute', left: 0, right: 0, top: 8, height: 2, borderRadius: 1, backgroundColor: C.border }} />
                {[30, 90].map((d) => <View key={d} style={{ position: 'absolute', left: `${(d / TIMELINE_MAX) * 100}%`, top: 2, width: 1.5, height: 14, backgroundColor: C.text2, opacity: 0.5 }} />)}
                {profiles.map((p) => {
                  const g = GROUPS.find((x) => x.test(p.daysAgo)) ?? GROUPS[2];
                  return <View key={p.key} style={{ position: 'absolute', top: 3, left: `${(Math.min(p.daysAgo, TIMELINE_MAX) / TIMELINE_MAX) * 100}%`, marginLeft: -6,
                    width: 12, height: 12, borderRadius: 6, backgroundColor: C.primary, opacity: g.o, borderWidth: 2, borderColor: C.card }} />;
                })}
              </View>
              <View style={{ height: 16, marginTop: 6 }}>
                <Text style={[st.tick, { color: C.text2, position: 'absolute', left: 0 }]}>{sv ? 'Idag' : 'Today'}</Text>
                <Text style={[st.tick, { color: C.text2, position: 'absolute', left: `${(30 / TIMELINE_MAX) * 100}%`, marginLeft: -14 }]}>{sv ? '30 d' : '30 d'}</Text>
                <Text style={[st.tick, { color: C.text2, position: 'absolute', left: `${(90 / TIMELINE_MAX) * 100}%`, marginLeft: -14 }]}>90 d</Text>
                <Text style={[st.tick, { color: C.text2, position: 'absolute', right: 0 }]}>{TIMELINE_MAX}+ d</Text>
              </View>
            </View>

            {GROUPS.map((g) => {
              const items = profiles.filter((p) => g.test(p.daysAgo));
              if (!items.length) return null;
              return (
                <View key={g.title} style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.primary, opacity: g.o }} />
                    <Text style={[st.lbl, { color: C.text }]}>{sv ? g.sv : g.title}</Text>
                    <View style={{ flex: 1, height: 1, backgroundColor: C.separator }} />
                    <Text style={[st.lbl, { color: C.text2 }]}>{items.length} {sv ? (items.length === 1 ? 'PROFIL' : 'PROFILER') : (items.length === 1 ? 'PROFILE' : 'PROFILES')}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 }}>
                    {items.map((p) => {
                      const v = valueOf(p);
                      const blank = p.blank ? valueOf(p.blank) : 0;
                      return (
                        <View key={p.key} style={{ width: '48.8%', backgroundColor: C.elevated, borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 12, gap: 4 }}>
                          {/* Namnet på egen rad, så att det aldrig kapas av siffran */}
                          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: C.text, fontSize: 14, fontWeight: '700' }}>{ct(p.name)}</Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                            <Text style={{ fontFamily: MONO, fontSize: 22, fontWeight: '800', color: v > 0 ? C.text : C.muted }}>
                              {p.unit === 'h' ? fmtHM(v) : v.toLocaleString('sv-SE')}
                            </Text>
                            {p.unit === 'h' ? <Text style={{ fontFamily: MONO, fontSize: 11, fontWeight: '700', color: C.text2, marginTop: 6 }}>h</Text> : null}
                            {/* Skott: en stående kula efter siffran */}
                            {p.unit === 'rounds' ? <MaterialCommunityIcons name="bullet" size={17} color={C.text2} accessibilityLabel={sv ? 'skott' : 'rounds'} /> : null}
                          </View>
                          <Text numberOfLines={1} style={[st.foot, { color: p.daysAgo <= 30 ? C.primary : C.text2 }]}>{(sv ? agoSv(p.daysAgo) : daysAgoLabel(p.daysAgo)).toUpperCase()}</Text>
                          {blank > 0 ? <Text numberOfLines={1} style={[st.foot, { color: C.text2 }]}>{sv ? 'VARAV' : 'OF WHICH'} {blank.toLocaleString('sv-SE')} {sv ? 'LÖSA' : 'BLANK'}</Text> : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}
      {kinds.length ? (
        <Card title={sv ? 'PASS' : 'KIND OF FLIGHT'} sub={sv ? 'ALLA TIMMAR' : 'ALL HOURS'}>
          <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14, gap: 12 }}>
            <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 }}>
              {kinds.map((k, i) => <View key={k.key} style={{ flex: Math.max(k.hours, kindsTotal * 0.006), backgroundColor: C.primary, opacity: KIND_O[i] ?? 0.15 }} />)}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 }}>
              {kinds.map((k, i) => (
                <View key={k.key} style={{ width: '50%', flexDirection: 'row', alignItems: 'center', gap: 7, paddingRight: 10 }}>
                  <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: C.primary, opacity: KIND_O[i] ?? 0.15 }} />
                  <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: 12.5 }}>{passKindLabel(k.key, sv)}</Text>
                  <Text style={{ fontFamily: MONO, fontSize: 12, fontWeight: '700', color: C.text }}>{fmtHM(k.hours)}</Text>
                </View>
              ))}
            </View>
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
  // Profiles (tydligare 2026-11-27): rubriker, tidslinjens etiketter och korten
  lbl: { fontFamily: MONO, fontSize: 10.5, fontWeight: '700', letterSpacing: 1.1 },
  tick: { fontFamily: MONO, fontSize: 11, fontWeight: '700' },
  foot: { fontFamily: MONO, fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
});
