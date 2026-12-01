// Log flight för crew-loggboken (helikopterbesättning), även redigering (?id=). Byggd av pilotens Log flight
// (app/flight/add.tsx) så att den ser likadan ut: samma rubrik, tidskortet (placeBlock + total-rutan), dragstaplar
// (CondBar), stora växeln (SlideToggle block), pickBox med rullista för typ, Wingman med pilotens PersonPicker
// (utan roll, + för fler, ny = bara callsign; lagras i crew med seat WINGMAN) och centrerade räknare (CenterStepper) i Mission.
// Avgång/ankomst frivilligt som fritext "Place" (ingen flygplatssökning, ingen kontroll mot registret), tiden med tidshjul (components/crew/TimeWheel).
// Ingen Quicklog/Full- eller Operational/Training-rad och ingen roll-väljare (användarbeslut 2026-11-26):
// en redigerad flygning behåller sina gamla värden för övning och roll; nya får rollen från senaste flygningen.
// Förslagen (typer, registreringar, namn) kommer bara ur crew-loggboken: inget lånas från pilot eller drönare.
// 2026-11-27 (efter en uppdragsspecialists Flygtidsuppföljning, artifact CnoH4DdEG7R4csm9Re1JBF):
//   - Instrument-knapp bredvid Mörker med egen stapel; kortet Pass (passets syfte, ett val) ersätter Training.
//   - Wingman ersatt av pilotens besättningsväljare med roll-pill: US/MS överst, sedan PIC och SIC, + för fler.
//   - Mission: ny grupp Transport (Pax, Trupp, Patrull, Polis) med tidsstaplar; Skytte med Skarp/Lös per del;
//     tidsstaplar ("del av pass") för skytte, sjuktransport och last. Stapeln börjar på hela passet, får överlappa
//     andra uppdrag och blir aldrig längre än passet.
// Blades introduction (2026-11-28): medan rundturen håller sidan öppen (push i stället för ark) fyller den själv i ett
// exempelpass (se demo-effekten längst ner i komponenten). Inget sparas: passet läggs i tourStore.exampleCrew.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Platform, Modal, Pressable, KeyboardAvoidingView, Alert, LayoutAnimation, Image,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useAndroidTopInset } from '../../hooks/useAndroidTopInset';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTourStore } from '../../store/tourStore';
import { TOURS } from '../../constants/tourSteps';
import { TourPress } from '../../components/TourPress';
import { tourExampleDate } from '../../constants/tourDemoData';
import { makeTourExampleCrewFlight, TOUR_CREW } from '../../constants/tourCrewDemo';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { SlideToggle } from '../../components/logflight/SlideToggle';
import { CondBar } from '../../components/logflight/CondBar';
import { FONT_LED7, FONT_LED14 } from '../../components/logflight/tokens';
import { CREW_COLORS, DAY_PARTS, formationPos, dayPartLabel, CREW_ROLE_OPTS, DEFAULT_CREW_ROWS, PASS_KINDS } from '../../constants/crew';
import type { AircraftPilots } from '../../components/logflight/PersonPicker';
import { ct, useCrewSv } from '../../utils/crewLang';
import { crewSpec, crewTypeKey } from '../../constants/crewAircraft';
import { CrewAddAircraft } from '../../components/crew/CrewAddAircraft';
import { SeatMap } from '../../components/crew/SeatMap';
import { FormationPicker } from '../../components/crew/FormationPicker';
import { PersonPicker } from '../../components/logflight/PersonPicker';
import { AddPilotModal } from '../../components/logflight/AddPilotModal';
import { TimeWheel } from '../../components/crew/TimeWheel';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { FlightVideo } from '../../components/FlightVideo';
import {
  getCrewFlight, getCrewFlights, insertCrewFlight, updateCrewFlight, deleteCrewFlight, parseCrew, isTrainingKind,
  type CrewFlight, type CrewFlightInput, type CrewMember,
} from '../../db/crew';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { useSharedFlightStore } from '../../store/sharedFlightStore';
import { crewDuplicate } from '../../services/flightShare';
import { fmtHM } from '../../utils/crewStats';

const MONO = 'JetBrainsMono';
const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toMin = (h: number) => Math.round((h || 0) * 60);
// Tidskortets höjd: två platsrutor (PLACE_H) med etikett ryms i samma höjd som tidsrutan.
const PLACE_H = 34;
const CARD_H = 104;

type Key = 'marksman' | 'live' | 'rappels' | 'fastRopes' | 'ladders' | 'fries' | 'hoistOp' | 'hoistSwim' | 'casevac' | 'medevac' | 'sling' | 'bambi';
type Group = 'transport' | 'shoot' | 'rope' | 'winch' | 'dustoff' | 'cargo';
// Uppdragstid i minuter per del (sparas som t_<del> i decimaltimmar).
type MKey = 'pax' | 'troop' | 'patrol' | 'police' | 'door' | 'mks' | 'rope' | 'medical' | 'sling' | 'bambi';
const M_ZERO: Record<MKey, number> = { pax: 0, troop: 0, patrol: 0, police: 0, door: 0, mks: 0, rope: 0, medical: 0, sling: 0, bambi: 0 };
const TRANSPORT: [MKey, string][] = [['pax', 'Pax'], ['troop', 'Troops'], ['patrol', 'Patrol'], ['police', 'Police']];
// Räknaren som hör till en stapel: stapeln visas när räknaren är över noll (eller tid redan finns).
const BAR_OF: Partial<Record<Key, MKey>> = { live: 'door', marksman: 'mks', sling: 'sling', bambi: 'bambi' };
const newCrewRows = (): CrewMember[] => DEFAULT_CREW_ROWS.map((seat) => ({ name: '', seat }));
// Landningar (2026-11-27): dag/mörker, varav snö och stöttning. Undergruppen ingår i landningarna.
type LdKey = 'ld_day' | 'ld_night' | 'ld_snow_day' | 'ld_snow_night' | 'ld_pin_day' | 'ld_pin_night';
const LD_ZERO: Record<LdKey, number> = { ld_day: 0, ld_night: 0, ld_snow_day: 0, ld_snow_night: 0, ld_pin_day: 0, ld_pin_night: 0 };
const LD_PARENT: Partial<Record<LdKey, LdKey>> = { ld_snow_day: 'ld_day', ld_pin_day: 'ld_day', ld_snow_night: 'ld_night', ld_pin_night: 'ld_night' };
const LD_KIDS: Partial<Record<LdKey, LdKey[]>> = { ld_day: ['ld_snow_day', 'ld_pin_day'], ld_night: ['ld_snow_night', 'ld_pin_night'] };
/** + på Snö/Stöttning räknar upp Landning när den annars blir mindre; Landning blir aldrig mindre än sin undergrupp. */
function stepLanding(ld: Record<LdKey, number>, k: LdKey, d: number): Record<LdKey, number> {
  const n = { ...ld, [k]: Math.max(0, ld[k] + d) };
  const p = LD_PARENT[k];
  if (p && n[k] > n[p]) n[p] = n[k];
  const kids = LD_KIDS[k];
  if (kids) n[k] = Math.max(n[k], ...kids.map((c) => n[c]));
  return n;
}
type Form = {
  date: string; type: string; reg: string; dep: string; arr: string; part: string; media: string; mediaType: 'image' | 'video'; min: number; nightMin: number; nvgMin: number; training: boolean;
  formation: boolean; pos: 'LEAD' | 'TRAIL' | ''; fNo: number; fSize: number; role: string; seat: string; crew: CrewMember[];
  marksman: number; live: number; rappels: number; fastRopes: number; ladders: number; fries: number; ld: Record<LdKey, number>; hoistOp: number; hoistSwim: number; casevac: number; medevac: number; sling: number; bambi: number; on: Record<Group, boolean>; remarks: string;
  imcMin: number; kind: string; mt: Record<MKey, number>; tr: Record<'pax' | 'troop' | 'patrol' | 'police', boolean>; doorBlank: boolean; mksBlank: boolean;
};
// Ny flygning börjar på 1:30 (användarbeslut 2026-11-27, ett vanligt pass); redigering läser flygningens egen tid.
const DEFAULT_MIN = 90;
const EMPTY = (): Form => ({
  date: localIso(new Date()), type: '', reg: '', dep: '', arr: '', part: '', media: '', mediaType: 'image', min: DEFAULT_MIN, nightMin: 0, nvgMin: 0, training: false, formation: false, pos: '', fNo: 0, fSize: 0,
  role: 'CC', seat: '', crew: newCrewRows(), marksman: 0, live: 0, rappels: 0, fastRopes: 0, ladders: 0, fries: 0, ld: { ...LD_ZERO }, hoistOp: 0, hoistSwim: 0, casevac: 0, medevac: 0, sling: 0, bambi: 0,
  on: { transport: false, shoot: false, rope: false, winch: false, dustoff: false, cargo: false }, remarks: '',
  imcMin: 0, kind: '', mt: { ...M_ZERO }, tr: { pax: false, troop: false, patrol: false, police: false }, doorBlank: false, mksBlank: false,
});
const fromFlight = (f: CrewFlight): Form => {
  // Äldre Wingman-rader får ingen roll (pillen visar då bara rutan); övriga behåller sin.
  const crew = parseCrew(f.crew).map((m) => (m.seat === 'WINGMAN' ? { ...m, seat: '' } : m));
  const mt: Record<MKey, number> = {
    pax: toMin(f.t_pax), troop: toMin(f.t_troop), patrol: toMin(f.t_patrol), police: toMin(f.t_police),
    door: toMin(f.t_door), mks: toMin(f.t_mks), rope: toMin(f.t_rope), medical: toMin(f.t_medical), sling: toMin(f.t_sling), bambi: toMin(f.t_bambi),
  };
  return {
    imcMin: toMin(f.imc), kind: f.pass_kind || (f.training ? 'TRAINING' : ''), mt,
    tr: { pax: mt.pax > 0, troop: mt.troop > 0, patrol: mt.patrol > 0, police: mt.police > 0 },
    doorBlank: !!f.door_blank, mksBlank: !!f.mks_blank,
    date: f.date, type: f.aircraft_type, reg: f.registration, dep: f.dep_place || '', arr: f.arr_place || '', part: f.day_part || '', media: f.photo_uri || '', mediaType: f.media_type === 'video' ? 'video' : 'image', min: toMin(f.total_time), nightMin: toMin(f.night), nvgMin: toMin(f.nvg),
    training: !!f.training, formation: !!f.formation, pos: (formationPos(f.formation_pos) as Form['pos']) || '',
    fNo: f.formation_no || (formationPos(f.formation_pos) === 'LEAD' ? 1 : 0), fSize: f.formation_size || 0, role: f.role || 'CC', seat: f.seat || '',
    crew: crew.length ? crew : newCrewRows(), marksman: f.marksman_rounds, live: f.live_rounds, rappels: f.rappels, fastRopes: f.fast_ropes, ladders: f.ladders || 0, fries: f.fries || 0,
    ld: { ld_day: f.ld_day || 0, ld_night: f.ld_night || 0, ld_snow_day: f.ld_snow_day || 0, ld_snow_night: f.ld_snow_night || 0, ld_pin_day: f.ld_pin_day || 0, ld_pin_night: f.ld_pin_night || 0 },
    hoistOp: f.hoist_operator || 0, hoistSwim: f.hoist_swimmer || 0,
    casevac: f.casevac || 0, medevac: f.medevac || 0, sling: f.sling_loads || 0, bambi: f.bambi_drops || 0,
    on: { transport: mt.pax + mt.troop + mt.patrol + mt.police > 0,
      shoot: f.marksman_rounds > 0 || f.live_rounds > 0 || mt.door + mt.mks > 0, rope: f.rappels > 0 || f.fast_ropes > 0 || (f.ladders || 0) > 0 || (f.fries || 0) > 0 || mt.rope > 0, winch: (f.hoist_operator || 0) > 0 || (f.hoist_swimmer || 0) > 0,
      dustoff: (f.casevac || 0) > 0 || (f.medevac || 0) > 0 || mt.medical > 0, cargo: (f.sling_loads || 0) > 0 || (f.bambi_drops || 0) > 0 || mt.sling + mt.bambi > 0 },
    remarks: f.remarks,
  };
};

