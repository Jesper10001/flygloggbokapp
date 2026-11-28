// Crew-loggboken (helikopterbesättning): roller, säten och färger som delas av Log flight, Logbook, Fleet och Insights.
// Säten och dygnsdelar översätts när Svenska är valt i crew-Settings (utils/crewLang).
import { ct, dayPartSv } from '../utils/crewLang';

/** Din roll ombord (YOUR ROLE i Log flight). MS = uppdragsspecialist (US), sätts av importen av Flygtidsuppföljning.
 *  longSv = fullt namn när svenska är valt (flight detail), bara där den svenska benämningen är känd. */
export const CREW_ROLES: { key: string; label: string; long: string; longSv?: string }[] = [
  { key: 'CC', label: 'CC', long: 'Crew chief' },
  { key: 'MS', label: 'MS', long: 'Mission specialist', longSv: 'Uppdragsspecialist' },
  { key: 'DG', label: 'DG', long: 'Door gunner', longSv: 'Dörrskytt' },
  { key: 'MKS', label: 'MKS', long: 'Marksman', longSv: 'Prickskytt' },
  { key: 'HOIST', label: 'HOIST', long: 'Hoist operator', longSv: 'Vinschoperatör' },
  { key: 'LM', label: 'LM', long: 'Loadmaster' },
  { key: 'OTHER', label: 'OTHER', long: 'Other', longSv: 'Annan' },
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

/** Besättningens roller i Log flight (2026-11-27, pilotens PersonPicker med roll-pill). Svenska förkortningar när
 *  svenska är valt: US (uppdragsspecialist), BFH (befälhavare), STM (styrman), TIF (tekniker i flygtjänst).
 *  Äldre CP visas som SIC. */
export const CREW_ROLE_OPTS: { key: string; en: string; sv: string }[] = [
  { key: 'MS', en: 'MS', sv: 'US' },
  { key: 'PIC', en: 'PIC', sv: 'BFH' },
  { key: 'SIC', en: 'SIC', sv: 'STM' },
  { key: 'TECH', en: 'TECH', sv: 'TIF' },
  { key: 'DG', en: 'DG', sv: 'DSK' },
  { key: 'MKS', en: 'MKS', sv: 'PSK' },
  { key: 'HOIST', en: 'HOIST', sv: 'VINSCH' },
  { key: 'MED', en: 'MED', sv: 'SJV' },
];
export const crewRoleShort = (k: string, sv: boolean) => {
  const key = k === 'CP' ? 'SIC' : k;
  const o = CREW_ROLE_OPTS.find((r) => r.key === key);
  return o ? (sv ? o.sv : o.en) : key === 'WINGMAN' ? 'Wingman' : key;
};
/** Nya pass börjar med andra uppdragsspecialisten överst, sedan PIC och SIC. */
export const DEFAULT_CREW_ROWS = ['MS', 'PIC', 'SIC'];

/** Passets syfte (ett val). Svenska namnen ur uppdragsspecialistens loggbok. */
export const PASS_KINDS: { key: string; en: string; sv: string }[] = [
  { key: 'TRAINING', en: 'Training', sv: 'Träning' },
  { key: 'EXERCISE', en: 'Exercise', sv: 'Övning' },
  { key: 'OPERATION', en: 'Operation', sv: 'Insats' },
  { key: 'TASKING', en: 'Tasking', sv: 'Helibeg' },
  { key: 'INSTRUCTOR', en: 'Instructor', sv: 'Instruktör' },
  { key: 'STUDENT', en: 'Student', sv: 'Elev' },
  { key: 'CHECK', en: 'Check', sv: 'Kontroll' },
];
/** Passets slag i Insights-ovalen (2026-11-27): en fast färg per slag, så att samma slag alltid ser likadant ut. */
export const PASS_COLORS: Record<string, string> = {
  TRAINING: '#00C8E8', EXERCISE: '#1F8FB5', TASKING: '#FFB830', OPERATION: '#FF6B81', INSTRUCTOR: '#9B8CFF', STUDENT: '#B5C8D8', CHECK: '#00E8A0',
};
export const passKindLabel = (k: string, sv: boolean) => { const o = PASS_KINDS.find((p) => p.key === k); return o ? (sv ? o.sv : o.en) : ''; };

export const seatLabel = (k: string) => ct(CREW_SEATS.find((s) => s.key === k)?.label ?? OLD_SEATS[k] ?? (k || '—'));
export const seatShort = (k: string) => ct(CREW_SEATS.find((s) => s.key === k)?.short ?? (OLD_SEATS[k]?.toUpperCase()) ?? (k || '—'));
/** Förbandsplatsen: LEAD eller TRAIL (äldre WING visas som TRAIL). */
export const formationPos = (p: string) => (p === 'WING' ? 'TRAIL' : p);
/** Din rolls fulla namn (flight detail): svenska när svenska är valt och namnet finns, annars engelska. */
export const roleLong = (k: string, sv = false) => {
  const r = CREW_ROLES.find((x) => x.key === k);
  return r ? (sv && r.longSv) || r.long : (k || '—');
};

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
