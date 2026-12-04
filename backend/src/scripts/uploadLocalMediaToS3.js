/**
 * Copies files from backend/uploads into the S3 bucket under the same names, so existing
 * /media/<name> links keep working once the server serves media from S3.
 * Skips files already in the bucket. Pass --update-db to also repoint each event's stored
 * file id from local:<name> to s3:<key> (the mediaUrl stays the same either way).
 *
 *   npm run media:upload-local-to-s3 -- [--dry-run] [--update-db]
 */
require("../lib/env");
const fs = require("fs/promises");
const path = require("path");
const { isS3Configured, putS3Object, s3ObjectExists, keyForFileName } = require("../services/s3MediaStorage");
const { mimeTypeForExtension } = require("../lib/allowedMedia");

const UPLOAD_DIR = path.join(__dirname, "..", "..", "uploads");
const dryRun = process.argv.includes("--dry-run");
const updateDb = process.argv.includes("--update-db");

async function main() {
  if (!isS3Configured()) {
    throw new Error("Set S3_BUCKET and S3_REGION first (plus S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY unless an IAM role provides access).");
  }
  const entries = await fs.readdir(UPLOAD_DIR, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => e.name);
  let uploaded = 0;
  let skipped = 0;
  for (const name of files) {
    const key = keyForFileName(name);
    if (await s3ObjectExists(key)) {
      skipped += 1;
      continue;
    }
    if (dryRun) {
      console.log(`would upload ${name} -> ${key}`);
    } else {
      const buffer = await fs.readFile(path.join(UPLOAD_DIR, name));
      await putS3Object({ key, buffer, mimeType: mimeTypeForExtension(path.extname(name)) });
      console.log(`uploaded ${name} -> ${key}`);
    }
    uploaded += 1;
  }
  console.log(`${dryRun ? "Dry run: " : ""}${uploaded} to upload, ${skipped} already in the bucket, ${files.length} local files.`);

  if (updateDb && !dryRun) {
    const prisma = require("../lib/prisma");
    try {
      let repointed = 0;
      for (const name of files) {
        const { count } = await prisma.event.updateMany({
          where: { mediaDriveFileId: `local:${name}` },
          data: { mediaDriveFileId: `s3:${keyForFileName(name)}` },
        });
        repointed += count;
      }
      console.log(`Repointed ${repointed} event file ids to S3.`);
    } finally {
      await prisma.$disconnect();
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
