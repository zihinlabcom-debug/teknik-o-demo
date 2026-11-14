import React from 'react';
import { Redirect, Tabs } from 'expo-router';
import { useSession, Loading } from '@hizmetpey/ui';
import { TabBar, tabs } from '../../src/design';
export default function ProtectedLayout() {
  const session = useSession();
  if (session.state === 'loading') return <Loading />;
  if (session.state !== 'ready') return <Redirect href="/login" />;
  return <Tabs tabBar={({ state, navigateToTab }) => <TabBar active={state.routes[state.index].name} onSelect={name => { const route = state.routes.find(item => item.name === name); if (route) navigateToTab(route.key); }} />} screenOptions={{ headerShown: false }}>
    {tabs.map(tab => <Tabs.Screen key={tab.key} name={tab.key} options={{ title: tab.label }} />)}
  </Tabs>;
}
