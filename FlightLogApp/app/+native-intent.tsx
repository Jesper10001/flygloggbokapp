// Adresser som iOS lämnar till appen (2026-12-01, bygge 20/21).
// - En fil som öppnas i Blades (Meddelanden, AirDrop, Filer) kommer som file://…; den går till app/open-file.tsx
//   (services/openFile.ts).
// - En delad flygning som universal link (https://blades-app.com/f#d=…, app.json associatedDomains och
//   website-v5/.well-known/apple-app-site-association) går till flygningens mottagarskärm, som appens egen länk.
// Vid kallstart tar app/_layout.tsx hand om båda när databasen är öppen (Linking.getInitialURL), så då går vi bara
// till startsidan här. Allt annat (blades://shared-flight …) går vidare som förut.

const WEB_SHARE = /^https?:\/\/(www\.)?blades-app\.com\/f\b/i;

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  try {
    const p = String(path ?? '');
    if (/^file:\/\//i.test(p)) return initial ? '/' : `/open-file?uri=${encodeURIComponent(p)}`;
    if (WEB_SHARE.test(p)) {
      if (initial) return '/';
      const d = p.match(/[?&#]d=([^&#]+)/)?.[1];
      return d ? `/shared-flight?d=${d}` : '/';
    }
  } catch { /* som förut */ }
  return path;
}
