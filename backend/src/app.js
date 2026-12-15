const path = require("path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const authRoutes = require("./routes/auth.routes");
const aiRoutes = require("./routes/ai.routes");
const eventTypeRoutes = require("./routes/types.routes");
const eventRoutes = require("./routes/events.routes");
const cityRoutes = require("./routes/cities.routes");
const costCenterRoutes = require("./routes/costCenters.routes");
const donorRoutes = require("./routes/donors.routes");
const calendarRoutes = require("./routes/calendar.routes");
const googleCalendarRoutes = require("./routes/googleCalendar.routes");
const notificationRoutes = require("./routes/notifications.routes");
const adminRoutes = require("./routes/admin.routes");
const accessRoutes = require("./routes/access.routes");
const settingsRoutes = require("./routes/settings.routes");
const appVersionRoutes = require("./routes/appVersion.routes");
const rateLimit = require("express-rate-limit");
const { corsOptions } = require("./lib/corsOptions");
const prisma = require("./lib/prisma");
const { getAllowedGoogleClientIds } = require("./services/googleAuth");
const { isS3Configured, s3UrlForFileName } = require("./services/s3MediaStorage");
const { isDriveFullyConfigured, streamDriveFile } = require("./services/drive");

const app = express();
// Behind proxies the real client IP is in X-Forwarded-For (needed for rate limiting).
// TRUST_PROXY = number of proxy hops in front of this app (Vercel: 1; load balancer + nginx: 2).
const trustProxyHops = Number(process.env.TRUST_PROXY);
app.set("trust proxy", Number.isInteger(trustProxyHops) && trustProxyHops >= 0 ? trustProxyHops : 1);

app.use(
  helmet({
    crossOriginResourcePolicy: false,
    // OAuth popup on web needs same-origin-allow-popups so window.close() works after Google redirect.
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  })
);
app.use(cors(corsOptions));
app.use(morgan("dev"));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "capture-akanksha-backend" });
});

app.get("/health/ready", async (_req, res) => {
  const googleClientIds = getAllowedGoogleClientIds();
  const checks = {
    googleOAuthConfigured: googleClientIds.length > 0,
    databaseUrlConfigured: Boolean(process.env.DATABASE_URL),
    jwtSecretConfigured: Boolean(
      process.env.JWT_SECRET && process.env.JWT_SECRET !== "replace_with_long_random_secret"
    ),
  };

  let database = "ok";
  let databaseHint = null;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    database = "error";
    const message = String(error?.message || "");
    if (/can't reach database server|econnrefused|etimedout|enotfound/i.test(message)) {
      databaseHint =
        "Cannot reach MySQL host. For AWS RDS: enable Public access, open security group port 3306 to Vercel (0.0.0.0/0 for testing), and verify DB_HOST.";
    } else if (/access denied|p1010/i.test(message)) {
      databaseHint = "MySQL credentials rejected. Check DB_USER, DB_PASSWORD, and DATABASE_URL on Vercel.";
    } else if (/does not exist|unknown database/i.test(message)) {
      databaseHint = "Database name not found on server. Check DB_NAME and run prisma db push against RDS.";
    } else if (/ssl|tls|certificate/i.test(message)) {
      databaseHint = "SSL/TLS required. RDS URLs should include ?sslaccept=strict (auto-added for amazonaws.com hosts).";
    } else {
      databaseHint = "Database connection failed. Check Vercel env vars and RDS network rules.";
    }
  }

  const ok =
    checks.googleOAuthConfigured &&
    checks.databaseUrlConfigured &&
    checks.jwtSecretConfigured &&
    database === "ok";

  res.status(ok ? 200 : 503).json({
    ok,
    service: "capture-akanksha-backend",
    checks: { ...checks, database, ...(databaseHint ? { databaseHint } : {}) },
  });
});

app.get("/health/db", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      ok: true,
      live: true,
      database: "connected",
      service: "capture-akanksha-backend",
    });
  } catch (error) {
    res.status(503).json({
      ok: false,
      live: true,
      database: "disconnected",
      service: "capture-akanksha-backend",
      message: "Database connectivity check failed.",
      error: String(error?.message || "Unknown database error"),
    });
  }
});

const uploadsDir = path.join(__dirname, "..", "uploads");
// Files still on this server's disk are served directly; anything else is looked up in S3.
app.get("/media/drive/:fileId", async (req, res, next) => {
  if (!isDriveFullyConfigured()) return res.status(404).end();
  try {
    await streamDriveFile(req.params.fileId, req, res);
  } catch (error) {
    next(error);
  }
});
app.use("/media", express.static(uploadsDir));
app.get("/media/:fileName", async (req, res, next) => {
  if (!isS3Configured()) return next();
  try {
    const { url, maxAgeSeconds } = await s3UrlForFileName(req.params.fileName);
    res.set("Cache-Control", `private, max-age=${maxAgeSeconds}`);
    return res.redirect(302, url);
  } catch (error) {
    return next(error);
  }
});

// Sign-in attempts: 30 per 15 minutes per IP.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT) || 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many attempts. Try again in a few minutes." },
});
app.use("/api/auth/google", authLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/types", eventTypeRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/cities", cityRoutes);
app.use("/api/cost-centers", costCenterRoutes);
app.use("/api/donors", donorRoutes);
app.use("/api/calendar/google", googleCalendarRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/access", accessRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/app-version", appVersionRoutes);

app.use((err, _req, res, _next) => {
  // Client mistakes (malformed JSON, oversized body, ...) are 4xx, not server errors.
  if (err && Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ message: err.type === "entity.parse.failed" ? "Request body is not valid JSON." : "Bad request." });
  }
  console.error(err);
  res.status(500).json({ message: "Unexpected server error." });
});

module.exports = app;
