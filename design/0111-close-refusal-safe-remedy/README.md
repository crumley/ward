# 0111 — The close's reachability refusal names only remedies that cannot revert the main line

> When a delivered close refuses a merged PR whose merge commit never reached the main line, the
> refusal now names the unlink for a PR another one superseded, and a re-land cut from the main
> line, and warns against merging the branch that received the PR, which can revert later work.
>
> **Status:** built — awaiting review · **Started:** 2026-11-30

[0012](../0012-close-gate-reachability/README.md) made the delivered close verify that each merged
PR's merge commit is reachable from the main line, and refuse before any teardown when it is not.
Its refusal ended with a remedy: open a PR onto the main line from the surviving branch, the one
that received the merge, and merge that. That branch is only known to be ahead of the point where it
forked. A stacked base that merged its own PR and then stood still for weeks is behind the main
line, and a PR from it onto the main line carries the reversal of every later change. Merging it as
the refusal says would undo merged work. An agent is the reader most likely to follow a refusal's
remedy literally, so the remedy has to be safe as written.

The refusal also met a case it did not name. When the stranded work was already re-landed on the
main line by a second PR (a cherry-pick, a re-created PR), both PRs sit in the task's set, and the
stranded one keeps refusing the close. [0046](../0046-task-pr-unlink/README.md) gave that case its
answer, `ward task pr --unlink`, but the refusal still pointed only at a re-land.

## Serves intent

- [`intent/01-concepts/03-work-lifecycle.md`](../../intent/01-concepts/03-work-lifecycle.md) —
  _Completion_: the delivered close still verifies main-line arrival, and its refusal now routes to
  the two ways the set can come to carry the work honestly.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§20**:
  a refusal says what is true and what to do next, and a remedy Ward has not checked is not offered
  as safe. **§18**: Ward never moves a main line itself, and should not tell a caller to move one in
  a way that loses work.

## Scope

- **In:**
  - The refusal keeps its diagnosis (the PR, the merge commit, the main line, the checkout, and why
    a delivered close would strand the work) and replaces its remedy with three sentences:
    - If another PR already landed the work on the main line, take this one out of the set, naming
      the full command with the task's address and the PR's URL.
    - Otherwise re-land it: cherry-pick its commits onto a new branch cut from the refreshed main
      line, open that PR, link it, and close once it merges.
    - Do not merge the branch the PR landed on into the main line, because it can be behind it.
  - The task's full address is passed down to the reachability check, so the unlink command can be
    pasted as written.
- **Deferred:**
  - _Asking the forge for the PR's base branch and checking whether it is behind the main line._ The
    probe could read `baseRefName` on the same call, and the refusal could then say whether merging
    that branch is safe. Safe to defer because the re-land the refusal now names is safe whatever
    state the base is in, so knowing the base would only add a second, conditional route to the same
    result. 0012 already defers `baseRefName` for its earlier-warning idea.
  - _Gating on the worktree's own unmerged commits instead of each PR's merge commit._ A clean
    worktree with nothing ahead of the main line strands nothing, so a superseded PR's unreachable
    merge commit is, strictly, a false alarm. Safe to defer because 0046 decided to correct the set
    rather than relax the gate: the unlink is a deliberate, journaled claim that a PR is not part of
    the delivery, where an automatic pass would also let through a PR whose work landed nowhere. The
    refusal now names that unlink, which was the missing step.
- **Acceptance:**
  1. `bun test test/workspace/close-reachability.test.ts`: the incident replay's refusal names
     `ward task pr --unlink f0t1 <url>`, the cherry-pick re-land cut from `origin/main`, and the
     warning against merging the branch it landed on, and no longer says "surviving branch".
  2. The same file: a task carrying a PR stranded on a dead base and a second PR that re-landed the
     same work on main is refused, names the unlink, and after `removeTaskPr` closes as delivered
     with its worktree torn down.
  3. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _Name the cherry-pick re-land, not a guarded merge._ The refusal could still offer the merge,
    qualified by "if that branch is not behind the main line". That keeps a one-step remedy for the
    common case where the base is current. It lost because the qualifier is the part a hurried
    reader drops, and the failure it guards against is silent: the merge succeeds and the reverted
    files only show up later. A re-land from a branch cut from the main line can conflict, but it
    cannot revert anything. The cost is a few more steps in the case where the base happened to be
    current.
  - _The unlink sentence comes first._ The refusal cannot tell a superseded PR from a stranded one
    without comparing content, and both happen. The unlink is listed first because it is the cheaper
    act and it is conditional on a fact the reader can check ("if another PR already landed this
    work"). The re-land follows as the default.
- **Layout:** no module moves. `resolvePrSet` takes the found task rather than only its record, and
  passes `taskAddress(task)` through `verifyMainLine` to `verifyReachability`, where the refusal is
  composed.
- **Mechanisms:** none new. The gate, its refresh-first, and every degradation in 0012 are
  unchanged.
