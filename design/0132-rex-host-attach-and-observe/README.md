# 0132 — Rex host, step 8: attach, observe and guidance

> On a Rex-hosted session, `ward session attach` brings the run back as on tmux, then makes its tab
> current and asks the Rex app to show it, saying where it is either way; `ward session observe`
> prints the run's screen once; the installed guidance and doctor say what is tmux's alone.
>
> **Status:** built — awaiting review · **Started:** 2026-12-15

[0121](../0121-rex-host-replanned/README.md)'s _Order of work_ makes this step 8, and its section
_Linux_ says why it differs from tmux: Rex has no terminal client. A person joins a Rex session only
from a Rex app (macOS, iOS, Windows), which may run on another machine, and a Linux server has no
app at all. Until now `ward session attach` and `ward session observe` refused a Rex-hosted run by
capability (0122), so `wsa N` on a Rex floor ended in a refusal, and the run that
[0131](../0131-rex-host-restore-and-reboot/README.md) adopts after a server restart could be reached
only through `ward session resume`.

The multiplexer slice now says what such a host owes (edited after 0121's IF-003): attach names
where the session is and how to join it, or asks a connected client to show it, and never pretends
to have joined; observe may be any view that never writes, however coarse.

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — attach on a host joined from a client elsewhere: it asks the one client that can show the run to
  show it, says where the run is when none did, and never records a join that did not happen;
  observe prints the screen once and never writes. The re-create and adopt halves of attach are the
  mapping constraint's, through the same resume that 0131 built.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — the
  installed guidance and doctor's `rex hosting` line stop calling attach and observe unavailable on
  Rex, and the tmux text stays true of tmux.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§20**:
  each Rex fact below is marked measured, read or reasoned; what a private server cannot show (an
  app) is listed with the steps that would measure it.

## Scope

- **In:**
  - **Attach on Rex.** `ward session attach ID` on a session whose latest launch names `rex`: the
    host must be usable; a run that has gone, ended, or left Rex's idle shell in its block is
    re-created through `ward session resume --detach`, and a run Rex brought back is adopted there,
    starting nothing (0131). Then the host's new `show`: the run's tab becomes its Rex session's
    current tab (`rex focus BLOCK -s SESSION`), and one app is asked to show that session and tab
    (`rex -C CLIENT do session.select session_id=… window_id=…`). Which app is below. The text says
    what was done (adopted, re-created), then either
    `brought session ID to the front in the
    Rex app NAME: session '…', tab '…'` or
    `session ID runs in Rex: session '…', tab '…'` and why nothing was brought forward, with what to
    do. Exit 0 either way. `attached` is recorded only when an app showed it. No terminal is needed.
  - **`--json` on attach**, add-only: `sessionAttachShape` (`recreated`, `adopted`, `shown`,
    `client` or `notShown` and `reason`, `where`, `live`), registered with the mutation verbs. An
    attach that joins this terminal to a tmux view refuses `--json`, naming `session show --json`.
  - **Observe on Rex.** `ward session observe ID` prints, on stderr, where the run is and that this
    is one reading, then the run's screen as `rex capture` gives it (the host's existing `screen`)
    on stdout. It refuses what is not live, as on tmux, and reads a run Rex brought back but nobody
    adopted (it is the conversation). It records nothing and needs no terminal.
  - **The seam.** `PlacementHost` gains two optional members, `whereIs` and `show`, with
    `Whereabouts`, `WhereResult`, `ShowRequest` and `ShowResult`; Rex implements both. Attach and
    observe choose this path by capability (no terminal joining, `show`, `whereIs` and `screen`),
    never by host name.
  - **Guidance.** The installed `AGENTS.md`'s hosting section gains one bullet, _A floor host in
    Rex_, saying what of the section is tmux's alone (views, the prefix, sizing, a host ending under
    a terminal, the attending's tab kept first, hand-off lines), what attach and observe do there,
    what `wsa N` therefore does, and the `adopt` mark of `resume --all` (deferred here by 0131). A
    lineage pin. `ward guide terms` says the same in its attach row; the CLI's briefs for attach and
    observe say it in a clause.
  - **Doctor.** The `rex hosting` line no longer lists attach and observe among what Rex cannot do.
  - **`test/README.md` repaired.** On main it carried a stray copy of its own first seventy lines
    ahead of the whole file, cut mid-sentence in the list of live Rex files; this entry adds a file
    to that list, so the copy is removed and the list made whole.
