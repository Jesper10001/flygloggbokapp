// TILLFÄLLIGT (utvecklarknappar längst ner i Settings, ta bort före release): testpiloter för Flight load.
// En vald profil ersätter BARA underlaget till Flight load (dashboarden, Stressfactor-knappen och Stressfactor-sidan,
// pilot och drönare) med påhittade timmar per dag. Loggboken och databasen rörs inte. Gäller tills man väljer
// "Real logbook" eller startar om appen.
import { create } from 'zustand';

export type DevLoadProfile = 'hems' | 'hems_heavy' | 'hems_off' | 'offshore' | 'line' | 'new';

export const DEV_LOAD_PROFILES: { key: DevLoadProfile; title: string; sub: string }[] = [
  { key: 'hems', title: 'HEMS pilot, on duty', sub: '7 on / 14 off / 7 on / 21 off. Today is day 5 of a usual duty.' },
  { key: 'hems_heavy', title: 'HEMS pilot, heavy duty', sub: 'Same rotation. Day 6 of a busy duty after a short rest.' },
  { key: 'hems_off', title: 'HEMS pilot, off duty', sub: 'Same rotation. Day 4 of the rest after a usual duty.' },
  { key: 'offshore', title: 'Offshore pilot', sub: '14 on / 14 off. Today is day 10 of a duty.' },
  { key: 'line', title: 'Airline pilot', sub: 'Flies most weeks, spread out. No duty pattern.' },
  { key: 'new', title: 'New pilot', sub: 'Three weeks of flying. Still learning your normal.' },
];

const DAY = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// Fast slumpföljd → samma profil ser likadan ut varje gång.
function rng(seed: number) { let x = seed; return () => { x = (x * 16807) % 2147483647; return x / 2147483647; }; }

/** Timmar per dag för profilen, med idag som sista dag. */
export function devLoadDaily(p: DevLoadProfile, today = iso(Date.now())): Record<string, number> {
  const t = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const out: Record<string, number> = {};
  const r = rng(p.length * 7919 + 13);
  const put = (dayFromToday: number, h: number) => { if (h > 0) out[iso(t + dayFromToday * DAY)] = Math.round(h * 10) / 10; };
  if (p === 'hems' || p === 'hems_heavy' || p === 'hems_off' || p === 'offshore') {
    const offshore = p === 'offshore';
    const len = offshore ? 14 : 7;
    const per = () => (offshore ? 3 + 2.4 * r() : 3.6 + 2.4 * r());
    // Det senaste passets första dag (dagar från idag): idag blir dag 5/6/10 i passet, eller vilodag 4.
    const start = p === 'hems' ? -4 : p === 'hems_heavy' ? -5 : p === 'offshore' ? -9 : -10;
    for (let k = 0; k < len && start + k <= 0; k++) put(start + k, per() * (p === 'hems_heavy' ? 1.45 : 1));
    // Bakåt: vila, pass, vila, pass … (HEMS växlar 21 och 14 dagars vila; det tunga passet kom efter 8 dagar).
    const rests = offshore ? [14] : [21, 14];
    let cur = start, i = 0;
    while (cur > -730) {
      const rest = i === 0 && p === 'hems_heavy' ? 8 : rests[i % rests.length];
      cur -= rest + len;
      for (let k = 0; k < len; k++) put(cur + k, per());
      i++;
    }
    return out;
  }
  if (p === 'line') {
    for (let k = -730; k <= 0; k++) { const wd = ((k % 7) + 7) % 7; if (wd !== 2 && wd !== 5 && wd !== 6 && r() > 0.12) put(k, 2.5 + 3 * r()); }
    return out;
  }
  for (let k = -20; k <= 0; k++) if (r() > 0.45) put(k, 1.5 + 2.5 * r());
  return out;
}

export const useDevLoadStore = create<{ profile: DevLoadProfile | null; set: (p: DevLoadProfile | null) => void }>((set) => ({
  profile: null,
  set: (profile) => set({ profile }),
}));

/** Vald profil just nu (läses av db/flights + db/drones). */
export const devLoadProfile = () => useDevLoadStore.getState().profile;
