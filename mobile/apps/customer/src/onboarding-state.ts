export const onboardingKey = 'hp-customer-onboarding-t116-v1';
export type OnboardingStorage = { read: () => Promise<string | null>; write: (value: string) => Promise<void> };
export async function onboardingCompleted(storage: OnboardingStorage) {
  try { return await storage.read() === 'completed'; } catch { return false; }
}
export async function completeOnboarding(storage: OnboardingStorage) {
  try { await storage.write('completed'); return true; } catch { return false; }
}
// preview must come from CustomerProvider's existing __DEV__-gated preview state.
export function onboardingEntry(ready: boolean, completed: boolean, preview = false): 'home' | 'login' | 'onboarding' {
  return preview || ready ? 'home' : completed ? 'login' : 'onboarding';
}
export function loginEntry(ready: boolean, preview: boolean, inspectAuth: string | string[] | undefined): 'home' | null {
  // The query only keeps the public login artwork visible in the offline gallery.
  // It never grants a session or changes access to any protected route.
  return preview ? inspectAuth === '1' ? null : 'home' : ready ? 'home' : null;
}
