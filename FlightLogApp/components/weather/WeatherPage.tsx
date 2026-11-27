// Vädersidan för en flygplats (visas i AirportPickerModal när en station är vald). Uppifrån och ned:
// stationen med kategorin just nu, de två närmaste förändringarna, Now (ETT kort: karta, banvind och fyra
// värden), prognosen (ETT kort: en rad per TAF-grupp som TAF-raden på väderkorten, 2026-11-24: guldetikett med
// term + tid, värdena i TAF-form, kategorin; streckad = tillfällig TEMPO/PROB) och Night illumination
// (components/weather/NightCard.tsx, services/nightLight.ts). Raw visar samma rader med
// den råa texten. All logik i services/wxPage.ts; design: Claude design "Blades vädersida" (2026-11-16).
import { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../../constants/colors';
import { categoryColor, type DecodedWx, type FlightCat } from '../../services/weather';
import { buildWxPage, fmtTime, fmtRange, runwayWinds, type WxSeg, type WxTz } from '../../services/wxPage';
import { nightIllumination } from '../../services/nightLight';
import { NightCard } from './NightCard';
import { getRunwayGeo, runwayBearing } from '../../constants/runwayGeo';
import { WxRunwayMap } from './WxRunwayMap';
import { MAPS_LOCKED } from '../../constants/crewOnly';

const MONO = 'JetBrainsMono';
const SUB = '#6E93B5';   // dämpad text som ändå går att läsa mot kortet (textMuted är för mörk för text)
const catColor = (c: FlightCat | null) => (c ? categoryColor(c) : Colors.textSecondary);

// Kategorietiketten på en rad: fylld för grundprognosen, streckad för en tillfällig grupp (som stapeln i bandet).
function Tag({ cat, temp }: { cat: FlightCat | null; temp?: boolean }) {
  const c = catColor(cat);
  return (
    <View style={[st.tag, temp ? { borderStyle: 'dashed', borderColor: c, backgroundColor: c + '29' } : { borderColor: c, backgroundColor: c }]}>
      <Text style={[st.tagTxt, { color: temp ? c : Colors.background }]}>{cat ?? '—'}</Text>
    </View>
  );
}

// tz (UTC/LOCAL) väljs med växeln uppe till höger i AirportPickerModal.
export function WeatherPage({ wx, fallbackName, view = 'decoded', tz = 'utc' }: { wx: DecodedWx; fallbackName?: string; view?: 'decoded' | 'raw'; tz?: WxTz }) {
  const [sel, setSel] = useState<string | null>(null);
  const [selRow, setSelRow] = useState<string | null>(null);   // raden man tryckt på (annars följer raderna stapeln)
  const [nowMs, setNowMs] = useState(Date.now());


  useEffect(() => { const t = setInterval(() => setNowMs(Date.now()), 60000); return () => clearInterval(t); }, []);

  const page = useMemo(() => buildWxPage(wx.metarObj, wx.tafObj, tz, nowMs), [wx, tz, nowMs]);
  // Night illumination: stationens läge ur METAR/TAF-objektet (aviationweather.gov har lat/lon).
  const night = useMemo(() => {
    const o = wx.metarObj ?? wx.tafObj;
    return o ? nightIllumination(Number(o.lat), Number(o.lon), nowMs, wx.tafObj, wx.metarObj) : null;
  }, [wx, nowMs]);
  const station = wx.metarStation ?? wx.tafStation ?? wx.destIcao;
  const name = (station === wx.metarStation ? wx.metarStationName : wx.tafStationName) || fallbackName || '';

  // Helikopterbanor ("08H/26H") räknas inte: de är inte banor för flygplan och skulle bara störa banvinden.
  const runways = useMemo(() => getRunwayGeo(wx.metarStation ?? station).filter((r) => !/H$/.test(r.leIdent) && !/H$/.test(r.heIdent)), [wx.metarStation, station]);
  const rw = useMemo(() => runwayWinds(
    runways.map((r) => ({ leIdent: r.leIdent, heIdent: r.heIdent, bearing: runwayBearing(r) })),
    page.now?.windDir ?? null, page.now?.windSpd ?? 0,
  ), [runways, page.now]);

  // Vald del av tidslinjen (förvalt: det som gäller nu).
  const tl = page.timeline;
  const segs: WxSeg[] = tl ? [...tl.base, ...tl.temp.flat()] : [];
  const cur = (sel ? segs.find((s) => s.ids.includes(sel) && s.kind !== 'becmg') ?? segs.find((s) => s.ids.includes(sel)) : undefined)
    ?? tl?.base.find((s) => s.from <= nowMs / 1000 && s.to > nowMs / 1000) ?? tl?.base[0];
  const isSel = (id: string) => (cur ? cur.ids.includes(id) : false);

  // Kommande förändringar (rutan för "Now" ersätts av kategorietiketten bredvid stationen).
  const upcoming = page.glance.filter((g) => g.when !== 'NOW');
  const obsAge = wx.metarObsMs ? Math.max(0, Math.round((nowMs - wx.metarObsMs) / 60000)) : null;
  const obsTime = wx.metarObsMs ? fmtTime(wx.metarObsMs / 1000, tz, nowMs / 1000).toUpperCase() : '';

  // Raden som är markerad: den man tryckt på, annars stapelns rader, annars den som gäller nu.
  const nowCard = page.cards.find((c) => !c.temp)?.id ?? null;
  const rowOn = (id: string) => (selRow ? id === selRow : sel ? isSel(id) : id === nowCard);
  const pickBar = (id: string | null) => { setSel(id); setSelRow(null); };
  const pickRow = (id: string) => { setSel(id); setSelRow(id); };

  // Stationen med kategorin just nu till höger: samma rubrik i Decoded och Raw.
  const hero = (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Text style={[st.icao, { flex: 1 }]} numberOfLines={1}>{station}</Text>
        {page.nowCat ? (
          <TouchableOpacity activeOpacity={0.8} onPress={() => pickBar(null)} accessibilityLabel={`${page.nowCat} now`}
            style={[st.nowBadge, { borderColor: catColor(page.nowCat) + '99', backgroundColor: catColor(page.nowCat) + '1F' }]}>
            <View style={[st.nowDot, { backgroundColor: catColor(page.nowCat) }]} />
            <Text style={[st.nowCat, { color: catColor(page.nowCat) }]}>{page.nowCat}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {name ? <Text style={st.name} numberOfLines={1}>{name}</Text> : null}
      {wx.metarIsAlternate || wx.tafIsAlternate
        ? <Text style={st.meta}>NEAREST REPORT TO {wx.destIcao}{(wx.metarIsAlternate ? wx.metarDistNm : wx.tafDistNm) != null ? ` · ${wx.metarIsAlternate ? wx.metarDistNm : wx.tafDistNm} NM AWAY` : ''}</Text> : null}
      {obsTime ? <Text style={st.meta}>OBSERVED {obsTime}{obsAge != null ? ` · ${obsAge < 60 ? `${obsAge} MIN` : `${Math.floor(obsAge / 60)} H ${obsAge % 60} MIN`} AGO` : ''}</Text> : null}
    </View>
  );

  // Raw: samma kort och etiketter som Decoded, med den råa texten. En rad per TAF-grupp.
  if (view === 'raw') {
    return (
      <View style={{ gap: 24, marginTop: 10 }}>
        {hero}
        {wx.rawMetar ? (
          <View style={{ gap: 10 }}>
            <View style={st.secHead}>
              <Text style={st.sec}>NOW</Text>
              <Text style={st.secSub}>METAR {wx.metarStation}</Text>
            </View>
            <View style={[st.card, { padding: 8 }]}>
              <View style={st.rawRow}>
                {page.nowCat ? <Tag cat={page.nowCat} /> : null}
                <Text selectable style={st.raw}>{wx.rawMetar}</Text>
              </View>
            </View>
          </View>
        ) : null}
        {wx.rawTaf ? (
          <View style={{ gap: 10 }}>
            <View style={st.secHead}>
              <Text style={st.sec}>FORECAST</Text>
              <Text style={st.secSub}>TAF {wx.tafStation}</Text>
            </View>
            <View style={[st.card, { padding: 8, gap: 4 }]}>
              {page.rawTaf.length ? page.rawTaf.map((g, i) => (
                <View key={i} style={st.rawRow}>
                  {g.cat ? <Tag cat={g.cat} temp={/^(TEMPO|PROB)/.test(g.text)} /> : null}
                  <Text selectable style={st.raw}>{g.text}</Text>
                </View>
              )) : (
                <View style={st.rawRow}><Text selectable style={st.raw}>{wx.rawTaf}</Text></View>
              )}
            </View>
          </View>
        ) : null}
        {!wx.rawMetar && !wx.rawTaf ? <Text style={st.empty}>No reports for this station</Text> : null}
      </View>
    );
  }

  return (
    <View style={{ gap: 24, marginTop: 10 }}>
      {/* Station med kategorin just nu till höger, sedan kommande förändringar som halvbreda rutor. */}
      <View style={{ gap: 14 }}>
        {hero}
        {upcoming.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {upcoming.map((g, i) => (
              <TouchableOpacity key={g.id + i} activeOpacity={0.8} onPress={() => pickBar(g.id)}
                style={[st.glance, { borderColor: isSel(g.id) && sel ? catColor(g.cat) : Colors.border }]}>
                <Text style={st.lbl} numberOfLines={1}>{g.when}</Text>
                <Text style={[st.glanceCat, { color: catColor(g.cat) }]} numberOfLines={1} adjustsFontSizeToFit>{g.label}</Text>
                <Text style={st.glanceNote} numberOfLines={2}>{g.note}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {/* Now (METAR): ett kort. Kartan fyller vänstra halvan, vinden och banorna till höger, fyra värden under. */}
      {page.now && (
        <View style={{ gap: 10 }}>
          <View style={st.secHead}>
            <Text style={st.sec}>NOW</Text>
            <Text style={st.secSub}>METAR {obsTime}</Text>
          </View>
          <View style={[st.card, { overflow: 'hidden' }]}>
            <View style={{ flexDirection: 'row' }}>
              <View style={{ flex: 1, aspectRatio: 1, borderRightWidth: 1, borderRightColor: Colors.border }}>
                {MAPS_LOCKED ? (
                  // Android-filen: ingen karta utan Google Maps-nyckel (react-native-maps kraschar annars).
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 10 }}>
                    <Text style={{ color: Colors.textMuted, fontSize: 11.5, textAlign: 'center' }}>Runway map{'\n'}coming to Android</Text>
                  </View>
                ) : <WxRunwayMap runways={runways} ends={rw.ends} windDir={page.now.windDir} />}
              </View>
              <View style={{ flex: 1, gap: 10, padding: 12, justifyContent: 'center' }}>
                <View style={{ gap: 3 }}>
                  <Text style={st.lbl}>WIND</Text>
                  <Text style={st.wind} numberOfLines={1} adjustsFontSizeToFit>
                    {page.now.windValue}{page.now.windSpd > 0 ? <Text style={st.windUnit}> kt</Text> : null}
                  </Text>
                  <Text style={[st.windNote, page.now.gust > 0 && { color: Colors.warning, fontWeight: '600' }]}>{page.now.windNote}</Text>
                </View>
                {rw.list.length > 0 && (
                  <View style={{ gap: 6 }}>
                    {rw.list.slice(0, 2).map((r) => (
                      <View key={r.ident} style={[st.rwRow, { backgroundColor: r.favored ? 'rgba(103,232,249,0.10)' : Colors.background }]}>
                        <Text style={[st.rwId, { color: r.favored ? '#67E8F9' : '#DCE6F0' }]} numberOfLines={1}>{r.ident}</Text>
                        <Text style={[st.rwTxt, { color: r.favored ? Colors.textPrimary : Colors.textSecondary }]} numberOfLines={1} adjustsFontSizeToFit>
                          {r.head >= 0 ? `${r.head} head` : `${-r.head} tail`} · {r.cross} cross
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            </View>
            <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: Colors.border }}>
              {page.now.tiles.map((t, i) => (
                <View key={t.label} style={[st.tile, i > 0 && { borderLeftWidth: 1, borderLeftColor: Colors.border }]}>
                  <Text style={st.lbl} numberOfLines={1}>{t.label}</Text>
                  <Text style={st.tileVal} numberOfLines={1} adjustsFontSizeToFit>
                    {t.value}{t.unit ? <Text style={st.tileUnit}>{t.unit}</Text> : null}
                  </Text>
                  <Text style={st.tileNote} numberOfLines={2}>{t.note}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      )}

      {/* Prognosen (TAF): ett kort. Tidsbandet överst, en rad per TAF-grupp under. */}
      <View style={{ gap: 10 }}>
        <View style={st.secHead}>
          <Text style={st.sec}>{tl ? `NEXT ${Math.round((tl.end - tl.start) / 3600)} HOURS` : 'FORECAST'}</Text>
          {page.tafIssued ? <Text style={st.secSub}>TAF {page.tafIssued}</Text> : null}
        </View>
        {tl && page.cards.length > 0 ? (
          <View style={[st.card, { overflow: 'hidden' }]}>
            {page.cards.map((c, i) => (
              <TouchableOpacity key={c.id} activeOpacity={0.85} onPress={() => pickRow(c.id)}
                style={[st.row, i > 0 && { borderTopWidth: 1, borderTopColor: Colors.border }, rowOn(c.id) && { backgroundColor: Colors.background }]}
                accessibilityRole="button" accessibilityState={{ selected: rowOn(c.id) }}
                accessibilityLabel={`${c.kind || 'Forecast'} ${c.when}. ${c.text}`}>
                <View style={st.rowLbl}>
                  <Text style={st.rowTag} numberOfLines={1}>{c.tag}</Text>
                  <Text style={st.rowSpan} numberOfLines={1}>{c.span}</Text>
                </View>
                <Text style={st.rowTxt}>{c.values}</Text>
                <Tag cat={c.cat} temp={c.temp} />
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <Text style={st.empty}>No forecast for this station</Text>
        )}
      </View>

      {night && (
        <View style={{ gap: 10 }}>
          <View style={st.secHead}>
            <Text style={st.sec}>{night.ongoing ? 'TONIGHT' : 'NEXT NIGHT'}</Text>
            <Text style={st.secSub}>{fmtRange(night.start / 1000, night.end / 1000, tz, nowMs / 1000, ' – ').toUpperCase()}</Text>
          </View>
          <NightCard n={night} tz={tz} />
        </View>
      )}

    </View>
  );
}

// Ett system: en kortstil (card), en etikettstil (lbl/sec, mono 10), värden i mono, text i systemfonten.
const st = StyleSheet.create({
  icao: { fontFamily: 'Georgia', fontStyle: 'italic', fontSize: 46, fontWeight: '700', color: Colors.textPrimary, letterSpacing: 0.5, lineHeight: 52 },
  name: { fontSize: 15, color: Colors.textSecondary },
  meta: { fontFamily: MONO, fontSize: 10, letterSpacing: 1.2, color: Colors.textSecondary },
  nowBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  nowDot: { width: 8, height: 8, borderRadius: 4 },
  nowCat: { fontFamily: MONO, fontSize: 20, fontWeight: '800', letterSpacing: 1 },
  glance: { width: '48.6%', gap: 6, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, backgroundColor: Colors.card },
  lbl: { fontFamily: MONO, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, color: Colors.textSecondary },
  glanceCat: { fontFamily: MONO, fontSize: 17, fontWeight: '800' },
  glanceNote: { fontSize: 12, lineHeight: 16, color: Colors.textSecondary },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sec: { fontFamily: MONO, fontSize: 10, fontWeight: '700', letterSpacing: 1.4, color: Colors.textSecondary },
  secSub: { fontFamily: MONO, fontSize: 10, letterSpacing: 0.6, color: SUB },
  card: { borderWidth: 1, borderColor: Colors.border, borderRadius: 18, backgroundColor: Colors.card },
  wind: { fontFamily: MONO, fontSize: 26, fontWeight: '800', color: Colors.textPrimary },
  windUnit: { fontSize: 12, color: Colors.textSecondary },
  windNote: { fontSize: 12.5, color: Colors.textSecondary },
  rwRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, paddingHorizontal: 9, borderRadius: 10 },
  rwId: { fontFamily: MONO, fontSize: 11, fontWeight: '800', width: 40 },
  rwTxt: { flex: 1, fontSize: 12 },
  tile: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, paddingHorizontal: 4 },
  tileVal: { fontFamily: MONO, fontSize: 17, fontWeight: '800', color: Colors.textPrimary },
  tileUnit: { fontSize: 10, fontWeight: '700', color: Colors.textSecondary },
  tileNote: { fontSize: 11, lineHeight: 14, color: Colors.textSecondary, textAlign: 'center' },
  bar: { flex: 1, justifyContent: 'center', paddingLeft: 8, borderRadius: 8, borderColor: Colors.textPrimary, overflow: 'hidden' },
  barTxt: { fontFamily: MONO, fontSize: 10, fontWeight: '800', color: Colors.background },
  tempBar: { flex: 1, justifyContent: 'center', paddingLeft: 8, borderRadius: 6, overflow: 'hidden' },
  tempTxt: { fontFamily: MONO, fontSize: 10, fontWeight: '800' },
  windTick: { fontFamily: MONO, fontSize: 10, fontWeight: '700' },
  tick: { position: 'absolute', width: 30, fontFamily: MONO, fontSize: 10, letterSpacing: 0.4, color: SUB },
  tag: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
  tagTxt: { fontFamily: MONO, fontSize: 10, fontWeight: '800' },
  // TAF-rad som på väderkorten: guldetikett (term + tid) · värdena · kategorin.
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 12 },
  rowLbl: { width: 76, gap: 2 },
  rowTag: { fontFamily: MONO, fontSize: 9, fontWeight: '700', letterSpacing: 1, color: Colors.gold },
  rowSpan: { fontFamily: MONO, fontSize: 10.5, color: Colors.textSecondary },
  rowTxt: { flex: 1, fontFamily: MONO, fontSize: 13, lineHeight: 18, fontWeight: '700', color: Colors.textPrimary },
  rawRow: { alignItems: 'flex-start', gap: 8, padding: 12 },
  raw: { fontFamily: MONO, fontSize: 13, lineHeight: 21, color: Colors.textPrimary },
  empty: { color: Colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: 20 },
});
