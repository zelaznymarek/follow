# New Device Restore Implementation Plan

## Overview

Prove that signing in on an empty phone brings back the store, its zones in route order, and the remembered
products with their zones (S-08, FR-025). Then give new phones an APK whose first launch already contains
these features, and confirm it on a second real phone.

## Current State Analysis

The app already reads all this data from the account; the research found no missing feature. Two things are
missing:

- **Proof.** No automated test goes from sign-in to restored data, and no check of remembered products on a
  second device is recorded.
- **A current APK.** The last recorded build, `2e7aa089`, is from S-01 (`782c809`). It has only Home and
  Account tabs. Later features came as OTA updates, which by default apply on the launch after the download.

## Desired End State

- A database test and an app test fail if a new session no longer gets the user's store, route or products.
- The deploy plan names a preview APK built from code that contains S-02 to S-07.
- On a second phone with no app data, the first launch shows sign-in. After signing in, without restarting
  the app, the store, zone order and products match the Pixel 5.

### Key Discoveries:

- `src/hooks/use-store.ts:32-45` - `ready` is set only after a successful answer, so a failed load does not
  offer to create a store.
- `src/lib/products.ts:28-41` - products come from the account with their `zone_id`.
- `supabase/tests/access_owner_test.sql:234,302` - existing pattern for signing out and in again.
- `__tests__/root-layout-test.tsx` and `__tests__/store-tab-refocus-test.tsx` - the whole app runs in Jest
  from `./src/app`. NativeTabs draws no tab bar there, so tabs are switched with `router.navigate`.
- `eas.json` - profile `preview` builds an internal APK on channel `preview`.

## What We're NOT Doing

- No migration, and no change to screens, data modules or sign-in.
- No restoring of lists as a requirement. Lists stored in the account still appear (decided in S-02).
- No waiting for updates at launch (`fallbackToCacheTimeout`): it could slow every start on weak signal.
- No change to Android backup. It stays on; its effects are recorded.
- No password reset in the app. A forgotten password is reset in the Supabase dashboard, as decided in S-01.
- No paging for more than 1000 products.
- No recovery of marks that were never sent from the old phone.
- No production or iOS build.

## Implementation Approach

Test first, build second, so the APK comes from a commit whose restore path is proven. Both tests describe
behaviour that should already work, so they are expected to pass at once. Each is therefore shown to fail
once with a deliberate, uncommitted break. If a test finds a real bug, stop and agree the scope with the user.

## Critical Implementation Details

- **State sequencing.** On the second phone, install the APK, clear the app's storage in Android settings,
  and only then open it for the first time. Android may restore old app data during installation, and an
  earlier launch could already have downloaded an update.
- **Debug & observability.** The first launch must be judged before any restart. After a restart an OTA
  update could hide an old APK.

## Phase 1: Restore Tests

### Overview

Two tests cover the path from a new session to restored data: one in the database, one in the app.

### Changes Required:

#### 1. Database test

**File**: `supabase/tests/new_device_restore_test.sql` (new)

**Intent**: Prove that what a user saved in one session is there, in the same order, in a new session of the
same account. This guards against a policy or function that ties data to a session.

**Contract**: pgTAP, in a transaction that is rolled back, using the vendored `tests.*` helpers.

- First session: create a store with at least three zones, change their order with `move_zone`, add products
  in two different zones with `add_list_item`, and move one with `set_product_zone`.
- `tests.clear_authentication()`, then `tests.authenticate_as` the same user.
- Assert the store name, the zone names in the changed order, and each product with its zone name. Write the
  expected values by hand; the route must differ from both creation order and alphabetical order.
- Delete the lists in the new session and assert the products and zones are still there, because FR-025 does
  not depend on lists.

#### 2. App test

**File**: `__tests__/new-device-restore-test.tsx` (new)

**Intent**: Prove that the real app, started with empty device storage, goes from the sign-in screen to the
restored store and products without a restart.

**Contract**: Render `./src/app` with the real session provider, hooks and data modules. Replace only
`@/lib/supabase`: a real `createClient` with the app's storage key, in-memory storage and a fake `fetch` that
answers the auth and REST requests. Unexpected requests fail the test. Mock the splash overlay as the
existing app-tree tests do.

- Storage starts empty, and the sign-in screen is shown.
- Sign in through the form. The Store tab then shows the store name and the zones in the answered order, and
  does not show "Name your store".
- In a list, typing part of a remembered product's name suggests it with its zone.
- In a second test, the store request fails after sign-in: the Store tab shows its message and Retry, not
  "Name your store", and Retry shows the store.
- Fake answers use the database's column names. Assert that the store request asks for zones ordered by
  `position`, since the fake server does not sort.

#### 3. Test plan notes

**File**: `context/foundation/test-plan.md`

**Intent**: Let later changes reuse the whole-app sign-in test.

**Contract**: A short note in §6.2 naming the new app test and when to use it, and one in §6.3 naming the
database test.

### Success Criteria:

#### Automated Verification:

- Database tests pass, including the new file: `npx supabase test db`
- The new app test passes: `npx jest new-device-restore`
- Each new test was seen to fail with a deliberate break that was then undone
- All checks pass: `/verify`

