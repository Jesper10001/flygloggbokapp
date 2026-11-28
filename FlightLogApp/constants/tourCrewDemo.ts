// Blades introduction för crew-loggboken (2026-11-28): exempelpasset som Log flight fyller i, och DEMO-pass som visas
// när crew-loggboken är helt tom (dashboarden, Logbook, Fleet och Insights är annars tomma under rundturen).
// Som pilotens och drönarens demo (constants/tourDemoData.ts): ingenting skrivs till databasen, allt swappas in vid
// render medan rundturen kör (hooks/useCrewData.ts), och alla id:n är negativa så de aldrig krockar med riktiga rader.
// Datumen räknas bakåt från i dag så att I år, 1 år, profilernas prickar och Flight load ser levande ut.
// Namnen i besättningen är påhittade efternamn, inga riktiga anropssignaler.
import type { CrewFlight } from '../db/crew';
import { TOUR_EXAMPLE_ID, tourExampleDate } from './tourDemoData';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number, today: Date) => { const d = new Date(today); d.setDate(d.getDate() - n); return iso(d); };
const crewJson = (pairs: [string, string][]) => JSON.stringify(pairs.map(([name, seat]) => ({ name, seat })));

// En tom crew-rad med alla fält (samma som db/crew emptyCrewFlight, men utan databasimport så att testerna kan läsa filen).
const ZERO: Omit<CrewFlight, 'id' | 'date'> = {
  aircraft_type: '', registration: '', dep_place: '', arr_place: '', total_time: 0, night: 0, nvg: 0, training: 0, formation: 0,
  formation_pos: '', formation_no: 0, formation_size: 0, role: 'CC', seat: '', crew: '', marksman_rounds: 0, live_rounds: 0,
  rappels: 0, fast_ropes: 0, ladders: 0, fries: 0, ld_day: 0, ld_night: 0, ld_snow_day: 0, ld_snow_night: 0, ld_pin_day: 0, ld_pin_night: 0,
  hoist_operator: 0, hoist_swimmer: 0, casevac: 0, medevac: 0, sling_loads: 0, bambi_drops: 0, photo_uri: '', media_type: 'image',
  day_part: '', imc: 0, t_pax: 0, t_troop: 0, t_patrol: 0, t_police: 0, t_door: 0, t_mks: 0, t_rope: 0, t_medical: 0, t_sling: 0, t_bambi: 0,
  door_blank: 0, mks_blank: 0, pass_kind: '', remarks: '', source: 'manual',
};
const mk = (p: Partial<CrewFlight> & { id: number; date: string }): CrewFlight => ({ ...ZERO, ...p });

/** Exempelpassets värden: samma i Log flight (det som fylls i) och i loggboksraden (det som "sparas"). */
export const TOUR_CREW = {
  minStart: 90,   // tidshjulet börjar på 1:30 (Log flights standard) ...
  minEnd: 130,    // ... och snurras till 2:10
  nvgShare: 0.8,  // NVG 80 % av passet, hela passet i mörker
  rounds: 200,    // dörrskytte, två tryck på +100
  doorShare: 0.35, // dörrskyttet är en del av passet
  ldNight: 2,
  kind: 'EXERCISE',
  seat: 'RIGHT',
  type: 'HKP 16',
} as const;

/** Exempelpasset ur Log flight. Finns bara i minnet (tourStore.exampleCrew) och visas överst i loggboken. */
export function makeTourExampleCrewFlight(p: Partial<CrewFlight> = {}): CrewFlight {
  const total = TOUR_CREW.minEnd / 60;
  return mk({
    id: TOUR_EXAMPLE_ID, date: tourExampleDate(), aircraft_type: TOUR_CREW.type, seat: TOUR_CREW.seat, role: 'CC',
    total_time: total, night: total, nvg: total * TOUR_CREW.nvgShare, day_part: 'NIGHT',
    pass_kind: TOUR_CREW.kind, training: 1, live_rounds: TOUR_CREW.rounds, t_door: total * TOUR_CREW.doorShare,
    ld_night: TOUR_CREW.ldNight, // ingen besättning: exemplet fyller inte i den
    remarks: 'Example flight · Blades introduction',
    ...p,
  });
}

