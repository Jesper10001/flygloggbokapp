// Statistik för crew-loggboken (dashboard, Insights, Fleet). Ren logik utan databas → testas av scripts/test-crew.cjs.
// Indata = rader ur crew_flights (db/crew.ts). Tider i decimaltimmar, skott och nedfirningar som heltal.

export type CrewRow = {
  date: string; aircraft_type: string; registration: string; total_time: number; night: number; nvg: number;
  training: number; formation: number; formation_pos: string; role: string; seat: string;
  marksman_rounds: number; live_rounds: number; rappels: number; fast_ropes: number;
  ladders?: number; fries?: number; // Rope: stege och FRIES (äldre rader saknar fälten)
  ld_day?: number; ld_night?: number; ld_snow_day?: number; ld_snow_night?: number; ld_pin_day?: number; ld_pin_night?: number; // landningar
  hoist_operator?: number; hoist_swimmer?: number; // vinsch (äldre rader saknar fälten)
  casevac?: number; medevac?: number; sling_loads?: number; bambi_drops?: number; // dust off, cargo
  // Uppdragstid och syfte (2026-11-27; äldre rader saknar fälten)
  imc?: number; t_pax?: number; t_troop?: number; t_patrol?: number; t_police?: number; t_door?: number; t_mks?: number; t_rope?: number;
  t_medical?: number; t_sling?: number; t_bambi?: number; door_blank?: number; mks_blank?: number; pass_kind?: string;
  source?: string; // 'backfill' = tidigare erfarenhet (klumpsumma): räknas i totalerna, aldrig i år/perioder/antal flygningar
};

export type Bucket = { key: string; hours: number; flights: number };
export type MonthRow = { ym: string; hours: number; dark: number; rounds: number; nvg: number; night: number; ropes: number; hoists: number; patients: number; drops: number; formation: number };
export type TypeStat = { type: string; hours: number; flights: number; first: string; last: string; nvg: number; rounds: number; ropes: number; hoists: number; patients: number; drops: number; formation: number; regs: { reg: string; hours: number; flights: number; last: string }[] };

export type CrewStats = {
  flights: number;
  total: number; ytd: number; m3: number; m6: number; m12: number;
  night: number; nvg: number; nvgYtd: number; nightYtd: number;
  training: number; operational: number;
  marksman: number; marksmanYtd: number; live: number; liveYtd: number;
  rappels: number; fastRopes: number; rappelsYtd: number; fastRopesYtd: number; ladders: number; fries: number;
  hoistOp: number; hoistSwim: number; hoistOpYtd: number; hoistSwimYtd: number;
  casevac: number; medevac: number; patientsYtd: number; sling: number; bambi: number; dropsYtd: number;
  formationFlights: number; formationHours: number; lead: number; trail: number;
  seats: Bucket[]; roles: Bucket[]; types: TypeStat[];
  // De senaste 12 månaderna, äldst först: timmar, mörker (natt + NVG utan dubbelräkning) och skott.
  months: MonthRow[];
  // Samma period förra året (1 jan till samma dag): jämförelsen "vs last year" i Insights.
  prev: { nvg: number; night: number; rounds: number; ropes: number; hoists: number; patients: number; drops: number; formation: number };
  monthly: Record<string, number>; // alla månader 'YYYY-MM' → timmar (Insights: pilotens HeroTotals med valbar period)
};

const n = (v: unknown) => Number(v) || 0;
const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Mörkertid för en flygning: den största av natt och NVG (NVG flygs i mörker, så de överlappar). */
export const darkHours = (r: Pick<CrewRow, 'night' | 'nvg' | 'total_time'>) => Math.min(n(r.total_time), Math.max(n(r.night), n(r.nvg)));

