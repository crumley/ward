# 0107 — The run a clear begins is recorded

> When the conversation in a run Ward launched is cleared, the at-start command
> ([0106](../0106-whoami-at-start/README.md)) moves the session's record to the run the clear began:
> same session, new handle, and a `cleared` event that keeps the old one. A resume or a restart then
> continues the conversation the human is in, and the earlier history stays reachable.
>
> **Status:** built — awaiting review · **Started:** 2026-11-29

`/clear` in Claude Code empties the conversation and starts it again under a new run id, inside the
same process. The session record still names the run from before. So a later `ward session resume`,
`ward session restart` or `ward session resume --all` brings back the conversation the human cleared
away, and `ward session locate` and the reflection packet read that old history and never the new
one. [0104](../0104-whoami/README.md)'s run check reports the mismatch, and nothing mends it. 0103
listed three ways out (choice 5) and named this one to build next.

The only code of Ward's that runs inside the new run, at the moment it begins, is the command 0106
passes a launched run. Claude Code runs it after a clear with `source: "clear"` and the new run's
id. So that is where the record is brought forward. The shape is the one already ruled on: the
record and its id are kept, the handle is replaced, and the old handle goes into the trail. Closing
the record and opening a successor ([0084](../0084-session-move/README.md)'s shape) was not chosen.
The running process would go on holding the old id in `WARD_AGENT`, and a reopened attending would
lose its place as the floor's earliest-opened session
([0093](../0093-attending-by-opening/README.md)).

## Serves intent

- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md),
  _The harness handle_. The handle is how a session's run is found again to resume it and to reflect
  over it. This entry keeps the recorded handle pointing at the run the human is in. Each run the
  session held before stays recorded, so reflection can still find it. The slice speaks of one
  handle per session, which is intent feedback IF-001.
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md). How
  a harness reports a boundary stays behind the adapter, as one optional reader. A harness that
  hands its command nothing, or that keeps its run through a clear, leaves the reader out, and
  nothing else changes.
- [`intent/02-subsystems/00-metadata-store.md`](../../intent/02-subsystems/00-metadata-store.md).
  The write goes through Ward's own store path: its lock, its validation, its format guard and its
  journal commit. It is not a write beside Ward, and no hook refuses or edits anything of the
  human's.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md). **§16**:
  the record tells the truth about which run a session is. **§20**: when the record cannot be moved,
  `ward whoami` still says so.

## Scope

- **In:**
  - The at-start command names the handle its run was launched or resumed under:
    `ward whoami --at-start --launched-as HANDLE 2>/dev/null || true`. It is composed per launch,
    resume and restart, inside the one `--settings` 0106 passes.
  - `ward whoami --at-start --launched-as HANDLE` reads the harness's input from stdin, for at most
    one second and never from a terminal. The adapter of the launched handle interprets it. When the
    input says `clear` and the verdict below allows it, the command writes the new handle and a
    `cleared` event (with `handle`, the earlier run) in one commit, `Record cleared on session ID`.
    It prints the usual statement afterwards, so the cleared run is shown `verified … run`.
  - The session event `cleared` and its `handle` field, behind workspace format level 6.
  - `ward session locate` names each earlier run, located as the current one is, found or gone
    (text, and `earlier` in `--json`). `ward session show` prints `cleared (was HANDLE)`. The
    reflection packet gives each session's earlier histories (`earlier`), and counts them in what is
    readable.
  - The Claude Code adapter's `boundaryInput`, which reads the hook input's `source` and
    `session_id`.
- **Deferred:**
  - _The second harness._ It has no hooks and gets no at-start command
    ([0106](../0106-whoami-at-start/README.md), deferred). Whether its own clear mints a new run is
    unmeasured. This is safe to defer because its adapter leaves `boundaryInput` out, and then the
    command reads no input and writes nothing.
  - _Sessions Ward did not launch._ They are passed no command, so a clear in one still leaves the
    record behind. This is safe to defer because `whoami`'s run check reports it, as before, and the
    guidance tells such a session to record itself.
  - _A clear while the store lock is held for more than two seconds._ The write gives up and the
    record keeps the old handle until the next clear. This is safe to defer because nothing is lost
    and `whoami` reports the mismatch. A later boundary of the same run cannot repair it either,
    because only a clear may write.
  - _Guidance text._ The installed `AGENTS.md` already says a launched session is shown `whoami`
    after a clear. That stays true, and nothing in it asks an agent to do anything about a clear, so
    the template is unchanged.
