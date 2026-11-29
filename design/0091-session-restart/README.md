# 0091 — Session restart

> `ward session restart` ends a live hosted run cleanly while it is idle and starts the same
> conversation again in the same window, so the run is on whatever harness build is installed now;
> `--all` does the same for every live hosted run.
>
> **Status:** built — awaiting review; partly superseded by
> [`0102-restart-at-real-prompts/`](../0102-restart-at-real-prompts/README.md) (the exit line, the
> screen readers, a withheld line's take-back, and the background-work question) · **Started:**
> 2026-11-28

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

This entry makes that one verb. Upgrading the harness stays the human's own act, done first, by
whatever means the machine installs it; restart only re-creates runs. It is built from parts that
already exist: the read-back typing of [0067](../0067-floor-dispatch/README.md) and
[0076](../0076-tmux-remaining-races/README.md) to type the exit; the exit rule of
[0070](../0070-clean-exit-closes-window/README.md), whose measured exit codes say what a clean exit
looks like; the record half of `resumeSession` to re-create the run; the plan/`--go` shape of
[0068](../0068-bulk-session-resume/README.md) for the sweep; and the placement rules of
[0089](../0089-floor-attending/README.md) and [0090](../0090-floor-sessions-stay-home/README.md) for
where the window stands. What is new is telling an idle run from a busy one without guessing, and
restarting the run the caller itself stands in.

## Serves intent

- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md)
  — _Open vs. running_ and _Resume_: a restart ends the running half and resumes the open half
  through the recorded handle, so the record's state never moves and the conversation continues; how
  a restart sits among the lifecycle operations is [IF-002](intent-feedback.md).
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  _Integrate behind a thin adapter_: the exit line and the baseline busy reading are the adapter's,
  and nothing harness-specific leaks into the verb; the surface grows past _start / handle / resume
  / locate_ ([IF-001](intent-feedback.md)).
- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — the live host is a cache over the record: the restarted run stands in its own floor's host,
  where placement says it belongs, whatever host the caller is in; and the host, not the screen, is
  where a run's own report of its state is read once the host keeps one.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§19**:
  the busy signal is two techniques behind one contract, with the rule that converges them. **§6**:
  each restart is check-then-do inside one critical section. **§18**: ending a run someone is using
  is refused rather than waited out. **§20**: a busy, unreadable or held run is a named refusal,
  never a guess.

## Scope

