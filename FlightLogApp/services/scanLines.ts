// Ringen på bokens tryckta linjer (2026-12-01, Dev scan-rapport 4). Ringen satt på rätt cell men lite fel i sidled:
// Claudes kolumngränser i läsningen ligger 0,4–1,3 % av fotots bredd fel, åt olika håll i olika foton, så ingen fast
// rättelse hjälper. Här mäts de lodräta linjerna i fotot runt cellen: en remsa över cellens rad och raderna närmast
// (tre tabellrader). En tryckt linje är en smal mörk strimma i alla tre raderna; handstil står sällan på samma ställe
// i tre rader. Ringen läggs mellan de två linjer som passar cellens bredd (±20–25 %, Claudes bredder stämmer); finns
// bara en tydlig linje och inget i den andra kantens fönster flyttas ringen efter den. Syns inga linjer (skugga,
// suddigt foto) eller finns två lika bra svar står ringen kvar där den var. Allt på telefonen, inga coins.
// Det rena (avkodning, profil, kanterna) testas i scripts/test-scan-lines.cjs.

import * as ImageManipulator from 'expo-image-manipulator';
import * as UPNGNs from '@pdf-lib/upng';
import type { PageGrid, Rect } from './scanGeometry';
import { rowBand } from './scanGeometry';

export interface Gray { w: number; h: number; px: Uint8Array }   // ljushet 0–255, rad för rad
export interface EdgeFit { left: number; right: number; how: 'pair' | 'left' | 'right'; fl: number; fr: number }
/** Vad linjesökningen gjorde: dx = hur långt ringens mitt flyttades, dw = ny bredd, båda i cellbredder. */
export interface SnapInfo { how: 'pair' | 'left' | 'right' | 'none'; dx: number; dw: number }

const MIN_LINE = 0.4;      // andel av raderna (i den mellersta av de tre tabellraderna) där en linje syns
const STRONG_LINE = 0.7;   // en ensam linje måste synas så här tydligt
const WINDOW = 0.4;        // hur långt (cellbredder) från Claudes kant linjen får ligga
const MAX_SINGLE = 0.3;    // en ensam linje flyttar ringen högst så här långt
const MAX_CROP_W = 600;    // remsans största bredd i punkter

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LUT = (() => {
  const t = new Int16Array(256).fill(-1);
  for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i;
  t['-'.charCodeAt(0)] = 62; t['_'.charCodeAt(0)] = 63;
  return t;
})();

/** Base64 → bytes (utan atob, som inte finns överallt). */
export function b64ToBytes(s: string): Uint8Array {
  const out = new Uint8Array(Math.ceil((s.length * 3) / 4));
  let o = 0, buf = 0, bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = LUT[s.charCodeAt(i) & 255];
    if (v < 0) continue;                       // '=', radbrytningar
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 255; buf &= (1 << bits) - 1; }
  }
  return out.subarray(0, o);
}

// UPNG (finns redan i appen via pdf-lib): modulen själv eller dess default, beroende på hur paketet laddas.
const upngLib = (): any => {
  const m: any = UPNGNs;
  return m?.decode ? m : m?.default?.decode ? m.default : m?.default?.default ?? m;
};

/** En PNG (base64) → gråskala. Genomskinligt räknas som vitt papper. Null om bilden inte går att läsa. */
export function pngToGray(b64: string, upng: any = upngLib()): Gray | null {
  try {
    const bytes = b64ToBytes(b64);
    const img = upng.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const rgba = new Uint8Array(upng.toRGBA8(img)[0]);
    const w = img.width, h = img.height;
    if (!(w > 0 && h > 0) || rgba.length < w * h * 4) return null;
    const px = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < w * h; i++, j += 4) {
      const a = rgba[j + 3] / 255;
      px[i] = Math.round((0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]) * a + 255 * (1 - a));
    }
    return { w, h, px };
  } catch {
    return null;
  }
}

