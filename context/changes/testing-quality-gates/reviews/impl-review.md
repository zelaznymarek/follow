<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Quality Gates Implementation Plan

- **Plan**: context/changes/testing-quality-gates/plan.md
- **Scope**: Full plan (commits 04ac104..df8cf68)
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-30
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success criteria: Biome, `tsc`, Jest (41 suites, 477 tests), the hook test and the workflow checks were run again for this review.
The Docker and GitHub criteria were not repeated; they rest on `proof.md` and the green CI run on df8cf68. Six manual rows are pending.

## Findings

### F1 — The Stop hook runs the test suite outside the sandbox

- **Severity**: ⚠️ WARNING
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Safety & Quality
- **Location**: .claude/settings.json:46, .claude/hooks/end-of-turn-tests.sh:36
- **Detail**: Claude Code runs command hooks with the user's full access, not in the Bash sandbox (sandboxing docs). Code the agent wrote in `src/` or `__tests__/` therefore runs at the end of a turn with access to credentials and the network. This conflicts with the CLAUDE.md rule "Never exit the sandbox without my permission", and the approval request for the hook did not mention it. The older formatting hook also runs outside the sandbox, but it does not execute project tests.
- **Fix A ⭐ Recommended**: Run Jest through macOS `sandbox-exec` inside the hook: no network, no reads of credential folders, writes only to temporary folders.
  - Strength: Keeps the hook and restores the boundary the project rule asks for.
  - Tradeoff: A profile to maintain; `sandbox-exec` is deprecated by Apple and exists only on macOS.
  - Confidence: MEDIUM — not tried with this suite.
  - Blind spot: Jest may need more file access than expected.
- **Fix B**: Accept it, and document the exception in CLAUDE.md.
  - Strength: No extra code; the hook stays as tested.
  - Tradeoff: A harmful test or dependency would run with full access and without a prompt.
  - Confidence: HIGH — only a sentence changes.
  - Blind spot: None significant.
- **Decision**: FIXED via Fix A (the full suite passes in the sandbox; probes for network, home folder, `.env` and writes outside the temporary folder were blocked, and succeed without it)

### F2 — `test.skip.each` and `describe.skip.each` pass every check

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: biome.json:37, .github/workflows/ci.yml:46, context/foundation/test-plan.md:328
- **Detail**: Reproduced: a failing test under `test.skip.each` or `describe.skip.each` gives exit 0 in both `biome ci` and Jest. The test plan says that skipped tests are closed as a way to pass. `test.failing` and the documented `test.todo` also pass. No test uses any of these forms today.
- **Fix**: In CI, write Jest's JSON result and fail when `numPendingTests` or `numTodoTests` is above 0; correct the test plan.
  - Strength: Counts what really ran, whatever the spelling; Jest reported `numPendingTests: 1` for the probe.
  - Tradeoff: One more CI step, and a deliberate skip needs a change to the gate.
  - Confidence: HIGH — the counter was checked.
  - Blind spot: `test.failing` stays uncovered.
- **Decision**: FIXED (CI counts skipped and todo tests; test plan corrected)

### F3 — The hook test fails when git signs commits globally

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: __tests__/end-of-turn-hook-test.ts:28
- **Detail**: Reproduced: with `commit.gpgsign=true` in the global git config and signing unavailable, all 14 tests hit "gpg failed to sign the data". The Stop hook would then send the agent back for no real defect. This machine has no such setting.
- **Fix**: Set `GIT_CONFIG_GLOBAL: '/dev/null'` and `GIT_CONFIG_NOSYSTEM: '1'` in the test's `env()`.
- **Decision**: FIXED

### F4 — Without `jq` the hook sends the agent back every time

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: .claude/hooks/end-of-turn-tests.sh:5
- **Detail**: The `jq` check runs before `stop_hook_active` is read, so it blocks on the retry too, until Claude Code's own limit. The plan says never to block twice.
- **Fix**: Without `jq`, look for the flag in the raw input and end the turn with a fixed message on the retry; add a test.
- **Decision**: SKIPPED

### F5 — The hook can treat changed code as already tested

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .claude/hooks/end-of-turn-tests.sh:20, :31-37
- **Detail**: Two rare cases, both reproduced by the reviewer. A new root `__mocks__/` folder or `babel.config.js` does not start Jest (neither exists today). An edit made while Jest runs can store a green mark for code that was not tested.
- **Fix**: Add `__mocks__` and `babel.config.js` to `paths`, and store the mark only if the fingerprint is unchanged after the run.
- **Decision**: SKIPPED

### F6 — The hook test misses several parts of the contract

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: __tests__/end-of-turn-hook-test.ts
- **Detail**: All 14 tests still pass after dropping `--passWithNoTests=false`, ignoring the payload's `cwd`, dropping `HEAD` from the fingerprint, or reducing `paths` to `src` and `__tests__`.
- **Fix**: Add three cases: a payload `cwd` that differs from the process folder, the arguments Jest receives, and a change to `package.json`.
  - Strength: Covers the parts most likely to break without notice.
  - Tradeoff: Each case starts git and the script, so the suite gets a little slower.
  - Confidence: HIGH — the mutations show the gaps.
  - Blind spot: None significant.
- **Decision**: SKIPPED

### F7 — CI steps and `gen-types.sh` give misleading errors

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ci.yml:37-67, scripts/gen-types.sh:11
- **Detail**: If `npm ci` fails, the later steps still run and `npx` can fetch unrelated packages from the registry (`npx tsc` asks for a package called `tsc`). Run from another folder, `gen-types.sh --check` reports a mismatch when the file was simply not found. Both still fail, so no gate is weakened.
- **Fix**: Run the gate steps only if the install step succeeded, and change to the repo root at the start of `gen-types.sh`.
- **Decision**: SKIPPED

### F8 — A hanging test ends the turn without a red result

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .claude/settings.json:52
- **Detail**: Claude Code cancels a hook after its 120-second timeout and discards the output, so the agent is not sent back. Based on the documentation, not reproduced. CI would still fail after 15 minutes.
- **Fix**: Document it as a known limit in the test plan.
  - Strength: No extra code; CI covers the case.
  - Tradeoff: The agent does not learn about a hanging test locally.
  - Confidence: HIGH — normal runs take about 7 seconds.
  - Blind spot: Whether the user sees a notice was not checked.
- **Decision**: SKIPPED

### F9 — Documents still describe the old state

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: .claude/skills/verify/SKILL.md:18, README.md:40, CLAUDE.md:24, context/foundation/test-plan.md:328, context/foundation/infrastructure.md:89
- **Detail**:
  - `/verify` says to run `npx expo start` for missing types, and checks only uncommitted files although CI checks the whole repo.
  - The README recommends `npm run lint`, which does not check formatting.
  - CLAUDE.md does not say that `db reset` needs `npx supabase start` and Docker first.
  - The test plan says `test.skip` is a warning by default (it is off), and lists `paths:` as a way to pass (it blocks the PR). It does not mention that a PR can weaken its own gates, because CI uses the PR's version of the workflow.
  - infrastructure.md lists type generation as something an agent may run unattended; it now needs Docker.
- **Fix**: Correct these sentences, and let `/verify` run `npx biome ci .`.
- **Decision**: SKIPPED

## Noted, no action proposed

- The actions are pinned by major tag. They are GitHub's own, and the workflow has a read-only token and no secrets.
- `context/foundation/roadmap.md:76` ("no CI") and the hosted type generation in `deploy-plan.md` are dated records.
- The adaptations made during implementation were reviewed and accepted: no `--local`, formatted types, Jest re-run on the retry, `.claude/hooks` in the fingerprint.
