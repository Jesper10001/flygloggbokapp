// "Dev scan logbook" (Inställningar → under Blades introduction, bara i TestFlight-bygget, constants/devTools.ts):
// en skanning för att utveckla skanningsfunktionen. Den fungerar som Scan logbook men tar ingen hänsyn till
// loggbokens flygningar eller tidigare skanningar, sparar ingenting, och slutar med ett frågeformulär och en
// rapport att kopiera (services/devScanReport.ts).
//
// Läget slås på av dev-skärmen (app/dev/scan.tsx) och av när granskningen stängs, eller när den vanliga
// skanningen öppnas (app/import/scan.tsx). Ett läge som blivit kvar (t.ex. kameran avbruten) gäller högst tre timmar.
// Under läget tas skanningens AI-anrop emot (services/scanDebug.ts), och svaren om ringarna samlas här.

import { create } from 'zustand';
import { setScanDebugSink, setScanDebugPage, type ScanCallLog } from '../services/scanDebug';

export type RingVerdict = 'right' | 'wrong' | 'unsure';
export interface VerdictRecord {
  verdict: RingVerdict;
  page: number;          // uppslaget (0-baserat)
  rowKey: string;
  field: string;
  rowIndex: number;      // flygningens rad enligt läsningen
  shownRow: number;      // raden rutan visade (efter kontrollen)
  check: string;         // kontrollens status (ok/moved/found/missing/pending) eller 'none'
  open: boolean;         // cellen var röd (en fråga)
  value: string;
  rect: number[] | null; // ringen [x, y, w, h] i fotots andelar
  at: number;
}

// "Adjust ring": var ringen skulle ha suttit (användarens ruta) mot Blades ring, i fotots andelar [x, y, w, h].
export interface RingAdjustment {
  page: number;
  rowKey: string;
  field: string;
  rowIndex: number;
  check: string;
  blades: number[];
  fixed: number[];
  at: number;
}

interface DevScanState {
  active: boolean;
  startedAt: number;
  calls: ScanCallLog[];
  verdicts: Record<string, VerdictRecord>;
  adjusted: Record<string, RingAdjustment>;
  start: () => void;
  stop: () => void;
  setVerdict: (key: string, v: VerdictRecord | null) => void;
  setAdjusted: (key: string, a: RingAdjustment | null) => void;
}

const MAX_AGE_MS = 3 * 60 * 60 * 1000;

export const useDevScanStore = create<DevScanState>((set, get) => ({
  active: false,
  startedAt: 0,
  calls: [],
  verdicts: {},
  adjusted: {},
  start: () => {
    set({ active: true, startedAt: Date.now(), calls: [], verdicts: {}, adjusted: {} });
    setScanDebugSink((c) => { if (get().active) set((st) => ({ calls: [...st.calls, c] })); });
  },
  stop: () => {
    setScanDebugSink(null);
    setScanDebugPage(null);
    if (get().active) set({ active: false });
  },
  setVerdict: (key, v) => set((st) => {
    const next = { ...st.verdicts };
    if (v) next[key] = v; else delete next[key];
    return { verdicts: next };
  }),
  setAdjusted: (key, a) => set((st) => {
    const next = { ...st.adjusted };
    if (a) next[key] = a; else delete next[key];
    return { adjusted: next };
  }),
}));

/** Pågår en dev-skanning? (Ett läge äldre än tre timmar räknas inte.) */
export function isDevScan(): boolean {
  const st = useDevScanStore.getState();
  return st.active && Date.now() - st.startedAt < MAX_AGE_MS;
}
