---
date: 2026-12-29T13:04:54+0100
researcher: Marek Żelazny
git_commit: 05cd6cf6a4bed9ee2d95295044477b305d7dcb50
branch: route-ordered-list
repository: follow
topic: "S-06: show a list grouped under zone headings in route order, opening in under one second"
tags: [research, codebase, list-items, saved-lists, zones, route-order, performance]
status: partial
last_updated: 2026-12-29
last_updated_by: Marek Żelazny
---

# Research: S-06 Route-ordered list

**Date**: 2026-12-29T13:04:54+0100
**Researcher**: Marek Żelazny (written by Claude Code)
**Git Commit**: 05cd6cf6a4bed9ee2d95295044477b305d7dcb50
**Branch**: route-ordered-list
**Repository**: follow

Status is `partial` for one reason: no list opening time has been measured (see Open Questions). The code
questions are answered.

## Research Question

`/10x-new-research route-ordered-list` came without a description, so the question is taken from roadmap
slice S-06 (`context/foundation/roadmap.md`, section "S-06: Route-ordered list view"): the user opens a list
and sees every item grouped under zone-name headings in the store's route order, within one second in the
typical case. What exists, what has to change, and what can go wrong?

Requirements: US-01 (`context/foundation/prd.md:94-99`), FR-015 (`prd.md:183-189`), list opens in under one
second (`prd.md:224-225`), no item ever absent from the view (`prd.md:229-230`).

## Summary

1. **No migration is needed.** Route order is already stored in `zones.position`, unique per store
   (`supabase/migrations/20261121120000_create_store_and_zones.sql:51-56`), and signed-in users may already
   read it. The item query just does not select it (`src/lib/list-items.ts:30`).
2. **Every item has exactly one zone.** `products.zone_id` is `not null` with a foreign key
   (`20261228171713_create_products_and_list_items.sql:17,23`), so no "no zone" group is needed for server data.
3. **Recommended: load `position` with each item and group on the client.** It works offline through the
   saved copy. Taking the order from `useStore` instead would fail offline, because the store is not saved
   on the device.
4. **Main hazard: saved copies on phones have no `position`.** If the shape check starts to require it, lists
   saved by the S-05 update become unreadable offline until they are opened online again. Old copies must
   still load and show all their items.
5. **Speed:** a list opened before shows its saved copy without waiting for the network. A first open waits
   for three of its four requests (title, items, products), and the grouped view does not need products.

## Detailed Findings

### Current list view

- `ListItemsView` draws a flat list in the order given (`src/components/list-items-view.tsx:51-84`). Each row
  shows the zone name under the product (`:173-175`) and in its native accessibility label (`:212`).
- `fetchListItems` orders by `created_at`, then `id` (`src/lib/list-items.ts:53-67`). S-04 chose this as a
  stand-in until S-06 (`context/archive/2026-11-22-add-product-with-zone/plan-brief.md:40`).
- `editingId` lives in `ListItemsView` (`list-items-view.tsx:60`), but the typed quantity, saving state and
  error live in each `ItemRow` (`:104-107`). A row that moves under another heading's parent is remounted by
  React and loses that row state. Marking does not change an item's zone, so it does not trigger this.
- The screen renders everything in one `ScrollView` with the add form below the items
  (`src/app/(app)/(lists)/lists/[id].tsx:217-255`). A `SectionList` would have to replace that `ScrollView`,
  not sit inside it: the kitchen sink already notes the nested-list warning (`src/app/kitchen-sink.tsx:109`).

### Where route order comes from

- `zones.position` is set by a trigger on insert (max + 1) and changed by `move_zone`; the database owns the
  order. Deleting a zone leaves a gap (`context/foundation/test-plan.md:55`), so code must compare positions,
  not use them as indexes.
