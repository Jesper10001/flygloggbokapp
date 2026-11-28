// Android-filen (2026-11-27, användarbeslut): en begränsad Blades med BARA crew-loggboken, installerad som lokal APK
// utanför Google Play. Allt som är bundet till iOS (skanning/OCR, iCloud, urklipp, video-overlay, köp via App Store)
// används inte, och kartorna är låsta tills en Google Maps-nyckel finns (react-native-maps kraschar på Android utan
// nyckel). Styrs av plattformen, så att samma JS-paket (även EAS Update) gör rätt på båda: iPhone påverkas inte.
import { Platform } from 'react-native';

/** Bara crew: ingen pilot- eller drönarloggbok, ingen lägesväxling, ingen betalvägg. */
export const CREW_ONLY = Platform.OS === 'android';
/** Kartorna (Global map, flygplatssökningen, bankartan på vädersidan) är låsta tills Google Maps-nyckeln finns. */
export const MAPS_LOCKED = Platform.OS === 'android';
/** Låset heter Face ID på iPhone; på Android är det fingeravtryck eller ansiktsupplåsning (2026-11-28). */
export const BIOMETRIC = Platform.OS === 'android' ? 'fingerprint or face unlock' : 'Face ID';
export const BIOMETRIC_TITLE = Platform.OS === 'android' ? 'Fingerprint or face unlock' : 'Face ID';
