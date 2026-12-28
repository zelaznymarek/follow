---
date: 2026-12-28T16:26:53+0100
researcher: Claude (claude-opus-5-5)
git_commit: de5d7c8
branch: test-plan
repository: follow
topic: "Ground rollout Phase 2 of the test plan: database access contract (Risks #3, #4)"
tags: [research, testing, pgtap, rls, grants, shopping-lists, stores, zones, move_zone, ping]
status: complete
last_updated: 2026-12-28
last_updated_by: Claude (claude-opus-5-5)
---

# Research: Ground rollout Phase 2: database access contract (Risks #3, #4)

**Date**: 2026-12-28T16:26:53+0100
**Researcher**: Claude (claude-opus-5-5)
**Git Commit**: de5d7c8
**Branch**: test-plan (`supabase/` and `src/lib/` have no uncommitted changes; the working-tree changes are in `.claude/`, `CLAUDE.md` and `context/foundation/test-plan.md`)
**Repository**: follow

## Research Question

From `context/changes/testing-db-access/change.md` and `context/foundation/test-plan.md` §2 (Risk Response Guidance rows #3 and #4):

- **#3**: Which rows and functions does the app actually use? Which grants and policies make them work for the owner? What does `anon` get? What would a broken migration look like from the app's side (an empty result or an error)?
- **#4**: For each table, which policy, column grant, trigger and foreign key stops user B from reading, changing, deleting or attaching to user A's rows? How do functions called with A's ids behave?
- **Runner**: What does the Phase 1 pgTAP runner already provide? What is missing for owner, stranger and anon scenarios?

## Summary

- **Scope.** The database has 3 tables (`shopping_lists`, `stores`, `zones`) and 4 functions. Two of the functions are callable (`ping`, `move_zone`) and two are trigger functions (`zones_set_position`, `shopping_lists_set_store`). This covers all 5 files in `supabase/migrations/`. There is **no products table yet**: no migration creates one and `src/lib/database.types.ts` has no such table. Products arrive with roadmap S-04, which is still `proposed` (`context/foundation/roadmap.md:49`). Risk #4's "products" can't be tested in this phase. The cookbook pattern has to carry it to S-04.
- **App contract (12 calls, plus the keep-alive).** `src/lib/shopping-lists.ts` makes 4 calls and `src/lib/store.ts` makes 8 (listed below). Measured against what each table grants, the app uses select, insert and delete on lists, but not update. It uses select, insert and update(name) on stores (no delete is granted). It uses select, insert, update(name), delete and `move_zone` on zones.
- **Two failure shapes for #3.** A migration that drops a **grant** makes the call fail with `42501`, and the app shows its error state (`src/lib/request.ts:48-53`). A migration that breaks a **policy** while RLS stays on returns zero rows. The app then shows "no store yet", an empty list, or "not found" (`src/lib/store.ts:42-56`, `src/lib/shopping-lists.ts:45-53`). Only tests that assert the returned rows catch the second shape.
- **What anon gets.** `anon` has no table privilege on any of the 3 tables. A select fails with `42501`, which PostgREST answers as 401 (archive research, see Historical Context). It doesn't return an empty result. The one deliberate `anon` grant is `execute` on `public.ping()`, which the keep-alive workflow calls with the publishable key. If that grant disappears, the free project pauses (Risk #6 territory).
- **Isolation layers per table.**
  - Every policy in all 3 tables is `(select auth.uid()) = user_id`, scoped `to authenticated`.
  - Column grants pin the `stores` and `zones` ownership columns.
  - Composite foreign keys `(store_id, user_id) → stores (id, user_id)` stop rows from attaching to another owner's store.
  - The `zones_set_position` trigger refuses a store the caller can't see, with `PT404`.
  - `move_zone` runs `security invoker`: it reads the zone under RLS and raises `PT404` for a zone it can't see.
  - Each scenario below says which layer is expected to refuse.
- **Runner.** The vendored helpers already give owner/stranger switching (`tests.authenticate_as`), `anon` (`tests.clear_authentication`), `service_role` and `tests.rls_enabled`. pgTAP's `table_privs_are`, `column_privs_are` and `function_privs_are` can pin the privilege set exactly (Context7 `/theory/pgtap`, checked 2026-12-28). Nothing new needs to be installed.
- **Not reachable from pgTAP.** Three things stay outside this layer:
  - PostgREST's translation: 401/404 status codes, `.single()` on zero rows, and resource embedding in `fetchStore`.
  - The hosted project's privilege history (it began with old default privileges).
  - Migrations applied incrementally to hosted, rather than all at once to a clean database.

## Detailed Findings

### 1. The app's database calls (Risk #3: what the owner must be able to do)

All 12 app calls go through `run` / `runUnique` (`src/lib/request.ts:70,83`). Row 13 is the keep-alive workflow, not the app. A grep for `.from(` / `.rpc(` across `src/` found no other call site.

| # | Call | SQL it becomes (as `authenticated`) | Source |
|---|------|-------------------------------------|--------|
| 1 | `fetchLists` | `select id, name, created_at from shopping_lists order by created_at desc, id desc` | `src/lib/shopping-lists.ts:30-43` |
| 2 | `fetchList(id)` | same columns `where id = …`, 0 or 1 row | `src/lib/shopping-lists.ts:46-53` |
| 3 | `createList(name)` | `insert (name) … returning id, name, created_at` (user_id and store_id filled by the database) | `src/lib/shopping-lists.ts:56-63` |
| 4 | `deleteList(id)` | `delete where id = …` | `src/lib/shopping-lists.ts:65-71` |
| 5 | `fetchStore` | `select id, name` from stores, embedding `zones(id, name, position)` ordered by position, 0 or 1 row | `src/lib/store.ts:43-56` |
| 6 | `fetchZone(id)` | `select id, name, position from zones where id = …` | `src/lib/store.ts:59-65` |
| 7 | `createStore(name)` | `insert (name) … returning id, name`; a second store raises `23505` → `duplicate` | `src/lib/store.ts:71-78` |
| 8 | `renameStore(id, name)` | `update set name … where id = … returning id, name` | `src/lib/store.ts:81-93` |
| 9 | `addZone(storeId, name)` | `insert (store_id, name) … returning id, name, position`; `23505` → `duplicate` | `src/lib/store.ts:99-111` |
| 10 | `renameZone(id, name)` | `update set name … where id = … returning …`; `23505` → `duplicate` | `src/lib/store.ts:114-127` |
| 11 | `deleteZone(id)` | `delete where id = …` | `src/lib/store.ts:129-135` |
| 12 | `moveZone(id, dir)` | `select public.move_zone(id, dir)` | `src/lib/store.ts:141-147` |
| 13 | keep-alive (not the app) | `select public.ping()` as `anon` | `.github/workflows/supabase-keep-alive.yml:3,22` |

Notes for the contract:

- **Inserts and updates read their result back** (`.select(…).single()`). A `returning` clause needs SELECT privilege, and the select policy must let the new row through. An owner insert test therefore needs to read the returned columns. Checking only that the row exists afterwards isn't enough.
- **The app never updates `shopping_lists`.** `authenticated` still holds table-wide UPDATE on it (`supabase/migrations/20261120204123_create_shopping_lists.sql:39`). It's a known follow-up that the next lists migration narrows this to column grants (archive `2026-11-21-store-and-zones/reviews/impl-review.md:93-95`).
- **Store deletion isn't part of the contract.** There's no delete policy and no delete grant (`supabase/migrations/20261121120000_create_store_and_zones.sql:39-40`). An owner `delete from stores` should fail with `42501`. That's a deliberate refusal, not an outage.

### 2. Grants, policies and default privileges (Risk #3: what a migration can break)

**`shopping_lists`** (`…20261120204123_create_shopping_lists.sql`):
- RLS enabled (`:16`). Four policies, one per command, all `to authenticated`, all `(select auth.uid()) = user_id`. Update has both `using` and `with check` (`:18-37`).
- Grants: `select, insert, update, delete` to `authenticated` (`:39`). `anon`'s grants are revoked (`…20261120205749_revoke_anon_shopping_lists.sql:5`). `truncate, references, trigger` are revoked from `authenticated`, and `service_role` gets `all` (`…20261120211932_tighten_default_privileges.sql:17-18`).
- `store_id` was added later with composite FK `(store_id, user_id) → stores (id, user_id) on delete set null (store_id)` (`…20261121120000_create_store_and_zones.sql:184-187`). The trigger `shopping_lists_set_store` (`security invoker`) fills `store_id` from the caller's store (`:191-210`).

**`stores`** (`…20261121120000_create_store_and_zones.sql`):
- RLS enabled (`:21`). Select, insert and update policies exist, and there's no delete policy (`:23-39`).
- Grants: `select, insert, update` to `authenticated` (`:40`). Table-wide update is then narrowed to `update (name)` (`…20261121130000_harden_store_and_zones.sql:7-8`). `unique (user_id)` means one store per user (`:14`). `unique (id, user_id)` is the target of the composite FKs (`:16`).

**`zones`**:
- RLS enabled (`…20261121120000…:64`). Four policies, all on `user_id` (`:66-85`).
- Grants: `select, insert, update, delete` to `authenticated` (`:87`). Update is then narrowed to `update (name, position)` (`…20261121130000…:10-11`).
- Composite FK to `stores (id, user_id)` (`…20261121120000…:53`). The per-store case-insensitive unique name index is at `:62`.

**Functions**:
- `ping()`: `security invoker`. Execute is revoked from `public` and granted to `anon, authenticated` (`…20261120204123…:42-53`).
- `move_zone(uuid, text)`: `security invoker`. Execute is revoked from `public` and granted to `authenticated` only (`…20261121130000…:41-103`).
- `zones_set_position()` and `shopping_lists_set_store()`: trigger functions. Execute is revoked from `public` with no grant (`…20261121130000…:15-38`, `…20261121120000…:206`). Phase 1's suite inserts zones as `authenticated` and passes, so a trigger fires without the caller holding EXECUTE (`supabase/tests/zones_route_order_test.sql`, 22 assertions green per Phase 1).

**Default privileges**: `…20261120211932_tighten_default_privileges.sql:7-14` revokes table, sequence and function defaults from `anon, authenticated` for role `postgres` in schema `public`. The comment at `:4-5` notes that Postgres still gives `PUBLIC` execute on new functions, so every function migration needs its own `revoke … from public`. What a future migration can get wrong:
- forget a grant → `42501` error;
- forget `revoke … from public` → `anon` can execute;
- drop or replace a policy → empty results;
- forget `enable row level security` → no isolation at all.

**What the app shows per failure shape** (`src/lib/request.ts:45-58`):
- `status 0` or a timeout → `offline`;
- any `response.error` → `error`, except `23505` under `runUnique` → `duplicate`;
- zero rows with no error → `ok`.

So the empty case reaches the screens as data:
- `fetchStore` → `null` → Store tab shows "no store yet" (`src/app/(app)/store/name.tsx:40`);
- `fetchLists` → `[]`;
- `fetchList` / `fetchZone` → `null` (`src/lib/shopping-lists.ts:45`, `src/lib/store.ts:58`).

This is the "empty screen rather than an error" from Risk #3.

### 3. Cross-owner paths (Risk #4: which layer refuses B)

All findings below assume B is signed in (`authenticated`, `auth.uid()` = B) and knows A's ids. The expected outcome comes from reading the migrations. The error codes in rows marked † follow from Postgres's insert order (BEFORE triggers, then RLS `with check`, then constraints). The plan's tests should confirm them rather than take them from this table.

| Path | Expected outcome for B | Refusing layer | A's row intact? (check needed) |
|------|------------------------|----------------|--------------------------------|
| select A's list / store / zone by id | 0 rows, no error | select policy | yes: re-read as A |
| update A's list name / store name / zone name | 0 rows updated, no error | update policy `using` | yes: A still sees the old name |
| delete A's list / zone | 0 rows deleted, no error | delete policy | yes: A still sees the row |
| delete A's store | `42501` | no delete grant (as for the owner) | yes |
| insert a list / store / zone with `user_id` = A | `42501` (new row violates RLS) † | insert policy `with check` | yes: A's store count stays 1 |
| insert a zone with `store_id` = A's store | `PT404` (Store not found) † | `zones_set_position` trigger (`…20261121130000…:22-27`); FK `23503` would back it up | yes: A's route unchanged |
| insert a list with `store_id` = A's store | `23503` † | composite FK `(store_id, user_id)` | yes: A's store unaffected |
| update own list `set store_id` = A's store | `23503` | composite FK | yes |
| update own list `set user_id` = A | `42501` † | update policy `with check` | yes: A's list count unchanged |
| update own zone/store `store_id`, `user_id` or `id` | `42501` permission denied for column | column grants (`…20261121130000…:7-11`) | n/a (own row) |
| `move_zone(A's zone, 'up'/'down')` | `PT404` (Zone not found) | `security invoker` read under RLS (`…20261121130000…:58-63`) | yes: A's route unchanged |
| case-insensitive duplicate of A's zone name | no conflict (index is per store, and B can't insert into A's store) | `zones_store_id_name_key` (`…20261121120000…:62`) + trigger | n/a |

Things to watch:
- **Empty isn't proof.** Every "0 rows, no error" row above looks exactly like "A's row doesn't exist". The paired check (authenticate as A and read the row back) is the proof. `tests.authenticate_as_service_role()` (`supabase/tests/000-setup-tests-hooks.sql:234-240`) reads past RLS, but re-reading as A also proves that A's own access survived.
- **`move_zone` depends on `security invoker`.** If a later migration switches it to `security definer`, the RLS read at `:58-63` would see every account's zones. B could then reorder A's route. The behavioural B→A test catches this. A catalog check (pgTAP `is_definer` / `isnt_definer`) would also catch it, without depending on how the function body is written.
- **Owner-only weak spot (not cross-account).** The `position` column grant lets an owner write any non-duplicate position directly (Phase 1 research, finding 3). It's within the owner's own store, so it isn't a #4 hole. Phase 1 already recorded it as a note.

### 4. What the Phase 1 runner gives this phase

From `supabase/tests/000-setup-tests-hooks.sql` (vendored basejump 0.0.6) and test-plan §6.3:

- `tests.create_supabase_user(id)` (`:79`). `tests.authenticate_as(id)` sets `role = authenticated` and the JWT `sub` claim, both transaction-local (`:188-220`). `tests.authenticate_as_service_role()` is at `:234`. `tests.clear_authentication()` switches to `anon` (`:258-264`).
- `tests.rls_enabled('public')` asserts that no table in the schema has RLS off. `tests.rls_enabled('public', '<table>')` does it per table (`:282-329`). The schema-wide form counts every `pg_class` entry that has a row type. A future view in `public` would make it fail, because views have no RLS. That's worth knowing before relying on it.
- The `tests` schema is usable by `anon`, `authenticated` and `service_role` (`:44-55`). Switching between users and `anon` in one file therefore works, as `001_test_helpers_test.sql:7-14` and the 9 users in `zones_route_order_test.sql` show.
- pgTAP lives in schema `extensions` (`000-…:31`). Its privilege assertions (`table_privs_are`, `column_privs_are`, `function_privs_are`) check the **exact** privilege set and report extra or missing privileges (Context7 `/theory/pgtap`, checked 2026-12-28). A missing grant (#3) and a leaked grant (`anon`, `PUBLIC`) both fail them.
- File rules (§6.3):
  - a `<topic>_test.sql` name;
  - `begin; select plan(n); … finish(); rollback;`;
  - one store per user (`…20261121120000…:14`), so each owner scenario needs its own user;
  - the Supabase CLI runs outside the sandbox only, and only with the user's permission;
  - local stack only, never `--remote` / `--linked`.

### 5. What this layer can't prove

- **PostgREST behaviour.** pgTAP runs SQL inside one transaction. It doesn't exercise any of these:
  - the HTTP status mapping (`42501` → 401 for `anon`, `PT404` → 404);
  - `.single()` turning zero rows into an error (`renameStore`, `renameZone`);
  - the `stores → zones` embedding in `fetchStore`. A SQL join under RLS is the nearest equivalent. Embedding also depends on PostgREST detecting the composite FK at `…20261121120000…:53`.
- **Hosted parity.** The hosted project applied migrations one by one on top of Supabase's *old* default privileges. The archive records `anon` receiving grants on `shopping_lists` before `20261120205749` revoked them. A local `supabase start` applies all 5 migrations to a clean database with the local image's defaults. The end state should match, because every grant is explicit and the revokes cover the old auto-grants. The local suite can't confirm that, though. The archived SQL-editor grants query (archive `2026-11-21-store-and-zones/plan.md:170`) is the manual hosted check. Per §2, running tests against the hosted project is an anti-pattern.
- **Products.** There's no table to test (see Summary).

## Code References

- `supabase/migrations/20261120204123_create_shopping_lists.sql:4-39` — lists table, RLS, 4 policies, grants
- `supabase/migrations/20261120204123_create_shopping_lists.sql:42-53` — `ping()` and its `anon` grant
- `supabase/migrations/20261120205749_revoke_anon_shopping_lists.sql:5` — `anon` revoked on lists
- `supabase/migrations/20261120211932_tighten_default_privileges.sql:4-18` — default privileges; the `PUBLIC` execute note
- `supabase/migrations/20261121120000_create_store_and_zones.sql:8-41` — stores, policies, no delete
- `supabase/migrations/20261121120000_create_store_and_zones.sql:45-88` — zones, composite FK, unique name index, policies
- `supabase/migrations/20261121120000_create_store_and_zones.sql:184-210` — `shopping_lists.store_id` FK and `shopping_lists_set_store`
- `supabase/migrations/20261121130000_harden_store_and_zones.sql:7-11` — column update grants
- `supabase/migrations/20261121130000_harden_store_and_zones.sql:15-38` — `zones_set_position` refuses an invisible store (`PT404`)
- `supabase/migrations/20261121130000_harden_store_and_zones.sql:41-103` — current `move_zone`, `security invoker`, `PT404`
- `src/lib/shopping-lists.ts:30-71`, `src/lib/store.ts:43-147` — the 12 app calls
- `src/lib/request.ts:45-58` — how errors, empty results and timeouts map to `ok` / `error` / `offline` / `duplicate`
- `.github/workflows/supabase-keep-alive.yml:22` — `anon` calls `rpc/ping`
- `supabase/tests/000-setup-tests-hooks.sql:188-329` — role switching and `rls_enabled`
- `supabase/tests/001_test_helpers_test.sql`, `supabase/tests/zones_route_order_test.sql` — the file shape to copy

## Architecture Insights

- **RLS is one layer of several.** Table grants decide error vs. no error. Policies decide which rows. Column grants pin ownership columns. Composite FKs stop cross-owner attachment, even if a policy were wrong. The trigger and `move_zone` refuse invisible parents with `PT404`. A useful suite names which layer each assertion pins, so a red test points at the broken layer.
- **Every function is `security invoker`** (4 of 4). Isolation through functions therefore reduces to RLS, as long as that stays true. A `security definer` function added later would need its own ownership checks and tests.
- **Grants are explicit by project rule** (CLAUDE.md: every table grants explicitly, every function revokes from `public`). An exact privilege assertion per table and function turns that rule into a test. A catalog query over `pg_proc` / `pg_class` in `public` (every function: no `PUBLIC`/`anon` execute except `ping`; every table: RLS on, no `anon` privilege) also covers objects that future migrations add without anyone listing them.

## Historical Context (from prior changes)

- `context/archive/2026-11-20-shopping-lists/research.md:230-231`: after the first lists migration, hosted `anon` got `200 []` on `GET /rest/v1/shopping_lists`, and only RLS stopped an anonymous insert. After the revoke it got `401 permission denied`. Supported by `20261120205749` and still true: `anon` holds no grant on lists today.
- `context/archive/2026-11-20-shopping-lists/reviews/impl-review-phase-1.md:42-56`: the hosted project still applied old default privileges, which were fixed by `20261120211932` (Fix A). Supported. The `PUBLIC` execute caveat from the same fix is still current (`…20261120211932…:4-5`).
- `context/archive/2026-11-21-store-and-zones/plan.md:164,170`: anon REST checks (401 on `stores`/`zones`, `move_zone` refused) and the SQL-editor grants query were run once, by hand, against hosted. They aren't automated. Supported. This phase automates the local equivalent.
- `context/archive/2026-11-21-store-and-zones/reviews/impl-review-phase-1.md:42`: table-wide UPDATE on `stores`/`zones` let a client write ownership columns and arbitrary positions. Fixed by the column grants in `20261121130000:7-11`. The `position` part remains by design (needed by `move_zone`).
- `context/archive/2026-11-21-store-and-zones/reviews/impl-review.md:93-95`: table-wide UPDATE on `shopping_lists` (incl. `store_id`). It isn't a cross-account hole, because of RLS plus the composite FK. A follow-up is recorded for the next lists migration. Still open: no later migration touches `shopping_lists`.
- `context/changes/testing-route-order-integrity/plan.md:86-87`: Phase 1 explicitly handed owner access, stranger isolation, `anon` denial and the `position` column-grant note to this phase.

## Related Research

- `context/changes/testing-route-order-integrity/research.md` — the runner and the route-order owner paths
- `context/archive/2026-11-20-shopping-lists/research.md` — the grant-default history
- `context/archive/2026-11-21-store-and-zones/research.md` — the store/zones data model

## Open Questions

These are plan decisions, not missing evidence:

1. **Products (#4).** Defer to S-04 with a cookbook rule ("every new table ships owner, stranger and anon scenarios"), or add a catalog guard now that fails when a new `public` table lacks RLS or grants `anon`? The guard covers products as soon as S-04 lands.
2. **Behaviour vs. catalog.** Behavioural scenarios (owner CRUD, B→A with an intact check, `anon` refused) prove the risks as stated. Exact privilege assertions (`table_privs_are` / `column_privs_are` / `function_privs_are`) and a schema-wide guard catch grants nobody wrote a scenario for. Which mix should the plan use?
3. **Error-code precision.** Should denied writes assert the exact SQLSTATE (`42501`, `PT404`, `23503`), which pins the refusing layer and goes red if a layer changes, or accept any error plus the intact check? The † rows in finding 3 need confirming either way.
4. **`ping` for `anon`.** It's the one intended `anon` grant and keeps the free project awake (Risk #6). Should it be part of this contract, so "anon gets nothing" reads "anon gets only `ping()`"?
5. **Hosted parity.** Is the archived manual grants query enough, or should the plan add a read-only, catalog-only check against hosted? That would need the user's approval and breaks the §2 "local only" guidance, so the default is no.
