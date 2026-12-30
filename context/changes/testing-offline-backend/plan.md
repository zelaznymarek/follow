# Offline and Unreachable Backend Implementation Plan

## Overview

Test-plan rollout Phase 4, Risk #6. With no signal the app already behaves well, but a paused Supabase project (HTTP 540)
signs out a shopper whose token has expired, and most outages show an error instead of the offline message. This plan
fixes that in one place, the `fetch` both Supabase clients use, and proves it with tests that fake only the network and the
device storage.

## Current State Analysis

- `src/lib/request.ts:55-68` reports `offline` only for `status: 0` (a rejected `fetch`) or the 5 s deadline. Any other
  failed HTTP answer is `error`.
- auth-js treats 500–504, 520–530 and a rejected `fetch` as network failures. A 540, a 544 or an empty 404 during a token
  refresh is not one, so auth-js deletes the stored session and emits `SIGNED_OUT`.
- After a failed refresh, auth-js answers from memory for 60 s without asking the server. During that time supabase-js
  sends data requests with the public key instead of the user's token. The database refuses them, and screens say "Couldn't
  load…" even though the connection is back.
- An empty 404 is turned by postgrest-js into a success without data: the list screen then deletes the saved copy and its
  waiting marks (`src/hooks/use-list.ts:44-47`).
- Screens already tell `offline` from `error`; they need no change.

## Desired End State

While the backend is unreachable, a signed-in shopper stays signed in, sees the offline message of each screen, and keeps
the saved lists and marks. After the connection returns, no screen shows an error only because the token is not refreshed
yet. Real server errors still show as errors. Verified by `npm test`.

### Key Discoveries:

- `global.fetch` in `createClient` carries both auth and data requests (`src/lib/supabase.ts:20-28`, `supabase.web.ts`), and
  both libraries already handle a rejected `fetch` correctly (research, finding 1).
- Both real client modules load in Jest when `expo-sqlite/localStorage/install` is mocked and the two `EXPO_PUBLIC_*`
  variables are set before `require` (checked while planning; both reproduce the 540 sign-out).
- Retry about 30 s after reconnecting with an expired token shows "Couldn't load your lists." today (checked while planning).
- auth-js 2.119.1 has no public way to skip its 60 s pause (`GoTrueClient.ts:5071-5078`, `:5215`).
- `__tests__/new-device-restore-test.tsx:58-150` is the harness to copy.

## What We're NOT Doing

- No change to screens, hooks, messages, `request.ts` or the session provider.
- A plain 500 stays an error: it can be a bug in a database function.
- A Wi-Fi login page (HTML with status 200) stays an error while the token is valid. Tests pin this.
- No automatic reload after reconnecting, and no attempt to skip the 60 s pause by touching auth-js internals. For up to
  about a minute after reconnecting with an expired token, Retry can still show the *offline* message.
- No phone check and no pausing of the hosted project in this change. Test-plan §5 still requires the Pixel 5 check
  before the OTA update that ships this.
- No handling of malformed saved copies (research, finding 4).
- Web behaviour is not tested beyond the client wiring (test-plan §7).

## Implementation Approach

A new module creates the `fetch` for both clients. It passes requests and answers through unchanged, and rejects with a
`TypeError`, exactly as a missing network does, in two cases:

1. **The answer means the backend is unreachable**: status 502–504, 520–530, 540 or 544, or 404 with an empty body.
2. **The request would go out without the user although a session is stored**: a `/rest/v1/` request whose bearer is the
   public key. This happens only while an expired token cannot be refreshed. The request is not sent.

Everything downstream follows from existing behaviour: auth-js keeps the session, `request.ts` reports `offline`, and the mark
sender keeps the marks.

## Critical Implementation Details

- **Reading the 404 body**: check the status first and clone the response only for a 404. Reading the body of the original
  would leave none for the caller, and the phone's `fetch` (Expo's own) has not been exercised with clones by this project.
