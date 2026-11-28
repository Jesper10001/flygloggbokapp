// Android-filen (2026-11-28): helskärmssidor utan egen rubrikrad (modal + headerShown: false) ritas på Android under
// statusraden (edge-to-edge), medan iPhone visar dem som ark under den. Sidans rot lägger det här som paddingTop så att
// ✕ och rubriken hamnar under statusraden. På iPhone är det alltid 0 (ingenting ändras där).
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export function useAndroidTopInset(): number {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'android' ? insets.top : 0;
}

/** Nederkanten på Android (gestfältet/navigationsfältet ligger över appen edge-to-edge); 0 på iPhone. */
export function useAndroidBottomInset(): number {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'android' ? insets.bottom : 0;
}
