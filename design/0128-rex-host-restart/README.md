# 0128 — Rex host, step 6: restart on Rex

> `ward session restart ID` ends a Rex-hosted run at an idle prompt and starts the same conversation
> again in a new block of the same Rex window, reading the run's own report before its screen and
> the block's process before typing anything into it.
>
> **Status:** built — awaiting review · **Started:** 2026-12-14 · **Partly superseded:** the refusal
> of a restored run, and the sweep left to tmux, by
> [0131](../0131-rex-host-restore-and-reboot/README.md)

[0121](../0121-rex-host-replanned/README.md)'s _Order of work_ makes this step 6: restart on Rex,
with the gate reordered so the run's own report is read first, a `typeLine` that reads the block's
process before it sends, a relaunch as a new block in the same window, and a measurement of Rex's
`exit` options. Steps 3 to 5 ([0122](../0122-rex-host-seam-narrowed/README.md),
[0124](../0124-rex-host-in-the-record/README.md), [0125](../0125-rex-host-real-workspace/README.md))
put the run's binding in the record and taught the Rex host to read a run's screen. Until now a
restart refused every Rex-hosted run by capability, so a run on Rex stayed on whatever harness build
it started with until a human ended it by hand.

Restart itself is [0091](../0091-session-restart/README.md)'s and
[0102](../0102-restart-at-real-prompts/README.md)'s, with the operator's word of
[0115](../0115-restart-assume-idle/README.md) as
[0119](../0119-assume-idle-measured-busy-refuses/README.md) narrowed it. None of that changes on
tmux.

## Serves intent

- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md)
  — _Open vs. running_ and _Resume_: a restart on Rex ends only the running half and resumes the
  same conversation through the recorded handle, with one `resumed` event that binds the new block.
- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — the mapping constraint: a line is typed only into a block the record binds, on the server and in
  the server's life that placed it, and the new run is bound before the lock is let go.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§18**:
  every refusal tmux's restart gives has its Rex counterpart, and what Rex cannot tell is refused or
  named (_Refusals, side by side_); **§20**: each Rex fact below is marked measured, read or
  reasoned.

## Scope

- **In:**
  - **The reordered gate.** Where the host keeps the run's own report (Rex's `program_status`), it
    is read before the adapter's idle reader is asked for: a report stands in for a missing reader,
    so a pi run that reports itself idle restarts with no `--assume-idle`, and one that reports
    working or blocked is `busy`. The screen is read second, for the input line, the busy reader
    where the adapter has one, and background work. tmux keeps no report, so its order is unchanged.
  - **`typeLine` on Rex**, reading the block's process first (_Typing into a Rex run_), and
    `dismiss` for the exit question, with Escape.
  - **Relaunch as a new block in the same Rex window**, and the `resumed` event completed with that
    block's binding under the restart's lock (_Relaunch_).
  - **The `exit` options, measured**, and the choice made from them (_The exit rule, measured_).
  - **Restart's host is the one the record names**: a single `ward session restart ID` looks for the
    run in tmux or Rex by its launch event, through one capability, `Restarting`, that a full host
    and the Rex host both answer.
  - **Doctor's "not yet on rex" line** no longer lists restart; it names the restart from inside and
    the sweep instead.
- **Deferred:**
  - **The sweep on Rex.** `ward session restart --all` still plans and enacts on tmux alone. Its
    `--json` document names one `kind` for the whole plan and no host per row, so covering
    Rex-hosted runs changes its shape: one more host per row, or a list of kinds. Safe to defer
    because each Rex-hosted run is restarted by its id, the sweep's text now names each one with
    that command, and its `--json` is unchanged (they are counted in `notHosted`, as before).
  - **A restart from inside a Rex-hosted run.** On tmux the restart is handed to a helper the host
    owns (`run-shell -b`), which outlives the run. Rex has no such helper: the nearest is a new
    window running Ward, which a human would see and which would stay open. So the caller standing
    in its own block is refused `unsupported`, naming the command to run from another terminal. Safe
    to defer because the restart itself is the same from anywhere else.
  - **A run Rex brought back after its server restarted** reads live (0125) and is refused
    `unsupported`: restarting it would adopt it, which is 0121's step 7, after the intent rules on
    its IF-001.
  - **The installed `AGENTS.md`'s restart bullet** says a restart from inside is handed to a helper
    and that `--all --go` restarts every idle hosted run; on Rex neither holds yet. It is left
    alone: Rex's guidance is 0121's step 8, and one lineage change there covers every Rex line.
