// Crew-loggbokens pass och statistik som skärmarna visar. Normalt = crew-loggboken (useCrewFlightStore). Medan Blades
// introduction kör i crew-läget och loggboken är helt tom (tourStore.demo) visas i stället DEMO-passen ur
// constants/tourCrewDemo, så att dashboarden, Logbook, Fleet och Insights inte står tomma. Ingenting skrivs till
// databasen: demon försvinner när rundturen slutar (demo nollställs i tourStore).
import { useMemo } from 'react';
import { useCrewFlightStore } from '../store/crewFlightStore';
import { useTourStore } from '../store/tourStore';
import { demoCrewFlights } from '../constants/tourCrewDemo';
import { crewStats, type CrewStats } from '../utils/crewStats';
import type { CrewFlight } from '../db/crew';

export function useCrewData(): { flights: CrewFlight[]; stats: CrewStats; demo: boolean } {
  const flights = useCrewFlightStore((s) => s.flights);
  const stats = useCrewFlightStore((s) => s.stats);
  const demo = useTourStore((s) => s.active && s.demo && s.mode === 'crew');
  return useMemo(() => {
    if (!demo) return { flights, stats, demo };
    const rows = demoCrewFlights();
    return { flights: rows, stats: crewStats(rows), demo };
  }, [demo, flights, stats]);
}

/** Rundturens exempelpass (Log flight), bara medan crew-rundturen kör. Visas överst i loggbokslistan. */
export function useCrewTourExample(): CrewFlight | null {
  return useTourStore((s) => (s.active && s.mode === 'crew' ? s.exampleCrew : null));
}
