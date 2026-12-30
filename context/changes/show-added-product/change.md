---
change_id: show-added-product
title: Show an added product even when the reload after the add fails
status: new
created: 2026-12-30
updated: 2026-12-30
archived_at: null
---

## Notes

After a successful add, the list screen clears the form and reloads the items; it does not put the new item in its rows itself. If that reload fails, the product is in the account but not on the screen until a later load succeeds. This contradicts the PRD: "No item added to a list is ever absent from the list view" (context/foundation/prd.md:229-230).

Found in testing-no-item-lost (research.md, finding 6) and recorded as a known gap in context/foundation/test-plan.md §6.4. Note: add_list_item returns only the new item's id, not its zone or position. The change should bring its own test.