- A zone used by a product cannot be deleted (`20261228171713_…sql:21-23`), so an item's zone cannot vanish.
- A zone created while adding a product goes to the end of the route (`:150-154`), which satisfies FR-024.
- `Zone` in `src/lib/store.ts:13` already has `position`; `ListItem.zone` has only `id` and `name`
  (`src/lib/list-items.ts:13`).

### Options for getting the order onto the items

| Option | Offline | Consistency | Verdict |
| --- | --- | --- | --- |
| Add `position` to the embedded zone and group on the client | Saved with the items | Items and positions come from one query | **Recommended** |
| Join items with `useStore().store.zones` | Fails: `useStore` keeps nothing on the device (`src/hooks/use-store.ts:25-51`) | Two requests can disagree; an item whose zone is missing from the store answer could be dropped | Reject |
| Sort in the database only | Saved order works | Still needs client grouping; ordering list items by a zone two levels away was not verified here | No benefit found |

Inside a zone, the present order (order added) can be kept: it comes from the query, and `Array.prototype.sort`
is stable. Group by zone `id`, not by name.

### Saved copies (offline)

- An opened list is stored whole under `follow:v1:<userId>:opened-list:<listId>`
  (`src/lib/device-storage.ts:8-10`, `src/lib/saved-lists.ts:145-156`).
- `isOpenedList` rejects the **whole list** when one item fails `isListItem` (`saved-lists.ts:62-91`), and a
  rejected value reads as `null` (`device-storage.ts:34-41`). Offline, the screen then says "This list hasn't
  been opened on this phone yet" (`lists/[id].tsx:27`).
- S-05 has already reached the Pixel 5 over the air (`context/deployment/deploy-plan.md:248-254`), so copies
  without `position` exist on a real device.
- A hand-written test pins that format and says not to change it with the code
  (`__tests__/saved-lists-test.ts:66-83`). It must keep passing.
- The current checks ignore extra fields, so an S-05 app after a rollback would still read copies that
  contain `position`. An added optional field therefore works in both directions under `v1`. The S-05 rule,
  that a later format reads and converts the old key (`context/changes/offline-marking/plan.md:87-89`),
  applies if the plan chooses a `v2` key instead.
- Marks and removals copy the remaining item fields when they rewrite the saved list
  (`src/lib/waiting-marks.ts:164`, `saved-lists.ts:176-198`), so `position` survives them.
- An old copy has zone names but no route order. It can still be grouped by zone, with zones in order of first
  appearance, until the next successful load replaces it. That order may be wrong, but no item is hidden.

### Freshness

- Items, title and store reload on focus (`use-list-items.ts:90-100`, `use-list.ts:51-60`, `use-store.ts:47-51`),
  so reordering on the Store tab and returning to the list fetches the new positions.
- During that reload, and offline, the list shows the last known order. The app does not reload when it returns
  from the background; the test plan records this as a known gap for a separate change
  (`context/foundation/test-plan.md:56`).
- After an add, `handleAdded` reloads the items (`lists/[id].tsx:102-105`), so a new zone's heading appears then.

### Opening time

- **Opened before on this device:** the saved copy is read synchronously in the focus effect and shown with
  state `ready` (`use-list-items.ts:92-96`, `use-list.ts:53-57`). No request is awaited.
- **First open:** four requests start together: title, items, products, store. The list appears only when the
  title and items are both set (`lists/[id].tsx:189`), and items are set only after **products** has answered
  too, because both sit in one `Promise.all` (`use-list-items.ts:67-77`). A slow products request can hold back
  the items for up to the 5 s deadline (`src/lib/request.ts:20`).
- Setting the items as soon as they arrive removes that wait. The change touches the delivered-marks
  collection, the session check and the latest-request check in the same function (`:55-88`), all covered by
  `__tests__/use-list-items-test.tsx` and `__tests__/late-answers-test.tsx`.
- Adding `position` adds one integer per item to an existing request and no extra round trip.

### Tests and fixtures affected

