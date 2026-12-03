import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";
import { useSession } from "@hizmetpey/ui";
import {
  parseOwnCases,
  parseOwnCasePage,
  type OwnCases,
} from "@hizmetpey/contracts";
import { RequestBrandPage } from "./request-brand-ui";
import { Body, Button, Card, Heading, Notice, go } from "./design";
import { presentUserMessage } from "../../../packages/ui/src/user-visible-copy";

const caseStatusLabels: Record<string, string> = {
  pending: "Bekliyor",
  submitted: "İnceleniyor",
  under_review: "İnceleniyor",
  resolved: "Sonuçlandı",
  approved: "Onaylandı",
  rejected: "Reddedildi",
  correction_pending: "Düzeltme bekleniyor",
  correction_assigned: "Düzeltme atandı",
  corrected: "Düzeltildi",
  cancelled: "İptal edildi",
  closed: "Kapatıldı",
};

function caseStatusLabel(status: string) {
  return caseStatusLabels[status] ?? "Durum doğrulanamadı";
}
export function ConnectedCases({
  kind,
  id,
}: {
  kind: "complaint" | "warranty";
  id?: string;
}) {
  const session = useSession(),
    owner = session.account?.id,
    pageScope = owner + ":" + kind,
    [paging, setPaging] = useState<{ scope: string; pages: (string | null)[] }>(
      { scope: pageScope, pages: [null] },
    ),
    pages = paging.scope === pageScope ? paging.pages : [null],
    cursor = pages.at(-1) ?? null,
    [revision, setRevision] = useState(0),
    scope = pageScope + ":" + (id ?? "") + ":" + cursor + ":" + revision;
  const [stored, setStored] = useState<{
      scope: string;
      value: OwnCases;
      nextCursor: string | null;
    } | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    setStored(null);
    setError("");
    if (!owner) return () => abort.abort();
    (id
      ? session.caseDetail(kind, id, abort.signal)
      : session.casePage(kind, cursor, abort.signal)
    )
      .then((raw) => {
        const page = id ? null : parseOwnCasePage(raw, owner, kind),
          value = page ?? parseOwnCases(raw, owner),
          nextCursor = page?.nextCursor ?? null;
        if (nextCursor && pages.includes(nextCursor))
          throw Error("repeated_cursor");
        if (!abort.signal.aborted) setStored({ scope, value, nextCursor });
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setError("Başvurularınız okunamadı. Bu sonuç boş liste değildir.");
      });
    return () => abort.abort();
  }, [scope, session.casePage, session.caseDetail, id, kind, cursor]);
  const value = stored?.scope === scope ? stored.value : null,
    rows = value
      ? (kind === "complaint" ? value.complaints : value.warranties).filter(
          (row) => !id || row.id === id.toLowerCase(),
        )
      : [];
  return (
    <RequestBrandPage
      title={kind === "complaint" ? "Şikâyetlerim" : "Garanti Taleplerim"}
      compact
    >
      {error ? (
        <Notice>{error}</Notice>
      ) : !value ? (
        <ActivityIndicator accessibilityLabel="Başvurular yükleniyor" />
      ) : rows.length ? (
        rows.map((row) => (
          <Card key={row.id}>
            <Heading>{caseStatusLabel(row.status)}</Heading>
            <Body>
              {new Date(row.createdAt).toLocaleString("tr-TR", {
                timeZone: "Europe/Istanbul",
              })}
            </Body>
            <Body>{presentUserMessage(row.description, "case")}</Body>
            {row.customerReason ? (
              <>
                <Heading>Karar Açıklaması</Heading>
                <Body>{row.customerReason}</Body>
              </>
            ) : null}
            {!id ? (
              <Button
                label="Başvuru Detayı"
                tone="outline"
                onPress={() =>
                  go(
                    kind === "complaint"
                      ? "complaint-detail"
                      : "warranty-detail",
                    { id: row.id },
                  )
                }
              />
            ) : null}
            <Button
              label="İlgili hizmet"
              tone="outline"
              onPress={() => go("request", { id: row.requestId })}
            />
          </Card>
        ))
      ) : (
        <Notice>
          {id
            ? "Başvuru bulunamadı veya erişim doğrulanamadı."
            : "Okunan başvurularınızda kayıt bulunmuyor."}
        </Notice>
      )}
      {!id && pages.length > 1 ? (
        <Button
          label="Önceki Sayfa"
          tone="outline"
          onPress={() =>
            setPaging({ scope: pageScope, pages: pages.slice(0, -1) })
          }
        />
      ) : null}
      {!id && stored?.scope === scope && stored.nextCursor ? (
        <Button
          label="Sonraki 25 Başvuru"
          tone="outline"
          onPress={() => {
            const next = stored.nextCursor;
            if (next && !pages.includes(next))
              setPaging({ scope: pageScope, pages: [...pages, next] });
          }}
        />
      ) : null}
      <Button
        label="Başvuru Bilgi Talepleri ve Yanıtlarım"
        tone="outline"
        onPress={() => router.push("/cases/inbox")}
      />
      <Button
        label="Başvuruları yenile"
        tone="outline"
        onPress={() => setRevision((old) => old + 1)}
      />
      <Button
        label={
          kind === "complaint"
            ? "Yeni Şikâyet Oluştur"
            : "Garanti Talebi Oluştur"
        }
        onPress={() =>
          go(kind === "complaint" ? "complaint-new" : "warranty-new")
        }
      />
    </RequestBrandPage>
  );
}
