---
change_id: testing-quality-gates
title: Wire quality gates so a broken check blocks a PR before merge
status: impl_reviewed
created: 2026-12-30
updated: 2026-12-30
archived_at: null
---

## Notes

Open a change folder for rollout Phase 5 of context/foundation/test-plan.md: "Quality-gates wiring".
Risks covered: cross-cutting (keeps the tests for risks #1-#6 running). Test types planned: gates + post-edit hook.
Risk response intent: cross-cutting - prove that a PR which breaks lint, formatting, types, a Jest test or a database test (pgTAP) gets a failing check before merge. Challenge "a green workflow means the tests ran" (a skipped step or an empty test run also passes) and "it passes locally, so it passes in CI" (generated type files are gitignored; the database tests need the local Supabase stack). Avoid a gate that was never seen failing, and database tests that target the hosted project. Recommend a local post-edit hook that runs related Jest tests; it does not replace the CI gate.
