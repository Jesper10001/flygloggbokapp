// Kontrollen av de röda ringarna i skanningen (2026-12-01, skiss: artifact JhnF1cXLNy1WqL9B6WasN3).
//
// Ringen kring en osäker cell räknas fram ur uppslagets rutnät och flygningens radnummer. Ingen tittade efter
// att det lästa faktiskt står där, så en rad eller kolumn fel gav en ring kring en tom cell. Nu kontrolleras
// varje röd cell innan ringen visas:
//
//   Kontroll 1 (gratis, på telefonen): Apple Visions ord i den inringade cellen mot det lästa värdet. Står det
//   där behålls ringen; är cellen tom och värdet står en rad eller kolumn bort flyttas ringen dit.
//   Kontroll 2 (coins): det kontroll 1 inte kan avgöra skickas till Claude som utsnitt av kolumnen med grannarna,
//   från rubriken ner till Total this page. Claude stegar åt höger till kolumnen och nedåt till raden och svarar
//   med cellens ruta, raden och vad som står i cellen.
//   Hittas cellen inte visas ingen ring, bara raden — aldrig en gissad cell.
//
// Rutorna är fotots koordinater (0–1, som rutnätet), så de gäller även om rutnätet byts senare.
// Det rena (kontroll 1, utsnitt, fästning mot rutnätet) testas i scripts/test-scan-cell-check.cjs.

import * as ImageManipulator from 'expo-image-manipulator';
import type { PageGrid, GridColumn, Rect } from './scanGeometry';
import { rowBand, rowHeight, cellRectIn } from './scanGeometry';
import type { VisionBox } from './scanAlign';
import { callAnthropicTool } from './anthropicClient';
import { logScanCall, scanDebugActive, shortHash } from './scanDebug';

const MODEL = process.env.EXPO_PUBLIC_OCR_MODEL || 'claude-sonnet-5-5';   // samma som läsningen (ocr.ts)
export const CELL_CHECK_TOOL = 'locate_cells';                             // proxyn känner igen det (quotaWeight.ts)
const MAX_TOKENS_CAP = 2000;                                                // proxyns tak för anropet
const MAX_SIDE_PX = 900;                                                    // utsnittets längsta sida
const PLANS_PER_CALL = 6;
const CELLS_PER_CALL = 10;                                                  // så att svaret ryms i proxyns tak

export type CheckStatus = 'ok' | 'moved' | 'found' | 'missing' | 'pending';
export interface CellCheck {
  status: CheckStatus;
  rect: Rect | null;     // där ringen ska sitta (fotots koordinater); null = ingen ring
  row: number;           // raden cellen står på (räknad från rubriken); 0 = okänd
  written?: string;      // det Claude såg i cellen ('' = tom)
  by: 'vision' | 'claude';
}

export interface CheckTarget {
  rowKey: string;
  field: string;
  rowIndex: number;
  col: number;           // kolumnen i grid.columns
  value: string;         // det som lästes (lagrat format)
  alts: string[];        // värdet som det kan stå skrivet (normaliserat): decimal, h:mm …
  numeric: boolean;
  hasHint: boolean;      // frågan har ett förslag (Claude tror att något står där)
}

export interface PageRow { rowKey: string; rowIndex: number; values: Record<string, any> }

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Jämförbar form: siffror för tal och datum (inledande nollor bort, 0 = tomt), annars bokstäver och siffror. */
export function norm(v: unknown, numeric: boolean): string {
  const s = String(v ?? '').toUpperCase();
  if (numeric) {
    const d = s.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
    return d === '0' ? '' : d;
  }
  return s.replace(/[^A-Z0-9]/g, '');
}

function same(got: string, alts: string[], numeric: boolean): boolean {
  if (!got) return false;
  return alts.some((a) => a && (a === got || (!numeric && a.length >= 3 && got.length >= 3 && (got.includes(a) || a.includes(got)))));
}

/** Visions text i en ruta: ord vars mitt ligger i rutan och som inte spänner över flera kolumner. */
export function textIn(words: VisionBox[], r: Rect, numeric: boolean): string {
  const inside = words.filter((w) => {
    const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
    return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h && w.w <= r.w * 1.6;
  }).sort((a, b) => a.x - b.x);
  return norm(inside.map((w) => w.text).join(''), numeric);
}

