---
date: 2026-12-28T20:47:21+0100
researcher: Claude Code
git_commit: f073be225e56cd309cc0c1e49d3a2afd2b1de674
branch: offline-marking
repository: follow
topic: "Mark list items bought or unavailable, even offline (S-05)"
tags: [research, codebase, list-items, offline, session, expo-sqlite, gesture-handler]
status: complete
last_updated: 2026-12-28
last_updated_by: Claude Code
---

# Research: Mark list items bought or unavailable, even offline (S-05)

**Date**: 2026-12-28T20:47:21+0100
**Researcher**: Claude Code
**Git Commit**: f073be225e56cd309cc0c1e49d3a2afd2b1de674
**Branch**: offline-marking (created from the S-04 branch, which is not in local `main`)
**Repository**: follow

## Research Question

What does the codebase need so the user can swipe an item right (bought, green) or left (unavailable,
red), undo either mark, and keep reading and marking an open list with no connection, with marks
reaching the account later, also after the app was closed? How do marks survive restarts, OTA updates
and an expired session?

## Summary

- **No native dependency is needed.** `expo-sqlite` (storage) and `react-native-gesture-handler`
  (swipes) are already in `package.json`, so the change can ship over the air if neither
  `package.json` nor `app.json` changes.
- **Three things are missing:** a mark column with its update grant, a device copy of lists and items,
  and a queue of marks waiting to be sent.
- **The largest risk is sending with an expired session.** When a token refresh fails, supabase-js
  sends the request with the publishable key instead. The server answers `401`, and `request.ts`
  reports that as `error`, not `offline`. A queue that drops marks on `error` would lose them.
- **The second risk is order.** The 5 s deadline does not cancel a request, so an old mark can land
  after a newer one.
- **Recommended shape:** save each mark on the device first, keep at most one waiting mark per item,
  send them one at a time, and draw the waiting marks over whatever the server returns.

## Detailed Findings

### Requirements

- Swipe right is bought and green, swipe left is unavailable and red, and the item stays on the list
  either way (`context/foundation/prd.md:108-113, 201-204`). Either mark can be undone (`prd.md:209`).
- Marks made offline reach the account later, including when the app is closed in between
  (`prd.md:210-211`). Creating lists, zones or stores offline is out of scope (`prd.md:325-326`).
- **No pending indicator.** The user declined one and accepted that a stalled hand-off is not shown
  (`prd.md:330-333`). The UI must not hint that a mark is waiting.
- No item may be absent from the list view because of its mark state (`prd.md:229-230`), so marked
  items are not hidden or filtered.
- Risk register: version the stored queue and test the previous format (`infrastructure.md:100`); keep
  cached lists readable whatever the session state and refresh the session before sending
  (`infrastructure.md:105`); treat an unreachable backend as offline (`infrastructure.md:97`).

### Database

- `list_items` has no mark column (`supabase/migrations/20261228171713_create_products_and_list_items.sql:51-64`).
- `authenticated` may update only `quantity` (`:95`). The existing update policy covers rows by owner
  (`:83-87`), so a new column needs a grant but no new policy.
- A nullable `mark text check (mark in ('bought', 'unavailable'))` fits: null means unmarked, so undo
  is setting null. Existing rows and the installed app keep working, so the migration can ship first.
- `add_list_item` does not name the column (`:173-175`), so new items start unmarked.
- Tests to extend: column grants (`supabase/tests/access_catalog_test.sql:122-135`), owner update
  (`access_owner_test.sql:166`), stranger update (`access_stranger_test.sql:122`).

### Reading a list offline today

- In `src/`, `localStorage` holds only the auth session; no list data is stored on the device
  (`src/lib/supabase.ts:1, 22`).
- A list that is already open stays on screen when a later load fails, because the hook keeps its items
  (`src/hooks/use-list-items.ts:39-54`).
- A list opened offline does not: `useList` loads its title on mount and shows a full-screen offline
  message (`src/app/(app)/(lists)/lists/[id].tsx:37-66`).
- After an offline restart the user cannot reach the list either: My lists shows the offline message
  in place of its rows (deferred to S-05 by
  `context/archive/2026-11-20-shopping-lists/follow-ups/review-fixes.md`, F7).
- So "closed and reopened" needs a device copy of three things: the lists on My lists, the list's title
  and its items.
- `useStore` failing offline only replaces the add form (`lists/[id].tsx`, `renderAddProduct`), so items
  stay readable without caching the store.
