// Crew-Insights — Hours bank (2026-11-26). Samma kort som pilotläget och drönaren (HoursBankView: Your/All fields,
// tidsintervallen All/3M/6M/1Y/This yr, två kolumner) med crew-loggbokens egna fält. Räknas bara ur crew-flygningarna
// (useCrewFlightStore): inget lånas från pilot- eller drönarloggboken.
import { useMemo, useState } from 'react';
import { useInsightsTheme } from '../insights/insightsTheme';
import { HoursBankView, rangeCut, type BankGroup } from '../insights/HoursBank';
import type { BankRange } from '../insights/insightsData';
import { useCrewFlightStore } from '../../store/crewFlightStore';
import { CREW_ROLES, CREW_SEATS, formationPos } from '../../constants/crew';
import { crewTypeLabel } from '../../constants/crewAircraft';

const n = (v: unknown) => Number(v) || 0;

export function CrewHoursBank() {
  const C = useInsightsTheme();
  const flights = useCrewFlightStore((s) => s.flights);
  const [range, setRange] = useState<BankRange>('all');

  const { total, groups } = useMemo(() => {
    const cut = rangeCut(range);
    const rows = flights.filter((f) => (f.date || '') >= cut);
    const sum = (fn: (f: (typeof rows)[number]) => number) => rows.reduce((a, f) => a + fn(f), 0);
    const hoursWhere = (p: (f: (typeof rows)[number]) => boolean) => sum((f) => (p(f) ? n(f.total_time) : 0));
    const total = sum((f) => n(f.total_time));

    // Typer i den ordning man flugit mest; HKP16 och "HKP 16" räknas ihop via crewTypeLabel.
    const types = new Map<string, number>();
    for (const f of rows) {
      const k = f.aircraft_type ? crewTypeLabel(f.aircraft_type) : '';
      if (k) types.set(k, (types.get(k) || 0) + n(f.total_time));
    }
    const seatOf = (f: (typeof rows)[number]) => ((f.seat || '').toUpperCase() === 'CABIN' ? 'MIDDLE' : (f.seat || '').toUpperCase());

    const groups: BankGroup[] = [
      { title: 'Role', unit: 'h', items: CREW_ROLES.map((r) => ({ label: r.long, v: hoursWhere((f) => (f.role || '').toUpperCase() === r.key) })) },
      { title: 'Seat', unit: 'h', items: CREW_SEATS.map((s) => ({ label: s.label, v: hoursWhere((f) => seatOf(f) === s.key) })) },
      { title: 'Conditions', unit: 'h', items: [
        { label: 'Night', v: sum((f) => n(f.night)) }, { label: 'NVG', v: sum((f) => n(f.nvg)) },
        { label: 'Formation', v: hoursWhere((f) => !!n(f.formation)) }, { label: 'Training', v: hoursWhere((f) => !!n(f.training)) },
      ] },
      { title: 'Aircraft', unit: 'h', items: [...types.entries()].sort((a, b) => b[1] - a[1]).map(([label, v]) => ({ label, v })) },
      { title: 'Flights', unit: '', items: [
        { label: 'All', v: rows.length }, { label: 'Night', v: rows.filter((f) => n(f.night) > 0).length },
        { label: 'NVG', v: rows.filter((f) => n(f.nvg) > 0).length },
        { label: 'Lead', v: rows.filter((f) => n(f.formation) && formationPos(f.formation_pos) === 'LEAD').length },
        { label: 'Trail', v: rows.filter((f) => n(f.formation) && formationPos(f.formation_pos) === 'TRAIL').length },
      ] },
      { title: 'Fire', unit: '', items: [
        { label: 'Marksman', v: sum((f) => n(f.marksman_rounds)) }, { label: 'Door gunnery', v: sum((f) => n(f.live_rounds)) },
      ] },
      { title: 'Rope', unit: '', items: [
        { label: 'Rappel', v: sum((f) => n(f.rappels)) }, { label: 'Fast rope', v: sum((f) => n(f.fast_ropes)) },
      ] },
      { title: 'Winch', unit: '', items: [
        { label: 'Operator', v: sum((f) => n(f.hoist_operator)) }, { label: 'Rescue swimmer', v: sum((f) => n(f.hoist_swimmer)) },
      ] },
      { title: 'Dust off', unit: '', items: [
        { label: 'CASEVAC', v: sum((f) => n(f.casevac)) }, { label: 'MEDEVAC', v: sum((f) => n(f.medevac)) },
      ] },
      { title: 'Cargo', unit: '', items: [
        { label: 'Sling load', v: sum((f) => n(f.sling_loads)) }, { label: 'Bambi bucket', v: sum((f) => n(f.bambi_drops)) },
      ] },
    ];
    return { total, groups };
  }, [flights, range]);

  return <HoursBankView C={C} total={total} groups={groups} range={range} onRange={setRange} />;
}
