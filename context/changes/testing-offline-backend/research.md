---
date: 2026-12-30T14:05:36+0100
researcher: Claude Code (Opus 5.6)
git_commit: 49874eb279fefbc918f4a3a782a0d1a834f3b9bd
branch: tests
repository: follow
topic: "Offline and unreachable backend (test-plan Phase 4, Risk #6)"
tags: [research, codebase, session-provider, request, auth-js, offline, testing]
status: complete
last_updated: 2026-12-30
last_updated_by: Claude Code (Opus 5.6)
---

# Research: Offline and unreachable backend (test-plan Phase 4, Risk #6)

**Date**: 2026-12-30T14:05:36+0100
**Researcher**: Claude Code (Opus 5.6)
**Git Commit**: 49874eb279fefbc918f4a3a782a0d1a834f3b9bd
**Branch**: tests
**Repository**: follow

## Research Question

Risk #6: with no signal or a paused backend, is the shopper signed out, or shown an error or an empty list
instead of a clear offline state? Ground the session rules, the mapping of timeouts and 5xx to
`ok` / `offline` / `error`, and what each screen renders. Challenge "offline means fetch throws" and "an
empty array means no lists". Fake the network edge, not the data module's result.

## Summary

- **No signal is handled.** When `fetch` throws or hangs, the session survived and My lists, one list and
  Store showed an offline message, with a valid and with an expired token (probe, 8 of 8 cases).
- **A paused project is not handled. This is a defect in the current code.** Supabase documents `540` for a
  paused project, and auth-js 2.119.1 does not count 540 as a network failure:
  - **expired access token: the user is signed out and the stored session is deleted.** Signing in again
    fails while the project is paused, so the lists saved on the phone cannot be reached;
  - valid access token: the user stays signed in, but screens show an *error*, not the offline message.
- **Any HTTP answer from a broken backend is an `error`,** because `request.ts` treats only `status: 0` and
  the 5 s deadline as offline. `infrastructure.md:97` requires "backend unreachable" to be offline.
- **"Empty means none" can fail for one answer: 404 with an empty body.** postgrest-js turns it into a
  success with no data. The list screen then says "This list no longer exists." and deletes the saved copy.
  Whether hosted Supabase ever sends that answer is not known.
- The existing tests do not catch this: they fake `getSession()` or the data modules, so auth-js never
  decides about the session.
- A regression test for 540 fails against current code, so the plan must first decide whether to fix it here.

## Detailed Findings

### 1. What the app did for each kind of failure (probe)

A temporary Jest test rendered `./src/app` with the real session provider, hooks, data modules and
supabase-js client, faking only `fetch` and `localStorage` (as `__tests__/new-device-restore-test.tsx` does),
with `autoRefreshToken: true`. It ran 36 cases: 9 server behaviours × token valid/expired × lists saved or
not. It was deleted afterwards. The swipe row and the splash overlay were stubbed.

| Server | Token valid | Token expired |
|---|---|---|
| `fetch` throws | signed in, offline message | signed in, offline message |
| never answers | signed in, offline message | signed in, offline message |
| 500, 503 (JSON) | signed in, **error** message | signed in; offline first, **error** on screens opened later |
| **540** (JSON or text) | signed in, **error** message | **signed out, stored session deleted** |
| **544** (JSON) | signed in, **error** message | **signed out, stored session deleted** |
| 200 with HTML (e.g. Wi-Fi login page) | signed in, **error** message | signed in; offline first, **error** on screens opened later |
| **404, empty body** | My lists: error. List: **"no longer exists", saved copy deleted**. Store: "Name your store" | **signed out, stored session deleted** |

- In the signed-in cases with saved lists, the saved rows stayed visible next to the message, except the
  404 case above.
- "No lists yet" did not appear in any of the 36 cases.
- After the sign-outs, the saved lists were still in storage under the user's id, but only the sign-in
  screen was shown.

### 2. Why the session is lost

- auth-js treats 500–504 and 520–530 as network failures (`node_modules/@supabase/auth-js/src/lib/fetch.ts:75-77`,
  applied at `:88-98`). A thrown `fetch` and a 2xx body that is not JSON are too (`:80-82`, `:230-250`). Other
  statuses, 540 and 544 included, become `AuthApiError` or `AuthUnknownError` (`:92`, `:145`).
- When a refresh fails with an error of that second kind, `_callRefreshToken` removes the session, unless the
  access token is still valid (`node_modules/@supabase/auth-js/src/GoTrueClient.ts`, from `:5184`; `_removeSession` at `:5327`).
- `_removeSession` emits `SIGNED_OUT`, and the provider signs the user out (`src/providers/session-provider.tsx:183-186`).
  Start-up would do the same without the event: `resolveStartupState` trusts the stored session only after the
  3 s limit or a retryable error (`:133-155`).
