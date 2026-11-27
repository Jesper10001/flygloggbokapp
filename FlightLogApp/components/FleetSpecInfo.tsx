// Info-knappen på Fleet-korten (användarbeslut 2026-11-27): popup som visar VARIFRÅN varje värde kommer, med
// länk till källan. Pilotens värden kommer från smart search; de kontrolleras mot typens Wikipedia-artikel
// (services/wikiSpecs, gratis, ingen AI) när rutan öppnas: samma värde → Wikipedia som källa, annat värde → AI-
// uppskattning med Wikipedias siffra bredvid, inget värde där → AI-uppskattning. Egna värden (pennan) och crew-
// förvalens källor (constants/crewAircraft) visas som de är. Delas av pilotens FleetCard och crew-typkorten.
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Linking, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/colors';
import { GlassDialog, DialogIcon } from './GlassDialog';
import { fetchWikiSpecs, sameValue, type SpecKey, type WikiSpecs } from '../services/wikiSpecs';

export type SpecField = {
  label: string; key: SpecKey; value: number; unit: string;
  own?: boolean;                          // ändrat med pennan / användarens eget värde
  source?: { label: string; url: string }; // känd källa (crew-förvalen)
};

// Vad varje fält används till. Bara det appen faktiskt räknar med; övriga är uppslagsvärden på kortet.
const USES: [string, string][] = [
  ['Cruise', 'Flight time to an airport in Find airport, and the distance you have flown in Wrapped.'],
  ['Consumption', 'Fuel needed for that leg in Find airport.'],
  ['Endurance', 'Log flight asks if a flight longer than this was a hot refuel. Imports flag legs longer than endurance × cruise.'],
  ['VNE, Ceiling, MTOW, Empty, Fuel, Range', 'Shown on the card for reference. They are not used in any calculation.'],
];
const MONTH = 30 * 86400000;
const fmt = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 1 });

type Row = { label: string; kind: 'source' | 'user' | 'ai' | 'missing'; text: string; url?: string; note?: string };
const COLOR = { source: Colors.success, user: Colors.primary, ai: Colors.warning, missing: Colors.textMuted };

export function FleetSpecInfoButton({ fields, editable, wikiQueries, cached, onCache, uses = USES, accent = Colors.primary, style }: {
  fields: SpecField[]; editable: boolean;
  wikiQueries: string[];                  // sökord för typens Wikipedia-artikel ([] = ingen kontroll)
  cached?: string; onCache?: (json: string) => void; // senaste kontrollen (JSON WikiSpecs) sparas per typ
  uses?: [string, string][]; accent?: string; style?: ViewStyle;
}) {
  const [open, setOpen] = useState(false);
  const [wiki, setWiki] = useState<WikiSpecs | null>(() => { try { return cached ? JSON.parse(cached) : null; } catch { return null; } });
  const [checking, setChecking] = useState(false);
  const needsCheck = fields.some((f) => !f.own && !f.source && f.value > 0) && wikiQueries.length > 0;

  // Kontrollen görs när rutan öppnas, om den inte gjorts senaste månaden.
  useEffect(() => {
    if (!open || !needsCheck || checking) return;
    if (wiki && Date.now() - new Date(wiki.checked).getTime() < MONTH) return;
    setChecking(true);
    fetchWikiSpecs(wikiQueries)
      .then((w) => {
        const res: WikiSpecs = w ?? { title: '', url: '', checked: new Date().toISOString().slice(0, 10), values: {} };
        setWiki(res);
        onCache?.(JSON.stringify(res));
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows: Row[] = fields.map((f) => {
    if (f.own) return { label: f.label, kind: 'user', text: 'Your value' };
    if (f.source && f.value > 0) return { label: f.label, kind: 'source', text: f.source.label, url: f.source.url };
    if (!(f.value > 0)) return { label: f.label, kind: 'missing', text: 'Not available' };
    const w = wiki?.values?.[f.key];
    if (w && wiki?.title && sameValue(f.value, w)) return { label: f.label, kind: 'source', text: `Wikipedia · ${wiki.title}`, url: wiki.url };
    if (w && wiki?.title) return { label: f.label, kind: 'ai', text: 'AI estimate', note: `Wikipedia says ${fmt(w)} ${f.unit}`, url: wiki.url };
    return { label: f.label, kind: 'ai', text: 'AI estimate', note: checking ? undefined : 'No published source found' };
  });
  const nSource = rows.filter((r) => r.kind === 'source').length;
  const nAi = rows.filter((r) => r.kind === 'ai').length;
  const p = { color: Colors.textSecondary, fontSize: 13.5, lineHeight: 20 } as const;
  const b = { color: Colors.textPrimary, fontWeight: '700' as const };

  return (
    <>
      <TouchableOpacity onPress={() => setOpen(true)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Where these values come from"
        style={[{ width: 28, height: 28, borderRadius: 8, backgroundColor: Colors.elevated, borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center' }, style]}>
        <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
      </TouchableOpacity>
      <GlassDialog visible={open} onClose={() => setOpen(false)} icon={<DialogIcon name="information-circle" color={accent} />}
        eyebrow="About these values" title="Where the specs come from" align="left"
        primary={{ label: 'Got it', onPress: () => setOpen(false) }}>
        <ScrollView style={{ alignSelf: 'stretch', maxHeight: 440, marginTop: 10 }} showsVerticalScrollIndicator>
          <Text style={p}>
            Each value shows where it comes from. Tap a source to open it.
            {nSource ? <> <Text style={b}>{nSource}</Text> {nSource === 1 ? 'value matches' : 'values match'} a published source.</> : null}
            {nAi ? <> <Text style={b}>{nAi}</Text> {nAi === 1 ? 'is an' : 'are'} <Text style={b}>AI estimate{nAi === 1 ? '' : 's'}</Text> from smart search that could not be matched to one.</> : null}
            {editable ? <> Tap the <Text style={b}>pencil</Text> to change any value. What you enter is kept, even if the specs are fetched again.</> : null}
          </Text>
          {checking ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
              <ActivityIndicator size="small" color={accent} />
              <Text style={{ color: Colors.textMuted, fontSize: 12.5 }}>Checking Wikipedia…</Text>
            </View>
          ) : null}

          <View style={{ marginTop: 12, gap: 9 }}>
            {rows.map((r) => (
              <TouchableOpacity key={r.label} disabled={!r.url} onPress={() => r.url && Linking.openURL(r.url).catch(() => {})} activeOpacity={0.7}
                accessibilityRole={r.url ? 'link' : undefined} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                <Text style={{ color: Colors.textPrimary, fontSize: 12.5, fontWeight: '700', width: 98 }}>{r.label}</Text>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: COLOR[r.kind], marginTop: 5 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: r.url && r.kind === 'source' ? accent : Colors.textSecondary, fontSize: 12.5 }}>{r.text}</Text>
                  {r.note ? <Text style={{ color: Colors.textMuted, fontSize: 11.5, marginTop: 1 }}>{r.note}</Text> : null}
                </View>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={[p, { marginTop: 16 }]}><Text style={b}>What the app uses them for</Text></Text>
          <View style={{ marginTop: 6, gap: 8 }}>
            {uses.map(([k, v]) => (
              <Text key={k} style={[p, { fontSize: 12.5, lineHeight: 18 }]}><Text style={b}>{k}: </Text>{v}</Text>
            ))}
          </View>
          <Text style={{ color: Colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 14 }}>
            AI estimates can be wrong. Check them against your flight manual before you rely on them.
          </Text>
        </ScrollView>
      </GlassDialog>
    </>
  );
}