// Mission i grupper (användarbeslut 2026-11-26: Fire, Rope, Winch, Dust off, Cargo): varje grupp slås på med Off/On och visar sina två delar
// sida vid sida med var sin räknare. Shooting och Rope sparas i de gamla fälten, Winch i hoist_operator/hoist_swimmer.
const MISSIONS: { key: Group; title: string; sub: string; unit: string; color: string; quick?: number[]; subs: [Key, string, string?][] }[] = [ // tredje = egen enhet (annars gruppens)
  { key: 'transport', title: 'Transport', sub: 'Time with pax or troops, on patrol or police tasks', unit: '', color: Colors.primary, subs: [] },
  { key: 'shoot', title: 'Fire', sub: 'Rounds, live or blank, and time', unit: 'Rounds', color: CREW_COLORS.marksman, quick: [10, 50, 100],
    subs: [['live', 'Door gunnery'], ['marksman', 'Marksman']] },
  { key: 'rope', title: 'Rope', sub: 'Rappel and fast-rope descents, ladder and FRIES pickups', unit: 'Descents', color: CREW_COLORS.rappel,
    subs: [['rappels', 'Rappel'], ['fastRopes', 'Fast rope'], ['ladders', 'Ladder', 'Pickups'], ['fries', 'FRIES', 'Pickups']] },
  { key: 'winch', title: 'Winch', sub: 'Hoists as operator or rescue swimmer', unit: 'Hoists', color: CREW_COLORS.winch,
    subs: [['hoistOp', 'Operator'], ['hoistSwim', 'Rescue swimmer']] },
  { key: 'dustoff', title: 'Dust off', sub: 'Patients and time, even without a patient', unit: 'Patients', color: CREW_COLORS.dustoff,
    subs: [['casevac', 'CASEVAC'], ['medevac', 'MEDEVAC']] },
  { key: 'cargo', title: 'Cargo', sub: 'Drops and time with sling load or Bambi bucket', unit: 'Drops', color: CREW_COLORS.cargo,
    subs: [['sling', 'Sling load'], ['bambi', 'Bambi bucket']] },
];

