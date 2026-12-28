<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Add a product with its zone (S-04)

- **Plan**: context/changes/add-product-with-zone/plan.md
- **Scope**: Full plan (`fbb7daf..b7fbae9`)
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-28
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | WARNING |

Plan drift check: no planned production behaviour is missing and nothing from "What We're NOT Doing" was built. Small harmless differences: `Chip` uses `aria-checked` (react-native-web ignores `accessibilityState`), a blank quantity is left out of the RPC call so SQL's `default null` applies, and row actions do not refresh after an offline result.

Success criteria (2026-12-28):

| Criterion | Result |
|---|---|
| Lint (2.1 / 3.1 / 4.1) | PASS: 3 warnings, none in changed files |
| Types (1.3 / 2.2 / 3.2 / 4.2) | PASS |
| Jest (2.3 / 3.3 / 4.3) | PASS: 25 suites, 205 tests |
| Generated types (1.2) | PASS: `products`, `list_items`, `add_list_item` present; script not re-run |
| Database tests (1.6) | NOT RE-RUN: the sandbox blocks the Supabase CLI. Recorded as passing at `27857dc`; no SQL has changed since |
| Dry-run push (1.1) | NOT RE-RUN: remote, run by the user in Phase 1 |
| Manual 4.7 | PASS: airplane mode on the Pixel 5, confirmed by the user after the review |

## Findings

### F1 — A saved change looks unsaved when the refresh after it fails

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/app/(app)/(lists)/lists/[id].tsx:130-153, src/hooks/use-list-items.ts:39-54
- **Detail**: On a weak connection the write can succeed while the refresh after it fails. The hook keeps the old items, so a quantity changed from `2` to `300g` shows `2` again, and a removed row stays on screen. The hook also drops freshly loaded items when only the products request fails. No data is lost and Retry corrects the display. No test covers "write ok, refresh offline".
- **Fix**: Apply confirmed quantity changes and removals to the hook's items locally, keep loaded items even when products fail, and add the missing test.
  - Strength: `setItemQuantity` already returns the saved value, which nothing uses today.
  - Tradeoff: The hook gains a way to change its items besides loading; an added item would still wait for a refresh.
  - Confidence: HIGH — the path was traced through the hook and the screen.
  - Blind spot: S-05 (offline marking) may reshape this hook.
- **Decision**: SKIPPED

### F2 — Web screen readers never hear an item's quantity

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/list-items-view.tsx:166-173, src/components/button.tsx:15-39
- **Detail**: The label "Quantity for Milk" replaces the visible `2`, and the value is passed only through `accessibilityValue`. The installed react-native-web forwards only `aria-valuetext` / `accessibilityValueText`, so on web the value is lost. The plan's label contract caused this; the added `Button` prop fixes it on native only.
- **Fix**: Put the value in the label ("Quantity for Milk, 2"), remove the `accessibilityValue` prop from `Button`, and update the tests.
- **Decision**: SKIPPED

### F3 — Zone chips cannot be selected with Space on web

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/chip.tsx:19-24
- **Detail**: react-native-web accepts Space only for role `button`, so a chip with role `radio` reacts only to Enter. Space is the standard key for a radio.
- **Fix**: Handle Space on web in `Chip`.
- **Decision**: SKIPPED

### F4 — A list deleted on another device is not recognised as gone

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Pattern Consistency
- **Location**: src/app/(app)/(lists)/lists/[id].tsx:88-90, 125-153
- **Detail**: Adding to such a list shows "Couldn't add the product. Try again." and the items become "No products yet"; every retry fails the same way. The list itself is loaded only on mount. The zone screen handles this case with `zoneIsGone` / `markMissing`.
- **Fix**: After an `error` result, check `fetchList(id)` again and switch to "This list no longer exists." when it returns null.
  - Strength: Follows the pattern in `store/zones/[id].tsx`.
  - Tradeoff: One more request after a failed write.
  - Confidence: HIGH — the same pattern works on the zone screen.
  - Blind spot: How often one account uses two devices at once.
- **Decision**: SKIPPED

### F5 — Editing an item removed elsewhere drops the row without a message

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/app/(app)/(lists)/lists/[id].tsx:130-137, src/components/list-items-view.tsx:101-119
- **Detail**: Saving a quantity on an item another device removed returns `error`; the refresh then unmounts the row, so its error message is never shown. The resulting list is correct.
- **Fix**: Accept as is, or show a screen-level notice when the item is gone after the refresh.
- **Decision**: SKIPPED

### F6 — No test changes an existing quantity to another value

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: __tests__/list-screen-test.tsx:363-431
- **Detail**: Phase 4 asks for tests of "setting, changing and clearing a quantity". Setting and clearing are tested, changing `2` to another value is not. All three use the same save path.
- **Fix**: Add a test that changes Milk from `2` to `300g`.
- **Decision**: SKIPPED

### F7 — The kitchen sink does not show every form state

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/app/kitchen-sink.tsx:68-73
- **Detail**: CLAUDE.md asks for every state of a new view. The add form has no sample with a field, zone or request error or while submitting, and the rows have none while saving or removing. The plan's own list of states is complete.
- **Fix**: Add samples for the error states through a kitchen-sink-only prop, as `ListItemsView` has.
- **Decision**: SKIPPED
