# 0136 — Ward finds rex off PATH, and says so when it cannot

> Ward runs the `rex` that `WARD_REX_BIN` names, else `rex` on PATH, else the one at Rex's install
> location on macOS; doctor names which it ran, and every verb that cannot find one says so in one
> sentence with what to do, never as a spawn error.
>
> **Status:** built — awaiting review · **Started:** 2026-12-20

This entry was first numbered 0135, and moved to 0136 because a parallel entry took that number.

The Rex host ([0118](../0118-rex-host-first-slice/README.md) and the entries that follow it) runs
the program `WARD_REX_BIN` names, and `rex` when that is unset. Rex puts the directory holding its
command line on PATH only inside its own terminals. A terminal of any other kind, or a tmux server
started outside Rex, has no `rex` on PATH, so a machine whose `agent.host` is `rex` met Ward failing
from such a terminal, even though Rex was installed and its server running.

This was measured before the change, against a private Rex 1.0.1 server, with `rex` taken off PATH
and `WARD_REX_BIN` unset. Every verb that needs Rex printed Bun's spawn error
(`rex: Executable not found in $PATH: "rex"`) as its reason. Doctor printed it under "the server …
is not usable", which blames the server. `session open --detach` and `resume --detach` refused with
it. A plain `open` fell back to the foreground. `show` and `status` read the run "could not
determine", and `attach` and `observe` refused. `session close` did worse: it closed the record and
reported "no rex here — nothing to end", while the run's Rex window kept running. That close is a
false statement, and it leaves a stray window behind (§20).

## Serves intent

- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — §20: a
  missing program is named as that, with its remedy. It is never presented as a fact about the
  server, and a close that could not ask does not claim there was nothing to end.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — _A
  self-diagnosis command_: doctor says which `rex` Ward runs and where it was found. When there is
  none, doctor says so and what to do.
- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — teardown happens only through a deliberate close, so a close that could not reach the host
  reports the run's window as unknown. It does not report the window as absent.

## Scope

- **In:**
  - **The lookup order** (`rexProgram` in `src/host/rex.ts`): `WARD_REX_BIN` when it is set (a path,
    or a bare name looked up on PATH); else `rex` on the environment's PATH; else, on macOS,
    `$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex
    Server.app/Contents/MacOS/rex`
    when it is an executable file. `Current` is the entry Rex keeps pointing at the installed
    version, so no numbered version directory is written into Ward. On the machine measured,
    `Current` is a real directory and not a symlink, and the path works either way. Only the
    environment Ward was handed is read. A HOME the environment does not carry is not taken from the
    process, so a test built with an empty environment never finds the developer's Rex.
  - **One sentence when none is found**, used as the reason of every call the host makes: on macOS
    "rex is not on PATH and not at its usual location (PATH) — Rex puts it on PATH only in its own
    terminals; install Rex, or set WARD_REX_BIN to the rex program". On another platform it says
    that Ward knows no usual location there. A `WARD_REX_BIN` that names nothing runnable is
    reported as that.
  - **Doctor.** The ok `session host` finding ends with "run as rex from PATH (…)", "rex from its
    install location (…), not on PATH here" or "rex named by WARD_REX_BIN (…)". The warning, when
    Rex could not be asked at all, reads "Ward cannot ask \<server> anything: \<reason>" and no
    longer says "\<server> is not usable".
  - **Close.** `HostCheck`'s unusable answer gains `runsUnknown`, which is set when the host could
    not be asked at all: rex was found nowhere, did not answer, or failed with anything but "no
    server". A close then tears down `unknown`: it could not determine whether the window still
    runs, it leaves the window standing if it does, and doctor names that window once it can ask.
    "No server is running" still means nothing is left to end, as before.
  - **Tests can no longer reach the developer's Rex.** `WARD_GLOBAL_ENV` pins `WARD_REX_SERVER` to a
    socket nothing starts, as it already did for tmux. Before this change, a test that reached Rex
    without naming a server failed only because `rex` was missing. Now Ward can find `rex` off PATH,
    so without the pin such a test would reach the developer's own Rex.
- **Deferred:**
  - **A configuration key for the program** (a `rex` path in `~/.config/ward/config.md`).
    `WARD_REX_BIN` already names the program explicitly, and the install location covers the case
    the trial met. A key in the global config would be a new settings shape, and it is worth adding
    only once a machine needs a place that neither of those reaches. Nothing breaks in the meantime:
    such a machine sets `WARD_REX_BIN`, and the remedy sentence says so.
  - **Install locations on other platforms.** None has been measured. Rex's Linux packaging, and any
    macOS install outside the per-user Application Support (a system-wide one, for example), are
    left out rather than guessed. They are safe to defer because the remedy sentence names PATH and
    `WARD_REX_BIN`, which work everywhere.
  - **The same treatment for tmux.** A tmux that is missing from PATH while its server runs is
    possible in principle, and its close would also say "nothing to end". tmux is found on PATH on
    every machine Ward runs on, so this is deferred until a machine shows it.
- **Acceptance:**
  1. `bun test test/host/rex-program.test.ts`: the lookup order, each "found nowhere" sentence, the
     install path under `Current`, doctor's naming, and a host built over an environment with no
     `rex` that answers every call with that sentence.
  2. `bun test test/cli/host-unavailable.test.ts`: off PATH with nothing installed, `--detach`
     refuses with the sentence and no spawn error, and doctor warns that Ward cannot ask. On macOS,
     an executable at the install location under HOME is the one Ward runs.
  3. `bun test test/agent/rex-placement.test.ts`: a close whose host could not be asked tears down
     `unknown` and ends nothing, while a server that is not running still reads `absent`. Doctor's
     two wordings are covered.
  4. The real-Rex files still pass, each run alone (`test/README.md`).

## Design

- **Decisions:**
  - _Fall back to the install location, or only refuse more clearly._ Refusing alone is simpler, and
    it keeps Ward from running a binary the person did not put on PATH. It lost because the binary
    is the one Rex's own terminals put on PATH, in the location Rex itself maintains. A person whose
    host is Rex expects `ward` to work from any terminal, as `tmux` does. The cost is one
    platform-specific path in Ward, which has to be updated if Rex moves its install.
  - _Resolve to an absolute path, or keep running `rex` by name._ Ward runs the resolved path in
    every case, so the binary doctor names is the one that runs. A command printed for a person
    still says `rex` whenever typing that name runs the same file (`spokenProgram`,
    [0127](../0127-doctor-and-wording-followups/README.md)).
  - _Where the "could not ask" fact travels._ It could have gone on every call's answer, or as a
    separate probe in close. It went on `HostCheck` because close and doctor already read the check
    first. One optional field reaches both, and tmux's answers are unchanged.
- **Layout:** the lookup sits in `src/host/rex.ts` beside the host, which is the one file that
  speaks Rex. `src/agent/host.ts` (close's teardown) and `src/agent/rex-findings.ts` (doctor) read
  only the check.
- **Mechanisms:** `rexHost` resolves the program once per host. If it is found nowhere, `call`
  returns the sentence before spawning anything, so every caller's existing "could not determine"
  and refusal paths carry it unchanged. A scripted runner, which stands in for the program in tests,
  skips the lookup.
- **Intent feedback:** none. Intent leaves the way a host's program is located to the build, and §20
  already asks for this honesty.
