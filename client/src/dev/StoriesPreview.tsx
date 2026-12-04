import { View } from "react-native";
import { StoriesScreen } from "../screens/StoriesScreen";
import { StoryDetailScreen } from "../screens/StoryDetailScreen";
import type { City, EventItem } from "../types/app";
import { captureLight } from "../theme/capture";

/** Dev-only: open http://localhost:8081/?preview=stories to see the Stories page with sample data (no login). */
const base = "http://localhost:4000/media";
const now = Date.now();
const ago = (hours: number) => new Date(now - hours * 3600e3).toISOString();
const common = { kind: "story", cityId: "c1", cityName: "Pune", uploadedBy: "u1", reviewStatus: "approved", mediaType: "photo", eventDate: ago(0).slice(0, 10) } as unknown as Partial<EventItem>;
const paragraphs = [
  "When Aarav joined the Grade 7 science club in June, he rarely spoke above a whisper. He liked to sit at the back with a notebook full of small, careful drawings of switches, batteries and wires. Our teacher, Mrs. Kulkarni, noticed that he never put his hand up, but he always stayed behind when the bell rang.",
  "In August the school announced its annual science fair, and the club was asked to build something that could be explained in one minute to a stranger. Most groups chose volcanoes and water filters. Aarav quietly asked whether he could build a traffic light for the road outside the school, the one where children wait nervously every afternoon.",
  "Over three weeks he soldered, rewired and started again. A borrowed multimeter, a handful of LEDs from a broken toy and a cardboard model of our street were all he had. When the first light finally blinked red, then amber, then green, the whole classroom stopped and clapped. He looked down at his shoes and smiled.",
  "On the day of the fair he stood beside his model for four hours and explained it to parents, teachers and a visiting engineer. He did not whisper once. The engineer asked how he had learned to wire a timer, and Aarav said, simply, that he had watched the real signal every evening and counted the seconds.",
  "What stays with us is not the prize, though he did win the junior category. It is that a child who had been invisible for months found a way to be heard through something he built with his own hands. Since then he has started a lunchtime circuits corner, and six classmates now join him every Thursday.",
  "As teachers, we often wait for confidence before offering opportunity. Aarav reminded us that it works the other way round. Give a child a real problem, a little time and someone who believes in the answer, and the confidence usually follows. We are already planning next year's fair around that idea.",
];
const words = (n: number) => {
  const out: string[] = [];
  let count = 0;
  for (let i = 0; count < n; i++) {
    const para = paragraphs[i % paragraphs.length];
    out.push(para);
    count += para.split(" ").length;
  }
  return out.join("\n\n");
};

const cities: City[] = [
  { id: "c1", name: "Pune", state: "Maharashtra", sortOrder: 1, isActive: true },
  { id: "c2", name: "Mumbai", state: "Maharashtra", sortOrder: 2, isActive: true },
];

const stories: EventItem[] = [
  { ...common, id: "s1", title: "How Aarav built his first circuit, and lit up the whole classroom", caption: "A quiet Grade 7 student surprised everyone at the science fair with a working traffic-light model.", body: words(900), mediaUrl: `${base}/1791798088851-d4defd3c91d8b83fbd79be69.jpg`, uploadedByName: "Rahul Deshmukh", createdAt: ago(3), parentEventId: "e1", parentTitle: "Annual Science Fair 2026" },
  { ...common, id: "s2", title: "Priya's leap to the Math Olympiad", caption: "From struggling with fractions to the state round in two years.", body: words(450), mediaUrl: `${base}/1791798090455-774706687a69083c099bc783.jpg`, uploadedByName: "Sneha Kulkarni", createdAt: ago(30) },
  { ...common, id: "s3", title: "A teacher's notebook: one year at Wadgaon Sheri", caption: "Small routines that changed how our classroom works.", body: words(1500), mediaUrl: "", uploadedByName: "Anita Joshi", createdAt: ago(80), cityId: "c2", cityName: "Mumbai", reviewStatus: "pending" },
  { ...common, id: "s4", title: "The library corner that turned reluctant readers into storytellers", caption: "Twelve books, a donated rug and a Friday ritual.", body: words(600), mediaUrl: `${base}/1791798090455-774706687a69083c099bc783.jpg`, uploadedByName: "Meera Iyer", createdAt: ago(5), cityId: "c2", cityName: "Mumbai" },
  { ...common, id: "s5", title: "Short and sweet", caption: "A two-line update from the field.", body: words(40), mediaUrl: "", uploadedByName: "Imran Shaikh", createdAt: ago(12) },
  { ...common, id: "s6", title: "Sports day at Kothrud: what the girls' kabaddi team taught us about showing up", caption: "Eight practices, one rainy final, and a trophy nobody expected.", body: words(1100), mediaUrl: `${base}/1791798088851-d4defd3c91d8b83fbd79be69.jpg`, uploadedByName: "Kavita Patil", createdAt: ago(48), parentEventId: "e2", parentTitle: "Inter-school Sports Day" },
  { ...common, id: "s7", title: "Volunteer diary: a Saturday with the Grade 9 coding club", caption: "From blinking LEDs to a working weather display.", body: words(750), mediaUrl: `${base}/1791798088851-d4defd3c91d8b83fbd79be69.jpg`, uploadedByName: "Rohan Mehta", createdAt: ago(120), cityId: "c2", cityName: "Mumbai", reviewStatus: "pending" },
  { ...common, id: "s8", title: "Alumni voice: how Akanksha changed my path", caption: "Ten years on, a graduate shares what stayed with them.", body: words(1800), mediaUrl: `${base}/1791798090455-774706687a69083c099bc783.jpg`, uploadedByName: "Neha Rao", createdAt: ago(200) },
  { ...common, id: "s9", title: "Draft: Parents' meet notes", caption: "", body: words(220), mediaUrl: "", uploadedByName: "Sunil Pawar", createdAt: ago(260), reviewStatus: "rejected" },
] as unknown as EventItem[];

export function StoriesPreview() {
  return (
    <View style={{ flex: 1, backgroundColor: captureLight.surface }}>
      <StoriesScreen events={stories} cities={cities} canWrite onOpenStory={() => undefined} onWrite={() => undefined} />
    </View>
  );
}

/** Dev-only: open http://localhost:8081/?preview=story-detail to see one story's details page with real-looking text. */
export function StoryDetailPreview() {
  return (
    <View style={{ flex: 1, backgroundColor: captureLight.surface }}>
      <StoryDetailScreen story={stories[0]} onOpenParent={() => undefined} />
    </View>
  );
}
