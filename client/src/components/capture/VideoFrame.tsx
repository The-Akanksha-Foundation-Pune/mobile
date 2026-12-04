import { createElement, useEffect, useState } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { requireOptionalNativeModule } from "expo";

type Props = {
  uri: string;
  style?: StyleProp<ViewStyle>;
  contentFit?: "cover" | "contain";
  /** Called when the video can't be loaded, so the caller can show its fallback. */
  onError?: () => void;
};

type ExpoVideo = typeof import("expo-video");
/** Builds made before expo-video was added don't have the native side; importing it there would crash. */
const expoVideo: ExpoVideo | null = (() => {
  if (Platform.OS === "web") return null;
  try {
    if (!requireOptionalNativeModule("ExpoVideo")) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-video") as ExpoVideo;
  } catch {
    return null;
  }
})();

/** True when this app build can show video frames (always on web). */
export const canShowVideoFrame = Platform.OS === "web" || expoVideo !== null;

/**
 * Still preview of a video for cards: shows its first frame, muted, paused, with no controls.
 * There are no stored thumbnails, so this loads just the start of the video.
 */
export function VideoFrame({ uri, style, contentFit = "cover", onError }: Props) {
  if (Platform.OS === "web") return <WebVideoFrame uri={uri} style={style} contentFit={contentFit} onError={onError} />;
  if (!expoVideo) return null;
  return <NativeVideoFrame video={expoVideo} uri={uri} style={style} contentFit={contentFit} onError={onError} />;
}

function WebVideoFrame({ uri, style, contentFit, onError }: Props) {
  // "#t=0.1" makes browsers (Safari especially) decode and show a frame instead of a blank box.
  const src = uri.includes("#") ? uri : `${uri}#t=0.1`;
  return (
    <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      {createElement("video", {
        src,
        muted: true,
        playsInline: true,
        preload: "metadata",
        disablePictureInPicture: true,
        onError,
        style: { width: "100%", height: "100%", objectFit: contentFit, display: "block", backgroundColor: "#0B0F19" },
      })}
    </View>
  );
}

function NativeVideoFrame({ video, uri, style, contentFit, onError }: Props & { video: ExpoVideo }) {
  const [failed, setFailed] = useState(false);
  const player = video.useVideoPlayer(uri, (p) => {
    p.muted = true;
    p.loop = false;
  });

  useEffect(() => {
    const sub = player.addListener("statusChange", ({ status }) => {
      if (status === "error") {
        setFailed(true);
        onError?.();
      }
    });
    return () => sub.remove();
  }, [player, onError]);

  if (failed) return null;
  const { VideoView } = video;
  return (
    <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit={contentFit} allowsFullscreen={false} allowsPictureInPicture={false} />
    </View>
  );
}
