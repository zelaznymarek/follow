# Route-Order Integrity Tests — Plan Brief

> Full plan: `context/changes/testing-route-order-integrity/plan.md`
> Research: `context/changes/testing-route-order-integrity/research.md`

## What & Why

Rollout Phase 1 of the test plan protects the two High × High risks:
- **Risk #1:** zones come back in an order other than the shopper's route after an edit at the edges
  of the route.
- **Risk #2:** the Store tab shows an old route until the app restarts.

This change adds tests only. App behaviour does not change.

## Starting Point

- **Route order lives in Postgres.** An append trigger (max + 1), `move_zone` (swap with the nearest
  neighbour) and a deferrable unique position constraint enforce it, and deleting a zone leaves gaps.
  No test runs that SQL, and there is no `supabase/tests/`.
- **The Store tab reloads only when it gains focus** (`useStore` → `useFocusEffect`). No test checks
  what it shows after you come back from the zone screen.

## Desired End State

- **Database:** `npx supabase test db` runs a local pgTAP suite. It fails if appends, edge moves,
  moves across a gap, or appends after a delete put zones out of the edited order, or produce a
  duplicate or lost zone.
- **Jest:** `npm test` fails if the Store tab stops reloading when you return from the zone screen or
  switch back to its tab.
- **Docs:** the test plan's cookbook explains how to add more tests of both kinds.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
|----------|--------|------------------|--------|
| Layer for Risk #1 | pgTAP database test, bootstrapped here | The invariant lives in SQL; a Jest test would only mirror mocks | Research |
| What "intact route" means | Unique positions, each zone once, order as edited; gaps allowed | Deleting a zone leaves a gap by design, so asserting `1..n` would fail on correct behaviour | Research |
| Oracle | Expected name sequences written by hand per scenario | Deriving them from SQL or production code would make the test a tautology | Research |
| App-resume staleness | Not tested, recorded as a gap | It's missing behaviour, and this change makes no behaviour changes | Research (user) |
| Test users in SQL | `basejump-supabase_test_helpers` | Shorter scenario setup, and the rollout's Phase 2 access suite reuses it | Plan |
| Helper install | Copy 0.0.6 into `000-setup-tests-hooks.sql` and pin it | The documented dbdev install downloads from `api.database.dev` on every run | Plan |
| Tab-switch test | Real app tree with NativeTabs, plus a check that the screen wasn't remounted; fallback to a manual check on two devices | Tests the production layout; whether Jest can drive it is still unknown | Plan |
| Running database tests | Documented `npx supabase` commands, no npm script | `package.json` scripts change the EAS fingerprint | Plan |

## Scope

**In scope:**
- Local pgTAP runner with the copied helpers, plus a smoke file.
- 11 route-order scenarios.
- Push → back screen tests: rename, delete, reorder, offline.
- One tab-switch screen test, or the manual fallback.
- Test-plan §6.1–6.3 and the §4 note.

**Out of scope:**
- An app-resume or `AppState` refetch, and any app behaviour change.
- Access-contract tests (rollout Phase 2).
- Concurrency tests.
- The S-04 zone picker UI.
- npm scripts and CI (rollout Phase 5).
- Anything against the hosted project.

## Architecture / Approach

Ordering correctness is a database concern, and freshness is a client concern, so each gets its own
layer:
- **pgTAP:** runs as the signed-in owner (`authenticated` role), going through the same insert,
  `move_zone` and delete paths the app uses.
- **Jest:** renders the real screens and `useStore`, mocked only at `@/lib/store`. Each test changes
  the mocked server state before navigating back.

Every test phase ends with a deliberate break to prove the tests can fail:
- **Database:** a local-only `move_zone` that picks the neighbour at exactly ±1, and an append that
  uses `count + 1`.
- **Jest:** the focus effect replaced with a mount-only effect.

## Phases at a Glance

| Phase | What it delivers | Key risk |
|-------|------------------|----------|
| 1. Local pgTAP runner | `supabase start` / `test db` verified; pinned helpers; smoke file | CLI needs to run outside the sandbox (Docker, `~/.supabase`) |
| 2. Route-order suite | 11 scenarios with hand-written sequences | Expected values copied from SQL output instead of written by hand |
| 3. Push → back re-focus | `store-refocus-test.tsx` on the real Store stack | Mocks that make the test pass whatever the screen does |
| 4. Tab-switch re-focus | `store-tab-refocus-test.tsx`, or a manual check on two devices | NativeTabs may not send focus events, or may remount, under Jest |
| 5. Test plan update | §6.1–6.3 cookbook, app-resume gap, `/verify` | Docs drift from what shipped |

**Prerequisites:**
- Docker Desktop running (confirmed 2026-12-28).
- The user's permission to run `supabase` commands outside the sandbox.
- One approved network request to fetch helpers 0.0.6.

**Estimated effort:** ~2 sessions across 5 phases.

## Open Risks & Assumptions

- `supabase start` and `supabase test db` haven't been run on this machine yet. Phase 1 checks them
  first.
- The local-target flags of CLI 3.2.0 are assumed from the docs. Phase 1 confirms them with `--help`
  before any database command.
- Phase 4 might end as a manual check if Jest can't drive NativeTabs focus.

## Success Criteria (Summary)

- **Database:** breaking the nearest-neighbour rule or the max + 1 append rule in the local database
  turns the database suite red.
- **Jest:** removing the Store tab's focus reload turns the new screen tests red.
- **Docs:** a new contributor can add a route-order database test or a re-focus screen test from §6
  alone.