- **In:**
  - **The verb.** `ward session restart ID [--json]` restarts one session.
    `ward session restart --all [--floor N] [--go] [--json]` plans the sweep and, with `--go`,
    enacts it. There is no upgrade step and no shell shorthand.
  - **Who can be restarted.** An `open` workspace- or floor-scope session whose latest launch was
    hosted and whose window is live on this machine, whose harness adapter knows its exit line. Task
    sessions are never hosted ([0068](../0068-bulk-session-resume/README.md)), so they are not
    candidates.
  - **The steps a session takes**, in a plan and as the single verb's precondition:

    | step          | what was found                                                                      | single verb | under `--all --go` |
    | ------------- | ----------------------------------------------------------------------------------- | ----------- | ------------------ |
    | `restart`     | live, and its state reads idle (_The busy signal_)                                  | restarted   | restarted          |
    | `self`        | the caller's own window (see _Restarting from inside_)                              | scheduled   | scheduled, last    |
    | `busy`        | live, and its state reads working or blocked                                        | refused     | left               |
    | `no-prompt`   | live, state not reported, and the screen shows no input line (a question, a dialog) | refused     | left               |
    | `draft`       | live and idle, and its input line holds someone's words                             | refused     | left               |
    | `unsupported` | live, and neither technique can read this harness's state, or it has no exit line   | refused     | left               |
    | `no-history`  | live, but its harness has written no history to resume from yet                     | refused     | left               |
    | `not-running` | no live window: an exited one kept, or none (`gone` in host terms)                  | refused     | left               |
    | `elsewhere`   | the record names another machine                                                    | refused     | left               |
    | `unknown`     | the host did not answer                                                             | refused     | left               |

    `draft` is only known once the exit line has been typed and read back, so a plan cannot show it;
    a plan shows `restart` and the enacted row says `refused: draft`. `no-history` was added by the
    build ([build log](build-log.md)): Claude Code writes no transcript before a run's first
    message, so ending such a run would leave nothing to resume. Sessions whose latest run was in
    the foreground, or that recorded themselves, are one count line, as in 0068.
  - **Order** under `--all`: as 0068 — the coordinator, then floors ascending, each floor's
    attending first, then its other sessions in the order they were opened — except that a `self`
    row always goes last. **`--floor N`** keeps the sessions whose window belongs in floor N's host.
  - **The busy signal**, two techniques behind one adapter-and-host contract (_Decisions_):
    - **Program status** (preferred): the run's own Program Status Protocol report (OSC 7501), read
      from the host as `#{pane_program_state}`, wherever the host keeps it. `idle`, `done` and
      `error` read idle; `working` and `blocked` read busy; nothing reported falls to the baseline.
    - **The screen** (baseline): the adapter's `busy(screen)`, for Claude Code the
      `· esc to interrupt` clause of its status row, read before anything is typed; a screen with no
      input line is `no-prompt`.
  - **The shutdown.** Under the store lock: re-read the record and the window's binding; read the
    state; refuse unless it reads idle; set the window to keep its pane on any exit; type the
    adapter's exit line through `typeLine` (whose read-back is what finds a `draft`); wait for the
    pane to die, at most `EXIT_WAIT_MS` (5 s). Never a signal, never a kill, never a blind key.
  - **The relaunch.** Still under the lock: append `resumed` and respawn the run **in the same
    window and pane**, with `resumeArgv`, the session's environment and new tags — so its host, its
    index, its id and anyone looking at it all stay. Only a window standing in the wrong floor's
    host ([0090](../0090-floor-sessions-stay-home/README.md)) is instead placed afresh in its own
    floor's host (first, for the attending), and the held window closed once the new one stands.
  - **Restarting from inside.** When the caller's process stands in the target's own pane, the verb
    does every check that does not need the run idle, then hands the restart to a detached helper
    owned by the host server and returns `scheduled` at once, its output telling the agent to end
    its turn now. The helper waits for the run to read idle — the requesting turn to end — at most
    `TURN_GRACE_MS` (30 s), then does the shutdown and relaunch above.
  - **A withheld restart is never silent.** A helper that gives up — the turn did not end within the
    grace, or the shutdown was refused or timed out — writes a **restart notice** to this machine's
    Ward state (`WARD_STATE_DIR/restarts/<workspace-id>/<session-id>.md`): when, which step stopped
    it, and the command that retries. `ward session show ID` prints it, and its `--json` carries it
    as `restartWithheld`; `ward doctor` reports it as a finding with that command. The next launch,
    resume or restart of the session, or its close, removes it. The scheduling verb's output says
    where to look. The notice is not a workspace record, so it travels nowhere and changes no record
    shape.
  - **Events.** A restart writes what a resume writes: `resumed`, or `resume-failed` with its cause
    when the relaunch fails after the run went down. A refusal writes no event. The record shape
    does not change, so the format level ([0066](../0066-workspace-format-guard/README.md)) stays
    where it is.
  - **Exit codes.** The single verb exits 0 for `restarted` or `scheduled`, 1 for a refusal or a
    failure, with no document on stdout for a refusal (the CLI's rule). The plan exits 0. An enacted
    sweep exits 1 when any row ended `failed` or `timeout`, or was left `busy`, `no-prompt`, `draft`
    `unknown` or `no-history` — the things a rerun may change — and 0 otherwise; `not-running`,
    `elsewhere` and `unsupported` are standing facts and leave the code alone, as 0068's `gone`
    does.
  - **`--json`** emits `sessionRestartOneShape` for the single verb and `sessionRestartAllShape` for
    the sweep (shapes in _Mechanisms_); `ward schema session restart` is their union, told apart by
    `sessions`, as 0068 did for `session resume`.
  - **Flag refusals**, before anything is read: an ID beside `--all`; neither; `--go` or `--floor`
    without `--all`.
  - **A restart that ended the run and could not bring it back** — its record could not be written,
    or the relaunch failed — says so with `ward session resume ID` (`resume-failed` is on the trail
    when the record was written), and a helper's notice names the same command.
  - **Test seams**, read from the environment like `WARD_LOCK_TIMEOUT_MS`:
    `WARD_RESTART_EXIT_WAIT_MS`, `WARD_RESTART_GRACE_MS`, and `WARD_RESTART_HELPER` (the program a
    helper runs Ward with).
  - **The workspace's `AGENTS.md`** gains one bullet under _Detached sessions_, which says the
    harness is upgraded by hand first; the outgoing default goes in the lineage.
- **Deferred:**
  - **Program status on tmux 3.8.** tmux 3.8, the pinned and current release, does not keep a pane's
    OSC 7501 report; tmux's development branch does, since 2026-11-12 (_The busy signal_). Safe to
    defer because the technique is detected per host and the baseline covers Claude Code meanwhile;
    nothing is recorded that the switch would have to migrate. The program-status technique is the
    intended destination: it is built and proven against the first tmux release that carries it,
    after the measurements in the [open item](#open-item).
  - **pi.** Measured on pi 1.4.0: `/quit` exits 0 at an idle prompt, and with `PI_PROGRAM_STATUS=1`
    it writes `ESC ] 7501 ; state=idle:app=pi ESC \` at start and `state=clear` at exit. It has no
    screen reader in its adapter and its busy screen was not measured (a turn needs a model, and
    none was reachable offline). Safe to defer because a pi session reads `unsupported` on a host
    without program status, and is refused by name with its manual path (`/quit` in its window, then
    `ward session attach ID`); on a host with program status it needs nothing more. Setting
    `PI_PROGRAM_STATUS=1` in a pi run's environment waits for that technique too (build log): on
    tmux 3.8 the reports go nowhere, and in a foreground terminal that does not know the sequence
    they are bytes it may draw.
  - **Waiting for another session's turn to end.** Refused, not waited for (_Decisions_). Safe to
    defer for good: the sweep is rerun at the human's pace, and its plan shows who is busy.
  - **Foreground runs.** Ward cannot type into a terminal it does not own. Safe to defer because
    such a run's human is at it, and `/exit` then `ward session resume ID` is two words.
- **Acceptance:**
  1. `env -u WARD_AGENT mise run check` is green.
  2. With the stand-in harness on a private tmux server, an idle floor attending restarted by
     `ward session restart ID --json` reports `restarted`, its window keeps its id and stays first
     in its floor's host, the stand-in was started again with `--resume` and the same native id, and
     the session gained exactly one `resumed` event.
  3. The same against a stand-in drawing a busy status exits 1, types nothing (the pane's input is
     unchanged), writes no event and no commit, and leaves the window's exit rule `failed`.
  4. A stand-in whose line holds a draft exits 1 `draft`, and the draft is still on its line.
  5. A stand-in that ignores the exit line exits 1 `timeout` after `EXIT_WAIT_MS`, the run is still
     live, and the window's exit rule is `failed` again.
  6. From inside: a stand-in that runs `ward session restart $WARD_AGENT` as a child, then stays
     busy for two seconds, receives `scheduled`; the run is then restarted in place by the helper,
     and no pane on the server is left in a mode. A stand-in that stays busy past `TURN_GRACE_MS` is
     left running, and `ward session show ID` and `ward doctor` both name the withheld restart, its
     step and the retry command, until the next successful restart removes the notice.
  7. `--all` across two floors with one busy and one gone lists them in order; `--go` restarts the
     rest, leaves those two, and exits 1 for the busy one alone; a second `--go` after the busy one
     goes idle restarts every live idle session again, the busy one included.
  8. A floor session whose window stands in another floor's host is restarted into its own floor's
     host, and the old host loses the window.
  9. Each flag refusal exits 1 with empty stdout and no commit.

## Design

### Decisions

- **Refuse a busy run; never wait for it.** The alternative is to wait for idle, bounded. It is
  attractive because a sweep would then finish without a second pass. It lost on what was measured:
  on Claude Code 2.1.332, `/exit` typed and submitted while a turn is streaming does not queue
  behind the turn, as an ordinary message does ([0067](../0067-floor-dispatch/README.md)) — it ends
  the run at once, exit 0, the turn abandoned. So a restart that guessed wrong about idle would
  silently cut off work, and a wait has to guess when a turn has really ended: an agent's turn is
  tool call after tool call, and a queued message or a background notice can start the next turn the
  instant one ends. Refusing names the session and leaves the call to whoever can see the work. The
  cost: a sweep run while floors are busy needs a second run later, which the plan makes cheap to
  judge.
- **Restart does not upgrade, and records no version.** An upgrade step (`--upgrade`, running a
  per-machine command from the global configuration) was designed and dropped. How a harness is
  installed is the machine's own business — a cask, a package manager, a launcher such as `npx` —
  and a human who wants the new build has just installed it, by the means they know. Folding that in
  gave Ward a command to run and a failure mode to report for no act it could do better. With it
  went recording the harness version on each launch: it existed to report before and after across an
  upgrade and to let a sweep skip runs already current, and without the upgrade step a sweep simply
  restarts every live idle run. The cost: a sweep restarts runs that were already on the installed
  build, one needless restart each, and the record does not say which build a conversation ran on.
- **The busy signal: the run's own program-status report, read through the host; the screen until
  the host keeps one.** The screen reading — the `· esc to interrupt` clause of Claude Code's status
  row — works, and is the fragile kind of evidence: a wording or layout change in any release turns
  it into a wrong answer or no answer. The candidates that do not read the drawn UI were looked up
  and measured on Claude Code 2.1.332, pi 1.4.0 and tmux 3.8, each run on a private tmux server with
  its raw output captured by `pipe-pane`:
  - **OSC 7501, the Program Status Protocol**
    ([spec rev 0.4, 2026-10-10](https://www.superlogical.com/rex/docs/build/program-status)): a
    program reports `state=idle|working|done|blocked|error` (with `kind=permission|question|auth`
    when blocked) after the terminal answers `ESC ] 7501 ; ? ST`; on interrupt or cancel it reports
    `idle`. It is the one candidate that names a permission question as such and turns idle on an
    interrupt. Claude Code has emitted it since 2.1.295 (its changelog: "Added Program Status
    Protocol (OSC 7501) support"); its code maps a turn in progress to `working`, a question waiting
    on the human to `blocked` with its kind, a finished turn to `done`, and an interrupted one to
    `idle`. pi 1.4.0 emits it too (`program-status-reporter.js`), and `PI_PROGRAM_STATUS=1` makes it
    report without asking. **Through tmux 3.8 it cannot be seen.** Measured: Claude Code sends the
    query (`ESC ] 7501 ; ? BEL`, then the other probes and a DA1 barrier) at start; tmux 3.8 answers
    DA1 and not the query, so Claude Code records the protocol unsupported and never reports.
    Answering the query from outside, on the pane's input, was tried at once and after 0.6 s, and
    changed nothing: tmux has already answered DA1, which settles the probe. tmux 3.8 drops an OSC
    7501 report it does not know, so pi's reports reach no format either; only a `pipe-pane` tap saw
    them. **tmux's development branch keeps it**: commit
    [434ab3a](https://github.com/tmux/tmux/commit/434ab3a250) (2026-11-12, "Minimal support for OSC
    7501 program status", issue 5830) answers the query and stores a pane's root report as
    `pane_program_state`, `pane_program_name` and `pane_program_message` (the man page there
    documents them; reports carrying an `id` are ignored), and
    [9e5702f](https://github.com/tmux/tmux/commit/9e5702fbb7) (2026-11-23) forwards the active
    pane's status to the outer terminal. No tmux release carries it yet. Building that branch here
    to measure it was not done (the toolchain it needs is not installed, and installing one was not
    within this work), so its behavior with Claude Code is read from both sources and is the
    [open item](#open-item) left for that release.
  - **OSC 9;4 progress** (ConEmu's, adopted by Windows Terminal, Ghostty and iTerm2). Claude Code
    emits it only when it recognizes the terminal (`terminalProgressBarEnabled`, default on: ConEmu,
    Ghostty 1.2.0 or later, iTerm2 3.6.6 or later), and inside tmux wraps it in tmux's DCS
    passthrough for the outer terminal. tmux 3.8 does keep 9;4 as `#{pane_pb_state}` (since 3.7),
    but only when the sequence reaches it bare. Measured: as Ward launches it (TMUX set, no
    recognized terminal) Claude Code emits no 9;4 at all; with `ConEmuPID` set it emits
    `ESC P tmux; ESC ESC ] 9;4;3; BEL ESC \` mid-turn and `9;4;0;` at rest, and `pane_pb_state`
    stays `hidden` throughout; only with `ConEmuPID` set and `TMUX` removed does `pane_pb_state`
    read `indeterminate` mid-turn and `hidden` at rest. That means lying to the harness about both
    its terminal and its multiplexer, which changes what else it emits (passthrough, notifications,
    clipboard). And it cannot tell a permission question from rest: measured, Claude Code clears the
    bar (`9;4;0;`) while it waits on a question. Rejected.
  - **OSC 133 semantic prompt.** Claude Code has turn marks (`133;A` at a turn's start, `133;C` and
    `133;D` at its end), emitted only in its screen-reader mode, by its code; none were seen in any
    capture. tmux 3.8 fires hooks on OSC 133. Rejected: a mode the human did not ask for.
  - **OSC 9, 99 and 777 notifications, and the bell.** One-shot events, not a state that can be read
    later; a Ward that missed one cannot recover it. Rejected.
  - **A tap of Ward's own** (`pipe-pane` into a reader that keeps the last report). It would see
    pi's 7501 reports on tmux 3.8, but not Claude Code's (it sends none there), it costs a process
    per window reading every byte the run draws, and a pane holds one pipe, which a human using
    `pipe-pane` would take. Rejected.
  - **Claude Code hooks**, passed by Ward at launch with `--settings` (it already passes one), each
    writing the session's state to a file Ward reads. Measured: `UserPromptSubmit` at a submitted
    prompt, `PreToolUse` and `PermissionRequest` before a question, `Notification` 6.5 s into one,
    `Stop` at a turn's end. But neither an interrupted turn (Esc) nor a cancelled question fires any
    hook, so the file goes on saying working, and the session reads busy until its next finished
    turn — after an interrupt, the common case of a run a human stopped and left. It is also
    Claude-only, spawns a process per event, and would mix Ward's hooks into the human's own.
    Rejected: the screen is right on an interrupt, and the hooks are not.
  - **The harness's own session files.** Claude Code's transcript is an undocumented format whose
    record types change between releases, and it shows a question as an unanswered tool call, like a
    tool still running. Rejected.

  So the preferred technique is the run's own report, read where the host keeps it: harness-neutral
  (Claude Code and pi both speak it), it names a question as blocked, and it is the format a host
  exposes rather than a picture Ward interprets. Until the host keeps it, the baseline is the
  adapter's screen reading, which on tmux 3.8 is the only signal measured to be right for a turn in
  progress, a question, and an interrupt alike. **The convergence rule** (principle §19): where the
  host reports a program state for the pane, it decides, and the screen is not read for it; where it
  reports none — an older host, or a harness that sent nothing — the screen decides. The two are
  compared in real use by reading both wherever both answer and logging a disagreement. **Program
  status is the intended destination, and the screen an interim.** The program-status technique is
  built once a tmux release carries it, and from then on it is used wherever the running host is
  that release or later — detected at runtime from the host's version, as `check()` already reads
  it; the screen technique is removed once Ward's floor (3.2 today) is raised to that release.
  Whichever decides, typing the exit line keeps the read-back discipline: the line is still read off
  the screen before Enter, which is also what finds a `draft`.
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
  `/dev/null` and ends `; exit 0`.
- **What "mid-turn" means when the caller is the run itself.** From inside, the run is mid-turn by
  construction — its turn is the one running the verb — so the inside check comes first and the busy
  check is the helper's, after the turn. Waiting there does not contradict refusing a busy run: the
  turn being waited out is the requester's own, and its ending is what the request means. What the
  helper cannot know is whether the idle state it sees is the end of _that_ turn or a pause before
  the next one, so the wait is kept short and the agent is told to end its turn: the scheduling
  verb's output says the restart happens when this turn ends and asks for it to end now, and the
  helper waits at most 30 s for the first idle reading. Two alternatives lost. Refusing
  self-restart, printing the command to run from another window, is simpler and never cuts a turn,
  and gives up the case that most wants the verb. Waiting for as long as the agent keeps working (a
  grace of minutes) lets the restart land long after anyone expects it, at the first idle instant of
  whatever is then going on, possibly a turn a queued message has just started. The cost of 30 s: an
  agent that ignores the instruction and goes on working past it gets its restart withheld, which
  the notice then says.
- **A withheld restart leaves a notice in machine state, not an event or a message on screen.** The
  helper has no terminal of its own, so whatever it says must outlive it and be found by both the
  human and the agent that asked. Three forms were weighed. A `restart-withheld` session event is
  the most durable, and raises the format level for one rarely written event, about a run on one
  machine, travelling to every clone. A tmux `display-message` on the window's host is shown only to
  a client looking at that host at that instant, for the status line's display time (750 ms by
  default), and never to the agent, which does not read its own status line. Output from the
  helper's `run-shell` would be shown, but measured, run-shell shows it in view mode over the pane:
  the run's own screen covered and its pane put in a mode, so `typeLine` refuses it and the human
  has to dismiss a mode they did not open — the helper must stay silent instead. A notice under
  `WARD_STATE_DIR` is where Ward already keeps what is true of this machine only (the pinned machine
  name, external checkouts), keyed by the workspace's id as those are; it is read by the two verbs a
  human or an agent asks first about a session, and it is gone as soon as anything launches the run
  again, so it never says something stale. The cost: it is seen only when asked for, and only on the
  machine that ran the helper — which is the only machine where the run is.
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
gains two optional members, neither read by harness name: `exitLine` (`/exit`, `/quit`) and
`busy(screen)`, the baseline. The host seam gains `programState(window)` (the run's own report as
the host keeps it, or `unreported` when the host keeps none or the run sent none), `hold` (keep the
pane on the coming exit), `relaunch` (respawn a run in a held window with new tags — the same
invocation as placement's), `runDetached` (the helper), and `callerWindow` (the window the calling
process stands in, when it stands in this host at all). The restart notice is a small document in
`src/global/` beside the machine and checkout state, written only by `restart.ts` and read by
`session show` and doctor; launch, resume and close remove it through one call. The CLI owns the
flags, the refusals between them, and the two renderings.

### Mechanisms

- **Reading the state.** `programState` is one
  `display-message -p -t <pane>
  '#{pane_program_state}'` on a host whose version keeps it; on tmux
  3.8 an unknown format expands to nothing, indistinguishable from a run that reported nothing, so
  the host decides by its version whether to ask at all and answers `unreported` otherwise. The
  screen baseline is the capture `typeLine` already takes, read by the adapter's `busy`.
- **Inside or not.** `callerWindow` answers only when the caller's `TMUX` names the host's own
  server, then asks it which window `TMUX_PANE` is in. Equal to the target's window means inside. It
  is the pane, not `WARD_AGENT`, that decides: a subagent of the run carries its own session id but
  stands in the same pane, and ending that pane ends it too.
- **The shutdown, in host calls.** `find` → `programState`, else the baseline's reading on
  typeLine's first capture (an `idle` predicate on the request, so one capture serves both) → `hold`
  → `typeLine` with the exit line → poll `#{pane_dead}` every 100 ms. On any outcome that leaves the
  run up — withheld, absent, unknown, timeout — the `failed` rule is restored, so a run that exits
  later closes its window as usual. A pane that died non-zero is relaunched anyway, with its cause
  on the `resumed` event, as `resumeSession` records a previous failed run.
