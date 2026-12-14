import { ProfessionalStatus } from "./professional-status";
import { AppointmentCalendar } from "./appointment-calendar";
import { offerWindow } from "./offer-window";
import { NotificationReadControl } from "../../../packages/ui/src/notification-read-control";
import { OwnFinancialRecords } from "./financial-screen";
import { presentUserMessage } from "../../../packages/ui/src/user-visible-copy";
import { useOwnedResource } from "../../../packages/ui/src/use-owned-resource";
import { appointmentISO } from "./appointment-input";
import {
  parseNotifications,
  ownDocumentUrl,
  parseOwnCases,
  parseOwnCasePage,
  type OwnCases,
  parseOwnCalendar,
  type OwnCalendar,
  parseOwnProfile,
  parseOwnJob,
  parseOwnOffer,
  type OwnProfile,
  type OwnJob,
  type OwnOffer,
} from "@hizmetpey/contracts";
import React, { useEffect, useState, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Image,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  useWindowDimensions,
  Alert,
  Linking,
} from "react-native";
import {
  router,
  Redirect,
  useLocalSearchParams,
  usePathname,
} from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession } from "@hizmetpey/ui";
import {
  parseAvailability,
  emptyReads,
  startReads,
  verifiedTechnician,
  summaryTitle,
  summaryStatus,
  visibleSummary,
  type ReadResource,
  type ReadSnapshots,
  type ReadError,
} from "./read-integration";
import {
  colors as c,
  s,
  Icon,
  HeroBackdrop,
  Brand,
  Avatar,
  Card,
  Action,
  TabBar,
  tabs,
  SectionTitle,
  type IconName,
} from "./design";
import { visual } from "./theme";
import {
  technicianLoginDisabled,
  technicianSocialLoginDisabled,
} from "./auth-entry";

type ScreenKey =
  | "home"
  | "islerim"
  | "randevularim"
  | "kazanc"
  | "ayarlar"
  | "profilim"
  | "belgeler"
  | "destek"
  | "sikayetlerim"
  | "diger-ayarlar"
  | "bildirimler"
  | "is-detayi"
  | "odeme-gecmisi"
  | "guvenlik";
const pages: Record<
  Exclude<ScreenKey, "home">,
  {
    title: string;
    subtitle: string;
    art:
      | "profile"
      | "security"
      | "support"
      | "earnings"
      | "notifications"
      | "calendar";
    icon: IconName;
  }
