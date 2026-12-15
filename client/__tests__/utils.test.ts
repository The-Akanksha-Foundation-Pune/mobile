import { formatDuration } from "../src/utils/formatDuration";
import { formatRelativeTime } from "../src/utils/relativeTime";
import { can } from "../src/utils/permissions";

describe("formatDuration", () => {
  it.each([[45, "45 s"], [90, "1 min 30 s"], [120, "2 min"], [-5, "0 s"], [59.6, "1 min"]])("%p", (n, out) => expect(formatDuration(n as number)).toBe(out));
});

describe("formatRelativeTime", () => {
  const now = Date.parse("2026-06-10T12:00:00Z");
  it("buckets", () => {
    expect(formatRelativeTime("2026-06-10T11:59:50Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-06-10T11:30:00Z", now)).toBe("30m ago");
    expect(formatRelativeTime("2026-06-10T09:00:00Z", now)).toBe("3h ago");
    expect(formatRelativeTime("2026-06-09T09:00:00Z", now)).toBe("Yesterday");
    expect(formatRelativeTime("2026-06-07T09:00:00Z", now)).toBe("3d ago");
    expect(formatRelativeTime(undefined, now)).toBe("");
    expect(formatRelativeTime("garbage", now)).toBe("garbage");
  });
});

describe("can() role gating", () => {
  const u = (role: string, permissions?: string[]) => ({ role, permissions }) as any;
  it("null user can do nothing", () => expect(can(null, "view_events")).toBe(false));
  it("server-sent permissions win over role mirror", () => expect(can(u("user", ["manage_access"]), "manage_access")).toBe(true));
  it("falls back to role map", () => {
    expect(can(u("user"), "create_event")).toBe(false);
    expect(can(u("special"), "create_event")).toBe(true);
    expect(can(u("super_admin"), "manage_access")).toBe(true);
    expect(can(u("bogus"), "manage_access")).toBe(false);
  });
  it("PARITY: client role map == backend role map", () => {
    const src = require("fs").readFileSync(require("path").join(__dirname, "../../backend/src/lib/permissions.js"), "utf8");
    const m: any = { exports: {} };
    new Function("module", "exports", "process", src)(m, m.exports, { env: {} });
    const backend = m.exports;
    for (const role of backend.ROLES) {
      for (const perm of new Set<string>(Object.values(backend.ROLE_PERMISSIONS).flat() as string[])) {
        expect([role, perm, can(u(role), perm as any)]).toEqual([role, perm, backend.permissionsForRole(role).includes(perm)]);
      }
    }
  });
});

import { compareVersions, isUpdateRequired } from "../src/utils/version";

describe("version check", () => {
  it.each([["1.0.0", "1.0.0", 0], ["1.0", "1.0.0", 0], ["1.2.0", "1.10.0", -1], ["2.0.0", "1.9.9", 1], ["1.0.1", "1.0.0", 1]])(
    "compare %s vs %s",
    (a, b, out) => expect(compareVersions(a as string, b as string)).toBe(out)
  );
  it("requires an update only when installed < min", () => {
    expect(isUpdateRequired("1.0.0", "1.0.1")).toBe(true);
    expect(isUpdateRequired("1.0.1", "1.0.1")).toBe(false);
    expect(isUpdateRequired("1.0.0", null)).toBe(false);
    expect(isUpdateRequired(null, "1.0.1")).toBe(false);
  });
});