- The provider cannot repair this by itself after the event: the stored session is already gone.
- Likely timing: tokens expire while the app is closed. The hosted token lifetime was not checked; a project is
  paused after about 7 idle days, so an expired token is the normal case then, not the exception.
- Signing in during a 540 returns an auth error without a code, so `messageFor` shows "Something went wrong.
  Please try again." instead of the network message (`src/providers/session-provider.tsx:48-67`).

### 3. How requests map to `offline` and `error`

- `src/lib/request.ts:55-62`: the 5 s deadline or `status === 0` gives `offline`. `:63-68`: any other error
  gives `error`, unless it is the caller's expected refusal.
- postgrest-js sets `status: 0` only when the request rejects (`node_modules/@supabase/postgrest-js/src/PostgrestBuilder.ts:293-357`);
  an HTTP answer keeps its status (`:446-468`).
- **Same outage, two messages.** With an expired token and a 503, the refresh retries outlast the 5 s deadline, so
  the first screen says offline. After the retries fail, auth-js caches the failure for 60 s
  (`GoTrueClient.ts:5076`, `lib/constants.ts:22`). Requests then go out at once without the user's token, get the 503, and show an error.
- 404 with an empty body becomes status 204 without an error (`PostgrestBuilder.ts:459-463`). Effects:
  - `fetchList` returns `null`, `useList` calls `removeSavedList` (`src/hooks/use-list.ts:44-47`), which also drops
    the list's waiting marks (`src/lib/saved-lists.ts:164-178`). `confirmSession` does not help: the session is valid;
  - `fetchStore` returns `null`, so Store offers to name a new one;
  - `fetchLists` fails in `map` on `null` and is an error, not an empty list;
  - from code only, not run: `sendItemMark` returns `null`, which `deliver` reads as "item is gone" and drops the
    mark (`src/lib/mark-sender.ts:42-53`). `deleteList` and `removeListItem` would report success.

### 4. What the screens render

| Screen | Offline, nothing saved | Offline, saved or loaded before | Source |
|---|---|---|---|
| My lists | "No connection" + Retry | rows + "You're offline. Showing your lists saved on this phone." | `src/components/my-lists-view.tsx:15-27`, `:51-62`, `:88-95` |
| One list | "This list hasn't been opened on this phone yet…" + Retry | items + "You're offline. Showing the list saved on this phone." | `src/app/(app)/(lists)/lists/[id].tsx:32-42`, `:212-250` |
| Store | "You're offline — your store will load…" + Retry | store + same message (memory only) | `src/app/(app)/store/index.tsx:78-111` |
| Rename store | same message + Retry | form + same message | `src/app/(app)/store/name.tsx:61-138` |
| Zone | "You're offline — this zone will load…" + Retry | not kept; a retry replaces it | `src/app/(app)/store/zones/[id].tsx:19-23`, `:105-121` |
| New list, add, quantity, zone change, remove, delete | "… needs a connection." | — | `lists/new.tsx:15-18`; `src/components/list-items-view.tsx:24-37`; `add-product-form.tsx:26-29` |

- These screens already separate `offline` from `error`. The wrong message comes from the mapping, not the views.
- The store is not saved on the device, so Store after an offline restart has only its message.
- `useStore` and the zone screen do not call `confirmSession` (`src/hooks/use-store.ts:32-45`), unlike lists, items and
  products. An answer given without the user's session could be read as "no store". The normal grants refuse `anon`,
  which gives an error instead.
- A saved copy with one malformed item is rejected as a whole (`src/lib/saved-lists.ts:86-96`), so the list
  counts as never opened when offline. Phase 3 passed this note on (`test-plan.md` §6.6).

### 5. What tests cover today

| Question | Covered | Missing |
|---|---|---|
| Session kept on a network failure | `__tests__/session-provider-test.tsx:117-181`, with `getSession()` faked | auth-js deciding for itself; 5xx, 540, HTML; the stored session still there afterwards |
| Deadline, `status: 0`, error | `__tests__/request-test.ts:40-55`, `:184-243`, with hand-made responses | real HTTP statuses through postgrest-js |
| Offline message per screen | list, lists, store, name, zone and new-list screen tests | all of these fake the data module's result, the anti-pattern the test plan names |
| Whole app, only `fetch` faked | `__tests__/new-device-restore-test.tsx` | outages; its one 503 case expects the **error** text (`:173-186`) and must change if 503 becomes offline |

### 6. How to build the tests

- Start from `new-device-restore-test.tsx`: `renderRouter('./src/app')`, a real client, a fake `fetch` and `localStorage`.
  Put a session in `follow-auth` with `expires_at` in the past or future; seed saved lists as hand-written JSON under
  `follow:v1:<user>:my-lists` and `…:opened-list:<id>`.
- `renderRouter` turns on Jest's fake timers. A real `setTimeout` wait hangs the run without output. Use
  `act(() => jest.advanceTimersByTimeAsync(ms))`.
