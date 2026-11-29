// "Backfill missing hours" för crew-loggboken — överst i Imported data (app/crew-imported.tsx), som pilotens
// components/import/BackfillMissingHours: ett kort som fälls ut (2026-11-29, användarbeslut: samma upplägg som pilot).
// Tre kolumner Logged · Current · Added. Current är redigerbar: skriv vad din riktiga crew-loggbok visar; Added är
// skillnaden mot de loggade passen. Vid redigering visas ✓ (spara) och ✗ (ångra) per fält. Sparas som raden
// "Blades previous experience" dagen före första passet (db/crewBackfill), valfritt knuten till en farkosttyp.
import { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/colors';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { getCrewBackfill, setCrewBackfill, sumCrewFields, ZERO_CREW_BACKFILL, type CrewBackfill, type CrewBackfillKey } from '../../db/crewBackfill';
import { parseHours } from '../../services/crewCsv';
import { fmtHM } from '../../utils/crewStats';
import { ct, useCrewSv } from '../../utils/crewLang';
import { crewSpec, crewTypeKey } from '../../constants/crewAircraft';

type Field = { key: CrewBackfillKey; label: string; kind: 'time' | 'int' };
const MONO = 'JetBrainsMono';

export function CrewBackfillMissingHours({ defaultOpen = false, onSaved }: { defaultOpen?: boolean; onSaved?: () => void }) {
  const sv = useCrewSv();
  const flights = useCrewFlightStore((s) => s.flights);
  const fleet = useCrewFlightStore((s) => s.aircraft);
  const reload = useCrewFlightStore((s) => s.load);
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => { if (defaultOpen) setOpen(true); }, [defaultOpen]);
  const [bf, setBf] = useState<CrewBackfill | null>(null);
  const [type, setType] = useState('');
  const [vals, setVals] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());

  const groups: { title: string; fields: Field[] }[] = useMemo(() => [
    { title: 'Total', fields: [{ key: 'total', label: sv ? 'Total flygtid' : 'Total flight time', kind: 'time' }] },
    { title: sv ? 'Villkor' : 'Conditions', fields: [
      { key: 'night', label: ct('Night'), kind: 'time' }, { key: 'nvg', label: 'NVG', kind: 'time' }, { key: 'imc', label: 'Instrument', kind: 'time' }] },
    { title: ct('Transport'), fields: [
      { key: 't_pax', label: ct('Pax'), kind: 'time' }, { key: 't_troop', label: ct('Troops'), kind: 'time' },
      { key: 't_patrol', label: ct('Patrol'), kind: 'time' }, { key: 't_police', label: ct('Police'), kind: 'time' }] },
    { title: sv ? 'Uppdragstid' : 'Mission time', fields: [
      { key: 't_door', label: ct('Door gunnery'), kind: 'time' }, { key: 't_mks', label: ct('Marksman'), kind: 'time' }, { key: 't_rope', label: ct('Rope'), kind: 'time' },
      { key: 't_medical', label: ct('Medical'), kind: 'time' }, { key: 't_sling', label: ct('Sling load'), kind: 'time' }, { key: 't_bambi', label: ct('Bambi bucket'), kind: 'time' }] },
    { title: ct('Rounds fired'), fields: [
      { key: 'door_live', label: `${ct('Door gunnery')} · ${ct('Live').toLowerCase()}`, kind: 'int' }, { key: 'door_blank', label: `${ct('Door gunnery')} · ${ct('Blank').toLowerCase()}`, kind: 'int' },
      { key: 'mks_live', label: `${ct('Marksman')} · ${ct('Live').toLowerCase()}`, kind: 'int' }, { key: 'mks_blank', label: `${ct('Marksman')} · ${ct('Blank').toLowerCase()}`, kind: 'int' }] },
    { title: ct('Rope'), fields: [
      { key: 'rappels', label: ct('Rappel'), kind: 'int' }, { key: 'fast_ropes', label: ct('Fast rope'), kind: 'int' },
      { key: 'ladders', label: ct('Ladder'), kind: 'int' }, { key: 'fries', label: 'FRIES', kind: 'int' }] },
    { title: ct('Winch'), fields: [{ key: 'hoist_operator', label: ct('Operator'), kind: 'int' }, { key: 'hoist_swimmer', label: ct('Rescue swimmer'), kind: 'int' }] },
    { title: ct('Dust off'), fields: [{ key: 'casevac', label: 'CASEVAC', kind: 'int' }, { key: 'medevac', label: 'MEDEVAC', kind: 'int' }] },
    { title: ct('Cargo'), fields: [{ key: 'sling_loads', label: ct('Sling load'), kind: 'int' }, { key: 'bambi_drops', label: ct('Bambi bucket'), kind: 'int' }] },
    { title: ct('Landings'), fields: [
      { key: 'ld_day', label: sv ? 'Dag' : 'Day', kind: 'int' }, { key: 'ld_night', label: ct('Night'), kind: 'int' },
      { key: 'ld_snow_day', label: ct('Snow day'), kind: 'int' }, { key: 'ld_snow_night', label: ct('Snow night'), kind: 'int' },
      { key: 'ld_pin_day', label: ct('Pinnacle day'), kind: 'int' }, { key: 'ld_pin_night', label: ct('Pinnacle night'), kind: 'int' }] },
  ], [sv]);
  const FIELDS = useMemo(() => groups.flatMap((g) => g.fields), [groups]);

  // Loggat = alla riktiga pass (utan backfill-raderna).
  const logged = useMemo(() => sumCrewFields(flights.filter((f) => f.source !== 'backfill')), [flights]);
  const fmt = (v: number, kind: 'time' | 'int') => (kind === 'int' ? String(Math.round(v)) : fmtHM(v));
  const ref = (v: number, kind: 'time' | 'int') => (!v ? '—' : fmt(v, kind));
  const current = (k: CrewBackfillKey) => (logged[k] || 0) + (bf?.[k] || 0);
  const seed = (k: CrewBackfillKey, kind: 'time' | 'int') => { const c = current(k); return c ? fmt(c, kind) : ''; };

  useEffect(() => { getCrewBackfill().then(({ values, aircraftType }) => { setBf(values); setType(aircraftType); }).catch(() => setBf({ ...ZERO_CREW_BACKFILL })); }, []);
  useEffect(() => {
    if (!bf) return;
    setVals((prev) => { const o = { ...prev }; for (const f of FIELDS) if (!dirty.has(f.key)) o[f.key] = seed(f.key, f.kind); return o; });
  }, [bf, logged, FIELDS, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const parse = (f: Field) => {
    const raw = (vals[f.key] || '').trim();
    if (!raw) return 0;
    if (f.kind === 'int') { const x = parseInt(raw.replace(/\s/g, ''), 10); return isNaN(x) ? NaN : x; }
    return /^[\d.,:]+(\s*min)?$/i.test(raw) ? parseHours(raw) : NaN;
  };
  const setDirtyKey = (k: string, on: boolean) => setDirty((p) => { const n = new Set(p); on ? n.add(k) : n.delete(k); return n; });

  const save = async (next: CrewBackfill, t: string) => {
    await setCrewBackfill(next, t);
    setBf(next);
    await reload();
    onSaved?.();
  };
  const approve = async (f: Field) => {
    if (!bf) return;
    const target = parse(f);
    if (isNaN(target)) { Alert.alert('Invalid value', f.kind === 'time' ? `${f.label}: enter the time as h:mm.` : `${f.label}: enter a whole number.`); return; }
    const added = target - (logged[f.key] || 0);
    if (added < -0.001) { Alert.alert('Lower than logged', `${f.label} cannot be lower than your logged flights (${fmt(logged[f.key], f.kind)}).`); return; }
    try {
      await save({ ...bf, [f.key]: Math.round(Math.max(0, added) * 100) / 100 }, type);
      setDirtyKey(f.key, false); // fältet fylls om med det nya värdet (effekten ovan, bf har ändrats)
    } catch (e: any) { Alert.alert('Could not save', e?.message ?? 'Try again.'); }
  };
  const reject = (f: Field) => { setVals((p) => ({ ...p, [f.key]: seed(f.key, f.kind) })); setDirtyKey(f.key, false); };

  // Farkosttypen timmarna hör till (Fleet visar dem då på typen). Typer ur crew-flottan och loggade pass.
  const typeOpts = useMemo(() => {
    const seen = new Set<string>(); const out: string[] = [];
    const push = (t: string) => { const k = crewTypeKey(t); if (k && !seen.has(k)) { seen.add(k); out.push(crewSpec(t, fleet)?.type ?? t.toUpperCase()); } };
    fleet.forEach((a) => push(a.type)); flights.forEach((f) => push(f.aircraft_type));
    return out;
  }, [fleet, flights]);
  const pickType = async (t: string) => {
    const nt = crewTypeKey(type) === crewTypeKey(t) ? '' : t;
    setType(nt);
    if (bf && Object.values(bf).some((x) => x > 0)) await save(bf, nt).catch(() => {});
  };

  const W_LOG = 58, W_CUR = 78, W_ADD = 66;
  const anyAdded = !!bf && Object.values(bf).some((x) => x > 0);

  return (
    <View style={{ backgroundColor: Colors.card, borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, overflow: 'hidden' }}>
      {/* Rubrikraden (= pilotens): ikon, titel, undertitel, pil. Tryck fäller ut. */}
      <TouchableOpacity onPress={() => setOpen((o) => !o)} activeOpacity={0.7} accessibilityRole="button" accessibilityState={{ expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: Colors.primary + '18', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="calculator-outline" size={18} color={Colors.primary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: Colors.textPrimary, fontSize: 14, fontWeight: '700' }}>Backfill missing hours</Text>
          <Text style={{ color: Colors.textMuted, fontSize: 11.5, marginTop: 2 }}>{anyAdded ? 'Previous experience added · tap to change' : 'Add hours, rounds or landings from before Blades'}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.textMuted} />
      </TouchableOpacity>

      {open && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, borderTopWidth: 1, borderTopColor: Colors.separator, gap: 4 }}>
          <Text style={{ color: Colors.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 10 }}>
            Set each field to what your real crew logbook shows. What is missing is added as one "Blades previous experience" entry before your first flight. It counts in your totals, not in this year or recent months.
          </Text>

          {typeOpts.length ? (
            <View style={{ marginTop: 12, gap: 8 }}>
              <Text style={{ color: Colors.textMuted, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 }}>{sv ? 'TIMMARNA FLÖGS I' : 'HOURS FLOWN IN'}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {typeOpts.map((t) => {
                  const on = crewTypeKey(type) === crewTypeKey(t);
                  return (
                    <TouchableOpacity key={t} onPress={() => pickType(t)} activeOpacity={0.8} accessibilityRole="radio" accessibilityState={{ selected: on }}
                      style={{ paddingHorizontal: 12, height: 34, borderRadius: 9, justifyContent: 'center', borderWidth: 1, borderColor: on ? Colors.primary : Colors.border, backgroundColor: on ? Colors.primary + '1F' : Colors.elevated }}>
                      <Text style={{ fontFamily: MONO, fontSize: 13, fontWeight: '700', color: on ? Colors.textPrimary : Colors.textSecondary }}>{t}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={{ color: Colors.textMuted, fontSize: 11.5 }}>{sv ? 'Valfritt. Utan typ räknas timmarna bara i totalerna.' : 'Optional. Without a type the hours only count in your totals.'}</Text>
            </View>
          ) : null}

          {/* Kolumnrubriker (= pilotens) */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, marginBottom: 2 }}>
            <View style={{ flex: 1 }} />
            {(['LOGGED', 'CURRENT', 'ADDED'] as const).map((h, i) => (
              <Text key={h} style={{ width: [W_LOG, W_CUR, W_ADD][i], textAlign: 'right', color: Colors.textMuted, fontSize: 8, fontWeight: '700', letterSpacing: 0.6 }}>{h}</Text>
            ))}
          </View>
          {groups.map((g) => (
            <View key={g.title}>
              <Text style={{ color: Colors.textMuted, fontSize: 9, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 12, marginBottom: 2 }}>{g.title}</Text>
              {g.fields.map((f) => {
                const isDirty = dirty.has(f.key);
                const p = isDirty ? parse(f) : 0;
                const delta = isDirty && !isNaN(p) ? p - current(f.key) : 0;
                const added = bf?.[f.key] ?? 0;
                return (
                  <View key={f.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}>
                    <Text style={{ flex: 1, color: Colors.textSecondary, fontSize: 13 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{f.label}</Text>
                    <View style={{ width: W_LOG, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
                      {isDirty ? (
                        <>
                          <TouchableOpacity onPress={() => approve(f)} hitSlop={6} activeOpacity={0.7} accessibilityLabel={`Save ${f.label}`}>
                            <Ionicons name="checkmark-circle" size={22} color={Colors.success} />
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => reject(f)} hitSlop={6} activeOpacity={0.7} accessibilityLabel={`Undo ${f.label}`}>
                            <Ionicons name="close-circle" size={22} color={Colors.danger} />
                          </TouchableOpacity>
                        </>
                      ) : (
                        <Text style={{ color: Colors.textMuted, fontSize: 13, fontFamily: MONO }}>{ref(logged[f.key] || 0, f.kind)}</Text>
                      )}
                    </View>
                    <TextInput value={vals[f.key] ?? ''}
                      onChangeText={(v) => { setVals((q) => ({ ...q, [f.key]: v })); setDirtyKey(f.key, true); }}
                      keyboardType={f.kind === 'int' ? 'number-pad' : 'numbers-and-punctuation'} placeholder={f.kind === 'int' ? '0' : '0:00'} placeholderTextColor={Colors.textMuted}
                      accessibilityLabel={`${f.label}, current`}
                      style={{ width: W_CUR, backgroundColor: Colors.elevated, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7, color: Colors.textPrimary, fontSize: 14, fontWeight: '700', borderWidth: 1, borderColor: isDirty ? Colors.primary : Colors.border, textAlign: 'right', fontFamily: MONO }} />
                    <View style={{ width: W_ADD, alignItems: 'flex-end' }}>
                      {isDirty ? (
                        <Text style={{ color: delta >= 0 ? Colors.success : Colors.danger, fontSize: 13, fontWeight: '800', fontFamily: MONO }}>{delta >= 0 ? '+ ' : '− '}{fmt(Math.abs(delta), f.kind)}</Text>
                      ) : (
                        <Text style={{ color: added ? Colors.primary : Colors.textMuted, fontSize: 13, fontWeight: added ? '700' : '400', fontFamily: MONO }}>{ref(added, f.kind)}</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          ))}

          {anyAdded ? (
            <TouchableOpacity activeOpacity={0.8} onPress={() => Alert.alert('Remove previous experience?', 'The added hours are removed. Your logged flights stay.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Remove', style: 'destructive', onPress: () => { save({ ...ZERO_CREW_BACKFILL }, '').then(() => { setDirty(new Set()); }).catch(() => {}); } },
              ])}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: Colors.danger + '66' }}>
              <Ionicons name="trash-outline" size={15} color={Colors.danger} />
              <Text style={{ color: Colors.danger, fontSize: 14, fontWeight: '700' }}>Remove added hours</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </View>
  );
}
