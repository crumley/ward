# 0129 — A task's close closes the floor sessions working it

> `ward task close` closes the floor sessions working the task, never the attending, refusing while
> any one's run is not idle, and `ward session resume` picks a conversation closed that way up in a
> successor session continuing the same harness run.
>
> **Status:** built — awaiting review · **Started:** 2026-12-14 · **Partly superseded:** the refusal
> of a run Rex brought back, by [0131](../0131-rex-host-restore-and-reboot/README.md)

A floor session can take one of its floor's tasks up as the one it is working
([0078](../0078-task-named-windows/README.md)). Until now a task's close closed only the task's own
session records ([0029](../0029-launched-sessions/README.md)): a floor session working the task read
as its floor's again and kept its run and its window standing on finished work, and its `sessions`
step said `none open` while that window was still live. The session had to be closed by hand.

This entry closes such sessions with the task, as the deliberate close of each, and refuses the
whole close while any of their runs is doing something a close would cut off. Ward reads each run
the way a restart already reads one ([0091](../0091-session-restart/README.md),
[0102](../0102-restart-at-real-prompts/README.md)), ends an idle one at its prompt, and says, for
each session it closed, the one command that picks its conversation up again.

## Serves intent

- [`intent/01-concepts/03-work-lifecycle.md`](../../intent/01-concepts/03-work-lifecycle.md) —
  _Completion_, step 6: the close closes every session working the task, never the project's
  standing session, refuses before it changes anything while one's run is busy, and names how to
  pick each conversation up. The refusals this build adds beyond "mid-turn or background work" are
  [IF-001](intent-feedback.md#if-001).
- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md)
  — _Closed stays closed_: the closed record is never reopened; picking its conversation up opens a
  new session that continues it, as a move does ([0084](../0084-session-move/README.md)).
- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — a deliberate close tears down that session's own live hosting and nothing else.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — §6: a
  refused close changes no record, so the same close repeats cleanly; §18: ending a run mid-turn
  takes the human's authority, which `--assume-idle` is, and only where Ward cannot read the run.

## Scope

- **In:**
  - **Which sessions.** The open project-scope sessions whose current task (`workingTaskOf`,
    [0078](../0078-task-named-windows/README.md)) is the one closing, leaving out the floor's
    attending ([0089](../0089-floor-attending/README.md)) on the machine it ran on. An attending
    working the task (a general session that named the task and became the attending when the
    earlier one closed) is left open and reads as its floor's again. The task's own sessions are
    closed as before, record only, with no idle check.
  - **The reading**, made under the close's store lock before its first write, for every such
    session at once:
    - A hosted run, in tmux or in Rex, is read by restart's own assessment (`assessOpenSessions` in
      `src/agent/restart.ts`, the function a restart uses, called for several listings, each in the
      host its record names, [0128](../0128-rex-host-restart/README.md)): the run's own program
      status where the host keeps one, else its screen. Live and idle closes it; mid-turn, a
      question or dialog on its screen, background work on its screen, the caller standing in its
      window, and a host that cannot answer refuse. A run whose harness this build cannot read or
      end (a pi run, an unknown harness) refuses unless `--assume-idle`. A run with no window, or a
      dead one, closes with no refusal. A run whose harness wrote no history closes with its window
      ended (nothing to resume, and nothing a close would lose).
    - A Rex run that reports itself `working` or `blocked` refuses, with or without the word; one
      that reports itself idle closes with no word, as a tmux run read idle does. A run Rex brought
      back by itself after its server restarted is refused, with or without the word, as a restart
      refuses it ([0125](../0125-rex-host-real-workspace/README.md)): it is not the run Ward placed.
    - A run in the foreground, or recorded on another machine, refuses unless `--assume-idle`: Ward
      can neither read it nor end it. With the word, the record alone is closed.
    - A close asked from inside a working session's own run (its declared session, or its harness
      handle, which its subagents share) refuses with or without the word: that run is mid-turn.
  - **All or nothing.** Every session that refuses is named in one refusal, with what makes each
    idle, and `ward task close ADDRESS --assume-idle` offered only when every refusal is one Ward
    could not read. Nothing is typed into any run while any refuses.
  - **Ending.** Each live, idle tmux run is ended as a restart ends it (`endIdleRun`: the window
    held, the harness's exit line typed through the read-back, the pane seen dead), one after
    another, before any record is written. A draft found on the line as the exit line is typed, a
    background-work question the exit raises, or a run that does not end refuses the close then,
    naming any run already ended (its session still open, its conversation intact). The records then
    close in the task's own commit, and each closed session's window, live or held dead, is ended
    after the commit, as `session close` ends one.
  - **The record.** Each such session's `closed` event carries `task`, the task's slug-qualified
    address. It is the mark `ward session resume` reads. `task` is a field every format level
    already reads on an event, so no format level is raised: an older Ward keeps the field and reads
    the session as closed.
  - **The report.** The `sessions` step names the task's sessions and then the floor sessions it
    closed, with how each run stood. The human output then lists, for each floor session closed,
    `ward session resume ID`. `--json` gains `sessions`: each closed session's id, its scope, and
    for a floor one the `resume` command; the `task close` schema says so.
  - **Picking up.** `ward session resume ID` on a floor session a task's close closed, not yet
    picked up, opens a successor on the same floor (same handle, working directory, model and
    effort, `continues` naming it) and appends `continued` to the closed record, in one commit, then
    resumes the successor as any resume does (`--detach`, `--foreground`, `--on-exit`). It is
    refused, with nothing written, when the record names another machine or its harness history is
    not here. Asked again, the ordinary refusal names the successor. `ward session attach` and every
    other verb that needs the session open say how to pick it up.
  - **Guidance.** The workspace `AGENTS.md` template's bullets on a floor session naming its task
    and on _Closing is gated_ say the close closes the floor sessions working the task, refuses
    while one is not idle, and how to pick each up; the lineage keeps the outgoing text
    recognizable. The guide's "done, close it" row says the same.
- **Deferred:**
  - **Picking up any closed session with history here.** Safe to defer because the one way a session
    is closed without its human choosing it is a task's close; every other close was the human's own
    `session close` of that session, whose conversation the human set down on purpose. The narrower
    rule needs one mark the record already has room for, and widening it later is a one-line change
    to `canPickUp` with no record change.
  - **Rolling back runs ended before a late refusal.** When the second of two idle runs shows a
    draft as its exit line is typed, the first has already ended at its prompt. Safe to defer
    because no record changed, the ended session is still open and its conversation whole
    (`ward session resume ID` runs it again, and the refusal says so), and two floor sessions
    working one task with a draft appearing between the reading and the typing is rare. Starting the
    first run again in place is what a restart's relaunch does, and can be added if it is not.
  - **Background work in a Rex run that reports itself idle.** Restart's reading takes the run's own
    idle report without reading its screen, so background work shows only if the exit line raises
    the harness's question, which is then cancelled and refuses the close. Safe to defer because
    that is the reading a Rex restart already stands on, and the close changes with it.
  - **Closing from inside the working session.** A floor session that closes its own task is
    refused, and is told to close from another window. Safe to defer because nothing is lost by the
    refusal; handing the close to a helper that waits for the turn to end, as an inside restart
    does, is the sturdier design and needs the close split across two processes.
- **Acceptance:**
  1. `bun test test/agent/close-working.test.ts`: each way a working session's run can stand (idle,
     mid-turn, a question, background work, not running, a dead window, foreground, another machine,
     a pi run, an unanswering host), with and without `--assume-idle`, against a fake host: refused
     with nothing typed and the record as found, or closed with the exit line typed, the window
     ended after the commit, the `closed` event naming the task and the resume command reported; the
     attending never closed; several at once refused naming every one; a late draft refused naming
     the run already ended; the caller's own run refused; a Rex run by restart's Rex reading
     (working, idle, brought back by Rex); the pick-up's successor, its one commit, its refusals;
     the `--json` shape.
  2. `bun test test/host/tmux-restart-live.test.ts -t "task close"` (the pinned tmux first on PATH):
     on a real tmux with a stand-in harness, a busy working session refuses the close; once idle the
     close ends it by its exit line and leaves the attending's window alone; the printed
     `ward session resume ID` opens a successor in floor 1's host resuming the same run. A draft
     refuses the close and is still on the line after.
  3. `bun test --preload ./test/live-tier.ts test/cli/rex-restart-live.test.ts` (needs `rex`;
     skipped in CI): on a private Rex server with a stand-in reporting OSC 7501, a floor session
     reporting itself working refuses the close; once idle the close ends it by its exit line with
     no `--assume-idle`, and `ward session resume ID` resumes the same conversation in a successor;
     a draft refuses the close and stays on its line.
  4. `bun test test/cli/session-task.test.ts`: a recorded (foreground) floor session working the
     task refuses the close until `--assume-idle`, then is closed with the task named.
  5. `mise run check` exits 0.