- **Fake timers**: `renderRouter` turns on Jest's fake timers, so a real wait hangs without output. Use
  `await act(async () => jest.advanceTimersByTimeAsync(ms))`, in separate steps for start-up (3 s) and load (5 s): the signed-in
  screens mount only when the first `act` ends.
- **Mounted tabs**: earlier tabs stay mounted, so look for exact texts and never count alerts.

## Phase 1: Keep the session and report offline

### Overview

Failing tests first, then the wrapper with rule 1, used by both clients.

### Changes Required:

#### 1. Tests for the wrapper

**File**: `__tests__/supabase-fetch-test.ts` (new)

**Intent**: Pin which answers count as unreachable, with statuses written by hand rather than imported from the module.

**Contract**: Rejects with `TypeError` for 502, 503, 504, 520, 530, 540, 544 and 404 with an empty body. Returns the same response,
with a readable body, for 200, 200 with HTML, 204, 400, 401, 404 with a JSON body, 409, 500, 501, 519 and 531. A rejected
`fetch` passes through unchanged. The input and init, abort signal included, reach `fetch` unchanged.

#### 2. Tests for the real clients

**File**: `__tests__/supabase-client-test.ts` (new)

**Intent**: Prove that both client modules use the wrapper and that auth-js then keeps the session.

**Contract**: For `@/lib/supabase` and `@/lib/supabase.web`, with an expired session under `follow-auth` and `globalThis.fetch`
faked: after a 540, a 544 and an empty 404, `getSession()` leaves the session in storage and no `SIGNED_OUT` is emitted. A
refresh the server really rejects (400 with `error_code: refresh_token_not_found`) still removes it. With a 540, signing in
returns a retryable auth error, which the provider shows as "Can't reach the server…". `signOut({ scope: 'local' })` with a
540 still clears the session. Reset modules per case and call `stopAutoRefresh()` at the end.

#### 3. The wrapper

**File**: `src/lib/supabase-fetch.ts` (new)

**Intent**: One place that decides when the backend counts as unreachable. It logs the status it rejects, because `offline`
results are not logged and a paused project would otherwise leave no trace.

**Contract**: Exports `createSupabaseFetch(...)`, returning a function with the type of `fetch`. It calls `globalThis.fetch` at request time,
so tests can replace it. The warning has the tag `[supabase-fetch]`, the status and the path, without query, headers or body.

#### 4. Client wiring

**File**: `src/lib/supabase.ts`, `src/lib/supabase.web.ts`

**Intent**: Send every request of both clients through the wrapper.

**Contract**: `createClient` options gain `global: { fetch: createSupabaseFetch(...) }`; the rest is unchanged.

### Success Criteria:

#### Automated Verification:

- Before the wrapper is wired, the 540, 544 and empty-404 client tests fail because the session is gone
- Wrapper and client tests pass: `npx jest supabase-fetch supabase-client`
- Full test suite passes: `npm test`
- Lint and types pass: `npm run lint` and `npx tsc --noEmit`

**Implementation Note**: This phase needs no manual check. If a client test passes before the wrapper is wired, stop: it does not test
the defect.

---

## Phase 2: Reconnecting with an expired token

### Overview

Adds rule 2, so that a data request is never sent as nobody while the user has a session that waits to be refreshed.

### Changes Required:

#### 1. Rule for requests without the user

**File**: `src/lib/supabase-fetch.ts`

**Intent**: Report such a request as offline instead of letting the database refuse it, which reads as an error.

**Contract**: The factory receives the public key and a function that tells whether a session is stored; the clients pass a check of
`SUPABASE_STORAGE_KEY` in their own storage. The rule needs all three: path under `/rest/v1/`, no `Authorization` or one equal to
`Bearer <public key>`, and a stored session. Auth requests are never held back. Without a stored session, requests pass.

#### 2. Tests

**File**: `__tests__/supabase-fetch-test.ts`, `__tests__/supabase-client-test.ts`

