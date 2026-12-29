---
date: 2026-12-29T22:00:46+0100
researcher: Marek Żelazny
git_commit: 8d4b1f646fee8cb7f4dc6c8892fd92f0851bfe29
branch: product-memory-search
repository: follow
topic: "Find a remembered product by part of its name, and change a product's zone (S-07)"
tags: [research, codebase, products, add-product-form, list-items, zones, rls]
status: complete
last_updated: 2026-12-29
last_updated_by: Marek Żelazny
---

# Research: Remembered products — partial-name search and changing a zone (S-07)

**Date**: 2026-12-29T22:00:46+0100
**Researcher**: Marek Żelazny
**Git Commit**: 8d4b1f646fee8cb7f4dc6c8892fd92f0851bfe29
**Branch**: product-memory-search
**Repository**: follow

## Research Question

`/10x-new-research product-memory-search` came without intent text. The question is taken from the roadmap
(`context/foundation/roadmap.md:183-192`) and the PRD (`context/foundation/prd.md:173-180`):

- **FR-014:** how can the user find a used product by typing part of its name and add it with its zone?
- **FR-022:** how can the user change a product's zone later, with open lists re-sorted and no item lost?

What exists today, what is missing, and which contracts does each part touch?

## Summary

- **Search is a client-side change.** The list screen already loads the user's products (`id`, `name`,
  `zoneId`) and passes them to the add form. Today the form uses them for an exact match only. A partial-match
  function and a suggestion list are missing; no new query or migration is needed.
- **Changing a zone needs a migration.** `authenticated` has no UPDATE privilege on `products` and there is no
  update policy. `add_list_item` cannot do it either: it ignores the zone arguments for a known product.
- **Re-sorting follows from the data model.** A list item stores `product_id`, not a zone, so one update to
  `products.zone_id` applies to every list with that product at its next successful load. Saved offline copies
  of other lists keep the old zone until those lists are opened online.
- **The main UI conflict:** the zone step appears for any typed text that is not an exact match, so typing "mi"
  asks for a zone while "Milk" would be suggested.
- **No screen lists remembered products.** Where the zone is changed is the largest open product choice.

## Detailed Findings

### 1. What search can build on

- `fetchProducts` selects `id, name, zone_id` ordered by name (`src/lib/products.ts:23-36`). `useListItems` loads
  it with the items on focus and on `refresh()` (`src/hooks/use-list-items.ts:82-90`, `:103-113`).
- `findProduct` compares whole names after `trim().toLocaleLowerCase()` (`src/lib/products.ts:18-20`, `:42-45`).
  Its test pins that `'Mil'` matches nothing (`__tests__/products-test.ts`), so partial matching should be a
  separate function.
- That comparison does not fold diacritics: "zurek" does not match "Żurek". The database has the same limit
  (`lower(name)`, migration `20261228171713…:30`, `:132`). Whether search should fold them is an open choice.
- The exact match drives the form: a known name shows `Zone: …` and is sent with `zone: null`; an unknown,
  non-empty name shows the zone step (`src/components/add-product-form.tsx:50-54`, `:91`, `:136-140`, `:149`).
- **Smallest fit (inference):** picking a suggestion puts the product's full name in the field. The existing
  exact match, zone line, quantity field and `add_list_item` call then work unchanged. Adding at once on tap is
  the alternative, but skips the quantity.
- The database decides the final match by name and keeps the stored zone (`20261228171713…:130-134`), so an
  outdated product list on the phone cannot change a product's zone through an add.
- Picking a product already on this list gives `duplicate`, shown as "… is already on this list."
  (`add-product-form.tsx:110-111`). The form does not receive the list's items, so it cannot mark or hide such
  suggestions without a new prop.
- `products` is `null` until its first successful load and is not part of the saved copy
  (`use-list-items.ts:21-25`, `src/lib/saved-lists.ts:15`). The form is then not shown
  (`src/app/(app)/(lists)/lists/[id].tsx:151-161`). That matches S-04, where
  adding needs a connection (`context/archive/2026-11-22-add-product-with-zone/plan.md:72`).
- Local PostgREST returns at most 1000 rows (`supabase/config.toml:19`); the hosted value was not checked.
  The PRD expects "hundreds of entries" (`prd.md:175-176`), so in-memory search fits that scale.

### 2. Search UI constraints