## Design

- **Decisions:**
  - **End the run at its prompt, not by ending its window.** Considered: read the screen, then end
    the window as `session close` does. Attractive because it is one host call and needs no typing.
    It lost because a draft on an input line is known only by typing and reading back (Claude Code's
    empty line shows placeholder text, [0102](../0102-restart-at-real-prompts/README.md)), and the
    exit line also lets the harness end its own turn bookkeeping. Cost: each idle run takes up to
    the exit wait under the store lock, and a late refusal can leave earlier runs ended (deferred
    above).
  - **Reuse restart's reading by export, not by copy.** `assessOpenSessions` and `endIdleRun` are
    added to `src/agent/restart.ts` beside the functions they call, and a `background` row now
    carries the work it names (`work`), so the close can say it without restart's own advice.
    Considered: a shared reading module both verbs call. Attractive as the cleaner boundary; it lost
    because the export already gives the close every host restart reads, Rex included, for no
    movement of code. Cost: the close's messages are composed from restart's steps rather than its
    sentences.
  - **A pick-up is a successor, as a move.** Considered: reopening the closed record, which breaks
    _closed stays closed_; printing the harness's own resume line, which leaves the resumed run with
    no session; and printing a two-step `session open --handle` then `session resume`, which leaves
    no link between the records. The successor keeps every record true and is one command. Cost:
    `session resume` gains a path for one kind of closed session, and a closed record gains an event
    after its `closed`.
  - **The mark is `task` on the `closed` event.** Considered: a new event kind, which would raise a
    format level; and deriving the case from the trail (a floor session whose last named task is
    closed), which a session that set its task down and was closed by hand would match too. The
    existing field is exact and costs no level.
- **Layout:** `src/agent/close-working.ts` is the run's half of the close (finding, planning,
  ending, picking up); `src/workspace/tasks.ts` keeps the record half and the order; the record
  writes for picking up sit beside `continueSession` in `src/workspace/sessions.ts`.
- **Mechanisms:** the plan is made under the store lock, so a session opened or named onto the task
  after the close's earlier gates is seen; nothing is written before every run is ended. The record
  commit carries the task and every floor session it closed; the teardown and the restart-notice
  clearing follow the commit, as `session close` orders them
  ([0031](../0031-detached-session-hosting/README.md)).
