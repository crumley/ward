# 0138 — Closing a floor

> `ward project close FLOOR` closes a floor for good: its open sessions close and its claims are
> released in one commit, and this machine's view, windows and Rex grouping for it go. A floor whose
> tasks have all closed is now **vacant**, not closed, and stays on the glance.
>
> **Status:** built — awaiting review · **Started:** 2026-12-22

The project record has carried a stored `state` and `closedAt` since
[0004](../0004-work-spine/README.md), and every rule about a closed floor already reads that stored
field: the upgrade retires its view ([0080](../0080-floor-rename/README.md)), its claims route
nothing ([0037](../0037-repo-floor-affinity/README.md)), its color and emoji are free for other
floors ([0060](../0060-floor-identity/README.md)), it takes no task, session or note, and it is
never due a reflection or a dream ([0113](../0113-reflection-due/README.md),
[0114](../0114-dream/README.md)). No verb wrote the field. A floor whose work was over had to be
cleared by hand — every task closed, its attending's session closed, its claims released — and it
then still had its view under `floors/`, its identity, a reflection reminder, and a line in its
record saying it claimed a repository it no longer did.

Meanwhile `ward project list` and `ward status` showed a floor as closed as soon as its last task
closed, derived by the rollup rule, and showed it open again the moment a task opened there. Intent
now says what each of those is ([`domain-model`](../../intent/01-concepts/00-domain-model.md),
Project and Status): a project is closed only when someone closes it, a floor between tasks is
**vacant**, and a closed child is history rather than rollup input. This entry builds the close and
the vacant reading together.

## Serves intent

- [`work-lifecycle`](../../intent/01-concepts/03-work-lifecycle.md), _Closing a project_: the verb,
  its refusals, the abandoned close of open tasks with each task's work-protecting gate kept, the
  sessions and claims in one change, what is cleared from the machine, the reflection count, and the
  record left where it is.
- [`domain-model`](../../intent/01-concepts/00-domain-model.md), Project and Status: the rollup no
  longer reads closed tasks as input, so a floor with none open is `active` and shown `vacant`; the
  stored `closed` comes only from the close.
- [`human-shell`](../../intent/02-subsystems/07-human-shell.md), settled work: only a closed floor
  leaves the glance; a vacant one stays and says so.
- [`principles`](../../intent/00-foundation/01-principles.md): **§18**, abandoning a floor's tasks
  never discards work nobody looked at; **§6**, the close asked again changes nothing in the record
  and finishes this machine's half; **§17**, the floor's state is written by one verb under the
  store lock.

## Scope

- **In:**
  - The verb `ward project close FLOOR [--abandon-tasks] [--json]`, its report, and its
    `ward schema` shape (`projectCloseShape`).
  - The refusals, all reported together with nothing written: the ground floor (and any floor marked
    standing); a number two floors hold; the caller being one of the floor's open sessions; an open
    reflection of the floor; a hosted run of the floor's sessions or its tasks' sessions that is
    live, or whose state could not be read; and every open task, each named with its close command —
    or, under `--abandon-tasks`, each task an abandoned close would discard work from.
  - Under `--abandon-tasks`, each open task closed by `closeTask(…, 'abandoned')`, one journal
    commit each, before the floor's own commit.
  - The floor's commit: every open session of the floor or of its tasks closed with a `closed`
    event, every claim released, `state: closed` and `closedAt` written, and one paragraph appended
    to the record's prose.
  - This machine's half, after the commit: each closed hosted session's window torn down; the
    floor's view retired (Ward's links only); the Rex group binding forgotten.
  - The vacant reading: `deriveStatus` drops closed children; `projectState` derives from them;
    `vacantProject` is the overlay; `settledProject` settles only a closed floor; `vacant` joins the
    `status --json` and `project list --json` shapes, and the listings print `[vacant]`.
  - A bullet in the root `AGENTS.md` template, a TERMS row, the verb in the format guard.
