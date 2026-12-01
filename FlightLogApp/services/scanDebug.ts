// Teknisk logg för "Dev scan logbook" (Inställningar, bara i TestFlight-bygget): skanningens AI-anrop (läsningen i
// ocr.ts och kontrollen av de röda ringarna i scanCellCheck.ts) med modell, tid, tokens, prompttexten och bildens
// storlek. Loggen tas bara emot medan en dev-skanning pågår (store/devScanStore sätter mottagaren); annars gör
// logScanCall ingenting. Inga bilder sparas, bara deras storlek.

export interface ScanCallLog {
  kind: 'read' | 'cell_check';
  page: number | null;       // uppslaget (0-baserat) om det är känt
  model: string;
  ms: number;
  inputTokens?: number;
  outputTokens?: number;
  maxTokens: number;
  systemChars: number;
  systemHash: string;        // vilken version av systemprompten (kort hash)
  userText: string;          // texten som skickades med bilden/bilderna
  imageKB: number;
  images: number;
  ok: boolean;
  error?: string;
  response?: string;         // Claudes svar (ringkontrollen), kapat
  at: number;
}

let sink: ((c: ScanCallLog) => void) | null = null;
let page: number | null = null;

export function setScanDebugSink(fn: ((c: ScanCallLog) => void) | null): void { sink = fn; }
export function scanDebugActive(): boolean { return !!sink; }
/** Uppslaget som läses just nu (läsningen sker ett uppslag i taget). */
export function setScanDebugPage(p: number | null): void { page = p; }
export function scanDebugPage(): number | null { return page; }

export function logScanCall(c: Omit<ScanCallLog, 'at'>): void {
  try { sink?.({ ...c, at: Date.now() }); } catch { /* loggen får aldrig fälla skanningen */ }
}

/** Kort, stabil hash (djb2) — räcker för att se om systemprompten ändrats mellan två rapporter. */
export function shortHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16).padStart(8, '0');
}
