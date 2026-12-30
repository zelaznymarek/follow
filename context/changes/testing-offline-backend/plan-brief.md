# Offline and Unreachable Backend — Plan Brief

> Full plan: `context/changes/testing-offline-backend/plan.md`
> Research: `context/changes/testing-offline-backend/research.md`

## What & Why

Rollout Phase 4 of the test plan, Risk #6: without a reachable backend, the shopper must stay signed in and see a clear offline state.
Research found that a paused Supabase project (HTTP 540) signs out a shopper whose token has expired, with no way back in while it
is paused. So this change fixes the defect as well as testing it.

## Starting Point

With no signal the app already works: session kept, offline message, saved lists. But most HTTP failures show an error, and a 540, a
544 or an empty 404 during a token refresh deletes the session. Existing tests fake the session or the data modules, so they miss it.

## Desired End State

During an outage the shopper stays signed in, reads "You're offline…" and keeps saved lists and marks. After reconnecting, no screen shows an
error just because the token is not refreshed yet. Real server errors still show as errors.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Where to fix | One `fetch` wrapper for both clients | Auth and data requests both pass through it, so no screen changes. | Research |
| Fix or only test | Fix here, tests first | Otherwise Risk #6 stays open. | Plan |
| What is "unreachable" | 502–504, 520–530, 540, 544 | Covers known outages; a plain 500 can be our own bug. | Plan |
| Wi-Fi login page | Stays an error | Saved lists stay visible and the session survives; pinned in a test. | Plan |
| Empty 404 | Counts as offline | Today it deletes the saved copy and its marks. | Plan |
| Error after reconnecting | Fix here: stay offline until the token is refreshed | Found while planning; the request was being sent without the user. | Plan |
| Proof | Jest only | No phone check and no pausing of the hosted project in this change. | Plan |

## Scope

**In scope:**
- `src/lib/supabase-fetch.ts` (new), used by `supabase.ts` and `supabase.web.ts`
- three new test files, and one answer changed in `new-device-restore-test.tsx`
- test-plan §4, §6.5 and §6.6

**Out of scope:**
- screens, hooks, messages, `request.ts`, the session provider
- automatic reload after reconnecting
- the Pixel 5 check, malformed saved copies

## Architecture / Approach

The wrapper passes everything through, except that it rejects as a missing network does when the answer means "unreachable", or when a data
request would go out without the user although a session is stored. auth-js then keeps the session, and `request.ts` reports `offline`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Keep the session | Wrapper in both clients, with tests that fail first | Too wide a rule would hide real errors |
| 2. Reconnecting | No false error while the token waits for a refresh | A wrong condition could hold back valid requests |
| 3. Whole-app tests | 8 kinds of server answer × valid and expired token | Fake timers must be advanced in steps |
| 4. Test plan | Pattern, checklist, open points | None significant |

**Prerequisites:** none; no Docker, phone or hosted project.
**Estimated effort:** one session; roughly 10 minutes of agent work, not counting your review.

## Open Risks & Assumptions

- The real answer of a paused project was never observed; 540 comes from Supabase's documentation.
- auth-js waits 60 s after a failed refresh, with no public way to skip it. For up to about a minute after reconnecting with an expired
  token, Retry can still say offline.
- The phone's own `fetch` is not checked here. Test-plan §5 requires the airplane-mode check before the OTA update.

## Success Criteria (Summary)

- No outage in the table signs the shopper out, shows an empty state or removes saved data.
- A paused project shows the offline message on My lists, a list and the Store tab.
- A 500 still shows an error.
