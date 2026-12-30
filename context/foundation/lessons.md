# Lessons Learned

> Append-only register of recurring rules and patterns. Re-read at start by /10x-frame, /10x-research, /10x-plan, /10x-plan-review, /10x-implement, /10x-impl-review.

## Keep commit messages to ten words naming what was built

- **Context**: proposed commit messages
- **Problem**: messages are too long
- **Rule**: Commit message should have max 10 words and point which elements were implemented.
- **Applies to**: implement

## Open a change for every gap you defer

- **Context**: known gaps found in research, planning or review and moved to "a separate change", e.g. in `context/foundation/test-plan.md` §6
- **Problem**: the gap is written down only as a note in a document. No change exists for it, so it does not show up in /10x-status and is easily forgotten, even when it contradicts the PRD.
- **Rule**: When a gap is deferred to a separate change, create that change folder with /10x-new right away and link it from the note.
- **Applies to**: research, plan, implement, impl-review
