import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import {
  providerPayment,
  providerOutcome,
} from "../apps/customer/src/provider-sandbox-contract.ts";
import { parseMobileFunding } from "../packages/ui/src/funding-contract.ts";
const id = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0"),
  owner = id(1),
  parent = id(2),
  intent = id(3),
  cost = id(4),
  tick = () => new Promise((r) => setImmediate(r)),
  jsx = (type, props) => ({ type, props }),
  nodes = (n) =>
    !n || typeof n !== "object"
      ? []
      : [n, ...[n.props?.children].flat(Infinity).flatMap(nodes)];
const provider = () => ({
  ownerId: owner,
  intentId: intent,
  requestId: parent,
  purpose: "initial",
  provider: "iyzico",
  environment: "sandbox",
  currency: "TRY",
  amountMinor: 125005,
  status: "pending_authorization",
  uncertain: false,
  canAuthorize: true,
  canReconcile: true,
});
const funding = (role) => ({
  ownerId: owner,
  parentId: parent,
  requestId: parent,
  role,
  held: false,
  finalizing: false,
  canPrepareRetry: role === "customer",
  canRequestReview: role === "technician",
  funding: {
    approvedMinor: 125005,
    securedMinor: 100000,
    fullySecured: false,
    parts: [
      {
        intentId: intent,
        costId: cost,
        purpose: "additional",
        attempt: 1,
        status: "authorization_failed",
        amountMinor: 25005,
        approvalVersion: 2,
        secured: false,
        uncertain: false,
        canRetry: role === "customer",
      },
    ],
  },
});
function harness(kind = "provider", role = "customer", initialReview = false) {
  let cursor = 0,
    read = async () => (kind === "provider" ? provider() : funding(role)),
    write = async () =>
      kind === "provider"
        ? {
            payment: {
              ...provider(),
              status: "authorized",
              canAuthorize: false,
            },
            outcome: {
              outcome: "succeeded",
              coreApplied: true,
              distributionStarted: true,
              reconciliationRequired: false,
            },
          }
        : {
            ...funding(role),
            ...(role === "technician"
              ? { held: true, canRequestReview: false }
              : {}),
          };
  const slots = [],
    calls = [],
    alerts = [],
    react = {
      useRef(v) {
        const i = cursor++;
        return slots[i] ?? (slots[i] = { current: v });
      },
      useState(v) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = typeof v === "function" ? v() : v;
        return [
          slots[i],
          (n) => (slots[i] = typeof n === "function" ? n(slots[i]) : n),
        ];
      },
      useEffect(fn, deps) {
        const i = cursor++,
          old = slots[i];
        if (!old || deps.some((v, n) => v !== old.deps[n])) {
          old?.cleanup?.();
          slots[i] = { deps, cleanup: fn() };
        }
      },
    },
    session = { role, account: { id: owner, role }, state: "ready" },
    method = kind === "provider" ? "providerSandboxPayment" : "funding";
  session[method] = async (id, body, signal) => {
    calls.push({ id, body, signal, owner: session.account.id });
    return body === undefined ? read() : write(body);
  };
  const modules = {
      react,
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "react-native": {
        ...Object.fromEntries(
          ["View", "Text", "TextInput", "Pressable", "ActivityIndicator"].map(
            (x) => [x, x],
          ),
        ),
        Alert: { alert: (...args) => alerts.push(args) },
      },
      "@hizmetpey/ui": { useSession: () => session },
      "./index": { useSession: () => session },
      "./provider-sandbox-contract": { providerPayment, providerOutcome },
      "./funding-contract": { parseMobileFunding },
      "./design": Object.fromEntries(
        ["Card", "Heading", "Body", "Field", "Button", "Notice"].map((x) => [
          x,
          x,
        ]),
      ),
    },
    out = {},
    file =
      kind === "provider"
        ? "apps/customer/src/provider-sandbox-payment.tsx"
        : "packages/ui/src/funding-status.tsx";
  new Function(
    "require",
    "exports",
    ts.transpileModule(
      fs.readFileSync(new URL("../" + file, import.meta.url), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText,
  )((k) => {
    assert.ok(k in modules, k);
    return modules[k];
  }, out);
  let tree;
  const render = () => {
    cursor = 0;
    tree =
      kind === "provider"
        ? out.ProviderControls({ id: intent, initialReview })
        : out.FundingStatus({
            id: parent,
            renderProvider: (value, uncertain) =>
              jsx("ProviderChild", { intentId: value, uncertain }),
          });
    return tree;
  };
  return {
    calls,
    session,
    alerts,
    render,
    read: (fn) => (read = fn),
    write: (fn) => (write = fn),
    text: () =>
      nodes(tree)
        .filter((n) => ["Text", "Body", "Notice", "Heading"].includes(n.type))
        .flatMap((n) => [n.props.children].flat(Infinity))
        .join(" "),
    password(value) {
      const f = nodes(tree).find(
        (n) => n.type === "Field" || n.type === "TextInput",
      );
      assert.ok(f);
      f.props.onChangeText(value);
    },
    press(label) {
      const n = nodes(tree).find((n) => n.props?.label === label);
      assert.ok(n, label);
      assert.notEqual(n.props.disabled, true);
      n.props.onPress();
    },
    confirm() {
      alerts.at(-1)[2].at(-1).onPress();
    },
    find: (label) => nodes(tree).find((n) => n.props?.label === label),
    children: () => nodes(tree).filter((n) => n.type === "ProviderChild"),
  };
}
test("Provider UI submits only explicit documented preset after confirmation and clears password [actual component mock API]", async () => {
  const h = harness();
  h.render();
  await tick();
  h.render();
  assert.equal(h.calls.length, 1);
  h.password("synthetic");
  h.render();
  h.press("Başarı Senaryosu Test Kartıyla Dene");
  assert.equal(h.calls.length, 1);
  h.confirm();
  h.confirm();
  await tick();
  h.render();
  assert.deepEqual(h.calls[1].body, {
    action: "authorize",
    preset: "success",
    currentPassword: "synthetic",
  });
  assert.equal(h.calls.length, 2);
  assert.match(h.text(), /dağıtım başlangıcı doğrulandı/);
  assert.doesNotMatch(h.text(), /552879|411111|synthetic/);
});
test("Initial review/unknown provider operation forbids authorize and uses separate reconcile path without replay [actual UI mock]", async () => {
  const h = harness("provider", "customer", true);
  h.render();
  await tick();
  h.render();
  assert.equal(h.find("Başarı Senaryosu Test Kartıyla Dene"), undefined);
  h.password("synthetic");
  h.render();
  h.press("Test İşlemi Durumunu Doğrula");
  await tick();
  h.render();
  assert.deepEqual(h.calls[1].body, {
    action: "reconcile",
    currentPassword: "synthetic",
  });
  const g = harness();
  g.read(async () => ({ ...provider(), uncertain: true, canAuthorize: false }));
  g.render();
  await tick();
  g.render();
  assert.equal(g.find("Başarı Senaryosu Test Kartıyla Dene"), undefined);
  assert.ok(g.find("Test İşlemi Durumunu Doğrula"));
});
test("Provider outage locks replay; old owner response or unpersisted success cannot disclose/claim completion [actual UI mock]", async () => {
  const h = harness();
  h.write(async () => {
    throw Error("synthetic timeout");
  });
  h.render();
  await tick();
  h.render();
  h.password("synthetic");
  h.render();
  h.press("Başarı Senaryosu Test Kartıyla Dene");
  h.confirm();
  await tick();
  h.render();
  assert.equal(h.find("Başarı Senaryosu Test Kartıyla Dene"), undefined);
  h.press("Test Kaydını Yenile");
  h.render();
  await tick();
  h.render();
  assert.equal(h.calls.filter((c) => c.body).length, 1);
  assert.doesNotMatch(h.text(), /dağıtım başlangıcı doğrulandı/);
  const stale = harness();
  let release;
  stale.read(() => new Promise((r) => (release = r)));
  stale.render();
  stale.session.account = { id: id(9), role: "customer" };
  stale.read(async () => {
    throw Error("synthetic403");
  });
  stale.render();
  release(provider());
  await tick();
  stale.render();
  assert.doesNotMatch(stale.text(), /1.250,05/);
  assert.throws(() =>
    providerOutcome(
      {
        outcome: "succeeded",
        coreApplied: true,
        distributionStarted: true,
        reconciliationRequired: false,
      },
      providerPayment(provider(), owner, intent),
    ),
  );
});
test("Funding UI exposes only the existing technician review command, never customer sandbox authorization or transfer [actual UI mock]", async () => {
  const customer = harness("funding", "customer");
  customer.render(); await tick(); customer.render();
  assert.equal(customer.find("Yeni Sandbox Ödeme Denemesini Hazırla"), undefined);
  assert.doesNotMatch(customer.text(), /sandbox|provizyon|transfer tamamlandı|gerçek kazanç/i);
  const h = harness("funding", "technician");
  h.render(); await tick(); h.render(); h.password("synthetic"); h.render();
  h.press("İnceleme İste"); h.confirm(); await tick(); h.render();
  assert.equal(h.calls.length, 2);
  assert.deepEqual(h.calls[1].body, {costId: cost,currentPassword: "synthetic"});
  assert.match(h.text(), /İnceleme isteğiniz alındı/);
  assert.doesNotMatch(h.text(), /transfer tamamlandı|gerçek kazanç/);
});
test("Customer funding uncertainty never exposes provider retry controls or a fabricated successful result [actual UI mock]", async () => {
  const h = harness("funding");
  h.read(async () => {
    const raw = funding("customer");
    Object.assign(raw.funding.parts[0], { uncertain: true, canRetry: false });
    return raw;
  });
  h.render();
  await tick();
  h.render();
  assert.equal(h.find("Yeni Sandbox Ödeme Denemesini Hazırla"), undefined);
  assert.doesNotMatch(h.text(), /başarılı ödeme|provizyon alındı|transfer tamamlandı/i);
  assert.equal(h.calls.filter((c) => c.body).length, 0);
});
test("Funding DTO rejects foreign ownership, role escalation, unsafe retry and leaked internal fields [actual parser]", () => {
  const raw = funding("customer");
  assert.equal(
    parseMobileFunding({ ...raw, review: "PRIVATE" }, owner, parent, "customer")
      .review,
    undefined,
  );
  for (const patch of [
    { ownerId: id(9) },
    { parentId: id(9) },
    { role: "technician" },
    { canRequestReview: true },
    { held: true },
  ])
    assert.throws(() =>
      parseMobileFunding({ ...raw, ...patch }, owner, parent, "customer"),
    );
  for (const part of [
    { ...raw.funding.parts[0], uncertain: true },
    { ...raw.funding.parts[0], secured: true },
    { ...raw.funding.parts[0], amountMinor: NaN },
    { ...raw.funding.parts[0], intentId: "foreign" },
  ])
    assert.throws(() =>
      parseMobileFunding(
        { ...raw, funding: { ...raw.funding, parts: [part] } },
        owner,
        parent,
        "customer",
      ),
    );
  assert.throws(() =>
    providerPayment({ ...provider(), uncertain: true }, owner, intent),
  );
});
