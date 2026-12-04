import { useEffect, useState } from "react";
import { Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { requireOptionalNativeModule } from "expo";
import { useCaptureTheme } from "../../theme/useCaptureTheme";

type Props = {
  uri: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * expo-video is a native module, so phones running a build made before it was added don't have it.
 * Importing it there would crash the whole app, so load it only when the native side exists.
 */
type ExpoVideo = typeof import("expo-video");
const expoVideo: ExpoVideo | null = (() => {
  try {
    if (Platform.OS !== "web" && !requireOptionalNativeModule("ExpoVideo")) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-video") as ExpoVideo;
  } catch {
    return null;
  }
})();

/**
 * Plays an uploaded video with the platform's own controls (play/pause, seek, fullscreen).
 * It doesn't start on its own, so opening a post never plays sound unexpectedly.
 */
export function VideoPlayer({ uri, style }: Props) {
  if (!expoVideo) {
    return <VideoNotice icon="cellphone-arrow-down" message="Update the app to play videos." style={style} />;
  }
  return <NativeVideoPlayer video={expoVideo} uri={uri} style={style} />;
}

function NativeVideoPlayer({ video, uri, style }: Props & { video: ExpoVideo }) {
  const [failed, setFailed] = useState(false);
  const player = video.useVideoPlayer(uri, (p) => {
    p.loop = false;
  });

  useEffect(() => {
    setFailed(false);
    const sub = player.addListener("statusChange", ({ status }) => {
      if (status === "error") setFailed(true);
    });
    return () => sub.remove();
  }, [player]);

  if (failed) {
    return <VideoNotice icon="video-off-outline" message="This video couldn't be played." style={style} />;
  }

  const { VideoView } = video;
  return (
    <View style={[styles.frame, style]}>
      <VideoView player={player} style={styles.video} nativeControls contentFit="contain" allowsFullscreen allowsPictureInPicture={false} />
    </View>
  );
}

function VideoNotice({
  icon,
  message,
  style,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  message: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { c, type } = useCaptureTheme();
  return (
    <View style={[styles.frame, styles.center, { backgroundColor: c.surfaceContainer }, style]}>
      <MaterialCommunityIcons name={icon} size={32} color={c.onSurfaceVariant} />
      <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: "100%", overflow: "hidden", backgroundColor: "#0B0F19" },
  // Explicit size as well as the insets: on web a <video> keeps its own size unless told otherwise.
  video: { ...StyleSheet.absoluteFillObject, width: "100%", height: "100%" },
  center: { alignItems: "center", justifyContent: "center", gap: 6, padding: 12 },
});