- The form is below all items in one `ScrollView` with `keyboardShouldPersistTaps="handled"` (`[id].tsx:217-237`),
  so a tap on a suggestion is not lost to closing the keyboard. A `FlatList` inside it would be a nested
  list; a short, capped set of rows avoids that.
- A search of `src/` and `app.json` for `KeyboardAvoiding`, `automaticallyAdjustKeyboard` and
  `softwareKeyboardLayoutMode` found nothing. Whether suggestions under the field stay visible above the keyboard
  needs a check on the Pixel 5.
- Submitting the Product field runs `handleAdd` (`add-product-form.tsx:134`). With "mi" typed, that shows the
  "choose a zone" error, so the plan must say what Enter does while suggestions are shown.
- `src/components/` has no suggestion or menu component. `Chip` has the `radio` role
  (`src/components/chip.tsx:20-22`): right for picking a zone, wrong for a suggestion that fills a field.

### 3. Changing a zone: database

- `products` has select and insert policies and `grant select, insert` for `authenticated`; the comment says
  changing products was out of scope for S-04 (`20261228171713…:35-47`).
- **Needed:** an owner update policy (`using` and `with check`) and `grant update (zone_id)`. A column-level grant
  follows `stores`, `zones` and `list_items` (`20261121130000…:7-11`, `20261228171713…:95`) and keeps `name` and
  `user_id` fixed.
- The composite foreign key `(zone_id, user_id) → zones (id, user_id)` refuses another account's zone
  (`20261228171713…:23`). A zone deleted meanwhile is refused by the same key, as `23503`; plain `run` reports that
  as `error` (`src/lib/request.ts:63-69`).
- **Existing zone:** a plain update with `.select().single()`, as `renameZone` does (`src/lib/store.ts:113-127`),
  is enough.
- **New zone:** either `addZone` then the update, or one database function. With two calls, a failed second call
  leaves an unused zone at the end of the route; no item is affected and the zone can be deleted. A function is
  atomic, but must be `security invoker`, have an empty `search_path`, and revoke from `public` before granting.
- The migration only adds access, so installed app versions keep working. It has to reach the hosted project
  before the app update that uses it.
- After a move, the old zone may have no products left and can then be deleted. Today the zone screen only says
  "Products use this zone, so it can't be deleted." (`src/app/(app)/store/zones/[id].tsx:33`).

### 4. Changing a zone: lists on screen and on the device

- `fetchListItems` reads the zone through `products(… zones(id, name, position))`
  (`src/lib/list-items.ts:31-32`) and `groupByZone` puts each item in exactly one group
  (`src/lib/zone-groups.ts:10-26`). After a refresh, the item appears under its new heading.
- **The moved row remounts.** Rows are children of their zone's `View` (`src/components/list-items-view.tsx:72-90`),
  so a row that changes zone loses its local state: typed quantity, saving flag, error. `editingId` is in the
  parent and survives. An editor inside the row must not depend on row state after the refresh.
- **Saved change, failed refresh:** the row would stay under the old heading although the zone was saved. The S-04
  review found this for quantity and removal (F1, skipped). Removal has since been fixed with a local
  `removeItem` (`use-list-items.ts:148-153`); a local zone update could follow it. It must also update `products`,
  or the add form shows the old zone.
- **Saved copies:** `saveOpenedList` writes only the open list (`use-list-items.ts:133-137`). Another list's saved
  copy shows the old zone offline until it is opened online. All its items stay visible, and renamed or moved
  zones already behave this way.
- A zone changed on another screen or tab reaches a mounted list when it regains focus
  (`use-list-items.ts:103-113`). Resuming the app does not trigger a load; that is a recorded gap
  (`context/foundation/test-plan.md:56`).
- Marks are stored on `list_items`, so a zone change does not touch them (`20261228202017…:7-9`).

### 5. Where the user could change the zone

| Place | For | Against |
| --- | --- | --- |
| Item row on a list | The wrong zone is noticed here; the item shows its product and zone | Rows already hold two buttons plus marks; reaches only products on a list |
| Add form, beside `Zone: …` | Reaches any product by search; zone chips are already there | Mixes editing with adding; a product on this list needs its name typed |
| Products screen under Store | Shows every product, with room for later rename or delete | New route and list; furthest from where the mistake is noticed |

**Recommendation:** the item row, opening a zone picker that reuses the chips and "New zone" field from the add
form. That code is inline in `add-product-form.tsx:149-178` and would need to be extracted.
The cost: a product on no list must be added to one before its zone can be changed.

