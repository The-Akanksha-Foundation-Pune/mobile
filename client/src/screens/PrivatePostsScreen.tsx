import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ContentCard, EmptyState, ListLoader, popupAlert } from "../components/capture";
import { fetchEvents } from "../services/api";
import type { EventItem } from "../types/app";
import { useCaptureTheme, type CaptureColors } from "../theme/useCaptureTheme";

type Props = {
  token: string;
  /** Bump to reload, e.g. after a post is made public again. */
  refreshKey?: number;
  onOpenPost?: (post: EventItem) => void;
};

/** Separate area for private posts: only the person who added them ever sees this list. */
export function PrivatePostsScreen({ token, refreshKey = 0, onOpenPost }: Props) {
  const { c, type } = useCaptureTheme();
  const styles = useMemo(() => getStyles(c), [c]);
  const [posts, setPosts] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setPosts(await fetchEvents({ token, kind: "post", visibility: "private" }));
    } catch (error) {
      popupAlert("Could not load private posts", (error as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>Only you can see these. Open a post to make it public.</Text>
        {loading && posts.length === 0 ? (
          <ListLoader message="Loading private posts..." />
        ) : posts.length === 0 ? (
          <EmptyState icon="lock-outline" title="No private posts" message="Turn off Public when you add a post to keep it here." />
        ) : (
          <View style={styles.list}>
            {posts.map((post) => (
              <ContentCard key={post.id} item={post} onPress={onOpenPost ? () => onOpenPost(post) : undefined} />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function getStyles(c: CaptureColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.surface },
    content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 32, gap: 12 },
    list: { gap: 16 },
  });
}
