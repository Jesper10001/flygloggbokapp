// Bildkarusellen på crew-dashboarden (2026-11-26): bilder/videor från crew-flygningarna, nyast först (max 10), i
// samma kortformat som pilotens FlightPhotoCarousel (140 hög, helbredd, snäpper). Syns först när minst en crew-flygning
// har en bild. Ingen delnings-/albumsida som i pilotläget (användarbeslut): bara bilderna. Tryck → flygningens översikt.
import { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { Colors } from '../../constants/colors';
import { crewPreset } from '../../constants/crewAircraft';
import { fmtHM } from '../../utils/crewStats';
import type { CrewFlight } from '../../db/crew';

const GAP = 12;

function MediaCard({ f, w, onPress }: { f: CrewFlight; w: number; onPress: () => void }) {
  const video = f.media_type === 'video';
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    if (!video || !f.photo_uri) return;
    VideoThumbnails.getThumbnailAsync(f.photo_uri, { time: 0 }).then((r) => setThumb(r.uri)).catch(() => {});
  }, [video, f.photo_uri]);
  const src = video ? (thumb ? { uri: thumb } : null) : { uri: f.photo_uri };
  const type = crewPreset(f.aircraft_type)?.type ?? (f.aircraft_type || 'Helicopter');
  const place = f.dep_place && f.arr_place && f.dep_place !== f.arr_place ? `${f.dep_place} → ${f.arr_place}` : (f.dep_place || f.arr_place);
  const date = new Date(f.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.9} style={{ width: w, height: 140, borderRadius: 14, overflow: 'hidden', backgroundColor: Colors.elevated }}
      accessibilityRole="button" accessibilityLabel={`${video ? 'Video' : 'Photo'} from ${type}, ${date}`}>
      {src ? <Image source={src} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
      {video ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.3)' }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play" size={24} color="#000" />
          </View>
        </View>
      ) : null}
      {/* Text nere till vänster (= pilotens PhotoCard): typ och plats, datum · tid, BLADES */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, backgroundColor: 'rgba(0,0,0,0.28)' }}>
        <Text numberOfLines={1} style={{ color: '#fff', fontSize: 13, fontWeight: '800', fontFamily: 'Georgia', letterSpacing: 0.4 }}>{type}{place ? `  ·  ${place}` : ''}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 9, fontFamily: 'Georgia', marginTop: 2 }}>{date} · {fmtHM(f.total_time)}h</Text>
        <Text style={{ color: Colors.gold + 'aa', fontSize: 7, fontWeight: '900', letterSpacing: 2, fontFamily: 'Georgia', marginTop: 4 }}>BLADES</Text>
      </View>
    </TouchableOpacity>
  );
}

export function CrewMediaCarousel({ flights, accent, onOpen }: { flights: CrewFlight[]; accent: string; onOpen: (id: number) => void }) {
  const W = useWindowDimensions().width - 24;
  const [page, setPage] = useState(0);
  const media = flights.filter((f) => !!f.photo_uri).slice(0, 10); // flights är redan nyast först
  if (!media.length) return null;
  return (
    <View style={{ gap: 6 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={W + GAP} decelerationRate="fast"
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / (W + GAP)))}>
        {media.map((f, i) => (
          <View key={f.id} style={{ flexDirection: 'row' }}>
            {i ? <View style={{ width: GAP }} /> : null}
            <MediaCard f={f} w={W} onPress={() => onOpen(f.id)} />
          </View>
        ))}
      </ScrollView>
      {media.length > 1 && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
          {media.map((_, i) => <View key={i} style={{ width: page === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: page === i ? accent : Colors.border }} />)}
        </View>
      )}
    </View>
  );
}
