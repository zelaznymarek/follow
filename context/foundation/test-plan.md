# Test Plan

> Phased test rollout for this project. Strategy is frozen at the top
> (§1–§5); cookbook patterns at the bottom (§6) fill in as phases ship.
> Read before writing any new test.
>
> Refresh: re-run `/10x-test-plan --refresh` when stale (see §8).
>
> Last updated: 2026-12-30

## 1. Strategy

Tests follow three non-negotiable principles for this project:

1. **Cost × signal.** The cheapest test that gives a real signal for the
   risk wins. Do not promote to e2e because e2e "feels safer." Do not put a
   vision model on top of a deterministic visual diff that already catches
   the regression.
2. **User concerns are first-class evidence.** Risks anchored in "the
   team is worried about X, and the failure would surface somewhere in
   <area>" carry the same weight as PRD lines or hot-spot data.
3. **Risks are scenarios, not code locations.** This plan documents *what
   could fail* and *why we believe it's likely* — drawn from documents,
   interview, and codebase *signal* (churn, structure, test base). It does
   NOT claim to know which line owns the failure. That knowledge is
   produced by `/10x-research` during each rollout phase. If the plan and
   research disagree about where the failure lives, research is the
   ground truth.

Hot-spot scope used for likelihood weighting: `src/`, `supabase/migrations/`
(25 in-scope commits in the 30 days to 2026-11-22; excluded `__tests__/`,
`context/`, `scripts/`, `dist/`, generated database types).

## 2. Risk Map

