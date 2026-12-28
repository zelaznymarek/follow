---
change_id: offline-marking
title: Mark list items bought or unavailable, even offline
status: implementing
created: 2026-12-28
updated: 2026-12-28
archived_at: null
---

## Notes

Roadmap slice S-05: swipe a list item right to mark it bought (green) or left to mark it unavailable (red), undo either mark, and keep reading and marking an open list with no connection; marks reach the account once connectivity returns, including after the app is closed and reopened. PRD: US-03, FR-018, FR-019, FR-023, FR-026, NFR offline read/mark, NFR no item absent from the list view. Risk: marks kept on the device must survive app restarts, OTA updates and an expired session while offline. Open question: must every list be readable offline, or only lists already opened on this device?
