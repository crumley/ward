# 0118 — Rex as a session host: the first slice

> A run can be placed in a Rex server, found again, shown with its own report of whether it is busy,
> and closed — with `agent.host: rex` in a machine's configuration and no change to any record
> shape. Everything else a host does for Ward stays tmux's, and the seam now says so.
>
> **Status:** built — awaiting review · **Started:** 2026-12-10 · **Partly superseded:** where the
> binding lives, and finding a run by its pid, by [0124](../0124-rex-host-in-the-record/README.md)

[0117](../0117-hosts-beside-tmux/README.md) found that tmux cannot say whether the program in a
window is busy, and that Rex can: it answers the Program Status Protocol's support query (OSC 7501),
Claude Code and pi then report themselves, and Rex keeps each terminal's report. It recommended Rex
as a second detached host, chosen per machine, and an order of work whose early steps were a
refactor, intent, and a format level. Re-measured against Rex 1.0.1 (API revision 31), several of
0117's findings moved: per-terminal environment exists (`--env`), `REX_SESSION` is no longer set, a
CLI call costs about 30 ms, and Rex resumes Claude Code and pi on its own by default.

This entry is the smallest step that shows the point of the whole: one real session placed in Rex,
its busy state read from the run itself and shown where a human looks — `ward session show` and
`ward status` — and closed, before any of the larger steps are built. It takes no format level. The
binding Rex needs is kept where tmux keeps its tags, outside the record, so no record shape changes
and no Ward of any age misreads what this one writes.

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — a second technique behind the multiplexer contract: start detached, keep alive, map a recorded
  session to its live run by an identifier nothing else comes to wear (Rex's ids, checked against
  the process the launch started), tear down only by a deliberate close, and label the run as a
  human finds the work.
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  _Integrate behind a thin adapter_: the busy state is the harness's own word, carried by the host;
  Ward reads no harness's screen for it.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§19**:
  two hosting techniques behind one contract, the second built to the size of what it can honestly
  do; **§20**: a report the host kept but its run did not make now is said to be unbelieved, with
  why, never shown as the run's state.

## Scope

