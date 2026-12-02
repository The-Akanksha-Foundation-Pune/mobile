const express = require("express");
const multer = require("multer");
const { z } = require("zod");
const { requireAuth } = require("../middleware/auth");
const { hasPermission } = require("../lib/permissions");
const { optimizeImage } = require("../lib/optimizeImage");
const { deriveEventStatus, isLive, todayIst } = require("../lib/eventStatus");
const { getLimits } = require("../lib/settings");
const prisma = require("../lib/prisma");
const { uploadEventMedia } = require("../services/mediaUpload");
const { mp4DurationSeconds } = require("../lib/videoDuration");
const {
  isAllowedMediaMime,
  mimeMatchesDeclaredMediaType,
} = require("../lib/allowedMedia");
const { resolvePublicBaseUrl } = require("../lib/publicApiBase");
const { resolveMediaUrlForClient } = require("../lib/resolveMediaUrl");
const { findDuplicateEvent, duplicateMessage } = require("../lib/duplicateEvents");

const router = express.Router();

/** First moment of the current month in India time, for monthly story limits. */
function startOfMonthIst() {
  return new Date(`${todayIst().slice(0, 7)}-01T00:00:00+05:30`);
}

/** 90 -> "1 min 30 s", 45 -> "45 s". */
function formatSeconds(total) {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (!minutes) return `${seconds} s`;
  return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
}

// A minute of phone video is often 60-130 MB, so the cap is well above photo sizes.
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 200;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_MB * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (isAllowedMediaMime(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only common image and video formats are allowed."));
    }
  },
});

const CONTENT_KINDS = ["event", "post", "story"];

const createEventSchema = z.object({
  title: z.string().max(200).optional(),
  caption: z.string().min(1).max(500),
  typeId: z.string().min(1).optional(),
  eventDate: z.string().min(4).optional(),
  mediaType: z.enum(["photo", "video"]),
  costCenterId: z.string().min(1).optional(),
  cityId: z.string().min(1).optional(),
  location: z.string().max(300).optional(),
  endDate: z.string().min(4).optional(),
  kind: z.enum(CONTENT_KINDS).optional(),
  /** Posts and stories attach to an event and inherit its date, type and location. */
  parentEventId: z.string().min(1).optional(),
  body: z.string().max(20000).optional(),
  /** Posts only: "private" shows the post to its author alone. */
  visibility: z.enum(["public", "private"]).optional(),
  /** Video length the phone reported, in seconds. Used only when the file itself can't be read (e.g. WebM). */
  durationSeconds: z.coerce.number().positive().max(86400).optional(),
}).refine((data) => data.costCenterId || data.cityId || data.parentEventId, {
  message: "Select a cost center, a city, or a parent event.",
});

const eventInclude = {
  eventType: true,
  uploadedBy: true,
  city: true,
  costCenter: { include: { city: true } },
  parentEvent: { select: { id: true, title: true } },
  posts: { select: { kind: true, reviewStatus: true, visibility: true, uploadedById: true } },
};

function buildCityFilter(cityId) {
  const id = String(cityId);
  return {
    OR: [{ cityId: id }, { costCenter: { cityId: id } }],
  };
}

/** General lists show public items only; private posts live in their own area (?visibility=private) for their author. */
function visibleTo(user, wantPrivate = false) {
  return wantPrivate ? { visibility: "private", uploadedById: user.id } : { visibility: "public" };
}

function countChildren(item, kind) {
  const live = deriveEventStatus(item) === "ongoing";
  return (item.posts || []).filter(
    (child) =>
      child.kind === kind &&
      (live || child.reviewStatus === "approved") &&
      child.visibility !== "private"
  ).length;
}

