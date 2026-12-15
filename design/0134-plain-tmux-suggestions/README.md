# 0134 — Plain commands in the tmux host's suggestions

> Every command the tmux host's doctor findings, its join line and the session refusals print is a
> plain command a person can paste into zsh, bash or fish: real names and ids filled in, each word
> quoted so all three shells read it back unchanged, and no placeholder to fill in.
>
> **Status:** built — awaiting review · **Started:** 2026-12-15

[0127](../0127-doctor-and-wording-followups/README.md) settled, for the Rex host, that a command
Ward prints for a person is one they can read and retype, and deferred the same rule for tmux. The
tmux suggestions predate it, and an audit of them finds one break that matters: tmux names a session
exactly as `=NAME`, and Ward printed that target bare (`tmux kill-session -t =ws-f2-beta`). zsh, the
default login shell on macOS, reads a word that opens with `=` as a request to look the rest up on
PATH, so the remedy fails before tmux sees it (`zsh: ws-f2-beta not found`, exit 1). The same
spelling is in the join line `ward session open --detach` prints, and in `--json` as `join`.

The rest of the audit finds placeholders in session refusals (`ward session resume ID`,
`--purpose
TEXT`) where the id is known at print time, two findings whose command stands
mid-sentence, and one refusal that names the default tmux server while Ward uses a private one.
Where the target is unknown when the line is printed, the line now says what to look up instead of
offering a template.

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — _Live state is torn down by the lifecycle, not by hygiene_: hygiene names the command that ends
  a stray, and that command now runs as pasted in the shells people use.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — _A
  self-diagnosis command_: a remedy doctor names is one a person can act on without editing it.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — §20: a
  refusal says what Ward read, so where Ward knows the session it names it rather than `ID`.

## Scope

