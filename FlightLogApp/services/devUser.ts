// Utvecklarverktygen (Dev scan logbook, Replay onboarding, Scan a logbook to share, Test user tour) syns bara för
// utvecklarens profil (2026-12-01, användarens beslut): förnamn, efternamn och callsign i Settings → Profile. Då
// kan verktygen ligga i alla byggen utan att någon annan ser dem. Profilen jämförs som ett kontrollvärde (två
// FNV-1a-summor), så att namnet inte står i klartext i appen. Ren logik + en liten store; testas i
// scripts/test-dev-share.cjs.

import { create } from 'zustand';
import { getSetting } from '../db/flights';

const DEV_KEY = '0f9ccfddd62fa13e';

const fnv = (s: string, seed: number) => {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
};
const clean = (s: string | null | undefined) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Kontrollvärdet för en profil (förnamn, efternamn, callsign); skiftläge och mellanslag spelar ingen roll. */
export function devKey(first: string | null | undefined, last: string | null | undefined, callsign: string | null | undefined): string {
  const k = `${clean(first)}|${clean(last)}|${clean(callsign)}`;
  return fnv(k, 2166136261) + fnv(k, 0x9747b28c);
}

export const isDevProfile = (first: string | null | undefined, last: string | null | undefined, callsign: string | null | undefined) =>
  devKey(first, last, callsign) === DEV_KEY;

export const useDevUserStore = create<{ dev: boolean }>(() => ({ dev: false }));

/** Läser profilen och sätter dev-läget. Körs vid start, när Inställningar visas och när profilen sparas. */
export async function refreshDevUser(): Promise<boolean> {
  try {
    const [first, last, callsign] = await Promise.all([getSetting('profile_first_name'), getSetting('profile_last_name'), getSetting('profile_initials')]);
    const dev = isDevProfile(first, last, callsign);
    if (useDevUserStore.getState().dev !== dev) useDevUserStore.setState({ dev });
    return dev;
  } catch {
    return useDevUserStore.getState().dev;
  }
}

export const isDevUser = () => useDevUserStore.getState().dev;