export function crewStats(rows: CrewRow[], today: Date = new Date()): CrewStats {
  const year = String(today.getFullYear());
  const cutoff = (months: number) => { const d = new Date(today); d.setMonth(d.getMonth() - months); return d.toISOString().slice(0, 10); };
  const c3 = cutoff(3), c6 = cutoff(6), c12 = cutoff(12);
  const s: CrewStats = {
    flights: rows.length, total: 0, ytd: 0, m3: 0, m6: 0, m12: 0, night: 0, nvg: 0, nvgYtd: 0, nightYtd: 0,
    training: 0, operational: 0, marksman: 0, marksmanYtd: 0, live: 0, liveYtd: 0, rappels: 0, fastRopes: 0, ladders: 0, fries: 0,
    rappelsYtd: 0, fastRopesYtd: 0, hoistOp: 0, hoistSwim: 0, hoistOpYtd: 0, hoistSwimYtd: 0, casevac: 0, medevac: 0, patientsYtd: 0, sling: 0, bambi: 0, dropsYtd: 0, formationFlights: 0, formationHours: 0, lead: 0, trail: 0,
    seats: [], roles: [], types: [], months: [], monthly: {}, prev: { nvg: 0, night: 0, rounds: 0, ropes: 0, hoists: 0, patients: 0, drops: 0, formation: 0 },
  };
  const seats = new Map<string, Bucket>(), roles = new Map<string, Bucket>(), types = new Map<string, TypeStat>();
  const months = new Map<string, MonthRow>();
  for (let i = 11; i >= 0; i--) { const d = new Date(today.getFullYear(), today.getMonth() - i, 1); const ym = ymOf(d); months.set(ym, { ym, hours: 0, dark: 0, rounds: 0, nvg: 0, night: 0, ropes: 0, hoists: 0, patients: 0, drops: 0, formation: 0 }); }
  const prevYear = String(today.getFullYear() - 1);
  const prevEnd = `${prevYear}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const add = (m: Map<string, Bucket>, key: string, h: number) => {
    if (!key) return;
    const b = m.get(key) ?? { key, hours: 0, flights: 0 };
    b.hours += h; b.flights += 1; m.set(key, b);
  };

  for (const r of rows) {
    const h = n(r.total_time), d0 = r.date || '';
    // Backfill (2026-11-27): bara alltid-totaler och farkosttyp; datumet är bara en plats i loggboken.
    const bf = r.source === 'backfill';
    if (bf) s.flights--;
    const d = bf ? '' : d0;
    const ytd = !!d && d.startsWith(year);
    const rounds = n(r.marksman_rounds) + n(r.live_rounds);
    const hoists = n(r.hoist_operator) + n(r.hoist_swimmer);
    const patients = n(r.casevac) + n(r.medevac);
    const drops = n(r.sling_loads) + n(r.bambi_drops);
    const ropes = n(r.rappels) + n(r.fast_ropes) + n(r.ladders) + n(r.fries);
    s.total += h;
    if (ytd) { s.ytd += h; s.nvgYtd += n(r.nvg); s.nightYtd += n(r.night); s.marksmanYtd += n(r.marksman_rounds); s.liveYtd += n(r.live_rounds); s.rappelsYtd += n(r.rappels); s.fastRopesYtd += n(r.fast_ropes); s.hoistOpYtd += n(r.hoist_operator); s.hoistSwimYtd += n(r.hoist_swimmer); s.patientsYtd += patients; s.dropsYtd += drops; }
    if (d && d >= c3) s.m3 += h;
    if (d && d >= c6) s.m6 += h;
    if (d && d >= c12) s.m12 += h;
    s.night += n(r.night); s.nvg += n(r.nvg);
    if (n(r.training)) s.training += h; else s.operational += h;
    s.marksman += n(r.marksman_rounds); s.live += n(r.live_rounds);
    s.rappels += n(r.rappels); s.fastRopes += n(r.fast_ropes); s.ladders += n(r.ladders); s.fries += n(r.fries);
    s.hoistOp += n(r.hoist_operator); s.hoistSwim += n(r.hoist_swimmer);
    s.casevac += n(r.casevac); s.medevac += n(r.medevac); s.sling += n(r.sling_loads); s.bambi += n(r.bambi_drops);
    if (n(r.formation)) {
      s.formationFlights++; s.formationHours += h;
      if (r.formation_pos === 'LEAD') s.lead++; else if (r.formation_pos === 'TRAIL' || r.formation_pos === 'WING') s.trail++; // WING = äldre namn
    }
    if (d.startsWith(prevYear) && d <= prevEnd) {
      s.prev.nvg += n(r.nvg); s.prev.night += n(r.night); s.prev.rounds += rounds;
      s.prev.ropes += ropes; s.prev.hoists += hoists; s.prev.patients += patients; s.prev.drops += drops; if (n(r.formation)) s.prev.formation++;
    }
    const seatKey = (r.seat || '').toUpperCase();
    add(seats, seatKey === 'CABIN' ? 'MIDDLE' : seatKey, h); // CABIN = äldre namn på mitten
    add(roles, (r.role || '').toUpperCase(), h);
    const tk = (r.aircraft_type || '').trim().toUpperCase();
    if (tk) {
      const t = types.get(tk) ?? { type: tk, hours: 0, flights: 0, first: '', last: '', nvg: 0, rounds: 0, ropes: 0, hoists: 0, patients: 0, drops: 0, formation: 0, regs: [] };
      t.hours += h; if (!bf) t.flights++; if (d > t.last) t.last = d; if (d && (!t.first || d < t.first)) t.first = d;
      t.nvg += n(r.nvg); t.rounds += rounds; t.ropes += ropes; t.hoists += hoists; t.patients += patients; t.drops += drops; if (n(r.formation)) t.formation++;
      const rk = (r.registration || '').trim().toUpperCase();
      if (rk) {
        let rg = t.regs.find((x) => x.reg === rk);
        if (!rg) { rg = { reg: rk, hours: 0, flights: 0, last: '' }; t.regs.push(rg); }
        rg.hours += h; if (!bf) rg.flights++; if (d > rg.last) rg.last = d;
      }
      types.set(tk, t);
    }
    if (d.length >= 7) s.monthly[d.slice(0, 7)] = (s.monthly[d.slice(0, 7)] || 0) + h;
    const mb = months.get(d.slice(0, 7));
    if (mb) {
      mb.hours += h; mb.dark += darkHours(r); mb.rounds += rounds; mb.nvg += n(r.nvg); mb.night += n(r.night);
      mb.ropes += ropes; mb.hoists += hoists; mb.patients += patients; mb.drops += drops; if (n(r.formation)) mb.formation++;
    }
  }
  const byHours = (a: { hours: number }, b: { hours: number }) => b.hours - a.hours;
  s.seats = [...seats.values()].sort(byHours);
  s.roles = [...roles.values()].sort(byHours);
  s.types = [...types.values()].sort(byHours).map((t) => ({ ...t, regs: t.regs.sort(byHours) }));
  s.months = [...months.values()];
  return s;
}

/** Senaste 14 dagarna och snittet räknas i db/stress (samma som pilot/drönare). Här bara formatering. */
export function fmtHM(h: number): string {
  if (!h || isNaN(h)) return '0:00';
  const total = Math.round(h * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// ── Profiler (Insights, förslag C, användarbeslut 2026-11-26) ─────────────────────────────────────────────
// Varje typ av profil man någon gång genomfört (NVG, natt, förband, marksman, door gunnery, rappel, fast rope,
// vinsch, rescue swimmer, CASEVAC, MEDEVAC, sling load, Bambi bucket): årets total, vilka av årets månader den
// flögs, och hur många dagar sedan senaste gången. Sorterad med den senast genomförda överst. Nya typer i
// crew_flights läggs till i PROFILES så växer listan.
export type ProfileKey = 'nvg' | 'night' | 'imc' | 'ropeTime' | 'pax' | 'troop' | 'patrol' | 'police' | 'medical' | 'formation' | 'marksman' | 'door' | 'rappel' | 'fastrope' | 'ladder' | 'fries' | 'ldDay' | 'ldNight' | 'snowDay' | 'snowNight' | 'pinDay' | 'pinNight' | 'hoist' | 'swimmer' | 'casevac' | 'medevac' | 'sling' | 'bambi';
type ProfileRow = CrewRow & { hoist_operator?: number; hoist_swimmer?: number; casevac?: number; medevac?: number; sling_loads?: number; bambi_drops?: number };
export const PROFILES: { key: ProfileKey; name: string; unit: 'h' | 'fl' | 'rounds' | ''; value: (r: ProfileRow) => number; blank?: (r: ProfileRow) => number }[] = [
  { key: 'nvg', name: 'NVG', unit: 'h', value: (r) => n(r.nvg) },
  { key: 'night', name: 'Night', unit: 'h', value: (r) => n(r.night) },
  { key: 'imc', name: 'Instrument', unit: 'h', value: (r) => n(r.imc) },
  // Transport och sjuktransport räknas i tid (2026-11-27).
  { key: 'pax', name: 'Pax', unit: 'h', value: (r) => n(r.t_pax) },
  { key: 'troop', name: 'Troops', unit: 'h', value: (r) => n(r.t_troop) },
  { key: 'patrol', name: 'Patrol', unit: 'h', value: (r) => n(r.t_patrol) },
  { key: 'police', name: 'Police', unit: 'h', value: (r) => n(r.t_police) },
  { key: 'medical', name: 'Medical', unit: 'h', value: (r) => n(r.t_medical) },
  { key: 'ropeTime', name: 'Rope', unit: 'h', value: (r) => n(r.t_rope) },
  { key: 'formation', name: 'Formation', unit: 'fl', value: (r) => (n(r.formation) ? 1 : 0) },
  // Skott: skarpa och lösa var för sig (door_blank/mks_blank = lös ammunition).
  // Ett kort per vapen (2026-11-27): alla skott, varav lösa i blank (door_blank/mks_blank = lös ammunition).
  { key: 'marksman', name: 'Marksman', unit: 'rounds', value: (r) => n(r.marksman_rounds), blank: (r) => (n(r.mks_blank) ? n(r.marksman_rounds) : 0) },
  { key: 'door', name: 'Door gunnery', unit: 'rounds', value: (r) => n(r.live_rounds), blank: (r) => (n(r.door_blank) ? n(r.live_rounds) : 0) },
  { key: 'rappel', name: 'Rappel', unit: '', value: (r) => n(r.rappels) },
  { key: 'fastrope', name: 'Fast rope', unit: '', value: (r) => n(r.fast_ropes) },
  { key: 'ladder', name: 'Ladder', unit: '', value: (r) => n(r.ladders) },
  { key: 'fries', name: 'FRIES', unit: '', value: (r) => n(r.fries) },
  { key: 'hoist', name: 'Hoist operator', unit: '', value: (r) => n(r.hoist_operator) },
  { key: 'swimmer', name: 'Rescue swimmer', unit: '', value: (r) => n(r.hoist_swimmer) },
  { key: 'casevac', name: 'CASEVAC', unit: '', value: (r) => n(r.casevac) },
  { key: 'medevac', name: 'MEDEVAC', unit: '', value: (r) => n(r.medevac) },
  { key: 'sling', name: 'Sling load', unit: '', value: (r) => n(r.sling_loads) },
  { key: 'bambi', name: 'Bambi bucket', unit: '', value: (r) => n(r.bambi_drops) },
  { key: 'ldDay', name: 'Landing day', unit: '', value: (r) => n(r.ld_day) },
  { key: 'ldNight', name: 'Landing night', unit: '', value: (r) => n(r.ld_night) },
  { key: 'snowDay', name: 'Snow day', unit: '', value: (r) => n(r.ld_snow_day) },
  { key: 'snowNight', name: 'Snow night', unit: '', value: (r) => n(r.ld_snow_night) },
  { key: 'pinDay', name: 'Pinnacle day', unit: '', value: (r) => n(r.ld_pin_day) },
  { key: 'pinNight', name: 'Pinnacle night', unit: '', value: (r) => n(r.ld_pin_night) },
];
// Perioderna (Insights → Profiler, 2026-11-29): 3M, 6M, YTD, 1Y och TOTAL. 3M/6M räknas från samma dag som totalerna
// överst (crewStats m3/m6), så att siffrorna stämmer mot varandra.
export type ProfileStat = { key: ProfileKey; name: string; unit: 'h' | 'fl' | 'rounds' | ''; m3: number; m6: number; ytd: number; y1: number; total: number; months: boolean[]; last: string; daysAgo: number;
  blank?: { m3: number; m6: number; ytd: number; y1: number; total: number } }; // skytte: varav lösa skott per period

export function crewProfiles(rows: ProfileRow[], today: Date = new Date()): ProfileStat[] {
  const year = String(today.getFullYear());
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  // Senaste året (1Y i Profiles): från samma dag förra året.
  const y1Start = `${today.getFullYear() - 1}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const cutoff = (months: number) => { const d = new Date(today); d.setMonth(d.getMonth() - months); return d.toISOString().slice(0, 10); }; // = crewStats
  const c3 = cutoff(3), c6 = cutoff(6);
  const out: ProfileStat[] = [];
  for (const p of PROFILES) {
    let m3 = 0, m6 = 0, ytd = 0, y1 = 0, last = '', total = 0;
    const bl = { m3: 0, m6: 0, ytd: 0, y1: 0, total: 0 };
    const months = Array(12).fill(false) as boolean[];
    for (const r of rows) {
      const v = p.value(r);
      if (!(v > 0)) continue;
      total += v; // alla år, även tidigare erfarenhet (backfill)
      const b = p.blank ? p.blank(r) : 0;
      bl.total += b;
      if (r.source === 'backfill' || !r.date) continue; // backfill har inget "senast" och räknas aldrig i år
      if (r.date > last) last = r.date;
      if (r.date >= c3) { m3 += v; bl.m3 += b; }
      if (r.date >= c6) { m6 += v; bl.m6 += b; }
      if (r.date > y1Start) { y1 += v; bl.y1 += b; }
      if (r.date.startsWith(year)) { ytd += v; bl.ytd += b; months[Number(r.date.slice(5, 7)) - 1] = true; }
    }
    if (!last) continue; // aldrig genomförd → visas inte
    const [y, m, d] = last.split('-').map(Number);
    const daysAgo = Math.max(0, Math.round((t0 - Date.UTC(y, m - 1, d)) / 86400000));
    out.push({ key: p.key, name: p.name, unit: p.unit, m3, m6, ytd, y1, total, months, last, daysAgo, ...(p.blank ? { blank: bl } : {}) });
  }
  // Senast genomförd överst; samma dag → ordningen i PROFILES.
  return out.sort((a, b) => b.last.localeCompare(a.last));
}

/** Timmar per passets syfte (Insights → Pass), störst först; '' = ej angivet. */
export function passHours(rows: CrewRow[]): { key: string; hours: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) { const k = r.pass_kind || ''; m.set(k, (m.get(k) ?? 0) + n(r.total_time)); }
  return [...m.entries()].map(([key, hours]) => ({ key, hours })).sort((a, b) => b.hours - a.hours);
}

/** "Today", "Yesterday", "12 days ago". */
export const daysAgoLabel = (d: number) => (d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`);
