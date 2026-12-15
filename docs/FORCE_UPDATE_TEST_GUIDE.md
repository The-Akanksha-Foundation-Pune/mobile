# Force update ("Update required"): test guide

## What it does

When the Android or iOS app starts, and each time it comes back to the foreground, it calls
`GET <API>/api/app-version` (no sign-in needed). If the app's version is lower than the minimum the
server sends back, a full-screen **Update required** page blocks the whole app, sign-in included.
Its **Update now** button opens the Play Store listing.

- **The app's version** is `"version"` in `client/app.json` (now `1.0.1`). Play Store shows the same number.
- **If the server can't be reached, or doesn't have the route yet**, the app keeps working. This is called "fail open".
- **The web app is never blocked.**

Server settings, in `backend/.env`:

| Key | Meaning |
|---|---|
| `MIN_APP_VERSION_ANDROID` | Lowest Android version allowed, e.g. `1.0.1`. Empty = no minimum |
| `MIN_APP_VERSION_IOS` | Same for iPhone |
| `MIN_APP_VERSION` | Used for a platform whose own key is empty |
| `ANDROID_STORE_URL` | Optional. Default: the Play listing for `org.akanksha.events` |
| `IOS_STORE_URL` | Optional. Without it the iPhone page shows text instead of a button |

Write versions as digits and dots only (`1.0.1`). A value like `v1.0.1` or `1.0.1-beta` is **ignored without
any warning, so nobody gets blocked**. Always check with `curl` after changing it.

## Three rules before you rely on it

1. **Raise `"version"` in `client/app.json` for every release.** EAS automatically raises only the build number
   (`versionCode`), and this check does not look at the build number.
2. **Only builds that include this change can be blocked.** Builds made before it never ask the server.
3. **Put the new build in the store first, then raise the minimum.** Otherwise blocked people have nothing to update to.

## Part 1: quick test with the dev client on your phone (about 10 minutes)

This uses your Expo server on port 8081 and a local backend on port 4000.

1. **Fix the API address first.** `client/.env` has `EXPO_PUBLIC_API_BASE_URL=http://192.168.0.76:4000`, but
   this Mac's Wi-Fi address is now `192.168.1.4` (check with `ipconfig getifaddr en0`). Change it to
   `http://192.168.1.4:4000`, then restart Expo with `npx expo start -c` so the new value is picked up.
   Without this, the check can't reach the server and the app simply fails open, so you'd see nothing.
2. **Restart the local backend so it has the new route.** The one on port 4000 was started on 27 Nov and
   answers `404` for `/api/app-version`. Stop it, add `MIN_APP_VERSION_ANDROID=1.0.1` to `backend/.env`,
   then run `npm run dev --prefix backend`. Note: `backend/.env` points at the **production database**.
3. **Check the server:** `curl http://192.168.1.4:4000/api/app-version` should show `"android":{"minVersion":"1.0.1",…}`.
4. On the phone, open the dev client and reload the app.

| # | Do this | You should see |
|---|---|---|
| 1 | Open the app with the minimum at `1.0.1` | **Update required**, "Installed 1.0.0 · Required 1.0.1 or newer", and an **Update now** button. Nothing else can be reached, signed in or not |
| 2 | Tap **Update now** | Play Store opens on `org.akanksha.events`. Until the app is on a track you're a tester for, Play says it can't find it |
| 3 | Remove the line (or set it to `1.0.0`), restart the backend, switch to another app and back | The app unlocks without being reinstalled |
| 4 | Set `MIN_APP_VERSION_ANDROID=1.0.0` | Not blocked (the same version is allowed) |
| 5 | Set `MIN_APP_VERSION_ANDROID=v1.0.1` | Not blocked, and `curl` shows `"minVersion":null` (the value is ignored) |
| 6 | Set `MIN_APP_VERSION_IOS=9.9.9` only | Android is not blocked |
| 7 | Stop the backend, reopen the app | The app opens (fails open). Sign-in fails as usual with the server off |
| 8 | Open the web app | Never blocked |

Put `backend/.env` back the way it was when you're done.

## Part 2: real release test through Play internal testing

1. **Deploy the backend with the new route.** On the EC2 box, run `cd ~/event-app/backend && bash deploy/deploy.sh`.
   Check it with `curl https://tether.akanksha.org/event-app-api/api/app-version`: it should return JSON with
   `"minVersion":null`. On 15 Dec 2026 (re-checked) it still returned 404, because the route isn't deployed yet.
2. **Build A:** keep `"version": "1.0.0"`. Run `cd client && eas build -p android --profile production`,
   upload it to Internal testing, and install it on test phone 1 from Play. Check that it works normally.
3. **Build B:** set `"version": "1.0.1"` in `client/app.json`, build again, upload it to Internal testing and roll it out.
   Leave test phone 1 on Build A. Install Build B on test phone 2 if you have one.
4. **Raise the minimum on the server:** add `MIN_APP_VERSION_ANDROID=1.0.1` to `~/event-app/backend/.env`,
   then run `pm2 reload event-app-api --update-env`. Check it with the `curl` from step 1.
5. **Phone 1 (Build A):** bring the app to the foreground, or close and reopen it. You should see
   **Update required**. Tap **Update now**, then Update in Play. The app should then open normally.
6. **Phone 2 (Build B):** never sees the screen.
7. **To undo:** delete the line and run `pm2 reload event-app-api --update-env`. Blocked phones unlock the next
   time the app comes to the foreground.

## What was checked on 15 Dec 2026 (on a laptop, not on a phone)

- **Automated tests (re-run on the current working tree):**
  - Backend: 188 of 189 pass, including the new `appVersion.test.js`. The one failure is
    `tests/integration/security.test.js` "CORS is wide open", an old test that still expects `*` after CORS was
    locked down. It has nothing to do with force update.
  - Client tests: 22 of 22 pass, including the version comparison.
  - Type check (`tsc`): no errors.
  - Android and iOS production bundles (`expo export`) build, and both include the force update code.
- **The route through the real backend app:**
  - It answers without sign-in, and sends `Cache-Control: no-store` so phones never see an old answer.
  - Per-platform values win over the shared one.
  - `v1.0.1` is ignored.
- **The real `useForceUpdate` hook and `UpdateRequiredScreen`, with the server's answer faked** (9 scenarios):
  - 1.0.0 with a 1.0.1 minimum is blocked; 1.0.1 with a 1.0.1 minimum is not.
  - A server without the route (404) or no internet lets the app through.
  - Raising or lowering the minimum takes effect when the app returns to the foreground.
  - Android and iOS minimums are separate, and web never checks.
  - **Update now** opens the Play listing. Without a store link, the page shows the text instead of the button.
- **Not checked:** on a real phone or emulator. This Mac has no Android SDK, and its iOS project is out of date.

## Known gaps

- Production (`tether.akanksha.org/event-app-api/api/app-version`) returns 404: the backend must be deployed before any phone can be blocked.

- `backend/deploy/env.production.example` does not list the new keys. Only `backend/.env.example` does.
- The app shows its normal screens for a moment, until the server answers, and only then switches to the block page.
