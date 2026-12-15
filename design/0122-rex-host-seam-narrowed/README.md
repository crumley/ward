# 0122 — Rex host, step 3: the seam, narrowed

> The verbs that act on one session ask the host that session's record names, and refuse by what
> that host cannot do, never by its name; the tmux-shaped methods another host may never honour
> become optional capabilities of the full host. No behaviour changes.
>
> **Status:** built — awaiting review · **Started:** 2026-12-13

[0121](../0121-rex-host-replanned/README.md)'s _Order of work_ names this as step 3: 0117's step 2
(take tmux out of the places in the code that mean "the recorded host"), plus the tmux-shaped
methods Rex cannot honour made optional, so that the Rex host of step 5 starts without stubs.
[0118](../0118-rex-host-first-slice/README.md) already did a large part of it when it split the seam
into `PlacementHost` and `SessionHost` and added `fullHost(host)`: Rex became a placement host, so
the type system already refuses every full-host call on it, and the verbs it cannot serve already
refuse a Rex-hosted run. What 0118 left is that those refusals asked `kind !== 'tmux'` rather than
what the host can do, that the full host was still one block of twenty required methods with `view`
as its marker, and that the sweeps, the name refreshes and three `--json` shapes still spelled
`'tmux'` where they meant a host.

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — the contract names no tool; this entry makes the code that reads a record find its run through
  whichever host the record names, and say what a host cannot do in the host's own terms.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§19**:
  a second technique behind one contract, built to the size of what it can honestly do — a
  capability a host lacks is absent, not stubbed.

## Scope

- **In:**
  - `SessionHost` keeps the members every full host has; `hold`, `release` and `relaunch` (the
    `Relaunching` capability), `view` and `enter` (`Joining`), and the remedy commands
    `endGroupCommand`, `unlinkCommand` and `forgetEnvCommand` become optional members of it. Each is
    asked through an accessor: `relaunching(host)`, `joining(host)`, `remedy(host, command, …)`.
    `fullHost(host)` checks every required member instead of `view` alone. `CompleteHost` is the
    type with every capability, which tmux, the scripted tmux and the tests' fake are.
  - The verbs about one session ask the recorded host and refuse by capability: restart (CLI and
    `contextOf`, which needs `Relaunching`), attach and observe (`Joining`), the hand-off line and
    session move (the full host). Each refusal's wording is unchanged.
  - `DEFAULT_DETACHED_KIND` in `src/host/index.ts`: the one named home for "tmux" as the default
    `--detach` host and the host the whole-workspace passes look in (restart and resume sweeps,
    doctor's inventory, the name refresh after an identity change, rename, renumber, upgrade, floor
    and task moves). The `KIND = 'tmux'` constants and `hostOf('tmux')` calls take it.
  - `recordedHost` derives from `hostedKindSchema`; the `--json` shapes take `kind` and the event's
    `host` from `hostedKindSchema`, and `hostKindShape` from `HOST_KINDS`.
  - `callerWindow` stops naming `TMUX` in the seam: a full host declares `callerVariables`, and
    restart's detached helper is handed none of the variables its host names (tmux's are `TMUX` and
    `TMUX_PANE`, as before).
- **Deferred:**
  - **Sweeps over more than one host.** Restart's and resume's plans, and doctor's inventory, each
    report one `kind`; making them iterate every host an open record names changes those `--json`
    shapes, and no second host can yet answer what they ask (typing, relaunching, inventory). Safe
    to defer because a Rex-hosted session is counted out of each sweep exactly as before, and each
    per-session verb already reaches it through its own host. Steps 6 and 7 of 0121 widen each sweep
    when Rex gains its capabilities.
  - **The record naming Rex** (`hostedKindSchema`, `agent.host` in the workspace record): step 4,
    the format level. Every place that should follow it now derives from `hostedKindSchema`, so the
    step changes one enum and these shapes follow.
  - **Prose that names tmux** in doctor's install advice, the attach hint ("leave with the tmux
    prefix"), `--detach` help, the guidance template and the `wsa` shorthand. Each is said only of a
    run tmux holds or of the default host; the template and shorthand are step 8's (a lineage pin
    and a dotfiles change).
