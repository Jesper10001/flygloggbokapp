// Vilken flygplats en incident-nyhet gäller (Global map → News → "Show on map"). Ren logik utan databas,
// testas av scripts/test-incident-match.cjs. Kandidaterna hämtas av db/icao.ts getNewsAirportCandidates.
//
// Regel (2026-11-25, efter att "San Francisco International" hamnade på en gräsbana i Argentina): en
// flygplats godtas bara när TVÅ oberoende signaler stämmer, och den måste vara rimlig för händelsen.
//   Signaler: kod (ICAO/IATA ur nyheten), namn, stad, land. Minst en av dem ska vara kod eller land.
//   Rimlig: trafikflyg kräver ett fält med IATA-kod; militärt tillåter flygbaser utan IATA; annars
//   (okänd typ) räcker ett namn bara om fältet har IATA-kod eller koden också stämmer.
// Ingen godkänd kandidat → null: kortet säger "Not on the map" i stället för att peka fel.

export type NewsAirportInput = {
  airport: string; icao?: string | null; iata?: string | null; city?: string | null; country?: string | null;
  kind?: 'airline' | 'military' | 'general' | null;
  // Orden i källan som nämner platsen (proxyn har kontrollerat att de står där). undefined = äldre data utan fältet.
  evidence?: string | null;
};
export type NewsAirportCand = { icao: string; iata?: string; name: string; country: string; municipality?: string; type?: string; temporary?: number };

const FOLD: Record<string, string> = { à: 'a', á: 'a', â: 'a', ã: 'a', ä: 'a', å: 'a', æ: 'ae', ç: 'c', č: 'c', ć: 'c', è: 'e', é: 'e', ê: 'e', ë: 'e', ě: 'e', ì: 'i', í: 'i', î: 'i', ï: 'i', ñ: 'n', ń: 'n', ò: 'o', ó: 'o', ô: 'o', õ: 'o', ö: 'o', ø: 'o', ř: 'r', š: 's', ś: 's', ş: 's', ß: 'ss', ù: 'u', ú: 'u', û: 'u', ü: 'u', ů: 'u', ý: 'y', ž: 'z', ź: 'z', ż: 'z', ł: 'l', ğ: 'g', ı: 'i' };
const fold = (s: string) => (s || '').toLowerCase().replace(/[^\u0000-\u007f]/g, (c) => FOLD[c] ?? ' ');
// Ord som inte säger något om vilken flygplats det är.
const NOISE = /\b(international|intl|airport|airfield|aerodrome|field|regional|municipal|county|air ?base|base|air ?station|airstrip|the|of|de|del|la|el|do|da|aeroporto|aeropuerto|aeroport|flughafen|lufthavn|flygplats)\b/g;
export function normName(s: string): string {
  return fold(s).replace(/[^a-z0-9 ]/g, ' ').replace(NOISE, ' ').replace(/\s+/g, ' ').trim();
}
const tokens = (s: string) => normName(s).split(' ').filter((t) => t.length >= 3);

/** Namnet stämmer: alla betydande ord i nyhetens namn finns som hela ord i fältets namn eller ort, OCH namnet
 *  säger något utöver staden ("Kuwait International", "London airport" är bara staden → räknas som stad). */
export function nameMatches(news: string, c: NewsAirportCand, city?: string | null): boolean {
  const q = tokens(news);
  if (!q.length) return false;
  const cityToks = new Set([...tokens(city ?? ''), ...tokens(c.municipality ?? '')]);
  if (q.every((t) => cityToks.has(t))) return false;
  const have = new Set([...tokens(c.name), ...tokens(c.municipality ?? '')]);
  return q.every((t) => have.has(t));
}
/** Staden stämmer: nyhetens stad är fältets ort eller står i dess namn. Utan stad i nyheten: namnet är bara
 *  fältets ort ("San Francisco International" → ort San Francisco). */
const cityMatches = (inc: NewsAirportInput, c: NewsAirportCand) => {
  const q = normName(inc.city ?? '');
  if (q) return normName(c.municipality ?? '') === q || ` ${normName(c.name)} `.includes(` ${q} `);
  const n = tokens(inc.airport), m = new Set(tokens(c.municipality ?? ''));
  return n.length > 0 && m.size > 0 && n.every((t) => m.has(t));
};

