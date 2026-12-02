const prisma = require("./prisma");

/** Lowercase, letters and digits only, single spaces: "Annual Day!" and "annual  day" compare equal. */
function normalizeTitle(value) {
  return String(value || "")
    .toLowerCase()
    // \p{M} keeps combining marks (Devanagari vowel signs, virama), otherwise Hindi words fall apart.
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

const day = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));

/** Two date ranges overlap when each starts on or before the other ends (single-day events end the day they start). */
function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart <= (bEnd || bStart) && bStart <= (aEnd || aStart);
}

/** Events (not posts or stories) that could clash with anything between these two days. */
async function loadEventsBetween(startDay, endDay, excludeId) {
  const start = new Date(`${startDay}T00:00:00.000Z`);
  const end = new Date(`${endDay}T00:00:00.000Z`);
  return prisma.event.findMany({
    where: {
      kind: "event",
      ...(excludeId ? { id: { not: excludeId } } : {}),
      eventDate: { lte: end },
      OR: [{ endDate: { gte: start } }, { endDate: null, eventDate: { gte: start } }],
    },
    select: { id: true, title: true, eventDate: true, endDate: true },
  });
}

/** The first of these existing events with the same title on overlapping dates, or null. */
function matchIn(existing, { title, start, end }) {
  const wanted = normalizeTitle(title);
  if (!wanted) return null;
  return (
    existing.find(
      (row) => normalizeTitle(row.title) === wanted && overlaps(day(row.eventDate), row.endDate ? day(row.endDate) : null, start, end || null)
    ) || null
  );
}

/** Looks up one event: same title and overlapping dates as an event already in the app. */
async function findDuplicateEvent({ title, start, end, excludeId }) {
  const existing = await loadEventsBetween(start, end || start, excludeId);
  return matchIn(existing, { title, start, end });
}

function duplicateMessage(row) {
  const from = day(row.eventDate);
  const to = row.endDate ? day(row.endDate) : null;
  const when = to && to !== from ? `${from} to ${to}` : from;
  return `"${row.title}" already exists in the app for ${when}. Open that event instead of adding it again.`;
}

module.exports = { normalizeTitle, loadEventsBetween, matchIn, findDuplicateEvent, duplicateMessage };
