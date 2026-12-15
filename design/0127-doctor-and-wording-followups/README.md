# 0127 — Rex remedies a person can type, a truthful restored-block refusal, and a process finding

> Commands Ward prints for a person name Rex as `rex` whenever typing that runs the same binary; the
> close refusal for a block Rex restored says what the block holds; and doctor says once when this
> machine cannot list its processes.
>
> **Status:** built — awaiting review · **Started:** 2026-12-14 · **Partly superseded:** the close
> refusal for a restored run or shell, by [0131](../0131-rex-host-restore-and-reboot/README.md)

Three surfaces built in [0125](../0125-rex-host-real-workspace/README.md) and
[0126](../0126-close-refuses-running-process/README.md) say less than the truth, or say it in a form
a person cannot use. Doctor's remedy for a stray Rex window spells the program as the `WARD_REX_BIN`
seam holds it, which on a Mac is a path into an application bundle with spaces in it: correct to
run, awkward to read and to retype, and nothing a person would type when `rex` on their PATH is the
same binary.

A close that meets a block Rex restored after a server restart refuses with one sentence for every
case: what the block holds "is what Rex brought back, not that run". Since 0125 the host reads what
such a block holds (the run Rex brought back, a shell Rex put there, or another program), so for the
first case the sentence is false, and for the other two it says less than Ward knows.

0126 deferred one finding: when the machine's processes cannot be read, a close proceeds unchecked
and says so in its own step, every time, while doctor says nothing. §20 asks the diagnostic surface
to name a break that a busy surface reports.

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — _Live state is torn down by the lifecycle, not by hygiene_: hygiene reports a stray with the
  remedy that would end it, and a remedy a person can read and retype is one they will use.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — §20: a
  refusal says what Ward read rather than a guess, and doctor names the one degraded capability
  (listing processes) that a close otherwise reports at every use.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — _A
  self-diagnosis command_: any "unavailable" another verb reports is a condition doctor can name.

## Scope

- **In:**
  - **How a printed command names the program.** Wherever Ward prints a Rex command for a person, it
    names the program `rex` when `rex` on PATH resolves to the binary Ward would run (the same file,
    links followed), and the resolved path otherwise: when `rex` is not on PATH, or PATH finds a
    different binary under that name. Today the only such command is the window close in doctor's
    `rex windows` findings (a stray, and the window of a run Rex brought back); `whereToWatch` and
    the refusals name the Rex app, not a command. What Ward runs is unchanged.
  - **The restored-block refusal.** `close` on a block placed under an earlier server instance still
    refuses in every case, and reads the block first to say which it is: the session's conversation
    Rex brought back (left running rather than end it), a shell Rex started where the run was,
    another program now running in it, or what could not be read and why. The shell and foreign
    cases point at doctor, which names the command that ends the window. The typing refusal of
    [0128](../0128-rex-host-restart/README.md) (a line typed into a run, as a restart's exit is)
    meets the same blocks and withholds the line in every case as before; it now says the same
    clause, ending "Ward types nothing into it", where it said the block holds "not that run".
  - **A `processes` finding** in doctor's machine section: `ok`, naming how a close reads the table
    (from /proc, or with ps and lsof), or `warn` with the reason a close would print. Never `error`:
    closes still work, without that one check.
- **Deferred:**
  - **The same rule for tmux.** `WARD_TMUX_BIN` names tmux the same way, and tmux remedies print it
    as given. Safe to defer because that seam exists for tests: tmux is otherwise found on PATH, so
    a printed tmux command reads `tmux`.
  - **Ending a restored shell's window at close.** The refusal now says what the block holds, and
    the behaviour stays as 0125 left it; adopting a run Rex brought back and closing its shell are
    design 0121's step 7. Safe to defer because the refusal and doctor together name the window and
    its close command, so nothing is left unexplained.
- **Acceptance:**
  1. `bun test test/host/spoken-program.test.ts`: the plain name when PATH runs the same binary
     (given by name, by path, or through a link), the path when PATH finds a different binary or
     none, and the stray-window remedy of a Rex host over a scripted survey, both ways.
  2. `bun test test/host/rex-scripted.test.ts`: after a restart the close is refused and a typed
     line withheld, each saying the run, the shell or the other program, never another case's words;
     an unreadable block says why.
  3. `bun test test/workspace/doctor.test.ts`: `processes` reads `ok` naming how, and `warn` with
     the very reason a close's table read gives when lsof and /proc are both moved away.
  4. With `rex` installed, `bun test --preload ./test/live-tier.ts` on
     `test/cli/rex-session-live.test.ts` and `test/host/rex-conformance-live.test.ts`: the stray
     remedy names the program as `spokenProgram` does, a close after a real server restart says the
     block holds a shell, and the committed transcripts still match.

## Design

- **Decisions:**
  - **Resolve, then compare files.** Printing `rex` only when `WARD_REX_BIN` is unset was the
    alternative, attractive because it needs no file-system reads; it lost because a person who
    points the seam at the very binary PATH finds (the common way to pin it) would still read a long
    path. Comparing real paths costs two `which` lookups and two `realpath` calls per printed
    command, once per survey.
  - **Read the block at refusal time.** Having the caller pass what `find` already read was the
    alternative, attractive because it saves one `process` call; it lost because it widens the host
    seam that every host implements, for one sentence. The cost is one Rex call on a path that only
    runs after a server restart, and none of the recorded conformance scenarios reach it.
  - **Probe the process table narrowly.** Reading the whole table on every doctor run was the
    alternative, attractive because it is exactly what a close does; it lost on cost (a quarter of a
    second on macOS, paid by every doctor run and every test that runs one). Doctor runs the same
    `ps` and `lsof` flags restricted to its own pid, which fail for the same reasons (not found, not
    runnable, unreadable) in about 30 ms; /proc is read whole, since that spawns nothing.
- **Layout:** `src/host/spoken-program.ts` owns how a printed command names a program and knows
  nothing of Rex, so a tmux remedy can take it later; the Rex host asks it once per close command.
  `probeProcessTable` sits in `src/workspace/occupants.ts` beside the reader it narrows, so the two
  cannot drift apart in what they report.
- **Mechanisms:** `spokenProgram(name, program, env)` resolves `program` (a path as given, a bare
  name on `env`'s PATH) and `name` on the same PATH, and returns `name` when both real paths agree;
  a program that resolves to nothing is printed as given.
