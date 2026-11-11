// Source PNG is preserved. R1 uses its alpha cutout; only the OS icon gets a navy canvas.
export default { expo: {
  name: 'HizmetPey — Müşteri', slug: 'hizmetpey-customer-technical', scheme: 'hizmetpey-customer-dev', version: '0.0.1',
  orientation: 'portrait', userInterfaceStyle: 'light', icon: './assets/icon-r1.png',
  plugins: ['expo-router', 'expo-secure-store', ['expo-splash-screen', {
    image: './assets/brand-transparent.png', imageWidth: 180, resizeMode: 'contain', backgroundColor: '#082B4C',
  }]],
  ios: { bundleIdentifier: 'com.hizmetpey.customer.development', supportsTablet: false },
  android: { package: 'com.hizmetpey.customer.development', adaptiveIcon: { foregroundImage: './assets/icon-r1.png', backgroundColor: '#082B4C' } },
  web: { output: 'single' }, extra: { technicalPrototype: true },
} };
