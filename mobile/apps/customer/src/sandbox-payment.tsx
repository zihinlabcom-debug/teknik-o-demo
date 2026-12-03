import { ProviderSandboxPayment } from "./provider-sandbox-payment";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert } from "react-native";
import { useSession } from "@hizmetpey/ui";
import {
  sandboxPayment,
  sandboxOutcome,
  type SandboxPayment,
} from "./sandbox-payment-contract";
import { Card, Heading, Body, Button, Field, Notice } from "./design";
const testPaymentStatusLabels: Record<string, string> = {
  pending_authorization: "Onay bekliyor",
  authorization_failed: "Test işlemi reddedildi",
  authorized: "Test onayı alındı",
  capture_failed: "Test işlemi tamamlanamadı",
  captured: "Test işlemi tamamlandı",
  voided: "Test işlemi iptal edildi",
  partially_refunded: "Kısmi test iadesi",
  refunded: "Test iadesi tamamlandı",
  cancelled: "İptal edildi",
  requires_review: "Kontrol gerekiyor",
};
export function OwnSandboxPayment({ id }: { id: string }) {
  const session = useSession(),
    owner = session.account?.id ?? "",
    [revision, setRevision] = useState(0),
    scope = owner + ":" + id + ":" + revision,
    current = useRef(scope);
  current.current = scope;
  const [stored, setStored] = useState<{
      scope: string;
      value: SandboxPayment;
    } | null>(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    pending = useRef(false),
    controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    setStored(null);
    setError("");
    setPassword("");
    setMessage("");
    setBusy(false);
    pending.current = false;
    if (
      !owner ||
      session.state !== "ready" ||
      session.account?.role !== "customer"
    )
      return () => abort.abort();
    session
      .sandboxPayment(id, undefined, abort.signal)
      .then((raw) => {
        const value = sandboxPayment(raw, owner, id);
        if (!abort.signal.aborted && current.current === scope)
          setStored({ scope, value });
      })
      .catch(() => {
        if (!abort.signal.aborted && current.current === scope)
          setError(
            "Sandbox ödeme kaydı okunamadı veya bu işlem için kayıt yok. Bu sonuç ödeme yapılmadığı anlamına gelmez.",
          );
      });
    return () => abort.abort();
  }, [
    scope,
    owner,
    id,
    session.state,
    session.account?.role,
    session.sandboxPayment,
  ]);
  const value =
    stored?.scope === scope &&
    session.state === "ready" &&
    session.account?.role === "customer"
      ? stored.value
      : null;
  async function decide(approve: boolean) {
    const abort = controller.current;
    if (
      !value?.canDecide ||
      !abort ||
      abort.signal.aborted ||
      current.current !== scope ||
      pending.current ||
      uncertain ||
      !password
    )
      return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    const currentPassword = password;
    setPassword("");
    try {
      const raw = await session.sandboxPayment(
        id,
        { approve, currentPassword },
        abort.signal,
      );
      if (
        !raw ||
        typeof raw !== "object" ||
        !("payment" in raw) ||
        !("outcome" in raw)
      )
        throw Error("invalid_result");
      const next = sandboxPayment(raw.payment, owner, id),
        outcome = sandboxOutcome(raw.outcome, next);
      if (!abort.signal.aborted && current.current === scope) {
        setStored({ scope, value: next });
        setUncertain(outcome.reconciliationRequired);
        setMessage(
          outcome.reconciliationRequired
            ? "Simülasyon sonucu mutabakat bekliyor. Tekrar provizyon göndermeyin."
            : outcome.distributionStarted
              ? "Sahte provizyon ve canonical dağıtım başlangıcı sunucudan doğrulandı."
              : outcome.paymentStatus === "authorization_failed"
                ? "Sahte provizyon reddedildi; bu istek dağıtımı başlatmadı."
                : "Provizyon kaydı var; dağıtım başlangıcı doğrulanmadı.",
        );
      }
    } catch {
      if (!abort.signal.aborted && current.current === scope) {
        setUncertain(true);
        setError(
          "Gönderim sonucu doğrulanamadı. Yeni işlem göndermeden güncel kaydı kontrol edin.",
        );
      }
    } finally {
      if (!abort.signal.aborted && current.current === scope) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  const disabled = busy || uncertain || !value?.canDecide || !password;
  return (
    <Card>
    <Heading>Test Ödeme Durumu</Heading>
      <Notice>
      TEST ORTAMI · Gerçek para çekilmez. Kart bilgisi alınmaz veya saklanmaz.
      </Notice>
      {error ? (
        <Body>{error}</Body>
      ) : !value ? (
        <ActivityIndicator accessibilityLabel="Sandbox ödeme durumu yükleniyor" />
      ) : null}
      {value ? (
        <>
          <Body>
            {value.provider === "fake"
              ? "Mevcut sahte finans laboratuvarı"
              : "Mevcut iyzico sandbox kaydı; ayrı test paneli ortam izinlerine bağlıdır."}
          </Body>
          {value.provider === "iyzico" ? (
            <ProviderSandboxPayment
              key={owner + ":" + value.intentId}
              intentId={value.intentId}
              initialReview={value.status === "requires_review"}
            />
          ) : null}
          <Body>
            İşlem durumu: {testPaymentStatusLabels[value.status] ?? "Durum kontrol ediliyor"}
          </Body>
          <Body>
            İşlem tutarı:{" "}
            {new Intl.NumberFormat("tr-TR", {
              style: "currency",
              currency: "TRY",
            }).format(value.amountMinor / 100)}
          </Body>
          {value.canDecide ? (
            <>
              <Field
              label="Test işlemi için mevcut şifreniz"
                secureTextEntry
                autoComplete="current-password"
                value={password}
                onChangeText={setPassword}
                editable={!busy && !uncertain}
              />
              <Button
                label="Test Provizyonunu Onayla"
                disabled={disabled}
                onPress={() =>
                  Alert.alert(
                  "Test provizyonu",
                    "Gerçek para hareketi yok. Mevcut web test işlemi kullanılacak.",
                    [
                      { text: "Vazgeç", style: "cancel" },
                      { text: "Test Onayla", onPress: () => void decide(true) },
                    ],
                  )
                }
              />
              <Button
                label="Test Provizyonunu Reddet"
                tone="outline"
                disabled={disabled}
                onPress={() =>
                  Alert.alert(
                  "Test provizyonunu reddet",
                    "Bu istek yeni usta dağıtımını başlatmaz.",
                    [
                      { text: "Vazgeç", style: "cancel" },
                      {
                        text: "Test Reddet",
                        onPress: () => void decide(false),
                      },
                    ],
                  )
                }
              />
            </>
          ) : (
            <Body>
              Bu kayıtta provizyon gönderimi etkin veya uygun değil. Gerçek
              ödeme sonucu varsayılmadı.
            </Body>
          )}
        </>
      ) : null}
      {message ? <Notice>{message}</Notice> : null}
      {uncertain ? (
        <Notice>
          Belirsiz işlem yeniden gönderilmez; yenileme yalnız GET durum
          okumasıdır.
        </Notice>
      ) : null}
      <Button
        label="Test Kaydını Yenile"
        tone="outline"
        disabled={busy}
        onPress={() => setRevision((old) => old + 1)}
      />
    </Card>
  );
}
