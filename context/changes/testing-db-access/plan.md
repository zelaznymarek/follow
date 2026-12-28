# Database Access Contract Tests Implementation Plan

## Overview

Rollout Phase 2 of `context/foundation/test-plan.md`. This change adds tests only. It changes no
migration and no app code. Three pgTAP files extend the Phase 1 runner (`supabase/tests/`) and prove,
on a clean local database with every migration applied:

- **Risk #3:** the owner can do what each of the app's 12 database calls needs, and gets the expected
  rows back. `anon` is refused on every table and on `move_zone`.
- **Risk #4:** user B can't read, change, delete or attach to user A's lists, store or zones, either
  directly or through `move_zone` called with A's ids. Every refused write is paired with a check that
  A's rows are intact.
- **Future tables and functions** (products arrive with S-04) fail a schema-wide guard if they skip RLS,
  grant anything to `anon`, or run `security definer` without being reviewed.

## Current State Analysis

- **The app's surface** (research finding 1):
  - 3 tables and 2 callable functions;
  - 12 calls, in `src/lib/shopping-lists.ts:30-71` and `src/lib/store.ts:43-147`;
  - the keep-alive calls `ping()` as `anon` (`.github/workflows/supabase-keep-alive.yml:22`).
- **Access layers** (research findings 2–3):
  - Policies: every policy is `(select auth.uid()) = user_id`, scoped `to authenticated`.
  - Table grants: lists `select, insert, update, delete`; stores `select, insert`; zones
    `select, insert, delete`.
  - Column update grants: `stores (name)` and `zones (name, position)`
    (`supabase/migrations/20261121130000_harden_store_and_zones.sql:7-11`).
  - Composite FKs `(store_id, user_id) → stores (id, user_id)`.
  - `zones_set_position` refuses a store the caller can't see (`PT404`).
  - `move_zone` is `security invoker` and raises `PT404` for a zone it can't see.
  - There is no store delete grant or policy, so deleting a store is refused by design.
- **Two failure shapes** (research finding 2):
  - A dropped grant → `42501` → the app shows an error.
  - A broken policy → zero rows → the app shows "no store yet", an empty list or "not found"
    (`src/lib/request.ts:45-58`).
- **No test covers access today.** Phase 1's suites run only as owners of their own data
  (`supabase/tests/zones_route_order_test.sql`, `001_test_helpers_test.sql`). The only `anon` and grant
  checks were run once, by hand, against hosted (archive `2026-11-21-store-and-zones/plan.md:164,170`).
- **No products table exists yet.** Products arrive with roadmap S-04, which is `proposed`
  (`context/foundation/roadmap.md:49`).

## Desired End State

- `npx supabase test db` against the local stack runs three new files, and they pass:
  - `access_catalog_test.sql` — exact privileges per role on the current tables, their key columns and
    the non-`ping` functions. It also holds a schema-wide guard: RLS on every table in `public`; no
    privilege for `anon` or `PUBLIC` on any relation in `public`; no function in `public` executable by
    `anon` except `ping`; no `security definer` function in `public`.
  - `access_owner_test.sql` — one owner exercises the SQL behind each of the 12 app calls, with the
    returned rows asserted. Store delete is refused and the store stays. `anon` select, insert and
    `move_zone` each raise an error, and the owner's route is unchanged afterwards.
  - `access_stranger_test.sql` — B attempts every cross-owner path from research finding 3 against A's
    rows (fixed ids). Each group of attempts ends with an intact check of A's data.
- Deliberate breaks in the local database (a policy set to `using (true)` or `using (false)`, a revoked
  or added grant, `move_zone` made `security definer`, RLS disabled) each turn the matching file red.
- `context/foundation/test-plan.md` §6.3 describes the owner/stranger/anon pattern and the new-table
  rule, and §6.6 records the Phase 2 notes and gaps.

### Key Discoveries:

- **The helpers already switch roles** (`supabase/tests/000-setup-tests-hooks.sql`):
  - `tests.authenticate_as(id)` (role `authenticated` and the JWT `sub`), `:188-220`;
  - `tests.clear_authentication()` (role `anon`), `:258-264`;
  - `tests.authenticate_as_service_role()` (reads past RLS), `:234-240`.
  - The `tests` schema is granted to `anon`, `authenticated` and `service_role` (`:44-55`).