- `__tests__/list-items-test.ts:94` asserts the exact select string; `:68-114` asserts mapped zones.
- `__tests__/list-screen-test.tsx:235` "shows the items in the order added" describes the behaviour being
  replaced. Its `getByText('Dairy')` checks (`:242-243`) fail if the zone name appears both in a heading and a
  row. Marks tests find rows by labels such as `Milk, Dairy` (`:805-806`).
- `ListItem` fixtures: `list-screen-test.tsx`, `list-items-view-web-test.tsx:22`, `saved-lists-test.ts:26`,
  `use-list-items-test.tsx:41`, `mark-sender-test.ts:303`, `late-answers-test.tsx:44`, and
  `src/app/kitchen-sink.tsx:50-82`.
- The kitchen sink sample already has items in reverse route order (`kitchen-sink.tsx:50-75`), which makes
  grouping visible. It has no two unmarked items in one zone. New view states belong there (CLAUDE.md).
- Test-plan risk #5 asks for a unit test that each item appears exactly once, with expected results written by
  hand rather than count-only checks (`test-plan.md:59`). Risk #2 asks for a re-focus test on views that show
  zones (`test-plan.md:56`); `__tests__/store-tab-refocus-test.tsx` shows the pattern.

## Code References

- `src/lib/list-items.ts:9-42` - item type, selected columns and mapping; where `position` is added
- `src/hooks/use-list-items.ts:55-88` - load that ties items to products
- `src/lib/saved-lists.ts:62-91` - shape checks for saved copies
- `src/components/list-items-view.tsx:52-84` - flat list to be grouped
- `src/app/(app)/(lists)/lists/[id].tsx:186-257` - first-open condition and screen layout
- `src/app/kitchen-sink.tsx:39-82` - sample zones and items

## Architecture Insights

- Data modules map rows to app types, hooks own loading, and views take plain props so every state can be shown
  on `/kitchen-sink`. A pure grouping function next to `list-items.ts`, called by the view, fits this and can be
  unit tested alone.
- No component in `src/` sets a heading role today (search for `accessibilityRole="header"` and
  `role="heading"` found none). Zone headings would be the first.
- The approach needs no new dependency, npm script or native change, so by the CLAUDE.md fingerprint rule it is
  expected to ship over the air. Confirm with the fingerprint check before publishing.

## Historical Context (from prior changes)

- `context/archive/2026-11-22-add-product-with-zone/plan-brief.md:29` - one row per product per list was chosen
  partly to keep S-06 grouping simple. Still true: `unique (list_id, product_id)`.
- `context/changes/offline-marking/plan.md:517-519` - showing the saved copy first was expected to help S-06's
  one-second target. Supported by the code for lists opened before; it does not help a first open.
- `context/archive/2026-12-28-testing-route-order-integrity/research.md:158-159` - warns that a grouped view
  loaded without a focus reload would go stale after a Store-tab edit. The current hooks do reload on focus.
- PRD decisions that bound the view: the whole list stays visible and visited zones do not collapse
  (`prd.md:185-189`); marked items stay on the list (`prd.md:201-204`).

## Related Research

- `context/changes/offline-marking/research.md`
- `context/archive/2026-11-22-add-product-with-zone/research.md`
- `context/archive/2026-12-28-testing-route-order-integrity/research.md`

## Open Questions

1. **Is a first open under one second?** Not measured. It needs timing on the Pixel 5 against the hosted
   project; the code only shows what is waited for. Impact: the plan needs a manual timing check, and cannot
   claim the target is met from tests.
2. **Does the row keep its zone name under a heading?** On screen it becomes a repeat. Suggested: drop it from
   the visible row, and decide separately whether the screen-reader label keeps it. Owner: user, in `/10x-plan`.
3. **Should zones without items on the list get a heading?** FR-015 speaks of the list's items grouped into
   zones. Suggested: no empty headings. Owner: user, in `/10x-plan`.
4. **Do marked items keep their place inside the zone?** Today they stay in place
   (`__tests__/list-screen-test.tsx:800-806`). Suggested: keep that.
