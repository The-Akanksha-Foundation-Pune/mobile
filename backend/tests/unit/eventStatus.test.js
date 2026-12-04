const { deriveEventStatus, isLive, todayIst } = require("../../src/lib/eventStatus");

describe("eventStatus (IST)", () => {
  afterEach(() => jest.useRealTimers());
  test("upcoming / ongoing / complete", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-06-10T10:00:00Z"));
    expect(deriveEventStatus({ eventDate: "2026-06-11T00:00:00Z" })).toBe("upcoming");
    expect(deriveEventStatus({ eventDate: "2026-06-10T00:00:00Z" })).toBe("ongoing");
    expect(deriveEventStatus({ eventDate: "2026-06-08T00:00:00Z", endDate: "2026-06-12T00:00:00Z" })).toBe("ongoing");
    expect(deriveEventStatus({ eventDate: "2026-06-08T00:00:00Z", endDate: "2026-06-09T00:00:00Z" })).toBe("complete");
    expect(isLive({ eventDate: "2026-06-10T00:00:00Z" })).toBe(true);
  });
  test("uses India date, not UTC, around midnight", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-06-10T19:00:00Z")); // 00:30 IST on the 11th
    expect(todayIst()).toBe("2026-06-11");
    expect(deriveEventStatus({ eventDate: "2026-06-11T00:00:00Z" })).toBe("ongoing");
  });
  test("missing date is upcoming", () => {
    expect(deriveEventStatus({})).toBe("upcoming");
  });
});
