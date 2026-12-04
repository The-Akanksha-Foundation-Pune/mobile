const p = require("../../src/lib/permissions");

describe("permissions", () => {
  test("role matrix", () => {
    expect(p.permissionsForRole("user")).toEqual(["view_events", "add_post", "add_story"]);
    expect(p.hasPermission({ role: "user" }, "create_event")).toBe(false);
    expect(p.hasPermission({ role: "user" }, "approve_post")).toBe(false);
    expect(p.hasPermission({ role: "donor" }, "approve_post")).toBe(true);
    expect(p.hasPermission({ role: "donor" }, "create_event")).toBe(false);
    expect(p.hasPermission({ role: "special" }, "create_event")).toBe(true);
    expect(p.hasPermission({ role: "special" }, "manage_access")).toBe(false);
    expect(p.hasPermission({ role: "super_admin" }, "manage_access")).toBe(true);
  });
  test("unknown role falls back to the least-privileged role", () => {
    expect(p.permissionsForRole("hacker")).toEqual(p.permissionsForRole("user"));
    expect(p.hasPermission(null, "view_events")).toBe(true); // BASE for undefined user
    expect(p.hasPermission(undefined, "manage_access")).toBe(false);
  });
  test("canEditEvents grants edit_event only", () => {
    const u = { role: "user", canEditEvents: true };
    expect(p.hasPermission(u, "edit_event")).toBe(true);
    expect(p.hasPermission(u, "create_event")).toBe(false);
    expect(p.permissionsForUser({ role: "donor", canEditEvents: true }).filter((x) => x === "edit_event")).toHaveLength(1);
  });
  test("bootstrap super admin", () => {
    expect(p.isBootstrapSuperAdmin("BOSS@akanksha.org")).toBe(true);
    expect(p.isBootstrapSuperAdmin("admin@akanksha.org")).toBe(true);
    expect(p.isBootstrapSuperAdmin("admin@evil.com")).toBe(true); // domain gate lives in auth route; documents behaviour
    expect(p.isBootstrapSuperAdmin("someone@akanksha.org")).toBe(false);
    expect(p.isBootstrapSuperAdmin("")).toBe(false);
  });
});