// Tolv pass det senaste året med lite av varje (vinsch, förband med fast rope, sjuktransport, skytte, brandbalja,
// hänglast, firning, instrument) och fjorton vanliga träningspass, så att året ser ut som ett riktigt crew-år och
// Flight load hamnar i normalzonen. Två typer (HKP 16 och HKP 14) så att Fleet har två kort.
function build(today: Date): CrewFlight[] {
  const d = (n: number) => daysAgo(n, today);
  const pilots = crewJson([['BERG', 'PIC'], ['HOLM', 'SIC']]);
  const pilots2 = crewJson([['LIND', 'PIC'], ['NORD', 'SIC'], ['ÅBERG', 'DG']]);
  return [
    mk({ id: -9101, date: d(3), aircraft_type: 'HKP 16', seat: 'RIGHT', total_time: 1.5, pass_kind: 'TRAINING', training: 1, day_part: 'AFTERNOON',
      hoist_operator: 4, ld_day: 3, crew: pilots }),
    mk({ id: -9102, date: d(17), aircraft_type: 'HKP 16', seat: 'LEFT', total_time: 2.2, night: 2.2, nvg: 1.8, pass_kind: 'EXERCISE', training: 1, day_part: 'NIGHT',
      formation: 1, formation_pos: 'TRAIL', formation_no: 2, t_troop: 1.2, fast_ropes: 6, t_rope: 0.4, ld_night: 3, crew: pilots2 }),
    mk({ id: -9103, date: d(16), aircraft_type: 'HKP 14', seat: 'MIDDLE', total_time: 1.8, pass_kind: 'TASKING', day_part: 'FORENOON',
      medevac: 1, t_medical: 1.1, ld_day: 2, crew: pilots }),
    mk({ id: -9104, date: d(24), aircraft_type: 'HKP 16', seat: 'RIGHT', total_time: 1.3, pass_kind: 'TRAINING', training: 1, day_part: 'MORNING',
      live_rounds: 300, t_door: 0.6, ld_day: 2, crew: pilots }),
    mk({ id: -9105, date: d(38), aircraft_type: 'HKP 16', seat: 'LEFT', total_time: 2.6, night: 2.6, nvg: 2.0, pass_kind: 'OPERATION', day_part: 'NIGHT',
      t_pax: 1.0, ld_night: 2, crew: pilots2 }),
    mk({ id: -9106, date: d(52), aircraft_type: 'HKP 14', seat: 'RAMP', total_time: 1.9, pass_kind: 'EXERCISE', training: 1, day_part: 'AFTERNOON',
      bambi_drops: 14, t_bambi: 1.2, ld_day: 1, crew: pilots }),
    mk({ id: -9107, date: d(71), aircraft_type: 'HKP 16', seat: 'RIGHT', total_time: 1.1, pass_kind: 'TRAINING', training: 1, day_part: 'FORENOON',
      rappels: 8, t_rope: 0.5, ld_day: 4, crew: pilots }),
    mk({ id: -9108, date: d(95), aircraft_type: 'HKP 16', seat: 'LEFT', total_time: 1.4, imc: 0.6, pass_kind: 'CHECK', training: 1, day_part: 'MORNING',
      ld_day: 2, crew: pilots }),
    mk({ id: -9109, date: d(130), aircraft_type: 'HKP 16', seat: 'RIGHT', total_time: 2.4, night: 1.5, nvg: 1.2, pass_kind: 'EXERCISE', training: 1, day_part: 'NIGHT',
      formation: 1, formation_pos: 'LEAD', formation_no: 1, marksman_rounds: 60, t_mks: 0.4, ld_night: 2, crew: pilots2 }),
    mk({ id: -9110, date: d(170), aircraft_type: 'HKP 14', seat: 'MIDDLE', total_time: 2.0, pass_kind: 'TASKING', day_part: 'AFTERNOON',
      sling_loads: 5, t_sling: 0.8, ld_day: 3, crew: pilots }),
    mk({ id: -9111, date: d(220), aircraft_type: 'HKP 16', seat: 'RIGHT', total_time: 1.6, pass_kind: 'TRAINING', training: 1, day_part: 'FORENOON',
      hoist_operator: 2, hoist_swimmer: 3, ld_day: 2, crew: pilots }),
    mk({ id: -9112, date: d(300), aircraft_type: 'HKP 16', seat: 'LEFT', total_time: 3.1, night: 3.1, nvg: 2.5, pass_kind: 'OPERATION', day_part: 'NIGHT',
      live_rounds: 500, t_door: 1.0, casevac: 2, t_medical: 0.6, ld_night: 3, crew: pilots2 }),
    // Vanliga pass: [dagar sedan, timmar, typ, säte, syfte]
    ...([
      [6, 1.2, 'HKP 16', 'RIGHT', 'TRAINING'], [30, 1.8, 'HKP 16', 'LEFT', 'TRAINING'], [45, 2.1, 'HKP 14', 'MIDDLE', 'TASKING'],
      [60, 1.6, 'HKP 16', 'RIGHT', 'TRAINING'], [85, 2.3, 'HKP 16', 'LEFT', 'TASKING'], [110, 1.5, 'HKP 16', 'RIGHT', 'TRAINING'],
      [120, 1.9, 'HKP 14', 'RAMP', 'EXERCISE'], [145, 1.7, 'HKP 16', 'RIGHT', 'TRAINING'], [160, 2.0, 'HKP 16', 'LEFT', 'TASKING'],
      [185, 1.4, 'HKP 16', 'RIGHT', 'TRAINING'], [200, 2.2, 'HKP 14', 'MIDDLE', 'TASKING'], [240, 1.8, 'HKP 16', 'LEFT', 'TRAINING'],
      [260, 1.6, 'HKP 16', 'RIGHT', 'TRAINING'], [280, 2.1, 'HKP 16', 'LEFT', 'EXERCISE'],
    ] as [number, number, string, string, string][]).map(([ago, h, type, seat, kind], i) => mk({
      id: -9120 - i, date: d(ago), aircraft_type: type, seat, total_time: h, pass_kind: kind, training: kind === 'TASKING' ? 0 : 1,
      day_part: i % 2 ? 'FORENOON' : 'AFTERNOON', ld_day: 2 + (i % 3), crew: pilots,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id);
}

let cache: { day: string; rows: CrewFlight[] } | null = null;
/** DEMO-passen, nyast först (samma ordning som getCrewFlights). Byggs om när datumet ändras. */
export function demoCrewFlights(today: Date = new Date()): CrewFlight[] {
  const day = iso(today);
  if (!cache || cache.day !== day) cache = { day, rows: build(today) };
  return cache.rows;
}

/** Flight load för DEMO-passen: samma tre tal som db/stress computeStressHours ger för riktiga pass (förenklat snitt). */
export function demoCrewStressHours(rows: CrewFlight[], today: Date = new Date()): { recent14: number; yearAvg14: number; historyDays: number } {
  const cut14 = daysAgo(14, today), cut379 = daysAgo(379, today);
  let recent14 = 0, before = 0, first = '';
  for (const f of rows) {
    if (f.date >= cut14) recent14 += f.total_time;
    else if (f.date >= cut379) before += f.total_time;
    if (f.date >= cut379 && (!first || f.date < first)) first = f.date;
  }
  const historyDays = first ? Math.max(0, Math.round((new Date(`${iso(today)}T12:00:00`).getTime() - new Date(`${first}T12:00:00`).getTime()) / 86400000)) : 0;
  const span = Math.max(14, Math.min(365, historyDays - 14));
  return { recent14, yearAvg14: before / (span / 14), historyDays };
}