- **Acceptance:**
  1. `env -u WARD_AGENT caffeinate -is mise run check` exits 0.
  2. `bun test test/agent/restart.test.ts`: the reordered gate on a pi run whose host reports idle,
     working or blocked; a Rex-kinded host typed the exit with the record's binding, relaunched with
     it, and the `resumed` event bound to the new block and committed; a restored run and a caller
     in its own block refused with nothing typed; the sweep leaving a Rex run in `notHosted` and
     naming it, its `--json` keys unchanged.
  3. `bun test test/host/rex-scripted.test.ts`: the new transcript `typing-and-relaunch` played back
     (a draft put back, a line into an unbound block withheld, a working run typed nothing, the exit
     typed and read back into a held block, the run started again in a new block of the same window,
     the ended block closed). No earlier transcript changed.
  4. Where Rex is installed, `bun test test/host/rex-conformance-live.test.ts`,
     `bun test test/cli/rex-session-live.test.ts` and `bun test test/cli/rex-restart-live.test.ts`
     pass on private servers; the last restarts an idle run (same conversation, same window, new
     block) and refuses a run reporting itself working and a run with a draft on its line.

## Design

### Decisions

- **One restart capability for both hosts.** The alternative was a Rex-only restart path beside
  tmux's. It was attractive because tmux's restart is proved and Rex's differs in where the new run
  stands. It lost because the differences are the host's: Rex keeps the window by holding its block
  open (already true of every Rex run), types and reads back as tmux does, and starts the run again
  beside the ended block. `Restarting` names what the verb asks (screen, typeLine, dismiss, hold,
  release, relaunch, callerWindow, and optionally a helper), a full host answers it unchanged, and
  the verb passes the record's binding with every call (tmux ignores it). The cost: `relaunch` may
  now hand back where the run stands, and `TypeRequest`, `DismissRequest` and `RelaunchRequest`
  carry the record's binding.
- **The run's own word first, the screen second** (0121's reordered gate). A reported `idle` is
  `restart`, measured; `working` or `blocked` is `busy`, with or without `--assume-idle` (0119). The
  screen is still read for what the report cannot say: whether an input line is drawn (a question or
  dialog reads as none), a busy reader's view where the adapter has one, and background work. The
  cost: a run whose report and screen disagree is refused by whichever reads busy first.
- **Read the block's process before typing, and again before Enter.** `rex send` into a kept block
  whose program has ended returns 0 (0121, measured), so the line would vanish into a dead terminal.
  The host types only into a block the record binds, on the server and in the server's life that
  placed it, whose program has not ended and holds the terminal's foreground itself (a job of
  another program in the foreground is refused, naming it).
- **No key sent only while rows still read the same.** tmux submits the line with one command that
  checks the rows the reading rests on and sends Enter in the same step. Rex has nothing like it:
  `send-key` sends whatever the screen shows (read: help and API). The alternative was refusing
  restart on Rex until it does. It lost because everything the conditional key protects can be read
  again just before the key: the process (still the run), the run's own report (not working, not
  blocked on a question), and the screen (the line still there, alone, with no menu open). What
  stays is the time between that read and the key, one CLI call, about 30 ms (0121 measured 32–35 ms
  per call). The cost: a question that appears inside that window and is not yet reported as
  `blocked` would take the Enter. Claude Code 2.1.332 reported `blocked` at its trust question when
  Rex was first probed (measured then); whether it reports `blocked` at every question was not
  measured here.
- **Relaunch beside the ended block, then close it.** Rex has no respawn (0121, read). The
  alternative was a new window for the run, as a fresh placement makes. It lost because the window
  is what a human finds the run by in the Rex app: its label and its place among the floor's windows
  stay. `rex split -b OLD --keep-open --shell none` starts the run with the placement's options
  beside the ended block, and `rex block close OLD` leaves the new block filling the window
  (measured). The cost: two blocks share the window for one call, so the new run starts at half the
  window's width and is resized when the old block closes.
- **Keep every Rex run open at exit (`--keep-open`), as 0118 placed it** — the choice from the
  measurement below. The rule that closes a clean exit and keeps any failure of a run under 49 days
  exists, but only through the API, and a restart needs its window kept through a clean exit (the
  exit line ends the run with 0). Keeping the window is what makes the relaunch in place possible. A
  restart holds the block (`hold`): Ward's own close of a clean exit on the next read (0125) skips
  it until the relaunch.

### Layout

- `src/host/host.ts`: `Restarting` and `restarting()`, `Relaunched`, and the optional `recorded` on
  the type, dismiss and relaunch requests.
