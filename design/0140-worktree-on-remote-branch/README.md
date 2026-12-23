# 0140 — A task worktree on a branch origin already holds

> `ward worktree create ADDRESS --branch NAME --track` puts a task's worktree on the branch origin
> already holds under NAME, at its tip and tracking it; without `--track`, a name origin holds is
> refused instead of shadowed by a fresh branch.
>
> **Status:** built — awaiting review · **Started:** 2026-12-22

A repository worktree is always cut fresh from the refreshed main line
([`0004`](../0004-work-spine/README.md)), and a local branch of the same name is refused
([`0047`](../0047-stewardship-fresh-branch/README.md)). Nothing looked at origin. When origin
already held a branch of that name (a dependency bot's branch, a contributor's, one pushed from
another machine), the worktree came up on a fresh local branch of the same name: none of origin's
commits, no upstream, and a first push that could only fail or, forced, overwrite the very branch
the work was meant to continue. Working on a bot's pull request took a hand
`git reset --hard origin/<branch>` and a hand-set upstream inside the new worktree.

This entry lets the worktree start on origin's branch when that is asked for, and refuses the silent
shadow when it is not.

## Serves intent

- [`domain-model`](../../intent/01-concepts/00-domain-model.md) — _Anchor_: a worktree is a branch
  of a single repository checked out to be changed; a branch that already exists on the remote is
  such a branch, and its worktree is recorded with the same natural key (repository + branch) and
  read like any other.
- [`work-lifecycle`](../../intent/01-concepts/03-work-lifecycle.md) — _Ward absorbs the recurring
  toil_: placing a worktree on a remote branch is toil the human did by hand, and refresh still
  means every fresh branch is cut from current code; rebase and freshness serve the tracked branch
  as they serve any deliverable worktree.
- [`principles`](../../intent/00-foundation/01-principles.md) — §18 (a branch origin holds is never
  overwritten or deleted by Ward), §20 (each refusal names the way forward).

The present intent already allows this: nothing in `intent/` says a worktree's branch must be new.
That a task worktree is cut fresh is design (0004, 0047), so this change is one pull request with
its design entry, not an intent-only pull request first. One friction is recorded in
[`intent-feedback.md`](intent-feedback.md): a tracked branch can have a writer outside the
workspace, which the anchor's one-occupant rule does not speak of.

## Scope

- **In:**
  - **`--track`** on `ward worktree create` (repository worktrees only). After the refresh the verb
    already runs, `refs/remotes/origin/NAME` must exist; the worktree stands at that commit and its
    branch's upstream is `origin/NAME`. The record has the same shape as any worktree's: no new
    field, no format level.
  - **A name origin holds is refused without `--track`**, before anything changes, naming `--track`
    and `--branch NAME`. A name that exists nowhere is cut fresh from the main line, as before.
  - **A local branch of the name**: refused without `--track` as 0047 refuses it, now also naming
    `--track` when origin holds the name. With `--track`, a local branch at or behind origin's tip
    and checked out nowhere is moved to origin's tip (nothing is lost) and used; one holding commits
    origin's lacks is refused, untouched, naming the push and the delete commands; one checked out
    in another worktree is refused, naming where.
  - **A repository's own `worktree.create` command** is run as before, given `{base}` as
    `origin/NAME` instead of `origin/<mainLine>`. Its word is not taken for it: the worktree must
    stand at origin's tip, or nothing is recorded. Ward then sets the upstream itself. A local
    branch that already exists is refused for such a repository, since the command makes the branch
    itself.
  - The `worktree` row of `ward guide terms` names the new form.
- **Deferred:**
  - **Reading origin's branch moving under the worktree.** Freshness and rebase compare against
    `origin/<mainLine>` only, as for every worktree. A tracked branch another writer keeps pushing
    to can fall behind its own upstream unnoticed by `ward task show`; `git status` in the worktree
    says it. Safe to defer because nothing is lost: a lease-guarded push refuses to overwrite what
    it has not seen, and the intent-feedback item asks whether intent wants such a reading.
  - **Fetching origin's branch on demand.** The verb reads what the refresh fetched. For a
    repository whose `update` command does not fetch every branch, `--track` refuses with "origin
    has no branch" and the refresh command to run. Safe to defer because the refusal is loud.
  - **A `--json` field saying the worktree tracks origin.** The report shape is unchanged; the text
    output says it. Safe to defer because the record and `git` both carry it.
  - **Changing the installed `AGENTS.md`.** The flag reaches agents through `ward guide terms` and
    the verb's own help and refusals, so no template pin moves.
