import { useState } from "react";
import { View } from "react-native";
import { AddEventScreen } from "../screens/AddEventScreen";
import type { ContentKind, MediaMode } from "../types/app";
import { captureLight } from "../theme/capture";

/**
 * Dev-only: try the capture form without logging in (nothing is saved).
 *   http://localhost:8081/?preview=add-event              new event
 *   http://localhost:8081/?preview=add-event&mode=post    new post (camera only)
 *   http://localhost:8081/?preview=add-event&mode=story   new story
 *   add &video=<url of a video file> to open the form with that video already chosen
 */
export function AddEventPreview() {
  const modeParam = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("mode") : null;
  const mode: ContentKind = modeParam === "post" || modeParam === "story" ? modeParam : "event";
  const [eventTitle, setEventTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [eventDate, setEventDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState("");
  const videoUri = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("video") : null;
  const [mediaType, setMediaType] = useState<MediaMode>(videoUri ? "video" : "photo");

  return (
    <View style={{ flex: 1, backgroundColor: captureLight.surface }}>
      <AddEventScreen
        token=""
        city={{ id: "c1", name: "Pune", state: "Maharashtra", sortOrder: 1, isActive: true }}
        costCenter={null}
        eventTitle={eventTitle}
        caption={caption}
        eventDate={eventDate}
        endDate={endDate}
        mediaType={mediaType}
        media={videoUri ? { uri: videoUri, type: "video", width: 1280, height: 720 } : null}
        isLoading={false}
        onClose={() => undefined}
        onSelectMediaType={setMediaType}
        onChangeEventDate={setEventDate}
        onChangeEndDate={setEndDate}
        onChangeEventTitle={setEventTitle}
        onChangeCaption={setCaption}
        onChangeLocation={() => undefined}
        onCaptureMedia={async () => false}
        onPickMedia={async () => false}
        mode={mode}
        onSaveEvent={() => undefined}
      />
    </View>
  );
}
