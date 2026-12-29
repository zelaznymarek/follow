<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Mark List Items Bought or Unavailable, Even Offline (S-05)

- **Plan**: context/changes/offline-marking/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-29
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 5 observations

Reviewed range: `8bb3b62..160b304`. Lint, type check and 324 Jest tests pass; `package.json` and `app.json`
are unchanged. The pgTAP tests were not rerun: they passed in Phase 1 and `supabase/` has not changed since
`ad8ce8a`. Manual checks rest on the user's confirmation.

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | WARNING |

## Findings

### F1 — A failed storage read lets the next swipe erase waiting marks

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/lib/device-storage.ts:29-32, src/lib/waiting-marks.ts:61, 111-129
- **Detail**: `readStored` returns `null` both when nothing is stored and when `getItem` throws. If a read fails while Milk and Bread wait offline, the next swipe on Eggs saves only `[Eggs]`, and the other two marks are never sent. A probe with one throwing read confirmed it. Failed writes are handled, failed reads are not. The trigger should be rare and was not seen on a device.
- **Fix**: Tell a failed read apart from a missing value. After a failed read, keep the change in `unsavedChanges` instead of writing, and test it with a throwing `getItem`.
  - Strength: Reuses the existing path for failed writes; marks from before the failure stay stored.
  - Tradeoff: `device-storage` needs a second kind of result, and the new mark lives in memory until a later save succeeds.
  - Confidence: HIGH — the mechanism is visible in the code and was reproduced.
  - Blind spot: How often reads fail in expo-sqlite on a real phone.
- **Decision**: FIXED

### F2 — Key safety rules can be removed without a test failing

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Success Criteria
- **Location**: src/app/(app)/_layout.tsx:12, src/app/(app)/(lists)/lists/[id].tsx:43, 68, 130, src/hooks/use-list-items.ts:72, src/hooks/use-list.ts:36, src/hooks/use-shopping-lists.ts:33
- **Detail**: Each of these was removed alone and all 324 tests still passed: starting the mark sender in the signed-in layout (marks would go out only at sign-out), the session check after deleting a list or removing an item, the stale-answer guard in the three load hooks, and the user in the open list's key. The code is correct today.
- **Fix**: Add tests for the sender start and the two session checks first, then one out-of-order answer per hook and an account switch on the open list.
  - Strength: Protects the rules that keep marks and saved lists safe.
  - Tradeoff: About seven more tests; no production code changes.
  - Confidence: HIGH — each gap was shown by breaking the code.
  - Blind spot: None significant.
- **Decision**: FIXED

### F3 — The sender can stop until the app restarts

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/mark-sender.ts:99-104, 85
- **Detail**: If the marks are gone between the check at line 99 and the first read in `sendAll`, `runs.delete` runs before `runs.set`. The finished run stays in the map and every later call returns it. Marks stay stored but are not sent until a restart. It needs another web tab or a failed read within microseconds; a forced probe reproduced it.
- **Fix**: Store the run only if it has not already ended, and test it with an empty second read.
- **Decision**: SKIPPED

### F4 — With a fast phone clock a late request can beat a newer mark

- **Severity**: 👁 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261228202017_add_list_item_marks.sql:32, 45, src/lib/list-items.ts (comment on `sendItemMark`)
- **Detail**: Future times are stored as `now()`, as planned. If the phone clock is ahead, a timed-out request that lands after a newer mark gets the later time and wins. The comment calling such a request harmless is therefore too strong. It needs a fast clock and a cancelled request that still arrives. Found by reading the SQL, not reproduced.
- **Fix A ⭐ Recommended**: Correct the comment and accept the limit.
  - Strength: No migration; phones normally keep network time.
  - Tradeoff: The rare wrong mark remains possible.
  - Confidence: HIGH — two unlikely conditions must meet.
  - Blind spot: Users who set their clock by hand.
- **Fix B**: Also send the phone's current time, so the database can correct the offset.
  - Strength: Fixes the ordering for wrong clocks in general.
  - Tradeoff: A new migration and function signature, while installed apps still use the old one.
  - Confidence: MEDIUM — network delay still blurs the offset.
  - Blind spot: Not prototyped.
- **Decision**: FIXED (Fix A; the limit is accepted)

### F5 — A direct API call can freeze the caller's own item

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/migrations/20261228202017_add_list_item_marks.sql:12
- **Detail**: The column grant, needed because the function is `security invoker`, lets a signed-in client write a far-future `marked_at` directly. `set_item_mark` then ignores every later mark but returns `true`. Row security limits this to the user's own items, and the app never does it.
- **Fix**: Accept it; no change now. A trigger that limits `marked_at` to `now()` would close it if lists are ever shared.
- **Decision**: SKIPPED

### F6 — An open list can save older data over its saved copy

- **Severity**: 👁 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/hooks/use-list-items.ts:120-124
- **Detail**: The effect saves all rows whenever `rows` or `list` changes. With one list open in two web tabs, a delivery in one tab removes the other tab's delivered mark from the saved copy (reproduced). The copy is also saved with the old saved title when only the title request fails, while the plan asks for both to be loaded. Server data stays correct and the next load repairs the copy.
- **Fix**: Accept it, like the known limit for a second device. Saving only after a load would remove the two-tab case.
  - Strength: No new code in the most delicate hook.
  - Tradeoff: An offline web tab can show an outdated mark until the next load.
  - Confidence: HIGH — the phone has only one tab.
  - Blind spot: None significant.
- **Decision**: ACCEPTED (server data stays correct and the next load repairs the copy)

### F7 — Two copies of the timeout helper

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/providers/session-provider.tsx:114-120, src/lib/request.ts:37-43
- **Detail**: This change exports `timeout` from `request.ts`, but the session provider keeps an identical private copy.
- **Fix**: Import the shared one in the session provider and delete the copy.
- **Decision**: SKIPPED

## Noted, no action needed

- The 30 s timer runs for the whole signed-in session, not only while marks wait. Without marks it does one small storage read and sends nothing.
- Light "Bought" text uses Green step 12, because step 11 misses 4.5:1 (recorded in `tokens.md`).
- Additions outside the plan serve it: `session-check.ts`, `Button` `toggled`, `Card` `type`, two extra test files.
