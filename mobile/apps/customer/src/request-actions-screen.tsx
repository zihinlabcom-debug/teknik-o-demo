import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Text } from "react-native";
import { useSession } from "@hizmetpey/ui";
import { parseRequestActions, type RequestActions } from "@hizmetpey/contracts";
import { RequestBrandPage } from "./request-brand-ui";
import { Card, Heading, Body, Field, Button, Notice, go } from "./design";
export function ConnectedRequestActions({ id }: { id: string }) {
  const session = useSession(),
    owner = session.account?.id,
    [revision, setRevision] = useState(0),
    scope = owner + ":" + id + ":" + revision,
    current = useRef(scope);
  current.current = scope;
  const [stored, setStored] = useState<{
      scope: string;
      value: RequestActions;
    } | null>(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [reason, setReason] = useState(""),
    [password, setPassword] = useState(""),
    [accepted, setAccepted] = useState(false),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false);
  const controller = useRef<AbortController | null>(null),
    pending = useRef(false);
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    setStored(null);
    setError("");
    setMessage("");
    setPassword("");
    setAccepted(false);
    setUncertain(false);
    setBusy(false);
    pending.current = false;
    if (!owner) return () => abort.abort();
    session
      .requestActions(id, abort.signal)
      .then((raw) => {
        const value = parseRequestActions(raw, id);
        if (!abort.signal.aborted) setStored({ scope, value });
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setError("Hizmet işlem koşulları doğrulanamadı.");
      });
    return () => abort.abort();
  }, [scope, session.requestActions]);
  const state = stored?.scope === scope ? stored.value : null;
  async function command(
    action: "cancel" | "review" | "answer",
    answer?: "yes" | "no",
  ) {
    const abort = controller.current;
    if (
      !state ||
      !state.writeEnabled ||
      !abort ||
      abort.signal.aborted ||
      current.current !== scope ||
      pending.current ||
      uncertain
    )
      return;
    if (!password || password.length > 128) {
      setError("Kritik işlem için mevcut şifreniz gerekli.");
      return;
    }
    if (
      action === "cancel" &&
      (!state.financeReady ||
        state.policy?.action !== "cancel" ||
        !accepted ||
        reason.trim().length < 2 ||
        reason.trim().length > 1000)
    ) {
      setError("Güncel iptal koşullarını onaylayın ve gerekçe girin.");
      return;
    }
    if (
      action === "answer" &&
      (!state.jobId ||
        !state.completion ||
        state.completion.voided ||
        state.completion.response !== "pending" ||
        (answer === "yes" && !state.financeReady))
    )
      return;
    const proof = password;
    setPassword("");
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const body =
        action === "cancel"
          ? {
              action,
              version: state.policy!.version,
              reason: reason.trim(),
              currentPassword: proof,
            }
          : action === "review"
            ? { action, currentPassword: proof }
            : {
                action,
                jobId: state.jobId!,
                reportVersion: state.completion!.version,
                answer,
                currentPassword: proof,
              };
      const raw = await session.requestAction(id, body, abort.signal);
      if (!raw || typeof raw !== "object" || !("state" in raw))
        throw Error("invalid_action_result");
      const next = parseRequestActions(raw.state, id);
      if (!abort.signal.aborted && current.current === scope) {
        setStored({ scope, value: next });
        setMessage(
          action === "cancel"
            ? next.finalization?.state === "verified" &&
              next.policy?.action === "closed"
              ? "İptal durumu sunucuda doğrulandı."
              : "İptal isteğiniz kayıtlı; kesin işlem sonucu bekleniyor."
            : action === "review"
              ? "İnceleme kaydı açıldı. Şikâyet başvurunuzu tamamlayabilirsiniz."
              : "Tamamlanma yanıtınız kaydedildi. Finansal sonuç ayrıca takip edilir.",
        );
        setAccepted(false);
      }
    } catch {
      if (!abort.signal.aborted && current.current === scope) {
        setUncertain(true);
        setError(
          "İşlem sonucu doğrulanamadı. Yeniden göndermeden güncel durumu yenileyin.",
        );
      }
    } finally {
      if (!abort.signal.aborted && current.current === scope) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  const enabled =
    !!state?.writeEnabled &&
    !busy &&
    !uncertain &&
    !state.held &&
    !state.reviewOpen &&
    !state.finalization;
  const money = (value: number) =>
    new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency: "TRY",
    }).format(value / 100);
  const finalizationLabel = (value: NonNullable<RequestActions["finalization"]>) =>
    value.state === "verified"
      ? "Sonuç doğrulandı"
      : value.state === "failed"
        ? "İşlem tamamlanamadı"
        : "Sonuç bekleniyor";
  return (
    <RequestBrandPage title="Hizmet İşlemleri" compact>
      {error ? <Notice>{error}</Notice> : null}
      {!state && !error ? (
        <ActivityIndicator accessibilityLabel="İşlem koşulları yükleniyor" />
      ) : null}
      {state ? (
        <>
          <Notice>
            {state.execution === "simulation"
              ? "TEST ORTAMI · Gerçek para veya banka transferi değil."
              : state.execution === "sandbox"
                ? "TEST ORTAMI · Gerçek ödeme değildir."
                : "Finans işlemleri bu ortamda hazır değil."}
          </Notice>
          {!state.writeEnabled ? (
            <Notice>
              Bu ortamda kritik hizmet gönderimleri etkinleştirilmedi. Koşulları
              okuyabilirsiniz.
            </Notice>
          ) : null}
          {state.held || state.reviewOpen ? (
            <Notice>Hizmette açık inceleme veya işlem bekletmesi var.</Notice>
          ) : null}
          {state.policy ? (
            <Card>
              <Heading>İptal Koşulları</Heading>
              <Body>
                {state.policy.action === "closed"
                  ? "Hizmet kapalı; doğrudan iptal yok."
                  : state.policy.action === "review"
                    ? "Doğrudan iptal yerine inceleme başvurusu gerekli."
                    : "Güncel koşullarla iptal isteği verilebilir."}
              </Body>
              {state.currency === "TRY" ? (
                <Body>İptal bedeli: {money(state.policy.feeMinor)}</Body>
              ) : (
                <Body>
                  Ücret para birimi doğrulanmadı; finansal gönderim kapalı.
                </Body>
              )}
              {state.policy.startsAt ? (
                <Body>
                  Randevu:{" "}
                  {new Date(state.policy.startsAt).toLocaleString("tr-TR", {
                    timeZone: "Europe/Istanbul",
                  })}
                </Body>
              ) : null}
              {state.policy.action === "cancel" ? (
                <>
                  <Field
                    label="İptal gerekçesi"
                    multiline
                    maxLength={1000}
                    value={reason}
                    onChangeText={setReason}
                    editable={enabled}
                  />
                  <Button
                    label={
                      accepted
                        ? "✓ Güncel iptal bedelini ve koşullarını onayladım"
                        : "İptal bedelini ve koşullarını onayla"
                    }
                    tone="outline"
                    disabled={!enabled || !state.financeReady}
                    onPress={() => setAccepted((old) => !old)}
                  />
                  <Button
                    label="İptal İsteğini Gönder"
                    tone="red"
                    disabled={
                      !enabled ||
                      !state.financeReady ||
                      !accepted ||
                      reason.trim().length < 2 ||
                      !password
                    }
                    onPress={() =>
                      Alert.alert(
                        "İptal isteğini onayla",
                        "Gösterilen güncel bedel ve hizmet koşullarıyla iptal isteği gönderilecek.",
                        [
                          { text: "Vazgeç", style: "cancel" },
                          {
                            text: "Gönder",
                            onPress: () => void command("cancel"),
                          },
                        ],
                      )
                    }
                  />
                </>
              ) : state.policy.action === "review" ? (
                <Button
                  label="İptal İncelemesi Aç"
                  disabled={!enabled || !password}
                  onPress={() => void command("review")}
                />
              ) : null}
            </Card>
          ) : null}
          {state.completion && !state.completion.voided ? (
            <Card>
              <Heading>Hizmet Tamamlanma Bildirimi</Heading>
              {state.completion.finalAmount?<Body>Nihai hizmet bedeli {state.completion.finalAmount} TL. Ayrı fiyat onayı gerekmez.</Body>:null}
              <Body>
                Yanıt:{" "}
                {state.completion.response === "pending"
                  ? "Bekleniyor"
                  : state.completion.response === "yes"
                    ? "Tamamlandı olarak yanıtlandı"
                    : "Tamamlanmadı olarak yanıtlandı"}
              </Body>
              <Body>
                Yanıt son zamanı:{" "}
                {new Date(state.completion.deadline).toLocaleString("tr-TR", {
                  timeZone: "Europe/Istanbul",
                })}
              </Body>
              {state.completion.response === "pending" &&
              Date.parse(state.completion.deadline) >
                Date.parse(state.serverNow) ? (
                <>
                  <Button
                    label="EVET — Hizmet Tamamlandı"
                    tone="green"
                    disabled={!enabled || !state.financeReady || !password}
                    onPress={() =>
                      Alert.alert(
                        "Tamamlanma yanıtı",
                        "Bu yanıt hizmetin finansal kapanış sürecini başlatabilir.",
                        [
                          { text: "Vazgeç", style: "cancel" },
                          {
                            text: "Tamamlandı",
                            onPress: () => void command("answer", "yes"),
                          },
                        ],
                      )
                    }
                  />
                  <Button
                    label="HAYIR — Hizmet Tamamlanmadı"
                    tone="red"
                    disabled={!enabled || !password}
                    onPress={() => void command("answer", "no")}
                  />
                </>
              ) : null}
            </Card>
          ) : null}
          {state.writeEnabled ? (
            <Field
              label="Mevcut şifreniz"
              secureTextEntry
              autoComplete="current-password"
              value={password}
              onChangeText={setPassword}
              editable={!busy && !uncertain}
            />
          ) : null}
          {state.finalization ? (
            <Card>
              <Heading>İşlem Takibi</Heading>
              <Body>{finalizationLabel(state.finalization)}</Body>
              <Body>
                Bekleyen veya belirsiz kayıt, ödeme/iade tamamlandı anlamına
                gelmez.
              </Body>
            </Card>
          ) : null}
          {message ? <Notice>{message}</Notice> : null}
          {state.reviewOpen || state.completion?.response === "no" ? (
            <Button
              label="Şikâyet Başvurusunu Tamamla"
              tone="outline"
              onPress={() => go("complaint-new", { id })}
            />
          ) : null}
        </>
      ) : null}
      <Button
        label="Güncel Durumu Yenile"
        tone="outline"
        disabled={busy}
        onPress={() => setRevision((old) => old + 1)}
      />
      <Button
        label="Talep Detayına Dön"
        tone="outline"
        onPress={() => go("request", { id })}
      />
    </RequestBrandPage>
  );
}
