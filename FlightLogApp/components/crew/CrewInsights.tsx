// Insights i crew-läget, förslag B "Kabinen i centrum" (användarbeslut 2026-11-26). Samma kortstil som pilotens
// Insights (HeroTotals, mono-rubriker som HoursBank, LED-siffror, hårlinjer):
//   1. TOTAL CREW TIME: pilotens HeroTotals med crew-siffrorna (inkl. valbar period).
//   1b. HOURS BANK: pilotens kort (HoursBankView) med crew-fälten och intervallen All/3M/6M/1Y/This yr (CrewHoursBank).
//   2. (Sist, under Profiler, 2026-11-29) Din plats och Pass bredvid varandra: helikoptern stående med andelen per säte
//      (procenten upprätt) och tiderna under, passens fördelning som halvring och lista (components/crew/SeatPassCards).
//   3. PROFILER (design B, 2026-11-28, artifact FxrR9FKzgG7PYDA54V6RVj): profilerna i tre grupper efter vad som
//      räknas, TID, CYKLER och SKOTT, som rutor (tre per rad, skotten två) med senast flugen som en prick per profil
//      (utils/crewStats crewProfiles).
// Allt räknas i utils/crewStats.ts.
// Blades introduction (2026-11-28): ljuspunkterna insights-top (totalerna) och crew-profiles; tom
// loggbok under rundturen → DEMO-passen (hooks/useCrewData).
import { useCallback, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useInsightsTheme } from '../insights/insightsTheme';
import { HeroTotals } from '../insights/HeroTotals';
import { useTabBarSpace } from '../GlassTabBar';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { fmtHM, crewProfiles, passHours, type ProfileStat } from '../../utils/crewStats';
import { passKindLabel } from '../../constants/crew';
import { SeatUpright, PassHalfRing } from './SeatPassCards';
import { CrewHoursBank } from './CrewHoursBank';
import { ct, useCrewSv } from '../../utils/crewLang';
import { TourSpot, useTourScrollTo } from '../TourSpot';
import { useCrewData } from '../../hooks/useCrewData';

const MONO = 'JetBrainsMono';
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

// Profiler (design B, användarbeslut 2026-11-28): tre grupper efter vad som räknas, var och en i sin färg. Tid =
// timmar, cykler = antal (förband räknas i pass), skott = skarpa och lösa. Ordningen inom gruppen = senast flugen först.
type Cat = 'time' | 'cycles' | 'rounds';
const CATS: { key: Cat; en: string; sv: string; subEn: string; subSv: string; color: string | null; cols: number }[] = [
  { key: 'time', en: 'TIME', sv: 'TID', subEn: 'hours', subSv: 'timmar', color: null, cols: 3 },      // null = appens cyan
  { key: 'cycles', en: 'CYCLES', sv: 'CYKLER', subEn: 'count', subSv: 'antal', color: '#9B8CFF', cols: 3 },
  { key: 'rounds', en: 'ROUNDS FIRED', sv: 'SKOTT', subEn: 'live and blank', subSv: 'skarpa och lösa', color: '#FF6B81', cols: 2 },
];
const catOf = (unit: ProfileStat['unit']): Cat => (unit === 'h' ? 'time' : unit === 'rounds' ? 'rounds' : 'cycles');
const BLANK_BAR = 'rgba(255,107,129,0.38)'; // lösa skott i skottens stapel
// Senast flugen, kort: IDAG, 45 DAGAR, 3 ÅR.
const ageLabel = (d: number, sv: boolean) => (d <= 0 ? (sv ? 'IDAG' : 'TODAY') : d === 1 ? (sv ? 'IGÅR' : 'YESTERDAY')
  : d < 365 ? `${d} ${sv ? 'DAGAR' : 'DAYS'}` : `${Math.floor(d / 365)} ${sv ? 'ÅR' : d < 730 ? 'YR' : 'YRS'}`);