/** Kolumnerna på samma sida av uppslaget som kolumnen, vänster → höger. */
export function sideColumns(grid: PageGrid, col: GridColumn): GridColumn[] {
  const spine = grid.spine ?? 0.5;
  const left = (c: GridColumn) => (c.left + c.right) / 2 < spine;
  return grid.columns.filter((c) => left(c) === left(col) && c.right - c.left > 0.004).slice().sort((a, b) => a.left - b.left);
}

/**
 * Kontroll 1. Returnerar null när Vision inte kan avgöra (då frågas Claude).
 * - Det lästa står i cellen → ok.
 * - Cellen är tom och värdet står i exakt en grannruta (raden över/under, kolumnen bredvid) → moved. En granne
 *   som en annan flygning (eller radens eget fält) läst med samma värde är tvetydig → null.
 */
export function visionCheck(grid: PageGrid, words: VisionBox[], t: CheckTarget, pageRows: PageRow[]): CellCheck | null {
  const col = grid.columns[t.col];
  if (!col || !words.length) return null;
  const here = cellRectIn(grid, t.rowIndex, col);
  const got = textIn(words, here, t.numeric);
  const ok: CellCheck = { status: 'ok', rect: here, row: t.rowIndex, by: 'vision' };
  if (!t.alts.length) return got || t.hasHint ? null : ok;   // tom läsning i en tom cell stämmer
  if (same(got, t.alts, t.numeric)) return ok;
  if (got) return null;                                       // något annat står där: Claude får titta
  const cands: { rect: Rect; row: number }[] = [];
  for (const dr of [-1, 1]) {
    const r = t.rowIndex + dr;
    if (r < 1 || r > grid.rowsPerPage) continue;
    const rect = cellRectIn(grid, r, col);
    if (!same(textIn(words, rect, t.numeric), t.alts, t.numeric)) continue;
    const other = pageRows.find((p) => p.rowIndex === r && p.rowKey !== t.rowKey);
    if (other && same(norm(other.values[t.field], t.numeric), t.alts, t.numeric)) return null;
    cands.push({ rect, row: r });
  }
  const side = sideColumns(grid, col);
  const k = side.indexOf(col);
  const own = pageRows.find((p) => p.rowKey === t.rowKey);
  for (const dk of [-1, 1]) {
    const c = side[k + dk];
    if (!c) continue;
    const rect = cellRectIn(grid, t.rowIndex, c);
    if (!same(textIn(words, rect, t.numeric), t.alts, t.numeric)) continue;
    if (c.field && own && same(norm(own.values[c.field], t.numeric), t.alts, t.numeric)) return null;
    cands.push({ rect, row: t.rowIndex });
  }
  return cands.length === 1 ? { status: 'moved', rect: cands[0].rect, row: cands[0].row, by: 'vision' } : null;
}

// col = den första kolumnen med celler att leta upp; targets = alla sådana i utsnittet (grid.columns-index).
export interface CropPlan { col: number; cols: number[]; rect: Rect; targets: number[] }

/** Utsnittet för en kolumn: kolumnen och två grannar på varje sida (samma sida), rubriken till Total this page. */
export function cropFor(grid: PageGrid, colIndex: number): CropPlan | null {
  return cropForColumns(grid, [colIndex]);
}

/**
 * Ett utsnitt för flera närliggande kolumner (samma sida av uppslaget): från två kolumner före den första till två
 * efter den sista. Färre bilder än en per kolumn (rapporten 2026-12-01: Date, Type och Registration överlappade).
 */
export function cropForColumns(grid: PageGrid, colIndices: number[]): CropPlan | null {
  const cols = colIndices.map((i) => grid.columns[i]).filter(Boolean);
  if (!cols.length) return null;
  const side = sideColumns(grid, cols[0]);
  const ks = cols.map((c) => side.indexOf(c)).filter((k) => k >= 0);
  if (!ks.length) return null;
  const kmin = Math.min(...ks), kmax = Math.max(...ks);
  const picked = side.slice(Math.max(0, kmin - 2), Math.min(side.length, kmax + 3));
  const col = side[kmin];
  const xc = (col.left + col.right) / 2, rh = rowHeight(grid);
  const first = rowBand(grid, 1, xc), last = rowBand(grid, grid.rowsPerPage, xc);
  const x0 = clamp01(picked[0].left - 0.006), x1 = clamp01(picked[picked.length - 1].right + 0.006);
  const y0 = clamp01(first.y - rh * 2.4), y1 = clamp01(last.y + last.h + rh * 1.4);
  if (x1 - x0 < 0.01 || y1 - y0 < 0.05) return null;
  const targets = [...new Set(colIndices)].sort((a, b) => grid.columns[a].left - grid.columns[b].left);
  return { col: targets[0], cols: picked.map((c) => grid.columns.indexOf(c)), rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, targets };
}

