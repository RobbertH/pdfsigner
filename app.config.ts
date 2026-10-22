import type { ConfigContext, ExpoConfig } from 'expo/config';

// Build number / versionCode are injected by CI (GitHub run number) so every
// store upload is unique. Locally they fall back to 1.
const buildNumber = process.env.BUILD_NUMBER ?? '1';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Paraf',
  slug: 'pdfsigner',
  version: '1.0.0',
  scheme: 'pdfsigner',
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: 'com.faberfuturi.paraf',
    buildNumber,
    supportsTablet: true,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      // App Store Connect (ITMS-90737) requires one of these for apps that declare
      // CFBundleDocumentTypes. Paraf copies opened PDFs into its own library instead of
      // editing the original in place, so "No" matches what the import code does.
      LSSupportsOpeningDocumentsInPlace: false,
      // Register as a handler for PDFs so the app shows up in "Open in…" sheets.
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: 'PDF document',
          LSHandlerRank: 'Alternate',
          LSItemContentTypes: ['com.adobe.pdf'],
        },
      ],
    },
  },
  android: {
    package: 'com.faberfuturi.paraf',
    versionCode: Number(buildNumber),
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    intentFilters: [
      {
        action: 'VIEW',
        category: ['DEFAULT', 'BROWSABLE'],
        data: [
          { scheme: 'content', mimeType: 'application/pdf' },
          { scheme: 'file', mimeType: 'application/pdf' },
        ],
      },
    ],
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#ffffff',
      },
    ],
    [
      'expo-sharing',
      {
        android: {
          enabled: true,
          singleShareMimeTypes: ['application/pdf'],
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
});