- **Deferred:**
  - **The `wsa` shorthand.** It lives in dotfiles as an adopted copy of `src/shell/shorthands.ts`'s
    body, so a change is two pull requests (this repository, then dotfiles). What it needs, from
    reading the body: before opening a session when none is open it refuses with exit 127 unless
    `tmux` is installed, which is wrong on a machine with `agent.host: rex` and no tmux (a Linux
    machine running a Rex server): the check should be on the configured host, or left to
    `ward session open --detach`. Everything else holds as is: an id goes straight to
    `ward session attach`, a floor number to its attending, and attach on Rex exits 0 whether or not
    an app showed the tab. Safe to defer because the refusal only fires when nothing is open on a
    machine without tmux, and the message names `ward session open`.
  - **Hand-off lines into a Rex run, a restart from inside it, session move** stay unreachable by
    capability, as doctor says. Not this step's.
  - **A polling observe** (`rex block stream`, or a capture loop). One reading meets the intent
    ("however coarse"), and a loop would have to decide how it ends; safe to defer because an
    observer who wants more runs it again, or joins from the app.
  - **What no private server can show**: an app's answers (below, _Not measured_). Each can only
    change a detail of which app is asked and what its refusal says, never that attach says where
    the run is.
- **Acceptance:**
  1. `env -u WARD_AGENT caffeinate -is mise run check` exits 0, with `REX_SERVER`, `REX_BLOCK` and
     `REX_SESSION` unset.
  2. `bun test test/agent/attach-rex.test.ts`: attach with no app says where and records nothing,
     with no terminal; from a Rex terminal it passes the caller's block; an app that showed it is
     recorded as `attached`; an unusable host, one that cannot answer, and a run the host no longer
     shows are refused, recording nothing; observe prints and records nothing, and refuses an ended
     run, a run with no window, an unanswering host and an unreadable screen.
  3. `bun test test/host/rex-show.test.ts`: the one app connected is asked for the session and tab;
     from a Rex terminal the one app showing it is asked however many are connected; several apps,
     none the caller's, are not chosen between; a refusal is passed on whole; the tab is made
     current before any app is asked.
  4. `bun test test/host/rex-scripted.test.ts` plays `where-and-show` back, and, where Rex is
     installed, `test/host/rex-conformance-live.test.ts` re-records it equal.
  5. Where Rex is installed, each alone with the Rex variables unset:
     `bun test --preload ./test/live-tier.ts test/cli/rex-attach-live.test.ts` (_Measured_, the live
     run), and `test/cli/rex-session-live.test.ts` and `test/cli/rex-restore-live.test.ts` as
     before.

## Design

### Decisions

- **Make the tab current, then ask one app to show it.** The alternatives were `rex focus` alone, or
  `session.select` alone. Focus alone was attractive because it is server state every app showing
  that session follows, needs no Remote Control and was measured; it lost because it does not change
  which session an app shows, and the person is usually looking at another one. `session.select`
  alone was attractive because it is the one call that moves the app; it lost because whether the
  app honours its `window_id` is not measured, and focusing first makes the right tab current either
  way. The cost: focus moves the current tab for every app showing that Rex session, so a second
  person looking at the same floor sees the tab change. tmux avoids this with a view per client
  (0031); Rex has none, and two people on one floor's Rex session is rare.
