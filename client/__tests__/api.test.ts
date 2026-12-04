import { apiFetch, setUnauthorizedHandler, fetchEvents } from "../src/services/api";

const mkFetch = (status: number, body: any = {}) =>
  jest.fn(async () => ({ status, ok: status < 400, text: async () => JSON.stringify(body), json: async () => body }) as any);

describe("apiFetch", () => {
  afterEach(() => { setUnauthorizedHandler(null); jest.restoreAllMocks(); });

  it("calls the unauthorized handler on 401 with a bearer token", async () => {
    const h = jest.fn(); setUnauthorizedHandler(h);
    (global as any).fetch = mkFetch(401);
    await apiFetch("https://api.test/api/events", { headers: { Authorization: "Bearer x" } });
    expect(h).toHaveBeenCalledTimes(1);
  });
  it("does not sign out on 401 from the Google login endpoint or without a token", async () => {
    const h = jest.fn(); setUnauthorizedHandler(h);
    (global as any).fetch = mkFetch(401);
    await apiFetch("https://api.test/api/auth/google", { headers: { Authorization: "Bearer x" } });
    await apiFetch("https://api.test/api/events");
    expect(h).not.toHaveBeenCalled();
  });
  it("adds the ngrok bypass header only for ngrok hosts", async () => {
    const f = mkFetch(200); (global as any).fetch = f;
    await apiFetch("https://abc.ngrok-free.app/x");
    expect((f.mock.calls[0] as any)[1].headers.get("ngrok-skip-browser-warning")).toBeTruthy();
    await apiFetch("https://api.test/x");
    expect((f.mock.calls[1] as any)[1].headers.has("ngrok-skip-browser-warning")).toBe(false);
  });
  it("network failure surfaces an error (no crash)", async () => {
    (global as any).fetch = jest.fn(async () => { throw new TypeError("Network request failed"); });
    await expect(fetchEvents({ token: "t" } as any)).rejects.toBeTruthy();
  });
  it("non-JSON (HTML) response gives a readable error", async () => {
    (global as any).fetch = jest.fn(async () => ({ status: 200, ok: true, text: async () => "<html>Vercel Security Checkpoint</html>" }) as any);
    await expect(fetchEvents({ token: "t" } as any)).rejects.toThrow();
  });
  it("sends bearer token", async () => {
    const f = mkFetch(200, []); (global as any).fetch = f;
    await fetchEvents({ token: "tok123" } as any).catch(() => {});
    expect(new Headers((f.mock.calls[0] as any)[1].headers).get("Authorization")).toBe("Bearer tok123");
  });
});
