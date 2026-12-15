# 0131 — Rex host, step 7: restore and reboot

> A run Rex brought back after its own server restart is adopted as the recorded session's run by
> the verbs that act on the session, a shell Rex left idle in Ward's window is closed by them, and
> both sweeps plan Rex-hosted sessions beside tmux's, each row naming its host.
>
> **Status:** built — awaiting review · **Started:** 2026-12-15

[0121](../0121-rex-host-replanned/README.md)'s _Order of work_ makes this step 7, and its sections
_What a restart brings back_ and _Adoption_ say what a restarted Rex server leaves in a window Ward
placed: the recorded conversation started again as a job of a login shell, that shell idle at its
prompt, or something someone started in it. Since [0125](../0125-rex-host-real-workspace/README.md)
Ward reads which, and acts on none: a restored run reads live but a restart refuses it and a close
leaves it standing; a restored shell reads gone, so a resume places the run again and leaves the
shell's window behind as a stray. After a reboot with Rex's restore on, every Ward window in Rex
therefore needed a human's hand before Ward could carry on, and `ward session resume --all` did not
look in Rex at all.

The intent now allows both acts (multiplexer slice, edited by #232 after 0121's IF-001 and IF-002):
a host may bring a run back and Ward adopts it on evidence, and Ward may close its own window when
the host put an idle shell in it. Format level 10 ([0124](../0124-rex-host-in-the-record/README.md))
already carries the record shape adoption writes: a `resumed` event with `by: host`. Restart on Rex
is [0128](../0128-rex-host-restart/README.md)'s.

This entry partly supersedes four earlier ones: 0125's decision that nothing acts on what a restart
left, [0127](../0127-doctor-and-wording-followups/README.md)'s close refusal for a restored run or
shell (a foreign program is still refused), 0128's refusal of a restored run and its deferral of the
sweep, and [0129](../0129-task-close-closes-floor-sessions/README.md)'s refusal of a restored run at
a task's close.

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — the cache constraint's host-restore clause: a run the host brought back is adopted only when the
  block the record binds holds the recorded conversation, it is recorded as the host's, and it is
  never started a second time; a run that is not the record's is reported. The teardown rule's
  exception: Ward's own bound window holding only the host's idle shell is closed by a verb acting
  on the session, and a shell someone has used is reported, never closed.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — _A
  self-diagnosis command_: doctor names a restored run not yet adopted, a restored shell, and a
  foreign program in one of Ward's windows, each with the plain command that settles it.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§20**:
  each Rex fact below is marked measured, read or reasoned, and what this step did not measure is
  listed with the steps that would (_Not measured_).

## Scope

- **In:**
  - **Adoption.** `ward session resume ID` (any `--detach` or `--foreground`), `--all --go`, and
    `ward session restart ID` first adopt a run Rex brought back in the session's bound block: the
    host reads the block again under the store lock and confirms its foreground job carries the
    session's conversation id; Ward appends one `resumed` event with `host: rex`, `by: host` and the
    binding (the same block, the server's present `instance_id`), commits it, and starts nothing.
    From then on the adopted run reads as any live run: its report is believed, a restart types its
    exit line and starts it again in a new block, and a close ends its window.
  - **The restored-shell close.** A block the record binds, placed before the server's present life
    (or adopted and since ended), holding only Rex's login shell idle at its prompt: a resume places
    the run anew and then closes that window (`clearRestored`); `ward session close` (and so
    `ward task close`) ends it as the session's own window. A shell running a job of its own is
    foreign: reported by doctor, never closed, and a resume places the run beside it.
  - **The close of a restored run.** `ward session close` ends the window of a run Rex brought back,
    adopted or not: the block the record binds, holding the recorded conversation, is the session's
    own live hosting. A task's close (0129) reads a floor session's restored run as any Rex run
    (idle or busy by its own report, then its screen) and ends an idle one by its exit line: the
    host confirms it as the conversation (`adopt`) and that binding stands in for the record's
    latest run for that ending alone, so nothing is recorded but the close. One the host no longer
    confirms refuses the close, nothing typed.
  - **Both sweeps cover Rex.** `ward session resume --all` and `ward session restart --all` plan
    every open hosted session in the host its record names. The resume plan gains the step `adopt`
    (and the outcome `adopted`); a row over a restored shell or a foreign program says so in its
    detail. Each row of both `--json` documents carries an optional `host`; the resume summary
    counts `adopt` and `adopted`; the plan's `kind` stays the default host. tmux rows are unchanged
    but for `host`. A host that is not usable here makes its own rows `unknown`; the default host
    not being usable still refuses the whole sweep when no other host holds a session to plan.
  - **Doctor.** A restored run not yet adopted (`info`, `ward session resume ID`); a restored shell
    (`info`, `ward session resume ID --detach`, or `ward session close ID`); a foreign program in a
    Ward window (`warn`, the window's close command in Rex's plain spelling, 0127, and
    `ward session resume ID --detach`). The `rex hosting` line no longer lists the restart sweep or
    taking runs back; tmux's `session host` line no longer says the sweeps read tmux alone.
  - **The private-server fixture** takes directories to put on the server's `PATH`, which every
    terminal and every restored program inherits.
- **Deferred:**
  - **Attach and observe on Rex** (0121's step 8). They refuse a Rex-hosted run by capability before
    reading anything, so they neither adopt nor clear. Safe to defer because resume, which a human
    runs after a reboot anyway, does both, and step 8 builds attach on top of them.
  - **Hand-off lines typed into a Rex run.** Still unreachable by capability (0122). Safe to defer
    because a hand-off waits in the record and `ward whoami` lists it.
  - **The installed `AGENTS.md`'s `resume --all` bullet** lists the marks a plan shows, without
    `adopt`. It stays true of every tmux-hosted workspace and is left alone, as 0128 left the
    restart bullet: one lineage change in step 8 covers every Rex line of the guidance, and two open
    template changes would conflict with a third.
  - **One commit for all adoptions of a `--go`.** 0121 proposed it; each adoption here is its own
    store write and commit, made as its row is reached, so a row's adoption is decided on a read
    made under the lock that writes it. Safe to defer because the trail is the same events, and a
    reboot holds a handful of sessions.
  - **The exit status of an adopted run.** Lost by Rex once its shell stands in the block (0121,
    measured): an adopted run that ended reads as ended with no status, and a restart's `resumed`
    event carries no cause. Nothing to build without Rex keeping it.
  - **What is not measured** (below). Safe to defer because each item can only move a detail of what
    is built here (which programs Rex resumes, and when), never the classification Ward acts on.
- **Acceptance:**
  1. `env -u WARD_AGENT caffeinate -is mise run check` exits 0, with `REX_SERVER`, `REX_BLOCK` and
     `REX_SESSION` unset.
  2. `bun test test/host/rex-scripted.test.ts`: after a server restart, the conversation adopted
     with the present instance and closed by the session's close; the shell cleared and closed;
     another program refused by adopt, clear and close; nothing typed before adoption; an adopted
     run live, ended (with Rex's shell idle again) and foreign, read from one block bound twice; an
     adopted run typed into only while it is the conversation, and started again beside the idle
     shell.
  3. `bun test test/agent/close-working.test.ts`: a task's close of a floor session's restored run
     that reports idle types its exit into it as adopted for that ending, ends its window and
     records no adoption; one reporting working, or one the host no longer confirms, refuses with
     nothing typed.
  4. `bun test test/agent/rex-placement.test.ts`: adoption writes one `resumed` event `by: host`
     with the host's binding in its own commit and places nothing; nothing is adopted (and nothing
     committed) from a run of this life, a shell, another program, or a host that refuses on its
     second read; a resume's gate clears Rex's idle shell and nothing else; doctor's findings for a
     shell, a run not yet adopted, and a foreign program, each with its command.
  5. `bun test test/agent/restart.test.ts test/agent/resume-all.test.ts`: a restored run assessed
     `restart`, adopted first, then restarted (events opened, resumed by host, resumed); both sweeps
     plan Rex rows with their host and enact each in its own host; an unusable host's rows
     `unknown`; `adopt` rows adopted, one gone by then `failed`; `--json` parsed by the schema.
  6. Where Rex is installed, each alone with the Rex variables unset:
     `bun test --preload ./test/live-tier.ts test/cli/rex-restore-live.test.ts` (_Measured_, the
     live run), and `test/cli/rex-session-live.test.ts`, `test/cli/rex-restart-live.test.ts`,
     `test/host/rex-conformance-live.test.ts` as before.

## Design

### Decisions

- **Adopt from the verbs that act on the session, never from a read.** 0121 decided that reads never
  write; this step keeps it. The alternative was adopting in `ward status` or `session show` when
  they find a restored run. It was attractive because the record would learn of the run without
  anyone asking. It lost because a read takes no store lock and makes no commits, and status runs
  from scripts and other machines' syncs: a write there would race the human's own verbs. The cost:
  until a verb runs, status reads the run as live and "not yet adopted", and doctor says which verb
  records it.
- **Resume adopts, whatever host flag it was given.** A restored run is the conversation already
  going; `--foreground` would start it a second time in this terminal and fork it. The alternative,
  refusing a foreground resume over it as over any live run, lost because the human typed resume to
  get the session back, and adoption gives it back without starting anything. The cost: `resume`
  sometimes starts nothing, and says so (`adopted session …; nothing was started`).
- **Restart adopts first, in its own commit, then restarts.** The alternative was one store write
  for both. It lost because the restart's own write is the 0091 critical section, shared with tmux,
  and an adoption that held for a failed restart would still be true. The cost: a restart of a
  restored run makes two commits before its relaunch commit.
- **The session's close ends a restored run's or Rex's shell's window without adoption.** The
  alternative was adopting first, then closing, so that every act on a restored run follows
  adoption. It lost because the close needs no record of the run to end it: the deliberate close
  ends the session's own hosting, and the block the record binds, holding the recorded conversation
  (or Rex's idle shell), is that hosting by the same evidence adoption rests on. A foreign program
  is refused as before. The cost: a closed session's trail does not say a host had brought the run
  back before it was closed.
- **A task's close ends a restored run without recording an adoption.** The alternative was
  recording the adoption first, as restart does. It lost because the task's close makes its writes
  under one store lock after the runs are ended, and an adoption is a store write of its own; the
  session's `closed` event is the record that matters, and `ward session close` already ends a
  restored run on the evidence alone. The cost: the ending hands the host a binding the record does
  not hold (the adoption the host confirms, for that call only).
- **An adopted run's binding keeps its block and takes the present instance.** Rex keeps block ids
  across its restart (0121, measured), so the record binds the same block twice, and the latest
  launch that binds a block speaks for it. The alternative was a second shape for adopted runs. It
  lost because 0124's `by: host` already says it, and every reader that pairs a launch with its
  block keeps working. The cost: the Rex host reads an adopted run as a job of Rex's shell, never
  the block's first process, so find, state, screen, typing, relaunch and close each ask which kind
  of run the block holds (`throughRestart`).
- **An ended adopted run reads as ended, not as Rex's shell.** When the adopted run exits, its block
  holds Rex's idle shell again and no exit. The alternative was reading it as any restored shell
  (gone). It lost because a restart waits for its typed exit to end the run, and needs that end
  seen; and a resume after it clears the shell as it clears a dead window. The cost: such a window
  reads `dead` with no status.
- **Each sweep row names its host; the plan keeps one `kind`.** 0128 deferred this choice: one more
  host per row, or a list of kinds. A list lost because every consumer already reads `kind` as the
  default host, and a row's host is the fact a reader needs beside its step. The cost: `host` is
  optional in the schema, and `notHosted` now counts foreground runs only (a Rex run was counted
  there before).

### Layout

- `src/host/host.ts`: `RecordedRuns.runs[].adopted`; `AdoptResult`; the optional `adopt` and
  `clearRestored` on the placement seam.
- `src/host/rex.ts`: `adopt`, `clearRestored`; `find`, `close`, `programState`, `screen`, `typeLine`
  and `relaunch` read an adopted run; `recordedRun` takes the latest launch that binds a block.
- `src/workspace/sessions.ts`: `recordAdoption`, the store write.
- `src/agent/host.ts`: `adoptRestored`; `recordedRuns` marks adoptions; `guardResume` clears Rex's
  idle shell once the new run stands.
- `src/agent/run.ts`, `src/agent/restart.ts`, `src/agent/resume-all.ts`: adoption in resume and
  restart; both sweeps per host.
- `src/agent/rex-findings.ts`: the findings; `src/cli/`: text, `--json` and schema.

### Mechanisms

- **What a block holds** is 0125's reading (`restoredHolding`): Rex's shell idle at its prompt
  (`foreground` is `child`), a job whose command line (`ps -o args=`) carries the conversation id,
  or anything else. It is asked of a block placed before the server's present life, and of an
  adopted block, never of a run Ward placed in this life.
- **Adoption** reads the session's window once to decide, then again under the store lock through
  `adopt`, which re-reads the block's process and hands back the binding; a host that cannot answer
  there refuses with nothing written.
- **The shell's close** rides on resume's gate: as a dead window is cleared once the replacement
  stands (0031), Rex's idle shell is cleared then, through `clearRestored`, which re-reads the block
  and closes its window only while it is still the idle shell.

### Measured

On Rex 1.0.1 (API revision 31), private servers from `test/host/private-rex.ts` with an empty
configuration and scratch home, every call with `REX_SERVER`, `REX_BLOCK`, `REX_SESSION` and
`OSC7577_TOKEN` unset:

- **Rex resumes only a process that is the program its rule names.** A shell-script stand-in named
  `claude` runs as the shell, and its report was untrusted (`no_rule`) whether it reported its
  absolute path or not. A binary named `claude` (`bun build --compile`) reporting its absolute path
  was also `no_rule`; reporting the bare `claude --resume ID` it was trusted, rule `claude`, and the
  command Rex keeps adds `--name` from the original command line. (0125 found a stand-in trusted; it
  did not record which kind.)
- **Rex starts a resumed program by its bare name through the login shell.** With the program's
  directory not on the server's `PATH`, the restored block showed `command not found: claude` and
  held the idle shell; with it there, the block's `foreground` was the job, named `claude`, whose
  command line read `claude --resume ID --name NAME`, and its OSC 7501 report's owner was that job.
- **After the resumed run exits** the block holds the shell idle (`foreground` equal to `child`),
  `last_exit` null. A command typed into that shell becomes its `foreground`, with the shell among
  its `ancestors`.
- **The live run** (`test/cli/rex-restore-live.test.ts`, three sessions, two server restarts): after
  the first restart the reporting run read live and restored; the plan rows were `adopt`, `resume`,
  `resume`, each `host: rex`, and the restart sweep planned `restart`, `not-running`, `not-running`;
  doctor named the three with their commands and wrote nothing; `resume` adopted the first (events
  `opened`, `resumed` by host with the new instance; still two starts), and a second `resume` was
  refused as running; `resume --detach` over the shell placed the run and the shell's block was
  gone; over the foreign program it placed the run and left that block standing; `restart` of the
  adopted run started it again in a new block (three starts, the last with `--resume`); after the
  second restart `resume --all --go` adopted all three runs Rex brought back and started none (each
  one more start, Rex's own). A second case: a floor session working a new task, brought back by Rex
  after a restart, then `ward task close f1t1 --outcome abandoned`: the close exited 0, the block
  was gone, the session closed with no `by: host` event, and the run had started twice (Ward's and
  Rex's), the close starting nothing.

### Not measured

Each needs a machine's own Rex server, a real harness or a real reboot, which this build did not
touch, and is run by hand on a scratch workspace at format 10 (`ward workspace create PATH`, then
`agent.host: rex` in the machine's configuration).

1. **A real Claude Code run resumed by Rex.** With Rex's Claude hook installed (`rex skill setup`),
   `ward session open --detach --purpose trial`; send it one message in the Rex app; quit and reopen
   the Rex app's server (or restart the server from the app). Then `ward session show ID` must read
   `brought this conversation back itself (not yet adopted …)`, `ward session resume ID` must say
   `adopted session ID` and start nothing, and the conversation in the Rex app must be the same one.
   Check, in the run, that Ward's at-start line (`[ward …`) appeared again after the restart. Then
   `/exit` in the run and `ward session show ID`: ended; `ward session resume ID --detach` starts it
   in a new block and closes Rex's shell.
2. **Whether `/exit` clears Claude's resume record.** After step 1's `/exit`, before the next server
   restart, `rex block call -b BLOCK program_resume_records`: empty means a quit run is not brought
   back.
3. **A real pi run.** With `agent.harness: pi`, open detached and restart the server: 0121 reasoned
   pi comes back as a shell while Ward passes its at-start extension; `ward session show ID` must
   read the shell and `ward session resume ID --detach` must clear it and place the run.
4. **A real reboot** with the Rex app starting its server at login: after login, before any Ward
   verb, `ward session resume --all`; then `--go`. Every reporting Claude run should be `adopt`,
   every other session `resume`.
5. **A server started at login by a launch agent, and at boot by systemd on Linux**
   (`rex server install`): as 4, noting whether the login shell that runs a restored program finds
   `claude` on its `PATH` there (the measured failure is a shell with `command not found`).
6. **The owner's login startup files.** The restored run is a job of the account's login shell, so
   whatever `~/.zprofile`, `~/.zshrc` or fish's config do runs first: in trial 1, compare
   `ps eww PID` of the restored run with the original for `PATH` and `WARD_AGENT`.
7. **A wrapped `agent.command`** (`[npx, claude]`): reasoned to come back as a shell, since the
   process is not `claude`; as 1, expecting `show` to read the shell and `resume` to clear it.
8. **Whether a Rex update restarts the server**, as 0121 left open: after an update, as 4.