function serializeEvent(item, req) {
  const cityName = item.city?.name || item.costCenter?.city?.name || "";
  return {
    id: item.id,
    title: item.title || "",
    caption: item.caption,
    typeId: item.typeId,
    eventTypeName: item.eventType?.name || "",
    eventDate: item.eventDate.toISOString().slice(0, 10),
    location: item.location || "",
    eventStatus: deriveEventStatus(item),
    endDate: item.endDate ? item.endDate.toISOString().slice(0, 10) : null,
    approvedForGallery: item.approvedForGallery,
    costCenterId: item.costCenterId,
    costCenterCode: item.costCenter?.code || "",
    costCenterName: item.costCenter?.name || "",
    cityId: item.cityId || item.costCenter?.cityId || null,
    cityName,
    mediaType: item.mediaType,
    mediaUrl: resolveMediaUrlForClient(req, item.mediaUrl),
    originalName: item.originalName,
    uploadedBy: item.uploadedById,
    uploadedByName: item.uploadedByName || item.uploadedBy?.name,
    // Only reviewers see who to contact; everyone else just gets the name.
    uploadedByEmail: req && hasPermission(req.user, "approve_post") ? item.uploadedBy?.email : undefined,
    createdAt: item.createdAt,
    reviewStatus: item.reviewStatus,
    reviewedAt: item.reviewedAt ? item.reviewedAt.toISOString() : null,
    reviewedById: item.reviewedById || null,
    reviewedByName: item.reviewer?.name || null,
    reviewedByRole: item.reviewer?.role || null,
    kind: item.kind || "event",
    visibility: item.visibility || "public",
    parentEventId: item.parentEventId || null,
    parentTitle: item.parentEvent?.title || null,
    body: item.body || null,
    beneficiaryCount: item.beneficiaryCount ?? null,
    volunteerCount: item.volunteerCount ?? null,
    partners: item.partners || "",
    donorName: item.donorName || "",
    objectives: item.objectives || "",
    notes: req && hasPermission(req.user, "edit_event") ? item.notes || "" : "",
    googleEventId: item.googleEventId || null,
    // While an event is live, counts include what has been submitted so far; afterwards only approved items count.
    postCount: countChildren(item, "post"),
    storyCount: countChildren(item, "story"),
  };
}

/** Looks up who reviewed each row so clients can say "approved by <name>". */
async function attachReviewers(rows) {
  const ids = [...new Set(rows.map((row) => row.reviewedById).filter(Boolean))];
  if (ids.length === 0) return rows;
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true } });
  const byId = new Map(users.map((user) => [user.id, user]));
  return rows.map((row) => ({ ...row, reviewer: row.reviewedById ? byId.get(row.reviewedById) : undefined }));
}

