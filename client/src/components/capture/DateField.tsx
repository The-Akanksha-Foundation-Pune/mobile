import { useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useCaptureTheme } from "../../theme/useCaptureTheme";
import { BottomSheet } from "./BottomSheet";
import { MonthCalendar, toDateKey } from "./MonthCalendar";
import { TextButton } from "./TextButton";

type Props = {
  label: string;
  /** "YYYY-MM-DD", or "" when nothing is picked. */
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  /** "YYYY-MM-DD": earlier days can't be picked (e.g. an end date before the start). */
  minDate?: string;
  maxDate?: string;
  /** Shows a "Clear" action in the sheet, for optional dates. */
  clearable?: boolean;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** "24 Nov 2026": short month so two date fields fit side by side. */
function formatShortDate(key: string) {
  const date = new Date(`${key}T00:00:00`);
  return Number.isNaN(date.getTime()) ? key : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** Looks like CaptureInput; tapping it opens a month calendar in a bottom sheet. */
export function DateField({ label, value, onChange, placeholder = "Pick a date", minDate, maxDate, clearable = false }: Props) {
  const { c, type, layout } = useCaptureTheme();
  const [open, setOpen] = useState(false);
  const hasValue = DATE_PATTERN.test(value);
  const startMonth = (hasValue ? value : minDate && DATE_PATTERN.test(minDate) ? minDate : toDateKey(new Date())).slice(0, 7);
  const [month, setMonth] = useState(startMonth);

  function openSheet() {
    Keyboard.dismiss();
    setMonth(startMonth);
    setOpen(true);
  }

  return (
    <View style={styles.wrap}>
      <Text style={[type.labelMd, { color: c.onSurfaceVariant }]}>{label}</Text>
      <Pressable
        onPress={openSheet}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${hasValue ? formatShortDate(value) : "not set"}`}
        accessibilityHint="Opens a calendar"
        style={({ pressed }) => [
          styles.box,
          {
            minHeight: layout.control.inputHeight,
            borderRadius: layout.radius.default,
            backgroundColor: pressed ? c.surfaceContainerLow : c.surfaceCard,
          },
        ]}
      >
        <Text style={[type.bodyMd, styles.text, { color: hasValue ? c.onSurface : c.onSurfaceVariant }]} numberOfLines={1}>
          {hasValue ? formatShortDate(value) : placeholder}
        </Text>
        <MaterialCommunityIcons name="calendar-month-outline" size={20} color={c.onSurfaceVariant} />
      </Pressable>

      <BottomSheet visible={open} onClose={() => setOpen(false)} title={label}>
        <View style={styles.sheet}>
          <MonthCalendar
            month={month}
            selectedDate={hasValue ? value : ""}
            markers={{}}
            onMonthChange={setMonth}
            minDate={minDate}
            maxDate={maxDate}
            onSelectDate={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />
          {clearable && hasValue ? (
            <TextButton
              label="Clear date"
              icon="close"
              onPress={() => {
                onChange("");
                setOpen(false);
              }}
            />
          ) : null}
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  box: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#D0D5DD", paddingHorizontal: 14 },
  text: { flex: 1 },
  sheet: { gap: 8, paddingBottom: 8 },
});
