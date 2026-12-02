const request = require("supertest");
const { app, prisma, auth, seed, PNG } = require("./helpers");

let ctx, ev, priv;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
beforeAll(async () => {
  ctx = await seed();
  const { users, city, type } = ctx;
  const base = { caption: "c", mediaType: "photo", mediaUrl: "/media/x.jpg", mediaDriveFileId: "f", originalName: "x", cityId: city.id, typeId: type.id, eventDate: new Date(`${today}T00:00:00Z`) };
  ev = await prisma.event.create({ data: { ...base, title: "E", uploadedById: users.special.id, reviewStatus: "approved", approvedForGallery: true } });
  priv = await prisma.event.create({ data: { ...base, caption: "SECRET-DIARY", body: "SECRET-BODY", kind: "post", visibility: "private", parentEventId: ev.id, uploadedById: users.user.id, reviewStatus: "pending" } });
  await prisma.event.create({ data: { ...base, caption: "UNREVIEWED-PUBLIC", kind: "post", parentEventId: ev.id, uploadedById: users.user.id, reviewStatus: "pending" } });
});
afterAll(async () => { await prisma.$disconnect(); });
const leaks = (res, needle = "SECRET") => JSON.stringify(res.body).includes(needle);

describe("private posts (IDOR)", () => {
  test("author can read own private post by id", async () => {
    expect((await request(app).get(`/api/events/${priv.id}`).set(auth(ctx.users.user))).status).toBe(200);
  });
  test("user B cannot read it by id (404) or in lists", async () => {
    const h = auth(ctx.users.user2);
    expect((await request(app).get(`/api/events/${priv.id}`).set(h)).status).toBe(404);
    expect(leaks(await request(app).get("/api/events").set(h))).toBe(false);
    expect(leaks(await request(app).get("/api/events?visibility=private").set(h))).toBe(false);
    expect(leaks(await request(app).get("/api/events/grouped").set(h))).toBe(false);
    expect(leaks(await request(app).get(`/api/events/${ev.id}`).set(h))).toBe(false);
  });
  test("user B cannot flip visibility of A's post", async () => {
    expect((await request(app).patch(`/api/events/${priv.id}/visibility`).set(auth(ctx.users.user2)).send({ visibility: "public" })).status).toBe(404);
  });
  test("reviewer (donor) cannot see private posts in /admin/events list", async () => {
    expect(leaks(await request(app).get("/api/admin/events").set(auth(ctx.users.donor)))).toBe(false);
  });
  test("FINDING: reviewer can read & mutate a private post by id via /admin/events/:id/review", async () => {
    const r = await request(app).patch(`/api/admin/events/${priv.id}/review`).set(auth(ctx.users.donor)).send({ status: "approved" });
    // Expected: 404 (private posts stay with their author, reviewers included — see admin.routes.js:90 comment)
    expect(r.status).toBe(404);
  });
  test("FINDING: reviewer can read private post body via PATCH /admin/events/:id", async () => {
    const r = await request(app).patch(`/api/admin/events/${priv.id}`).set(auth(ctx.users.donor)).send({ location: "x" });
    expect(leaks(r, "SECRET-BODY")).toBe(false);
  });
  test("FINDING: bulk-review can approve someone's private post", async () => {
    await prisma.event.update({ where: { id: priv.id }, data: { reviewStatus: "pending" } });
    await request(app).post("/api/admin/events/bulk-review").set(auth(ctx.users.donor)).send({ eventIds: [priv.id], status: "approved" });
    expect((await prisma.event.findUnique({ where: { id: priv.id } })).reviewStatus).toBe("pending");
  });
});

describe("unreviewed content visibility", () => {
  test("FINDING: /events/grouped exposes unapproved posts to ordinary users", async () => {
    const r = await request(app).get("/api/events/grouped").set(auth(ctx.users.user2));
    expect(leaks(r, "UNREVIEWED-PUBLIC")).toBe(false);
  });
  test("GET /events hides other people's unapproved posts from normal users but not from reviewers", async () => {
    expect(leaks(await request(app).get("/api/events").set(auth(ctx.users.user2)), "UNREVIEWED-PUBLIC")).toBe(false);
    expect(leaks(await request(app).get("/api/events").set(auth(ctx.users.donor)), "UNREVIEWED-PUBLIC")).toBe(true);
  });
});
