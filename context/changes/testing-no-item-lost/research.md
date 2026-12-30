---
date: 2026-12-30T13:20:08+0100
researcher: Marek Żelazny (via Claude Code)
git_commit: 39995bbce27130cc8d9aca70682f590fa8e9174e
branch: tests
repository: follow
topic: "Can a zone change or the sort drop or repeat a list item in the list view, and what is still unproven? (test-plan Risk #5, Phase 3)"
tags: [research, codebase, zone-groups, list-items, zones, products, pgtap, testing]
status: complete
last_updated: 2026-12-30
last_updated_by: Marek Żelazny (via Claude Code)
---

# Research: No item lost through zone changes or sorting

## Research Question

Test-plan rollout Phase 3, Risk #5: a product added to a list is missing from the list view after its zone is
renamed, moved or deleted, or because of how the list is sorted. Prove every item appears exactly once after each
kind of zone change, wherever it sorts. Challenge "a foreign key blocks deleting a zone in use, so nothing can go
missing". Planned layers: unit (grouping and sorting) and database integration (zone deletion).

## Summary

- **No defect found** in the inspected zone-change and sorting paths. An item reaches its zone through its product,
  the list view reads items and zones in one query, and grouping has no step that filters items.
- **The foreign-key claim is true but too narrow.** The key refuses deleting a zone that a product uses. It says
  nothing about (a) a zone that was *emptied* by moving its products and is then deleted, which succeeds, (b) rename
  and move, or (c) what the client does with the rows. Each needs its own assertion.
- **Much of Risk #5 is already tested** by S-04, S-06 and S-07. The remaining work is small:
  1. Database: no test reads list items back after a zone rename, a `move_zone`, a refused delete, or a successful
     delete of an emptied zone.
  2. Unit: `groupByZone` is not tested with mixed snapshots (two zones with the same position; one zone in two
     versions). A deliberately broken version passes the existing fixtures (Finding 4).
  3. Screen: returning to an open list is tested after a reorder, but not after a rename or a delete.
- **One gap outside zones and sorting:** a product added successfully is not shown if the reload after the add
  fails (Finding 6). This is current behaviour, so a test for it would fail. It needs a product decision.

## Detailed Findings

### 1. Data model: how an item reaches its zone

- `list_items` has no zone column. It points at a product (`product_id not null`), and `products.zone_id` is
  `not null` (`supabase/migrations/20261228171713_create_products_and_list_items.sql:17,55`). "Item without a zone"
  cannot be stored.
- A product is on a list at most once: `unique (list_id, product_id)` (`:63`).
- A list item points at product and zone by id, so renaming a zone or changing its position does not touch
  `products` or `list_items`. `move_zone` updates only `public.zones`
  (`20261121130000_harden_store_and_zones.sql:96-98`).
- `set_product_zone` updates only `products.zone_id`, possibly after creating a zone
  (`20261229222211_set_product_zone.sql:53-70`). Items on all lists follow.

### 2. Zone deletion: four cases, not one

`products → zones` and `list_items → products` are `NO ACTION` foreign keys
(`20261228171713_…sql:21-23,60-61`). The app deletes with a plain `delete` (`src/lib/store.ts:130-137`).

| Zone being deleted | Result | Item read-back tested? |
| --- | --- | --- |
| Used by a product on a list | Refused, `23503` → `inUse` → "Products use this zone, so it can't be deleted." (`src/app/(app)/store/zones/[id].tsx:33`) | Partly: `add_list_item_test.sql:131-135` asserts the refusal, but does not read the items afterwards |
| Used by a remembered product that is on no list | Refused by the same key | No such scenario in `supabase/tests/` |
| Emptied: its products were moved to another zone | Succeeds | No: `set_product_zone_test.sql:59-63` asserts the delete; later scenarios read products, not items |
| Never used | Succeeds, leaves a position gap | No: `add_list_item_test.sql:136-140` asserts the delete only |

`NO ACTION` was chosen over `RESTRICT` so that account deletion still works; that path removes items on purpose and
is tested (`add_list_item_test.sql:184-207`). Keep it out of the "no item lost" assertions.

### 3. The read path

