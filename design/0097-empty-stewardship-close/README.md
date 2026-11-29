# 0097 — A stewardship branch that took no commit cannot close as delivered

> `ward task close` refuses a delivered close when a workspace worktree's branch holds no commit of
> its own, so an upgrade or reflection that never happened can no longer be recorded as landed.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28

A task that works on the workspace's own repository carries a workspace worktree, and its delivered
close is verified against the workspace's history rather than a forge
([0019](../0019-stewardship-worktrees/README.md)): the branch's tip must be an ancestor of the main
line, or the close refuses before any teardown. That check asks whether the work reached the main
line. It does not ask whether there was any work. A branch is cut from the main line's tip, so a
branch that never took a commit reaches the main line from the moment it exists, and the close
passes, tears down the worktree, and records `delivered`.

This has happened. An upgrade's commit step failed inside a shell pipeline whose exit status was the
last command's, the next command in the chain closed the upgrade task, and the record says an
upgrade was delivered that nothing ever proposed.
[0092](../0092-reflection-repository-lessons/README.md) taught the pipeline rule as guidance. This
entry closes the gap in the verb, where the record is written. `ward workspace upgrade` already
names `--outcome abandoned` for an upgrade task that holds nothing to land
([0030](../0030-upgrade-self-service/README.md)), and the close now agrees with it.

## Serves intent

- [`intent/01-concepts/06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md)
  — completion of stewardship work is verified on the workspace's own main line, and a verification
  that any empty branch passes verifies nothing.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§20**:
  the close says what is true (nothing was proposed), and **§18**: the human's merge is the only way
  stewardship work lands, so an outcome of `delivered` must name work that went through it.

## Scope

- **In:**
  - A delivered close of a task with a workspace worktree whose branch carried nothing refuses
    before anything is written. It names the branch and its tip, and gives two ways out: do the work
    and land it, or close with `--outcome abandoned`.
  - "Carried nothing" means both of these: the tip is an ancestor of the main-line commit that
    recorded the worktree, and it stands on the main line's first-parent chain.
  - The rule holds for every workspace worktree: an upgrade's, a reflection's, and one made with
    `ward worktree create --workspace` for any ground-floor task.
- **Deferred:**
  - _A branch emptied by rebase._ An empty branch that `ward worktree rebase` carried onto a later
    main-line tip is no longer an ancestor of its recording commit, and still closes as delivered.
    Safe to defer: rebasing a branch with nothing on it is rare, the old behaviour is what remains,
    and detecting it would need the branch's cut point recorded, a record-shape change.
  - _A branch landed by a fast-forward outside Ward, then moved._ A branch landed with a plain
    `git merge` that fast-forwarded sits on the first-parent chain. If its task's record was also
    written again later (`ward task move`), its tip is an ancestor of the new recording commit, and
    the close would refuse delivered work. Safe to defer: both steps are needed, the landing verb is
    `ward workspace merge`, which never fast-forwards, and the refusal names `--outcome abandoned`.
    The work itself is already on the main line, so the wrong outcome word is the only loss.
- **Acceptance:**
  1. `bun test test/workspace/steward.test.ts`: a workspace worktree with no commit, beside a main
     line that moved on, refuses the delivered close. The refusal names the branch and the abandoned
     close. The worktree and the task are left as they were, and the abandoned close then succeeds.
  2. The same file's existing cases still pass: an unmerged branch is refused as before, and a
     branch landed by `ward workspace merge` closes as delivered.
  3. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _A refusal, not a warning._ A warning line was the smaller change, and an agent reading the
    close's steps could stop on it. It lost because the close is the act that writes `delivered`
    into the record, and the incident it answers was a close that ran unread at the end of a chain.
    A warning that nobody reads still leaves the false record behind. The cost is one more refusal,
    whose remedy is a flag the verb already takes.
  - _The recording commit as the cut point, over a recorded base._ Writing the branch's starting
    commit into the worktree record would answer the question exactly, rebases included. It would
    also change a record shape and need a format level for a guard. The commit that added the record
    is already in the history: it lands on the main line just after the branch is cut, so nothing
    committed on the branch can be its ancestor. The cost is the two deferred cases above.
  - _The first-parent test._ An ancestor test alone misreads a task moved after its work landed: the
    move writes the worktree record again, and the landed branch is an ancestor of that commit.
    `ward workspace merge` always makes a merge commit, so a landed branch's own commits are never
    first parents of the main line. An empty branch's tip always is.
- **Layout:** the check sits beside the reachability gate in `src/workspace/tasks.ts`. The record's
  path comes from `workspaceWorktreeRecordPath` in `src/workspace/worktrees.ts`, which also names it
  at creation.
- **Mechanisms:** `git log -1 --diff-filter=A <main> -- <record>` finds the recording commit,
  `git merge-base --is-ancestor` tests the tip against it, and `git rev-list --first-parent` from it
  gives the chain. A recording commit that cannot be found answers "not empty", because an unproven
  "empty" must not refuse a close.