- Advance in separate steps for start-up (`STARTUP_TIMEOUT_MS`, 3 s) and load (`LOAD_TIMEOUT_MS`, 5 s): React renders the
  signed-in app only when the `act` ends, so one long step does not reach the load's deadline.
- Stub `ReanimatedSwipeable` as `__tests__/list-screen-test.tsx:88-92` does; without it, cases that open a list with items fail.
- Set `autoRefreshToken: true` for the expired-token cases, as production does, and call `stopAutoRefresh()` at the end.
- Assert all of: not on sign-in, `follow-auth` still stored, the exact offline text, saved rows visible, "No lists yet"
  and "Name your store" absent, saved copy still stored.
- Tabs stay mounted, so earlier screens' alerts are still found. Look for the exact text, not the number of alerts.
- In the agent sandbox `npx jest` was not confirmed to work; `node node_modules/jest/bin/jest.js --watchman=false` ran.

## Code References

- `src/lib/request.ts:55-68` - decides between offline and error
- `src/providers/session-provider.tsx:127-156` - start-up rule; `:183-186` - reaction to `SIGNED_OUT`
- `src/lib/supabase.ts:20-28`, `src/lib/supabase.web.ts` - where the clients are created; no custom `fetch` today
- `node_modules/@supabase/auth-js/src/lib/fetch.ts:75-98` - statuses that keep the session
- `src/hooks/use-list.ts:44-47` - removes the saved copy when the list is reported missing
- `__tests__/new-device-restore-test.tsx:58-150` - harness to copy

## Architecture Insights

- The client's `global.fetch` option is one place that both auth-js and postgrest-js go through. A wrapper there that
  turns "the backend is unreachable" statuses into a thrown `TypeError` would keep the session **and** give the
  offline message, without touching screens. The probe shows both libraries already handle a throw correctly.
- Changing only `request.ts` would fix the message but not the sign-out.
- Not every 5xx means unreachable: PostgREST also uses 500 for some database errors, with a JSON `code`. Turning
  those into offline would hide bugs. 540 is unambiguous by its documentation.

## Historical Context (from prior changes)

- `context/foundation/infrastructure.md:97` - "The app must treat 'backend unreachable' as offline, not as an error."
  **Contradicted** by current behaviour for HTTP answers; supported for a throw or a hang.
- `context/foundation/infrastructure.md:105` - keep saved lists readable regardless of session state. **Partial**: true
  while the session is kept, false after the 540 sign-out.
- `context/archive/2026-11-18-account-sign-in/plan.md:33` - network failures keep the session, non-retryable ones remove
  it. **Supported**; the plan did not consider 540.
- `context/archive/2026-11-18-account-sign-in/follow-ups/review-fixes.md`, check 3.7 - one unexplained sign-out on the
  Pixel 5 after 10 h in the background. Its hypothesis, a refresh rejected while online, uses the same removal path.
  Nothing shows that 540 caused it; still **unexplained**.
- `context/archive/2026-12-28-offline-marking/plan.md:32-34` - saved lists open offline and marks survive.
  **Supported** by the probe for saved lists when `fetch` throws or hangs; marks were not probed.
- `.github/workflows/supabase-keep-alive.yml` calls `ping()` every 2 days, which makes a pause less likely. Whether
  its runs succeed was not checked.

## Related Research

- `context/archive/2026-12-28-offline-marking/research.md`
- `context/archive/2026-12-29-new-device-restore/research.md`
- `context/changes/testing-no-item-lost/research.md`

External: [Supabase HTTP status codes](https://supabase.com/docs/guides/troubleshooting/http-status-codes) (540 "project
paused", 544 "project API gateway timeout"); [free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing).

## Open Questions

Decisions for the plan:

1. **Fix the 540 sign-out in this change, or in its own change?** Recommended: here, test first. Otherwise this phase cannot
   prove Risk #6. If it is deferred, `lessons.md` asks for a change folder right away.
2. **Which answers count as unreachable?** Recommended: 540, 544, 502–504 and 520–530. Keep a plain 500 as an error. HTML
   with status 200 needs its own decision.
3. **Guard against the empty 404?** Recommended if cheap: it deletes local data, but no real source of it is known.

Not verified:

- The real body and headers of a 540, and whether Auth and the REST API both send it; Supabase does not document this. The
  probe gave the same result for JSON and plain text.
- React Native's own `fetch` on the phone. Airplane mode on the Pixel 5 covers a throw; it cannot produce a 540.

Proposed smoke checklist, Pixel 5 in airplane mode:

1. Open a list online, close the app, go offline, start it: signed in, saved list and offline message shown.
2. The same after more than an hour, or overnight, so the token has expired (also repeats check 3.7).
3. Open a list never opened on the phone, and the Store tab: offline message, not empty and not "Name your store".
4. Reconnect and press Retry: the messages go away.
