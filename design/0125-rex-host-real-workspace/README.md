# 0125 — Rex host, step 5: the Rex host for a real workspace

> The Rex host reads what a bound block holds after Rex restarted under it, reads a run's screen,
> and surveys a workspace's Rex groups; `ward doctor` says which host this machine places runs in,
> whether its Rex server answers and is new enough, what Ward cannot yet do on Rex, and every
> Rex-hosted session and stray Ward window with the command that would end it, ending none.
>
> **Status:** built — awaiting review · **Started:** 2026-12-13 · **Partly superseded:** that
> nothing acts on what a restart left, by [0131](../0131-rex-host-restore-and-reboot/README.md)

[0121](../0121-rex-host-replanned/README.md)'s _Order of work_ makes this step 5: the Rex host as a
machine switched to `agent.host: rex` meets it. Step 1
([0118](../0118-rex-host-first-slice/README.md)) built the host's placement core in scratch
workspaces, step 3 ([0122](../0122-rex-host-seam-narrowed/README.md)) narrowed the seam so Rex needs
no stubs, and step 4 ([0124](../0124-rex-host-in-the-record/README.md), format level 10) put the
run's binding in the record. Much of step 5's list was therefore already in place. What was missing
is what a person meets first on a real machine: after a Rex restart a session read as gone whatever
its window held, nothing read a Rex run's screen, and `ward doctor` said nothing at all about Rex —
not which host the machine uses, not whether the server answers, not what does not work yet, and not
a single Rex window.

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — hygiene reports and never ends: every stray Ward window in Rex and every session that is not
  running is named with the command that would end or restart it, and doctor runs none of them; the
  mapping constraint: a block under another server instance is read by evidence (its process and the
  conversation id on its command line) and never taken for the run by its id alone.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§19**:
  the second host grows by what it can honestly do, and says plainly what it cannot; **§20**: each
  claim below is marked measured or reasoned.

## Scope

- **In**, item by item against 0121's step 5 — what was already there, and what this step added:

  | Item                                     | Already there                                                                                           | Added here                                                                                                                                                                        |
  | ---------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `check`, the pinned minimum API revision | 0118: refused below revision 31, or with no server, saying Ward never starts one                        | nothing                                                                                                                                                                           |
  | `prepare`, never starting a server       | 0118: a no-op; every call passes `--autostart=false`                                                    | nothing                                                                                                                                                                           |
  | `place`                                  | 0118, with the binding completed on the launch event by 0124                                            | nothing                                                                                                                                                                           |
  | `find`, with 0121's classification       | live, exited (with how), gone, another server (could not determine); another instance read as no window | a block under another instance is read: the run Rex brought back, a shell Rex put there, or something else (`restored` on the found window); a clean exit's window closed on read |
  | `close`                                  | 0124: only a bound block, on this server, under the placing instance                                    | nothing (a restored block is still refused)                                                                                                                                       |
  | `screen`                                 | none: Rex was a placement host only                                                                     | `screen` on the placement seam, optional; Rex reads a bound block's text                                                                                                          |
  | `programState`, the owner check          | 0118's owner check, under the placing instance only (0124)                                              | also believed from the run Rex brought back                                                                                                                                       |
  | a minimal inventory                      | none for Rex: doctor took inventory of tmux alone                                                       | `survey` on the placement seam, optional; doctor's Rex findings                                                                                                                   |
  | the state in `status` and `session show` | 0118: `[rex: working]`, `it reports itself working`, `program` in `--json`                              | what a restored window holds, in words and as `restored` in `--json`                                                                                                              |
  | doctor for a person switching to Rex     | the agent configuration line named `host rex`                                                           | which host this machine places runs in, the server and its revision, what does not work yet on Rex                                                                                |

