const request = require("supertest");
const jwt = require("jsonwebtoken");
const { app, prisma, auth, seed } = require("./helpers");

let ctx;
beforeAll(async () => { ctx = await seed(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("transport / headers", () => {
  test("helmet headers present, x-powered-by hidden", async () => {
    const r = await request(app).get("/health");
    expect(r.status).toBe(200);
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["strict-transport-security"]).toBeDefined();
    expect(r.headers["x-powered-by"]).toBeUndefined();
  });
  test("CORS is wide open (any origin reflected) — documents current behaviour", async () => {
    const r = await request(app).options("/api/events").set("Origin", "https://evil.example").set("Access-Control-Request-Method", "GET");
    expect(r.headers["access-control-allow-origin"]).toBe("*");
  });
  test("no rate limiting: 60 rapid bad-token requests are never throttled (429)", async () => {
    const codes = await Promise.all(Array.from({ length: 60 }, () => request(app).get("/api/events").set("Authorization", "Bearer x").then((r) => r.status)));
    expect(codes.includes(429)).toBe(false);
  });
});

describe("error handling", () => {
  test("malformed JSON does not leak stack", async () => {
    const r = await request(app).patch("/api/auth/me").set(auth(ctx.users.user)).set("Content-Type", "application/json").send("{bad json");
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.body) + r.text).not.toMatch(/at .*\.js:\d+|node_modules/);
  });
  test("unknown route -> 404 not 500", async () => {
    expect((await request(app).get("/api/nope")).status).toBe(404);
  });
});

describe("injection / traversal", () => {
  test("SQL-ish and operator-object payloads in query/filters don't 500 or bypass", async () => {
    const h = auth(ctx.users.user);
    for (const q of ["cityId=' OR 1=1 --", "typeId[not]=x", "status[$ne]=1", "kind=post&kind=event", "date=2026-13-45"]) {
      const r = await request(app).get(`/api/events?${q}`).set(h);
      expect([r.status, r.status >= 500]).not.toEqual([500, true]);
    }
  });
  test("access user search with wildcard payload is safe", async () => {
    const r = await request(app).get("/api/access/users?q=%25'%3B DROP TABLE User;--").set(auth(ctx.users.admin));
    expect(r.status).toBe(200);
    expect(await prisma.user.count()).toBeGreaterThan(0);
  });
  test("/media path traversal can't escape uploads dir", async () => {
    for (const p of ["/media/..%2f..%2f.env", "/media/%2e%2e/%2e%2e/.env", "/media/../.env"]) {
      const r = await request(app).get(p);
      expect(r.text || "").not.toMatch(/DATABASE_URL|JWT_SECRET/);
    }
  });
});

describe("JWT", () => {
  test("token signed with the fallback 'dev-secret' is rejected when JWT_SECRET is set", async () => {
    const t = jwt.sign({ sub: ctx.users.admin.id }, "dev-secret");
    expect((await request(app).get("/api/access/users").set("Authorization", `Bearer ${t}`)).status).toBe(401);
  });
  test("token for a deleted user -> 401", async () => {
    const u = await prisma.user.create({ data: { email: "gone@akanksha.org", name: "g", googleSub: "sub-gone" } });
    const h = auth(u);
    await prisma.user.delete({ where: { id: u.id } });
    expect((await request(app).get("/api/auth/me").set(h)).status).toBe(401);
  });
  test("password login disabled", async () => {
    expect((await request(app).post("/api/auth/login").send({ email: "a@akanksha.org", password: "x" })).status).toBe(410);
  });
});

describe("google login (mocked verifier not available -> 4xx/5xx without crash)", () => {
  test("rejects missing/garbage idToken", async () => {
    expect((await request(app).post("/api/auth/google").send({})).status).toBe(400);
    const r = await request(app).post("/api/auth/google").send({ idToken: "garbage" });
    expect([401, 503]).toContain(r.status);
  });
});