/** Kolumnerna med celler att leta upp, grupperade per sida: högst tre kolumner mellan första och sista i en grupp. */
export function clusterColumns(grid: PageGrid, colIndices: number[]): number[][] {
  const spine = grid.spine ?? 0.5;
  const out: number[][] = [];
  for (const left of [true, false]) {
    const list = [...new Set(colIndices)].filter((i) => grid.columns[i] && ((grid.columns[i].left + grid.columns[i].right) / 2 < spine) === left)
      .sort((a, b) => grid.columns[a].left - grid.columns[b].left);
    if (!list.length) continue;
    const side = sideColumns(grid, grid.columns[list[0]]);
    const k = (i: number) => side.indexOf(grid.columns[i]);
    let cur: number[] = [];
    for (const i of list) {
      if (cur.length && k(i) - k(cur[0]) > 3) { out.push(cur); cur = []; }
      cur.push(i);
    }
    if (cur.length) out.push(cur);
  }
  return out;
}

/**
 * Claudes ruta (procent av utsnittet) → fotot. Ligger mitten i en cell i rutnätet på raden Claude räknade fram
 * blir ringen den cellen; annars Claudes egen ruta (rutnätet stämmer inte där).
 */
export function placeAnswer(
  grid: PageGrid, plan: CropPlan, box: { left?: number; top?: number; right?: number; bottom?: number } | undefined, row: number,
  imgPx?: { w: number; h: number },   // utsnittets storlek i pixlar: Claude anger ibland rutan i pixlar
): { rect: Rect; row: number } | null {
  if (!box) return null;
  let l = Number(box.left), t = Number(box.top), r = Number(box.right), b = Number(box.bottom);
  if (![l, t, r, b].every(Number.isFinite)) return null;
  if ([l, t, r, b].every((n) => n <= 1.5)) { l *= 100; t *= 100; r *= 100; b *= 100; }   // bråk → procent
  else if (imgPx && imgPx.w > 0 && imgPx.h > 0 && (r > 102 || b > 102) && r <= imgPx.w * 1.02 && b <= imgPx.h * 1.02) {
    // Pixlar (rapporten 2026-12-01: alla fyra svar kastades) → procent av utsnittet.
    l = (l / imgPx.w) * 100; r = (r / imgPx.w) * 100; t = (t / imgPx.h) * 100; b = (b / imgPx.h) * 100;
  }
  if (r - l < 0.5 || b - t < 0.5 || l < -2 || t < -2 || r > 102 || b > 102) return null;
  const R = plan.rect;
  const box01 = { x: R.x + (l / 100) * R.w, y: R.y + (t / 100) * R.h, w: ((r - l) / 100) * R.w, h: ((b - t) / 100) * R.h };
  const cx = box01.x + box01.w / 2, cy = box01.y + box01.h / 2;
  const ci = plan.cols.find((i) => cx >= grid.columns[i].left && cx <= grid.columns[i].right);
  let snapRow = 0;
  if (ci != null) {
    for (let k = 1; k <= grid.rowsPerPage; k++) {
      const band = rowBand(grid, k, cx);
      if (cy >= band.y && cy <= band.y + band.h) { snapRow = k; break; }
    }
  }
  const counted = Number.isFinite(row) && row >= 1 ? Math.round(row) : snapRow;
  if (ci != null && snapRow > 0 && snapRow === counted) return { rect: cellRectIn(grid, snapRow, grid.columns[ci]), row: snapRow };
  return { rect: box01, row: counted };
}

