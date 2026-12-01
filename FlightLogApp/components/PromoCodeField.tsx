// Promokoden i tre fält (2026-12-01): BLADESMAX · XXXX · XXXX och COINS500 · XXXX · XXXX. Användaren skriver
// bara bokstäverna och siffrorna; bindestrecken sätts av appen. Ett känt prefix (BLADESMAX, COINS500) hoppar
// vidare av sig själv, liksom ett skrivet bindestreck eller mellanslag; del två och tre tar fyra tecken var och
// hoppar vidare. Backsteg i ett tomt fält går tillbaka. En inklistrad hel kod (med eller utan bindestreck) delas
// upp. Koder i en eller två delar (äldre Premium-koder) fungerar: tomma delar lämnas utanför.
// Används av betalväggarna (app/settings/premium, onboardingen) och PromoRedeemDialog (Inställningar).

import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GlassDialog, DialogIcon } from './GlassDialog';
import { redeemAndApply } from '../services/promo';

const KNOWN_PREFIXES = ['BLADESMAX', 'COINS500'];
const SEP = /[\s\-–—_.]+/;
const clean = (t: string) => String(t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
type Parts = [string, string, string];

/** Delar en inskriven eller inklistrad kod i de tre delarna. */
export function splitPromoCode(raw: string): Parts {
  const parts = String(raw ?? '').toUpperCase().trim().split(SEP).map(clean).filter(Boolean);
  if (parts.length >= 3) return [parts[0], parts[1], parts.slice(2).join('')];
  if (parts.length === 2) return parts[1].length === 8 ? [parts[0], parts[1].slice(0, 4), parts[1].slice(4)] : [parts[0], parts[1], ''];
  const s = parts[0] ?? '';
  const k = KNOWN_PREFIXES.find((p) => s.startsWith(p) && s.length > p.length);
  if (k) { const rest = s.slice(k.length); return [k, rest.slice(0, 4), rest.slice(4)]; }
  return [s, '', ''];
}

/** Koden som skickas: delarna med bindestreck emellan (tomma delar utanför). */
export const joinPromoCode = (p: string[]) => p.filter(Boolean).join('-');

export function PromoCodeField(p: {
  value: string;                       // den hopsatta koden (BLADESMAX-XXXX-XXXX); '' tömmer fälten
  onChange: (code: string) => void;
  onSubmit?: () => void;
  textColor?: string;
  mutedColor?: string;
}) {
  const [parts, setParts] = useState<Parts>(() => splitPromoCode(p.value));
  const refs = [useRef<TextInput>(null), useRef<TextInput>(null), useRef<TextInput>(null)];
  useEffect(() => { if (!p.value) setParts(['', '', '']); }, [p.value]);
  const focus = (i: number) => setTimeout(() => refs[Math.max(0, Math.min(2, i))].current?.focus(), 10);
  const set = (next: Parts) => { setParts(next); p.onChange(joinPromoCode(next)); };
  const firstOpen = (next: Parts) => { const i = next.findIndex((x) => !x); return i < 0 ? 2 : i; };

  const onField = (i: number, text: string) => {
    // Bindestreck eller mellanslag (skrivet eller inklistrat), eller en hel kod utan dem: dela upp från början.
    const typed = clean(text);
    if (SEP.test(text) || (i === 0 && typed.length > 12)) {
      const next = splitPromoCode([...parts.slice(0, i), text].join('-'));
      set(next);
      focus(firstOpen(next));
      return;
    }
    if (i === 0) {
      const k = KNOWN_PREFIXES.find((x) => typed.startsWith(x));
      if (k && typed.length > k.length) {
        const rest = typed.slice(k.length);
        const next: Parts = [k, rest.slice(0, 4), rest.length > 4 ? rest.slice(4, 8) : parts[2]];
        set(next); focus(rest.length >= 4 ? 2 : 1); return;
      }
      const next: Parts = [typed, parts[1], parts[2]];
      set(next);
      if (k && typed === k && !KNOWN_PREFIXES.some((x) => x !== k && x.startsWith(k))) focus(1);
      return;
    }
    if (i === 1) {
      const next: Parts = [parts[0], typed.slice(0, 4), typed.length > 4 ? typed.slice(4, 8) : parts[2]];
      set(next);
      if (typed.length >= 4) focus(2);
      return;
    }
    set([parts[0], parts[1], typed.slice(0, 8)]);
  };

  const tc = p.textColor ?? '#FFFFFF', mc = p.mutedColor ?? 'rgba(207,224,238,0.45)';
  const box = (i: number, placeholder: string, flex: number) => (
    <TextInput
      ref={refs[i]}
      value={parts[i]}
      onChangeText={(t) => onField(i, t)}
      onKeyPress={(e) => { if (e.nativeEvent.key === 'Backspace' && !parts[i] && i > 0) focus(i - 1); }}
      autoCapitalize="characters"
      autoCorrect={false}
      autoComplete="off"
      spellCheck={false}
      placeholder={placeholder}
      placeholderTextColor={mc}
      returnKeyType={i < 2 ? 'next' : 'done'}
      blurOnSubmit={i === 2}
      onSubmitEditing={() => (i < 2 ? focus(i + 1) : p.onSubmit?.())}
      accessibilityLabel={['Code, first part', 'Code, second part', 'Code, third part'][i]}
      style={[s.box, { flex, color: tc, fontSize: i === 0 ? 16 : 17 }]}
    />
  );
  return (
    <View style={s.wrap}>
      <View style={s.row}>
        {box(0, 'BLADESMAX', 1.75)}
        <Text style={[s.dash, { color: mc }]}>–</Text>
        {box(1, 'XXXX', 1)}
        <Text style={[s.dash, { color: mc }]}>–</Text>
        {box(2, 'XXXX', 1)}
      </View>
      <View style={s.hint}>
        <Ionicons name="information-circle-outline" size={13} color={mc} />
        <Text style={[s.hintText, { color: mc }]}>No dashes needed. Pasting the whole code works too.</Text>
      </View>
    </View>
  );
}

/**
 * Kodrutan för Inställningar (pilot, drönare, crew): samma utseende som betalväggens, med det tredelade fältet.
 * Ett fel visas i rutan; när koden gått igenom stängs rutan och resultatet visas strax efter (en Modal som stängs
 * samtidigt som en Alert öppnas kan krocka på iOS).
 */
export function PromoRedeemDialog({ visible, onClose, color = '#E8B04B' }: { visible: boolean; onClose: () => void; color?: string }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const close = () => { setCode(''); setMsg(''); onClose(); };
  const apply = async () => {
    if (!code || busy) return;
    setBusy(true); setMsg('');
    const res = await redeemAndApply(code).catch(() => ({ ok: false, title: 'No connection', body: 'Connect to the internet and try again.' } as any));
    setBusy(false);
    if (!res.ok) { setMsg(`${res.title}. ${res.body}`); return; }
    close();
    setTimeout(() => Alert.alert(res.title, res.body), 450);
  };
  return (
    <GlassDialog
      visible={visible}
      onClose={close}
      icon={<DialogIcon name="pricetag-outline" color={color} />}
      eyebrow="Promo code"
      title="Redeem a code"
      body={msg || 'Enter your code for Blades Premium, Blades Max or Blade coins.'}
      primary={{ label: busy ? 'Checking…' : 'Apply', onPress: apply, disabled: busy || !code }}
      secondary={{ label: 'Cancel', onPress: close }}
    >
      <PromoCodeField value={code} onChange={(c) => { setCode(c); setMsg(''); }} onSubmit={apply} />
    </GlassDialog>
  );
}

const s = StyleSheet.create({
  wrap: { alignSelf: 'stretch', marginTop: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  box: {
    height: 52, borderRadius: 14, paddingHorizontal: 6, textAlign: 'center', minWidth: 0,
    backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)',
    fontWeight: '800', letterSpacing: 1,
  },
  dash: { fontSize: 18, fontWeight: '700', width: 10, textAlign: 'center' },
  hint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  hintText: { fontSize: 12, textAlign: 'center' },
});
