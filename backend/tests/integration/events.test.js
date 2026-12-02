const request = require("supertest");
const { app, prisma, auth, seed, PNG } = require("./helpers");

let ctx, live;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

beforeAll(async () => {
  ctx = await seed();
  const { users, city, type } = ctx;
  live = await prisma.event.create({ data: { title: "Live Camp", caption: "c", mediaType: "photo", mediaUrl: "/media/x.jpg", mediaDriveFileId: "f", originalName: "x", uploadedById: users.special.id, cityId: city.id, typeId: type.id, eventDate: new Date(`${today}T00:00:00Z`), reviewStatus: "approved", approvedForGallery: true } });
});
afterAll(async () => { await prisma.$disconnect(); });

const create = (user, fields, file = true, mime = "image/png") => {
  let r = request(app).post("/api/events").set(auth(user));
  for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
  return file ? r.attach("media", PNG, { filename: "p.png", contentType: mime }) : r;
};

describe("POST /api/events", () => {
  const ev = (o = {}) => ({ title: "Annual Day", caption: "hello", mediaType: "photo", eventDate: "2030-01-10", cityId: "", ...o });
  test("user cannot create an event (403), special can (201)", async () => {
    const f = { ...ev(), cityId: ctx.city.id };
    expect((await create(ctx.users.user, f)).status).toBe(403);
    const ok = await create(ctx.users.special, f);
    expect(ok.status).toBe(201);
    expect(ok.body.title).toBe("Annual Day");
  });
  test("duplicate event title/date -> 409 duplicate_event", async () => {
    const r = await create(ctx.users.special, { ...ev(), cityId: ctx.city.id, title: "annual  day!" });
    expect(r.status).toBe(409); expect(r.body.code).toBe("duplicate_event");
  });
  test("400: bad payload, missing media, wrong mime", async () => {
    expect((await create(ctx.users.special, { caption: "x" })).status).toBe(400);
    expect((await create(ctx.users.special, { ...ev({ title: "No media" }), cityId: ctx.city.id }, false)).status).toBe(400);
    expect((await create(ctx.users.special, { ...ev({ title: "Wrong" }), cityId: ctx.city.id }, true, "text/html")).status).toBe(400);
    expect((await create(ctx.users.special, { ...ev({ title: "SVG" }), cityId: ctx.city.id }, true, "image/svg+xml")).status).toBe(400);
    expect((await create(ctx.users.special, { ...ev({ title: "Mismatch", mediaType: "video" }), cityId: ctx.city.id })).status).toBe(400);
  });
  test("404: unknown city / parent", async () => {
    expect((await create(ctx.users.special, { ...ev({ title: "Ghost city" }), cityId: "nope" })).status).toBe(404);
    expect((await create(ctx.users.user, { caption: "c", mediaType: "photo", parentEventId: "nope" })).status).toBe(404);
  });
  test("end date before start -> 400", async () => {
    expect((await create(ctx.users.special, { ...ev({ title: "Bad dates", endDate: "2029-01-01" }), cityId: ctx.city.id })).status).toBe(400);
  });
  test("mass assignment: client cannot set reviewStatus/uploadedById/role fields", async () => {
    const r = await create(ctx.users.user, { caption: "mine", mediaType: "photo", parentEventId: live.id, uploadedById: ctx.users.admin.id, reviewStatus: "approved", approvedForGallery: "true" });
    expect(r.status).toBe(201);
    const row = await prisma.event.findUnique({ where: { id: r.body.id } });
    expect(row.uploadedById).toBe(ctx.users.user.id);
    expect(row.reviewStatus).toBe("pending");
  });
  test("post limit per event enforced (default 5)", async () => {
    const u = ctx.users.user2;
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await create(u, { caption: "p" + i, mediaType: "photo", parentEventId: live.id })).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 400]);
  });
  test("post to an upcoming/ended event is refused", async () => {
    const past = await prisma.event.create({ data: { title: "Old", caption: "c", mediaType: "photo", mediaUrl: "/m", mediaDriveFileId: "f", originalName: "x", uploadedById: ctx.users.special.id, eventDate: new Date("2020-01-01T00:00:00Z") } });
    const r = await create(ctx.users.user, { caption: "late", mediaType: "photo", parentEventId: past.id });
    expect(r.status).toBe(400);
  });
});

