# Remembered Products: Search and Zone Change (S-07) Implementation Plan

## Overview

On a list, typing part of a name suggests remembered products; picking one fills in its name and uses its
remembered zone (FR-014). A product's zone can be changed from its row on a list, and the product then moves to
the right heading on every list without any item being lost (FR-022).

## Current State Analysis

- The list screen loads all remembered products and passes them to `AddProductForm`, which uses them only for an
  exact match ignoring case (`src/lib/products.ts:42-45`, `src/components/add-product-form.tsx:50-54`).
- The zone step shows for any typed text that is not an exact match (`add-product-form.tsx:54`, `:149-178`). The
  zone chips and "New zone" field are written inline in the form.
- `authenticated` has select and insert on `products`, with no update grant or policy
  (`supabase/migrations/20261228171713_create_products_and_list_items.sql:33-47`). `add_list_item` ignores the zone
  arguments for a known product (`:130-134`).
- List items reference `product_id`; the zone is read through the product (`src/lib/list-items.ts:31-32`). One
  update therefore applies to every list at its next load.
- Rows edit the quantity in place, with one row open at a time (`src/components/list-items-view.tsx:64-88`).

## Desired End State

- Typing "mi" on a list suggests Milk with its zone. Tapping it fills in "Milk"; Add puts it on the list in its
  remembered zone, with an optional quantity.
- With "Żurek" and "Mazurek" remembered, typing "zur" suggests Żurek, then Mazurek.
- A product already on the list is suggested with "On this list" and cannot be picked.
- Each row has a "Zone" button. It opens a picker with the store's zones and a "New zone" field. After Save the
  product shows under its new heading, with its quantity and mark unchanged, also if the refresh fails.
- Another account cannot change the zone of my products or put its products in my zones.

Verify with each phase's automated checks, the kitchen sink, and the Pixel 5 checks in Phase 4.

### Key Discoveries:

- `add_list_item` has the zone rules to follow: an existing name (ignoring case) is reused, a new zone goes to the
  end of the route, and `PT404` / `22023` report missing rows and missing input (`20261228171713…:134-162`).
- `supabase/tests/access_catalog_test.sql:113` pins that `products.zone_id` cannot be updated, so it has to change.
- `removeItem` in `src/hooks/use-list-items.ts:148-153` is the pattern for showing a confirmed change before the
  refresh.
- `ZoneChoice` (`src/lib/list-items.ts:21`) already describes "existing zone or new name".
- `__tests__/list-screen-test.tsx` runs the real matching with a mocked `fetchProducts`; its `@/lib/products` mock
  keeps every function it does not replace.

## What We're NOT Doing

- Renaming, deleting or merging remembered products, or a screen that lists them.
- Changing the zone of a product that is on no list. It has to be added to a list first.
- Adding a product by tapping a suggestion, or picking a suggestion with Enter.
- Suggestions while offline. The add form is not shown without loaded products, and adding needs a connection.
- Ignoring accents in the exact match or the database: "Zurek" and "Żurek" stay different products.
- Suggesting zones, or guessing a zone from the product name (PRD non-goal).
- Updating saved copies of other lists. They show the new zone after they are next opened online.
- Reporting a failed products load apart from the list's own state (open follow-up F1 of `route-ordered-list`).
- Changes to `add_list_item`, `package.json` scripts or dependencies.

## Implementation Approach

Search is a pure function over the products already in memory, plus a small presentational list in the form.
Picking only sets the name, so the existing exact match, quantity field and `add_list_item` call do the rest.

The zone change is one database function, so creating a zone and moving the product succeed or fail together. The
picker is taken out of the add form and shared with the item row. After a confirmed save the hook applies the new
zone to its items and products at once, and the refresh runs behind it.

## Critical Implementation Details

- **State sequencing** — A row that changes zone is remounted under its new heading, while the open editor is
  tracked in the parent. If the screen waited for the refresh before resolving, a fresh open picker would appear
  under the new heading. `onChangeZone` therefore applies the change locally, starts the refresh without
  awaiting it, and resolves; the row then closes its editor. Apply the change and start the refresh with no `await`
  between them, so an older load still in flight cannot bring back the old zone.
- **Timing & lifecycle** — The migration must be on the hosted project before the Phase 3 app update is published.
  It only adds access, so installed versions keep working.

## Phase 1: Search remembered products

### Overview

Partial matching and suggestions in the add form. No database change; this phase can be released on its own.

### Changes Required:

#### 1. Matching

**File**: `src/lib/products.ts`

