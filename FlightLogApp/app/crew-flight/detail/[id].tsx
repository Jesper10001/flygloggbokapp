// Översikt över en crew-flygning (2026-11-26) — samma sida som pilotens FlightDetail (app/flight/detail/[id].tsx):
// rubrik med rutt/typ, datum och total tid, Edit uppe till höger (öppnar app/crew-flight/add?id=), sedan fälten
// grupperade i kort. Bara fält med data visas. Läser bara crew_flights (ingen pilot- eller drönardata);
// platsen är fritext och visas som den skrevs.
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Alert, Image, Platform } from 'react-native';
import { FlightVideo } from '../../../components/FlightVideo';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../../constants/colors';
import { FONT_SERIF, FONT_MONO, NIGHT_BADGE, NVG_BADGE } from '../../../components/logbook-page/tokens';
import { Badge as PilotBadge } from '../../../components/logbook-page/FlightCardRow';
import { getCrewFlight, deleteCrewFlight, parseCrew, type CrewFlight } from '../../../db/crew';
import { useCrewFlightStore } from '../../../store/crewFlightStore';
import { CREW_COLORS, formationPos, roleLong, seatLabel, dayPartLabel, passKindLabel, crewRoleShort } from '../../../constants/crew';
import { ct, useCrewSv } from '../../../utils/crewLang';
import { crewSpec } from '../../../constants/crewAircraft';
import { fmtHM } from '../../../utils/crewStats';

const DASH = '—';
const num = (v: unknown) => Number(v) || 0;

