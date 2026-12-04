const m = require("../../src/lib/allowedMedia");
const { resolveMediaUrlForClient } = require("../../src/lib/resolveMediaUrl");
const { isPrivateLanHost, isLoopbackHost } = require("../../src/lib/mediaHost");
const { resolvePublicBaseUrl } = require("../../src/lib/publicApiBase");

describe("allowedMedia", () => {
  test("allowlist", () => {
    expect(m.isAllowedMediaMime("image/jpeg")).toBe(true);
    expect(m.isAllowedMediaMime("IMAGE/PNG; charset=x")).toBe(true);
    expect(m.isAllowedMediaMime("image/svg+xml")).toBe(false); // SVG = stored XSS vector
    expect(m.isAllowedMediaMime("text/html")).toBe(false);
    expect(m.isAllowedMediaMime("application/x-msdownload")).toBe(false);
    expect(m.isAllowedMediaMime(undefined)).toBe(false);
  });
  test("extension comes from MIME, never filename", () => {
    expect(m.extensionForMimeType("image/png")).toBe(".png");
    expect(m.extensionForMimeType("text/html")).toBeNull();
  });
  test("declared type must match", () => {
    expect(m.mimeMatchesDeclaredMediaType("photo", "image/png")).toBe(true);
    expect(m.mimeMatchesDeclaredMediaType("photo", "video/mp4")).toBe(false);
    expect(m.mimeMatchesDeclaredMediaType("video", "video/mp4")).toBe(true);
    expect(m.mimeMatchesDeclaredMediaType("audio", "audio/mp3")).toBe(false);
    expect(m.mimeMatchesDeclaredMediaType("photo", "")).toBe(false);
  });
});

describe("media urls", () => {
  const req = { get: () => "api.example.com", protocol: "https" };
  const old = process.env.PUBLIC_API_BASE_URL;
  beforeAll(() => { delete process.env.PUBLIC_API_BASE_URL; });
  afterAll(() => { process.env.PUBLIC_API_BASE_URL = old; });
  test("base url from request host", () => expect(resolvePublicBaseUrl(req)).toBe("https://api.example.com"));
  test("base url fallback", () => expect(resolvePublicBaseUrl({})).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/));
  test("relative /media paths are made absolute", () =>
    expect(resolveMediaUrlForClient(req, "/media/a.jpg")).toBe("https://api.example.com/media/a.jpg"));
  test("LAN hosts are rewritten, public hosts untouched", () => {
    expect(resolveMediaUrlForClient(req, "http://192.168.1.5:4000/media/a.jpg")).toBe("https://api.example.com/media/a.jpg");
    expect(resolveMediaUrlForClient(req, "https://cdn.example.org/a.jpg")).toBe("https://cdn.example.org/a.jpg");
    expect(resolveMediaUrlForClient(req, "")).toBe("");
    expect(resolveMediaUrlForClient(req, "not a url")).toBe("not a url");
  });
  test("private host detection", () => {
    expect(isPrivateLanHost("10.0.0.1")).toBe(true);
    expect(isPrivateLanHost("172.16.0.1")).toBe(true);
    expect(isPrivateLanHost("172.32.0.1")).toBe(false);
    expect(isPrivateLanHost("8.8.8.8")).toBe(false);
    expect(isPrivateLanHost("example.com")).toBe(false);
    expect(isLoopbackHost("localhost")).toBe(true);
  });
});