router.get("/", requireAuth, async (req, res) => {
  const { typeId, date, cityId, costCenterId, status, gallery, kind, parentEventId } = req.query;
  // Repeated or nested query params arrive as arrays/objects; reject them and bad enum/date values up front.
  const queryValues = [typeId, date, cityId, costCenterId, status, gallery, kind, parentEventId, req.query.visibility];
  if (queryValues.some((value) => value !== undefined && typeof value !== "string")) {
    return res.status(400).json({ message: "Invalid filter." });
  }
  if (kind !== undefined && !CONTENT_KINDS.includes(kind)) {
    return res.status(400).json({ message: "Invalid kind." });
  }
  if (date !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T00:00:00.000Z`).getTime()))) {
    return res.status(400).json({ message: "Invalid date. Use YYYY-MM-DD." });
  }

  const where = {
    ...(kind ? { kind: String(kind) } : {}),
    ...(parentEventId ? { parentEventId: String(parentEventId) } : {}),
    ...(typeId ? { typeId: String(typeId) } : {}),
    ...(costCenterId ? { costCenterId: String(costCenterId) } : {}),
    ...(cityId && !costCenterId ? buildCityFilter(cityId) : {}),
    ...(gallery === "true"
      ? {
          approvedForGallery: true,
          ...(cityId && !costCenterId ? buildCityFilter(cityId) : {}),
        }
      : {}),
    ...(date
      ? {
          eventDate: {
            gte: new Date(`${String(date)}T00:00:00.000Z`),
            lt: new Date(`${String(date)}T23:59:59.999Z`),
          },
        }
      : {}),
  };

  // Only reviewers see unapproved posts and stories by other people.
  const reviewer = hasPermission(req.user, "approve_post");
  const visibility = reviewer
    ? {}
    : { OR: [{ kind: "event" }, { reviewStatus: "approved" }, { uploadedById: req.user.id }] };

  // Bounded list: ?limit (default 500, max 1000) and ?offset page through the rest.
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 1000);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const rows = await prisma.event.findMany({
    where: { AND: [where, visibility, visibleTo(req.user, req.query.visibility === "private")] },
    include: eventInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    skip: offset,
  });
  const filtered = status ? rows.filter((item) => deriveEventStatus(item) === String(status)) : rows;

  return res.json((await attachReviewers(filtered)).map((item) => serializeEvent(item, req)));
});

router.get("/grouped", requireAuth, async (req, res) => {
  const allEvents = await prisma.event.findMany({
    // Same rule as the main list: reviewers see everything public; everyone else only events and approved or own items.
    where: {
      AND: [
        visibleTo(req.user),
        hasPermission(req.user, "approve_post") ? {} : { OR: [{ kind: "event" }, { reviewStatus: "approved" }, { uploadedById: req.user.id }] },
      ],
    },
    include: { eventType: true, uploadedBy: true },
    orderBy: { createdAt: "desc" },
  });

  const grouped = {};
  for (const event of allEvents) {
    const typeName = event.eventType?.name || "Uncategorised";
    const dateKey = event.eventDate.toISOString().slice(0, 10);
    if (!grouped[typeName]) {
      grouped[typeName] = {};
    }
    if (!grouped[typeName][dateKey]) {
      grouped[typeName][dateKey] = [];
    }
    grouped[typeName][dateKey].push({
      id: event.id,
      title: event.title || "",
      caption: event.caption,
      mediaType: event.mediaType,
      mediaUrl: resolveMediaUrlForClient(req, event.mediaUrl),
      originalName: event.originalName,
      uploadedBy: event.uploadedById,
      uploadedByName: event.uploadedByName || event.uploadedBy.name,
      uploadedByEmail: hasPermission(req.user, "approve_post") ? event.uploadedBy.email : undefined,
      createdAt: event.createdAt,
    });
  }

  return res.json(grouped);
});

/** One event with the posts and stories attached to it. */
router.get("/:id", requireAuth, async (req, res) => {
  const event = await prisma.event.findUnique({ where: { id: req.params.id }, include: eventInclude });
  if (!event || (event.visibility === "private" && event.uploadedById !== req.user.id)) {
    return res.status(404).json({ message: "Event not found." });
  }
  // While an event is live the page shows everything submitted so far; afterwards only approved items remain.
  const children = await prisma.event.findMany({
    where: { AND: [{ parentEventId: event.id, ...(isLive(event) ? {} : { reviewStatus: "approved" }) }, visibleTo(req.user)] },
    include: eventInclude,
    orderBy: { createdAt: "desc" },
  });
  const [limits, mine] = await Promise.all([
    getLimits(),
    prisma.event.groupBy({ by: ["kind"], where: { parentEventId: event.id, uploadedById: req.user.id }, _count: { _all: true } }),
  ]);
  const myCounts = { posts: 0, stories: 0, videos: 0 };
  for (const row of mine) {
    if (row.kind === "post") myCounts.posts = row._count._all;
    if (row.kind === "story") myCounts.stories = row._count._all;
  }
  const storiesThisMonth = await prisma.event.count({
    where: { uploadedById: req.user.id, kind: "story", createdAt: { gte: startOfMonthIst() } },
  });
  myCounts.videos = await prisma.event.count({
    where: { parentEventId: event.id, uploadedById: req.user.id, kind: "post", mediaType: "video" },
  });
  const unlimited = req.user.role === "super_admin";
  return res.json({
    ...serializeEvent(event, req),
    posts: children.filter((child) => child.kind === "post").map((child) => serializeEvent(child, req)),
    stories: children.filter((child) => child.kind === "story").map((child) => serializeEvent(child, req)),
    limits,
    myCounts,
    remaining: unlimited
      ? { posts: null, stories: null, videos: null }
      : {
          posts: Math.max(0, limits.posts - myCounts.posts),
          // Stories are limited per month, not per event.
          stories: Math.max(0, limits.stories - storiesThisMonth),
          // A video post also uses up a post, so never show more videos left than posts left.
          videos: Math.max(0, Math.min(limits.videos - myCounts.videos, limits.posts - myCounts.posts)),
        },
  });
});

const updateEventSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  caption: z.string().trim().min(1).max(5000).optional(),
  typeId: z.string().min(1).nullable().optional(),
  costCenterId: z.string().min(1).nullable().optional(),
  cityId: z.string().min(1).nullable().optional(),
  location: z.string().trim().max(300).optional(),
  eventDate: z.string().min(4).optional(),
  endDate: z.string().min(4).nullable().optional(),
  beneficiaryCount: z.number().int().min(0).max(10000000).nullable().optional(),
  volunteerCount: z.number().int().min(0).max(10000000).nullable().optional(),
  partners: z.string().trim().max(500).optional(),
  donorName: z.string().trim().max(200).optional(),
  objectives: z.string().trim().max(5000).optional(),
  notes: z.string().trim().max(5000).optional(),
});

/** Edits an event's details: the fields Google Calendar doesn't hold. Needs the edit_event permission. */
router.patch("/:id", requireAuth, async (req, res) => {
  if (!hasPermission(req.user, "edit_event")) {
    return res.status(403).json({ message: "You don't have access to edit events." });
  }
  const parsed = updateEventSchema.safeParse(req.body);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "details"))].join(", ");
    return res.status(400).json({ message: `Check these fields: ${fields}.` });
  }
  const event = await prisma.event.findUnique({ where: { id: req.params.id } });
  if (!event || event.kind !== "event") {
    return res.status(404).json({ message: "Event not found." });
  }
  const d = parsed.data;

  const startRaw = d.eventDate || event.eventDate.toISOString().slice(0, 10);
  const endRaw = d.endDate === undefined ? (event.endDate ? event.endDate.toISOString().slice(0, 10) : null) : d.endDate;
  if (endRaw && endRaw < startRaw) {
    return res.status(400).json({ message: "The end date can't be before the start date." });
  }
  if (d.title !== undefined || d.eventDate || d.endDate !== undefined) {
    const duplicate = await findDuplicateEvent({ title: d.title ?? event.title, start: startRaw, end: endRaw, excludeId: event.id });
    if (duplicate) {
      return res.status(409).json({ message: duplicateMessage(duplicate), code: "duplicate_event", eventId: duplicate.id });
    }
  }
  if (d.typeId && !(await prisma.eventType.findUnique({ where: { id: d.typeId } }))) {
    return res.status(404).json({ message: "Selected event type does not exist." });
  }
  let costCenter = null;
  if (d.costCenterId) {
    costCenter = await prisma.costCenter.findUnique({ where: { id: d.costCenterId } });
    if (!costCenter) return res.status(404).json({ message: "Selected cost center does not exist." });
  }
  if (d.cityId && !(await prisma.city.findUnique({ where: { id: d.cityId } }))) {
    return res.status(404).json({ message: "Selected city does not exist." });
  }

  const data = {};
  for (const key of ["title", "caption", "typeId", "costCenterId", "beneficiaryCount", "volunteerCount"]) {
    if (d[key] !== undefined) data[key] = d[key];
  }
  for (const key of ["location", "partners", "donorName", "objectives", "notes"]) {
    if (d[key] !== undefined) data[key] = d[key] || null;
  }
  if (d.cityId !== undefined) data.cityId = d.cityId;
  else if (costCenter?.cityId) data.cityId = costCenter.cityId;
  if (d.eventDate || d.endDate !== undefined) {
    data.eventDate = new Date(`${startRaw}T00:00:00.000Z`);
    data.endDate = endRaw ? new Date(`${endRaw}T00:00:00.000Z`) : null;
    data.eventStatus = deriveEventStatus({
      eventDate: `${startRaw}T00:00:00.000Z`,
      endDate: endRaw ? `${endRaw}T00:00:00.000Z` : null,
    });
  }

  const updated = await prisma.event.update({ where: { id: event.id }, data, include: eventInclude });
  return res.json(serializeEvent(updated, req));
});

/** Sets or replaces an event's photo. Needs the edit_event permission. */
router.put("/:id/media", requireAuth, (req, res, next) => {
  if (!hasPermission(req.user, "edit_event")) {
    return res.status(403).json({ message: "You don't have access to edit events." });
  }
  upload.single("media")(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ message: `File too large. The limit is ${MAX_UPLOAD_MB} MB.` });
      }
      return res.status(400).json({ message: err.message || "Upload rejected." });
    }
    next();
  });
}, async (req, res) => {
  const event = await prisma.event.findUnique({ where: { id: req.params.id } });
  if (!event || event.kind !== "event") {
    return res.status(404).json({ message: "Event not found." });
  }
  if (!req.file) {
    return res.status(400).json({ message: "Choose a photo." });
  }
  if (!mimeMatchesDeclaredMediaType("photo", req.file.mimetype)) {
    return res.status(400).json({ message: "Events take a photo. Choose an image file." });
  }
  const media = await optimizeImage({
    buffer: req.file.buffer,
    mimeType: req.file.mimetype || "application/octet-stream",
    originalName: req.file.originalname,
  });
  let uploaded;
  try {
    uploaded = await uploadEventMedia({
      buffer: media.buffer,
      originalName: media.originalName,
      mimeType: media.mimeType,
      publicBaseUrl: resolvePublicBaseUrl(req),
    });
  } catch (err) {
    if (err.code === "S3_NOT_CONFIGURED" || err.code === "DRIVE_NOT_CONFIGURED") {
      return res.status(503).json({ message: "Media storage is not configured on the server." });
    }
    throw err;
  }
  const updated = await prisma.event.update({
    where: { id: event.id },
    data: {
      mediaType: "photo",
      mediaUrl: uploaded.mediaUrl,
      mediaDriveFileId: uploaded.fileId,
      originalName: req.file.originalname,
    },
    include: eventInclude,
  });
  return res.json(serializeEvent(updated, req));
});

const visibilitySchema = z.object({ visibility: z.enum(["public", "private"]) });

/** The author of a post can switch it between public and private. */
router.patch("/:id/visibility", requireAuth, async (req, res) => {
  const parsed = visibilitySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Choose public or private." });
  }
  const post = await prisma.event.findUnique({ where: { id: req.params.id } });
  if (!post || post.kind !== "post" || post.uploadedById !== req.user.id) {
    return res.status(404).json({ message: "Post not found." });
  }
  const updated = await prisma.event.update({
    where: { id: post.id },
    data: { visibility: parsed.data.visibility },
    include: eventInclude,
  });
  return res.json(serializeEvent(updated, req));
});

router.post("/", requireAuth, (req, res, next) => {
  upload.single("media")(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({ message: `File too large. The limit is ${MAX_UPLOAD_MB} MB.` });
        }
        return res.status(400).json({ message: err.message || "Upload rejected." });
      }
      return res.status(400).json({
        message: err.message || "Upload rejected.",
      });
    }
    next();
  });
}, async (req, res) => {
  const parsed = createEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid event payload." });
  }

  if (!req.file) {
    return res.status(400).json({ message: "Media file is required." });
  }

  if (!mimeMatchesDeclaredMediaType(parsed.data.mediaType, req.file.mimetype)) {
    return res.status(400).json({
      message:
        parsed.data.mediaType === "photo"
          ? "Photo events require an image file."
          : "Video events require a video file.",
    });
  }

  let parent = null;
  if (parsed.data.parentEventId) {
    parent = await prisma.event.findUnique({ where: { id: parsed.data.parentEventId } });
    if (!parent || parent.kind !== "event") {
      return res.status(404).json({ message: "Parent event not found." });
    }
    // Stories can be written about an event any time; posts only while it is live.
    if (parsed.data.kind !== "story" && !isLive(parent)) {
      return res.status(400).json({
        message:
          deriveEventStatus(parent) === "upcoming"
            ? "This event hasn't started yet. Posts and stories open on the event day."
            : "This event has ended, so posts are closed. You can still write a story about it.",
      });
    }
  }
  const kind = parsed.data.kind || (parent ? "post" : "event");
  // Stories stand on their own (an event link is optional); posts always belong to an event.
  if (kind === "post" && !parent) {
    return res.status(400).json({ message: "Choose the event this post belongs to." });
  }
  const isVideo = parsed.data.mediaType === "video";
  const unlimited = req.user.role === "super_admin";
  const limits = await getLimits();
  if (kind === "post" && !unlimited) {
    const used = await prisma.event.count({ where: { parentEventId: parent.id, uploadedById: req.user.id, kind } });
    if (used >= limits.posts) {
      return res.status(400).json({
        message: `You've reached the limit of ${limits.posts} ${limits.posts === 1 ? "post" : "posts"} for this event.`,
      });
    }
  }
  if (kind === "story" && !unlimited) {
    const used = await prisma.event.count({ where: { uploadedById: req.user.id, kind: "story", createdAt: { gte: startOfMonthIst() } } });
    if (used >= limits.stories) {
      return res.status(400).json({
        message: `You've reached the limit of ${limits.stories} ${limits.stories === 1 ? "story" : "stories"} this month. You can write more from the 1st.`,
      });
    }
  }
  if (kind === "post" && isVideo && !unlimited) {
    const usedVideos = await prisma.event.count({
      where: { parentEventId: parent.id, uploadedById: req.user.id, kind: "post", mediaType: "video" },
    });
    if (usedVideos >= limits.videos) {
      return res.status(400).json({
        message:
          limits.videos === 0
            ? "Video posts are turned off. Share a photo instead."
            : `You've reached the limit of ${limits.videos} video ${limits.videos === 1 ? "post" : "posts"} for this event. You can still share photos.`,
      });
    }
  }
  if (isVideo && !unlimited) {
    // Trust the file over the phone: read the length from MP4/MOV headers, fall back to the reported value.
    const seconds = mp4DurationSeconds(req.file.buffer) ?? parsed.data.durationSeconds ?? null;
    if (seconds === null) {
      return res.status(400).json({ message: "Couldn't read this video's length. Try recording it again, or use an MP4/MOV file." });
    }
    // One second of slack: cameras often stop a few frames past the limit.
    if (seconds > limits.videoSeconds + 1) {
      return res.status(400).json({
        message: `Videos can be at most ${formatSeconds(limits.videoSeconds)} long; this one is ${formatSeconds(Math.round(seconds))}. Trim it and try again.`,
      });
    }
  }
  const neededPermission = kind === "event" ? "create_event" : kind === "story" ? "add_story" : "add_post";
  if (!hasPermission(req.user, neededPermission)) {
    return res.status(403).json({
      message:
        kind === "event"
          ? "Only Special Access and Super Admin users can create events. Add a post or story to an existing event instead."
          : "You don't have access to do this.",
    });
  }
  const typeId = parsed.data.typeId || parent?.typeId || null;
  // A story without an event is dated the day it is written.
  const eventDateRaw =
    parsed.data.eventDate || (parent ? parent.eventDate.toISOString().slice(0, 10) : kind === "story" ? todayIst() : null);
  const endDateRaw = parsed.data.endDate || (parent?.endDate ? parent.endDate.toISOString().slice(0, 10) : null);
  if (endDateRaw && eventDateRaw && endDateRaw < eventDateRaw) {
    return res.status(400).json({ message: "The end date can't be before the start date." });
  }
  const title = parsed.data.title?.trim() || null;
  if (!eventDateRaw) {
    return res.status(400).json({ message: "Select an event date." });
  }
  if (kind !== "post" && !title) {
    return res.status(400).json({ message: "Add a title." });
  }
  if (kind === "event") {
    const duplicate = await findDuplicateEvent({ title, start: eventDateRaw, end: endDateRaw });
    if (duplicate) {
      return res.status(409).json({ message: duplicateMessage(duplicate), code: "duplicate_event", eventId: duplicate.id });
    }
  }

  if (typeId) {
    const typeExists = await prisma.eventType.findUnique({ where: { id: typeId } });
    if (!typeExists) {
      return res.status(404).json({ message: "Selected event type does not exist." });
    }
  }

  let costCenter = null;
  if (parsed.data.costCenterId) {
    costCenter = await prisma.costCenter.findUnique({
      where: { id: parsed.data.costCenterId },
    });
    if (!costCenter) {
      return res.status(404).json({ message: "Selected cost center does not exist." });
    }
    if (!costCenter.cityId && !parsed.data.cityId) {
      return res.status(400).json({
        message: "Selected cost center has no mapped city. Only Finance cost centers with a valid city are allowed.",
      });
    }
  }

  if (parsed.data.cityId) {
    const city = await prisma.city.findUnique({ where: { id: parsed.data.cityId } });
    if (!city) {
      return res.status(404).json({ message: "Selected city does not exist." });
    }
  }

  const publicBase = resolvePublicBaseUrl(req);

  const media = await optimizeImage({
    buffer: req.file.buffer,
    mimeType: req.file.mimetype || "application/octet-stream",
    originalName: req.file.originalname,
  });

  let uploadedFile;
  try {
    uploadedFile = await uploadEventMedia({
      buffer: media.buffer,
      originalName: media.originalName,
      mimeType: media.mimeType,
      publicBaseUrl: publicBase,
    });
  } catch (err) {
    if (err.code === "S3_NOT_CONFIGURED") {
      return res.status(503).json({
        message: "S3 storage is not configured. Set S3_BUCKET and S3_REGION, and either attach an IAM role to the server or set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.",
      });
    }
    if (err.code === "DRIVE_NOT_CONFIGURED") {
      return res.status(503).json({
        message:
          "Google Drive is not configured. Set MEDIA_STORAGE=local for disk-only uploads, or configure GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY, and GOOGLE_DRIVE_FOLDER_ID (a folder in a Shared Drive).",
      });
    }
    throw err;
  }

  const nextEvent = await prisma.event.create({
    data: {
      title,
      caption: parsed.data.caption.trim(),
      typeId,
      kind,
      visibility: kind === "post" && parsed.data.visibility === "private" ? "private" : "public",
      parentEventId: parent ? parent.id : null,
      body: parsed.data.body?.trim() || null,
      // Events and stories are published as soon as they are created; only posts go through review.
      ...(kind === "event" || kind === "story" ? { reviewStatus: "approved", approvedForGallery: true, reviewedAt: new Date() } : {}),
      costCenterId: costCenter ? costCenter.id : parent?.costCenterId ?? null,
      eventDate: new Date(`${eventDateRaw}T00:00:00.000Z`),
      endDate: endDateRaw ? new Date(`${endDateRaw}T00:00:00.000Z`) : null,
      cityId: parsed.data.cityId || costCenter?.cityId || parent?.cityId || null,
      location: parsed.data.location?.trim() || parent?.location || null,
      eventStatus: deriveEventStatus({ eventDate: `${eventDateRaw}T00:00:00.000Z`, endDate: endDateRaw ? `${endDateRaw}T00:00:00.000Z` : null }),
      mediaType: parsed.data.mediaType,
      mediaUrl: uploadedFile.mediaUrl,
      mediaDriveFileId: uploadedFile.fileId,
      originalName: req.file.originalname,
      uploadedById: req.user.id,
      uploadedByName: req.user.name,
    },
    include: eventInclude,
  });

  return res.status(201).json(serializeEvent(nextEvent, req));
});

module.exports = router;