**Intent**: Pin each of the three conditions, and the way back to normal after the pause.

**Contract**: Wrapper: rejected without calling `fetch` when all three hold; sent when any one does not (user's token, auth path, no
stored session). Client: expired token and rejecting `fetch` until the refresh gives up; then the server works. A select within the
pause has `status: 0` and sends no REST request; after more than 60 s the token is refreshed and the select returns
the rows with the new token.

### Success Criteria:

#### Automated Verification:

- Before the rule is added, the reconnect test fails with a 401 instead of `status: 0`
- Wrapper and client tests pass: `npx jest supabase-fetch supabase-client`
- Full test suite passes: `npm test`
- Lint and types pass: `npm run lint` and `npx tsc --noEmit`

---

## Phase 3: Whole-app outage tests

### Overview

Shows what the shopper sees: the whole app runs, with only `fetch` and the device storage faked.

### Changes Required:

#### 1. Outage tests

**File**: `__tests__/unreachable-backend-test.tsx` (new)

**Intent**: For each kind of outage, prove that the session survives and that screens say offline, never sign-in or emptiness.

**Contract**: Harness from `new-device-restore-test.tsx`, with a new client per test built with the real `createSupabaseFetch`,
`autoRefreshToken: true`, and `globalThis.fetch` faked. Stub the splash overlay and `ReanimatedSwipeable`
(`__tests__/list-screen-test.tsx:88-92`). The session and the saved lists are hand-written JSON under their storage keys.

| Server | Valid token | Expired token |
|---|---|---|
| rejects, hangs, 503, 540, 544, 404 with an empty body | offline | offline |
| 500 with JSON | error | offline |
| 200 with HTML (Wi-Fi login page) | error | offline |

Each case checks My lists, one saved list and the Store tab for the exact text, and also that:

- the Sign in button is absent and `follow-auth` is still stored;
- the saved list, its item and its stored copy are still there;
- "No lists yet", "Name your store" and "This list no longer exists." are absent.

Further cases:

- nothing saved: 540 shows "You're offline — lists will load when you're back online." and "This list hasn't been opened on this phone yet. Connect to load it.";
- expired token and 540: a screen first opened after the refresh has given up (over 30 s) still says offline;
- a waiting mark is still stored after a 540 and after an empty 404 to `set_item_mark`;
- a valid token: Retry after a 540 loads the lists and the message goes away;
- an expired token: Retry soon after reconnecting shows offline and not an error; after the 60 s pause it loads the lists;
- signed out: signing in during a 540 shows "Can't reach the server. Check your connection and try again."

#### 2. Existing store failure test

**File**: `__tests__/new-device-restore-test.tsx`

**Intent**: Its fake server answers 503 and expects the error text, which the app no longer shows for a 503.

**Contract**: The `storeFails` answer becomes 500. The expectations stay, because the test is about never offering a new store.

### Success Criteria:

#### Automated Verification:

- Outage tests pass: `npx jest unreachable-backend new-device-restore`
- Each deliberate break turns the matching cases red, and is reverted: remove 540 from the list; skip the empty-404 rule; skip the stored-session rule; add 500 to the list
- Full test suite passes: `npm test`
- Lint and types pass: `npm run lint` and `npx tsc --noEmit`

**Implementation Note**: If a case fails for a reason other than the two rules, it is a new defect: stop and report it; do not adjust the
expectation.

---

## Phase 4: Test plan

### Overview

Records the pattern, the rule and what is still unchecked.

### Changes Required:

#### 1. Cookbook and notes

**File**: `context/foundation/test-plan.md`

**Intent**: Let the next contributor add an outage test, and make the pending phone check hard to miss.

**Contract**: §6.5 replaces its TBD line with: which answers count as unreachable and where that is decided, which test to copy for which question,
the fake-timer steps, the deliberate breaks, and this checklist for the Pixel 5 in airplane mode:

