import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo";
import { useCaptureTheme } from "../../theme/useCaptureTheme";
import { popupAlert } from "./PopupHost";

type Props = {
  /** Current text of the field; what is spoken is added after it. */
  value: string;
  /** Called with the whole field text each time more speech is recognised, so it types as you talk. */
  onChangeText: (text: string) => void;
  maxLength?: number;
  disabled?: boolean;
};

function join(a: string, b: string) {
  const left = a.trim();
  const right = b.trim();
  return left && right ? `${left} ${right}` : left || right;
}

/** True when this app binary includes the speech module (false in Expo Go or an older dev build). */
const speechAvailable = Boolean(requireOptionalNativeModule("ExpoSpeechRecognition"));

/** Tap to start speaking, tap again to stop. Uses the phone's own speech recognition (no AI credits). */
export function DictateButton(props: Props) {
  return speechAvailable ? <LiveDictateButton {...props} /> : <UnavailableDictateButton disabled={props.disabled} />;
}

function UnavailableDictateButton({ disabled = false }: { disabled?: boolean }) {
  const { c } = useCaptureTheme();
  function explain() {
    const registry = (globalThis as { expo?: { modules?: Record<string, unknown> } }).expo?.modules ?? {};
    const names = Object.keys(registry).filter((n) => /audio|speech|video|record/i.test(n)).join(", ") || "none";
    popupAlert(
      "Speech not in this app build",
      `This install does not include speech recognition.\n\nRunning in: ${Constants.executionEnvironment}\nApp: ${Constants.expoConfig?.name ?? "unknown"}\nAudio/speech modules: ${names}\n\nInstall the newest development build (not Expo Go) and open the project from inside it.`
    );
  }
  return (
    <Pressable onPress={explain} disabled={disabled} accessibilityRole="button" accessibilityLabel="Speech not available" style={[styles.btn, { backgroundColor: c.surfaceContainerLow, opacity: 0.6 }]}>
      <MaterialCommunityIcons name="microphone-off" size={18} color={c.secondary} />
    </Pressable>
  );
}

function LiveDictateButton({ value, onChangeText, maxLength, disabled = false }: Props) {
  // Loaded only when the native module exists, so a missing module cannot crash the app on import.
  const { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } = require("expo-speech-recognition") as typeof import("expo-speech-recognition");
  const { c } = useCaptureTheme();
  const [recording, setRecording] = useState(false);
  const base = useRef("");
  const committed = useRef("");

  // Typewriter: recognised text is revealed a few characters at a time instead of appearing in jumps.
  const target = useRef("");
  const shown = useRef("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  function stopTimer() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }

  function tick() {
    const goal = target.current;
    let common = 0;
    const max = Math.min(goal.length, shown.current.length);
    while (common < max && goal[common] === shown.current[common]) common++;
    // Recognition may rewrite its last words; keep what still matches and retype the rest.
    const gap = goal.length - common;
    if (gap <= 0 && shown.current.length === goal.length) {
      stopTimer();
      return;
    }
    const next = gap <= 0 ? goal : goal.slice(0, common + Math.max(1, Math.ceil(gap / 10)));
    shown.current = next;
    onChangeText(next);
  }

  function push(live: string) {
    const next = join(base.current, join(committed.current, live));
    target.current = maxLength ? next.slice(0, maxLength) : next;
    if (!timer.current) timer.current = setInterval(tick, 28);
  }

  useEffect(() => stopTimer, []);

  useSpeechRecognitionEvent("result", (event) => {
    const text = event.results?.[0]?.transcript?.trim();
    if (!text) return;
    if (event.isFinal) {
      committed.current = join(committed.current, text);
      push("");
    } else {
      push(text);
    }
  });

  useSpeechRecognitionEvent("end", () => {
    setRecording(false);
  });

  useSpeechRecognitionEvent("error", (event) => {
    setRecording(false);
    if (event.error === "aborted" || event.error === "no-speech") return;
    popupAlert("Speech to text failed", event.message || "Could not understand the recording. Try again.");
  });

  async function start() {
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        popupAlert("Microphone needed", "Allow microphone access in Settings to speak your description.");
        return;
      }
      base.current = value;
      target.current = value;
      shown.current = value;
      committed.current = "";
      ExpoSpeechRecognitionModule.start({ lang: "en-IN", interimResults: true, continuous: true });
      setRecording(true);
    } catch (error) {
      popupAlert("Could not start listening", (error as Error).message);
    }
  }

  function stop() {
    ExpoSpeechRecognitionModule.stop();
  }

  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!recording) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [recording, pulse]);

  const listeningColor = "#D93025";
  return (
    <Pressable
      onPress={() => (recording ? stop() : void start())}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={recording ? "Stop listening" : "Speak your description"}
      hitSlop={6}
      style={[styles.btn, { backgroundColor: recording ? listeningColor : c.surfaceContainerLow, opacity: disabled ? 0.5 : 1 }]}
    >
      {recording ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.pulse, { borderColor: listeningColor, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }] }]}
        />
      ) : null}
      <MaterialCommunityIcons name={recording ? "stop" : "microphone"} size={18} color={recording ? "#FFFFFF" : c.secondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17 },
  pulse: { position: "absolute", width: 34, height: 34, borderRadius: 17, borderWidth: 2 },
});
