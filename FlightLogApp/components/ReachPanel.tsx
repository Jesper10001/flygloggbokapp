// Global map → Reach (2026-11-29, användarens design, artifact 9DPy1rDFSsBtLcEEuSDVQy): popuprutan där man ställer in
// räckvidden. Samma glas som väderkorten (WxCard translucent). Ingen native Modal (kartans Modal fryser annars, se
// project_map_freeze): rutan är en vanlig View ovanpå kartan.
//   From     — min position (standard) eller en flygplats man söker fram.
//   Farkost  — ur Fleet (pilot) eller crew-flottan: marschfart + tank + förbrukning, annars bara uthållighet (tid).
//   Vind     — METAR närmast startpunkten; riktning ±10° och styrka ±1 kt; Reset tillbaka till METAR.
//   Bränsle  — ombord (0 till full tank) och minsta bränsle vid landning (minuter), i liter, kg, pounds eller US gallons.
// Find lämnar inställningen till kartan (GlobalMapModal), som ritar formen och listar flygplatserna inom räckhåll.
import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, ActivityIndicator, StyleSheet, Keyboard } from 'react-native';
import Slider from '@react-native-community/slider';
import Svg, { Circle, Path, G, Text as SvgText } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { getAllAircraftTypes, getSetting, setSetting } from '../db/flights';
import { searchAirports } from '../db/icao';
import { fetchDecodedWxNear } from '../services/weather';
import { useCrewFlightStore } from '../store/crewFlightStore';
import { reachAircraft, reachSpan, reachTimes, fmtFuel, fmtHM, FUEL_UNITS, type FuelUnit, type ReachAircraft, type Wind } from '../utils/reach';
import type { IcaoAirport } from '../types/flight';

export type ReachOrigin = { kind: 'me' | 'airport'; lat: number; lon: number; label: string; icao?: string };
export type ReachSetup = { origin: ReachOrigin; ac: ReachAircraft; wind: Wind; windLabel: string; onBoard: number; reserveMin: number; unit: FuelUnit };

const MONO = 'JetBrainsMono';
const tap = () => { Haptics.selectionAsync().catch(() => {}); };
const wrap360 = (d: number) => ((d % 360) + 360) % 360;

/** Ringikonen (samma som knappen på kartan). */
export function ReachIcon({ size = 22, color = Colors.primary }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 26 26" fill="none">
      <Circle cx={13} cy={13} r={2.4} fill={color} />
      <Circle cx={13} cy={13} r={7} stroke={color} strokeWidth={1.9} />
      <Circle cx={13} cy={13} r={11.5} stroke={color} strokeWidth={1.9} strokeDasharray="3 3" />
    </Svg>
  );
}

