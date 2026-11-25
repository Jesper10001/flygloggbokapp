// Flygincident-nyheter (Global map → News). Hybrid, kostnadsoptimerad: proxyn hämtar RSS från etablerade
// flyg-nyhetskällor (gratis) och kör EN liten Haiku-pass för att strukturera + plocka ICAO, och CACHAR
// resultatet globalt i 1 timme. Appen GET:ar bara den färdiga listan → ingen web search, inga tokens från
// användarens pott. Fortsatt Premium-only (server-side). Resultatet matchas mot flygplats-seedet för
// kart-navigering. Se proxy/src/index.ts (GET /incident-news).

import { getDeviceId } from './anthropicClient';
import { getNewsAirportCandidates } from '../db/icao';
import { pickNewsAirport, candidateTerms } from './incidentMatch';

const PROXY_URL = process.env.EXPO_PUBLIC_PROXY_URL ?? '';

export interface AirportIncident {
  airport: string;        // flygplatsens vanliga namn
  icao: string | null;    // ICAO från nyheten (kan vara fel/saknas)
  iata?: string | null;   // IATA, stad, land (ISO2) och typ (airline/military/general) från proxyn, för kontrollen
  city?: string | null;
  country?: string | null;
  kind?: 'airline' | 'military' | 'general' | null;
  evidence?: string | null; // orden i källan som nämner platsen (proxyn har kontrollerat att de står där)
  date: string;           // ISO-datum (YYYY-MM-DD) eller fritext om okänt
  summary: string;        // kort sammanfattning (1–2 meningar)
  link: string | null;    // länk till källartikeln (attribution)
  source: string | null;  // källans namn (t.ex. "AVweb")
  resolvedIcao?: string | null; // lokalt verifierad ICAO (finns i vår DB) → driver "Map"-knappen
}

/**
 * Löser upp varje incidents flygplats till en ICAO som FINNS i vår lokala databas (för "Show on map").
 * services/incidentMatch.ts kräver två oberoende signaler (kod, namn, stad, land) och att fältet är rimligt
 * för händelsen; annars null → "Not on the map". Ingen AI här, och ingen gissning.
 */
export async function resolveIncidentIcaos(incidents: AirportIncident[]): Promise<AirportIncident[]> {
  return Promise.all(incidents.map(async (inc) => {
    const name = (inc.airport || '').trim();
    const input = { airport: /^unknown/i.test(name) ? '' : name, icao: inc.icao, iata: inc.iata, city: inc.city, country: inc.country, kind: inc.kind, evidence: inc.evidence };
    const { codes, words } = candidateTerms(input);
    const cands = await getNewsAirportCandidates(codes, words, inc.country).catch(() => []);
    const pick = pickNewsAirport(input, cands as any);
    return { ...inc, resolvedIcao: pick?.icao ?? null };
  }));
}

function headers(): Record<string, string> {
  const h: Record<string, string> = { 'X-Device-ID': getDeviceId() };
  try {
    const { useFlightStore } = require('../store/flightStore');
    const st = useFlightStore.getState();
    if (st.isMax) h['X-Tier'] = 'max';
    else if (st.isPremium) h['X-Premium'] = 'true';
  } catch { /* ignore */ }
  return h;
}

export async function fetchAirportIncidents(): Promise<AirportIncident[]> {
  if (!PROXY_URL) throw new Error('news_unavailable');
  const base = PROXY_URL.replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let res;
  try {
    res = await fetch(`${base}/incident-news`, { headers: headers(), signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 403) throw new Error('premium_required');
  if (!res.ok) throw new Error(`news_unavailable_${res.status}`);
  const data = await res.json().catch(() => ({}));
  const list: AirportIncident[] = Array.isArray((data as any)?.incidents) ? (data as any).incidents : [];
  // Normalisera + släng uppenbart tomma rader; ICAO uppercase.
  return list
    .filter((i) => i && (i.airport || i.summary))
    .map((i) => ({
      airport: String(i.airport ?? '').trim() || 'Unknown airport',
      icao: i.icao ? String(i.icao).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || null : null,
      iata: typeof i.iata === 'string' && /^[A-Z0-9]{3}$/i.test(i.iata.trim()) ? i.iata.trim().toUpperCase() : null,
      city: typeof i.city === 'string' && i.city.trim() ? i.city.trim() : null,
      country: typeof i.country === 'string' && /^[A-Z]{2}$/i.test(i.country.trim()) ? i.country.trim().toUpperCase() : null,
      kind: i.kind === 'airline' || i.kind === 'military' || i.kind === 'general' ? i.kind : null,
      evidence: typeof i.evidence === 'string' && i.evidence.trim() ? i.evidence.trim() : null,
      date: String(i.date ?? '').trim(),
      summary: String(i.summary ?? '').trim(),
      link: i.link ? String(i.link).trim() : null,
      source: i.source ? String(i.source).trim() : null,
    }))
    .slice(0, 15);
}
