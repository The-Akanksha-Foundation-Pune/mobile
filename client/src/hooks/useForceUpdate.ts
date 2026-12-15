import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import { fetchAppVersionPolicy } from "../services/api";
import { isUpdateRequired } from "../utils/version";

export type ForceUpdateState = { required: false } | { required: true; storeUrl: string | null; minVersion: string };

/** The version baked into this build (app.json "version"). */
export const INSTALLED_APP_VERSION = Constants.expoConfig?.version ?? null;

/**
 * Asks the backend for the minimum app version on launch and whenever the app returns to the
 * foreground. Fails open: if the check can't reach the server, the app keeps working.
 * Web always runs the latest deploy, so it is never blocked.
 */
export function useForceUpdate(): ForceUpdateState {
  const [state, setState] = useState<ForceUpdateState>({ required: false });

  useEffect(() => {
    if (Platform.OS !== "android" && Platform.OS !== "ios") return;
    let cancelled = false;

    const check = async () => {
      try {
        const policy = await fetchAppVersionPolicy();
        const platform = Platform.OS === "ios" ? policy.ios : policy.android;
        if (cancelled || !platform) return;
        setState(
          isUpdateRequired(INSTALLED_APP_VERSION, platform.minVersion)
            ? { required: true, storeUrl: platform.storeUrl, minVersion: platform.minVersion! }
            : { required: false }
        );
      } catch {
        // Offline or old backend without the endpoint: don't lock people out.
      }
    };

    void check();
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void check();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  return state;
}
