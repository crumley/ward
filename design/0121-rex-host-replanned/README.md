# 0121 — Rex as Ward's second host, re-planned on Rex 1.0.1

> 0117's plan for hosting sessions in Rex, re-measured on the public Rex 1.0.1 and re-decided: Rex
> may bring Ward's runs back after a restart and Ward adopts them, Linux is planned with the human
> joining from an app, and the order of work starts from a thin slice. Research and plan only:
> nothing here is built.
>
> **Status:** proposed · **Started:** 2026-12-10

[0117](../0117-hosts-beside-tmux/README.md) chose Rex as the second detached host and measured it on
Rex 0.1.0-preview.21 (API revision 18). Rex is now public at 1.0.1 (API revision 31), and on that
build four of 0117's findings are out of date and two of its details decide the design. First, Rex
brings programs back by itself after its server restarts, and does so by default for Claude Code:
0117's [IF-002](../0117-hosts-beside-tmux/intent-feedback.md) treated that as something to switch
off, and a host that restores the run Ward recorded is the cheaper path back after a reboot than a
second launch from the record. Second, nothing but a GUI app can join a Rex session, and Linux has a
Rex server and no Rex client, so 0117's attach design does not survive a headless Linux machine.

This entry partly supersedes 0117: its findings table where 1.0.1 moved it, its decisions on the
binding, the exit rule, joining and the API surface, its IF-002, and its order of work. 0117's seam
inventory (_The seam as built_), its herdr findings and its busy-status measurements stand.

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — the mapping constraint (bind a live run to its record by evidence or an identifier nothing else
  wears) is what adoption of a host-restored run must satisfy; the cache constraint and the teardown
  rule are where this entry raises intent feedback ([IF-001](intent-feedback.md),
  [IF-002](intent-feedback.md)), and the attach and observe constraint is where Linux does
  ([IF-003](intent-feedback.md)).
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  whether a host can bring a run back depends on what each harness reports about itself, which this
  entry measures for Claude Code's and pi's reports and Rex's rules for them.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§20**:
  every claim is marked measured, read or reasoned, and the measurements that did not run are listed
  with the step that must run them.

## Scope

- **In:**
  - 0117's findings re-measured on Rex 1.0.1 (_What 1.0.1 changed_).
  - What Rex 1.0.1 does to a window after its server restarts, for a program that reported how to
    resume it and for one that did not, measured with stand-in programs (_What a restart brings
    back_).
  - What Ward needs to adopt a run Rex brought back, and what it does with a window Rex filled with
    a shell (_Adoption_).
  - The decisions the earlier plan left open or got wrong, each in the full shape (_Decisions_), the
    Linux shape (_Linux_), and the revised order of work as pull-request-sized steps (_Order of
    work_).
- **How it was measured.** Every create and type ran against private Rex servers made for it and
  removed after (`rex server run --listen unix://… --state-dir … --config <empty file>`, started
  under `env -i` with a scratch home), each driven as `rex -S unix://… --autostart=false` with the
  caller's `REX_*` and `OSC7577_TOKEN` variables unset. The machine's own Rex server was only read
  (`version`, `config check`, `ls`). The programs measured are sh stand-ins named `claude`, `pi` and
  `standin` that log their argv, working directory, parent and environment on every start and emit
  an OSC 7577 resume report computed from `OSC7577_TOKEN` as the protocol specifies; no real Claude
  Code or pi run was resumed by Rex. A server restart was measured twice: a clean stop (SIGTERM,
  which saves and ends every program) and a crash (SIGKILL of the server).
