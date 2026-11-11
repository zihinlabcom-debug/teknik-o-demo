// Bounded local instrumentation. Never logs identity, URLs, tokens or form content.
type Sample = { screen: string; mountedAtMs: number };
const samples: Sample[] = [];
export function screenMounted(screen: string) { if (__DEV__) { samples.push({ screen, mountedAtMs: performance.now() }); if (samples.length > 60) samples.shift(); } }
export function localNavigationSamples() { return samples.map(sample => ({ ...sample })); }
export const nativeAcceptance = Object.freeze({ coldStart: 'NOT TESTED — REAL DEVICE REQUIRED', warmStart: 'NOT TESTED — REAL DEVICE REQUIRED', fps: 'NOT TESTED — REAL DEVICE REQUIRED', memory: 'NOT TESTED — REAL DEVICE REQUIRED' });
