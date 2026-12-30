# Quality Gates — Plan Brief

> Full plan: `context/changes/testing-quality-gates/plan.md`
> Research: `context/changes/testing-quality-gates/research.md`

## What & Why

Run lint, formatting, typecheck, Jest and the database tests on every PR, and refuse to merge when one fails. The tests written in
rollout Phases 1-4 protect the app only when someone remembers to run them. This change makes them run every time.

## Starting Point

Nothing checks a PR today, and `main` is unprotected. Copying the local commands into a workflow would not be enough: formatting is
not checked, types fail on a clean checkout, and Jest passes when it finds no tests.

## Desired End State

A PR to `main` shows two checks, `checks` and `database`. GitHub blocks the merge while either is red or missing, for the admin too.
Each gate has been seen failing once. Locally, the agent is sent back once if it ends a turn with failing tests.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| CI provider | GitHub Actions, two jobs, no secrets | The repo is public, and without secrets the database job cannot reach the hosted project. | Research |
| Lint gate | `biome ci .`, without `CLAUDE.md` | `npm run lint` skips formatting, and 10x-cli manages `CLAUDE.md`. | Research / Plan |
| Warnings | Do not block, but `test.only` and `test.skip` are errors | A silently skipped test is a hole in the gate; style is not. | Plan |
| Empty test run | Fails | The `jest-expo` preset lets it pass by default. | Research |
| Database types | Generated from the local stack; CI fails on drift | Exact comparison without secrets, in the same PR as the migration. | Plan |
| Admin bypass | None | The admin is the only person who merges here. | Plan |
| Local hook | Full Jest suite at the end of a turn, not per edit | It takes about 7 seconds, and related tests miss the 4 whole-app test files. | Plan |
| Branch | Continue on `tests`, one PR for rollout Phases 3-5 | No waiting, and the new checks also cover the unmerged work. | Plan |

## Scope

**In scope:**

- CI workflow, ruleset on `main`, throwaway proof PR
- Type generation from the local stack, with a `--check` mode
- End-of-turn hook with its own test
- `CLAUDE.md` and test plan updates

**Out of scope:**

- Failing on other Biome warnings; `test.todo`; pgTAP `skip()` and `todo()`
- Comparing the hosted database with the migrations
- Builds, OTA updates and device tests in CI
- The failing keep-alive workflow

## Architecture / Approach

`ci.yml` runs on PRs to `main` and on pushes to `main`. `checks` runs Biome, generates the Expo types, then runs `tsc` and Jest.
`database` starts a local Supabase database, compares the generated types with the committed file, then runs pgTAP. Every step runs
even if an earlier one failed, so one run shows all problems. A ruleset makes both jobs required. The hook is separate and local.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Local baseline | Strict commands that pass locally; types from the local stack | Local and hosted types may reveal a real schema difference |
| 2. CI workflow | Both jobs green on the `tests` PR | First run on Linux; `supabase db start` may not be enough |
| 3. Merge rule and proof | Required checks, and each gate seen red | The proof PR holds broken migrations and must never merge |
| 4. Hook and documentation | End-of-turn tests; updated documents | A hook that blocks too often or passes silently |

**Prerequisites:** Docker Desktop running; `gh` signed in; your approval for Supabase commands outside the sandbox, pushes, PRs, the ruleset and the hook settings.
**Estimated effort:** 4 phases, each ending with a manual check by you. The waiting time is mostly CI runs.

## Open Risks & Assumptions

- `supabase db start` is assumed to be enough for the tests. If not, the plan falls back to `supabase start`.
- The suite has only run on macOS. A test that fails on Linux must be fixed, not skipped.
- With no bypass, an outage of GitHub Actions or the Docker registry blocks merging until you disable the ruleset.
- Removing `ci.yml` without disabling the ruleset would block every PR.

## Success Criteria (Summary)

- A PR that breaks lint, formatting, types, a Jest test, a database test or the generated types cannot be merged.
- Each of these gates has a recorded failing run.
- The agent does not hand back work with a failing test without being told once.
