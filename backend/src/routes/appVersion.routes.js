const express = require("express");

const router = express.Router();

const DEFAULT_ANDROID_STORE_URL = "https://play.google.com/store/apps/details?id=org.akanksha.events";

/** "1.2" / " 1.2.0 " -> "1.2.0"; anything that isn't dotted numbers -> null (no minimum). */
function cleanVersion(value) {
  const v = String(value || "").trim();
  return /^\d+(\.\d+){0,2}$/.test(v) ? v : null;
}

/**
 * Public (no sign-in) so the app can check before login. Builds older than minVersion
 * are blocked with an "Update required" screen. Set in the backend env, then redeploy:
 *   MIN_APP_VERSION_ANDROID, MIN_APP_VERSION_IOS (or MIN_APP_VERSION for both)
 *   ANDROID_STORE_URL, IOS_STORE_URL
 */
router.get("/", (_req, res) => {
  const fallback = cleanVersion(process.env.MIN_APP_VERSION);
  res.set("Cache-Control", "no-store");
  res.json({
    android: {
      minVersion: cleanVersion(process.env.MIN_APP_VERSION_ANDROID) || fallback,
      storeUrl: process.env.ANDROID_STORE_URL || DEFAULT_ANDROID_STORE_URL,
    },
    ios: {
      minVersion: cleanVersion(process.env.MIN_APP_VERSION_IOS) || fallback,
      storeUrl: process.env.IOS_STORE_URL || null,
    },
  });
});

module.exports = router;
module.exports.cleanVersion = cleanVersion;
