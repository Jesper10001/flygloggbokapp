// Log flight för crew-loggboken (helikopterbesättning), även redigering (?id=). Byggd av pilotens Log flight
// (app/flight/add.tsx) så att den ser likadan ut: samma rubrik, Quicklog/Full-raden (SlideToggle), tidskortet
// (placeBlock + total-rutan i LED, sidosiffror i LED14), dragstaplar (CondBar), stora växeln (SlideToggle block),
// pickBox med rullista för typ/registrering, YOUR ROLE-rutnätet (roleBtn), besättningen med pilotens
// PersonPicker + AddPilotModal och räknarna med MiniStepper. Ingen avgångs- eller ankomstplats (användarbeslut).
// Förslagen (typer, registreringar, namn) kommer bara ur crew-loggboken: inget lånas från pilot eller drönare.
import { useEffect, useMemo, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Platform, Modal, Pressable, KeyboardAvoidingView, Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { SlideToggle } from '../../components/logflight/SlideToggle';
import { CondBar } from '../../components/logflight/CondBar';
import { MiniStepper } from '../../components/logflight/MiniStepper';
import { PersonPicker } from '../../components/logflight/PersonPicker';
import { AddPilotModal } from '../../components/logflight/AddPilotModal';
import { FONT_LED7, FONT_LED14 } from '../../components/logflight/tokens';
import { CREW_ROLES, CREW_MEMBER_SEATS, CREW_COLORS, formationPos, roleLong } from '../../constants/crew';
import { CREW_AIRCRAFT, crewPreset } from '../../constants/crewAircraft';
import { SeatMap } from '../../components/crew/SeatMap';
import {
  getCrewFlight, getCrewFlights, insertCrewFlight, updateCrewFlight, deleteCrewFlight, parseCrew,
  type CrewFlight, type CrewFlightInput, type CrewMember,
} from '../../db/crew';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { fmtHM } from '../../utils/crewStats';

const MONO = 'JetBrainsMono';
const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toMin = (h: number) => Math.round((h || 0) * 60);
/** "125" → 1:25, "1:25" → 1:25, "1.5" → 1:30 (minuter). null = ogiltigt. */
function parseHmInput(raw: string): number | null {
  const s = raw.trim();
  if (!s) return 0;
  let m = /^(\d{1,2}):(\d{1,2})$/.exec(s);
  if (m) return Number(m[1]) * 60 + Math.min(59, Number(m[2]));
  m = /^(\d+)[.,](\d+)$/.exec(s);
  if (m) return Math.round(parseFloat(`${m[1]}.${m[2]}`) * 60);
  if (/^\d{3,4}$/.test(s)) return Number(s.slice(0, -2)) * 60 + Math.min(59, Number(s.slice(-2)));
  if (/^\d{1,2}$/.test(s)) return Number(s) * 60;
  return null;
}

type Key = 'marksman' | 'live' | 'rappels' | 'fastRopes';
type Form = {
  date: string; type: string; reg: string; min: number; nightMin: number; nvgMin: number; training: boolean;
  formation: boolean; pos: 'LEAD' | 'TRAIL' | ''; role: string; seat: string; crew: CrewMember[];
  marksman: number; live: number; rappels: number; fastRopes: number; on: Record<Key, boolean>; remarks: string;
};
const EMPTY = (): Form => ({
  date: localIso(new Date()), type: '', reg: '', min: 0, nightMin: 0, nvgMin: 0, training: false, formation: false, pos: '',
  role: 'CC', seat: '', crew: [{ name: '', seat: 'PIC' }], marksman: 0, live: 0, rappels: 0, fastRopes: 0,
  on: { marksman: false, live: false, rappels: false, fastRopes: false }, remarks: '',
});
const fromFlight = (f: CrewFlight): Form => {
  const crew = parseCrew(f.crew);
  return {
    date: f.date, type: f.aircraft_type, reg: f.registration, min: toMin(f.total_time), nightMin: toMin(f.night), nvgMin: toMin(f.nvg),
    training: !!f.training, formation: !!f.formation, pos: (formationPos(f.formation_pos) as Form['pos']) || '', role: f.role || 'CC', seat: f.seat || '',
    crew: crew.length ? crew : [{ name: '', seat: 'PIC' }], marksman: f.marksman_rounds, live: f.live_rounds, rappels: f.rappels, fastRopes: f.fast_ropes,
    on: { marksman: f.marksman_rounds > 0, live: f.live_rounds > 0, rappels: f.rappels > 0, fastRopes: f.fast_ropes > 0 },
    remarks: f.remarks,
  };
};

const MISSIONS: { key: Key; title: string; sub: string; unit: string; color: string; quick?: number[] }[] = [
  { key: 'marksman', title: 'Marksman', sub: 'Precision shooting from the aircraft', unit: 'Rounds', color: CREW_COLORS.marksman, quick: [5, 10, 50] },
  { key: 'live', title: 'Live fire', sub: 'Door gun and live firing', unit: 'Rounds', color: CREW_COLORS.live, quick: [10, 50, 100] },
  { key: 'rappels', title: 'Rappel', sub: 'Rappelling from the aircraft', unit: 'Descents', color: CREW_COLORS.rappel },
  { key: 'fastRopes', title: 'Fast rope', sub: 'Fast-rope insertions', unit: 'Descents', color: CREW_COLORS.fastRope },
];
const SEAT_OPTS = CREW_MEMBER_SEATS.map((k) => ({ key: k, short: k, label: k }));

export default function CrewLogFlightScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const editId = params.id ? Number(params.id) : null;
  const reload = useCrewFlightStore((s) => s.load);
  const [form, setForm] = useState<Form>(EMPTY);
  const [full, setFull] = useState(!!editId);
  const [history, setHistory] = useState<CrewFlight[]>([]);
  const [showDate, setShowDate] = useState(false);
  const [timeText, setTimeText] = useState<string | null>(null); // under inmatning av tiden
  const [scrollLocked, setScrollLocked] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [otherType, setOtherType] = useState(''); // egen typ utanför förvalen
  const [personOpen, setPersonOpen] = useState(false);
  const [addPerson, setAddPerson] = useState<{ visible: boolean; idx: number }>({ visible: false, idx: 0 });
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((p) => ({ ...p, [k]: v }));
  const st = styles;

  // Historiken ger förslag och förifyller roll, säte och typ från senaste crew-flygningen.
  useEffect(() => {
    (async () => {
      const all = await getCrewFlights().catch(() => [] as CrewFlight[]);
      setHistory(all);
      if (editId) {
        const f = await getCrewFlight(editId);
        if (f) setForm(fromFlight(f));
      } else if (all[0]) {
        const last = all[0];
        setForm((p) => ({ ...p, type: last.aircraft_type, role: last.role || p.role, seat: last.seat }));
      }
    })();
  }, [editId]);

  // Rullistan: förvalen (HKP 14/15/16) först, sedan egna typer som flugits tidigare.
  const otherTypes = useMemo(() => [...new Set(history.map((f) => f.aircraft_type).filter((t) => t && !crewPreset(t)))], [history]);
  const savedPeople = useMemo(() => {
    const seen = new Map<string, string>();
    for (const f of history) for (const m of parseCrew(f.crew)) if (m.name && !seen.has(m.name)) seen.set(m.name, m.seat);
    return [...seen.entries()].map(([name, role]) => ({ name, role }));
  }, [history]);
  const last = history[0];
  const named = form.crew.filter((c) => c.name.trim());

  const pctOf = (m: number) => (form.min > 0 ? Math.round((m / form.min) * 100) : 0);
  const setTime = (m: number) => setForm((p) => ({ ...p, min: Math.max(0, m), nightMin: Math.min(p.nightMin, Math.max(0, m)), nvgMin: Math.min(p.nvgMin, Math.max(0, m)) }));
  const setMember = (i: number, patch: Partial<CrewMember>) => setForm((p) => ({ ...p, crew: p.crew.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  const repeatLast = () => {
    if (!last) return;
    Haptics.selectionAsync().catch(() => {});
    const crew = parseCrew(last.crew);
    setForm((p) => ({ ...p, type: last.aircraft_type, role: last.role || p.role, seat: last.seat, crew: crew.length ? crew : p.crew }));
  };

  const save = async () => {
    if (!(form.min > 0)) { Alert.alert('Flight time missing', 'Enter how long the flight was.'); return; }
    setSaving(true);
    const input: CrewFlightInput = {
      date: form.date, aircraft_type: form.type.trim().toUpperCase(), registration: form.reg.trim().toUpperCase(),
      total_time: form.min / 60, night: Math.min(form.nightMin, form.min) / 60, nvg: Math.min(form.nvgMin, form.min) / 60,
      training: form.training ? 1 : 0, formation: form.formation ? 1 : 0, formation_pos: form.formation ? form.pos : '',
      role: form.role, seat: form.seat, crew: named.length ? JSON.stringify(named.map((c) => ({ name: c.name.trim(), seat: c.seat }))) : '',
      marksman_rounds: form.on.marksman ? form.marksman : 0, live_rounds: form.on.live ? form.live : 0,
      rappels: form.on.rappels ? form.rappels : 0, fast_ropes: form.on.fastRopes ? form.fastRopes : 0,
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

  const dateLabel = new Date(form.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  const rounds = (form.on.marksman ? form.marksman : 0) + (form.on.live ? form.live : 0);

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
    <KeyboardAvoidingView style={st.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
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

      {/* Quicklog ↔ Full + Operational ↔ Training (= pilotens Quicklog/Full + Real flight/Sim) */}
      <View style={st.modeRow}>
        <SlideToggle sans options={[{ value: 'quick', label: 'Quicklog' }, { value: 'full', label: 'Full' }]}
          value={full ? 'full' : 'quick'} onChange={(v) => setFull(v === 'full')} activeColor={full ? Colors.gold : Colors.primary} />
        <View style={{ flex: 1 }} />
        <SlideToggle sans options={[{ value: 'op', label: 'Operational' }, { value: 'tr', label: 'Training' }]}
          value={form.training ? 'tr' : 'op'} onChange={(v) => set('training', v === 'tr')} activeColor={form.training ? Colors.gold : Colors.primary} />
      </View>

      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets scrollEnabled={!scrollLocked}>
        {!editId && last ? (
          <TouchableOpacity style={st.lastFlightBar} onPress={repeatLast} activeOpacity={0.7} accessibilityRole="button">
            <Ionicons name="repeat" size={14} color={Colors.primary} />
            <Text style={st.lastFlightText} numberOfLines={1}>Repeat latest flight: <Text style={st.lastFlightBold}>{[last.aircraft_type, last.registration].filter(Boolean).join(' · ') || 'same crew'}</Text></Text>
          </TouchableOpacity>
        ) : null}

        {/* ── Tidskortet (= pilotens placeBlock + hero): sidosiffror i LED14, total i LED7, staplar ── */}
        <View style={st.placeBlock}>
          <View style={{ position: 'relative', minHeight: 70, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ position: 'absolute', left: 0, top: 4, gap: 9 }}>
              <View>
                <Text style={st.heroVal}>{named.length + 1}</Text>
                <Text style={st.heroLbl}>On board</Text>
              </View>
            </View>
            <View style={st.totalBox}>
              <View>
                <TextInput
                  value={timeText ?? (form.min ? fmtHM(form.min / 60) : '')}
                  onFocus={() => setTimeText(form.min ? fmtHM(form.min / 60) : '')}
                  onChangeText={setTimeText}
                  onBlur={() => { const m = parseHmInput(timeText ?? ''); if (m != null) setTime(m); setTimeText(null); }}
                  keyboardType="numbers-and-punctuation" returnKeyType="done"
                  placeholder="--:--" placeholderTextColor={Colors.textMuted}
                  style={st.totalVal} accessibilityLabel="Total flight time, hours and minutes" />
              </View>
              <Text style={st.totalLbl}>Total flight time</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 5 }}>
                <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: form.nvgMin || form.nightMin ? Colors.info : Colors.gold }} />
                <Text style={st.totalSub}>{form.nvgMin ? `${fmtHM(form.nvgMin / 60)} on NVG` : form.nightMin ? `${fmtHM(form.nightMin / 60)} during night` : 'Day flight'}</Text>
              </View>
            </View>
            <View style={{ position: 'absolute', right: 0, top: 4, alignItems: 'flex-end' }}>
              <Text style={st.heroVal}>{rounds}</Text>
              <Text style={st.heroLbl}>Rounds</Text>
            </View>
          </View>
          <View style={st.stepRow}>
            {([['−5 min', -5], ['+5 min', 5], ['+15 min', 15], ['+1 h', 60]] as [string, number][]).map(([l, d]) => (
              <TouchableOpacity key={l} style={st.chip} onPress={() => { Haptics.selectionAsync().catch(() => {}); setTime(form.min + d); }} activeOpacity={0.75}>
                <Text style={st.chipText}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ gap: 4, marginTop: 10 }}>
            <CondBar label="NVG" pct={pctOf(form.nvgMin)} onPct={(p) => set('nvgMin', Math.round(form.min * p / 100))} tint="#9B8CFF"
              totalMin={form.min} onGrab={() => setScrollLocked(true)} onRelease={() => setScrollLocked(false)} readOnly={!form.min} />
            {full && (
              <CondBar label="Night" pct={pctOf(form.nightMin)} onPct={(p) => set('nightMin', Math.round(form.min * p / 100))} tint={Colors.info}
                totalMin={form.min} onGrab={() => setScrollLocked(true)} onRelease={() => setScrollLocked(false)} readOnly={!form.min} />
            )}
          </View>
        </View>

        {/* ── Single ship / Formation (där piloten har VFR/IFR, samma växel) ── */}
        <View style={{ paddingHorizontal: 4, marginTop: 2, marginBottom: 6 }}>
          <SlideToggle block sans size="md" options={[{ value: 'single', label: 'Single ship' }, { value: 'form', label: 'Formation' }]}
            value={form.formation ? 'form' : 'single'} onChange={(v) => setForm((p) => ({ ...p, formation: v === 'form', pos: v === 'form' ? (p.pos || 'TRAIL') : '' }))}
            activeColor={Colors.success} />
          {form.formation && (
            <View style={[st.roleRow, { marginTop: 6 }]}>
              {(['LEAD', 'TRAIL'] as const).map((p) => (
                <TouchableOpacity key={p} style={[st.roleBtn, form.pos === p && st.roleBtnActive]} onPress={() => set('pos', p)} activeOpacity={0.75}>
                  <Text style={[st.roleBtnText, form.pos === p && st.roleBtnTextActive]}>{p}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {/* ── Aircraft & crew (= pilotens kort) ── */}
        <View style={[st.card, { gap: 12, marginBottom: 12 }, (typeOpen || roleOpen || personOpen) ? { zIndex: 20 } : null]}>
          {/* Aircraft type + Your role: rullistor där piloten har Aircraft type + Registration */}
          <View style={{ position: 'relative', zIndex: (typeOpen || roleOpen) ? 30 : undefined }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {pickBox('Aircraft type', crewPreset(form.type)?.type ?? form.type, 'Choose', typeOpen, () => { setRoleOpen(false); setTypeOpen((o) => !o); })}
              {pickBox('Your role', roleLong(form.role), 'Crew chief', roleOpen, () => { setTypeOpen(false); setRoleOpen((o) => !o); })}
            </View>
            {typeOpen && (
              <View style={[st.ddFlyout, { left: 0, right: 0, gap: 6 }]}>
                {CREW_AIRCRAFT.map((p) => ddRow(p.type, `${p.type} · ${p.model}`, crewPreset(form.type)?.type === p.type,
                  () => { set('type', p.type); setTypeOpen(false); }, p.maker))}
                {otherTypes.map((t) => ddRow(t, t, form.type === t, () => { set('type', t); setTypeOpen(false); }))}
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TextInput value={otherType} onChangeText={(v) => setOtherType(v.toUpperCase())} placeholder="Other type" placeholderTextColor={Colors.textMuted}
                    autoCapitalize="characters" autoCorrect={false} style={[st.ddChip, st.ddInput]} returnKeyType="done"
                    onSubmitEditing={() => { const t = otherType.trim(); if (t) { set('type', t); setOtherType(''); setTypeOpen(false); } }} />
                  <TouchableOpacity style={[st.ddChip, { paddingHorizontal: 12 }]} activeOpacity={0.75}
                    onPress={() => { const t = otherType.trim(); if (t) { set('type', t); setOtherType(''); setTypeOpen(false); } }}>
                    <Ionicons name="add" size={18} color={Colors.primary} />
                  </TouchableOpacity>
                </View>
              </View>
            )}
            {roleOpen && (
              <View style={[st.ddFlyout, { right: 0, width: '60%', gap: 6 }]}>
                {CREW_ROLES.map((r) => ddRow(r.key, r.long, form.role === r.key, () => { set('role', r.key); setRoleOpen(false); }))}
              </View>
            )}
          </View>

          {/* Your seat: helikoptern ovanifrån, tryck där du satt */}
          <View>
            <Text style={st.cardFieldLabel}>Your seat</Text>
            <SeatMap value={form.seat} onChange={(k) => set('seat', k)} />
          </View>

          {/* Crew (Full): pilotens PersonPicker, samma som Cabin crew */}
          {full && (
            <View style={personOpen ? { zIndex: 30 } : null}>
              <Text style={st.cardFieldLabel}>Crew</Text>
              <View style={{ gap: 6 }}>
                {form.crew.map((m, i) => (
                  <PersonPicker key={i} name={m.name} roleKey={m.seat} roleOptions={SEAT_OPTS} saved={savedPeople} placeholder="Crew member"
                    onPick={(n, r) => setMember(i, { name: n, ...(r ? { seat: r } : {}) })}
                    onChangeRole={(k) => setMember(i, { seat: k })}
                    onAddNew={() => setAddPerson({ visible: true, idx: i })}
                    onAddMore={i === 0 ? () => setForm((p) => ({ ...p, crew: [...p.crew, { name: '', seat: 'CP' }] })) : undefined}
                    onRemove={i === 0 ? undefined : () => setForm((p) => ({ ...p, crew: p.crew.filter((_, j) => j !== i) }))}
                    onToggle={setPersonOpen} />
                ))}
              </View>
            </View>
          )}
        </View>

        {/* ── Mission: ett moment per rad, På/Av med SlideToggle, räknare med MiniStepper ── */}
        <View style={[st.card, { gap: 10, marginBottom: 12 }]}>
          <Text style={st.cardFieldLabel}>Mission</Text>
          {MISSIONS.map((m, i) => {
            const on = form.on[m.key];
            const v = form[m.key];
            const setV = (n: number) => set(m.key, Math.max(0, Math.round(n)));
            return (
              <View key={m.key} style={{ gap: 8, paddingTop: i ? 10 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: Colors.border }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[st.missionTitle, on && { color: Colors.textPrimary }]}>{m.title}</Text>
                    <Text style={st.missionSub}>{m.sub}</Text>
                  </View>
                  <SlideToggle options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]} value={on ? 'on' : 'off'}
                    onChange={(x) => { Haptics.selectionAsync().catch(() => {}); setForm((p) => ({ ...p, on: { ...p.on, [m.key]: x === 'on' } })); }}
                    activeColor={on ? m.color : Colors.textMuted} />
                </View>
                {on && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <MiniStepper label={m.unit.toUpperCase()} value={v} onChange={setV} tint={m.color} />
                    </View>
                    {m.quick?.map((q) => (
                      <TouchableOpacity key={q} style={st.chip} onPress={() => setV(v + q)} activeOpacity={0.75}>
                        <Text style={[st.chipText, { color: m.color }]}>+{q}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            );
          })}
          {full && (
            <View style={{ marginTop: 4 }}>
              <Text style={st.cardFieldLabel}>Remarks</Text>
              <TextInput value={form.remarks} onChangeText={(v) => set('remarks', v)} placeholder="Optional" placeholderTextColor={Colors.textMuted}
                multiline style={st.remarks} />
            </View>
          )}
        </View>

        <TouchableOpacity style={[st.saveBtn, (!form.min || saving) && { opacity: 0.45 }]} onPress={save} disabled={saving} activeOpacity={0.85}>
          <Ionicons name="checkmark-circle" size={20} color={Colors.textInverse} />
          <Text style={st.saveBtnText}>{editId ? 'Save changes' : 'Save flight'}</Text>
        </TouchableOpacity>
      </ScrollView>

      <AddPilotModal visible={addPerson.visible} title="Crew member"
        onClose={() => setAddPerson((p) => ({ ...p, visible: false }))}
        onSave={(n) => { setMember(addPerson.idx, { name: n }); setAddPerson((p) => ({ ...p, visible: false })); }} />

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
  lastFlightText: { flex: 1, color: Colors.textSecondary, fontSize: 13 },
  lastFlightBold: { color: Colors.textPrimary, fontWeight: '700' },
  placeBlock: { backgroundColor: Colors.card, borderRadius: 16, padding: 14, paddingTop: 14, borderWidth: 1, borderColor: Colors.cardBorder },
  heroVal: { fontFamily: FONT_LED14, fontWeight: '800', fontSize: 20, color: '#FFFFFF' },
  heroLbl: { fontFamily: MONO, fontSize: 7.5, fontWeight: '800', letterSpacing: 1.4, color: Colors.textMuted, textTransform: 'uppercase', marginTop: 2 },
  totalBox: { alignItems: 'center', paddingHorizontal: 18, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: Colors.primary + '88', backgroundColor: Colors.gold + '0D' },
  totalVal: { fontFamily: FONT_LED7, fontSize: 28, fontWeight: '800', color: '#FFFFFF', textAlign: 'center', minWidth: 130, padding: 0 },
  totalLbl: { marginTop: 5, fontFamily: MONO, fontSize: 9, fontWeight: '800', letterSpacing: 1.4, color: '#FFFFFF', textTransform: 'uppercase' },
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
  ddInput: { flex: 1, alignItems: 'stretch', color: Colors.textPrimary, fontFamily: MONO, fontSize: 12, fontWeight: '800', letterSpacing: 0.5, paddingVertical: 8 },
  pickBoxTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: '100%' },
  roleGrid: { gap: 4 },
  roleRow: { flexDirection: 'row', gap: 4 },
  roleBtn: { flex: 1, minWidth: 0, alignItems: 'center', paddingVertical: 10, borderRadius: 10, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border },
  roleBtnActive: { backgroundColor: Colors.primary + '24', borderColor: Colors.primary },
  roleBtnText: { color: Colors.textSecondary, fontSize: 10.5, fontWeight: '700', fontFamily: MONO, letterSpacing: 0.3 },
  roleBtnTextActive: { color: Colors.primary },
  missionTitle: { color: Colors.textSecondary, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  missionSub: { color: Colors.textMuted, fontSize: 11, marginTop: 2 },
  remarks: { minHeight: 64, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated, paddingHorizontal: 12, paddingTop: 10, color: Colors.textPrimary, fontSize: 14, textAlignVertical: 'top' },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 15, marginTop: 12, gap: 8 },
  saveBtnText: { color: Colors.textInverse, fontSize: 17, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  dateSheet: { backgroundColor: Colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 30 },
});
