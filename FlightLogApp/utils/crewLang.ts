// Språk i crew-loggboken (användarbeslut 2026-11-27): English eller Svenska, väljs under General i crew-Settings
// (setting crew_lang). Gäller BARA crew-läget och bara momenten man genomför (kategorier, underkategorier,
// sätena och dygnsdelarna); resten av appen och crew-texterna i övrigt förblir engelska.
import { create } from 'zustand';
import { getSetting, setSetting } from '../db/flights';

interface CrewLang { sv: boolean; load: () => Promise<void>; setSv: (sv: boolean) => Promise<void> }

export const useCrewLang = create<CrewLang>((set) => ({
  sv: false,
  load: async () => { try { set({ sv: (await getSetting('crew_lang')) === 'sv' }); } catch { /* engelska */ } },
  setSv: async (sv) => { set({ sv }); await setSetting('crew_lang', sv ? 'sv' : 'en').catch(() => {}); },
}));

/** Komponenter som visar översatta moment prenumererar med den här så att de ritas om vid språkbyte. */
export const useCrewSv = () => useCrewLang((s) => s.sv);

// Användarens lista. CASEVAC, MEDEVAC, Fast rope, FRIES, Single ship och Formation är samma på svenska.
const SV: Record<string, string> = {
  'fire': 'Skytte', 'rounds fired': 'Skytte', 'marksman': 'Prickskytte', 'door gunnery': 'Dörrskytte',
  'rope': 'Firning', 'rappel': 'Firning med rep', 'ladder': 'Stege',
  'winch': 'Vinsch', 'operator': 'Operatör', 'hoist operator': 'Vinschoperatör', 'rescue swimmer': 'Ytbärgare',
  'dust off': 'Sjuktransport', 'cargo': 'Last', 'sling load': 'Hänglast',
  // Landningar (2026-11-27): dag = Dag, mörker = Mörker; snö och stöttning (pinnacle).
  'night': 'Mörker', 'formation': 'Förband', // profilerna och loggbokens filter (2026-11-27)
  'landings': 'Landningar', 'landing': 'Landning', 'snow': 'Snö', 'pinnacle': 'Stöttning',
  'landing day': 'Landning dag', 'landing night': 'Landning mörker', 'snow day': 'Snö dag', 'snow night': 'Snö mörker',
  'pinnacle day': 'Stöttning dag', 'pinnacle night': 'Stöttning mörker', 'of which': 'Varav',
  'left': 'Vänster', 'middle': 'Mitten', 'right': 'Höger', 'ramp': 'Ramp',
  // Uppdragstid (2026-11-27, uppdragsspecialistens egna ord): Transport, skarp/lös, brandbalja, instrument.
  'transport': 'Transport', 'pax': 'Pax', 'troops': 'Trupp', 'patrol': 'Patrull', 'police': 'Polis',
  'live': 'Skarp', 'blank': 'Lös', 'bambi bucket': 'Brandbalja', 'instrument': 'Instrument',
  'part of flight': 'del av pass', 'pass': 'Pass', 'medical': 'Sjuktransport',
  // Latest flight-kortet (design A, 2026-11-27)
  'aircraft': 'Farkost', 'rounds': 'Skott', 'hoists': 'Vinsch', 'patients': 'Patienter', 'descents': 'Firningar', 'cycles': 'Cykler',
  'flight time': 'Flygtid', 'crew flight': 'Crew-pass', 'seat': 'Plats',
  'marksman · blank': 'Prickskytte · lös', 'door gunnery · blank': 'Dörrskytte · lös',
};
const DAY_SV: Record<string, string> = { MORNING: 'Morgon', FORENOON: 'Förmiddag', AFTERNOON: 'Eftermiddag', NIGHT: 'Natt' };

/** Översätter ett crew-moment när Svenska är valt; VERSALER behålls ("LEFT" → "VÄNSTER"). Okänt → som det är. */
export function ct(s: string): string {
  if (!s || !useCrewLang.getState().sv) return s;
  const hit = SV[s.toLowerCase()];
  if (!hit) return s;
  return s === s.toUpperCase() && s !== s.toLowerCase() ? hit.toUpperCase() : hit;
}
/** Dygnsdelen på svenska (MORNING → Morgon); null = använd den engelska. */
export function dayPartSv(key: string): string | null {
  return useCrewLang.getState().sv ? DAY_SV[key] ?? null : null;
}
