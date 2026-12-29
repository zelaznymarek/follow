# Mark List Items Bought or Unavailable, Even Offline (S-05) Implementation Plan

## Overview

Roadmap slice S-05 (US-03, FR-018, FR-019, FR-023, FR-026): in the store the user swipes a list item
right to mark it bought (green) or left to mark it unavailable (red), and can undo either. Lists opened
on this phone stay readable and markable without a connection, also after the app is closed and
reopened, and the marks reach the account later.

## Current State Analysis

- `list_items` has no mark column, and `authenticated` may update only `quantity`
  (`supabase/migrations/20261228171713_create_products_and_list_items.sql:51-64, 95`).
- No list data is stored on the device. The one local store is `localStorage` with the auth session,
  backed by `expo-sqlite` on native (`src/lib/supabase.ts:1, 22`).
- A list opened offline shows a full-screen offline message, because the title is loaded on mount
  (`src/app/(app)/(lists)/lists/[id].tsx:37-66`). My lists replaces its rows with an offline message
  (`src/hooks/use-shopping-lists.ts:29-34`), so after an offline restart no list can be reached.
- The session provider keeps the user signed in offline but exposes only `{ status, email }`
  (`src/providers/session-provider.tsx:26`).
- `react-native-gesture-handler` 3.3.0 is installed, but `src/` has no `GestureHandlerRootView`.

## Desired End State

- Swiping moves an item one step between unavailable, unmarked and bought: right goes towards bought,
  left towards unavailable. The opposite swipe therefore clears a mark, and repeating a swipe on an
  item already at that end changes nothing.
- A bought row is green and says "Bought"; an unavailable row is red and says "Unavailable". Both stay in
  place on the list.
- On web each row has Bought and Unavailable buttons instead of swipes; pressing the active one clears
  the mark. Phones offer the same choices as screen-reader actions.
- Every list opened on this phone while online opens offline, with "You're offline. Showing the list
  saved on this phone." A list never opened here says it needs a connection.
- Marks made offline survive closing the app, an OTA update, an expired session and signing out, and are
  sent when the same account can reach the server again. Nothing on screen says that marks are waiting.
- When two devices mark the same item, the later swipe stays.

Verify with the automated checks per phase, the kitchen sink, and the airplane-mode checks on the Pixel 5.

### Key Discoveries:

- With an expired token that cannot be refreshed, supabase-js sends the publishable key; the server
  answers `401`, which `request.ts` reports as `error`, not `offline` (`src/lib/request.ts:54-59`;
  `research.md`, "Session while offline").
- `execute` races a query against a 5 s timer without aborting it (`src/lib/request.ts:48-53`), so a
  timed-out write can still land later.
- `onSwipeableWillOpen` reports the direction of the finger: a right swipe gives `RIGHT`
  (`ReanimatedSwipeable.tsx:222-226`).
- Function pattern to copy: `security invoker`, `set search_path = ''`, `revoke … from public`, explicit
  grant (`add_list_item`, `20261228171713_…sql:103-182`).
- Hook contract to keep: a stale-response guard, and loaded data kept after a failed load
  (`src/hooks/use-list-items.ts`).

## What We're NOT Doing

- Any sign that marks are waiting or stuck (PRD non-goal, `prd.md:330-333`).
- Offline adding, quantity changes, removing, or creating lists, zones or stores. They keep their
  "needs a connection" messages.
- Downloading the items of lists that were never opened on this phone.
- Sending marks while the app is closed; they go out at the next launch with a connection.
- `expo-network` or any other dependency, `package.json` or `app.json` change (it would need a new APK).
- A confirmation or undo notice after a swipe, haptics, or hiding and sorting marked items.
- Grouping by zone (S-06), and carrying unavailable items onto the next list.
- Showing when the saved copy was made.

## Implementation Approach

