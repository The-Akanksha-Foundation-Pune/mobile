jest.mock("../../src/lib/prisma", () => ({ user: { findUnique: jest.fn() } }));
const jwt = require("jsonwebtoken");
const prisma = require("../../src/lib/prisma");
const { requireAuth, requireRole, requirePermission } = require("../../src/middleware/auth");

const mkRes = () => { const r = {}; r.status = jest.fn(() => r); r.json = jest.fn(() => r); return r; };
const S = process.env.JWT_SECRET;

describe("requireAuth", () => {
  beforeEach(() => prisma.user.findUnique.mockReset());
  test("401 without header / wrong scheme", async () => {
    for (const h of [undefined, "Basic abc", "Bearer"]) {
      const res = mkRes(), next = jest.fn();
      await requireAuth({ headers: { authorization: h } }, res, next);
      expect(res.status).toHaveBeenCalledWith(401); expect(next).not.toHaveBeenCalled();
    }
  });
  test("401 for garbage, wrong-secret, expired and alg=none tokens", async () => {
    const bad = [
      "Bearer garbage",
      "Bearer " + jwt.sign({ sub: "u" }, "other-secret"),
      "Bearer " + jwt.sign({ sub: "u" }, S, { expiresIn: -10 }),
      "Bearer " + Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url") + "." + Buffer.from('{"sub":"u"}').toString("base64url") + ".",
    ];
    for (const h of bad) {
      const res = mkRes(), next = jest.fn();
      await requireAuth({ headers: { authorization: h } }, res, next);
      expect(res.status).toHaveBeenCalledWith(401); expect(next).not.toHaveBeenCalled();
    }
  });
  test("401 when user was deleted; passes and loads DB user otherwise", async () => {
    const t = "Bearer " + jwt.sign({ sub: "u1", role: "super_admin" }, S);
    prisma.user.findUnique.mockResolvedValue(null);
    let res = mkRes(), next = jest.fn();
    await requireAuth({ headers: { authorization: t } }, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    prisma.user.findUnique.mockResolvedValue({ id: "u1", role: "user" });
    res = mkRes(); next = jest.fn(); const req = { headers: { authorization: t } };
    await requireAuth(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(req.user.role).toBe("user"); // role comes from DB, not the (stale) token claim
  });
});

describe("requireRole / requirePermission", () => {
  test("role", () => {
    const res = mkRes(), next = jest.fn();
    requireRole("super_admin")({ user: { role: "user" } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    requireRole("super_admin")({ user: { role: "super_admin" } }, mkRes(), next);
    expect(next).toHaveBeenCalledTimes(1);
  });
  test("permission", () => {
    const res = mkRes(), next = jest.fn();
    requirePermission("manage_access")({ user: { role: "special" } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    requirePermission("manage_access", "edit_event")({ user: { role: "user", canEditEvents: true } }, mkRes(), next);
    expect(next).toHaveBeenCalledTimes(1);
    const r2 = mkRes(); requirePermission("view_events")({}, r2, next); expect(r2.status).toHaveBeenCalledWith(403);
  });
});
