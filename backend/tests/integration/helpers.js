const jwt = require("jsonwebtoken");
const prisma = require("../../src/lib/prisma");

// Real Prisma against the throwaway capture_qa_test DB; only external systems are mocked.
jest.mock("../../src/services/mediaUpload", () => ({
  uploadEventMedia: jest.fn(async () => ({ mediaUrl: "/media/test.jpg", fileId: "file-1" })),
}));

const app = require("../../src/app");

const token = (u) => jwt.sign({ sub: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
const auth = (u) => ({ Authorization: `Bearer ${token(u)}` });

// 1x1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function reset() {
  await prisma.donorNotification.deleteMany();
  await prisma.event.deleteMany();
  await prisma.googleCalendarConnection.deleteMany();
  await prisma.user.deleteMany();
  await prisma.donor.deleteMany();
  await prisma.costCenter.deleteMany();
  await prisma.city.deleteMany();
  await prisma.eventType.deleteMany();
  await prisma.appSetting.deleteMany();
}

async function seed() {
  await reset();
  const city = await prisma.city.create({ data: { name: "Mumbai", state: "MH" } });
  const type = await prisma.eventType.create({ data: { name: "Workshop" } });
  const mk = (role, extra = {}) =>
    prisma.user.create({ data: { email: `${role}${extra.n || ""}@akanksha.org`, name: role + (extra.n || ""), role, googleSub: `sub-${role}${extra.n || ""}`, ...extra.data } });
  const users = {
    user: await mk("user"),
    user2: await mk("user", { n: 2 }),
    donor: await mk("donor"),
    special: await mk("special"),
    admin: await mk("super_admin"),
  };
  return { city, type, users };
}

module.exports = { app, prisma, auth, token, PNG, seed, reset };
