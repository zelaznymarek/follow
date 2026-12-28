---
date: 2026-12-28T14:27:14+0100
researcher: Claude (claude-opus-5-5)
git_commit: 6374002
branch: test-plan
repository: follow
topic: "Ground rollout Phase 1 of the test plan: route-order integrity (Risks #1, #2)"
tags: [research, testing, store, zones, route-order, move_zone, use-store, focus-reload]
status: complete
last_updated: 2026-12-28
last_updated_by: Claude (claude-opus-5-5)
last_updated_note: "User answered the open questions (see Follow-up: scope decisions); docker info confirmed a running daemon; findings 5-6 and Corrections 2-3 updated by those answers."
---

# Research: Ground rollout Phase 1 — route-order integrity (Risks #1, #2)

**Date**: 2026-12-28T14:27:14+0100
**Researcher**: Claude (claude-opus-5-5)
**Git Commit**: 6374002
**Branch**: test-plan (code identical to `main` for `src/`, `supabase/`, `__tests__/` — no local changes there)
**Repository**: follow

## Research Question

Ground rollout Phase 1 of `context/foundation/test-plan.md` ("Route-order integrity"). For Risk #1
(zone order corrupted by an edge edit: first zone up, last zone down, deleting a middle zone, inline
append) and Risk #2 (after a reorder on the Store tab, open views show the old route until restart):
find the real failure path in code, verify or correct the response guidance, locate existing tests,
pick the cheapest useful layer, and flag speculative risks or misleading hot-spot evidence. In
particular: which view showed the stale order, whether contiguity is enforced on the client or in
Postgres, and whether inline zone append (FR-024, S-04) exists in code yet.

## Summary

1. **Route order is owned by Postgres, not the client.** Appends go through the `zones_set_position`
   trigger (`max(position) + 1` under a store-row lock), moves through the `move_zone` function
   (swap with the nearest neighbour under the same lock), and a deferrable `unique (store_id,
   position)` constraint forbids duplicate positions
   (`supabase/migrations/20261121120000_create_store_and_zones.sql:56`,
   `supabase/migrations/20261121130000_harden_store_and_zones.sql:15-36,41-100`). On the inspected
   client paths there is no client-side ordering logic: `fetchStore` asks the database to order by
   `position` (`src/lib/store.ts:49-50`) and the Store screen renders the array as received
   (`src/app/(app)/store/index.tsx:259`).
2. **"Contiguous" is not an invariant of the design — correct the guidance.** `deleteZone` is a plain
   delete (`src/lib/store.ts:129-135`) with no renumbering in any migration, so deleting a middle zone
   leaves a gap (e.g. 1, 3). The design tolerates gaps: `move_zone` picks the nearest neighbour by
   `<` / `>` rather than `position ± 1` (`…harden_store_and_zones.sql:75-89`), and append uses
   `max + 1` (`…:29-32`). A test asserting positions `1..n` would fail on correct behaviour. The real
   invariant is: positions unique within a store, every surviving zone present once, and the
   *relative* order equal to what the user's edits imply.
3. **Risk #1's failure path has zero direct tests, and Jest cannot provide them without mirroring.**
   Every Jest test that touches ordering mocks the database: `store-test.ts` only asserts request
   shapes (`__tests__/store-test.ts:88-103,241-258`) and `store-screen-test.tsx` feeds pre-canned
   "refreshed" orders through a mocked `@/lib/store` (`__tests__/store-screen-test.tsx:17-23,188-204`).
   The SQL that actually orders zones — append trigger, `move_zone` at both ends, delete then append,
   delete then move across the gap — is exercised by no test in `__tests__/` (the four store-related
   files inspected for `jest.mock` targets and test names; the other 17 checked by file name; there is
   no `supabase/tests/` directory). The cheapest layer that gives a real signal is a database test
   (pgTAP via `supabase test db`), which is Phase 2's infrastructure.
4. **Inline zone append (FR-024) exists in the database, not in the UI.** On this branch the only
   caller that creates zones is the Store tab's Add zone form (`src/app/(app)/store/index.tsx:361`).
   The S-04 plan (branch `add-product-with-zone`, commit `55ac305`, plan only — `git diff --stat test-plan
   add-product-with-zone -- src supabase __tests__` is empty) reuses the same trigger: "Inline zone creation already works in the
   database: a plain insert into `zones` is appended to the end of the route by `zones_set_position`"
   (`add-product-with-zone:context/changes/add-product-with-zone/plan.md:17-18`). A DB test of the
   trigger therefore covers FR-024's ordering half today; the S-04 picker UI is not testable yet.