**Intent**: Find the remembered products whose name contains the typed text, ignoring case and Polish accents, in a
useful order. `findProduct` stays as it is, because it mirrors the database's own matching.

**Contract**: `suggestProducts(products: Product[], text: string): Product[]`. Trims the text; blank text gives
`[]`. Compares after lowercasing and mapping ą ć ę ł ń ó ś ź ż to a c e l n o s z z on both sides. Names starting
with the text come first; within each group the given order is kept. Returns at most 5 (exported
`SUGGESTION_LIMIT`).

#### 2. Suggestion list

**File**: `src/components/product-suggestions.tsx` (new)

**Intent**: Show the suggestions as tappable rows with the product's name and zone, with products already on the list
marked and disabled.

**Contract**: `ProductSuggestions({ products, zones, listedProductIds, onPick, disabled })`. Each row is a button at
least 44 high, named by product and zone. A listed product shows "On this list" and is disabled. A zone missing from
`zones` is left out of the row. Renders nothing for no products. Plain rows, no `FlatList` (the screen is a
`ScrollView`). Uses theme tokens only.

#### 3. Add form

**File**: `src/components/add-product-form.tsx`

**Intent**: Show suggestions directly under the Product field, above everything else in the form, and fill in the
name on a pick. The zone step stays visible below them for a name that is not remembered.

**Contract**: New prop `listedProductIds: string[]`. Picking sets the name to the product's name, clears the name and
zone errors, and hides the suggestions until the name is edited again. An exact match typed by hand keeps the
suggestions, so "milk" still offers "Oat milk". Enter still runs `handleAdd`. A successful add clears the name, so no
suggestions remain.

#### 4. List screen

**File**: `src/app/(app)/(lists)/lists/[id].tsx`

**Intent**: Tell the form which products are already on the list.

**Contract**: `listedProductIds` comes from the `product.id` of `items`.

#### 5. Kitchen sink

**File**: `src/app/kitchen-sink.tsx`

**Intent**: Show the new form states.

**Contract**: More sample products, and form states for: several matches, a match already on the list, five matches
with a long product name, and an exact match with another suggestion.

#### 6. Tests

**Files**: `__tests__/products-test.ts`, `__tests__/list-screen-test.tsx`

**Intent**: Pin the matching rules and the pick-then-add flow. Expected results are written by hand.

**Contract**: Matching: "zur" gives Żurek then Mazurek; "milk" gives Milk before Oat milk; "MIL" finds
Milk; "zol" finds "Żółty ser" and "żur" finds "Zurek"; blank text gives nothing; a sixth match is left out; `findProduct`
still does not match "zurek" to "Żurek". Screen: picking Milk after typing "mi" shows its zone, hides the suggestions
and the zone step, and Add sends `{ name: 'Milk', zone: null }`; a listed product shows "On this list" and cannot be
picked; "mi" can still be added as a new product with a zone; editing the name after a pick brings suggestions back.

### Success Criteria:

#### Automated Verification:

- Matching tests pass: `npx jest products-test`
- List screen tests pass: `npx jest list-screen`
- All checks pass: `/verify` (Biome, `tsc --noEmit`, Jest)

#### Manual Verification:

- On `/kitchen-sink`, all add form states look right in light and dark mode, at phone (390 px) and desktop width
- On the web dev server: type part of a name, pick the suggestion, add it with a quantity, and see it under its remembered zone

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual
confirmation from the human before proceeding to the next phase.

---

## Phase 2: Database: change a product's zone

### Overview

