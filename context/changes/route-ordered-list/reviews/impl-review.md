<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Route-ordered List Implementation Plan

- **Plan**: context/changes/route-ordered-list/plan.md
- **Scope**: Full plan (`05cd6cf..449c505`)
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-29
- **Verdict**: APPROVED
- **Findings**: 0 critical, 1 warning, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success criteria re-run on 2026-12-29: the three planned Jest commands pass (37, 52 and 88 tests), the full
suite passes (351 tests), Biome on the changed files and `tsc --noEmit` are clean, and the Android fingerprint
is `7c659defc2f12bd944574fbecaffd57cb2956734`. The Phase 3 Pixel 5 checks were confirmed by the user; the
opening times were measured from a screen recording.

## Findings

### F1 — Fresh items are described as the saved copy when only products fail

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/hooks/use-list-items.ts:96, src/app/(app)/(lists)/lists/[id].tsx:142
- **Detail**: If the items load but the remembered products fail, the screen says "You're offline. Showing the list saved on this phone." or "Couldn't refresh this list…", although the items came from the server just now. The wording predates this change and the plan keeps it. New here: the items are shown first, so the message and Retry appear above them later (up to about 5 s) and push the rows down while the shopper may be swiping.
- **Fix A ⭐ Recommended**: Record it as a follow-up change: report the products failure on its own and show it with its own Retry in place of the add form.
  - Strength: Corrects the text and stops the jump, without reopening a plan that is verified and published.
  - Tradeoff: The wrong message stays until then; it needs the products request alone to fail.
  - Confidence: HIGH — the store failure already works this way in `renderAddProduct`.
  - Blind spot: How often products fail while items succeed has not been measured.
- **Fix B**: Make that change now, on this branch.
  - Strength: The jump never reaches `main`.
  - Tradeoff: Changes the hook's public type and several tests, and needs another OTA update and phone check.
  - Confidence: MEDIUM — how Retry and `savedMessage` combine needs care.
  - Blind spot: The published update has the current behaviour either way.
- **Decision**: FIXED via Fix A — recorded in `follow-ups/review-fixes.md`; the code is unchanged

### F2 — On web every zone heading is an h1

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/list-items-view.tsx:74
- **Detail**: `accessibilityRole="header"` without a level becomes `<h1>` in react-native-web, so a list with six zones has six h1 headings, while the visible list title is not a heading. Native is not affected.
- **Fix**: Give the zone headings level 2 on web (`aria-level`, which react-native-web reads) and the list title the header role.
- **Decision**: SKIPPED

### F3 — Saving a quantity still waits for products

- **Severity**: 👁 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/hooks/use-list-items.ts:90, src/app/(app)/(lists)/lists/[id].tsx:112
- **Detail**: `refresh()` resolves when both requests have settled, and the quantity editor stays in its saving state until then, so slow products can hold it for up to about 5 s after the items are back. This predates the change, and the plan keeps it on purpose.
- **Fix**: In a follow-up, let quantity changes and removals wait for the items only.
  - Strength: Items already settle on their own in `loadItems`.
  - Tradeoff: `refresh()` gets a second meaning, or the hook a second function.
  - Confidence: MEDIUM — a test pins the current contract and would change.
  - Blind spot: None significant.
- **Decision**: SKIPPED

### F4 — The roadmap still says S-06 is in planning

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: context/foundation/roadmap.md:50-51
- **Detail**: S-06 is `planning` although it is implemented, published and checked on the phone. S-05 is still `in-progress` although it is merged.
- **Fix**: Update both statuses when the changes are archived.
- **Decision**: SKIPPED

### F5 — Outdated comment in the hook test

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: __tests__/use-list-items-test.tsx:12
- **Detail**: It says "The marks are not shown on the screen yet", but the list screen has shown marks since S-05.
- **Fix**: Replace it with a line that says what the file tests now.
- **Decision**: SKIPPED

## Note: the spinner when a list is opened again

Not a finding: it predates this change, and reopening took 0.46 and 0.42 s against a target of one second. The
saved copy is read in a focus effect, after the first render (`src/hooks/use-list.ts:51`,
`src/hooks/use-list-items.ts:103`), so the first frames have nothing to show but the spinner. It does not wait
for the network. Reading the copy in the initial state on native would remove it; web must keep the effect,
because its first render has to match the server output.