5. **Risk #2: on current code the only view that shows zone order is the Store tab.** The list
   screen shows a title and "No products yet" (`src/app/(app)/(lists)/lists/[id].tsx:122-123`) and
   no zones; S-04 will add zone chips in route order and S-06 the grouped list. So "the list showed
   the old order" (interview Q2) cannot have been the shopping-list view on this code. **Unresolved:**
   the repository records no "stale until restart" incident (searched `context/archive/2026-11-21-store-and-zones/**`
   for stale/restart/reopen/old order). The nearest recorded staleness is S-03 review F3: arrows
   re-enabled before the new order arrived, for up to 5 s
   (`context/archive/2026-11-21-store-and-zones/reviews/impl-review-phase-3.md:50-58`, FIXED).
6. **A grounded stale path exists that matches "until restart" (inference, needs device check).**
   `useStore` reloads only in `useFocusEffect` (`src/hooks/use-store.ts:47-51`); the only `AppState`
   listener in `src/` toggles token refresh, not data (`src/lib/supabase.ts:30-37`). React Navigation
   documents `useFocusEffect` as running when the *screen* gains navigation focus (Context7,
   reactnavigation.org "function-after-focusing-screen", checked 2026-12-28); nothing in the inspected
   code refetches when the app returns from the background. So: reorder on another device (S-03's
   manual checks used a Pixel 5 plus an emulator on one account — `context/archive/2026-11-21-store-and-zones/plan-brief.md:83`),
   then bring the app back with the Store tab already focused → old order stays until the user
   switches tab and back, or restarts. Within one device, moves and adds refresh explicitly
   (`src/app/(app)/store/index.tsx:225,364,371`) and pushed screens return via `router.back()`, which
   re-focuses the Store tab (`src/app/(app)/store/zones/[id].tsx:41-44`).
7. **Risk #2's cheapest layer is Jest + expo-router's `renderRouter`, already in use.** Existing tests
   cover the same-screen refresh path well, but no test renders the real Store screen and the real
   zone screen together and asserts the Store tab after returning (`zone-screen-test.tsx` stubs the
   Store screen with `<Text>Store screen</Text>` — `__tests__/zone-screen-test.tsx:22-31`; S-03
   review flagged "re-focus refetch (push then back …)" as not covered —
   `context/archive/2026-11-21-store-and-zones/reviews/impl-review-phase-2.md:71`). App-resume
   staleness is not a test gap but a **missing behaviour** — a test for it would fail against
   current code, so it belongs in a plan as a fix + test, not as a regression test.