- **Acceptance:**
  1. `bun test test/agent/after-clear.test.ts`:
     - The verdict table records a clear of the launched run, and a second clear of the same run.
       Every other row declines: a start, a resume, a compaction, an inherited declaration, a stale
       process after a later launch, a return to an earlier run, a closed session, another machine's
       session, a record with no machine or no handle, a handle of another harness, and a new run
       already held by another open session.
     - Through the CLI with a stub harness, a launched floor session's command names its handle.
       After a clear, the record holds the new handle with `cleared` keeping the old one, and the
       commit is made. A repeated hook writes nothing more. `whoami` reads verified. A resume passes
       `--resume NEW` and a command naming `claude:NEW`. A second clear in the resumed run follows
       on, and a stale run's clear does not.
     - Show, locate and the reflection packet name the earlier history.
     - Nothing moves for a start, a resume, a compaction, an inherited run, the pre-0107 command,
       unreadable or missing input, or an unrecorded declaration.
     - A workspace at format 5 keeps its record and prints what `whoami` always printed.
  2. `bun test test/agent/launch.test.ts test/agent/floor-sessions.test.ts`: launches and resumes
     carry the command naming their own handle.
  3. `bun test test/store/format.test.ts`: the shapes are pinned at format 6.
  4. By hand, with real Claude Code 2.1.332 on a private tmux server, a scratch workspace and a
     scratch configuration, through `ward session open --floor N --detach`, in the fullscreen
     renderer and in the main-screen renderer (`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`,
     `alternate_on` 0):
     - After `/clear`, the record moves, and the first request after the clear carries
       `SessionStart:clear hook success` with `verified record, machine, run`.
     - `ward session restart` resumes the new run id and shows only the conversation after the
       clear, in both renderers.
     - In the fullscreen run, a second `/clear`, `/exit` and `ward session resume --detach` follow
       the chain. `ward session locate` then shows the current history and both earlier ones as
       found.
     - A stray run carrying the same `WARD_AGENT` and a Ward-shaped command for another handle is
       cleared, and the record does not move.
  5. `env -u WARD_AGENT mise run check` is green.

## Design

### What was measured

On Claude Code 2.1.332, with logging hooks passed in `--settings`:

- `/clear` fires `SessionEnd` with `reason: "clear"` and the **old** `session_id`, then
  `SessionStart` with `source: "clear"` and the **new** one. Neither event names both runs.
