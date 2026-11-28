# 0091 — Session restart

> `ward session restart` brings a live hosted run down cleanly at an idle prompt and starts the same
> conversation again in the same window, so the run picks up the newest installed harness; `--all`
> sweeps every live hosted run the same way, and `--upgrade` runs this machine's own upgrade command
> first.
>
> **Status:** proposed · **Started:** 2026-11-28

A running harness never picks up a newer binary. The process keeps the build it started with in
memory, even after the package manager has replaced it on disk: on the development machine a floor's
run started on Claude Code 2.1.325 was still running, six days later, from
`…/claude-code@latest/2.1.325.upgrading/claude` (what `lsof` shows its text mapping as), while
`claude --version` answered 2.1.332 and the 2.1.325 directory was gone. Today the only way onto the
new build is by hand: type the harness's exit into the window, then `ward session attach ID` to
re-create the run from its record — same handle, same conversation
([0031](../0031-detached-session-hosting/README.md)). Across a coordinator and four or five floors
that is a dozen careful keystrokes, each one a chance to type the exit into a run that is in the
middle of a turn.

This entry makes that one verb. It is built from parts that already exist: the read-back typing
discipline of [0067](../0067-floor-dispatch/README.md) and
[0076](../0076-tmux-remaining-races/README.md) to type the exit; the exit rule of
[0070](../0070-clean-exit-closes-window/README.md), whose measured exit codes say what a clean exit
looks like; the record half of `resumeSession` to re-create the run; the plan/`--go` shape of
[0068](../0068-bulk-session-resume/README.md) for the sweep; and the placement rules of
[0089](../0089-floor-attending/README.md) and [0090](../0090-floor-sessions-stay-home/README.md) for
where the window stands. What is new is telling an idle run from a busy one, restarting the run the
caller is itself standing in, and recording which harness version each launch ran.

## Serves intent

- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md)
  — _Open vs. running_ and _Resume_: a restart ends the running half and resumes the open half
  through the recorded handle, so the record's state never moves and the conversation continues; how
  a restart sits among the lifecycle operations is [IF-002](intent-feedback.md).
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  _Integrate behind a thin adapter_: everything that differs per harness (the exit line, the busy
  reading, the version) is the adapter's, and nothing harness-specific leaks into the verb; the
  surface grows past _start / handle / resume / locate_ ([IF-001](intent-feedback.md)).
- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — the live host is a cache over the record: the restarted run stands in its own floor's host,
  where placement says it belongs, whatever host the caller is in.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) —
  configuration on two axes: the upgrade command is machine configuration in the global layer alone,
  never a workspace record and never guessed.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§6**:
  each restart is check-then-do inside one critical section, and a sweep run twice restarts nothing
  the first run already brought current. **§11**: the harness version each launch ran is recorded
  provenance ([IF-003](intent-feedback.md)). **§18**: ending a run someone is using is refused
  rather than waited out. **§20**: a busy, unreadable or held run is a named refusal, never a guess.

## Scope

