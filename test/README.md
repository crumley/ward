# Ward Tests

The **tests** leg. Holds the code in [`../src/`](../src/) to both the realization in
[`../design/`](../design/) and the constraints in [`../intent/`](../intent/).

> **Status:** design tests for the CLI foundation ([`cli/version.test.ts`](cli/version.test.ts) →
> [`design/0001-dev-foundation/`](../design/0001-dev-foundation/README.md)) and the store +
> workspace entry ([`store/`](store/), [`workspace/`](workspace/), and
> [`cli/workspace.test.ts`](cli/workspace.test.ts) →
> [`design/0002-store-and-workspace/`](../design/0002-store-and-workspace/README.md)). Among them
> are the first intent-shaped guarantees: creation converges idempotently
> ([principles §6](../intent/00-foundation/01-principles.md)) and a customized installed artifact is
> never clobbered ([workspace lifecycle](../intent/01-concepts/06-workspace-lifecycle.md)).

Two kinds of test are expected, and the distinction matters because of the four-leg model:

- **Design / implementation tests** — that the code does what _this_ design says. They move and
  change with `design` + `src`. _E.g._ "the store writes the task-record front-matter schema this
  design defines"; "the multiplexer groups panes by scope."
- **Intent tests** — that the **durable constraints** hold regardless of how it is built (the
  invariants in [`../intent/`](../intent/)). These should survive a design swap. _E.g._ a containing
  scope's status is **derived**, never a stored field
  ([domain model](../intent/01-concepts/00-domain-model.md), §17); **resume is idempotent and closed
  stays closed** ([sessions](../intent/01-concepts/02-sessions-and-lifecycle.md)); **no
  local/personal/persona content crosses to a remote artifact**
  ([principles §4](../intent/00-foundation/01-principles.md),
  [remote provider](../intent/02-subsystems/06-remote-provider.md)). If a test must change because a
  _tool_ changed, it was really a design test.

`test` moves with `design` and `src`; all three reconcile back to `intent` when they diverge.

## Three kinds, three tiers

