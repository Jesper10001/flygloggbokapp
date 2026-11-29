// Global map → Reach: resultatkortet längst ner (2026-11-29, samma glas som väderkorten). Överst vad räckvidden bygger
// på (farkost, från, vind, reserv) med Edit och ✕; sedan flygplatserna inom räckhåll med kartans filter, närmast först:
// distans raka vägen, fart över marken på den kursen, flygtid och bränsle kvar vid landning. Tryck på en flygplats →
// rutten dit lyser på kartan och kortet visar kurs, kompassriktning, vinden längs kursen och marginalen över reserven,
// med Airport info (flygplatskortet) och Fly to (appens befintliga Fly to).
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/colors';
import { ReachGlass, ReachIcon, type ReachSetup } from './ReachPanel';
import { fmtFuel, fmtHM, type ReachLeg } from '../utils/reach';
import type { SeedRow } from './GlobalAirportMap';

const MONO = 'JetBrainsMono';
export type ReachHit = { row: SeedRow; leg: ReachLeg };

export function ReachResults({ setup, span, hits, outside, selected, onSelect, onEdit, onClose, onInfo, onFlyTo, style }: {
  setup: ReachSetup;
  span: { lo: number; hi: number };
  hits: ReachHit[];                 // inom räckhåll, närmast först
  outside: ReachHit | null;         // närmast utanför (för "just outside")
  selected: string | null;          // vald ICAO
  onSelect: (icao: string | null) => void;
  onEdit: () => void;
  onClose: () => void;
  onInfo: (row: SeedRow) => void;
  onFlyTo: (row: SeedRow) => void;
  style?: any;
}) {
  const { ac } = setup;
  const timeOnly = ac.density === 0;
  // Bränsle kvar: timmar → mängd i vald enhet (eller tid för en farkost med bara uthållighet).
  const fuelLeft = (h: number) => (timeOnly ? fmtHM(h) : `${fmtHM(h)} · ${fmtFuel(h * ac.burn, setup.unit, ac.density)}`);
  const lo = Math.round(span.lo), hi = Math.round(span.hi);
  const windTxt = setup.wind.kt > 0 ? `WIND ${setup.wind.dir == null ? 'VRB' : String(Math.round(setup.wind.dir) || 360).padStart(3, '0')}/${Math.round(setup.wind.kt)}` : 'NO WIND';
  const sel = selected ? hits.find((h) => h.row[0] === selected) ?? null : null;

  return (
    <ReachGlass style={style}>
      <View style={{ padding: 12, gap: 8 }}>
        {/* Vad räckvidden bygger på */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ReachIcon size={22} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: '#fff', fontSize: 13.5, fontWeight: '800' }}>
              {ac.type} · {lo === hi ? lo : `${lo}–${hi}`} NM from {setup.origin.label}
            </Text>
            <Text numberOfLines={1} style={st.sub}>DIRECT · {windTxt} · LAND WITH {setup.reserveMin} MIN</Text>
          </View>
          <TouchableOpacity onPress={onEdit} style={st.editBtn} accessibilityRole="button"><Text style={{ color: Colors.primary, fontSize: 12.5, fontWeight: '700' }}>Edit</Text></TouchableOpacity>
          <TouchableOpacity onPress={onClose} hitSlop={6} style={st.closeBtn} accessibilityRole="button" accessibilityLabel="Close reach"><Ionicons name="close" size={15} color="#C9DBEA" /></TouchableOpacity>
        </View>

        {sel ? (
          // Vald flygplats: rutten dit
          <View style={{ gap: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TouchableOpacity onPress={() => onSelect(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to the list">
                <Ionicons name="chevron-back" size={18} color="#C9DBEA" />
              </TouchableOpacity>
              <Text style={{ fontFamily: MONO, fontSize: 18, fontWeight: '800', color: '#fff' }}>{sel.row[0]}</Text>
              <Text numberOfLines={1} style={{ flex: 1, color: '#C9DBEA', fontSize: 12.5 }}>{sel.row[1]}</Text>
              <Text style={[st.chip, sel.leg.spareH < 10 / 60 ? { color: Colors.warning, backgroundColor: Colors.warning + '24' } : { color: Colors.success, backgroundColor: Colors.success + '24' }]}>
                {Math.round(sel.leg.spareH * 60)} MIN SPARE
              </Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 }}>
              {[
                ['DIRECT', `${Math.round(sel.leg.dist)} NM`],
                ['TRACK · HDG', `${String(Math.round(sel.leg.track) || 360).padStart(3, '0')}° · ${String(Math.round(sel.leg.heading) || 360).padStart(3, '0')}°`],
                ['GS', `${Math.round(sel.leg.gs)} kt`],
                ['ETA', fmtHM(sel.leg.etaH)],
                ['AT LANDING', fuelLeft(sel.leg.leftH)],
                ['WIND ON TRACK', windOnTrack(sel.leg)],
              ].map(([k, v]) => (
                <View key={k} style={{ width: '33.33%', gap: 3 }}>
                  <Text style={st.cellK}>{k}</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={st.cellV}>{v}</Text>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity onPress={() => onInfo(sel.row)} style={st.ghostBtn} accessibilityRole="button"><Text style={{ color: '#fff', fontSize: 13.5, fontWeight: '700' }}>Airport info</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => onFlyTo(sel.row)} style={st.primaryBtn} accessibilityRole="button"><Text style={{ color: '#06101E', fontSize: 13.5, fontWeight: '800' }}>Fly to {sel.row[0]}</Text></TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={{ gap: 2, paddingTop: 6, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 2 }}>
              <Text style={{ flex: 1, color: '#fff', fontSize: 13.5, fontWeight: '800' }}>
                {hits.length ? `${hits.length.toLocaleString('en-US')} ${hits.length === 1 ? 'airport' : 'airports'} in reach` : 'No airport in reach with these filters'}
              </Text>
              {hits.length ? <Text style={st.colHead}>DIST · GS · ETA · LEFT</Text> : null}
            </View>
            {hits.length ? (
              <ScrollView style={{ maxHeight: 190 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                {hits.slice(0, 150).map((h) => (
                  <TouchableOpacity key={h.row[0]} onPress={() => onSelect(h.row[0])} activeOpacity={0.7} style={st.row} accessibilityRole="button"
                    accessibilityLabel={`${h.row[0]} ${h.row[1]}, ${Math.round(h.leg.dist)} nautical miles, ${fmtHM(h.leg.etaH)}`}>
                    <Text style={[st.icao, h.leg.spareH < 10 / 60 && { color: Colors.warning }]}>{h.row[0]}</Text>
                    <Text numberOfLines={1} style={{ flex: 1, color: '#C9DBEA', fontSize: 12 }}>{h.row[1]}</Text>
                    <Text style={[st.num, { width: 50 }]}>{Math.round(h.leg.dist)} NM</Text>
                    <Text style={[st.dim, { width: 30 }]}>{Math.round(h.leg.gs)}</Text>
                    <Text style={[st.dim, { width: 74 }, h.leg.spareH < 10 / 60 && { color: Colors.warning }]}>{fmtHM(h.leg.etaH)} · {fmtHM(h.leg.leftH)}</Text>
                  </TouchableOpacity>
                ))}
                {hits.length > 150 ? <Text style={[st.dim, { textAlign: 'left', paddingVertical: 8 }]}>…and {hits.length - 150} more. Narrow it with the filters.</Text> : null}
              </ScrollView>
            ) : null}
            {outside ? (
              <View style={st.outside}>
                <Text style={{ fontFamily: MONO, fontSize: 12, fontWeight: '800', color: Colors.warning }}>{outside.row[0]}</Text>
                <Text numberOfLines={1} style={{ flex: 1, color: '#C9DBEA', fontSize: 12 }}>
                  {outside.row[1]}, just outside: {Math.max(1, Math.round(-outside.leg.spareH * outside.leg.gs))} NM short
                </Text>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </ReachGlass>
  );
}

/** "+6 · X10R": medvind (+) eller motvind (−) längs kursen och sidvinden med sida. */
function windOnTrack(l: ReachLeg): string {
  const along = Math.round(-l.head);
  const x = Math.round(Math.abs(l.cross));
  return `${along >= 0 ? '+' : '−'}${Math.abs(along)}${x ? ` · X${x}${l.cross > 0 ? 'R' : 'L'}` : ''}`;
}

const st = StyleSheet.create({
  sub: { fontFamily: MONO, fontSize: 9.5, fontWeight: '700', color: '#9DB4CC' },
  editBtn: { height: 32, paddingHorizontal: 11, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.06)', justifyContent: 'center' },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  colHead: { fontFamily: MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.5, color: '#7FA8C8' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  icao: { width: 42, fontFamily: MONO, fontSize: 12.5, fontWeight: '800', color: '#fff' },
  num: { textAlign: 'right', fontFamily: MONO, fontSize: 11.5, fontWeight: '800', color: '#fff' },
  dim: { textAlign: 'right', fontFamily: MONO, fontSize: 10.5, fontWeight: '700', color: '#9DB4CC' },
  outside: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: Colors.warning + '1A', borderWidth: 1, borderColor: Colors.warning + '59' },
  chip: { fontFamily: MONO, fontSize: 9.5, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6, overflow: 'hidden' },
  cellK: { fontFamily: MONO, fontSize: 8.5, fontWeight: '800', letterSpacing: 0.8, color: '#7FA8C8' },
  cellV: { fontFamily: MONO, fontSize: 14.5, fontWeight: '800', color: '#fff', paddingRight: 6 },
  ghostBtn: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  primaryBtn: { flex: 1, height: 44, borderRadius: 12, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
});