- Loads wait up to 5 s before reporting offline (`src/lib/request.ts:20`). Showing the device copy first
  avoids that wait, and also helps the one-second target (`prd.md:224-225`, S-06).

### Device storage

- `expo-sqlite/localStorage/install` provides a synchronous `localStorage` on native. Each `setItem`
  runs one SQL statement before returning (`node_modules/expo-sqlite/src/Storage.ts`, `setItemSync`;
  `WebStorage.ts`, `setItem`). A mark saved this way is stored before the swipe handler finishes.
- On web it is the browser's `localStorage`, missing during server rendering
  (`src/lib/supabase.web.ts:10-17`), so it may be read only in effects or event handlers.
- OTA updates replace JavaScript, not the SQLite file (inference; the auth session already lives in the
  same store across updates). The risk is new code misreading an old format, hence a version in the
  stored value. After an OTA rollback old code can meet a newer format, so unknown versions should be
  left in place, not deleted.
- jest-expo stubs `ExpoSQLite`, so tests need an in-memory `localStorage`
  (`context/archive/2026-11-20-shopping-lists/research.md:131`).

### Session while offline

- The app stays signed in: start-up trusts the stored session after 3 s or on a retryable error
  (`src/providers/session-provider.tsx:116-145`).
- **Expired token.** `getSession()` returns `session: null` when the refresh fails and the token has
  really expired (`node_modules/@supabase/auth-js/src/GoTrueClient.ts`, `__loadSession`).
  `fetchWithAuth` then sends the publishable key (`node_modules/@supabase/supabase-js/src/lib/fetch.ts`).
  `anon` has no grant on `list_items`; the same setup on `stores` and `zones` answered `401`
  `permission denied` (`context/deployment/deploy-plan.md`, S-03 REST checks). `request.ts:54-59` maps
  that to `error`.
- **Consequence:** the sender must confirm a session exists before sending, and must keep the mark on
  any failure it cannot prove is permanent.
- **Rejected refresh token.** auth-js removes the session and emits `SIGNED_OUT`
  (`GoTrueClient.ts`, `_callRefreshToken`), and the provider shows sign-in
  (`session-provider.tsx:172-175`). Waiting marks must survive this and be sent when the same user
  signs in again.
- **No user id in the app state.** `AuthState` is `{ status, email }` (`session-provider.tsx:26`), and
  `readStoredSession` drops the id (`:70-95`). The device copy and queue must be separated by user, so
  the id has to be added.

### Sending marks

- **An update that matches no row is not an error.** Supabase returns success with zero rows, as the
  stranger test shows (`access_stranger_test.sql:122-124`). With `.select('id')` and a confirmed
  session, an empty result means the item is gone and the mark can be dropped.
- **Late writes.** `execute` races the query against a timer and never aborts it
  (`src/lib/request.ts:48-53`). A timed-out "bought" may arrive after a later "unavailable". Sending one
  mark at a time and aborting on the deadline narrows this; a client timestamp compared in the database
  closes it.
- **A mark changed while it is being sent.** After success, remove the waiting mark only if it still
  holds the value that was sent.
- **Refresh overwriting a mark.** A load that finishes before the mark is delivered returns the old
  value, so waiting marks must be drawn over loaded items. This is the S-04 review's F1 (skipped there)
  in a stronger form.
- **Removing an item or list** must also drop its waiting marks and device copy.

### Noticing that the connection is back

- No network-status library is installed: `package.json` lists neither `expo-network` nor NetInfo.
- `expo-network` offers `addNetworkStateListener` on Android, iOS and web (Expo docs, "latest" page).
  It is a native module, so it would change the runtime fingerprint and need a new APK.
- Without it, sending can be tried after each mark, when the app returns to the foreground (`AppState` is
  already used, `src/lib/supabase.ts:31`), when a screen gains focus, after any successful load, and on a
  timer while marks are waiting. Web also has the browser's `online` event.
- None of these run while the app is closed. Marks then leave the device at the next launch with a
  connection, which matches FR-026 as worded.

### Swiping

- `react-native-gesture-handler` 3.3.0 ships `ReanimatedSwipeable`. The package has been in
  `package.json` since the starter commit `81d5c75`, before the installed APK was built.
- `onSwipeableWillOpen` reports the direction of the finger: right swipe gives `RIGHT`
  (`ReanimatedSwipeable.tsx:222-226`). A row can mark the item there and close itself.
