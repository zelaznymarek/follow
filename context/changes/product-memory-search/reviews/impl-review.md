<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Remembered Products: Search and Zone Change (S-07)

- **Plan**: context/changes/product-memory-search/plan.md
- **Scope**: Full plan (`8d4b1f6..921cf1d`)
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-29
- **Verdict**: APPROVED
- **Findings**: 0 critical, 1 warning, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success criteria re-run on 2026-12-29: the related Jest files pass (110 tests), the full suite passes (380 tests) and
`tsc --noEmit` is clean. Lint exits without errors, with 3 warnings and 3 infos across the project. The database
tests were not re-run, because they need Docker outside the agent's sandbox; they passed in Phase 2 (241 tests) and no
database file has changed since. The web and Pixel 5 checks were confirmed by the user. Findings come from reading
the code; none of the failure scenarios was reproduced.

## Findings

### F1 — A zone change reported as offline can still be saved later

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/products.ts:51
- **Detail**: After 5 s `run` reports "offline" and aborts its signal, but `setProductZone` does not pass the signal to the request, as `src/lib/request.ts:32` asks of such writes and `sendItemMark` does. With an expired sign-in token on a poor connection the request can still be waiting to be sent. The user reads "Changing the zone needs a connection.", gives up, and the product moves on every list anyway. If they retried with another zone, the late request can overwrite the newer choice.
- **Fix**: Pass the signal on with `.abortSignal(signal)`, with a test. It cannot stop a request that already reached the server. `setItemQuantity` and `addListItem` have the same gap from S-04; record those as a follow-up.
- **Decision**: FIXED — zone change only; quantity and add are in `follow-ups/review-fixes.md`

### F2 — A confirmed zone change is not always written to the copy on the phone

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/hooks/use-list-items.ts:158
- **Detail**: `moveProduct` changes only what is on screen, and the effect that saves the copy skips rows that themselves came from the saved copy (`loaded: false`). If the items have not loaded, the zone change succeeds and the refresh fails, the list reopened offline shows the product under its old zone. The database is right, and the next successful load repairs the copy. `removeItem` already writes to the copy directly.
- **Fix**: Add `moveSavedProduct` next to `removeSavedItem` in `src/lib/saved-lists.ts` and call it from `moveProduct`, with a test that starts from a saved copy.
- **Decision**: FIXED

### F3 — With two rows saving, a saved quantity can show its old value

- **Severity**: 👁 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/app/(app)/(lists)/lists/[id].tsx:121
- **Detail**: A quantity is shown only when its refresh answers. If another change starts a newer refresh meanwhile, the first answer is dropped and the editor closes on the old quantity until the newer one arrives. If that one fails, the old value stays on screen. This predates the change; changing a zone is one more way to trigger it.
- **Fix**: In a follow-up, show the confirmed quantity at once, as `moveProduct` does for zones.
  - Strength: Same pattern as zones and removal.
  - Tradeoff: Touches quantity editing, which this change does not cover.
  - Confidence: MEDIUM — the interplay with an older load needs a test.
  - Blind spot: How often two rows are saved within seconds is not known.
- **Decision**: DEFERRED — recorded in `follow-ups/review-fixes.md`

### F4 — A successful move is not announced to screen readers

- **Severity**: 👁 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/components/list-items-view.tsx:212
- **Detail**: After Save the row is removed and created again under another heading. Focus is not moved and nothing says that it worked, so a TalkBack user may lose their place. Errors are announced. The effect has not been confirmed on a phone.
- **Fix**: Check with TalkBack in a follow-up; if confirmed, announce for example "Milk moved to Bakery".
  - Strength: The need is confirmed before code is added.
  - Tradeoff: The gap stays until then.
  - Confidence: MEDIUM — Android may handle focus better than the code suggests.
  - Blind spot: VoiceOver is untested.
- **Decision**: DEFERRED — recorded in `follow-ups/review-fixes.md`

### F5 — No test that a new zone is then offered in the add form

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: __tests__/list-screen-test.tsx:711
- **Detail**: The plan's test contract says a new zone "is then offered in the form". The test looks for it in another row's picker instead. Both read the same zones, so the behaviour is very likely right.
- **Fix**: In the same test, type an unknown name in the form and expect the new zone among the choices.
- **Decision**: FIXED

### F6 — The swipe fix is not mentioned in the plan

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: src/components/swipe-to-mark.tsx:13
- **Detail**: `e6ece80` makes swiping less sensitive. The user asked for it during the Phase 4 device check, and the deploy plan records it, but this change's own documents do not.
- **Fix**: Add a short addendum to plan.md.
- **Decision**: FIXED — addendum in plan.md