The top failure scenarios this project must protect against, ordered by
risk = impact × likelihood. Risks are failure scenarios in user / business
terms, not test names. The Source column cites the *evidence that surfaced
this risk* — never a specific file as "where the failure lives" (that is
research's job, see §1 principle #3).

| # | Risk (failure scenario) | Impact | Likelihood | Source (evidence — not anchor) |
|---|-------------------------|--------|------------|--------------------------------|
| 1 | The shopper opens a list and zones come in an order different from the route they set, because an edit at the edges of the route (first zone up, last zone down, deleting a middle zone, appending a new zone inline) left duplicate positions, a lost zone or zones out of the order the user set (gaps after a delete are expected). | High | High | interview Q1, Q4; PRD US-01, FR-008, FR-024; hot-spot dir `supabase/migrations/` (5 changes/30d, 2 of them the store and zones migrations that own route order); research `testing-route-order-integrity` (route order is owned by the database; `src/lib/` churn is mostly other modules, weak evidence) |
| 2 | After reordering zones on the Store tab, open views keep showing the old route until the app is restarted. | High | High | interview Q2 (a concern, not a past incident); research `testing-route-order-integrity` (likelihood is structural: tabs stay mounted and reload only on focus, and no test covers returning to the Store tab after a zone edit); hot-spot dirs `src/app/(app)/` (30 changes/30d, mostly UI polish), `src/hooks/` (8 changes/30d) |
| 3 | After a migration is pushed, the signed-in user can no longer read or write their own lists, store and zones; the app shows an empty screen rather than an error. | High | High | interview Q3; CLAUDE.md grant and default-privilege rules; archive `2026-11-21-store-and-zones` (follow-up hardening migration); hot-spot dir `supabase/migrations/` (5 changes/30d) |
| 4 | Abuse: another account reads or changes my lists, store, zones or products, directly or through a database function given my ids. | High | Medium | archive `2026-11-18-account-sign-in` (sign-ups open to anyone); interview Q3; PRD §Access Control |
| 5 | A product added to a list is missing from the list view after its zone is renamed, moved or deleted, or because of how the list is sorted. | High | Medium | PRD §Guardrails and NFR "no item ever absent"; roadmap S-04 (in progress), S-06 and S-07 risk notes |
| 6 | With no signal or a paused backend, the shopper is signed out, or sees an error or an empty list instead of a clear offline state. | High | Medium | infrastructure.md risk register (free-tier pause after 7 idle days, H × H); archive `2026-11-18-account-sign-in` (stored session trusted offline); hot-spot dirs `src/providers/`, `src/app/` |

### Risk Response Guidance

| Risk | What would prove protection | Must challenge | Context `/10x-research` must ground | Likely cheapest layer | Anti-pattern to avoid |
|------|-----------------------------|----------------|--------------------------------------|-----------------------|-----------------------|
| #1 | After any sequence of route edits, the zones read back from the account have unique positions, every surviving zone appears exactly once, and their relative order is the one the user's edits imply. Gaps after a delete are allowed. | "One middle-swap test covers ordering"; "the UI swapping two rows means the stored order changed"; "positions must run 1..n" (deleting a zone leaves a gap by design). | Grounded: the database owns route order (append and move run there; the client only renders what it reads). Per scenario: first-up and last-down no-ops, delete then move across the gap, delete then append, append to an empty store. | database integration (pgTAP via `supabase test db`, bootstrapped in Phase 1) | Expected order computed with the same helper production uses (oracle problem): write the expected name sequence by hand; testing only the middle of the list; asserting contiguity. |
| #2 | After a route edit (reorder, add, rename, delete), navigation that re-focuses a view showing zones renders the new state with no restart. | "The screen reloads on focus, so data is fresh." Focus is not app resume: coming back from the background, or an edit made on another device, does not reload. That is missing behaviour and a known gap for a separate change, not a regression test. | Which views show zone order today (Store tab only; S-04 and S-06 add more); push → back and tab-switch re-focus paths; stale-response handling. | integration (RNTL with expo-router `renderRouter`, real screens and hook, mocked at the data-module edge) | Mounting the screen fresh with new data (always passes); stubbing the screen you return to; mocking the hook under test; writing an app-resume test that fails against current code. |
| #3 | On a clean database with all migrations applied, the owner can create, read, update and delete their own rows and execute the functions the app calls; `anon` gets nothing. | "Dry-run succeeded, so the app works"; "an empty result means no data" (RLS denial returns empty, not an error). | Whether a local Supabase stack can run here; current grant and default-privilege rules; which functions the app calls. | database integration (pgTAP via `supabase test db`) | Testing against the hosted project; asserting "no error" instead of asserting the returned rows. |
| #4 | User B cannot read, change, delete or attach to user A's rows, including through functions called with A's ids. | "RLS is enabled, so data is isolated"; "functions check the caller." | Policies per table; function security mode and ownership checks; foreign keys that cross owners. | database integration (pgTAP, same suite as #3) | Treating an empty result as proof of denial without checking that A's row is intact. |
| #5 | Every item on a list appears in the list view exactly once after each kind of zone change, wherever it sorts. | "A foreign key blocks deleting a zone in use, so nothing can go missing." | The S-04 data model as shipped; how the list view joins items to zones and route order; what happens to items when a zone changes. | unit (grouping and sorting) + database test (zone deletion) | Count-only assertions (a duplicate hides a loss); fixtures with no edge cases. |
| #6 | With the network unreachable or the backend timing out, the session survives and screens show an explicit offline state. | "Offline means fetch throws" (a paused project may answer with 5xx or hang); "an empty array means no lists." | Session provider sign-out rules; how timeouts and 5xx map to `ok` / `offline` / `error`; what each screen renders per state. | integration (Jest, fetch mocked at the network edge) + manual smoke on the Pixel 5 in airplane mode | Mocking the data module's result instead of the network edge. |

## 3. Phased Rollout

Each row is a discrete rollout phase that will open its own change folder
via `/10x-new`. Status moves left-to-right through the values below; the
orchestrator updates Status as artifacts appear on disk.

| # | Phase name | Goal (one line) | Risks covered | Test types | Status | Change folder |
|---|------------|-----------------|---------------|------------|--------|---------------|
| 1 | Route-order integrity | Prove every zone stays exactly once, in the edited order, after edge edits, and that the route is fresh when a view is re-focused | #1, #2 | database integration (pgTAP bootstrap) + integration | complete | context/changes/testing-route-order-integrity/ |
| 2 | Database access contract | Extend the Phase 1 pgTAP suite; every migration proves owner access and stranger isolation | #3, #4 | database integration (pgTAP, reuses the Phase 1 runner) | complete | context/changes/testing-db-access/ |
| 3 | No item lost | Prove every list item stays visible exactly once through zone changes (starts after S-04 lands) | #5 | unit + database integration | complete | context/changes/testing-no-item-lost/ |
| 4 | Offline and unreachable backend | Prove the session survives and screens show an offline state, not sign-out or emptiness | #6 | integration + manual smoke | complete | context/changes/testing-offline-backend/ |
| 5 | Quality-gates wiring | Run lint, typecheck, Jest and database tests on every PR; run Jest locally at the end of an agent turn | cross-cutting | gates + end-of-turn hook | complete | context/changes/testing-quality-gates/ |

## 4. Stack

The classic test base for this project. AI-native tools (if any) carry a
`checked:` date so future readers can see which lines need re-verification.
Test base profile: `meaningful` — Jest configured, 41 test files under
`__tests__/` spread across screens, data modules, hooks and the session
provider; 10 pgTAP test files under `supabase/tests/`; no device e2e. CI runs
both suites on every PR to `main` (`.github/workflows/ci.yml`).

| Layer | Tool | Version | Notes |
|-------|------|---------|-------|
| unit + integration | Jest + jest-expo | 30.5.2 / 58.0.14 | Existing; keep the CLAUDE.md config workarounds. |
| component / screen | React Native Testing Library | 14.1.0 | `render` is async. |
| network edge mocking | Jest mocks at the fetch / Supabase client boundary | n/a | Never mock the module under test. |
| database (RLS, grants, functions) | pgTAP via `supabase test db` (Supabase CLI) | 3.2.0 | Existing — `supabase/tests/`; helpers pinned to basejump 0.0.6, vendored (no network); local stack only (§6.3); checked: 2026-12-28. |
| e2e on device | none — manual smoke on the Pixel 5 | n/a | Device automation not justified at this scale (cost × signal). |
| (optional) AI-native | Claude Code Stop hook running the whole Jest suite when code changed (`.claude/hooks/end-of-turn-tests.sh`) — checked: 2026-12-30 | n/a | When NOT to use: as a substitute for the CI gate, or for database tests that need the local stack running. |

**Stack grounding tools (current session):**
- Docs: Context7 — confirmed Supabase RLS testing with pgTAP and `supabase test db`; checked: 2026-11-22
- Search: WebSearch — available, not used (Context7 covered the stack question); checked: 2026-11-22
- Runtime/browser: Claude in Chrome — available, not used: the web build is excluded (§7); checked: 2026-11-22
- Provider/platform: Linear MCP — available, not used for gates; no Supabase or GitHub MCP in this session; checked: 2026-11-22

## 5. Quality Gates

The full set of gates that must pass before a change reaches production.
"Required after §3 Phase <N>" means the gate is enforced once that rollout
phase lands; before that, the gate is `planned`.

| Gate | Where | Required? | Catches |
|------|-------|-----------|---------|
| Biome lint + format, `tsc --noEmit` | local (`/verify`) + CI job `checks` | required | syntax, type and style drift |
| Jest unit + integration | local + CI job `checks` | required | staleness and offline-state regressions |
| `supabase test db` (pgTAP) | local + CI job `database` | required | route-order corruption; migrations that break owner access or isolation |
| `sh scripts/gen-types.sh --check` | CI job `database` | required | a migration without regenerated `database.types.ts` |
| `db push --remote --dry-run` + human approval | local | required (CLAUDE.md) | unintended remote schema changes |
| end-of-turn Jest hook | local (agent loop) | recommended | regressions before the agent hands work back |
| manual smoke on Pixel 5 (airplane mode) | device, before OTA to `preview` | required after §3 Phase 4 for offline-touching changes | device-only offline and session failures |

## 6. Cookbook Patterns

How to add new tests in this project. Each sub-section is filled in once
the relevant rollout phase ships; before that, the sub-section reads
"TBD — see §3 Phase <N>."

### 6.1 Adding a test for route-order logic

Route order lives in Postgres (`zones_set_position` trigger, `public.move_zone`), so test it there,
not in Jest. Copy `supabase/tests/zones_route_order_test.sql`. Runner and file rules: §6.3.

- Add scenarios to `zones_route_order_test.sql`, or start `supabase/tests/<topic>_test.sql`. Update `select plan(n)` to the new assertion count.
- One user per scenario: `tests.create_supabase_user('<scenario>')` at the top of the file, then `tests.authenticate_as('<scenario>')` where the scenario starts. Each user owns one store, so `(select id from public.stores)` is that user's store.
- Edit zones the way the app does: a plain `insert into public.zones (store_id, name)`, `public.move_zone(<zone id>, 'up' | 'down')`, a plain `delete`.
- Assert two things per scenario:
  - `results_eq($$select name from public.zones where store_id = … order by position$$, array[…]::text[], '<scenario>: route reads …')`, with the names written by hand from the scenario;
  - `count(distinct position)` equals `count(*)` for the store (positions are unique).
- Never assert position values or `1..n`: a delete leaves a gap by design.
- Cover edge, gap and append cases, not only a middle swap: first up and last down are no-ops, delete then move across the gap, delete then append, append to an empty store, a client-supplied position is ignored.
- Error cases: `throws_ok(<sql>, '22023' | 'PT404', null, '<description>')`, then check the route is unchanged.
- Don't: compute the expected order with SQL or code that mirrors production; assert "no error" instead of the route.
- Prove the test can fail, in the local database only: put a broken `create or replace function public.move_zone(...)` (or `public.zones_set_position()`) right after `select plan(n);`, run `npx supabase test db`, check the targeted scenario goes red, then `git checkout -- <file>`. The final `rollback` restores the real function. Never commit the break. Shipped checks: a neighbour at exactly `position ± 1` fails only the gap-move scenario; append with `count(*) + 1` fails the gap-append insert with a duplicate position.

### 6.2 Adding a screen test that crosses navigation

Freshness is a client concern: `useStore` reloads when its screen gains focus. Copy
`__tests__/store-refocus-test.tsx` (push → back) or `__tests__/store-tab-refocus-test.tsx` (tab switch).

- File: `__tests__/<view>-refocus-test.tsx`.
- Render the real screens and the real `useStore`. Mock only `@/lib/store`, with every export the screens import.
  - Push → back: `renderRouter({ 'store/_layout': …, 'store/index': …, 'store/name': …, 'store/zones/[id]': … }, { initialUrl: '/store' })` with the real screen modules.
  - Tab switch: `renderRouter('./src/app', { initialUrl: '/store' })` plus the root-layout mocks: signed-in `useSession`, pass-through `SessionProvider`, `@/lib/shopping-lists`, `AnimatedSplashOverlay`.
- Change what `fetchStore` resolves to (the server state after the edit) before navigating back. The expected route is what the mock now answers, not an order computed in the test.
- Assert with a `waitFor`-based `expectRoute([...])`: the old route stays on screen while the focus reload runs. Also assert `fetchStore` calls; in tab tests count relative to the calls before leaving (`callsBefore + 1`).
- Tab switch under Jest: NativeTabs renders no tab bar. Switch with `await act(() => router.navigate('/'))` and `router.navigate('/store')` from `expo-router`. `testRouter.navigate` fails its own pathname check because NativeTabs appends `__internal_expo_router_no_animation`.
- In tab tests, guard against a fresh mount: before leaving, open Add zone and type into New zone; after coming back, assert the text is still there. A remount also loads fresh data, so the freshness check would pass for the wrong reason.
- The tab-switch test is automated (this change's Phase 4 found it feasible under Jest); the manual fallback was not needed.
- Don't: mount the screen fresh with new data; stub the screen you return to; mock `useStore`; write an app-resume test (see Known gap).
- Prove the test can fail: replace `useFocusEffect(useCallback(() => { load(); }, [load]))` in `src/hooks/use-store.ts` with a mount-only `useEffect`. Every refocus test must go red on the stale route. Revert.
- From sign-in to loaded data: copy `__tests__/new-device-restore-test.tsx`. It renders `./src/app` with the real session provider, hooks, data modules and Supabase client, and fakes only `fetch` and `localStorage`. Use it when the question is what a user sees after signing in; for one screen, mock its data module as above. The fake server does not sort, so assert the requested order too.
- **Known gap (separate change):** app resume, and edits made on another device while the Store tab stays focused, do not reload the route. `useStore` reloads on focus only (`src/hooks/use-store.ts`), and the only `AppState` listener in `src/` toggles token refresh (`src/lib/supabase.ts`). The old route stays until the user switches tab and back, or restarts. This is missing behaviour, not a regression: a test would fail against current code. Fix and test it in its own change. Evidence: `context/changes/testing-route-order-integrity/research.md`, finding 6.

### 6.3 Adding a database test for a new table or function

Database tests run with pgTAP against the local Supabase stack only. Examples:
`supabase/tests/001_test_helpers_test.sql`, `supabase/tests/zones_route_order_test.sql`.

- Needs Docker Desktop running. The Supabase CLI cannot run inside the agent sandbox (it writes `~/.supabase/` and needs the Docker socket): an agent asks the user before running any `supabase` command outside it.
- Start the stack: `npx supabase start`. The first run pulls the images and applies every migration in `supabase/migrations/`.
- Run: `npx supabase test db`. It targets the local stack by default (CLI 3.2.0, checked in Phase 1); no flag needed. The first run pulls the `pg_prove` image; later runs take about a second.
- Never pass `--remote` or `--linked`: tests create users and replace functions.
- Helpers: `supabase/tests/000-setup-tests-hooks.sql` is a vendored copy of basejump-supabase_test_helpers 0.0.6 (MIT; source, fetch date and sha256 in its header). No network at test time. To upgrade, replace the vendored block and update the header.
  - `tests.create_supabase_user('<id>')` creates a user; call it before switching role.
  - `tests.authenticate_as('<id>')` switches to role `authenticated` with `auth.uid()` = that user (proven by `001_test_helpers_test.sql`). Edits made this way go through RLS, column grants and `security invoker` functions, as app requests do.
  - `tests.clear_authentication()` switches to `anon`.
  - `tests.authenticate_as_service_role()` switches to `service_role`, which reads past RLS.
- Files run in name order. `000-` runs first, outside a transaction, and persists the helpers (schemas `tests`, `test_overrides`) in the local database: keep it idempotent and add no tests to it.
- Every other file is `<topic>_test.sql` and has this shape:

  ```sql
  begin;
  select plan(<n>);
  select tests.create_supabase_user('<id>');
  select tests.authenticate_as('<id>');
  -- edits and assertions
  select * from finish();
  rollback;
  ```

- Data that must survive a new session: `supabase/tests/new_device_restore_test.sql` saves as one user, calls `tests.clear_authentication()`, signs the same user in again and reads the data back.
- CI: the `database` job in `.github/workflows/ci.yml` runs `npx supabase db start` on a clean runner (Postgres only, all migrations from zero), then the type check and `npx supabase test db`. It has no Supabase secrets, so it cannot reach the hosted project; keep it that way.

**Access contract: every migration that adds a table or a callable function ships with this.**
Three files pin it (Risks #3, #4):

- `supabase/tests/access_catalog_test.sql` — exact privileges per role (`table_privs_are`, `column_privs_are`, `function_privs_are`) on each table, its ownership columns and each callable function, plus a schema-wide guard. The guard fails when a table in `public` has RLS off, when a view or materialized view in `public` that `authenticated` can read is not `security_invoker` (it would bypass RLS), when `anon` or `PUBLIC` holds any privilege on a relation in `public` (column grants included), when `anon` can execute a function in `public` other than `ping()`, or when a function in `public` is `security definer`.
  - Exemptions are explicit and commented: `ping()` (keep-alive, not asserted) and extension-owned functions. The definer allow-list is empty; a definer function goes on it only together with a stranger scenario proving it checks ownership itself.
  - Write expected privileges by hand from the migration, never from catalog output.
- `supabase/tests/access_owner_test.sql` — one owner runs the SQL behind each app call in `src/lib/` and asserts the rows it returns (`results_eq` over `insert/update/delete … returning`; pgTAP accepts DML with `returning`). Then `anon` is refused on every table and function, and the owner's data is read back intact.
- `supabase/tests/access_stranger_test.sql` — the stranger knows every id of the shopper's rows and tries each path: read, rename, delete, insert with the shopper's `user_id`, attach own rows to the shopper's store, hand own rows to the shopper, `move_zone` on the shopper's zone. Each group ends with an intact check.

For a new table or function:

1. Add its privileges to `access_catalog_test.sql`; the guard already covers RLS, `anon` and definer.
2. Add the app calls that use it to `access_owner_test.sql`, plus an `anon` refusal.
3. Add the cross-owner paths to `access_stranger_test.sql`, including every foreign key that could point at another owner's row, and any function that takes an id.

Rules:

- Assert returned rows, never "no error": an RLS denial returns an empty result, not an error. A dropped grant errors; a broken policy returns nothing.
- Refusals assert any error: `throws_ok(<sql>, null::char(5), null, '<description>')`. The two-argument form treats the text as the expected error, not the description. The catalog file pins grants, column grants and definer status, not policies: a policy is proven only by behaviour, so aim each refusal at a target where only that policy can refuse (no unique key, foreign key or trigger that would refuse anyway), and prove it by opening the policy.
- An empty result is not proof of denial. After each group of refused writes, read the victim's data back: as the victim for reads, renames and deletes; through `tests.authenticate_as_service_role()` for attach attempts, because a row the stranger put in the victim's store is invisible to the victim.
- Check intact state after each attempt when two attempts can cancel out (`move_zone` up then down restores the route).
- Give the victim's rows literal UUIDs: under RLS the stranger cannot look them up.
- `now()` is fixed inside the transaction, so rows created in one file share `created_at`: compare such rows as a set (`set_eq`).
- Prove the test can fail (local database only), as in §6.1: put the break as postgres right after `select plan(n);`, run, confirm red, `git checkout -- <file>`. Shipped breaks: `grant select on public.stores to anon`, an unrevoked `create function public.leak()`, `alter function public.move_zone(uuid, text) security definer`, `alter table … disable row level security`, a select policy `using (false)` (owner) or `using (true)` (stranger).
- Postgres applies the select policy to `update … where` and `delete … where` too, so opening only a delete or update policy breaks nothing a stranger can reach. To prove a delete test, open the select and delete policies together.

### 6.4 Adding a test for list completeness

Every item on a list must be in the list view exactly once, wherever its zone sorts and whatever happens to the
zone. An item reaches its zone through its product, so three layers can lose it. Test the one your change touches:

| Question | Layer | Copy |
|----------|-------|------|
| Does the account still hold every item after a zone change? | pgTAP | `supabase/tests/list_items_zone_change_test.sql` |
| Does grouping keep every item, in route order? | unit | `__tests__/zone-groups-test.ts` |
| Does the open list show the new state when the user comes back? | screen | the "coming back after" tests in `__tests__/list-screen-test.tsx` |

- Compare names or ids, in order, written by hand. Never compare counts: a repeated item hides a lost one.
- Database: read both lists in full after **every** step (the `items_shown` prepared statement), also after a refused delete. The refusal alone does not show that the items are intact.
- "A foreign key blocks deleting a zone in use" covers one case. Deleting a zone has four:
  - its products are on a list: refused, `23503`;
  - only a remembered product that is on no list uses it: refused, `23503`;
  - unused: allowed, leaves a gap in the positions;
  - emptied, its products moved to another zone first: allowed, and the items must be in their new zone.
- "Moved" means two things: a zone moved on the route (`move_zone`) and a product moved to another zone (`set_product_zone`). Moving a product is also covered by `supabase/tests/set_product_zone_test.sql`.
- Grouping: include mixed data. After a product moves, its item has the zone as it is now while the others keep it as last loaded (`moveProduct` in `src/hooks/use-list-items.ts`), so two zones can share a position and one zone can come in two versions. The database never returns a tie, so only a unit test covers this.
- Screen: `shownOutline()` matches a fixed set of names. Add every new zone or product name to its pattern; a missing one is ignored without an error. Pick a change that alters the outline, or the assertion passes before the reload.
- Prove the test can fail, then revert:
  - unit: key the groups by `item.zone.position` in `src/lib/zone-groups.ts`;
  - screen: load on mount only in `src/hooks/use-list-items.ts` (a `useEffect` instead of `useFocusEffect`);
  - database (local only, right after `select plan(n);`): put `on delete cascade` on `products → zones` and on `list_items → products` (with only the first, the second key still refuses the delete); or add a trigger on `public.zones` that deletes one item after an update or delete.
- **Known gap (separate change: `context/changes/show-added-product/`):** a product that was added while the reload after it fails is not shown until a later load succeeds, although the account has it. The screen does not put the new item in its rows itself; it relies on the reload (`refreshAll` in `src/app/(app)/(lists)/lists/[id].tsx`). This contradicts the PRD ("no item added to a list is ever absent from the list view"). It is missing behaviour, not a regression: a test would fail against current code. Fix and test it in its own change. Evidence: `context/changes/testing-no-item-lost/research.md`, finding 6.

### 6.5 Adding a test for offline and unreachable states

Offline marks (FR-026) are covered at the device-storage and Supabase-client edges. Copy
`__tests__/mark-sender-test.ts` (sending) or `__tests__/waiting-marks-test.ts` (storing).

- Fake only the edges: an in-memory `localStorage` on `globalThis` (a `Map` behind `getItem`, `setItem` and `removeItem`, plus `length` and `key` when saved lists are involved, because they are found by key; jest-expo stubs `ExpoSQLite`) and `getSupabase()` from `@/lib/supabase`. The real `request.ts`, `waiting-marks.ts` and `mark-sender.ts` run.
- Server answers are postgrest responses, not data-module results:
  - unreachable: `status: 0` with an error;
  - no answer: a promise that never settles, plus fake timers advanced by `LOAD_TIMEOUT_MS`;
  - expired session: `getSession()` without a session, or `401` with code `42501` from the request.
- For each answer assert whether the mark is kept, by reading it back with `readWaitingMarks`. A mark may go only after `true`, or after `false` with the same user's session still present.
- Restart: `jest.resetModules()` and `require` the module again; only the `Map` survives.
- Stored format: keep a hand-written JSON fixture per version, never one produced by the code. A new format adds a fixture and leaves the old one; a key with a newer version must stay untouched.
- Screen tests that render `./src/app` mock `@/lib/mark-sender`, because the signed-in layout starts it.
- Don't: mock `sendItemMark`'s result (it hides that `401` is an `error`, not `offline`); assert only that a request was made.
- Prove the test can fail: drop the mark on `error` in `src/lib/mark-sender.ts`; the `401` test must go red. Revert.

**When the backend cannot be reached.** `src/lib/supabase-fetch.ts` is the only place that decides this. It is the `fetch` of both
Supabase clients and rejects with a `TypeError`, as a missing network does. auth-js then keeps the session, `request.ts` reports
`offline`, and screens need no code of their own. It rejects in two cases:

- the answer is 502–504, 520–530, 540 (project paused), 544, or 404 with an empty body;
- a `/rest/v1/` request would go out without the user's token although a session is stored. It is not sent. This happens while an
  expired token cannot be refreshed.

A plain 500 and a Wi-Fi login page (HTML with status 200) stay an `error` while the token is valid. With an expired token they show
as offline, because the token cannot be refreshed.

| Question | Copy |
|----------|------|
| Does this answer count as unreachable? Is this request held back? | `__tests__/supabase-fetch-test.ts` |
| Does auth-js keep or remove the session? | `__tests__/supabase-client-test.ts` |
| What does the shopper see, and is the saved data still there? | `__tests__/unreachable-backend-test.tsx` |

- Fake `globalThis.fetch` and `localStorage` only. A faked `getSession()` or data module hides the sign-out, because auth-js never decides about the session.
- Write statuses, texts and stored JSON by hand; do not import them from the app.
- For a new kind of outage, add a row to the table in `unreachable-backend-test.tsx`, with a valid and an expired token. For a new screen, add its texts to `TEXTS` and open it in the same test.
- Assert the exact text, that `follow-auth` and the saved copies are still stored, and that no "empty" text is shown. Earlier tabs stay mounted, so never count alerts.
- Fake timers: `renderRouter` turns them on, so a real wait hangs without output. Use `await act(async () => { await jest.advanceTimersByTimeAsync(ms); })`, in separate steps: 3 s for start-up, then 5 s for loading. The signed-in screens mount only when the first `act` ends.
- With an expired token auth-js retries the refresh for about 30 s, then does not ask the server again for 60 s. Wait 35 s for the first and 61 s for the second.
- Give each test its own user id (the data modules remember removed lists per user), create the client after `renderRouter`, and call `stopAutoRefresh()` at the end.
- Prove the test can fail, in `src/lib/supabase-fetch.ts`, then revert:
  - remove 540: the 540 cases, sign-in and both Retry tests go red;
  - skip the empty-404 rule: the 404 cases go red, and the waiting mark is lost;
  - skip the stored-session rule: Retry with an expired token goes red, and so do the screens opened late on a 500 and on a login page;
  - add 500: the 500 case with a valid token goes red.
- The waiting mark after a 540 does not guard the 540 rule: marks are also kept after an ordinary error.

**Checklist for the Pixel 5 in airplane mode** (required by §5 before an OTA update that touches offline behaviour):

1. Open a list online, close the app, go offline, start it: signed in, with the saved list and the offline message.
2. The same with an expired token (app closed for over an hour, or overnight): still signed in.
3. Offline, open a list never opened on this phone, and the Store tab: the offline message, not emptiness.
4. Reconnect and press Retry: no error; the data loads within about a minute.

### 6.6 Per-rollout-phase notes

(Appended by each rollout phase after it lands.)

**§3 Phase 2 — Database access contract** (`context/changes/testing-db-access/`)

- Refusals assert "any error" (decided in planning). A refusal that falls back to a weaker layer stays green, e.g. if the `zones_set_position` store check went away, the composite foreign key would still refuse. The catalog file names grant and definer drift; policies and trigger bodies are not pinned. The review moved three stranger refusals that a unique key or foreign key also blocked onto targets only the policy can refuse (`reviews/impl-review.md` F1).
- `ping()` is not asserted. A dropped `anon` grant on it shows up as a failed keep-alive run, not here.
- S-04 added `products`, `list_items` and `add_list_item` with their catalog, owner and stranger scenarios (§6.3 steps 1–3); the function's behaviour is in `supabase/tests/add_list_item_test.sql`. Concurrent adds are not covered: pgTAP runs in one session.
- pgTAP cannot prove: PostgREST's HTTP status mapping (`42501` → 401, `PT404` → 404), `.single()` on zero rows, or the `stores → zones` embedding in `fetchStore`. Hosted parity is not tested: the hosted project began with Supabase's old default privileges. Manual check in the hosted SQL editor (the archived query in `context/archive/2026-11-21-store-and-zones/plan.md` predates the column grants; don't use its expected values):
  - `select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name in ('list_items', 'products', 'shopping_lists', 'stores', 'zones') and grantee in ('anon', 'authenticated') order by 1, 2, 3;` — expected, `authenticated` only: list_items DELETE, INSERT, SELECT; products INSERT, SELECT; shopping_lists DELETE, INSERT, SELECT; stores INSERT, SELECT; zones DELETE, INSERT, SELECT. No `anon` rows.
  - `select table_name, column_name from information_schema.column_privileges where table_schema = 'public' and table_name in ('list_items', 'products', 'shopping_lists', 'stores', 'zones') and grantee = 'authenticated' and privilege_type = 'UPDATE' order by 1, 2;` — expected: list_items quantity; stores name; zones name, position.
- Known gaps: `table_privs_are` does not check PostgreSQL 17's `MAINTAIN` privilege for `authenticated` (the schema guard does cover it for `anon` and `PUBLIC`); foreign tables are outside the guard. Since S-04 `authenticated` has no UPDATE on `shopping_lists`.

**§3 Phase 3 — No item lost** (`context/changes/testing-no-item-lost/`)

- Research found no defect in the zone-change and sorting paths; S-04, S-06 and S-07 had already tested much of Risk #5. This phase filled the gaps: items read back after each zone change, mixed data in grouping, and the open list after a rename and a delete.
- The two screen tests go beyond the planned "unit + database integration": only they show the view itself.
- Not covered: adding a product at the same time as its zone is deleted (pgTAP runs in one session), and a malformed saved copy, which hides the whole list offline (Phase 4).

**§3 Phase 4 — Offline and unreachable backend** (`context/changes/testing-offline-backend/`)

- Defect found and fixed: a paused project (540), a 544 or an empty 404 during a token refresh signed the shopper out and deleted the stored session. Most outages also showed an error instead of the offline message, and an empty 404 deleted the saved list and its waiting marks. Fix: `src/lib/supabase-fetch.ts`.
- **Phone check NOT RUN.** The §6.5 checklist is due on the Pixel 5 before the OTA update that ships this fix (§5). Only Jest has run the new `fetch` wrapper, not the phone's own `fetch`.
- The real answer of a paused project was never observed. 540 comes from Supabase's documentation, and its body and headers are unknown.
- Known limit, accepted in the plan: for up to about a minute after reconnecting with an expired token, Retry can still say offline, and nothing reloads by itself.
- **Known gap (separate change: `context/changes/keep-readable-saved-items/`):** one malformed item in a saved copy hides the whole list offline. Not covered here. Evidence: `context/changes/testing-offline-backend/research.md`, finding 4.

**§3 Phase 5 — Quality gates** (`context/changes/testing-quality-gates/`)

- PRs to `main` need the jobs `checks` and `database`, for the repo admin too. GitHub does not read `.github/rulesets/main.json` by itself: after editing it, apply it with `gh api -X PUT repos/<owner>/<repo>/rulesets/<id> --input .github/rulesets/main.json`.
- Each gate was seen failing, with GitHub blocking the merge: `context/changes/testing-quality-gates/proof.md`. A new gate needs the same proof: break it on a throwaway branch from the PR, read in the log that it failed for the intended reason, close the PR unmerged and delete the branch. Never try to merge it; read `gh pr view --json mergeStateStatus`.
- Ways a gate can pass without checking anything, all closed here: `npm run lint` skips formatting; `jest-expo` lets an empty run pass (`--passWithNoTests=false`); `test.only` is only a warning and `test.skip` is not reported by default; Biome misses `test.skip.each` and `describe.skip.each`, so CI also fails when Jest reports a skipped or todo test; a job skipped by `if:` counts as a success; a `paths:` filter leaves the required check pending.
- Emergency exit when GitHub Actions or the Docker registry is down: set the ruleset's enforcement to `disabled` on GitHub, merge, set it back to `active`. Disable it as well before removing or renaming a job, or every PR stays blocked. A run can also wait for a runner: the first one waited about 40 minutes.
- The hook runs at the end of a turn, not after each edit as first planned: `--findRelatedTests` does not see the 4 test files that render `./src/app`, and the whole suite takes about 7 s. It sends the agent back once, then warns the user. Jest runs there in a macOS sandbox (`sandbox-exec`), because hooks have the user's full access: a test that needs the network, a file in the home folder, an `.env` file or a write outside the temporary folder fails in the hook with `EPERM`, although `npx jest` passes. `sandbox-exec` does not start inside another sandbox, so the hook's own test uses a stand-in.
- Not covered: `test.failing`; pgTAP `skip()` and `todo()`; other Biome warnings; whether the hosted schema matches the migrations.

## 7. What We Deliberately Don't Test

Exclusions agreed during the rollout (Phase 2 interview, Q5). Future
contributors should respect these unless the underlying assumption changes.

- **Web build** — only Android is used; web is a starter by-product. Existing web-split files keep compiling under typecheck, but no tests target web behaviour. Re-evaluate if anyone starts using the web build. (Source: Phase 2 interview Q5.)
- **Features parked by the PRD** — multiple stores, household sharing, creating lists, zones or stores offline. Re-evaluate when a milestone brings them in. (Source: PRD §Non-Goals.)
- **Offline mark delivery (FR-026) while the app is closed** — nothing is sent then by design; marks go out at the next launch with a connection. Storing and sending marks is tested (§6.5). (Source: `offline-marking` plan.)

## 8. Freshness Ledger

- Strategy (§1–§5) last reviewed: 2026-11-22
- Stack versions last verified: 2026-11-22 (CI tools: 2026-12-30)
- AI-native tool references last verified: 2026-12-30

Refresh (`/10x-test-plan --refresh`) when:

- a new top-3 risk surfaces from the roadmap or archive,
- a recommended tool's `checked:` date is older than three months,
- the project's tech stack changes (new framework, new test runner),
- §7 negative-space no longer matches what the team believes.
