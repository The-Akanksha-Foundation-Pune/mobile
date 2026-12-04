import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, EmptyState, ListLoader, SearchField, TextButton, popupAlert } from "../components/capture";
import { fetchCities, fetchCostCenters, fetchEvents } from "../services/api";
import type { City, CostCenter, EventItem } from "../types/app";
import { useCaptureTheme, type CaptureColors } from "../theme/useCaptureTheme";
import { eventStatusPresentation, formatEventDate } from "../utils/eventPresenters";
import { EditEventScreen } from "./EditEventScreen";

type Props = {
  token: string;
  /** Called after a save so the rest of the app can reload its events. */
  onChanged?: () => void;
  /** Bump to reload the list. */
  refreshKey?: number;
  /** Filled with a function the parent's back button calls first: closes an open form and returns true. */
  backRef?: MutableRefObject<(() => boolean) | null>;
};

/** Separate area for editing events: pick an event from the list, then fill in its details. */
export function EditEventsScreen({ token, onChanged, refreshKey = 0, backRef }: Props) {
  const { c, type, shadow, layout } = useCaptureTheme();
  const styles = useMemo(() => getStyles(c), [c]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<EventItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, cityList, centerList] = await Promise.all([fetchEvents({ token, kind: "event" }), fetchCities(token), fetchCostCenters(token)]);
      setEvents(list);
      setCities(cityList);
      setCostCenters(centerList);
    } catch (error) {
      popupAlert("Could not load events", (error as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!backRef) return;
    backRef.current = () => {
      if (!editing) return false;
      setEditing(null);
      return true;
    };
    return () => {
      backRef.current = null;
    };
  }, [backRef, editing]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? events.filter((e) => `${e.title} ${e.cityName} ${e.location}`.toLowerCase().includes(q)) : events;
    return [...list].sort((a, b) => b.eventDate.localeCompare(a.eventDate));
  }, [events, query]);

  if (editing) {
    return (
      <View style={styles.safe}>
        <View style={styles.backRow}>
          <TextButton label="‹ Back to events" onPress={() => setEditing(null)} />
        </View>
        <EditEventScreen
          token={token}
          event={editing}
          cities={cities}
          costCenters={costCenters}
          onSaved={() => {
            setEditing(null);
            void load();
            onChanged?.();
          }}
        />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <SearchField value={query} onChangeText={setQuery} placeholder="Search events..." size="md" elevated />
        {loading && events.length === 0 ? (
          <ListLoader message="Loading events..." />
        ) : visible.length === 0 ? (
          <EmptyState icon="calendar-search" title="No events found" message="Try a different search." />
        ) : (
          visible.map((event) => {
            const status = eventStatusPresentation(event.eventStatus);
            return (
              <Pressable
                key={event.id}
                onPress={() => setEditing(event)}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${event.title || "event"}`}
                style={({ pressed }) => [
                  styles.row,
                  shadow.level1,
                  { backgroundColor: pressed ? c.surfaceContainerLow : c.surfaceCard, borderColor: c.cardBorder, borderRadius: layout.radius.md },
                ]}
              >
                <View style={styles.grow}>
                  <Text style={[type.labelLg, { color: c.onSurface }]} numberOfLines={1}>
                    {event.title || "Untitled event"}
                  </Text>
                  <Text style={[type.bodySm, { color: c.onSurfaceVariant }]} numberOfLines={1}>
                    {formatEventDate(event.eventDate)}
                    {event.cityName ? ` • ${event.cityName}` : ""}
                  </Text>
                </View>
                <Badge label={status.label} tone={status.tone} pill />
                <MaterialCommunityIcons name="pencil-outline" size={18} color={c.primary} />
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function getStyles(c: CaptureColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.surface },
    content: { padding: 16, gap: 10, paddingBottom: 32 },
    backRow: { paddingHorizontal: 12, paddingTop: 8, alignItems: "flex-start" },
    row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderWidth: 1 },
    grow: { flex: 1, gap: 1 },
  });
}
