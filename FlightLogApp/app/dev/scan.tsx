// "Dev scan logbook" (Inställningar, bara i TestFlight-bygget): samma skanning som Scan logbook, men för att utveckla
// funktionen. Läget (store/devScanStore) slås på när fotona väljs: granskningen tar då ingen hänsyn till loggbokens
// flygningar eller tidigare skanningar, sparar ingenting och slutar med ett frågeformulär och en rapport att kopiera.
// Den vanliga startsidan (app/import/scan.tsx) hoppas över, eftersom den visar sådant från tidigare skanningar.

import { useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLogbookScanStart } from '../../components/LogbookScanChooser';
import { useDevScanStore } from '../../store/devScanStore';
import { setScanFromOnboarding } from '../../store/scanStore';
import { Colors } from '../../constants/colors';

const POINTS = [
  ['scan-outline', 'Works like Scan logbook: the same reading, the same checks and the same report.'],
  ['eye-off-outline', "Ignores your logbook and your earlier scans, as if Blades were new. Nothing is learned from it."],
  ['ban-outline', 'Saves nothing. The flights are thrown away when you finish.'],
  ['checkmark-done-outline', 'For every question you can say if the red ring sat on the right cell.'],
  ['clipboard-outline', 'At the end: a short questionnaire, then a report with the technical details to copy and send.'],
] as const;

export default function DevScanScreen() {
  const logbookScan = useLogbookScanStart({ replace: true });
  useEffect(() => { setScanFromOnboarding(false); }, []);
  const begin = () => {
    useDevScanStore.getState().start();
    logbookScan.start();
  };
  return (
    <ScrollView style={s.container} contentContainerStyle={s.content}>
      <View style={s.hero}>
        <Text style={s.eyebrow}>TESTFLIGHT · FOR DEVELOPMENT</Text>
        <Text style={s.title}>Dev scan logbook</Text>
        <Text style={s.subtitle}>A scan for improving the scan. It costs coins like a normal scan, about 35 per spread.</Text>
      </View>

      <View style={s.points}>
        {POINTS.map(([icon, text]) => (
          <View key={text} style={s.point}>
            <Ionicons name={icon as any} size={18} color={Colors.primary} />
            <Text style={s.pointText}>{text}</Text>
          </View>
        ))}
      </View>

      <TouchableOpacity style={s.uploadCard} onPress={begin} activeOpacity={0.9} accessibilityRole="button">
        <View style={s.uploadIconWrap}>
          <Ionicons name="camera-outline" size={30} color={Colors.primary} />
        </View>
        <Text style={s.uploadTitle}>Photograph a logbook</Text>
        <Text style={s.uploadSub}>Take the photos now, or choose photos you've already taken.</Text>
      </TouchableOpacity>
      {logbookScan.chooser}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 16, paddingBottom: 40, gap: 14 },
  hero: { gap: 4 },
  eyebrow: { color: Colors.primary, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: Colors.textPrimary, fontSize: 24, fontWeight: '800' },
  subtitle: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20 },
  points: { gap: 10, padding: 14, borderRadius: 14, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.cardBorder },
  point: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  pointText: { flex: 1, color: Colors.textSecondary, fontSize: 13.5, lineHeight: 19 },
  uploadCard: {
    alignItems: 'center', gap: 8, paddingVertical: 26, paddingHorizontal: 18,
    borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Colors.primary + '80',
    backgroundColor: Colors.primary + '0D',
  },
  uploadIconWrap: {
    width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.primary + '1A', borderWidth: 1, borderColor: Colors.primary + '33',
  },
  uploadTitle: { color: Colors.textPrimary, fontSize: 17, fontWeight: '800' },
  uploadSub: { color: Colors.textSecondary, fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
});
