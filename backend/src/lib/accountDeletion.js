const prisma = require("./prisma");

/** Stand-in author for content that stays with the organisation after its uploader leaves. */
const DELETED_USER_SUB = "deleted-user";
const DELETED_USER_NAME = "Former member";

async function getDeletedUser(tx) {
  return tx.user.upsert({
    where: { googleSub: DELETED_USER_SUB },
    update: {},
    create: { googleSub: DELETED_USER_SUB, email: "deleted-user@deleted.invalid", name: DELETED_USER_NAME, role: "user" },
  });
}

/**
 * Erases a person: their private posts, calendar link and usage records are deleted; public
 * events and posts stay for the organisation but are re-attributed to "Former member".
 * Returns { ok: false, reason } when it is not allowed (the last super admin).
 */
async function deleteAccount(user) {
  if (user.role === "super_admin") {
    const others = await prisma.user.count({ where: { role: "super_admin", id: { not: user.id } } });
    if (others === 0) return { ok: false, reason: "last_super_admin" };
  }
  await prisma.$transaction(async (tx) => {
    const placeholder = await getDeletedUser(tx);
    await tx.event.deleteMany({ where: { uploadedById: user.id, visibility: "private" } });
    await tx.event.updateMany({
      where: { uploadedById: user.id },
      data: { uploadedById: placeholder.id, uploadedByName: DELETED_USER_NAME },
    });
    await tx.event.updateMany({ where: { reviewedById: user.id }, data: { reviewedById: null } });
    await tx.aiPolishUsage.deleteMany({ where: { userId: user.id } });
    await tx.user.delete({ where: { id: user.id } }); // calendar connection cascades
  });
  return { ok: true };
}

module.exports = { deleteAccount, DELETED_USER_SUB };
