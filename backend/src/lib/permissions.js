/**
 * Role -> permission map. Routes check permissions, never role names, so adding a
 * role or moving a capability between roles is a change to this file only.
 */
const BASE = ["view_events", "add_post", "add_story"];
const REPORTING = ["approve_post", "export_report"];
const EVENTS = ["create_event", "import_events"];
const EDIT = ["edit_event"];

const ROLE_PERMISSIONS = {
  user: [...BASE],
  donor: [...BASE, ...REPORTING, ...EDIT],
  special: [...BASE, ...REPORTING, ...EVENTS, ...EDIT],
  super_admin: [...BASE, ...REPORTING, ...EVENTS, ...EDIT, "manage_settings", "manage_access"],
};

const ROLE_LABELS = {
  user: "Normal User",
  donor: "Donor Team",
  special: "Special Access",
  super_admin: "Super Admin",
};

const ROLES = Object.keys(ROLE_PERMISSIONS);

function permissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.user;
}

/** Role permissions plus per-person grants (canEditEvents lets anyone edit event details). */
function permissionsForUser(user) {
  const base = permissionsForRole(user?.role);
  return user?.canEditEvents && !base.includes("edit_event") ? [...base, "edit_event"] : base;
}

function hasPermission(user, permission) {
  return permissionsForUser(user).includes(permission);
}

/** Emails that become Super Admin at login (SUPER_ADMIN_EMAILS, comma separated) or the legacy admin@ prefix. */
function isBootstrapSuperAdmin(email) {
  const normalized = String(email || "").toLowerCase();
  const list = (process.env.SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(normalized) || normalized.startsWith("admin@");
}

module.exports = { ROLE_PERMISSIONS, ROLE_LABELS, ROLES, permissionsForRole, permissionsForUser, hasPermission, isBootstrapSuperAdmin };
