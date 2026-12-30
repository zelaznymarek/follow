# New Device Restore — Plan Brief

> Full plan: `context/changes/new-device-restore/plan.md`
> Research: `context/changes/new-device-restore/research.md`

## What & Why

After signing in on a new phone, the user should find their store, zones in order, and remembered products
with their zones (FR-025). The app already loads these from the account. This change proves it and makes sure
a newly installed phone opens the current app.

## Starting Point

No test goes from sign-in to restored data, and products were never recorded as checked on a second device.
The last recorded APK is from S-01, so a new phone should first open without the Store and Lists tabs, until
an update is downloaded and the app restarts.

## Desired End State

A new phone gets a current APK. The user signs in once and, without restarting, sees the same store, zone
order and products as on the Pixel 5. Two tests guard this from now on.

## Key Decisions Made

| Decision | Choice | Why | Source |
| --- | --- | --- | --- |
| Old APK on new phones | New preview build | Every feature is there at first launch | Plan |
| Android backup | Leave it on | Keeps one runtime, so one update reaches all installs | Plan |
| Forgotten password | Reset in the Supabase dashboard | No new screens or email setup before 31 December | Plan |
| Test device | A second real phone | Closest to the real situation | Plan |
| Lists | They appear, but are not required | Settled in S-02 | Research |
| Order of work | Tests before the build | The APK comes from tested code | Plan |

## Scope

**In scope:**

- A database test: same account, new session, same data
- An app test: empty phone, sign-in, restored store and products, and a failed first load
- A preview APK, a check on the second phone, and a record in the deploy plan

**Out of scope:**

- Migrations, and changes to screens or sign-in
- Password reset in the app, changing Android backup, waiting for updates at launch
- Paging beyond 1000 products, unsent marks from the old phone, production and iOS builds

## Architecture / Approach

The account stays the only source of the store, zones and products. The database test checks it across two
sessions. The app test runs the real app and replaces only the network and the phone's storage. The APK is
then built from that commit and compared with the Pixel 5.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Restore tests | One database test and one app test file | Faking the sign-in requests in Jest may need some trial |
| 2. New build and second-phone check | APK, phone check, deploy plan entry | Old app data restored by Android could hide a problem |

**Prerequisites:** Docker for the database tests, EAS access, the second Android phone, and the Pixel 5.
**Estimated effort:** Small: two test files, one build, one phone check.

## Open Risks & Assumptions

- The tests should pass at once. If one finds a bug, work stops until the scope is agreed.
- The build is assumed to keep the runtime `7c659def…`. If not, the Pixel 5 needs the new APK too.
- The old APK's first launch was worked out from code and documentation, not seen on a phone.
- The new APK also ages as updates ship.

## Success Criteria (Summary)

- The first launch on the empty second phone shows sign-in, then all current tabs without a restart.
- Store name, zone order and products with zones match the Pixel 5.
- Both new tests pass, and each was seen to fail when the behaviour was broken on purpose.
