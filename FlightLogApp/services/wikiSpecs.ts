// Källkontroll för Fleet-värden (användarbeslut 2026-11-27: "du måste berätta var källan kommer från").
// Smart search ger AI-värden utan källa. Här hämtas typens Wikipedia-artikel och dess specifikationsmall
// ({{Aircraft specs}}) läses. Där Wikipedia har ett värde jämförs det med kortets: lika (inom avrundning) → fältet
// visas med Wikipedia som källa och länk; annat värde → AI-uppskattning med Wikipedias siffra bredvid; saknas → AI.
// Gratis API, ingen AI, inga coins. Wikimedia kräver User-Agent med kontakt (WIKI_HEADERS).
import { WIKI_HEADERS } from './wikiPhoto';

export type SpecKey = 'vneKt' | 'cruiseKt' | 'ceilingFt' | 'mtowKg' | 'emptyKg' | 'fuelL' | 'rangeNm' | 'enduranceH' | 'consumption';
export type WikiSpecs = { title: string; url: string; checked: string; values: Partial<Record<SpecKey, number>> };

const WIKI_API = 'https://en.wikipedia.org/w/api.php';

/** Rensar ett mallvärde: referenser, mallar, HTML, länkar och tusentalsavgränsare. */
function clean(v: string): string {
  return v
    .replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/&nbsp;/g, ' ')
    .trim();
}
const num = (v: string | undefined): number => {
  if (!v) return 0;
  const m = clean(v).replace(/(\d),(\d{3})/g, '$1$2').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : 0;
};

/** Läser {{Aircraft specs}} ur en artikels wikitext. Bara fält som finns ifyllda; enheterna räknas om till kortets. */
export function parseAircraftSpecs(wikitext: string): Partial<Record<SpecKey, number>> {
  const start = wikitext.search(/\{\{\s*Aircraft specs/i);
  if (start < 0) return {};
  const body = wikitext.slice(start, start + 12000);
  const f: Record<string, string> = {};
  for (const line of body.split('\n')) {
    const m = /^\s*\|\s*([^=|]+?)\s*=\s*(.*)$/.exec(line);
    if (m && !(m[1].toLowerCase() in f)) f[m[1].toLowerCase()] = m[2];
    if (/^\s*\}\}\s*$/.test(line)) break;
  }
  const pick = (base: string, units: [string, number][]) => {
    for (const [u, k] of units) { const v = num(f[`${base} ${u}`]); if (v > 0) return Math.round(v * k * 10) / 10; }
    return 0;
  };
  const out: Partial<Record<SpecKey, number>> = {};
  const set = (k: SpecKey, v: number) => { if (v > 0) out[k] = v; };
  const SPEED: [string, number][] = [['kts', 1], ['kn', 1], ['kmh', 1 / 1.852], ['mph', 0.868976]];
  set('vneKt', pick('never exceed speed', SPEED));
  set('cruiseKt', pick('cruise speed', SPEED));
  set('ceilingFt', pick('ceiling', [['ft', 1], ['m', 3.28084]]));
  set('mtowKg', pick('max takeoff weight', [['kg', 1], ['lb', 0.453592]]));
  set('emptyKg', pick('empty weight', [['kg', 1], ['lb', 0.453592]]));
  set('rangeNm', pick('range', [['nmi', 1], ['km', 1 / 1.852], ['mi', 0.868976]]));
  // Bränsle och uthållighet är fritext: "360 US gal (1,363 L)", "2,543 L", "5 hours", "3 h 30 min".
  const fuel = clean(f['fuel capacity'] || '');
  const litres = /([\d.,]+)\s*(?:l\b|litres|liters|litre|liter)/i.exec(fuel);
  const usgal = /([\d.,]+)\s*(?:us\s*gal|gal)/i.exec(fuel);
  if (litres) set('fuelL', Math.round(num(litres[1])));
  else if (usgal) set('fuelL', Math.round(num(usgal[1]) * 3.78541));
  const end = clean(f['endurance'] || '');
  const h = /(\d+(?:\.\d+)?)\s*(?:h\b|hr|hours?)/i.exec(end);
  const mi = /(\d+)\s*(?:min|minutes?)/i.exec(end);
  if (h || mi) set('enduranceH', Math.round(((h ? Number(h[1]) : 0) + (mi ? Number(mi[1]) / 60 : 0)) * 10) / 10);
  return out;
}

/** Lika nog för att räknas som samma källvärde (avrundning vid enhetsbyte): inom 3 % eller 1 enhet. */
export function sameValue(card: number, wiki: number): boolean {
  if (!(card > 0) || !(wiki > 0)) return false;
  return Math.abs(card - wiki) <= Math.max(1, wiki * 0.03);
}

async function getJson(url: string): Promise<any | null> {
  try { const r = await fetch(url, { headers: WIKI_HEADERS }); return r.ok ? await r.json() : null; } catch { return null; }
}
async function wikitext(title: string): Promise<{ title: string; text: string } | null> {
  const d = await getJson(`${WIKI_API}?action=query&format=json&formatversion=2&redirects=1&prop=revisions&rvprop=content&rvslots=main&titles=${encodeURIComponent(title)}`);
  const p = d?.query?.pages?.[0];
  const text = p?.revisions?.[0]?.slots?.main?.content;
  return typeof text === 'string' ? { title: p.title, text } : null;
}

/** Hittar typens artikel (första sökträffen som har en specifikationsmall) och läser värdena. null = ingen artikel. */
export async function fetchWikiSpecs(queries: string[]): Promise<WikiSpecs | null> {
  const seen = new Set<string>();
  for (const q of queries.map((x) => x.trim()).filter(Boolean)) {
    const d = await getJson(`${WIKI_API}?action=query&format=json&list=search&srlimit=3&srsearch=${encodeURIComponent(q)}`);
    for (const hit of (d?.query?.search ?? []) as { title: string }[]) {
      if (seen.has(hit.title)) continue;
      seen.add(hit.title);
      const page = await wikitext(hit.title);
      if (!page || !/\{\{\s*Aircraft specs/i.test(page.text)) continue;
      const values = parseAircraftSpecs(page.text);
      if (!Object.keys(values).length) continue;
      return { title: page.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`, checked: new Date().toISOString().slice(0, 10), values };
    }
  }
  return null;
}
