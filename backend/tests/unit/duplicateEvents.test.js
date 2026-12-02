jest.mock("../../src/lib/prisma", () => ({ event: { findMany: jest.fn() } }));
const prisma = require("../../src/lib/prisma");
const d = require("../../src/lib/duplicateEvents");

const row = (title, from, to = null, id = "e1") => ({ id, title, eventDate: new Date(`${from}T00:00:00Z`), endDate: to ? new Date(`${to}T00:00:00Z`) : null });

describe("duplicateEvents", () => {
  test("normalizeTitle", () => {
    expect(d.normalizeTitle("  Annual  Day!! ")).toBe("annual day");
    expect(d.normalizeTitle("वार्षिक-उत्सव")).toBe("वार्षिक उत्सव");
    expect(d.normalizeTitle(null)).toBe("");
  });
  test("matchIn: same title + overlapping dates", () => {
    const ex = [row("Annual Day", "2026-03-10", "2026-03-12")];
    expect(d.matchIn(ex, { title: "annual day", start: "2026-03-12" })).toBe(ex[0]);
    expect(d.matchIn(ex, { title: "annual day", start: "2026-03-13" })).toBeNull();
    expect(d.matchIn(ex, { title: "Other", start: "2026-03-11" })).toBeNull();
    expect(d.matchIn(ex, { title: "", start: "2026-03-11" })).toBeNull();
    expect(d.matchIn(ex, { title: "Annual Day", start: "2026-03-01", end: "2026-03-10" })).toBe(ex[0]);
  });
  test("single-day events end the day they start", () => {
    const ex = [row("Sports", "2026-03-10")];
    expect(d.matchIn(ex, { title: "Sports", start: "2026-03-10" })).toBe(ex[0]);
    expect(d.matchIn(ex, { title: "Sports", start: "2026-03-11" })).toBeNull();
  });
  test("findDuplicateEvent queries only events, excluding self", async () => {
    prisma.event.findMany.mockResolvedValue([row("Sports", "2026-03-10")]);
    const hit = await d.findDuplicateEvent({ title: "sports", start: "2026-03-10", excludeId: "self" });
    expect(hit.id).toBe("e1");
    const where = prisma.event.findMany.mock.calls[0][0].where;
    expect(where.kind).toBe("event");
    expect(where.id).toEqual({ not: "self" });
  });
  test("message", () => {
    expect(d.duplicateMessage(row("A", "2026-03-10", "2026-03-12"))).toContain("2026-03-10 to 2026-03-12");
    expect(d.duplicateMessage(row("A", "2026-03-10"))).toContain("for 2026-03-10.");
  });
});

describe("BUG: Indic scripts", () => {
  test("distinct Devanagari titles must not normalise to the same string", () => {
    // \p{L}\p{N} drops combining vowel signs (\p{M}); these two different words collapse to the same key.
    expect(d.normalizeTitle("कला")).not.toBe(d.normalizeTitle("कल"));
  });
});