/**
 * Per x: hur stor del av raderna i banden där x är en smal mörk lodrät strimma — mörkare än papperet k punkter åt
 * båda hållen (±1 punkt för en lätt lutande linje). Med tre band räknas det mellersta värdet: en linje syns i alla
 * tre, en bokstav sällan i mer än ett.
 */
export function lineProfile(g: Gray, bands: Array<[number, number]>, k: number): Float32Array {
  const { w, h, px } = g;
  const zero = new Float32Array(w);
  if (w < 2 * k + 3 || !bands.length) return zero;
  let noise = 0, nn = 0;
  for (let y = 0; y < h; y += 2) for (let x = 1; x < w; x += 2) { noise += Math.abs(px[y * w + x] - px[y * w + x - 1]); nn++; }
  const T = Math.max(10, (nn ? noise / nn : 0) * 4);
  const per: Float32Array[] = [];
  for (const [a, b] of bands) {
    const y0 = Math.max(0, Math.floor(a)), y1 = Math.min(h, Math.ceil(b));
    if (y1 - y0 < 3) continue;
    const cnt = new Float32Array(w);
    for (let y = y0; y < y1; y++) {
      const o = y * w;
      for (let x = k + 1; x < w - k - 1; x++) {
        const m = Math.min(px[o + x - 1], px[o + x], px[o + x + 1]);
        if (Math.min(px[o + x - k], px[o + x + k]) - m > T) cnt[x]++;
      }
    }
    for (let x = 0; x < w; x++) cnt[x] /= y1 - y0;
    per.push(cnt);
  }
  if (!per.length) return zero;
  const out = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const v = per.map((p) => p[x]).sort((p, q) => p - q);
    out[x] = v.length >= 3 ? v[Math.floor(v.length / 2)] : v[0];
  }
  return out;
}

/**
 * Cellens kanter i profilen, nära Claudes kanter L och R (punkter i remsan). Två linjer vars avstånd stämmer med
 * cellens bredd; annars en ensam tydlig linje när den andra kanten är tom. Null när svaret är osäkert.
 */
export function fitEdges(F: Float32Array, L: number, R: number): EdgeFit | null {
  const w = R - L;
  if (!(w >= 6)) return null;
  // Linjerna: sammanhängande sträckor över gränsen (en linje ger några punkter i rad), mitten = tyngdpunkten.
  // En bred sträcka är ingen tunn tryckt linje (en mörk fläck, två linjer i varandra) och räknas inte.
  const runs: { x: number; f: number }[] = [];
  for (let x = 0; x < F.length;) {
    if (F[x] < MIN_LINE) { x++; continue; }
    let e = x, s = 0, sx = 0, f = 0;
    while (e < F.length && F[e] >= MIN_LINE) { s += F[e]; sx += F[e] * e; f = Math.max(f, F[e]); e++; }
    if (e - x <= Math.max(8, w * 0.12)) runs.push({ x: sx / s, f });
    x = e;
  }
  const peaks = (a: number, b: number) => runs.filter((p) => p.x >= a && p.x <= b);
  const lp = peaks(L - WINDOW * w, L + WINDOW * w), rp = peaks(R - WINDOW * w, R + WINDOW * w);
  const pairs: { a: { x: number; f: number }; b: { x: number; f: number }; score: number }[] = [];
  for (const a of lp) for (const b of rp) {
    const ww = b.x - a.x;
    if (ww < 0.8 * w || ww > 1.25 * w) continue;
    const shift = Math.abs((a.x + b.x) / 2 - (L + R) / 2) / w;
    pairs.push({ a, b, score: a.f + b.f - 0.5 * shift });
  }
  pairs.sort((p, q) => q.score - p.score);
  if (pairs.length) {
    const [best, next] = pairs;
    const mid = (p: typeof best) => (p.a.x + p.b.x) / 2;
    // Två nästan lika bra par på olika ställen: osäkert, ringen står kvar.
    if (next && best.score - next.score < 0.15 && Math.abs(mid(best) - mid(next)) > 0.15 * w) return null;
    return { left: best.a.x, right: best.b.x, how: 'pair', fl: best.a.f, fr: best.b.f };
  }
  if (lp.length === 1 && !rp.length && lp[0].f >= STRONG_LINE && Math.abs(lp[0].x - L) <= MAX_SINGLE * w) {
    return { left: lp[0].x, right: lp[0].x + w, how: 'left', fl: lp[0].f, fr: 0 };
  }
  if (rp.length === 1 && !lp.length && rp[0].f >= STRONG_LINE && Math.abs(rp[0].x - R) <= MAX_SINGLE * w) {
    return { left: rp[0].x - w, right: rp[0].x, how: 'right', fl: 0, fr: rp[0].f };
  }
  return null;
}

