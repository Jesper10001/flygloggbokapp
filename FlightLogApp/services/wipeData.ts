// Radering av EN loggbok i taget (2026-11-27, användarbeslut): pilot, drönare eller crew, aldrig alla tre på en
// gång. Databasdelen ligger i db/appData (wipeLogbookPart); här raderas loggbokens egna mediafiler. iCloud-backupen
// uppdateras av skärmen (app/settings/manage-data, via icloudStore så att synkstatusen stämmer).
// Profil, inställningar och onboarding rörs inte, så appen går aldrig tillbaka till onboardingen efter en radering.
import * as FileSystem from 'expo-file-system/legacy';
import { wipeLogbookPart, type LogbookPart } from '../db/appData';

// Mediamappar per loggbok i appens dokumentkatalog. fleet-cutouts (urklippta flygplansbilder) är en cache som alla
// tre flottor delar och raderas inte.
const PART_DIRS: Record<LogbookPart, string[]> = {
  pilot: ['flight_photos', 'flight_videos'],
  drone: ['drone_photos', 'drone_videos'],
  crew: ['crew_media'],
};

export async function wipeLogbook(part: LogbookPart): Promise<void> {
  await wipeLogbookPart(part);
  for (const d of PART_DIRS[part]) {
    try { await FileSystem.deleteAsync((FileSystem.documentDirectory ?? '') + d + '/', { idempotent: true }); } catch { /* ignore */ }
  }
}
