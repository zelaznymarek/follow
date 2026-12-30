# Remembered Products: Search and Zone Change (S-07) — Plan Brief

> Full plan: `context/changes/product-memory-search/plan.md`
> Research: `context/changes/product-memory-search/research.md`

## What & Why

Let the user find a remembered product by typing part of its name, and change a product's zone later. Search makes
the second and third lists quick to build. Changing the zone fixes a wrong first choice, which today is permanent.

## Starting Point

The add form already has every remembered product but recognises only a full name. The database does not allow a
product's zone to be changed at all. List items read their zone through the product, so one change applies to every
list.

## Desired End State

Typing "mi" suggests Milk with its zone; a tap fills in the name, and Add puts it on the list. Each row has a "Zone"
button that moves the product to another zone or a new one. It appears under the new heading at once, with its
quantity and mark kept, and no item disappears.

## Key Decisions Made

| Decision | Choice | Why | Source |
| --- | --- | --- | --- |
| Where the zone is changed | On the product's row in a list | The mistake is noticed there, and rows already edit the quantity in place | Plan |
| Tapping a suggestion | Fills in the name; Add is still pressed | Leaves room for a quantity and keeps the add flow unchanged | Plan |
| Zone step for a new name | Stays visible below the suggestions | A new product with a similar name can always be added | Plan |
| What matches | Text anywhere in the name, ignoring case and Polish accents; names starting with it first; at most 5 | "zur" finds Żurek, "milk" finds Oat milk | Plan |
| Products already on the list | Shown as "On this list", cannot be picked | The user sees they were not forgotten | Plan |
| New zone while changing | Allowed, in one database function | A failure never leaves a stray zone | Plan |
| Exact match | Unchanged: ignores case, not accents | It mirrors the database's own matching | Research |
| After a saved change | Shown locally at once; the refresh runs behind it | A failed refresh must not make a saved change look lost | Research |

## Scope

**In scope:**
- Suggestions in the add form
- `set_product_zone` with its policy, grant and access tests
- A zone picker shared by the add form and the item row
- Hosted migration and OTA update

**Out of scope:**
- Renaming, deleting or merging products, or a screen that lists them
- Changing the zone of a product that is on no list
- Suggestions or zone changes while offline
- Updating other lists' saved copies before they are opened online
- The open follow-up about a failed products load

## Architecture / Approach

Search is a pure function over products already in memory, shown by a small component in the form. The zone change is
one database function that finds or creates the zone and moves the product, limited to the owner. The list hook then
applies the returned zone to its items and products and refreshes in the background.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Search remembered products | Suggestions in the add form; can be released alone | The form gets tall on a phone |
| 2. Database: change a product's zone | Function, access tests, hosted push, types | A gap in the policy would open products to other accounts |
| 3. Change zone on the item row | "Zone" button, shared picker, instant move | The row is rebuilt under its new heading, so its editor must close first |
| 4. Device check and rollout | Pixel 5 checks, OTA update, record | The keyboard may cover the suggestions |

**Prerequisites:** S-04 and S-06 are done. Phase 2 needs the local Supabase stack, and the user for the backup and the
hosted push. Phase 4 needs the Pixel 5 and approval to publish.
**Estimated effort:** Medium: four phases, each ending with a manual check. The push and the device checks set the
pace. The PRD's hard deadline is 2026-12-31; Phase 1 can ship alone if time runs out.

## Open Risks & Assumptions

- It is not known whether suggestions stay visible above the keyboard on the Pixel 5; Phase 4 checks and fixes it.
- Three buttons must fit in a row at 390 px, so the button is titled "Zone" and has a longer name for screen readers.
- The OTA update assumes the runtime fingerprint is unchanged; otherwise a new build is needed.

## Success Criteria (Summary)

- A remembered product is added by typing a few letters and tapping it, without choosing a zone.
- A product moved to another zone is under the right heading on every list opened online afterwards.
- Every item stays on its list exactly once, with its quantity and mark.
