const request = require("supertest");
const { app, prisma, auth, seed, PNG } = require("./helpers");

let ctx, ev, post;
beforeAll(async () => {
  ctx = await seed();
  const { users, city, type } = ctx;
  const base = { caption: "c", mediaType: "photo", mediaUrl: "/media/x.jpg", mediaDriveFileId: "f", originalName: "x.jpg", uploadedById: users.special.id, cityId: city.id, typeId: type.id, eventDate: new Date(), reviewStatus: "approved", approvedForGallery: true };
  ev = await prisma.event.create({ data: { ...base, title: "Live Event", kind: "event" } });
  post = await prisma.event.create({ data: { ...base, title: null, kind: "post", parentEventId: ev.id, uploadedById: users.user.id, reviewStatus: "pending", approvedForGallery: false } });
});
afterAll(async () => { await prisma.$disconnect(); });

// [method, path, body, {role: expected status class}]  — "ok" = anything but 401/403
const ROLES = ["user", "donor", "special", "admin"];
const MATRIX = [
  ["GET", "/api/events", null, { user: "ok", donor: "ok", special: "ok", admin: "ok" }],
  ["PATCH", "/api/events/:ev", { title: "Renamed" }, { user: 403, donor: "ok", special: "ok", admin: "ok" }],
  ["GET", "/api/access/users", null, { user: 403, donor: 403, special: 403, admin: "ok" }],
  ["POST", "/api/access/users", { email: "new@akanksha.org", role: "user" }, { user: 403, donor: 403, special: 403, admin: "ok" }],
  ["PATCH", "/api/access/users/:uid/role", { role: "donor" }, { user: 403, donor: 403, special: 403, admin: "ok" }],
  ["GET", "/api/admin/events", null, { user: 403, donor: "ok", special: "ok", admin: "ok" }],
  ["PATCH", "/api/admin/events/:post/review", { status: "approved" }, { user: 403, donor: "ok", special: "ok", admin: "ok" }],
  ["POST", "/api/admin/events/bulk-review", { eventIds: ["x"], status: "approved" }, { user: 403, donor: "ok", special: "ok", admin: "ok" }],
  ["PATCH", "/api/settings/limits", { posts: 3 }, { user: 403, donor: 403, special: 403, admin: "ok" }],
  ["GET", "/api/donors", null, { user: 403, donor: 403, special: 403, admin: "ok" }],
  ["POST", "/api/types", { name: "T-" + Date.now() }, { user: 403, donor: 403, special: 403, admin: "ok" }],
  ["GET", "/api/calendar/google/status", null, { user: 403, donor: 403, special: "ok", admin: "ok" }],
  ["POST", "/api/calendar/google/import", {}, { user: 403, donor: 403, special: "ok", admin: "ok" }],
  ["GET", "/api/notifications/history", null, { user: 403, donor: "ok", special: "ok", admin: "ok" }],
  ["POST", "/api/calendar", {}, { user: 403, donor: 403, special: 403, admin: "ok" }],
  ["GET", "/api/cities/all", null, { user: 403, donor: 403, special: 403, admin: "ok" }],
  ["GET", "/api/cost-centers/all", null, { user: 403, donor: 403, special: 403, admin: "ok" }],
];

describe("role x endpoint matrix", () => {
  const results = [];
  afterAll(() => {
    const line = (r) => `${r.pad}`;
    console.log("ROLE MATRIX (status per role: user/donor/special/admin)\n" + results.map((r) => `${r.name.padEnd(55)} ${r.codes.join("/")}`).join("\n"));
  });
  for (const [method, path, body, want] of MATRIX) {
    test(`${method} ${path}`, async () => {
      const codes = [];
      for (const role of ROLES) {
        const u = ctx.users[role === "admin" ? "admin" : role];
        const p = path.replace(":ev", ev.id).replace(":post", post.id).replace(":uid", ctx.users.donor.id);
        const res = await request(app)[method.toLowerCase()](p).set(auth(u)).send(body || undefined);
        codes.push(res.status);
        if (want[role] === 403) expect([role, res.status]).toEqual([role, 403]);
        else expect([role, [401, 403].includes(res.status)]).toEqual([role, false]);
      }
      results.push({ name: `${method} ${path}`, codes });
    });
  }
  test("401 for every protected route with no / bad token", async () => {
    for (const [method, path, body] of MATRIX) {
      const p = path.replace(":ev", ev.id).replace(":post", post.id).replace(":uid", "x");
      const none = await request(app)[method.toLowerCase()](p).send(body || undefined);
      const bad = await request(app)[method.toLowerCase()](p).set("Authorization", "Bearer nope").send(body || undefined);
      expect([path, none.status, bad.status]).toEqual([path, 401, 401]);
    }
  });
});

describe("privilege escalation", () => {
  test("non-admin cannot grant themselves a role or edit rights", async () => {
    const u = ctx.users.user;
    const a = await request(app).patch(`/api/access/users/${u.id}/role`).set(auth(u)).send({ role: "super_admin" });
    const b = await request(app).patch(`/api/access/users/${u.id}/event-editing`).set(auth(u)).send({ canEditEvents: true });
    expect([a.status, b.status]).toEqual([403, 403]);
    expect((await prisma.user.findUnique({ where: { id: u.id } })).role).toBe("user");
  });
  test("mass assignment: role/googleSub in PATCH /auth/me is ignored", async () => {
    const u = ctx.users.user2;
    await request(app).patch("/api/auth/me").set(auth(u)).send({ name: "New", role: "super_admin", canEditEvents: true });
    const after = await prisma.user.findUnique({ where: { id: u.id } });
    expect(after.role).toBe("user"); expect(after.canEditEvents).toBe(false);
  });
  test("role change takes effect on the very next request (token role claim ignored)", async () => {
    const tmp = await prisma.user.create({ data: { email: "tmp@akanksha.org", name: "tmp", role: "user", googleSub: "sub-tmp" } });
    const h = auth(tmp);
    expect((await request(app).get("/api/access/users").set(h)).status).toBe(403);
    await request(app).patch(`/api/access/users/${tmp.id}/role`).set(auth(ctx.users.admin)).send({ role: "super_admin" });
    expect((await request(app).get("/api/access/users").set(h)).status).toBe(200);
    await request(app).patch(`/api/access/users/${tmp.id}/role`).set(auth(ctx.users.admin)).send({ role: "user" });
    expect((await request(app).get("/api/access/users").set(h)).status).toBe(403);
  });
  test("cannot demote the last super admin", async () => {
    const r = await request(app).patch(`/api/access/users/${ctx.users.admin.id}/role`).set(auth(ctx.users.admin)).send({ role: "user" });
    expect(r.status).toBe(400);
  });
  test("invalid role / bad email / foreign domain -> 400", async () => {
    const h = auth(ctx.users.admin);
    expect((await request(app).patch(`/api/access/users/${ctx.users.user.id}/role`).set(h).send({ role: "root" })).status).toBe(400);
    expect((await request(app).post("/api/access/users").set(h).send({ email: "x@gmail.com", role: "user" })).status).toBe(400);
    expect((await request(app).post("/api/access/users").set(h).send({ email: "nope" })).status).toBe(400);
    expect((await request(app).patch("/api/access/users/nonexistent/role").set(h).send({ role: "user" })).status).toBe(404);
  });
  test("duplicate invite -> 409", async () => {
    const r = await request(app).post("/api/access/users").set(auth(ctx.users.admin)).send({ email: "user@akanksha.org", role: "user" });
    expect(r.status).toBe(409);
  });
});