> = {
  islerim: {
    title: "İşlerim",
    subtitle: "Yeni fırsatlar, güçlü bir iş günü.",
    art: "profile",
    icon: "work",
  },
  randevularim: {
    title: "Randevularım",
    subtitle: "Zamanınızı güvenle planlayın.",
    art: "calendar",
    icon: "calendar",
  },
  kazanc: {
    title: "Kazanç",
    subtitle: "Emeğinizin karşılığını takip edin.",
    art: "earnings",
    icon: "wallet",
  },
  ayarlar: {
    title: "Ayarlar",
    subtitle: "Size özel, her şey bir arada.",
    art: "security",
    icon: "settings",
  },
  profilim: {
    title: "Profilim",
    subtitle: "Profesyonel kimliğiniz.",
    art: "profile",
    icon: "user",
  },
  belgeler: {
    title: "Meslek Yeterlilik Belgeleri",
    subtitle: "Uzmanlığınızın güvencesi.",
    art: "security",
    icon: "expertise",
  },
  destek: {
    title: "Destek Merkezi",
    subtitle: "İhtiyacınız olduğunda yanınızdayız.",
    art: "support",
    icon: "headset",
  },
  sikayetlerim: {
    title: "Şikâyetlerim",
    subtitle: "Geri bildiriminiz bizim için değerli.",
    art: "support",
    icon: "message",
  },
  "diger-ayarlar": {
    title: "Diğer Ayarlar",
    subtitle: "Uygulama ve hesap tercihleriniz.",
    art: "security",
    icon: "settings",
  },
  bildirimler: {
    title: "Bildirimler",
    subtitle: "İşlerinizden haberdar olun.",
    art: "notifications",
    icon: "bell",
  },
  "is-detayi": {
    title: "İş Detayı",
    subtitle: "İşinize dair bilgiler.",
    art: "profile",
    icon: "work",
  },
  "odeme-gecmisi": {
    title: "Ödeme Geçmişi",
    subtitle: "Kazanç hareketleriniz.",
    art: "earnings",
    icon: "payment",
  },
  guvenlik: {
    title: "Hesap ve Güvenlik",
    subtitle: "Güvenliğiniz önceliğimiz.",
    art: "security",
    icon: "shield",
  },
};
const artwork = {
  calendar: require("../assets/calendar.png"),
  profile: require("../assets/profile.png"),
  security: require("../assets/security.png"),
  support: require("../assets/support.png"),
  earnings: require("../assets/earnings.png"),
  notifications: require("../assets/notifications.png"),
};
const mobileStatusLabels: Record<string, string> = {
  pending: "Bekliyor",
  submitted: "İnceleniyor",
  under_review: "İnceleniyor",
  approved: "Onaylandı",
  rejected: "Reddedildi",
  suspended: "Askıya alındı",
  pending_document: "Belge bekleniyor",
  verified: "Doğrulandı",
  scheduled: "Planlandı",
  confirmed: "Onaylandı",
  resolved: "Sonuçlandı",
  closed: "Kapatıldı",
  correction_pending: "Düzeltme bekleniyor",
  correction_assigned: "Düzeltme atandı",
  corrected: "Düzeltildi",
  assigned: "İş atandı",
  in_progress: "Hizmet sürüyor",
  completed: "Hizmet tamamlandı",
  cancelled: "İptal edildi",
};
function mobileStatusLabel(status: string) {
  return mobileStatusLabels[status] ?? "Durum doğrulanamadı";
}
function navigate(
  key: string,
  preview: boolean,
  params: Record<string, string> = {},
) {
  if (preview)
    router.push({
      pathname: "/preview/[screen]",
      params: { screen: key, ...params },
    });
  else if (tabs.some((tab) => tab.key === key))
    router.push({ pathname: `/${key}` as "/home" });
  else
    router.push({
      pathname: "/detail/[screen]",
      params: { screen: key, ...params },
    });
}
function PreviewNotice() {
  return (
    <View
      style={[
        l.preview,
        {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        },
      ]}
    >
      <Text numberOfLines={1} style={[l.previewText, { flex: 1 }]}>
        TASARIM ÖNİZLEMESİ · Gerçek işlem yok
      </Text>
      {__DEV__ ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tüm tasarım akışları"
          onPress={() => router.push("/studio")}
        >
          <Text
            style={{ color: c.copperText, fontSize: 10, fontWeight: "700" }}
          >
            Tüm akışlar ›
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
function EmptyState({
  icon,
  title,
  body,
}: {
  icon: IconName;
  title: string;
  body: string;
}) {
  return (
    <View style={l.empty}>
      <View style={l.emptyIcon}>
        <Icon name={icon} size={30} color={c.mid} />
      </View>
      <Text style={l.emptyTitle}>{title}</Text>
      <Text style={[s.text, { textAlign: "center" }]}>{body}</Text>
      <View style={l.stateNote}>
        <Icon name="info" size={14} color={c.muted} />
        <Text style={l.stateNoteText}>Bilgilendirme</Text>
      </View>
    </View>
  );
}
function useJobs(
  preview: boolean,
  requested: readonly ReadResource[] = ["offers", "jobs"],
) {
  const session = useSession();
  const [revision, setRevision] = useState(0);
  const selection = requested.join(","),
    enabled = !preview && verifiedTechnician(session);
  const scope = `${session.account?.id ?? ""}:${session.role}:${session.state}:${selection}:${revision}`;
  const [stored, setStored] = useState<{ scope: string; data: ReadSnapshots }>({
    scope: "",
    data: emptyReads(),
  });
  useEffect(() => {
    if (!enabled || !selection) {
      setStored({ scope: "", data: emptyReads() });
      return;
    }
    return startReads(
      session.read,
      selection.split(",") as ReadResource[],
      (data) => setStored({ scope, data }),
      () => {
        void session.logout().catch(() => {});
      },
    );
  }, [enabled, scope, session.read]);
  // Hide the old scope synchronously, before effects run for a new account,
  // screen/resource or refresh. Abort alone cannot provide that guarantee.
  const resources = !enabled
    ? emptyReads()
    : stored.scope === scope
      ? stored.data
      : emptyReads(requested);
  return {
    resources,
    offers: resources.offers.rows,
    jobs: resources.jobs.rows,
    categories: resources.categories.rows,
    retry: () => setRevision((value) => value + 1),
  };
}
function ReadFailure({
  error,
  retry,
}: {
  error: ReadError;
  retry: () => void;
}) {
  const session = useSession();
  return (
    <Card>
      <SectionTitle icon="alert" title={error.title} />
      <Text accessibilityRole="alert" style={s.text}>
        {error.message}
      </Text>
      {error.retryable ? (
        <Action title="Yeniden dene" onPress={retry} icon="refresh" />
      ) : (
        <Action
          title="Girişe dön"
          onPress={() => {
            void session
              .logout()
              .catch(() => {})
              .finally(() => router.replace("/login"));
          }}
          icon="lock"
        />
      )}
    </Card>
  );
}
function Availability({ preview }: { preview: boolean }) {
  const [available, setAvailable] = useState(true);
  const session = useSession();
  if (!preview && verifiedTechnician(session))
    return <ConnectedAvailability preview={false} />;
  return (
    <View style={l.availability} testID="availability-card">
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={l.availabilityTitle}>Müsaitlik Durumum</Text>
        <Text style={l.availabilityBody}>
          {preview ? "Yalnızca tasarım önizlemesi" : "Durum henüz doğrulanmadı"}
        </Text>
      </View>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Müsaitlik önizleme kontrolü"
        accessibilityHint={
          preview
            ? "Sadece görünümü değiştirir, sunucuya kaydedilmez"
            : "Sunucu entegrasyonu henüz yok"
        }
        aria-checked={preview && available}
        aria-disabled={!preview}
        accessibilityState={{
          checked: preview && available,
          disabled: !preview,
        }}
        disabled={!preview}
        onPress={() => setAvailable((value) => !value)}
        style={[
          l.switchPill,
          {
            backgroundColor: preview
              ? available
                ? c.green
                : c.red
              : "#6E7D8D",
          },
        ]}
      >
        <Text style={l.switchText}>
          {preview
            ? available
              ? "Müsaitim"
              : "Müsait Değilim"
            : "Bağlı değil"}
        </Text>
        <View
          style={{
            width: 34,
            height: 30,
            justifyContent: "center",
            alignItems: available && preview ? "flex-end" : "flex-start",
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              backgroundColor: "white",
            }}
          />
        </View>
      </Pressable>
    </View>
  );
}
function ConnectedAvailability({ preview }: { preview: boolean }) {
  const session = useSession(),
    owner =
      !preview && verifiedTechnician(session) ? session.account!.id : null;
  const [example, setExample] = useState(true),
    [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false);
  const [stored, setStored] = useState<{
    owner: string;
    value: { available: boolean; approved: boolean };
  } | null>(null);
  const [failure, setFailure] = useState("");
  const operation = useRef<AbortController | null>(null),
    scope = useRef(owner);
  scope.current = owner;
  const value = stored?.owner === owner ? stored?.value : null;
  useEffect(() => {
    operation.current?.abort();
    const abort = new AbortController();
    operation.current = abort;
    setStored(null);
    setFailure("");
    setBusy(false);
    if (!owner) return () => abort.abort();
    session
      .read("availability", abort.signal)
      .then((result) => {
        if (!abort.signal.aborted)
          setStored({ owner, value: parseAvailability(result) });
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailure("Müsaitlik okunamadı.");
      });
    return () => abort.abort();
  }, [owner, revision, session.read]);
  async function save(available: boolean) {
    if (!owner || !value?.approved || busy || operation.current?.signal.aborted)
      return;
    const abort = operation.current!;
    setBusy(true);
    setFailure("");
    try {
      const next = parseAvailability(
        await session.setAvailability(available, abort.signal),
      );
      if (!abort.signal.aborted && scope.current === owner)
        setStored({ owner, value: next });
    } catch {
      if (!abort.signal.aborted && scope.current === owner) {
        setStored(null);
        setFailure(
          "İşlem sonucu doğrulanamadı. Güncel durumu yeniden yükleyin.",
        );
      }
    } finally {
      if (!abort.signal.aborted && scope.current === owner) setBusy(false);
    }
  }
  const available = preview ? example : (value?.available ?? false),
    disabled = !preview && (!value?.approved || busy);
  function change() {
    if (preview) {
      setExample((old) => !old);
      return;
    }
    if (disabled) return;
    if (available)
      Alert.alert(
        "Müsaitliği kapat",
        "Bekleyen iş teklifleriniz de geri çekilir. Devam etmek istiyor musunuz?",
        [
          { text: "Vazgeç", style: "cancel" },
          {
            text: "Müsaitliği kapat",
            style: "destructive",
            onPress: () => void save(false),
          },
        ],
      );
    else void save(true);
  }
  return (
    <View>
      <View style={l.availability} testID="availability-card">
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={l.availabilityTitle}>Müsaitlik Durumum</Text>
          <Text style={l.availabilityBody}>
            {preview
              ? "Yalnızca tasarım önizlemesi"
              : busy
                ? "Kaydediliyor…"
                : failure ||
                  (value
                    ? value.approved
                      ? "Hesabınıza kayıtlı güncel durum"
                      : "Usta onayı bekleniyor"
                    : "Durum yükleniyor…")}
          </Text>
        </View>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={
            preview
              ? "Müsaitlik önizleme kontrolü"
              : "Müsaitlik durumunu değiştir"
          }
          accessibilityHint={
            preview
              ? "Sunucuya kaydedilmez"
              : "Müsaitliği kapatmak bekleyen teklifleri geri çeker"
          }
          aria-checked={available}
          aria-disabled={disabled}
          accessibilityState={{ checked: available, disabled, busy }}
          disabled={disabled}
          onPress={change}
          style={[
            l.switchPill,
            {
              backgroundColor: disabled
                ? "#6E7D8D"
                : available
                  ? c.green
                  : c.red,
            },
          ]}
        >
          <Text style={l.switchText}>
            {busy
              ? "Kaydediliyor"
              : !preview && !value
                ? "—"
                : available
                  ? "Müsaitim"
                  : "Müsait Değilim"}
          </Text>
          <View
            style={{
              width: 34,
              height: 30,
              justifyContent: "center",
              alignItems: available ? "flex-end" : "flex-start",
            }}
          >
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                backgroundColor: "white",
              }}
            />
          </View>
        </Pressable>
      </View>
      {failure && !preview ? (
        <Action
          title="Yeniden dene"
          secondary
          onPress={() => setRevision((old) => old + 1)}
        />
      ) : null}
    </View>
  );
}
function JobList({
  preview,
  data,
  mode,
}: {
  preview: boolean;
  data: ReturnType<typeof useJobs>;
  mode: "offers" | "jobs";
}) {
  if (preview)
    return (
      <View style={l.jobsCard}>
        <Text style={l.exampleLabel}>
          TASARIM ÖRNEKLERİ · GERÇEK İŞ KAYDI DEĞİL
        </Text>
        {[
          "Banyo Bataryası Değişimi",
          "Elektrik Prizi Tamiri",
          "Su Tesisatı Kontrolü",
        ].map((title, index) => (
          <Pressable
            key={title}
            accessibilityRole="button"
            accessibilityLabel={`${title} tasarım örneği`}
            onPress={() => navigate("is-detayi", true)}
            style={l.jobRow}
          >
            <View style={l.jobIcon}>
              <Icon
                name={index === 1 ? "bolt" : index === 2 ? "water" : "faucet"}
                color={c.mid}
                size={24}
              />
            </View>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={l.jobTitle}>{title}</Text>
              <View style={{ flexDirection: "row", gap: 5 }}>
                <Icon name="pin" size={13} color={c.muted} />
                <Text style={l.jobMeta}>Konum alanı · örnek</Text>
              </View>
              <View style={{ flexDirection: "row", gap: 5 }}>
                <Icon name="clock" size={13} color={c.muted} />
                <Text style={l.jobMeta}>
                  {mode === "jobs"
                    ? "Aktif iş görünümü · örnek"
                    : "Randevu alanı · örnek"}
                </Text>
              </View>
            </View>
            <Icon name="arrow" size={19} />
          </Pressable>
        ))}
      </View>
    );
  const resource = data.resources[mode];
  if (resource.state === "loading" || resource.state === "idle")
    return (
      <Card>
        <ActivityIndicator
          accessibilityLabel={
            mode === "offers"
              ? "Teklifler yükleniyor"
              : "Aktif işler yükleniyor"
          }
          color={c.blue}
        />
      </Card>
    );
  if (resource.state === "error")
    return <ReadFailure error={resource.error!} retry={data.retry} />;
  const rows = data[mode];
  if (!rows.length)
    return (
      <Card>
        <EmptyState
          icon="work"
          title={
            mode === "offers"
              ? "Yeni fırsatlara hazır olun"
              : "Aktif işiniz bulunmuyor"
          }
          body={
            preview
              ? "İş başlığı, yetkili konum ve randevu bilgileri güvenli veri kaynağı bağlandığında burada yer alacak."
              : "Görüntülenebilen bir kayıt bulunmuyor. Yeni kayıtlar geldiğinde burada görünecek."
          }
        />
      </Card>
    );
  return (
    <View style={l.jobsCard}>
      {rows.map((row) => (
        <Pressable
          key={row.id}
          accessibilityRole="button"
          accessibilityLabel="İş özetini aç"
          onPress={() =>
            navigate("is-detayi", preview, { id: row.id, resource: mode })
          }
          style={l.jobRow}
        >
          <View style={l.jobIcon}>
            <Icon name="tool" color={c.mid} />
          </View>
          <View style={{ flex: 1, gap: 5 }}>
            <Text style={l.jobTitle}>{summaryTitle(row, mode)}</Text>
            <Text style={l.jobMeta}>{summaryStatus(row)}</Text>
            <Text style={l.jobMeta}>Konum ve randevu bilgisi sağlanmadı</Text>
          </View>
          <Icon name="arrow" size={20} />
        </Pressable>
      ))}
    </View>
  );
}
function Segment({
  mode,
  onChange,
}: {
  mode: "offers" | "jobs";
  onChange: (mode: "offers" | "jobs") => void;
}) {
  return (
    <View style={l.segment}>
      {(["offers", "jobs"] as const).map((value) => (
        <Pressable
          key={value}
          accessibilityRole="tab"
          aria-selected={mode === value}
          accessibilityState={{ selected: mode === value }}
          onPress={() => onChange(value)}
          style={[l.segmentItem, mode === value && l.segmentActive]}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[l.segmentLabel, mode === value && { color: "white" }]}
          >
            {value === "offers" ? "Yeni İş Fırsatları" : "Aktif İşlerim"}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
function Home({
  preview,
  data,
}: {
  preview: boolean;
  data: ReturnType<typeof useJobs>;
}) {
  const insets = useSafeAreaInsets(),
    { width } = useWindowDimensions();
  const [mode, setMode] = useState<"offers" | "jobs">("offers");
  const scale = Math.min(1, width / 390);
  const count = (key: "offers" | "jobs") =>
    preview || data.resources[key].state !== "ready"
      ? "—"
      : String(data.resources[key].rows.length);
  const metrics: Array<[IconName, string, string]> = [
    ["offer", count("offers"), "Yeni Teklif"],
    ["work-check", count("jobs"), "Aktif İş"],
    ["wallet", "—", "Bu Ay Kazanç"],
    ["star", "—", "Puanım"],
  ];
  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 24 }}
      refreshControl={
        preview ? undefined : (
          <RefreshControl
            refreshing={data.resources[mode].state === "loading"}
            onRefresh={data.retry}
          />
        )
      }
    >
      <View style={[l.hero, { height: 290 * scale + insets.top }]}>
        <HeroBackdrop />
        <View
          style={{
            paddingTop: Math.max(22, insets.top + 10),
            paddingHorizontal: 22 * scale,
          }}
        >
          <View style={l.topRow}>
            <Brand />
            <View style={l.topActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Bildirimler"
                onPress={() => navigate("bildirimler", preview)}
                style={l.bell}
              >
                <Icon name="bell" color="white" size={26} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Profilim"
                onPress={() => navigate("profilim", preview)}
              >
                <Avatar />
              </Pressable>
            </View>
          </View>
          <View
            style={[l.greeting, { marginTop: 28 * scale, maxWidth: "62%" }]}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
            >
              <Text style={[l.hello, { fontSize: 23 * scale }]}>
                Merhaba Ustam
              </Text>
              <Icon name="hand" size={20} color={c.lightCopper} />
            </View>
            <Text style={[l.slogan, { fontSize: 17 * scale }]}>
              Emeğinizi, alın terinizi{"\n"}koruyoruz.
            </Text>
          </View>
        </View>
        <Image
          source={require("../assets/technician-hero.png")}
          resizeMode="contain"
          style={[
            l.technician,
            { width: 168 * scale, height: 216 * scale, right: 15 * scale },
          ]}
          accessibilityLabel="Dekoratif profesyonel usta illüstrasyonu"
        />
      </View>
      <View style={[l.homeBody, { marginTop: -43 }]}>
        <Availability preview={preview} />
        <View style={l.metrics}>
          {metrics.map(([icon, value, label], index) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${value}`}
              accessibilityHint={
                !preview && index < 2
                  ? "Yüklenen listedeki kayıt sayısı. En fazla 50 kayıt okunur; genel toplam değildir."
                  : undefined
              }
              onPress={() => {
                if (index < 2) setMode(index === 0 ? "offers" : "jobs");
                else navigate(index === 2 ? "kazanc" : "profilim", preview);
              }}
              style={l.metric}
            >
              <View style={l.metricIcon}>
                <Icon name={icon} size={22} color={c.mid} />
              </View>
              <Text style={l.metricValue}>{value}</Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[l.metricLabel, { fontSize: width < 360 ? 9 : 10 }]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <Segment mode={mode} onChange={setMode} />
        <JobList preview={preview} data={data} mode={mode} />
        <View style={l.trust}>
          <Icon name="shield" color={c.copper} size={19} />
          <Text style={l.trustText}>
            Emeğiniz değerli. HizmetPey yanınızda.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}
function MenuRow({
  icon,
  label,
  target,
  preview,
}: {
  icon: IconName;
  label: string;
  target: string;
  preview: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => navigate(target, preview)}
      style={l.menuRow}
    >
      <View style={l.menuIcon}>
        <Icon name={icon} size={22} />
      </View>
      <Text style={l.menuLabel}>{label}</Text>
      <Icon name="arrow" size={17} />
    </Pressable>
  );
}
function SubContent({
  page,
  preview,
  data,
}: {
  page: Exclude<ScreenKey, "home">;
  preview: boolean;
  data: ReturnType<typeof useJobs>;
}) {
  const session = useSession(),
    [mode, setMode] = useState<"offers" | "jobs">("offers");
  const params = useLocalSearchParams<{ id?: string; resource?: string }>();
  if (preview && __DEV__) {
    const Body = require("./studio").LegacyPreviewBody as React.ComponentType<{
      page: string;
    }>;
    return <Body page={page} />;
  }
  if (
    page === "is-detayi" &&
    params.resource === "offers" &&
    typeof params.id === "string"
  )
    return <OwnOfferDetails id={params.id} />;
  if (
    page === "is-detayi" &&
    params.resource === "jobs" &&
    typeof params.id === "string"
  )
    return <AssignedJobDetail id={params.id} />;
  if (page === "islerim")
    return (
      <>
        <Segment mode={mode} onChange={setMode} />
        <JobList preview={preview} data={data} mode={mode} />
        {!preview ? (
          <Action
            title="Tamamlanan ve İptal Edilen İşlerim"
            secondary
            onPress={() => router.push("/jobs/history")}
          />
        ) : null}
      </>
    );
  if (page === "ayarlar")
    return (
      <>
        <View style={l.profileCard}>
          <Avatar />
          <View>
            <Text style={s.title}>Usta hesabınız</Text>
            <Text style={s.text}>Emeğinizle güçleniyoruz.</Text>
          </View>
        </View>
        <View style={l.menuCard}>
          <MenuRow
            icon="user"
            label="Profilim"
            target="profilim"
            preview={preview}
          />
          <MenuRow
            icon="wallet"
            label="Kazançlarım"
            target="kazanc"
            preview={preview}
          />
          <MenuRow
            icon="headset"
            label="Destek Merkezi"
            target="destek"
            preview={preview}
          />
          <MenuRow
            icon="message"
            label="Şikâyetlerim"
            target="sikayetlerim"
            preview={preview}
          />
          <MenuRow
            icon="settings"
            label="Diğer Ayarlar"
            target="diger-ayarlar"
            preview={preview}
          />
        </View>
        <Text style={l.footnote}>HizmetPey · Hizmet Veren</Text>
      </>
    );
  if (page === "profilim")
    return (
      <>
        <Card>
          <View style={l.profileCard}>
            <Avatar />
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Profesyonel profiliniz</Text>
              <Text style={s.text}>Usta rolü ve aktif hesap doğrulandı.</Text>
            </View>
          </View>
          <OwnProfileDetails />
        </Card>
        <View style={l.menuCard}>
          <MenuRow
            icon="expertise"
            label="Meslek Yeterlilik Belgeleri"
            target="belgeler"
            preview={preview}
          />
          <MenuRow
            icon="shield"
            label="Hesap ve Güvenlik"
            target="guvenlik"
            preview={preview}
          />
        </View>
      </>
    );
  if (page === "kazanc")
    return (
      <>
        <View style={l.balance}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={l.balanceLabel}>BU AY KAZANCINIZ</Text>
            <Icon name="wallet" color={c.lightCopper} size={24} />
          </View>
          <Text style={l.balanceValue}>—</Text>
          <Text style={l.balanceNote}>
            Net hak ediş sözleşmesi onay bekliyor
          </Text>
        </View>
        <OwnFinancialRecords />
        <View style={l.menuCard}>
          <MenuRow
            icon="payment"
            label="Ödeme Geçmişi"
            target="odeme-gecmisi"
            preview={preview}
          />
        </View>
      </>
    );
  if (page === "odeme-gecmisi") return <OwnFinancialRecords />;
  if (page === "bildirimler") return <OwnNotifications />;
  if (page === "sikayetlerim") return <OwnComplaints />;
  if (page === "belgeler")
    return (
      <Card>
        <SectionTitle icon="expertise" title="Meslek Yeterlilik Belgeleri" />
        <OwnProfileDetails documentsOnly />
      </Card>
    );
  if (page === "randevularim") return <OwnAppointments />;
  if (page === "diger-ayarlar")
    return (
      <>
        <Action
          title="Bildirim Tercihlerini Düzenle"
          secondary
          onPress={() => router.push("/settings/notifications")}
        />
        <View style={l.menuCard}>
          <MenuRow
            icon="bell"
            label="Bildirimler"
            target="bildirimler"
            preview={preview}
          />
          <MenuRow
            icon="shield"
            label="Hesap ve Güvenlik"
            target="guvenlik"
            preview={preview}
          />
          <MenuRow
            icon="headset"
            label="Destek Merkezi"
            target="destek"
            preview={preview}
          />
        </View>
        <Card>
          <SectionTitle icon="info" title="Uygulama hakkında" />
          <Text style={s.text}>HizmetPey Hizmet Veren</Text>
        </Card>
      </>
    );
  if (page === "guvenlik")
    return (
      <>
        <Card>
          <SectionTitle icon="shield" title="Hesabınız güvende" />
          {!preview ? (
            <Action
              title="Hesap Doğrulama Durumum"
              secondary
              onPress={() => router.push("/profile/security")}
            />
          ) : null}
          <Action
            title="Şifre Yenileme Bağlantısı İste"
            secondary
            onPress={() => router.push("/auth/recover")}
          />
          {!preview ? (
            <Action
              title="Hesap Kapatma / Silme İnceleme Talebi"
              secondary
              onPress={() => router.push("/profile/closure-request")}
            />
          ) : null}
        </Card>
        {preview ? (
          <Text style={s.text}>
            Önizlemede açık gerçek hesap oturumu kullanılmaz.
          </Text>
        ) : (
          <Action
            title="Güvenli çıkış"
            onPress={() => void session.logout()}
            secondary
            icon="logout"
          />
        )}
      </>
    );
  if (page === "destek")
    return (
      <>
        <Card>
          <SectionTitle
            icon="headset"
            title="Size nasıl yardımcı olabiliriz?"
          />
          <Action
            title="Destek Mesajlarım ve Yeni Mesaj"
            secondary
            onPress={() => router.push("/support/messages")}
          />
          <Text style={s.text}>
            İş ve hesabınızla ilgili destek alanlarını burada bulabilirsiniz.
            Genel mesajlar ayrı kalıcı destek sözleşmesine bağlıdır; hizmet
            şikâyetlerini ilgili işten açabilirsiniz.
          </Text>
        </Card>
        <View style={l.menuCard}>
          <MenuRow
            icon="message"
            label="Şikâyetlerim"
            target="sikayetlerim"
            preview={preview}
          />
          <MenuRow
            icon="shield"
            label="Hesap ve Güvenlik"
            target="guvenlik"
            preview={preview}
          />
        </View>
        <Card>
          <SectionTitle icon="shield" title="Hizmet sonrası ve garanti" />
          <Action
            title="Garanti Düzeltme Atamalarım"
            secondary
            onPress={() => router.push("/jobs/corrections")}
          />
          <Text style={s.text}>
            Garanti düzeltme atamalarınızı ve mevcut hizmet başvurularınızı ayrı
            takip edebilirsiniz.
          </Text>
        </Card>
      </>
    );
  if (page === "is-detayi") {
    const source =
      params.resource === "offers" || params.resource === "jobs"
        ? params.resource
        : null;
    const resource = source ? data.resources[source] : null;
    if (resource?.state === "loading")
      return (
        <Card>
          <ActivityIndicator
            accessibilityLabel="İş özeti yükleniyor"
            color={c.blue}
          />
        </Card>
      );
    if (resource?.state === "error")
      return <ReadFailure error={resource.error!} retry={data.retry} />;
    const row = visibleSummary(data.resources, source, params.id);
    return (
      <Card>
        {row && source ? (
          <>
            <Text style={s.title}>{summaryTitle(row, source)}</Text>
            <Text style={s.text}>{summaryStatus(row)}</Text>
            <Text style={s.text}>
              Konum, randevu ve müşteri iletişim bilgileri bu özet sözleşmesinde
              sağlanmıyor. Kabul, ret, başlatma, tamamlama ve ek maliyet
              işlemleri etkin değil.
            </Text>
          </>
        ) : (
          <EmptyState
            icon="work"
            title="İş detayı görüntülenemiyor"
            body="Bu görünümde doğrulanmış bir iş kaydı yok. Sahte müşteri veya iş bilgisi gösterilmiyor."
          />
        )}
      </Card>
    );
  }
  return (
    <Card>
      <EmptyState
        icon="info"
        title="Sayfa bulunamadı"
        body="Bu uygulamada tanımlanmış bir hedef seçin."
      />
    </Card>
  );
}
export function TechnicianScreen({
  page,
  preview = false,
}: {
  page: ScreenKey;
  preview?: boolean;
}) {
  const session = useSession(),
    params = useLocalSearchParams<{ resource?: string }>();
  const requested: ReadResource[] =
    page === "home" || page === "islerim"
      ? ["offers", "jobs"]
      : page === "is-detayi" &&
          (params.resource === "offers" || params.resource === "jobs")
        ? [params.resource]
        : [];
  const data = useJobs(preview, requested),
    insets = useSafeAreaInsets();
  if (!preview && session.state === "loading")
    return <ActivityIndicator accessibilityLabel="Hesap doğrulanıyor" />;
  if (!preview && !verifiedTechnician(session))
    return <Redirect href="/login" />;
  const isTab = tabs.some((tab) => tab.key === page);
  return (
    <View style={s.screen}>
      {preview ? <PreviewNotice /> : null}
      {page === "home" ? (
        <Home preview={preview} data={data} />
      ) : (
        <>
          <View
            style={[
              l.compactHero,
              { paddingTop: Math.max(20, insets.top + 8) },
            ]}
          >
            <HeroBackdrop />
            <View style={l.compactTop}>
              <Pressable
                onPress={() => {
                  if (router.canGoBack()) router.back();
                  else navigate("home", preview);
                }}
                accessibilityRole="button"
                accessibilityLabel="Geri"
                style={l.back}
              >
                <Icon name="back" color="white" />
              </Pressable>
              <Brand />
            </View>
            <View style={l.compactCopy}>
              <View style={{ flex: 1, gap: 7 }}>
                <Text style={l.pageTitle}>{pages[page].title}</Text>
                <Text style={l.pageSubtitle}>{pages[page].subtitle}</Text>
              </View>
              <Image
                source={artwork[pages[page].art]}
                resizeMode="contain"
                style={l.pageArt}
              />
            </View>
          </View>
          <ScrollView
            contentContainerStyle={l.pageBody}
            refreshControl={
              preview || !requested.length ? undefined : (
                <RefreshControl
                  refreshing={requested.some(
                    (key) => data.resources[key].state === "loading",
                  )}
                  onRefresh={data.retry}
                />
              )
            }
          >
            <SubContent page={page} preview={preview} data={data} />
          </ScrollView>
        </>
      )}
      {preview ? (
        <TabBar
          active={
            isTab ? page : page === "odeme-gecmisi" ? "kazanc" : "ayarlar"
          }
          onSelect={(key) => navigate(key, true)}
        />
      ) : null}
    </View>
  );
}
export function HomeScreen() {
  return <TechnicianScreen page="home" />;
}
export function JobsScreen() {
  return <TechnicianScreen page="islerim" />;
}
export function AppointmentsScreen() {
  return <TechnicianScreen page="randevularim" />;
}
export function EarningsScreen() {
  return <TechnicianScreen page="kazanc" />;
}
export function SettingsScreen() {
  return <TechnicianScreen page="ayarlar" />;
}
export function PreviewScreen() {
  const { screen } = useLocalSearchParams<{ screen: string }>();
  if (!__DEV__) return <Redirect href="/login" />;
  if (screen !== "home" && !Object.hasOwn(pages, screen))
    return <Redirect href="/preview/home" />;
  return <TechnicianScreen key={screen} page={screen as ScreenKey} preview />;
}
export function DetailScreen() {
  const session = useSession(),
    { screen } = useLocalSearchParams<{ screen: string }>();
  if (session.state === "loading") return <ActivityIndicator />;
  if (!verifiedTechnician(session)) return <Redirect href="/login" />;
  if (!Object.hasOwn(pages, screen) || tabs.some((tab) => tab.key === screen))
    return <Redirect href="/home" />;
  return <TechnicianScreen key={screen} page={screen as ScreenKey} />;
}
export function WelcomeScreen() {
  const session = useSession();
  const socialDisabled = technicianSocialLoginDisabled(
    session.enabled,
    session.state,
  );
  if (verifiedTechnician(session)) return <Redirect href="/home" />;
  return (
    <View style={s.screen}>
      <View style={l.welcomeHero}>
        <HeroBackdrop />
        <Brand stacked />
        <Image
          source={require("../assets/technician-hero.png")}
          style={{
            width: 240,
            height: 280,
            alignSelf: "center",
            marginTop: 26,
          }}
          resizeMode="contain"
        />
      </View>
      <ScrollView contentContainerStyle={l.pageBody}>
        <Text style={s.title}>Emeğinizin değerini biliyoruz.</Text>
        <Text style={s.text}>
          İşlerinizi tek yerden yönetin. HizmetPey güvencesiyle geleceğe
          birlikte bakalım.
        </Text>
        <Action
          title="Hesabıma giriş yap"
          onPress={() => router.push("/login")}
        />
        <SocialAuthAction
          provider="google"
          disabled={socialDisabled}
          onPress={() => void session.googleLogin()}
        />
        <SocialAuthAction
          provider="apple"
          disabled={socialDisabled}
          onPress={() => void session.appleLogin()}
        />
        {session.error ? (
          <Text accessibilityRole="alert" style={s.text}>
            {session.error}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}
export function LoginScreen() {
  const session = useSession(),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const loginDisabled = technicianLoginDisabled(
      session.enabled,
      session.state,
      email,
      password,
    ),
    socialDisabled = technicianSocialLoginDisabled(
      session.enabled,
      session.state,
    );
  if (verifiedTechnician(session)) return <Redirect href="/home" />;
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 24, paddingTop: 70, gap: 24 }}
      keyboardShouldPersistTaps="handled"
    >
      <Brand stacked light />
      <Text style={s.title}>Tekrar hoş geldiniz</Text>
      <Text style={s.text}>HizmetPey Hizmet Veren</Text>
      <Card>
        <View style={l.fieldLabel}>
          <Icon name="mail" size={17} color={c.mid} />
          <Text style={l.field}>E-posta</Text>
        </View>
        <TextInput
          accessibilityLabel="E-posta"
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          value={email}
          onChangeText={setEmail}
          style={l.input}
        />
        <View style={l.fieldLabel}>
          <Icon name="lock" size={17} color={c.mid} />
          <Text style={l.field}>Şifre</Text>
        </View>
        <TextInput
          accessibilityLabel="Şifre"
          secureTextEntry
          autoComplete="current-password"
          value={password}
          onChangeText={setPassword}
          style={l.input}
        />
        {session.error ? (
          <Text accessibilityRole="alert" style={s.text}>
            {session.error}
          </Text>
        ) : null}
        {!session.enabled ? (
          <Text style={s.text}>
            Giriş bağlantısı şu anda kullanılamıyor.
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            disabled: loginDisabled,
          }}
          disabled={loginDisabled}
          style={[
            s.action,
            loginDisabled && { opacity: 0.5 },
          ]}
          onPress={() => {
            const value = password;
            setPassword("");
            void session.login(email, value);
          }}
        >
          <Text style={s.actionText}>
            {session.state === "loading"
              ? "Kontrol ediliyor…"
              : "Güvenli giriş"}
          </Text>
          <Icon name="lock" size={18} color="white" />
        </Pressable>
      </Card>
      <Action
        title="Kayıt Ol"
        secondary
        onPress={() => router.push("/register")}
      />
      <Action
        title="Şifremi Unuttum"
        secondary
        onPress={() => router.push("/auth/recover")}
      />
      <SocialAuthAction
        provider="google"
        disabled={socialDisabled}
        onPress={() => void session.googleLogin()}
      />
      <SocialAuthAction
        provider="apple"
        disabled={socialDisabled}
        onPress={() => void session.appleLogin()}
      />
    </ScrollView>
  );
}

function SocialAuthAction({
  provider,
  disabled,
  onPress,
}: {
  provider: "google" | "apple";
  disabled: boolean;
  onPress: () => void;
}) {
  const apple = provider === "apple";
  return (
    <Pressable
      testID={`technician-${provider}-auth`}
      accessibilityRole="button"
      accessibilityLabel={`${apple ? "Apple" : "Google"} ile Devam Et`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        l.socialAction,
        apple && l.socialActionApple,
        disabled && l.socialActionDisabled,
      ]}
    >
      <Image
        source={
          apple
            ? require("../../customer/assets/auth-t119/apple-logo-white.png")
            : require("../../customer/assets/auth-t119/google-g.png")
        }
        resizeMode="contain"
        accessible={false}
        pointerEvents="none"
        style={apple ? l.socialAppleIcon : l.socialGoogleIcon}
      />
      <Text style={[l.socialActionText, apple && l.socialActionTextApple]}>
        {apple ? "Apple ile Devam Et" : "Google ile Devam Et"}
      </Text>
    </Pressable>
  );
}
function OwnProfileDetails({
  documentsOnly = false,
}: { documentsOnly?: boolean } = {}) {
  const session = useSession(),
    owner = session.account?.id,
    [revision, setRevision] = useState(0);
  const [stored, setStored] = useState<{
      owner: string;
      value: OwnProfile;
    } | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    setStored(null);
    setError("");
    if (!owner) return () => abort.abort();
    session
      .read("profile", abort.signal)
      .then((value) => {
        const profile = parseOwnProfile(value);
        if (profile.id !== owner) throw Error("principal_mismatch");
        if (!abort.signal.aborted) setStored({ owner, value: profile });
      })
      .catch(() => {
        if (!abort.signal.aborted) setError("Profil yüklenemedi.");
      });
    return () => abort.abort();
  }, [owner, session.read, revision, session.contactRevision]);
  const profile = stored?.owner === owner ? stored?.value : null;
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  async function openDocument(id: string) {
    try {
      if (!owner || currentOwner.current !== owner) return;
      const raw = await session.readDocument(id);
      const url = ownDocumentUrl(raw, owner);
      if (currentOwner.current === owner) await Linking.openURL(url);
    } catch {
      if (currentOwner.current === owner)
        setError("Belge açılamadı veya erişim izniniz bulunmuyor.");
    }
  }

  return (
    <View style={{ gap: 10 }}>
      {error ? (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      ) : profile ? (
        <>
          {profile.avatarUrl ? (
            <Image
              source={{ uri: profile.avatarUrl }}
              accessibilityLabel="Profil fotoğrafınız"
              style={{ width: 72, height: 72, borderRadius: 36 }}
            />
          ) : null}
          {!documentsOnly ? (
            <>
              <Text style={s.title}>
                {profile.name || "Ad bilgisi sağlanmadı"}
              </Text>
              <Text style={s.text}>
                {profile.phone || "Telefon bilgisi sağlanmadı"}
              </Text>
              <Text style={s.text}>
                {profile.email ?? "E-posta bilgisi sağlanmadı"}
              </Text>
            </>
          ) : null}
          {profile.professional ? (
            <>
              <ProfessionalStatus
                value={profile.professional}
                documentsOnly={documentsOnly}
              />
              {!documentsOnly ? (
                <>
                  <SectionTitle
                    icon="expertise"
                    title="Uzmanlık ve hizmet bölgeleri"
                  />
                  <Text style={s.text}>
                    Profil onayı:{" "}
                    {mobileStatusLabel(profile.professional.approval)}
                  </Text>
                  {profile.professional.categories.map((row) => (
                    <Text key={row.id} style={s.text}>
                      {row.name} · {mobileStatusLabel(row.status)}
                      {row.requiresDocument ? " · Belge gerekli" : ""}
                      {row.hasVerifiedDocument
                        ? " · Belge doğrulandı"
                        : row.hasSubmittedDocument
                          ? " · Belge incelemede"
                          : ""}
                    </Text>
                  ))}
                  <Text style={s.text}>
                    {profile.professional.areas.length
                      ? profile.professional.areas.join(" • ")
                      : "Hizmet bölgesi kaydı bulunmuyor."}
                  </Text>
                </>
              ) : (
                <>
                  {profile.professional.documents.length ? (
                    profile.professional.documents.map((row) => (
                      <View key={row.id}>
                        <Text style={s.title}>{row.name}</Text>
                        <Text style={s.text}>
                          {mobileStatusLabel(row.status)}
                        </Text>
                        <Action
                          title="Belgeyi aç"
                          secondary
                          onPress={() => void openDocument(row.id)}
                        />
                      </View>
                    ))
                  ) : (
                    <Text style={s.text}>
                      Bu hesaba ait belge kaydı bulunmuyor.
                    </Text>
                  )}
                  <Text style={s.text}>
                    Belgeler kısa ömürlü özel bağlantıyla açılır. Yeni belgeler
                    inceleme bekleyen kayıt olarak gönderilir.
                  </Text>
                </>
              )}
            </>
          ) : (
            <Text style={s.text}>Mesleki profil yanıtı sağlanmadı.</Text>
          )}
        </>
      ) : (
        <ActivityIndicator accessibilityLabel="Profil yükleniyor" />
      )}
      <Action
        title={documentsOnly ? "Belge Yükle" : "Profil Fotoğrafını Değiştir"}
        secondary
        onPress={() =>
          router.push({
            pathname: "/documents/upload",
            params: { kind: documentsOnly ? "document" : "avatar" },
          })
        }
      />
      {!documentsOnly ? (
        <Action
          title="Telefon Numaramı Doğrula"
          secondary
          onPress={() => router.push("/profile/phone")}
        />
      ) : null}
      {!documentsOnly ? (
        <Action
          title="Uzmanlık Kategorilerini Yönet"
          secondary
          onPress={() => router.push("/profile/categories")}
        />
      ) : null}
      {!documentsOnly ? (
        <Action
          title="Profil ve Hizmet Bölgelerini Düzenle"
          secondary
          onPress={() => router.push("/profile/edit")}
        />
      ) : null}
      <Action
        title="Bilgileri yenile"
        secondary
        onPress={() => setRevision((old) => old + 1)}
      />
    </View>
  );
}
function CommandButton({
  title,
  disabled,
  onPress,
}: {
  title: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.action, disabled && { opacity: 0.5 }]}
    >
      <Text style={s.actionText}>{title}</Text>
    </Pressable>
  );
}
function OwnOfferDetails({ id }: { id: string }) {
  const session = useSession(),
    owner = session.account?.id,
    [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false);
  const scope = owner + ":" + id + ":" + revision,
    current = useRef(scope);
  current.current = scope;
  const [stored, setStored] = useState<{
      scope: string;
      value: OwnOffer;
    } | null>(null),
    [error, setError] = useState(""),
    controller = useRef<AbortController | null>(null),
    pending = useRef(false);
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    setStored(null);
    setError("");
    setBusy(false);
    pending.current = false;
    if (!owner) return () => abort.abort();
    session
      .readOffer(id, abort.signal)
      .then((value) => {
        const offer = parseOwnOffer(value, id);
        if (!abort.signal.aborted) setStored({ scope, value: offer });
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setError("Teklif okunamadı veya artık size açık değil.");
      });
    return () => abort.abort();
  }, [scope, session.readOffer]);
  const offer = stored?.scope === scope ? stored.value : null;
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = performance.now();
    setElapsed(0);
    const timer = setInterval(
      () => setElapsed(performance.now() - start),
      1000,
    );
    return () => clearInterval(timer);
  }, [offer?.serverNow, offer?.expiresAt]);
  const window = offerWindow(offer, elapsed),
    [outcome, setOutcome] = useState<{ scope: string } | null>(null),
    declined = outcome?.scope === scope;
  async function accept() {
    const abort = controller.current;
    if (
      !offer ||
      declined ||
      !window.canAccept ||
      !abort ||
      abort.signal.aborted ||
      pending.current ||
      current.current !== scope
    )
      return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await session.technicianCommand(
        "accept",
        id,
        {},
        abort.signal,
      );
      if (
        !result ||
        typeof result !== "object" ||
        !("job" in result) ||
        !result.job ||
        typeof result.job !== "object" ||
        !("id" in result.job) ||
        typeof result.job.id !== "string"
      )
        throw Error("invalid_job");
      const job = parseOwnJob(result.job, result.job.id);
      if (!abort.signal.aborted && current.current === scope)
        router.replace({
          pathname: "/detail/[screen]",
          params: { screen: "is-detayi", id: job.id, resource: "jobs" },
        });
    } catch {
      if (!abort.signal.aborted && current.current === scope)
        setError(
          "Kabul sonucu doğrulanamadı. Tekliflerinizi ve aktif işlerinizi yenileyin; tekrar kabulü sunucu denetler.",
        );
    } finally {
      if (!abort.signal.aborted && current.current === scope) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function decline() {
    const abort = controller.current;
    if (
      !offer ||
      declined ||
      !offer.canDecline ||
      !window.canAccept ||
      !abort ||
      abort.signal.aborted ||
      pending.current ||
      current.current !== scope
    )
      return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const raw = await session.declineOffer(id, abort.signal);
      if (
        !raw ||
        typeof raw !== "object" ||
        !("ownerId" in raw) ||
        raw.ownerId !== owner ||
        !("offerId" in raw) ||
        raw.offerId !== id ||
        !("status" in raw) ||
        raw.status !== "declined" ||
        !("redispatchConfirmed" in raw) ||
        raw.redispatchConfirmed !== false
      )
        throw Error("offer_decline_unconfirmed");
      if (!abort.signal.aborted && current.current === scope)
        setOutcome({ scope });
    } catch {
      if (!abort.signal.aborted && current.current === scope)
        setError(
          "Ret kaydı doğrulanamadı veya teklif artık açık değil. Yeni işlem yapmadan teklif ve aktif iş listenizi kontrol edin.",
        );
    } finally {
      if (!abort.signal.aborted && current.current === scope) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  if (declined)
    return (
      <Card>
        <SectionTitle icon="work" title="Teklif Reddedildi" />
        <Text style={s.text}>
          Kendi teklifinizin ret kaydı sunucudan doğrulandı. Bu talep için
          yeniden teklif dışlama kuralı korunur. Başka bir ustaya atama veya
          yeniden eşleşme sonucu henüz doğrulanmadı.
        </Text>
        <CommandButton
          title="İş Listesine Dön"
          disabled={busy}
          onPress={() => router.replace("/islerim")}
        />
      </Card>
    );
  return (
    <Card>
      <SectionTitle icon="work" title="İş teklifi" />
      {offer ? (
        <>
          <Text style={s.title}>{offer.category ?? "Kategori sağlanmadı"}</Text>
          {!offer.canAccept ? (
            <Text style={s.text}>
              {offer.candidateStatus === "declined"
                ? "Kendi adaylık kaydınız reddedilmiş."
                : offer.candidateStatus === "withdrawn"
                  ? "Kendi teklif adaylığınız geri çekilmiş."
                  : offer.candidateStatus === "expired" ||
                      offer.status === "expired"
                    ? "Kendi teklif kaydınız süre dolmuş olarak görünüyor."
                    : offer.candidateStatus === "accepted"
                      ? "Kendi adaylık kaydınız kabul edilmiş. Atanmış işinizi İşlerim bölümünden açın."
                      : offer.status === "cancelled"
                        ? "Bu dağıtım kaydı kapatılmış. Hizmetin veya finansal işlemin iptal edildiği buradan varsayılmaz."
                        : offer.status === "accepted"
                          ? "Dağıtım kaydı kabul edilmiş. Size ait atama ve başka ustanın kimliği bu kayıttan çıkarılmaz."
                          : "Kayıt mevcut; bu ekrandan kabul yetkiniz doğrulanmadı."}
            </Text>
          ) : null}
          <Text style={s.text}>
            {offer.totalAmount !== null && offer.currency === "TRY"
              ? offer.totalAmount.toLocaleString("tr-TR", {
                  style: "currency",
                  currency: "TRY",
                })
              : "Fiyat bilgisi doğrulanamadı"}
          </Text>
          {offer.diagnosisSummary && offer.diagnosisSummary.length ? (
            <View accessibilityLabel="Ön teşhis özeti">
              <Text style={s.text}>
                Ön teşhis özeti (kesin değildir; arıza yerinde doğrulanır). Gösterilen tutar müşterinin onayladığı üst sınırdır.
              </Text>
              {offer.diagnosisSummary.map((row) => (
                <Text key={row.label} style={s.text}>
                  {row.label}: {row.value}
                </Text>
              ))}
            </View>
          ) : null}
          <Text style={s.text}>
            Teklifin geçerliliği, uygunluğunuz ve atama durumu kabul sırasında
            sunucuda doğrulanır. Özel müşteri adresi ve iletişimi bu aşamada
            gösterilmez.
          </Text>
          {offer.expiresAt ? (
            <Text style={s.text}>
              Son kabul zamanı:{" "}
              {new Date(offer.expiresAt).toLocaleString("tr-TR", {
                timeZone: "Europe/Istanbul",
              })}
              .{" "}
              {window.expired
                ? "Bu teklifin süresi doldu."
                : window.remainingSeconds !== null
                  ? `Sunucu zamanına göre yaklaşık ${window.remainingSeconds} saniye kaldı.`
                  : ""}
            </Text>
          ) : null}
          <CommandButton
            title={
              busy
                ? "Kabul ediliyor…"
                : window.expired
                  ? "Teklifin Süresi Doldu"
                  : "Teklifi Kabul Et"
            }
            disabled={busy || !window.canAccept}
            onPress={() =>
              Alert.alert(
                "İş teklifini kabul et",
                "Kabul ederseniz iş uygunluk koşullarına göre hesabınıza atanır.",
                [
                  { text: "Vazgeç", style: "cancel" },
                  { text: "Kabul Et", onPress: () => void accept() },
                ],
              )
            }
          />
          <CommandButton
            title="Teklifi Reddet"
            disabled={busy || !offer.canDecline || !window.canAccept}
            onPress={() =>
              Alert.alert(
                "Teklifi reddet",
                "Mevcut sunucu kuralıyla bu talep için yeniden teklif alamazsınız. İş kabulü veya atanmış iş iptali yapılmaz.",
                [
                  { text: "Vazgeç", style: "cancel" },
                  {
                    text: "Reddet",
                    style: "destructive",
                    onPress: () => void decline(),
                  },
                ],
              )
            }
          />
          {!offer.canDecline && !window.expired ? (
            <Text style={s.text}>
              Bu ortamda teklif reddi yazma izni kapalıdır.
            </Text>
          ) : null}
        </>
      ) : !error ? (
        <ActivityIndicator accessibilityLabel="Teklif yükleniyor" />
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      ) : null}
      <CommandButton
        title="Teklifi yenile"
        disabled={busy}
        onPress={() => setRevision((old) => old + 1)}
      />
    </Card>
  );
}
function AssignedJobDetail({ id }: { id: string }) {
  const session = useSession(),
    owner = session.account?.id,
    [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false),
    [date, setDate] = useState(""),
    [time, setTime] = useState("");
  const scope = owner + ":" + id + ":" + revision,
    current = useRef(scope);
  current.current = scope;
  const [stored, setStored] = useState<{ scope: string; value: OwnJob } | null>(
      null,
    ),
    [error, setError] = useState(""),
    [actionMessage, setActionMessage] = useState("");
  const controller = useRef<AbortController | null>(null),
    pending = useRef(false);
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    setStored(null);
    setError("");
    setActionMessage("");
    setBusy(false);
    pending.current = false;
    if (!owner) return () => abort.abort();
    session
      .readJob(id, abort.signal)
      .then((value) => {
        const job = parseOwnJob(value, id);
        if (!abort.signal.aborted) setStored({ scope, value: job });
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setError("İş detayı yüklenemedi veya erişim yetkiniz bulunmuyor.");
      });
    return () => abort.abort();
  }, [scope, session.readJob]);
  const job = stored?.scope === scope ? stored.value : null;
  const [lower,setLower]=useState({scope,amount:"",reason:""});
  const price=lower.scope===scope?lower:{scope,amount:"",reason:""};
  async function command(action: "appointment" | "start" | "complete") {
    if(action==="complete"&&(price.amount||price.reason)&&(!/^\d{1,10}([.,]\d{1,2})?$/.test(price.amount)||Number(price.amount.replace(",","."))<=0||price.reason.trim().length<10)){
      setActionMessage("Düşük bedel için tutarı ve en az 10 karakterlik gerekçeyi girin.");return;
    }
    const abort = controller.current;
    if (
      !job ||
      !abort ||
      abort.signal.aborted ||
      pending.current ||
      current.current !== scope
    )
      return;
    let startsAt: string | undefined;
    if (action === "appointment") {
      try {
        startsAt = appointmentISO(date, time);
      } catch {
        setActionMessage(
          "Tarih GG.AA.YYYY, saat SS:DD biçiminde ve geçerli olmalı.",
        );
        return;
      }
    }
    pending.current = true;
    setBusy(true);
    setActionMessage("");
    try {
      const result = await session.technicianCommand(
        action,
        id,
        action === "appointment" ? { startsAt } : action==="complete"&&price.amount?{finalAmount:price.amount,reason:price.reason}:{},
        abort.signal,
      );
      if (!result || typeof result !== "object" || !("job" in result))
        throw Error("invalid_job");
      const next = parseOwnJob(result.job, id);
      if (!abort.signal.aborted && current.current === scope) {
        setStored({ scope, value: next });
        setActionMessage(
          action === "complete"
            ? "Tamamlanma bildiriminiz sunucuda kayıtlı. İşin nihai durumu ayrıca doğrulanır."
            : "İşlem sunucuda doğrulandı.",
        );
        setDate("");
        setTime("");
      }
    } catch {
      if (!abort.signal.aborted && current.current === scope)
        setActionMessage(
          "İşlem sonucu doğrulanamadı veya mevcut koşullarda reddedildi. Güncel durumu yenileyin.",
        );
    } finally {
      if (!abort.signal.aborted && current.current === scope) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <Card>
      {job ? (
        <CommandButton
          title="Ek Maliyet Başvurusu ve Takibi"
          disabled={busy}
          onPress={() =>
            router.push({ pathname: "/jobs/costs", params: { id } })
          }
        />
      ) : null}
      {job && ["assigned", "in_progress"].includes(job.status) ? (
        <CommandButton
          title="Atamamın İptal Koşulları"
          disabled={busy}
          onPress={() =>
            router.push({ pathname: "/jobs/cancel", params: { jobId: id } })
          }
        />
      ) : null}
      {job?.requestId ? (
        <CommandButton
          title="Bu İş İçin Şikâyet Oluştur"
          disabled={busy}
          onPress={() =>
            router.push({ pathname: "/cases/new", params: { jobId: id } })
          }
        />
      ) : null}
      <SectionTitle icon="work" title="Atanmış iş detayınız" />
      {error ? (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      ) : !job ? (
        <ActivityIndicator accessibilityLabel="İş detayı yükleniyor" />
      ) : (
        <>
          <Text style={s.title}>{job.category ?? "Kategori sağlanmadı"}</Text>
          <Text style={s.text}>
            {(
              {
                assigned: "İş atandı",
                in_progress: "Hizmet sürüyor",
                completed: "Hizmet tamamlandı",
                cancelled: "İptal edildi",
              } as Record<string, string>
            )[job.status] ?? "Durum doğrulanamadı"}
          </Text>
          <Text style={s.text}>
            {job.addressLine ?? "Adres bilgisi sağlanmadı"}
          </Text>
          {job.location && (job.location.city || job.location.district) ? (
            <Text style={s.text}>
              {[job.location.district, job.location.city]
                .filter(Boolean)
                .join(" / ")}
            </Text>
          ) : null}
          {job.appointments.length ? (
            job.appointments.map((item) => (
              <Text style={s.text} key={item.id}>
                {new Date(item.startsAt).toLocaleString("tr-TR", {
                  timeZone: "Europe/Istanbul",
                })}{" "}
                · {mobileStatusLabel(item.status)}
              </Text>
            ))
          ) : (
            <Text style={s.text}>Randevu kaydı sağlanmadı.</Text>
          )}
          {job.timeline?.length ? (
            <View style={{ gap: 8, paddingVertical: 14 }}>
              <SectionTitle icon="clock" title="Kayıtlı İş Süreci" />
              {job.timeline.map((event) => (
                <Text key={event.kind} style={s.text}>
                  {
                    (
                      {
                        assigned: "Atama zamanı",
                        started: "Başlama zamanı",
                        completed: "İş kaydının tamamlanma zamanı",
                        cancelled: "İptal zamanı",
                      } as const
                    )[event.kind]
                  }{" "}
                  ·{" "}
                  {new Date(event.at).toLocaleString("tr-TR", {
                    timeZone: "Europe/Istanbul",
                  })}
                </Text>
              ))}
              <Text style={s.text}>
                Yalnız mevcut iş kaydının zaman alanları gösterilir; bu çizelge
                tüm denetim geçmişi, ödeme veya hak ediş kanıtı değildir.
              </Text>
            </View>
          ) : null}
          {job.completionReport ? (
            <Text style={s.text}>
              Tamamlanma bildiriminiz kayıtlı. Bildirim zamanı:{" "}
              {new Date(job.completionReport.reportedAt).toLocaleString(
                "tr-TR",
                { timeZone: "Europe/Istanbul" },
              )}
              . Bu bildirim tahsilat veya hak ediş kesinleşmesi değildir.
            </Text>
          ) : null}
          {job.canSchedule ? (
            <>
              <TextInput
                accessibilityLabel="Randevu tarihi"
                placeholder="GG.AA.YYYY"
                value={date}
                onChangeText={setDate}
                style={l.input}
                editable={!busy}
              />
              <TextInput
                accessibilityLabel="Randevu saati"
                placeholder="SS:DD"
                value={time}
                onChangeText={setTime}
                style={l.input}
                editable={!busy}
              />
              <CommandButton
                title="Randevu Oluştur"
                disabled={busy}
                onPress={() => void command("appointment")}
              />
            </>
          ) : null}
          {job.status === "assigned" && !job.completionReport ? (
            <CommandButton
              title="İşe Başla"
              disabled={busy}
              onPress={() =>
                Alert.alert(
                  "İşe başla",
                  "Randevu ve hizmet koşulları sunucuda kontrol edilecek.",
                  [
                    { text: "Vazgeç", style: "cancel" },
                    { text: "İşe Başla", onPress: () => void command("start") },
                  ],
                )
              }
            />
          ) : null}
          {["assigned", "in_progress"].includes(job.status) &&
          !job.completionReport ? (
            <>
            <Text>Daha düşük bedel için iki alanı da doldurun. Normal tamamlamada boş bırakın.</Text>
            <TextInput placeholder="Nihai tutar (TL)" keyboardType="decimal-pad" value={price.amount} onChangeText={amount=>setLower({...price,amount})}/>
            <TextInput placeholder="Düşük bedel gerekçesi" maxLength={1000} value={price.reason} onChangeText={reason=>setLower({...price,reason})}/>
            <CommandButton
              title="Hizmeti Tamamladım"
              disabled={busy}
              onPress={() =>
                Alert.alert(
                  "Tamamlanma bildirimi gönder",
                  "Bu işlem hizmetin finansal olarak kapandığı anlamına gelmez. Müşteri ve sunucu doğrulaması ayrı yürür.",
                  [
                    { text: "Vazgeç", style: "cancel" },
                    {
                      text: "Bildirimi Gönder",
                      onPress: () => void command("complete"),
                    },
                  ],
                )
              }
            />
            </>
          ) : null}
        </>
      )}
      {actionMessage ? (
        <Text accessibilityRole="alert" style={s.text}>
          {actionMessage}
        </Text>
      ) : null}
      <CommandButton
        title="Güncel durumu yenile"
        disabled={busy}
        onPress={() => setRevision((old) => old + 1)}
      />
    </Card>
  );
}
export function PasswordRecoveryScreen() {
  const session = useSession(),
    path = usePathname(),
    reset = path.endsWith("/new-password");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const pending = useRef(false);
  async function submit() {
    if (pending.current) return;
    setNotice("");
    if (reset && password !== confirmation) {
      setNotice("Şifreler aynı olmalı.");
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      if (reset) {
        await session.resetPassword(password);
        setNotice("Şifre değişikliği sunucuda doğrulandı.");
      } else {
        await session.requestPasswordRecovery(email);
        setNotice(
          "Hesabınız uygunsa şifre yenileme bağlantısı gönderilecektir.",
        );
      }
    } catch {
      setNotice(
        reset
          ? "İşlem doğrulanamadı. Yeni bağlantı isteyin veya tekrar giriş deneyin."
          : "Yenileme isteği tamamlanamadı. Güvenli dönüş adresi yapılandırması ve bağlantı kontrol edilmeli.",
      );
    } finally {
      setPassword("");
      setConfirmation("");
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ padding: 24, paddingTop: 70, gap: 24 }}
      keyboardShouldPersistTaps="handled"
    >
      <Brand stacked light />
      <Text style={s.title}>
        {reset ? "Yeni Şifre Belirle" : "Şifremi Unuttum"}
      </Text>
      <Card>
        {reset ? (
          <>
            <TextInput
              accessibilityLabel="Yeni şifre"
              secureTextEntry
              autoComplete="new-password"
              value={password}
              onChangeText={setPassword}
              style={l.input}
            />
            <TextInput
              accessibilityLabel="Yeni şifre tekrar"
              secureTextEntry
              autoComplete="new-password"
              value={confirmation}
              onChangeText={setConfirmation}
              style={l.input}
            />
            <Text style={s.text}>
              En az 10 karakter, büyük ve küçük harf ve rakam kullanın.
            </Text>
            {!session.recoveryAllowed && !session.passwordChanged ? (
              <Text style={s.text}>
                Doğrulanmış yenileme bağlantısı gerekiyor.
              </Text>
            ) : null}
          </>
        ) : (
          <TextInput
            accessibilityLabel="E-posta"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            style={l.input}
          />
        )}
        {notice ? (
          <Text accessibilityRole="alert" style={s.text}>
            {notice}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            disabled: busy || (reset && !session.recoveryAllowed),
          }}
          disabled={busy || (reset && !session.recoveryAllowed)}
          style={s.action}
          onPress={() => void submit()}
        >
          <Text style={s.actionText}>
            {busy
              ? "Kontrol ediliyor…"
              : reset
                ? "Şifreyi güncelle"
                : "Yenileme bağlantısı iste"}
          </Text>
        </Pressable>
        {session.passwordChanged ? (
          <Text style={s.text}>
            {session.sessionsRevoked
              ? "Önceki oturumların iptali doğrulandı."
              : "Uzak oturumların iptali doğrulanamadı."}
          </Text>
        ) : null}
      </Card>
      <Action
        title="Girişe dön"
        secondary
        onPress={() => router.replace("/login")}
      />
    </ScrollView>
  );
}

function OwnAppointments() {
  const session = useSession(),
    owner = session.account?.id,
    [revision, setRevision] = useState(0),
    scope = owner + ":" + revision;
  const [stored, setStored] = useState<{
      scope: string;
      value: OwnCalendar;
    } | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    setStored(null);
    setError("");
    if (!owner) return () => abort.abort();
    session
      .read("appointments", abort.signal)
      .then((raw) => {
        const value = parseOwnCalendar(raw);
        if (!abort.signal.aborted) setStored({ scope, value });
      })
      .catch(() => {
        if (!abort.signal.aborted) setError("Randevularınız doğrulanamadı.");
      });
    return () => abort.abort();
  }, [scope, session.read]);
  const value = stored?.scope === scope ? stored.value : null;
  return (
    <Card>
      <SectionTitle icon="calendar" title="Randevularım" />
      {value ? (
        <AppointmentCalendar
          rows={value.appointments}
          truncated={value.truncated}
          onOpen={(id) =>
            navigate("is-detayi", false, { id, resource: "jobs" })
          }
        />
      ) : null}
      <Text style={s.text}>
        Son 50 aktif işinizdeki planlanmış veya onaylanmış randevular. Geçmiş iş
        takvimi değildir.
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      ) : !value ? (
        <ActivityIndicator accessibilityLabel="Randevular yükleniyor" />
      ) : value.appointments.length ? (
        value.appointments.map((row) => (
          <View key={row.id}>
            <Text style={s.title}>
              {new Date(row.startsAt).toLocaleString("tr-TR", {
                timeZone: "Europe/Istanbul",
              })}
            </Text>
            <Text style={s.text}>
              {row.status === "confirmed" ? "Onaylandı" : "Planlandı"}
            </Text>
            <Action
              title="İş detayına git"
              secondary
              onPress={() =>
                navigate("is-detayi", false, {
                  id: row.jobId,
                  resource: "jobs",
                })
              }
            />
          </View>
        ))
      ) : (
        <Text style={s.text}>
          Okunan aktif işlerinizde randevu kaydı bulunmuyor.
        </Text>
      )}
      {value?.truncated ? (
        <Text style={s.text}>
          Sonuç sınırına ulaşıldı; bu liste tüm randevularınızı içermeyebilir.
        </Text>
      ) : null}
      <Action
        title="Tüm Randevu Kayıtlarım"
        secondary
        onPress={() => router.push("/appointments/history")}
      />
      <Action
        title="Randevuları yenile"
        secondary
        onPress={() => setRevision((old) => old + 1)}
      />
    </Card>
  );
}

function OwnComplaints() {
  const session = useSession(),
    owner = session.account?.id,
    [paging, setPaging] = useState<{
      owner: string | undefined;
      pages: (string | null)[];
    }>({ owner, pages: [null] }),
    pages = paging.owner === owner ? paging.pages : [null],
    cursor = pages.at(-1) ?? null,
    [revision, setRevision] = useState(0),
    scope = owner + ":" + cursor + ":" + revision;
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
    session
      .casePage("complaint", cursor, abort.signal)
      .then((raw) => {
        const value = parseOwnCasePage(raw, owner, "complaint");
        if (value.nextCursor && pages.includes(value.nextCursor))
          throw Error("repeated_cursor");
        if (!abort.signal.aborted)
          setStored({ scope, value, nextCursor: value.nextCursor });
      })
      .catch(() => {
        if (!abort.signal.aborted) setError("Başvurularınız doğrulanamadı.");
      });
    return () => abort.abort();
  }, [scope, session.casePage, cursor]);
  const value = stored?.scope === scope ? stored.value : null;
  return (
    <Card>
      <SectionTitle icon="message" title="Şikâyetlerim" />
      <Text style={s.text}>
        Başvuru sahibi olduğunuz şikâyetler 25 kayıtlık sayfalarda gösterilir.
        Hakkınızdaki müşteri şikâyetleri bu listeye dahil değildir.
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      ) : !value ? (
        <ActivityIndicator accessibilityLabel="Şikâyetler yükleniyor" />
      ) : value.complaints.length ? (
        value.complaints.map((row) => (
          <View key={row.id}>
            <Text style={s.title}>{mobileStatusLabel(row.status)}</Text>
            <Text style={s.text}>{row.description}</Text>
            <Text style={s.text}>
              {new Date(row.createdAt).toLocaleString("tr-TR", {
                timeZone: "Europe/Istanbul",
              })}
            </Text>
          </View>
        ))
      ) : (
        <Text style={s.text}>Okunan başvurularınızda kayıt bulunmuyor.</Text>
      )}
      {pages.length > 1 ? (
        <Action
          title="Önceki Sayfa"
          secondary
          onPress={() => setPaging({ owner, pages: pages.slice(0, -1) })}
        />
      ) : null}
      {stored?.scope === scope && stored.nextCursor ? (
        <Action
          title="Sonraki 25 Başvuru"
          secondary
          onPress={() => {
            const next = stored.nextCursor;
            if (next && !pages.includes(next))
              setPaging({ owner, pages: [...pages, next] });
          }}
        />
      ) : null}
      <Action
        title="Başvuru Bilgi Talepleri ve Yanıtlarım"
        secondary
        onPress={() => router.push("/cases/inbox")}
      />
      <Action
        title="Başvuruları yenile"
        secondary
        onPress={() => setRevision((old) => old + 1)}
      />
      <Text style={s.text}>
        Yeni başvuru için ilgili işinizin detayını açın.
      </Text>
    </Card>
  );
}

function OwnNotifications() {
  const state = useOwnedResource("notifications", parseNotifications);
  return (
    <Card>
      <SectionTitle icon="bell" title="Bildirimler" />
      {state.error ? (
        <Text accessibilityRole="alert" style={s.text}>
          {state.error}
        </Text>
      ) : !state.value ? (
        <ActivityIndicator accessibilityLabel="Bildirimler yükleniyor" />
      ) : state.value.items.length ? (
        state.value.items.map((row) => (
          <View key={row.id}>
            <Text style={s.title}>
              {row.kind === "question"
                ? "Bilgi talebi"
                : row.kind === "case_result"
                  ? "Başvuru sonucu"
                  : "İşlem kararı"}
            </Text>
            <Text style={s.text}>{presentUserMessage(row.message)}</Text>
            <Text style={s.text}>
              {new Date(row.createdAt).toLocaleString("tr-TR", {
                timeZone: "Europe/Istanbul",
              })}
            </Text>
            {state.value?.readStateAvailable && row.read !== null ? (
              <NotificationReadControl
                key={state.value.ownerId + ":" + row.id + ":" + row.read}
                owner={state.value.ownerId}
                id={row.id}
                read={row.read}
                onRefresh={state.reload}
              />
            ) : null}
          </View>
        ))
      ) : (
        <Text style={s.text}>
          Okunan başvuru bildirimlerinizde kayıt bulunmuyor.
        </Text>
      )}
      {state.value?.truncated ? (
        <Text style={s.text}>Liste50 kayıtla sınırlıdır.</Text>
      ) : null}
      <Action
        title="Bildirim Geçmişini Aç"
        secondary
        onPress={() => router.push("/notifications/history")}
      />
      <Action title="Bildirimleri Yenile" secondary onPress={state.reload} />
    </Card>
  );
}

const l = StyleSheet.create({
  preview: {
    backgroundColor: "#FBF2E9",
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  previewText: {
    color: c.copperText,
    fontSize: 9,
    lineHeight: 13,
    textAlign: "center",
    fontWeight: "600",
  },
  hero: { overflow: "hidden", backgroundColor: c.navy },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  topActions: { flexDirection: "row", gap: 8, alignItems: "center" },
  bell: {
    width: 40,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  greeting: { zIndex: 2, gap: 11 },
  hello: {
    fontWeight: "700",
    color: "white",
    letterSpacing: -0.6,
    lineHeight: 29,
  },
  slogan: { color: "#F5F7FA", lineHeight: 25 },
  technician: { position: "absolute", bottom: 0 },
  homeBody: { paddingHorizontal: 16, gap: 12 },
  availability: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 81,
    backgroundColor: "white",
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 13,
    boxShadow: "0px 6px 20px rgba(8,43,76,.10)",
  },
  availabilityTitle: { fontWeight: "700", color: c.ink, fontSize: 15 },
  availabilityBody: { color: "#54627A", fontSize: 11, lineHeight: 16 },
  switchPill: {
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 12,
    paddingRight: 3,
    minHeight: 40,
  },
  switchText: { color: "white", fontSize: 11, fontWeight: "700" },
  metrics: { flexDirection: "row", gap: 8 },
  metricIcon: {
    width: 34,
    height: 32,
    borderRadius: 11,
    backgroundColor: c.bluePale,
    alignItems: "center",
    justifyContent: "center",
  },
  metric: {
    flex: 1,
    minWidth: 0,
    backgroundColor: "white",
    minHeight: 100,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 3,
    borderWidth: 1,
    borderColor: "#E5EAF0",
    boxShadow: visual.shadow,
  },
  metricValue: { color: c.ink, fontSize: 22, fontWeight: "700" },
  metricLabel: { color: c.muted, fontSize: 10, lineHeight: 14 },
  segment: {
    flexDirection: "row",
    padding: 3,
    backgroundColor: "#E9EDF3",
    borderRadius: 24,
  },
  segmentItem: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    paddingHorizontal: 8,
  },
  segmentActive: {
    backgroundColor: c.copperText,
    boxShadow: "0px 3px 8px rgba(148,69,30,.12)",
  },
  segmentLabel: { color: "#35445D", fontSize: 13, fontWeight: "600" },
  exampleLabel: {
    fontSize: 9,
    lineHeight: 13,
    color: "#8A542A",
    backgroundColor: "#FFF7ED",
    padding: 8,
    textAlign: "center",
    fontWeight: "600",
  },
  jobsCard: {
    borderRadius: visual.radius.card,
    overflow: "hidden",
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: c.line,
  },
  jobRow: {
    flexDirection: "row",
    gap: 12,
    padding: 15,
    alignItems: "center",
    borderBottomWidth: 1,
    borderColor: c.line,
    minHeight: 90,
  },
  jobIcon: {
    width: 44,
    height: 48,
    borderRadius: 14,
    backgroundColor: c.bluePale,
    alignItems: "center",
    justifyContent: "center",
  },
  jobTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "700",
    letterSpacing: -0.2,
    color: c.ink,
  },
  jobMeta: { fontSize: 11, color: c.muted, lineHeight: 17 },
  stateNote: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    paddingTop: 5,
  },
  stateNoteText: { fontSize: 10, lineHeight: 15, color: c.muted },
  fieldLabel: { flexDirection: "row", gap: 8, alignItems: "center" },
  empty: {
    alignItems: "center",
    gap: 14,
    paddingVertical: 24,
    paddingHorizontal: 2,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: c.bluePale,
    borderWidth: 1,
    borderColor: "#E0E9F1",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    fontSize: 18,
    lineHeight: 25,
    letterSpacing: -0.3,
    fontWeight: "700",
    color: c.ink,
    textAlign: "center",
  },
  trust: {
    flexDirection: "row",
    gap: 7,
    justifyContent: "center",
    paddingVertical: 8,
    alignItems: "center",
  },
  trustText: { fontSize: 11, color: c.muted },
  compactHero: {
    backgroundColor: c.mid,
    borderBottomLeftRadius: visual.radius.hero,
    borderBottomRightRadius: visual.radius.hero,
    paddingHorizontal: 19,
    paddingBottom: 22,
    overflow: "hidden",
  },
  compactTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  back: {
    width: 38,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF0D",
  },
  compactCopy: { flexDirection: "row", alignItems: "center", marginTop: 22 },
  pageTitle: {
    color: "white",
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  pageSubtitle: { color: "#E5EBF3", fontSize: 12, lineHeight: 18 },
  pageArt: { width: 76, height: 76, marginLeft: 10 },
  pageBody: { padding: visual.space.section, gap: 16, paddingBottom: 32 },
  menuCard: {
    borderRadius: visual.radius.card,
    backgroundColor: "white",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#E5EAF0",
    boxShadow: visual.shadow,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 72,
    padding: 15,
    gap: 12,
    borderBottomWidth: 1,
    borderColor: "#F0F2F6",
  },
  menuIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: c.bluePale,
    alignItems: "center",
    justifyContent: "center",
  },
  menuLabel: {
    flex: 1,
    fontSize: 15,
    lineHeight: 21,
    color: c.ink,
    fontWeight: "600",
  },
  profileCard: { flexDirection: "row", gap: 14, alignItems: "center" },
  footnote: {
    textAlign: "center",
    fontSize: 11,
    lineHeight: 17,
    color: c.muted,
  },
  socialAction: {
    minHeight: 54,
    borderRadius: visual.radius.control,
    borderWidth: 1,
    borderColor: "#D9E0E7",
    backgroundColor: "white",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 54,
  },
  socialActionApple: { backgroundColor: "#000", borderColor: "#000" },
  socialActionDisabled: { opacity: 0.45 },
  socialActionText: {
    color: c.ink,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: "700",
    textAlign: "center",
  },
  socialActionTextApple: { color: "white" },
  socialGoogleIcon: {
    position: "absolute",
    left: 20,
    width: 20,
    height: 20,
  },
  socialAppleIcon: {
    position: "absolute",
    left: 13,
    width: 34,
    height: 34,
  },
  balance: {
    backgroundColor: c.mid,
    padding: 24,
    borderRadius: visual.radius.card,
    gap: 16,
    boxShadow: visual.shadow,
  },
  balanceLabel: {
    color: "#D6E4F1",
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 1,
  },
  balanceValue: { color: "#FDB05F", fontSize: 46, fontWeight: "700" },
  balanceNote: { color: "#D6E4F1", fontSize: 12 },
  welcomeHero: {
    paddingTop: 55,
    paddingHorizontal: 25,
    backgroundColor: c.navy,
    overflow: "hidden",
  },
  field: { color: c.ink, fontWeight: "600", fontSize: 14 },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: "white",
    borderRadius: 14,
    padding: 14,
    fontSize: 16,
    color: c.ink,
  },
});
