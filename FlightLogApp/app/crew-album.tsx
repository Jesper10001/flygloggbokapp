// Flight album för crew-loggboken (2026-11-27, = drönarens app/drone-album i pilotens färger): rutnät över
// crew-flygningar med bild eller video, grupperat per år och månad. Tryck på en ruta → flygningens översikt.
import { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, Image, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/colors';
import { useCrewFlightStore } from '../store/crewFlightStore';
import type { CrewFlight } from '../db/crew';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const GAP = 3;

export default function CrewAlbumScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const all = useCrewFlightStore((s) => s.flights);
  const flights = useMemo(() => all.filter((f) => f.photo_uri), [all]);

  const groups = useMemo(() => {
    const byY = new Map<number, Map<number, CrewFlight[]>>();
    for (const f of [...flights].sort((a, b) => (b.date || '').localeCompare(a.date || ''))) {
      const [y, m] = (f.date || '').split('-').map(Number);
      if (!y || !m) continue;
      if (!byY.has(y)) byY.set(y, new Map());
      const mm = byY.get(y)!;
      if (!mm.has(m)) mm.set(m, []);
      mm.get(m)!.push(f);
    }
    return [...byY.entries()].sort((a, b) => b[0] - a[0]).map(([year, mm]) => ({
      year, months: [...mm.entries()].sort((a, b) => b[0] - a[0]).map(([month, fl]) => ({ month, flights: fl })),
    }));
  }, [flights]);

  return (
    <View style={s.container}>
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={s.title}>Flight album</Text>
      </View>
      {flights.length === 0 ? (
        <View style={s.center}>
          <Ionicons name="images-outline" size={44} color={Colors.textMuted} />
          <Text style={s.emptyText}>No flight photos yet</Text>
          <Text style={s.emptyHint}>Add a photo or video under Media when you log a crew flight.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}>
          {groups.map((yg) => (
            <View key={yg.year}>
              <Text style={s.yearHeader}>{yg.year}</Text>
              {yg.months.map((mg) => (
                <View key={mg.month} style={{ marginBottom: 4 }}>
                  <Text style={s.monthHeader}>{MONTHS[mg.month - 1]}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: GAP }}>
                    {mg.flights.map((f) => (
                      <TouchableOpacity key={f.id} activeOpacity={0.85} style={s.tile} onPress={() => router.push(`/crew-flight/detail/${f.id}` as any)}
                        accessibilityLabel={`Flight ${f.date}`}>
                        {f.media_type !== 'video' ? (
                          <Image source={{ uri: f.photo_uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                        ) : (
                          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="videocam" size={20} color={Colors.textMuted} />
                          </View>
                        )}
                        {f.media_type === 'video' ? <View style={{ position: 'absolute', top: 4, right: 4 }}><Ionicons name="play-circle" size={18} color="rgba(255,255,255,0.9)" /></View> : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: Colors.card, borderBottomWidth: 0.5, borderBottomColor: Colors.separator },
  title: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32 },
  emptyText: { color: Colors.textPrimary, fontSize: 15, fontWeight: '700' },
  emptyHint: { color: Colors.textSecondary, fontSize: 12.5, textAlign: 'center' },
  yearHeader: { color: Colors.textPrimary, fontSize: 20, fontWeight: '800', paddingHorizontal: 14, paddingTop: 16, paddingBottom: 4 },
  monthHeader: { color: Colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: 14, paddingVertical: 6 },
  tile: { width: '32.6%', aspectRatio: 1, borderRadius: 8, overflow: 'hidden', backgroundColor: Colors.elevated },
});
