// Integration tests: real Express app + real Prisma against the LOCAL capture_qa_test database.
const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../../src/app");
const prisma = require("../../src/lib/prisma");

const ROLES = ["user", "donor", "special", "super_admin"];
const users = {};
const tok = (u) => jwt.sign({ sub: u.id }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (role) => ({ Authorization: `Bearer ${tok(users[role])}` });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let event, livePost, privPost, city;

const day = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

beforeAll(async () => {
  await prisma.event.deleteMany({});
  await prisma.user.deleteMany({ where: { email: { endsWith: "@qa.test" } } });
  for (const r of ROLES) {
    users[r] = await prisma.user.create({ data: { email: `${r}@qa.test`, name: `QA ${r}`, role: r, googleSub: `qa-${r}` } });
  }
  users.other = await prisma.user.create({ data: { email: "other@qa.test", name: "Other", role: "user", googleSub: "qa-other" } });
  city = await prisma.city.upsert({ where: { name: "QA City" }, update: {}, create: { name: "QA City" } });
  const base = { mediaType: "photo", mediaUrl: "x", mediaDriveFileId: "x", originalName: "x.png", caption: "c" };
  event = await prisma.event.create({ data: { ...base, title: "Annual Day", kind: "event", eventDate: new Date(day(-1) + "T00:00:00Z"), endDate: new Date(day(1) + "T00:00:00Z"), cityId: city.id, reviewStatus: "approved", uploadedById: users.special.id, notes: "SECRET-NOTE" } });
  livePost = await prisma.event.create({ data: { ...base, title: null, kind: "post", parentEventId: event.id, eventDate: event.eventDate, uploadedById: users.user.id } });
  privPost = await prisma.event.create({ data: { ...base, kind: "post", visibility: "private", parentEventId: event.id, eventDate: event.eventDate, uploadedById: users.user.id } });
});
afterAll(async () => { await prisma.$disconnect(); });

describe("auth", () => {
  test.each([
    ["GET", "/api/events"], ["GET", "/api/auth/me"], ["GET", "/api/admin/events"], ["GET", "/api/access/users"],
    ["GET", "/api/settings"], ["PATCH", "/api/events/x"], ["GET", "/api/calendar/google/status"],
  ])("%s %s -> 401 without token", async (m, p) => {
    const r = await request(app)[m.toLowerCase()](p);
    expect(r.status).toBe(401);
  });
  test("garbage / expired / wrong-secret tokens -> 401", async () => {
    for (const t of ["abc", jwt.sign({ sub: users.user.id }, "wrong"), jwt.sign({ sub: users.user.id }, process.env.JWT_SECRET, { expiresIn: -10 })]) {
      expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${t}`)).status).toBe(401);
    }
  });
  test("token for deleted user -> 401", async () => {
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${jwt.sign({ sub: "nope" }, process.env.JWT_SECRET)}`)).status).toBe(401);
  });
  test("alg:none token rejected", async () => {
    const h = Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url");
    const p = Buffer.from(JSON.stringify({ sub: users.super_admin.id })).toString("base64url");
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${h}.${p}.`)).status).toBe(401);
  });
  test("password login disabled", async () => {
    expect([404, 405, 410, 400, 401, 403]).toContain((await request(app).post("/api/auth/login").send({ email: "a", password: "b" })).status);
  });
});

// endpoint, method, allowed roles
const MATRIX = [
  ["GET", "/api/admin/events", ["donor", "special", "super_admin"]],
  ["POST", "/api/admin/events/bulk-review", ["donor", "special", "super_admin"], { eventIds: ["nope"], status: "approved" }],
  ["GET", "/api/access/users", ["super_admin"]],
  ["GET", "/api/access/roles", ["super_admin"]],
  ["POST", "/api/access/users", ["super_admin"], { email: "bad" }],
  ["GET", "/api/cities/all", ["super_admin"]],
  ["GET", "/api/cost-centers/all", ["super_admin"]],
  ["GET", "/api/donors", ["super_admin"]],
  ["PATCH", "/api/settings/limits", ["super_admin"], { posts: "bad" }],
  ["POST", "/api/types", ["super_admin"], {}],
  ["GET", "/api/notifications/history", ["donor", "special", "super_admin"]],
  ["GET", "/api/calendar/google/status", ["special", "super_admin"]],
  ["GET", "/api/calendar/all", ["super_admin"]],
  ["PATCH", "/api/events/does-not-exist", ["donor", "special", "super_admin"], { title: "x" }],
];
describe("role x endpoint matrix (403 for disallowed roles, not-403 for allowed)", () => {
  for (const [m, p, allowed, body] of MATRIX) {
    for (const r of ROLES) {
      test(`${m} ${p} as ${r}`, async () => {
        const res = await request(app)[m.toLowerCase()](p).set(as(r)).send(body || {});
        if (allowed.includes(r)) expect(res.status).not.toBe(403);
        else expect(res.status).toBe(403);
        expect(res.status).toBeLessThan(500);
      });
    }
  }
});

describe("privilege escalation", () => {
  test("normal user cannot grant self a role", async () => {
    expect((await request(app).patch(`/api/access/users/${users.user.id}/role`).set(as("user")).send({ role: "super_admin" })).status).toBe(403);
  });
  test("normal user cannot grant self edit rights", async () => {
    expect((await request(app).patch(`/api/access/users/${users.user.id}/event-editing`).set(as("user")).send({ canEditEvents: true })).status).toBe(403);
  });
  test("PATCH /auth/me cannot change role/canEditEvents (mass assignment)", async () => {
    await request(app).patch("/api/auth/me").set(as("user")).send({ role: "super_admin", canEditEvents: true, email: "x@y.z" });
    const u = await prisma.user.findUnique({ where: { id: users.user.id } });
    expect(u.role).toBe("user");
    expect(u.canEditEvents).toBe(false);
    expect(u.email).toBe("user@qa.test");
  });
  test("normal user cannot create an event (403) ", async () => {
    const r = await request(app).post("/api/events").set(as("user")).field("caption", "c").field("mediaType", "photo").field("title", "T").field("eventDate", day(5)).field("cityId", city.id).attach("media", PNG, "a.png");
    expect(r.status).toBe(403);
  });
  test("donor cannot create an event (403)", async () => {
    const r = await request(app).post("/api/events").set(as("donor")).field("caption", "c").field("mediaType", "photo").field("title", "T2").field("eventDate", day(5)).field("cityId", city.id).attach("media", PNG, "a.png");
    expect(r.status).toBe(403);
  });
  test("canEditEvents grant lets a normal user PATCH events; revoking removes it", async () => {
    await prisma.user.update({ where: { id: users.other.id }, data: { canEditEvents: true } });
    const ok = await request(app).patch(`/api/events/${event.id}`).set({ Authorization: `Bearer ${tok(users.other)}` }).send({ location: "Hall" });
    expect(ok.status).toBe(200);
    await prisma.user.update({ where: { id: users.other.id }, data: { canEditEvents: false } });
    const no = await request(app).patch(`/api/events/${event.id}`).set({ Authorization: `Bearer ${tok(users.other)}` }).send({ location: "Hall" });
    expect(no.status).toBe(403);
  });
  test("last super admin cannot be demoted", async () => {
    await prisma.user.deleteMany({ where: { role: "super_admin", id: { not: users.super_admin.id } } });
    const r = await request(app).patch(`/api/access/users/${users.super_admin.id}/role`).set(as("super_admin")).send({ role: "user" });
    expect(r.status).toBe(400);
  });
});

describe("data exposure / IDOR", () => {
  test("private post hidden from other users (GET /:id)", async () => {
    expect((await request(app).get(`/api/events/${privPost.id}`).set({ Authorization: `Bearer ${tok(users.other)}` })).status).toBe(404);
  });
  test("private post hidden from reviewers/super admin in lists", async () => {
    for (const r of ["donor", "super_admin"]) {
      const a = await request(app).get("/api/events").set(as(r));
      expect(a.body.map((x) => x.id)).not.toContain(privPost.id);
      const b = await request(app).get("/api/admin/events").set(as(r));
      expect(b.body.map((x) => x.id)).not.toContain(privPost.id);
    }
  });
  test("private post visible to author via ?visibility=private", async () => {
    const r = await request(app).get("/api/events?visibility=private").set(as("user"));
    expect(r.body.map((x) => x.id)).toContain(privPost.id);
  });
  test("only the author can flip visibility", async () => {
    expect((await request(app).patch(`/api/events/${livePost.id}/visibility`).set({ Authorization: `Bearer ${tok(users.other)}` }).send({ visibility: "private" })).status).toBe(404);
  });
  test("internal 'notes' hidden from users without edit_event", async () => {
    const r = await request(app).get(`/api/events/${event.id}`).set(as("user"));
    expect(r.body.notes).toBe("");
  });
  test("PII: poster e-mail NOT exposed to ordinary users", async () => {
    const r = await request(app).get(`/api/events/${livePost.id}`).set({ Authorization: `Bearer ${tok(users.other)}` });
    expect(r.body.uploadedByEmail).toBeUndefined(); // EXPECTED: no email leak; see report
  });
  test("pending post by someone else not listed for normal users", async () => {
    const r = await request(app).get("/api/events").set({ Authorization: `Bearer ${tok(users.other)}` });
    expect(r.body.map((x) => x.id)).not.toContain(livePost.id);
  });
});

describe("validation & robustness (must be 4xx, never 5xx)", () => {
  test("invalid ?kind enum", async () => { expect((await request(app).get("/api/events?kind=bogus").set(as("user"))).status).toBeLessThan(500); });
  test("invalid ?date", async () => { expect((await request(app).get("/api/events?date=not-a-date").set(as("user"))).status).toBeLessThan(500); });
  test("invalid ?status", async () => { expect((await request(app).get("/api/events?status=zzz").set(as("user"))).status).toBeLessThan(500); });
  test("PATCH event bad date", async () => { expect((await request(app).patch(`/api/events/${event.id}`).set(as("special")).send({ eventDate: "garbage" })).status).toBeLessThan(500); });
  test("PATCH event end<start -> 400", async () => { expect((await request(app).patch(`/api/events/${event.id}`).set(as("special")).send({ eventDate: "2030-02-02", endDate: "2030-01-01" })).status).toBe(400); });
  test("PATCH event oversize caption -> 400", async () => { expect((await request(app).patch(`/api/events/${event.id}`).set(as("special")).send({ caption: "x".repeat(6000) })).status).toBe(400); });
  test("malformed JSON body -> 4xx", async () => { expect((await request(app).patch("/api/auth/me").set(as("user")).set("Content-Type", "application/json").send("{bad")).status).toBeLessThan(500); });
  test("upload with disallowed mime -> 4xx", async () => {
    const r = await request(app).post("/api/events").set(as("special")).field("caption", "c").field("mediaType", "photo").field("title", "E").field("eventDate", day(9)).field("cityId", city.id).attach("media", Buffer.from("MZ"), { filename: "a.exe", contentType: "application/x-msdownload" });
    expect(r.status).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500);
  });
  test("photo declared but video file -> 400", async () => {
    const r = await request(app).post("/api/events").set(as("special")).field("caption", "c").field("mediaType", "photo").field("title", "E").field("eventDate", day(9)).field("cityId", city.id).attach("media", Buffer.from("x"), { filename: "a.mp4", contentType: "video/mp4" });
    expect(r.status).toBe(400);
  });
  test("duplicate event title+dates -> 409", async () => {
    const r = await request(app).post("/api/events").set(as("special")).field("caption", "c").field("mediaType", "photo").field("title", "annual day!").field("eventDate", day(0)).field("cityId", city.id).attach("media", PNG, "a.png");
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("duplicate_event");
  });
  test("admin PATCH cannot create a duplicate / bad date range (bypass check)", async () => {
    const other = await prisma.event.create({ data: { title: "Other Fest", caption: "c", kind: "event", eventDate: new Date("2031-05-05T00:00:00Z"), mediaType: "photo", mediaUrl: "x", mediaDriveFileId: "x", originalName: "x", uploadedById: users.special.id } });
    const r = await request(app).patch(`/api/admin/events/${other.id}`).set(as("donor")).send({ title: "Annual Day", eventDate: day(0) });
    expect(r.status).toBe(409); // EXPECTED: same duplicate rule as /api/events/:id
  });
  test("bulk-review capped (DoS guard)", async () => {
    const ids = Array.from({ length: 5000 }, (_, i) => `id${i}`);
    expect((await request(app).post("/api/admin/events/bulk-review").set(as("donor")).send({ eventIds: ids, status: "approved" })).status).toBe(400);
  });
  test("notify-donors is idempotent (no duplicate spam)", async () => {
    const cc = await prisma.costCenter.upsert({ where: { code: "QA1" }, update: {}, create: { code: "QA1", name: "QA CC", cityId: city.id } });
    await prisma.donor.create({ data: { name: "D", email: "d@qa.test", costCenterId: cc.id } }).catch(() => {});
    const ev = await prisma.event.create({ data: { title: "Notify me", caption: "c", kind: "event", eventDate: new Date("2032-01-01T00:00:00Z"), mediaType: "photo", mediaUrl: "x", mediaDriveFileId: "x", originalName: "x", costCenterId: cc.id, uploadedById: users.special.id } });
    const a = await request(app).post(`/api/admin/events/${ev.id}/notify-donors`).set(as("donor"));
    const b = await request(app).post(`/api/admin/events/${ev.id}/notify-donors`).set(as("donor"));
    expect(a.status).toBe(201);
    expect(b.status).toBeGreaterThanOrEqual(400); // EXPECTED: second call refused
  });
});

describe("transport / headers", () => {
  test("health", async () => { expect((await request(app).get("/health")).body.ok).toBe(true); });
  test("helmet headers present, no x-powered-by", async () => {
    const r = await request(app).get("/health");
    expect(r.headers["x-powered-by"]).toBeUndefined();
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
  });
  test("CORS is restricted (not wildcard)", async () => {
    const r = await request(app).options("/api/events").set("Origin", "https://evil.example").set("Access-Control-Request-Method", "GET");
    expect(r.headers["access-control-allow-origin"]).not.toBe("*"); // EXPECTED: allow-list
  });
  test("rate limiting on auth endpoint", async () => {
    let limited = false;
    for (let i = 0; i < 40; i++) { const r = await request(app).post("/api/auth/google").send({ idToken: "x" }); if (r.status === 429) { limited = true; break; } }
    expect(limited).toBe(true); // EXPECTED: 429 after N attempts
  });
  test("JWT_SECRET fallback must not exist: token signed with 'dev-secret' is rejected when env secret set", async () => {
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${jwt.sign({ sub: users.super_admin.id }, "dev-secret")}`)).status).toBe(401);
  });
  test("GET /api/events is paginated / bounded", async () => {
    const r = await request(app).get("/api/events").set(as("user"));
    const small = await request(app).get("/api/events?limit=1").set(as("user"));
    expect(small.body.length).toBeLessThanOrEqual(1); // bounded via ?limit (default 500)
  });
});

