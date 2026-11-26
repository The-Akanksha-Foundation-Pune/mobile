import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { AI_POLISH_ENABLED } from "../config/constants";
import {
  deleteCalendarEntry,
  fetchAdminCalendar,
  fetchAdminEvents,
  fetchAllCostCentersAdmin,
  fetchSettings,
  moderateEvent,
  updateLimits,
  notifyEventDonors,
  upsertCalendarEntry,
} from "../services/api";
import type { CalendarEntry, CostCenter, EventItem, User } from "../types/app";
import { AccessScreen } from "./AccessScreen";
import { EditEventsScreen } from "./EditEventsScreen";
import { CaptureHeader } from "../components";
import {
  Badge,
  CaptureButton,
  CaptureInput,
  DateField,
  ChipGroup,
  EmptyState,
  IconButton,
  PillTabs,
  TagChip,
  TextButton, popupAlert } from "../components/capture";
import { useCaptureTheme, type CaptureColors } from "../theme/useCaptureTheme";
import { contentKindOf, eventStatusPresentation, formatEventDate, reviewStatusOf, reviewStatusPresentation } from "../utils/eventPresenters";
import { groupCostCentersByCity } from "../utils/costCenterGrouping";
import { formatDuration } from "../utils/formatDuration";

type AdminScreenProps = {
  token: string;
  onClose: () => void;
  currentUser: User;
  /** Reloads the app's events after an edit. */
  onEventsChanged?: () => void;
};

type AdminTab = "events" | "calendar" | "limits" | "people" | "editEvents";

const TABS: { id: AdminTab; label: string }[] = [
  { id: "events", label: "Content" },
  { id: "calendar", label: "Calendar" },
  { id: "limits", label: "Limits" },
  { id: "people", label: "People" },
  { id: "editEvents", label: "Edit events" },
];