- `fetchListItems` reads `list_items` with `products(… zones(…))` embedded in one request, filtered by `list_id`
  only, ordered by `created_at` then `id` (`src/lib/list-items.ts:31-32,55-69`). Items and positions come from the
  same answer, so there is no client-side join that could miss a zone.
- The embeds are not `!inner`. If a product or zone were hidden (e.g. by a broken select policy), the expected
  result is a null embed; `toListItem` would then throw (`:34-36`), and `run` turns a throw into `error`
  (`src/lib/request.ts:70-73`). So the list would show an error rather than silently drop one item. This is read
  from the code, not run against PostgREST.
- `max_rows = 1000` in `supabase/config.toml:19` caps one local answer. A list over 1000 items would lose its newest
  rows without an error. The hosted value was not checked. Not realistic for a grocery list; not worth a test.

### 4. Grouping and sorting

`groupByZone` (`src/lib/zone-groups.ts:10-26`) is the only grouping step, called once from
`src/components/list-items-view.tsx:98`. Each input item is pushed to one group, keyed by zone **id**; groups are
then sorted by position, or left in first-item order if any group's zone has no position. Nothing is filtered.

Snapshots can be mixed. `moveProduct` puts the zone returned by the server on one product's item, while other items
keep the zones of the last load (`src/hooks/use-list-items.ts:163-174`); the saved copy does the same
(`src/lib/saved-lists.ts:191-204`). If the route changed in between, then until the next successful load:

- two different zones can carry the **same position**;
- one zone can appear in **two versions** (different name or position). The group takes its heading and position from
  the first item in the order added.

The database itself cannot store a tie (`unique (store_id, position)`,
`20261121120000_create_store_and_zones.sql:56`), so this is a client-only case.

I ran the real function and a mutant that keys groups by `position` instead of `id`, in a throwaway script:

| Fixture | Real | Mutant |
| --- | --- | --- |
| Existing: route order with gaps | correct | same output |
| Existing: positions missing | correct | same output |
| Existing: two zones with the same name | correct | same output |
| New: Dairy and Bakery both at position 1 | two groups | bread shown under Dairy |
| New: Dairy at 3 and at 1, Frozen at 2 | `frozen: peas`, `dairy: milk, butter` | Dairy split into two groups |

So the three non-empty fixtures in `__tests__/zone-groups-test.ts` do not pin the grouping key; the two new ones
do. The mutant misplaces items rather than losing them, but a split group would also give two React children the
same `key={zone.id}` (`list-items-view.tsx:99`).

### 5. What the existing tests already prove

- **Unit** (`__tests__/zone-groups-test.ts:25-71`): route order across a gap, marked items stay in place, missing
  positions, same-name zones, empty list. Asserts item ids per group, written by hand.
- **Database** (`supabase/tests/set_product_zone_test.sql:42-53`): after moving Milk, both lists hold every item
  once, with quantity, mark and new zone.
- **Screen** (`__tests__/list-screen-test.tsx`): grouping (`:245`), inline new zone last (`:259`), return after a
  reorder (`:279`), product moved with refresh failing (`:680`) or slow (`:700`), move to a new zone and the empty
  heading disappearing (`:711`), pre-position saved copy (`:902`).
- `shownOutline()` (`:134-138`) lists headings and products top to bottom, so a loss or a repeat is visible. It only
  matches a fixed set of names: a renamed zone must be added to its pattern, or the heading is ignored.
- The related suites pass at this commit: `npx jest zone-groups list-screen use-list-items saved-lists
  list-items-test`, 102 tests in 6 suites. The pgTAP suite was not run (it needs Docker and leaving the sandbox).

### 6. Ways an item can be absent that are not zones or sorting

- **Added, but the reload fails.** After a successful add, the form is cleared and `onAdded` reloads the items
  (`src/components/add-product-form.tsx:107-114`; `lists/[id].tsx:111-114,180-181`). The new item is not put into
  the rows itself, unlike a zone move or a removal. If that reload fails, the old rows stay
  (`use-list-items.ts:98-108`) under "You're offline. Showing the list saved on this phone." or its error variant
  (`lists/[id].tsx:36-37`), without the item, until a later load succeeds. The item is safe in the account. The PRD
  says no added item is "ever absent from the list view" (`context/foundation/prd.md:229-230`).
