// Add aircraft i crew-läget (användarbeslut 2026-11-27), från Fleet och från Log flights Aircraft type:
//   List   = förvalen HKP 14/15/16 (constants/crewAircraft, spec med källor + fri bild).
//   Search = pilotens AircraftModal med smart search (crew-läge: inget läses från eller skrivs till pilotens flotta).
// Typen sparas i crew_aircraft (db/crewAircraft). Först då finns den i Log flights rullista.
// Två native Modal staplas aldrig: väljaren stängs först, sedan öppnas sökningen.
import { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, Image, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { CREW_AIRCRAFT, crewTypeKey, type CrewAircraftPreset } from '../../constants/crewAircraft';
import { upsertCrewAircraft } from '../../db/crewAircraft';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { AircraftModal } from '../AircraftModal';
import { enrichAircraftFleet, fetchAircraftImage, type AircraftLookupResult } from '../../services/aircraftLookup';
import { hasAiConsent } from '../../services/aiConsent';
import { hasTokenQuota } from '../../utils/tokenGate';
import { parseCredit } from '../../utils/photoCredit';
import { FONT_SERIF, FONT_MONO } from '../logbook-page/tokens';
import { fillPresetGaps } from '../../services/crewPresetFill';

type Step = 'choose' | 'list';

/** Smart search-resultatet som crew-spec. Bara det källan gav; 0/'' visas som "—". */
function fromLookup(type: string, speed: number, endH: number, r: Partial<AircraftLookupResult> | null): CrewAircraftPreset {
  return {
    type, model: r?.model ?? '', maker: r?.manufacturer ?? '', image: '', credit: null, source: '',
    cruiseKt: speed || r?.cruise_speed_kts || 0, vneKt: r?.vne_kt || 0, maxKt: 0, mtowKg: r?.mtow_kg || 0,
    emptyKg: r?.empty_weight_kg || 0, rotorM: r?.wingspan_m || 0,
    engines: r?.horsepower_hp ? `${r.horsepower_hp} shp` : '', ceilingFt: r?.ceiling_ft || 0, rangeNm: r?.range_nm || 0,
    enduranceH: endH || r?.endurance_h || 0,
    fuelL: r?.fuel_capacity_l || 0, consumption: r?.consumption || 0, consumptionUnit: r?.consumption_unit || '',
    wikiTitle: r?.wiki_title || '',
  };
}

export function CrewAddAircraft({ visible, onClose, onAdded }: {
  visible: boolean; onClose: () => void; onAdded?: (type: string) => void;
}) {
  const added = useCrewFlightStore((s) => s.aircraft);
  const loadAircraft = useCrewFlightStore((s) => s.loadAircraft);
  const [step, setStep] = useState<Step>('choose');
  const [searching, setSearching] = useState(false);
  useEffect(() => { if (visible) setStep('choose'); }, [visible]);
  const has = (t: string) => added.some((a) => crewTypeKey(a.type) === crewTypeKey(t));

  const done = (type: string) => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); onAdded?.(type); };

  const pickPreset = async (p: CrewAircraftPreset) => {
    await upsertCrewAircraft(p);
    await loadAircraft();
    onClose();
    done(p.type);
    // Luckorna (fält utan källa) fylls med smart search i bakgrunden, som när piloten lägger till en farkost.
    fillPresetGaps(p.type).then((ok) => { if (ok) loadAircraft(); }).catch(() => {});
  };

  const openSearch = () => {
    onClose();
    setTimeout(() => setSearching(true), 450); // väljarens Modal hinner stängas (två Modal staplas inte på iOS)
  };

  // Search sparad: specen ur smart search (eller bara fart/uthållighet om man skrev typen själv). Bilden hämtas
  // sedan i bakgrunden från Wikipedia, och utan smart search görs uppslagningen tyst om samtycke och coins finns
  // (samma regler som pilotens Fleet-berikning).
  const saveSearch = async (type: string, speed: number, endH: number, lookup?: AircraftLookupResult | null) => {
    const t = type.trim().toUpperCase();
    if (!t) return;
    const base = fromLookup(t, speed, endH, lookup ?? null);
    await upsertCrewAircraft(base);
    await loadAircraft();
    setSearching(false);
    done(t);
    (async () => {
      try {
        if (lookup) {
          const photo = await fetchAircraftImage([lookup.wiki_title, `${lookup.manufacturer} ${lookup.model}`.trim(), lookup.model, t]);
          if (photo) await upsertCrewAircraft({ ...base, image: photo.url, credit: photo.credit });
        } else if (hasTokenQuota() && (await hasAiConsent())) {
          const r = await enrichAircraftFleet(t, { background: true });
          if (r.needs_manual) return;
          await upsertCrewAircraft({
            ...fromLookup(t, speed, endH, { ...r, model: '' } as Partial<AircraftLookupResult>),
            maker: r.manufacturer, image: r.image_url, credit: parseCredit(r.image_credit),
          });
        } else return;
        await loadAircraft();
      } catch { /* tyst: kortet visar det som finns */ }
    })();
  };

  const row = (icon: keyof typeof Ionicons.glyphMap, title: string, sub: string, onPress: () => void) => (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.elevated }}>
      <View style={{ width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary + '1F' }}>
        <Ionicons name={icon} size={19} color={Colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15.5, fontWeight: '700', color: Colors.textPrimary }}>{title}</Text>
        <Text style={{ fontSize: 12, color: Colors.textSecondary, marginTop: 2 }}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
    </TouchableOpacity>
  );

  return (
    <>
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <TouchableOpacity style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} activeOpacity={1} />
          <View style={{ backgroundColor: Colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 40, gap: 10, borderWidth: 1, borderColor: Colors.border, maxHeight: '85%' }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: Colors.border, alignSelf: 'center', marginBottom: 4 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              {step === 'list' ? (
                <TouchableOpacity onPress={() => setStep('choose')} hitSlop={10} accessibilityLabel="Back">
                  <Ionicons name="chevron-back" size={20} color={Colors.textSecondary} />
                </TouchableOpacity>
              ) : null}
              <Text style={{ color: Colors.textPrimary, fontSize: 17, fontWeight: '700', flex: 1 }}>{step === 'list' ? 'Choose from list' : 'Add aircraft'}</Text>
            </View>

            {step === 'choose' ? (
              <View style={{ gap: 10 }}>
                {row('list', 'List', CREW_AIRCRAFT.map((p) => p.type).join(', '), () => setStep('list'))}
                {row('sparkles', 'Search', 'Smart search for any helicopter', openSearch)}
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {CREW_AIRCRAFT.map((p) => {
                  const on = has(p.type);
                  return (
                    <TouchableOpacity key={p.type} disabled={on} onPress={() => pickPreset(p)} activeOpacity={0.8}
                      accessibilityRole="button" accessibilityState={{ disabled: on }} accessibilityLabel={`${p.type}, ${p.maker} ${p.model}${on ? ', already in your fleet' : ''}`}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: on ? Colors.primary + '55' : Colors.border, backgroundColor: Colors.elevated }}>
                      <Image source={{ uri: p.image }} style={{ width: 76, height: 52, borderRadius: 9, backgroundColor: Colors.surface }} resizeMode="cover" />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: FONT_SERIF, fontSize: 19, fontWeight: '600', color: Colors.textPrimary }}>{p.type}</Text>
                        <Text numberOfLines={1} style={{ fontSize: 12, color: Colors.textSecondary, marginTop: 1 }}>{p.maker} {p.model}</Text>
                      </View>
                      {on ? (
                        <Text style={{ fontFamily: FONT_MONO, fontSize: 9, fontWeight: '700', letterSpacing: 0.8, color: Colors.primary }}>ADDED</Text>
                      ) : (
                        <Ionicons name="add-circle-outline" size={22} color={Colors.primary} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <AircraftModal crew visible={searching} editMode={false} initialType="" initialSpeedKts={0} initialEnduranceH={0}
        initialCrewType="" initialCategory="helicopter" initialEngineType=""
        onSave={async (type, speedKts, endH, _c, _cat, _e, lookup) => { await saveSearch(type, speedKts, endH, lookup); }}
        onClose={() => setSearching(false)} />
    </>
  );
}
