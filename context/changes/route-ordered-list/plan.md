# Route-ordered List Implementation Plan

## Overview

Show a list's items under zone headings, in the order the shopper walks the store, and let a first open show
them without waiting for data the list does not need. This is roadmap slice S-06 (US-01, FR-015, and the
"under one second" requirement).

## Current State Analysis

- `ListItemsView` draws one flat list in the order given, with the zone name on each row
  (`src/components/list-items-view.tsx:51-84, 170-182`).
- `fetchListItems` returns items in the order added and selects the zone's `id` and `name`, not its `position`
  (`src/lib/list-items.ts:30, 53-67`).
- `zones.position` already holds the route order, unique per store
  (`supabase/migrations/20261121120000_create_store_and_zones.sql:51-56`). Every product has a zone, and a zone
  in use cannot be deleted (`20261228171713_create_products_and_list_items.sql:17-23`).
- Opened lists are saved on the phone and shown first. One item that fails the shape check makes the whole
  saved list unreadable (`src/lib/saved-lists.ts:62-91`).
- On a first open, items are shown only after the remembered products have answered too, because both are
  awaited together (`src/hooks/use-list-items.ts:67-77`). That can take up to the 5 s deadline.

## Desired End State

Opening a list shows headings such as Bakery, Dairy, Frozen in the order set on the Store tab, each with its
items in the order they were added. Marked items stay in their place. The same view works offline from the
saved copy, including copies saved by the current app version. A first open shows items as soon as the title
and the items have loaded.

Verify with the automated checks of each phase, the kitchen sink, and the Pixel 5 checks in Phase 3.

### Key Discoveries:

- No migration, dependency or npm script is needed, so the change is expected to ship over the air.
- Positions can have gaps after a zone is deleted (`context/foundation/test-plan.md:55`): compare them, never
  use them as indexes.
- S-05 copies without `position` are on the Pixel 5 (`context/deployment/deploy-plan.md:248-254`), and a
  hand-written test pins that format (`__tests__/saved-lists-test.ts:66-83`).
- The current shape checks ignore extra fields, so an S-05 app after a rollback still reads new copies.
- The screen reloads items on focus (`src/hooks/use-list-items.ts:90-100`), so a route changed on the Store tab
  shows after returning to the list.

## What We're NOT Doing

- Headings for zones without items on the list.
- Alphabetical order inside a zone, or moving marked items to the end.
- Collapsing visited zones or showing one zone at a time (declined in the PRD, `prd.md:185-189`).
- A message that an old saved copy is not in route order.
- Loading lists ahead while My lists is open. It is the first follow-up to consider if the timing check fails.
- Reloading when the app returns from the background (known gap, `test-plan.md:56`).
- Changing a product's zone (S-07), database changes, a `v2` storage key, a new APK, or replacing the
  `ScrollView` with a virtualized list.

## Implementation Approach

The route position travels with each item, so items and their order come from one query and are saved together.
A pure function in `src/lib/` turns the items into ordered groups, and the view only draws them. The order is
not taken from `useStore`: the store is not saved on the device, and two separate answers could disagree and
drop an item. The loading change comes last and on its own, because it touches the most delicate hook.

## Critical Implementation Details

- **State sequencing**: in Phase 3, stop collecting delivered marks and set the rows in the same step, with no
  `await` in between. A mark delivered in a gap would be missing from the rows after it stopped waiting.
- **State sequencing**: when items arrive before products, move `state` to `ready` only if it is `loading`.
  Otherwise a background reload would hide and re-announce the "Showing the copy saved" message.

## Phase 1: Route order on items

### Overview

Items carry their zone's position, old saved copies still load, and a tested function groups items by zone.
Nothing changes on screen.

### Changes Required:

#### 1. Item type and query

**File**: `src/lib/list-items.ts`

**Intent**: Load the zone's position together with each item. It is optional in the type because copies saved
by earlier versions do not have it.

**Contract**: `ListItem.zone` becomes `{ id: string; name: string; position?: number }`. `LIST_ITEM_COLUMNS`
embeds `zones(id, name, position)`. The query order (`created_at`, then `id`) stays and defines the order
inside a zone.

#### 2. Grouping

**File**: `src/lib/zone-groups.ts` (new)

**Intent**: Turn a flat list of items into zone groups in route order without ever losing an item.

**Contract**: `groupByZone(items: ListItem[]): ZoneGroup[]`, with
`ZoneGroup = { zone: ListItem['zone']; items: ListItem[] }`.

- Groups by zone `id`; every input item is in exactly one group, in its input order.
- Groups are sorted by ascending `position`. If any zone has no position, the groups keep the order in which
  their first item appears.
- Does not change its input; an empty list gives no groups.

#### 3. Saved copies

**File**: `src/lib/saved-lists.ts`

**Intent**: Accept saved items with and without a position, under the same `v1` key.

**Contract**: `isListItem` accepts a zone whose `position` is absent or a number. Nothing is converted or
rewritten on read; the next successful load saves the position.

#### 4. Tests

