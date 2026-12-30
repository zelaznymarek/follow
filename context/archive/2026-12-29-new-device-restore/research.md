---
date: 2026-12-29T23:12:11+0100
researcher: Marek Żelazny
git_commit: fc92f1dc031e7363c260500876d93a16e5a9b911
branch: new-device-restore
repository: follow
topic: "What does the app need so that store, zones, route order and remembered products are in place on a new device?"
tags: [research, codebase, new-device, session, store, products, device-storage, expo-updates, android-backup]
status: complete
last_updated: 2026-12-29
last_updated_by: Marek Żelazny
---

# Research: New device restore (S-08, FR-025)

## Research Question

`/10x-new-research new-device-restore` gave no intent text, so the question comes from the roadmap item
with this Change ID (`context/foundation/roadmap.md:195-206`):

What does the app need so that a user who signs in on a new device finds the store, its zones and their
order, and the remembered products with their zones already in place? Lists need not be restored.

## Summary

**The current code already does this. I found no missing feature.** Stores, zones (with position) and
products (with zone) are read from the account. None of them has a device-only copy that the app treats as
the source.

What remains is proof and the first launch:

1. **A fresh install starts with an old app version.** The last build recorded in the deploy plan is the
   S-01 APK. It has no Store tab, lists or products. Everything since came as OTA updates, which by default
   apply on the launch after they are downloaded. The user signs in and sees a Home and an Account tab until
   the app restarts. This is the one real gap against "already in place". Not reproduced on a device.
2. **Nobody has recorded a check of remembered products on a second device.** Lists and store/zones/order
   were checked on the emulator. No automated test covers sign-in followed by the restored data.
3. **Android backup can blur the test and the restore.** By default Android may copy the app's local
   storage, including the session, to the new phone. Reading the code, this does not put account data at
   risk, but a test on a restored phone would not prove a clean sign-in.

Recommended scope: a new preview build from current code, one database test, one app test, and a recorded
check on a clean device. No migration and no change to screens is needed for FR-025.

## Detailed Findings

### Where the data lives

| Data | Source | On the device |
| --- | --- | --- |
| Store, zones, order | `stores` with nested `zones`, ordered by `position` (`src/lib/store.ts`, `fetchStore`) | Not saved as a store |
| Remembered products and zone | `products.zone_id` (`src/lib/products.ts:28-41`) | Not saved as a product list |
| Lists and items | Account tables | Copies of My lists and opened lists; items carry their zone and its position (`src/lib/list-items.ts:13-14`) |
| Marks not sent yet | Device until delivered | `src/lib/waiting-marks.ts` |
| Session | Supabase Auth | Key `follow-auth` (`src/lib/supabase.ts:9`) |

- `src/` uses device storage in `device-storage.ts`, `saved-lists.ts`, `waiting-marks.ts`, the Supabase
  clients and the session provider (search for `localStorage`, `readStored`, `writeStored`, SecureStore,
  AsyncStorage and file storage). None saves the store or the remembered products separately.
- The database requires a zone for each product (`zone_id uuid not null`) and ties both to the same user
  (`supabase/migrations/20261228171713_create_products_and_list_items.sql:17,23`).
- The roadmap risk about S-05 therefore did not happen: its copies hold lists, not the store or products.
- Marks still waiting on the old phone are the one thing that can exist only there. Lists are outside
  FR-025, and sign-out tries for up to 2 s to send them first (`src/providers/session-provider.tsx`,
  `SEND_BEFORE_SIGN_OUT_MS`).

### First sign-in with current code

- With no stored session, start-up ends signed out and the sign-in screen shows. After sign-in the app
  opens with My lists (`src/app/_layout.tsx:43-60`).
- `useStore` starts as `loading` and becomes `ready` only after a successful answer
  (`src/hooks/use-store.ts:32-45`).
