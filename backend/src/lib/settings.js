const prisma = require("./prisma");

/**
 * Admin-editable limits. Stored in AppSetting; these are the defaults until an admin changes them.
 * - maxPostsPerUserPerEvent: how many posts one person may add to a single event.
 * - maxStoriesPerUserPerMonth: how many stories one person may publish per calendar month (India time).
 *   Stories are their own section, optionally linked to an event, so they aren't counted per event.
 * - maxAiPolishPerDescription: how many times "Polish with AI" may run on one draft description (Gemini calls).
 * - maxVideoPostsPerUserPerEvent: how many of a person's posts on one event may be videos (they also count as posts).
 * - maxVideoDurationSeconds: longest video anyone may upload, for events, posts and stories.
 */
const LIMIT_DEFAULTS = {
  maxPostsPerUserPerEvent: 5,
  maxStoriesPerUserPerMonth: 4,
  maxAiPolishPerDescription: 2,
  maxVideoPostsPerUserPerEvent: 2,
  maxVideoDurationSeconds: 60,
};

const KEY_BY_FIELD = {
  posts: "maxPostsPerUserPerEvent",
  stories: "maxStoriesPerUserPerMonth",
  polish: "maxAiPolishPerDescription",
  videos: "maxVideoPostsPerUserPerEvent",
  videoSeconds: "maxVideoDurationSeconds",
};

async function getLimits() {
  const rows = await prisma.appSetting.findMany({ where: { key: { in: Object.keys(LIMIT_DEFAULTS) } } });
  const limits = { ...LIMIT_DEFAULTS };
  for (const row of rows) {
    const value = Number(row.value);
    if (Number.isInteger(value) && value >= 0) limits[row.key] = value;
  }
  return {
    posts: limits.maxPostsPerUserPerEvent,
    stories: limits.maxStoriesPerUserPerMonth,
    polish: limits.maxAiPolishPerDescription,
    videos: limits.maxVideoPostsPerUserPerEvent,
    videoSeconds: limits.maxVideoDurationSeconds,
  };
}

/** Writes the limits that are provided; fields left undefined keep their current value. */
async function setLimits(next) {
  const writes = Object.entries(KEY_BY_FIELD)
    .filter(([field]) => next[field] !== undefined)
    .map(([field, key]) =>
      prisma.appSetting.upsert({ where: { key }, update: { value: String(next[field]) }, create: { key, value: String(next[field]) } })
    );
  if (writes.length > 0) await prisma.$transaction(writes);
  return getLimits();
}

module.exports = { LIMIT_DEFAULTS, getLimits, setLimits };