**Files**: `__tests__/zone-groups-test.ts` (new), `__tests__/list-items-test.ts`, `__tests__/saved-lists-test.ts`

**Intent**: Prove that no item is lost or repeated, and that both saved formats load. Expected groups are written
by hand, not computed (test-plan risk #5).

**Contract**:
- Grouping: route order differs from the order added; positions with a gap; several items per zone keep the
  order added; marked items keep their place; two zones with the same name stay separate; positions missing;
  empty list. Compare item ids, not counts.
- `list-items-test.ts`: the new select string and the mapped position.
- `saved-lists-test.ts`: the pinned `v1` test stays unchanged and passes. A new test saves and reads back a
  copy with positions, also after `saveDeliveredMark` and `removeSavedItem`.

### Success Criteria:

#### Automated Verification:

- Grouping, item loading and saved copies pass: `npx jest zone-groups list-items-test saved-lists`
- The pinned v1 format test is unchanged and passes
- Format, lint, types and all tests pass: `/verify`

---

## Phase 2: Grouped list view

### Overview

The list shows zone headings in route order, and rows no longer repeat the zone name on screen.

### Changes Required:

#### 1. List view

**File**: `src/components/list-items-view.tsx`

**Intent**: Draw one section per zone group and drop the visible zone name from the row. On the phone, the
spoken row label keeps it, so someone moving row by row still hears the zone.

**Contract**:
- Props do not change; the view calls `groupByZone(items)`.
- Each section is keyed by zone `id` and starts with a `ThemedText` heading with `accessibilityRole="header"`,
  using an existing text type and existing tokens. The heading must stand out from the product names.
- The native `accessibilityLabel` stays "product, zone, mark" (`:212-214`). On web the heading names the zone.
- `editingId` stays in `ListItemsView`, so one row is edited at a time across all zones.
- "No products yet" stays for an empty list. The component comment no longer says "in the order given".

#### 2. Kitchen sink

**File**: `src/app/kitchen-sink.tsx`

**Intent**: Show the grouped states.

**Contract**: Sample items get positions that match `SAMPLE_ZONES`, and one zone holds at least two items. Add a
sample "Saved copy without route order" whose zones have no position, and one long zone name (40 characters).
The existing marked, editing, row error and empty samples stay.

#### 3. Tests

**Files**: `__tests__/list-screen-test.tsx`, `__tests__/list-items-view-web-test.tsx`

**Intent**: Check what the shopper sees, including after a route change.

**Contract**:
- Replace "shows the items in the order added" with a test where the route order differs from the order added;
  it checks the order of headings and items together, and that each zone name is shown once.
- Headings have the header role; a row's spoken label still contains the zone.
- A product added in a new zone appears under a new last heading after the reload.
- A saved copy without positions, opened offline, shows every item under its zone heading.
- Re-focus: open the list, move to another screen, change the positions the mocked load returns, come back; the
  same screen shows the new heading order. Follow `__tests__/store-tab-refocus-test.tsx` and mock only the data
  modules.
- On web, the zone name appears once, as a heading.

### Success Criteria:

#### Automated Verification:

- List screen and view tests pass: `npx jest list-screen list-items-view`
- Format, lint, types and all tests pass: `/verify`

#### Manual Verification:

- On `/kitchen-sink`, all list item states look right in light and dark mode, at phone and desktop width
- On the web dev server, reordering zones on the Store tab and returning to the list shows the new order

**Implementation Note**: After completing this phase and all automated verification passes, pause here for
manual confirmation from the human before proceeding to the next phase.

---

## Phase 3: Faster first open and rollout

### Overview

Items are shown as soon as they and the title have loaded. Then the change goes to the Pixel 5 and the opening
time is measured.

### Changes Required:

#### 1. Loading

**File**: `src/hooks/use-list-items.ts`

**Intent**: Stop holding the items back until the remembered products have answered. Both requests still start
together.

**Contract**:
- Once the items answer has passed `confirmSession` and the latest-request check, the rows are set without
  waiting for products. See Critical Implementation Details for the two ordering rules.
- `state` ends as it does today: the items' failure reason, else the products' failure reason, else `ready`.
- An answer from an older load is ignored, for items and products separately.
- `refresh()` still resolves once both requests have settled. The public type does not change.

The screen needs no change: with items shown and products pending, `renderAddProduct` already shows its
"Loading products" or "Loading store" spinner (`src/app/(app)/(lists)/lists/[id].tsx:168-175`).

#### 2. Tests

**Files**: `__tests__/use-list-items-test.tsx`, `__tests__/late-answers-test.tsx`, `__tests__/list-screen-test.tsx`

**Intent**: Cover the new order of events and keep the mark guarantees.

**Contract**:
- Items are shown and saved while products are still pending; the form's spinner is shown, not "Loading list".
- Products that fail afterwards show the existing message and keep the items.
- A mark delivered while the items load stays on the row, also when products answer much later.
- A late products answer from an older load does not replace newer products.
- During a background reload after a products failure, the message does not disappear and come back.

#### 3. Rollout record

**File**: `context/deployment/deploy-plan.md`

**Intent**: Record the update and the measured times, as for earlier slices.

**Contract**: A new "S-06 `route-ordered-list`: OTA rollout" subsection with the update group, runtime, commit,
device checks and the five measured times with their median. Before publishing, confirm that the Android
fingerprint matches the installed build's runtime `7c659defc2f12bd944574fbecaffd57cb2956734`. Ask the user
before publishing to `preview`.

### Success Criteria:

#### Automated Verification:

- Loading and mark tests pass: `npx jest use-list-items late-answers list-screen mark-sender`
- Format, lint, types and all tests pass: `/verify`
- The Android fingerprint matches the installed build's runtime

#### Manual Verification:

- Pixel 5, first start after the update in airplane mode: a list saved by the previous version opens with all its items under zone headings
- Pixel 5, online: headings follow the Store tab's route, also after reordering zones and returning to the list
- Pixel 5, airplane mode: a list opened online after the update shows route order, and marks survive closing the app
- Pixel 5: TalkBack announces zone headings and reads the zone in each row
- Pixel 5: median time from tap to grouped items over five first opens is under one second, and is recorded
- Pixel 5: a list opened before shows its grouped items in under one second

**Implementation Note**: If the first-open median is one second or more, record it, leave that check open and
decide with the user on a follow-up (loading lists ahead). Do not add it to this change without asking.

---

## Testing Strategy

### Unit Tests:

- `groupByZone`: route order, gaps, ties to input order, missing positions, equal names, empty list.
- Saved copies with and without positions.

### Integration Tests:

- List screen with real hooks and storage, mocked at the data modules: grouping, old copy offline, return to the
  list after a route change, slow or failing products.
- Database tests do not change: route order integrity is covered by `supabase/tests/zones_route_order_test.sql`.

### Manual Testing Steps:

1. Before updating the Pixel 5, open a list online that has items from at least three zones added out of route
   order. Close the app.
2. Let the update download, turn on airplane mode, start the app and open that list. Expect every item under a
   zone heading.
3. Go online and open the list again. Expect the route order from the Store tab.
4. Reorder two zones on the Store tab and return to the list. Expect the new order.
5. Turn on airplane mode, mark items, close and reopen the app. Expect the same groups and marks.
6. Time first opens: create five lists with about 20 items each on the web, so the phone has no copy of them.
   Reload My lists on the phone, start a screen recording, and open each list once on the usual connection. Count
   from the tap to the first frame with grouped items and note the median.

## Performance Considerations

The query gains one integer per item and no extra request. Grouping is linear in the number of items plus a sort
of the zones, on lists of tens of items, so it needs no caching. All rows are still rendered at once, as today.

## Migration Notes

- **Old copies**: readable without conversion; each gains positions on its next successful load.
- **Rollback**: `eas update:republish` of the S-05 group. The S-05 app ignores the extra field, so copies and
  waiting marks stay readable.

## References

- Related research: `context/changes/route-ordered-list/research.md`
- Saved-copy rules: `context/changes/offline-marking/plan.md:87-89`
- Re-focus test pattern: `__tests__/store-tab-refocus-test.tsx:92-117`
- Test-plan risks #2 and #5: `context/foundation/test-plan.md:56, 59`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Route order on items

#### Automated

- [x] 1.1 Grouping, item loading and saved copies pass: `npx jest zone-groups list-items-test saved-lists` — 116900a
- [x] 1.2 The pinned v1 format test is unchanged and passes — 116900a
- [x] 1.3 Format, lint, types and all tests pass: `/verify` — 116900a

### Phase 2: Grouped list view

#### Automated

- [x] 2.1 List screen and view tests pass: `npx jest list-screen list-items-view` — 61f2587
- [x] 2.2 Format, lint, types and all tests pass: `/verify` — 61f2587

#### Manual

- [x] 2.3 On `/kitchen-sink`, all list item states look right in light and dark mode, at phone and desktop width — 61f2587
- [x] 2.4 On the web dev server, reordering zones on the Store tab and returning to the list shows the new order — 61f2587

### Phase 3: Faster first open and rollout

#### Automated

- [x] 3.1 Loading and mark tests pass: `npx jest use-list-items late-answers list-screen mark-sender` — 298923b
- [x] 3.2 Format, lint, types and all tests pass: `/verify` — 298923b
- [x] 3.3 The Android fingerprint matches the installed build's runtime — 298923b

#### Manual

- [x] 3.4 Pixel 5, first start after the update in airplane mode: a list saved by the previous version opens with all its items under zone headings — 298923b
- [x] 3.5 Pixel 5, online: headings follow the Store tab's route, also after reordering zones and returning to the list — 298923b
- [x] 3.6 Pixel 5, airplane mode: a list opened online after the update shows route order, and marks survive closing the app — 298923b
- [x] 3.7 Pixel 5: TalkBack announces zone headings and reads the zone in each row — 298923b
- [x] 3.8 Pixel 5: median time from tap to grouped items over five first opens is under one second, and is recorded — 298923b
- [x] 3.9 Pixel 5: a list opened before shows its grouped items in under one second — 298923b
