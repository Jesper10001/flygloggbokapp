// "Adjust ring" i Dev scan logbook (2026-12-01, skiss: artifact FafzqYaUMsiRDeVCFJSh2i, tavlan Dev-adjust): fotot
// runt cellen stort, Blades ring streckad och användarens ring heldragen med handtag i hörnen. Dra ringen till
// cellen, dra i ett hörn för storleken. Save ring sparar rutan i fotots koordinater (0–1), så att rapporten visar
// exakt var ringen skulle ha suttit. Ett lager i helskärmen (LogbookCrossRef), ingen egen Modal.

import { useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, PanResponder, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/colors';
import type { Rect } from '../../services/scanGeometry';

type Corner = 'tl' | 'tr' | 'bl' | 'br';
const MIN = 0.004;          // minsta storlek (andel av fotot)
const HANDLE = 30;          // handtagens yta (pt)

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** Utsnittet runt ringen som fyller ytan: ungefär fem cellbredder och fem cellhöjder, i fotots proportioner. */
export function cropAround(r: Rect, photoW: number, photoH: number, areaW: number, areaH: number) {
  const wantW = clamp(r.w * 5, 0.08, 1), wantH = clamp(r.h * 5, 0.06, 1);
  const scale = Math.min(areaW / (wantW * photoW), areaH / (wantH * photoH));
  const cw = Math.min(1, areaW / (scale * photoW)), ch = Math.min(1, areaH / (scale * photoH));
  const cx = clamp(r.x + r.w / 2 - cw / 2, 0, 1 - cw), cy = clamp(r.y + r.h / 2 - ch / 2, 0, 1 - ch);
  return { x: cx, y: cy, w: cw, h: ch, scale };
}

/** En dragning (i pt) av hela ringen eller ett hörn → ny ruta i fotots andelar. */
export function dragRect(start: Rect, part: 'body' | Corner, dxN: number, dyN: number): Rect {
  let { x, y, w, h } = start;
  if (part === 'body') return { x: clamp(x + dxN, 0, 1 - w), y: clamp(y + dyN, 0, 1 - h), w, h };
  let x2 = x + w, y2 = y + h;
  if (part === 'tl' || part === 'bl') x = clamp(x + dxN, 0, x2 - MIN);
  if (part === 'tr' || part === 'br') x2 = clamp(x2 + dxN, x + MIN, 1);
  if (part === 'tl' || part === 'tr') y = clamp(y + dyN, 0, y2 - MIN);
  if (part === 'bl' || part === 'br') y2 = clamp(y2 + dyN, y + MIN, 1);
  return { x, y, w: x2 - x, h: y2 - y };
}

export function RingAdjuster(p: {
  photo: { uri: string; width: number; height: number };
  blades: Rect;                 // Blades ring
  start: Rect;                  // ringen man börjar med (en tidigare justering, annars Blades)
  where: string;                // "Page 70 left · Row 1 of 12 · Registration"
  insets: { top: number; left: number; right: number; bottom: number };
  onCancel: () => void;
  onSave: (r: Rect) => void;
}) {
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const [rect, setRect] = useState<Rect>(p.start);
  const rectRef = useRef(rect);
  rectRef.current = rect;
  const W = p.photo.width, H = p.photo.height;
  // Utsnittet räknas en gång (på Blades ring), så att bilden står still medan man drar.
  const crop = useMemo(() => (area ? cropAround(p.blades, W, H, area.w, area.h) : null), [area, p.blades, W, H]);
  const cropRef = useRef(crop);
  cropRef.current = crop;

  const responder = (part: 'body' | Corner) => {
    let from: Rect = rectRef.current;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { from = rectRef.current; },
      onPanResponderMove: (_e, g) => {
        const c = cropRef.current;
        if (!c) return;
        setRect(dragRect(from, part, g.dx / (W * c.scale), g.dy / (H * c.scale)));
      },
    });
  };
  const pans = useRef({ body: responder('body'), tl: responder('tl'), tr: responder('tr'), bl: responder('bl'), br: responder('br') }).current;

  const view = (r: Rect) => (crop ? {
    left: (r.x - crop.x) * W * crop.scale, top: (r.y - crop.y) * H * crop.scale,
    width: r.w * W * crop.scale, height: r.h * H * crop.scale,
  } : null);
  const v = view(rect), b = view(p.blades);
  const handle = (corner: Corner) => {
    if (!v) return null;
    const left = (corner === 'tl' || corner === 'bl' ? v.left : v.left + v.width) - HANDLE / 2;
    const top = (corner === 'tl' || corner === 'tr' ? v.top : v.top + v.height) - HANDLE / 2;
    return (
      <View key={corner} {...pans[corner].panHandlers} style={[s.handleHit, { left, top }]} accessibilityLabel={`Resize from the ${corner.includes('t') ? 'top' : 'bottom'} ${corner.includes('l') ? 'left' : 'right'} corner`}>
        <View style={s.handle} />
      </View>
    );
  };
  const onArea = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) setArea((a) => (a && Math.abs(a.w - width) < 0.5 && Math.abs(a.h - height) < 0.5 ? a : { w: width, h: height }));
  };

  return (
    <View style={s.root}>
      <View style={[s.top, { paddingLeft: p.insets.left + 16, paddingRight: p.insets.right + 16, paddingTop: Math.max(8, p.insets.top) }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.eyebrow}>ADJUST THE RING · DEV SCAN</Text>
          <Text style={s.where} numberOfLines={1}>{p.where}</Text>
        </View>
        <TouchableOpacity onPress={() => setRect(p.blades)} style={s.textBtn} accessibilityRole="button" accessibilityHint="Puts Blades' ring back">
          <Text style={s.textBtnText}>Reset</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={p.onCancel} style={s.outlineBtn} accessibilityRole="button">
          <Text style={s.outlineBtnText}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => p.onSave(rect)} style={s.saveBtn} accessibilityRole="button">
          <Text style={s.saveBtnText}>Save ring</Text>
        </TouchableOpacity>
      </View>

      <View style={[s.area, { marginLeft: p.insets.left + 16, marginRight: p.insets.right + 16 }]} onLayout={onArea}
        accessibilityLabel="The photo around the cell. Drag the ring onto the cell and pull a corner to resize it.">
        {crop && (
          <Image source={{ uri: p.photo.uri }} style={{ position: 'absolute', width: W * crop.scale, height: H * crop.scale, left: -crop.x * W * crop.scale, top: -crop.y * H * crop.scale }} />
        )}
        {b && <View pointerEvents="none" style={[s.bladesRing, b]} />}
        {v && (
          <View {...pans.body.panHandlers} style={[s.ring, v]} accessibilityLabel="Your ring. Drag to move it.">
            <View style={s.grip} pointerEvents="none"><Ionicons name="move" size={13} color="#FFFFFF" /></View>
          </View>
        )}
        {(['tl', 'tr', 'bl', 'br'] as Corner[]).map(handle)}
      </View>

      <View style={[s.foot, { paddingLeft: p.insets.left + 16, paddingRight: p.insets.right + 16, paddingBottom: Math.max(8, p.insets.bottom) }]}>
        <View style={s.legend}><View style={[s.legendBox, s.legendDashed]} /><Text style={s.legendText}>Blades' ring</Text></View>
        <View style={s.legend}><View style={[s.legendBox, s.legendSolid]} /><Text style={s.legendText}>Where the cell really is</Text></View>
        <Text style={s.hint} numberOfLines={1}>Drag the ring onto the cell. Pull a corner to resize.</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: Colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 8, backgroundColor: '#0F1E3A', borderBottomWidth: 1, borderBottomColor: Colors.cardBorder },
  eyebrow: { color: Colors.primary, fontSize: 9.5, fontWeight: '800', letterSpacing: 1.3 },
  where: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  textBtn: { height: 36, paddingHorizontal: 10, justifyContent: 'center' },
  textBtnText: { color: Colors.textSecondary, fontSize: 14, fontWeight: '700' },
  outlineBtn: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: Colors.cardBorder, justifyContent: 'center' },
  outlineBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  saveBtn: { height: 36, paddingHorizontal: 18, borderRadius: 18, backgroundColor: Colors.primary, justifyContent: 'center' },
  saveBtnText: { color: '#0A1628', fontSize: 14, fontWeight: '800' },
  area: { flex: 1, marginTop: 8, borderRadius: 12, overflow: 'hidden', backgroundColor: '#E2DAC6' },
  bladesRing: { position: 'absolute', borderWidth: 2.5, borderStyle: 'dashed', borderColor: 'rgba(40,40,50,0.75)', borderRadius: 6 },
  ring: { position: 'absolute', borderWidth: 3, borderColor: Colors.danger, borderRadius: 6, backgroundColor: 'rgba(198,47,62,0.07)', alignItems: 'center', justifyContent: 'flex-end' },
  grip: { marginBottom: -11, height: 20, minWidth: 30, paddingHorizontal: 6, borderRadius: 10, backgroundColor: Colors.danger, alignItems: 'center', justifyContent: 'center' },
  handleHit: { position: 'absolute', width: HANDLE, height: HANDLE, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: Colors.danger },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 8 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBox: { width: 24, height: 13, borderRadius: 3 },
  legendDashed: { borderWidth: 2, borderStyle: 'dashed', borderColor: '#B9CCDD' },
  legendSolid: { borderWidth: 2.5, borderColor: Colors.danger },
  legendText: { color: Colors.textSecondary, fontSize: 12.5 },
  hint: { flex: 1, textAlign: 'right', color: Colors.textMuted, fontSize: 12.5 },
});