- **Acceptance:**
  1. `bun test test/workspace/track.test.ts`: `--track` stands at origin's tip with upstream
     `origin/NAME` and the usual record; freshness reads it current, then behind main; rebase says
     to push with a lease and pushes nothing; a name origin holds is refused without the flag,
     leaving no record, directory or registered worktree; `--track` on a name origin lacks is
     refused, and the name is then cut fresh; a local branch level with or behind origin is moved
     forward and tracked; a diverged one is refused and left as it was; one checked out elsewhere is
     refused, naming where; an abandoned close removes the worktree and leaves origin's branch at
     its tip; a create command is given `origin/NAME` as `{base}`, and one that ignores it records
     nothing; the CLI prints the tracking line and refuses `--track` with `--workspace`.
  2. `bun test test/workspace/rebase.test.ts`: 0047's refusal of an existing local branch still
     holds.
  3. `env -u WARD_AGENT mise run check` is clean.

## Design

- **Decisions:**
  - **Asked for by a flag, and the silent shadow refused.** _Alternative:_ adopt origin's branch
    automatically whenever it exists. _Attractive_ because the common case (a bot's pull request)
    needs no flag. _Lost_ because the name may be stale work someone forgot, or a slug that happens
    to match an old pushed branch whose pull request merged long ago and whose branch was never
    deleted: the task would silently start on yesterday's code. _Second alternative:_ keep today's
    fresh cut when origin holds the name, and add the flag only. _Lost_ because the fresh branch is
    the trap this entry exists to close: it can reach origin only by overwriting it. _Cost:_ a
    branch name that matches an old leftover on origin now needs a fresh name or `--track`, and the
    refusal says which.
  - **The flag is `--track`.** _Alternatives:_ `--existing`, `--from-remote`, `--adopt`. `--track`
    is git's own word for exactly what results (`git worktree add --track`, `git branch --track`),
    so a reader who knows git reads it right; `--adopt` already names repository registration in
    Ward. _Cost:_ none beyond choosing.
  - **A local branch at or behind origin is moved forward; anything else is refused.**
    _Alternative:_ refuse every existing local branch, as 0047 does. _Attractive_ because it is one
    rule. _Lost_ because a local branch level with or behind origin's (a fetch left over from an
    earlier look) holds nothing origin lacks, and making the human delete it is toil. A local branch
    ahead of or diverged from origin's holds work Ward cannot place, so it is refused with both ways
    forward and never moved. _Cost:_ one ancestry probe.
  - **A repository command is given `origin/NAME` as `{base}`, and checked.** _Alternative:_ refuse
    `--track` for repositories with their own command. _Attractive_ because it changes nothing about
    how the command runs. _Lost_ because a command shaped like
    `git worktree add -b {branch} {path}
    {base}`, the shape such commands take, already does the
    right thing given the right base, and `{base}` is documented as where the branch starts. The
    command's argv and how it is run do not change; only the value it is given does, and the result
    is checked against origin's tip.
- **Layout:** the decision (`planTrackedBranch`), the refusal of a taken name (`refuseTakenBranch`)
  and the upstream step (`settleTracking`) sit beside `createWorktree` in
  `src/workspace/worktrees.ts`, the one place that cuts repository worktrees. The CLI passes the
  flag and prints one line.
- **Mechanisms:** origin's tip is `rev-parse --verify --quiet refs/remotes/origin/NAME^{commit}` in
  the canonical checkout, read after the refresh. A new branch is
  `git worktree add --track -b NAME PATH origin/NAME`; a local branch moved forward is
  `git branch -f NAME origin/NAME` then `git worktree add PATH NAME`. Every tracked path ends with
  `git branch --set-upstream-to=origin/NAME NAME` after HEAD is checked against origin's tip. "At or
  behind" is `merge-base --is-ancestor refs/heads/NAME <tip>`; "checked out elsewhere" is
  `git worktree list --porcelain`.
- **What the rest of Ward does with it, unchanged:** rebase replays the branch onto
  `origin/<mainLine>` and, since origin's branch then differs, names `git push --force-with-lease`
  without running it. Freshness reads it as any worktree. The close removes the worktree with
  `git worktree remove` and deletes no branch, local or remote; its delivered gate asks for a linked
  pull request when the branch holds commits the main line lacks, as for any worktree.