- **Ask the app showing the caller's own Rex terminal, else the one app connected, else none.** When
  the caller runs in a Rex terminal (`REX_BLOCK`), `rex client ls -s BLOCK` names the apps showing
  that terminal's session; exactly one is the app the person is in, and moving it is what "move the
  person there" means. Otherwise exactly one app connected is the one Rex itself would choose. The
  alternative for several apps was to ask them all (attractive: the person is surely at one); it
  lost because it would switch the session on every device they own. The cost: with a Mac and a
  phone connected and the caller not in a Rex terminal, nothing is brought forward, and the text
  says which apps are connected.
- **Anything that is not Rex's CLI is an app.** Rex lists its own CLI as a client (`kind: cli`,
  measured), and an app's `kind` cannot be seen on a private server. The alternative was to wait for
  a measured value. It lost because Rex's own default target is "the app client when exactly one is
  connected", which is the same rule, and a wrong guess about the string would silently never ask an
  app. The cost: an unknown non-app client (another tool connected to the server) would count as an
  app, and asking it fails as a refusal, said so.
- **Exit 0 whether or not an app showed it.** 0121's plan and IF-003's assumption said a non-zero
  exit when no client could be asked. It lost for two reasons: the attach did its work (it
  re-created or adopted the run when it had to), and under `--json` a non-zero exit means "no
  document" in Ward's contract, while the document is what says whether it was shown. The cost: a
  script tells "shown" from "located" only from `--json`'s `shown`, or the text.
