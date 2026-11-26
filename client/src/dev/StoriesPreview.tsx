import { View } from "react-native";
import { StoriesScreen } from "../screens/StoriesScreen";
import type { City, EventItem } from "../types/app";
import { captureLight } from "../theme/capture";

/** Dev-only: open http://localhost:8081/?preview=stories to see the Stories page with sample data (no login). */
const base = "http://localhost:4000/media";
const now = Date.now();
const ago = (hours: number) => new Date(now - hours * 3600e3).toISOString();
const common = { kind: "story", cityId: "c1", cityName: "Pune", uploadedBy: "u1", reviewStatus: "approved", mediaType: "photo", eventDate: ago(0).slice(0, 10) } as unknown as Partial<EventItem>;
const words = (n: number) => Array.from({ length: n }, (_, i) => (i % 12 === 11 ? "word.\n\n" : "word")).join(" ");

const cities: City[] = [
  { id: "c1", name: "Pune", state: "Maharashtra", sortOrder: 1, isActive: true },
  { id: "c2", name: "Mumbai", state: "Maharashtra", sortOrder: 2, isActive: true },
];

const stories: EventItem[] = [
  { ...common, id: "s1", title: "How Aarav built his first circuit, and lit up the whole classroom", caption: "A quiet Grade 7 student surprised everyone at the science fair with a working traffic-light model.", body: words(900), mediaUrl: `${base}/1791798088851-d4defd3c91d8b83fbd79be69.jpg`, uploadedByName: "Rahul Deshmukh", createdAt: ago(3), parentEventId: "e1", parentTitle: "Annual Science Fair 2026" },
  { ...common, id: "s2", title: "Priya's leap to the Math Olympiad", caption: "From struggling with fractions to the state round in two years.", body: words(450), mediaUrl: `${base}/1791798090455-774706687a69083c099bc783.jpg`, uploadedByName: "Sneha Kulkarni", createdAt: ago(30) },
  { ...common, id: "s3", title: "A teacher's notebook: one year at Wadgaon Sheri", caption: "Small routines that changed how our classroom works.", body: words(1500), mediaUrl: "", uploadedByName: "Anita Joshi", createdAt: ago(80), cityId: "c2", cityName: "Mumbai", reviewStatus: "pending" },
] as unknown as EventItem[];

export function StoriesPreview() {
  return (
    <View style={{ flex: 1, backgroundColor: captureLight.surface }}>
      <StoriesScreen events={stories} cities={cities} canWrite onOpenStory={() => undefined} onWrite={() => undefined} />
    </View>
  );
}
