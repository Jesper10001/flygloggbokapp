// Import av crew-flygningar från CSV eller Excel (services/crewCsv.ts), i pilotimportens design (2026-11-27,
// användarbeslut): rubrik + streckat uppladdningskort, How it works och filformaten före filval; efter filval samma
// rapport som pilot- och drönarimporten (components/import/ImportReport: ReportHero, IN THIS FILE med TotalsGrid och
// ListRow) och Save längst ner. Ingen AI: kolumnerna känns igen på namn (engelska eller svenska). Inget sparas före Save.
// Flygningar som redan finns (samma datum, typ och tid på minuten) hoppas över, så samma fil kan importeras två gånger.
// Flygtidsuppföljning (Excel, 2026-11-27): alla flikar läses (services/crewCsv parseFtuWorkbook) och varje flik kontrolleras
// mot sin egen periodrad; timmar från före filen (Från <år>) redovisas men importeras inte.
import { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { homeRoute } from '../store/appModeStore';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { parseCrewCsv, pickCrewFile, type CrewCsvResult, type FtuResult } from '../services/crewCsv';
import { getCrewFlights, insertCrewFlights, type CrewFlightInput } from '../db/crew';
import { useCrewFlightStore } from '../store/crewFlightStore';
import { getCrewBackfill, setCrewBackfill, ZERO_CREW_BACKFILL, type CrewBackfill } from '../db/crewBackfill';
import { fmtHM } from '../utils/crewStats';
import { HowItWorks } from '../components/HowItWorks';
import { ReportHero, SectionLabel, TotalsGrid, ListRow, SaveFooter, FOOTER_SPACE, periodOf, type ReportTheme } from '../components/import/ImportReport';

// Rapportens färger (samma som pilotimporten).
const T: ReportTheme = {
  bg: Colors.background, card: Colors.card, elevated: Colors.elevated, border: Colors.cardBorder, separator: Colors.separator,
  text: Colors.textPrimary, text2: Colors.textSecondary, muted: Colors.textMuted,
  accent: Colors.primary, success: Colors.success, warning: Colors.warning, danger: Colors.danger, onAccent: Colors.textInverse,
};
const HOW_IT_WORKS = [
  { t: 'Pick your file', d: 'Export your crew hours to CSV or Excel, one flight per row, and choose the file above.' },
  { t: 'Columns are matched', d: 'Column names in English or Swedish are recognised on your device. Columns Blades does not know are kept in remarks.' },
  { t: 'Review before saving', d: 'You see the flights, hours and columns first. Flights already in your crew logbook are skipped. Nothing is saved until you tap Save.' },
];
const ACCEPTED_FORMATS = [
  { icon: 'document-text-outline', t: '.csv', d: 'comma, semicolon, tab or pipe separated' },
  { icon: 'grid-outline', t: '.xlsx / .xls', d: 'Excel workbooks, also Flygtidsuppföljning with all its tabs' },
];

const FIELD_LABEL: Record<string, string> = {
  date: 'Date', aircraft_type: 'Aircraft type', registration: 'Registration', total_time: 'Flight time', night: 'Night', nvg: 'NVG',
  training: 'Training', formation: 'Formation', formation_pos: 'Lead / wing', role: 'Role', seat: 'Seat', marksman_rounds: 'Marksman rounds',
  live_rounds: 'Door gunnery rounds', rappels: 'Rappels', fast_ropes: 'Fast ropes', ladders: 'Ladder', fries: 'FRIES', hoist_operator: 'Hoists (operator)', hoist_swimmer: 'Hoists (rescue swimmer)', casevac: 'CASEVAC patients', medevac: 'MEDEVAC patients', sling_loads: 'Sling load drops', bambi_drops: 'Bambi bucket drops',
  ld_day: 'Landings day', ld_night: 'Landings night', ld_snow_day: 'Snow landings day', ld_snow_night: 'Snow landings night', ld_pin_day: 'Pinnacle landings day', ld_pin_night: 'Pinnacle landings night', dep_place: 'From', arr_place: 'To', day_part: 'Time of day', crew_names: 'Crew', remarks: 'Remarks',
};
const key = (f: { date: string; aircraft_type: string; total_time: number }) => `${f.date}|${(f.aircraft_type || '').toUpperCase()}|${Math.round((f.total_time || 0) * 60)}`;

export default function CrewImportScreen() {
  const router = useRouter();
  // Från onboardingen (crew, 2026-11-27): ✕ och Open logbook går till crew-flikarna i stället för tillbaka till onboardingen.
  const fromOnboarding = useLocalSearchParams<{ from?: string }>().from === 'onboarding';
  const close = () => (fromOnboarding ? router.replace(homeRoute('crew') as any) : router.back());
  const reload = useCrewFlightStore((s) => s.load);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const [res, setRes] = useState<(CrewCsvResult & { fresh: CrewFlightInput[]; dups: number }) | null>(null);
  const [ftu, setFtu] = useState<FtuResult | null>(null);
  // Äldre timmar (2026-11-27): användaren väljer om filens "Från <år>"-rad ska bli tidigare erfarenhet (backfill).
  const [addBf, setAddBf] = useState(false);
  const [bfExisting, setBfExisting] = useState(0); // timmar som redan ligger som backfill (ersätts om man lägger till)
  const [bfAdded, setBfAdded] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);

  const pick = async () => {
    setError(null); setDone(null);
    try {
      const f = await pickCrewFile();
      if (!f) return;
      setBusy(true);
      const parsed: CrewCsvResult = f.ftu ? { rows: f.ftu.rows, skipped: 0, columns: [] } : parseCrewCsv(f.text);
      setFtu(f.ftu ?? null);
      setAddBf(false); setBfAdded(0);
      setBfExisting((await getCrewBackfill().catch(() => null))?.values.total ?? 0);
      const existing = new Set((await getCrewFlights()).map(key));
      const fresh = parsed.rows.filter((r) => !existing.has(key(r)));
      setFile(f.name);
      setRes({ ...parsed, fresh, dups: parsed.rows.length - fresh.length });
      if (!parsed.rows.length) setError('No flights found. The file needs at least a date column and a flight time column.');
    } catch (e: any) {
      setError(e?.message ?? 'The file could not be read.');
    } finally { setBusy(false); }
  };

  const doImport = async () => {
    if (!res?.fresh.length) return;
    setBusy(true);
    try {
      const n = await insertCrewFlights(res.fresh);
      // Efter passen, så att backfill-raden hamnar dagen före det första.
      if (addBf && ftu?.broughtForwardValues) {
        await setCrewBackfill({ ...ZERO_CREW_BACKFILL, ...(ftu.broughtForwardValues as Partial<CrewBackfill>) }, ftu.broughtForwardType);
        setBfAdded(ftu.broughtForwardValues.total || 0);
      }
      await reload();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setDone(n);
    } catch (e: any) {
      setError(e?.message ?? 'Import failed.');
    } finally { setBusy(false); }
  };

  const insets = useSafeAreaInsets();
  const rows = res?.fresh ?? [];
  const sum = (k: keyof CrewFlightInput) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const types = [...new Set(rows.map((r) => (r.aircraft_type || '').toUpperCase()).filter(Boolean))].sort();
  const cats: { label: string; value: string; show: boolean }[] = [
    { label: 'Flight time', value: fmtHM(sum('total_time')), show: true },
    { label: 'Night', value: fmtHM(sum('night')), show: sum('night') > 0 },
    { label: 'NVG', value: fmtHM(sum('nvg')), show: sum('nvg') > 0 },
    { label: 'Formation', value: String(sum('formation')), show: sum('formation') > 0 },
    { label: 'Rounds fired', value: String(sum('marksman_rounds') + sum('live_rounds')), show: sum('marksman_rounds') + sum('live_rounds') > 0 },
    { label: 'Descents', value: String(sum('rappels') + sum('fast_ropes')), show: sum('rappels') + sum('fast_ropes') > 0 },
    { label: 'Pickups', value: String(sum('ladders') + sum('fries')), show: sum('ladders') + sum('fries') > 0 },
    { label: 'Hoists', value: String(sum('hoist_operator') + sum('hoist_swimmer')), show: sum('hoist_operator') + sum('hoist_swimmer') > 0 },
    { label: 'Patients', value: String(sum('casevac') + sum('medevac')), show: sum('casevac') + sum('medevac') > 0 },
    { label: 'Cargo drops', value: String(sum('sling_loads') + sum('bambi_drops')), show: sum('sling_loads') + sum('bambi_drops') > 0 },
    { label: 'Landings', value: String(sum('ld_day') + sum('ld_night')), show: sum('ld_day') + sum('ld_night') > 0 },
    { label: 'Instrument', value: fmtHM(sum('imc')), show: sum('imc') > 0 },
    { label: 'Transport', value: fmtHM(sum('t_pax') + sum('t_troop') + sum('t_patrol') + sum('t_police')), show: sum('t_pax') + sum('t_troop') + sum('t_patrol') + sum('t_police') > 0 },
  ];
  // Callsigns i filen (läggs till i besättningslistan att välja från när passen sparas).
  const callsigns = new Set(rows.flatMap((r) => { try { return (JSON.parse(r.crew || '[]') as { name: string }[]).map((m) => m.name); } catch { return []; } })).size;
  const showReport = !!res && res.rows.length > 0 && done == null;

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {/* Toppen: bara ✕ (modalen har ingen egen rubrikrad) */}
      <View style={{ height: 52, justifyContent: 'center', paddingHorizontal: 12 }}>
        <TouchableOpacity onPress={close} hitSlop={12} style={{ width: 40, height: 40, justifyContent: 'center' }} accessibilityLabel="Close">
          <Ionicons name="close" size={24} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={[st.content, showReport && { paddingBottom: FOOTER_SPACE + insets.bottom + 16 }]}>
        {done != null ? (
          <View style={[st.infoCard, { alignItems: 'center', gap: 10, paddingVertical: 26 }]}>
            <Ionicons name="checkmark-circle" size={44} color={Colors.success} />
            <Text style={{ fontSize: 22, fontWeight: '800', color: Colors.textPrimary }}>{done} {done === 1 ? 'flight' : 'flights'} imported</Text>
            <Text style={{ color: Colors.textSecondary, fontSize: 13, textAlign: 'center', lineHeight: 18 }}>They are in your crew logbook now. You can remove them again under Settings → Remove imported flights.</Text>
            {bfAdded > 0 ? <Text style={{ color: Colors.textSecondary, fontSize: 13, textAlign: 'center', lineHeight: 18 }}>{fmtHM(bfAdded)} h from before the file were added as previous experience.</Text> : null}
            <TouchableOpacity style={st.primary} onPress={() => { if (fromOnboarding) { router.replace('/(tabs)/crew-log' as any); return; } router.back(); setTimeout(() => router.push('/(tabs)/crew-log' as any), 250); }}>
              <Text style={st.primaryText}>Open logbook</Text>
            </TouchableOpacity>
            {/* Äldre timmar som inte finns i filen: klumpsumma per fält (backfill, som i pilotläget). */}
            <TouchableOpacity style={st.chooseOtherBtn} onPress={() => router.push('/crew-backfill' as any)} activeOpacity={0.7} hitSlop={8}>
              <Ionicons name="calculator-outline" size={15} color={Colors.primary} />
              <Text style={[st.chooseOtherText, { color: Colors.primary }]}>{bfAdded > 0 ? 'Check previous experience' : 'Hours from before this file? Backfill them'}</Text>
            </TouchableOpacity>
          </View>
        ) : !showReport ? (
          <>
            <View style={{ gap: 4, marginBottom: 2 }}>
              <Text style={st.title}>Import crew logbook</Text>
              <Text style={st.subtitle}>Bring the crew hours you already have. Your totals are right from the first day.</Text>
            </View>
            {/* Uppladdningskortet: hela kortet är tryckytan (= pilotimporten) */}
            <TouchableOpacity style={[st.uploadCard, busy && { opacity: 0.85 }]} onPress={pick} disabled={busy} activeOpacity={0.9}>
              <View style={st.uploadIconWrap}>
                {busy ? <ActivityIndicator color={Colors.primary} size="large" /> : <Ionicons name="cloud-upload-outline" size={32} color={Colors.primary} />}
              </View>
              <Text style={st.uploadTitle}>{busy ? 'Reading file…' : 'Choose file'}</Text>
              {!busy && <Text style={st.uploadSub}>CSV or Excel, one flight per row</Text>}
            </TouchableOpacity>

            {error ? (
              <View style={[st.infoCard, { borderColor: Colors.warning + '66', backgroundColor: Colors.warning + '12' }]}>
                <Text style={{ color: Colors.warning, fontSize: 13, lineHeight: 18 }}>{error}</Text>
              </View>
            ) : null}

            <HowItWorks steps={HOW_IT_WORKS} />
            <View style={st.infoCard}>
              <Text style={st.infoTitle}>Accepted file formats</Text>
              {ACCEPTED_FORMATS.map((f) => (
                <View key={f.t} style={st.bulletRow}>
                  <Ionicons name={f.icon as any} size={15} color={Colors.primary} />
                  <Text style={st.bulletTerm}>{f.t}</Text>
                  <Text style={[st.bulletDesc, { flex: 1 }]}>{f.d}</Text>
                </View>
              ))}
            </View>
            <View style={st.infoCard}>
              <Text style={st.infoTitle}>Columns Blades reads</Text>
              <Text style={st.bulletDesc}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>Needed:</Text> Date and Flight time (1:25 or 1.4).</Text>
              <Text style={st.bulletDesc}>Also: Aircraft, Registration, From, To, Night, NVG, Instrument, Pass, Transport times, Formation, Lead/Wing, Role, Seat, Marksman, Door gunnery, Rappel, Fast rope, Ladder, FRIES, Hoist operator, Rescue swimmer, CASEVAC, MEDEVAC, Sling load, Bambi bucket, Landings day/night, Snow, Pinnacle, Time of day, Crew, Remarks.</Text>
            </View>
          </>
        ) : (
          <>
            {/* Rapporten (= pilotimporten): sammanfattningen, vad filen innehåller, byt fil */}
            <ReportHero T={T} flights={rows.length} time={`${fmtHM(sum('total_time'))} h`} period={periodOf(rows.map((r) => r.date))}
              fileName={file ?? ''} format="" coins={0} totalRows={res!.rows.length + res!.skipped} mappedRows={res!.rows.length} toCheck={0} />

            {res!.dups > 0 || res!.skipped > 0 ? (
              <View style={st.infoCard}>
                {res!.dups > 0 ? <Text style={st.bulletDesc}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{res!.dups}</Text> {res!.dups === 1 ? 'flight is' : 'flights are'} already in your crew logbook and will be skipped.</Text> : null}
                {res!.skipped > 0 ? <Text style={st.bulletDesc}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{res!.skipped}</Text> {res!.skipped === 1 ? 'row has' : 'rows have'} no date or no flight time and {res!.skipped === 1 ? 'is' : 'are'} skipped.</Text> : null}
              </View>
            ) : null}

            {ftu ? (
              // Flygtidsuppföljning: kontrollen per flik och det som inte blir pass.
              <View style={st.infoCard}>
                <Text style={st.infoTitle}>Flygtidsuppföljning · {ftu.sheets.length} {ftu.sheets.length === 1 ? 'tab' : 'tabs'}</Text>
                {ftu.sheets.map((s) => {
                  const ok = Math.abs(s.hours - s.fileHours) < 0.05;
                  return (
                    <View key={s.name} style={st.bulletRow}>
                      <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle'} size={15} color={ok ? Colors.success : Colors.warning} />
                      <Text style={[st.bulletDesc, { flex: 1 }]}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{s.name}</Text> · {s.flights} flights, {fmtHM(s.hours)} h{ok ? ' · matches the tab\u2019s own total' : ` · the tab says ${fmtHM(s.fileHours)} h`}</Text>
                    </View>
                  );
                })}
                {ftu.broughtForward > 0 && !ftu.broughtForwardValues ? <Text style={st.bulletDesc}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{fmtHM(ftu.broughtForward)} h</Text> from before the first flight are in the file's totals but not as flights.</Text> : null}
                {ftu.sameDay > 0 ? <Text style={st.bulletDesc}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{ftu.sameDay}</Text> flights have no date of their own and take the date from the row above.</Text> : null}
                {ftu.capped > 0 ? <Text style={st.bulletDesc}><Text style={{ color: Colors.warning, fontWeight: '700' }}>{ftu.capped}</Text> {ftu.capped === 1 ? 'time was' : 'times were'} longer than the flight and {ftu.capped === 1 ? 'is' : 'are'} cut to the flight time.</Text> : null}
                {callsigns > 0 ? <Text style={st.bulletDesc}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{callsigns}</Text> callsigns from BFH, STM and TIF/US become crew you can pick in Log flight.</Text> : null}
                {ftu.uavRows > 0 ? <Text style={st.bulletDesc}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{ftu.uavRows}</Text> drone flights on the UAV tab belong in the drone logbook and are not imported here.</Text> : null}
              </View>
            ) : null}

            {ftu?.broughtForwardValues ? (
              // Frågan (användarbeslut 2026-11-27): de äldre timmarna utan pass som en klumpsumma (backfill)?
              <View style={[st.infoCard, { borderColor: Colors.primary + '55' }]}>
                <Text style={st.infoTitle}>Hours from before the first flight</Text>
                <Text style={st.bulletDesc}>
                  The file carries <Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>{fmtHM(ftu.broughtForward)} h</Text> forward from before its first flight{ftu.broughtForwardType ? ` (${ftu.broughtForwardType})` : ''}, with NVG, transport, rounds and more, but no flights. Add them as previous experience? They count in your totals, not in this year.
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {([[true, 'Add as previous experience'], [false, "Don't add"]] as const).map(([v, label]) => (
                    <TouchableOpacity key={label} onPress={() => { Haptics.selectionAsync().catch(() => {}); setAddBf(v); }} activeOpacity={0.8}
                      accessibilityRole="radio" accessibilityState={{ selected: addBf === v }}
                      style={{ flex: 1, minHeight: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1,
                        borderColor: addBf === v ? Colors.primary : Colors.border, backgroundColor: addBf === v ? Colors.primary + '1F' : Colors.elevated }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', textAlign: 'center', color: addBf === v ? Colors.textPrimary : Colors.textSecondary }}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {addBf && bfExisting > 0 ? <Text style={[st.bulletDesc, { color: Colors.warning }]}>This replaces the {fmtHM(bfExisting)} h of previous experience you already have.</Text> : null}
              </View>
            ) : !ftu ? (
              <View style={st.infoCard}>
                <Text style={st.bulletDesc}><Text style={{ color: Colors.textPrimary, fontWeight: '700' }}>Hours from before this file?</Text> After saving you can add them as a lump sum under Backfill missing hours.</Text>
              </View>
            ) : null}

            <SectionLabel T={T}>IN THIS FILE</SectionLabel>
            <View style={{ backgroundColor: T.card, borderRadius: 14, borderWidth: 1, borderColor: T.border, overflow: 'hidden' }}>
              <TotalsGrid T={T} items={cats.filter((c) => c.show).map(({ label, value }) => ({ label, value }))} />
              <ListRow T={T} icon="airplane-outline" label="Aircraft types" count={types.length}>
                {() => types.map((a) => (
                  <View key={a} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Ionicons name="airplane" size={13} color={Colors.textMuted} />
                    <Text style={{ flex: 1, color: Colors.textPrimary, fontSize: 13, fontWeight: '700', fontFamily: 'Menlo' }}>{a}</Text>
                  </View>
                ))}
              </ListRow>
              {res!.columns.length ? <ListRow T={T} icon="list-outline" label="Columns" count={res!.columns.length}>
                {() => res!.columns.map((c) => (
                  <View key={c.header} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ flex: 1, color: Colors.textPrimary, fontSize: 12.5, fontFamily: 'Menlo' }} numberOfLines={1}>{c.header}</Text>
                    <Ionicons name="arrow-forward" size={12} color={Colors.textMuted} />
                    <Text style={{ flex: 1, textAlign: 'right', fontSize: 12.5, fontWeight: '600', color: c.field === 'remarks' && !FIELD_LABEL[c.header] ? Colors.textMuted : Colors.primary }} numberOfLines={1}>{FIELD_LABEL[c.field] ?? c.field}</Text>
                  </View>
                ))}
              </ListRow> : null}
            </View>

            <View style={{ gap: 2, marginTop: 2 }}>
              <Text style={st.hint}>Nothing is saved until you tap Save.</Text>
              <TouchableOpacity style={st.chooseOtherBtn} onPress={pick} disabled={busy} activeOpacity={0.7} hitSlop={10}>
                <Ionicons name="swap-horizontal-outline" size={15} color={Colors.textSecondary} />
                <Text style={st.chooseOtherText}>Choose a different file</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
      {showReport ? (
        <SaveFooter T={T} label={rows.length ? `Save ${rows.length.toLocaleString('en-US')} ${rows.length === 1 ? 'flight' : 'flights'}` : 'Nothing new to save'}
          saving={busy} disabled={!rows.length} onPress={doImport} bottom={insets.bottom} />
      ) : null}
    </View>
  );
}

// Samma mått som pilotimportens introsida (app/import/index.tsx).
const st = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  title: { color: Colors.textPrimary, fontSize: 24, fontWeight: '800' },
  subtitle: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20 },
  uploadCard: { alignItems: 'center', gap: 8, paddingVertical: 26, paddingHorizontal: 18, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Colors.primary + '80', backgroundColor: Colors.primary + '0D' },
  uploadIconWrap: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary + '1A', borderWidth: 1, borderColor: Colors.primary + '33' },
  uploadTitle: { color: Colors.textPrimary, fontSize: 17, fontWeight: '800', marginTop: 2 },
  uploadSub: { color: Colors.textSecondary, fontSize: 12.5, textAlign: 'center', lineHeight: 17 },
  infoCard: { backgroundColor: Colors.card, borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, padding: 14, gap: 12 },
  infoTitle: { color: Colors.textMuted, fontSize: 10.5, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bulletTerm: { color: Colors.textPrimary, fontSize: 13, fontWeight: '700', fontFamily: 'Menlo' },
  bulletDesc: { color: Colors.textSecondary, fontSize: 12.5, lineHeight: 17 },
  hint: { color: Colors.textMuted, fontSize: 11, textAlign: 'center' },
  chooseOtherBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 6 },
  chooseOtherText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
  primary: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 15, alignSelf: 'stretch' },
  primaryText: { color: Colors.textInverse, fontSize: 16, fontWeight: '700' },
});
