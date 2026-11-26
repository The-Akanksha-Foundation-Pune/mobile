const { uploadToGoogleDrive, isDriveFullyConfigured } = require("./drive");
const { saveLocalMedia } = require("./localMediaStorage");
const { isS3Configured, saveS3Media } = require("./s3MediaStorage");

let warnedAutoLocal = false;

function mediaStorageMode() {
  const m = String(process.env.MEDIA_STORAGE || "auto").toLowerCase();
  if (m === "google" || m === "drive") {
    return "google";
  }
  if (m === "local") {
    return "local";
  }
  if (m === "s3") {
    return "s3";
  }
  return "auto";
}

async function uploadEventMedia({ buffer, originalName, mimeType, publicBaseUrl }) {
  const mode = mediaStorageMode();

  if (mode === "local") {
    return saveLocalMedia({ buffer, mimeType, publicBaseUrl });
  }

  if (mode === "s3") {
    if (!isS3Configured()) {
      throw Object.assign(new Error("S3 not configured"), { code: "S3_NOT_CONFIGURED" });
    }
    return saveS3Media({ buffer, mimeType });
  }

  if (mode === "google") {
    if (!isDriveFullyConfigured()) {
      throw Object.assign(new Error("Drive not configured"), { code: "DRIVE_NOT_CONFIGURED" });
    }
    return uploadToGoogleDrive({ buffer, originalName, mimeType });
  }

  if (isS3Configured()) {
    return saveS3Media({ buffer, mimeType });
  }

  if (isDriveFullyConfigured()) {
    return uploadToGoogleDrive({ buffer, originalName, mimeType });
  }

  if (!warnedAutoLocal) {
    console.warn(
      "MEDIA_STORAGE=auto: neither S3 nor Google Drive is configured; saving uploads under backend/uploads. Set the S3_* env vars for production (see .env.example), or set MEDIA_STORAGE=local."
    );
    warnedAutoLocal = true;
  }

  return saveLocalMedia({ buffer, mimeType, publicBaseUrl });
}

module.exports = {
  uploadEventMedia,
};