describe("account deletion", () => {
  test("requires confirmation and auth", async () => {
    expect((await request(app).delete("/api/auth/me")).status).toBe(401);
    expect((await request(app).delete("/api/auth/me").set(as("user")).send({})).status).toBe(400);
  });
  test("deletes the user, keeps public posts as Former member, removes private posts", async () => {
    const victim = await prisma.user.create({ data: { email: "gone@akanksha.org", name: "Gone", googleSub: "sub-gone", role: "user" } });
    const base = { eventDate: new Date(), mediaType: "photo", mediaUrl: "/media/x.jpg", mediaDriveFileId: "f", originalName: "x.jpg", caption: "c", uploadedById: victim.id };
    const pub = await prisma.event.create({ data: { ...base, title: "Public", kind: "post", visibility: "public" } });
    const priv = await prisma.event.create({ data: { ...base, title: "Private", kind: "post", visibility: "private" } });
    const res = await request(app).delete("/api/auth/me").set({ Authorization: `Bearer ${tok(victim)}` }).send({ confirm: "DELETE" });
    expect(res.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: victim.id } })).toBeNull();
    expect(await prisma.event.findUnique({ where: { id: priv.id } })).toBeNull();
    const kept = await prisma.event.findUnique({ where: { id: pub.id }, include: { uploadedBy: true } });
    expect(kept.uploadedBy.email).toBe("deleted-user@deleted.invalid");
    expect(kept.uploadedByName).toBe("Former member");
    expect((await request(app).get("/api/auth/me").set({ Authorization: `Bearer ${tok(victim)}` })).status).toBe(401);
  });
  test("last super admin cannot delete themselves", async () => {
    const res = await request(app).delete("/api/auth/me").set(as("super_admin")).send({ confirm: "DELETE" });
    expect(res.status).toBe(409);
  });
});