- **In:**
  - `agent.host: rex` in a machine's configuration (`~/.config/ward/config.md`) places a detached
    launch in Rex. The workspace record's `agent:` block does not take `rex`
    ([decisions](#decisions), _one host per machine_).
  - `src/host/rex.ts`: `check` (refused legibly below API revision 31 or with no server), `place`
    (one Rex session per floor, one window per run, the program started with no login shell and kept
    open when it exits, `WARD_AGENT` given with Rex's own `--env`), `find` (by the run's block id
    and a check that the block still holds the process the launch started), `close`, `programState`
    (the run's own report, believed only from the run), and `whereToWatch`.
  - The run's state on `ward session show` (and `--json`'s `live.program`) and on its `ward status`
    row (`run` in `--json`), shown as `[rex: working]` and the like.
  - The seam split into a placement core and the full host ([decisions](#decisions), _the seam_),
    with every verb that needs more than placement refusing a Rex-hosted run by name: attach and
    observe, the hand-off line, restart, and session move.
  - A scripted Rex runner and its transcripts for the fast tier, a conformance tier against a
    private Rex server, and a CLI case through the whole slice; both real-Rex files skip themselves
    where `rex` is not installed.
- **Deferred:**
  - **Attach and observe.** Rex has no terminal client and no read-only view; a human watches in the
    Rex app, found by the floor's session label and the window's. Safe to defer because both verbs
    refuse a Rex-hosted run with where to watch it. Whether a host with no terminal client meets the
    intent's attach and observe constraints is a question for intent, raised by the review of 0117
    and not by this build.
  - **Restart, the hand-off line, names and attending order, session and floor and task moves.**
    Each needs a capability of the full host (typing, relaunching, arranging). Safe to defer because
    each refuses a Rex-hosted run by name, or (floor and task moves, which only read the live state)
    reads it from Rex and refuses while it runs, as for tmux.
  - **Doctor's findings, `resume --all`, reboot and Rex's own resume.** Rex restores its terminals
    after a server restart and, by default, resumes Claude Code and pi in them outside Ward. This
    slice leaves Rex's resume token in the launch, so Rex may resume; a later entry reconciles what
    Rex resumed with the record. Safe to defer because a restored block holds a new process, which
    this slice already reads as no run of the session's (_Mechanisms_), and never ends.
  - **The format level, and the record naming Rex.** Safe to defer as long as Rex hosting is tried
    in scratch workspaces: the binding is machine-local ([decisions](#decisions), _where the binding
    lives_), and a Ward on another machine, or one whose state directory was cleared, reads a
    Rex-hosted session as a foreground run.
  - **Linux, and CI with a real Rex.** Rex is not installed on the CI runners; the transcripts are
    what CI proves. Safe to defer because the live tiers run wherever Rex is installed.
- **Acceptance:**
  1. `env -u WARD_AGENT mise run check` is green.
  2. `bun test test/host/rex-scripted.test.ts` plays every scenario back from its transcript.
  3. Where Rex is installed, `bun test test/host/rex-conformance-live.test.ts` and
     `bun test test/cli/rex-session-live.test.ts` pass against a private server they start and stop.
  4. In a scratch workspace with `agent.host: rex`, `WARD_CONFIG_DIR`, `WARD_STATE_DIR` and
     `WARD_REX_SERVER` naming a private server: `ward session open --detach` places a Claude Code
     run, `ward session show ID` and `ward status` say what it reports as it changes, and
     `ward session close ID` ends its window.

## Design

### Decisions

- **The seam: a placement core, and the full host beside it.** `PlacementHost` holds what every host
  does — `check`, `prepare`, `place`, `find`, `close`, and the optional `programState`,
  `joinCommand` and `whereToWatch`; `SessionHost` extends it with the 20 methods tmux answers for
  joining, arranging, typing, relaunching and hygiene, grouped by the verbs that ask for them. A
  caller that needs more than placement asks `fullHost(host)` and refuses legibly when there is
  none. The alternative was one interface with every tmux-shaped method optional. It was attractive
  because each method could arrive on Rex one at a time. It lost because each of the hundred or so
  calls of those methods, in the code and its tests, would have had to handle a missing method it
  can never meet on tmux, and a `?.()` that quietly does nothing is the stub-that-lies this split
  exists to avoid. The cost: a capability group arrives on Rex whole, and the split is two tiers
  until a second host needs a third.
- **Where the binding lives: in this machine's Ward state, never in the record.** Rex has no tags.
  The Rex host keeps what tmux would stamp on a window — session, epoch, workspace, floor — in one
  small file per placed run (`rex/runs/<session>/<epoch>.json` under `WARD_STATE_DIR`) beside Rex's
  ids for it and the process the launch started, and one per floor group. The launch event records
  no `host`, and `hostedBy` learns `rex` from the binding. The alternative was 0117's: a `rex` value
  on the launch event and Rex's id beside it. It was attractive because the record would then say
  where every run went, on every machine. It lost, for this slice, because it widens the session
  record's shape, so it needs a format level, and an older Ward fails on such a record wherever it
  lists sessions. The cost is the one 0117 named for this shape: a cleared state directory turns a
  live Rex run into one Ward cannot find, and another machine reads it as a foreground run (which it
  cannot resume either: the history is on this machine). Recording the host on the event, at a
  format level, is the step after this one.
- **Found by id and process, not by id alone.** A Rex id survives a server restart, but the block
  comes back holding a fresh login shell (measured by 0117 and the review of it). A binding is the
  run's only while the block's process is the pid the launch started, or the block has ended with
  that run's exit kept; a block holding anything else reads as no window, and `close` refuses to end
  it, because that would end a process the session never started.
- **The run's report is believed only from the run.** Rex keeps a report after the program that made
  it has gone: an `idle` report survived both a clean exit and a kill (measured). A report counts
  while the block still runs the placed process and the report's owner is the terminal's foreground
  process now, by pid and name; otherwise the state is `unreported`, with why.
- **Every window is kept open when its run ends.** Rex fixes a terminal's exit rule at creation, and
  its default closes after a failure as readily as after a clean exit, losing
  [0070](../0070-clean-exit-closes-window/README.md)'s evidence. So every run is placed with
  `--keep-open`, and how it ended is read back: an exit status, `0` included, or a signal (Rex says
  `exit_code: -1, error: "signal: killed"`, read as `SIGKILL`). This differs from tmux, which closes
  the window of a clean exit: on Rex a clean exit reads `exited 0, window kept` until the session is
  closed. Closing a clean exit's window on the next read (0117's proposal) is left for the reboot
  entry, since it ends nothing live but belongs with the rest of Rex's window hygiene.
- **The `rex` CLI's `--json`, with a minimum API revision.** Every call is
  `rex -S SERVER
  --autostart=false --timeout 5s …`: the CLI is the surface Rex documents as
  stable, a call costs about 30 ms, and `--autostart=false` keeps Ward from ever starting a server,
  which would inherit Ward's environment and hand it to every terminal. `check` refuses a server
  below API revision 31, the one this host was measured on. The socket API was the alternative, for
  speed; it lost because the CLI is now fast enough and the API moved thirteen revisions in two
  weeks.
- **One host per machine, from the machine's configuration.** `rex` is a value of the global
  configuration's `agent.host` and not of the workspace record's, whose schema is shared with every
  Ward that reads the record. The cost: a workspace cannot ask for Rex on behalf of its machines,
  which is what one host per machine means anyway.
- **The run's state appears on `status` only from a host that keeps the run's report.** The glance
  asks the host of each open hosted session only when that host has `programState`; tmux has none,
  so `ward status` spends no tmux call it did not spend before.
- **Rex's resume token stays in the launch.** Rex hands each terminal a token with which a program
  registers how to resume itself, and resumes it after a server restart. Removing it at launch
  (`env -u OSC7577_TOKEN`) would stop that. It is left, so Rex may resume Ward's runs, and a later
  entry reconciles a run Rex resumed with the record rather than forbidding it.

### Layout

- `src/host/rex.ts` is the one file that speaks Rex, as `src/host/tmux.ts` is for tmux: argv
  builders, the runner seam (`RexRunner`, after 0073's `TmuxRunner`), the binding files, and the
  readings the host decides on (`parseProcess`, `exitOf`, `believedState`), each exported for the
  tests.
- `src/host/host.ts` holds the two tiers; `src/host/index.ts` maps a kind to its host and answers
  `boundKind` for a launch whose event names none.
- `src/agent/host.ts` keeps the record-reading half: `hostedBy` reads the binding, `recordedHost`
  says what a launch event may carry, a host handed in for one kind is never asked about another's
  run, and the live state carries `program` from a host that keeps it.
- Tests: `test/host/scripted-rex.ts` (the recorder, the projection and normalizer, the player),
  `test/host/rex-scenarios.ts` (four scenarios and the stand-in run), `test/host/private-rex.ts` (a
  private server), with the scripted, conformance and CLI files beside them.

### Mechanisms

- **Placement.** The floor's group binding names a Rex session on this server (by its `host_id`); if
  Rex still holds it, the run gets a new window there
  (`rex window new --session S LABEL
  --focus=false --keep-open --shell none --cwd DIR --env WARD_AGENT=ID --json -- CMD…`),
  else a new Rex session is made with the run as its first window
  (`rex new GROUP --window LABEL …`). The block's `process` is read once and its child's pid
  recorded in the run's binding. The group is labelled as tmux names a floor host, and the window as
  tmux labels a window, which is what a human looks for in the Rex app.
- **Find.** For each binding of the session: a binding made on another server is
  could-not-determine; no server at all (`rex` exits 4) is absence; a block Rex no longer holds
  (exit 3) is no window; a block whose run has ended is a dead window with how; a live block holding
  the recorded pid is the run; anything else is no window. Ownership is then 0031's rule unchanged:
  tag, epoch, and a group stamped with this workspace.
- **Close.** Only a window bound to the session, and only while its block holds the run or has
  ended; the binding is forgotten once Rex has closed the window or no longer holds it. The Rex
  session stays: Ward never ends a group, and Rex keeps a session with no windows.
- **Transcripts.** A Rex answer carries the account name, the server's home, layout geometry and
  revision counters, so each answer is projected to the fields the host reads before ids, pids,
  times and paths are normalized. A transcript is therefore exactly the contract Ward depends on,
  and each says which Rex recorded it (`recordedWith: rex 1.0.1 (api 31)`). Re-record with
  `WARD_RECORD_REX=1 bun test test/host/rex-conformance-live.test.ts`.
- **Measured here, on Rex 1.0.1 and Claude Code 2.1.332**, with a scratch Claude configuration, a
  dummy key and a local stand-in model, on a private server: Claude Code in a Rex window reports
  `blocked` (`permission`, "trust this folder") at the trust question, `idle` at its prompt,
  `working` within a second of a submitted turn, and `done` when the turn ends; a `working` report
  is dropped when its program exits, and an `idle` one is kept, owner and all; `--shell none` makes
  the program the block's child, so its pid is the launch's, and `env K=V PROGRAM` keeps it across
  the `exec`; Rex exits 3 for an id it does not hold and 4 when no server runs and autostart is off;
  a Rex session outlives its last window.