export type NewsAirportPick = { icao: string; signals: string[] } | null;

export function pickNewsAirport(inc: NewsAirportInput, cands: NewsAirportCand[]): NewsAirportPick {
  const icao = (inc.icao ?? '').toUpperCase(), iata = (inc.iata ?? '').toUpperCase();
  const country = (inc.country ?? '').toUpperCase();
  const scored: { c: NewsAirportCand; signals: string[]; rank: number[] }[] = [];
  for (const c of cands) {
    if (c.temporary || c.type === 'closed' || c.type === 'balloonport') continue;
    const cIata = (c.iata ?? '').toUpperCase();
    const code = (!!icao && c.icao.toUpperCase() === icao) || (!!iata && cIata === iata);
    const name = nameMatches(inc.airport, c, inc.city);
    const city = cityMatches(inc, c);
    const land = !!country && c.country.toUpperCase() === country;
    // Fel land är ett nej, oavsett vad annat som stämmer.
    if (country && c.country && !land) continue;
    const signals = [code && 'code', name && 'name', city && 'city', land && 'country'].filter(Boolean) as string[];
    // Två signaler, och minst en av dem är kod eller land: namn + stad räknas inte, det är ofta samma ord
    // ("San Francisco" som namn och som stad finns i dussintals länder).
    if (signals.length < 2 || !(code || land)) continue;
    // Rimlighet för händelsen
    const hasIata = !!cIata;
    if (inc.kind === 'airline' && !hasIata) continue;
    if (inc.kind !== 'military' && !hasIata && !code) continue;
    if ((c.type === 'heliport' || c.type === 'seaplane') && !code) continue;
    const typeRank = c.type === 'large' ? 0 : c.type === 'medium' ? 1 : c.type === 'small' ? 2 : 3;
    scored.push({ c, signals, rank: [code ? 0 : 1, -signals.length, hasIata ? 0 : 1, typeRank, normName(c.name) === normName(inc.airport) ? 0 : 1, c.name.length] });
  }
  // Beviset: när nyheten är i det nya formatet (har kind) måste källans egna ord nämna den valda flygplatsen
  // (dess kod, ett ord ur namnet eller orten). Saknas beviset (inte ordagrant i källan) blir det ingen nål.
  const proven = (c: NewsAirportCand) => {
    if (inc.kind == null || inc.evidence === undefined) return true;
    if (!inc.evidence) return false;
    const ev = ` ${normName(inc.evidence)} `, evU = inc.evidence.toUpperCase();
    if ([c.icao, c.iata].some((k) => k && new RegExp(`\\b${k.toUpperCase()}\\b`).test(evU))) return true;
    return [...tokens(c.name), ...tokens(c.municipality ?? '')].some((t) => t.length >= 4 && ev.includes(` ${t} `));
  };
  for (let i = scored.length - 1; i >= 0; i--) if (!proven(scored[i].c)) scored.splice(i, 1);
  if (!scored.length) return null;
  scored.sort((a, b) => { for (let i = 0; i < a.rank.length; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i]; return 0; });
  // Bara stad + land (varken kod eller namn): entydigt bara om staden har ett enda stort trafikfält.
  // "London" + GB kan vara Heathrow, Gatwick, Stansted … → ingen nål hellre än en gissning.
  const best = scored[0];
  if (!best.signals.includes('code') && !best.signals.includes('name')) {
    const rivals = scored.filter((x) => !x.signals.includes('code') && !x.signals.includes('name') && (x.c.iata ?? '') !== '' && (x.c.type === 'large' || x.c.type === 'medium'));
    if (rivals.length > 1) return null;
  }
  return { icao: best.c.icao, signals: best.signals };
}

/** Sökord för kandidaterna: koderna, namnets och stadens betydande ord. */
export function candidateTerms(inc: NewsAirportInput): { codes: string[]; words: string[] } {
  const codes = [inc.icao, inc.iata].map((x) => (x ?? '').trim().toUpperCase()).filter((x) => /^[A-Z0-9]{3,4}$/.test(x));
  const words = [...new Set([...tokens(inc.airport), ...tokens(inc.city ?? '')])].filter((w) => w.length >= 4).slice(0, 4);
  return { codes, words };
}
