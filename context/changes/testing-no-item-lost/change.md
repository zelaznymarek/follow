---
change_id: testing-no-item-lost
title: Prove no list item is lost after zone changes or sorting (test rollout Phase 3)
status: impl_reviewed
created: 2026-12-30
updated: 2026-12-30
archived_at: null
---

## Notes

Open a change folder for rollout Phase 3 of context/foundation/test-plan.md: "No item lost".
Risks covered: #5 (a product added to a list is missing from the list view after its zone is renamed, moved or deleted, or because of how the list is sorted). Test types planned: unit (grouping and sorting) + database integration (zone deletion).
Risk response intent: #5 - prove every item on a list appears in the list view exactly once after each kind of zone change, wherever it sorts. Challenge "a foreign key blocks deleting a zone in use, so nothing can go missing". Avoid count-only assertions (a duplicate hides a loss) and fixtures with no edge cases.
