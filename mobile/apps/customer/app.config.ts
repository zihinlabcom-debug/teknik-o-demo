// Source PNG is preserved. R1 uses its alpha cutout; only the OS icon gets a navy canvas.
const isEasIosBuild = process.env.EAS_BUILD_PLATFORM === 'ios';
const customerDisplayName = 'HizmetPey — Müşteri';
const iosCapabilityPlugins = [
  ['expo-notifications', { mode: 'production', enableRemoteNotifications: true }],
  'expo-apple-authentication',
];

export default { expo: {
  // EAS credential assignment requires an ASCII-stable native target name. The
  // user-visible iOS name remains unchanged through CFBundleDisplayName below.
  name: isEasIosBuild ? 'HizmetPey Musteri' : customerDisplayName, owner: 'samedkaracas-team', slug: 'hizmetpey-customer-technical', scheme: 'hizmetpey-customer-dev', version: '0.0.1',
  orientation: 'portrait', userInterfaceStyle: 'light', icon: './assets/icon-r1.png',
  plugins: ['expo-router', 'expo-secure-store', ['expo-image-picker', { photosPermission: 'HizmetPey, profil fotoğrafınızı seçebilmeniz için fotoğraf arşivinize erişir.', cameraPermission: false, microphonePermission: false }], ...(isEasIosBuild?iosCapabilityPlugins:[]), ...(!isEasIosBuild&&process.env.EXPO_PUBLIC_DEVICE_NOTIFICATIONS_ENABLED==='true'?['expo-notifications']:[]), ...(!isEasIosBuild&&process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED==='true'?['expo-apple-authentication']:[]), ['expo-splash-screen', {
    image: './assets/brand-transparent.png', imageWidth: 180, resizeMode: 'contain', backgroundColor: '#082B4C',
  }]],
  ios: { usesAppleSignIn:isEasIosBuild||process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED==='true', bundleIdentifier: 'com.hizmetpey.musteri', buildNumber: '1', supportsTablet: false, infoPlist: { CFBundleDisplayName: customerDisplayName } },
  android: { package: 'com.hizmetpey.customer.development', adaptiveIcon: { foregroundImage: './assets/icon-r1.png', backgroundColor: '#082B4C' } },
  web: { output: 'single' }, extra: { technicalPrototype: true, eas: { projectId: '50bc1ccd-c593-4ec4-a5a8-0efb2c38460b' } },
} };