The first write-up was `partial` for two gaps, both closed in the Follow-up: there was no original
incident (finding 5), and `docker info` (run outside the sandbox with the user's permission) shows a
running Docker daemon. Still unverified: `supabase start` / `supabase test db` on this machine.

## Detailed Findings

### Where route order lives (Risk #1)

- Table: `zones.position integer not null default 0`; comment says "Always set by
  zones_set_position" (`…create_store_and_zones.sql:50-51`). Uniqueness:
  `constraint zones_store_id_position_key unique (store_id, position) deferrable initially immediate`
  (`…:56`) — deferrable so the two-row swap in one `UPDATE` passes.
- Append: trigger `zones_set_position` (before insert, `…create_store_and_zones.sql:112-114`), replaced
  in the hardening migration: locks the store row `for no key update`, raises `PT404` if the store is
  not visible, then `coalesce(max(z.position), 0) + 1` (`…harden_store_and_zones.sql:15-36`). Any
  client-supplied position is overwritten (`…create_store_and_zones.sql:90`).
- Move: `move_zone(p_zone_id, p_direction)` — validates direction, reads the zone under RLS (`PT404`
  if not visible), takes the same store lock, re-reads the position after the lock, finds the
  nearest neighbour above/below, returns without change when there is none (first-up / last-down
  no-op), else swaps both positions in one statement (`…harden_store_and_zones.sql:41-100`).
  `security invoker`; execute granted to `authenticated` only after `revoke … from public` (`…:102-103`).
- Delete: client `deleteZone` is `delete().eq('id', id)` (`src/lib/store.ts:129-135`); no trigger or
  function renumbers remaining zones (checked both store migrations). Gaps are expected.
- Column grant: `authenticated` may update `zones (name, position)` (`…harden_store_and_zones.sql:10-11`)
  — `position` is needed because `move_zone` runs as the invoker. A client could therefore write an
  arbitrary non-duplicate `position` directly; the app's client never does (`addZone` test asserts
  "never user_id or position" — `__tests__/store-test.ts:180`). Not a corruption path for the user;
  noted for Phase 2 (#4) only.
- Concurrency: double taps are blocked in the UI — move buttons stay disabled until the refreshed order
  is on screen (`src/app/(app)/store/index.tsx:211-229`, tested at
  `__tests__/store-screen-test.tsx:206`); concurrent moves/appends from two devices serialise on the
  store-row lock (`…harden_store_and_zones.sql:23,66`).

### What the client does with order (Risk #1, client half)

- `fetchStore` selects `zones(id, name, position)` ordered by `position` on the referenced table
  (`src/lib/store.ts:43-56`); `toZone` copies fields without sorting (`:26-28`).
- Store screen renders `store.zones.map(...)` in array order and disables ↑ on index 0 and ↓ on the
  last index (`src/app/(app)/store/index.tsx:231,259-268`).
- Consequence for testing: there is no client ordering code to unit-test. The test plan's
  "unit (order logic)" layer has nothing to target on the client; the order logic is SQL.

### Existing tests touching order

- `__tests__/store-test.ts` — mocks `@/lib/supabase` (`:46`); asserts the select string and
  `.order('position', { referencedTable: 'zones' })` (`:102-103`) and the `move_zone` RPC arguments
  (`:241-258`). Request-shape tests: they would not catch a wrong swap in SQL.
- `__tests__/store-screen-test.tsx` — mocks `@/lib/store` (`:17-23`); "lists zones in route order with
  the edge arrows disabled" (`:176`), "Move up calls moveZone and shows the refreshed order" (`:188`,
  the refreshed order is a canned mock response — UI-reflects-server, not order correctness), "every
  move button stays disabled until the refreshed order arrives" (`:206`), failed move reloads (`:253`).
- `__tests__/use-store-test.tsx` — mocks `@/lib/store` (`:13`); covers loading/ready/offline,
  `refresh()` keeps data, stale response discarded (`:54-151`). No re-focus test.
- `__tests__/zone-screen-test.tsx` — real zone screen over a stub Store screen (`:22-31`); asserts it
  navigates back after save/delete (`:130-160`) but not what the Store tab shows afterwards.

### Which view showed stale order (Risk #2)

- Views rendering zone order on this code: Store tab only (`src/app/(app)/store/index.tsx:259`).
  Checked: `grep` for `useStore|fetchStore|zones` in `src/` — consumers are `store/index.tsx` and
  `store/name.tsx` (name only, `src/app/(app)/store/name.tsx:38`); zone screen loads a single zone
  (`src/app/(app)/store/zones/[id].tsx:60,73`).
- List screen loads one list in `useEffect` keyed on `id` (`src/app/(app)/(lists)/lists/[id].tsx:41,54`)
  and renders no zones or items (`:122-123`). Note for S-04/S-06: if that screen later shows zone
  chips or grouped items via `useEffect` rather than a focus reload, it will go stale after a Store-tab
  reorder until the screen is re-opened — the S-04 plan says it will load "on focus, with the
  `useStore` …" pattern (`add-product-with-zone:…/plan.md:301`).
- Tabs: native tabs keep screens mounted (comment at `src/app/(app)/store/index.tsx:54`), so the
  Store tab's state survives tab switches; a tab switch back fires `useFocusEffect` and reloads.

### Response guidance — verified or corrected

| Risk | Guidance in test plan | Verdict |
|------|-----------------------|---------|
| #1 | "zone order … is a contiguous route" | **Corrected**: positions may have gaps after delete; assert unique positions + relative order + every surviving zone exactly once. |
| #1 | Challenge "one middle-swap test covers ordering" | **Holds** — edge no-ops, delete-then-move across a gap and delete-then-append are untested in SQL. |
| #1 | Challenge "the UI swapping two rows means the stored order changed" | **Holds, and is already avoided by the code** — the UI never swaps locally; it re-reads (`store/index.tsx:225`). The existing screen test at `:188` is the mirror to avoid repeating: it proves rendering, not ordering. |
| #1 | Oracle must not reuse production ordering code | **Holds** — the oracle must be the expected name sequence written by hand per scenario, compared against `select name … order by position`. |
| #1 | Likely layer "unit; database test if the invariant lives in Postgres" | **Corrected**: the invariant lives in Postgres → database test (pgTAP). No client unit test adds signal. |
| #2 | Challenge "the screen reloads on focus, so data is fresh" | **Holds, sharpened**: focus ≠ app resume. Within the app, focus reload works by construction; across devices / after backgrounding it does not. |
| #2 | Avoid mounting fresh / mocking the hook under test | **Holds** — mock at `@/lib/store` (the network edge for this hook) and keep `useStore` real, as the existing tests do. |
| #2 | Likely layer "integration (RNTL across a navigation)" | **Holds** for push → back; app resume needs an `AppState` change event in the test and a code change first. |

