<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Database Access Contract Tests

- **Plan**: context/changes/testing-db-access/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-28
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 4 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Success criteria were re-run for this review:
- `npx supabase test db` passes: 6 files, 113 tests.
- `supabase/migrations`, `package.json` and `src` are unchanged since `de5d7c8`.
- The deliberate breaks were run during implementation.
- All 4 manual rows were confirmed by the user.

## Findings

### F1 — Three stranger refusals pass because of a non-access constraint

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: supabase/tests/access_stranger_test.sql:120-130, :148-153, :170-174
- **Detail**: Three Group 3 attempts stay green even with their RLS `with check` broken. Under the agreed "any error" rule, a constraint that has nothing to do with access refuses them instead:
  1. **"Creating a store owned by shopper" (:120).** The shopper already owns a store, so `unique (user_id)` raises `23505`. The service-role check "shopper owns exactly one store" (:170) can't see a planted store either, for the same reason. Not covered: a store planted for an account that has none yet.
  2. **"Handing own list to shopper" (:148).** B's list has `store_id` = B's store, so the composite FK raises `23503`. Not covered: lists with `store_id` null (no backfill by design). For those, the update policy's `with check` is the only guard, because MATCH SIMPLE skips the FK on null.
  3. **"Creating a zone owned by shopper" (:125).** It also targets A's store, so the `zones_set_position` trigger refuses it first. That is the same layer as the next assertion. The plan's variant was never tested: a zone in B's own store with `user_id` = A.
- **Fix A ⭐ Recommended**: Give each of these attempts a target where only the access layer can refuse.
  - **Store:** add a user `storeless` with no store. B inserts a store with `user_id` = storeless. Then check through service_role that storeless owns 0 stores.
  - **List:** in setup, insert a second B list before B's store exists, so its `store_id` is null. B hands that list to the shopper. The existing `user_id = shopper` service-role check catches it.
  - **Zone:** the spoof uses B's own store id.
  - Strength: keeps the "any error" decision. Each refusal can then only come from the policy, and each break is provable with `with check (true)`.
  - Tradeoff: one more test user, one more setup row and about 3 more assertions.
  - Confidence: HIGH. Postgres runs RLS `with check` before unique and FK checks, so the alternative path is exactly the one shown above.
  - Blind spot: the error each new attempt raises still needs confirming on the first run.
- **Fix B**: Assert SQLSTATE `42501` on these three rows only.
  - Strength: smallest edit; pins the layer directly.
  - Tradeoff: goes against the plan's "any error" decision for a subset of rows, and the variants above stay untested.
  - Confidence: MED. It relies on the `42501` codes from research, which haven't been confirmed for these rows.
  - Blind spot: a stored row whose `store_id` is null is still not exercised.
- **Decision**: FIXED via Fix A.
  - **Changes:**
    - user `storeless`; B plants a store for it;
    - B's list `Loose` is created before B's store (`store_id` null) and handed to the shopper;
    - the zone spoof is now in B's own store. The composite FK still backs it by design, as a comment notes.
    - `plan(33)`.
  - **Proof:**
    - stores insert `with check (true)` fails tests 17 and 26;
    - lists select `using (true)` plus update `with check (true)` fails tests 22 and 28.
  - Opening the update policy alone stays green, because Postgres also checks the new row against the select policy on `update … where`.

### F2 — Schema guard misses views that bypass RLS

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: supabase/tests/access_catalog_test.sql:113-121
- **Detail**: The RLS guard checks relkind `r`/`p` only, and guard 2 checks only `anon`/`PUBLIC` privileges. A future `create view public.v as select * from public.shopping_lists` granted to `authenticated` runs with its owner's rights by default (not `security_invoker`), so it bypasses every policy. That is a cross-account read (Risk #4) that nothing in the suite flags. The file header claims the guard covers "objects nobody listed yet".
- **Fix**: Add a fifth guard check that lists the views and materialized views in `public` that `authenticated` can select. Skip views whose `reloptions` contain `security_invoker=true`. Then bump `plan(24)` to `plan(25)`, mention it in §6.3, and prove it with a break (create such a view in the transaction).
  - Strength: closes the only object class that silently skips RLS. It costs one query, like the other guard checks.
  - Tradeoff: a future view meant to be shared would have to be `security_invoker` or go on an explicit, commented allow-list.
  - Confidence: HIGH. In Postgres 15+, views default to owner rights unless `security_invoker` is set.
  - Blind spot: functions returning `setof` a table are covered by the definer guard only if they are `security definer`, which they would need to be to bypass RLS.
- **Decision**: FIXED.
  - **Change:** a guard check lists views and materialized views in `public` that `authenticated` can read (`has_any_column_privilege`), unless the view is `security_invoker`. `plan(25)`; the header and §6.3 are updated.
  - **Proof:** an owner-rights view granted to `authenticated` fails test 22. A `security_invoker` view passes (control).

