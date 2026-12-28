# Database Access Contract Tests — Plan Brief

> Full plan: `context/changes/testing-db-access/plan.md`
> Research: `context/changes/testing-db-access/research.md`

## What & Why

This is rollout Phase 2 of the test plan. It covers Risk #3 (after a migration, the signed-in user
can't reach their own lists, store and zones, and the app shows an empty screen) and Risk #4 (another
account reads or changes my data, directly or through a function given my ids). Three pgTAP files prove
the access contract on a clean local database, so a migration that breaks it goes red before it's
pushed.

## Starting Point

Phase 1 left a working pgTAP runner (`supabase/tests/`, vendored basejump helpers 0.0.6) and a
route-order suite that runs only as owners of their own data. The access layers exist in the
migrations:
- RLS on `user_id`;
- explicit table and column grants;
- composite FKs;
- a trigger and `move_zone` that refuse what the caller can't see.

Nothing tests them. The only `anon` and grant checks were run once, by hand, against hosted.

## Desired End State

`npx supabase test db` runs three new files:
- a catalog file with exact privileges and a schema guard;
- an owner file covering the 12 app calls with returned rows, plus `anon` refused;
- a stranger file where B tries every path against A's rows and A's rows are checked intact afterwards.

Targeted breaks in the local database turn each file red. Test-plan §6.3 tells the next migration, and
S-04's products table, how to add their scenarios.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| -------- | ------ | ---------------- | ------ |
| Products (no table yet) | Schema-wide guard + §6.3 new-table rule | The guard goes red the moment S-04 adds a table without RLS or with `anon` exposure. | Plan |
| Behaviour vs. catalog | Behavioural scenarios + exact `table/column/function_privs_are` | Catches leaked grants no scenario exercises and names the role and object. | Plan |
| Refused writes | Any error (`throws_ok(sql, null, null, desc)`) + intact check | Robust to which layer refuses; the intact check is the proof of denial. | Plan |
| `ping()` for `anon` | Not asserted; guard exempts it | Keeps the suite about data access; the keep-alive run notices a dropped grant. | Plan |
| Owner assertions | Assert returned rows, never "no error" | A broken policy returns empty with no error; only row assertions catch it. | Research |
| Intact check for attach attempts | Read A's store contents via `service_role` | A can't see a row B attached to A's store, so re-reading as A would miss it. | Plan |
| Hosted | Not tested; archived grants query stays the manual check | Test plan §2 lists testing against hosted as an anti-pattern. | Research |

## Scope

**In scope:**
- `supabase/tests/access_catalog_test.sql`, `access_owner_test.sql`, `access_stranger_test.sql`
- deliberate-break proofs in the local database only
- test-plan §6.3 pattern and §6.6 notes

**Out of scope:**
- migrations and app code, incl. narrowing `shopping_lists` UPDATE
- products scenarios (S-04)
- `ping()`
- exact SQLSTATEs
- PostgREST behaviour (status codes, `.single()`, embedding)
- hosted checks
- CI wiring and npm scripts (rollout Phase 5)

## Architecture / Approach

There are three layers of assertion, one file each:
- the **catalog** says what each role is granted, and that no new object escapes RLS, `anon` or
  `security definer` review;
- the **owner** file proves those grants and policies let the app's calls return the right rows;
- the **stranger** file proves they keep B out, and pairs each refusal with A's data read back.

Expected values are written by hand from the migrations and `src/lib/`. Breaks go in as postgres inside
the test transaction and roll back.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| ----- | ---------------- | -------- |
| 1. Privilege contract and schema guard | Exact privileges + 4 schema-wide checks | Local image puts unexpected functions in `public` (investigate before exempting) |
| 2. Owner access and anon refusal (#3) | 12 app calls with returned rows; `anon` refused | pgTAP may not open DML-with-`returning` as a cursor (fallback: DML then `select`) |
| 3. Stranger isolation (#4) | 4 groups of B→A attempts, each with an intact check | Intact check done as A would miss B's rows in A's store |
| 4. Cookbook and test-plan notes | §6.3 pattern + new-table rule; §6.6 notes | Pattern too vague to follow without this plan |

**Prerequisites:** Docker Desktop running. The user's permission for each `supabase` command, which
runs outside the sandbox against the local stack only.
**Estimated effort:** ~1–2 sessions across 4 phases.

## Open Risks & Assumptions

- `throws_ok` with a null code is assumed to accept any error. Confirm on the first run.
- With "any error", a refusal that falls back to a weaker layer (e.g. FK instead of the zone trigger)
  stays green.
- The local stack's end state is assumed to match hosted. That isn't verified here (different
  privilege history).

## Success Criteria (Summary)

- A migration that drops a grant, breaks a policy, opens a table to `anon` or adds a definer function
  fails `npx supabase test db` locally.
- B can't read, change, delete or attach to A's rows or move A's zones, and A's data is proven intact
  after every attempt.
- The next table (products) ships with the same scenarios, guided by §6.3.
