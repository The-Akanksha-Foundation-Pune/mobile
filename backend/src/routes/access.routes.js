const express = require("express");
const { DELETED_USER_SUB } = require("../lib/accountDeletion");
const { z } = require("zod");
const { requireAuth, requirePermission } = require("../middleware/auth");
const prisma = require("../lib/prisma");
const { ROLES, ROLE_LABELS, permissionsForRole, permissionsForUser } = require("../lib/permissions");

const router = express.Router();

router.use(requireAuth, requirePermission("manage_access"));

const userInclude = { city: true, costCenter: true };

function serializeAccessUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role] || user.role,
    canEditEvents: Boolean(user.canEditEvents),
    permissions: permissionsForUser(user),
    /** True until the person signs in for the first time. */
    pending: String(user.googleSub || "").startsWith("pending:"),
    cityName: user.city?.name || "",
    costCenterCode: user.costCenter?.code || "",
    createdAt: user.createdAt,
  };
}

router.get("/roles", (_req, res) => {
  return res.json(ROLES.map((role) => ({ id: role, label: ROLE_LABELS[role], permissions: permissionsForRole(role) })));
});

router.get("/users", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const users = await prisma.user.findMany({
    where: { googleSub: { not: DELETED_USER_SUB }, ...(q ? { OR: [{ name: { contains: q } }, { email: { contains: q } }] } : {}) },
    include: userInclude,
    orderBy: [{ name: "asc" }],
    take: 200,
  });
  return res.json(users.map(serializeAccessUser));
});

const roleSchema = z.object({ role: z.enum(ROLES) });

router.patch("/users/:id/role", async (req, res) => {
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Choose a valid role." });
  }
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) {
    return res.status(404).json({ message: "User not found." });
  }
  if (target.role === "super_admin" && parsed.data.role !== "super_admin") {
    const remaining = await prisma.user.count({ where: { role: "super_admin" } });
    if (remaining <= 1) {
      return res.status(400).json({ message: "Keep at least one Super Admin." });
    }
  }
  const updated = await prisma.user.update({
    where: { id: target.id },
    data: { role: parsed.data.role },
    include: userInclude,
  });
  return res.json(serializeAccessUser(updated));
});

const addUserSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: z.string().trim().max(100).optional(),
  role: z.enum(ROLES).default("user"),
  canEditEvents: z.boolean().optional(),
});

/** Adds someone before they have ever signed in; they get this role on their first Google login. */
router.post("/users", async (req, res) => {
  const parsed = addUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Enter a valid email address and choose a role." });
  }
  const { email, role, canEditEvents } = parsed.data;
  const allowedDomain = process.env.ALLOWED_EMAIL_DOMAIN || "akanksha.org";
  if (!email.endsWith(`@${allowedDomain}`)) {
    return res.status(400).json({ message: `Only @${allowedDomain} emails can be added.` });
  }
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return res.status(409).json({ message: `${existing.name} is already in the list. Change their access from there.` });
  }
  const created = await prisma.user.create({
    data: {
      email,
      name: parsed.data.name || email.split("@")[0],
      role,
      canEditEvents: Boolean(canEditEvents),
      googleSub: `pending:${email}`,
    },
    include: userInclude,
  });
  return res.status(201).json(serializeAccessUser(created));
});

const editAccessSchema = z.object({ canEditEvents: z.boolean() });

/** Lets one person edit event details without changing their role. */
router.patch("/users/:id/event-editing", async (req, res) => {
  const parsed = editAccessSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Send canEditEvents as true or false." });
  }
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) {
    return res.status(404).json({ message: "User not found." });
  }
  const updated = await prisma.user.update({
    where: { id: target.id },
    data: { canEditEvents: parsed.data.canEditEvents },
    include: userInclude,
  });
  return res.json(serializeAccessUser(updated));
});

module.exports = router;
