/**
 * Reads a video's length from MP4 / MOV / M4V files (the ISO base media format phones record in)
 * by finding the movie header box: moov > mvhd. Returns seconds, or null when the file isn't
 * that format or the header can't be found (e.g. WebM), so callers can fall back.
 */
function readBoxHeader(buffer, offset) {
  if (offset + 8 > buffer.length) return null;
  let size = buffer.readUInt32BE(offset);
  const type = buffer.toString("latin1", offset + 4, offset + 8);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > buffer.length) return null;
    size = Number(buffer.readBigUInt64BE(offset + 8));
    headerSize = 16;
  } else if (size === 0) {
    size = buffer.length - offset; // box runs to the end of the file
  }
  if (size < headerSize) return null;
  return { type, size, headerSize };
}

function findBox(buffer, start, end, wanted) {
  let offset = start;
  while (offset < end) {
    const box = readBoxHeader(buffer, offset);
    if (!box) return null;
    if (box.type === wanted) return { start: offset + box.headerSize, end: Math.min(offset + box.size, end) };
    offset += box.size;
  }
  return null;
}

function mp4DurationSeconds(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return null;
  const moov = findBox(buffer, 0, buffer.length, "moov");
  if (!moov) return null;
  const mvhd = findBox(buffer, moov.start, moov.end, "mvhd");
  if (!mvhd || mvhd.end - mvhd.start < 20) return null;
  const version = buffer.readUInt8(mvhd.start);
  let timescale;
  let duration;
  if (version === 1) {
    if (mvhd.end - mvhd.start < 32) return null;
    timescale = buffer.readUInt32BE(mvhd.start + 20);
    duration = Number(buffer.readBigUInt64BE(mvhd.start + 24));
  } else {
    timescale = buffer.readUInt32BE(mvhd.start + 12);
    duration = buffer.readUInt32BE(mvhd.start + 16);
  }
  if (!timescale) return null;
  return duration / timescale;
}

module.exports = { mp4DurationSeconds };
