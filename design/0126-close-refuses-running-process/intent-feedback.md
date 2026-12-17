# 0126 — Intent feedback

> Intent frictions found while building a close that refuses while a process runs in a worktree it
> would remove.

## IF-001

**Teardown names what gates it, and a worktree in use is not among them**

- **Slice:**
  [`intent/01-concepts/03-work-lifecycle.md`](../../intent/01-concepts/03-work-lifecycle.md),
  _Completion: pull requests, merge, and cleanup_, step 5 ("Refresh and clean up").
- **Friction:** step 5 says neither teardown is gated on a delivered close, and names one gate on
  tearing a worktree down: unmerged deliverable work, under §18. This build adds a second, of a
  different kind: the close refuses while a process is running in a worktree it would remove,
  whatever the outcome. It guards no work product; it guards a run still in flight, whose files a
  teardown would remove mid-run, so the run fails for reasons that are not its own.
- **Assumption made to keep moving:** a teardown that would remove files under a running process is
  not cleanup but interference, so waiting for the process honors step 5's intent, and the close
  refuses (naming each process) rather than proceeding or stopping it.
- **Proposed revision:** at the end of step 5, add: "Nor is any anchor torn down while a process is
  still running in it: the close refuses, naming what runs there, and Ward never stops the process
  itself. _Why:_ a run whose files vanish under it fails for reasons that are not its own, and which
  runs may be stopped is the human's to decide."
- **Status:** adjudicated — [#233](https://github.com/crumley/ward/pull/233), merged 2026-12-15: no
  anchor is torn down while a process runs in it; the close refuses, naming it, and Ward never stops
  it
