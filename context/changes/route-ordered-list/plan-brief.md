# Route-ordered List — Plan Brief

> Full plan: `context/changes/route-ordered-list/plan.md`
> Research: `context/changes/route-ordered-list/research.md`

## What & Why

Show a list's items under zone headings, in the order the shopper walks the store. This is the product's main
promise (US-01): one pass through the store, with no item turning up from a zone already passed. The list should
also open in under one second in the typical case.

## Starting Point

Items appear in the order they were added, with the zone name on each row. The route order is already in the
database but is not loaded with the items. Lists opened before are saved on the phone and shown at once; a first
open also waits for the remembered products, which the list itself does not need.

## Desired End State

Opening a list shows headings in the order set on the Store tab, each with its items below it. It works the same
offline, including for lists saved by the current app version. Marked items stay where they are.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Where the order comes from | The zone's position, loaded with each item | It is saved with the list, so it works offline and cannot disagree with the items. | Research |
| Zone name on rows | Removed on screen, kept in the phone's spoken label | The heading shows it, and TalkBack users still hear it on each row. | Plan |
| Order inside a zone | Order added | Rows stay put when something is added. | Plan |
| Marked items | Keep their place | Same as today. | Plan |
| Zones without items | No heading | They only make the list longer. | Plan |
| Old saved copies, opened offline | Grouped, with zones in order of first item, no message | Every item stays visible until the next online load brings the route order. | Plan |
| First open | Stop waiting for products, then measure | Removes a known wait and shows whether more is needed. | Plan |

## Scope

**In scope:**
- Zone position on items and in saved copies
- Grouping function, zone headings, kitchen sink states
- Items shown before products have loaded
- Over-the-air update and timing on the Pixel 5

**Out of scope:**
- Loading lists ahead, collapsing zones, empty zone headings
- Changing a product's zone (S-07)
- Database changes, new dependencies, a new APK
- Reloading when the app returns from the background

## Architecture / Approach

`fetchListItems` returns each item with its zone's position → `useListItems` shows and saves the items →
`groupByZone`, a pure function, builds the ordered groups → `ListItemsView` draws a heading and rows per group.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Route order on items | Position on items, old copies readable, tested grouping | A strict shape check would make saved lists unreadable offline |
| 2. Grouped list view | Headings in route order on screen | An item missing or shown twice |
| 3. Faster first open and rollout | Items no longer wait for products; update and timing | Losing a mark that is delivered during a load |

**Prerequisites:** S-04 and S-05 are merged; the Pixel 5 has the S-05 update and at least one saved list.
**Estimated effort:** 3 phases, one commit each, plus one round of checks on the Pixel 5.

## Open Risks & Assumptions

- The first-open time has never been measured. If the median is one second or more, a follow-up change is needed.
- An old copy opened offline may show zones out of route order, and nothing on screen says so.
- The change is assumed to fit the installed build; the fingerprint is checked before publishing.

## Success Criteria (Summary)

- Every item appears exactly once, under its zone, in the store's route order.
- Lists saved before the update still open offline with all their items.
- The median first open on the Pixel 5 is under one second.