- **Deferred:**
  - **Restart on Rex** (0121's step 6). `screen` is built and read by nothing yet; restart still
    refuses a Rex-hosted run by capability. Safe to defer because nothing here types into a run.
  - **Adoption, the restored-shell close, `resume --all`'s `adopt` step** (step 7, after the
    intent's rulings on 0121's IF-001 and IF-002). A restored block is read and reported, never
    recorded, adopted or closed: `close` still refuses it, and doctor names the window's own close
    command for a human. Safe to defer because every verb that acts on such a session either refuses
    (`close` leaves the window, saying why) or treats it as before (`resume` over a shell places a
    new run, leaving the shell's window, which doctor then names as a stray).
  - **Attach, observe and guidance** (step 8). Doctor names them as not yet on Rex; each verb
    already refuses a Rex-hosted run by capability (0122). The guidance template is unchanged.
  - **Doctor's findings for foreign programs** beyond naming them: a restored window holding
    something else is reported on its session's line, with the window's close command, and nothing
    more (step 7 decides what Ward owes it).
  - **What Rex's Claude hook tells a run under Rex** (0121's _Not measured_, named for this step):
    its session-naming feature may rename a floor's Rex session. Not measured: it needs Rex's hook
    installed into a Claude configuration, and a real Claude run, which this step did not use (a
    stand-in harness only). Safe to defer because a group is found by this machine's state, by its
    name, and by the blocks the record binds, so a renamed group is still surveyed while a run of it
    is open; a group renamed and emptied is not, which costs a stray going unreported.
