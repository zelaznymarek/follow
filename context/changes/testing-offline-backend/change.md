---
change_id: testing-offline-backend
title: Test session survival and offline states when the backend is unreachable
status: implementing
created: 2026-12-30
updated: 2026-12-30
archived_at: null
---

## Notes

Open a change folder for rollout Phase 4 of context/foundation/test-plan.md: "Offline and unreachable backend".
Risks covered: #6 (with no signal or a paused backend, the shopper is signed out, or sees an error or an empty list instead of a clear offline state). Test types planned: integration (Jest, fetch mocked at the network edge) + manual smoke on the Pixel 5 in airplane mode.
Risk response intent: #6 - prove that with the network unreachable or the backend timing out, the session survives and screens show an explicit offline state. Challenge "offline means fetch throws" (a paused project may answer with 5xx or hang) and "an empty array means no lists". Avoid mocking the data module's result instead of the network edge.