describe("PATCH /api/events/:id (edit permissions)", () => {
  test("user 403, donor/special/admin 200, canEditEvents grant 200", async () => {
    expect((await request(app).patch(`/api/events/${live.id}`).set(auth(ctx.users.user)).send({ title: "x" })).status).toBe(403);
    for (const k of ["donor", "special", "admin"]) {
      expect((await request(app).patch(`/api/events/${live.id}`).set(auth(ctx.users[k])).send({ location: "Pune " + k })).status).toBe(200);
    }
    await prisma.user.update({ where: { id: ctx.users.user.id }, data: { canEditEvents: true } });
    expect((await request(app).patch(`/api/events/${live.id}`).set(auth(ctx.users.user)).send({ location: "granted" })).status).toBe(200);
    await prisma.user.update({ where: { id: ctx.users.user.id }, data: { canEditEvents: false } });
  });
  test("400 / 404 / 409", async () => {
    const h = auth(ctx.users.special);
    expect((await request(app).patch(`/api/events/${live.id}`).set(h).send({ beneficiaryCount: -5 })).status).toBe(400);
    expect((await request(app).patch(`/api/events/${live.id}`).set(h).send({ eventDate: "2030-01-10", endDate: "2030-01-01" })).status).toBe(400);
    expect((await request(app).patch("/api/events/nope").set(h).send({ title: "x" })).status).toBe(404);
    expect((await request(app).patch(`/api/events/${live.id}`).set(h).send({ typeId: "nope" })).status).toBe(404);
    const other = await prisma.event.findFirst({ where: { title: "Annual Day" } });
    expect((await request(app).patch(`/api/events/${live.id}`).set(h).send({ title: "Annual Day", eventDate: "2030-01-10" })).status).toBe(409);
    expect(other).toBeTruthy();
  });
  test("mass assignment: unknown keys (uploadedById, kind, reviewStatus) are dropped", async () => {
    const r = await request(app).patch(`/api/events/${live.id}`).set(auth(ctx.users.special)).send({ title: "Live Camp", uploadedById: ctx.users.user.id, kind: "post", reviewStatus: "pending" });
    expect(r.status).toBe(200);
    const row = await prisma.event.findUnique({ where: { id: live.id } });
    expect([row.uploadedById, row.kind, row.reviewStatus]).toEqual([ctx.users.special.id, "event", "approved"]);
  });
  test("normal-user notes are hidden from non-editors", async () => {
    await request(app).patch(`/api/events/${live.id}`).set(auth(ctx.users.special)).send({ notes: "internal-only" });
    const asUser = await request(app).get(`/api/events/${live.id}`).set(auth(ctx.users.user));
    expect(asUser.body.notes).toBe("");
    const asSpecial = await request(app).get(`/api/events/${live.id}`).set(auth(ctx.users.special));
    expect(asSpecial.body.notes).toBe("internal-only");
  });
});

describe("media replace PUT /api/events/:id/media", () => {
  test("403 for user, 400 without file, 400 for video, 200 for photo", async () => {
    const put = (u, file, mime = "image/png") => { let r = request(app).put(`/api/events/${live.id}/media`).set(auth(u)); return file ? r.attach("media", PNG, { filename: "../../etc/passwd.png", contentType: mime }) : r; };
    expect((await put(ctx.users.user, true)).status).toBe(403);
    expect((await put(ctx.users.special, false)).status).toBe(400);
    expect((await put(ctx.users.special, true, "video/mp4")).status).toBe(400);
    expect((await put(ctx.users.special, true)).status).toBe(200);
  });
});
