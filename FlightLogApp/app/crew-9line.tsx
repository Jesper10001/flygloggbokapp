// 9-line MEDEVAC för crew-läget (2026-11-26, design i artifact "Crew 9-line"): ta emot en MEDEVAC-begäran rad för
// rad medan den läses upp. Knappen 9-LINE till vänster om Log flight på crew-dashboarden öppnar skärmen.
//   · De nio raderna i formatkortets ordning, snabbval där formatet har bokstäver, räknare för antal.
//   · Combat / Peacetime på rad 6: i fredstid blir rad 6 skador i fritext och rad 9 terrängen i fritext.
//   · Read back: svaren rad för rad i radioformat; varje rad kan skrivas om (EDITED, ↺ återställer).
//   · Save sparar bilden i Bilder, Share öppnar delningsrutan. Bilden = formatkortet med svaren i grönt
//     (NineLineCard nedan, fångas med react-native-view-shot).
// Inget sparas i appen: när skärmen stängs är 9-linen borta (bara den sparade/delade bilden finns kvar).
import { useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Platform, KeyboardAvoidingView, Alert, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import * as MediaLibrary from 'expo-media-library';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import * as FileSystem from 'expo-file-system/legacy';
import { Colors } from '../constants/colors';
import { formatCoord } from '../utils/coords';
import { shareFileAsync } from '../services/shareFile';

const MONO = 'JetBrainsMono';
type Opt = [string, string];
const PREC: Opt[] = [['A', 'Urgent'], ['B', 'Urgent Surgical'], ['C', 'Priority'], ['D', 'Routine'], ['E', 'Convenience']];
const EQUIP: Opt[] = [['A', 'None'], ['B', 'Hoist'], ['C', 'Extraction equipment'], ['D', 'Ventilator']];
const PTYPE: Opt[] = [['A', 'Litter'], ['B', 'Ambulatory']];
const SEC: Opt[] = [['N', 'No enemy troops in area'], ['P', 'Possible enemy troops in area (approach with caution)'], ['E', 'Enemy troops in area (approach with caution)'], ['X', 'Enemy troops in area (armed escort required)']];
const SEC_SHORT: Record<string, string> = { N: 'No enemy', P: 'Possible enemy', E: 'Enemy, caution', X: 'Armed escort' };
const MARK: Opt[] = [['A', 'Panels'], ['B', 'Pyrotechnic signal'], ['C', 'Smoke signal'], ['D', 'None'], ['E', 'Other']];
const MARK_SHORT: Record<string, string> = { A: 'Panels', B: 'Pyro', C: 'Smoke', D: 'None', E: 'Other' };
const NAT: Opt[] = [['A', 'Coalition military'], ['B', 'Coalition civilian'], ['C', 'Non-coalition military'], ['D', 'Non-coalition civilian'], ['E', 'EPW (Enemy Prisoner of War)']];
const NAT_SHORT: Record<string, string> = { A: 'Coal. mil', B: 'Coal. civ', C: 'Non-coal. mil', D: 'Non-coal. civ', E: 'EPW' };
const NBC: Opt[] = [['N', 'Nuclear'], ['B', 'Biological'], ['C', 'Chemical']];
const TITLES = ['Location of the pick-up site', 'Radio frequency, call sign, and suffix', 'Number of patients by precedence:', 'Special equipment required:',
  'Number of patients:', 'Security at pick-up site:', 'Method of marking pick-up site:', 'Patient nationality and status:', 'NBC Contamination:'];
const TITLES_PEACE: Record<number, string> = { 5: 'Number and types of wounds, injuries, and illnesses:', 8: 'Terrain description of pick-up site:' };
const SHORT = ['Location', 'Frequency / call sign', 'Patients by precedence', 'Special equipment', 'Patients by type', 'Security at pick-up', 'Marking', 'Nationality / status', 'NBC contamination'];
const SHORT_PEACE: Record<number, string> = { 5: 'Wounds, injuries, illnesses', 8: 'Terrain at pick-up' };

type S = {
  grid: string; freq: string; call: string; prec: Record<string, number>; equip: string[]; ptype: Record<string, number>;
  sec: string; wounds: string; mark: string; markColor: string; nat: Record<string, number>; nbc: string[]; terrain: string;
  peace: boolean; over: Record<number, string>;
};
const blank = (): S => ({ grid: '', freq: '', call: '', prec: {}, equip: ['A'], ptype: {}, sec: '', wounds: '', mark: '', markColor: '', nat: {}, nbc: [], terrain: '', peace: false, over: {} });
const counts = (o: Record<string, number>, arr: Opt[]) => arr.filter(([k]) => o[k]).map(([k]) => k + o[k]).join(' ');
function autoAnswers(s: S): string[] {
  return [
    s.grid.trim(),
    [s.freq.trim(), s.call.trim()].filter(Boolean).join(' · '),
    counts(s.prec, PREC),
    s.equip.join(' '),
    counts(s.ptype, PTYPE),
    s.peace ? s.wounds.trim() : s.sec,
    s.mark ? s.mark + (s.markColor.trim() ? ' ' + s.markColor.trim() : '') : '',
    counts(s.nat, NAT),
    s.peace ? s.terrain.trim() : s.nbc.join(' '),
  ];
}
const stamp = (d: Date) => `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' }).toUpperCase()} ${d.getFullYear()} · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} LOCAL`;

export default function NineLineScreen() {
  const router = useRouter();
  const [s, setS] = useState<S>(blank);
  const [received, setReceived] = useState(() => new Date());
  const [readBack, setReadBack] = useState(false);
  const [busy, setBusy] = useState<'' | 'save' | 'share' | 'gps'>('');
  const [toast, setToast] = useState('');
  const shot = useRef<ViewShotRef>(null);
  const auto = useMemo(() => autoAnswers(s), [s]);
  const answer = (i: number) => (s.over[i] != null ? s.over[i] : auto[i]);
  const title = (i: number) => (s.peace && SHORT_PEACE[i] ? SHORT_PEACE[i] : SHORT[i]);
  const up = (patch: Partial<S>) => setS((p) => ({ ...p, ...patch }));
  const tap = () => Haptics.selectionAsync().catch(() => {});

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(''), 1600); };
  const capture = async () => { const uri = await shot.current?.capture?.(); if (!uri) throw new Error('No image'); return uri; };
  const save = async () => {
    setBusy('save');
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) { Alert.alert('No access to Photos', 'Allow Blades to add photos in Settings to save the 9-line.'); return; }
      await MediaLibrary.saveToLibraryAsync(await capture());
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      flash('Saved to Photos');
    } catch (e: any) { Alert.alert('Could not save', e?.message ?? 'Try again.'); } finally { setBusy(''); }
  };
  const share = async () => {
    setBusy('share');
    try {
      // Filnamnet syns i delningsrutan: "9 liner 26 Nov 2026 21.53.png" (tiden då 9-linen togs emot).
      const d = received;
      const name = `9 liner ${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}.png`;
      const to = `${FileSystem.cacheDirectory}${name}`;
      await FileSystem.deleteAsync(to, { idempotent: true }).catch(() => {});
      await FileSystem.copyAsync({ from: await capture(), to });
      await shareFileAsync(to, { mimeType: 'image/png', dialogTitle: '9-line MEDEVAC', UTI: 'public.png' });
    }
    catch (e: any) { Alert.alert('Could not share', e?.message ?? 'Try again.'); } finally { setBusy(''); }
  };
  const myPosition = async () => {
    setBusy('gps');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) { Alert.alert('No location access', 'Allow location in Settings, or type the grid.'); return; }
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const g = formatCoord(p.coords.latitude, p.coords.longitude, 'mgrs');
      if (g) up({ grid: g }); else Alert.alert('No MGRS grid here', 'Type the grid instead.');
    } catch { Alert.alert('Could not get your position', 'Type the grid instead.'); } finally { setBusy(''); }
  };
  const clear = () => Alert.alert('Clear the 9-line?', 'Everything you entered is removed.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Clear', style: 'destructive', onPress: () => { setS(blank()); setReceived(new Date()); } },
  ]);

  const step = (group: 'prec' | 'ptype' | 'nat', k: string, label: string) => {
    const v = s[group][k] || 0;
    const set = (n: number) => { tap(); setS((p) => ({ ...p, [group]: { ...p[group], [k]: Math.max(0, n) } })); };
    return (
      <View key={k} style={st.st}>
        <Text style={st.stK} numberOfLines={1}><Text style={{ color: Colors.textPrimary }}>{k}</Text> {label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => set(v - 1)} style={st.stBtn} hitSlop={6} accessibilityLabel={`${label} minus`}><Ionicons name="remove" size={18} color={Colors.textSecondary} /></TouchableOpacity>
          <Text style={[st.stV, !v && { color: Colors.textMuted }]}>{v}</Text>
          <TouchableOpacity onPress={() => set(v + 1)} style={st.stBtn} hitSlop={6} accessibilityLabel={`${label} plus`}><Ionicons name="add" size={18} color={Colors.primary} /></TouchableOpacity>
        </View>
      </View>
    );
  };
  const chips = (opts: Opt[], on: (k: string) => boolean, press: (k: string) => void, short?: Record<string, string>) => (
    <View style={st.chips}>
      {opts.map(([k, l]) => {
        const sel = on(k);
        return (
          <TouchableOpacity key={k} onPress={() => { tap(); press(k); }} activeOpacity={0.8} style={[st.chip, sel && st.chipOn]}>
            <Text style={[st.chipK, sel && { color: Colors.textInverse }]}>{k}</Text>
            <Text style={[st.chipT, sel && { color: Colors.textInverse }]}>{short ? short[k] : l}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
  const toggleEquip = (k: string) => setS((p) => {
    if (k === 'A') return { ...p, equip: ['A'] };
    const cur = p.equip.filter((x) => x !== 'A');
    const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    return { ...p, equip: next.length ? next : ['A'] };
  });

  const inner = (i: number) => {
    switch (i) {
      case 0: return (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput value={s.grid} onChangeText={(v) => up({ grid: v.toUpperCase() })} placeholder="MGRS grid" placeholderTextColor={Colors.textMuted}
            autoCapitalize="characters" autoCorrect={false} style={[st.in, { flex: 1 }]} />
          <TouchableOpacity onPress={myPosition} style={st.gps} activeOpacity={0.8} disabled={busy === 'gps'}>
            {busy === 'gps' ? <ActivityIndicator size="small" color={Colors.primary} /> : <><Ionicons name="locate" size={15} color={Colors.primary} /><Text style={st.gpsT}>My position</Text></>}
          </TouchableOpacity>
        </View>
      );
      case 1: return (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput value={s.freq} onChangeText={(v) => up({ freq: v })} placeholder="Freq" placeholderTextColor={Colors.textMuted} keyboardType="numbers-and-punctuation" style={[st.in, { flex: 1 }]} />
          <TextInput value={s.call} onChangeText={(v) => up({ call: v.toUpperCase() })} placeholder="Call sign" placeholderTextColor={Colors.textMuted} autoCapitalize="characters" autoCorrect={false} style={[st.in, { flex: 1 }]} />
        </View>
      );
      case 2: return <View style={st.steps}>{PREC.map(([k, l]) => step('prec', k, l))}</View>;
      case 3: return chips(EQUIP, (k) => s.equip.includes(k), toggleEquip);
      case 4: return <View style={st.steps}>{PTYPE.map(([k, l]) => step('ptype', k, l))}</View>;
      case 5: return s.peace
        ? <TextInput value={s.wounds} onChangeText={(v) => up({ wounds: v })} placeholder="e.g. 2 gunshot wounds, 1 burn" placeholderTextColor={Colors.textMuted} style={[st.in, st.free]} multiline />
        : chips(SEC, (k) => s.sec === k, (k) => up({ sec: s.sec === k ? '' : k }), SEC_SHORT);
      case 6: return (
        <View style={{ gap: 8 }}>
          {chips(MARK, (k) => s.mark === k, (k) => up({ mark: s.mark === k ? '' : k }), MARK_SHORT)}
          {s.mark === 'B' || s.mark === 'C' ? <TextInput value={s.markColor} onChangeText={(v) => up({ markColor: v.toUpperCase() })} placeholder="Colour" placeholderTextColor={Colors.textMuted} autoCapitalize="characters" style={st.in} /> : null}
        </View>
      );
      case 7: return <View style={st.steps}>{NAT.map(([k]) => step('nat', k, NAT_SHORT[k]))}</View>;
      default: return s.peace
        ? <TextInput value={s.terrain} onChangeText={(v) => up({ terrain: v })} placeholder="e.g. Open field, power lines to the north" placeholderTextColor={Colors.textMuted} style={[st.in, st.free]} multiline />
        : chips(NBC, (k) => s.nbc.includes(k), (k) => setS((p) => ({ ...p, nbc: p.nbc.includes(k) ? p.nbc.filter((x) => x !== k) : [...p.nbc, k] })));
    }
  };

  const footer = (
    <View style={st.foot}>
      <TouchableOpacity style={[st.fBtn, readBack && { opacity: 0.45 }]} disabled={readBack} onPress={() => { tap(); setReadBack(true); }} activeOpacity={0.85}>
        <Ionicons name="list" size={17} color={Colors.textPrimary} /><Text style={st.fTxt}>Read back</Text>
      </TouchableOpacity>
      <TouchableOpacity style={st.fBtn} onPress={save} disabled={!!busy} activeOpacity={0.85}>
        {busy === 'save' ? <ActivityIndicator size="small" color={Colors.textPrimary} /> : <><Ionicons name="download-outline" size={17} color={Colors.textPrimary} /><Text style={st.fTxt}>Save</Text></>}
      </TouchableOpacity>
      <TouchableOpacity style={[st.fBtn, st.fPri]} onPress={share} disabled={!!busy} activeOpacity={0.85}>
        {busy === 'share' ? <ActivityIndicator size="small" color={Colors.textInverse} /> : <><Ionicons name="share-outline" size={17} color={Colors.textInverse} /><Text style={[st.fTxt, { color: Colors.textInverse }]}>Share</Text></>}
      </TouchableOpacity>
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: Colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={st.head}>
        {readBack ? (
          <TouchableOpacity onPress={() => setReadBack(false)} hitSlop={10} style={st.headSide}><Text style={st.headLink}>‹ Edit</Text></TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={() => router.back()} hitSlop={10} style={st.headSide} accessibilityLabel="Close"><Ionicons name="close" size={22} color={Colors.textSecondary} /></TouchableOpacity>
        )}
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={st.headT}>{readBack ? 'Read back' : '9-line MEDEVAC'}</Text>
          <Text style={st.headS}>{readBack ? 'TAP A LINE TO CORRECT IT' : `RECEIVED ${stamp(received)}`}</Text>
        </View>
        {readBack ? (
          <TouchableOpacity onPress={() => setReadBack(false)} hitSlop={10} style={[st.headSide, { alignItems: 'flex-end' }]}><Text style={[st.headLink, { color: Colors.primary }]}>Done</Text></TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={clear} hitSlop={10} style={[st.headSide, { alignItems: 'flex-end' }]}><Text style={st.headLink}>Clear</Text></TouchableOpacity>
        )}
      </View>

      {readBack ? (
        <ScrollView contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled">
          <View style={st.rb}>
            {Array.from({ length: 9 }, (_, i) => (
              <ReadBackRow key={i} n={i + 1} label={title(i)} value={answer(i)} edited={s.over[i] != null}
                onCommit={(t) => setS((p) => { const over = { ...p.over }; if (t === auto[i]) delete over[i]; else over[i] = t; return { ...p, over }; })}
                onReset={() => setS((p) => { const over = { ...p.over }; delete over[i]; return { ...p, over }; })} />
            ))}
          </View>
          <Text style={st.rbHint}>Read the lines back over the radio. Tap a line to fix what you heard.</Text>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 12, gap: 8, paddingBottom: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          {Array.from({ length: 9 }, (_, i) => {
            const v = answer(i);
            return (
              <View key={i} style={[st.ln, !!v && { borderColor: Colors.primary + '44' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={[st.num, !!v && st.numOn]}><Text style={[st.numT, !!v && { color: Colors.textInverse }]}>{i + 1}</Text></View>
                  <Text style={st.lnT} numberOfLines={1}>{title(i)}</Text>
                  {i === 5 ? (
                    <View style={st.seg}>
                      {(['Combat', 'Peacetime'] as const).map((m) => {
                        const on = (m === 'Peacetime') === s.peace;
                        return (
                          <TouchableOpacity key={m} onPress={() => { tap(); up({ peace: m === 'Peacetime' }); }} style={[st.segB, on && { backgroundColor: Colors.gold }]}>
                            <Text style={[st.segT, on && { color: Colors.textInverse }]}>{m}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : (
                    <Text style={st.lnV} numberOfLines={1}>{v}</Text>
                  )}
                </View>
                {inner(i)}
              </View>
            );
          })}
        </ScrollView>
      )}
      {footer}

      {toast ? (
        <View pointerEvents="none" style={st.toast}><Ionicons name="checkmark-circle" size={16} color="#0B5A22" /><Text style={st.toastT}>{toast}</Text></View>
      ) : null}

      {/* Bilden som sparas/delas: ritas utanför skärmen och fångas vid Save/Share. */}
      <View style={{ position: 'absolute', left: -10000, top: 0 }} pointerEvents="none">
        <ViewShot ref={shot} options={{ format: 'png', quality: 1, width: 1080 }}>
          <NineLineCard s={s} answer={answer} received={received} />
        </ViewShot>
      </View>
    </KeyboardAvoidingView>
  );
}

/** En rad i Read back: tryck och skriv om, Retur/klar sparar. */
function ReadBackRow({ n, label, value, edited, onCommit, onReset }: {
  n: number; label: string; value: string; edited: boolean; onCommit: (t: string) => void; onReset: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <View style={[st.rbRow, n > 1 && { borderTopWidth: 1, borderTopColor: Colors.separator }]}>
      <Text style={st.rbN}>{n}</Text>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={st.rbL}>{label.toUpperCase()}</Text>
          {edited ? <Text style={st.edited}>EDITED</Text> : null}
        </View>
        <TextInput value={draft ?? value} onFocus={() => setDraft(value)} onChangeText={setDraft}
          onBlur={() => { if (draft != null) onCommit(draft.trim()); setDraft(null); }}
          placeholder="—" placeholderTextColor={Colors.textMuted} multiline blurOnSubmit returnKeyType="done"
          style={st.rbV} accessibilityLabel={`Line ${n}, ${label}`} />
      </View>
      {edited ? (
        <TouchableOpacity onPress={onReset} hitSlop={10} accessibilityLabel="Undo edit"><Ionicons name="arrow-undo" size={16} color={Colors.textSecondary} /></TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Bilden: formatkortet (svart rubrikrad, Line 1–9, alternativen) med svaren markerade i grönt. 360 pt bred → 1080 px. */
function NineLineCard({ s, answer, received }: { s: S; answer: (i: number) => string; received: Date }) {
  const G_BG = '#C9F0C4', G_BD = '#2E9E4A', G_TX = '#0B5A22';
  const lists: (Opt[] | null)[] = [null, null, PREC, EQUIP, PTYPE, s.peace ? null : SEC, MARK, NAT, s.peace ? null : NBC];
  const chosen = (i: number, k: string): number => {
    if (i === 2) return s.prec[k] || 0;
    if (i === 3) return s.equip.includes(k) ? 1 : 0;
    if (i === 4) return s.ptype[k] || 0;
    if (i === 5) return s.sec === k ? 1 : 0;
    if (i === 6) return s.mark === k ? 1 : 0;
    if (i === 7) return s.nat[k] || 0;
    if (i === 8) return s.nbc.includes(k) ? 1 : 0;
    return 0;
  };
  const showCount = (i: number) => i === 2 || i === 4 || i === 7;
  return (
    <View style={{ width: 360, backgroundColor: '#FFFFFF', padding: 8 }}>
      <View style={{ backgroundColor: '#000', paddingHorizontal: 8, paddingVertical: 6 }}>
        <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700' }}>9 Line MEDEVAC Request Format</Text>
      </View>
      {Array.from({ length: 9 }, (_, i) => {
        const peaceTitle = s.peace && TITLES_PEACE[i];
        const a = answer(i);
        return (
          <View key={i} style={{ flexDirection: 'row', borderWidth: 0.75, borderTopWidth: 0, borderColor: '#000', backgroundColor: i % 2 ? '#FFFFFF' : '#F4F4F4' }}>
            <View style={{ width: 62, padding: 5, borderRightWidth: 0.75, borderColor: '#000' }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#000' }}>Line {i + 1}</Text>
            </View>
            <View style={{ flex: 1, padding: 5, gap: 3 }}>
              <Text style={{ fontSize: 9.5, color: '#000', fontWeight: peaceTitle ? '700' : '400' }}>{peaceTitle || TITLES[i]}</Text>
              {a ? (
                <View style={{ alignSelf: 'flex-start', backgroundColor: G_BG, borderColor: G_BD, borderWidth: 0.75, borderRadius: 3, paddingHorizontal: 5, paddingVertical: 1.5 }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: G_TX }}>{a}</Text>
                </View>
              ) : null}
              {lists[i]?.map(([k, l]) => {
                const c = chosen(i, k);
                return (
                  <View key={k} style={{ marginLeft: 26, flexDirection: 'row' }}>
                    <View style={{ flexDirection: 'row', borderRadius: 3, paddingHorizontal: c ? 3 : 0, backgroundColor: c ? G_BG : 'transparent' }}>
                      <Text style={{ fontSize: 9.5, color: c ? G_TX : '#222', fontWeight: c ? '700' : '400' }}>{k} - {l}</Text>
                      {c && showCount(i) ? <Text style={{ fontSize: 9.5, color: G_TX, fontWeight: '800' }}>{`  × ${c}`}</Text> : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        );
      })}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 }}>
        <Text style={{ fontSize: 8, color: '#555', fontWeight: '600' }}>{`RECEIVED ${stamp(received)}${s.peace ? ' · PEACETIME' : ''}`}</Text>
        <Text style={{ fontSize: 8, color: '#555', fontWeight: '600' }}>Blades · Crew</Text>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: Platform.OS === 'ios' ? 18 : 10, paddingBottom: 10, backgroundColor: Colors.surface, borderBottomWidth: 0.5, borderBottomColor: Colors.separator },
  headSide: { minWidth: 56 },
  headLink: { color: Colors.textSecondary, fontSize: 15, fontWeight: '700' },
  headT: { fontFamily: 'Georgia', fontSize: 20, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.4 },
  headS: { fontFamily: MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 1.2, color: Colors.textSecondary, marginTop: 2 },
  ln: { backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border, borderRadius: 12, padding: 11, gap: 9 },
  num: { width: 24, height: 24, borderRadius: 7, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center' },
  numOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  numT: { fontFamily: MONO, fontSize: 12, fontWeight: '800', color: Colors.textSecondary },
  lnT: { flex: 1, fontSize: 11, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase', color: Colors.textSecondary },
  lnV: { maxWidth: '46%', fontFamily: MONO, fontSize: 12, fontWeight: '800', color: Colors.textPrimary },
  in: { height: 42, borderRadius: 9, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated, color: Colors.textPrimary, fontFamily: MONO, fontSize: 15, fontWeight: '800', letterSpacing: 1, paddingHorizontal: 11 },
  free: { height: undefined, minHeight: 42, paddingVertical: 10, fontFamily: undefined, fontSize: 14, fontWeight: '600', letterSpacing: 0.2 },
  gps: { height: 42, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated },
  gpsT: { color: Colors.primary, fontSize: 12, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated },
  chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipK: { fontFamily: MONO, fontSize: 11, fontWeight: '800', color: Colors.textPrimary },
  chipT: { fontSize: 11.5, fontWeight: '700', color: Colors.textSecondary },
  steps: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  st: { flexBasis: '31%', flexGrow: 1, alignItems: 'center', gap: 3, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 9, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated },
  stK: { fontFamily: MONO, fontSize: 8.5, fontWeight: '700', letterSpacing: 0.6, color: Colors.textSecondary, textTransform: 'uppercase' },
  stBtn: { width: 30, height: 28, alignItems: 'center', justifyContent: 'center' },
  stV: { minWidth: 18, textAlign: 'center', fontFamily: MONO, fontSize: 15, fontWeight: '800', color: Colors.textPrimary },
  seg: { flexDirection: 'row', padding: 2, borderRadius: 8, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.background },
  segB: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 },
  segT: { fontFamily: MONO, fontSize: 9.5, fontWeight: '800', color: Colors.textSecondary },
  foot: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 30 : 14, backgroundColor: Colors.surface, borderTopWidth: 0.5, borderTopColor: Colors.separator },
  fBtn: { flex: 1, height: 48, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated },
  fPri: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  fTxt: { fontSize: 14, fontWeight: '800', color: Colors.textPrimary },
  rb: { backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border, borderRadius: 14, overflow: 'hidden' },
  rbRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  rbN: { width: 20, fontFamily: MONO, fontSize: 14, fontWeight: '800', color: Colors.primary, paddingTop: 2 },
  rbL: { fontFamily: MONO, fontSize: 9, fontWeight: '700', letterSpacing: 1.2, color: Colors.textSecondary },
  rbV: { fontFamily: MONO, fontSize: 17, fontWeight: '800', color: Colors.textPrimary, padding: 0, letterSpacing: 0.4 },
  rbHint: { textAlign: 'center', color: Colors.textSecondary, fontSize: 12, paddingHorizontal: 10, paddingTop: 4 },
  edited: { fontFamily: MONO, fontSize: 8, fontWeight: '700', letterSpacing: 1, color: Colors.gold, borderWidth: 1, borderColor: Colors.gold + '66', borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1, overflow: 'hidden' },
  toast: { position: 'absolute', alignSelf: 'center', bottom: 100, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#EAF7EE', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
  toastT: { color: '#0B5A22', fontSize: 13, fontWeight: '700' },
});