### F3 — §6.3 overstates what the catalog file pins

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: context/foundation/test-plan.md:202; supabase/tests/access_stranger_test.sql:7
- **Detail**: Both places say "which layer refuses is pinned by the catalog file". The catalog pins grants, column grants, function execute and definer status. It pins no policies (no `policies_are` / `policy_cmd_is` / `policy_roles_are`). When a policy is the intended refusing layer and a constraint backs it up (F1), nothing pins which layer refused.
- **Fix A ⭐ Recommended**: Reword both lines.
  - New wording: "the catalog file pins grants and definer status; policies are proven only by the behavioural scenarios, so each refusal needs a target where only the policy can refuse (see F1)".
  - Strength: tells the truth with no new tests; pairs naturally with F1 Fix A.
  - Tradeoff: policy drift that keeps behaviour intact (e.g. a renamed policy) stays unpinned.
  - Confidence: HIGH. The behavioural tests already catch every policy change that affects access.
  - Blind spot: None significant.
- **Fix B**: Also add `policies_are` and `policy_cmd_is` for each table to `access_catalog_test.sql`.
  - Strength: a dropped or renamed policy names itself.
  - Tradeoff: about 11 more assertions, and every policy rename needs a test edit. It pins names rather than behaviour.
  - Confidence: MED. pgTAP's policy functions weren't checked in Context7 this session.
  - Blind spot: pgTAP policy-function signatures not confirmed.
- **Decision**: FIXED via Fix A. §6.3:202 and the stranger file header now say the catalog pins grants and definer status, not policies, and that each refusal needs a target only its policy can refuse. §6.6:224 now says policies and trigger bodies are not pinned, and links F1.

### F4 — §6.6 points to a hosted check with stale expected values

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: context/foundation/test-plan.md:227
- **Detail**: §6.6 names the archived SQL-editor query (`context/archive/2026-11-21-store-and-zones/plan.md:170`) as the hosted-parity check. That query's expected values (stores SELECT/INSERT/UPDATE, zones with UPDATE) predate `20261121130000_harden_store_and_zones.sql`, which moved UPDATE to column grants. `information_schema.role_table_grants` doesn't show column grants, so anyone running it today sees a false mismatch.
- **Fix**: In §6.6, state the current expected values: table grants as in `access_catalog_test.sql` §1, plus a `information_schema.column_privileges` query for `stores.name` and `zones.name, position`. Don't send people to the archived expected values.
- **Decision**: FIXED. §6.6 now gives two hosted SQL-editor queries with the current expected values: table grants for anon/authenticated, and column UPDATE grants for stores.name and zones.name/position. It warns not to use the archived expected values.

### F5 — Commit subjects use Conventional Commits prefixes against CLAUDE.md

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: commits c82ce12, 6caa462, 864fe21, cf9ba63, bddf2c7; CLAUDE.md:40
- **Detail**: CLAUDE.md says "Commit messages are free-form (no Conventional Commits prefixes)". The `/10x-implement` commit ritual asks for `<type>(<change-id>): …`, and all five commits follow the skill, as the Phase 1 rollout change (`testing-route-order-integrity`) did. The project instructions and the skill conflict.
- **Fix**: Decide which rule wins and record it, either as a `lessons.md` entry or by amending CLAUDE.md:40, so future runs stop alternating. Leave the existing commits alone.
- **Decision**: SKIPPED

### F6 — Phase 1 commit bundles unrelated course files

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: commit c82ce12
- **Detail**:
  - The commit carries about 95 `.claude/` prompt, skill and template files, plus `CLAUDE.md` and `.claude/.10x-cli-manifest.json`. The user chose "Stage all" at the dirty-path prompt, and the commit body says "staged on request".
  - It also carries the test-plan §3 status edits made while planning.
  - All of this is authorized but outside the plan's file list. A PR reviewer will see 105 changed files for a tests-only change.
- **Fix**: Say so in the PR description, or move the `.claude/` additions into their own PR before merging.
- **Decision**: SKIPPED

### F7 — Small test-fidelity gaps

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: supabase/tests/access_owner_test.sql:60-64; supabase/tests/access_stranger_test.sql:116,121,127,149,161; supabase/tests/access_catalog_test.sql:9
- **Detail**:
  - **fetchZone (owner :60-64)** selects `name` only. The app (and the plan) select `id, name, position`.
  - **Stranger refusals** call `tests.get_supabase_uid('shopper')` inside the `throws_ok` SQL. If the helper ever raised, "any error" would pass for a reason that has nothing to do with access.
  - **Catalog header (:9)** lists extension-owned functions as exempt in general. Only the `anon`-execute check exempts them; the definer guard doesn't, which is stricter and harmless.
- **Fix**:
  - select `id, name, position` in fetchZone;
  - use a literal UUID or a value fetched before Group 3 for the shopper's uid;
  - narrow the header's exemption sentence to the `anon`-execute check.
- **Decision**: SKIPPED

### F8 — Plan's Progress 3.2 describes the replaced lists break

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/testing-db-access/plan.md:449 (Phase 3 Success Criteria, Progress 3.2)
- **Detail**: Progress 3.2 says the lists break was a delete policy `using (true)`. The break actually run opened the select and delete policies together, because the select policy also guards `delete … where`. The reason is recorded in test-plan §6.3, but plan.md has no note, and Progress titles must not be renamed.
- **Fix**: Add a one-line "Implementation note" under Phase 3 Success Criteria (not in Progress) that records the substituted break and links §6.3.
- **Decision**: SKIPPED
