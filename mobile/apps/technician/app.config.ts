const isEasIosBuild = process.env.EAS_BUILD_PLATFORM === 'ios';
const iosCapabilityPlugins = [
  ['expo-notifications', { mode: 'production', enableRemoteNotifications: true }],
  'expo-apple-authentication',
];

export default { expo: { name: 'HizmetPey Hizmet Veren', owner: 'samedkaracas-team', slug: 'hizmetpey-technician-technical', scheme: 'hizmetpey-technician-dev', version: '0.0.1', orientation: 'portrait', plugins: ['expo-router', 'expo-secure-store', ['expo-image-picker', { photosPermission: 'HizmetPey, profil fotoğrafınızı seçebilmeniz için fotoğraf arşivinize erişir.', cameraPermission: false, microphonePermission: false }], ...(isEasIosBuild?iosCapabilityPlugins:[]), ...(!isEasIosBuild&&process.env.EXPO_PUBLIC_DEVICE_NOTIFICATIONS_ENABLED==='true'?['expo-notifications']:[]), ...(!isEasIosBuild&&process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED==='true'?['expo-apple-authentication']:[])], ios: { usesAppleSignIn:isEasIosBuild||process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED==='true', bundleIdentifier: 'com.hizmetpey.usta', buildNumber: '1' }, android: { package: 'com.hizmetpey.technician.development' }, extra: { technicalPrototype: true, eas: { projectId: '8bc356f8-59c5-4c36-889b-e71cbef90cc9' }, router: { root: 'app' } } } };
