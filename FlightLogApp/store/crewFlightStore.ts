// Crew-loggbokens flygningar i minnet + statistiken (utils/crewStats). Laddas om vid fokus på crew-flikarna.
import { create } from 'zustand';
import { getCrewFlights, type CrewFlight } from '../db/crew';
import { crewStats, type CrewStats } from '../utils/crewStats';

interface CrewFlightStore {
  flights: CrewFlight[];
  stats: CrewStats;
  loaded: boolean;
  load: () => Promise<void>;
}

export const useCrewFlightStore = create<CrewFlightStore>((set) => ({
  flights: [],
  stats: crewStats([]),
  loaded: false,
  load: async () => {
    try {
      const flights = await getCrewFlights();
      set({ flights, stats: crewStats(flights), loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
}));