- **The residual race.** The state is read before typing; the submit check of 0076 then guards the
  input rows, but measured, those rows look the same mid-turn and at rest once the slash menu is
  open. A turn that starts inside the few milliseconds between the reading and the Enter — a message
  queued by someone else, a background task's notice — would be cut off. Program status narrows it
  (the host updates the state as the run reports it, and it can be read again inside the submit's
  own `if-shell` check, which the screen clause cannot, hidden by the menu), and nothing Ward types
  starts a turn: a hand-off nudge typed meanwhile makes the read-back differ, and typeLine
  withholds.
- **The helper.** `runDetached` is
  `run-shell -b -t <the target pane> 'cd <root> && env <WARD_*
  vars> <ward> session restart <ID> --after-turn >/dev/null 2>&1; exit 0'`,
  every substituted value shell-quoted and `#` doubled (run-shell expands formats). `--after-turn`
  is not in the help; it is refused unless `WARD_RESTART_OF` names the same ID, which only the
  scheduling verb sets, so the waiting form is never a public way around the busy refusal. The
  helper reads the state every 500 ms within `TURN_GRACE_MS`, then takes the ordinary path; on any
  outcome but `restarted` it writes the restart notice before it exits. A `self` row in a sweep is
  scheduled the same way after every other row has been enacted, so the caller sees every other
  outcome before it ends its turn.