A function that moves a product to an existing or new zone, the access it needs, tests, the hosted push and types.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/<timestamp>_set_product_zone.sql` (new)

**Intent**: Let the owner, and nobody else, change a product's zone, creating the zone in the same transaction when
its name is new.

**Contract**:
- Update policy on `products` for `authenticated`, with `(select auth.uid()) = user_id` in both `using` and
  `with check`; `grant update (zone_id)` only.
- `public.set_product_zone(p_product_id uuid, p_zone_id uuid default null, p_new_zone_name text default null)
  returns public.zones`: the zone the product is now in. `security invoker`, `set search_path = ''`; execute revoked
  from `public` and granted to `authenticated`.
- The product is checked first, so an unknown one leaves no zone behind. Unknown or foreign product, unknown or
  foreign zone: `PT404`. The store comes from the product's current zone, so "no store" cannot occur. No zone given or a blank name: `22023`. `p_zone_id` wins if both are given.
- A new name follows `add_list_item`: trimmed, an existing zone reused ignoring case, otherwise appended to the
  route. Choosing the current zone succeeds and changes nothing.

#### 2. Function tests

**File**: `supabase/tests/set_product_zone_test.sql` (new)

**Intent**: Prove the move, and that no item is lost by it (test-plan risk #5).

**Contract**: One user per scenario, following `add_list_item_test.sql`. Covers: an existing zone; a new zone, last
on the route; a typed existing name in another case; the current zone; the returned zone; a product on two lists,
where both lists read back every item exactly once with quantity and mark unchanged and the new zone; the old zone
can be deleted once unused; each refusal, with no zone or change left behind.

#### 3. Access tests

**Files**: `supabase/tests/access_catalog_test.sql`, `access_owner_test.sql`, `access_stranger_test.sql`

**Intent**: Update the access contract and cover the new ways in for another account.

**Contract**: Catalog: `products.zone_id` gains `UPDATE`; `name` and `user_id` stay without it; execute on
`set_product_zone` is checked for `anon` (none) and `authenticated`. Owner: the change reads back through a list item;
`anon` is refused. Stranger, directly and through the function: moving the shopper's product and moving an own product
into the shopper's zone both fail, and the shopper's products and zones are intact. Follow the file's
"no where or returning" pattern so that the update policy itself is tested. Update each `plan(n)`.

#### 4. Hosted push and types

**Files**: `src/lib/database.types.ts`, `context/deployment/deploy-plan.md`

**Intent**: Put the migration on the hosted project with the user's approval, and regenerate the types.

**Contract**: The user runs `npx supabase db dump --remote -f ~/follow-backups/<date>-pre-s07-schema.sql`, then
`npx supabase db push --remote --dry-run`; after approval `npx supabase db push --remote --yes` and
`npx supabase migration list --remote`. Then `DO_NOT_TRACK=1 sh scripts/gen-types.sh`. Record it in an "S-07
`product-memory-search`: migration" subsection of the deploy plan, as for S-05.

### Success Criteria:

#### Automated Verification:

- Database tests pass on the local stack: `npx supabase test db`
- `src/lib/database.types.ts` contains `set_product_zone` after `sh scripts/gen-types.sh`
- Type checking passes: `npx tsc --noEmit`

#### Manual Verification:

- The schema backup exists and the dry run lists only the `set_product_zone` migration, before the push is approved
- After the push, `migration list --remote` shows the migration, and the installed app still opens a list and adds a product

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual
confirmation from the human before proceeding to the next phase.

---

## Phase 3: Change zone on the item row

### Overview

The shared zone picker, the "Zone" action on each row, and the immediate move to the new heading.

### Changes Required:

#### 1. Shared zone picker

**Files**: `src/components/zone-picker.tsx` (new), `src/components/add-product-form.tsx`

**Intent**: Take the chips and "New zone" field out of the add form so the row uses the same picker. The add form
looks and behaves as before.

**Contract**: A controlled `ZonePicker` with the product name, zones, the current draft (chosen zone id and typed
name), `onChange`, error, `disabled` and submit callback. Choosing a chip clears the typed name and the reverse. A
helper next to it turns a draft into a `ZoneChoice`, giving `null` when nothing valid is chosen or the chosen zone is
gone, as `chosenZone` does today.

#### 2. Data module

**File**: `src/lib/products.ts`

**Intent**: Call the new function.

**Contract**: `setProductZone(productId: string, zone: NonNullable<ZoneChoice>): Promise<RequestResult<Zone>>`, through
`run`. It returns the zone the database reports, with `id`, `name` and `position`.

#### 3. Hook

**File**: `src/hooks/use-list-items.ts`

**Intent**: Show a confirmed zone change at once, so a failed refresh does not make it look unsaved.

**Contract**: `ListItemsValue` gains `moveProduct(productId: string, zone: Zone): void`. It updates the zone of
matching `items` and the `zoneId` in `products`, and leaves everything else as it is. The existing effect saves the
changed items on the device.

#### 4. Item row

**File**: `src/components/list-items-view.tsx`

**Intent**: Add a third row action that opens the zone picker in place, following the quantity editor.

**Contract**:
- New props `zones: Zone[] | null` and `onChangeZone: (item: ListItem, zone: NonNullable<ZoneChoice>) =>
  Promise<RequestResult<Zone>>`, which resolves once `items` show the new zone.
- The button is titled "Zone" with the accessible name `Change zone for <product>`. It is disabled while `zones` is
  `null` or the row is saving or removing.
- The parent tracks which row is open and whether it edits the quantity or the zone; one editor is open at a time.
  `initialEditingId` is replaced by `initialEditing: { itemId, field }`.
- The picker starts with the current zone chosen. Saving it unchanged closes without a request. Save with nothing
  chosen shows "Choose a zone or type a new one."
- Failures keep the picker and the draft: "Changing the zone needs a connection." or "Couldn't change the zone. Try
  again."
- As with the quantity editor, marking is off while the picker is open.

#### 5. List screen

**File**: `src/app/(app)/(lists)/lists/[id].tsx`

**Intent**: Connect the row to the data module and keep items, products and zones up to date.

**Contract**: Passes `store?.zones ?? null`. On success: `moveProduct`, then the items and store refresh without
awaiting them (see Critical Implementation Details). On `error`: refresh items and store, because the zone may have been
deleted on another device. On `offline`: no refresh.

#### 6. Kitchen sink

**File**: `src/app/kitchen-sink.tsx`

**Intent**: Show the new row states.

**Contract**: Rows with three buttons (also with a long quantity), an open picker, an open picker with a long zone name,
a zone error, and rows with `zones` not loaded.

#### 7. Tests

**Files**: `__tests__/products-test.ts`, `__tests__/list-screen-test.tsx`, `__tests__/use-list-items-test.tsx`,
`__tests__/list-items-view-web-test.tsx`

**Intent**: Pin the move, that every item stays visible exactly once, and the failure behaviour.

**Contract**: Data module: arguments for an existing and a new zone, and the mapped result. Screen: moving Milk to
Bakery shows the hand-written outline with every item once and Milk's quantity and mark kept, with the picker closed;
the last product leaving a zone removes that heading; a new zone appears last and is then offered in the form; an
unchanged zone sends nothing; offline and error keep the picker and draft; a saved change stays when the refresh
fails; the add form then shows the product's new zone; quantity and zone editors are never open together. Hook: an
older load that answers after the change does not bring the old zone back, and the saved copy has the new zone.

### Success Criteria:

#### Automated Verification:

- Data, hook, view and screen tests pass: `npx jest products-test use-list-items list-items-view list-screen`
- Existing add form tests pass with only the changes this plan names
- All checks pass: `/verify` (Biome, `tsc --noEmit`, Jest)

#### Manual Verification:

- On `/kitchen-sink`, all row and picker states look right in light and dark mode, at phone (390 px) and desktop width, with the three buttons readable
- On the web dev server: move a product to an existing zone and to a new one; it changes heading at once, a second list with it shows the new zone, and the new zone is last on the Store tab

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual
confirmation from the human before proceeding to the next phase.

---

## Phase 4: Device check and rollout

### Overview

Publish over the air and check on the Pixel 5 what the web and tests cannot show.

### Changes Required:

#### 1. OTA update

**Intent**: Deliver Phases 1 and 3 to the installed app, after the hosted migration of Phase 2.

**Contract**: The local `expo-updates fingerprint:generate --platform android` matches the installed runtime recorded in
the deploy plan; then, with the user's approval, an Android update to the `preview` branch with the message "S-07
product memory search". If the fingerprint differs, stop and ask: a new build would be needed.

#### 2. Rollout record

**File**: `context/deployment/deploy-plan.md`

**Intent**: Record the rollout as for earlier slices.

**Contract**: An "S-07 `product-memory-search`: OTA rollout" subsection with the update group, runtime, commit, checks
before publishing and what the user verified on the device.

### Success Criteria:

#### Automated Verification:

- All checks pass on the commit to publish: `/verify`
- The local Android fingerprint matches the installed runtime

#### Manual Verification:

- On the Pixel 5, suggestions are visible above the keyboard while typing, and one tap picks a suggestion
- On the Pixel 5, moving a product to another zone shows it under the new heading with its quantity and mark kept
- In airplane mode, a moved product is under its new zone on that list, and changing a zone says it needs a connection
- TalkBack reads suggestions with their zone, "On this list", and the "Change zone for …" button

**Implementation Note**: If the keyboard hides the suggestions, fix that in this phase (for example by scrolling the
Product field up on focus) before the rollout is recorded as done.

---

## Testing Strategy

### Unit Tests:

- `suggestProducts`: order, accents in both directions, case, blank text and the limit.
- `setProductZone`: request arguments and result mapping.

### Integration Tests:

- List screen with the real matching, form, view and hook; only the data modules are mocked.
- pgTAP: the function, owner access and stranger isolation on the local stack.
- Compare whole outlines of headings and items, not counts: a repeated item could hide a lost one.

### Manual Testing Steps:

1. Type "mi", tap Milk, enter a quantity and add it; it appears under its remembered zone.
2. Type "mi" again; Milk shows "On this list".
3. Type "zur" with "Żurek" remembered; it is suggested.
4. Mark Milk as bought, then move it to another zone; the mark and quantity stay.
5. Move a product to a new zone, then open the Store tab; the zone is last on the route.
6. Turn on airplane mode, reopen the list, and try to change a zone.

## Performance Considerations

Matching runs over the products in memory on each keystroke. The PRD expects hundreds of products, so no index,
delay or memoisation is needed. The products request does not change.

## Migration Notes

- The migration adds a policy, a column grant and a function. It changes no data and no existing function.
- App rollback: republish the S-06 update group. The older app does not call the function.
- Database rollback, if ever needed: a new migration that drops the function, the grant and the policy. Zones already
  changed remain valid.

## Addendum: swiping while scrolling

During the Phase 4 device check the user reported that scrolling moved rows sideways and sometimes marked them. At
their request `e6ece80` made swiping less sensitive (`src/components/swipe-to-mark.tsx`): a row follows the finger
after 20 points sideways instead of 10, and is marked after a pull of 80 points instead of half the label's width.
The problem dates from S-05, so it was outside this plan. The user confirmed the result on the Pixel 5.

## References

- Related research: `context/changes/product-memory-search/research.md`
- Requirements: `context/foundation/prd.md:173-180`, `context/foundation/roadmap.md:183-192`
- Similar function: `supabase/migrations/20261228171713_create_products_and_list_items.sql:103-182`
- Similar row editor: `src/components/list-items-view.tsx:112-147`
- Similar local change: `src/hooks/use-list-items.ts:148-153`
- Rollout records: `context/deployment/deploy-plan.md:238-268`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Search remembered products

#### Automated

- [x] 1.1 Matching tests pass: `npx jest products-test` — 66ac6d1
- [x] 1.2 List screen tests pass: `npx jest list-screen` — 66ac6d1
- [x] 1.3 All checks pass: `/verify` (Biome, `tsc --noEmit`, Jest) — 66ac6d1

#### Manual

- [x] 1.4 On `/kitchen-sink`, all add form states look right in light and dark mode, at phone (390 px) and desktop width — 66ac6d1
- [x] 1.5 On the web dev server: type part of a name, pick the suggestion, add it with a quantity, and see it under its remembered zone — 66ac6d1

### Phase 2: Database: change a product's zone

#### Automated

- [x] 2.1 Database tests pass on the local stack: `npx supabase test db` — 88a9ed2
- [x] 2.2 `src/lib/database.types.ts` contains `set_product_zone` after `sh scripts/gen-types.sh` — 88a9ed2
- [x] 2.3 Type checking passes: `npx tsc --noEmit` — 88a9ed2

#### Manual

- [x] 2.4 The schema backup exists and the dry run lists only the `set_product_zone` migration, before the push is approved — 88a9ed2
- [x] 2.5 After the push, `migration list --remote` shows the migration, and the installed app still opens a list and adds a product — 88a9ed2

### Phase 3: Change zone on the item row

#### Automated

- [x] 3.1 Data, hook, view and screen tests pass: `npx jest products-test use-list-items list-items-view list-screen` — 3a7430c
- [x] 3.2 Existing add form tests pass with only the changes this plan names — 3a7430c
- [x] 3.3 All checks pass: `/verify` (Biome, `tsc --noEmit`, Jest) — 3a7430c

#### Manual

- [x] 3.4 On `/kitchen-sink`, all row and picker states look right in light and dark mode, at phone (390 px) and desktop width, with the three buttons readable — 3a7430c
- [x] 3.5 On the web dev server: move a product to an existing zone and to a new one; it changes heading at once, a second list with it shows the new zone, and the new zone is last on the Store tab — 3a7430c

### Phase 4: Device check and rollout

#### Automated

- [x] 4.1 All checks pass on the commit to publish: `/verify` — 3a7430c
- [x] 4.2 The local Android fingerprint matches the installed runtime — 3a7430c

#### Manual

- [x] 4.3 On the Pixel 5, suggestions are visible above the keyboard while typing, and one tap picks a suggestion — 3a7430c
- [x] 4.4 On the Pixel 5, moving a product to another zone shows it under the new heading with its quantity and mark kept — 3a7430c
- [x] 4.5 In airplane mode, a moved product is under its new zone on that list, and changing a zone says it needs a connection — 3a7430c
- [x] 4.6 TalkBack reads suggestions with their zone, "On this list", and the "Change zone for …" button — 3a7430c
