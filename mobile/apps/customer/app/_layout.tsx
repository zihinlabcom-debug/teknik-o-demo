import React from 'react';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CustomerProvider } from '../src/context';
export default function Layout() { return <SafeAreaProvider><CustomerProvider><Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: '#F5F7FA' } }} /></CustomerProvider></SafeAreaProvider>; }