- `src/host/rex.ts`: `sendArgv`, `keysArgv`, `splitArgv`, `closeBlockArgv`; `typeLine`, `dismiss`,
  `hold`, `release`, `relaunch`, `callerWindow` (from `REX_BLOCK`); `find` closes an earlier run's
  ended block alone, never its window, which holds the newer run.
- `src/agent/restart.ts`: the context takes its host from the record; the reordered gate; the
  restored and from-inside refusals; the binding kept on the `resumed` event; the plan lists the
  runs another host holds (`otherHosts`), for its text.
- `src/cli/index.ts`: the refusal asks `restarting()`; the sweep's text names Rex-hosted runs.

### Mechanisms

- **Typing into a Rex run.** Read the process (as above); read the screen (`block call size`, then
  `capture`, 0125's `screenOf`); no input line is `no-prompt`; the adapter's busy reader or a report
  of working or blocked is `busy`; `rex send -b B -- TEXT`; after a pause, read back until the line
  holds the text alone. A line that held a draft, or did not read back, is taken back with as many
  `backspace` keys as were typed and refused `draft` (put back) or withheld. Then the process,
  report and screen are read again, `rex send-key -b B enter`, and the line must leave or the run
  end. Every wait is counted in polls, so a recording replays call for call.
- **The exit question** ([0102](../0102-restart-at-real-prompts/README.md)): read on the screen,
  dismissed with `rex send-key -b B escape` (measured: ESC reaches the program), and refused
  `background`.
- **Relaunch.** The ended block is read (its program must have ended), the new block split beside it
  with the placement's options, the old block closed (best effort: one left standing holds an ended
  program, and the next read closes that block alone). The host hands back the new block and the
  server's ids; the verb completes the `resumed` event with them (`keepBinding`, as a placement
  does) under the same lock.

### Refusals, side by side

| tmux restart refuses or guards                | On Rex                                                                                                                                        |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `busy`, read on the screen                    | the run's report first (`working`, `blocked`), then the adapter's screen reader                                                               |
| `no-prompt` (a question, a dialog)            | the same input-line reader on Rex's screen; a run blocked on a question also reports it                                                       |
| `draft`                                       | the same read-back and take-back, with `send` and `backspace` keys                                                                            |
| `background`, before typing and as a question | the same screen readers; the question dismissed with `escape`                                                                                 |
| `timeout`                                     | the same bounded wait, on the block's `last_exit`                                                                                             |
| a window no longer tagged for the session     | a block the record does not bind, another server (`host_id`), or another server life (`instance_id`)                                          |
| a dead pane                                   | `last_exit` set                                                                                                                               |
| copy mode (someone scrolling)                 | nothing to refuse: `send` types into the terminal as the user would (read: the `write` method), and scrolling is each client's own (reasoned) |
| the key sent only while rows read the same    | cannot be told in one step: process, report and screen read again just before the key (_Decisions_)                                           |
| `self`, handed to a helper                    | refused `unsupported`: Rex has no helper the host owns (_Deferred_)                                                                           |

### The exit rule, measured

On a private Rex 1.0.1 server (API revision 31), each run made through `session.new_window` with a
terminal block of `shell: none`, `login: false` and the `exit` options shown, read 2.5 s later:

| Run                   | `exit` options                                 | Window | `last_exit`        |
| --------------------- | ---------------------------------------------- | ------ | ------------------ |
| `sleep 1; exit 0`     | default                                        | closed | —                  |
| `sleep 1; exit 3`     | default                                        | closed | —                  |
| `exit 3`              | default                                        | kept   | 3                  |
| `exit 0`              | default                                        | closed | —                  |
| `sleep 1; exit 0`     | `on_completion: false`                         | kept   | 0                  |
| `sleep 1; exit 0`     | `on_completion: true`, threshold 4294967295 ms | closed | —                  |
| `sleep 1; exit 3`     | `on_completion: true`, threshold 4294967295 ms | kept   | 3                  |
| `sleep 1; kill -9 $$` | `on_completion: true`, threshold 4294967295 ms | kept   | -1, signal: killed |
| `exit 3`              | `on_completion: true`, threshold 0             | closed | —                  |

So the threshold keeps a failure within it and lets a clean exit close at any length; at its maximum
(about 49.7 days) it is 0070's rule for tmux. `rex run --keep-open` is `on_completion: false`. The
CLI has no flag for the threshold. Through the API with `login` left at its default of true, a
command run under `shell: none` reported `exit_code` 0 for an `exit 3` (measured), so `login: false`
is part of the measurement; the CLI's `--shell none` reports the status correctly (measured).
