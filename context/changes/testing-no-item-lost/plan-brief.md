# No Item Lost Tests — Plan Brief

> Full plan: `context/changes/testing-no-item-lost/plan.md`
> Research: `context/changes/testing-no-item-lost/research.md`

## What & Why

Rollout Phase 3 of the test plan, Risk #5: a product on a list must not go missing from the list view when its zone is
renamed, moved or deleted, or because of sorting. Losing an item is the failure this product exists to prevent, so each
kind of zone change needs a test that would notice it.

## Starting Point

Research found no defect, and earlier changes already test much of this risk. Still unproven: the stored items after a
rename, a move or a delete; the open list after a rename or a delete; and the grouping key, since a deliberately broken
grouping passes today's fixtures.

## Desired End State

Two new grouping cases, two new list-screen cases and one new database test file cover every kind of zone change. Each
has been seen to fail against a deliberate break. Test-plan §6.4 explains the pattern.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| "The foreign key is enough" | Test four delete cases, not one | The key covers only zones in use; an emptied zone can be deleted. | Research |
| Meaning of "moved" | Both: zone moved on the route, product moved to another zone | Either could affect what the list shows. | Research |
| Screen tests | Add two, beyond the planned unit + database | Only they show the view itself after a rename or delete. | Plan |
| Added product hidden when the reload fails | Separate change; recorded here as a known gap | It is missing behaviour, not caused by zones or sorting. | Plan |
| Assertions | Hand-written rows, never counts | A repeated item can hide a lost one. | Test plan |

## Scope

**In scope:**
- `__tests__/zone-groups-test.ts`, `__tests__/list-screen-test.tsx`
- `supabase/tests/list_items_zone_change_test.sql` (new)
- test-plan §6.4 and §6.6

**Out of scope:**
- app code, migrations and the PRD
- the fix for the known gap
- malformed saved copies (rollout Phase 4)
- an add at the same time as a zone delete

## Architecture / Approach

Each gap goes to the cheapest layer that shows it. pgTAP runs the zone changes in sequence and reads both lists back
after each. The unit cases feed grouping the mixed data the client can hold between loads. The screen tests leave an open
list, change the server's answer and come back.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. List view (Jest) | 2 grouping cases, 2 screen cases | A name missing from the outline pattern is silently ignored |
| 2. Database (pgTAP) | 7 steps, 13 assertions over two lists | Needs Docker and your approval to leave the sandbox |
| 3. Test plan | §6.4 pattern, known gap, phase note | None significant |

**Prerequisites:** Docker Desktop running for Phase 2.
**Estimated effort:** one session; about 5 minutes of agent work, not counting approvals or Docker image downloads.

## Open Risks & Assumptions

- The local database is assumed to match the migrations; the hosted project is not tested.
- If a new test fails against current code, that is a real defect: stop and report it, do not adjust the expectation.
- Until its own change lands, the known gap still contradicts the PRD.

## Success Criteria (Summary)

- Every kind of zone change has a test that names each item and its place.
- Every new test goes red when the behaviour it guards is broken.
- The next contributor can add a similar test from §6.4 alone.