- **Shapes.** One row shape serves both forms:
  `{ id, scope, purpose, floor, coordinator,
  attending, step, detail, signal?, outcome?, refusedAt?, reason?, window?: { group, window,
  inPlace } }`
  — `sessionRestartOneShape` is that row; `sessionRestartAllShape` is
  `{ machine,
  enacted, kind, floor?, sessions: [row], notHosted, outside }`. `refusedAt` is the
  step a row was stopped at under the lock, which can differ from the plan's (`draft`, `timeout`).
  `signal` says which technique decided the row, which is what the comparison in real use reads.

### Test plan

- **Fast tier.** The adapter: `claudeBusy` and `claudeInputLine` against the screens captured for
  this entry from Claude Code 2.1.332 (idle, mid-turn, slash menu open mid-turn and at rest, after a
  turn, permission question, trust question, API-key question), kept as fixtures; `exitLine`. The
  program-state mapping: each OSC 7501 state to idle or busy, and `unreported` to the baseline. The
  planner in `test/agent/restart.test.ts` against the fake host (which gains a settable program
  state): the step table row by row, both techniques deciding and the precedence between them, the
  order with a `self` row, `--floor`, that a plan writes nothing, the exit-code verdicts, and
  enacting with an injected relaunch. The flag refusals as a table. The restart notice: written on
  each give-up outcome with its step and retry command, shown by `session show` (human and
  `restartWithheld` in `--json`) and as a doctor finding, removed by a launch, a resume, a restart
  and a close, kept per workspace id, and never written into the workspace. The format guard: the
  verb in `REFUSED`. `ward schema session restart` and the updated `session show` schema.