/** Räknaren i Mission-rutorna: − värde + centrerat i rutan (MiniStepper lägger knapparna till höger efter etiketten). */
function CenterStepper({ value, onChange, tint }: { value: number; onChange: (v: number) => void; tint: string }) {
  const tap = (v: number) => { Haptics.selectionAsync().catch(() => {}); onChange(Math.max(0, v)); };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 38, borderRadius: 9, backgroundColor: Colors.background, borderWidth: 1, borderColor: Colors.border }}>
      <TouchableOpacity onPress={() => tap(value - 1)} hitSlop={{ top: 10, bottom: 10, left: 8, right: 4 }} activeOpacity={0.6} accessibilityLabel="Decrease"
        style={{ width: 40, height: '100%', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="remove" size={22} color={Colors.textSecondary} />
      </TouchableOpacity>
      <Text style={{ minWidth: 34, textAlign: 'center', fontFamily: MONO, fontSize: 16, fontWeight: '800', color: value ? Colors.textPrimary : Colors.textMuted }}>{value}</Text>
      <TouchableOpacity onPress={() => tap(value + 1)} hitSlop={{ top: 10, bottom: 10, left: 4, right: 8 }} activeOpacity={0.6} accessibilityLabel="Increase"
        style={{ width: 40, height: '100%', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="add" size={22} color={tint} />
      </TouchableOpacity>
    </View>
  );
}

export default function CrewLogFlightScreen() {
  const router = useRouter();
  const topInset = useAndroidTopInset(); // Android: under statusraden
  const params = useLocalSearchParams<{ id?: string; shared?: string }>();
  const editId = params.id ? Number(params.id) : null;
  // Delad flygning från en pilot (2026-12-01, app/shared-flight): datum, typ, registrering, plats, tider, landningar
  // och besättningen fylls i; roll och säte som vid en ny flygning (senaste). Ingenting sparas förrän Save.
  const [shared] = useState(() => (params.shared === '1' ? useSharedFlightStore.getState().crewPrepared : null));
  const [sharedDup, setSharedDup] = useState(false);
  useEffect(() => () => { if (shared) useSharedFlightStore.getState().setCrewPrepared(null); }, [shared]);
  const reload = useCrewFlightStore((s) => s.load);
  const sv = useCrewSv(); // momenten, sätena och dygnsdelarna på svenska när det är valt i crew-Settings
  const fleet = useCrewFlightStore((s) => s.aircraft);
  const loadAircraft = useCrewFlightStore((s) => s.loadAircraft);
  useEffect(() => { loadAircraft(); }, [loadAircraft]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [history, setHistory] = useState<CrewFlight[]>([]);
  const [showDate, setShowDate] = useState(false);
  const [scrollLocked, setScrollLocked] = useState(false);
  // Night ops: Night- och NVG-staplarna rullas ut med knappen; öppen direkt om flygningen redan har natt/NVG.
  const [nightOpen, setNightOpen] = useState(false);
  const nightShown = nightOpen || form.nightMin > 0 || form.nvgMin > 0;
  const [imcOpen, setImcOpen] = useState(false);
  const imcShown = imcOpen || form.imcMin > 0;
  const [typeOpen, setTypeOpen] = useState(false);
  const [wingOpen, setWingOpen] = useState(false);
  const [addWing, setAddWing] = useState<{ visible: boolean; idx: number }>({ visible: false, idx: 0 });
  const [addingType, setAddingType] = useState(false); // Add aircraft (List / Search)
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((p) => ({ ...p, [k]: v }));
  const st = styles;
  // Blades introduction: sidan visas som push medan rundturen håller den öppen → på iPhone ligger rubriken då under
  // statusraden (arket gör det av sig självt). Exemplet rullar sidan och ramar in fälten det fyller i.
  const insets = useSafeAreaInsets();
  const tourActive = useTourStore((s) => s.active);
  const tourCard = useTourStore((s) => s.active || s.pageOpen);
  const logDemoRun = useTourStore((s) => s.logDemoRun);
  const demoRunAtMount = useRef(logDemoRun);
  const scrollRef = useRef<ScrollView>(null);
  const scrollMetrics = useRef({ contentH: 0, viewH: 0 });
  const demoY = useRef<Record<string, number>>({});
  const at = (k: string) => (e: { nativeEvent: { layout: { y: number } } }) => { demoY.current[k] = e.nativeEvent.layout.y; };
  const topPad = topInset || (Platform.OS === 'ios' && tourCard && !editId ? Math.max(0, insets.top - 24) : 0);

  // Historiken ger förslag och förifyller roll, säte och typ från senaste crew-flygningen.
  useEffect(() => {
    (async () => {
      const all = await getCrewFlights().catch(() => [] as CrewFlight[]);
      setHistory(all);
      if (editId) {
        const f = await getCrewFlight(editId);
        if (f) setForm(fromFlight(f));
      } else if (shared) {
        const v = shared.values;
        setForm((p) => ({
          ...p, date: v.date, type: v.type, reg: v.reg, dep: v.dep, arr: v.arr,
          min: v.min, nightMin: v.nightMin, nvgMin: v.nvgMin,
          ld: { ...p.ld, ld_day: v.ld_day, ld_night: v.ld_night },
          crew: v.crew.length ? v.crew : p.crew,
          role: all[0]?.role || p.role, seat: all[0]?.seat ?? p.seat,
        }));
        setSharedDup(crewDuplicate(v, all));
      } else if (all[0] && !useTourStore.getState().active) { // rundturens exempel väljer själv
        const last = all[0];
        setForm((p) => ({ ...p, type: last.aircraft_type, role: last.role || p.role, seat: last.seat }));
      }
    })();
  }, [editId]);

  // Rullistan (2026-11-27): bara typer man lagt till i crew-flottan (Add aircraft → List/Search), senast tillagd
  // först, sedan typer som flugits tidigare men inte lagts till. Förvalen HKP 14/15/16 ligger inte där från början.
  const typeOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: { type: string; label: string; sub?: string }[] = [];
    const push = (type: string) => {
      const k = crewTypeKey(type);
      if (!k || seen.has(k)) return;
      seen.add(k);
      const p = crewSpec(type, fleet);
      out.push({ type: p?.type ?? type, label: p?.model ? `${p.type} · ${p.model}` : (p?.type ?? type), sub: p?.maker || undefined });
    };
    fleet.forEach((a) => push(a.type));
    history.forEach((f) => push(f.aircraft_type));
    return out;
  }, [fleet, history]);
  const last = history[0];
  const named = form.crew.filter((c) => c.name.trim());
  // Besättning man flugit med förut (bara crew-loggboken; importen lägger dit callsigns ur filen): senast först med
  // senaste rollen, och per farkosttyp (= pilotens second pilot-lista). Uppdelat efter roll (2026-11-27,
  // användarbeslut): en pilotrad (BFH/STM = PIC/SIC) visar bara personer som flugit som PIC/SIC, övriga rader (US, TIF,
  // skyttar m.fl.) bara personer som haft en besättningsroll. En rad utan roll visar alla.
  const crewPools = useMemo(() => {
    const isPilotSeat = (s: string) => s === 'PIC' || s === 'SIC' || s === 'CP';
    type Pool = { seen: Set<string>; recent: { name: string; role?: string }[]; byType: Map<string, Set<string>> };
    const mk = (): Pool => ({ seen: new Set(), recent: [], byType: new Map() });
    const pools = { pilot: mk(), crew: mk(), all: mk() };
    for (const f of history) for (const m of parseCrew(f.crew)) {
      if (!m.name) continue;
      const seat = m.seat && m.seat !== 'WINGMAN' ? (m.seat === 'CP' ? 'SIC' : m.seat) : '';
      const targets: Pool[] = [pools.all];
      if (seat) targets.push(isPilotSeat(seat) ? pools.pilot : pools.crew);
      const t = (f.aircraft_type || '').toUpperCase();
      for (const p of targets) {
        if (!p.seen.has(m.name)) { p.seen.add(m.name); p.recent.push({ name: m.name, role: seat || undefined }); }
        if (t) { if (!p.byType.has(t)) p.byType.set(t, new Set()); p.byType.get(t)!.add(m.name); }
      }
    }
    const out = (p: Pool) => ({ saved: p.recent, byType: [...p.byType.entries()].map(([aircraft, s]) => ({ aircraft, pilots: [...s].sort(), isHeli: true })) as AircraftPilots[] });
    return { pilot: out(pools.pilot), crew: out(pools.crew), all: out(pools.all) };
  }, [history]);
  const poolFor = (seat: string) => (!seat ? crewPools.all : seat === 'PIC' || seat === 'SIC' || seat === 'CP' ? crewPools.pilot : crewPools.crew);
  const roleOpts = useMemo(() => CREW_ROLE_OPTS.map((o) => ({ key: o.key, short: sv ? o.sv : o.en, label: sv ? `${o.sv} · ${o.en}` : o.en })), [sv]);
  const setMember = (i: number, patch: Partial<CrewMember>) => setForm((p) => ({ ...p, crew: p.crew.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  const pctOf = (m: number) => (form.min > 0 ? Math.round((m / form.min) * 100) : 0);
  // Ny total tid: villkorsstaplarna kapas; en uppdragsstapel som låg på hela passet följer med, övriga kapas.
  const setTime = (m: number) => setForm((p) => {
    const t = Math.max(0, m);
    const mt = { ...p.mt };
    (Object.keys(mt) as MKey[]).forEach((k) => { mt[k] = mt[k] === p.min ? t : Math.min(mt[k], t); });
    return { ...p, min: t, nightMin: Math.min(p.nightMin, t), nvgMin: Math.min(p.nvgMin, t), imcMin: Math.min(p.imcMin, t), mt };
  });
  const setMt = (k: MKey, minutes: number) => setForm((p) => ({ ...p, mt: { ...p.mt, [k]: Math.max(0, Math.min(p.min, minutes)) } }));
  // Räknare 0 → mer: stapeln som hör till börjar på hela passet.
  const setCount = (k: Key, v: number) => setForm((p) => {
    const bar = BAR_OF[k];
    const mt = bar && (p[k] as number) === 0 && v > 0 && p.mt[bar] === 0 ? { ...p.mt, [bar]: p.min } : p.mt;
    return { ...p, [k]: v, mt };
  });

  const repeatLast = () => {
    if (!last) return;
    Haptics.selectionAsync().catch(() => {});
    setForm((p) => ({ ...p, type: last.aircraft_type, role: last.role || p.role, seat: last.seat }));
  };

  // Bild/video ur biblioteket (= pilotens pickMedia, videor högst 50 MB).
  const pickMedia = async (type: 'image' | 'video') => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: type === 'video' ? ['videos'] : ['images'], quality: 1 });
    const a = !r.canceled ? r.assets[0] : null;
    if (!a) return;
    if (type === 'video') {
      const info = await FileSystem.getInfoAsync(a.uri).catch(() => null);
      const mb = (info && info.exists ? info.size : 0) / (1024 * 1024);
      if (mb > 50) { Alert.alert('Video too large', `Maximum file size is 50 MB (your video is ${mb.toFixed(1)} MB).`); return; }
    }
    setForm((p) => ({ ...p, media: a.uri, mediaType: type }));
  };

  const save = async () => {
    if (!(form.min > 0)) { Alert.alert('Flight time missing', 'Enter how long the flight was.'); return; }
    setSaving(true);
    // Vald bild/video kopieras in i appens dokumentmapp (= pilotens flight_photos/flight_videos), annars försvinner
    // den när bildväljarens tillfälliga fil städas bort.
    let media = form.media;
    try {
      if (media && !media.startsWith(FileSystem.documentDirectory ?? '___')) {
        const dir = FileSystem.documentDirectory + 'crew_media/';
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
        const ext = media.split('?')[0].split('.').pop() || (form.mediaType === 'video' ? 'mp4' : 'jpg');
        const to = `${dir}${Date.now()}.${ext}`;
        await FileSystem.copyAsync({ from: media, to });
        media = to;
      }
    } catch (e: any) { setSaving(false); Alert.alert('Could not save the photo', e?.message ?? 'Try again.'); return; }
    const input: CrewFlightInput = {
      date: form.date, aircraft_type: form.type.trim().toUpperCase(), registration: form.reg.trim().toUpperCase(),
      dep_place: form.dep.trim(), arr_place: form.arr.trim(),
      total_time: form.min / 60, night: Math.min(form.nightMin, form.min) / 60, nvg: Math.min(form.nvgMin, form.min) / 60,
      imc: Math.min(form.imcMin, form.min) / 60, pass_kind: form.kind,
      ...(() => {
        // Uppdragstiden sparas bara för påslagna grupper och synliga staplar, högst passets tid.
        const h = (k: MKey, on: boolean) => (on ? Math.min(form.mt[k], form.min) / 60 : 0);
        const tr = form.on.transport, sh = form.on.shoot, cg = form.on.cargo;
        return {
          t_pax: h('pax', tr && form.tr.pax), t_troop: h('troop', tr && form.tr.troop), t_patrol: h('patrol', tr && form.tr.patrol), t_police: h('police', tr && form.tr.police),
          t_door: h('door', sh), t_mks: h('mks', sh), t_rope: h('rope', form.on.rope), t_medical: h('medical', form.on.dustoff), t_sling: h('sling', cg), t_bambi: h('bambi', cg),
          door_blank: sh && form.doorBlank ? 1 : 0, mks_blank: sh && form.mksBlank ? 1 : 0,
        };
      })(),
      // Training följer passets syfte; en äldre flygning utan syfte behåller sin markering.
      training: form.kind ? (isTrainingKind(form.kind) ? 1 : 0) : (form.training ? 1 : 0), formation: form.formation ? 1 : 0, formation_pos: form.formation ? form.pos : '',
      formation_no: form.formation ? form.fNo : 0, formation_size: form.formation ? form.fSize : 0,
      role: form.role, seat: form.seat, crew: named.length ? JSON.stringify(named.map((c) => ({ name: c.name.trim(), seat: c.seat }))) : '',
      marksman_rounds: form.on.shoot ? form.marksman : 0, live_rounds: form.on.shoot ? form.live : 0,
      rappels: form.on.rope ? form.rappels : 0, fast_ropes: form.on.rope ? form.fastRopes : 0,
      ladders: form.on.rope ? form.ladders : 0, fries: form.on.rope ? form.fries : 0,
      ...form.ld,
      hoist_operator: form.on.winch ? form.hoistOp : 0, hoist_swimmer: form.on.winch ? form.hoistSwim : 0,
      casevac: form.on.dustoff ? form.casevac : 0, medevac: form.on.dustoff ? form.medevac : 0,
      sling_loads: form.on.cargo ? form.sling : 0, bambi_drops: form.on.cargo ? form.bambi : 0,
      day_part: form.part, photo_uri: media, media_type: media ? form.mediaType : 'image',
      remarks: form.remarks.trim(), source: 'manual',
    };
    try {
      if (editId) await updateCrewFlight(editId, input); else await insertCrewFlight(input);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await reload();
      router.back();
    } catch (e: any) {
      Alert.alert('Could not save', e?.message ?? 'Try again.');
    } finally { setSaving(false); }
  };

  const remove = () => {
    if (!editId) return;
    Alert.alert('Delete this flight?', 'It is removed from your crew logbook.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteCrewFlight(editId); await reload(); router.back(); } },
    ]);
  };

  // ── Blades introduction: exempelpasset ────────────────────────────────────
  // TourHost öppnar Log flight, väntar tills formuläret sagt att det är monterat (formReady) och ökar sedan logDemoRun.
  // Formuläret fyller då själv i ett nattpass: tiden med hjulet, mörker med NVG, passets syfte, helikoptern och sätet,
  // dörrskytte och landningar, och trycker Save. INGENTING sparas: passet läggs i tourStore.exampleCrew och visas överst
  // i loggboken tills rundturen slutar. Egen helikoptertyp och roll används om det finns pass sedan tidigare.
  // Paus i rundturen stannar exemplet mitt i ett moment.
  useEffect(() => {
    if (editId || !useTourStore.getState().active) return;
    useTourStore.getState().setFormReady(true);
    return () => useTourStore.getState().setFormReady(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!logDemoRun || editId || logDemoRun === demoRunAtMount.current) return;
    const st0 = useTourStore.getState();
    if (!st0.active || st0.mode !== 'crew' || !TOURS.crew[st0.stepIndex]?.logDemo) return;
    let dead = false;
    const tour = useTourStore.getState;
    const alive = () => {
      const t = tour();
      return !dead && t.active && t.logDemoRun === logDemoRun && !!TOURS[t.mode][t.stepIndex]?.logDemo;
    };
    // Väntar ms, men tiden räknas inte medan rundturen är pausad.
    const wait = async (ms: number) => {
      let left = ms;
      while (left > 0 && !dead) {
        await new Promise<void>((r) => setTimeout(r, Math.min(50, left)));
        if (!tour().paused) left -= 50;
      }
    };
    const PHASES = 7;
    const say = (n: number, caption: string) => tour().setCaption(caption, n / (PHASES + 1));
    const focus = (id: string | null) => tour().setPressTarget(id);
    // Rulla så att ett kort hamnar `above` px under överkanten, aldrig förbi botten.
    const scrollTo = (y: number | undefined, above: number) => {
      if (y == null) return;
      const { contentH, viewH } = scrollMetrics.current;
      const max = contentH > 0 && viewH > 0 ? Math.max(0, contentH - viewH) : Number.MAX_SAFE_INTEGER;
      scrollRef.current?.scrollTo({ y: Math.min(max, Math.max(0, y - above)), animated: true });
    };
    const total = TOUR_CREW.minEnd;

    (async () => {
      try {
        // Egen helikopter och roll om det finns (crew-flottan eller senaste passet); annars bara typnamnet HKP 16.
        const all = await getCrewFlights().catch(() => [] as CrewFlight[]);
        const type = useCrewFlightStore.getState().aircraft[0]?.type || all.find((f) => f.source !== 'backfill' && f.aircraft_type)?.aircraft_type || TOUR_CREW.type;
        const role = all.find((f) => f.role)?.role || 'CC';
        const date = tourExampleDate();
        if (!alive()) return;

        // ── Rent formulär ──
        setNightOpen(false); setImcOpen(false); setTypeOpen(false); setWingOpen(false); setScrollLocked(false);
        setForm({ ...EMPTY(), date, role, min: TOUR_CREW.minStart });
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        await wait(500); if (!alive()) return;

        // 1 · Tiden: hjulet snurras från 1:30 till 2:10.
        say(1, 'Total flight time: spin the wheel');
        focus('lc-time');
        await wait(600); if (!alive()) return;
        for (let m = TOUR_CREW.minStart + 5; m <= total; m += 5) {
          if (!alive()) return;
          setTime(m);
          await wait(140);
        }
        await wait(900); if (!alive()) return;

        // 2 · Mörker: Night fäller ut staplarna, hela passet i mörker och 80 % på NVG.
        say(2, `A night flight, ${Math.round(TOUR_CREW.nvgShare * 100)}% of it on NVG`);
        focus('lc-night');
        await wait(500); if (!alive()) return;
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        set('part', 'NIGHT'); setNightOpen(true);
        await wait(700); if (!alive()) return;
        for (let k = 1; k <= 7; k++) {
          if (!alive()) return;
          setForm((p) => ({ ...p, nightMin: Math.round(total * k / 7), nvgMin: Math.round(total * TOUR_CREW.nvgShare * k / 7) }));
          await wait(110);
        }
        await wait(1200); if (!alive()) return;

        // 3 · Passets syfte.
        say(3, 'What kind of flight: an exercise');
        scrollTo(demoY.current.kind, 120);
        focus('lc-kind');
        await wait(700); if (!alive()) return;
        set('kind', TOUR_CREW.kind);
        await wait(1100); if (!alive()) return;

        // 4 · Helikoptern och sätet.
        say(4, 'The helicopter, and the seat you had');
        scrollTo(demoY.current.aircraft, 90);
        focus('lc-aircraft');
        await wait(700); if (!alive()) return;
        set('type', type);
        await wait(800); if (!alive()) return;
        focus('lc-seat');
        await wait(500); if (!alive()) return;
        set('seat', TOUR_CREW.seat);
        await wait(1300); if (!alive()) return;

        // 5 · Fire: på, två tryck på +100 och dörrskyttet som en del av passet (stapeln börjar på hela passet).
        say(5, `Door gunnery: ${TOUR_CREW.rounds} rounds, part of the flight`);
        scrollTo((demoY.current.mission ?? 0) + (demoY.current.fireIn ?? 0), 70);
        focus('lc-fire');
        await wait(700); if (!alive()) return;
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setForm((p) => ({ ...p, on: { ...p.on, shoot: true } }));
        await wait(800); if (!alive()) return;
        setCount('live', TOUR_CREW.rounds / 2);
        await wait(450); if (!alive()) return;
        setCount('live', TOUR_CREW.rounds);
        await wait(800); if (!alive()) return;
        for (let k = 1; k <= 6; k++) {
          if (!alive()) return;
          setMt('door', Math.round(total * (1 - (1 - TOUR_CREW.doorShare) * k / 6)));
          await wait(110);
        }
        await wait(1300); if (!alive()) return;

        // 6 · Landningar i mörker.
        say(6, `${TOUR_CREW.ldNight} landings at night`);
        scrollTo(demoY.current.landings, 120);
        focus('lc-landings');
        await wait(700); if (!alive()) return;
        for (let i = 0; i < TOUR_CREW.ldNight; i++) {
          if (!alive()) return;
          setForm((p) => ({ ...p, ld: stepLanding(p.ld, 'ld_night', 1) }));
          await wait(450);
        }
        await wait(900); if (!alive()) return;

        // 7 · Spara, utan att något skrivs: passet läggs i minnet och visas i loggboken under rundturen.
        say(7, 'Save. That is the whole flight.');
        focus(null);
        scrollRef.current?.scrollToEnd({ animated: true });
        await wait(700); if (!alive()) return;
        focus('lc-save');
        await wait(1800); if (!alive()) return;
        tour().setExample({ crew: makeTourExampleCrewFlight({ date, aircraft_type: type, role }) });
        focus(null);
        tour().setCaption('Saved to your logbook', 1);
        tour().finishLogDemo();
      } catch {
        if (alive()) tour().finishLogDemo();
      } finally {
        if (tour().pressTarget?.startsWith('lc-')) focus(null);
      }
    })();
    return () => { dead = true; };
  }, [logDemoRun]); // eslint-disable-line react-hooks/exhaustive-deps

  const dateLabel = new Date(form.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });

  // pickBox med rullista (= pilotens Aircraft type / Registration): tryck öppnar listan under rutan.
  const pickBox = (label: string, value: string, ph: string, open: boolean, toggle: () => void) => (
    <View style={{ flex: 1 }}>
      <Text style={st.cardFieldLabel}>{label}</Text>
      <View style={st.pickBox}>
        <TouchableOpacity style={st.pickBoxTap} onPress={toggle} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${label}: ${value || 'not set'}`}>
          <Text style={[st.pickBoxValue, !value && { color: Colors.textMuted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value || ph}</Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>
    </View>
  );
  const ddRow = (key: string, text: string, active: boolean, onPress: () => void, sub?: string) => (
    <TouchableOpacity key={key} style={[st.ddChip, { alignItems: 'flex-start' }, active && st.ddChipActive]} onPress={onPress} activeOpacity={0.75}>
      <Text numberOfLines={1} style={[st.ddChipText, active && st.ddChipTextActive]}>{text}</Text>
      {sub ? <Text numberOfLines={1} style={st.ddSub}>{sub}</Text> : null}
    </TouchableOpacity>
  );

  return (
    <KeyboardAvoidingView style={[st.container, { paddingTop: topPad }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Rubrik (= pilotens customHeader) */}
      <TouchableOpacity style={st.customHeader} onPress={() => setShowDate(true)} activeOpacity={0.8}>
        <TouchableOpacity style={st.headerClose} onPress={() => router.back()} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={Colors.textSecondary} />
        </TouchableOpacity>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={st.headerDate}>{dateLabel}</Text>
          <Ionicons name="calendar-outline" size={18} color={Colors.primary} />
        </View>
        {editId ? (
          <TouchableOpacity style={{ position: 'absolute', right: 16, bottom: 10 }} onPress={remove} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Delete flight">
            <Ionicons name="trash-outline" size={20} color={Colors.danger} />
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>

      <CrewAddAircraft visible={addingType} onClose={() => setAddingType(false)} onAdded={(t) => set('type', t)} />
      <AddPilotModal visible={addWing.visible} title="Crew" callsignOnly
        onClose={() => setAddWing((p) => ({ ...p, visible: false }))}
        onSave={(n) => { setMember(addWing.idx, { name: n.toUpperCase() }); setAddWing((p) => ({ ...p, visible: false })); }} />

      <ScrollView ref={scrollRef} contentContainerStyle={[st.content, tourActive && { paddingBottom: 170 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets scrollEnabled={!scrollLocked}
        onLayout={(e) => { scrollMetrics.current.viewH = e.nativeEvent.layout.height; }}
        onContentSizeChange={(_, h) => { scrollMetrics.current.contentH = h; }}>
        {shared && sharedDup ? (
          <View style={st.dupBar} accessibilityRole="alert">
            <Ionicons name="copy-outline" size={16} color={Colors.warning} />
            <Text style={st.dupText}>You may already have this flight: same date, route and flight time.</Text>
          </View>
        ) : null}
        {!editId && !shared && last ? (
          <TouchableOpacity style={st.lastFlightBar} onPress={repeatLast} activeOpacity={0.7} accessibilityRole="button">
            <Ionicons name="repeat" size={14} color={Colors.primary} />
            <Text style={st.lastFlightText} numberOfLines={1}>Repeat latest flight: <Text style={st.lastFlightBold}>{[last.aircraft_type, last.registration].filter(Boolean).join(' · ') || 'same crew'}</Text></Text>
          </TouchableOpacity>
        ) : null}

        {/* ── Tidskortet: två lika stora rutor, total flygtid (tidshjul) till vänster och Dep/Arr till höger
            (fritext Place, användarbeslut: jämförs inte mot flygplatsregistret). Night alltid ovanför NVG. ── */}
        <View style={st.placeBlock} onLayout={at('time')}>
          <View style={{ flexDirection: 'row', gap: 10, height: CARD_H }}>
            <View style={[st.totalBox, { flex: 1, justifyContent: 'center', paddingHorizontal: 6 }]}>
              <TimeWheel min={form.min} onChange={setTime} onGrab={() => setScrollLocked(true)} onRelease={() => setScrollLocked(false)} />
              <Text style={st.totalLbl}>Total flight time</Text>
              <TourPress id="lc-time" variant="focus" radius={14} inset={3} />
            </View>
            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              {([[sv ? 'AVG' : 'DEP', 'dep'], [sv ? 'ANK' : 'ARR', 'arr']] as const).map(([lbl, k]) => (
                <View key={k} style={{ gap: 3, zIndex: k === 'dep' ? 2 : 1 }}>
                  <Text style={st.legLbl}>{lbl}</Text>
                  <TextInput value={form[k]} onChangeText={(v) => set(k, v)} placeholder={sv ? 'Plats' : 'Place'} placeholderTextColor={Colors.textMuted}
                    autoCapitalize="words" autoCorrect={false} returnKeyType="done" maxLength={40}
                    style={st.placeIn} accessibilityLabel={k === 'dep' ? 'Departure place' : 'Arrival place'} />
                </View>
              ))}
            </View>
          </View>
          {/* När på dygnet: fyra knappar, tryck igen för att avmarkera. Ordnar passen samma dag och syns på korten.
              Night fäller ut Night ops. Dygnsdelen, Mörker/Instrument och staplarna ramas in tillsammans av rundturen. */}
          <View>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
            {DAY_PARTS.map((d) => {
              const on = form.part === d.key;
              return (
                <TouchableOpacity key={d.key} onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    set('part', on ? '' : d.key);
                    // Night valt → Night ops fälls ut direkt (2026-11-27); stängs inte när man väljer något annat.
                    if (!on && d.key === 'NIGHT' && !nightShown) { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setNightOpen(true); }
                  }} activeOpacity={0.8}
                  accessibilityRole="radio" accessibilityState={{ selected: on }}
                  style={[st.partBtn, on && { backgroundColor: Colors.primary, borderColor: Colors.primary }]}>
                  <Ionicons name={d.icon as any} size={13} color={on ? Colors.textInverse : Colors.textSecondary} />
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[st.partTxt, on && { color: Colors.textInverse }]}>{dayPartLabel(d.key)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {/* Mörker (Night + NVG) och Instrument sida vid sida (2026-11-27); var och en fäller ut sina staplar. */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                if (nightShown && (form.nightMin > 0 || form.nvgMin > 0)) setForm((p) => ({ ...p, nightMin: 0, nvgMin: 0 }));
                setNightOpen(!nightShown);
              }} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ expanded: nightShown }}
              style={[st.nightBtn, { flex: 1 }, nightShown && { borderColor: Colors.info + '88' }]}>
              <Ionicons name="moon" size={13} color={nightShown ? Colors.info : Colors.textSecondary} />
              <Text style={[st.nightBtnT, nightShown && { color: Colors.textPrimary }]}>{sv ? 'Mörker' : 'Night ops'}</Text>
              <View style={{ flex: 1 }} />
              {!nightShown ? null : <Text style={st.nightBtnSub}>{form.nightMin ? fmtHM(form.nightMin / 60) : ''}</Text>}
              <Ionicons name={nightShown ? 'chevron-up' : 'chevron-down'} size={15} color={Colors.textSecondary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                if (imcShown && form.imcMin > 0) set('imcMin', 0);
                setImcOpen(!imcShown);
              }} activeOpacity={0.8} accessibilityRole="button" accessibilityState={{ expanded: imcShown }}
              style={[st.nightBtn, { flex: 1 }, imcShown && { borderColor: Colors.warning + '88' }]}>
              <Ionicons name="cloud" size={13} color={imcShown ? Colors.warning : Colors.textSecondary} />
              <Text style={[st.nightBtnT, imcShown && { color: Colors.textPrimary }]}>Instrument</Text>
              <View style={{ flex: 1 }} />
              {!imcShown ? null : <Text style={st.nightBtnSub}>{form.imcMin ? fmtHM(form.imcMin / 60) : ''}</Text>}
              <Ionicons name={imcShown ? 'chevron-up' : 'chevron-down'} size={15} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>
          {(nightShown || imcShown) && (
          <View style={{ gap: 4, marginTop: 8 }}>
            {nightShown && (
              <>
                <CondBar label={ct('Night')} pct={pctOf(form.nightMin)} onPct={(p) => set('nightMin', Math.round(form.min * p / 100))} tint={Colors.info}
                  totalMin={form.min} onGrab={() => setScrollLocked(true)} onRelease={() => setScrollLocked(false)} readOnly={!form.min} />
                <CondBar label="NVG" pct={pctOf(form.nvgMin)} onPct={(p) => set('nvgMin', Math.round(form.min * p / 100))} tint="#9B8CFF"
                  totalMin={form.min} onGrab={() => setScrollLocked(true)} onRelease={() => setScrollLocked(false)} readOnly={!form.min} />
              </>
            )}
            {imcShown && (
              <CondBar label="Instrument" pct={pctOf(form.imcMin)} onPct={(p) => set('imcMin', Math.round(form.min * p / 100))} tint={Colors.warning}
                totalMin={form.min} onGrab={() => setScrollLocked(true)} onRelease={() => setScrollLocked(false)} readOnly={!form.min} />
            )}
          </View>
          )}
          <TourPress id="lc-night" variant="focus" radius={12} inset={5} />
          </View>
        </View>

        {/* ── Single ship / Formation (där piloten har VFR/IFR, samma växel) ── */}
        <View style={{ paddingHorizontal: 4, marginTop: 2, marginBottom: 6 }}>
          <SlideToggle block sans size="md" options={[{ value: 'single', label: sv ? 'Singelmaskin' : 'Single ship' }, { value: 'form', label: ct('Formation') }]}
            value={form.formation ? 'form' : 'single'} onChange={(v) => setForm((p) => ({ ...p, formation: v === 'form', pos: v === 'form' ? (p.fNo === 1 ? 'LEAD' : p.fNo > 1 ? 'TRAIL' : '') : '' }))}
            activeColor={Colors.success} />
          {form.formation && (
            // Förbandet ovanifrån: tryck på helikoptern du satt i (1 = LEAD, övriga = TRAIL).
            <View style={[st.card, { marginTop: 8, paddingTop: 10, paddingBottom: 12, paddingHorizontal: 12 }]}>
              <FormationPicker no={form.fNo}
                onChange={(no) => setForm((p) => ({ ...p, fNo: no, pos: no === 1 ? 'LEAD' : no > 1 ? 'TRAIL' : '' }))} />
            </View>
          )}
        </View>

        {/* ── Pass: passets syfte, ett val (ersätter Training, 2026-11-27). Tryck igen avmarkerar. ── */}
        <View style={[st.card, { gap: 10, marginBottom: 12 }]} onLayout={at('kind')}>
          <TourPress id="lc-kind" variant="focus" radius={10} />
          <Text style={st.cardFieldLabel}>{sv ? 'Pass' : 'Kind of flight'}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {PASS_KINDS.map((k) => {
              const on = form.kind === k.key;
              return (
                <TouchableOpacity key={k.key} onPress={() => { Haptics.selectionAsync().catch(() => {}); set('kind', on ? '' : k.key); }} activeOpacity={0.8}
                  accessibilityRole="radio" accessibilityState={{ selected: on }}
                  style={[st.partBtn, { flexGrow: 1, flexBasis: '22%', flex: 0 }, on && { backgroundColor: Colors.primary, borderColor: Colors.primary }]}>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[st.partTxt, on && { color: Colors.textInverse }]}>{sv ? k.sv : k.en}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* ── Aircraft & crew (= pilotens kort). Typ + registrering (individ) överst, sätet, sedan besättningen med
            pilotens PersonPicker och roll-pill: US/MS överst, PIC, SIC (2026-11-27, ersätter Wingman). ── */}
        <View style={[st.card, { gap: 12, marginBottom: 12 }, (typeOpen || wingOpen) ? { zIndex: 20 } : null]} onLayout={at('aircraft')}>
          <View style={{ position: 'relative', zIndex: typeOpen ? 30 : undefined }}>
            <TourPress id="lc-aircraft" variant="focus" radius={10} inset={4} />
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              {pickBox(sv ? 'Farkost' : 'Aircraft type', crewSpec(form.type, fleet)?.type ?? form.type, sv ? 'Välj' : 'Choose', typeOpen, () => { setWingOpen(false); setTypeOpen((o) => !o); })}
              <View style={{ flex: 1 }}>
                <Text style={st.cardFieldLabel}>{sv ? 'Individ' : 'Registration'}</Text>
                <TextInput value={form.reg} onChangeText={(v) => set('reg', v)} placeholder={sv ? 'Nr' : 'Tail no.'} placeholderTextColor={Colors.textMuted}
                  autoCapitalize="characters" autoCorrect={false} returnKeyType="done" maxLength={16}
                  style={[st.placeIn, { height: 44, backgroundColor: Colors.elevated }]} accessibilityLabel="Registration" />
              </View>
            </View>
            {typeOpen && (
              <View style={[st.ddFlyout, { left: 0, right: 0, gap: 6 }]}>
                {typeOptions.map((o) => ddRow(o.type, o.label, crewTypeKey(form.type) === crewTypeKey(o.type),
                  () => { set('type', o.type); setTypeOpen(false); }, o.sub))}
                <TouchableOpacity style={[st.ddChip, { flexDirection: 'row', gap: 6 }]} activeOpacity={0.75}
                  onPress={() => { setTypeOpen(false); setAddingType(true); }} accessibilityRole="button">
                  <Ionicons name="add" size={16} color={Colors.primary} />
                  <Text style={[st.ddChipText, { color: Colors.primary }]}>Add aircraft type</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Your seat: helikoptern ovanifrån, tryck där du satt */}
          <View>
            <Text style={st.cardFieldLabel}>{sv ? 'Din plats' : 'Your seat'}</Text>
            <SeatMap value={form.seat} onChange={(k) => set('seat', k)} />
            <TourPress id="lc-seat" variant="focus" radius={10} inset={4} />
          </View>

          <View style={{ zIndex: wingOpen ? 40 : undefined }}>
            <Text style={st.cardFieldLabel}>{sv ? 'Besättning' : 'Crew'}</Text>
            <View style={{ gap: 6 }}>
              {form.crew.map((m, i) => (
                <PersonPicker key={i} name={m.name} roleKey={m.seat === 'CP' ? 'SIC' : m.seat} roleOptions={roleOpts} saved={poolFor(m.seat).saved}
                  byAircraft={poolFor(m.seat).byType} currentAircraft={(form.type || '').toUpperCase()} placeholder="C/S"
                  emptyText={m.seat === 'PIC' || m.seat === 'SIC' || m.seat === 'CP' ? 'No saved pilots yet' : m.seat === 'MS' ? 'No saved crew chiefs yet' : 'No saved crew yet'}
                  onPick={(n, r) => setMember(i, { name: n, ...(m.seat ? {} : r ? { seat: r } : {}) })}
                  onChangeRole={(k) => setMember(i, { seat: k })}
                  onAddNew={() => setAddWing({ visible: true, idx: i })}
                  onAddMore={i === 0 ? () => setForm((p) => ({ ...p, crew: [...p.crew, { name: '', seat: 'MS' }] })) : undefined}
                  onRemove={i === 0 ? undefined : () => setForm((p) => ({ ...p, crew: p.crew.filter((_, j) => j !== i) }))}
                  onToggle={(o) => { if (o) setTypeOpen(false); setWingOpen(o); }} />
              ))}
            </View>
          </View>
        </View>

        {/* ── Mission: grupper (Transport, Fire, Rope, Winch, Dust off, Cargo), Off/On med SlideToggle, två räknare sida
            vid sida. Under räknarna en tidsstapel per del ("del av pass"): börjar på hela passet, högst passets tid,
            får överlappa andra uppdrag. Transport har bara tid: fyra knappar, varje vald får en stapel. ── */}
        <View style={[st.card, { gap: 10, marginBottom: 12 }]} onLayout={at('mission')}>
          <Text style={st.cardFieldLabel}>{sv ? 'Uppdrag / Profiler' : 'Mission / Procedures'}</Text>
          {MISSIONS.map((m, i) => {
            const on = form.on[m.key];
            const partLbl = (name: string) => `${ct(name)} (${ct('part of flight')})`;
            const bar = (k: MKey, name: string) => (
              <CondBar key={k} label={partLbl(name)} pct={pctOf(form.mt[k])} onPct={(p) => setMt(k, Math.round(form.min * p / 100))} tint={m.color}
                totalMin={form.min} onGrab={() => setScrollLocked(true)} onRelease={() => setScrollLocked(false)} readOnly={!form.min} />
            );
            // Staplar under räknarna: skytte/last när räknaren är över noll eller tid finns, sjuktransport alltid.
            const bars: [MKey, string][] = m.key === 'shoot' ? [['door', 'Door gunnery'], ['mks', 'Marksman']]
              : m.key === 'cargo' ? [['sling', 'Sling load'], ['bambi', 'Bambi bucket']]
              : m.key === 'dustoff' ? [['medical', 'Medical']] : m.key === 'rope' ? [['rope', 'Rope']] : [];
            const shownBars = bars.filter(([k]) => m.key === 'dustoff' || m.key === 'rope' || form.mt[k] > 0
              || (k === 'door' && form.live > 0) || (k === 'mks' && form.marksman > 0) || (k === 'sling' && form.sling > 0) || (k === 'bambi' && form.bambi > 0));
            return (
              <View key={m.key} style={{ gap: 9, paddingTop: i ? 10 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: Colors.border }}
                onLayout={m.key === 'shoot' ? at('fireIn') : undefined}>
                {m.key === 'shoot' ? <TourPress id="lc-fire" variant="focus" radius={10} inset={4} /> : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[st.missionTitle, on && { color: Colors.textPrimary }]}>{ct(m.title)}</Text>
                    <Text style={st.missionSub}>{m.sub}</Text>
                  </View>
                  <SlideToggle options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]} value={on ? 'on' : 'off'}
                    onChange={(x) => {
                      Haptics.selectionAsync().catch(() => {});
                      // Sjuktransport/Firning på: stapeln börjar på hela passet (tid kan loggas även utan antal).
                      setForm((p) => ({ ...p, on: { ...p.on, [m.key]: x === 'on' },
                        mt: x === 'on' && ((m.key === 'dustoff' && p.mt.medical === 0) || (m.key === 'rope' && p.mt.rope === 0))
                          ? { ...p.mt, [m.key === 'rope' ? 'rope' : 'medical']: p.min } : p.mt }));
                    }}
                    activeColor={on ? m.color : Colors.textMuted} />
                </View>
                {on && m.key === 'transport' && (
                  <View style={{ gap: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {TRANSPORT.map(([k, name]) => {
                        const sel = form.tr[k as keyof Form['tr']];
                        return (
                          <TouchableOpacity key={k} activeOpacity={0.8} accessibilityRole="checkbox" accessibilityState={{ checked: sel }}
                            onPress={() => {
                              Haptics.selectionAsync().catch(() => {});
                              setForm((p) => ({ ...p, tr: { ...p.tr, [k]: !sel }, mt: !sel && p.mt[k] === 0 ? { ...p.mt, [k]: p.min } : p.mt }));
                            }}
                            style={[st.partBtn, { height: 40 }, sel && { backgroundColor: m.color + '1F', borderColor: m.color }]}>
                            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[st.partTxt, sel && { color: Colors.textPrimary }]}>{ct(name)}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {TRANSPORT.filter(([k]) => form.tr[k as keyof Form['tr']]).map(([k, name]) => bar(k, name))}
                  </View>
                )}
                {on && m.subs.length > 0 && (
                  // Två rutor per rad (Rope har fyra: Rappel, Fast rope, sedan Ladder och FRIES under).
                  <View style={{ gap: 8 }}>
                  {Array.from({ length: Math.ceil(m.subs.length / 2) }, (_, r) => m.subs.slice(r * 2, r * 2 + 2)).map((pair, r) => (
                  <View key={r} style={{ flexDirection: 'row', gap: 8 }}>
                    {pair.map(([k, name, unit]) => {
                      const v = form[k];
                      const setV = (n: number) => setCount(k, Math.max(0, Math.round(n)));
                      // Skytte: Skarp/Lös per del (2026-11-27).
                      const blankKey = k === 'live' ? 'doorBlank' : k === 'marksman' ? 'mksBlank' : null;
                      return (
                        <View key={k} style={st.missionSubCard}>
                          <Text style={st.missionSubName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{ct(name)}</Text>
                          {blankKey ? (
                            <SlideToggle block size="sm" sans options={[{ value: 'live', label: ct('Live') }, { value: 'blank', label: ct('Blank') }]}
                              value={form[blankKey] ? 'blank' : 'live'} activeColor={form[blankKey] ? CREW_COLORS.cargo : m.color}
                              onChange={(x) => { Haptics.selectionAsync().catch(() => {}); set(blankKey, x === 'blank'); }} />
                          ) : null}
                          <CenterStepper value={v} onChange={setV} tint={m.color} />
                          <Text style={st.missionUnit}>{(unit ?? m.unit).toUpperCase()}</Text>
                          {m.quick ? (
                            <View style={{ flexDirection: 'row', gap: 4 }}>
                              {m.quick.map((q) => (
                                <TouchableOpacity key={q} style={st.missionQuick} onPress={() => { Haptics.selectionAsync().catch(() => {}); setV(v + q); }} activeOpacity={0.75}>
                                  <Text style={[st.missionQuickText, { color: m.color }]}>+{q}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                  ))}
                  {shownBars.length ? <View style={{ marginTop: 4 }}>{shownBars.map(([k, name]) => bar(k, name))}</View> : null}
                  </View>
                )}
              </View>
            );
          })}
        </View>

        {/* ── Landings (2026-11-27, pilotens Take-off / landing-chip): dag/mörker, varav snö och stöttning ── */}
        <View style={[st.card, { gap: 10, marginBottom: 12 }]} onLayout={at('landings')}>
          <TourPress id="lc-landings" variant="focus" radius={10} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={st.cardFieldLabel}>{ct('Landings')}</Text>
            <Text style={{ fontFamily: MONO, fontSize: 10, fontWeight: '700', letterSpacing: 0.6, color: Colors.textSecondary }}>{form.ld.ld_day + form.ld.ld_night} {sv ? 'TOTALT' : 'TOTAL'}</Text>
          </View>
          {([['Landing', 'ld_day', 'ld_night', false], ['Snow', 'ld_snow_day', 'ld_snow_night', true], ['Pinnacle', 'ld_pin_day', 'ld_pin_night', true]] as const).map(([name, dk, nk, sub]) => (
            <View key={name} style={[{ gap: 6 }, sub && { paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: Colors.border }]}>
              <Text style={st.ldRowLabel}>{sub ? `${ct('Of which').toUpperCase()} ` : ''}{ct(name).toUpperCase()}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {([[dk, false], [nk, true]] as const).map(([k, night]) => {
                  const c = form.ld[k];
                  const step = (d: number) => { Haptics.selectionAsync().catch(() => {}); setForm((p) => ({ ...p, ld: stepLanding(p.ld, k, d) })); };
                  return (
                    <View key={k} style={st.ldChip}>
                      <Text style={{ fontFamily: MONO, fontSize: 18, fontWeight: '800', color: c ? Colors.textPrimary : Colors.textMuted, minWidth: 14 }}>{c}</Text>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={st.ldKind}>{ct(name).toUpperCase()}</Text>
                        <Text style={{ fontFamily: MONO, fontSize: 9, fontWeight: '700', color: night ? Colors.info : Colors.success }}>{night ? (sv ? 'MÖRKER' : 'NIGHT') : (sv ? 'DAG' : 'DAY')}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 5 }}>
                        <TouchableOpacity onPress={() => step(-1)} hitSlop={8} activeOpacity={0.6} style={st.ldMinus} accessibilityLabel={`Remove ${name} ${night ? 'night' : 'day'}`}>
                          <Text style={{ color: Colors.textSecondary, fontSize: 14, fontWeight: '800', lineHeight: 16 }}>−</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => step(1)} hitSlop={8} activeOpacity={0.6} style={st.ldPlus} accessibilityLabel={`Add ${name} ${night ? 'night' : 'day'}`}>
                          <Text style={{ color: Colors.primary, fontSize: 14, fontWeight: '800', lineHeight: 16 }}>+</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </View>

        {/* ── Remarks + Photo / video: egen sektion längst ner, under Landings (användarbeslut 2026-11-27) ── */}
        <View style={[st.card, { gap: 10, marginBottom: 12 }]}>
          <View>
            <Text style={st.cardFieldLabel}>{sv ? 'Anteckningar' : 'Remarks'}</Text>
            <TextInput value={form.remarks} onChangeText={(v) => set('remarks', v)} placeholder={sv ? 'Valfritt' : 'Optional'} placeholderTextColor={Colors.textMuted}
              multiline style={st.remarks} />
          </View>
          {/* Bild / video (= pilotens Media): förhandsvisning med ✕, annars två knappar */}
          <View style={{ marginTop: 4 }}>
            <Text style={st.cardFieldLabel}>{sv ? 'Media' : 'Photo / video'}</Text>
            {form.media ? (
              <View>
                {form.mediaType === 'video'
                  ? <FlightVideo uri={form.media} style={{ width: '100%', height: 180, borderRadius: 12 }} contentFit="cover" loop muted autoPlay />
                  : <Image source={{ uri: form.media }} style={{ width: '100%', height: 180, borderRadius: 12 }} resizeMode="cover" />}
                <TouchableOpacity onPress={() => setForm((p) => ({ ...p, media: '', mediaType: 'image' }))} accessibilityLabel="Remove photo"
                  style={{ position: 'absolute', top: 8, right: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="close" size={16} color="#fff" />
                </TouchableOpacity>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['image', 'video'] as const).map((t) => (
                  <TouchableOpacity key={t} style={st.mediaBtn} onPress={() => pickMedia(t)} activeOpacity={0.75}>
                    <Ionicons name={t === 'video' ? 'videocam-outline' : 'image-outline'} size={16} color={Colors.textMuted} />
                    <Text style={{ color: Colors.textMuted, fontSize: 13, fontWeight: '600' }}>{t === 'video' ? 'Video' : 'Image'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </View>

        <TouchableOpacity style={[st.saveBtn, (!form.min || saving) && { opacity: 0.45 }]} onPress={save} disabled={saving} activeOpacity={0.85}>
          <Ionicons name="checkmark-circle" size={20} color={Colors.textInverse} />
          <Text style={st.saveBtnText}>{editId ? 'Save changes' : 'Save flight'}</Text>
          <TourPress id="lc-save" radius={12} />
        </TouchableOpacity>
      </ScrollView>


      {showDate && Platform.OS === 'android' && (
        <DateTimePicker value={new Date(form.date + 'T12:00:00')} mode="date" display="calendar" maximumDate={new Date()}
          onChange={(e, d) => { setShowDate(false); if (e.type === 'set' && d) set('date', localIso(d)); }} />
      )}
      {Platform.OS === 'ios' && (
        <Modal visible={showDate} transparent animationType="slide">
          <Pressable style={st.backdrop} onPress={() => setShowDate(false)}>
            <Pressable style={st.dateSheet} onPress={(e) => e.stopPropagation()}>
              <TouchableOpacity style={{ alignSelf: 'flex-end', padding: 12 }} onPress={() => setShowDate(false)}>
                <Text style={{ color: Colors.primary, fontWeight: '700' }}>Done</Text>
              </TouchableOpacity>
              <DateTimePicker value={new Date(form.date + 'T12:00:00')} mode="date" display="spinner" maximumDate={new Date()} themeVariant="dark"
                onChange={(_, d) => d && set('date', localIso(d))} />
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </KeyboardAvoidingView>
  );
}

// Stilarna är pilotens (app/flight/add.tsx makeStyles) med samma namn och värden, plus några för Mission.
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  customHeader: {
    paddingHorizontal: 16, paddingTop: Platform.OS === 'ios' ? 30 : 8, paddingBottom: 10,
    backgroundColor: Colors.surface, borderBottomWidth: 0.5, borderBottomColor: Colors.separator,
    justifyContent: 'flex-end', alignItems: 'center', position: 'relative',
  },
  headerClose: { position: 'absolute', left: 16, bottom: 10 },
  headerDate: { fontSize: 22, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.6, textTransform: 'capitalize', fontFamily: 'Georgia' },
  modeRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, backgroundColor: Colors.surface, borderBottomWidth: 0.5, borderBottomColor: Colors.separator },
  content: { padding: 16, paddingBottom: 40, gap: 8 },
  lastFlightBar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.primary + '14', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: Colors.primary + '33' },
  dupBar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.warning + '14', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: Colors.warning + '55', marginBottom: 10 },
  dupText: { flex: 1, fontSize: 13, lineHeight: 18, color: '#FFD080' },
  lastFlightText: { flex: 1, color: Colors.textSecondary, fontSize: 13 },
  lastFlightBold: { color: Colors.textPrimary, fontWeight: '700' },
  placeBlock: { backgroundColor: Colors.card, borderRadius: 16, padding: 14, paddingTop: 14, borderWidth: 1, borderColor: Colors.cardBorder },
  heroVal: { fontFamily: FONT_LED14, fontWeight: '800', fontSize: 20, color: '#FFFFFF' },
  heroLbl: { fontFamily: MONO, fontSize: 7.5, fontWeight: '800', letterSpacing: 1.4, color: Colors.textMuted, textTransform: 'uppercase', marginTop: 2 },
  totalBox: { alignItems: 'center', paddingHorizontal: 18, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: Colors.primary + '88', backgroundColor: Colors.gold + '0D' },
  totalVal: { fontFamily: FONT_LED7, fontSize: 28, fontWeight: '800', color: '#FFFFFF', textAlign: 'center', minWidth: 130, padding: 0 },
  totalLbl: { marginTop: 5, fontFamily: MONO, fontSize: 9, fontWeight: '800', letterSpacing: 1.4, color: '#FFFFFF', textTransform: 'uppercase' },
  partBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: 46, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated, paddingHorizontal: 2 },
  partTxt: { fontFamily: MONO, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.3, color: Colors.textSecondary },
  nightBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12, height: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated },
  nightBtnT: { fontFamily: MONO, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', color: Colors.textSecondary },
  nightBtnSub: { fontFamily: MONO, fontSize: 10, fontWeight: '700', color: Colors.info, marginRight: 4 },
  placeIn: { height: PLACE_H, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card, paddingHorizontal: 12, color: Colors.textPrimary, fontFamily: MONO, fontSize: 14, fontWeight: '700' },
  mediaBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 10, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border },
  legLbl: { fontFamily: MONO, fontSize: 8.5, fontWeight: '800', letterSpacing: 1.4, color: Colors.textSecondary },
  totalSub: { fontFamily: MONO, fontSize: 8, fontWeight: '700', letterSpacing: 0.5, color: '#FFFFFF', textTransform: 'uppercase' },
  stepRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.elevated, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1, borderColor: Colors.border },
  chipText: { color: Colors.primary, fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: Colors.card, borderRadius: 10, padding: 14, borderWidth: 0.5, borderColor: Colors.border, gap: 6 },
  cardFieldLabel: { color: Colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginTop: 2, marginBottom: 4 },
  pickBox: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 11, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border, borderRadius: 10 },
  pickBoxValue: { flex: 1, fontFamily: MONO, fontSize: 16, fontWeight: '800', letterSpacing: 1, color: Colors.textPrimary },
  pickBoxDivider: { width: 1, height: 20, backgroundColor: Colors.border, marginHorizontal: 6 },
  ddFlyout: {
    position: 'absolute', top: '100%', marginTop: 4, zIndex: 50, elevation: 8,
    backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, padding: 8,
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 6 },
  },
  ddChip: { backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border, borderRadius: 8, paddingHorizontal: 11, paddingVertical: 7, alignItems: 'center', justifyContent: 'center' },
  ddChipActive: { backgroundColor: Colors.primary + '24', borderColor: Colors.primary },
  ddChipText: { fontFamily: MONO, fontSize: 12, fontWeight: '800', letterSpacing: 0.5, color: Colors.textSecondary },
  ddChipTextActive: { color: Colors.primary },
  ddSub: { fontSize: 10.5, color: Colors.textMuted, marginTop: 2 },
  pickBoxTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: '100%' },
  roleGrid: { gap: 4 },
  roleRow: { flexDirection: 'row', gap: 4 },
  roleBtn: { flex: 1, minWidth: 0, alignItems: 'center', paddingVertical: 10, borderRadius: 10, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border },
  roleBtnActive: { backgroundColor: Colors.primary + '24', borderColor: Colors.primary },
  roleBtnText: { color: Colors.textSecondary, fontSize: 10.5, fontWeight: '700', fontFamily: MONO, letterSpacing: 0.3 },
  roleBtnTextActive: { color: Colors.primary },
  missionTitle: { color: Colors.textSecondary, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  missionSub: { color: Colors.textMuted, fontSize: 11, marginTop: 2 },
  missionSubCard: { flex: 1, minWidth: 0, gap: 6, padding: 9, borderRadius: 10, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border },
  missionSubName: { textAlign: 'center', fontFamily: MONO, fontSize: 9, fontWeight: '700', letterSpacing: 1, color: Colors.textSecondary, textTransform: 'uppercase' },
  missionUnit: { fontFamily: MONO, fontSize: 7.5, fontWeight: '700', letterSpacing: 1, color: Colors.textMuted, textAlign: 'center' },
  ldRowLabel: { fontFamily: MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.8, color: Colors.textSecondary },
  ldChip: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingVertical: 9, paddingLeft: 11, paddingRight: 9 },
  ldKind: { fontFamily: MONO, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary },
  ldMinus: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center' },
  ldPlus: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: Colors.primary + '66', backgroundColor: Colors.primary + '14', alignItems: 'center', justifyContent: 'center' },
  missionQuick: { flex: 1, alignItems: 'center', paddingVertical: 4, borderRadius: 20, backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border },
  missionQuickText: { fontSize: 11, fontWeight: '700' },
  remarks: { minHeight: 64, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated, paddingHorizontal: 12, paddingTop: 10, color: Colors.textPrimary, fontSize: 14, textAlignVertical: 'top' },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 15, marginTop: 12, gap: 8 },
  saveBtnText: { color: Colors.textInverse, fontSize: 17, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  dateSheet: { backgroundColor: Colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 30 },
});