const chunk = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export function CrewInsights() {
  const C = useInsightsTheme();
  const { stats: S, flights } = useCrewData();
  const sv = useCrewSv(); // profilernas namn, gruppernas rubriker och sätena följer crew-språket
  const load = useCrewFlightStore((s) => s.load);
  const tabSpace = useTabBarSpace();
  // Profilernas period (2026-11-29, användarbeslut): 3M, 6M, YTD, 1Y, TOTAL. Etiketterna är desamma på svenska.
  type Range = 'm3' | 'm6' | 'ytd' | '1y' | 'all';
  const [range, setRange] = useState<Range>('all');
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // Rundturen rullar fram totalerna (överst) och profilerna.
  const scrollRef = useRef<ScrollView>(null);
  const onTopLayout = useTourScrollTo('insights-top', scrollRef, 12);
  const onProfilesLayout = useTourScrollTo('crew-profiles', scrollRef, 12);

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
  const valueOf = (p: { m3: number; m6: number; ytd: number; y1: number; total: number }) =>
    (range === 'm3' ? p.m3 : range === 'm6' ? p.m6 : range === 'ytd' ? p.ytd : range === '1y' ? p.y1 : p.total);
  const RANGES: { k: Range; label: string }[] = [{ k: 'm3', label: '3M' }, { k: 'm6', label: '6M' }, { k: 'ytd', label: 'YTD' }, { k: '1y', label: '1Y' }, { k: 'all', label: 'TOTAL' }];
  // Pass (2026-11-27): timmar per passets syfte, en färg i olika styrka (som Profiles). Visas när något pass har ett syfte.
  const kinds = passHours(flights).filter((k) => k.key);

  return (
    <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, paddingBottom: tabSpace + 40, gap: 16 }}>
      <View onLayout={onTopLayout}>
        {/* Flight time, inte crew time: besättningen flyger också (2026-11-28). */}
        <HeroTotals data={S} title="TOTAL FLIGHT TIME" />
        <TourSpot id="insights-top" radius={20} inset={5} />
      </View>
      <CrewHoursBank />

      {/* Profiler (design B, 2026-11-28): periodväxeln bredvid rubriken, en rad med periodens förklaring och vad
          prickarna betyder, sedan grupperna TID, CYKLER och SKOTT som rutor. */}
      {profiles.length ? (
        <View onLayout={onProfilesLayout} style={[st.card, { backgroundColor: C.card, borderColor: C.border, paddingHorizontal: 14, paddingTop: 13, paddingBottom: 14, gap: 14 }]}>
          <TourSpot id="crew-profiles" radius={16} inset={3} />
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={[st.head, { color: C.text2, flex: 1 }]}>{sv ? 'PROFILER' : 'PROFILES'}</Text>
              <View style={{ flexDirection: 'row', gap: 2, padding: 2, borderRadius: 9, borderWidth: 1, borderColor: C.border, backgroundColor: C.elevated }} accessibilityRole="radiogroup">
                {RANGES.map((r) => {
                  const on = range === r.k;
                  return (
                    <TouchableOpacity key={r.k} onPress={() => setRange(r.k)} activeOpacity={0.8} hitSlop={{ top: 8, bottom: 8 }}
                      accessibilityRole="radio" accessibilityState={{ selected: on }}
                      style={{ height: 28, paddingHorizontal: 8, borderRadius: 7, justifyContent: 'center', backgroundColor: on ? C.primary : 'transparent' }}>
                      <Text style={{ fontFamily: MONO, fontSize: 10, fontWeight: '800', letterSpacing: 0.5, color: on ? C.card : C.text2 }}>{r.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ flex: 1, color: C.text2, fontSize: 11.5, lineHeight: 15 }}>
                {range === 'm3' ? (sv ? 'De senaste 3 månaderna.' : 'The last 3 months.')
                  : range === 'm6' ? (sv ? 'De senaste 6 månaderna.' : 'The last 6 months.')
                  : range === 'ytd' ? (sv ? 'Sedan 1 januari.' : 'Since 1 January.')
                  : range === '1y' ? (sv ? 'De senaste 12 månaderna.' : 'The last 12 months.')
                  : (sv ? 'Alla år, även tidigare erfarenhet.' : 'All years, including previous experience.')}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }} accessible
                accessibilityLabel={sv ? 'Senast: grön inom 30 dagar, gul 31 till 90 dagar, grå äldre' : 'Last done: green within 30 days, yellow 31 to 90 days, grey older'}>
                {([[C.success, '30 D'], [C.warning, '90 D'], [C.muted, sv ? 'ÄLDRE' : 'OLDER']] as const).map(([c, t]) => (
                  <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} />
                    <Text style={[st.legend, { color: C.text2 }]}>{t}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>

          {CATS.map((cat) => {
            const items = profiles.filter((p) => catOf(p.unit) === cat.key);
            if (!items.length) return null;
            const color = cat.color ?? C.primary;
            const max = Math.max(1, ...items.map(valueOf));
            const shots = items.reduce((a, p) => a + valueOf(p), 0);
            const right = cat.key === 'rounds' ? `${shots.toLocaleString('sv-SE')} ${sv ? 'TOTALT' : 'TOTAL'}`
              : `${items.length} ${sv ? (items.length === 1 ? 'PROFIL' : 'PROFILER') : (items.length === 1 ? 'PROFILE' : 'PROFILES')}`;
            return (
              <View key={cat.key} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[st.catT, { color }]}>{sv ? cat.sv : cat.en}</Text>
                  <Text style={{ color: C.text2, fontSize: 11, fontWeight: '600' }}>{sv ? cat.subSv : cat.subEn}</Text>
                  <View style={{ flex: 1, height: 1, backgroundColor: C.border }} />
                  <Text style={[st.catR, { color: C.soft }]}>{right}</Text>
                </View>
                <View style={{ gap: 6 }}>
                  {chunk(items, cat.cols).map((row, ri) => (
                    <View key={ri} style={{ flexDirection: 'row', gap: 6 }}>
                      {row.map((p) => {
                        const v = valueOf(p);
                        const blank = p.blank ? valueOf(p.blank) : 0;
                        const live = Math.max(0, v - blank);
                        const fresh = p.daysAgo <= 30 ? C.success : p.daysAgo <= 90 ? C.warning : C.muted;
                        const value = p.unit === 'h' ? fmtHM(v) : v.toLocaleString('sv-SE');
                        const unit = p.unit === 'fl' && v > 0 ? (sv ? ' pass' : ' flt') : '';
                        const age = ageLabel(p.daysAgo, sv);
                        return (
                          <View key={p.key} accessible accessibilityLabel={`${ct(p.name)}: ${value}${unit}${blank > 0 ? `, ${sv ? 'varav' : 'of which'} ${blank.toLocaleString('sv-SE')} ${sv ? 'lösa' : 'blank'}` : ''}. ${age}`}
                            style={{ flex: 1, minWidth: 0, borderRadius: 11, borderWidth: 1, borderColor: C.border, backgroundColor: C.elevated, paddingHorizontal: 9, paddingTop: 8, paddingBottom: 7, gap: 2, overflow: 'hidden' }}>
                            {/* Gjort inom 30 dagar: en tunn kant i gruppens färg upptill */}
                            {p.daysAgo <= 30 && v > 0 ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 2, backgroundColor: color }} /> : null}
                            <Text numberOfLines={1} style={{ color: C.soft, fontSize: 11.5, fontWeight: '600' }}>{ct(p.name)}</Text>
                            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
                              style={{ fontFamily: MONO, fontSize: cat.key === 'rounds' ? 19 : 17, fontWeight: '800', color: v > 0 ? C.text : C.muted }}>
                              {value}{unit ? <Text style={{ fontSize: 9.5, color: C.text2 }}>{unit}</Text> : null}
                            </Text>
                            {cat.key === 'rounds' ? (
                              <>
                                <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(127,168,200,0.12)', overflow: 'hidden', flexDirection: 'row', marginTop: 2 }}>
                                  <View style={{ width: `${(live / max) * 100}%`, backgroundColor: color }} />
                                  <View style={{ width: `${(blank / max) * 100}%`, backgroundColor: BLANK_BAR }} />
                                </View>
                                <Text numberOfLines={1} style={[st.legend, { color: C.text2 }]}>
                                  {sv ? 'SKARPA' : 'LIVE'} {live.toLocaleString('sv-SE')} · {sv ? 'LÖSA' : 'BLANK'} {blank.toLocaleString('sv-SE')}
                                </Text>
                              </>
                            ) : null}
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 }}>
                              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: fresh }} />
                              <Text numberOfLines={1} style={[st.age, { color: p.daysAgo <= 90 ? fresh : C.text2 }]}>{age}</Text>
                            </View>
                          </View>
                        );
                      })}
                      {Array.from({ length: cat.cols - row.length }, (_, j) => <View key={`pad${j}`} style={{ flex: 1 }} />)}
                    </View>
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
      {/* Din plats och Pass bredvid varandra, under Profiler (2026-11-29, användarbeslut). Bara det som finns visas;
          ensamt kort tar hela bredden. Pass = design C: halvring och lista (artifact 29GQMtFG5cgG2Z9hhX5sNg). */}
      {seatTotal > 0 || kinds.length ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {seatTotal > 0 ? (
            <View style={[st.card, { flex: 1, backgroundColor: C.card, borderColor: C.border, paddingHorizontal: 12, paddingTop: 14, paddingBottom: 12 }]}>
              <SeatUpright pct={seatPct} hours={seatHours} />
            </View>
          ) : null}
          {kinds.length ? (
            <View style={[st.card, { flex: 1, backgroundColor: C.card, borderColor: C.border, paddingHorizontal: 12, paddingTop: 14, paddingBottom: 12 }]}>
              <PassHalfRing kinds={kinds} />
            </View>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  head: { fontFamily: MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.4 }, // = HoursBank
  // Profiler (design B 2026-11-28): gruppernas rubriker, prickarnas förklaring och "senast" i rutorna
  catT: { fontFamily: MONO, fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  catR: { fontFamily: MONO, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  legend: { fontFamily: MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.4 },
  age: { fontFamily: MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.4 },
});