1. Open a list online, close the app, go offline, start it: signed in, saved list and offline message.
2. The same with an expired token (closed for over an hour, or overnight): signed in.
3. Offline: a list never opened on this phone, and the Store tab, show the offline message, not emptiness.
4. Reconnect and press Retry: no error; the data loads within about a minute.

§6.6 gains a Phase 4 note: the defect found and fixed; phone check **not run** and due before the OTA update (§5); the real
answer of a paused project never observed; malformed saved copies not covered. The §4 count of Jest files is updated.

### Success Criteria:

#### Automated Verification:

- No TBD is left in §6.5: `grep -n "TBD — see §3 Phase 4" context/foundation/test-plan.md` finds nothing
- Every file and test named in §6.5 exists

#### Manual Verification:

- You have read §6.5 and §6.6, and agree with the checklist and the pending phone check

---

## Testing Strategy

### Unit Tests:

- Wrapper: each status on both sides of the rule, each condition of the stored-session rule, unchanged pass-through.

### Integration Tests:

- Real client modules against a fake `fetch`: session kept, really rejected refresh, sign-in, sign-out, reconnect.
- Whole app against the outage table.

### Manual Testing Steps:

None in this change. The §6.5 checklist runs before the OTA update.

## Performance Considerations

One header check and one storage check per data request; both are local. A 540 during a refresh is now retried by auth-js
for up to about 30 s, as other network failures are. Screens stay bounded by the existing 3 s and 5 s limits.

## Migration Notes

No stored format changes and no native changes, so it can ship as an OTA update. Rollback is a revert. A write that gets a 504 or 544 may have
landed although the app says it needs a connection; the 5 s deadline already has the same effect (`src/lib/request.ts:14-19`).

## References

- Related research: `context/changes/testing-offline-backend/research.md`
- Similar implementation: `__tests__/new-device-restore-test.tsx:58-150`
- Requirement: `context/foundation/infrastructure.md:97`, `:105`
- Supabase status codes: https://supabase.com/docs/guides/troubleshooting/http-status-codes

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Keep the session and report offline

#### Automated

- [x] 1.1 Before the wrapper is wired, the 540, 544 and empty-404 client tests fail because the session is gone — 86beb14
- [x] 1.2 Wrapper and client tests pass: `npx jest supabase-fetch supabase-client` — 86beb14
- [x] 1.3 Full test suite passes: `npm test` — 86beb14
- [x] 1.4 Lint and types pass: `npm run lint` and `npx tsc --noEmit` — 86beb14

### Phase 2: Reconnecting with an expired token

#### Automated

- [x] 2.1 Before the rule is added, the reconnect test fails with a 401 instead of `status: 0` — 9279167
- [x] 2.2 Wrapper and client tests pass: `npx jest supabase-fetch supabase-client` — 9279167
- [x] 2.3 Full test suite passes: `npm test` — 9279167
- [x] 2.4 Lint and types pass: `npm run lint` and `npx tsc --noEmit` — 9279167

### Phase 3: Whole-app outage tests

#### Automated

- [x] 3.1 Outage tests pass: `npx jest unreachable-backend new-device-restore` — 5b2e753
- [x] 3.2 Each deliberate break turns the matching cases red, and is reverted: remove 540 from the list; skip the empty-404 rule; skip the stored-session rule; add 500 to the list — 5b2e753
- [x] 3.3 Full test suite passes: `npm test` — 5b2e753
- [x] 3.4 Lint and types pass: `npm run lint` and `npx tsc --noEmit` — 5b2e753

### Phase 4: Test plan

#### Automated

- [x] 4.1 No TBD is left in §6.5: `grep -n "TBD — see §3 Phase 4" context/foundation/test-plan.md` finds nothing — c304779
- [x] 4.2 Every file and test named in §6.5 exists — c304779

#### Manual

- [x] 4.3 You have read §6.5 and §6.6, and agree with the checklist and the pending phone check — c304779