### Hot-spot evidence check

- `src/lib/` (16 changes/30d): store code is a minority — `src/lib/store.ts` had 3 changes, while
  `shopping-lists.ts` and `request.ts` drove most of the churn (hot-spot file list from the
  2026-11-22 scan). Weak evidence for #1.
- `src/app/(app)/` (30 changes/30d): mostly UI polish (Card, tokens, secondary button — commits
  `d8be965`, `af820fc` touching `store/index.tsx`), not reload logic. Weak evidence for #2.
- `supabase/migrations/` (5 changes/30d): 2 of 5 are the store/zones migrations that own the order —
  the relevant signal for #1.
- The strong evidence for both risks remains the interview (Q1, Q2, Q4), not churn.

## Code References

- `supabase/migrations/20261121120000_create_store_and_zones.sql:45-57` — zones table, deferrable unique position
- `supabase/migrations/20261121130000_harden_store_and_zones.sql:15-36` — append trigger (current version)
- `supabase/migrations/20261121130000_harden_store_and_zones.sql:41-103` — `move_zone` (current version) and grants
- `supabase/migrations/20261121130000_harden_store_and_zones.sql:10-11` — column update grant incl. `position`
- `src/lib/store.ts:43-56` — `fetchStore` ordered by position
- `src/lib/store.ts:129-147` — `deleteZone`, `moveZone`
- `src/hooks/use-store.ts:32-51` — load with stale-response guard, focus-only reload
- `src/lib/supabase.ts:30-37` — the only `AppState` listener (token refresh)
- `src/app/(app)/store/index.tsx:211-229` — move then awaited refresh, buttons disabled meanwhile
- `src/app/(app)/store/index.tsx:259-268` — zones rendered in array order
- `src/app/(app)/store/zones/[id].tsx:41-44` — back to Store after save/delete
- `src/app/(app)/(lists)/lists/[id].tsx:54,122-123` — list loads in `useEffect`, shows no zones
- `__tests__/store-screen-test.tsx:188-204` — canned-order mirror (rendering, not ordering)
- `__tests__/zone-screen-test.tsx:22-31` — Store screen stubbed in zone tests
- `__tests__/store-test.ts:241-258` — RPC argument checks only

## Architecture Insights

- The database is the single owner of route order; the client is a renderer that re-reads after
  every change. This makes ordering correctness a database concern and staleness a client concern —
  the two halves of Phase 1 need different layers.
- The project's mock boundary for data hooks is `@/lib/store` / `@/lib/shopping-lists` (the network
  edge from a hook's point of view); data modules themselves mock `@/lib/supabase`. Phase 1 should
  keep that convention.
- `renderRouter` from `expo-router/testing-library` with a route map is the established way to test
  navigation; a combined map with the real `store/index` and `store/zones/[id]` is a small step from
  the existing helpers.

## Historical Context (from prior changes)

- `context/archive/2026-11-21-store-and-zones/plan.md:216,227` — `useStore` contract (focus reload,
  stale-response guard) and its planned tests; supported by current code.
- `context/archive/2026-11-21-store-and-zones/reviews/impl-review-phase-3.md:50-58` — F3, arrows acting
  on the old order for up to 5 s; FIXED and tested (`store-screen-test.tsx:206`).
- `context/archive/2026-11-21-store-and-zones/reviews/impl-review-phase-3.md:80-88` — F6, a zone deleted
  elsewhere kept failing; FIXED (refresh after a failed move, `store/index.tsx:223-225`).
- `context/archive/2026-11-21-store-and-zones/reviews/impl-review-phase-2.md:71` — "re-focus refetch
  (push then back …)" listed as not covered; still not covered (see Existing tests).
- `context/archive/2026-11-21-store-and-zones/plan-brief.md:83` — manual check used Pixel 5 and an
  emulator on the same account: the cross-device path from finding 6 was exercised by hand then.
- `add-product-with-zone:context/changes/add-product-with-zone/plan.md:17-18,63,71` — S-04 reuses the
  append trigger, loads zones via `useStore` on focus, and leaves zone grouping to S-06.