Every mark takes the same path, online or not: it is written to the device synchronously, shown at once,
and then sent. The device keeps at most one waiting mark per item, holding the wanted state and the time
of the swipe. The screen draws waiting marks over whatever was loaded, so a refresh cannot undo a swipe.
A single sender delivers them one at a time through a database function that ignores a mark older than
the stored one. Storage, marks and sending are plain modules without React, so restarts, old formats and
expired sessions are tested in Jest.

## Critical Implementation Details

**When a waiting mark may be dropped.** Only when the server confirmed it, or when the function returned
`false` (item gone) and a session for the same user is still present after the response. Without that
second check, a sign-out during the request could make the account's own item look gone. Every other
result (`offline`, `error`, no session, another user's session) keeps the mark.

**A mark changed while it is being sent.** After a successful send, drop the waiting mark only if its
`markedAt` still equals the one that was sent; otherwise the newer one is sent next. Copy the delivered
mark into the saved list and the loaded items before dropping it, or the row flashes back to its old
state until the next load.

**Stored format.** The version is part of the storage key (`follow:v1:<userId>:…`). A later format reads
and converts the old key; an OTA rollback leaves the newer key untouched. Never delete a key with an
unknown version.

**Clock.** `markedAt` is `max(now, previous markedAt + 1 ms)` per item, so two quick swipes, or a phone
clock moved back, keep their order. The database limits it to its own `now()`, so a fast phone clock
cannot block later marks.

## Phase 1: Database

### Overview

List items store a mark and its time, and one function applies a mark only when it is the latest. The
migration is backward compatible and is pushed to the hosted project with approval.

### Changes Required:

#### 1. Migration

**File**: `supabase/migrations/<timestamp>_add_list_item_marks.sql` (created with
`npx supabase migration new add_list_item_marks`)

**Intent**: Store whether an item is bought or unavailable, and make "latest swipe wins" a database rule
so a delayed request cannot overwrite a newer mark.

**Contract**:

- `list_items`: add `mark text null` with a check for `'bought'` or `'unavailable'`, and
  `marked_at timestamptz null`. Null `mark` means unmarked; an undo stores null with its time.
- `grant update (mark, marked_at) on public.list_items to authenticated`. The existing update policy
  covers rows by owner; no policy changes.
- `set_item_mark(p_item_id uuid, p_mark text, p_marked_at timestamptz) returns boolean`,
  `security invoker`, `set search_path = ''`. It updates the caller's item when `marked_at` is null or not
  later than `least(p_marked_at, now())`, and stores that limited time. It returns `true` when the item
  exists for the caller, also when an older mark was ignored, and `false` when it does not. A null
  `p_marked_at` raises `invalid_parameter_value`.
- `revoke execute … from public`; `grant execute … to authenticated`.

#### 2. Database tests

**File**: `supabase/tests/set_item_mark_test.sql` (new), `supabase/tests/access_catalog_test.sql`,
`access_owner_test.sql`, `access_stranger_test.sql`

**Intent**: Pin the rule, the grants and the ownership.

**Contract**: function tests: mark, switch, clear; an older time is ignored and returns `true`; the same
call twice gives the same result; a future time is stored as `now()`; a missing item returns `false`; an
unknown mark is refused. Catalog: column privileges for `mark` and `marked_at`, `anon` cannot execute,
`authenticated` can. A stranger's call returns `false` and changes nothing. Update each file's plan count.

#### 3. Hosted push and types

**File**: hosted Supabase project; `src/lib/database.types.ts`; `context/deployment/deploy-plan.md`

**Intent**: Apply the migration by the recorded process, then regenerate the types.

**Contract**: the user runs `npx supabase db dump --remote -f ~/follow-backups/<date>-pre-s05-schema.sql`,
then `npx supabase db push --remote --dry-run`; after approval `npx supabase db push --remote --yes` and
`npx supabase migration list --remote`. Then `DO_NOT_TRACK=1 sh scripts/gen-types.sh`. Record the
migration in the deploy plan.

### Success Criteria:

#### Automated Verification:

- Database tests pass on the local stack: `npx supabase test db`
- `npx supabase db push --remote --dry-run` lists only the new `add_list_item_marks` migration (run by the user, output pasted)
- `src/lib/database.types.ts` contains `mark`, `marked_at` and `set_item_mark` after `sh scripts/gen-types.sh`
- Type check passes: `npx tsc --noEmit`

#### Manual Verification:

- `npx supabase migration list --remote` shows the migration applied on the hosted project
- The app already installed on the Pixel 5 still loads a list, adds a product and changes a quantity

**Implementation Note**: After completing this phase and all automated verification passes, pause here
for manual confirmation from the human that the manual testing was successful before proceeding to the
next phase.

---

## Phase 2: Unsent marks and sending

### Overview

Marks are stored per account on the device and delivered by one sender. Nothing changes on screen.

### Changes Required:

#### 1. User id in the session

**File**: `src/providers/session-provider.tsx`

**Intent**: Device data must be separated by account, also when only the stored session is available.

**Contract**: `SessionContextValue` and `AuthState` gain `userId: string | null`, set wherever `email` is
set, including `readStoredSession()`. A stored session without a usable id still signs the user in, with
`userId: null`; nothing is then saved or read on the device.

#### 2. Device storage

**File**: `src/lib/device-storage.ts` (new)

**Intent**: One small place that reads and writes versioned JSON per account.

**Contract**: read, write and remove by `(userId, name)` over `globalThis.localStorage`, with keys
`follow:v1:<userId>:<name>`. Missing, malformed or wrongly shaped data reads as `null` with a logged
warning, and storage being unavailable (server render) reads as `null`. A failed write is logged and
reported to the caller. Callers supply a guard that validates the shape. Call only from effects or event
handlers on web.

#### 3. Waiting marks

**File**: `src/lib/waiting-marks.ts` (new)

**Intent**: Remember the latest mark per item until it is delivered.

**Contract**:

- `type Mark = 'bought' | 'unavailable' | null`; `type WaitingMark = { itemId; listId; mark: Mark; markedAt: string }`.
- Set a mark (replacing the item's previous one, with the `markedAt` rule above), read all for a user,
  drop one only if its `markedAt` matches, drop by item, drop by list, and `subscribe(listener)`.
- Every change reads the stored value first and writes it back in the same synchronous step, so two web
  tabs do not overwrite each other's marks. If the write fails, the mark stays in memory and is still sent.

#### 4. Request deadline cancels the request

**File**: `src/lib/request.ts`

**Intent**: A mark that timed out should not arrive later.

**Contract**: `Query<T>` receives an `AbortSignal` that `execute` aborts at the deadline. Existing queries
ignore the argument and behave as today.

#### 5. Sender

**File**: `src/lib/list-items.ts`, `src/lib/mark-sender.ts` (new)

**Intent**: Deliver waiting marks safely and repeatedly.

**Contract**:

- `sendItemMark(waiting): Promise<RequestResult<boolean>>` calls `rpc('set_item_mark', …)` with the abort
  signal.
- `sendWaitingMarks(userId): Promise<void>` confirms through `getSession()`, limited to `LOAD_TIMEOUT_MS`,
  that a session for `userId` exists, then sends oldest first, one at a time. `offline` ends the run;
  `error` moves on to the next mark, so one bad mark cannot block the rest. Calls made during a run share
  it, and marks added during a run are included.
- Marks are dropped only by the rule in Critical Implementation Details. Delivered marks are announced to
  subscribers, so the saved list and the screen can take them over.
- `startMarkSender(userId): () => void` sends at start, after each new mark, when the app becomes active,
  on the browser's `online` event, and every 30 s while marks are waiting and the app is in the
  foreground. The returned function stops all of it.

#### 6. Starting and signing out

**File**: `src/app/(app)/_layout.tsx`, `src/providers/session-provider.tsx`

**Intent**: Send while signed in, and give waiting marks a last chance before signing out.

**Contract**: the signed-in layout starts the sender for `userId` and stops it on unmount or when the user
changes. `signOut` first awaits `sendWaitingMarks`, limited to 2 s, only when marks are waiting; it then
continues as today. Sign-out and `SIGNED_OUT` never delete waiting marks or saved lists.

#### 7. Tests and test plan

**File**: `__tests__/device-storage-test.ts`, `__tests__/waiting-marks-test.ts`,
`__tests__/mark-sender-test.ts` (all new), `__tests__/request-test.ts`, `__tests__/list-items-test.ts`,
`__tests__/session-provider-test.tsx`, `context/foundation/test-plan.md`

**Intent**: Prove that marks are not lost in the cases from the risk register.

**Contract**: uses an in-memory `localStorage`, as `session-provider-test.tsx` does. Cases: marks survive
a module reload (restart); a literal `v1` fixture still loads; an unknown newer key is left untouched;
two accounts stay separate; no session, `401`, `offline` and another user's session keep the mark; the
item gone drops it; the item reported gone after the session ended keeps it; a mark changed during
sending is sent again; one failing mark does not block others; the 30 s retry; sign-out with and without
waiting marks. In the test plan, replace the "deferred" FR-026 line and fill §6.5 with this pattern.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx tsc --noEmit`
- Tests pass: `npm test`

#### Manual Verification:

- On the web dev server, sign-in, reload and sign-out work as before, with no new console errors

**Implementation Note**: After completing this phase and all automated verification passes, pause here
for manual confirmation from the human that the manual testing was successful before proceeding to the
next phase.

---

## Phase 3: Reading offline

### Overview

My lists and every list opened on this phone show their saved copy at once and refresh from the server.

### Changes Required:

#### 1. Saved lists

**File**: `src/lib/saved-lists.ts` (new)

**Intent**: Keep a copy of what the screens loaded, per account.

**Contract**: save and read My lists (`ShoppingList[]`) and one opened list
(`{ list: ShoppingList; items: ListItem[] }`) through `device-storage`. Removing a saved list also drops
its waiting marks. Saving My lists removes saved lists that are no longer in it. Delivered marks are
written into the saved items.

#### 2. Mark on list items

**File**: `src/lib/list-items.ts`

**Intent**: Load the mark with each item.

**Contract**: `ListItem` gains `mark: Mark`; `LIST_ITEM_COLUMNS` and the mapper include it. An unknown
value maps to `null`.

#### 3. Load hooks

**File**: `src/hooks/use-shopping-lists.ts`, `src/hooks/use-list-items.ts`, `src/hooks/use-list.ts` (new,
moved from `lists/[id].tsx`)

**Intent**: Show the saved copy first, then the server's answer.

**Contract**:

- Each hook reads the saved copy in its load effect, shows it without a spinner, and replaces it on
  success. After a failed load the state is `offline` or `error` and the data stays.
- A list's copy is saved once both its title and items have loaded. Items are kept even when only the
  products request fails; `products` stays `null` until it has loaded once.
- `useListItems` returns items with waiting marks drawn over them and updates when marks change.
- A successful load that finds no list removes the saved copy and shows "This list no longer exists."

#### 4. Screens

**File**: `src/app/(app)/(lists)/lists/[id].tsx`, `src/components/my-lists-view.tsx`,
`src/app/(app)/(lists)/index.tsx`

**Intent**: Say briefly that the data is a saved copy, and stay useful without one.

**Contract**:

- List with a saved copy, offline: "You're offline. Showing the list saved on this phone."; on error:
  "Couldn't refresh this list. Showing the copy saved on this phone." Both are a polite one-line alert
  with Retry above the items.
- List never opened here, offline: "This list hasn't been opened on this phone yet. Connect to load it."
  with Retry.
- My lists with saved rows: the same two lines worded for "your lists", above the rows. Without saved
  rows the current full messages stay.
- The add form needs products and the store. While either has never loaded and the offline line is shown,
  the form is left out without a second message.
- Deleting a list or removing an item also removes its saved copy or waiting mark.

#### 5. Kitchen sink and tests

**File**: `src/app/kitchen-sink.tsx`, `__tests__/saved-lists-test.ts` (new), `__tests__/list-screen-test.tsx`,
`__tests__/lists-screen-test.tsx`, `__tests__/my-lists-view-test.tsx`, `__tests__/list-items-test.ts`

**Intent**: Show and pin the offline states.

**Contract**: kitchen sink gains My lists offline and error with saved rows. Tests: a saved list opens
offline after a fresh start; the copy shows before a slow answer and is then replaced; a list never opened
here; items kept when only products fail; a waiting mark stays visible after a refresh returns the old
value; a list deleted elsewhere removes its copy; another account sees nothing saved.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx tsc --noEmit`
- Tests pass, including the design-token scan: `npm test`

#### Manual Verification:

- On the emulator: open a list online, turn on airplane mode, close and reopen the app; My lists and that list open with the offline line, and Retry loads after reconnecting
- A list never opened on the device shows its own message offline
- Signing in with a second account on the same device shows none of the first account's lists
- Kitchen-sink screenshots (desktop, mobile 390 px, dark) of the new states saved in `context/changes/offline-marking/screenshots/`

**Implementation Note**: After completing this phase and all automated verification passes, pause here
for manual confirmation from the human that the manual testing was successful before proceeding to the
next phase.

---

## Phase 4: Marking

### Overview

The user marks and unmarks items by swiping, with buttons on web and actions for screen readers.

### Changes Required:

#### 1. Mark steps

**File**: `src/lib/mark-steps.ts` (new)

**Intent**: One tested rule for what a swipe does.

**Contract**: `markAfterSwipe(current: Mark, direction: 'left' | 'right'): Mark` moves one step along
unavailable, unmarked, bought and stops at the ends.

#### 2. Tokens

**File**: `src/constants/theme.ts`, `context/changes/offline-marking/tokens.md` (new)

**Intent**: Colours for bought and unavailable rows in both themes.

**Contract**: new `Colors` entries for the bought text and row background (Radix Green steps 11 and 3) and
the unavailable row background (Radix Red step 3); unavailable text uses `error`. Name, secondary and mark
text reach a contrast of 4.5:1 on both row backgrounds in both themes; record the values and ratios in
`tokens.md`, and point the outdated comment in `theme.ts` to the archived `my-lists-ui` file.

#### 3. Gesture root

**File**: `src/app/_layout.tsx`, `jest-setup.ts`

**Intent**: Gestures need a root view, and the library's Jest mocks.

**Contract**: `GestureHandlerRootView` wraps the app's root. `jest-setup.ts` also loads
`react-native-gesture-handler/jestSetup`, keeping `setUpTests()`; the Jest config in `package.json` stays
as it is.

#### 4. Swipeable row

**File**: `src/components/swipe-to-mark.tsx` and `swipe-to-mark.web.tsx` (new)

**Intent**: Swipe on phones without disturbing vertical scrolling or the row's buttons.

**Contract**: `SwipeToMark({ mark, enabled, onMark, children })`. Native wraps `ReanimatedSwipeable`: when
it starts to open it calls `onMark(markAfterSwipe(…))` once and closes itself. The revealed side names the
result ("Bought", "Unavailable" or "Clear"); a side that would change nothing does not open. Web renders
the children only.

#### 5. Row marks

**File**: `src/components/list-items-view.tsx`

**Intent**: Show the mark and offer it without swiping.

**Contract**: new prop `onMark(item, mark: Mark): void`. A marked row has its background colour and the
word "Bought" or "Unavailable". On native the name area is one accessible element that includes the mark
in its label and offers the actions "Mark bought", "Mark unavailable" and "Clear mark", leaving out the
current state. On web, Bought and Unavailable are buttons with `aria-pressed`; pressing the active one
sends `null`. Marking is off while the row's quantity is being edited or the item is being removed.

#### 6. List screen

**File**: `src/app/(app)/(lists)/lists/[id].tsx`

**Intent**: Connect marking to the waiting marks.

**Contract**: `onMark` stores a waiting mark for `userId`; the sender does the rest. No spinner, message or
refresh. With `userId: null` the mark is kept in memory only.

#### 7. Kitchen sink and tests

**File**: `src/app/kitchen-sink.tsx`, `__tests__/mark-steps-test.ts` (new),
`__tests__/swipe-to-mark-test.tsx` (new), `__tests__/list-screen-test.tsx`

**Intent**: Show and pin the marks.

**Contract**: kitchen sink gains bought, unavailable and long-name marked rows. Tests: every step of
`markAfterSwipe`; a swipe calls `onMark` once; marking by screen-reader action shows the mark at once,
offline as well; marked items stay in place; a mark made offline is shown after a fresh start and is sent
once when the server answers; no text mentions waiting.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Type check passes: `npx tsc --noEmit`
- Tests pass, including the design-token scan: `npm test`
- `package.json` and `app.json` are unchanged from the start of the change, so the update reaches the installed app

#### Manual Verification:

- On the emulator: right marks bought, left clears it, left again marks unavailable; vertical scrolling, the quantity button and Remove still work
- On the web dev server: the buttons mark and clear with mouse and keyboard
- With TalkBack on the Pixel 5: the mark is read out, and all marking actions work
- On the Pixel 5 after an OTA update: mark items in airplane mode, close the app, reopen it still offline (marks are there), reconnect, and see the marks on another device or web
- On the Pixel 5: a mark made offline more than an hour earlier, so the token has expired, still arrives after reconnecting
- On the Pixel 5: swipes near the screen edge do not trigger Android's back gesture in normal use
- With two devices: the later swipe stays after the offline device reconnects
- Kitchen-sink screenshots (desktop, mobile 390 px, dark) of the marked rows saved in `context/changes/offline-marking/screenshots/`

**Implementation Note**: After completing this phase and all automated verification passes, pause here
for manual confirmation from the human that the manual testing was successful before proceeding.

---

## Testing Strategy

### Unit Tests:

- `device-storage`, `waiting-marks`, `mark-sender`, `saved-lists`, `mark-steps`: restart, old and unknown
  formats, separate accounts, every keep-or-drop rule, retry timing.
- `request.ts`: the signal is aborted at the deadline.
- `list-items.ts`: the mark is mapped, and `set_item_mark` gets the right arguments.

### Integration Tests:

- `list-screen-test.tsx` and `lists-screen-test.tsx`: opening saved data offline, marks over refreshed
  data, marking and later delivery.
- `session-provider-test.tsx`: `userId` from a live and a stored session; sign-out with waiting marks.
- pgTAP: `set_item_mark` rule, grants and ownership.

### Manual Testing Steps:

1. Open "Weekend" online on the Pixel 5, then turn on airplane mode.
2. Swipe Milk right, Bread left, and Butter right then left. Expect green, red and unmarked.
3. Close the app fully and reopen it. Expect the same marks and the offline line.
4. Turn airplane mode off with the app open. Within about 30 seconds the marks appear on web after a reload.
5. Mark Milk bought offline on the phone, then unavailable on web, then reconnect the phone. Expect
   unavailable on both.
6. Sign out with unsent marks while offline, sign in again online as the same user. Expect the marks to
   arrive.

## Performance Considerations

A saved list is a small JSON value read once per focus, and showing it first helps the one-second opening
target that S-06 owns. Each mark rewrites the waiting marks, at most one entry per item. The retry timer
runs only while marks are waiting and the app is open.

## Migration Notes

The database change ships first: the installed app does not read the new columns, and new items start
unmarked. The app changes then go out over the air with no dependency or native change. Rolling back the
update restores the old screens; waiting marks stay in storage under their `v1` key and are sent after the
next update that knows them. The columns and function can stay. This branch was created from the S-04
branch, so S-04 must reach `main` before the S-05 PR.

## References

- Related research: `context/changes/offline-marking/research.md`
- Roadmap: `context/foundation/roadmap.md` (S-05)
- PRD: `context/foundation/prd.md` (US-03, FR-018, FR-019, FR-023, FR-026, offline NFR, non-goals)
- Risk register: `context/foundation/infrastructure.md:97, 100, 105`
- Function and grant pattern: `supabase/migrations/20261228171713_create_products_and_list_items.sql:95-182`
- Storage in tests: `__tests__/session-provider-test.tsx`
- Follow-up closed here: `context/archive/2026-11-20-shopping-lists/follow-ups/review-fixes.md` (F7)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Database

#### Automated

- [x] 1.1 Database tests pass on the local stack: `npx supabase test db` — ad8ce8a
- [x] 1.2 `npx supabase db push --remote --dry-run` lists only the new `add_list_item_marks` migration (run by the user, output pasted) — ad8ce8a
- [x] 1.3 `src/lib/database.types.ts` contains `mark`, `marked_at` and `set_item_mark` after `sh scripts/gen-types.sh` — ad8ce8a
- [x] 1.4 Type check passes: `npx tsc --noEmit` — ad8ce8a

#### Manual

- [x] 1.5 `npx supabase migration list --remote` shows the migration applied on the hosted project — ad8ce8a
- [x] 1.6 The app already installed on the Pixel 5 still loads a list, adds a product and changes a quantity — ad8ce8a

### Phase 2: Unsent marks and sending

#### Automated

- [x] 2.1 Lint passes: `npm run lint` — 6dded95
- [x] 2.2 Type check passes: `npx tsc --noEmit` — 6dded95
- [x] 2.3 Tests pass: `npm test` — 6dded95

#### Manual

- [x] 2.4 On the web dev server, sign-in, reload and sign-out work as before, with no new console errors — 6dded95

### Phase 3: Reading offline

#### Automated

- [x] 3.1 Lint passes: `npm run lint` — 451900b
- [x] 3.2 Type check passes: `npx tsc --noEmit` — 451900b
- [x] 3.3 Tests pass, including the design-token scan: `npm test` — 451900b

#### Manual

- [x] 3.4 On the emulator: open a list online, turn on airplane mode, close and reopen the app; My lists and that list open with the offline line, and Retry loads after reconnecting — 451900b
- [x] 3.5 A list never opened on the device shows its own message offline — 451900b
- [x] 3.6 Signing in with a second account on the same device shows none of the first account's lists — 451900b
- [x] 3.7 Kitchen-sink screenshots (desktop, mobile 390 px, dark) of the new states saved in `context/changes/offline-marking/screenshots/` — 451900b

### Phase 4: Marking

#### Automated

- [x] 4.1 Lint passes: `npm run lint` — 451900b
- [x] 4.2 Type check passes: `npx tsc --noEmit` — 451900b
- [x] 4.3 Tests pass, including the design-token scan: `npm test` — 451900b
- [x] 4.4 `package.json` and `app.json` are unchanged from the start of the change, so the update reaches the installed app — 451900b

#### Manual

- [x] 4.5 On the emulator: right marks bought, left clears it, left again marks unavailable; vertical scrolling, the quantity button and Remove still work — 451900b
- [x] 4.6 On the web dev server: the buttons mark and clear with mouse and keyboard — 451900b
- [x] 4.7 With TalkBack on the Pixel 5: the mark is read out, and all marking actions work — 451900b
- [x] 4.8 On the Pixel 5 after an OTA update: mark items in airplane mode, close the app, reopen it still offline (marks are there), reconnect, and see the marks on another device or web — 451900b
- [x] 4.9 On the Pixel 5: a mark made offline more than an hour earlier, so the token has expired, still arrives after reconnecting — 451900b
- [x] 4.10 On the Pixel 5: swipes near the screen edge do not trigger Android's back gesture in normal use — 451900b
- [x] 4.11 With two devices: the later swipe stays after the offline device reconnects — 451900b
- [x] 4.12 Kitchen-sink screenshots (desktop, mobile 390 px, dark) of the marked rows saved in `context/changes/offline-marking/screenshots/` — 451900b