### 6. Tests and checks affected

- `supabase/tests/access_catalog_test.sql:113` pins that `authenticated` cannot update `products.zone_id`; it must
  change. The checks for `user_id` (`:109`) and `name` (`:117`) should stay.
- `access_stranger_test.sql` covers deleting another account's product (`:134`) but has no product update. It needs
  two cases: moving the other account's product, and moving one's own product into the other account's zone.
- `access_owner_test.sql` needs the owner's update, read back through a list item. Each `plan(n)` count changes.
- Test-plan risk #5 requires every item to appear exactly once after each kind of zone change (`test-plan.md:59`).
  Its rollout phase "No item lost" has not started, so this change should bring its own test for a product zone
  change.
- `__tests__/list-screen-test.tsx` runs the real matching with a mocked `fetchProducts`, so search can be tested
  there. Its `@/lib/store` mock has only `fetchStore` and would need `addZone` if the screen calls it.
- The kitchen sink has one sample product (`src/app/kitchen-sink.tsx`, `SAMPLE_PRODUCTS`); suggestion states need
  more, plus the new picker's states.

## Code References

- `src/lib/products.ts:18-45` - loading, normalising and exact matching
- `src/components/add-product-form.tsx:50-54` - decides between a known product and the zone step
- `src/components/add-product-form.tsx:149-178` - inline zone picker (chips and "New zone")
- `src/hooks/use-list-items.ts:58-101` - loads items and products; the latest request wins
- `src/app/(app)/(lists)/lists/[id].tsx:102-119` - refresh after an add or a quantity change
- `src/components/list-items-view.tsx:70-92` - zone groups and row keys
- `supabase/migrations/20261228171713_create_products_and_list_items.sql:14-47` - `products`, policies, grants
- `supabase/migrations/20261228171713_create_products_and_list_items.sql:103-182` - `add_list_item`

## Architecture Insights

- The database is authoritative; client matching only decides what the form shows (`src/lib/products.ts:38-41`).
- Data modules return `RequestResult`. The screen owns the requests; views take data and callbacks as props, so
  each state can be shown on the kitchen sink.
- Online-only edits follow one pattern: write, then refresh unless offline, and keep the typed value on failure
  (`[id].tsx:112-119`). A zone change fits it.

## Historical Context (from prior changes)

- `context/archive/2026-11-22-add-product-with-zone/plan.md:70,74` - leaves partial search and zone changes to S-07,
  and renaming or deleting products to an unnamed "later slice". Still holds: neither exists.
- `context/archive/2026-11-22-add-product-with-zone/plan-brief.md:81` - a typo creates a separate product that keeps
  its zone in use. Still holds. Search makes such products more visible, but FR-014 and FR-022 do not ask for
  renaming or deleting.
- `context/archive/2026-12-29-route-ordered-list/research.md:59-61` - a row moving between headings is remounted.
  Still holds; this change is the first to move rows by a direct edit on a product.
- `context/archive/2026-12-29-route-ordered-list/follow-ups/review-fixes.md` - open: a failed products load is
  reported as a problem with the list. It touches the same hook and screen, but asks for its own change.
- `context/foundation/roadmap.md:220` - says S-07 waits on S-04. Outdated: S-04 is in the code and archived.

## Related Research

- `context/archive/2026-11-22-add-product-with-zone/research.md`
- `context/archive/2026-12-29-route-ordered-list/research.md`
- `context/archive/2026-12-28-offline-marking/research.md`

## Open Questions

Product choices for the plan; none blocks starting it:

1. **Where is the zone changed?** Recommended: the item row (section 5).
2. **What does tapping a suggestion do?** Recommended: fill the name, leaving the quantity to type before Add.
3. **When does the zone step show while suggestions match?** Recommended: suggestions first, with the zone step
   below, so a new product such as "Milk chocolate" can still be added.
4. **What counts as a match?** Recommended: text anywhere in the name, names starting with it first, diacritics
   ignored. Exact matching must stay as it is, so "Zurek" and "Żurek" remain different products.
5. **Products already on this list:** hide them, or show them as already added? Recommended: show them as added,
   so a missing suggestion does not look like a forgotten product.
6. **Can a new zone be created while changing a product's zone?** FR-022 does not say. If yes, choose between two
   calls and a database function (section 3).

To verify during implementation: suggestion visibility above the keyboard on the Pixel 5, and the hosted row limit.