- **pgTAP privilege functions check the exact set.** `table_privs_are`, `column_privs_are` and
  `function_privs_are` report extra and missing privileges (Context7 `/theory/pgtap`, checked
  2026-12-28). `table_privs_are` sees table-level grants only. On `stores` and `zones`, UPDATE therefore
  shows up through `column_privs_are`, not `table_privs_are`. `column_privs_are` also counts table-level
  grants (e.g. SELECT, INSERT).
- **One store per user** (`…20261121120000_create_store_and_zones.sql:14`). The owner file therefore
  needs exactly one owner, and the stranger file one user per side.
- **No `anon` grant remains on any table** (`…20261120205749_revoke_anon_shopping_lists.sql:5`, store and
  zones migrations grant `authenticated` only). An `anon` select is expected to error, not return empty.
- **The Supabase CLI runs outside the sandbox only.** Each `supabase` command needs the user's
  permission, and runs against the local stack only (test-plan §6.3).

## What We're NOT Doing

- **No migration or app changes.** That includes narrowing `shopping_lists` to column grants, which is
  the known follow-up for the next lists migration
  (archive `2026-11-21-store-and-zones/reviews/impl-review.md:93-95`).
- **No `ping()` assertions** (user decision). The schema guard exempts `ping` from the
  "no `anon` execute" rule but doesn't require the grant. A dropped `ping` grant is noticed by the
  keep-alive run.
- **No exact SQLSTATE on refused writes** (user decision). Refusals assert "some error", and the
  intact check that follows is the proof. If a stronger layer disappears while a weaker one still
  refuses (e.g. the `zones_set_position` store check goes and the composite FK refuses instead), this
  suite stays green. The catalog file catches grant and definer drift, but not trigger-body changes.
- **No products scenarios.** There is no table yet. The guard covers products' RLS, `anon` exposure
  and definer status as soon as S-04 adds them. The behavioural owner/stranger scenarios for products
  are S-04's job, under the §6.3 rule.
- **Nothing PostgREST-level.** No tests for HTTP status mapping, `.single()` on zero rows or `fetchStore`
  embedding (research finding 5).
- **Nothing against hosted.** No `--remote` or `--linked`, and no catalog query against the hosted
  project. The archived SQL-editor grants query stays the manual hosted check.
- **No route-order assertions** beyond "the move happened". Ordering is Phase 1's suite.
- **No CI wiring and no npm scripts.** Those are rollout Phase 5. `package.json` scripts are part of the
  EAS fingerprint (CLAUDE.md).

## Implementation Approach

