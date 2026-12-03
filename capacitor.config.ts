import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'dev.kubovibe.app',
  appName: 'kubovibe',
  // The native shell must bundle the local build (`npm run build && npx cap sync`).
  // A `server.url` here makes Capacitor load a remote preview instead of `dist`,
  // which is why the mobile app showed stale or raw code.
  webDir: 'dist',
  // Sem log do Capacitor no logcat (nem no APK debug de teste): o CapacitorCookies logava a URL de
  // consentimento do SDK do Vertal Node com a developer key na query. Builds release já não logavam.
  loggingBehavior: 'none',
  android: {
    allowMixedContent: true,
  },
  ios: {
    contentInset: 'always',
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