- **Acceptance:**
  1. `env -u WARD_AGENT caffeinate -is mise run check` exits 0, with every existing test unchanged
     in meaning.
  2. `bun test test/host/seam.test.ts` — which hosts are full, which capabilities each carries, and
     how a missing one is named.
  3. Where Rex is installed, `bun test test/host/rex-conformance-live.test.ts` and
     `bun test test/cli/rex-session-live.test.ts` pass against a private server they start.

## Design

### Decisions

- **Optional capabilities on the full host, asked through accessors.** 0118 rejected one interface
  with every tmux-shaped method optional, because a bare `?.()` quietly does nothing. That holds:
  the eight optional members are never called through `?.()`. A caller asks `relaunching` or
  `joining`, which return the host typed with the capability or `undefined`, and the caller refuses
  naming the host and what it cannot do (`lacks(host, 'relaunching')` →
  `rex cannot hold and
  relaunch a window`); doctor's `remedy` returns the host's command or a
  clause saying the host has none, so the finding is still reported. The alternative was a third
  tier per capability (`RelaunchingHost extends SessionHost`). It was attractive because each tier
  is a plain type. It lost because Rex will gain typing (step 6) without relaunch-in-place and
  joining (step 8) without a terminal view, so the tiers would not nest, and capabilities that do
  not nest are mixins. The cost: the tmux host and its stand-ins are typed `CompleteHost`, a name
  for "every capability", so their suites call capabilities directly.
- **One named default for the whole-workspace passes.** The alternative was 0117's "each host an
  open record names, plus the configured one". It is the destination, and is deferred above. The
  constant is what makes it one change later rather than eight: every pass that will widen now reads
  one name, and its doc comment says why it is tmux.
- **Derived enums stop where they would join record shapes.** `agentHostSchema` (a field of the
  workspace record) and `machineAgentHostSchema` stay literal. Deriving them from `HOST_KINDS` puts
  `src/host/host.ts` into the cycle `store/types → agent/settings → host → store/types` (measured: a
  temporal-dead-zone error at load), and the workspace record's enum is step 4's to widen.
- **The helper's variables come from the host.** Restart's helper must not read as standing in its
  requester's window. That rule belongs to whichever host places the caller, so the host names the
  variables (`callerVariables`), and restart drops exactly those.

### Layout

- `src/host/host.ts`: the two tiers, the capability interfaces `Relaunching` and `Joining`, the
  `CompleteHost` type, the accessors and `remedy`/`lacks`, and `HOST_KINDS`.
- `src/host/index.ts`: `DEFAULT_DETACHED_KIND`.
- `src/agent/host.ts`: `hostForKind` is exported, the one way a verb holding a host for one kind
  reaches the host a record names.

### Mechanisms

- **Where tmux is still named outside `src/host/tmux.ts`** (grep `-i tmux` over `src/`, 2026-12-13):
  - `src/host/index.ts` — the registry's `case 'tmux'` and `DEFAULT_DETACHED_KIND`: the registry is
    where kinds map to hosts.
  - `src/host/host.ts`, `src/host/rex.ts` — comments comparing a host to tmux.
  - `src/store/types.ts` (`hostedKindSchema`, the workspace-id alphabet) and `src/agent/settings.ts`
    (both `agent.host` enums): record and configuration shapes, step 4's.
  - `src/agent/host-findings.ts` — doctor's "install tmux 3.2 or later" and two comments: said only
    of the default host, whose check failed.
  - `src/cli/index.ts` — `--detach` help (the default host) and the attach hint, reached only for a
    host that can join a terminal, which only tmux can.
  - `src/shell/shorthands.ts` (`wsa` checks for tmux), `src/workspace/templates.ts` (guidance):
    step 8.
  - Comments in `agent/attach.ts`, `agent/naming.ts`, `agent/run.ts`, `agent/labels.ts`,
    `harness/adapter.ts`, `harness/claude.ts`, `theme/palette.ts`, `workspace/identity.ts`: each
    explains a tmux behaviour the code beside it answers.
- **What 0118 already covered.** The two tiers and `fullHost`; Rex as a placement host only, so none
  of the full host's methods has a Rex stub; refusals of a Rex-hosted run on attach, observe,
  restart, the hand-off line and session move; the name refresh after `session task` asking
  `fullHost`; `liveStateOf`, `teardownSession` and `placeLaunch` already asking the recorded host.
