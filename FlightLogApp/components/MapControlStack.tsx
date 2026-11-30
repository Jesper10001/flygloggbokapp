// Kartknapparna nere till höger på Global map, i Apple Kartor-stil (design 2026-11-18, artifact
// BZeSBM6qZVe53pHAoznFhd): kompass överst (bara när kartan är vriden; tryck = norr uppåt), News som egen
// rund knapp, och en kapsel med kartlager och min position (Apples pil; fylld cyan när kartan står på dig).
// Kartlagret (design C, 2026-11-29, artifact 8gEM7eRZCnXSFoDSFEcnx4): lagerknappen fäller ut en väljare
// till vänster, "MAP STYLE" med Satellite och Dark map som små kartbilder av samma plats i två stilar.
import { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated, ActivityIndicator, type ViewStyle, type StyleProp } from 'react-native';
import Svg, { Path, G, Rect, Ellipse, Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';
import { Colors } from '../constants/colors';

const GLASS = 'rgba(28,34,46,0.86)';

function Compass({ heading }: { heading: number }) {
  return (
    <Svg width={44} height={44} viewBox="0 0 44 44" style={{ transform: [{ rotate: `${-heading}deg` }] }}>
      <G stroke="rgba(255,255,255,0.55)" strokeWidth={1.2} strokeLinecap="round">
        <Path d="M22 4.5v3" /><Path d="M39.5 22h-3" /><Path d="M22 39.5v-3" /><Path d="M4.5 22h3" />
        <Path d="M34.4 9.6l-1.6 1.6" /><Path d="M34.4 34.4l-1.6-1.6" /><Path d="M9.6 34.4l1.6-1.6" /><Path d="M9.6 9.6l1.6 1.6" />
      </G>
      <Path d="M22 3.2l3 4.6h-6z" fill="#FF453A" />
      <SvgText x={22} y={27.5} textAnchor="middle" fontSize={15} fontWeight="600" fill="#FFFFFF">N</SvgText>
    </Svg>
  );
}

function NewsIcon() {
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={1.8} strokeLinejoin="round">
      <Path d="M4 5h13v14H6a2 2 0 0 1-2-2V5z" /><Path d="M17 9h3v8a2 2 0 0 1-2 2" /><Path d="M7 9h7M7 12.5h7M7 16h4" />
    </Svg>
  );
}

// Tre staplade lager, det översta i cyan.
function LayersIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M3.5 16 L12 20.5 L20.5 16" stroke="#FFFFFF" strokeOpacity={0.5} />
      <Path d="M3.5 12 L12 16.5 L20.5 12" stroke="#FFFFFF" />
      <Path d="M12 3.5 L20.5 8 L12 12.5 L3.5 8 Z" stroke={Colors.primary} fill="rgba(0,200,232,0.22)" />
    </Svg>
  );
}

// Samma plats i båda kartbilderna (kust, ö, motorväg, flygplatsens bana) så man ser att det är samma karta i två stilar.
const LAND = 'M0 0 H44 V12 C38 13 35 17 31 18 C27 19 26 23 22 25 C18 27 17 32 13 34 C9 36 5 35 0 38 Z';
const COAST = 'M44 12 C38 13 35 17 31 18 C27 19 26 23 22 25 C18 27 17 32 13 34 C9 36 5 35 0 38';
const ISLAND = 'M33 31 C35 29.5 38 30 38.5 32 C38.8 34 36.5 35.2 34.5 34.6 C32.8 34 32 32.4 33 31 Z';
const PARK = 'M3 5 C7 2 13 3 14 7 C15 11 10 13 6 12 C2 11 1 8 3 5 Z';
const MOTORWAY = 'M0 28 C7 24 12 17 17 12 C21 8 26 5 31 0';
const RUNWAY = 'M25 13 L35 8';

function SatelliteThumb({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Defs>
        <LinearGradient id="mcsSea" x1="1" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor="#0B2A4D" /><Stop offset="1" stopColor="#2D79A8" />
        </LinearGradient>
        <LinearGradient id="mcsLand" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#6E8A45" /><Stop offset="1" stopColor="#4D6B33" />
        </LinearGradient>
      </Defs>
      <Rect width={44} height={44} fill="url(#mcsSea)" />
      <Path d={COAST} fill="none" stroke="#4FA3C4" strokeWidth={3.4} strokeOpacity={0.45} />
      <Path d={LAND} fill="url(#mcsLand)" />
      <Path d={ISLAND} fill="#5E7C3D" stroke="#D9C995" strokeWidth={0.6} />
      <Path d={PARK} fill="#3B5729" />
      <Path d="M17 1 C22 0 27 2 26 5 C25 8 20 8 18 6 Z" fill="#9A8656" fillOpacity={0.85} />
      <Path d="M4 18 C7 16 10 17 10 20 C10 23 7 24 4.5 22.5 Z" fill="#8C7B4E" fillOpacity={0.7} />
      <Path d={COAST} fill="none" stroke="#D9C995" strokeWidth={0.8} />
      <Path d={MOTORWAY} fill="none" stroke="#F4E3A1" strokeWidth={0.9} strokeOpacity={0.6} />
      <Path d={RUNWAY} stroke="#BDB7A6" strokeWidth={1.8} strokeLinecap="round" strokeOpacity={0.9} />
      <Ellipse cx={34} cy={25} rx={6} ry={2.2} fill="#FFFFFF" fillOpacity={0.28} />
      <Ellipse cx={31} cy={26.3} rx={4} ry={1.6} fill="#FFFFFF" fillOpacity={0.3} />
      <Ellipse cx={13} cy={40} rx={5} ry={1.8} fill="#FFFFFF" fillOpacity={0.22} />
    </Svg>
  );
}

