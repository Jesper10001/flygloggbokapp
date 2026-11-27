// "Manage app data": inventering av all användarinlagd data, per loggbok (pilot, drönare, crew), och radering av EN
// loggbok i taget (2026-11-27, användarbeslut: aldrig alla tre på en gång, och aldrig tillbaka till onboardingen).
// Profil, inställningar, egna platser och favoritflygplatser delas av loggböckerna och raderas aldrig här.
// Promo-koder ligger på Cloudflare och påverkas ej.
import { getDatabase } from './database';

export interface DataInventory {
  flights: number;
  droneFlights: number;
  aircraft: number;
  drones: number;
  logbooks: number;
  certificates: number;
  templates: number;
  media: number;
  customPlaces: number;
  crewFlights: number;   // crew-loggboken (2026-11-27)
  crewAircraft: number;
  mediaPilot: number;    // flygningar med bild/video per loggbok
  mediaDrone: number;
  mediaCrew: number;
  droneBooks: number;    // drönarens digitala böcker (logbook_books kind='drone'); logbooks = pilotens
  profileName: string;
}

async function count(sql: string): Promise<number> {
  try {
    const db = await getDatabase();
    const r = await db.getFirstAsync<{ c: number }>(sql);
    return r?.c ?? 0;
  } catch { return 0; }
}

export async function getUserDataInventory(): Promise<DataInventory> {
  const db = await getDatabase();
  let profileName = '';
  try {
    const f = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key='profile_first_name'");
    const l = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key='profile_last_name'");
    profileName = `${f?.value ?? ''} ${l?.value ?? ''}`.trim();
  } catch { /* ignore */ }

  // Media = flygningar med länkad bild/video: både uppladdade (photo_uri) OCH synkade referenser
  // (photo_local_id, från fotobiblioteks-synken), för pilot + drönare. Annars visade raden 0 efter sync.
  const MEDIA_WHERE = "(photo_uri IS NOT NULL AND photo_uri <> '') OR (photo_local_id IS NOT NULL AND photo_local_id <> '')";
  const [flights, droneFlights, aircraft, drones, logbooks, certificates, templates, mediaPilot, mediaDrone, customPlaces, crewFlights, crewAircraft, mediaCrew, droneBooks] = await Promise.all([
    count('SELECT COUNT(*) c FROM flights'),
    count('SELECT COUNT(*) c FROM drone_flights'),
    count('SELECT COUNT(*) c FROM aircraft_registry'),
    count('SELECT COUNT(*) c FROM drone_registry'),
    count("SELECT COUNT(*) c FROM logbook_books WHERE kind != 'drone'"),
    count('SELECT COUNT(*) c FROM drone_certificates'),
    count('SELECT COUNT(*) c FROM custom_templates'),
    count(`SELECT COUNT(*) c FROM flights WHERE ${MEDIA_WHERE}`),
    count(`SELECT COUNT(*) c FROM drone_flights WHERE ${MEDIA_WHERE}`),
    count('SELECT COUNT(*) c FROM icao_airports WHERE custom = 1 OR COALESCE("temporary",0) > 0'),
    count("SELECT COUNT(*) c FROM crew_flights WHERE source != 'backfill'"),
    count('SELECT COUNT(*) c FROM crew_aircraft'),
    count("SELECT COUNT(*) c FROM crew_flights WHERE photo_uri IS NOT NULL AND photo_uri <> ''"),
    count("SELECT COUNT(*) c FROM logbook_books WHERE kind = 'drone'"),
  ]);
  const media = mediaPilot + mediaDrone + mediaCrew;

  return { flights, droneFlights, aircraft, drones, logbooks, certificates, templates, media, customPlaces, crewFlights, crewAircraft, mediaPilot, mediaDrone, mediaCrew, droneBooks, profileName };
}

export type LogbookPart = 'pilot' | 'drone' | 'crew';

// Tabellerna som hör till varje loggbok. Delade tabeller (settings, egna platser i icao_airports, favorite_airports)
// finns inte med, så en radering lämnar profilen, inställningarna och onboardingen (has_onboarded) orörda.
const PART_SQL: Record<LogbookPart, string[]> = {
  pilot: [
    'DELETE FROM flights',
    'DELETE FROM flight_photos',
    'DELETE FROM audit_log',
    "DELETE FROM bulk_edit_changes WHERE edit_id IN (SELECT id FROM bulk_edits WHERE mode = 'pilot')",
    "DELETE FROM bulk_edits WHERE mode = 'pilot'",
    'DELETE FROM aircraft_registry',
    'DELETE FROM aircraft_aliases',
    "DELETE FROM logbook_books WHERE kind != 'drone'",
    'DELETE FROM custom_templates',
    'DELETE FROM scan_summaries',
    'DELETE FROM ocr_learned',
  ],
  drone: [
    'DELETE FROM drone_flights',
    'DELETE FROM drone_registry',
    'DELETE FROM drone_certificates',
    "DELETE FROM bulk_edit_changes WHERE edit_id IN (SELECT id FROM bulk_edits WHERE mode = 'drone')",
    "DELETE FROM bulk_edits WHERE mode = 'drone'",
    "DELETE FROM logbook_books WHERE kind = 'drone'",
  ],
  crew: [
    'DELETE FROM crew_flights',
    'DELETE FROM crew_aircraft',
    'DELETE FROM crew_audit_log',
  ],
};

/** Raderar EN loggbok (flygningar, flotta, böcker, historik). De andra två loggböckerna rörs inte. */
export async function wipeLogbookPart(part: LogbookPart): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const sql of PART_SQL[part]) {
      try { await db.runAsync(sql); } catch { /* saknad tabell i en äldre databas → hoppa */ }
    }
  });
}
