# 0140 — Intent feedback

> Intent frictions found while building a task worktree on a branch origin already holds.

## IF-001

**A tracked branch can have a writer outside the workspace**

- **Slice:** [`intent/01-concepts/00-domain-model.md`](../../intent/01-concepts/00-domain-model.md),
  _Anchor_ ("Occupancy is a property of the anchor").
- **Friction:** the one-occupant rule keeps two writers off one branch, and names only writers Ward
  knows: rooms and sessions. A worktree on a branch origin already holds (a bot's, a contributor's)
  can have a second writer Ward never sees, who keeps pushing to that branch while the task works on
  it. The rule is silent on that writer, and on whether Ward should read the branch falling behind
  its own upstream as it reads one falling behind the main line.
- **Assumption made to keep moving:** a writer outside the workspace is outside the rule; Ward never
  overwrites what it pushes (rebase names a lease-guarded push and runs none) and reads freshness
  against the main line only, as for every worktree.
- **Proposed revision:** after "Why one occupant", add: "A branch may also be written from outside
  the workspace (a contributor or a bot pushing to the remote branch a worktree tracks). Ward does
  not occupy that writer's side: it never overwrites what the remote holds, and it says when the
  worktree has fallen behind it. _Why:_ the remote branch is the other writer's record, and a lost
  update there is as lost as one here."
- **Status:** pending.
