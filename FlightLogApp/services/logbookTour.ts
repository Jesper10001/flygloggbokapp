// "Test user tour" (2026-12-01): rundturen genom en mottagen loggbok (constants/tourSteps.ts, läget 'logbook').
// Siffrorna i texterna räknas ur användarens egna flygningar (simulatorpass och summarader räknas inte).

import { getDatabase } from '../db/database';
import { useTourStore } from '../store/tourStore';
import { tourVars } from './logbookPackage';

export async function logbookTourVarsFromDb(): Promise<Record<string, string>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    "SELECT id, date, dep_place, arr_place, total_time, night, pic, aircraft_type FROM flights WHERE flight_type NOT IN ('summary','sim') AND date != '' AND (remarks IS NULL OR remarks != '[BACKFILL]')",
  );
  return tourVars(rows ?? []);
}

export async function beginLogbookTour(): Promise<void> {
  const vars = await logbookTourVarsFromDb().catch(() => ({} as Record<string, string>));
  useTourStore.getState().start('logbook', vars);
}
