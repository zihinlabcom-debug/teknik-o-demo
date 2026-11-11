# T113 native technical foundation

Technical shells only; no T114 design, WebView or release acceptance.

## Layout and dependencies

Base: `3cfa6280db2889b4147903c7d5d25a71f8f6a037`.
Branch: `codex/t112-native-mobile`.
Two independent Expo Router apps: `apps/customer`, `apps/technician`.
Shared packages: contracts, api-client, auth, ui.
Expo 58.0.22, Router 58.0.29, React Native 0.88.1, React 19.3.0 follow Expo's bundledNativeModules.json. Mobile has its own lockfile/dependencies; the web package/lockfile are untouched.

From repository root:

```text
npm ci --prefix mobile
npm run typecheck --prefix mobile
npm test --prefix mobile
npm run start --workspace @hizmetpey/customer --prefix mobile -- --port 8087
npm run start --workspace @hizmetpey/technician --prefix mobile -- --port 8088
npm run export --workspace @hizmetpey/customer --prefix mobile
npm run export --workspace @hizmetpey/technician --prefix mobile
```

Exports are Android/iOS JavaScript/Hermes bundles, not native binaries. The worktree's root node_modules junction reuses installed web dependencies for checks only; never install web dependencies through it. Mobile dependencies are separate.

## Public configuration

No real credentials were copied. Defaults perform no remote login.
EXPO_PUBLIC_SUPABASE_URL must identify ysbaycbflopdmzwfhhnc.
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be that project's public sb_publishable_ key. This prototype deliberately rejects legacy anon and secret keys.
EXPO_PUBLIC_API_URL must be localhost or the appropriate future codex/t112-native-mobile Preview alias. No such Preview was deployed here. No Production fallback.
These variables are public and must never contain server secrets.

## Server prerequisites: remote acceptance BLOCKED

New routes are GET-only under /api/mobile/v1/. Web cookie endpoints remain unchanged in authentication behavior.
Runtime needs explicit T113_MOBILE_READ_ENABLED, staging, simulation-only, isolated TEST URL, real-provider execution disabled, and local development or the approved mobile branch Preview.
The server validates getUser, fresh account role/active/test status, email_account_ready, then calls the proposed no-argument mobile_session_is_active RPC with the user's JWT.
That RPC does not exist in the reviewed customer/technician schema. Its absence returns 503 session_verification_unavailable before business data is read. JWT validity is not treated as immediate revocation proof.
A separately approved forward migration is needed after reviewing actual Auth schema/expiry rules. It must return only a boolean scoped to auth.uid() and the verified session_id; no caller-selected identity or exposed auth.sessions data. No migration was prepared or applied here.

## API contract

Responses are private/no-store with Vary: Authorization and safe error codes.
GET account returns id/role/active.
GET categories intersects supported categories with database activity; moving remains unavailable.
Customer GET requests returns up to 50 owned summaries with separate request/operation/payment states.
Technician GET offers/jobs returns up to 50 owned summaries with existing exclusion/assignment rules. Full pagination is follow-up work.
No service, finance, worker or admin mutation is exposed to mobile.
Existing reads execute inside a verified AsyncLocalStorage context. Runtime verification capabilities reject forged contexts. Unrelated web requests retain cookie checks and original default read behavior.

## Session and storage behavior

Supabase SDK processLock serializes refresh. AppState controls refresh; generation tickets discard stale account responses. Logout removes protected screens and local data.
SecureStore uses ASCII JSON chunks of at most 1000 bytes with a final manifest per SDK key/app namespace. Incomplete writes preserve the previous complete record; missing chunks fail closed. No plaintext fallback.
Logout removes local records before requesting provider revocation. The SDK's JWT-taking admin.signOut method is used solely for user-session logout with local scope, never with an administrative credential. Remote failure remains unverified while local records are cleared.
Storage tests use a 2KiB-limited in-memory double. Actual Keychain/Keystore, backup/reinstall, biometrics and power-loss behavior remain NOT TESTED.

## Performance and acceptance limits

ui/src/performance.ts provides bounded local JS startup/navigation marks and an opt-in 120-frame JS sampler. It does not measure native UI FPS, OS cold start, native memory or crash rate. No telemetry service is configured.
FlatList virtualizes summaries; backend summary queries are bounded before related reads.
Real Android/iPhone release-like profiling is required for 60 FPS and premium acceptance. No device, simulator or EAS cloud build was run.

## Remaining work

Native onboarding/OTP/recovery/deep links, full profile/address/detail APIs, pagination, push registration, complaint/guarantee screens and all service/finance mutations remain follow-up work.
Before any EAS upload, prepare and inspect an explicit archive excluding existing secrets, reports, evidence and caches. No cloud project/upload was created.
The dependency audit reports 11 moderate toolchain findings involving glob/minimatch and dependent Expo packages. No force-fix/downgrade was applied. This remains an open review item, not a clean release audit.
