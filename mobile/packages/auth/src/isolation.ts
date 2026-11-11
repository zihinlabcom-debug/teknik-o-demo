export function isolation() { let version = 0; return { invalidate() { version++; }, ticket() { const own = version; return () => own === version; } }; }
