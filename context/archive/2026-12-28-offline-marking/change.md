---
change_id: offline-marking
title: Mark list items bought or unavailable, even offline
status: archived
created: 2026-12-28
updated: 2026-12-29
archived_at: 2026-12-29T20:53:09Z
---

## Notes

Roadmap slice S-05: swipe a list item right to mark it bought (green) or left to mark it unavailable (red), undo either mark, and keep reading and marking an open list with no connection; marks reach the account once connectivity returns, including after the app is closed and reopened. PRD: US-03, FR-018, FR-019, FR-023, FR-026, NFR offline read/mark, NFR no item absent from the list view. Risk: marks kept on the device must survive app restarts, OTA updates and an expired session while offline. Open question: must every list be readable offline, or only lists already opened on this device?

### Decisions during implementation

- 2026-12-28, for Phase 3 (addition to the plan, approved by the user): load `marked_at` with each list item and keep it in the saved list, and make a new mark's `markedAt` later than it. Otherwise a phone clock moved back between app starts can make the database ignore a new mark as older than the delivered one.