- **Deferred:**
  - **Building anything.** Each step of _Order of work_ is its own entry and pull request. Safe to
    defer because this entry changes neither the record nor the code.
  - **The measurements under _Not measured_.** Each names the step that must make it before relying
    on it. Safe to defer because none of them changes the shape chosen here; each can only move a
    detail of the step that names it, and the step's own acceptance checks it.
  - **herdr.** Deferred until it can start a pane with a command, report an exit status, keep its
    stamps across a restart and carry OSC 7501 (0117's measured gaps). Safe to defer because nothing
    in this plan depends on a third host.
  - **A Rex server on another machine than Ward.** Out of scope, not deferred: Ward's worktrees, the
    harness histories, the at-start command, the working directory and session ids that name the
    machine a run stood on all assume the run is on Ward's machine. The Linux shape is Ward and the
    Rex server on one Linux machine (_Linux_).
- **Acceptance:**
  1. `env -u WARD_AGENT mise run check` is green (this entry adds Markdown only).
  2. Every measured claim can be reproduced from _How it was measured_ against a private Rex server,
     touching no other.

## Design

### What 1.0.1 changed

Each row is 0117's finding, what Rex 1.0.1 does, and what follows.

| 0117's finding (preview.21)                       | On 1.0.1                                                                                                                                                                                                                                                                                                                                                   | So                                                                                         |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| No per-terminal environment; use `env K=V CMD`    | `--env NAME=VALUE` on `new`, `window new` and `run` sets it in the terminal (measured), and the value is saved with the terminal and set again in whatever the terminal runs after a server restart (measured: `WARD_AGENT` reached the restored program). Saved values sit in the server's state in plain text (read: help).                              | `WARD_AGENT` goes in `--env`; nothing secret does.                                         |
| The server's environment reaches every terminal   | Still true (measured: a variable set only in the server's environment reached a `--shell none` terminal, before and after a restart).                                                                                                                                                                                                                      | Still the human's to keep clean; doctor reports it as for tmux.                            |
| 50–80 ms per CLI call                             | 32–35 ms per `whoami --json`, five calls, private server (measured).                                                                                                                                                                                                                                                                                       | The CLI is fast enough; see the API decision.                                              |
| Every terminal gets `REX_SESSION` and `REX_BLOCK` | A new terminal gets `REX_BLOCK`, `REX_BIN_DIR`, `OSC7577_TOKEN` and `TERM_PROGRAM`, and no `REX_SESSION` (measured). A block id names its session wherever `-s` takes one (read: `rex __internal skill`).                                                                                                                                                  | `callerWindow` rests on `REX_BLOCK` alone.                                                 |
| The default exit rule closes a failed long run    | Unchanged (measured: `sh -c 'sleep 2; exit 3'` left no window). `--keep-open` keeps a run killed by SIGKILL, with `last_exit` `{exit_code: -1, error: "signal: killed"}` (measured).                                                                                                                                                                       | Keep-open at launch, as 0117 decided.                                                      |
| The exit rule is fixed at creation                | The API has `exit.on_completion` and `exit.quick_exit_threshold_ms` (read: schema). Not measured.                                                                                                                                                                                                                                                          | Not relied on until step 6 measures it.                                                    |
| No respawn                                        | Still none (read: the block's method list has no such method). `rex send` to a kept-open block whose program has exited returns 0 (measured).                                                                                                                                                                                                              | `typeLine` reads `process` before it sends; a relaunch is a new block.                     |
| No tags or metadata                               | Still labels only (read: API). A server's `host_id` from `whoami` survives its restart, and its `instance_id` changes at every start (measured).                                                                                                                                                                                                           | Record both at launch (_Decisions_, the binding).                                          |
| Same ids and fresh login shells after a restart   | Same session, window and block ids (measured). A block whose program reported a resume record Rex trusts runs that program again; every other block holds a login shell, including blocks kept open after their program exited (measured).                                                                                                                 | See _What a restart brings back_.                                                          |
| Rex resumes a program when `init.lua` trusts it   | Eight resume rules are built in and on with an empty configuration, `claude` and `pi` among them (measured: `rex config check` against an empty file). Claude Code reports through a SessionStart hook that `rex skill setup` installs into the user's Claude settings (read: Rex's session-restore page); pi reports by itself (read: pi 1.8.0's source). | Rex resumes Ward's Claude runs by default wherever that hook is installed; see _Adoption_. |
| Moving a run between sessions needs a new block   | `session.transfer_window` moves a window and its running program to another session, keeping ids (read: schema). Not measured.                                                                                                                                                                                                                             | A floor or task move may keep the run; measured in the step that builds moves.             |
| No terminal attach, no read-only view             | Still none in the CLI (read: help). Clients are the macOS, iOS and Windows (alpha) apps; there is no Linux client (read: Rex's installation pages). `rex block stream` and the API's `data.connect` exist (read) and were not measured.                                                                                                                    | See _Linux_ and [IF-003](intent-feedback.md).                                              |

**New since 0117** (read: help, unless marked). `rex server install` sets up a server that starts at
boot (a systemd user unit with linger on Linux, no root, also over `ssh://`); `rex server start`
takes `--env`; `rex server stop --if-idle`; `rex server run --restore=false` starts with nothing
restored and saves nothing; `rex hosts` and `-S ssh://HOST`; `idempotency_key` on create calls. Each
block has a `program_resume_records` method and a `program_resume_changed` event (measured: the
method; read: the event), which is what adoption reads. `rex server stop -S unix://…` did not reach
a private server (measured: it looked for the default server's runtime file); tests stop a private
server by signalling its process.

### What a restart brings back

Twelve windows were placed on a private server with `--keep-open --shell none`, each with
`--env WARD_AGENT=…` and a working directory of its own, then the server was restarted. What came
back (measured, after both a clean stop and a crash unless marked):

- **Every window, block and id came back**, with its label and working directory, including windows
  created after the previous restart and before the crash. Every program in every window was ended
  by both forms of restart; none survived the server as an orphan.
- **A program whose resume record Rex trusts is started again in the same block.** For the stand-in
  `claude` started as `claude --session-id U --name N --settings J --model M --effort E` and
  reporting `claude --resume U …`, Rex ran
  `claude --resume U --name N --settings J --model M
  --effort E`: the resume id from the report,
  and every flag of the **original command line** that its `claude` rule keeps (`--session-id` it
  drops). Flags that appear only in the report are ignored. The program came back in the recorded
  working directory with `WARD_AGENT` and every other `--env` value, and with a fresh
  `OSC7577_TOKEN`.
- **The restarted program is a job of a login shell, not the block's first process**, even though
  the block was created with `--shell none`: the block's `child` is `/bin/zsh` (the user's login
  shell, taken from the account, not from `SHELL`) and its `foreground` is the program. So when the
  restarted program exits, for any reason, the block holds a shell and `last_exit` stays null: the
  exit status is lost (measured: a restarted stand-in that exited 3 left a prompt and no status).
- **Rex trusts a `claude` record only when every flag on the original command line is one its rule
  lists.** A run started with one unlisted flag reported a record marked `flag_not_listed` and came
  back as a shell. The rule lists every flag Ward passes to Claude today (`--session-id`,
  `--resume`, `--name`, `--settings`, `--model`, `--effort`; read: `rex config check --json`), so a
  Ward launch is trusted unless `agent.args` adds a flag the rule does not list.
- **Rex trusts a `pi` record only when it is exactly `pi --session ID`.** A report that carried
  `--extension FILE` was marked `flags_differ` and came back as a shell, whatever the original
  command line held. pi 1.8.0 adds `--extension` (among other flags that change what a session can
  do) to the command it reports (read: its `RESUME_FLAGS`), and Ward passes its at-start extension
  with `--extension`, so **Rex does not resume Ward's pi runs** while the at-start command is on
  (reasoned from the two; no real pi was resumed).
- **A program that reported and then failed is resumed anyway.** A stand-in that reported and exited
  3 in a kept-open block, leaving `last_exit` 3, was started again at the restart: Rex does not
  consult the exit status. A record is removed only when the program sends a clear report (measured:
  a stand-in that cleared came back as a shell). pi clears when the user quits, and keeps its record
  when ended by SIGHUP or SIGTERM (read: its reporter's source). Whether Claude Code clears its
  record on `/exit` was not measured.
- **A program that never reported, an untrusted record, and a cleared record all come back as a
  login shell** in the block's working directory, with no record.
- **A program started inside a wrapper** (`sh -c 'claude; echo after'`) was resumed alone, as a job
  of the login shell: the wrapper is not restored.
- **Records are visible before the restart.** `block call … program_resume_records` returns each
  record with its owner pid and name, the command Rex would run, the command as reported, whether it
  is trusted (and why not), and which one is chosen (measured). After a restart the records are
  empty until the restarted program reports again (measured).

### Adoption

A run Rex brings back is the recorded conversation, in the recorded window, declared as the recorded
session (`WARD_AGENT` came back with it), and on Claude with Ward's own `--settings`, so its
at-start command runs again (measured: the flag is kept; the hook firing in a real run is not
measured). Starting it a second time from the record would fork the conversation, and reporting it
as a stray would hide a run that belongs to the record. So Ward adopts it, and a restored host is a
faster way back after a reboot than `ward session resume --all --go`.

**What Ward records at launch** (step 4's format level): the block id, as 0117 decided; the server's
`host_id`, which survives restarts and tells two servers on one machine apart; and the server's
`instance_id`, which changes at every start and is how Ward tells a run it placed from one the host
brought back.

**What a bound block can hold, and what each means.** Ward finds the recorded block by id, on a
server whose `host_id` matches the record, and reads `block call … process` (its `child`, the
block's first process, and its `foreground`).

| The block holds                                                                                                                                                                                                    | Reads as                          | Why                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| No such block                                                                                                                                                                                                      | gone                              | As today.                                                                                                    |
| The run Ward placed: server `instance_id` as recorded, `child` alive                                                                                                                                               | live                              | 0117's binding.                                                                                              |
| `last_exit` set, `instance_id` as recorded                                                                                                                                                                         | exited (0 is closed on next read) | 0117's exit rule, unchanged within one server instance.                                                      |
| A different `instance_id`; `foreground` is not the `child`; its command line (`ps -o args= -p PID`) is the recorded harness with the recorded handle (Claude `--resume ID`, pi `--session ID` or the located path) | brought back by the host          | The adoption evidence (below).                                                                               |
| A different `instance_id`; `foreground` is a harness whose command line names another handle, or is some other program                                                                                             | foreign                           | The window is Ward's, the program is not the record's. Reported with the remedy; never adopted, never ended. |
| A different `instance_id`, or a run that exited; `foreground` is the `child`, a login shell with no job                                                                                                            | restored shell                    | Rex put a shell where the run was. Ward closes the window (the decision below) and the session reads gone.   |
| A login shell running a job of its own that is not the recorded run                                                                                                                                                | foreign                           | Someone is using the shell. Reported, never closed.                                                          |

**The adoption evidence.** The intent accepts a binding through an identifier nothing else comes to
wear, or evidence the launch placed. Adoption rests on both: the block id Ward recorded (a UUIDv7
Rex does not reissue, kept across the restart, measured) and the conversation id Ward assigned, read
off the restored process's own command line, which Ward can read because the run is on its machine.
The resume record (`program_resume_records`: chosen, trusted, owner pid equal to the foreground pid,
and owner name compared too, because pids are reused) confirms it once the restored run reports
again, but is not required: until it does, the records are empty (measured). `WARD_AGENT` is not
part of the evidence, because one process's environment is not reliably readable by another on macOS
(reasoned); it matters because it makes the adopted run declare itself correctly.

**Reads never write.** `ward status` and `ward session show` show a brought-back run as live, marked
as brought back by the host, with its reported state. The record learns of it when a verb that acts
on the session runs: `ward session resume ID`, `ward session resume --all --go`, `attach`,
`restart`. Each appends a `resumed` event marked as the host's, carrying the new `instance_id` and
the same block id, instead of placing a run; that event's shape is part of step 4's format level.

**`ward session resume --all`.** The plan gains one step, `adopt`, beside `resume`, `live`, `gone`,
`elsewhere` and `unknown`, and a `restored shell` remark on sessions it will place again. `--go`
records each `adopt` (one commit), closes each restored shell, and then resumes what is left as
today, coordinator first and each floor's attending first. A session the host brought back is never
started twice, so after a reboot with Rex's restore on, `--go` mostly records.

**A restored shell.** When Rex restored a shell and not the run (pi while the at-start command is
on, Claude without Rex's hook or with an unlisted flag, a run that was never reporting, a restored
run that exited), Ward closes that window itself and the session reads gone, so the next resume
places a new block, exactly as after a tmux reboot. Ward closes it only while the shell is idle at
its prompt with no job (`foreground` equals `child`): a shell someone has started using is foreign,
and reported. The window is closed by the verbs that act on the session (resume,
`resume --all
--go`, attach, restart); status, show and doctor report it with the remedy. This ends
a live process by a pass that is not the session's close, which the teardown rule forbids today
([IF-002](intent-feedback.md)).

**What adoption cannot recover.** The exit status of a run that exited before the restart, and of a
restored run that exited after it: Rex keeps neither once a shell stands in the block (measured).
0070's evidence of failure therefore holds only within one server instance.

### Decisions

- **Let the host bring Ward's runs back, and adopt them.** The alternative is stripping the resume
  token from every run Ward places (`env -u OSC7577_TOKEN`, measured to remove it), so that Rex
  never resumes a Ward run and every run comes back from the record, as 0117's IF-002 proposed. It
  is attractive because one path back after a reboot is simpler than two, and every run would carry
  a `resumed` event Ward wrote. It lost because the restored run is the same conversation, in the
  same block, with the same declared identity and Ward's own settings, and starting it again would
  fork it: suppression throws away work the host already did and makes a reboot slower. Stripping
  the token would also silence the program's resume report for nothing else. The cost: two ways a
  run comes back, so every verb that reads a hosted record must classify the block as above, and the
  intent must allow it ([IF-001](intent-feedback.md)).
- **Close a restored shell in Ward's own window, and nothing else.** The alternative is reporting it
  as hygiene reports every stray, and leaving its end to the human. Reporting is attractive because
  the teardown rule says a pass that is not a close never ends a live process. It lost because the
  shell is not a session: it is Rex's stand-in in a window Ward placed and still binds, it holds
  nothing an agent made, and every one would need a human's hand after each reboot before Ward could
  place the run again. The guard is what keeps it honest: only Ward's bound block, only an idle
  shell with no job, and only from a verb about to place that session again or one the human ran on
  it. The cost: an intent change ([IF-002](intent-feedback.md)), and a shell a human opened in a
  restored Ward window and left idle at its prompt is closed with it.
- **Bind on block id, the server's `host_id` and the launch's `instance_id`, plus a process check.**
  The alternative is 0117's block id alone. It lost because after a restart the same id wears a
  shell or a restored run (measured), so the id says which window and not what is in it. `host_id`
  tells two servers on one machine apart, which is normal (Rex's guide says several versions may run
  at once). `instance_id` tells Ward's own launch from the host's restore. The cost: three fields on
  the launch event in place of one.
- **Keep every window open at its exit, and close a clean one on the next read, within one server
  instance.** This is 0117's decision, narrowed: after a restart the kept window no longer holds its
  evidence (measured), so the rule applies only while `instance_id` matches, and the restored-shell
  rule above covers the rest.
- **Read through the CLI's `--json`, with a minimum API revision.** The alternative is 0117's socket
  API, preferred there for latency. It lost because a CLI call now costs about a third of what 0117
  measured, and the API revision moved from 18 to 31 between the two builds measured: the CLI is the
  surface Rex documents for automation (read: its CLI page), and its `--json` shapes are what a
  scripted transcript records. The cost: one process per call; `check` refuses legibly below the
  minimum revision it pins, and each transcript records the Rex version.
- **One placement host per machine, chosen by `agent.host`; records under tmux are still read.**
  0117's decision, unchanged, with one addition: Ward never starts or stops a Rex server. `prepare`
  refuses a missing server legibly (every call passes `--autostart=false`), because a server Ward
  started inherits Ward's environment, and a server's lifecycle (the app, a launch agent, a systemd
  unit from `rex server install`) is the human's.
- **Show the run's reported state in `ward status` and `ward session show`.** The alternative is
  0117's, where only restart reads it. It lost because seeing whether each run is busy is the reason
  for a second host at all. The state is believed only while its owner pid is the block's live
  foreground process (0117's finding, re-measured by the first slice). The cost: one more host read
  per hosted session on every status, at the CLI's cost per call.
- **Reorder restart's gate.** In `src/agent/restart.ts` the refusal of a harness without a busy
  reader runs before the host's report is read (lines 299 and 315 at this writing; read). Under Rex
  the host's report stands in for a missing reader, so pi becomes restartable on Rex with no
  extension. A screen read is still needed for the draft check.
- **Scripted transcripts in CI; a live Rex tier only on a developer's machine.** The alternative is
  a live tier on a Linux runner, now possible because Rex ships a Linux server package. It lost
  because Rex is closed source, installed from a vendor repository, and moved 13 API revisions in
  two weeks: a live tier in CI would turn PRs red on Rex's schedule. The cost: drift shows up
  locally, so each transcript records the Rex version it was made on, and the live tier is rerun at
  every Rex update.
- **Issue #208 held until Rex hosting is in.** Under Rex the host carries pi's state, so #208 is no
  longer on this path; it remains the only route for pi under tmux, and 0115 covers the urgent case.

### Linux

**A Rex server can host Ward's runs on a Linux machine** (read: Rex's Linux installation page): the
package, then `rex server install` for a server at boot; placement, finding, closing, capture, send
and program status are all server-side calls. Under systemd the server's environment is clean, so
the environment leak is mainly a macOS problem (reasoned). Plan for Ward and the Rex server on the
same Linux machine.

**A human joins from the macOS or iOS app pointed at that machine**, not from a terminal on it:
there is no Linux client and no terminal attach (read). That is accepted. So on a machine with no
client, `ward session attach` cannot hand the caller's terminal to the run. It says where the run is
(the server, the session and window labels) and how to reach it from an app, and exits non-zero.
Where a client is connected and allows remote control, it may ask the client to show the session
(`session.select`, not measured). `ward session observe` can be a polling capture of the window,
which never writes (reasoned; `rex block stream` may do better and is not measured). Both depart
from the multiplexer slice's promise that a human can attach and observe, so the slice needs to say
what a host with no terminal client owes ([IF-003](intent-feedback.md)).

**A reboot on Linux** is the systemd unit starting the server with restore on: every Ward window
comes back as _What a restart brings back_ describes, before Ward runs.

### Order of work

Each step is one pull request.

1. **First slice, in a scratch workspace** (design 0118, building alongside this entry).
   `ward session open --detach` places a real Claude run in Rex with `--keep-open --shell none` and
   `WARD_AGENT` in `--env`, without stripping the resume token; `ward session show` and
   `ward status` find it by block id plus a process check and show its reported state;
   `ward session close` closes it. No format level, no reboot, no attach.
2. **Intent.** 0117's [IF-001](../0117-hosts-beside-tmux/intent-feedback.md) and this entry's
   [IF-001](intent-feedback.md) to [IF-003](intent-feedback.md), intent-only, merged first.
3. **The seam, narrowed.** 0117's step 2 (tmux out of the places that mean "the recorded host"),
   plus the tmux-shaped methods Rex cannot honour (`hold`, `release`, `relaunch`, `unlinkCommand`,
   `forgetEnvCommand`, `endGroupCommand`, `view`, `enter`) become optional capabilities, so the Rex
   host starts without stubs. No behaviour change.
4. **An ADR and the format level.** `rex` in `hostedKindSchema` and `agent.host`; the block id,
   `host_id` and `instance_id` on launch events; the host's `resumed` event for adoption. Add-only,
   refused legibly by an older Ward.
5. **The Rex host in the real workspace**: `check` with the pinned minimum API revision, `prepare`
   (never starts a server), `place`, `find` with the classification above, `close`, `screen`,
   `programState` with the owner-pid check, a minimal `inventory`, and the state in `status` and
   `session show`. Scripted transcripts for the fast tier, a local live tier.
6. **Restart on Rex.** The reordered gate, `typeLine` that reads `process` first, relaunch as a new
   block in the same window, and a measurement of the `exit` options.
7. **Restore and reboot.** Adoption, the restored-shell close, the `adopt` step in `resume --all`,
   doctor's findings for foreign programs in Ward's windows, measured on a server that starts at
   login (a launch agent on macOS) and at boot (systemd on Linux), with a real Claude run and a real
   pi run. Needs step 2's rulings on IF-001 and IF-002.
8. **Attach, observe, doctor and guidance.** As _Linux_ describes, after IF-003 is ruled; the
   guidance template's hosting section (a lineage pin), and the `wsa` shorthand in dotfiles after.
9. **tmux keeps the report when a release does.** 0117's step 8, unchanged.

### Not measured

- **A real Claude Code or pi run resumed by Rex**: that Rex's SessionStart hook reports Ward's
  Claude runs, that Ward's at-start hook in the kept `--settings` runs in the restored run, and
  whether `/exit` clears the record. Step 7.
- **A real reboot**, and a server started at login or by systemd. Step 7.
- **The user's login startup files**: the restored run is a job of the login shell, and the probe's
  home was empty, so what those files do to the restored run's environment is not measured. Step 7.
- **`agent.command` other than a bare harness name** (`[npx, claude]`): whether Rex's rules match a
  wrapped harness. Reasoned not to, so such a run comes back as a restored shell. Step 7.
- **What Rex's hook tells a Claude run under Rex**: its `--feature-session-naming` flag (on by
  default) tells the agent to name its Rex session after its task (read: help), which in Ward's host
  would rename a floor's session. Step 5.
- **`session.select`**, the app's remote control setting, **`rex block stream`**, and
  **`session.transfer_window`**. Steps 8 and the step that builds moves.
- **The `exit` options** (`exit.on_completion`, `exit.quick_exit_threshold_ms`). Step 6.
- **Whether a Rex update restarts the server**, as the announcement implies for "after a server
  update" (read), and whether the macOS app's own update does. Step 7.
- **Anything on Linux**, by measurement. Step 7.