- **`attached` is recorded only when an app showed the tab.** The alternative was recording it on
  every Rex attach, as tmux does before it hands the terminal over. It lost because the trail would
  then say a human joined when nobody could have (the intent's "never pretends to have joined"). The
  cost: a person who reads the printed whereabouts and joins from the app by hand leaves no
  `attached` event.
- **Observe prints the screen once, and records nothing.** The brief offered a refusal naming attach
  and how to read the pane's text. A refusal was attractive as the most honest about Rex having no
  read-only view, but it sends the person to a raw `rex capture` command with a block id they must
  look up, where Ward already reads the screen for restart (0128). A one-shot print is that same
  read, says on stderr that it is one reading, and never writes. Recording `observed` lost because a
  read never writes (0131's first decision), and a print joins nothing. The cost: `wso` on Rex
  returns at once instead of watching.
- **`--json` is refused on an attach that joins a terminal.** The alternative was emitting a
  document after the tmux client leaves. It lost because that document would describe a view that is
  gone, and an agent never attaches to a tmux view (it has no terminal to hand over). The cost: a
  script cannot ask "attach, and tell me what you did" of a tmux-hosted session;
  `session show
  --json` says where it stands.
- **A run re-created into another host is joined there.** On either path, when attach's resume
  places the run in the host this machine is configured for now and that is not the host it went
  from, attach starts over on the new record. The alternative was refusing as before ("not running
  now"). It lost because the run is standing and the person asked to reach it. The cost: one more
  read of the record per such attach.
- **One Rex bullet in the guidance, the tmux bullets untouched.** The alternative was a clause in
  each tmux bullet that is untrue on Rex. It lost because the section is tmux's throughout (views,
  the prefix, sizing), and seven clauses would make every tmux sentence longer for a host most
  workspaces do not run. The cost: a Rex reader reads the tmux bullets first, then what of them does
  not hold.

### Layout

- `src/host/host.ts`: `whereIs`, `show` on the placement seam, and their types.
- `src/host/rex.ts`: `whereIs`, `show`, the app choice, and the argv (`focusArgv`, `clientsArgv`,
  `selectArgv`, `appsOf`).
- `src/agent/attach.ts`: the app-joined path for attach and observe, chosen by capability, and
  `joinsFromApp` for `--json`.
- `src/cli/`: the text, `sessionAttachShape` and its builder; `src/agent/rex-findings.ts`,
  `src/workspace/templates.ts` with its lineage, `src/workspace/guide.ts`: the wording.

### Mechanisms

- **Whereabouts** come from three reads: `block inspect` (the Rex session and window holding the
  block the record binds), then `window ls` of that session (its label and the window's label). A
  block the record does not bind is never read.
- **Show** reads the whereabouts, focuses, lists the clients (first those showing the caller's block
  when one is given, then all), and asks the one chosen. An app's answer is passed on whole: a
  refusal's text becomes `reason`.

### Measured

On Rex 1.0.1 (API revision 31), private servers started as `test/host/private-rex.ts` starts them
(an empty configuration, a scratch home, every call naming the server with `-S` and
`--autostart=false`, with `REX_SERVER`, `REX_BLOCK` and `REX_SESSION` unset):

- **Focus is server state, and says nothing of who is looking.** `rex focus BLOCK -s SESSION` (and
  without `-s`, and `rex window focus WINDOW -s SESSION`) exits 0 with no output and makes the
  block's window the session's `active_window_id` (read back with `rex session inspect`), with no
  app connected. Neither takes `--json` (exit 2). A block not held exits 3, "not found".
- **The CLI is a client.** `rex client ls --json` with no app connected lists one client: the CLI
  making the call, `info.kind` `cli`. `rex client ls -s BLOCK --json` lists the clients attached to
  that block's session: none.
- **Asking an app tells whether one was there.** `rex do session.select session_id=S` (with or
  without `window_id=W`, with or without `--json`) exits 3 with
  `client target default not found:
  no app client is connected`; `-C NAME` with no such client
  exits 3, `client target "NAME" not
  found`. `rex client inspect` with no client named answers as
  the first.
- **A Rex terminal knows its block, not its server.** A terminal of a server started from an empty
  environment has `REX_BLOCK` and `REX_BIN_DIR` set, and no `REX_SERVER`: the server's own
  environment decides that, so a caller's `REX_BLOCK` may belong to another server than the one Ward
  talks to; then `client ls -s` exits 3 and the one-app rule decides (reasoned).
- **The live run** (`test/cli/rex-attach-live.test.ts`): two sessions on floor 0; attach of the
  second with `--json` reported `shown: false`, `notShown: no-app`, its group and tab, and made its
  tab current; the record kept only `opened`; from `REX_BLOCK` of the other block, the same; observe
  printed the stand-in's screen and recorded nothing; `--json` on a foreground session's attach was
  refused with no document; after a server restart, attach adopted the run Rex brought back (events
  `opened`, `resumed`; two starts, Rex's the second); after that run exited, attach re-created it
  (`--resume` on the third start) and closed the block Rex's shell held.

### Not measured

Each needs a Rex app connected to a server, which a private server never has. The owner's trial, on
the machine's own Rex with its app open, in a scratch workspace at format 10
(`ward workspace create
PATH`, `agent.host: rex` in that machine's configuration):

1. **An app brought forward.** `ward session open --detach --purpose one`, then `--purpose two`; in
   the Rex app, switch to any other session. `ward session attach ID-OF-ONE --json`: expect
   `shown: true` with the app's name as `client`, and the app showing the floor's session with tab
   one in front. Then `ward session show ID-OF-ONE`: its events end `attached`.
2. **Remote Control off** (its default). As 1 with it off: expect `shown: false`,
   `notShown: refused`, and the app's own words in `reason`. Record them.
3. **The tab, not just the session.** With the app already on the floor's session showing tab two,
   attach one: expect tab one in front (this is what `rex focus`, or `session.select`'s `window_id`,
   does in the app).
4. **From inside Rex, to another floor.** In a Rex tab of floor 0, `ward project open trial`, then
   `ward session open --floor 1 --detach`, then `ward session attach ID`: expect the app to move to
   floor 1's session. With a second device's app also connected, expect the same app to move, and
   the other to stay.
5. **Several apps, asked from outside Rex.** With two apps connected, attach from a plain terminal:
   expect `notShown: several-apps` naming both.
6. **What an app's `kind` reads.** `rex client ls --json` with the app connected: note `info.kind`
   and `label`. Anything but `cli` is treated as an app; if the app reads `cli`, attach never asks
   it.
7. **Observe.** `ward session observe ID` on a running Claude Code run: the screen matches the
   app's.
8. **Linux.** On a Linux machine with a Rex server and no app: attach says where the run is, exit 0,
   and the Mac app connected to that machine shows the named session and tab.
