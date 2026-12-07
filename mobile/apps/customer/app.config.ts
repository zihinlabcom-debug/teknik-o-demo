// Source PNG is preserved. R1 uses its alpha cutout; only the OS icon gets a navy canvas.
export default { expo: {
  name: 'HizmetPey — Müşteri', owner: 'samedkaracas-team', slug: 'hizmetpey-customer-technical', scheme: 'hizmetpey-customer-dev', version: '0.0.1',
  orientation: 'portrait', userInterfaceStyle: 'light', icon: './assets/icon-r1.png',
  plugins: ['expo-router', 'expo-secure-store', ['expo-image-picker', { photosPermission: 'HizmetPey, profil fotoğrafınızı seçebilmeniz için fotoğraf arşivinize erişir.', cameraPermission: false, microphonePermission: false }], ...(process.env.EXPO_PUBLIC_DEVICE_NOTIFICATIONS_ENABLED==='true'?['expo-notifications']:[]), ...(process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED==='true'?['expo-apple-authentication']:[]), ['expo-splash-screen', {
    image: './assets/brand-transparent.png', imageWidth: 180, resizeMode: 'contain', backgroundColor: '#082B4C',
  }]],
  ios: { usesAppleSignIn:process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED==='true', bundleIdentifier: 'com.hizmetpey.musteri', buildNumber: '1', supportsTablet: false },
  android: { package: 'com.hizmetpey.customer.development', adaptiveIcon: { foregroundImage: './assets/icon-r1.png', backgroundColor: '#082B4C' } },
  web: { output: 'single' }, extra: { technicalPrototype: true, eas: { projectId: '50bc1ccd-c593-4ec4-a5a8-0efb2c38460b' } },
} };
