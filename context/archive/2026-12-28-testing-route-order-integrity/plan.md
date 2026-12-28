# Route-Order Integrity Tests Implementation Plan

## Overview

Rollout Phase 1 of `context/foundation/test-plan.md`. This change adds tests only and changes no app
behaviour:

- **Risk #1:** a new pgTAP suite, running against a local Supabase stack, proves that route edits keep
  every surviving zone exactly once, at a unique position, in the order the edits imply.
- **Risk #2:** Jest tests on the real Store stack, and on the real app tree, prove that a route edit
  followed by navigation that brings the Store tab back into focus shows the new state with no restart.

## Current State Analysis

- **The database owns route order.**
  - Appends go through the `zones_set_position` trigger: `max(position) + 1` under a store-row lock,
    and any position the client sends is overwritten.
  - Moves go through `move_zone`, which swaps a zone with its nearest neighbour and does nothing at
    either end.
  - A deferrable `unique (store_id, position)` constraint forbids duplicate positions
    (`supabase/migrations/20261121120000_create_store_and_zones.sql:56,90`,
    `supabase/migrations/20261121130000_harden_store_and_zones.sql:15-100`).
  - Deleting a zone is a plain delete, so gaps are expected (`src/lib/store.ts:129-135`; research
    finding 2).
- **No test exercises that SQL.** There is no `supabase/tests/` directory. The Jest tests that touch
  ordering mock the database and only check request shapes or canned orders (research finding 3).
- **The client side of Risk #2:**
  - `useStore` reloads only in `useFocusEffect` (`src/hooks/use-store.ts:47-51`).
  - The Store tab is the only view that shows zone order today (research finding 5).
  - The existing zone-screen tests stub the Store screen (`__tests__/zone-screen-test.tsx:22-31`), so
    nothing checks what the Store tab shows after coming back. S-03 review listed "re-focus refetch
    (push then back …)" as not covered
    (`context/archive/2026-11-21-store-and-zones/reviews/impl-review-phase-2.md:71`).
- **Out of scope here:** app-resume and cross-device staleness is missing behaviour, not a regression
  (research finding 6). This change does not fix or test it.

## Desired End State

- `npx supabase test db` against the local stack runs three files:
  - a pinned test-helper setup file;
  - a smoke file for the helpers;
  - a route-order suite whose scenarios each compare a hand-written zone-name sequence and check unique
    positions.
- Breaking the SQL ordering rules in the local database makes the suite fail.
- `npm test` includes two new screen tests that fail if the Store tab stops reloading on focus:
  - one on the real Store stack (push and back);
  - one on the real app tree (tab switch), or, if Jest cannot drive NativeTabs focus, a recorded manual
    check instead.
- `context/foundation/test-plan.md` §6.1–6.3 describe the patterns shipped, and the app-resume gap is
  recorded for a separate change.

### Key Discoveries:

- Supabase's documented helper setup installs `basejump-supabase_test_helpers` through dbdev, which
  makes the local database download from `api.database.dev` on every run. This plan copies 0.0.6 into
  the repo and pins it there instead (Context7, Supabase "pgtap-extended" guide, checked 2026-12-28).
- **The pgTAP file shape** follows Supabase's guide:
  `begin; create extension if not exists pgtap with schema extensions; select plan(n); … select * from finish(); rollback;`.
  `supabase test db` runs every file in `supabase/tests/` in name order (Context7, Supabase "testing RLS"
  guide, checked 2026-12-28).
- `move_zone` is `security invoker` and `authenticated` holds `update (name, position)` on `zones`
  (`…harden_store_and_zones.sql:10-11,102-103`). Running the suite as `authenticated` therefore also
  proves that the grants the app relies on work.
- **One store per user** (`unique (user_id)`, `…create_store_and_zones.sql:14`), so each scenario needs
  its own test user.
- **Supabase CLI and the sandbox:**
  - The CLI cannot run inside the sandbox. It writes `~/.supabase/telemetry.json` and needs the Docker
    socket (observed 2026-12-28; research Open Question 2).
  - Every `supabase` command in this plan needs the user's permission to run outside the sandbox
    (CLAUDE.md hard rule).