- **A failed load does not offer "Name your store".** The Store tab shows a spinner or a message with Retry
  while no store has loaded (`src/app/(app)/store/index.tsx:70-92`). The list screen shows its no-store
  prompt only for `ready` with no store (`src/app/(app)/(lists)/lists/[id].tsx:185`).
- A request without a session cannot pass for "no store": the database suite asserts that `anon` is refused
  when reading `stores`, `zones` and `products` (`supabase/tests/access_owner_test.sql:236-274`).
- A second store cannot be created: `unique (user_id)`
  (`supabase/migrations/20261121120000_create_store_and_zones.sql:14`). The Store tab then shows the
  existing one (`src/app/(app)/store/index.tsx:94-98,165-167`).
- Products appear as suggestions in the add form of a list; there is no separate products screen. Lists
  stored in the account also appear, so there is normally a list to open.

### The build a new device installs

- The deploy plan records two preview builds. The newer, `2e7aa089`, is from commit `782c809` with runtime
  `7c659def…` (`context/deployment/deploy-plan.md:159`).
- At `782c809` the tabs are Home and Account; there are no `store` or `lists` routes (`git show
  782c809:src/components/app-tabs.tsx`).
- S-02, S-03, S-05, S-06 and S-07 are recorded as OTA updates to that runtime
  (`context/deployment/deploy-plan.md:189,216,252,264,285`). For S-04 the plan records only the migration.
- `app.json` sets only `updates.url`, so the defaults apply: check on load and `fallbackToCacheTimeout` 0
  (`node_modules/@expo/config-plugins/build/utils/Updates.js:294`). Expo documents that a downloaded update
  is then applied the next time the app starts.
- A phone that is offline or closed before the download finishes stays on the S-01 screens for longer.
- I did not check EAS for a newer, unrecorded build.

Options:

| Option | Effect | Cost |
| --- | --- | --- |
| **New preview build from current code (recommended)** | The first launch has every feature | One EAS build. With an unchanged fingerprint it keeps receiving the same OTA updates |
| Set `fallbackToCacheTimeout` | The first launch waits for the update | Slows start-up on weak signal, which hurts use in the store. It changes `app.json`, so the fingerprint should be compared first |
| Document "open it twice" | No build | FR-025 is met only after a restart |

The new build goes stale again with later OTA updates; the first launch then lacks only the newest changes.

### Android backup

- `app.json` does not set `android.allowBackup`. Expo then writes `true`
  (`node_modules/@expo/config-plugins/build/android/AllowBackup.js:34-38`).
- The app's storage is SQLite under `filesDir/SQLite`
  (`node_modules/expo-sqlite/android/src/main/java/expo/modules/sqlite/SQLiteModule.kt:39-40`). Android's
  Auto Backup includes files under `getFilesDir()` and restores them when the app is installed.
- So a new or reinstalled phone **may** start with an old session, list copies and waiting marks. Whether it
  does depends on the backup settings. Not tested here.
- What the code does then:
  - Old list copies are replaced when a load succeeds.
  - An old waiting mark does not overwrite a newer one: `set_item_mark` compares times
    (`supabase/migrations/20261228202017_add_list_item_marks.sql:41-45`).
  - Supabase documents that reusing an old refresh token outside its exceptions ends the whole session. The
    copied session belongs to the old phone too, so **both phones may have to sign in again**. Account data
    is not affected.
- The backup also holds session tokens. Setting `allowBackup: false` would avoid both effects, but Android
  notes that some manufacturers still allow device-to-device transfer. It changes native configuration, so
  it needs a new build and new runtime.

### Other things that can block a new device

- **Forgotten password.** The app has no reset; the decision was to reset it in the Supabase dashboard
  (`context/archive/2026-11-18-account-sign-in/plan.md:44`). A phone that stays signed in hides this until
  the phone changes.
- **Paused project.** Sign-in fails while Supabase is paused. The keep-alive workflow
  (`.github/workflows/supabase-keep-alive.yml`) addresses this; I did not check that its runs succeed.
