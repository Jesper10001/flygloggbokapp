// Importen från onboardingen är frivillig (2026-11-30, design https://claude.ai/artifact/X3cTUw5N7V1Vwg8Zv9MUi6).
// NewOnboarding lämnar över till dashboarden först och öppnar importen ovanpå den, så att Save, ✕, dra ned och
// "Skip for now" alltid landar på dashboarden (förut låg betalväggen kvar under, och Not now öppnade samma import igen).
// Här: "Skip for now" uppe till vänster i sidhuvudet och en ruta överst som säger att steget går att göra senare i
// Inställningar. Allt syns bara när sidan öppnats med from=onboarding.
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Colors } from '../../constants/colors';

export type ImportKind = 'scan' | 'file' | 'totals';

const TEXT: Record<ImportKind, string> = {
  scan: 'Bring in your paper logbook now, or skip and do it any time in Settings.',
  file: 'Import your file now, or skip and do it any time in Settings.',
  totals: 'Enter your totals now, or skip and do it any time in Settings.',
};

/** Öppnades sidan från onboardingen? */
export function useFromOnboarding(): boolean {
  const { from } = useLocalSearchParams<{ from?: string }>();
  return from === 'onboarding';
}

/** Till dashboarden efter en import från onboardingen: dashboarden ligger underst i stacken. */
export function leaveToDashboard() {
  if (router.canDismiss()) router.dismissAll();
  else router.replace('/(tabs)');
}

// show = sidans första läge (innan en fil är läst eller ett steg påbörjat): bara då visas rutan och Skip,
// så att ett tryck inte kastar bort det man redan fyllt i (att dra ned arket går som vanligt).
export function OnboardingImportSkip({ kind, show = true, accent = Colors.primary, textColor = Colors.textPrimary }: {
  kind: ImportKind;
  show?: boolean;
  accent?: string;
  textColor?: string;
}) {
  const fromOnboarding = useFromOnboarding();
  if (!fromOnboarding) return null;
  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: show ? () => (
            <TouchableOpacity onPress={() => router.back()} hitSlop={8} accessibilityRole="button"
              accessibilityLabel="Skip for now" style={s.skip}>
              <Text style={[s.skipTxt, { color: accent }]}>Skip for now</Text>
            </TouchableOpacity>
          ) : undefined,
        }}
      />
      {show ? (
        <View style={[s.box, { borderColor: accent + '59', backgroundColor: accent + '14' }]}>
          <Text style={[s.eyebrow, { color: accent }]}>OPTIONAL</Text>
          <Text style={[s.body, { color: textColor }]}>{TEXT[kind]}</Text>
        </View>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  skip: { minHeight: 44, justifyContent: 'center', paddingRight: 8 },
  skipTxt: { fontSize: 16, fontWeight: '600' },
  box: { paddingVertical: 13, paddingHorizontal: 15, borderRadius: 16, borderWidth: 1, gap: 5, marginBottom: 4 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.6 },
  body: { fontSize: 14, lineHeight: 20, opacity: 0.9 },
});
