// "LATEST FLIGHT"-hero: NightRoute + block-tid + natt-caption + flygplatsnamn + 5-cellsremsa.
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TourSpot } from '../TourSpot';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '../../constants/colors';
import type { Flight } from '../../types/flight';
import { useTimeFormat } from '../../hooks/useTimeFormat';
import { getAirportByIcao } from '../../db/icao';
import { FONT_MONO, NIGHT_FILL } from './tokens';
import { roleLabel, isPicFlight, arrUtc, parseDate } from './flightDisplay';
import { NightRoute } from './NightRoute';
import { useNightFraction } from './useNightFraction';

export function LatestFlightCard({ flight: f, accent, placeNames, onPress, onAddPhoto, onShare, onShareFile, showLabel = true, bare = false, progress, progressMarks, caption }: {
  flight: Flight; accent: string; placeNames: Record<string, string>; onPress: () => void;
  onAddPhoto?: (flight: Flight) => void; // snabbknapp för att lägga till media (visas bara utan befintligt media)
  onShare?: (flight: Flight) => void;     // dela flygningen med sin second pilot (rund ikon i headern); visas bara när den är satt
  onShareFile?: (flight: Flight) => void; // långt tryck på delaknappen: spara flygningen som fil
  showLabel?: boolean; // false på icke-senaste kort i karusellen → datumet står till vänster i stället för rubriken
  bare?: boolean;      // avskalat (uppspelningen i Visited airports): ingen rubrikrad med datum och knappar, 20 % genomskinligt
  progress?: number;   // 0–1: tunn förloppslinje längst ner (uppspelningen)
  progressMarks?: number[]; // 0–1: guldmarkeringar på förloppslinjen (Plays stopp)
  caption?: string;    // bare: rubrikrad överst, t.ex. "25/01/24 · Last flight from ETHB"
}) {
  const { formatTime, timeFormat } = useTimeFormat();
  const { nightFrac, darkOnsetUtc } = useNightFraction(f);
  const d = parseDate(f.date);
  const dateLabel = `${String(d.getDate()).padStart(2, '0')} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
  const nightPct = Math.round(nightFrac * 100);

  // Bara riktiga flygplatsnamn (icao_airports.name eller ett eget platsnamn) på raden under ICAO→ICAO. Saknas namn
  // blir det ingen upprepning av koden (t.ex. "ZZZZ → ZZZZ"): finns bara ett namn visas det ensamt, inget → ingen rad.
  const named = (icao: string, n?: string | null) => (n && n.trim() && n.trim().toUpperCase() !== (icao || '').toUpperCase() ? n.trim() : '');
  const [names, setNames] = useState<{ dep: string; arr: string }>({ dep: named(f.dep_place, placeNames[f.dep_place]), arr: named(f.arr_place, placeNames[f.arr_place]) });
  useEffect(() => {
    let alive = true;
    Promise.all([getAirportByIcao(f.dep_place), getAirportByIcao(f.arr_place)]).then(([dep, arr]) => {
      if (!alive) return;
      setNames({
        dep: named(f.dep_place, dep?.name) || named(f.dep_place, placeNames[f.dep_place]),
        arr: named(f.arr_place, arr?.name) || named(f.arr_place, placeNames[f.arr_place]),
      });
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.dep_place, f.arr_place, placeNames]);

  const strip: [string, string, boolean][] = [
    ['Role', roleLabel(f), isPicFlight(f)],
    ['Aircraft', f.registration || '—', false],
    ['Rules', f.ifr > 0 ? 'IFR' : 'VFR', false],
    ['Dep', (f.dep_utc || '—') + 'z', false],
    ['Arr', (arrUtc(f) || '—') + 'z', false],
  ];

  return (
    <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 }}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: accent + '55' }}>
        <LinearGradient colors={bare ? ['rgba(18,48,74,0.8)', 'rgba(15,30,58,0.8)'] : [accent + '22', Colors.surface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', height: '100%', position: 'absolute' }} />
        {bare && (caption ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 4 }}>
            <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, color: accent }}>{caption}</Text>
            <View style={{ flex: 1, height: 1, backgroundColor: accent + '33' }} />
          </View>
        ) : <View style={{ height: 12 }} />)}
        {/* header */}
        {!bare && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 }}>
          {/* Senaste kortet: rubriken till vänster och datumet till höger. Övriga kort har ingen rubrik,
              där står datumet till vänster i rubrikens ställe. */}
          {showLabel
            ? <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase', color: accent }}>Latest flight</Text>
            : <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{dateLabel}</Text>}
          <View style={{ flex: 1, height: 1, backgroundColor: accent + '33' }} />
          {showLabel && <Text style={{ fontFamily: FONT_MONO, fontSize: 10, color: Colors.textSecondary }}>{dateLabel}</Text>}
          {/* Kamera + dela: samma mellanrum som headerns övriga delar (knapparnas tryckytor drar in kanterna). */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 4 }}>
          {/* Add media: rund ikon till vänster om delaknappen, samma storlek (visas bara utan befintligt media).
              Tryckytan är 44 pt och drar in headerns kant (negativa marginaler) så att kortets höjd inte ändras. */}
          {onAddPhoto && !f.photo_uri && (
            <TouchableOpacity
              onPress={() => onAddPhoto(f)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Add media to this flight"
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -15, marginRight: -10, marginLeft: -4 }}
            >
              <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gold + '1F', borderWidth: 1, borderColor: Colors.gold + '80' }}>
                <Ionicons name="camera-outline" size={15} color={Colors.gold} />
              </View>
            </TouchableOpacity>
          )}
          {/* Dela med second pilot: tryck = delningsrutan (AirDrop), långt tryck = spara som fil. Tryckytan är
              44 pt och drar in headerns kant (negativa marginaler) så att kortets höjd inte ändras. */}
          {onShare && (
            <TouchableOpacity
              onPress={() => onShare(f)}
              onLongPress={onShareFile ? () => onShareFile(f) : undefined}
              delayLongPress={450}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Share this flight with your second pilot"
              accessibilityHint="Hold to save the flight as a file"
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -15, marginRight: -10, marginLeft: -4 }}
            >
              <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: accent + '24', borderWidth: 1, borderColor: accent + '80' }}>
                <Ionicons name="share-outline" size={15} color={accent} />
                {/* Blades introduction: stoppet "Share a flight" lyser bara upp delaknappen. */}
                {showLabel ? <TourSpot id="dash-share" radius={21} inset={6} /> : null}
              </View>
            </TouchableOpacity>
          )}
          </View>
        </View>
        )}
        {/* route + block */}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 6 }}>
          {/* ICAO→ICAO alltid vit (ingen silver-tint efter night-andel); natt visas i captionen nedan */}
          <NightRoute dep={f.dep_place} arr={f.arr_place} nightFrac={0} size={30} accent={accent} dayColor={Colors.textPrimary} />
          <View style={{ flex: 1 }} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 17, fontWeight: '700', color: Colors.textPrimary }}>{timeFormat === 'decimal' ? `${formatTime(f.total_time)}h` : formatTime(f.total_time)}</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9, color: Colors.textMuted }}>FLIGHT TIME</Text>
          </View>
        </View>
        {/* natt-caption */}
        {f.night > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingBottom: 8 }}>
            <Ionicons name="moon" size={11} color={NIGHT_FILL} />
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.4, color: NIGHT_FILL }}>{nightPct}% night</Text>
            {darkOnsetUtc ? <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: '700', color: NIGHT_FILL }}>· dark {darkOnsetUtc}z</Text> : null}
          </View>
        )}
        {names.dep || names.arr ? (
          <Text numberOfLines={1} style={{ fontSize: 11.5, color: Colors.textSecondary, paddingHorizontal: 14, paddingBottom: 10 }}>
            {names.dep && names.arr ? `${names.dep} → ${names.arr}` : names.dep || names.arr}
          </Text>
        ) : <View style={{ height: 4 }} />}
        {/* 5-cellsremsa */}
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: accent + '33' }}>
          {strip.map(([k, v, hot], i) => (
            <View key={k} style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 6, borderLeftWidth: i ? 1 : 0, borderLeftColor: accent + '22', alignItems: 'center' }}>
              <Text style={{ fontFamily: FONT_MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: Colors.gold }}>{k}</Text>
              <Text numberOfLines={1} style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: '700', color: hot ? accent : Colors.textPrimary, marginTop: 3 }}>{v}</Text>
            </View>
          ))}
        </View>
        {progress != null && (
          <View style={{ height: 3, backgroundColor: 'rgba(255,255,255,0.10)' }}>
            <View style={{ height: 3, width: `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`, backgroundColor: accent }} />
            {progressMarks?.map((m, i) => (
              <View key={i} style={{ position: 'absolute', top: -3, left: `${m * 100}%`, marginLeft: -1.5, width: 3, height: 9, borderRadius: 2, backgroundColor: '#FFB830' }} />
            ))}
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
}