/** Claudes egna "Column 4, row 10:" i en frågetext: raden och kolumnen står redan i rutans rubrik. */
export function cleanReason(s: string): string {
  const out = String(s ?? '')
    .replace(/\b(?:col(?:umn)?\.?|kolumn)\s*\d+\s*[,·/]?\s*(?:and\s+|och\s+)?(?:row|rad)\s*\d+\s*[:,.\-–]?\s*/gi, '')
    .replace(/\b(?:row|rad)\s*\d+\s*[,·/]?\s*(?:and\s+|och\s+)?(?:col(?:umn)?\.?|kolumn)\s*\d+\s*[:,.\-–]?\s*/gi, '')
    .replace(/^(?:row|rad)\s*\d+\s*[:,.\-–]\s*/i, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : String(s ?? '');
}

const SYSTEM = `You check where cells are on photos of a paper pilot logbook. Each image is a strip of one page: a few
columns, from the printed column headers at the top down to the "Total this page" row.

For each requested cell:
1. Find the printed column headers. Step right, column by column from the left edge of the image, to the requested
   column. Check its header.
2. Step down, row by row, from the first printed row under the headers (row 1) to the requested row. Count every
   printed row, empty or not.
3. Our reading of that column is given row by row. Use it to keep your place: the handwriting should line up with it.
   If the value we read is clearly on another row, say which row it is really on.

Return the box of the whole printed cell (from its left line to its right line, from its top line to its bottom line)
in percent of that image (0-100, never pixels, measured from the image's top-left corner), the row you counted, the column header,
and exactly what is written in the cell ('' if it is empty). If you cannot find the cell with confidence, set found
to false. Never guess.`;

const SCHEMA = {
  type: 'object',
  properties: {
    cells: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          found: { type: 'boolean' },
          row: { type: 'integer' },
          column: { type: 'string' },
          written: { type: 'string' },
          box: {
            type: 'object',
            properties: { left: { type: 'number' }, top: { type: 'number' }, right: { type: 'number' }, bottom: { type: 'number' } },
          },
        },
        required: ['id', 'found'],
      },
    },
  },
  required: ['cells'],
};

/** Texten för ett utsnitt: kolumnerna, vår läsning av kolumnen rad för rad och cellerna som ska letas upp. */
export function planText(
  grid: PageGrid, plan: CropPlan, n: number, cells: { id: string; t: CheckTarget }[], pageRows: PageRow[],
  labelOf: (field: string | null, label: string) => string, show: (field: string, v: unknown) => string,
): string {
  const labels = plan.cols.map((i) => labelOf(grid.columns[i].field, grid.columns[i].label));
  const posOf = (ci: number) => plan.cols.indexOf(ci) + 1;
  const readings = (plan.targets ?? [plan.col]).map((ci) => {
    const f = grid.columns[ci]?.field;
    if (!f) return '';
    const reading = Array.from({ length: grid.rowsPerPage }, (_, k) => {
      const pr = pageRows.find((p) => p.rowIndex === k + 1);
      const v = pr ? show(f, pr.values[f]) : '';
      return `${k + 1}: ${v || '-'}`;
    }).join(' · ');
    return `Our reading of column ${posOf(ci)} (${labels[posOf(ci) - 1]}), row by row: ${reading}`;
  });
  return [
    `Image ${n}: columns from left to right: ${labels.map((l, i) => `${i + 1} ${l}`).join(' | ')}.`,
    ...readings.filter(Boolean),
    'Find:',
    ...cells.map(({ id, t }) => `- ${id}: column ${posOf(t.col)} (${labels[posOf(t.col) - 1]}), row ${t.rowIndex}. We read "${show(t.field, t.value) || 'nothing'}".`),
  ].filter(Boolean).join('\n');
}

/**
 * Kontroll 2: ett anrop per uppslag (högst sex utsnitt per anrop). Returnerar en kontroll per cell
 * (nyckel `${rowKey}|${field}`); celler utan svar saknas i resultatet. Kastar vid nätverks- eller kvotfel.
 */