function DarkMapThumb({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Rect width={44} height={44} fill="#121B28" />
      <Path d={LAND} fill="#252E3B" />
      <Path d={ISLAND} fill="#252E3B" />
      <Path d={PARK} fill="#21362E" />
      <Path d="M17 12 C17 18 15 24 13 32" fill="none" stroke="#364457" strokeWidth={0.9} />
      <Path d="M0 11 C5 11 10 14 13 18" fill="none" stroke="#364457" strokeWidth={0.9} />
      <Path d={MOTORWAY} fill="none" stroke="#7C6236" strokeWidth={1.8} strokeLinecap="round" />
      <Path d="M23.5 11 L33.5 6 L36.5 11.5 L26.5 16.5 Z" fill="#2F3A49" />
      <Path d={RUNWAY} stroke="#A3AFBF" strokeWidth={2} strokeLinecap="round" />
      <Path d="M27 15.2 L35.6 10.9" stroke="#4A576A" strokeWidth={0.8} strokeLinecap="round" />
    </Svg>
  );
}

function CheckIcon() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={Colors.primary} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12l5 5 9-10" />
    </Svg>
  );
}

// Väljaren till vänster om lagerknappen. Tonar in och glider ett par punkter åt vänster.
// lift = hur högt botten ligger över radens botten (Global map: 50, i höjd med lagerknappen ovanför pilen).
function LayerChooser({ satellite, onPick, lift = 0 }: { satellite: boolean; onPick: (satellite: boolean) => void; lift?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(a, { toValue: 1, duration: 160, useNativeDriver: true }).start(); }, [a]);
  const opts = [
    { sat: true, label: 'Satellite', Thumb: SatelliteThumb },
    { sat: false, label: 'Dark map', Thumb: DarkMapThumb },
  ];
  return (
    <Animated.View accessibilityRole="radiogroup" accessibilityLabel="Map style"
      style={[s.chooser, { marginBottom: lift, opacity: a, transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
      <Text style={s.chooserHead}>MAP STYLE</Text>
      {opts.map(({ sat, label, Thumb }) => {
        const on = sat === satellite;
        return (
          <TouchableOpacity key={label} onPress={() => onPick(sat)} activeOpacity={0.75} style={[s.opt, on && s.optOn]}
            accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: on }}>
            <View style={[s.thumb, on && s.thumbOn]}><Thumb size={on ? 40 : 42} /></View>
            <Text style={[s.optTxt, on && s.optTxtOn]}>{label}</Text>
            <View style={s.check}>{on ? <CheckIcon /> : null}</View>
          </TouchableOpacity>
        );
      })}
    </Animated.View>
  );
}

function ArrowIcon({ active, off }: { active: boolean; off: boolean }) {
  const c = off ? 'rgba(255,255,255,0.4)' : active ? Colors.primary : '#FFFFFF';
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill={active ? c : 'none'} stroke={c} strokeWidth={1.8} strokeLinejoin="round">
      <Path d="M20.5 3.5L3.8 10.6l7.1 2.5 2.5 7.1z" />
    </Svg>
  );
}

// Kartstilsknappen utan kapsel (Visited airports, 2026-11-30): rund glasknapp med lagerikonen och samma
// väljare som Global map, utfälld till vänster med botten i höjd med knappen.
export function MapStyleButton({ style, satellite, open, onOpen, onPick }: {
  style?: StyleProp<ViewStyle>;
  satellite: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  onPick: (satellite: boolean) => void;
}) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }, style]} pointerEvents="box-none">
      {open ? <LayerChooser satellite={satellite} onPick={onPick} /> : null}
      <TouchableOpacity onPress={() => onOpen(!open)} activeOpacity={0.8} style={[s.round, open && s.capsuleOpen]} accessibilityRole="button"
        accessibilityLabel={`Map style: ${satellite ? 'satellite' : 'dark map'}`} accessibilityState={{ expanded: open }}>
        <LayersIcon />
      </TouchableOpacity>
    </View>
  );
}