#### Manual Verification:

- The user has read both tests' names and agrees they describe FR-025

**Implementation Note**: The local Supabase stack needs Docker, which the agent sandbox cannot reach. Ask
before running outside the sandbox, or let the user run it. After this phase, pause for manual confirmation.

---

## Phase 2: New Build and Second-Phone Check

### Overview

Build the APK that new phones will install, check it on the second phone, and record the result.

### Changes Required:

#### 1. Preview build

**File**: none (EAS build)

**Intent**: Give new phones an APK that contains the current features at first launch.

**Contract**: `eas build --platform android --profile preview --non-interactive --no-wait`, from the Phase 1
commit with a clean working tree, after the user confirms.

- First compare the local Android fingerprint with `7c659defc2f12bd944574fbecaffd57cb2956734`. If it
  differs, stop and tell the user: the Pixel 5 would then need the new APK to get later updates.
- Check EAS for a newer preview build than `2e7aa089`; if one exists with current code, ask before building.

#### 2. Second-phone check

**File**: none (the user's phone)

**Intent**: Confirm FR-025 in the real situation.

**Contract**: The steps under Manual Testing Steps. The Pixel 5 is the reference and is not reinstalled.

#### 3. Deploy plan record

**File**: `context/deployment/deploy-plan.md`

**Intent**: Make the new APK the known one to install, and write down what a new phone involves.

**Contract**: An S-08 entry in the Executed section with build ID, commit, runtime, install link location,
devices and result. It also notes that:

- the S-01 APK should no longer be installed on new phones;
- the APK ages as OTA updates ship, so a new one is worth building when a new phone is set up;
- Android backup may copy the login, after which both phones may have to sign in again;
- forgotten passwords are reset in the Supabase dashboard.

Do not record account emails or other personal details.

### Success Criteria:

#### Automated Verification:

- The local Android fingerprint matches the installed runtime `7c659def…`
- `eas build:view <id> --json` reports `FINISHED`, channel `preview`, the Phase 1 commit and that runtime
- The deploy plan has the S-08 entry with the build ID

#### Manual Verification:

- On the second phone, the first launch after clearing storage shows the sign-in screen
- After sign-in and before any restart, the Lists, Store and Account tabs are there
- The store name and the zones in order match the Pixel 5
- Remembered products from at least three zones are suggested with the same zones as on the Pixel 5
- The Pixel 5 stays signed in and still works

**Implementation Note**: Pause for the user's phone check before closing the phase.

---

## Testing Strategy

### Database and App Tests:

- Same account in a new session, with a route that differs from creation and alphabetical order
- Empty storage to restored store and products, and a failed first load followed by Retry

### Manual Testing Steps:

1. On the Pixel 5, online, note the store name, the zone order, and products from at least three zones.
   Include one product whose zone was changed.
2. On the second phone, install the new APK but do not open it. In Android settings, clear the app's storage.
3. Open the app online. The sign-in screen must show. If the app is already signed in, clear storage again.
4. Sign in with the same account. Do not restart the app.
5. Open the Store tab and compare the name and the zone order.
6. Open a list, or create one, and type the start of each noted product. Compare its zone. Do not add it.
7. Open the app on the Pixel 5 and confirm it is still signed in.

## Migration Notes

No data changes. To undo the build step, keep using the previous APK; both share the same runtime.

## References

- Related research: `context/changes/new-device-restore/research.md`
- Roadmap: `context/foundation/roadmap.md` - S-08; PRD: `context/foundation/prd.md` - FR-025
- Similar tests: `supabase/tests/access_owner_test.sql`, `__tests__/store-tab-refocus-test.tsx`
- Previous build record: `context/deployment/deploy-plan.md:159`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Restore Tests

#### Automated

- [x] 1.1 Database tests pass, including the new file: `npx supabase test db` — d927f37
- [x] 1.2 The new app test passes: `npx jest new-device-restore` — d927f37
- [x] 1.3 Each new test was seen to fail with a deliberate break that was then undone — d927f37
- [x] 1.4 All checks pass: `/verify` — d927f37

#### Manual

- [x] 1.5 The user has read both tests' names and agrees they describe FR-025 — d927f37

### Phase 2: New Build and Second-Phone Check

#### Automated

- [x] 2.1 The local Android fingerprint matches the installed runtime `7c659def…` — d927f37
- [x] 2.2 `eas build:view <id> --json` reports `FINISHED`, channel `preview`, the Phase 1 commit and that runtime — d927f37
- [x] 2.3 The deploy plan has the S-08 entry with the build ID — d927f37

#### Manual

- [x] 2.4 On the second phone, the first launch after clearing storage shows the sign-in screen — d927f37
- [x] 2.5 After sign-in and before any restart, the Lists, Store and Account tabs are there — d927f37
- [x] 2.6 The store name and the zones in order match the Pixel 5 — d927f37
- [x] 2.7 Remembered products from at least three zones are suggested with the same zones as on the Pixel 5 — d927f37
- [x] 2.8 The Pixel 5 stays signed in and still works — d927f37