- **More than 1000 products.** `fetchProducts` sets no limit and does not page, and the local API returns at
  most 1000 rows (`supabase/config.toml:19`). Beyond that, products late in the alphabet would be missing
  from suggestions, though adding one by name still uses its stored zone. The hosted limit is unchecked. This
  is unlikely for one household and is not specific to a new device.

### Evidence that exists, and gaps

| Claim | Evidence | Gap |
| --- | --- | --- |
| Store, zones, order on another device | Emulator matched the Pixel 5, 2026-11-21 (`deploy-plan.md:219`) | Not repeated since |
| Lists on another device | Emulator, 2026-11-20 (`deploy-plan.md:193`) | Not required by FR-025 |
| Products with zones on another device | None found in the deploy plan | **Needs a check** |
| Owner reads back store, order, products | `supabase/tests/access_owner_test.sql:52-58,151-156` | Same test session; no sign-out and sign-in between |
| Failed store load does not show the form | `__tests__/store-screen-test.tsx:384` | Covers offline |
| Sign-in, then restored store and products | None: `__tests__/root-layout-test.tsx` mocks an empty account | **No test** |

Suggested checks for the plan:

1. **Database:** the owner sets a non-default route and products in different zones, signs out and in again,
   and reads the same names, order and zones. Write the expected order by hand
   (`context/foundation/test-plan.md`, risk 1).
2. **App:** start with empty device storage, sign in, and assert the zones in route order on the Store tab
   and a remembered product with its zone in a list. Fake only the network edge.
3. **Device:** use a clean emulator or cleared app data, confirm that **the sign-in screen appears** (which
   rules out a restored session), sign in, and compare store, order and several products with the Pixel 5.

## Code References

- `src/hooks/use-store.ts:32-45` - store state after success and failure
- `src/app/(app)/store/index.tsx:70-98` - loading, failure and existing-store handling
- `src/app/(app)/(lists)/lists/[id].tsx:173-207` - add form, no-store prompt and failures
- `src/lib/products.ts:28-41` - remembered products query
- `src/lib/device-storage.ts:8-10` - per-account device keys
- `context/deployment/deploy-plan.md:159` - build a new device would install

## Architecture Insights

- The account is the source; device copies exist only for lists. FR-025 follows from that design.
- OTA delivery hides the age of the installed build from existing users. A new device is where it shows.

## Historical Context (from prior changes)

- `context/archive/2026-11-20-shopping-lists/plan.md:83` - lists are not hidden from a new device. Still
  matches the code.
- `context/archive/2026-11-21-store-and-zones/plan-brief.md:10-11` - the store lives in the account so S-08
  can find it. Still true.
- `context/archive/2026-11-22-add-product-with-zone/plan-brief.md:33` - S-08 restores products without
  lists. Still supported: products are their own table.

## Related Research

- `context/archive/2026-11-21-store-and-zones/research.md`
- `context/archive/2026-12-28-offline-marking/research.md`
- `context/archive/2026-12-29-product-memory-search/research.md`

External documentation: [Expo app config](https://docs.expo.dev/versions/latest/config/app/),
[Expo Updates](https://docs.expo.dev/versions/latest/sdk/updates/),
[Android Auto Backup](https://developer.android.com/identity/data/autobackup),
[Supabase sessions](https://supabase.com/docs/guides/auth/sessions). The Expo pages are "latest"; the two
defaults used here were also read in the installed package, except the check on load.

## Open Questions

For the plan (user decisions):

1. Make a new preview build now? Recommended: yes.
2. Leave Android backup on? Recommended: yes for now, since no account data is at risk; if the session copy
   matters, change it in the same build.
3. Is resetting a password through the dashboard still acceptable? Recommended: yes for the 2026-12-31
   deadline.

To verify, not to decide: the first-launch behaviour of the current APK, whether EAS has a newer build, and
the hosted row limit.