/** De tre tabellraderna runt raden (raden och grannarna; vid tabellens kant de tre närmaste). */
export function bandRows(row: number, rowsPerPage: number): number[] {
  const n = Math.max(1, rowsPerPage);
  const start = Math.max(1, Math.min(row - 1, n - 2));
  return [start, start + 1, start + 2].filter((r) => r <= n);
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/**
 * Ringen för en cell, lagd på linjerna i fotot (fotots koordinater 0–1). how 'none' = linjerna syntes inte tydligt,
 * ringen står kvar.
 */
export async function snapToLines(
  photo: { uri: string; width: number; height: number }, grid: PageGrid, rect: Rect, row: number,
): Promise<{ rect: Rect; info: SnapInfo }> {
  const none = { rect, info: { how: 'none' as const, dx: 0, dw: 1 } };
  const W = photo.width, H = photo.height;
  if (!(W > 0 && H > 0 && rect.w > 0)) return none;
  const xc = rect.x + rect.w / 2;
  const bands = bandRows(row, grid.rowsPerPage).map((r) => rowBand(grid, r, xc));
  if (!bands.length) return none;
  const x0 = clamp01(rect.x - 0.7 * rect.w), x1 = clamp01(rect.x + 1.7 * rect.w);
  const y0 = clamp01(Math.min(...bands.map((b) => b.y))), y1 = clamp01(Math.max(...bands.map((b) => b.y + b.h)));
  const crop = {
    originX: Math.round(x0 * W), originY: Math.round(y0 * H),
    width: Math.max(8, Math.round((x1 - x0) * W)), height: Math.max(8, Math.round((y1 - y0) * H)),
  };
  crop.width = Math.min(crop.width, W - crop.originX);
  crop.height = Math.min(crop.height, H - crop.originY);
  if (crop.width < 8 || crop.height < 8) return none;
  const scale = Math.min(1, MAX_CROP_W / crop.width);
  const img = await ImageManipulator.manipulateAsync(photo.uri, [
    { crop },
    ...(scale < 1 ? [{ resize: { width: Math.round(crop.width * scale) } }] : []),
  ], { format: ImageManipulator.SaveFormat.PNG, base64: true });
  const gray = img.base64 ? pngToGray(img.base64) : null;
  if (!gray) return none;
  const sx = gray.w / crop.width, sy = gray.h / crop.height;   // skalan som faktiskt blev
  const toPx = (fx: number) => (fx * W - crop.originX) * sx;
  const bandsPx = bands.map((b) => [(b.y * H - crop.originY) * sy + 1, ((b.y + b.h) * H - crop.originY) * sy - 1] as [number, number]);
  const k = Math.max(3, Math.round(0.003 * W * sx));
  const fit = fitEdges(lineProfile(gray, bandsPx, k), toPx(rect.x), toPx(rect.x + rect.w));
  if (!fit) return none;
  const nx = (crop.originX + fit.left / sx) / W;
  const nw = (fit.right - fit.left) / sx / W;
  if (!(nw > 0)) return none;
  const q = (n: number) => Math.round(n * 1000) / 1000;
  return {
    rect: { x: nx, y: rect.y, w: nw, h: rect.h },
    info: { how: fit.how, dx: q((nx + nw / 2 - xc) / rect.w), dw: q(nw / rect.w) },
  };
}