- **In:**
  - **The rule, as a test.** A command a person is given is plain: no shell variable, command
    substitution, glob, or placeholder word (`ID`, `N`, `TEXT`, `HANDLE`, `<…>`), no unquoted word
    that zsh or fish expands (`=…`, `%self`), and each zsh, bash and fish installed where the test
    runs reads it back as exactly the words Ward meant. `test/host/plain-command.ts` holds it, and
    is shared by the tmux tests, the Rex host's remedy test and the refusal tests.
  - **One spelling for printed commands.** `spokenCommand` in `src/host/spoken-program.ts` quotes a
    word only where a shell would read it otherwise, in a form all three shells agree on. The tmux
    host's remedy and join builders and the Rex host's window close both use it.
  - **Every tmux suggestion audited** (the table below), and each made plain where its target is
    known: quoted targets, filled ids, a command moved to the end of its clause, the placement
    refusal's remedy built by the host so it names the server Ward uses.
  - **Where a target is unknown at print time**, the line says what to look up (`ward status` lists
    the ids; the plan's rows above) and records the case below.
- **Deferred:**
  - **Naming tmux by its seam.** 0127's `spokenProgram` still names only Rex; printed tmux commands
    say `tmux` or the `WARD_TMUX_BIN` value as given. Safe to defer for 0127's reason: that seam
    exists for tests, and without it tmux is found on PATH, so the printed program reads `tmux`.
  - **Template and guide text.** `AGENTS.md` and `ward guide terms` write `ward session attach ID`
    as syntax notation for the reader, not as a command to paste; no sentence there became untrue.
  - **Outside the hosted-session surfaces.** `ward workspace restore`'s note on open sessions
    (`ward session close ID`) and the Rex host's own wording, which design 0132 is changing, are not
    tmux suggestions; neither is touched.
- **Acceptance:**
  1. `bun test test/host/plain-commands.test.ts`: each spelling (`=host`, `%self`, `$7`, `it's`, a
     backslash, a space) reads back as its word in every shell installed; every tmux remedy and the
     join command run exactly the argv they were built from, with and without a private server.
  2. `bun test test/agent/host-findings.test.ts`: every row's findings, with the real tmux command
     builders in place of the fake's, quote only plain commands, and the rows together quote each
     kind of remedy (kill-window, kill-session, unlink-window, move-window, set-environment) and the
     ward commands.
  3. `bun test test/agent/close-working.test.ts test/agent/restart.test.ts
     test/agent/resume-all.test.ts test/agent/launch.test.ts test/agent/machine-sessions.test.ts
     test/agent/floor-sessions.test.ts test/host/spoken-program.test.ts`:
     each refusal named below is plain, with its session's id where Ward knows it.
  4. `bun test --preload ./test/live-tier.ts test/host/tmux-live.test.ts`: doctor's unlink remedy,
     pasted into zsh (or the first shell present), unlinks the window from a real private server;
     the bulk resume plan names each gone session's close and quotes only plain commands.

## The audit

Host names below are a scratch workspace's (`ws-f<N>-<slug>`); ids are filled in as Ward prints
them. "Plain already" means the line passed the rule unchanged.

| Surface                                                         | Before                                                       | After                                                                                  |
| --------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| doctor: a run's identity in the server's environment            | `tmux set-environment -gu CLAUDECODE`                        | plain already                                                                          |
| doctor: stray window                                            | `tmux kill-window -t @4`                                     | plain already                                                                          |
| doctor: two windows of one run                                  | `tmux kill-window -t @5`                                     | plain already                                                                          |
| doctor: session not running                                     | `ward session attach f1-1@m`, `ward session close f1-1@m`    | plain already                                                                          |
| doctor: run exited, window kept                                 | `ward session attach f1-1@m`                                 | plain already                                                                          |
| doctor: window outside its floor's host                         | `tmux move-window -s =ws-f1-alpha:@2 -t =ws-f2-beta:`        | `tmux move-window -s '=ws-f1-alpha:@2' -t '=ws-f2-beta:'`                              |
| doctor: same, floor's host not standing                         | `… ward session resume f1-1@m --detach places it there`      | `… resuming it places it there: ward session resume f1-1@m --detach`                   |
| doctor: window also linked into another host                    | `tmux unlink-window -t =ws-f1-alpha:@1`                      | `tmux unlink-window -t '=ws-f1-alpha:@1'`                                              |
| doctor: a floor host with no attending                          | `wsa 1 (ward session open --floor 1 --detach)`               | plain already                                                                          |
| doctor: several sessions not running                            | `ward session resume --all`                                  | plain already                                                                          |
| doctor: host stamped with a retired floor number                | `ward workspace upgrade`                                     | plain already                                                                          |
| doctor: two hosts for one floor                                 | `tmux kill-session -t =ws-f2-beta`                           | `tmux kill-session -t '=ws-f2-beta'`                                                   |
| doctor: host holding only links                                 | `… tmux kill-session -t =ws-f3-gamma only unlinks them`      | `… ending it only unlinks them: tmux kill-session -t '=ws-f3-gamma'`                   |
| doctor: leftover view                                           | `tmux kill-session -t =ws-f0-workspace-v1`                   | `tmux kill-session -t '=ws-f0-workspace-v1'`                                           |
| doctor: session host usable                                     | `ward session open --detach`                                 | plain already                                                                          |
| join line (open, resume, move, bulk resume; `join` in `--json`) | `tmux attach -t =ws-f0-workspace`                            | `tmux attach -t '=ws-f0-workspace'`                                                    |
| attach: another window wears the session's tag                  | `tmux kill-window -t @7`                                     | plain already                                                                          |
| placement: a stranger session holds the host's name             | `tmux kill-session -t '=ws-f2-beta'` (default server always) | the host's own builder: `-L NAME` when Ward uses a private server                      |
| task close: a floor session working it is not idle              | `ward session attach ID`, `ward session close ID`            | per refused session: `join it: ward session attach f1-2@m; or close it: …`             |
| task close: runs already ended before the refusal               | `ward session resume ID`                                     | `ward session resume f1-2@m` for each                                                  |
| restart helper form given by hand                               | `ward session restart ID`                                    | `ward session restart f1-1@m`                                                          |
| resume of a session with no history here                        | `ward session open [--floor N] --purpose TEXT`               | `ward session open` / `ward session open --floor 1` (a purpose is optional there)      |
| bulk resume plan: sessions whose history is gone                | `ward session close ID`                                      | `To close: ward session close f2-2@m; …`, each gone session                            |
| bulk resume plan: close what should not come back               | `ward session close ID`                                      | **cannot be plain** — "with ward session close and its id from the rows above"         |
| bulk resume refused: tmux not usable                            | `ward session resume ID --foreground`                        | **cannot be plain** — "with ward session resume, its id (ward status lists them) and…" |
| bulk resume refused: `--all --foreground`                       | `ward session resume ID --foreground`                        | **cannot be plain** — as above                                                         |
| restart / resume refused: no id and no `--all`                  | `ward session restart ID`, `ward session resume ID`          | **cannot be plain** — "name the session … by its id (ward status lists them)"          |
| resume or attach of a session with no handle                    | `ward session open --purpose TEXT --handle HANDLE`           | **cannot be plain** — names what to give `--handle` (the harness's own run id)         |

Thirteen suggestions changed to a plain command; five cannot be, since the session or handle is the
person's choice or unknown when the line is printed, and now say where to look; ten were plain
already. `session show` and `session locate` print no tmux command of their own: they describe where
a run stands, and the commands they lead to are the ones above.

**`--json`.** No shape changed. One field carried the old command text: `join`, in the documents of
`session open`, `session resume`, `session move` and `session resume --all` (each session's
`live.join`), now holds the quoted target.

**Evidence.** zsh 5.9: `zsh -f -c 'print -l -- tmux kill-session -t =ws-f2-beta'` prints
`zsh: ws-f2-beta not found` and exits 1, with `-f` and without it; quoted, it prints the words. fish
4.9.3 reads a bare `%self` as its own pid, and reads `\\` inside single quotes as one backslash
where bash 5.3 reads two; `@4`, `a=b`, `x:@4`, `+x` and `,` read back unchanged in all three. The
live case pastes doctor's unlink remedy into zsh against a private tmux server and sees the window
unlinked.

## Design

- **Decisions:**
  - **Quote the exact-match target rather than drop its `=`.** Printing `-t ws-f2-beta` was the
    alternative, attractive because it needs no quotes; it lost because tmux matches a bare target
    as a prefix or pattern too, so the printed remedy could end a different session from the one
    doctor named, and Ward addresses hosts exactly everywhere else (`sessionTarget`). The cost is
    two quote marks in each such command.
  - **One spelling for every shell.** Detecting the person's shell was the alternative, attractive
    because each line could be minimal; it lost because a finding is read in one terminal and run in
    another, and the same text goes into `--json`. Single quotes with `'` and `\` written outside
    them (`\'`, `\\`) read the same in zsh, bash and fish. The cost is an awkward spelling for those
    two characters, which no host name, window id or session id contains.
  - **A shared spelling module, not two quoters.** The Rex host had its own copy of tmux's quoting.
    `spokenCommand` sits beside `spokenProgram`, which already owns how a printed command names its
    program, so both hosts spell commands one way; the tmux host's `shellQuote`, which quotes what
    tmux hands to `sh -c`, is unchanged, since that is read by `sh` alone.
  - **Fill what Ward knows; name the lookup otherwise.** For the bulk resume's "close what should
    not come back", printing a close for every planned row was the alternative, attractive because
    each would be plain; it lost because it would offer to close sessions the plan is about to
    resume, where the choice is the person's. Gone sessions, which cannot be resumed, are each
    named.
  - **Hold the rule by running the shells.** A pattern check alone was the alternative, attractive
    because it needs nothing installed; it would have passed the `=` target this entry fixes unless
    the pattern already knew of it. The test checks the pattern everywhere and, where zsh, bash or
    fish is installed, runs each command against stand-in programs that write their argv down and
    compares. The cost is one spawn per shell per checked message, a few milliseconds each.
- **Layout:** the rule's test helper, `test/host/plain-command.ts`, finds the commands in a message
  (from a program word after `:`, `(`, `;` or `then`, to the end of its clause) and checks them, so
  a test of any finding or refusal adds one line to hold it. The host-findings rows run twice: once
  with the fake's `fake kill @4` remedies they assert, once with the real tmux builders, which every
  row's findings must quote plainly.
- **Mechanisms:** `spokenWord` leaves a word bare when it holds only `[A-Za-z0-9_@%+=:,./-]` and
  does not open with `=` or `%`; otherwise each run of other characters goes in single quotes and
  each `'` or `\` outside them, escaped. Findings whose command stood mid-sentence now end the
  sentence with it, so the command is the whole clause.