- **Deferred:**
  - _Reopening a closed floor._ Not offered (intent, _Open questions_). Safe to defer: nothing about
    a closed floor is destroyed — its record, number and history stay — so a reopen can be built
    later from the record alone, and work that returns opens a new floor meanwhile.
  - _Moving the record somewhere else (an archive)._ The record stays under `projects/<N>-<slug>/`.
    Safe to defer: every address, hand-off, reflection and search hit still resolves there, and a
    closed floor is already left off the manifests, views, identity and listings after a week. See
    Decisions for what moving it would cost.
  - _Closing the Rex session itself._ Only Ward's binding for the group is forgotten. Ward never
    ends a host or a group ([0031](../0031-detached-session-hosting/README.md)); its windows end
    with their sessions, and a tmux host ends by itself with its last window.
  - _Other machines._ Their views and bindings are cleared when the close is asked there (it reads
    `satisfied` and clears that machine's half), and their views by the next
    `ward workspace
    upgrade`. Safe to defer a convergence step for the Rex binding: a binding
    for a closed floor places nothing, because a closed floor takes no session.
  - _A doctor finding for a vacant floor._ None, by intent: a vacant floor is not a problem to
    report. A vacant floor with unreflected work is still due a reflection, as before.
- **Acceptance:** each check is a case in `test/workspace/floor-close.test.ts` unless noted.
  1. A floor with a claim, a closed task and an open floor session whose run has ended closes in one
     commit: the record reads `closed` with `closedAt`, its claim gone, its prose kept with the
     closing paragraph appended; the session's record is closed and its dead window ended; the view
     and the Rex binding are gone; the record, its notes and its tasks stay; the report names the
     identity freed and one unreflected task. A task can no longer open there. Asked again, it reads
     `satisfied` and commits nothing.
  2. `--abandon-tasks` closes two open tasks, one with a clean worktree, as abandoned, one commit
     each, then the floor.
  3. Each refusal writes nothing: an open task without the flag (named with its close command and
     the flag); with the flag, a task with uncommitted changes, commits never proposed, a pull
     request still open, or a pull request the forge cannot read; the caller being the floor's own
     session; a live hosted run of the floor's session; an open reflection of the floor; the ground
     floor; a floor that does not exist. Several refusals are said at once.
  4. The closing paragraph, table-tested: with claims, without, and over an empty body.
  5. `ward project close alpha --json` refuses with no document while a task is open, then matches
     its schema under `--abandon-tasks`; a second run prints that the floor was already closed.
  6. A floor whose tasks have all closed lists as `active`, `vacant: true`, and `[vacant]`
     (`project list`), as does a floor with no tasks; the rollup and settled rules are table-tested
     in `test/workspace/status.test.ts`, and `test/cli/settled-window.test.ts` shows a closed floor
     settling and a vacant floor whose last task closed long ago staying.
  7. The verb is in `test/cli/format-guard.test.ts`, its TERMS row passes `test/cli/guide.test.ts`,
     the `AGENTS.md` lineage is re-pinned, and `mise run check` passes.

## Design

- **Decisions:** no ADR. Entry-local choices:
  - **The name is `close`.** The verb closes the floor, as `task close` and `session close` close
    theirs, and the record it writes says `closed`. The alternative was `archive`, which fits a verb
    that moves the record somewhere else. It lost because the record stays where it is (below), so
    "archive" would promise a move that does not happen.
  - **The record stays in place.** The alternative was to move a closed floor's directory under an
    archive location (`projects/closed/<N>-<slug>/`, say), so that `projects/` lists only live
    floors. It is attractive because the record directory is the one thing of a closed floor still
    visible in the tree. It lost for its cost: every reader of `projects/` (the floor scan, task and
    session scans, the reflection cursor, the spent-number scan, search's collection, the
    orphaned-directory fold) would learn a second location, every record that spells a task's
    directory would be rewritten as a rename does, and a second machine would meet the move as a
    directory rename at its next pull. What the close leaves standing is the record of what the
    floor did, which intent keeps on purpose.
  - **Tasks are closed by the task close itself, before the floor's commit.** The alternative was
    one commit for the tasks and the floor together. It lost because the task close carries every
    gate and teardown a task has (the pull-request set, the worktree removal, the running-process
    refusal, the floor sessions working it), and a second copy of it would drift. The cost is that a
    run cut short between commits leaves some tasks closed and the floor open: asking again closes
    the rest, and nothing is lost, because each closed task is closed exactly as `ward task close`
    would have closed it.
  - **`--abandon-tasks` reads every task's guards before it closes any.** `abandonGuards` in
    `src/workspace/tasks.ts` names what an abandoned close would discard: a pull request still open
    or unreadable, uncommitted changes, commits on a branch no pull request carries (the
    `validateTeardown` test, read for the workspace's own repository too), and a process standing in
    a worktree. Any one refuses that task by name and the whole close, before anything is written.
    The alternative was to close what can be closed and leave the rest; it lost because a half-done
    close is the state the refusals exist to avoid.
  - **Refused while a session of the floor is running, never ended by the close.** As a rename is
    ([0080](../0080-floor-rename/README.md)). The task close ends an idle floor session's run at its
    prompt ([0129](../0129-task-close-closes-floor-sessions/README.md)); the floor close does not,
    because it closes the attending too, and ending the floor's own conversation is the human's to
    decide. A run that has ended, a foreground run and a run on a host that is not here are not
    running here, and are closed.
  - **The prose gets one appended paragraph, never a rewrite.** The body is the workspace's prose,
    and no verb rewrites it ([0037](../0037-repo-floor-affinity/README.md)'s `writeClaims` keeps it
    byte for byte). But a closed floor's body still saying "It claims dayone" reads as current. The
    close appends
    `Closed DATE (ward project close): it takes no tasks, sessions or notes, and
    released its claim on NAME.`
    The alternative of leaving it alone keeps the stale sentence; the alternative of rewriting the
    claim sentence edits prose a human may have changed.
  - **Vacant is an overlay, and `deriveStatus` drops closed children.** The alternative was a fourth
    derived state, `vacant`, in `derived`. It lost because every consumer of `derived` (the rollup,
    filters, the shell shorthands) would learn a value that means "active with nothing in flight",
    and the intent makes it an overlay on `active`, like `in-review`. The cost: a consumer that hid
    floors reading `derived: closed` now sees vacant floors as `active` until they are closed.
  - **Only a closed floor settles.** A vacant floor stays on the glance however long ago its last
    task closed. The alternative kept the old rule for vacant floors (settled once its last close is
    a week old). It lost because a floor dropping off the glance between tasks reads as gone, and
    the closing verb is now the way to take a floor off it.
- **Layout:** `src/workspace/floor-close.ts` is the verb's home: refusals, the floor's commit, and
  this machine's half. It writes the project record directly (as `affinity.ts` and `floor-move.ts`
  do) rather than through `projects.ts`. `retireStaleViews` takes an optional view directory so the
  close retires its own view and leaves the others to the upgrade. `forgetFloorGroup` in
  `src/host/rex.ts` is the one place the Rex binding file is removed. `abandonGuards` sits in
  `tasks.ts` beside the gates it mirrors.
- **Mechanisms:**
  - _Order:_ refusals (outside the lock, since they ask the forge); the abandoned task closes; then,
    under the store lock, the refusals asked again with any task opened meanwhile, the sessions and
    the record written and committed, and each closed session's window torn down (record first,
    window second); then, after the lock, the restart notices cleared, the view retired and the Rex
    binding forgotten.
  - _Which sessions_ are the floor's: an open session whose record stands at the floor's directory
    (project scope) or under one of its tasks (task scope), so of two floors on one number only the
    one closed counts. A session left open on a closed task is closed too.
  - _A floor already closed_ commits nothing and runs this machine's half: the view retired if it is
    still there, the binding forgotten. The report reads `satisfied`.
  - _Shared surfaces:_ `src/cli/index.ts` (the verb, rendering; f7t19 lints it), the verb list in
    `src/cli/schema.ts`, the TERMS rows in `src/workspace/guide.ts`, the `AGENTS.md` template and
    its lineage pin. `src/workspace/projects.ts` and `src/workspace/doctor.ts` (f7t20's) are not
    touched.

## Intent feedback

None this entry. The intent this entry builds was written for it.
