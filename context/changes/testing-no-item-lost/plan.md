# No Item Lost Tests Implementation Plan

## Overview

Rollout Phase 3 of `context/foundation/test-plan.md`, Risk #5. Add the missing tests that every item on a list
appears in the list view exactly once after a zone is renamed, moved or deleted, wherever it sorts. Tests and
test-plan text only; no app code and no migration.

## Current State Analysis

Research found no defect in the zone-change and sorting paths, and most of Risk #5 already covered by S-04, S-06
and S-07. Three gaps remain:

- **Grouping:** the fixtures in `__tests__/zone-groups-test.ts` do not pin the grouping key. A mutant that groups by
  position instead of zone id gives the same output on all of them.
- **Screen:** coming back to an open list is tested after a reorder (`__tests__/list-screen-test.tsx:279`), not after
  a rename or a zone delete.
- **Database:** no test reads list items back after a zone rename, a `move_zone`, a refused delete, or the
  successful delete of an unused or emptied zone.

## Desired End State

- `npm test` includes two new grouping cases and two new list-screen cases.
- `npx supabase test db` includes `supabase/tests/list_items_zone_change_test.sql`, which reads every item of two
  lists after each kind of zone change.
- Each new test has been seen to fail against a deliberate break, and no break is committed.
- Test-plan §6.4 tells the next contributor how to add such a test and records the known gap after an add.

### Key Discoveries:

- An item reaches its zone through its product; `products.zone_id` is `not null` and the key to `zones` is
  `NO ACTION` (`supabase/migrations/20261228171713_create_products_and_list_items.sql:17,21-23`).
- The foreign key covers only a zone in use. A zone whose products were moved away can be deleted; an existing test
  does that but does not read the items afterwards (`supabase/tests/set_product_zone_test.sql:59-63`).
- The client can hold a mixed snapshot: `moveProduct` puts a fresh zone on one item while others keep the last load
  (`src/hooks/use-list-items.ts:163-174`). Two zones can then share a position, or one zone can appear in two versions.
- `shownOutline()` matches a fixed set of names (`__tests__/list-screen-test.tsx:134-138`); a name missing from the
  pattern is silently ignored.

## What We're NOT Doing

- Showing an added product when the reload after the add fails. The product is saved in the account but stays off
  screen until a later load succeeds. This is missing behaviour, decided as a **separate change**; here it is only
  recorded as a known gap.
- Changing app code, migrations, the PRD or npm scripts.
- Testing a malformed saved copy (belongs to rollout Phase 4), lists over 1000 rows, or an add that runs at the same
  time as a zone delete (pgTAP uses one session).
- Repeating what is covered: moving a product (`set_product_zone_test.sql:42-53`), reorder and re-focus
  (`list-screen-test.tsx:279`), account deletion, access by strangers.
- Editing the §3 status row of the test plan; `/10x-test-plan` owns it.

## Implementation Approach

Put each gap in the cheapest layer that shows it: grouping in a unit test, the stored data in pgTAP, the visible list
in the existing screen harness. Write expected results by hand and compare names or ids, never counts. "Moved" covers
both meanings: a zone moved on the route, and a product moved to another zone.

## Critical Implementation Details

- **Sandbox:** the Supabase CLI needs Docker and cannot run in the agent sandbox. Ask the user before running any
  `npx supabase` command outside it. Never pass `--remote` or `--linked`.
- **Temporary breaks:** revert each one before committing. For a new, uncommitted test file, remove the break by hand:
  `git checkout` cannot restore an untracked file.

## Phase 1: List view (Jest)

### Overview

Pin the grouping key, and prove the open list is right after a rename and after a zone delete.

### Changes Required:

#### 1. Grouping cases

**File**: `__tests__/zone-groups-test.ts`

**Intent**: Cover the two mixed snapshots, so that grouping by anything but the zone id fails.

**Contract**: Two new tests using `outline()`:
- Two zones at the same position, items interleaved (Dairy milk, Bakery bread, Dairy butter, both zones at 1):
  `[['dairy', ['milk', 'butter']], ['bakery', ['bread']]]`.
