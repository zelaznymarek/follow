# Mark List Items Bought or Unavailable, Even Offline (S-05) — Plan Brief

> Full plan: `context/changes/offline-marking/plan.md`
> Research: `context/changes/offline-marking/research.md`

## What & Why

In the store the user swipes an item right to mark it bought or left to mark it unavailable, and can undo
either. Stores often have no signal, so lists must open and marks must be kept without a connection, then
reach the account later. The PRD's rule is that nothing is ever lost.

## Starting Point

Items can be added, edited and removed online (S-04). There are no marks, no list data is stored on the
phone, and after an offline restart no list can be opened. The storage and swipe libraries are already in
the installed app.

## Desired End State

Swiping colours the row green or red and the item stays in place. Any list opened on this phone opens
again without a signal, with one quiet line saying so. Marks made offline survive closing the app and
arrive on their own once the server can be reached.

## Key Decisions Made

| Decision | Choice | Why | Source |
| --- | --- | --- | --- |
| Lists readable offline | Those opened on this phone while online | Matches the PRD's "open list" and reuses data already loaded | Plan |
| Undo | The opposite swipe clears; a second one sets the other mark | Feels like moving the item back, and repeating a swipe is harmless | Plan |
| Marking without swiping | Buttons on web, screen-reader actions on phones | Phone rows stay uncluttered and everyone can mark | Plan |
| Clearing on web | Pressing the active button | Web has no opposite swipe | Plan |
| Unsent marks at sign-out | Try to send, keep the rest for the same account | No mark is lost; the cost is list data left on the phone | Plan |
| Two devices | The later swipe wins | Also stops a delayed request from overwriting a newer mark | Plan |
| Saved copy notice | One short line, no saved time | Explains possible gaps without clutter | Plan |
| Unsent marks notice | None | The user declined it in the PRD | Research |
| Noticing a connection | Retry after each mark, on return to the app, and every 30 s | No new dependency, so no new APK | Plan |
| Dropping an unsent mark | Only when delivered, or the item is confirmed gone | An expired session looks like an ordinary error | Research |

## Scope

**In scope:**

- Marks in the database, with "latest swipe wins"
- Unsent marks and saved lists on the phone, separate per account
- My lists and opened lists readable offline
- Swipes, web buttons, screen-reader actions, green and red rows

**Out of scope:**

- Offline adding, quantity changes, removing, or creating lists, zones and stores
- Any waiting indicator, or sending while the app is closed
- Lists never opened on this phone
- Zone grouping (S-06), new dependencies, a new APK

## Architecture / Approach

```
swipe -> saved on the phone -> shown at once
                 |
                 v
     sender (one at a time) -> set_item_mark -> list_items
                                (ignores older marks)
server load -> saved copy -> screen, with unsent marks drawn on top
```

Storage, marks and sending are plain modules without React, so restarts, old formats and expired sessions
are tested without a device.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Database | Mark columns, `set_item_mark`, tests, hosted push | Hosted migration; the installed app must keep working |
| 2. Unsent marks and sending | Per-account storage, sender, sign-out behaviour | Dropping a mark that never arrived |
| 3. Reading offline | Saved copies on My lists and lists | Old data shown as current, or to the wrong account |
| 4. Marking | Swipes, buttons, colours, device checks | Swipes clashing with scrolling or Android's back gesture |

**Prerequisites:** S-04 merged to `main` before the S-05 PR; the local Supabase stack for database tests;
the user runs the hosted push and the OTA update.
**Estimated effort:** Large: 4 phases, each ending with manual checks. Phase 2 needs the most careful review.

## Open Risks & Assumptions

- "Later swipe" relies on roughly correct phone clocks.
- A mark that keeps failing is not shown to the user (accepted in the PRD); it is only logged.
- List data stays on the phone after sign-out, under that account.
- Swipe behaviour near the screen edge is only known after a check on the Pixel 5.

## Success Criteria (Summary)

- In airplane mode the user can open a list, mark items, close and reopen the app, and see the same marks.
- After reconnecting, the marks appear on another device without any action.
- No case tested, including an expired session and sign-out, loses a mark.
