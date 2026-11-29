// "Imported data" i crew-läget (2026-11-29, användarbeslut: samma upplägg som pilotens app/import/history.tsx).
// Överst "Backfill missing hours" som ett kort som fälls ut (components/crew/CrewBackfillMissingHours), sedan varje
// import från en fil som ett eget kort: när, hur många pass, tiden per kategori, momenten och expanderbara rader med
// farkoster och besättning. En hel import kan raderas (inte enskilda pass) om filen blev fel. Pass man loggat själv och
// tidigare erfarenhet (backfill) syns inte här och påverkas aldrig. ?backfill=1 öppnar Backfill direkt.
import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../constants/colors';
import { CrewBackfillMissingHours } from '../components/crew/CrewBackfillMissingHours';
import { useCrewFlightStore } from '../store/crewFlightStore';
import { deleteCrewFlightsByIds, parseCrew, type CrewFlight } from '../db/crew';
import { fmtHM } from '../utils/crewStats';
import { crewPreset } from '../constants/crewAircraft';
import { ct, useCrewSv } from '../utils/crewLang';

type Batch = {
  key: string; when: string; count: number; ids: number[];
  sums: Record<string, number>; aircraft: string[]; crew: string[]; places: string[];
};

const n = (v: unknown) => Number(v) || 0;
// Tid per kategori (Total alltid, övriga när de finns) och momenten som antal, som Hours bank.
const TIME_ROWS: { key: string; label: string; v: (f: CrewFlight) => number }[] = [
  { key: 'total', label: 'Total', v: (f) => n(f.total_time) },
  { key: 'night', label: 'Night', v: (f) => n(f.night) },
  { key: 'nvg', label: 'NVG', v: (f) => n(f.nvg) },
  { key: 'imc', label: 'Instrument', v: (f) => n(f.imc) },
];
const COUNT_ROWS: { key: string; label: string; v: (f: CrewFlight) => number }[] = [
  { key: 'rounds', label: 'Rounds fired', v: (f) => n(f.live_rounds) + n(f.marksman_rounds) },
  { key: 'hoists', label: 'Hoists', v: (f) => n(f.hoist_operator) + n(f.hoist_swimmer) },
  { key: 'patients', label: 'Patients', v: (f) => n(f.casevac) + n(f.medevac) },
  { key: 'ropes', label: 'Descents', v: (f) => n(f.rappels) + n(f.fast_ropes) + n(f.ladders) + n(f.fries) },
  { key: 'drops', label: 'Cycles', v: (f) => n(f.sling_loads) + n(f.bambi_drops) },
  { key: 'landings', label: 'Landings', v: (f) => n(f.ld_day) + n(f.ld_night) },
];

