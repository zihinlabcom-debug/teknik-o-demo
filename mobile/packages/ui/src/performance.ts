// Development-only JS timings; never presented as native UI FPS or cold-start acceptance.
const started = performance.now();
const marks: Array<{
    name: string;
    ms: number;
}> = [];
export function mark(name: 'shell-mounted' | 'home-mounted') { if (__DEV__) {
    marks.push({ name, ms: performance.now() - started });
    if (marks.length > 20)
        marks.shift();
} }
export function timings() { return marks.map(m => ({ ...m })); }
export function sampleJsFrames(done: (result: {
    samples: number;
    longFrames: number;
    maxIntervalMs: number;
}) => void) { let active = true, id = 0, last = 0, count = 0, long = 0, max = 0; function tick(now: number) { if (!active)
    return; if (last) {
    const dt = now - last;
    count++;
    if (dt > 34)
        long++;
    max = Math.max(max, dt);
} last = now; if (count < 120)
    id = requestAnimationFrame(tick);
else
    done({ samples: count, longFrames: long, maxIntervalMs: max }); } id = requestAnimationFrame(tick); return () => { active = false; cancelAnimationFrame(id); }; }