- **Scenario and conformance** (`test/host/tmux-scenarios.ts`, recorded on 3.8): `holding-an-exit`
  (hold, the stand-in exits 0, the pane is dead with status 0, `relaunch` keeps the window and pane
  ids and index and sets new tags and the `failed` rule); `typing-the-exit-while-busy` (withheld
  `busy` on the first read, nothing sent); `the-exit-is-ignored` (timeout, rule restored);
  `a-detached-helper` (the `run-shell -b` argv, and that its pane is not left in a mode). Fault
  cases script a pane that dies a poll late and a window that goes between the hold and the typing.
  The program-state read is recorded once a pinned tmux keeps it.
- **Live tier** (`test/host/tmux-restart-live.test.ts`): acceptance checks 2 to 8 against the sh
  stand-in of 0067, extended to draw a busy status row on cue, to ignore its exit line on cue, to
  run a command as a child (the inside case), and to print OSC 7501 reports on cue for the
  program-status technique. The attach-view case: a pty client attached through a view is still
  looking at the same window after the restart. The give-up case: an inside stand-in that stays busy
  past the grace (with `TURN_GRACE_MS` shortened for the test) is left running, no pane on the
  server is in a mode, and `ward session show ID --json` carries `restartWithheld` with step `busy`
  until the next `ward session restart ID` succeeds, after which it is gone.
- **Against the real harness, by hand, before each build that touches the busy reading:** the probe
  this entry was designed from — Claude Code under `env -i` with a scratch `CLAUDE_CONFIG_DIR`, a
  dummy key and `ANTHROPIC_BASE_URL` pointed at a local stub that can hold a turn open and can
  answer with a `Bash` tool call, its output tapped with `pipe-pane` — re-run on the new version,
  its screens re-captured as fixtures and its control strings listed. It never runs at the workspace
  root and never with a real account.

## Open item

**Program status through a tmux that keeps it, unmeasured.** Tied to the first tmux release that
carries OSC 7501 (today only on tmux's development branch, from commit 434ab3a, 2026-11-12), and
measured on it before the program-status technique is built. Two things were read from tmux's source
and Claude Code 2.1.332's code, not run: that tmux answers the 7501 query ahead of DA1 (it handles
them in the order they arrive, so Claude Code should turn its reports on under it), and that Claude
Code writes its root report bare rather than through tmux passthrough (its 9;4 progress goes through
passthrough; its 7501 writer did not appear to). If the second does not hold, a tmux-hosted Claude
Code never reaches `pane_program_state`, and the screen stays its signal until Claude Code changes.
Nothing else in this entry waits on a ruling.
