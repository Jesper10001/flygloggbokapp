// Avsändarens och mottagarens handgrepp runt services/flightShare (som är en ren modul): dela som länk eller
// fil, och öppna en delad flygning ur en fil. All delning går via services/shareFile (delningsrutan köar
// appens egna popup-rutor medan den är uppe).
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import { getSetting, setSetting } from '../db/flights';
import { shareFileAsync, shareUrlAsync } from './shareFile';
import { buildSharePayload, senderFor, toShareLink, toShareFileText, shareFileName, shareTitle, decodeSharedFlight, type SharedPayload, type DecodeResult, type ShareAs } from './flightShare';

export type ShareIdentity = { name: string; callsign: string; preferred: ShareAs };

/** Avsändarens namn och callsign ur profilen och senaste valet. Varken namn eller callsign → null (appen ber om det). */
export async function getShareIdentity(): Promise<ShareIdentity | null> {
  const first = ((await getSetting('profile_first_name').catch(() => '')) ?? '').trim();
  const last = ((await getSetting('profile_last_name').catch(() => '')) ?? '').trim();
  const callsign = ((await getSetting('profile_initials').catch(() => '')) ?? '').trim();
  const name = `${first} ${last}`.trim();
  if (!name && !callsign) return null;
  const preferred: ShareAs = (await getSetting('share_as').catch(() => '')) === 'callsign' && callsign ? 'callsign' : name ? 'name' : 'callsign';
  return { name, callsign, preferred };
}

/** Finns både namn och callsign (och de skiljer sig) får avsändaren välja hur mottagaren ser dem. */
export const shareNeedsChoice = (id: ShareIdentity) => !!id.name && !!id.callsign && id.name.toLowerCase() !== id.callsign.toLowerCase();

/** Paketet med avsändaren som namn eller callsign. Valet sparas och föreslås nästa gång. */
export async function payloadForFlight(flight: Record<string, any>, id: ShareIdentity, as: ShareAs): Promise<SharedPayload> {
  if (shareNeedsChoice(id)) await setSetting('share_as', as).catch(() => {});
  return buildSharePayload(flight, senderFor(id, as));
}

/** Delningsrutan med flygningen som webblänk (https://blades-app.com/f#d=…, 2026-12-01): tryckbar i SMS, WhatsApp och
 *  mejl på iPhone och Android; sidan öppnar Blades. AirDrop öppnar sidan i Safari (universal links i nästa bygge). */
export async function shareFlightLink(p: SharedPayload): Promise<void> {
  await shareUrlAsync(toShareLink(p), shareTitle(p));
}

/** Delningsrutan med flygningen som fil (.bladesflight): ger bland annat "Save to Files". */
export async function shareFlightFile(p: SharedPayload): Promise<void> {
  const path = (FileSystem.cacheDirectory ?? FileSystem.documentDirectory) + shareFileName(p);
  await FileSystem.writeAsStringAsync(path, toShareFileText(p), { encoding: FileSystem.EncodingType.UTF8 });
  await shareFileAsync(path, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Blades flight' });
}

/** Välj en fil och läs flygningen ur den. null = användaren avbröt. */
export async function pickSharedFlightFile(): Promise<DecodeResult | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  if ((a.size ?? 0) > 100000) return { ok: false, reason: 'unreadable' };
  try {
    const text = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.UTF8 });
    return decodeSharedFlight(text);
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}
