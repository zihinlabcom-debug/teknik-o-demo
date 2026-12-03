import React, { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { colors as c, s, Action, SectionTitle } from "./design";
import {
  calendarCells,
  calendarRows,
  istanbulDay,
  shiftCalendarMonth,
  type CalendarAppointment,
} from "./appointment-calendar-model";
export function AppointmentCalendar({
  rows,
  truncated,
  onOpen,
}: {
  rows: CalendarAppointment[];
  truncated: boolean;
  onOpen: (id: string) => void;
}) {
  const [selected, setSelected] = useState(() =>
      istanbulDay(new Date().toISOString()),
    ),
    [period, setPeriod] = useState<"day" | "week" | "month">("month"),
    shown = calendarRows(rows, selected, period),
    cells = calendarCells(selected),
    labels = { day: "Gün", week: "Hafta", month: "Ay" };
  const button = (label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        padding: 12,
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: 12,
      }}
    >
      <Text style={s.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 14 }}>
      <SectionTitle icon="calendar" title="Randevu Takvimim" />
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        {button("Önceki Ay", () =>
          setSelected(shiftCalendarMonth(selected, -1)),
        )}
        <Text style={s.title}>
          {new Date(selected + "T12:00:00Z").toLocaleDateString("tr-TR", {
            timeZone: "Europe/Istanbul",
            month: "long",
            year: "numeric",
          })}
        </Text>
        {button("Sonraki Ay", () =>
          setSelected(shiftCalendarMonth(selected, 1)),
        )}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(["day", "week", "month"] as const).map((key) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: period === key }}
            onPress={() => setPeriod(key)}
            style={{
              flex: 1,
              padding: 12,
              borderRadius: 12,
              backgroundColor: period === key ? c.mid : c.pale,
            }}
          >
            <Text
              style={{
                color: period === key ? "white" : c.mid,
                textAlign: "center",
              }}
            >
              {labels[key]}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pa"].map((day) => (
          <Text
            key={day}
            style={{ width: "14.28%", textAlign: "center", padding: 7 }}
          >
            {day}
          </Text>
        ))}
        {cells.map((day, i) => (
          <Pressable
            key={day ?? "blank-" + i}
            disabled={!day}
            accessibilityRole="button"
            accessibilityLabel={day ?? "Boş gün"}
            accessibilityState={{ selected: day === selected, disabled: !day }}
            onPress={() => {
              if (day) {
                setSelected(day);
                setPeriod("day");
              }
            }}
            style={{
              width: "14.28%",
              minHeight: 44,
              padding: 9,
              borderRadius: 10,
              backgroundColor: day === selected ? c.copperText : "transparent",
            }}
          >
            <Text
              style={{
                textAlign: "center",
                color: day === selected ? "white" : c.mid,
              }}
            >
              {day ? Number(day.slice(-2)) : ""}
              {day && rows.some((row) => istanbulDay(row.startsAt) === day)
                ? " •"
                : ""}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.text}>
        Türkiye saati · Yalnız bu ekrana yüklenen kendi randevu kayıtlarınız
        gösterilir.{" "}
        {truncated
          ? "Kayıt sınırı nedeniyle görünüm eksik olabilir."
          : "Bu görünüm tam geçmiş sorgusu değildir."}
      </Text>
      {shown.length ? (
        shown.map((row) => (
          <View
            key={row.id}
            style={{
              padding: 12,
              gap: 8,
              borderWidth: 1,
              borderColor: c.line,
              borderRadius: 12,
            }}
          >
            <Text style={s.text}>
              {new Date(row.startsAt).toLocaleString("tr-TR", {
                timeZone: "Europe/Istanbul",
              })}{" "}
              ·{" "}
              {row.status === "confirmed"
                ? "Onaylandı"
                : row.status === "scheduled"
                  ? "Planlandı"
                  : "Durum doğrulanamadı"}
            </Text>
            <Action
              title="İş Detayını Aç"
              secondary
              onPress={() => onOpen(row.jobId)}
            />
          </View>
        ))
      ) : (
        <Text style={s.text}>
          Seçilen dönemde okunan kayıtlarda randevu yok. Bu sonuç diğer
          sayfalarda kayıt olmadığını kanıtlamaz.
        </Text>
      )}
      <Text style={s.text}>
        Randevu onaylama veya tarih değiştirme bu görünümden yapılmaz; mevcut
        oluşturma ve iptal kuralları korunur.
      </Text>
    </View>
  );
}