export async function locateCells(
  photo: { uri: string; width: number; height: number }, grid: PageGrid, targets: CheckTarget[], pageRows: PageRow[],
  labelOf: (field: string | null, label: string) => string, show: (field: string, v: unknown) => string,
  page: number | null = null,
): Promise<Record<string, CellCheck>> {
  const byCol = new Map<number, CheckTarget[]>();
  for (const t of targets) byCol.set(t.col, [...(byCol.get(t.col) ?? []), t]);
  const plans = clusterColumns(grid, [...byCol.keys()]).map((g) => cropForColumns(grid, g)).filter((p): p is CropPlan => !!p);
  const cellsOf = (plan: CropPlan) => plan.targets.flatMap((c) => byCol.get(c) ?? []);
  // Partier: högst sex utsnitt och tio celler per anrop.
  const batches: CropPlan[][] = [];
  for (const plan of plans) {
    const last = batches[batches.length - 1];
    if (last && last.length < PLANS_PER_CALL && last.reduce((a, pl) => a + cellsOf(pl).length, 0) + cellsOf(plan).length <= CELLS_PER_CALL) last.push(plan);
    else batches.push([plan]);
  }
  const out: Record<string, CellCheck> = {};
  for (const batch of batches) {
    const ids = new Map<string, { t: CheckTarget; plan: CropPlan; px: { w: number; h: number } }>();
    const content: any[] = [];
    let n = 0;
    for (const plan of batch) {
      const R = plan.rect;
      const W = photo.width, H = photo.height;
      const crop = { originX: Math.round(R.x * W), originY: Math.round(R.y * H), width: Math.max(8, Math.round(R.w * W)), height: Math.max(8, Math.round(R.h * H)) };
      const scale = Math.min(1, MAX_SIDE_PX / Math.max(crop.width, crop.height));
      const img = await ImageManipulator.manipulateAsync(photo.uri, [
        { crop },
        ...(scale < 1 ? [{ resize: { width: Math.round(crop.width * scale) } }] : []),
      ], { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (!img.base64) continue;
      n++;
      const px = { w: img.width, h: img.height };
      const cells = cellsOf(plan).map((t) => {
        const id = `c${ids.size + 1}`;
        ids.set(id, { t, plan, px });
        return { id, t };
      });
      content.push({ type: 'text', text: planText(grid, plan, n, cells, pageRows, labelOf, show) });
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.base64 } });
    }
    if (!ids.size) continue;
    const maxTokens = Math.min(MAX_TOKENS_CAP, 300 + 160 * ids.size);
    // Dev scan logbook (services/scanDebug.ts): anropet loggas med texten, tid och tokens.
    const t0 = Date.now();
    let usage: { inputTokens: number; outputTokens: number } | null = null;
    const log = (ok: boolean, error?: string, response?: string) => {
      if (!scanDebugActive()) return;
      const imgs = content.filter((c) => c.type === 'image');
      logScanCall({ response,
        kind: 'cell_check', page, model: MODEL, ms: Date.now() - t0, inputTokens: usage?.inputTokens, outputTokens: usage?.outputTokens,
        maxTokens, systemChars: SYSTEM.length, systemHash: shortHash(SYSTEM),
        userText: content.filter((c) => c.type === 'text').map((c) => c.text).join('\n\n'),
        imageKB: Math.round(imgs.reduce((a, c) => a + c.source.data.length * 0.75, 0) / 1024), images: imgs.length, ok, error,
      });
    };
    let res: { cells?: any[] };
    try {
      res = await callAnthropicTool<{ cells?: any[] }>({
        model: MODEL,
        system: SYSTEM,
        userContent: content,
        maxTokens,
        toolName: CELL_CHECK_TOOL,
        toolDescription: 'Where each requested cell is on the image, and what is written in it',
        inputSchema: SCHEMA,
        consentPrompt: false,
        onUsage: (u) => { usage = u; },
      });
      log(true, undefined, JSON.stringify(res ?? null).slice(0, 4000));
    } catch (e: any) {
      log(false, String(e?.message ?? e));
      throw e;
    }
    for (const c of Array.isArray(res?.cells) ? res.cells : []) {
      const hit = ids.get(String(c?.id ?? ''));
      if (!hit) continue;
      const key = `${hit.t.rowKey}|${hit.t.field}`;
      const placed = c.found ? placeAnswer(grid, hit.plan, c.box, Number(c.row), hit.px) : null;
      out[key] = placed
        ? { status: 'found', rect: placed.rect, row: placed.row, written: typeof c.written === 'string' ? c.written.trim() : undefined, by: 'claude' }
        : { status: 'missing', rect: null, row: hit.t.rowIndex, by: 'claude' };
    }
  }
  return out;
}
