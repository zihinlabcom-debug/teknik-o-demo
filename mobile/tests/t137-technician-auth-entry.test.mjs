import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { createRequire } from "node:module";
import { createApi } from "../packages/api-client/src/index.ts";

const require = createRequire(import.meta.url);
const module = { exports: {} };
const presentation = fs.readFileSync(
  new URL("../apps/technician/src/auth-entry.ts", import.meta.url),
  "utf8",
);
new Function(
  "require",
  "module",
  "exports",
  ts.transpileModule(presentation, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText,
)(require, module, module.exports);

const { technicianLoginDisabled, technicianSocialLoginDisabled } =
  module.exports;
const screens = fs.readFileSync(
  new URL("../apps/technician/src/screens.tsx", import.meta.url),
  "utf8",
);
const config = fs.readFileSync(
  new URL("../apps/technician/app.config.ts", import.meta.url),
  "utf8",
);

test("technician login enables only with active Auth/API configuration and credentials", () => {
  assert.equal(
    technicianLoginDisabled(true, "anonymous", "usta@example.test", "secret"),
    false,
  );
  for (const row of [
    [false, "anonymous", "usta@example.test", "secret"],
    [true, "loading", "usta@example.test", "secret"],
    [true, "anonymous", "", "secret"],
    [true, "anonymous", "   ", "secret"],
    [true, "anonymous", "usta@example.test", ""],
  ]) {
    assert.equal(technicianLoginDisabled(...row), true);
  }
  assert.equal(technicianSocialLoginDisabled(true, "anonymous"), false);
  assert.equal(technicianSocialLoginDisabled(false, "anonymous"), true);
  assert.equal(technicianSocialLoginDisabled(true, "loading"), true);
});

test("welcome and login reuse the existing OAuth functions with branded icons", () => {
  assert.equal((screens.match(/session\.googleLogin\(\)/g) ?? []).length, 2);
  assert.equal((screens.match(/session\.appleLogin\(\)/g) ?? []).length, 2);
  assert.equal((screens.match(/provider="google"/g) ?? []).length, 2);
  assert.equal((screens.match(/provider="apple"/g) ?? []).length, 2);
  assert.match(screens, /auth-t119\/google-g\.png/);
  assert.match(screens, /auth-t119\/apple-logo-white\.png/);
  assert.match(screens, /Google ile Devam Et/);
  assert.match(screens, /Apple ile Devam Et/);
});

test("public auth flow excludes Studio preview controls and keeps supported links", () => {
  const start = screens.indexOf("export function WelcomeScreen");
  const end = screens.indexOf("function OwnProfileDetails", start);
  const authFlow = screens.slice(start, end);
  assert.doesNotMatch(authFlow, /Tasarımı incele|Tasarım önizlemesi/);
  assert.match(authFlow, /Hesabıma giriş yap/);
  assert.match(authFlow, /Kayıt Ol/);
  assert.match(authFlow, /Şifremi Unuttum/);
});

test("Expo Router remains pinned to the real technician app root", () => {
  assert.match(config, /router:\s*\{\s*root:\s*["']app["']\s*\}/);
});

test("technician branch Preview origin is accepted and an unrelated origin is rejected", () => {
  assert.doesNotThrow(() =>
    createApi(
      "https://teknik-o-technician-git-codex-t112-native-mobile-teknik-o.vercel.app",
      async () => null,
    ),
  );
  assert.throws(
    () => createApi("https://production.example.com", async () => null),
    /invalid_api_origin/,
  );
});
