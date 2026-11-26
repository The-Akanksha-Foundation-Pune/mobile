import { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { AvatarInitials, Badge, EmptyState, RemoteImage, SearchField } from "../components/capture";
import type { City, EventItem } from "../types/app";
import { useCaptureTheme, type CaptureColors } from "../theme/useCaptureTheme";
import { authorName, contentKindOf, formatEventDate, reviewStatusOf, reviewStatusPresentation } from "../utils/eventPresenters";

type Props = {
  events: EventItem[];
  cities: City[];
  canWrite: boolean;
  onOpenStory: (story: EventItem) => void;
  onWrite: () => void;
};

const WORDS_PER_MINUTE = 200;

/** "4 min read" from the story text (at least 1 minute). */
export function readingTime(story: EventItem): string {
  const words = (story.body || story.caption || "").trim().split(/\s+/).filter(Boolean).length;
  return `${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} min read`;
}

/** Short, friendly date for bylines: "24 Nov 2026". */
function bylineDate(story: EventItem): string {
  const iso = story.createdAt || story.eventDate;
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? formatEventDate(story.eventDate) : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Stories: their own section, magazine style. The newest story is the cover feature;
 * the rest are article cards. A story may link a related event, shown as a small chip.
 */
export function StoriesScreen({ events, cities, canWrite, onOpenStory, onWrite }: Props) {
  const { c, type } = useCaptureTheme();
  const styles = useMemo(() => getStyles(c), [c]);
  const [query, setQuery] = useState("");
  const [cityId, setCityId] = useState("");

  const stories = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events
      .filter((item) => contentKindOf(item) === "story")
      .filter((story) => !cityId || story.cityId === cityId)
      .filter((story) =>
        !q
          ? true
          : [story.title, story.caption, story.body, story.uploadedByName, story.parentTitle, story.cityName].some((value) =>
              (value || "").toLowerCase().includes(q)
            )
      )
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  }, [events, query, cityId]);

  const citiesWithStories = useMemo(() => {
    const ids = new Set(events.filter((item) => contentKindOf(item) === "story").map((story) => story.cityId));
    return cities.filter((city) => ids.has(city.id));
  }, [events, cities]);

  const [featured, ...rest] = stories;

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <FlatList
        data={rest}
        keyExtractor={(story) => story.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <View>
              <Text style={[type.labelSm, styles.kicker, { color: c.secondary }]}>CAPTURE AKANKSHA</Text>
              <Text style={[type.headlineLg, { color: c.onSurface }]}>Stories</Text>
              <Text style={[type.bodyMd, { color: c.onSurfaceVariant }]}>Longer reads about our students, teachers and communities.</Text>
            </View>

            <SearchField value={query} onChangeText={setQuery} placeholders={["Search stories", "Search by author", "Search by event"]} size="md" elevated />

            {citiesWithStories.length > 1 ? (
              <View style={styles.chips}>
                {[{ id: "", name: "All cities" }, ...citiesWithStories].map((city) => {
                  const active = cityId === city.id;
                  return (
                    <Pressable
                      key={city.id || "all"}
                      onPress={() => setCityId(city.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={[styles.chip, { backgroundColor: active ? c.neutral : c.surfaceContainerLow }]}
                    >
                      <Text style={[type.labelMd, { color: active ? "#fff" : c.onSurface }]}>{city.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {canWrite ? (
              <Pressable
                onPress={onWrite}
                accessibilityRole="button"
                style={({ pressed }) => [styles.writeCard, { backgroundColor: pressed ? c.surfaceContainer : c.surfaceContainerLow, borderColor: c.outlineVariant }]}
              >
                <View style={[styles.writeIcon, { backgroundColor: c.secondaryFixed }]}>
                  <MaterialCommunityIcons name="pencil-outline" size={20} color={c.secondary} />
                </View>
                <View style={styles.grow}>
                  <Text style={[type.labelLg, { color: c.onSurface }]}>Write a story</Text>
                  <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>Add a photo or video, then tell it. Linking an event is optional.</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={c.onSurfaceVariant} />
              </Pressable>
            ) : null}

            {featured ? <FeaturedStory story={featured} onPress={() => onOpenStory(featured)} /> : null}
            {rest.length > 0 ? <Text style={[type.labelSm, styles.sectionLabel, { color: c.onSurfaceVariant }]}>MORE STORIES</Text> : null}
          </View>
        }
        renderItem={({ item }) => <StoryRow story={item} onPress={() => onOpenStory(item)} />}
        ListEmptyComponent={
          featured ? null : (
            <EmptyState
              icon="book-open-page-variant-outline"
              title={query || cityId ? "No stories match" : "No stories yet"}
              message={query || cityId ? "Try another search or city." : canWrite ? "Be the first to share one." : "Stories will appear here once they are published."}
              actionLabel={canWrite && !query && !cityId ? "Write a story" : undefined}
              actionIcon="pencil-outline"
              onAction={canWrite ? onWrite : undefined}
            />
          )
        }
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

/** Small line shown when a story is still waiting for review (only its author and reviewers see these). */
function ReviewBadge({ story }: { story: EventItem }) {
  const status = reviewStatusOf(story);
  if (status === "approved") return null;
  const presentation = reviewStatusPresentation(status);
  return <Badge label={presentation.label} tone={presentation.tone} pill />;
}

function EventChip({ story }: { story: EventItem }) {
  const { c, type } = useCaptureTheme();
  if (!story.parentEventId) return null;
  return (
    <View style={[chipStyles.chip, { backgroundColor: c.surfaceContainerLow }]}>
      <MaterialCommunityIcons name="calendar-month-outline" size={13} color={c.primary} />
      <Text style={[type.labelSm, { color: c.onSurface, flexShrink: 1 }]} numberOfLines={1}>
        {story.parentTitle || "Related event"}
      </Text>
    </View>
  );
}

function FeaturedStory({ story, onPress }: { story: EventItem; onPress: () => void }) {
  const { c, type, layout, shadow } = useCaptureTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Featured story: ${story.title || "Untitled story"}`}
      style={({ pressed }) => [featuredStyles.card, shadow.level1, { backgroundColor: c.surfaceCard, borderRadius: layout.radius.lg, opacity: pressed ? 0.94 : 1 }]}
    >
      <View style={[featuredStyles.cover, { backgroundColor: c.surfaceContainer }]}>
        <RemoteImage uri={story.mediaUrl} isVideo={story.mediaType === "video"} fallbackIcon="book-open-page-variant" fallbackIconSize={40} />
        <View style={featuredStyles.kickerPill}>
          <MaterialCommunityIcons name="star-four-points" size={12} color="#FBDA1D" />
          <Text style={featuredStyles.kickerText}>LATEST STORY</Text>
        </View>
        {story.mediaType === "video" ? (
          <View style={featuredStyles.play} pointerEvents="none">
            <MaterialCommunityIcons name="play-circle" size={48} color="#fff" />
          </View>
        ) : null}
      </View>
      <View style={featuredStyles.body}>
        <View style={featuredStyles.metaRow}>
          <EventChip story={story} />
          <ReviewBadge story={story} />
        </View>
        <Text style={[type.headlineMd, { color: c.onSurface }]} numberOfLines={3}>
          {story.title || "Untitled story"}
        </Text>
        {story.caption ? (
          <Text style={[type.bodyMd, { color: c.onSurfaceVariant }]} numberOfLines={3}>
            {story.caption}
          </Text>
        ) : null}
        <Byline story={story} />
      </View>
    </Pressable>
  );
}

function StoryRow({ story, onPress }: { story: EventItem; onPress: () => void }) {
  const { c, type, layout } = useCaptureTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={story.title || "Untitled story"}
      style={({ pressed }) => [rowStyles.row, { borderBottomColor: c.outlineVariant, opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={rowStyles.text}>
        <EventChip story={story} />
        <Text style={[type.headlineSm, { color: c.onSurface }]} numberOfLines={2}>
          {story.title || "Untitled story"}
        </Text>
        {story.caption ? (
          <Text style={[type.bodySm, { color: c.onSurfaceVariant }]} numberOfLines={2}>
            {story.caption}
          </Text>
        ) : null}
        <Byline story={story} compact />
        <ReviewBadge story={story} />
      </View>
      <View style={[rowStyles.thumb, { borderRadius: layout.radius.md, backgroundColor: c.surfaceContainer }]}>
        <RemoteImage uri={story.mediaUrl} isVideo={story.mediaType === "video"} fallbackIcon="book-open-page-variant" fallbackIconSize={24} />
        {story.mediaType === "video" ? (
          <View style={rowStyles.play} pointerEvents="none">
            <MaterialCommunityIcons name="play" size={16} color="#fff" />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function Byline({ story, compact = false }: { story: EventItem; compact?: boolean }) {
  const { c, type } = useCaptureTheme();
  const name = authorName(story);
  return (
    <View style={bylineStyles.row}>
      {compact ? null : <AvatarInitials name={name} size={24} />}
      <Text style={[type.labelSm, { color: c.onSurfaceVariant, flexShrink: 1 }]} numberOfLines={1}>
        {name} · {bylineDate(story)} · {readingTime(story)}
      </Text>
    </View>
  );
}

function getStyles(c: CaptureColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.surface },
    list: { paddingHorizontal: 16, paddingBottom: 32 },
    header: { gap: 16, paddingTop: 12, paddingBottom: 4 },
    kicker: { letterSpacing: 1.2 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { paddingHorizontal: 14, minHeight: 34, borderRadius: 999, alignItems: "center", justifyContent: "center" },
    writeCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderStyle: "dashed" },
    writeIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
    grow: { flex: 1, gap: 2 },
    sectionLabel: { letterSpacing: 1, marginTop: 8 },
  });
}

const featuredStyles = StyleSheet.create({
  card: { overflow: "hidden" },
  cover: { width: "100%", aspectRatio: 16 / 10, overflow: "hidden" },
  kickerPill: {
    position: "absolute",
    top: 12,
    left: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(11,15,25,0.7)",
  },
  kickerText: { color: "#fff", fontFamily: "Inter_700Bold", fontSize: 10, letterSpacing: 1 },
  play: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  body: { padding: 16, gap: 8 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
});

const rowStyles = StyleSheet.create({
  row: { flexDirection: "row", gap: 14, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, alignItems: "flex-start" },
  text: { flex: 1, gap: 6, alignItems: "flex-start" },
  thumb: { width: 96, height: 96, overflow: "hidden" },
  play: { position: "absolute", right: 6, bottom: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
});

const chipStyles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, maxWidth: "100%" },
});

const bylineStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
});