export default function CrewFlightDetailScreen() {
  const { id: idParam } = useLocalSearchParams<{ id: string }>();
  const id = Number(idParam);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const accent = Colors.primary;
  const reload = useCrewFlightStore((s) => s.load);
  // Listan byts ut när något sparas (Edit) → läs om flygningen så att sidan visar det sparade.
  const rev = useCrewFlightStore((s) => s.flights);
  const fleet = useCrewFlightStore((s) => s.aircraft); // crew-flottan (Add aircraft), sedan förvalen
  const sv = useCrewSv(); // momenten, sätet och dygnsdelen följer crew-språket
  const [f, setF] = useState<CrewFlight | null>(null);

  useEffect(() => {
    if (!id) return;
    getCrewFlight(id).then((x) => {
      // Raderad (t.ex. med papperskorgen i Edit) → stäng översikten också.
      if (!x) { if (f) router.back(); return; }
      setF(x);
    }).catch(() => {});
  }, [id, rev]);

  if (!f) return <View style={{ flex: 1, backgroundColor: Colors.background }}><ActivityIndicator color={accent} style={{ marginTop: 80 }} /></View>;

  const remove = () => {
    Alert.alert('Delete flight', "This can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteCrewFlight(id); await reload(); router.back(); } },
    ]);
  };

  const dateLong = new Date(f.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  const preset = crewSpec(f.aircraft_type, fleet);
  // Backfill-raden (tidigare erfarenhet) heter så i rubriken och redigeras i Backfill missing hours.
  const type = f.source === 'backfill' ? 'Previous experience' : (preset?.type ?? (f.aircraft_type || 'Helicopter'));
  // Platsen är fritext (jämförs inte mot flygplatsregistret).
  const route = f.dep_place || f.arr_place ? (f.dep_place && f.arr_place && f.dep_place !== f.arr_place ? `${f.dep_place} → ${f.arr_place}` : (f.dep_place || f.arr_place)) : '';
  const pos = formationPos(f.formation_pos);
  const formation = !num(f.formation) ? 'Single ship'
    : f.formation_no > 0 ? (f.formation_no === 1 ? 'Lead' : `Trail #${f.formation_no}`) + (f.formation_size > 0 ? ` of ${f.formation_size}` : '')
    : pos === 'LEAD' ? 'Lead' : pos === 'TRAIL' ? 'Trail' : 'Formation';
  const t = (h: number) => (h > 0 ? fmtHM(h) : DASH);
  const cnt = (v: number) => (v > 0 ? String(v) : DASH);
  const crew = parseCrew(f.crew);
  // Skott med Skarp/Lös och uppdragstid ("del av pass"), 2026-11-27.
  const ammo = (n: number, blank: number) => (n > 0 ? `${n} · ${ct(blank ? 'Blank' : 'Live')}` : DASH);

  const sections: { title: string; color?: string; rows: [string, string][] }[] = [
    { title: 'Aircraft', rows: [['Type', type], ['Model', (preset ? `${preset.maker} ${preset.model}`.trim() : '') || DASH], ['Registration', f.registration || DASH]] },
    ...(route ? [{ title: 'Place', rows: [
      ['Departure', f.dep_place || DASH],
      ['Arrival', f.arr_place || DASH],
    ] as [string, string][] }] : []),
    { title: 'You', rows: [['Role', f.role ? roleLong(f.role, sv) : DASH], ['Seat', f.seat ? seatLabel(f.seat) : DASH], ['Flight', f.pass_kind ? passKindLabel(f.pass_kind, sv) : num(f.training) ? 'Training' : DASH]] },
    { title: 'Time', rows: [['Time of day', dayPartLabel(f.day_part) || DASH], ['Total', t(f.total_time)], ['Night', t(f.night)], ['NVG', t(f.nvg)], ['Instrument', t(f.imc)]] },
    { title: ct('Transport'), color: Colors.primary, rows: [[ct('Pax'), t(f.t_pax)], [ct('Troops'), t(f.t_troop)], [ct('Patrol'), t(f.t_patrol)], [ct('Police'), t(f.t_police)]] },
    { title: 'Formation', color: CREW_COLORS.formation, rows: [['Position', num(f.formation) ? formation : DASH]] },
    { title: ct('Fire'), color: CREW_COLORS.marksman, rows: [[ct('Door gunnery'), ammo(f.live_rounds, f.door_blank)], [`${ct('Door gunnery')} · ${sv ? 'tid' : 'time'}`, t(f.t_door)], [ct('Marksman'), ammo(f.marksman_rounds, f.mks_blank)], [`${ct('Marksman')} · ${sv ? 'tid' : 'time'}`, t(f.t_mks)]] },
    { title: ct('Rope'), color: CREW_COLORS.rappel, rows: [[ct('Rappel'), cnt(f.rappels)], [ct('Fast rope'), cnt(f.fast_ropes)], [ct('Ladder'), cnt(f.ladders)], ['FRIES', cnt(f.fries)], [sv ? 'Tid' : 'Time', t(f.t_rope)]] },
    { title: ct('Winch'), color: CREW_COLORS.winch, rows: [[ct('Operator'), cnt(f.hoist_operator)], [ct('Rescue swimmer'), cnt(f.hoist_swimmer)]] },
    { title: ct('Dust off'), color: CREW_COLORS.dustoff, rows: [['CASEVAC', cnt(f.casevac)], ['MEDEVAC', cnt(f.medevac)], [sv ? 'Tid' : 'Time', t(f.t_medical)]] },
    { title: ct('Landings'), color: Colors.primary, rows: [[sv ? 'Dag' : 'Day', cnt(f.ld_day)], [sv ? 'Mörker' : 'Night', cnt(f.ld_night)], [`${ct('Snow')} · ${sv ? 'dag' : 'day'}`, cnt(f.ld_snow_day)], [`${ct('Snow')} · ${sv ? 'mörker' : 'night'}`, cnt(f.ld_snow_night)], [`${ct('Pinnacle')} · ${sv ? 'dag' : 'day'}`, cnt(f.ld_pin_day)], [`${ct('Pinnacle')} · ${sv ? 'mörker' : 'night'}`, cnt(f.ld_pin_night)]] },
    { title: ct('Cargo'), color: CREW_COLORS.cargo, rows: [[ct('Sling load'), cnt(f.sling_loads)], [`${ct('Sling load')} · ${sv ? 'tid' : 'time'}`, t(f.t_sling)], [ct('Bambi bucket'), cnt(f.bambi_drops)], [`${ct('Bambi bucket')} · ${sv ? 'tid' : 'time'}`, t(f.t_bambi)]] },
    ...(crew.length ? [{ title: crew.every((m) => m.seat === 'WINGMAN') ? 'Wingman' : 'Crew', rows: crew.map((m, i) => [m.seat && m.seat !== 'WINGMAN' ? `${crewRoleShort(m.seat, sv)}${crew.filter((x) => x.seat === m.seat).length > 1 ? ` ${crew.filter((x, j) => x.seat === m.seat && j <= i).length}` : ''}` : (crew.length > 1 ? `Wingman ${i + 1}` : 'Callsign'), m.name] as [string, string]) }] : []),
  ];
  // Bara fält med data; tomma kort döljs (= pilotens kompakta vy).
  const visible = sections.map((s) => ({ ...s, rows: s.rows.filter(([, v]) => v && v !== DASH) })).filter((s) => s.rows.length > 0);

  // Siffrorna överst: det man vill se direkt (= pilotens strip under rubriken på Latest flight).
  const rounds = num(f.marksman_rounds) + num(f.live_rounds);
  const strip: [string, string, string][] = [
    ['NVG', f.nvg > 0 ? fmtHM(f.nvg) : DASH, CREW_COLORS.nvg],
    ['Night', f.night > 0 ? fmtHM(f.night) : DASH, CREW_COLORS.night],
    ['Seat', f.seat ? seatLabel(f.seat) : DASH, accent],
    ['Rounds', rounds ? String(rounds) : DASH, CREW_COLORS.marksman],
  ];

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background, paddingTop: Platform.OS === 'android' ? insets.top : 0 }}>
      <View style={{ paddingTop: 12, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: Colors.separator }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <TouchableOpacity onPress={() => router.back()} activeOpacity={0.7} accessibilityLabel="Back"
            style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="chevron-back" size={18} color={Colors.textPrimary} />
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flexShrink: 1, fontFamily: FONT_SERIF, fontSize: 22, fontWeight: '600', color: Colors.textPrimary }}>{route || type}</Text>
              {f.night > 0 ? <PilotBadge color={NIGHT_BADGE} ion="moon" /> : null}
              {f.nvg > 0 ? <PilotBadge color={NVG_BADGE} mci="binoculars" /> : null}
              {num(f.formation) ? <Badge color={CREW_COLORS.formation} label={pos || 'FORM'} /> : null}
            </View>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, color: Colors.textMuted, letterSpacing: 0.4, marginTop: 1 }}>{route ? `${type} · ` : ''}{dateLong}{f.day_part ? ` · ${dayPartLabel(f.day_part)}` : ''}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 18, fontWeight: '700', color: accent }}>{fmtHM(f.total_time)}</Text>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 8, color: Colors.textMuted, letterSpacing: 1 }}>TOTAL</Text>
          </View>
          <TouchableOpacity onPress={() => router.push((f.source === 'backfill' ? '/crew-imported?backfill=1' : `/crew-flight/add?id=${id}`) as any)} activeOpacity={0.7} hitSlop={6} accessibilityRole="button" accessibilityLabel="Edit flight"
            style={{ height: 34, paddingHorizontal: 13, borderRadius: 9, justifyContent: 'center', backgroundColor: accent + '18', borderWidth: 1, borderColor: accent + '88' }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: accent }}>Edit</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: insets.bottom + 30 }}>
        {/* Översikten: fyra siffror i en remsa */}
        <View style={{ flexDirection: 'row', marginBottom: 12, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card, overflow: 'hidden' }}>
          {strip.map(([k, v, c], i) => (
            <View key={k} style={{ flex: 1, alignItems: 'center', paddingVertical: 11, gap: 3, borderLeftWidth: i ? 1 : 0, borderLeftColor: Colors.separator }}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: FONT_MONO, fontSize: 15, fontWeight: '800', color: v === DASH ? Colors.textMuted : c }}>{v}</Text>
              <Text style={{ fontFamily: FONT_MONO, fontSize: 8, fontWeight: '700', letterSpacing: 1, color: Colors.textMuted, textTransform: 'uppercase' }}>{k}</Text>
            </View>
          ))}
        </View>

        {visible.map((s) => (
          <View key={s.title} style={{ marginBottom: 12, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase', color: s.color ?? accent, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 4 }}>{s.title}</Text>
            {s.rows.map(([k, v]) => (
              <View key={k} style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: Colors.separator }}>
                <Text style={{ fontSize: 13, color: Colors.textSecondary }}>{k}</Text>
                <Text style={{ flexShrink: 1, textAlign: 'right', fontFamily: FONT_MONO, fontSize: 13, fontWeight: '700', color: Colors.textPrimary }}>{v}</Text>
              </View>
            ))}
          </View>
        ))}

        <View style={{ marginBottom: 12, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card }}>
          <Text style={{ fontFamily: FONT_MONO, fontSize: 9, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase', color: accent, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 4 }}>Remarks</Text>
          <View style={{ paddingHorizontal: 14, paddingVertical: 9, borderTopWidth: 1, borderTopColor: Colors.separator }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 13, lineHeight: 19, color: f.remarks ? Colors.textPrimary : Colors.textMuted }}>{f.remarks || DASH}</Text>
          </View>
        </View>

        {/* Bild/video (= pilotens översikt) */}
        {f.photo_uri ? (
          <View style={{ borderRadius: 14, overflow: 'hidden', marginBottom: 12 }}>
            {f.media_type === 'video'
              ? <FlightVideo uri={f.photo_uri} style={{ width: '100%', height: 220 }} contentFit="cover" loop muted autoPlay />
              : <Image source={{ uri: f.photo_uri }} style={{ width: '100%', height: 220 }} resizeMode="cover" />}
          </View>
        ) : null}

        <TouchableOpacity onPress={remove} activeOpacity={0.8}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 13, borderWidth: 1.5, borderColor: Colors.danger + '66', backgroundColor: Colors.danger + '12', marginTop: 20 }}>
          <Ionicons name="trash-outline" size={16} color={Colors.danger} />
          <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.danger }}>Delete flight</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

function Badge({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ backgroundColor: color + '1F', borderColor: color + '55', borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 }}>
      <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.7, color }}>{label}</Text>
    </View>
  );
}
