import { AndroidConfig, type ConfigPlugin, withStringsXml } from 'expo/config-plugins';

// Official platform icon sources are kept separate from in-app branding and splash artwork.
const isEasIosBuild = process.env.EAS_BUILD_PLATFORM === 'ios';
const customerTechnicalName = 'HizmetPey Musteri';
const customerDisplayName = 'HizmetPey — Müşteri';
const iosCapabilityPlugins = [
  ['expo-notifications', { mode: 'production', enableRemoteNotifications: true }],
  'expo-apple-authentication',
];

const withCustomerAndroidDisplayName: ConfigPlugin = config =>
  withStringsXml(config, config => {
    config.modResults = AndroidConfig.Strings.setStringItem(
      [AndroidConfig.Resources.buildResourceItem({ name: 'app_name', value: customerDisplayName })],
      config.modResults,
    );
    return config;
  });

export default { expo: {
  // EAS resolves credentials before EAS_BUILD_PLATFORM is guaranteed to exist,
  // so the technical native target name must be ASCII-stable in every phase.
  name: customerTechnicalName, owner: 'samedkaracas-team', slug: 'hizmetpey-customer-technical', scheme: 'hizmetpey-customer-dev', version: '0.0.1',
  orientation: 'portrait', userInterfaceStyle: 'light', icon: './assets/app-icon.png',
  plugins: ['expo-router', 'expo-secure-store', ['expo-image-picker', { photosPermission: 'HizmetPey, profil fotoğrafınızı seçebilmeniz için fotoğraf arşivinize erişir.', cameraPermission: false, microphonePermission: false }], ...(isEasIosBuild?iosCapabilityPlugins:[]), ...(!isEasIosBuild&&process.env.EXPO_PUBLIC_DEVICE_NOTIFICATIONS_ENABLED==='true'?['expo-notifications']:[]), ...(!isEasIosBuild&&process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED==='true'?['expo-apple-authentication']:[]), ['expo-splash-screen', {
    image: './assets/brand-transparent.png', imageWidth: 180, resizeMode: 'contain', backgroundColor: '#082B4C',
  }], withCustomerAndroidDisplayName],
  ios: { usesAppleSignIn:isEasIosBuild||process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED==='true', bundleIdentifier: 'com.hizmetpey.musteri', buildNumber: '2', supportsTablet: false, infoPlist: { CFBundleDisplayName: customerDisplayName } },
  android: { package: 'com.hizmetpey.customer.development', adaptiveIcon: { foregroundImage: './assets/adaptive-icon-foreground.png', backgroundImage: './assets/adaptive-icon-background.png', backgroundColor: '#FFFFFF' } },
  web: { output: 'single' }, extra: { technicalPrototype: true, eas: { projectId: '50bc1ccd-c593-4ec4-a5a8-0efb2c38460b' } },
} };