## Related Research

- `context/archive/2026-11-21-store-and-zones/research.md` — S-03 grounding (focus-reload pattern).
- `add-product-with-zone:context/changes/add-product-with-zone/research.md` — S-04 grounding (not
  re-read here beyond the plan lines cited).

## Corrections for the test plan (§2 / §3)

1. Risk #1 wording and Response Guidance: replace "contiguous route" with "unique positions, every
   surviving zone exactly once, relative order as edited"; change the cheapest layer to database test
   (pgTAP). Hot-spot citation `src/lib/` is weak; `supabase/migrations/` is the relevant directory.
2. Risk #1's database half cannot run in Phase 1 without bootstrapping pgTAP and a local Supabase
   stack, which §3 assigns to Phase 2. Either move Risk #1 into Phase 2 entirely, or let Phase 1
   bootstrap the database test runner with the route-order tests as its first suite (and Phase 2 then
   adds the access contract).
3. Risk #2: the stale view on current code is the Store tab; the grounded stale path is app resume /
   cross-device, which is missing behaviour (fix + test), plus one uncovered regression test
   (push zone screen → save/delete → back → Store tab shows the change).

## Open Questions

1. ~~Where did the stale order appear (interview Q2)?~~ Answered — see Follow-up.
2. ~~Can a local Supabase stack (Docker) run on this machine?~~ Partly answered: with the user's
   permission, `docker info` ran outside the sandbox on 2026-12-28 and reported a running daemon
   (Docker Desktop, server 29.4.3, 6 CPUs, 16748593152 bytes of memory). `supabase start` /
   `supabase test db` were not run; the plan's first database step must verify them. The Docker
   socket is blocked inside the sandbox, so those commands also need the user's permission to run
   outside it (CLAUDE.md hard rule).
3. ~~Phase 1 or Phase 2 owns the database test bootstrap?~~ Answered — see Follow-up.
4. ~~Refetch on app resume in scope?~~ Answered — see Follow-up.

## Follow-up: scope decisions (2026-12-28)

Answers given by the user after the first write-up:

1. **No stale-order incident happened.** The interview Q2 answer was the offered example, not a past
   failure. The user still wants staleness after a route edit tested. Consequence: finding 5's
   "unresolved incident" is closed, and Risk #2 loses its "already happened" evidence. Its likelihood
   now rests on structure, not history: tabs stay mounted and reload only on focus (finding 6), and
   the push → back re-focus path has no test (finding 7).
2. **Docker is running** (`docker info`, see Open Question 2); `supabase start` is still unverified, so the plan checks it first.
3. **Phase 1 sets up the database tests itself.** Risk #1 is tested where the order lives: pgTAP
   via `supabase test db` against a local stack, with the route-order scenarios as the first suite.
   Phase 2 then extends the same runner with the access contract (#3, #4). This supersedes the either/or
   in Correction 2.
4. **No app behaviour changes in this change.** Only tests are added. Consequence for Risk #2: the
   app-resume / cross-device stale path (finding 6) is missing behaviour, so a test asserting a
   refresh on resume would fail against current code and must not be written here. Record it as a
   known gap for a separate change. Phase 1 covers what the code does: a reorder, add, rename or
   delete followed by navigation that re-focuses the Store tab shows the new state with no restart,
   with the real `StoreScreen`, real zone screen and real `useStore`, mocked only at `@/lib/store`.

Resulting Phase 1 scope for `/10x-plan`:

- **Database (Risk #1):** bootstrap `supabase/tests/` with pgTAP. Scenarios with hand-written expected
  name sequences: first zone up and last zone down are no-ops; middle moves; delete middle, then move
  across the gap; delete middle, then append; delete last, then append; append to an empty store;
  every scenario asserts unique positions and each surviving zone exactly once. Not contiguity.
- **Jest (Risk #2):** one or more `renderRouter` tests combining the real Store and zone screens:
  edit on the zone screen → back → the Store tab shows the change; reorder → switch away and back →
  the order is still the new one. No test for app resume.
- **Test-plan backport (for `/10x-test-plan`):** Risk #1 wording/guidance (drop "contiguous", layer →
  database test); Risk #2 Source (drop "already happened"; likelihood rationale is structural);
  §3 Phase 1 test types gain "database integration (pgTAP bootstrap)" and Phase 2 reuses that
  runner. The §3 change goes beyond the §2-only backport, so `/10x-test-plan` has to confirm it.