/** Väderkortens glas (WxCard translucent): halvgenomskinlig navy, svag cyan ton, tunn cyan kant. */
export function ReachGlass({ children, style }: { children: React.ReactNode; style?: any }) {
  return (
    <View style={[{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: Colors.primary + '66' }, style]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(15,30,58,0.9)' }]} />
      <LinearGradient colors={[Colors.primary + '1F', 'rgba(15,30,58,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

export function ReachPanel({ mode, initial, userPos, onFind, onClose, style, maxHeight = 560 }: {
  mode: 'pilot' | 'crew';
  initial: ReachSetup | null;                       // Edit: senaste inställningen
  userPos: { lat: number; lon: number } | null;     // redan känd position (Min position på kartan)
  onFind: (s: ReachSetup) => void;
  onClose: () => void;
  style?: any;
  maxHeight?: number;                               // rutan rullar inom skärmen
}) {
  // ── Farkosterna ──
  const crewFleet = useCrewFlightStore((s) => s.aircraft);
  const [fleet, setFleet] = useState<ReachAircraft[] | null>(null);
  useEffect(() => {
    let dead = false;
    (async () => {
      let list: ReachAircraft[] = [];
      if (mode === 'crew') {
        if (!useCrewFlightStore.getState().aircraft.length) await useCrewFlightStore.getState().loadAircraft();
        list = useCrewFlightStore.getState().aircraft.map((a) => reachAircraft({ type: a.type, tas: a.cruiseKt, fuelL: a.fuelL, burn: a.consumption, burnUnit: a.consumptionUnit, enduranceH: a.enduranceH, engineType: 'turboshaft' })) // crew-helikoptrarna har turbin (Jet A-1)
          .filter((x): x is ReachAircraft => !!x);
      } else {
        const rows = await getAllAircraftTypes().catch(() => []);
        list = rows.slice().sort((a, b) => (b.total_hours || 0) - (a.total_hours || 0))
          .map((a) => reachAircraft({ type: a.aircraft_type, tas: a.cruise_speed_kts, fuelL: a.fuel_capacity_l, burn: a.fuel_burn, burnUnit: a.fuel_burn_unit, enduranceH: a.endurance_h, engineType: a.engine_type }))
          .filter((x): x is ReachAircraft => !!x);
      }
      if (!dead) setFleet(list);
    })();
    return () => { dead = true; };
  }, [mode, crewFleet.length]);

  const [acType, setAcType] = useState<string | null>(initial?.ac.type ?? null);
  useEffect(() => {
    if (!fleet || initial) return;
    getSetting('reach_last_ac').then((t) => setAcType((cur) => cur ?? (t && fleet.some((f) => f.type === t) ? t : fleet[0]?.type ?? null))).catch(() => {});
  }, [fleet]); // eslint-disable-line react-hooks/exhaustive-deps
  const ac = fleet?.find((f) => f.type === acType) ?? (initial && initial.ac.type === acType ? initial.ac : null) ?? fleet?.[0] ?? null;

  // ── Startpunkt ──
  const [origin, setOrigin] = useState<ReachOrigin | null>(initial?.origin ?? null);
  const [locState, setLocState] = useState<'idle' | 'busy' | 'off'>('idle');
  const locateMe = async () => {
    if (userPos) { setOrigin({ kind: 'me', lat: userPos.lat, lon: userPos.lon, label: 'My position' }); return; }
    setLocState('busy');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { setLocState('off'); return; }
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setOrigin({ kind: 'me', lat: p.coords.latitude, lon: p.coords.longitude, label: 'My position' });
      setLocState('idle');
    } catch { setLocState('off'); }
  };
  useEffect(() => { if (!initial) locateMe(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<IcaoAirport[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setHits([]); return; }
    let dead = false;
    const t = setTimeout(() => { searchAirports(q, 3).then((r) => { if (!dead) setHits(r.filter((a) => a.type !== 'closed' && !a.temporary).slice(0, 5)); }).catch(() => {}); }, 160);
    return () => { dead = true; clearTimeout(t); };
  }, [query]);
  const pickAirport = (a: IcaoAirport) => {
    tap(); Keyboard.dismiss();
    setOrigin({ kind: 'airport', lat: a.lat, lon: a.lon, label: a.icao, icao: a.icao });
    setSearching(false); setQuery('');
  };

  // ── Vind: METAR närmast startpunkten ──
  const [metar, setMetar] = useState<{ wind: Wind; station: string } | null>(null);
  const [wxBusy, setWxBusy] = useState(false);
  const [wind, setWind] = useState<Wind>(initial?.wind ?? { dir: null, kt: 0 });
  const [edited, setEdited] = useState(!!initial && !/^METAR/.test(initial.windLabel));
  const wxFor = useRef('');
  useEffect(() => {
    if (!origin) return;
    const key = `${origin.lat.toFixed(2)},${origin.lon.toFixed(2)}`;
    if (wxFor.current === key) return;
    wxFor.current = key;
    let dead = false;
    setWxBusy(true);
    fetchDecodedWxNear(origin.lat, origin.lon).then((wx) => {
      if (dead) return;
      const m = wx?.metarObj;
      const kt = Number(m?.wspd);
      const dirRaw = m?.wdir;
      const w: Wind | null = m && isFinite(kt) ? { dir: dirRaw === 'VRB' || dirRaw == null || dirRaw === '' ? null : wrap360(Number(dirRaw)), kt: Math.max(0, kt) } : null;
      setMetar(w ? { wind: w, station: wx?.metarStation ?? '' } : null);
      if (!edited) setWind(w ?? { dir: null, kt: 0 }); // en vind man ändrat själv ligger kvar
    }).catch(() => { if (!dead) setMetar(null); }).finally(() => { if (!dead) setWxBusy(false); });
    return () => { dead = true; };
  }, [origin]); // eslint-disable-line react-hooks/exhaustive-deps
  const windText = (w: Wind) => `${w.dir == null ? 'VRB' : String(Math.round(w.dir) || 360).padStart(3, '0')}/${Math.round(w.kt)}`;
  const setDir = (d: number) => { tap(); setEdited(true); setWind((w) => ({ ...w, dir: wrap360((w.dir ?? 0) + d) })); };
  const setKt = (d: number) => { tap(); setEdited(true); setWind((w) => ({ ...w, kt: Math.max(0, Math.min(80, w.kt + d)) })); };
  const resetWind = () => { tap(); if (metar) setWind(metar.wind); setEdited(false); };
  const windLabel = edited ? `Edited ${windText(wind)}` : metar ? `METAR ${metar.station} ${windText(metar.wind)}` : 'No wind';

  // ── Bränsle ──
  const [unit, setUnit] = useState<FuelUnit>(initial?.unit ?? 'L');
  useEffect(() => { if (!initial) getSetting('reach_fuel_unit').then((u) => { if (u && FUEL_UNITS.some((x) => x.key === u)) setUnit(u as FuelUnit); }).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [unitOpen, setUnitOpen] = useState(false);
  const [onBoard, setOnBoard] = useState<number | null>(initial?.onBoard ?? null);
  const [reserve, setReserve] = useState(initial?.reserveMin ?? 30);
  const prevAc = useRef<string | null>(initial?.ac.type ?? null);
  useEffect(() => { // ny farkost → full tank
    if (!ac) return;
    if (prevAc.current !== ac.type) { prevAc.current = ac.type; setOnBoard(ac.fuel); }
    else if (onBoard == null) setOnBoard(ac.fuel);
  }, [ac?.type]); // eslint-disable-line react-hooks/exhaustive-deps
  const timeOnly = !!ac && ac.density === 0;
  const fmtF = (v: number) => (timeOnly ? fmtHM(v / 60) + ' h' : fmtFuel(v, unit, ac?.density ?? 0.72));

  const setup: ReachSetup | null = ac && origin && onBoard != null
    ? { origin, ac, wind, windLabel, onBoard: Math.min(onBoard, ac.fuel), reserveMin: reserve, unit } : null;
  const calc = setup ? (() => {
    const p = { ac: setup.ac, wind: setup.wind, onBoard: setup.onBoard, reserveMin: setup.reserveMin };
    return { ...reachSpan(p), ...reachTimes(p) };
  })() : null;

  const find = () => {
    if (!setup) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setSetting('reach_last_ac', setup.ac.type).catch(() => {});
    setSetting('reach_fuel_unit', setup.unit).catch(() => {});
    onFind(setup);
  };

  return (
    <ReachGlass style={style}>
      <ScrollView style={{ maxHeight }} contentContainerStyle={{ padding: 12, gap: 10 }} keyboardShouldPersistTaps="handled" bounces={false}>
        {/* Rubrik */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ReachIcon size={20} />
          <Text style={{ flex: 1, color: '#fff', fontSize: 15.5, fontWeight: '800' }}>Reach</Text>
          <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close"
            style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={16} color="#C9DBEA" />
          </TouchableOpacity>
        </View>

        {/* From + farkost */}
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TouchableOpacity onPress={() => { tap(); setSearching((v) => !v); }} activeOpacity={0.8} accessibilityRole="button"
            accessibilityLabel={`From ${origin?.label ?? 'not set'}. Tap to change`}
            style={[st.from, searching && { borderColor: Colors.primary }]}>
            {origin?.kind === 'airport'
              ? <Text style={{ fontFamily: MONO, fontSize: 13, fontWeight: '800', color: '#fff' }}>{origin.label}</Text>
              : <>
                  {locState === 'busy' ? <ActivityIndicator size="small" color="#2F80FF" /> : <View style={st.meDot} />}
                  <Text style={{ fontSize: 12, fontWeight: '800', color: locState === 'off' ? Colors.warning : '#fff' }}>{locState === 'off' ? 'No position' : 'My position'}</Text>
                </>}
            <Ionicons name={searching ? 'chevron-up' : 'chevron-down'} size={12} color="#7FA8C8" />
          </TouchableOpacity>
          {fleet && fleet.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={st.acTrack}>
              {fleet.map((f) => {
                const on = ac?.type === f.type;
                return (
                  <TouchableOpacity key={f.type} onPress={() => { tap(); setAcType(f.type); }} activeOpacity={0.8} accessibilityRole="radio" accessibilityState={{ selected: on }}
                    style={[st.acBtn, on && { backgroundColor: Colors.primary }]}>
                    <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '800', color: on ? '#06101E' : '#C9DBEA' }}>{f.type}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : <View style={{ flex: 1 }} />}
        </View>

        {searching && (
          <View style={st.searchBox}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, height: 38 }}>
              <Ionicons name="search" size={14} color="#6F89A6" />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search airport, ICAO or name" placeholderTextColor="#6F89A6" autoFocus
                autoCorrect={false} autoCapitalize="characters" style={{ flex: 1, color: '#fff', fontSize: 13.5, paddingVertical: 0 }} />
            </View>
            <TouchableOpacity onPress={() => { tap(); setSearching(false); setQuery(''); locateMe(); }} style={st.hit} accessibilityRole="button">
              <View style={st.meDot} />
              <Text style={{ flex: 1, color: '#fff', fontSize: 13, fontWeight: '700' }}>My position</Text>
            </TouchableOpacity>
            {hits.map((a) => (
              <TouchableOpacity key={a.icao} onPress={() => pickAirport(a)} style={st.hit} accessibilityRole="button">
                <Text style={{ width: 48, fontFamily: MONO, fontSize: 12.5, fontWeight: '800', color: '#fff' }}>{a.icao}</Text>
                <Text numberOfLines={1} style={{ flex: 1, color: '#C9DBEA', fontSize: 12.5 }}>{a.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        {locState === 'off' && origin?.kind !== 'airport' && !searching && (
          <Text style={{ color: Colors.warning, fontSize: 11.5 }}>Location is off for Blades. Search an airport to start from.</Text>
        )}

        {fleet && !fleet.length ? (
          <Text style={{ color: '#C9DBEA', fontSize: 12.5, lineHeight: 17 }}>
            {mode === 'crew' ? 'Add a helicopter with cruise speed and fuel or endurance under Logbook → Fleet.' : 'Add cruise speed and fuel with consumption, or endurance, to an aircraft in Fleet.'}
          </Text>
        ) : ac ? (
          <Text style={st.acLine} numberOfLines={1}>
            {timeOnly ? `${ac.tas} kt · endurance ${fmtHM(ac.fuel / 60)} h` : `${ac.tas} kt · burn ${fmtF(ac.burn)}/h · tank ${fmtF(ac.fuel)} · ${ac.fuelName}`}
          </Text>
        ) : <ActivityIndicator color={Colors.primary} />}

        {/* Vind */}
        <View style={st.windBox}>
          <Svg width={44} height={44} viewBox="0 0 80 80" accessibilityLabel={`Wind ${windText(wind)}`}>
            <Circle cx={40} cy={40} r={36} fill="rgba(6,16,30,0.5)" stroke="rgba(255,255,255,0.18)" strokeWidth={2} />
            <SvgText x={40} y={17} textAnchor="middle" fontFamily={MONO} fontSize={13} fontWeight="800" fill="#7FA8C8">N</SvgText>
            {wind.dir != null && wind.kt > 0 ? (
              <G transform={`rotate(${wind.dir} 40 40)`}>
                <Path d="M40 10 L40 60" stroke={Colors.warning} strokeWidth={5} strokeLinecap="round" />
                <Path d="M31 50 L40 64 L49 50" fill="none" stroke={Colors.warning} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
              </G>
            ) : <Circle cx={40} cy={44} r={6} fill={wind.kt > 0 ? Colors.warning : '#4A6E90'} />}
          </Svg>
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={st.label}>WIND</Text>
              {wxBusy ? <ActivityIndicator size="small" color={Colors.primary} /> : (
                <Text numberOfLines={1} style={[st.wxChip, edited || !metar ? { color: Colors.warning, backgroundColor: Colors.warning + '24' } : { color: Colors.success, backgroundColor: Colors.success + '24' }]}>
                  {edited ? 'EDITED' : metar ? `METAR ${metar.station}` : 'NO METAR'}
                </Text>
              )}
              <View style={{ flex: 1 }} />
              {edited && metar ? (
                <TouchableOpacity onPress={resetWind} hitSlop={8} accessibilityRole="button"><Text style={{ color: Colors.primary, fontSize: 11.5, fontWeight: '700' }}>Reset</Text></TouchableOpacity>
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <View style={st.stepper}>
                <TouchableOpacity onPress={() => setDir(-10)} style={st.stepBtn} accessibilityLabel="Wind direction minus 10"><Text style={st.stepMinus}>−</Text></TouchableOpacity>
                <Text style={st.stepVal}>{wind.dir == null ? 'VRB' : `${String(Math.round(wind.dir) || 360).padStart(3, '0')}°`}</Text>
                <TouchableOpacity onPress={() => setDir(10)} style={st.stepBtn} accessibilityLabel="Wind direction plus 10"><Text style={st.stepPlus}>+</Text></TouchableOpacity>
              </View>
              <View style={st.stepper}>
                <TouchableOpacity onPress={() => setKt(-1)} style={st.stepBtn} accessibilityLabel="Wind speed minus 1"><Text style={st.stepMinus}>−</Text></TouchableOpacity>
                <Text style={st.stepVal}>{Math.round(wind.kt)} kt</Text>
                <TouchableOpacity onPress={() => setKt(1)} style={st.stepBtn} accessibilityLabel="Wind speed plus 1"><Text style={st.stepPlus}>+</Text></TouchableOpacity>
              </View>
            </View>
          </View>
        </View>

        {/* Bränsle */}
        {ac && onBoard != null ? (
          <View style={{ gap: 7, zIndex: 5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[st.label, { flex: 1 }]}>{timeOnly ? 'ENDURANCE' : 'FUEL'}</Text>
              {!timeOnly && (
                <TouchableOpacity onPress={() => { tap(); setUnitOpen((o) => !o); }} accessibilityRole="button" accessibilityLabel={`Fuel unit ${unit}`} accessibilityState={{ expanded: unitOpen }} style={st.unitBtn}>
                  <Text style={{ fontFamily: MONO, fontSize: 11, fontWeight: '800', color: '#7FE6F5' }}>{unit}</Text>
                  <Ionicons name={unitOpen ? 'chevron-up' : 'chevron-down'} size={11} color="#7FE6F5" />
                </TouchableOpacity>
              )}
            </View>
            {unitOpen && !timeOnly && (
              <View style={st.unitMenu}>
                {FUEL_UNITS.map((u) => (
                  <TouchableOpacity key={u.key} onPress={() => { tap(); setUnit(u.key); setUnitOpen(false); }} accessibilityRole="button" accessibilityState={{ selected: unit === u.key }}
                    style={[st.unitOpt, unit === u.key && { backgroundColor: Colors.primary + '29' }]}>
                    <Text style={{ flex: 1, color: unit === u.key ? '#7FE6F5' : '#C9DBEA', fontSize: 12.5, fontWeight: '600' }}>{u.name}</Text>
                    <Text style={{ fontFamily: MONO, fontSize: 11, fontWeight: '800', color: unit === u.key ? '#7FE6F5' : '#9DB4CC' }}>{u.key}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {/* Stapeln: cyan = ombord, gul = reserven du vill landa med */}
            <View style={st.bar}>
              <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, (onBoard / ac.fuel) * 100)}%`, backgroundColor: Colors.primary }} />
              <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, ((ac.burn * reserve / 60) / ac.fuel) * 100)}%`, backgroundColor: Colors.warning }} />
            </View>
            <View>
              <View style={st.sliderHead}>
                <Text style={st.sliderLbl}>{timeOnly ? 'Time in the tank' : 'On board'}</Text>
                <TouchableOpacity onPress={() => { tap(); setOnBoard(ac.fuel); }} style={st.fullBtn} accessibilityRole="button"><Text style={st.fullTxt}>FULL</Text></TouchableOpacity>
                <Text style={[st.sliderVal, { color: Colors.primary }]}>{fmtF(onBoard)}</Text>
              </View>
              <Slider value={onBoard} minimumValue={0} maximumValue={ac.fuel} step={timeOnly ? 5 : Math.max(1, Math.round(ac.fuel / 200))} onValueChange={setOnBoard}
                minimumTrackTintColor={Colors.primary} maximumTrackTintColor="rgba(127,168,200,0.25)" thumbTintColor="#FFFFFF" accessibilityLabel="Fuel on board" />
            </View>
            <View>
              <View style={st.sliderHead}>
                <Text style={st.sliderLbl}>Min at landing</Text>
                <Text style={[st.sliderVal, { color: Colors.warning }]}>{reserve} min{timeOnly ? '' : ` · ${fmtF(ac.burn * reserve / 60)}`}</Text>
              </View>
              <Slider value={reserve} minimumValue={0} maximumValue={90} step={5} onValueChange={setReserve}
                minimumTrackTintColor={Colors.warning} maximumTrackTintColor="rgba(127,168,200,0.25)" thumbTintColor="#FFFFFF" accessibilityLabel="Minimum fuel at landing in minutes" />
            </View>
          </View>
        ) : null}

        {/* Räckvidd + Find */}
        <View style={st.foot}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontFamily: MONO, fontSize: 22, fontWeight: '800', color: '#fff' }}>
              {calc ? (Math.round(calc.lo) === Math.round(calc.hi) ? Math.round(calc.lo) : `${Math.round(calc.lo)}–${Math.round(calc.hi)}`) : '–'}
              <Text style={{ fontSize: 10.5, color: Colors.primary }}> NM</Text>
            </Text>
            <Text style={st.sub} numberOfLines={1}>
              {calc ? `${wind.kt > 0 && wind.dir != null ? 'UPWIND · DOWNWIND' : wind.kt > 0 ? 'VARIABLE WIND' : 'NO WIND'} · ${fmtHM(calc.usableH)} H` : origin ? 'PICK AN AIRCRAFT' : 'FINDING YOUR POSITION'}
            </Text>
          </View>
          <TouchableOpacity onPress={find} disabled={!setup || !calc || calc.usableH <= 0} activeOpacity={0.85} accessibilityRole="button"
            style={[st.findBtn, (!setup || !calc || calc.usableH <= 0) && { opacity: 0.4 }]}>
            <Text style={{ color: '#06101E', fontSize: 15, fontWeight: '800' }}>Find</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </ReachGlass>
  );
}

const st = StyleSheet.create({
  from: { height: 36, paddingHorizontal: 9, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.05)', flexDirection: 'row', alignItems: 'center', gap: 6 },
  meDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#2F80FF', borderWidth: 2, borderColor: '#fff' },
  acTrack: { flexGrow: 1, gap: 2, padding: 2, borderRadius: 10, backgroundColor: 'rgba(6,16,30,0.45)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  acBtn: { minWidth: 62, height: 30, paddingHorizontal: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  acLine: { marginTop: -4, fontFamily: MONO, fontSize: 9.5, fontWeight: '700', color: '#7FA8C8' },
  searchBox: { borderRadius: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(6,16,30,0.55)', overflow: 'hidden' },
  hit: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 10, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  windBox: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  label: { fontFamily: MONO, fontSize: 8.5, fontWeight: '800', letterSpacing: 1.1, color: '#7FA8C8' },
  wxChip: { flexShrink: 1, fontFamily: MONO, fontSize: 9, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 5, overflow: 'hidden' },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 32, borderRadius: 8, backgroundColor: 'rgba(6,16,30,0.45)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  stepBtn: { width: 32, height: '100%', alignItems: 'center', justifyContent: 'center' },
  stepMinus: { color: '#9DB4CC', fontSize: 17, fontWeight: '700' },
  stepPlus: { color: Colors.primary, fontSize: 17, fontWeight: '700' },
  stepVal: { flex: 1, textAlign: 'center', fontFamily: MONO, fontSize: 12.5, fontWeight: '800', color: '#fff' },
  unitBtn: { height: 26, paddingHorizontal: 9, borderRadius: 7, borderWidth: 1, borderColor: Colors.primary + '80', backgroundColor: Colors.primary + '1F', flexDirection: 'row', alignItems: 'center', gap: 5 },
  unitMenu: { borderRadius: 10, padding: 4, backgroundColor: 'rgba(6,16,30,0.75)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  unitOpt: { flexDirection: 'row', alignItems: 'center', height: 34, paddingHorizontal: 10, borderRadius: 7 },
  bar: { height: 10, borderRadius: 5, backgroundColor: 'rgba(127,168,200,0.16)', overflow: 'hidden' },
  sliderHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sliderLbl: { flex: 1, color: '#C9DBEA', fontSize: 11.5 },
  sliderVal: { minWidth: 70, textAlign: 'right', fontFamily: MONO, fontSize: 12.5, fontWeight: '800' },
  fullBtn: { height: 20, paddingHorizontal: 7, borderRadius: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.05)', justifyContent: 'center' },
  fullTxt: { fontFamily: MONO, fontSize: 9.5, fontWeight: '700', color: '#9DB4CC' },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  sub: { fontFamily: MONO, fontSize: 9.5, fontWeight: '700', color: '#9DB4CC' },
  findBtn: { height: 44, paddingHorizontal: 26, borderRadius: 12, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
});
