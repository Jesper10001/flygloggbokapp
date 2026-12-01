// En fil som öppnats i Blades (services/openFile.ts): läs den och gå till rätt mottagarskärm — en hel loggbok
// (app/logbook-receive.tsx) eller en delad flygning (app/shared-flight.tsx). Före onboardingen sparas filen och
// öppnas när dashboarden visas.

import { useEffect } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Colors } from '../constants/colors';
import { getSetting } from '../db/flights';
import { routeForFile, savePendingOpenFile } from '../services/openFile';

export default function OpenFileScreen() {
  const router = useRouter();
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  useEffect(() => {
    let alive = true;
    (async () => {
      const u = String(uri ?? '');
      if (!u) { router.back(); return; }
      const onboarded = await getSetting('has_onboarded').catch(() => null);
      if (!onboarded) {
        await savePendingOpenFile(u);
        if (router.canGoBack()) router.back(); else router.replace('/onboarding' as any);
        return;
      }
      const dest = await routeForFile(u);
      if (alive) router.replace(dest as any);
    })();
    return () => { alive = false; };
  }, [uri]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={s.root} accessibilityLiveRegion="polite">
      <View style={s.card}>
        <ActivityIndicator color={Colors.primary} />
        <Text style={s.text}>Opening the file…</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(4,10,20,0.6)' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 16, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.cardBorder },
  text: { color: Colors.textPrimary, fontSize: 15, fontWeight: '600' },
});
