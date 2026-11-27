// Crew-loggboken (helikopterbesättning): roller, säten och färger som delas av Log flight, Logbook, Fleet och Insights.
// Säten och dygnsdelar översätts när Svenska är valt i crew-Settings (utils/crewLang).
import { ct, dayPartSv } from '../utils/crewLang';

/** Din roll ombord (YOUR ROLE i Log flight). */
export const CREW_ROLES: { key: string; label: string; long: string }[] = [
  { key: 'CC', label: 'CC', long: 'Crew chief' },
  { key: 'DG', label: 'DG', long: 'Door gunner' },
  { key: 'MKS', label: 'MKS', long: 'Marksman' },
  { key: 'HOIST', label: 'HOIST', long: 'Hoist operator' },
  { key: 'LM', label: 'LM', long: 'Loadmaster' },
  { key: 'OTHER', label: 'OTHER', long: 'Other' },
];

/** Ditt säte i helikoptern (sätesskissen ovanifrån i Log flight). Äldre värden (CABIN, COCKPIT) visas med egen text. */
export const CREW_SEATS: { key: string; label: string; short: string }[] = [
  { key: 'LEFT', label: 'Left', short: 'LEFT' },
  { key: 'RIGHT', label: 'Right', short: 'RIGHT' },
  { key: 'MIDDLE', label: 'Middle', short: 'MIDDLE' },
  { key: 'RAMP', label: 'Ramp', short: 'RAMP' },
];
const OLD_SEATS: Record<string, string> = { CABIN: 'Middle', COCKPIT: 'Cockpit' };

/** Övrig besättning: platsen/funktionen som växlas med ett tryck. */
export const CREW_MEMBER_SEATS = ['PIC', 'CP', 'CC', 'DG', 'MKS', 'HOIST', 'MED'];

export const seatLabel = (k: string) => ct(CREW_SEATS.find((s) => s.key === k)?.label ?? OLD_SEATS[k] ?? (k || '—'));
export const seatShort = (k: string) => ct(CREW_SEATS.find((s) => s.key === k)?.short ?? (OLD_SEATS[k]?.toUpperCase()) ?? (k || '—'));
/** Förbandsplatsen: LEAD eller TRAIL (äldre WING visas som TRAIL). */
export const formationPos = (p: string) => (p === 'WING' ? 'TRAIL' : p);
export const roleLong = (k: string) => CREW_ROLES.find((r) => r.key === k)?.long ?? (k || '—');

/** När på dygnet passet flögs (Log flight, flygkorten, ordningen samma dag). */
export const DAY_PARTS: { key: string; label: string; short: string; icon: string }[] = [
  { key: 'MORNING', label: 'Morning', short: 'Morning', icon: 'partly-sunny-outline' },
  { key: 'FORENOON', label: 'Forenoon', short: 'Forenoon', icon: 'sunny-outline' },
  { key: 'AFTERNOON', label: 'Afternoon', short: 'Afternoon', icon: 'sunny' },
  { key: 'NIGHT', label: 'Night', short: 'Night', icon: 'moon-outline' },
];
export const dayPartLabel = (k: string) => dayPartSv(k) ?? DAY_PARTS.find((d) => d.key === k)?.label ?? '';

/** Färger per moment (samma i Log flight, loggboken, dashboarden och Insights). Hämtade ur appens befintliga
 *  palett så att crew ser ut som pilotläget: NVG = pilotens NVG-stapel, natt = nattbadgen, skott = danger/gold,
 *  förband = success, firning/fast rope = primary, övning = silver. */
export const CREW_COLORS = {
  marksman: '#FF4D6A',  // Colors.danger
  live: '#FFB830',      // Colors.gold
  rappel: '#00C8E8',    // Colors.primary
  fastRope: '#00C8E8',  // Colors.primary
  winch: '#FFB830',     // Colors.gold (vinschgruppen)
  dustoff: '#00E8A0',   // Colors.success (Dust off, patienter)
  cargo: '#B5C8D8',     // Colors.silver (Cargo, drops)
  formation: '#00E8A0', // Colors.success
  night: '#5DA9FF',     // NIGHT_BADGE
  nvg: '#9B8CFF',       // pilotens NVG-stapel (CondBar)
  training: '#B5C8D8',  // Colors.silver
};