- **Jest precedents:**
  - `__tests__/store-name-screen-test.tsx:172-182` already mounts the real `store/_layout`.
  - `__tests__/root-layout-test.tsx:1-55` mounts the full `./src/app` tree, NativeTabs included, with
    `@/hooks/use-session`, `@/providers/session-provider`, `@/lib/shopping-lists`, `@/lib/store` and
    the splash overlay mocked.
- **The `@/lib/store` mock must cover** what the Store, store name and zone screens import: `fetchStore`,
  `fetchZone`, `createStore`, `renameStore`, `addZone`, `renameZone`, `deleteZone`, `moveZone`,
  `STORE_NAME_MAX_LENGTH`, `ZONE_NAME_MAX_LENGTH` (`src/lib/store.ts:8-141`).
- **Mounting.** Native tabs keep screens mounted (`src/app/(app)/store/index.tsx:54`), so a tab switch
  should refocus the screen, not remount it. Whether this holds under Jest is not yet verified.

## What We're NOT Doing

- **App behaviour:** no changes. No app-resume or `AppState` refetch, and no test for it (it would fail
  against current code). It is recorded as a gap in Phase 5.
- **No database access-contract tests.** Owner access, stranger isolation, `anon` denial and the
  arbitrary-`position` column-grant note belong to rollout Phase 2 (#3, #4).
- **No concurrency tests.** Two sessions racing on the store-row lock can't be expressed in one pgTAP
  transaction, and a double tap is already guarded by `__tests__/store-screen-test.tsx:206`.
- **No client unit tests for ordering.** There is no client ordering code (research, "What the client
  does with order").
- **No S-04 inline zone picker tests** (not built). The trigger test covers FR-024's ordering half.
- **No npm scripts, CI wiring or `/verify` changes.** Those belong to rollout Phase 5.
- **Nothing against the hosted project.** No `--remote` or `--linked`, and no migration files.

## Implementation Approach

Work runs cheapest and highest-signal first: the database runner, then the database suite for the High × High
ordering risk, then the push → back screen test (certain to work), then the tab-switch test (might not
work under Jest), then documentation. Expected values come from the scenario descriptions and are
written by hand. They never come from production SQL or a helper. Each test phase ends with a deliberate
break, which proves the new tests fail for the reason they exist. Breaks happen only in the local
database or the working tree and are always reverted.

## Critical Implementation Details

- **The setup file persists.** `000-setup-tests-hooks.sql` runs outside a transaction on every
  `supabase test db` run and leaves the `tests` schema in the local database, so it must be idempotent
  (`create schema if not exists`, `create or replace function`). `npx supabase db reset` locally removes
  it, and the next run puts it back.
- **Guard against a fresh mount in the tab-switch test.** If NativeTabs under Jest remounts the Store
  screen on a tab switch, a freshness assertion passes even with no focus reload. That is the "mounting
  fresh" anti-pattern. Text typed into the Add zone field before the switch must still be there
  afterwards. That proves it is the same screen instance.

## Phase 1: Local pgTAP runner

### Overview

Prove that the local stack and `supabase test db` work on this machine, and add the pinned test helpers
so later suites can sign in as a test user.

### Changes Required:

#### 1. Verify the local stack

**File**: none (commands only)

**Intent**: Confirm the CLI's local targets before writing tests, without touching the hosted project.
Read `npx supabase test db --help` and `npx supabase db reset --help` (CLI 3.2.0) to confirm the local
target and the flag that selects it. Then run `npx supabase start` and an empty `npx supabase test db`.
Each command runs outside the sandbox, only with the user's permission.

**Contract**: The commands to use later are written into Phase 5's §6.3 text. Never use `--remote` or
`--linked`.

#### 2. Pinned test helpers

**File**: `supabase/tests/000-setup-tests-hooks.sql`

**Intent**: Give tests `tests.create_supabase_user`, `tests.get_supabase_uid` and
`tests.authenticate_as` without any network access at test time.
- Copy the SQL of `basejump-supabase_test_helpers` 0.0.6 (MIT) once from its published source. Fetching
  it is one network request that needs the user's approval for the host.
- Change only what is needed to make it idempotent and runnable as a plain file.
- End with a one-assertion pgTAP no-op, as Supabase's hook example does.

**Contract**: Header comment with the source URL, the version 0.0.6, the MIT licence notice and a list
of local edits. The file creates `pgtap` in schema `extensions` and the `tests` schema with the helper
functions. It is never a migration and never reaches the hosted project.

#### 3. Helper smoke test

**File**: `supabase/tests/001_test_helpers_test.sql`

**Intent**: Prove that the copied helpers work with this Supabase version's `auth.uid()`, which Phase 2
relies on.

**Contract**: `begin … rollback`. Create one user. After `tests.authenticate_as`, assert that
`current_user` is `authenticated` and that `auth.uid()` equals `tests.get_supabase_uid(<user>)`.

### Success Criteria:

#### Automated Verification:

- `npx supabase test db` (local stack, run outside the sandbox with permission) passes and reports the setup and helper smoke files
- A temporary `select ok(false, …)` in the smoke file makes `npx supabase test db` exit non-zero; removed afterwards
- `git diff --exit-code package.json supabase/migrations` shows no change

#### Manual Verification:

- The helper file header names the source URL, version 0.0.6, the MIT licence and every local edit

**Implementation Note**: Pause after this phase for the human to confirm the manual check before Phase 2.

---

## Phase 2: Route-order database suite (Risk #1)

### Overview

pgTAP scenarios for the route edits that the risk names. Each one compares the zone names read back in
route order with a sequence written by hand, and checks that positions are unique.

### Changes Required:

#### 1. Route-order suite

**File**: `supabase/tests/zones_route_order_test.sql`

**Intent**: Prove the ordering invariant where it lives, as the signed-in owner, through the same entry
points the app uses: a plain `insert` into `zones`, `public.move_zone(id, direction)`, and a plain
`delete`.

**Contract**:
- **Setup and isolation:** the file is one `begin … rollback`. Each scenario uses its own user and store
  (`tests.create_supabase_user` and `tests.authenticate_as`, then `insert into public.stores (name)`),
  so no scenario depends on another.
- **Per-scenario assertions:**
  - `results_eq` of `select name from public.zones where store_id = <that store> order by position`
    against a literal `text[]`;
  - a check that `count(distinct position) = count(*)` for that store.
- **Never** assert position values, contiguity or `1..n`.

**Scenarios.** Expected sequences are written by hand. They fix the regression each scenario catches.

| # | Scenario | Steps | Expected names in route order | Regression caught |
|---|----------|-------|-------------------------------|-------------------|
| 1 | Append to an empty store | insert Dairy, Bakery, Produce | Dairy, Bakery, Produce | append not at the end; trigger missing |
| 2 | Supplied position ignored | after 1, insert Frozen with `position = 1` | Dairy, Bakery, Produce, Frozen | client position trusted (FR-024 append rule) |
| 3 | First zone up is a no-op | Dairy, Bakery, Produce; move Dairy up | Dairy, Bakery, Produce | edge move wraps or errors |
| 4 | Last zone down is a no-op | Dairy, Bakery, Produce; move Produce down | Dairy, Bakery, Produce | edge move wraps or errors |
| 5 | Middle moves | Dairy, Bakery, Produce, Frozen; move Produce up; then move Dairy down | Produce, Dairy, Bakery, Frozen | wrong neighbour; swap loses or duplicates a zone |
| 6 | Delete middle, then move across the gap | Dairy, Bakery, Produce, Frozen; delete Bakery; move Produce up; then move Dairy down | Produce, Frozen, Dairy | neighbour found by `position ± 1` instead of nearest |
| 7 | Delete middle, then append | Dairy, Bakery, Produce; delete Bakery; insert Frozen; then move Frozen up | Dairy, Frozen, Produce | append by count (collides with Produce) or lands in the gap |
| 8 | Delete last, then append | Dairy, Bakery, Produce; delete Produce; insert Frozen | Dairy, Bakery, Frozen | append position wrong after the max is deleted |
| 9 | Delete the only zone, then append | Dairy; delete Dairy; insert Frozen | Frozen | append fails on an emptied store |
| 10 | Invalid direction | Dairy, Bakery; `move_zone(<Bakery>, 'left')` | throws `22023`; then Dairy, Bakery | bad input changes order or is accepted |
| 11 | Unknown zone | `move_zone(gen_random_uuid(), 'up')` | throws `PT404` | missing zone silently accepted |

### Success Criteria:

#### Automated Verification:

- `npx supabase test db` passes with every route-order scenario reported by its description
- Deliberate break (local database only): replacing `move_zone` to pick the neighbour at exactly `position ± 1` makes scenario 6 fail, and appending with `count(*) + 1` makes scenario 7 fail; a local `npx supabase db reset` restores both and the suite passes again
- `git diff --exit-code supabase/migrations package.json` shows no change

#### Manual Verification:

- Each expected name sequence in the test file matches its scenario description when re-derived by hand (not from SQL output)

**Implementation Note**: Pause after this phase for the human to confirm the manual check before Phase 3.

---

## Phase 3: Store re-focus after an edit (Risk #2, push → back)

### Overview

Screen tests on the real Store stack. An edit made on the zone screen, followed by going back, shows the
new state on the Store tab. Coming back after a reorder shows the server's current route.

### Changes Required:

#### 1. Re-focus screen test

**File**: `__tests__/store-refocus-test.tsx`

**Intent**: Cover the push → back re-focus path the S-03 review left uncovered, with the real
`StoreLayout`, `StoreScreen`, `StoreNameScreen`, `ZoneScreen` and the real `useStore`. Only `@/lib/store`
is mocked.

**Contract**:
- **Route map:** `renderRouter({ 'store/_layout', 'store/index', 'store/name', 'store/zones/[id]' }, { initialUrl: '/store' })`.
- **The mock** covers every export listed in Key Discoveries. A test changes what `fetchStore` returns
  before it navigates back. That return value stands in for the server state after the edit, so the
  assertion is "the Store tab shows what the server now holds", not a reordering computed in the test.
- **Helper:** `zoneNamesShown()` comes from `store-screen-test.tsx:50-53`. Copy it, don't import it.
- **Edits on the zone screen** follow `zone-screen-test.tsx`'s patterns (`answerConfirmation` for
  Delete).

Tests (each states the regression it catches):

| Test | Steps | Asserts | Regression caught |
|------|-------|---------|-------------------|
| Rename then back | Store shows Dairy, Bakery, Produce; tap Bakery; rename it to Bread; Save | Store tab shows Dairy, Bread, Produce; `fetchStore` called again after the return | focus reload removed, or the Store reuses its pre-edit state |
| Delete then back | tap Bakery; Delete; confirm | Store tab shows Dairy, Produce; no Bakery | deleted zone lingers until restart |
| Reorder, then push and back | move Produce up (server returns Dairy, Produce, Bakery); tap Produce; meanwhile the server gains Frozen; `testRouter.back()` | Dairy, Produce, Bakery, Frozen | stale route after leaving and returning |
| Back while offline (edge) | tap Bakery; rename; the reload on return answers `offline` | last loaded zones and the offline message with Retry, not a blank or empty store | a failed focus reload wipes the route |

### Success Criteria:

#### Automated Verification:

- `npx jest store-refocus` passes
- Deliberate break: replacing `useFocusEffect` with a mount-only `useEffect` in `src/hooks/use-store.ts` makes the rename, delete and reorder tests fail; reverted, and `git diff --exit-code src/` is clean
- `npm test` passes
- `npm run lint` passes

**Implementation Note**: Continue to Phase 4 when automated verification passes (no manual checks in this phase).

---

## Phase 4: Tab-switch re-focus (Risk #2, real app tree)

### Overview

One test on the real app tree. While the Lists tab is in front, the store changes elsewhere; switching
back to the Store tab shows the change, and the Store screen is the same instance. Whether Jest can drive
this is unknown, so the phase starts with a check and has a fallback.

### Changes Required:

#### 1. Feasibility check

**File**: none (scratch run of the test below)

**Intent**: Find out whether, under Jest, switching Store → Lists → Store on `renderRouter('./src/app')`
keeps the Store screen mounted and re-runs its focus effect. Navigate by pressing the tab label if
NativeTabs renders it, otherwise with `testRouter.navigate`.

**Contract**: Write the outcome (yes or no, plus the reason) as a one-line note in this Phase block.

> **Outcome (2026-12-28): yes.** Under Jest, NativeTabs renders no tab bar, so the test switches tabs with `act(() => router.navigate(...))`; the Store screen stays mounted (typed `Fro` survives) and `fetchStore` runs exactly once more on return. `testRouter.navigate` is unusable here: NativeTabs appends `__internal_expo_router_no_animation` to the pathname it checks.

#### 2. Tab-switch test (if the check says yes)

**File**: `__tests__/store-tab-refocus-test.tsx`

**Intent**: Prove that a tab switch brings the Store tab back into focus and it reloads. Use the same
mocks as `root-layout-test.tsx` with a signed-in session, plus a full `@/lib/store` mock.

**Contract**:
1. Start at `/store` and show Dairy, Bakery, Produce.
2. Open Add zone and type `Fro`.
3. Switch to Lists. The server now returns Bakery, Dairy, Produce (reordered on another device).
4. Switch back to Store.
5. Assert Bakery, Dairy, Produce, that the `New zone` field still shows `Fro` (same instance, not a
   fresh mount), and that `fetchStore` was called once more.

#### 3. Fallback (if the check says no)

**File**: `context/foundation/test-plan.md` §6.2 (written in Phase 5)

**Intent**: Replace the automated test with a manual two-device check on the Pixel 5 and the emulator,
on the same account, and record why Jest could not drive it.

**Contract**: No test file is added. The Phase 4 note gives the reason.

### Success Criteria:

#### Automated Verification:

- Feasibility outcome (Store screen kept mounted and focus effect re-run under Jest: yes/no) is noted in the Phase 4 block
- If feasible: `npx jest store-tab-refocus` passes, and fails under the Phase 3 focus-effect deliberate break (reverted afterwards)
- `npm test` passes

#### Manual Verification:

- If not feasible: the two-device tab-switch check on the Pixel 5 and emulator is run and its result recorded in test-plan §6.2

**Implementation Note**: Pause after this phase for the human to confirm the manual check (or that it was not needed) before Phase 5.

---

## Phase 5: Test plan update

### Overview

Write down the patterns this change shipped so the next contributor can follow them, record the
app-resume gap, and run the project checks.

### Changes Required:

#### 1. Cookbook and stack notes

**File**: `context/foundation/test-plan.md`

**Intent**: Replace the Phase 1 placeholders with the patterns that actually shipped, and seed the
database-test section that Phase 2 of the rollout will extend.

**Contract**:
- **§6.1 Route-order logic:**
  - one user per scenario;
  - hand-written name sequences plus a uniqueness check, never position values;
  - include edge, gap and append cases;
  - deliberate break in the local database only.
- **§6.2 Screen tests that cross navigation:**
  - the real screens and `useStore`, with only `@/lib/store` mocked;
  - change the mocked server state before navigating back;
  - in tab tests, guard against a fresh mount with typed text;
  - the Phase 4 outcome, or the manual fallback;
  - **Known gap:** app resume and cross-device edits made while the Store tab is focused don't reload
    (`useStore` reloads on focus only). This is missing behaviour for a separate change.
- **§6.3 Database tests:**
  - start the stack with `npx supabase start`, outside the sandbox, with permission;
  - run `npx supabase test db` with the local target confirmed in Phase 1;
  - the copied helpers (0.0.6, no network);
  - files are `begin … rollback`; `000-` runs first;
  - never `--remote` or `--linked`.
  - Phase 2 of the rollout adds the owner/stranger pattern.
- **§4:** the pgTAP row becomes "existing, helpers pinned 0.0.6, checked: <date>".
- **Do not** edit §1–§3. `/10x-test-plan` owns the §3 status.

### Success Criteria:

#### Automated Verification:

- `/verify` passes (Biome format and lint, `tsc --noEmit`, Jest)
- `grep -n 'TBD — see §3 Phase 1' context/foundation/test-plan.md` returns nothing
- `npx supabase test db` passes one final run

#### Manual Verification:

- §6.1–6.3 read alone are enough to add a new route-order database test and a new re-focus screen test
- The app-resume gap is recorded in §6.2 with its evidence (research finding 6)

**Implementation Note**: Report the manual checks for confirmation; then the rollout returns to `/10x-test-plan`.

---

## Testing Strategy

### Database Tests:

- Scenarios 1–11 in Phase 2: edge no-ops, middle moves, moves across a gap, appends after deletes, an
  emptied store, an ignored client position, invalid direction, and an unknown zone.
- A deliberate break in the local database for the nearest-neighbour rule and for the max + 1 append
  rule.

### Integration Tests:

- **Push → back on the real Store stack:** rename, delete, reorder followed by a server change, and an
  offline reload.
- **Tab switch on the real app tree,** with a guard against a fresh mount (or the manual fallback).
- **Deliberate break:** the focus effect replaced by a mount-only effect.

### Manual Testing Steps:

1. Re-derive each Phase 2 expected sequence by hand from its scenario text.
2. Only if Phase 4 is not feasible, on the Pixel 5 and the emulator on one account:
   1. Open the Store tab and type in Add zone.
   2. Switch to Lists.
   3. Reorder on the other device.
   4. Switch back: the new order shows and the typed text is still there.

## Performance Considerations

None. The new Jest files add a few seconds. The database suite runs locally, outside `npm test`.

## Migration Notes

None. No schema change. The `tests` schema exists only in the local database (dropped by a local
`db reset`, recreated by the next test run).

## References

- Research: `context/changes/testing-route-order-integrity/research.md` (including "Follow-up: scope decisions")
- Test plan: `context/foundation/test-plan.md` §2 Risks #1–#2, §3 Phase 1, §6
- Ordering SQL: `supabase/migrations/20261121130000_harden_store_and_zones.sql:15-103`
- Focus reload: `src/hooks/use-store.ts:47-51`
- Real-layout test precedent: `__tests__/store-name-screen-test.tsx:172-182`
- Full-tree test precedent: `__tests__/root-layout-test.tsx:1-55`
- Store screen test helpers: `__tests__/store-screen-test.tsx:50-61`
- Supabase pgTAP docs (Context7, checked 2026-12-28): "Testing Row Level Security", "pgTAP extended" (test helpers)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Local pgTAP runner

#### Automated

- [x] 1.1 `npx supabase test db` (local stack, run outside the sandbox with permission) passes and reports the setup and helper smoke files — 1504b26
- [x] 1.2 A temporary `select ok(false, …)` in the smoke file makes `npx supabase test db` exit non-zero; removed afterwards — 1504b26
- [x] 1.3 `git diff --exit-code package.json supabase/migrations` shows no change — 1504b26

#### Manual

- [x] 1.4 The helper file header names the source URL, version 0.0.6, the MIT licence and every local edit — 1504b26

### Phase 2: Route-order database suite (Risk #1)

#### Automated

- [x] 2.1 `npx supabase test db` passes with every route-order scenario reported by its description — ce33808
- [x] 2.2 Deliberate break (local database only): `position ± 1` neighbour fails scenario 6, `count(*) + 1` append fails scenario 7; local `db reset` restores and the suite passes — ce33808
- [x] 2.3 `git diff --exit-code supabase/migrations package.json` shows no change — ce33808

#### Manual

- [x] 2.4 Each expected name sequence matches its scenario description when re-derived by hand — ce33808

### Phase 3: Store re-focus after an edit (Risk #2, push → back)

#### Automated

- [x] 3.1 `npx jest store-refocus` passes — 201799b
- [x] 3.2 Deliberate break: mount-only `useEffect` in `use-store.ts` fails the rename, delete and reorder tests; reverted, `git diff --exit-code src/` clean — 201799b
- [x] 3.3 `npm test` passes — 201799b
- [x] 3.4 `npm run lint` passes — 201799b

### Phase 4: Tab-switch re-focus (Risk #2, real app tree)

#### Automated

- [x] 4.1 Feasibility outcome (Store screen kept mounted and focus effect re-run under Jest: yes/no) is noted in the Phase 4 block — e2230cc
- [x] 4.2 If feasible: `npx jest store-tab-refocus` passes, and fails under the focus-effect deliberate break (reverted) — e2230cc
- [x] 4.3 `npm test` passes — e2230cc

#### Manual

- [x] 4.4 If not feasible: the two-device tab-switch check on the Pixel 5 and emulator is run and recorded in test-plan §6.2 — e2230cc

### Phase 5: Test plan update

#### Automated

- [x] 5.1 `/verify` passes (Biome format and lint, `tsc --noEmit`, Jest) — e8ded8c
- [x] 5.2 `grep -n 'TBD — see §3 Phase 1' context/foundation/test-plan.md` returns nothing — e8ded8c
- [x] 5.3 `npx supabase test db` passes one final run — e8ded8c

#### Manual

- [x] 5.4 §6.1–6.3 read alone are enough to add a new route-order database test and a new re-focus screen test — e8ded8c
- [x] 5.5 The app-resume gap is recorded in §6.2 with its evidence (research finding 6) — e8ded8c
