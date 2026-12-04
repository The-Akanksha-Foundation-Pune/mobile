/**
 * Browser origins allowed to call the API. Native apps send no Origin header and are always allowed.
 * Allowed: PUBLIC_API_BASE_URL's origin, anything in CORS_ORIGINS (comma separated), and
 * localhost / 127.0.0.1 / private-LAN dev servers outside production.
 */
function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?$/;

function isAllowedOrigin(origin) {
  if (!origin) return true;
  const allowed = new Set(
    [originOf(process.env.PUBLIC_API_BASE_URL || ""), ...(process.env.CORS_ORIGINS || "").split(",").map((s) => originOf(s.trim()))].filter(Boolean)
  );
  if (allowed.has(origin)) return true;
  return process.env.NODE_ENV !== "production" && DEV_ORIGIN.test(origin);
}

const corsOptions = {
  origin(origin, cb) {
    cb(null, isAllowedOrigin(origin));
  },
};

module.exports = { corsOptions, isAllowedOrigin };
