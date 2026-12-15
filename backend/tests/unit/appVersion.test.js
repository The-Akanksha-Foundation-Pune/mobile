const request = require("supertest");
const express = require("express");
const router = require("../../src/routes/appVersion.routes");

const app = express().use("/api/app-version", router);
const KEYS = ["MIN_APP_VERSION", "MIN_APP_VERSION_ANDROID", "MIN_APP_VERSION_IOS", "ANDROID_STORE_URL", "IOS_STORE_URL"];

describe("GET /api/app-version", () => {
  const saved = {};
  beforeEach(() => KEYS.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; }));
  afterEach(() => KEYS.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }));

  test("no minimum by default, public, Play Store default URL", async () => {
    const r = await request(app).get("/api/app-version");
    expect(r.status).toBe(200);
    expect(r.body.android).toEqual({ minVersion: null, storeUrl: expect.stringContaining("org.akanksha.events") });
    expect(r.body.ios).toEqual({ minVersion: null, storeUrl: null });
  });

  test("per-platform values win over the shared one; junk is ignored", async () => {
    process.env.MIN_APP_VERSION = "1.0.0";
    process.env.MIN_APP_VERSION_ANDROID = " 1.2.3 ";
    process.env.MIN_APP_VERSION_IOS = "latest";
    const r = await request(app).get("/api/app-version");
    expect(r.body.android.minVersion).toBe("1.2.3");
    expect(r.body.ios.minVersion).toBe("1.0.0");
  });
});
