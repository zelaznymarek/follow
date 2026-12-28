# Test Plan

> Phased test rollout for this project. Strategy is frozen at the top
> (§1–§5); cookbook patterns at the bottom (§6) fill in as phases ship.
> Read before writing any new test.
>
> Refresh: re-run `/10x-test-plan --refresh` when stale (see §8).
>
> Last updated: 2026-11-22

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
| 1 | Route-order integrity | Prove every zone stays exactly once, in the edited order, after edge edits, and that the route is fresh when a view is re-focused | #1, #2 | database integration (pgTAP bootstrap) + integration | researched | context/changes/testing-route-order-integrity/ |
| 2 | Database access contract | Extend the Phase 1 pgTAP suite; every migration proves owner access and stranger isolation | #3, #4 | database integration (pgTAP, reuses the Phase 1 runner) | not started | — |
| 3 | No item lost | Prove every list item stays visible exactly once through zone changes (starts after S-04 lands) | #5 | unit + database integration | not started | — |
| 4 | Offline and unreachable backend | Prove the session survives and screens show an offline state, not sign-out or emptiness | #6 | integration + manual smoke | not started | — |
| 5 | Quality-gates wiring | Run lint, typecheck, Jest and database tests on every PR; recommend a local post-edit hook | cross-cutting | gates + post-edit hook | not started | — |

## 4. Stack

The classic test base for this project. AI-native tools (if any) carry a
`checked:` date so future readers can see which lines need re-verification.
Test base profile: `meaningful` — Jest configured, 21 test files under
`__tests__/` spread across screens, data modules, hooks and the session
provider; no database tests, no device e2e, no CI test run.

| Layer | Tool | Version | Notes |
|-------|------|---------|-------|
| unit + integration | Jest + jest-expo | 30.5.2 / 58.0.14 | Existing; keep the CLAUDE.md config workarounds. |
| component / screen | React Native Testing Library | 14.1.0 | `render` is async. |
| network edge mocking | Jest mocks at the fetch / Supabase client boundary | n/a | Never mock the module under test. |
| database (RLS, grants, functions) | pgTAP via `supabase test db` (Supabase CLI) | 3.2.0 | none yet — bootstrapped in Phase 1; Docker confirmed running 2026-12-28, `supabase start` not yet verified. |
| e2e on device | none — manual smoke on the Pixel 5 | n/a | Device automation not justified at this scale (cost × signal). |
| (optional) AI-native | Claude Code post-edit hook running related Jest tests — checked: 2026-11-22 | n/a | When NOT to use: as a substitute for the CI gate, or for database tests that need the local stack running. |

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
| Biome lint + format, `tsc --noEmit` | local (`/verify`) + CI | required locally; in CI after §3 Phase 5 | syntax, type and style drift |
| Jest unit + integration | local + CI | required locally; in CI after §3 Phase 5 | staleness and offline-state regressions |
| `supabase test db` (pgTAP) | local + CI | required after §3 Phase 1; in CI after §3 Phase 5 | route-order corruption; migrations that break owner access or isolation |
| `db push --remote --dry-run` + human approval | local | required (CLAUDE.md) | unintended remote schema changes |
| post-edit hook | local (agent loop) | recommended after §3 Phase 5 | regressions at edit time |
| manual smoke on Pixel 5 (airplane mode) | device, before OTA to `preview` | required after §3 Phase 4 for offline-touching changes | device-only offline and session failures |

## 6. Cookbook Patterns

How to add new tests in this project. Each sub-section is filled in once
the relevant rollout phase ships; before that, the sub-section reads
"TBD — see §3 Phase <N>."

### 6.1 Adding a test for route-order logic

- TBD — see §3 Phase 1 for the route edge-edit pattern (first up, last down, delete middle, append) with an oracle independent of production code.

### 6.2 Adding a screen test that crosses navigation

- TBD — see §3 Phase 1 for the stale-view-after-edit pattern (edit on one screen, return to another, assert fresh data).

### 6.3 Adding a database test for a new table or function

- TBD — see §3 Phase 2 for the owner-access and stranger-isolation pattern every migration ships with.

### 6.4 Adding a test for list completeness

- TBD — see §3 Phase 3 for the every-item-exactly-once pattern across zone changes.

### 6.5 Adding a test for offline and unreachable states

- TBD — see §3 Phase 4 for the network-edge pattern (unreachable, timeout, 5xx) and the device smoke checklist.

### 6.6 Per-rollout-phase notes

(Appended by each rollout phase after it lands.)

## 7. What We Deliberately Don't Test

Exclusions agreed during the rollout (Phase 2 interview, Q5). Future
contributors should respect these unless the underlying assumption changes.

- **Web build** — only Android is used; web is a starter by-product. Existing web-split files keep compiling under typecheck, but no tests target web behaviour. Re-evaluate if anyone starts using the web build. (Source: Phase 2 interview Q5.)
- **Features parked by the PRD** — multiple stores, household sharing, creating lists, zones or stores offline. Re-evaluate when a milestone brings them in. (Source: PRD §Non-Goals.)
- **Offline mark delivery (FR-026)** — not untested by choice, only deferred: the feature does not exist yet. Add it via `--refresh` when S-05 enters planning. (Source: challenger pass, roadmap S-05.)

## 8. Freshness Ledger

- Strategy (§1–§5) last reviewed: 2026-11-22
- Stack versions last verified: 2026-11-22
- AI-native tool references last verified: 2026-11-22

Refresh (`/10x-test-plan --refresh`) when:

- a new top-3 risk surfaces from the roadmap or archive,
- a recommended tool's `checked:` date is older than three months,
- the project's tech stack changes (new framework, new test runner),
- §7 negative-space no longer matches what the team believes.
