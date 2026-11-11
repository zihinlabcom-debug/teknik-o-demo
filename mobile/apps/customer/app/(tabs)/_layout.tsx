import React from 'react';
import { Tabs, Redirect, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCustomer } from '../../src/context';
import { tabs } from '../../src/model';
import { Busy, Icon, c } from '../../src/design';
export default function TabLayout() {
  const data = useCustomer(), insets = useSafeAreaInsets(), path = usePathname();
  const homeFocused = path === '/anasayfa';
  if (data.state === 'loading') return <Busy />;
  if (!data.preview && data.state !== 'ready') return <Redirect href="/login" />;
  return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.copperText, tabBarInactiveTintColor: c.muted,
    tabBarStyle: { height: (homeFocused ? 55 : 66) + Math.max(8, insets.bottom), paddingTop: homeFocused ? 4 : 9, paddingBottom: Math.max(8, insets.bottom), borderTopColor: c.line, backgroundColor: 'white' },
    tabBarIconStyle: homeFocused ? { width: 26, height: 26 } : undefined,
    tabBarLabelStyle: homeFocused ? { fontSize: 11, lineHeight: 14, fontWeight: '600', paddingTop: 0, flexShrink: 0 } : { fontSize: 11, fontWeight: '600', paddingTop: 4 }, animation: 'fade' }}>
    {tabs.map(tab => <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.label, tabBarAccessibilityLabel: tab.label,
      tabBarIcon: ({ color, focused }) => <Icon name={tab.icon} color={homeFocused && focused ? c.copper : typeof color === 'string' ? color : c.navy} size={homeFocused ? 26 : 24} filled={homeFocused && focused} /> }} />)}
  </Tabs>;
}