export function MapControlStack({ style, heading, onNorth, onNews, satellite, layersOpen, onLayersOpen, onPickLayer, meActive, meBusy, locOff, onMe, onOpenSettings }: {
  style?: StyleProp<ViewStyle>;
  heading: number;          // kartans vridning i grader
  onNorth: () => void;
  onNews?: () => void;      // utan = ingen News-knapp här (Global map: News ligger i filterraden, 2026-11-29)
  satellite: boolean;
  layersOpen: boolean;      // väljaren utfälld (styrs av kartan så den kan stängas när man drar i kartan)
  onLayersOpen: (open: boolean) => void;
  onPickLayer: (satellite: boolean) => void;
  meActive: boolean;
  meBusy: boolean;
  locOff: boolean;          // platstjänster nekade → ruta med "Open Settings"
  onMe: () => void;
  onOpenSettings: () => void;
}) {
  const h = ((heading % 360) + 360) % 360;
  const turned = h > 2 && h < 358;
  // Kompassen tonar in/ut i stället för att hoppa.
  const fade = useRef(new Animated.Value(turned ? 1 : 0)).current;
  useEffect(() => { Animated.timing(fade, { toValue: turned ? 1 : 0, duration: 220, useNativeDriver: true }).start(); }, [turned, fade]);

  return (
    <View style={[{ alignItems: 'flex-end', gap: 10 }, style]} pointerEvents="box-none">
      {locOff && (
        <View style={s.toast}>
          <Text style={s.toastTxt}>Location is off for Blades.</Text>
          <TouchableOpacity onPress={onOpenSettings} hitSlop={8} accessibilityRole="button">
            <Text style={s.toastLink}>Open Settings</Text>
          </TouchableOpacity>
        </View>
      )}
      <View style={{ alignItems: 'flex-end', gap: 10 }} pointerEvents="box-none">
        <Animated.View style={{ opacity: fade, transform: [{ scale: fade.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }} pointerEvents={turned ? 'auto' : 'none'}>
          <TouchableOpacity onPress={onNorth} activeOpacity={0.8} style={s.round} accessibilityRole="button" accessibilityLabel="Turn map to north">
            <Compass heading={h} />
          </TouchableOpacity>
        </Animated.View>
        {onNews ? (
          <TouchableOpacity onPress={onNews} activeOpacity={0.8} style={s.round} accessibilityRole="button" accessibilityLabel="News">
            <NewsIcon />
          </TouchableOpacity>
        ) : null}
        {/* Väljaren ligger i samma rad som kapseln (inte utanför dess ram), så tryck når den även på Android. */}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }} pointerEvents="box-none">
          {layersOpen ? <LayerChooser satellite={satellite} onPick={onPickLayer} lift={50} /> : null}
          <View style={[s.capsule, layersOpen && s.capsuleOpen]}>
            <TouchableOpacity onPress={() => onLayersOpen(!layersOpen)} activeOpacity={0.7} style={s.cell} accessibilityRole="button"
              accessibilityLabel={`Map style: ${satellite ? 'satellite' : 'dark map'}`} accessibilityState={{ expanded: layersOpen }}>
              <LayersIcon />
            </TouchableOpacity>
            <View style={s.divider} />
            <TouchableOpacity onPress={onMe} activeOpacity={0.7} style={s.cell} accessibilityRole="button"
              accessibilityLabel="Show my position" accessibilityState={{ selected: meActive, busy: meBusy }}>
              {meBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <ArrowIcon active={meActive} off={locOff} />}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  capsule: { width: 48, borderRadius: 24, backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)',
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  cell: { height: 50, alignItems: 'center', justifyContent: 'center' },
  capsuleOpen: { borderColor: Colors.primary },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 9, backgroundColor: 'rgba(255,255,255,0.25)' },
  chooser: { padding: 8, gap: 4, borderRadius: 16, backgroundColor: 'rgba(28,34,46,0.92)',
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)',
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  chooserHead: { color: '#8FA3B8', fontSize: 9, fontWeight: '800', letterSpacing: 1, paddingHorizontal: 4, paddingTop: 2, paddingBottom: 4 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 4, borderRadius: 12 },
  optOn: { backgroundColor: 'rgba(0,200,232,0.12)' },
  thumb: { width: 44, height: 44, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  thumbOn: { borderWidth: 2, borderColor: Colors.primary },
  optTxt: { width: 62, color: '#C9DBEA', fontSize: 12.5, fontWeight: '700' },
  optTxtOn: { color: '#FFFFFF', fontWeight: '800' },
  check: { width: 14, height: 14 },
  toast: { maxWidth: 260, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 14,
    backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)' },
  toastTxt: { color: '#FFFFFF', fontSize: 12.5, flexShrink: 1 },
  toastLink: { color: Colors.primary, fontSize: 12.5, fontWeight: '700' },
});
