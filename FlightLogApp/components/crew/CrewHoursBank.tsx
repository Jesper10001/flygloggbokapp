// Crew-Insights — Hours bank (2026-11-26). Samma kort som pilotläget och drönaren (HoursBankView: Your/All fields,
// tidsintervallen All/3M/6M/1Y/This yr, två kolumner) med crew-loggbokens egna fält. Räknas bara ur crew-flygningarna
// (useCrewFlightStore, via useCrewData): inget lånas från pilot- eller drönarloggboken.
import { useMemo, useState } from 'react';
import { useInsightsTheme } from '../insights/insightsTheme';
import { HoursBankView, rangeCut, type BankGroup } from '../insights/HoursBank';
import type { BankRange } from '../insights/insightsData';
import { useCrewData } from '../../hooks/useCrewData';
import { CREW_SEATS, formationPos, seatLabel } from '../../constants/crew';
import { ct, useCrewSv } from '../../utils/crewLang';

const n = (v: unknown) => Number(v) || 0;

export function CrewHoursBank() {
  const C = useInsightsTheme();
  const { flights } = useCrewData(); // DEMO-passen under rundturen när loggboken är tom
  const [range, setRange] = useState<BankRange>('all');
  const sv = useCrewSv(); // momenten och sätena på svenska när det är valt i crew-Settings

  const { total, groups } = useMemo(() => {
    const cut = rangeCut(range);
    const rows = flights.filter((f) => (f.date || '') >= cut);
    const sum = (fn: (f: (typeof rows)[number]) => number) => rows.reduce((a, f) => a + fn(f), 0);
    const hoursWhere = (p: (f: (typeof rows)[number]) => boolean) => sum((f) => (p(f) ? n(f.total_time) : 0));
    const total = sum((f) => n(f.total_time));

    const seatOf = (f: (typeof rows)[number]) => ((f.seat || '').toUpperCase() === 'CABIN' ? 'MIDDLE' : (f.seat || '').toUpperCase());

    const groups: BankGroup[] = [
      { title: 'Seat', unit: 'h', items: CREW_SEATS.map((s) => ({ label: seatLabel(s.key), v: hoursWhere((f) => seatOf(f) === s.key) })) },
      { title: 'Conditions', unit: 'h', items: [
        { label: 'Night', v: sum((f) => n(f.night)) }, { label: 'NVG', v: sum((f) => n(f.nvg)) },
        { label: 'Instrument', v: sum((f) => n(f.imc)) },
        { label: 'Formation', v: hoursWhere((f) => !!n(f.formation)) }, { label: 'Training', v: hoursWhere((f) => !!n(f.training)) },
      ] },
      // Transport i tid (2026-11-27).
      { title: ct('Transport'), unit: 'h', items: [
        { label: ct('Pax'), v: sum((f) => n(f.t_pax)) }, { label: ct('Troops'), v: sum((f) => n(f.t_troop)) },
        { label: ct('Patrol'), v: sum((f) => n(f.t_patrol)) }, { label: ct('Police'), v: sum((f) => n(f.t_police)) },
      ] },
      { title: 'Flights', unit: '', items: [
        { label: 'All', v: rows.length }, { label: 'Night', v: rows.filter((f) => n(f.night) > 0).length },
        { label: 'NVG', v: rows.filter((f) => n(f.nvg) > 0).length },
        { label: 'Lead', v: rows.filter((f) => n(f.formation) && formationPos(f.formation_pos) === 'LEAD').length },
        { label: 'Trail', v: rows.filter((f) => n(f.formation) && formationPos(f.formation_pos) === 'TRAIL').length },
      ] },
      { title: ct('Rounds fired'), unit: '', items: [
        { label: ct('Marksman'), v: sum((f) => n(f.marksman_rounds)) }, { label: ct('Door gunnery'), v: sum((f) => n(f.live_rounds)) },
      ] },
      { title: ct('Rope'), unit: '', items: [
        { label: ct('Rappel'), v: sum((f) => n(f.rappels)) }, { label: ct('Fast rope'), v: sum((f) => n(f.fast_ropes)) },
        { label: ct('Ladder'), v: sum((f) => n(f.ladders)) }, { label: 'FRIES', v: sum((f) => n(f.fries)) },
      ] },
      { title: ct('Winch'), unit: '', items: [
        { label: ct('Operator'), v: sum((f) => n(f.hoist_operator)) }, { label: ct('Rescue swimmer'), v: sum((f) => n(f.hoist_swimmer)) },
      ] },
      { title: ct('Dust off'), unit: '', items: [
        { label: 'CASEVAC', v: sum((f) => n(f.casevac)) }, { label: 'MEDEVAC', v: sum((f) => n(f.medevac)) },
      ] },
      // Landningar: dag/mörker; snö och stöttning är en undergrupp (ingår i dag/mörker).
      { title: ct('Landings'), unit: '', items: [
        { label: sv ? 'Dag' : 'Day', v: sum((f) => n(f.ld_day)) }, { label: sv ? 'Mörker' : 'Night', v: sum((f) => n(f.ld_night)) },
        { label: ct('Snow'), v: sum((f) => n(f.ld_snow_day) + n(f.ld_snow_night)) }, { label: ct('Pinnacle'), v: sum((f) => n(f.ld_pin_day) + n(f.ld_pin_night)) },
      ] },
      { title: ct('Cargo'), unit: '', items: [
        { label: ct('Sling load'), v: sum((f) => n(f.sling_loads)) }, { label: ct('Bambi bucket'), v: sum((f) => n(f.bambi_drops)) },
      ] },
    ];
    return { total, groups };
  }, [flights, range, sv]);

  return <HoursBankView C={C} total={total} groups={groups} range={range} onRange={setRange} />;
}