- One zone in two versions (milk in Dairy at 3, peas in Frozen at 2, butter in a renamed Dairy at 1, same id):
  `[['frozen', ['peas']], ['dairy', ['milk', 'butter']]]`.

#### 2. Returning to an open list

**File**: `__tests__/list-screen-test.tsx`

**Intent**: Next to the reorder test at `:279`, prove the same open screen shows every item once after a rename and
after an emptied zone was deleted.

**Contract**: Two new tests following `:279`: typed quantity as proof of the same screen, leave to `/store`, change
what `fetchListItems` and `fetchStore` answer, go back, assert with `waitFor` on `shownOutline()`.
- Rename: Dairy becomes `Chilled` with the same id and position. Expected: `Chilled, Milk, Bakery, Bread`. Add
  `Chilled` to the `shownOutline()` pattern.
- Emptied zone deleted: start with Milk in Dairy, Bread in Bakery, Peas in Frozen (position 3). While away, Milk moves
  to Bakery and Dairy is deleted, leaving a gap. Expected: `Bakery, Milk, Bread, Frozen, Peas`. The move happens while
  away on purpose: made on this screen, the outline would already be right before the reload.

### Success Criteria:

#### Automated Verification:

- New and existing tests pass: `npx jest zone-groups list-screen`
- Break check: keying `groupByZone` by `item.zone.position` turns both new grouping cases red; reverted
- Break check: replacing `useFocusEffect` in `src/hooks/use-list-items.ts` with a mount-only effect turns both new screen tests red; reverted
- Format, lint, types and all Jest tests pass: `/verify`
- No file under `src/` is changed: `git status --short src`

---

## Phase 2: Database (pgTAP)

### Overview

Prove that the account keeps every item, with its quantity, mark and zone, through each kind of zone change.

### Changes Required:

#### 1. Item read-back after zone changes

**File**: `supabase/tests/list_items_zone_change_test.sql` (new)

**Intent**: Run the zone changes the app makes, one after another, and compare the full contents of both lists after
each. A refused delete is followed by a read as well, because the refusal alone does not show the items are intact.

**Contract**: File shape and helpers from test-plan §6.3, one shopper.

Setup, using `add_list_item` and `set_item_mark` as the app does:

| Zone, in route order | Products |
| --- | --- |
| Dairy | Milk (Weekly: quantity 2, bought; Party: quantity 6), Butter (Weekly) |
| Bakery | none (unused, in the middle) |
| Produce | Apples (Weekly) |
| Household | Soap, added to Weekly and removed again: remembered, on no list |
| Frozen | Peas (Weekly) |

The read, repeated after every step: list, product, quantity, mark and zone name, from `list_items` joined to
`shopping_lists`, `products` and `zones`, ordered by list name, zone position, product name. Compare with `results_eq`
against rows written by hand. A lost item is a missing row; a repeated one is an extra row. The query may be a prepared
statement passed to `results_eq` by name; otherwise write it inline.

Steps, cumulative, 13 assertions:

1. Before any change: the setup reads back (1).
2. Rename Dairy to Chilled: the update returns the new name; items follow (2).
3. Move Frozen up to first place, then Chilled down to last place, with `move_zone`: read after each (2). The route is
   then Frozen, Bakery, Produce, Household, Chilled.
4. Delete Chilled, which is in use: refused with `23503`; items unchanged (2).
5. Delete Household, used only by the remembered Soap: refused with `23503`; items unchanged (2).
6. Delete Bakery, unused and in the middle: returns its name; items unchanged across the gap (2).
7. Move Milk to Produce and Butter to Frozen with `set_product_zone`, then delete the emptied Chilled: returns its name;
   every item is still there, in its new zone (2).

### Success Criteria:

#### Automated Verification:

- All database tests pass on the local stack: `npx supabase test db`
- Break check: with `on delete cascade` on both `products → zones` and `list_items → products`, steps 4 and 5 go red; reverted
- Break check: a temporary trigger on `public.zones` that deletes the Peas item after an update or delete turns the item reads from step 2 on red; reverted
- The final file contains no break, and no migration is changed: `git status --short supabase`

