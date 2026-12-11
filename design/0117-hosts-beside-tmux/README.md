# 0117 — Rex and herdr as session hosts beside tmux: findings

> What the host seam asks, where tmux leaks past it, and what Rex and herdr can each give it —
> measured where it could be — ending in a recommended shape and an order of work. Research only:
> nothing here is built.
>
> **Status:** proposed · **Started:** 2026-12-04 · **Partly superseded:** its findings where Rex
> 1.0.1 moved them, the binding, the exit rule, joining, the API surface, IF-002 and the order of
> work, by [0121](../0121-rex-host-replanned/README.md)

Ward hosts detached sessions in tmux alone ([0031](../0031-detached-session-hosting/README.md),
[ADR 0006](../decisions/0006-tmux-detached-host.md)). The one thing tmux cannot do for it is say
whether the program in a window is busy. `ProgramState` in `src/host/host.ts` is a reserved seam no
host implements, so `ward session restart` reads a rendered screen instead
([0091](../0091-session-restart/README.md), [0102](../0102-restart-at-real-prompts/README.md)), and
a pi run, whose screen Ward does not read, cannot be restarted at all (issues
[#208](https://github.com/crumley/ward/issues/208) and
[#209](https://github.com/crumley/ward/issues/209)). Two terminal hosts built for agents, Rex and
herdr, both claim to know a run's state. This entry measures what each would give the seam and what
each would cost.

**The recommendation.** Build Rex as a second detached host, chosen per machine by the existing
`agent.host` key, with the run's own Program Status report as the reason for it: Rex answers the
protocol's support query, Claude Code and pi both then report themselves, and Rex keeps the report
per terminal. Do not build herdr as a host now: it starts no command of its own, keeps no exit
status, loses its stamps when its server restarts, and reads busy from screen patterns much like
Ward's own. Reading busy from Rex or herdr while tmux still hosts is not possible: a run under tmux
is invisible to the terminal outside tmux. For runs that stay in tmux, the busy signal comes from
the harness reporting to Ward directly (#208, pi first) and later from a tmux release that keeps
OSC 7501. The work starts with intent and a refactor that takes the word tmux out of the places that
only need "the recorded host" (_Order of work_).

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — the seam's contract says the tool may change; this entry tests that claim against two candidate
  tools and records where the built seam still assumes tmux, and where the intent itself is silent
  ([IF-001](intent-feedback.md), [IF-002](intent-feedback.md)).
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  _Integrate behind a thin adapter_: a run's busy state is something a harness can report about
  itself, which this entry measures for Claude Code and pi under each host.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§19**:
  the busy signal already has two techniques behind one contract (0091), and this entry names which
  host makes the preferred one real; **§20**: every capability below is marked measured or read, so
  no claim rests on a guess.

## Scope

- **In:**
  - The seam as built: each method of `SessionHost`, its callers, and every place outside
    `src/host/` that names tmux, sorted into prose, behaviour, and stored values (_The seam as
    built_).
  - Rex 0.1.0-preview.21 (API revision 18) and herdr 0.9.5 (protocol 22), each against every method
    of the seam (_Rex and herdr against the seam_).
  - Busy status under each, for Claude Code 2.1.332 and pi 1.8.0 (_Busy status_).
  - The shapes Ward could take, each with its cost in code, tests and CI (_Shape options_), and the
    recommended order of work (_Order of work_).
- **How it was measured.** Every measurement ran against hosts made for it and removed after: a
  private Rex server (`rex server run --listen unix://… --state-dir … --config …`) and a named herdr
  session (`herdr --session ward-research-… server`), a stand-in program that writes OSC 7501 on
  cue, and Claude Code and pi started with scratch configuration directories, a dummy key, and a
  local stand-in model server, so that no run used real credentials. The machine's own Rex server
  was only read. Each claim below is marked **(measured)**, **(read)** — from the tool's help, its
  API schema, its bundled documentation, or Ward's source — or **(reasoned)**.
- **Deferred:**
  - **Building anything.** This entry is the finding; each step of the order of work is its own
    entry and pull request. Safe to defer because nothing here changes the record or the code.
  - **The measurements listed under _Not measured_.** Each names the step of the order of work that
    would have to measure it before relying on it. Safe to defer because none of them changes the
    recommendation: each is a detail of a step, not a reason to choose another shape.
- **Acceptance:**
  1. `env -u WARD_AGENT mise run check` is green (this entry adds Markdown only).
  2. Every measured claim can be reproduced with the commands named beside it, against a private Rex
     server or a named herdr session, without touching any other.

## Design

### Order of work

Each step is one pull request. The first two change no behaviour and serve every option.

1. **Intent.** Adjudicate [IF-001](intent-feedback.md) (a host may keep the run's own report of its
   state, read before any screen) and [IF-002](intent-feedback.md) (a host that resumes programs by
   itself must not do so for Ward's runs) in the multiplexer slice. Intent-only, merged first.
2. **Take tmux out of the places that mean "the recorded host".** No behaviour change: the
   `KIND = 'tmux'` constants in `restart.ts`, `resume-all.ts` and `host-findings.ts`, and the
   `hostOf('tmux')` calls in `floor-move.ts`, `task-move.ts` and `cli/index.ts`, become "each host
   an open record names, plus the configured one"; the `--json` shapes in `cli/schema.ts` take their
   `kind` enum from `hostedKindSchema`; `callerWindow` stops naming `TMUX` in the seam. The tmux
   suites stay as they are.
3. **pi reports its own state to Ward (#208), under any host.** A Ward extension passed with `-e`
   (as the at-start one is, [0108](../0108-pi-start-statement/README.md)) reports `agent_start`,
   `agent_settled` and blocking prompts to a per-session file in Ward's state directory, and the
   adapter gains a state reader. This makes pi restartable under tmux now, independent of every step
   after it. The operator override (#209) is a separate, smaller task, and can go in any time.
4. **An ADR for Rex as the second detached host, and the record's room for it.** `hostedKindSchema`
   and `agent.host` gain `rex`, and a launch event gains the host's own window identifier
   ([Decisions](#decisions), the binding). Both widen recorded shapes, so this is the next format
   level, add-only, refused legibly by an older Ward.
5. **The Rex host, its reads and placement.** `src/host/rex.ts` behind a `RexRunner` like 0073's
   `TmuxRunner`: `check`, `prepare`, `place`, `find`, `close`, `screen`, `programState`,
   `inventory`, `rename`, `lead`. Scripted transcripts for the fast tier; a live conformance tier
   that runs where Rex is installed and is skipped where it is not (_Shape options_, tests).
6. **Restart on Rex.** `typeLine`, `dismiss`, and `hold`/`relaunch` as Rex allows them
   ([Decisions](#decisions), the exit rule), with restart deciding on the program's report and
   keeping the screen read only for the draft check.
7. **Joining and hygiene on Rex.** `view`/`enter` through the app, the remedy commands, doctor's
   findings, and the guidance template's hosting section (a template change: lineage pin). The shell
   shorthand that checks for tmux (`wsa`) follows as a dotfiles pull request.
8. **tmux keeps the report when a release does.** Implement `programState` on the tmux host from
   `#{pane_program_state}` once a tmux release carries it (today only its development branch does,
   0091), and move the pinned tmux. Blocked on that release.

herdr gets no step: [Decisions](#decisions) says what would reopen it.

### Decisions

- **Rex, not herdr, as the second host.** The alternative is herdr, or both. herdr is attractive
  because it is made for agents: it names the agent in a pane, waits on its state
  (`herdr agent wait`), submits a prompt and its Enter as one ordered write and refuses one to a
  blocked agent (read), and runs isolated named sessions, which would make its tests cheap
  (measured). It lost on four measured gaps, each against a promise Ward already keeps. It starts no
  command: a pane always starts the user's login shell, and the run is typed into it, so a launch
  depends on the shell's startup files and on the line fitting the terminal's input limit. It closes
  a pane when its process exits, cleanly or not, and its `pane_exited` event carries no status, so a
  failed run leaves no window and no cause ([0070](../0070-clean-exit-closes-window/README.md)). Its
  pane and workspace tokens, the only place a stamp could go, are lost when its server restarts
  while the layout comes back. And it ignores OSC 7501: its busy state for Claude Code is a
  regular-expression manifest over the rendered screen, fetched from upstream, the same class of
  technique as Ward's own reader. The cost: Ward does not gain herdr's agent conveniences, and a
  workspace whose human lives in herdr keeps tmux for Ward's runs. What would reopen it: a command
  at pane creation, an exit status, durable tokens, and OSC 7501 support.
- **One placement host per machine, every recorded host read.** The alternative is choosing a host
  per floor or per session. It is attractive because a human could keep the coordinator in tmux and
  move one floor to Rex. It lost because the record already makes the cheaper shape enough: a launch
  event records the host it used, and the registry already looks a run up where it was put (0031).
  So changing `agent.host` on a machine leaves open sessions in tmux until each is resumed into Rex,
  which is the mixed state a per-floor choice would create on purpose, reached without a new
  setting. The cost: no way to hold one floor in tmux while the rest move.
- **Bind a Rex window by Rex's own identifier, recorded on the launch event.** Rex has no
  user-settable tags (read: no metadata field in its API; labels are presentation and anyone can
  change them). Its identifiers are UUIDv7 values that survive a server restart (measured) and are
  not reissued (reasoned from their form), which is what the multiplexer intent accepts in place of
  evidence the launch placed ("an identifier structured so that nothing else comes to wear it"). The
  alternatives: a machine-local map in Ward's state directory, attractive because the record then
  carries nothing machine-local, which lost because a cleared state directory turns every live run
  into a stray; or the tags written into the block's label, which lost because a label is a name,
  and the intent forbids binding by name. The cost: a new optional field on the launch event, so a
  format level; a relaunch, which changes the block, is already a new `resumed` event and carries
  the new identifier.
- **Keep every Rex window open at its exit, and close a clean one on the next read.** Rex fixes a
  terminal's exit rule when it is created and offers no way to change it after (read): by default it
  closes after any exit except a failure within 250 ms, so a failed long run leaves nothing
  (measured: a run that exited 3 after a second closed its window); with `--keep-open` it keeps both
  (measured, with `last_exit.exit_code` 0 and 3). The alternatives: Rex's default, which loses
  0070's evidence of failure; or a wrapper that closes its own block after a clean exit, attractive
  because it matches tmux exactly, which lost because it adds a program between Ward and the run.
  Keeping every window open and closing the one whose run exited 0 when Ward next reads it ends no
  process, so it is not the hygiene the intent forbids. The cost: an exited clean window stands
  until the next `ward` read. This is the decision that needs the human most, because the intent's
  teardown rule is involved.

### The seam as built

`SessionHost` has 27 methods and a `kind` (read: `src/host/host.ts`). `src/host/index.ts` maps a
kind to its implementation, and `src/host/tmux.ts` is the only file that speaks tmux. Callers, by
method (read):

| Method                                                                                            | Called from (`src/…`)                                                                                                                                         |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check`                                                                                           | `agent/host.ts`, `attach.ts`, `nudge.ts`, `restart.ts`, `resume-all.ts`, `naming.ts`, `host-findings.ts`, `workspace/floor-move.ts`, `workspace/task-move.ts` |
| `prepare`, `place`, `joinCommand`                                                                 | `agent/host.ts` (launch and resume)                                                                                                                           |
| `find`                                                                                            | `agent/host.ts`, `attach.ts`, `nudge.ts`, `restart.ts`, `resume-all.ts`                                                                                       |
| `close`                                                                                           | `agent/host.ts` (session close), `restart.ts`                                                                                                                 |
| `typeLine`                                                                                        | `nudge.ts` (hand-off line), `restart.ts` (exit line)                                                                                                          |
| `dismiss`, `screen`, `programState`, `hold`, `release`, `relaunch`, `runDetached`, `callerWindow` | `restart.ts` only                                                                                                                                             |
| `rename`, `restamp`, `lead`                                                                       | `naming.ts` (refresh after rename, renumber, attending order)                                                                                                 |
| `inventory`                                                                                       | `host-findings.ts`, `naming.ts`                                                                                                                               |
| `view`, `enter`                                                                                   | `attach.ts`                                                                                                                                                   |
| `inheritedEnv`, `endGroupCommand`, `unlinkCommand`, `moveCommand`, `forgetEnvCommand`             | `host-findings.ts` (doctor)                                                                                                                                   |
| `closeCommand`                                                                                    | `attach.ts`, `host-findings.ts`                                                                                                                               |

Restart is the heaviest client: nine methods are its alone. `programState` is called, optionally, in
one place, `restart.ts` `assess`, after the adapter gate that refuses any harness without
`inputLine` and `busy` readers, so even a host that answered it would not make pi restartable (read;
#208 names the same gate).

**Where tmux leaks past the seam** (read). Twenty files outside `src/host/` name tmux:

- **Behaviour that assumes tmux.** `KIND = 'tmux'` in `restart.ts` and `resume-all.ts`, and
  `kind = 'tmux'` in `host-findings.ts`: restart, the bulk resume and doctor only ever look in tmux,
  and skip a record hosted anywhere else. `hostOf('tmux')` in `workspace/floor-move.ts`,
  `workspace/task-move.ts`, and two places in `cli/index.ts` (dressing and refreshing hosts after a
  rename or renumber). `chooseHost` in `agent/host.ts` makes tmux what `--detach` asks for when no
  host is configured, which is a default rather than a leak. `restart.ts` strips `TMUX` and
  `TMUX_PANE` from a helper's environment, and the seam's own `callerWindow` documents reading them.
  The fish `wsa` shorthand (`shell/shorthands.ts`) refuses when `tmux` is not installed.
- **Stored or published values.** `hostedKindSchema` (`store/types.ts`) is `z.enum(['tmux'])` and is
  written on `opened` and `resumed` events; `agentHostSchema` (`agent/settings.ts`) is
  `['foreground', 'tmux']`, read from global configuration and from `workspace.md`; five `--json`
  shapes in `cli/schema.ts` spell `kind: z.enum(['tmux'])` (and the event's `host`) literally rather
  than from `hostedKindSchema`. The workspace id's alphabet (`store/types.ts`,
  `workspace/identity.ts`) and the one-code-point emoji rule (`theme/palette.ts`) were chosen for
  what tmux accepts and measures; both are stricter than Rex or herdr needs, so they stay.
- **Prose a human reads.** The guidance template's hosting section (`workspace/templates.ts`:
  `tmux ls`, the tmux prefix, `display-message -p '#{@ward_session}'`), the attach message "leave
  with the tmux prefix, then d" (`cli/index.ts`), the `--detach` help text, doctor's finding texts
  ("install tmux 3.2 or later", "the tmux server's global environment"), and comments in
  `labels.ts`, `run.ts`, `attach.ts`, `harness/adapter.ts`, `harness/claude.ts`.

The intent already promises the swap: its contract is start, keep-alive, re-attach, observe, and map
a record to a live session, and it names no tool. What it does not say is anything about a run's own
state ([IF-001](intent-feedback.md)), or what to do with a host that brings programs back by itself
([IF-002](intent-feedback.md)).

### Rex and herdr against the seam

Rex is a server with sessions, windows and blocks (terminals), driven by the `rex` CLI or a JSON API
over its socket; herdr is a server with workspaces, tabs and panes, driven by the `herdr` CLI or its
socket API (read). A Rex CLI call took 50–80 ms against the machine's server, against 5–10 ms for a
tmux call (measured, five and three calls); a host that reads several times per decision would want
the socket API rather than the CLI (reasoned).

| Seam method                        | Rex 0.1.0-preview.21                                                                                                                                                                                                                                                                                    | herdr 0.9.5                                                                                                                                                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check`                            | `rex whoami --json` gives `rex_version` and `api_revision` (measured). The binary lives inside the app bundle and is on `PATH` inside Rex's own terminals (read: `REX_BIN_DIR`).                                                                                                                        | `herdr status --json` gives client and server version, protocol, and whether a server runs (measured).                                                                                                                                                          |
| `prepare`                          | Any CLI call starts a missing server unless given `--autostart=false` (read), and a started server's environment reaches every terminal (below), so Ward must never let a call start it.                                                                                                                | A server must already run; nothing to prepare (measured: `not_running` is reported).                                                                                                                                                                            |
| `place`                            | `rex new LABEL --window L --shell none -- CMD…` or `rex window new -s S L --focus=false --shell none -- CMD…`, returning session, window and block ids (measured). No per-terminal environment field (read: the terminal's options schema); `env K=V CMD…` serves (measured). Exit rule: see Decisions. | `workspace create` / `tab create` take `--cwd`, `--label`, `--env` (measured), but no command: the pane starts the login shell and the run is typed with `pane run` (measured), which refuses a line past the terminal's canonical input limit on macOS (read). |
| `find`                             | No tags; walk `rex ls`, `window ls`, `block ls` and match the recorded block id (reasoned). Ids are UUIDv7 and survive a server restart (measured).                                                                                                                                                     | Pane tokens (up to 32, `[A-Za-z0-9_-]` names) are set by `pane report-metadata` and read back by `pane get` (measured), but are gone after a server restart (measured). Pane ids survive a restart and are not reused (measured, read).                         |
| `close`                            | `rex block close`, `rex window close`, `rex kill` (read; `kill` measured).                                                                                                                                                                                                                              | `pane close`, `tab close`, `workspace close` (read; `workspace close` measured).                                                                                                                                                                                |
| `typeLine`                         | `rex send TEXT`, then `rex send-key enter`, as two calls (measured). Nothing checks the screen and sends Enter in one command, as 0076 made tmux do (read).                                                                                                                                             | `pane send-text`, `pane send-keys` (measured); `agent prompt` writes text and Enter as one ordered submission and refuses a blocked agent (read).                                                                                                               |
| `dismiss`                          | `rex send-key escape` (measured).                                                                                                                                                                                                                                                                       | `pane send-keys esc` (measured).                                                                                                                                                                                                                                |
| `rename`, `restamp`                | Session, window and block labels, up to 128 characters, no control characters (read; set at creation, measured). No stamp to change on renumber: the floor is Ward's (reasoned).                                                                                                                        | `workspace rename`, `tab rename`, `pane rename` (pane measured); workspace tokens for the floor stamp (measured), lost at restart.                                                                                                                              |
| `view`, `enter`                    | No terminal client in the CLI: a human joins in the Rex app; `session.select` is a client action, which needs the app's Remote Control setting, off by default (read). No read-only view (read).                                                                                                        | `herdr --session NAME` attaches the whole session's interface; `herdr agent attach TARGET [--takeover]` attaches one agent's terminal (read). No read-only view found (read).                                                                                   |
| `lead`                             | `rex window move W --index 1` (measured).                                                                                                                                                                                                                                                               | `tab.move` in the API (read).                                                                                                                                                                                                                                   |
| `screen`                           | `rex capture -b BLOCK --trim` (measured).                                                                                                                                                                                                                                                               | `pane read PANE --source visible` (measured).                                                                                                                                                                                                                   |
| `programState`                     | `block call … program_status`: each record has `state`, `kind`, `msg`, the owning pid and name, and `updated_at`; `program_status_changed` is pushed as an event (measured). See _Busy status_.                                                                                                         | None: OSC 7501 is neither answered nor kept (measured). Its own `agent_status` is described under _Busy status_.                                                                                                                                                |
| `hold`, `release`, `relaunch`      | The exit rule cannot be changed after creation, and there is no respawn (read). A relaunch would be a new block beside the held one, then the held one closed, keeping the window and changing the block id (reasoned, not measured).                                                                   | A pane outlives its run only when the run was not `exec`ed, and then a relaunch is typing it again into the same pane (reasoned).                                                                                                                               |
| `runDetached`                      | `session.new_block` makes a terminal in no window (read); a plain detached process would also serve (reasoned).                                                                                                                                                                                         | A hidden tab, or a plain detached process (reasoned).                                                                                                                                                                                                           |
| `callerWindow`                     | Every terminal gets `REX_SESSION` and `REX_BLOCK` (measured).                                                                                                                                                                                                                                           | `HERDR_ENV`, `HERDR_PANE_ID`, `HERDR_SOCKET_PATH` (read).                                                                                                                                                                                                       |
| `inventory`                        | `rex ls`, `window ls`, `block ls`, `session inspect`, `client ls -s` (measured, except clients).                                                                                                                                                                                                        | `workspace list`, `tab list`, `pane list`, `api snapshot` (lists measured).                                                                                                                                                                                     |
| `inheritedEnv`, `forgetEnvCommand` | The server's own environment reaches every terminal, including `--shell none` ones; the calling CLI's does not (measured: a server started from inside an agent run passed that run's `CLAUDE_CODE_SESSION_ID` and the rest to every terminal). The API has no way to read or change it (read).         | Not measured.                                                                                                                                                                                                                                                   |
| `closeCommand`, `endGroupCommand`  | `rex block close -s S BLOCK`, `rex kill S` (read).                                                                                                                                                                                                                                                      | `herdr pane close PANE`, `herdr workspace close W` (read).                                                                                                                                                                                                      |
| `unlinkCommand`, `moveCommand`     | No linked windows, so nothing to unlink; `rex move` moves a block between windows of one session only (read), so moving a run between floor sessions means a new block (reasoned).                                                                                                                      | No linked panes; `pane move PANE --new-workspace` / `--tab` (read).                                                                                                                                                                                             |
| `joinCommand`                      | None a human types in a terminal; the app (read).                                                                                                                                                                                                                                                       | `herdr --session NAME` (read).                                                                                                                                                                                                                                  |

**After a restart of the server** (measured on each, as the nearest thing to a reboot that could be
measured safely). Rex brought back every session, window and block with the same ids and labels, and
started a fresh login shell in each terminal in place of the program that had run there. So after a
reboot Ward would find its windows standing, holding shells, and must read the terminal's process to
tell a run from a shell (`process` names the foreground program, measured). herdr brought back the
layout and pane labels with new terminal ids and fresh shells, and dropped every token.

**Both resume programs on their own.** pi reports a resume command to the terminal with OSC 7577,
which Rex runs after a restart when an `init.lua` rule trusts it (read: pi's bundled documentation);
herdr's `pane.report_agent` takes a `resume_argv` "after a Herdr restart" (read: its schema). Either
would start a Ward session's run outside Ward, without a `resumed` event and without the record's
environment ([IF-002](intent-feedback.md)).

### Busy status

| Run                 | Under Rex                                                                                                                                                                                                                                                                                                                                                                                                                                            | Under herdr                                                                                                                                                                                                                                                                                                 | Under tmux 3.8                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Claude Code 2.1.332 | Rex answers the support query (`ESC]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth`) and Claude reports itself (measured): `blocked`/`permission` with "trust this folder" at the trust question; `idle` at the prompt; `working` within a second of a submitted turn; `done` when it ends; `blocked`/`permission` with "approve Bash: …" at a permission question; `idle` after Esc, both at a question and mid-turn. | Screen patterns from herdr's manifest for Claude (version 2026.10.11.1), with no integration loaded (measured): `idle` at the prompt, `working` mid-turn, `idle` when it ends, `blocked` at a permission question, `idle` after Esc. herdr's own Claude hook reports only the session id, not state (read). | Nothing: tmux 3.8 does not answer the query, so Claude reports nothing (0091). The screen reader is the only technique. |
| pi 1.8.0            | Reports without `PI_PROGRAM_STATUS`, because Rex answers the query (measured): `idle` at start, `working` through a turn, `done` after it. Its documentation adds `blocked` for an extension dialog or login and `error` for an unretried failure (read).                                                                                                                                                                                            | Screen patterns ("Working…") with no integration (measured: `idle`, `working`, `done`). herdr's pi extension, installed into pi's user configuration by `herdr integration install`, reports from `agent_start`, `agent_settled` and blocking dialogs (read).                                               | Nothing; Ward's adapter has no screen reader for pi, so restart refuses it as `unsupported` (read).                     |

**How trustworthy each is, for a restart to act on.**

- **Rex's report is the run's own word, sent at the moment its state changes** (measured within a
  second each time). It is the technique 0091 named as the destination. Three things keep it from
  being the whole answer. First, a record outlives its program: after a run exited, its last record
  (`idle`, owner pid of the dead process) was still returned (measured), so a host must accept a
  record only while its owner pid is the terminal's live foreground process. Second, it says nothing
  about the input line: a typed draft left the state `idle` (measured), so restart still needs the
  typed-and-read-back exit line that finds a draft (0102), and pi still needs an input-line reader
  for that read-back (the gap #208 names). Third, whether Claude reports background work (0102's
  `background` refusal) as anything other than `idle` was not measured.
- **herdr's state for Claude is a heuristic over the screen**, maintained upstream and fetched by
  herdr, so its freshness against Claude's renderer is herdr's, not Ward's. It answered correctly in
  every case measured, Esc included, and it sees only what is drawn, exactly as Ward's reader does.
  Its pi integration is hook-based and follows `agent_settled` as #208 recommends, but it is
  installed into the user's pi configuration, not passed at launch, so Ward could not rely on it
  being there.
- **Reading Rex or herdr while tmux hosts the run gives nothing.** The machine's Rex terminals that
  show Ward's sessions run `ward session attach`, a tmux client, and Rex holds no status record for
  any of them (measured, read-only); tmux does not forward OSC 7501 (0091), and herdr's screen
  patterns would read tmux's drawing of whichever window the client shows.

### Shape options

| Option                                                                                                              | Code                                                                                                                                                                                                                                                                                                                       | Tests                                                                                                                                                                                                                                                                                                        | CI                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. One placement host per machine (`agent.host: rex`), every recorded host read** — recommended                   | Step 2's refactor; a `rex` value in two schemas and an identifier on the launch event (a format level); `src/host/rex.ts` about the size of the tmux host's reads and placement first, restart second; the attach path through the app.                                                                                    | A `RexRunner` with recorded transcripts, played back in the fast tier as 0073 does for tmux; a live Rex conformance tier run where Rex is installed and skipped where it is not, as `pi-real` and `qmd-real` are. The live tmux tier and its pinned 3.8 (0071) stay unchanged, since tmux stays the default. | The fast tier runs the transcripts everywhere. No CI runner has Rex (it is a preview macOS app), so its live tier is local, like `pi-real`. |
| **B. Mixed hosts by choice**: a host per floor or session                                                           | A, plus a per-floor setting (a recorded shape), placement that reads it, and attach, restart and doctor across hosts in one call.                                                                                                                                                                                          | A's, plus cases for two hosts in one workspace at once.                                                                                                                                                                                                                                                      | As A.                                                                                                                                       |
| **C. Busy status from Rex or herdr while tmux hosts**                                                               | Not possible as stated (_Busy status_).                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                            | —                                                                                                                                           |
| **C′. Busy status from the harness to Ward, under any host** (#208; a Claude equivalent through `--settings` hooks) | An extension for pi; a state file per session; an adapter reader. For Claude, hooks fire on prompt, tool, permission and stop but on nothing for Esc (0091, _The busy signal_, measured on 2.1.332), so a hook-fed state goes stale at `working` after an interrupt: safe, but it refuses an idle run until the next turn. | The real-pi tier (local) and fast cases over the state file.                                                                                                                                                                                                                                                 | pi is not installed on CI; fast cases only, as today.                                                                                       |
| **D. tmux keeps the report**                                                                                        | `programState` on the tmux host from `#{pane_program_state}`; the version check.                                                                                                                                                                                                                                           | Re-record the tmux transcripts on the new pin.                                                                                                                                                                                                                                                               | Move the pinned tmux; blocked until a release carries it.                                                                                   |

A, C′ for pi, and D together are the recommendation: A makes Rex a host with the preferred busy
technique; C′ makes pi restartable wherever it runs; D brings tmux to the same footing when it can.

### Not measured

- **A real reboot.** Only a server restart was measured, with each server's state directory kept.
  Step 5 measures a Rex server installed to start at login.
- **Joining through the Rex app** (`session.select` with Remote Control on), and herdr's attach
  views. Step 7 measures them; neither tool showed a read-only observe.
- **Relaunch on Rex** (a new block beside the held one, the old one closed, the window kept).
  Step 6.
- **Claude Code's report while background work runs**, and in the main-screen renderer (the probe
  ran the fullscreen one, which a fresh configuration selects). Step 6.
- **Rex's exit rule for a run killed by a signal**, and for a failure inside 250 ms. Step 5.
- **herdr's server environment, and herdr with its own integrations loaded**: these live in the
  user's harness configuration, which this research did not change.
- **Where Rex and herdr can be installed**: whether either runs on a Linux CI runner, and under what
  licence Rex is distributed.
- **The length of Ward's launch line** against herdr's typed-command limit; moot while herdr is not
  built.
