// "Scan a logbook to share" (bara dev, services/devUser.ts): medan läget är på sparas skanningens delar i en fil
// (services/logbookShare.ts) i stället för i den egna loggboken, och ingenting lärs in (som Dev scan logbook:
// ingen historik, inga egna flygningar att jämföra med). Läget ligger kvar över omstarter tills man trycker
// Finish; filen ligger kvar tills man tar bort den.

import { create } from 'zustand';
import { getSetting, setSetting } from '../db/flights';
import { isDevUser } from '../services/devUser';

export interface ShareSession {
  id: string;
  title: string;       // vems loggbok ("Anna Berg")
  startedAt: string;
  scanning: boolean;   // skanningen går till filen
  flights: number;     // flygningar i filen
  parts: number;       // sparade delar
}

const KEY = 'dev_share_session';

export const useDevShareStore = create<{ session: ShareSession | null }>(() => ({ session: null }));

const save = async (s: ShareSession | null) => {
  useDevShareStore.setState({ session: s });
  await setSetting(KEY, s ? JSON.stringify(s) : '').catch(() => {});
};

export async function hydrateDevShare(): Promise<ShareSession | null> {
  try {
    const raw = await getSetting(KEY);
    const s = raw ? (JSON.parse(raw) as ShareSession) : null;
    useDevShareStore.setState({ session: s && s.id ? s : null });
    return s;
  } catch { return null; }
}

export async function startShareSession(title: string): Promise<ShareSession> {
  const s: ShareSession = { id: `share-${Date.now().toString(36)}`, title: title.trim() || 'Logbook', startedAt: new Date().toISOString(), scanning: true, flights: 0, parts: 0 };
  await save(s);
  return s;
}

export async function updateShareSession(patch: Partial<ShareSession>): Promise<void> {
  const cur = useDevShareStore.getState().session;
  if (cur) await save({ ...cur, ...patch });
}

export async function endShareSession(): Promise<void> { await save(null); }

/** Går skanningen just nu till delningsfilen? Bara för utvecklarens profil. */
export const isShareScan = () => isDevUser() && !!useDevShareStore.getState().session?.scanning;
