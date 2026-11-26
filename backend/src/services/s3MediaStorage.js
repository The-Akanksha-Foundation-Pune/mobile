const crypto = require("crypto");
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const { extensionForMimeType } = require("../lib/allowedMedia");

// S3_* names, not AWS_*, so the settings also work on hosts that reserve AWS_* (e.g. Vercel).
// On EC2, leave S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY unset and attach an IAM role to the
// instance: the SDK then picks up the role's short-lived credentials on its own.
const SIGNED_URL_TTL_SECONDS = 60 * 60;

let client = null;

function s3Config() {
  return {
    bucket: (process.env.S3_BUCKET || "").trim(),
    region: (process.env.S3_REGION || "ap-south-1").trim(),
    accessKeyId: (process.env.S3_ACCESS_KEY_ID || "").trim(),
    secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY || "").trim(),
    // Optional: an S3-compatible endpoint (MinIO, Cloudflare R2). Leave unset for AWS.
    endpoint: (process.env.S3_ENDPOINT || "").trim(),
    // Folder inside the bucket; uploads land at <prefix><file name>.
    prefix: (process.env.S3_PREFIX ?? "media/").trim(),
    // Optional: public base (CloudFront or a public bucket). Unset = private bucket, signed links.
    publicBaseUrl: (process.env.S3_PUBLIC_BASE_URL || "").trim().replace(/\/$/, ""),
  };
}

function isS3Configured() {
  const cfg = s3Config();
  if (!cfg.bucket) return false;
  // Keys are optional (instance role), but half a pair is a typo, not a choice.
  return Boolean(cfg.accessKeyId) === Boolean(cfg.secretAccessKey);
}

function getClient() {
  if (client) return client;
  const cfg = s3Config();
  client = new S3Client({
    region: cfg.region,
    ...(cfg.accessKeyId ? { credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey } } : {}),
    ...(cfg.endpoint ? { endpoint: cfg.endpoint, forcePathStyle: true } : {}),
  });
  return client;
}

function keyForFileName(fileName) {
  return `${s3Config().prefix}${fileName}`;
}

/** Uploads one file. The database keeps the same /media/<name> link as disk storage, so the
 *  /media route can find the file in either place and old records need no rewrite. */
async function saveS3Media({ buffer, mimeType }) {
  const id = crypto.randomBytes(12).toString("hex");
  const ext = extensionForMimeType(mimeType) || ".bin";
  const fileName = `${Date.now()}-${id}${ext}`;
  const key = keyForFileName(fileName);
  await putS3Object({ key, buffer, mimeType });
  return {
    fileId: `s3:${key}`,
    mediaUrl: `/media/${encodeURIComponent(fileName)}`,
  };
}

async function putS3Object({ key, buffer, mimeType }) {
  await getClient().send(
    new PutObjectCommand({
      Bucket: s3Config().bucket,
      Key: key,
      Body: buffer,
      ContentType: mimeType || "application/octet-stream",
      // File names are unique per upload, so the content never changes.
      CacheControl: "public, max-age=31536000, immutable",
    })
  );
}

async function s3ObjectExists(key) {
  try {
    await getClient().send(new HeadObjectCommand({ Bucket: s3Config().bucket, Key: key }));
    return true;
  } catch (error) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === "NotFound") return false;
    throw error;
  }
}

/** Where the browser should fetch a stored file: the public base when set, else a signed link. */
async function s3UrlForFileName(fileName) {
  const cfg = s3Config();
  const key = keyForFileName(fileName);
  if (cfg.publicBaseUrl) {
    return { url: `${cfg.publicBaseUrl}/${key.split("/").map(encodeURIComponent).join("/")}`, maxAgeSeconds: 86400 };
  }
  const url = await getSignedUrl(getClient(), new GetObjectCommand({ Bucket: cfg.bucket, Key: key }), {
    expiresIn: SIGNED_URL_TTL_SECONDS,
  });
  // Let clients reuse the redirect for a while, but well before the signed link expires.
  return { url, maxAgeSeconds: Math.floor(SIGNED_URL_TTL_SECONDS / 2) };
}

module.exports = {
  isS3Configured,
  saveS3Media,
  putS3Object,
  s3ObjectExists,
  s3UrlForFileName,
  keyForFileName,
};