Cutting across those two, every test is one of three kinds by **mechanism** — a unit test (Ward's
code in-process, its collaborators faked), a CLI test (`ward` as a caller runs it), or a live test
(a real tmux on a private server, usually through a real pseudo-terminal) — and runs in one of three
**tiers**. What each kind is for, the default (no real tmux, no spawned process, no fresh workspace
unless that is what is under test), and when a test earns the live tier are in
[`../CONTRIBUTING.md`](../CONTRIBUTING.md#tests-three-kinds-three-tiers); that text governs. Here is
where they are:

- **The tier is the file name.** A file ending in `-live.test.ts` is the live tier; every other
  `*.test.ts` is the fast tier. Both mise tasks read that one rule, so a file cannot fall between
  them. Today the live tier is [`host/tmux-live.test.ts`](host/tmux-live.test.ts) (detached hosting,
  attach, observe, titles) and [`host/tmux-nudge-live.test.ts`](host/tmux-nudge-live.test.ts)
  (typing a hand-off into a stand-in harness).
- **The fast tier** (`mise run test:fast`) runs in parallel, isolated workers, so a file cannot see
  another's leftovers and must not depend on running alone. It must pass with no tmux installed. Its
  fakes are here to reuse: [`agent/fake-host.ts`](agent/fake-host.ts) stands in for a session host,
  and [`helpers.ts`](helpers.ts) has the workspace, CLI, fake-`claude` and fake-`gh` helpers.
- **The live tier** (`mise run test:live`) runs its files one after another, each in a fresh global,
  after a preload, [`live-tier.ts`](live-tier.ts), that checks the tmux on PATH is the pinned one
  (failing in CI, warning locally; `WARD_TMUX_PIN=native` skips the check) and, with
  `WARD_LIVE_EVIDENCE=DIR`, keeps every pseudo-terminal client's output there. A live file starts
  its own server (`tmux -L <unique>`, through `WARD_TMUX_SOCKET`, with no configuration file), kills
  it when it is done, closes every pseudo-terminal it opened, and skips itself, saying so, when no
  tmux is installed. A plain `bun test` with no arguments runs both tiers in one process, live files
  among the rest: use the mise tasks, or name a file.
- **Two files need a real harness or tool that CI does not install**:
  [`agent/pi-real.test.ts`](agent/pi-real.test.ts) (pi) and
  [`search/qmd-real.test.ts`](search/qmd-real.test.ts) (qmd). Each skips itself where its program is
  missing, CI included, so a green CI says nothing about them: run them locally when you touch the
  pi adapter or its extension, or `ward search`. qmd-real aims every call at a scratch index and
  never at qmd's default one, and its cases carry a long timeout, because real qmd under a loaded
  machine outruns Bun's default 5 s.
- **Four live files need a real Rex**, and skip themselves where `rex` is not installed (CI):
  [`host/rex-conformance-live.test.ts`](host/rex-conformance-live.test.ts), which proves the
  committed Rex transcripts that [`host/rex-scripted.test.ts`](host/rex-scripted.test.ts) plays back
  in the fast tier; [`cli/rex-session-live.test.ts`](cli/rex-session-live.test.ts), the hosted
  session through the CLI (design [0118](../design/0118-rex-host-first-slice/README.md); doctor and
  a # Ward Tests

The **tests** leg. Holds the code in [`../src/`](../src/) to both the realization in
[`../design/`](../design/) and the constraints in [`../intent/`](../intent/).

> **Status:** design tests for the CLI foundation ([`cli/version.test.ts`](cli/version.test.ts) →
> [`design/0001-dev-foundation/`](../design/0001-dev-foundation/README.md)) and the store +
> workspace entry ([`store/`](store/), [`workspace/`](workspace/), and
> [`cli/workspace.test.ts`](cli/workspace.test.ts) →
> [`design/0002-store-and-workspace/`](../design/0002-store-and-workspace/README.md)). Among them
> are the first intent-shaped guarantees: creation converges idempotently
> ([principles §6](../intent/00-foundation/01-principles.md)) and a customized installed artifact is
> never clobbered ([workspace lifecycle](../intent/01-concepts/06-workspace-lifecycle.md)).

Two kinds of test are expected, and the distinction matters because of the four-leg model:

- **Design / implementation tests** — that the code does what _this_ design says. They move and
  change with `design` + `src`. _E.g._ "the store writes the task-record front-matter schema this
  design defines"; "the multiplexer groups panes by scope."
- **Intent tests** — that the **durable constraints** hold regardless of how it is built (the
  invariants in [`../intent/`](../intent/)). These should survive a design swap. _E.g._ a containing
  scope's status is **derived**, never a stored field
  ([domain model](../intent/01-concepts/00-domain-model.md), §17); **resume is idempotent and closed
  stays closed** ([sessions](../intent/01-concepts/02-sessions-and-lifecycle.md)); **no
  local/personal/persona content crosses to a remote artifact**
  ([principles §4](../intent/00-foundation/01-principles.md),
  [remote provider](../intent/02-subsystems/06-remote-provider.md)). If a test must change because a
  _tool_ changed, it was really a design test.

`test` moves with `design` and `src`; all three reconcile back to `intent` when they diverge.

## Three kinds, three tiers

Cutting across those two, every test is one of three kinds by **mechanism** — a unit test (Ward's
code in-process, its collaborators faked), a CLI test (`ward` as a caller runs it), or a live test
(a real tmux on a private server, usually through a real pseudo-terminal) — and runs in one of three
**tiers**. What each kind is for, the default (no real tmux, no spawned process, no fresh workspace
unless that is what is under test), and when a test earns the live tier are in
[`../CONTRIBUTING.md`](../CONTRIBUTING.md#tests-three-kinds-three-tiers); that text governs. Here is
where they are:

- **The tier is the file name.** A file ending in `-live.test.ts` is the live tier; every other
  `*.test.ts` is the fast tier. Both mise tasks read that one rule, so a file cannot fall between
  them. Today the live tier is [`host/tmux-live.test.ts`](host/tmux-live.test.ts) (detached hosting,
  attach, observe, titles) and [`host/tmux-nudge-live.test.ts`](host/tmux-nudge-live.test.ts)
  (typing a hand-off into a stand-in harness).
- **The fast tier** (`mise run test:fast`) runs in parallel, isolated workers, so a file cannot see
  another's leftovers and must not depend on running alone. It must pass with no tmux installed. Its
  fakes are here to reuse: [`agent/fake-host.ts`](agent/fake-host.ts) stands in for a session host,
  and [`helpers.ts`](helpers.ts) has the workspace, CLI, fake-`claude` and fake-`gh` helpers.
- **The live tier** (`mise run test:live`) runs its files one after another, each in a fresh global,
  after a preload, [`live-tier.ts`](live-tier.ts), that checks the tmux on PATH is the pinned one
  (failing in CI, warning locally; `WARD_TMUX_PIN=native` skips the check) and, with
  `WARD_LIVE_EVIDENCE=DIR`, keeps every pseudo-terminal client's output there. A live file starts
  its own server (`tmux -L <unique>`, through `WARD_TMUX_SOCKET`, with no configuration file), kills
  it when it is done, closes every pseudo-terminal it opened, and skips itself, saying so, when no
  tmux is installed. A plain `bun test` with no arguments runs both tiers in one process, live files
  among the rest: use the mise tasks, or name a file.
- **Two files need a real harness or tool that CI does not install**:
  [`agent/pi-real.test.ts`](agent/pi-real.test.ts) (pi) and
  [`search/qmd-real.test.ts`](search/qmd-real.test.ts) (qmd). Each skips itself where its program is
  missing, CI included, so a green CI says nothing about them: run them locally when you touch the
  pi adapter or its extension, or `ward search`. qmd-real aims every call at a scratch index and
  never at qmd's default one, and its cases carry a long timeout, because real qmd under a loaded
  machine outruns Bun's default 5 s.
- **Four live files need a real Rex**, and skip themselves where `rex` is not installed (CI):
  [`host/rex-conformance-live.test.ts`](host/rex-conformance-live.test.ts), which proves the
  committed Rex transcripts that [`host/rex-scripted.test.ts`](host/rex-scripted.test.ts) plays back
  in the fast tier; [`cli/rex-session-live.test.ts`](cli/rex-session-live.test.ts), the hosted
  session through the CLI (design [0118](../design/0118-rex-host-first-slice/README.md); doctor and
  a server restart since [0125](../design/0125-rex-host-real-workspace/README.md));
  [`cli/rex-restart-live.test.ts`](cli/rex-restart-live.test.ts), `ward session restart` on a
  Rex-hosted run (design [0128](../design/0128-rex-host-restart/README.md)), and a task's close of a
  floor session hosted there (0129); and
  [`cli/rex-restore-live.test.ts`](cli/rex-restore-live.test.ts), what a server restart leaves and
  what Ward adopts, clears and reports (design
  [0131](../design/0131-rex-host-restore-and-reboot/README.md)). Each starts a private server of its
  own ([`host/private-rex.ts`](host/private-rex.ts)) and never talks to the machine's: run them when
  you touch `src/host/rex.ts`, and re-record with `WARD_RECORD_REX=1` when the conversation changes
  on purpose. The restore file compiles [`host/resuming-stand-in.ts`](host/resuming-stand-in.ts)
  into a binary named `claude` (`bun build --compile`) and puts it on the private server's PATH: Rex
  resumes only a process that is the program its rule names, so a shell-script stand-in is never
  brought back, and it starts a resumed program by its bare name through the login shell.

## Probing a real harness

Some fixtures and design measurements come from the real Claude Code or pi run by hand on a private
tmux server (design entries [0091](../design/0091-session-restart/README.md) and
[0102](../design/0102-restart-at-real-prompts/README.md) give the method).

- **A fresh `CLAUDE_CONFIG_DIR` is not what a human's runs look like.** Claude Code under a fresh
  configuration draws its fullscreen renderer, while a human's real runs may draw on the main
  screen, and may be on an older build than `claude --version` names. A probe that stands for real
  runs sets `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1` and runs the build those runs are on. Proving a
  reader only on a new build's fullscreen renderer is the gap that let design 0091 pass and the real
  restart sweep fail (design 0102).
- **Capture fixture screens from a neutral directory** (such as `/tmp/probe/work`), and search them
  for your user name before committing. The banner prints the working directory, and this repository
  is public.
- **A trial workspace run by hand** redirects every global Ward reads: `WARD_CONFIG_DIR` and
  `WARD_STATE_DIR`, `WARD_TMUX_SOCKET` (and `WARD_REX_SERVER` on a machine with Rex), and the
  `CLAUDE_CONFIG_DIR` its harness is given, or status reads that history as gone. Leave one out and
  the trial reads the real registry, or places windows on the real tmux or Rex server.
- **A private Rex server by hand** follows [`host/private-rex.ts`](host/private-rex.ts): start it
  under `env -i` with a short `HOME`, socket and state directory in one `mktemp -d` under `/tmp`
  (the server's environment reaches every terminal, and a long socket path fails), quote the
  binary's path (it sits in an app bundle whose path has spaces), make every call with
  `-S unix://…/rex.sock --autostart=false`, and stop it by SIGTERM to its pid, waiting for the pid
  to go: `rex server stop -S` looks for the default server's runtime file.

## Writing a case that stays isolated

- **Get a workspace from [`prepared.ts`](prepared.ts)** — `preparedWorkspace(path)`, and a seeded
  bare remote from `preparedRemote(path, {branch, files})`. Keep `createWorkspace` for cases where
  creation is the subject. A test workspace's main line is `master`: ask `workspaceMainLine(ws)`. It
  has floor 0 only; a case that needs another floor opens it.
- **In a CLI test, assert `stderr` is empty before the exit code**, so a failing case prints the
  reason it failed rather than only a number.
- **Wait on a run's state, not its wording.** `ward session show` prints "not running" for a run
  whose state is `gone`, never "gone": poll `live.state` under `--json`, as `goneSoon` and
  `exitedSoon` in [`host/tmux-live.test.ts`](host/tmux-live.test.ts) do.
- **Isolate global state per case.** A case that configures repository commands, or blanks
  `WARD_MACHINE`, points `WARD_CONFIG_DIR` and `WARD_STATE_DIR` at its own directories in
  `beforeEach`; otherwise the first verb pins a machine name into the shared state. Call
  `applyGitTestEnv()` in `afterAll`. Two simulated machines need two `WARD_MACHINE` values.
- **Give every workspace or floor session its own `--handle`**: one conversation is one open
  workspace or floor session. A floor's attending is refused a task, so a case that needs a floor
  session working a task opens a second general one first.
- **A history "found"** is a file at `transcriptPath(nativeId, ws, env)` under a scratch
  `CLAUDE_CONFIG_DIR`.
- **When the suite misbehaves under load** — the every-verb case in
  [`cli/schema.test.ts`](cli/schema.test.ts) timing out, or a live case failing with
  `fork failed: Device not configured` (pty exhaustion) — it is contention, not a regression: rerun
  that tier alone. A worker hung at full CPU beside a zombie `git` is an old Bun missing a child's
  exit; check `bun --version` against the pin first. Reproduce a CI-only failure with `CI=true`,
  which changes colour output and makes the tmux pin check fatal.

**How we write tests** — high assertion density, cases first and setup at the bottom, table-driven
where it fits, and a fast write→fail→fix loop — is in [`../CONTRIBUTING.md`](../CONTRIBUTING.md).
(cli/rex-restart-live.test.ts), `ward session restart` on a
  Rex-hosted run (design [0128](../design/0128-rex-host-restart/README.md)), and a task's close of a
  floor session hosted there (0129); and
  [`cli/rex-restore-live.test.ts`](cli/rex-restore-live.test.ts), what a server restart leaves and
  what Ward adopts, clears and reports (design
  [0131](../design/0131-rex-host-restore-and-reboot/README.md)). Each starts a private server of its
  own ([`host/private-rex.ts`](host/private-rex.ts)) and never talks to the machine's: run them when
  you touch `src/host/rex.ts`, and re-record with `WARD_RECORD_REX=1` when the conversation changes
  on purpose. The restore file compiles [`host/resuming-stand-in.ts`](host/resuming-stand-in.ts)
  into a binary named `claude` (`bun build --compile`) and puts it on the private server's PATH: Rex
  resumes only a process that is the program its rule names, so a shell-script stand-in is never
  brought back, and it starts a resumed program by its bare name through the login shell.

## Probing a real harness

Some fixtures and design measurements come from the real Claude Code or pi run by hand on a private
tmux server (design entries [0091](../design/0091-session-restart/README.md) and
[0102](../design/0102-restart-at-real-prompts/README.md) give the method).

- **A fresh `CLAUDE_CONFIG_DIR` is not what a human's runs look like.** Claude Code under a fresh
  configuration draws its fullscreen renderer, while a human's real runs may draw on the main
  screen, and may be on an older build than `claude --version` names. A probe that stands for real
  runs sets `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1` and runs the build those runs are on. Proving a
  reader only on a new build's fullscreen renderer is the gap that let design 0091 pass and the real
  restart sweep fail (design 0102).
- **Capture fixture screens from a neutral directory** (such as `/tmp/probe/work`), and search them
  for your user name before committing. The banner prints the working directory, and this repository
  is public.
- **A trial workspace run by hand** redirects every global Ward reads: `WARD_CONFIG_DIR` and
  `WARD_STATE_DIR`, `WARD_TMUX_SOCKET` (and `WARD_REX_SERVER` on a machine with Rex), and the
  `CLAUDE_CONFIG_DIR` its harness is given, or status reads that history as gone. Leave one out and
  the trial reads the real registry, or places windows on the real tmux or Rex server.
- **A private Rex server by hand** follows [`host/private-rex.ts`](host/private-rex.ts): start it
  under `env -i` with a short `HOME`, socket and state directory in one `mktemp -d` under `/tmp`
  (the server's environment reaches every terminal, and a long socket path fails), quote the
  binary's path (it sits in an app bundle whose path has spaces), make every call with
  `-S unix://…/rex.sock --autostart=false`, and stop it by SIGTERM to its pid, waiting for the pid
  to go: `rex server stop -S` looks for the default server's runtime file.

## Writing a case that stays isolated

- **Get a workspace from [`prepared.ts`](prepared.ts)** — `preparedWorkspace(path)`, and a seeded
  bare remote from `preparedRemote(path, {branch, files})`. Keep `createWorkspace` for cases where
  creation is the subject. A test workspace's main line is `master`: ask `workspaceMainLine(ws)`. It
  has floor 0 only; a case that needs another floor opens it.
- **In a CLI test, assert `stderr` is empty before the exit code**, so a failing case prints the
  reason it failed rather than only a number.
- **Wait on a run's state, not its wording.** `ward session show` prints "not running" for a run
  whose state is `gone`, never "gone": poll `live.state` under `--json`, as `goneSoon` and
  `exitedSoon` in [`host/tmux-live.test.ts`](host/tmux-live.test.ts) do.
- **Isolate global state per case.** A case that configures repository commands, or blanks
  `WARD_MACHINE`, points `WARD_CONFIG_DIR` and `WARD_STATE_DIR` at its own directories in
  `beforeEach`; otherwise the first verb pins a machine name into the shared state. Call
  `applyGitTestEnv()` in `afterAll`. Two simulated machines need two `WARD_MACHINE` values.
- **Give every workspace or floor session its own `--handle`**: one conversation is one open
  workspace or floor session. A floor's attending is refused a task, so a case that needs a floor
  session working a task opens a second general one first.
- **A history "found"** is a file at `transcriptPath(nativeId, ws, env)` under a scratch
  `CLAUDE_CONFIG_DIR`.
- **When the suite misbehaves under load** — the every-verb case in
  [`cli/schema.test.ts`](cli/schema.test.ts) timing out, or a live case failing with
  `fork failed: Device not configured` (pty exhaustion) — it is contention, not a regression: rerun
  that tier alone. A worker hung at full CPU beside a zombie `git` is an old Bun missing a child's
  exit; check `bun --version` against the pin first. Reproduce a CI-only failure with `CI=true`,
  which changes colour output and makes the tmux pin check fatal.

**How we write tests** — high assertion density, cases first and setup at the bottom, table-driven
where it fits, and a fast write→fail→fix loop — is in [`../CONTRIBUTING.md`](../CONTRIBUTING.md).
