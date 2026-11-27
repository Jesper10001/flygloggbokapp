// Huvudsaken i en crew-flygning (förslag C, användarbeslut 2026-11-26): korten visar ETT moment stort/i färg och
// resten i en kort textrad. Delas av Latest flight-kortet (dashboarden) och raden i loggboken.
// Ordning när flera moment finns: patienter → vinsch → skott → rep → pickups (stege/FRIES) → drops. Utan moment: NVG, natt, förband.
import { CREW_COLORS, formationPos } from '../constants/crew';
import { fmtHM } from './crewStats';

type F = {
  night: number; nvg: number; formation: number; formation_pos: string; formation_no?: number;
  marksman_rounds: number; live_rounds: number; rappels: number; fast_ropes: number; ladders?: number; fries?: number;
  hoist_operator?: number; hoist_swimmer?: number; casevac?: number; medevac?: number; sling_loads?: number; bambi_drops?: number;
  t_pax?: number; t_troop?: number; t_patrol?: number; t_police?: number; t_door?: number; t_mks?: number; t_rope?: number; t_medical?: number; t_sling?: number; t_bambi?: number;
};
export type CrewHighlight = {
  main: { value: string; label: string; short: string; color: string } | null;
  rest: string[]; // förband, NVG/natt och övriga moment, i den ordningen
};
const n = (v: unknown) => Number(v) || 0;

/** "Trail #3", "Lead", "Trail" eller '' (inte förband). */
export function formationLabel(f: F): string {
  if (!n(f.formation)) return '';
  const no = n(f.formation_no);
  if (no === 1) return 'Lead';
  if (no > 1) return `Trail #${no}`;
  const p = formationPos(f.formation_pos);
  return p === 'LEAD' ? 'Lead' : p === 'TRAIL' ? 'Trail' : 'Formation';
}

export function crewHighlight(f: F): CrewHighlight {
  const moments = [
    { key: 'patients', v: n(f.casevac) + n(f.medevac), label: 'PATIENTS', short: (v: number) => `${v} patient${v > 1 ? 's' : ''}`, color: CREW_COLORS.dustoff },
    { key: 'hoists', v: n(f.hoist_operator) + n(f.hoist_swimmer), label: 'HOISTS', short: (v: number) => `${v} hoist${v > 1 ? 's' : ''}`, color: CREW_COLORS.winch },
    { key: 'rounds', v: n(f.marksman_rounds) + n(f.live_rounds), label: 'ROUNDS FIRED', short: (v: number) => `${v} rounds`, color: CREW_COLORS.marksman },
    { key: 'ropes', v: n(f.rappels) + n(f.fast_ropes), label: 'DESCENTS', short: (v: number) => `${v} rope${v > 1 ? 's' : ''}`, color: CREW_COLORS.rappel },
    // Ladder och FRIES räknas som pickups, inte descents (användarbeslut 2026-11-27).
    { key: 'pickups', v: n(f.ladders) + n(f.fries), label: 'PICKUPS', short: (v: number) => `${v} pickup${v > 1 ? 's' : ''}`, color: CREW_COLORS.rappel },
    { key: 'drops', v: n(f.sling_loads) + n(f.bambi_drops), label: 'CARGO DROPS', short: (v: number) => `${v} drop${v > 1 ? 's' : ''}`, color: CREW_COLORS.cargo },
  ].filter((m) => m.v > 0);
  const form = formationLabel(f);
  const dark = n(f.nvg) > 0 ? `NVG ${fmtHM(f.nvg)}` : n(f.night) > 0 ? `Night ${fmtHM(f.night)}` : '';
  if (moments.length) {
    const [m, ...others] = moments;
    return {
      main: { value: String(m.v), label: m.label, short: m.short(m.v), color: m.color },
      rest: [form, dark, ...others.map((o) => o.short(o.v))].filter(Boolean),
    };
  }
  if (n(f.nvg) > 0) return { main: { value: fmtHM(f.nvg), label: 'ON NVG', short: `NVG ${fmtHM(f.nvg)}`, color: CREW_COLORS.nvg }, rest: [form].filter(Boolean) };
  if (n(f.night) > 0) return { main: { value: fmtHM(f.night), label: 'AT NIGHT', short: `Night ${fmtHM(f.night)}`, color: CREW_COLORS.night }, rest: [form].filter(Boolean) };
  if (form) return { main: { value: form.toUpperCase(), label: 'FORMATION', short: form, color: CREW_COLORS.formation }, rest: [] };
  return { main: null, rest: [] };
}

/** Platsen som en rad: "Säve → FOB North", eller bara den ena om bara en är ifylld/de är lika. */
export function crewPlace(f: { dep_place?: string; arr_place?: string }): string {
  const d = (f.dep_place || '').trim(), a = (f.arr_place || '').trim();
  return d && a && d !== a ? `${d} → ${a}` : d || a;
}

// ── Passets namn (Latest flight-kortet, användarbeslut 2026-11-26) ─────────────────────────────────────────
// Ett enda moment på passet → underkategorins namn ("MEDEVAC", "Door gunnery", "Fast rope").
// Fler moment → kategorierna i Log flights ordning, "Dust off / Cargo" (Marksman + Door gunnery = "Fire").
// Inga moment → null (kortet visar då helikoptertypen).
const MISSION_GROUPS: { name: string; subs: [string, (f: F) => number][] }[] = [
  // Transport har bara tid; övriga räknas som genomförda med antal ELLER tid (2026-11-27, importerade pass saknar ofta antal).
  { name: 'Transport', subs: [['Pax', (f) => n(f.t_pax)], ['Troops', (f) => n(f.t_troop)], ['Patrol', (f) => n(f.t_patrol)], ['Police', (f) => n(f.t_police)]] },
  { name: 'Fire', subs: [['Marksman', (f) => n(f.marksman_rounds) + n(f.t_mks)], ['Door gunnery', (f) => n(f.live_rounds) + n(f.t_door)]] },
  { name: 'Rope', subs: [['Rappel', (f) => n(f.rappels)], ['Fast rope', (f) => n(f.fast_ropes)], ['Ladder', (f) => n(f.ladders)], ['FRIES', (f) => n(f.fries)], ['Rope', (f) => (n(f.rappels) + n(f.fast_ropes) + n(f.ladders) + n(f.fries) ? 0 : n(f.t_rope))]] },
  { name: 'Winch', subs: [['Hoist operator', (f) => n(f.hoist_operator)], ['Rescue swimmer', (f) => n(f.hoist_swimmer)]] },
  { name: 'Dust off', subs: [['CASEVAC', (f) => n(f.casevac)], ['MEDEVAC', (f) => n(f.medevac)], ['Medical', (f) => (n(f.casevac) + n(f.medevac) ? 0 : n(f.t_medical))]] },
  { name: 'Cargo', subs: [['Sling load', (f) => n(f.sling_loads) + n(f.t_sling)], ['Bambi bucket', (f) => n(f.bambi_drops) + n(f.t_bambi)]] },
];
/** tr = översättningen (utils/crewLang ct) när kortet visar svenska; standard = som det är (testerna). */
export function crewMissionTitle(f: F, tr: (s: string) => string = (s) => s): string | null {
  const hits = MISSION_GROUPS.map((g) => ({ name: g.name, subs: g.subs.filter(([, v]) => v(f) > 0).map(([s]) => s) })).filter((g) => g.subs.length);
  const subCount = hits.reduce((a, g) => a + g.subs.length, 0);
  if (!subCount) return null;
  if (subCount === 1) return tr(hits[0].subs[0]);
  return hits.map((g) => tr(g.name)).join(' / ');
}