Work runs in this order:
1. The catalog contract, which is cheapest and names the broken layer directly.
2. The owner scenarios (#3).
3. The stranger scenarios (#4).
4. Documentation.

Expected values are written by hand from the migrations and the app's data modules. They never come
from catalog or query output, which would be the oracle problem. Each test phase ends with deliberate
breaks. Each break goes in as postgres right after `select plan(n);`, inside the file's transaction,
so the final `rollback` undoes it. Remove it from the file afterwards (`git checkout -- <file>`), and
never commit it.

## Critical Implementation Details

- **Assert "any error" with explicit nulls.** Use `throws_ok(<sql>, null, null, '<description>')`. The
  two-argument form `throws_ok(<sql>, '<text>')` treats the text as an expected error code or message,
  not a description. Confirm on the first run that a null code accepts any error.
- **Check attach attempts through `service_role`.** Suppose B manages to attach a zone or list owned by
  B to A's store. A can't see that row under RLS, so re-reading as A would still pass. For the attach
  group, read A's store contents with `tests.authenticate_as_service_role()`:
  - every zone where `store_id` = A's store;
  - every list where `store_id` = A's store.
  For read, update and delete attempts, re-read as A, which also proves A's own access survived.
- **Give A's rows fixed ids.** Under RLS, B can't look up A's ids. Insert A's store, zones and list with
  literal UUIDs (`authenticated` holds table-level INSERT, so `id` is insertable). B's own rows get
  fixed ids too, for the attach attempts on B's own list, zone and store.
- **`now()` is fixed inside a transaction.** Lists created in one file share `created_at`, so
  `fetchLists`' `order by created_at desc, id desc` reduces to random UUID order. Compare lists as a
  set (`set_eq`), not as an ordered result.
- **Assert on `returning`.** The app reads back every insert and update (`.select(…).single()`), and
  `returning` needs the select policy too. Prefer `results_eq` / `is_empty` over the DML with
  `returning`. pgTAP opens the query as a cursor, and Postgres allows that for DML with `returning`.
  Confirm this on the first run. If it doesn't work, run the DML as a plain statement and assert
  with a `select` right after it.

## Phase 1: Privilege contract and schema guard

### Overview

A catalog-only file that pins exactly what each role may do on today's objects. Its schema-wide guard
fails on any future object in `public` that skips RLS, is open to `anon`, or runs `security definer`.

### Changes Required:

#### 1. Catalog suite

**File**: `supabase/tests/access_catalog_test.sql`

**Intent**: Turn the CLAUDE.md grant rules into assertions. A dropped grant (#3) or a leaked grant or
definer function (#4) fails here, and the failure names the object and the role.

**Contract**: `begin; select plan(n); … select * from finish(); rollback;`. It runs as postgres
throughout and creates no users. The expected sets are written by hand from the migrations (research
finding 2):

- **`table_privs_are`, role `anon`:** `[]` on `shopping_lists`, `stores` and `zones`.
- **`table_privs_are`, role `authenticated`:**
  - `shopping_lists`: `SELECT, INSERT, UPDATE, DELETE`;
  - `stores`: `SELECT, INSERT`;
  - `zones`: `SELECT, INSERT, DELETE`.
- **`column_privs_are`, role `authenticated`:** the ownership columns are not updatable, and only the
  named columns are:
  - `stores.id`, `stores.user_id`: `SELECT, INSERT`;
  - `stores.name`: `SELECT, INSERT, UPDATE`;
  - `zones.id`, `zones.store_id`, `zones.user_id`: `SELECT, INSERT`;
  - `zones.name`, `zones.position`: `SELECT, INSERT, UPDATE`.
- **`function_privs_are`:**
  - `move_zone(uuid, text)`: `anon` `[]`, `authenticated` `[EXECUTE]`;
  - `zones_set_position()` and `shopping_lists_set_store()`: `anon` `[]`, `authenticated` `[]`.
- **Schema guard.** Each check is one `is_empty` over a catalog query that lists the offending object
  names, so a failure prints them:
  - tables in `public` (relkind `r`, `p`) with RLS disabled;
  - relations in `public` (tables, views, materialized views, sequences) where `anon` or `PUBLIC`
    holds any privilege;
  - functions in `public` that `anon` can execute, other than `ping`. Exclude extension-owned
    functions (`pg_depend` `deptype = 'e'`). `anon` inherits `PUBLIC`, so this also catches a missing
    `revoke … from public`;
  - functions in `public` with `prosecdef` (`security definer`). The allow-list is empty today. A
    future definer function must be added to it explicitly, together with its own stranger scenario.
- If the first run turns up an unexpected offender (for example, a function the local image puts in
  `public`), investigate it before exempting it. Record each exemption in a comment with its reason.

### Success Criteria:

#### Automated Verification:

- `npx supabase test db` (local stack, run outside the sandbox with permission) passes and reports `access_catalog_test.sql`
- Deliberate breaks (local database only), each run separately: `grant select on public.stores to anon`, `create function public.leak() returns int language sql as 'select 1'` with no revoke, `alter function public.move_zone(uuid, text) security definer`, and `alter table public.zones disable row level security` each make `access_catalog_test.sql` fail; after removing the break, the suite passes
- `git diff --exit-code supabase/migrations package.json src` shows no change

#### Manual Verification:

- Each expected privilege set in the file matches the grants re-derived by hand from the five migration files (not from catalog output)

**Implementation Note**: Pause after this phase for the human to confirm the manual check before Phase 2.

---

## Phase 2: Owner access and anon refusal (Risk #3)

### Overview

One owner runs the SQL behind each of the app's 12 calls and checks the rows that come back. `anon` is
refused, and the owner's data is unchanged afterwards.

### Changes Required:

#### 1. Owner suite

**File**: `supabase/tests/access_owner_test.sql`

**Intent**: Prove the owner can create, read, update and delete their own lists, store and zones, and
can call `move_zone`, with the returned rows asserted. Asserting rows rather than "no error" means a
broken policy (empty result) fails the same way as a dropped grant (error).

**Contract**: `begin … rollback`. Create users `owner` and nothing else (`anon` needs no user). One
assertion or more per app call, each description naming the call (e.g.
`'createStore: insert returns the new store name'`):

| App call | Statement (as `owner`) | Asserted |
|----------|------------------------|----------|
| `createStore` | `insert into stores (name) … returning name` | returns `Corner shop`; `user_id` is the owner's uid |
| `addZone` ×3 | `insert into zones (store_id, name) … returning name` | each returns its name (Dairy, Bakery, Produce) |
| `fetchStore` | stores joined to zones, ordered by position | rows (`Corner shop`, Dairy), (`Corner shop`, Bakery), (`Corner shop`, Produce) |
| `fetchZone` | `select id, name, position from zones where id = <Bakery>` | one row, name Bakery |
| `renameStore` | `update stores set name = 'Market' … returning name` | returns `Market` |
| `renameZone` | `update zones set name = 'Bread' where id = <Bakery> returning name` | returns `Bread` |
| `moveZone` | `move_zone(<Produce>, 'up')`, then read names by position | Dairy, Produce, Bread |
| `deleteZone` | `delete from zones where id = <Bread> returning name` | returns `Bread`; names read back Dairy, Produce |
| `createList` ×2 | `insert into shopping_lists (name) … returning name, store_id` | returns `Weekly` / null name, each with `store_id` = the owner's store |
| `fetchLists` | `select name from shopping_lists` | set equals {`Weekly`, null} |
| `fetchList` | `select … where id = <Weekly>` | one row, `Weekly` |
| `deleteList` | `delete … where id = <Weekly> returning name` | returns `Weekly`; set read back = {null} |

- **Store delete is refused by design.** `delete from stores` throws (any error), and the store still
  reads back as `Market`.
- **`anon`** (after `tests.clear_authentication()`):
  - `select` on each of the three tables throws;
  - `insert` into each of the three tables throws;
  - `move_zone(<Dairy>, 'down')` throws.
  - Then `tests.authenticate_as('owner')` and assert the route still reads Dairy, Produce and the store
    `Market`.
- Use fixed UUIDs for the zones and lists the later statements address, or look them up by name under
  the owner. Both are fine. Pick whichever keeps the file readable.

### Success Criteria:

#### Automated Verification:

- `npx supabase test db` passes and reports every owner and `anon` assertion by its description
- Deliberate breaks (local database only), each run separately: `alter policy "Users can view their own store" on public.stores using (false)` (empty shape), `revoke select on public.zones from authenticated` (error shape), and `grant select on public.shopping_lists to anon` each make `access_owner_test.sql` fail; after removing the break, the suite passes
- `git diff --exit-code supabase/migrations package.json src` shows no change

#### Manual Verification:

- Every row of research finding 1 (calls 1–12) has at least one assertion in the file, and each expected value matches the statement written above it

**Implementation Note**: Pause after this phase for the human to confirm the manual check before Phase 3.

---

## Phase 3: Stranger isolation (Risk #4)

### Overview

B attacks A's rows on every path from research finding 3. B gets either no rows or an error, and A's
data is then checked intact.

### Changes Required:

#### 1. Stranger suite

**File**: `supabase/tests/access_stranger_test.sql`

**Intent**: Prove that RLS, column grants, the composite FKs, the zone trigger and `move_zone` keep one
account out of another's data. Every refusal is followed by a check that A's data is unchanged, because
an empty result alone is not proof of denial.

**Contract**: `begin … rollback`. Users `shopper` (A) and `stranger` (B).

- **Setup.** As `shopper`, insert with fixed ids: store `Corner shop`; zones Dairy, Bakery, Produce (in
  that order); list `Weekly`. As `stranger`, insert with fixed ids: store `Other shop`; zone `Frozen`;
  list `Mine`.
- **Group 1 — reads** (as `stranger`):
  - selecting A's list, store or zone by id is empty (3 assertions);
  - selecting all names from each table returns only B's rows (`Mine`, `Other shop`, `Frozen`).
- **Group 2 — changes and deletes** (as `stranger`):
  - renaming A's list, store or zone with `returning` is empty;
  - deleting A's list or zone with `returning` is empty;
  - deleting A's store throws.
  - Intact check, as `shopper`: the list reads `Weekly`, the store reads `Corner shop`, and the route
    reads Dairy, Bakery, Produce.
- **Group 3 — attach and ownership** (as `stranger`; each throws):
  - insert a list, store or zone with `user_id` = A's uid;
  - insert a zone with `store_id` = A's store;
  - insert a list with `store_id` = A's store;
  - update B's own list, setting `store_id` = A's store;
  - update B's own list, setting `user_id` = A's uid;
  - update B's own zone, setting `store_id` = A's store;
  - update B's own store, setting `user_id` = A's uid.
  - Intact check, via `tests.authenticate_as_service_role()`:
    - A's uid owns exactly one store;
    - the zones with `store_id` = A's store are exactly Dairy, Bakery, Produce;
    - the lists with `store_id` = A's store are exactly `Weekly`;
    - B's list `Mine` still has `user_id` = B and `store_id` = B's store.
- **Group 4 — functions** (as `stranger`):
  - `move_zone(<A's Bakery>, 'up')` throws;
  - `move_zone(<A's Bakery>, 'down')` throws.
  - Intact check, as `shopper`: the route reads Dairy, Bakery, Produce.
- Descriptions name the group and path, e.g.
  `'stranger: move_zone on shopper zone (up) is refused'` and
  `'stranger group 4: shopper route intact'`.

### Success Criteria:

#### Automated Verification:

- `npx supabase test db` passes and reports every group's refusal and intact assertions
- Deliberate breaks (local database only), each run separately: `alter policy "Users can view their own zones" on public.zones using (true)` fails Group 1; `alter policy "Users can delete their own lists" on public.shopping_lists using (true)` fails Group 2's intact check; `alter function public.move_zone(uuid, text) security definer` fails Group 4 (refusal and intact check); after removing each break, the suite passes
- `git diff --exit-code supabase/migrations package.json src` shows no change

#### Manual Verification:

- Every path in research finding 3's table except the two `n/a` rows has a scenario in the file, and every group ends with an intact check that would see a row B attached to A's store

**Implementation Note**: Pause after this phase for the human to confirm the manual check before Phase 4.

---

## Phase 4: Cookbook and test-plan notes

### Overview

Record the pattern so the next migration, and S-04's products table, ship with owner, stranger and
`anon` scenarios.

### Changes Required:

#### 1. Test plan §6.3 and §6.6

**File**: `context/foundation/test-plan.md`

**Intent**: Replace the §6.3 placeholder ("§3 Phase 2 adds the owner-access and stranger-isolation
pattern…") with the shipped pattern, and append the Phase 2 notes to §6.6.

**Contract**:
- **§6.3, "Access contract for a new table or function":**
  - the three files and what each pins;
  - the new-table rule: every migration that adds a table or a callable function updates
    `access_catalog_test.sql` and adds owner, stranger and `anon` scenarios;
  - the `throws_ok(<sql>, null, null, '<desc>')` form;
  - fixed ids for A's rows;
  - intact checks after every group, through `service_role` for attach attempts;
  - `set_eq` for lists;
  - the deliberate-break recipe;
  - the schema guard's exemption rule (`ping`; definer allow-list empty).
- **§6.6, Phase 2 notes:**
  - refusals assert "any error" (user decision), and the catalog file is what names the refusing
    layer;
  - `ping` is not asserted;
  - products: the guard covers them, and S-04 owns their scenarios;
  - what pgTAP can't prove: HTTP status mapping, `.single()`, `fetchStore` embedding, hosted parity
    (the archived grants query is the manual check).
- Leave §1–§5 untouched, including the §3 status, which `/10x-test-plan` reconciles.

### Success Criteria:

#### Automated Verification:

- `npx supabase test db` still passes (no test file changed in this phase)
- `git diff --stat` for this phase touches only `context/foundation/test-plan.md`

#### Manual Verification:

- A reader can add a new table's access scenarios from §6.3 alone, without opening this plan

**Implementation Note**: Pause after this phase for the human to confirm the manual check.

---

## Testing Strategy

### Database Tests:

- Catalog: exact privileges plus a schema guard (Phase 1).
- Owner: the 12 app calls with returned rows asserted; `anon` refused (Phase 2).
- Stranger: 4 groups of cross-owner attempts, each followed by an intact check (Phase 3).
- Each file is proven to fail with targeted breaks, in the local database only.

### Manual Testing Steps:

1. Re-derive the expected privilege sets from the migrations by hand and compare them with the catalog file.
2. Walk research finding 1 and finding 3 row by row against the owner and stranger files.
3. Read §6.3 cold and confirm it is enough to write scenarios for a new table.

## Performance Considerations

None. Three small transactional files. Phase 1's suite runs in about a second.

## Migration Notes

None. No migration is added or changed. Breaks are applied inside the test transaction and rolled back.

## References

- Research: `context/changes/testing-db-access/research.md`
- Test plan: `context/foundation/test-plan.md` §2 (Risk Response Guidance #3, #4), §6.3
- File shape to copy: `supabase/tests/zones_route_order_test.sql`, `supabase/tests/001_test_helpers_test.sql`
- Helpers: `supabase/tests/000-setup-tests-hooks.sql:188-329`
- Grants and policies: `supabase/migrations/20261120204123_create_shopping_lists.sql`, `…20261120205749_revoke_anon_shopping_lists.sql`, `…20261120211932_tighten_default_privileges.sql`, `…20261121120000_create_store_and_zones.sql`, `…20261121130000_harden_store_and_zones.sql`
- Phase 1 plan (format and break recipe): `context/changes/testing-route-order-integrity/plan.md`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Privilege contract and schema guard

#### Automated

- [x] 1.1 `npx supabase test db` (local stack, run outside the sandbox with permission) passes and reports `access_catalog_test.sql` — c82ce12
- [x] 1.2 Deliberate breaks (anon grant, unrevoked function, definer `move_zone`, RLS disabled) each make `access_catalog_test.sql` fail; suite passes after removal — c82ce12
- [x] 1.3 `git diff --exit-code supabase/migrations package.json src` shows no change — c82ce12

#### Manual

- [x] 1.4 Each expected privilege set matches the grants re-derived by hand from the five migration files — c82ce12

### Phase 2: Owner access and anon refusal (Risk #3)

#### Automated

- [x] 2.1 `npx supabase test db` passes and reports every owner and `anon` assertion by its description — 6caa462
- [x] 2.2 Deliberate breaks (store select policy `using (false)`, zones select revoked, anon select on lists) each make `access_owner_test.sql` fail; suite passes after removal — 6caa462
- [x] 2.3 `git diff --exit-code supabase/migrations package.json src` shows no change — 6caa462

#### Manual

- [x] 2.4 Every row of research finding 1 (calls 1–12) has an assertion with a matching expected value — 6caa462

### Phase 3: Stranger isolation (Risk #4)

#### Automated

- [x] 3.1 `npx supabase test db` passes and reports every group's refusal and intact assertions — 864fe21
- [x] 3.2 Deliberate breaks (zones select `using (true)`, lists delete `using (true)`, definer `move_zone`) fail Groups 1, 2 and 4; suite passes after removal — 864fe21
- [x] 3.3 `git diff --exit-code supabase/migrations package.json src` shows no change — 864fe21

#### Manual

- [x] 3.4 Every non-`n/a` path in research finding 3 has a scenario, and every group ends with an intact check that would see a row B attached to A's store — 864fe21

### Phase 4: Cookbook and test-plan notes

#### Automated

- [x] 4.1 `npx supabase test db` still passes — cf9ba63
- [x] 4.2 `git diff --stat` for this phase touches only `context/foundation/test-plan.md` — cf9ba63

#### Manual

- [x] 4.3 A reader can add a new table's access scenarios from §6.3 alone — cf9ba63
