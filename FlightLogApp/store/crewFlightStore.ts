// Crew-loggbokens flygningar i minnet + statistiken (utils/crewStats). Laddas om vid fokus på crew-flikarna.
// aircraft = crew-flottan man lagt till (db/crewAircraft), aldrig pilotens flotta.
import { create } from 'zustand';
import { getCrewFlights, type CrewFlight } from '../db/crew';
import { syncCrewBackfillDate } from '../db/crewBackfill';
import { getCrewAircraft } from '../db/crewAircraft';
import { crewStats, type CrewStats } from '../utils/crewStats';
import type { CrewAircraftPreset } from '../constants/crewAircraft';
import { useCrewLang } from '../utils/crewLang';

interface CrewFlightStore {
  flights: CrewFlight[];
  stats: CrewStats;
  aircraft: CrewAircraftPreset[];
  loaded: boolean;
  load: () => Promise<void>;
  loadAircraft: () => Promise<void>;
}

export const useCrewFlightStore = create<CrewFlightStore>((set) => ({
  flights: [],
  stats: crewStats([]),
  aircraft: [],
  loaded: false,
  load: async () => {
    useCrewLang.getState().load(); // crew-språket (General i crew-Settings)
    try {
      // Backfill-raden ligger alltid dagen före första flygningen (flyttas efter import/tidigare pass).
      await syncCrewBackfillDate().catch(() => {});
      const [flights, aircraft] = await Promise.all([getCrewFlights(), getCrewAircraft().catch(() => [] as CrewAircraftPreset[])]);
      set({ flights, stats: crewStats(flights), aircraft, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  loadAircraft: async () => {
    try { set({ aircraft: await getCrewAircraft() }); } catch { /* tyst */ }
  },
}));