- **In:**
  - **The verb.** `ward session restart ID [--upgrade] [--json]` restarts one session.
    `ward session restart --all [--floor N] [--upgrade] [--go] [--json]` plans the sweep and, with
    `--go`, enacts it. There is no shell shorthand.
  - **Who can be restarted.** An `open` workspace- or floor-scope session whose latest launch was
    hosted and whose window is live on this machine, whose harness adapter can read its screen and
    knows its exit line. Task sessions are never hosted
    ([0068](../0068-bulk-session-resume/README.md)), so they are not candidates.
  - **The steps a session takes**, in a plan and as a single verb's precondition:

    | step          | what was found                                                            | single verb      | under `--all --go` |
    | ------------- | ------------------------------------------------------------------------- | ---------------- | ------------------ |
    | `restart`     | live, idle at an empty prompt                                             | restarted        | restarted          |
    | `self`        | the caller's own window (see _Restarting from inside_)                    | scheduled        | scheduled, last    |
    | `current`     | live and idle, and its recorded version is the one installed now          | restarted anyway | left               |
    | `busy`        | live and mid-turn: the harness says a turn is running                     | refused          | left               |
    | `no-prompt`   | live, and the screen shows no input line (a question, a dialog, a picker) | refused          | left               |
    | `draft`       | live and idle, and its input line holds someone's words                   | refused          | left               |
    | `unsupported` | live, but this build cannot read the harness's screen or has no exit line | refused          | left               |
    | `not-running` | no live window: an exited one kept, or none (`gone` in host terms)        | refused          | left               |
    | `elsewhere`   | the record names another machine                                          | refused          | left               |
    | `unknown`     | the host did not answer                                                   | refused          | left               |

    `draft` is only known once the exit line has been typed and read back, so a plan cannot show it;
    a plan shows `restart` and the enacted row says `refused: draft`. Sessions whose latest run was
    in the foreground, or that recorded themselves, are one count line, as in 0068.
  - **Order** under `--all`: as 0068 — the coordinator, then floors ascending, each floor's
    attending first, then its other sessions in the order they were opened — except that a `self`
    row always goes last. **`--floor N`** keeps the sessions whose window belongs in floor N's host.
  - **The shutdown.** Under the store lock: re-read the record and the window's binding; read the
    screen; refuse unless the adapter reads it idle; set the window to keep its pane on any exit;
    type the adapter's exit line through `typeLine`; wait for the pane to die, at most
    `EXIT_WAIT_MS` (5 s). Never a signal, never a kill, never a blind key.
  - **The relaunch.** Still under the lock: append `resumed` and respawn the run **in the same
    window and pane**, with `resumeArgv`, the session's environment and new tags — so its host, its
    index, its id and anyone looking at it all stay. Only a window standing in the wrong floor's
    host ([0090](../0090-floor-sessions-stay-home/README.md)) is instead placed afresh in its own
    floor's host (first, for the attending), and the held window closed once the new one stands.
  - **Restarting from inside.** When the caller's process stands in the target's own pane, the verb
    does every check that does not need the run idle, then hands the restart to a detached helper
    owned by the host server and returns `scheduled` at once. The helper waits for the run to go
    idle — the requesting turn to end — at most `TURN_GRACE_MS` (10 minutes), then does the shutdown
    and relaunch above. A helper that gives up records it.
  - **The upgrade.** `--upgrade` runs `harnesses.<name>.upgrade` from the global
    `~/.config/ward/config.md` — an argument list, run once per harness the invocation will touch,
    before any shutdown. Refused before anything happens when it is not configured; a non-zero exit
    stops the invocation with nothing restarted.
  - **Versions.** Each adapter says how its CLI reports its version. Every launch and resume reads
    it from the command it is about to run and records it on the `opened` or `resumed` event as
    `harnessVersion`. A restart reports `before` (the version recorded on the run's latest launch,
    or `unrecorded`) and `after` (the version recorded on the restart's own `resumed` event).
  - **Events.** A restart writes what a resume writes: `resumed` (with `harnessVersion`), or
    `resume-failed` with its cause when the relaunch fails after the run went down. A refusal writes
    nothing — except the helper's, which has no terminal to land on and appends `restart-withheld`
    with its reason ([open question 2](#open-questions)).
  - **Exit codes.** The single verb exits 0 for `restarted` or `scheduled`, 1 for a refusal or a
    failure, with no document on stdout for a refusal (the CLI's rule). The plan exits 0. An enacted
    sweep exits 1 when any row ended `failed` or `timeout`, or was left `busy`, `no-prompt`, `draft`
    or `unknown` — the things a rerun may change — and 0 otherwise; `current`, `not-running`,
    `elsewhere` and `unsupported` are standing facts and leave the code alone, as 0068's `gone`
    does.
  - **`--json`** emits `sessionRestartShape` for the single verb and `sessionRestartAllShape` for
    the sweep (shapes in _Mechanisms_); `ward schema session restart` is their union, told apart by
    `sessions`, as 0068 did for `session resume`.
  - **Flag refusals**, before anything is read: an ID beside `--all`; neither; `--go` or `--floor`
    without `--all`; `--upgrade` when the harness it would upgrade has no configured command.
  - **Doctor** prints the resolved `harnesses.<name>.upgrade` beside `agent.command`, and whether
    its program can be found.
  - **The workspace's `AGENTS.md`** gains one bullet under _Detached sessions_; the outgoing default
    goes in the lineage.
- **Deferred:**
  - **pi.** Measured on pi 1.4.0: `/quit` exits 0 at an idle prompt, and its slash menu draws below
    the line with a `→` mark. What a pi turn in progress looks like was not measured — a turn needs
    a model, and none was reachable offline — and the pi adapter has no input-line reader yet. Safe
    to defer because a pi session reads `unsupported`, is refused by name with its manual path
    (`/quit` in its window, then `ward session attach ID`), and nothing is typed into a screen this
    build cannot read. The pi reader and busy marker are one adapter change once measured.
  - **Waiting for another session's turn to end.** Refused, not waited for (_Decisions_). Safe to
    defer for good: the sweep is rerun at the human's pace, and its plan shows who is busy.
  - **Foreground runs.** Ward cannot type into a terminal it does not own. Safe to defer because
    such a run's human is at it, and `/exit` then `ward session resume ID` is two words.
  - **Restarting a run whose version is unrecorded only when it is behind.** A run launched before
    this entry has no `harnessVersion`, so the sweep restarts it whether or not it is current. Safe
    to defer because the cost is one needless restart per such run, once: its restart records a
    version, and the next sweep can judge it.
  - **Showing versions in `ward status`.** Safe to defer: `session show` already prints the events,
    and the version is on them.
- **Acceptance:**
  1. `env -u WARD_AGENT mise run check` is green.
  2. With the stand-in harness on a private tmux server, an idle floor attending restarted by
     `ward session restart ID --json` reports `restarted`, its window keeps its id and stays first
     in its floor's host, the stand-in was started again with `--resume` and the same native id, and
     the session gained exactly one `resumed` event carrying `harnessVersion`.
  3. The same against a stand-in drawing a busy status exits 1, types nothing (the pane's input is
     unchanged), writes no event and no commit, and leaves the window's exit rule `failed`.
  4. A stand-in whose line holds a draft exits 1 `draft`, and the draft is still on its line.
  5. A stand-in that ignores the exit line exits 1 `timeout` after `EXIT_WAIT_MS`, the run is still
     live, and the window's exit rule is `failed` again.
  6. From inside: a stand-in that runs `ward session restart $WARD_AGENT` as a child, then stays
     busy for two seconds, receives `scheduled`; the run is then restarted in place by the helper,
     and no pane on the server is left in a mode.
  7. `--all` across two floors with one busy, one current and one gone lists them in order; `--go`
     restarts the rest, leaves those three, and exits 1 for the busy one alone; a second `--go`
     after the busy one goes idle restarts it alone.
  8. A floor session whose window stands in another floor's host is restarted into its own floor's
     host, and the old host loses the window.
  9. `--upgrade` with no `harnesses.claude.upgrade` configured exits 1 before any host read; with
     one configured that exits 3, nothing is restarted.
  10. Each flag refusal exits 1 with empty stdout and no commit.

## Design

### Decisions

- **Refuse a busy run; never wait for it.** The alternative is to wait for idle, bounded. It is
  attractive because a sweep would then finish without a second pass. It lost on what was measured:
  on Claude Code 2.1.332, `/exit` typed and submitted while a turn is streaming does not queue
  behind the turn, as an ordinary message does ([0067](../0067-floor-dispatch/README.md)) — it ends
  the run at once, exit 0, the turn abandoned. So a restart that guessed wrong about idle would
  silently cut off work, and a wait has to guess when a turn has really ended: an agent's turn is
  tool call after tool call, idle for a moment between none of them, and a queued message or a
  background notice can start the next turn the instant one ends. Refusing names the session and
  leaves the call to whoever can see the work. The cost: a sweep run while floors are busy needs a
  second run later, which the plan makes cheap to judge.
- **Idle is read from the harness's own busy marker, before anything is typed.** The input line
  alone cannot say it: measured, Claude Code draws the same empty input line mid-turn as at rest,
  and `claudeInputLine` reads `""` on both. While a turn runs, its status row under the line ends
  `· esc to interrupt`, and a spinner row stands above the line; at rest the status row has no such
  clause. The adapter's new `busy(screen)` reads that row. It has to be read before typing, because
  typing the exit line hides it: with the slash menu open the status row drops the clause and the
  menu covers the spinner, mid-turn or not (measured). A screen that shows no input line at all — a
  permission question, which is a turn waiting on its human, or the startup trust question — is
  `no-prompt`, refused for the same reason 0067 never types into one: Enter there answers the
  question (measured here again, by accident: a stand-in helper that typed `/exit` and Enter into a
  run still showing the trust question made it exit 1, "No, exit").
- **Restart in place, not close and place.** The obvious build is `close` then `resumeSession`: the
  exit closes the window (0070), the resume places a new one. It lost three ways. A non-attending
  window would move to the end of its host. Anyone attached through a view would be moved off it,
  and an observer would be handed back to the shell, because their window went. And between the exit
  and the placement there is no window at all, so a concurrent `attach` would re-create the run
  itself and the restart would then place a second. Instead, just before typing the exit line, the
  restart sets the window to keep its pane whatever the exit (`remain-on-exit on`; tmux reads the
  rule when the pane dies, so it holds for the exit that follows — the inverse of 0070's note that
  setting it on an already-dead pane does nothing), and once the pane is dead, starts the new run in
  it with the same `respawn-pane` every placement already uses (`startRunArgv`), with new tags and
  the `failed` rule restored. Measured on tmux 3.8 with Claude Code 2.1.332: `/exit` left the pane
  dead with status 0, and the respawned run had the same window id, pane id and index and resumed
  the conversation. The cost: a window's `@ward_epoch` now names the launch that last ran in it
  rather than the one that created it; the binding check compares the window's epoch with the
  record's latest launch, which is exactly what the relaunch sets, but every reader of the tag has
  to be checked against the new meaning when this is built.
- **A misplaced window is re-placed, not respawned.** Respawning in place would keep a floor session
  in another floor's host, which 0090 made a doctor finding. A restart already pays for a new run,
  so it places that run where placement says — its own floor's host, first for the attending — and
  closes the held window once the new one stands, as `resumeSession` clears a dead one. The cost:
  that one case loses the in-place benefits; it is the case 0090 wants to age out.
- **From inside, a detached helper owned by the host server.** A run cannot be ended by a process it
  is waiting on: the `ward` an agent runs as a tool call is that run's child, and the tool call is
  the turn that is still going. Refusing with "run this from elsewhere" was weighed and lost,
  because the session that most wants its own restart is the one with nobody else at hand. The
  helper is `tmux run-shell -b` — a child of the tmux server, not of the pane — running
  `ward session restart ID --after-turn` with the caller's Ward environment spelled out (a run-shell
  command runs in the server's environment, not the caller's). Measured end to end on a private
  server: real Claude Code ran the helper as a Bash tool call, the turn went on for four more
  seconds, the helper saw the run go idle 0.2 s after the turn ended, typed `/exit`, saw the window
  go within 0.1 s, re-created the run at the same index, and the resumed run showed the whole
  conversation, the requesting turn included. A plain `nohup … &` from the tool call survived too
  (re-parented to launchd), and lost anyway: whether a harness reaps what its tool calls left behind
  is the harness's business and can change in any release, while the host server is Ward's own seam.
  The helper must print nothing and always exit 0: measured, run-shell shows a command's output, or
  a non-zero exit status, in view mode over a pane — which would put the restarted run's pane in a
  mode, where `typeLine` and the human both lose it. So the helper's command redirects to
  `/dev/null` and ends `; exit 0`, and reports only through the record.
- **What "mid-turn" means when the caller is the run itself.** From inside, the run is mid-turn by
  construction — its turn is the one running the verb — so the inside check comes first and the busy
  check is the helper's, after the turn. Waiting there does not contradict refusing a busy run: the
  turn being waited out is the requester's own, and its ending is what the request means. What the
  helper cannot know is whether the idle screen it sees is the end of _that_ turn or a pause before
  the next one the agent chose to start. It takes the first idle screen. The two readings — wait for
  the requesting turn, or refuse self-restart — are laid out in [open question 1](#open-questions);
  this entry builds the first.
- **`harnesses.<name>.upgrade`, global layer only.** `agent.upgrade` beside `agent.command` was the
  first candidate, since the command is "how this harness is installed here". It lost twice. The
  agent block is also read from `workspace.md`, and a command stored in a record that travels by git
  is a command a pull can change and Ward then runs — the trust model
  [0065](../0065-external-checkouts-and-repo-commands/README.md) set for
  `repositories.<name>.update`. And a sweep crosses harnesses: handles route by prefix, so one
  workspace can hold claude and pi sessions, and one `agent.upgrade` could only upgrade the
  configured one. The key is the adapter's name, the same string as the handle prefix. Ward never
  guesses: no `brew` or `npm` is assumed, and `--upgrade` with nothing configured is refused.
- **Record the version at every launch.** The run's own version cannot be read from outside it: the
  argv names a symlink that has since moved, macOS does not let `ps` read another process's
  environment (where Claude Code's `CLAUDE_CODE_EXECPATH` names its versioned path), and the text
  mapping `lsof` reports is the package manager's layout, which Ward would be parsing per install
  method. Asking the binary at launch is one spawn — measured 0.02 s for `claude --version`, 0.13 s
  for `pi --version` — and it answers for exactly the command about to run. The cost: a launch takes
  that much longer, and a version read fails soft (absent, never a refused launch).
- **`current` is a sweep's word, not a single restart's.** A sweep after an upgrade wants the runs
  that are behind; a run already on the installed version is left. A single named restart does what
  it is told — it may be wanted for a changed setting or plugin, not a version — so it restarts a
  current run too. The cost: `--all` cannot be used to restart everything regardless; naming them
  one by one can.
- **A restart of a run that is not running is refused, not turned into a resume.** It would be one
  less command. It lost because the two verbs would then overlap without a rule a reader could hold:
  `resume` already brings back a run that is down, onto whatever binary is installed. Restart is the
  verb for a run that is up.
- **The lock spans the shutdown.** Taking it only for the record writes would leave a gap, between
  the exit and the respawn, in which another verb sees a dead window and acts on it. Holding it
  costs other writers at most `EXIT_WAIT_MS` (5 s, against a measured 0.1 s), which stays inside the
  store's own 10 s wait. Under `--all` it is taken per session, never for the sweep.

### Layout

`src/agent/restart.ts` owns the step vocabulary, the plan, the shutdown and the relaunch, as
`resume-all.ts` owns resume's; it enacts through the record half of `resumeSession` (recording
`resumed` under a guard) and the host seam, and nothing else knows the steps. The harness adapter
gains three optional members, none of which the verb reads by harness name: `exitLine` (`/exit`,
`/quit`), `busy(screen)`, and `version` (`{ argv, parse }`). The host seam gains three: `hold` (keep
the pane on the coming exit), `relaunch` (respawn a run in a held window with new tags — the same
invocation as placement's), and `runDetached` (the helper), plus `callerWindow` (the window the
calling process stands in, when it stands in this host at all). The upgrade runner is the one
`src/workspace/commands.ts` already is for repository commands. The CLI owns the flags, the refusals
between them, and the two renderings.

### Mechanisms

- **Inside or not.** `callerWindow` answers only when the caller's `TMUX` names the host's own
  server, then asks it which window `TMUX_PANE` is in. Equal to the target's window means inside. It
  is the pane, not `WARD_AGENT`, that decides: a subagent of the run carries its own session id but
  stands in the same pane, and ending that pane ends it too.
- **The shutdown, in host calls.** `find` → `typeLine` with an `idle` predicate (the adapter's
  `!busy`, checked on typeLine's first screen read, so one capture serves both) and the exit line →
  poll `#{pane_dead}` every 100 ms. Before the typing, `hold`; on any outcome that leaves the run up
  — withheld, absent, unknown, timeout — the `failed` rule is restored, so a run that exits later
  closes its window as usual. A pane that died non-zero is relaunched anyway, with its cause on the
  `resumed` event, as `resumeSession` records a previous failed run.
- **The residual race.** The busy reading comes from the screen before typing; the submit check of
  0076 then guards the input rows, but measured, those rows look the same mid-turn and at rest once
  the slash menu is open. A turn that starts inside the few milliseconds between the reading and the
  Enter — a message queued by someone else, a background task's notice — would be cut off. Nothing
  Ward types starts one: a hand-off nudge typed meanwhile makes the read-back differ, and typeLine
  withholds.
- **The helper.** `runDetached` is
  `run-shell -b -t <the target pane> 'cd <root> && env
  <WARD_* vars> <ward> session restart <ID> --after-turn >/dev/null 2>&1; exit 0'`,
  every substituted value shell-quoted and `#` doubled (run-shell expands formats). `--after-turn`
  is not in the help; it is refused unless `WARD_RESTART_OF` names the same ID, which only the
  scheduling verb sets, so the waiting form is never a public way around the busy refusal. The
  helper polls the screen every 500 ms for idle within `TURN_GRACE_MS`, then takes the ordinary
  path. A `self` row in a sweep is scheduled the same way after every other row has been enacted, so
  the caller sees every other outcome before it ends its turn.
- **Versions.** Claude Code prints `2.1.332 (Claude Code)`, pi prints `1.4.0`; each adapter's
  `parse` takes the leading version and nothing else. The read runs the resolved command (the
  `WARD_<HARNESS>_BIN` override, then `agent.command`, then the default) with a 5 s bound. The
  installed version reported by a sweep is read once per harness, after any upgrade.
- **Shapes.** `sessionRestartShape`:
  `{ session, outcome: restarted | scheduled, window: { group,
  window, inPlace }, version: { before, after }, upgrade? }`,
  where `before` and `after` are strings or `null` (unrecorded) and `upgrade` is
  `{ harness, command, exitCode, installed: { before, after
  } }`. `sessionRestartAllShape`:
  `{ enacted, upgrade?: [...], installed: { <harness>: version },
  sessions: [{ id, floor, attending, step, outcome?, reason?, version: { before, after } }],
  unhosted }`.
- **The record.** `harnessVersion` is an optional field on `opened` and `resumed`, and
  `restart-withheld` (with `cause`) a new event. The new event is what a Ward one level back would
  reject, so the format level rises to 5 and `record-shapes.json` is re-pinned; the field alone
  would not need it (an older Ward drops it when it rewrites a trail, and the only cost is a later
  `unrecorded`).

### Test plan

- **Fast tier.** The adapter: `claudeBusy` and `claudeInputLine` against the screens captured for
  this entry from Claude Code 2.1.332 (idle, mid-turn, slash menu open mid-turn and at rest, after a
  turn, trust question, API-key question), kept as fixtures; `exitLine`; `version.parse` for both
  harnesses' outputs and for garbage. The planner in `test/agent/restart.test.ts` against the fake
  host: the step table row by row, the order with a `self` row, `--floor`, `current` against
  recorded and unrecorded versions, that a plan writes nothing, the exit-code verdicts, and enacting
  with an injected relaunch. The flag refusals as a table. The config schema and doctor's line for
  `harnesses.<name>.upgrade`. `harnessVersion` on `opened`/`resumed` and absent on a failed read.
  The format guard: the verb in `REFUSED`, the level, the re-pinned shapes.
  `ward schema session
  restart`.
- **Scenario and conformance** (`test/host/tmux-scenarios.ts`, recorded on 3.8): `holding-an-exit`
  (hold, the stand-in exits 0, the pane is dead with status 0, `relaunch` keeps the window and pane
  ids and index and sets new tags and the `failed` rule); `typing-the-exit-while-busy` (withheld
  `busy` on the first read, nothing sent); `the-exit-is-ignored` (timeout, rule restored);
  `a-detached-helper` (the `run-shell -b` argv, and that its pane is not left in a mode). Fault
  cases script a pane that dies a poll late and a window that goes between the hold and the typing.
- **Live tier** (`test/host/tmux-restart-live.test.ts`): acceptance checks 2 to 8 against the sh
  stand-in of 0067, extended to draw a busy status row on cue, to ignore its exit line on cue, and
  to run a command as a child (the inside case). The attach-view case: a pty client attached through
  a view is still looking at the same window after the restart.
- **Against the real harness, by hand, before each build that touches the busy reader:** the probe
  this entry was designed from — Claude Code under `env -i` with a scratch `CLAUDE_CONFIG_DIR`, a
  dummy key and `ANTHROPIC_BASE_URL` pointed at a local stub that can hold a turn open and can
  answer with a `Bash` tool call — re-run on the new version, its screens re-captured as fixtures.
  It never runs at the workspace root and never with a real account.

## Open questions

1. **Self-restart: wait for the requesting turn, or refuse it?** Built here: the helper waits up to
   ten minutes for the first idle screen. The risk is the one in _The residual race_, larger: an
   agent that calls the verb and keeps working through more tool calls is idle for no moment between
   them, so the restart lands when it finally stops, which is what was asked — but if the agent
   stops and a queued message starts a new turn, the restart may land on that turn's first instant.
   The alternative is to refuse self-restart and print the command to run from another window; it is
   simpler and never cuts a turn, and it gives up the case that most wants the verb. A third: the
   scheduling verb tells the agent to end its turn now, and the helper waits only a short grace (30
   s) before giving up. Recommendation: the built behavior with the short grace — the agent is told,
   in the verb's output, that the restart happens when its turn ends.
2. **Where a helper that gives up says so.** Built here: a new `restart-withheld` event, which
   raises the format level for one rarely written event. The alternative is to write nothing, as
   every other refusal does, and accept that an agent told `scheduled` may find itself still on the
   old build with no trace why. Recommendation: the event; the sweep already reads events, and the
   format level is cheap now that every machine upgrades through `ward workspace upgrade`.
3. **Should `--all` be able to restart current runs?** A `--force` (or `--even-current`) would make
   the sweep useful for a changed setting or plugin. Left out until wanted.