function fmtWhen(iso: string): string {
  const d = new Date((iso || '').replace(' ', 'T') + 'Z'); // created_at = CURRENT_TIMESTAMP (UTC)
  if (isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

export default function CrewImportedDataScreen() {
  const insets = useSafeAreaInsets();
  useCrewSv(); // etiketterna följer crew-språket
  const flights = useCrewFlightStore((s) => s.flights);
  const loaded = useCrewFlightStore((s) => s.loaded);
  const load = useCrewFlightStore((s) => s.load);
  const { backfill } = useLocalSearchParams<{ backfill?: string }>();
  const [openAc, setOpenAc] = useState<Set<string>>(new Set());
  const [openCrew, setOpenCrew] = useState<Set<string>>(new Set());
  const [openPlaces, setOpenPlaces] = useState<Set<string>>(new Set());
  const toggleKey = (setter: Dispatch<SetStateAction<Set<string>>>, key: string) =>
    setter((prev) => { const next = new Set(prev); next.has(key) ? next.delete(key) : next.add(key); return next; });

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // En import = passen från filen som sparades vid samma tillfälle. Som pilotens, men i stället för samma minut räknas
  // pass som sparats högst två minuter efter föregående (en stor fil som sparas över en minutgräns blir då ett kort).
  const batches = useMemo(() => {
    const ts = (f: CrewFlight) => { const t = Date.parse((f.created_at || '').replace(' ', 'T') + 'Z'); return isNaN(t) ? 0 : t; };
    const rowsIn = flights.filter((f) => f.source === 'import').sort((a, b) => ts(a) - ts(b) || a.id - b.id);
    const map = new Map<string, Batch>();
    let cur: Batch | null = null;
    let prevT = -Infinity;
    for (const f of rowsIn) {
      const at = ts(f);
      if (!cur || at - prevT > 120000) {
        cur = { key: `${f.created_at || ''}#${f.id}`, when: f.created_at || '', count: 0, ids: [], sums: {}, aircraft: [], crew: [], places: [] };
        map.set(cur.key, cur);
      }
      prevT = at;
      const b = cur;
      b.count++;
      b.ids.push(f.id);
      for (const r of [...TIME_ROWS, ...COUNT_ROWS]) b.sums[r.key] = (b.sums[r.key] || 0) + r.v(f);
      const t = (crewPreset(f.aircraft_type)?.type ?? (f.aircraft_type || '')).trim();
      if (t && !b.aircraft.includes(t)) b.aircraft.push(t);
      for (const m of parseCrew(f.crew)) if (m.name && !b.crew.includes(m.name)) b.crew.push(m.name);
      for (const p of [f.dep_place, f.arr_place]) { const q = (p || '').trim(); if (q && !b.places.includes(q)) b.places.push(q); }
    }
    for (const b of map.values()) b.crew.sort((x, y) => x.localeCompare(y, 'sv'));
    return [...map.values()].sort((a, b) => (a.when < b.when ? 1 : -1)); // nyast först
  }, [flights]);

  const removeBatch = (b: Batch) => {
    Alert.alert(
      'Delete import',
      `Remove this file import (${b.count} ${b.count === 1 ? 'flight' : 'flights'})? Flights you logged yourself and your previous experience stay. This can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: async () => {
          try {
            await deleteCrewFlightsByIds(b.ids, `File import · ${fmtWhen(b.when)} · ${b.count} ${b.count === 1 ? 'flight' : 'flights'}`);
            await load();
          } catch (e: any) { Alert.alert('Could not delete', e?.message ?? 'Try again.'); }
        } },
      ],
    );
  };

  // Expanderbar rad längst ner på kortet (= pilotens Airports/Aircraft/Second pilots).
  const listRow = (b: Batch, icon: keyof typeof Ionicons.glyphMap, label: string, items: string[], open: boolean, onToggle: () => void, itemIcon: keyof typeof Ionicons.glyphMap, mono: boolean) => (
    <>
      <TouchableOpacity onPress={onToggle} activeOpacity={0.7} accessibilityRole="button" accessibilityState={{ expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 1, borderTopColor: Colors.separator }}>
        <Ionicons name={icon} size={15} color={Colors.primary} />
        <Text style={{ flex: 1, color: Colors.textSecondary, fontSize: 13 }}>{label}</Text>
        <Text style={{ color: Colors.textPrimary, fontSize: 13, fontWeight: '700', fontFamily: 'Menlo' }}>{items.length}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={Colors.textMuted} />
      </TouchableOpacity>
      {open && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 12, gap: 8 }}>
          {items.length === 0
            ? <Text style={{ color: Colors.textMuted, fontSize: 12 }}>None</Text>
            : items.map((x) => (
              <View key={x} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name={itemIcon} size={13} color={Colors.textMuted} />
                <Text style={{ flex: 1, color: Colors.textPrimary, fontSize: 13, fontWeight: mono ? '700' : '400', fontFamily: mono ? 'Menlo' : undefined }}>{x}</Text>
              </View>
            ))}
        </View>
      )}
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30, gap: 10 }}
        keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {/* Backfill missing hours — undermenyn överst, som hos piloten. */}
        <CrewBackfillMissingHours defaultOpen={backfill === '1'} />

        <Text style={{ color: Colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 6, marginBottom: 4 }}>
          Every file you brought in, CSV or Excel. Delete a whole import if it was wrong.
        </Text>

        {!loaded ? (
          <ActivityIndicator color={Colors.primary} style={{ marginTop: 40 }} />
        ) : batches.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: 50, gap: 10 }}>
            <Ionicons name="file-tray-outline" size={44} color={Colors.textMuted} />
            <Text style={{ color: Colors.textMuted, fontSize: 13 }}>No imported data yet</Text>
          </View>
        ) : batches.map((b) => {
          const rows = [...TIME_ROWS.filter((r) => r.key === 'total' || (b.sums[r.key] || 0) > 0).map((r) => ({ ...r, text: fmtHM(b.sums[r.key] || 0) })),
            ...COUNT_ROWS.filter((r) => (b.sums[r.key] || 0) > 0).map((r) => ({ ...r, text: String(Math.round(b.sums[r.key] || 0)) }))];
          return (
            <View key={b.key} style={{ backgroundColor: Colors.card, borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, overflow: 'hidden' }}>
              {/* Rubrik: hur · när · radera */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: Colors.separator }}>
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: Colors.primary + '18', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="document-attach-outline" size={18} color={Colors.primary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: Colors.textPrimary, fontSize: 14, fontWeight: '700' }}>CSV / Excel import</Text>
                  <Text style={{ color: Colors.textMuted, fontSize: 11.5, marginTop: 2 }}>{fmtWhen(b.when)} · {b.count} {b.count === 1 ? 'flight' : 'flights'}</Text>
                </View>
                <TouchableOpacity onPress={() => removeBatch(b)} hitSlop={8} style={{ padding: 6 }} accessibilityRole="button" accessibilityLabel="Delete this import">
                  <Ionicons name="trash-outline" size={18} color={Colors.danger} />
                </TouchableOpacity>
              </View>

              {/* Tid per kategori och momenten */}
              <View style={{ paddingHorizontal: 14, paddingVertical: 8 }}>
                {rows.map((r) => (
                  <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}>
                    <Text style={{ color: Colors.textSecondary, fontSize: 13 }}>{ct(r.label)}</Text>
                    <Text style={{ color: Colors.textPrimary, fontSize: 13, fontWeight: '700', fontFamily: 'Menlo' }}>{r.text}</Text>
                  </View>
                ))}
              </View>

              {b.places.length ? listRow(b, 'location-outline', 'Places', b.places, openPlaces.has(b.key), () => toggleKey(setOpenPlaces, b.key), 'location', false) : null}
              {listRow(b, 'airplane-outline', 'Aircraft', b.aircraft, openAc.has(b.key), () => toggleKey(setOpenAc, b.key), 'airplane', true)}
              {listRow(b, 'people-outline', 'Crew', b.crew, openCrew.has(b.key), () => toggleKey(setOpenCrew, b.key), 'person', false)}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
