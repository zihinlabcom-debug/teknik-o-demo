import React, { useEffect, useState } from "react";
import { View, Text, ActivityIndicator } from "react-native";
import type { OwnRequest } from "@hizmetpey/contracts";
import { router } from "expo-router";
import { useCustomer } from "./context";
import { go, Icon, c } from "./design";
import {
  ServiceShell,
  ServiceCard,
  ServiceBody,
  ServiceButton,
  IntegrationNote,
} from "./service-flow-ui";
export function CreatedRequestScreen({ id }: { id: string }) {
  const data = useCustomer(),
    owner = data.accountId,
    [revision, setRevision] = useState(0),
    scope = owner + ":" + id + ":" + revision,
    valid =
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
        id,
      );
  const [stored, setStored] = useState<{
      scope: string;
      value: OwnRequest;
    } | null>(null),
    [failure, setFailure] = useState<{ scope: string } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setStored(null);
    setFailure(null);
    if (!valid || !owner || data.preview || data.state !== "ready")
      return () => abort.abort();
    data
      .readRequest(id, abort.signal)
      .then((value) => {
        if (value.id !== id) throw Error("wrong_request");
        if (!abort.signal.aborted) setStored({ scope, value });
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailure({ scope });
      });
    return () => abort.abort();
  }, [scope, valid, owner, id, data.preview, data.state, data.readRequest]);
  const value =
    stored?.scope === scope && data.state === "ready" && !data.preview
      ? stored.value
      : null;
  return (
    <ServiceShell title="Talep Sonucu">
      <View style={{ alignItems: "center", gap: 18, paddingVertical: 10 }}>
        {value ? (
          <View
            style={{
              width: 86,
              height: 86,
              borderRadius: 43,
              backgroundColor: c.green,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="check" color="white" size={49} />
          </View>
        ) : null}
        <Text
          style={{
            color: c.ink,
            fontSize: 28,
            lineHeight: 35,
            fontWeight: "700",
            textAlign: "center",
          }}
        >
          {value ? "Talebiniz Kayıtlı" : "Talep Sonucu Doğrulanmadı"}
        </Text>
      </View>
      {value ? (
        <>
          <ServiceCard>
            <ServiceBody>{value.category}</ServiceBody>
            <ServiceBody>{value.operation.label}</ServiceBody>
            <ServiceBody>
              {value.addressLine ?? "Adres bilgisi sağlanmadı"}
            </ServiceBody>
            <ServiceBody>
              {new Date(value.createdAt).toLocaleString("tr-TR", {
                timeZone: "Europe/Istanbul",
              })}
            </ServiceBody>
          </ServiceCard>
          <IntegrationNote>
            Talebiniz hesabınızdan doğrulandı. Ödeme, usta ataması ve randevu
            bilgileri kesinleştikçe talep detayında ayrıca gösterilir.
          </IntegrationNote>
          <ServiceButton
            label="Talep Detayına Git"
            onPress={() => go("request", { id: value.id })}
          />
        </>
      ) : !valid || !owner ? (
        <IntegrationNote>
          Bu talebi görüntülemek için müşteri hesabınızla giriş yapın.
        </IntegrationNote>
      ) : failure?.scope === scope ? (
        <IntegrationNote>
          Talep kaydı okunamadı veya bu kayda erişim izniniz bulunmuyor. Yeni
          bir talep oluşturulmadı.
        </IntegrationNote>
      ) : (
        <ActivityIndicator accessibilityLabel="Talep kaydı doğrulanıyor" />
      )}
      <ServiceButton
        label="Kayıt Durumunu Yenile"
        secondary
        disabled={!valid || !owner}
        onPress={() => setRevision((old) => old + 1)}
      />
      <ServiceButton
        label="Taleplerim"
        secondary
        onPress={() => router.replace("/taleplerim")}
      />
    </ServiceShell>
  );
}
