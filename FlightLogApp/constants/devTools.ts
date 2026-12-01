// Utvecklarverktygen i Inställningar ("Dev scan logbook", "Replay onboarding") syns bara i TestFlight-bygget
// (EAS-kanalen preview, bygge 18) och i dev-bygget — aldrig i App Store-bygget (kanalen production).
let channel: string | null = null;
try { channel = require('expo-updates').channel ?? null; } catch { channel = null; }

export const DEV_TOOLS = __DEV__ || channel === 'preview';
