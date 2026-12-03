import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
} from "react-native";
import { randomUUID } from "expo-crypto";
import { useSession } from "./index";
type Message = {
  ownerId: string;
  id: string;
  key: string;
  topic: "general" | "suggestion" | "technical";
  message: string;
  status: "queued" | "triaged" | "closed";
  createdAt: string;
};
export function parseSupportMessage(raw: unknown, owner: string): Message {
  if (!raw || typeof raw !== "object") throw Error("invalid_support");
  const p = raw as Record<string, unknown>;
  if (
    p.ownerId !== owner ||
    typeof p.id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      p.id,
    ) ||
    typeof p.key !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      p.key,
    ) ||
    typeof p.topic !== "string" ||
    !["general", "suggestion", "technical"].includes(p.topic) ||
    typeof p.message !== "string" ||
    p.message.length < 20 ||
    p.message.length > 2000 ||
    typeof p.status !== "string" ||
    !["queued", "triaged", "closed"].includes(p.status) ||
    typeof p.createdAt !== "string" ||
    !Number.isFinite(Date.parse(p.createdAt))
  )
    throw Error("invalid_support");
  return {
    ownerId: owner,
    id: p.id,
    key: p.key,
    topic: p.topic as Message["topic"],
    message: p.message,
    status: p.status as Message["status"],
    createdAt: p.createdAt,
  };
}
const field = {
  borderWidth: 1,
  borderColor: "#CBD5DF",
  borderRadius: 12,
  padding: 14,
  color: "#22394C",
};
export function parseSupportReceipt(
  raw: unknown,
  owner: string,
  key: string,
): Message | null {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("ownerId" in raw) ||
    raw.ownerId !== owner ||
    !("found" in raw) ||
    typeof raw.found !== "boolean"
  )
    throw Error("invalid_support_receipt");
  if (!raw.found) return null;
  const value = parseSupportMessage(raw, owner);
  if (value.key !== key.toLowerCase()) throw Error("support_intent_mismatch");
  return value;
}
export function initialSupportTopic(value: unknown): Message["topic"] {
  return value === "suggestion" || value === "technical" ? value : "general";
}
export function GeneralSupport({
  initialTopic = "general",
  onSaved,
}: {
  initialTopic?: Message["topic"];
  onSaved?: (value: Message) => void;
} = {}) {
  const session = useSession(),
    owner = session.account?.id ?? "",
    scope = owner,
    current = useRef(scope);
  current.current = scope;
  const [intent, setIntent] = useState(() => ({ scope, key: randomUUID() })),
    [topic, setTopic] = useState<Message["topic"]>(initialTopic),
    [text, setText] = useState(""),
    [stored, setStored] = useState<{
      scope: string;
      items: Message[];
      truncated: boolean;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [attempted, setAttempted] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [error, setError] = useState(""),
    [result, setResult] = useState<Message | null>(null),
    [revision, setRevision] = useState(0),
    pending = useRef(false),
    abort = useRef<AbortController | null>(null);
  useEffect(() => {
    setIntent({ scope, key: randomUUID() });
    setText("");
    setTopic(initialTopic);
    setAttempted(false);
    setResult(null);
    setUncertain(false);
    return () => abort.current?.abort();
  }, [scope, initialTopic]);
  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    setStored(null);
    setError("");
    pending.current = false;
    setBusy(false);
    session
      .supportMessages(undefined, controller.signal)
      .then((raw) => {
        if (
          !raw ||
          typeof raw !== "object" ||
          !("ownerId" in raw) ||
          raw.ownerId !== owner ||
          !("items" in raw) ||
          !Array.isArray(raw.items) ||
          raw.items.length > 50 ||
          !("truncated" in raw) ||
          typeof raw.truncated !== "boolean"
        )
          throw Error("invalid_support");
        const items = raw.items.map((row) =>
          parseSupportMessage({ ...row, ownerId: owner }, owner),
        );
        if (new Set(items.map((row) => row.id)).size !== items.length)
          throw Error("duplicate_support");
        if (!controller.signal.aborted && current.current === scope) {
          setStored({ scope, items, truncated: raw.truncated });
          setUncertain(false);
          const existing = items.find((row) => row.key === intent.key);
          if (existing) setResult(existing);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && current.current === scope)
          setError(
            "Destek mesajları şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.",
          );
      });
    return () => controller.abort();
  }, [scope, revision, session.supportMessages, intent.key]);
  const visible = intent.scope === scope,
    ready = stored?.scope === scope,
    editable = visible && !busy && !attempted;
  async function send() {
    const controller = abort.current;
    if (
      !ready ||
      !visible ||
      !controller ||
      controller.signal.aborted ||
      pending.current ||
      uncertain ||
      result ||
      current.current !== scope ||
      text.trim().length < 20 ||
      text.trim().length > 2000
    )
      return;
    pending.current = true;
    setBusy(true);
    setAttempted(true);
    setError("");
    try {
      const saved = parseSupportMessage(
        await session.supportMessages(
          { key: intent.key, topic, message: text.trim() },
          controller.signal,
        ),
        owner,
      );
      if (
        saved.key !== intent.key ||
        saved.topic !== topic ||
        saved.message !== text.trim()
      )
        throw Error("support_intent_mismatch");
      if (!controller.signal.aborted && current.current === scope) {
        setResult(saved);
        onSaved?.(saved);
      }
    } catch {
      if (!controller.signal.aborted && current.current === scope) {
        setUncertain(true);
        setError(
          "Mesajın kaydedilip kaydedilmediği belirlenemedi. Yeni mesaj göndermeden önce mevcut durumu kontrol edin.",
        );
      }
    } finally {
      if (!controller.signal.aborted && current.current === scope) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function checkIntent() {
    const controller = abort.current;
    if (
      !visible ||
      !controller ||
      controller.signal.aborted ||
      pending.current ||
      current.current !== scope
    )
      return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = parseSupportReceipt(
        await session.supportStatus(intent.key, controller.signal),
        owner,
        intent.key,
      );
      if (!controller.signal.aborted && current.current === scope) {
        if (saved) {
          if (saved.topic !== topic || saved.message !== text.trim())
            throw Error("support_intent_mismatch");
          setResult(saved);
          setUncertain(false);
          onSaved?.(saved);
        } else {
          setUncertain(false);
          setError(
            "Bu mesaj için kayıt bulunamadı. Aynı mesajı yeniden gönderebilirsiniz.",
          );
        }
      }
    } catch {
      if (!controller.signal.aborted && current.current === scope) {
        setUncertain(true);
        setError(
          "Mesaj durumu kontrol edilemedi. Lütfen yeniden göndermeden önce tekrar deneyin.",
        );
      }
    } finally {
      if (!controller.signal.aborted && current.current === scope) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  const action = (
    label: string,
    disabled: boolean,
    onPress: () => void,
    key?: string,
  ) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        field,
        { backgroundColor: "#173950", opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <Text style={{ color: "white" }}>{label}</Text>
    </Pressable>
  );
  const topicLabel = {
    general: "Genel Destek",
    suggestion: "Öneri / Geri Bildirim",
    technical: "Teknik Sorun",
  } as const;
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: 22, fontWeight: "700" }}>
        Mesaj ve Geri Bildirim
      </Text>
      <Text>
        Hizmet şikâyeti ve garanti başvurusu için ilgili hizmetin başvuru
        akışını kullanın. Bu bölüm genel destek ve öneri kaydı içindir.
      </Text>
      {visible && error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {!ready && !error ? <ActivityIndicator /> : null}
      {result && visible ? (
        <View style={field}>
          <Text>Mesajınız kaydedildi.</Text>
          <Text>
            {result.status === "queued"
              ? "Destek ekibine iletilmek üzere kaydedildi. Yanıt henüz yok."
              : result.status === "triaged"
                ? "İncelemeye alındı."
                : "Kayıt kapalı."}
          </Text>
        </View>
      ) : null}
      {(["general", "suggestion", "technical"] as const).map((value) =>
        action(
          (visible && topic === value ? "✓ " : "") + topicLabel[value],
          !editable,
          () => setTopic(value),
          value,
        ),
      )}
      <TextInput
        accessibilityLabel="Destek mesajınız"
        placeholder="20–2000 karakter"
        multiline
        maxLength={2000}
        value={visible ? text : ""}
        onChangeText={setText}
        editable={editable}
        style={field}
      />
      {action(
        busy ? "Kaydediliyor…" : "Mesajı Kaydet",
        !ready ||
          !visible ||
          busy ||
          uncertain ||
          !!result ||
          text.trim().length < 20,
        () => void send(),
      )}
      {action("Mesaj Durumunu Yenile", busy, () => {
        if (uncertain) void checkIntent();
        else setRevision((old) => old + 1);
      })}
      {visible && result
        ? action("Yeni Mesaj", busy, () => {
            setIntent({ scope, key: randomUUID() });
            setText("");
            setAttempted(false);
            setUncertain(false);
            setResult(null);
          })
        : null}
      {ready
        ? stored.items.map((row) => (
            <View key={row.id} style={field}>
              <Text>
                {topicLabel[row.topic]} ·{" "}
                {row.status === "queued"
                  ? "Yanıt bekliyor"
                  : row.status === "triaged"
                    ? "İncelemede"
                    : "Kapalı"}
              </Text>
              <Text>{row.message}</Text>
              <Text>
                {new Date(row.createdAt).toLocaleString("tr-TR", {
                  timeZone: "Europe/Istanbul",
                })}
              </Text>
            </View>
          ))
        : null}
      {ready && stored.truncated ? (
        <Text>Son 50 mesaj gösteriliyor.</Text>
      ) : null}
    </View>
  );
}