**Implementation Note**: Put breaks right after `select plan(13);`, before the first `authenticate_as`, so they run as
postgres and the final `rollback` removes them. Look up the constraint names in the local database before replacing them.
With the cascade break, later steps may stop with an error because their rows are gone; steps 4 and 5 are the proof.

---

## Phase 3: Test plan

### Overview

Record the pattern and the known gap where the next contributor will look.

### Changes Required:

#### 1. Cookbook §6.4

**File**: `context/foundation/test-plan.md`

**Intent**: Replace the TBD with the every-item-exactly-once pattern.

**Contract**: §6.4, in the style of §6.1 and §6.2. Cover:
- which layer answers which question, with the three files to copy from;
- compare names or ids in order, never counts; read the items back after a refused delete too;
- the four delete cases: in use, used only by a remembered product, unused, emptied;
- mixed snapshots in grouping tests;
- a new zone or product name must be added to the `shownOutline()` pattern;
- the breaks used to prove the tests;
- **Known gap (separate change):** after a successful add whose reload fails, the product is not shown until a later
  load succeeds, against PRD "no item ever absent". A test would fail against current code. Evidence: finding 6 of this
  change's `research.md`.

#### 2. Phase note and date

**File**: `context/foundation/test-plan.md`

**Intent**: Note what this phase decided beyond the plan, and refresh the date.

**Contract**: A "§3 Phase 3 — No item lost" entry in §6.6: research found no defect; the foreign key covers only zones in
use; two screen tests were added beyond "unit + database" because only they show the view; adds that run at the same time
as a zone delete are not covered. Set `Last updated` to the day of the edit. Keep the existing uncommitted §3 change.

### Success Criteria:

#### Automated Verification:

- §6.4 has no TBD left, and every file it names exists

#### Manual Verification:

- §6.4 is clear enough to add a similar test without reading this plan, and it describes the known gap correctly

---

## Testing Strategy

### Unit Tests:

- Grouping with equal positions and with one zone in two versions

### Integration Tests:

- Screen: return to an open list after a rename and after an emptied zone was deleted
- Database: seven steps over two lists that share a product, with items in the first, middle and last zone

### Manual Testing Steps:

1. Read §6.4 as someone who has not seen this change.

No device check is needed: the app does not change.

## References

- Related research: `context/changes/testing-no-item-lost/research.md`
- Database pattern: `supabase/tests/set_product_zone_test.sql:42-63`
- Screen pattern: `__tests__/list-screen-test.tsx:279-299`
- Unit pattern: `__tests__/zone-groups-test.ts:19-41`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: List view (Jest)

#### Automated

- [x] 1.1 New and existing tests pass: `npx jest zone-groups list-screen` — d458aed
- [x] 1.2 Break check: keying `groupByZone` by `item.zone.position` turns both new grouping cases red; reverted — d458aed
- [x] 1.3 Break check: replacing `useFocusEffect` in `src/hooks/use-list-items.ts` with a mount-only effect turns both new screen tests red; reverted — d458aed
- [x] 1.4 Format, lint, types and all Jest tests pass: `/verify` — d458aed
- [x] 1.5 No file under `src/` is changed: `git status --short src` — d458aed

### Phase 2: Database (pgTAP)

#### Automated

- [x] 2.1 All database tests pass on the local stack: `npx supabase test db` — 8274e24
- [x] 2.2 Break check: with `on delete cascade` on both `products → zones` and `list_items → products`, steps 4 and 5 go red; reverted — 8274e24
- [x] 2.3 Break check: a temporary trigger on `public.zones` that deletes the Peas item after an update or delete turns the item reads from step 2 on red; reverted — 8274e24
- [x] 2.4 The final file contains no break, and no migration is changed: `git status --short supabase` — 8274e24

### Phase 3: Test plan

#### Automated

- [x] 3.1 §6.4 has no TBD left, and every file it names exists — 348d32c

#### Manual

- [x] 3.2 §6.4 is clear enough to add a similar test without reading this plan, and it describes the known gap correctly — 348d32c