- **Acceptance:**
  1. `env -u WARD_AGENT caffeinate -is mise run check` exits 0.
  2. `bun test test/host/rex-scripted.test.ts`: every scenario from its transcript (now five, with
     `screen-and-survey`, and `how-runs-end` closing a clean exit's window on read), what a block
     holds after a restart (shell, the conversation, another program) through `find`, `programState`
     and `close`, and the pure readings (`restoredHolding`, `screenOf`).
  3. `bun test test/agent/rex-placement.test.ts`: the conversation handed to the host; a restored
     run read live so a resume refuses it, a restored shell or foreign program read gone; doctor
     silent on a tmux-only machine, legible with no server, and over a survey: the run, a stray made
     by hand, a closed session's window, and each session's state, each with its command.
  4. Where Rex is installed, `bun test test/host/rex-conformance-live.test.ts` and
     `bun test test/cli/rex-session-live.test.ts` pass on private servers, the second through two
     floors, a stray, a window closed behind Ward's back, and a server restart.

## Design

### Decisions

- **A run Rex brought back reads live; a shell Rex put there, or anything else, reads gone; none is
  acted on.** The alternative was 0124's, where a block under another instance reads as no window
  whatever it holds. It was attractive because it needs no read of the block and no claim about what
  Rex restored. It lost because the session then reads gone while its conversation is running, and
  `ward session resume` would start a second run of it beside Rex's, forking the conversation:
  reading the run as live makes resume refuse, and makes status say what is true. The evidence is
  0121's: the block the record binds (an id Rex never reissues), a foreground job that is not the
  block's shell, and the session's conversation id on that job's command line (`ps -o args=`). The
  cost: one `ps` per restored block on each read, and a session that reads live which Ward cannot
  close (its window is left, with the command that ends it) until step 7 adopts it.
- **Close a clean exit's window on the next read, within the placing instance.** 0121 decided it;
  0118 left it for later. Rex keeps every window open so a failure's evidence stays, and tmux closes
  a clean exit's window itself (0070), so on Rex a run that exited 0 read `exited 0, window kept`
  until its session was closed. The alternative was reporting it as tmux reports a failure. It lost
  because a clean exit is not evidence of anything, and leaving it makes every clean exit a window a
  human must end. The cost: a read (`find`) may end a window — one whose program has ended, bound to
  the session, under the instance that placed it, so it ends nothing live.
- **`screen` and `survey` are optional members of the placement seam.** The alternative was a third
  tier for hosts that read screens or survey. It lost for 0122's reason: Rex will gain typing
  without relaunch-in-place, so capabilities do not nest. `screen` shares the full host's method
  (tmux's two-argument form satisfies it); `survey` is not `inventory`, because a host whose windows
  carry no tags cannot say which session a window is: it lists windows and blocks, and the Ward side
  joins them against the record's bindings.
- **A survey covers the groups this machine placed into, any Rex session wearing a floor group's
  name, and any holding a block an open record binds.** The alternative was the groups in this
  machine's state alone. It lost because that state is a cache (0124): with it cleared, the next
  placement makes a new group and the old one, still holding windows, would go unseen. The cost: one
  `ls` per survey, and two Rex sessions wearing one name are both surveyed (measured: Rex refuses
  such a name as an ambiguous target, so every command Ward prints names a group by its id).
- **Doctor's Rex findings live in their own file, and say nothing on a machine that neither places
  runs in Rex nor holds an open record of one.** The alternative was widening `hostFindings`, whose
  findings are tmux's inventory. It lost because that file is a shared surface that keeps colliding,
  and Rex's findings are joined differently (by binding, not by tag). The cost: two `session host`
  lines where `agent.host` is rex — tmux's, reworded to say new runs go to Rex and that the sweeps
  still read tmux alone, and Rex's.
- **No format level.** Nothing new is recorded: `restored` is derived at read time, and the survey
  reads what the record already binds.

### Layout

- `src/host/host.ts`: `Restored`, `FoundWindow.restored`, `RecordedRuns.conversation`, and the
  optional `screen` and `survey` (`SurveyRequest`, `Survey`, `SurveyedWindow`) on `PlacementHost`.
- `src/host/rex.ts`: `restoredHolding` and `screenOf` (pure, exported for the tests), `sizeArgv` and
  `captureArgv`, the restored read in `find` and `programState`, `screen`, `survey`, and the close
  command a finding quotes.
- `src/agent/host.ts`: `recordedRuns` carries the conversation; `classify` turns `restored` into the
  live state.
- `src/agent/rex-findings.ts`: doctor's Rex findings, called by `runDoctor` beside `hostFindings`.
- `src/cli/schema.ts`: `restored` on `sessionLiveShape` and `statusRunShape` (an optional field).

### Mechanisms

- **What a restored block holds**, read under another server instance from `block call … process`:
  the shell idle at its prompt (`foreground` is `child`) is `shell`; a job whose command line holds
  the conversation id (Claude `--resume ID`, pi `--session ID` or the located path) is `run`; any
  other job, or a record with no conversation, is `foreign`. A shell that has itself ended reads
  `shell`. `programState` is believed only for `run`, with 0118's owner check; `screen` likewise.
- **Screen.** `block call … size` for the rows, then `capture -b BLOCK` (text): Rex prints
  scrollback then screen and leaves off the blank rows below the last one written (measured), so the
  screen is the last `rows` lines. A screen whose bottom rows are blank reads with scrollback rows
  above it in their place — an approximation step 6 must weigh before it reads an input line.
- **Survey.** `whoami`, `ls` (when the workspace names floor groups), `block inspect` per open
  record's block, then `window ls --session S --json` per group: each window's id, label, and the
  blocks in its layers. A Rex session that has gone is skipped.
- **Doctor.** `session host`: which host this machine places runs in and from which layer, the
  server (Rex's default, or `WARD_REX_SERVER`), its version and revision against the minimum, or why
  it is not usable and that launches then run in the foreground. `rex hosting`: what is not yet on
  Rex (`REX_NOT_YET`). `rex windows`: a stray window — no open record binds a block in it — as
  `warn`, saying whether it held a closed session or an earlier run, or that no record binds it,
  with its `rex … window close --session S W`; each open Rex-hosted session that is not running, has
  exited, or was restored, as `info`, with `ward session resume ID --detach` and
  `ward session close ID`, and its window's close command where one stands; one `ok` line listing
  every open Rex-hosted session and its state.
- **Measured on Rex 1.0.1**, on private servers started with an empty configuration and a scratch
  home: after a clean restart a stand-in run that never reported comes back as the account's login
  shell with `foreground` equal to `child`; a stand-in named `claude` that reported
  `claude --resume ID` (OSC 7577, trusted by Rex's `claude` rule even when started by absolute path)
  comes back as a job of that shell whose command line carries `--resume ID`, and its OSC 7501
  report's owner is that job, so it is believed; `--session NAME` is refused as ambiguous when two
  Rex sessions wear one label; `capture` leaves off trailing blank rows.
- **The trial**, in a scratch workspace at level 10 with `agent.host: rex`, a stand-in `claude` and
  a private server (the PR carries the transcript): two sessions on floors 0 and 1, `ward status`, a
  window made by hand in floor 0's group and floor 1's window closed behind Ward's back, then
  `ward doctor` named the stray with its close command and floor 1's session with resume and close,
  and ended nothing. After the server restarted, Rex brought floor 0's run back: status read
  `[rex: idle, brought back by the host]`, and doctor named it with its window's close command;
  `ward session close` left that window standing, saying why, and the next doctor named it a stray
  of a closed session.
