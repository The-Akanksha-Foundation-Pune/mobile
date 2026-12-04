const { Readable } = require("stream");
const { google } = require("googleapis");

function getGooglePrivateKey() {
  const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "";
  const trimmed = rawKey.trim();
  const unquoted =
    trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1).trim() : trimmed;
  const normalized = unquoted.replace(/\\n/g, "\n");

  if (!normalized) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is not configured.");
  }

  const looksLikePem =
    normalized.includes("-----BEGIN PRIVATE KEY-----") &&
    normalized.includes("-----END PRIVATE KEY-----");
  const stillPlaceholder = normalized.includes("\n...\n");

  if (!looksLikePem || stillPlaceholder) {
    throw new Error(
      "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is invalid. Set the full service account private key PEM in backend .env (replace literal \\n with new lines or keep escaped \\n)."
    );
  }

  return normalized;
}

/** Uploads go through a real account's login when a refresh token is saved (see
 *  npm run drive:connect); otherwise through the service account, which only works for a
 *  folder in a Shared Drive because service accounts have no storage of their own. */
function hasUserDriveLogin() {
  return Boolean(
    process.env.GOOGLE_DRIVE_REFRESH_TOKEN &&
      (process.env.GOOGLE_WEB_CLIENT_ID || process.env.GOOGLE_CLIENT_ID) &&
      process.env.GOOGLE_CLIENT_SECRET
  );
}

function isDriveFullyConfigured() {
  if (!process.env.GOOGLE_DRIVE_FOLDER_ID) {
    return false;
  }
  if (hasUserDriveLogin()) {
    return true;
  }
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL) {
    return false;
  }
  try {
    getGooglePrivateKey();
    return true;
  } catch {
    return false;
  }
}

let driveClient = null;

function getDriveClient() {
  if (driveClient) return driveClient;
  let auth;
  if (hasUserDriveLogin()) {
    auth = new google.auth.OAuth2(
      process.env.GOOGLE_WEB_CLIENT_ID || process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET
    );
    auth.setCredentials({ refresh_token: process.env.GOOGLE_DRIVE_REFRESH_TOKEN });
  } else {
    auth = new google.auth.JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: getGooglePrivateKey(),
      // Full drive scope: drive.file cannot see a folder this app did not create itself.
      scopes: ["https://www.googleapis.com/auth/drive"],
    });
  }
  driveClient = google.drive({ version: "v3", auth });
  return driveClient;
}

async function uploadToGoogleDrive({ buffer, originalName, mimeType }) {
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!folderId) {
    throw new Error("GOOGLE_DRIVE_FOLDER_ID is not configured.");
  }

  const drive = getDriveClient();
  const safeName = `${Date.now()}-${originalName.replace(/\s+/g, "_")}`;

  const createdFile = await drive.files.create({
    requestBody: {
      name: safeName,
      parents: [folderId],
    },
    media: {
      mimeType,
      body: Readable.from(buffer),
    },
    fields: "id",
    supportsAllDrives: true,
  });

  if (!createdFile.data.id) {
    throw new Error("Google Drive upload failed to return file id.");
  }

  // Files stay private. The app loads them through /media/drive/<id>, which streams them
  // with the same login (Drive's own links don't work in <img>).
  return {
    fileId: createdFile.data.id,
    mediaUrl: `/media/drive/${encodeURIComponent(createdFile.data.id)}`,
  };
}

const DRIVE_ID_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;

/** Streams one Drive file to the response, passing through Range requests so video can seek. */
async function streamDriveFile(fileId, req, res) {
  if (!DRIVE_ID_PATTERN.test(fileId)) {
    return res.status(404).end();
  }
  const drive = getDriveClient();
  let upstream;
  try {
    upstream = await drive.files.get(
      { fileId, alt: "media", supportsAllDrives: true },
      { responseType: "stream", headers: req.headers.range ? { Range: req.headers.range } : {} }
    );
  } catch (error) {
    const status = error?.code || error?.response?.status;
    if (status === 404 || status === 403) return res.status(404).end();
    if (status === 416) return res.status(416).end();
    throw error;
  }
  res.status(upstream.status === 206 ? 206 : 200);
  for (const header of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
    // Newer googleapis returns a fetch Headers object; older ones a plain object.
    const value = typeof upstream.headers?.get === "function" ? upstream.headers.get(header) : upstream.headers?.[header];
    if (value) res.set(header, value);
  }
  // Drive file ids never point at different content, so clients may cache for a long time.
  res.set("Cache-Control", "private, max-age=86400");
  upstream.data.on("error", () => res.destroy());
  upstream.data.pipe(res);
}

module.exports = {
  uploadToGoogleDrive,
  isDriveFullyConfigured,
  streamDriveFile,
};
