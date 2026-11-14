import React from 'react';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MobileSessionProvider } from '@hizmetpey/ui';
export default function Layout() {
  return <SafeAreaProvider><MobileSessionProvider role="technician"><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#F6F7FA' } }} /></MobileSessionProvider></SafeAreaProvider>;
}
