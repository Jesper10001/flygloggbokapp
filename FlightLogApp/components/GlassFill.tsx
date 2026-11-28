// Glasyta bakom en knapp (dashboardens knapprad: skanna · Log flight · böcker), samma glas som flikraden
// (GlassTabBar): iOS 26 → riktig Liquid Glass (expo-glass-effect), annars systemets blur med en ljus kant och
// en svag spegling överst. Läggs först i knappen; knappen själv har ingen bakgrund eller ram.
import { View, StyleSheet, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { canUseLiquidGlass } from '../utils/liquidGlass';

export function GlassFill({ radius }: { radius: number }) {
  // "clear" i stället för "regular" (regular blev nästan svart på den mörka navyn), med en navy ton så att ljusheten
  // ligger nära flight cards (ren clear blev för ljus), och en svag ljus kant.
  if (canUseLiquidGlass()) {
    const { GlassView } = require('expo-glass-effect');
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <GlassView glassEffectStyle="clear" colorScheme="dark" tintColor="rgba(16,44,70,0.55)"
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />
        <View style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(255,255,255,0.14)' }]} />
      </View>
    );
  }
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      {/* Android: ingen systemblur → tätare navy-ton under speglingen (2026-11-28) */}
      {Platform.OS === 'android' ? null : <BlurView tint="systemUltraThinMaterialDark" intensity={50} style={StyleSheet.absoluteFill} />}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: Platform.OS === 'android' ? 'rgba(16,44,70,0.78)' : 'rgba(16,44,70,0.45)' }]} />
      <LinearGradient colors={['rgba(255,255,255,0.18)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0.08)']} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(255,255,255,0.22)' }]} />
      <View style={{ position: 'absolute', left: radius * 0.6, right: radius * 0.6, top: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.35)' }} />
    </View>
  );
}