- In the hook's environment after the clear, `CLAUDE_CODE_SESSION_ID` is the new id, and
  `CLAUDE_PID` (the hook's parent) is unchanged. It is the same process, whose command line still
  carries the original `--session-id`.
- A clear writes the new run's transcript at once, with the `/clear` itself in it, before any
  message is sent. So a session cleared and left at once still resumes under the new handle rather
  than reading as gone.
- On `/exit`, Claude Code itself names the new id for `--resume`. `claude --resume NEW` shows only
  what followed the clear, and `--resume OLD` shows what preceded it.
- The hook command gets its input on stdin and the stdin is closed. With stdin held open by hand,
  the bounded read lets the command answer and exit 0 after 1.1 s.

### Decisions

- _The write happens in the hook, as a narrow exception._ The earlier positions read against hooks
  as places for record writes. 0029 built the handle so that no hook had to capture it, and kept a
  `SessionStart` capture only as its designed fallback. 0103 found that no other hook point earned
  its place. The store's intent declines a hook that refuses the human's hand edits. Each of those
  was about cost to the agent, about a mechanism that stands between the human and their own files,
  or about doing in a hook what Ward could do at launch. None of them applies here. The id a clear
  mints exists only after the clear, inside the run, and Ward is not running then. The command is
  Ward's own verb, passed per launch, writing through the lock, the validation, the format guard and
  a journal commit. It refuses nothing, prints nothing new, and exits 0 whatever happens. It is
  narrowed to the one moment that needs it: it writes only when the harness says `clear`, only for
  the run Ward launched, and only for an open session of this machine.
- _Considered and rejected: mending the record at resume time instead._ Ward could notice at resume
  that the recorded transcript is older than another one and switch to it. That route was attractive
  because it puts no write in a hook. It lost because nothing in the transcripts links the run after
  a clear to the run before it (measured). A resume would have to guess between the human's other
  conversations in the same directory, and a guessed handle is the failure 0045 exists to prevent.
- _Considered and rejected: pairing `SessionEnd` with `SessionStart`._ Together they name both runs.
  But they are two processes, so the old id would have to be left in a file between them, the first
  file Ward would keep per run outside the record. The handle in the command already ties the run to
  the record.
- _A clear is told apart from an inherited declaration by the handle in the command._ `WARD_AGENT`
  travels into everything a run starts, so on its own it proves nothing. The command is passed on
  the launched process's own command line, and names the handle Ward started that process under. A
  run that merely inherited the declaration was not started by Ward with that line. If it was given
  a Ward-shaped command at all, the command names some other handle. Only a run started under the
  record's handle, or under a handle the record left by clears alone, may move it. The verdict
  checks four things:
  1. The harness reports `clear`.
  2. The session is open, on this machine, and holds a handle.
  3. The launched handle is the record's handle, or the record left it by a `cleared` event with no
     `opened` or `resumed` since.
  4. The new run is not one the session held before, and no other open session holds it.

  The record is read again under the lock before it is written.
- _The residual case, said once._ A second process started by hand with the identical command line
  (the same `--settings`, naming the record's current handle) and the same `WARD_AGENT` would pass
  the verdict if it were cleared. That process would be a second run of one conversation, which Ward
  never starts and which `ward doctor`'s shared-handle check already calls out between records.
  Telling it apart would need the process's own ancestry (`CLAUDE_PID`'s command line). That is one
  more spawn on every start for a case nobody has produced, so it is not built.
- _Same session, new handle; the old one kept on the event._ The ruled shape. The `cleared` event
  holds the handle it moved off. The record's `handle` is always the run to resume. The chain of
  earlier runs is the `cleared` events in order, so nothing else is stored.
- _A format level._ An older Ward rejects an unknown event, and would then fail to list the sessions
  of a workspace that holds one. Level 6 makes that a named refusal. The store already refuses the
  write into a workspace below the level, so a hook in a workspace that was not upgraded writes
  nothing and the run starts the same.
- _Only a clear writes; a compaction does not._ A compaction keeps its run id (measured in 0103:
  only a clear changes it), so it has nothing to record. A startup or a resume is the run Ward just
  started under the record's handle.
- _Bounded and silent._ The input is read for at most one second. The store lock is waited on for at
  most two, well inside the hook's five-second timeout. Any refusal is swallowed: a closed session,
  a held lock, a workspace below the level, a verdict that declines. The run then starts exactly as
  it did under 0106.

### Layout

`src/agent/after-clear.ts` owns the verdict (pure) and the write. It sits beside `at-start.ts`,
which now composes the command for a handle. `src/workspace/sessions.ts` gains `heldHandles` and
`clearedEvents`, which read a record's chain of runs for locate, the packet and the verdict. The
harness seam gains one optional method, `boundaryInput`, and `src/harness/claude.ts` reads Claude
Code's hook input. The CLI's `whoami --at-start` gains `--launched-as`, and reads stdin only when it
is given. The second adapter is untouched.

### Mechanisms

`launchSession`, `resumeSession` and `resumeRunOf` pass `atStartCommand(handle)`, so a launch, a
resume and a restart each name the run they start. The hook runs
`ward whoami --at-start --launched-as H`. Before it reads the statement, it lets the adapter read
stdin. On `clear`, `recordRunAfterClear` takes the store lock with a two-second bound, reads the
record again, applies the verdict, and writes the new handle with a `cleared` event. Then the
statement is read, and the run check holds against the new run id. A later resume or restart reads
`record.handle` exactly as it always did, so neither needed changing beyond the command it passes.