- **One malformed saved item hides the whole saved copy** (`saved-lists.ts:86-96`, `device-storage.ts:32-41`).
  Offline, the screen then says the list was not opened on this phone. No inspected zone change produces such an
  item: the zone from `set_product_zone` has an id, name and position (`src/lib/products.ts:63`). Belongs with
  Phase 4.

## Recommended Test Scope

Cheapest layer per gap. Expected results written by hand; compare identities, never counts.

**Database** — new `supabase/tests/list_items_zone_change_test.sql`. One shopper, two lists sharing a product, items
in the first, middle and last zone, one marked item with a quantity, one remembered product on no list, one unused
zone. After each step read list, product, quantity, mark and zone with `results_eq`, joined as in
`set_product_zone_test.sql:42-53` and ordered by zone position:

1. Rename a used zone.
2. `move_zone` a used zone to the first and to the last place.
3. Delete a used zone: refused with `23503`, **then** read the items back.
4. Delete the zone of the remembered product that is on no list: refused; items unchanged.
5. Delete an unused middle zone: succeeds; items unchanged across the gap.
6. Move every product out of a zone, then delete it: succeeds; every item is still there, in its new zone.

An inner join drops an item whose zone is gone, which is what we want: the row then disappears from the result and
the comparison fails.

**Unit** — extend `__tests__/zone-groups-test.ts` with two cases: two zones with the same position, and one zone in
two versions. Also cover a single item in the first and last zone around a larger middle one.

**Screen** — extend `__tests__/list-screen-test.tsx` next to `:279`: return to the open list after a rename, and after
an emptied zone was deleted. This goes slightly beyond the planned "unit + database" types, but uses the existing
harness, and it is the only layer that shows the *view* after a rename or delete.

**Prove the tests can fail** (local only, then revert):

- Unit: key the map by `item.zone.position`; both new cases must go red.
- Database: recreate `products → zones` with `on delete cascade`, and `list_items → products` likewise; steps 3
  and 4 must go red. With only the first key changed, `list_items → products` still refuses step 3 with `23503`, so
  that step stays green.

## Code References

- `src/lib/zone-groups.ts:10-26` - grouping and sorting
- `src/lib/list-items.ts:31-69` - selected columns, mapping, query order
- `src/hooks/use-list-items.ts:66-109,163-181` - load, and the local zone move
- `src/lib/saved-lists.ts:67-96,191-204` - saved-copy checks and saved zone move
- `src/components/list-items-view.tsx:92-120` - rendering of the groups
- `supabase/migrations/20261228171713_create_products_and_list_items.sql:14-64` - keys that hold items to zones
- `supabase/migrations/20261229222211_set_product_zone.sql:19-74` - moving a product
- `supabase/tests/set_product_zone_test.sql:42-63` - closest pattern to copy

## Architecture Insights

- The database owns which zone an item is in and the route order; the client only groups one snapshot.
- Joining items to `useStore().zones` was rejected earlier because an item whose zone is missing from the store
  answer could be dropped. A future change that brings that join back would reopen Risk #5.

## Historical Context (from prior changes)

- `context/archive/2026-12-29-route-ordered-list/research.md:71` - "an item's zone cannot vanish". Supported for a
  zone in use; it does not cover the emptied-zone delete, which is safe because the item has already moved.
- `context/archive/2026-12-29-route-ordered-list/research.md:78-82` - the rejected client join. Still current.
- `context/archive/2026-12-29-route-ordered-list/plan.md:115-122` - planned the Risk #5 unit cases that now exist.
- `context/archive/2026-12-29-product-memory-search/research.md:146-147` - S-07 brought its own product-move test
  because this phase had not started. Supported by `set_product_zone_test.sql`.

## Related Research

- `context/archive/2026-12-28-testing-route-order-integrity/` - route order (Risk #1), re-focus (Risk #2)
- `context/archive/2026-12-28-testing-db-access/` - access contract (Risks #3, #4)

## Open Questions

1. **Product decision:** should an added product appear even if the reload after the add fails (Finding 6)?
   Recommendation: a separate change, since it is missing behaviour and not a zone or sorting fault. Record it as a
   known gap in test-plan §6.4.
2. **Scope:** accept the two screen cases beyond the planned "unit + database" types? Recommendation: yes.
3. Concurrent add and zone delete are not covered: pgTAP runs in one session (`test-plan.md:242`).