- **The app has no `GestureHandlerRootView`.** None exists in `src/`; inside expo-router only the
  JavaScript stack adds one, and this app uses the native `Stack`. On native in development the detector
  throws without it (`useEnsureGestureHandlerRootView.ts`). It belongs in `src/app/_layout.tsx`.
- Swiping has no equivalent for screen readers, and none was found in the component's source. The row
  needs another way to mark: accessibility actions on native, plus visible controls or a menu on web.
- Rows already hold a quantity button, a Remove button and an inline editor
  (`src/components/list-items-view.tsx`). Swiping should be off while a row is being edited.
- Theme has `error` (red) but no green for "bought", and no tinted row backgrounds
  (`src/constants/theme.ts:16-37`). New tokens are required, because `design-tokens-test` rejects
  literals. Marks should also carry text or an icon, since colour alone is not accessible.

## Code References

- `src/app/(app)/(lists)/lists/[id].tsx:37-66` - loads the title; blocks opening a list offline
- `src/hooks/use-list-items.ts:39-54` - loads items; where waiting marks must be drawn over results
- `src/hooks/use-shopping-lists.ts:29-34` - My lists; hides loaded rows when a load fails
- `src/lib/list-items.ts:22-33` - item columns and mapping; needs the mark
- `src/lib/request.ts:41-68` - deadline without abort; `401` becomes `error`
- `src/providers/session-provider.tsx:26, 70-95, 116-145` - session state, stored session, offline rule
- `src/lib/supabase.ts:31-37` - foreground listener
- `src/app/_layout.tsx:14-24` - place for `GestureHandlerRootView`
- `src/components/list-items-view.tsx` - rows to make swipeable

## Architecture Insights

- **Save first, send later, for every mark**, online or not. One path means the offline case is used on
  every shop instead of only when something is wrong.
- **Store the wanted state, not the history.** "Item X should be bought" can be repeated safely, and one
  entry per item keeps the queue as small as the list.
- **Failure rule:** delivered or item gone → drop the waiting mark. Offline, timeout, no session, `401`,
  `5xx` or anything unknown → keep it.
- **Keep the storage and queue logic in plain modules** outside React, so the risk-register tests
  (previous format, expired token, restart) run in Jest without a device.
- Suggested order: migration and grants; storage, queue and sender; device copy on both screens; swipe
  rows and undo.

## Historical Context (from prior changes)

- `context/archive/2026-11-20-shopping-lists/plan.md:80` - put the device copy and mark queue in S-05.
  Still true: neither exists.
- `context/archive/2026-11-20-shopping-lists/research.md:86-88` - suggested client-made ids and
  `updated_at`. Ids are not needed, since marking updates existing rows. A timestamp is still useful for
  late writes.
- `context/archive/2026-11-22-add-product-with-zone/plan.md` - `list_items` ids "clients may supply later
  for S-05". Not needed for marking.
- `context/archive/2026-11-22-add-product-with-zone/reviews/impl-review.md` - F1 (saved change looks
  unsaved after a failed refresh) and F4 (list deleted elsewhere) touch the same code.
- `context/foundation/test-plan.md:239` - FR-026 tests are deferred until S-05 planning. Refresh the plan
  then.

## Related Research

- `context/archive/2026-11-20-shopping-lists/research.md`
- `context/archive/2026-11-22-add-product-with-zone/research.md`

## Open Questions

For the user, to settle in `/10x-plan`:

1. **Which lists are readable offline?** Recommended: every list opened on this device while online. My
   lists itself is kept too, and a list never opened here says it needs a connection. Downloading every
   list's items would also work but loads data for lists that may never be used.
2. **How is a mark undone?** Recommended: the same swipe again clears the mark, the opposite swipe
   switches it, plus a non-swipe control for accessibility.
3. **What happens to waiting marks on Sign out?** Recommended: try to send them, keep any that remain
   under that user's id, and send them when the same user signs in again. The cost is that list data stays
   on the device after sign-out.
4. **Two devices marking the same item?** Recommended: the most recent mark wins, using a client
   timestamp. Phone clocks can differ, which is acceptable for one account.
5. **Is a new APK acceptable?** Not needed. It would allow instant reconnect detection through
   `expo-network`; the fallback is a short delay while the app is open.

To check on a device during implementation:

- Whether right swipes near the screen edge conflict with Android's back gesture on the Pixel 5.
- Whether swiping works inside the list's `ScrollView` without blocking vertical scrolling.
