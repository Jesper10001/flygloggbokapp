// Crew-loggboken (helikopterbesättning): roller, säten och färger som delas av Log flight, Logbook, Fleet och Insights.

/** Din roll ombord (YOUR ROLE i Log flight). */
export const CREW_ROLES: { key: string; label: string; long: string }[] = [
  { key: 'CC', label: 'CC', long: 'Crew chief' },
  { key: 'DG', label: 'DG', long: 'Door gunner' },
  { key: 'MKS', label: 'MKS', long: 'Marksman' },
  { key: 'HOIST', label: 'HOIST', long: 'Hoist operator' },
  { key: 'LM', label: 'LM', long: 'Loadmaster' },
  { key: 'OTHER', label: 'OTHER', long: 'Other' },
];

/** Ditt säte i helikoptern. */
export const CREW_SEATS: { key: string; label: string; short: string }[] = [
  { key: 'LEFT', label: 'Left door', short: 'L DOOR' },
  { key: 'RIGHT', label: 'Right door', short: 'R DOOR' },
  { key: 'CABIN', label: 'Cabin', short: 'CABIN' },
  { key: 'RAMP', label: 'Ramp', short: 'RAMP' },
  { key: 'COCKPIT', label: 'Cockpit', short: 'COCKPIT' },
];

/** Övrig besättning: platsen/funktionen som växlas med ett tryck. */
export const CREW_MEMBER_SEATS = ['PIC', 'CP', 'CC', 'DG', 'MKS', 'HOIST', 'MED'];

export const seatLabel = (k: string) => CREW_SEATS.find((s) => s.key === k)?.label ?? (k || '—');
export const seatShort = (k: string) => CREW_SEATS.find((s) => s.key === k)?.short ?? (k || '—');
export const roleLong = (k: string) => CREW_ROLES.find((r) => r.key === k)?.long ?? (k || '—');

/** Färger per moment (samma i Log flight, loggboken, dashboarden och Insights). Hämtade ur appens befintliga
 *  palett så att crew ser ut som pilotläget: NVG = pilotens NVG-stapel, natt = nattbadgen, skott = danger/gold,
 *  förband = success, firning/fast rope = primary, övning = silver. */
export const CREW_COLORS = {
  marksman: '#FF4D6A',  // Colors.danger
  live: '#FFB830',      // Colors.gold
  rappel: '#00C8E8',    // Colors.primary
  fastRope: '#00C8E8',  // Colors.primary
  formation: '#00E8A0', // Colors.success
  night: '#5DA9FF',     // NIGHT_BADGE
  nvg: '#9B8CFF',       // pilotens NVG-stapel (CondBar)
  training: '#B5C8D8',  // Colors.silver
};
