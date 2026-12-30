# Archive SHA repoint

This records where the commit IDs in the plan come from. It is not an implementation review.

- **Date**: 2026-12-30
- **Target**: `origin/main` at `d927f37ad27b73fdfc507892e2003c1526194fe5` (fetched just before the update)
- **Integration commit**: `d927f37ad27b73fdfc507892e2003c1526194fe5` "New device restore (#14)"
- **PR**: https://github.com/zelaznymarek/follow/pull/14 (merged, squash)
- **Evidence**: the PR's commit list contains `c44d4de` and `2c8ad3f`, and its merge commit is `d927f37`. The files in `d927f37` are identical to those at the branch tip `743aec1` (`git diff` is empty).
- **Scope**: the restore tests, test-plan notes, deploy-plan entry and planning documents of this change
- **Decision**: the user chose "Update and archive"

| Row | Old suffix (resolved) | New SHA |
| --- | --- | --- |
| 1.1 | `c44d4de` (`c44d4de3b9cb114b6dcfd7eb00b9cdd162eed95d`) | `d927f37` |
| 1.2 | `c44d4de` (`c44d4de3b9cb114b6dcfd7eb00b9cdd162eed95d`) | `d927f37` |
| 1.3 | `c44d4de` (`c44d4de3b9cb114b6dcfd7eb00b9cdd162eed95d`) | `d927f37` |
| 1.4 | `c44d4de` (`c44d4de3b9cb114b6dcfd7eb00b9cdd162eed95d`) | `d927f37` |
| 1.5 | `c44d4de` (`c44d4de3b9cb114b6dcfd7eb00b9cdd162eed95d`) | `d927f37` |
| 2.1 | `2c8ad3f` (`2c8ad3fa4a0f163ffbc68dc7122833dc9b741070`) | `d927f37` |
| 2.2 | `2c8ad3f` (`2c8ad3fa4a0f163ffbc68dc7122833dc9b741070`) | `d927f37` |
| 2.3 | `2c8ad3f` (`2c8ad3fa4a0f163ffbc68dc7122833dc9b741070`) | `d927f37` |
| 2.4 | `2c8ad3f` (`2c8ad3fa4a0f163ffbc68dc7122833dc9b741070`) | `d927f37` |
| 2.5 | `2c8ad3f` (`2c8ad3fa4a0f163ffbc68dc7122833dc9b741070`) | `d927f37` |
| 2.6 | `2c8ad3f` (`2c8ad3fa4a0f163ffbc68dc7122833dc9b741070`) | `d927f37` |
| 2.7 | `2c8ad3f` (`2c8ad3fa4a0f163ffbc68dc7122833dc9b741070`) | `d927f37` |
| 2.8 | `2c8ad3f` (`2c8ad3fa4a0f163ffbc68dc7122833dc9b741070`) | `d927f37` |

Total rows: 13