/** Settings console for Super Admins: content status, calendar entries and limits. */
export function AdminScreen({ token, onClose, currentUser, onEventsChanged }: AdminScreenProps) {
  const { c, type } = useCaptureTheme();
  const styles = useMemo(() => getStyles(c), [c]);
  const [tab, setTab] = useState<AdminTab>("events");
  const [events, setEvents] = useState<EventItem[]>([]);
  const [calendar, setCalendar] = useState<CalendarEntry[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [busy, setBusy] = useState(false);
  const [calendarTitle, setCalendarTitle] = useState("");
  const [calendarDate, setCalendarDate] = useState(new Date().toISOString().slice(0, 10));
  const [calendarLocation, setCalendarLocation] = useState("");
  const [calendarCostCenterId, setCalendarCostCenterId] = useState("");
  const [limitPosts, setLimitPosts] = useState("5");
  const [limitStories, setLimitStories] = useState("4");
  const [limitPolish, setLimitPolish] = useState("2");
  const [limitVideos, setLimitVideos] = useState("2");
  const [limitVideoSeconds, setLimitVideoSeconds] = useState("60");
  // Only active cost centers can be picked for new calendar entries.
  const costCenterSections = useMemo(() => groupCostCentersByCity(costCenters.filter((item) => item.isActive)), [costCenters]);

  async function refresh() {
    const [adminEvents, adminCalendar, adminCostCenters, settings] = await Promise.all([
      fetchAdminEvents(token),
      fetchAdminCalendar(token),
      fetchAllCostCentersAdmin(token),
      fetchSettings(token),
    ]);
    setLimitPosts(String(settings.limits.posts));
    setLimitStories(String(settings.limits.stories));
    setLimitPolish(String(settings.limits.polish));
    setLimitVideos(String(settings.limits.videos));
    setLimitVideoSeconds(String(settings.limits.videoSeconds));
    setEvents(adminEvents);
    setCalendar(adminCalendar);
    setCostCenters(adminCostCenters);
    if (!calendarCostCenterId && adminCostCenters[0]) {
      setCalendarCostCenterId(adminCostCenters[0].id);
    }
  }

  useEffect(() => {
    void refresh().catch((error) => popupAlert("Admin load failed", (error as Error).message));
  }, [token]);

  async function run(label: string, action: () => Promise<void>) {
    try {
      setBusy(true);
      await action();
      await refresh();
    } catch (error) {
      popupAlert(label, (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function updateEvent(eventId: string, patch: { approvedForGallery?: boolean }) {
    return run("Update failed", async () => {
      await moderateEvent({ token, eventId, ...patch });
    });
  }

  function handleNotifyDonors(event: EventItem) {
    popupAlert("Notify donors?", `Send an update about "${event.title || "Untitled"}" to the donors of its cost center.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Send",
        onPress: () =>
          void run("Notify failed", async () => {
            const result = await notifyEventDonors(token, event.id);
            popupAlert("Donors notified", `Queued updates for ${result.notifiedCount} donor(s).`);
          }),
      },
    ]);
  }

  function handleCreateCalendarEntry() {
    if (!calendarTitle.trim() || !calendarCostCenterId) {
      popupAlert("Missing fields", "Title and cost center are required.");
      return;
    }
    const center = costCenters.find((item) => item.id === calendarCostCenterId);
    void run("Calendar save failed", async () => {
      await upsertCalendarEntry({
        token,
        payload: {
          title: calendarTitle.trim(),
          eventDate: calendarDate,
          location: calendarLocation.trim() || undefined,
          costCenterId: calendarCostCenterId,
          cityId: center?.cityId || null,
          isPublished: true,
        },
      });
      setCalendarTitle("");
      setCalendarLocation("");
    });
  }

  function handleSaveLimits() {
    const posts = Number(limitPosts);
    const stories = Number(limitStories);
    const polish = Number(limitPolish);
    const videos = Number(limitVideos);
    const videoSeconds = Number(limitVideoSeconds);
    const valid = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100;
    if (!valid(posts) || !valid(stories) || !valid(polish) || !valid(videos)) {
      popupAlert("Check the numbers", "Limits must be whole numbers between 0 and 100.");
      return;
    }
    if (!Number.isInteger(videoSeconds) || videoSeconds < 5 || videoSeconds > 600) {
      popupAlert("Check the video length", "The longest video must be a whole number of seconds between 5 and 600 (10 minutes).");
      return;
    }
    void run("Save limits failed", async () => {
      const result = await updateLimits(token, { posts, stories, polish, videos, videoSeconds });
      setLimitPosts(String(result.limits.posts));
      setLimitStories(String(result.limits.stories));
      setLimitPolish(String(result.limits.polish));
      setLimitVideos(String(result.limits.videos));
      setLimitVideoSeconds(String(result.limits.videoSeconds));
      const l = result.limits;
      popupAlert(
        "Saved",
        `Each person can now add ${l.posts} ${l.posts === 1 ? "post" : "posts"} (${l.videos === 0 ? "no videos" : `up to ${l.videos} as ${l.videos === 1 ? "video" : "videos"}`}) and ${l.stories} ${
          l.stories === 1 ? "story" : "stories"
        } per month. Videos can be up to ${formatDuration(l.videoSeconds)} long${
          AI_POLISH_ENABLED ? `, and each description can be polished ${l.polish} ${l.polish === 1 ? "time" : "times"} with AI` : ""
        }.`
      );
    });
  }

  function handleDeleteEntry(entry: CalendarEntry) {
    popupAlert("Delete entry?", `"${entry.title}" will be removed from the calendar.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void run("Delete failed", () => deleteCalendarEntry(token, entry.id)) },
    ]);
  }

  // People and Edit events are full pages with their own lists, so they replace the scrolling body.
  if (tab === "people" || tab === "editEvents") {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <CaptureHeader title="Admin console" subtitle={tab === "people" ? "Add people and manage access" : "Edit event details"} onBack={onClose} right={null} />
        <View style={styles.content}>
          <PillTabs tabs={TABS} activeId={tab} onSelect={(id) => setTab(id as AdminTab)} variant="inverse" size="md" />
        </View>
        <View style={{ flex: 1 }}>
          {tab === "people" ? <AccessScreen token={token} currentUser={currentUser} /> : <EditEventsScreen token={token} onChanged={onEventsChanged} />}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <CaptureHeader
        title="Admin console"
        subtitle="Content, calendar and limits"
        onBack={onClose}
        right={<IconButton icon="refresh" size={44} onPress={() => void refresh()} accessibilityLabel="Refresh" />}
      />

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
        <PillTabs tabs={TABS} activeId={tab} onSelect={(id) => setTab(id as AdminTab)} variant="inverse" size="md" />

        {tab === "events" ? (
          events.length === 0 ? (
            <EmptyState icon="file-document-outline" title="No content yet" message="Events, posts and stories will show up here." />
          ) : (
            <View style={styles.list}>
              {events.map((event) => {
                const kind = contentKindOf(event);
                const status = eventStatusPresentation(event.eventStatus);
                const review = reviewStatusPresentation(reviewStatusOf(event));
                return (
                  <View key={event.id} style={styles.card}>
                    <View style={styles.cardHead}>
                      <Text style={[type.labelLg, styles.grow, { color: c.onSurface }]} numberOfLines={2}>
                        {event.title || (kind === "post" && event.parentTitle ? `Post on ${event.parentTitle}` : "Untitled")}
                      </Text>
                      <Badge label={kind.charAt(0).toUpperCase() + kind.slice(1)} tone={kind === "event" ? "tertiary" : kind === "story" ? "secondary" : "neutral"} />
                    </View>
                    <Text style={[type.bodySm, { color: c.onSurfaceVariant }]} numberOfLines={2}>
                      {event.caption}
                    </Text>
                    <View style={styles.tags}>
                      <TagChip icon="calendar-blank-outline" label={formatEventDate(event.eventDate)} />
                      {event.costCenterCode ? <TagChip icon="tag-outline" label={event.costCenterCode} /> : null}
                    </View>
                    <View style={styles.badges}>
                      <Badge label={status.label} tone={status.tone} pill />
                      {kind !== "event" ? <Badge label={review.label} tone={review.tone} pill /> : null}
                    </View>
                    <View style={[styles.actions, { borderTopColor: c.cardBorder }]}>
                      {kind !== "event" ? (
                        <CaptureButton
                        label={event.approvedForGallery ? "Approved" : "Approve"}
                        variant={event.approvedForGallery ? "secondary" : "success"}
                        size="sm"
                        icon={event.approvedForGallery ? "check-circle" : "check"}
                        iconColor={event.approvedForGallery ? c.statusSuccess : undefined}
                        disabled={busy}
                        onPress={() => void updateEvent(event.id, { approvedForGallery: !event.approvedForGallery })}
                        style={styles.grow}
                      />
                      ) : null}
                      {event.costCenterId ? <TextButton label="Notify donors" icon="send-outline" onPress={() => handleNotifyDonors(event)} /> : null}
                    </View>
                  </View>
                );
              })}
            </View>
          )
        ) : null}

        {tab === "calendar" ? (
          <View style={styles.list}>
            <View style={styles.card}>
              <Text style={[type.headlineSm, { color: c.onSurface }]}>Add calendar entry</Text>
              <CaptureInput label="Title" value={calendarTitle} onChangeText={setCalendarTitle} placeholder="e.g. Annual Health Camp" />
              <DateField label="Date" value={calendarDate} onChange={setCalendarDate} />
              <CaptureInput label="Location" value={calendarLocation} onChangeText={setCalendarLocation} placeholder="Venue or centre" />
              <Text style={[type.labelMd, { color: c.onSurfaceVariant }]}>Cost center</Text>
              {costCenterSections.map((section) => (
                <View key={section.cityId} style={styles.group}>
                  <View style={styles.groupHead}>
                    <MaterialCommunityIcons name="map-marker-outline" size={16} color={c.tertiary} />
                    <Text style={[type.labelSm, { color: c.tertiary }]}>{section.cityName.toUpperCase()}</Text>
                  </View>
                  <ChipGroup
                    options={section.data.map((item) => ({ id: item.id, label: item.code }))}
                    valueId={calendarCostCenterId}
                    onChange={setCalendarCostCenterId}
                  />
                </View>
              ))}
              <CaptureButton label="Save calendar entry" icon="calendar-plus" onPress={handleCreateCalendarEntry} loading={busy} />
            </View>

            {calendar.length === 0 ? (
              <EmptyState icon="calendar-blank-outline" title="No calendar entries" message="Entries you add appear in the app's calendar." />
            ) : (
              calendar.map((entry) => (
                <View key={entry.id} style={styles.card}>
                  <Text style={[type.labelLg, { color: c.onSurface }]}>{entry.title}</Text>
                  <View style={styles.tags}>
                    <TagChip icon="calendar-blank-outline" label={formatEventDate(entry.eventDate)} />
                    {entry.costCenterCode || entry.costCenterName ? <TagChip icon="tag-outline" label={entry.costCenterCode || entry.costCenterName} /> : null}
                    {entry.location ? <TagChip icon="map-marker-outline" label={entry.location} /> : null}
                  </View>
                  <View style={[styles.actions, styles.actionsEnd, { borderTopColor: c.cardBorder }]}>
                    <CaptureButton label="Delete" variant="secondary" size="sm" icon="trash-can-outline" iconColor={c.statusDanger} disabled={busy} onPress={() => handleDeleteEntry(entry)} />
                  </View>
                </View>
              ))
            )}
          </View>
        ) : null}

        {tab === "limits" ? (
          <View style={styles.list}>
            <View style={styles.card}>
              <Text style={[type.headlineSm, { color: c.onSurface }]}>Per-person limits</Text>
              <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>
                How many posts one person may add to a single event, and how many stories one person may publish each month (stories are their own section, so they aren't counted per event). Pending and approved items both count. Super Admins are not limited.
              </Text>
              <CaptureInput label="Posts per person, per event" value={limitPosts} onChangeText={setLimitPosts} keyboardType="number-pad" placeholder="5" />
              <CaptureInput label="Stories per person, per month" value={limitStories} onChangeText={setLimitStories} keyboardType="number-pad" placeholder="4" />
            </View>
            <View style={styles.card}>
              <Text style={[type.headlineSm, { color: c.onSurface }]}>Videos</Text>
              <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>
                How many of a person's posts on one event may be videos (they still count toward the posts limit), and the longest video anyone may upload. Set video posts to 0 to allow photos only. Super Admins are not limited.
              </Text>
              <CaptureInput label="Video posts per person, per event" value={limitVideos} onChangeText={setLimitVideos} keyboardType="number-pad" placeholder="2" />
              <CaptureInput
                label={`Longest video, in seconds${Number(limitVideoSeconds) >= 60 ? ` (${formatDuration(Number(limitVideoSeconds))})` : ""}`}
                value={limitVideoSeconds}
                onChangeText={setLimitVideoSeconds}
                keyboardType="number-pad"
                placeholder="60"
              />
            </View>
            {AI_POLISH_ENABLED ? (
              <View style={styles.card}>
                <Text style={[type.headlineSm, { color: c.onSurface }]}>AI polish</Text>
                <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>
                  How many times "Polish with AI" may run on one description while writing a post, story or event. Each run calls Google Gemini. Set 0 to turn it off. Applies to everyone, including Super Admins.
                </Text>
                <CaptureInput label="Polishes per description" value={limitPolish} onChangeText={setLimitPolish} keyboardType="number-pad" placeholder="2" />
              </View>
            ) : null}
            <CaptureButton label="Save limits" icon="content-save-outline" onPress={handleSaveLimits} loading={busy} />
          </View>
        ) : null}

      </ScrollView>
    </SafeAreaView>
  );
}

function getStyles(c: CaptureColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.surface },
    content: { padding: 16, gap: 14, paddingBottom: 32 },
    list: { gap: 12 },
    card: {
      gap: 10,
      padding: 16,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.cardBorder,
      backgroundColor: c.surfaceCard,
    },
    cardHead: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
    grow: { flex: 1 },
    tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    badges: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    actions: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 10, borderTopWidth: 1 },
    actionsEnd: { justifyContent: "flex-end" },
    group: { gap: 8 },
    groupHead: { flexDirection: "row", alignItems: "center", gap: 4 },
  });
}
