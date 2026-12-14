# 0008 — Rex as a second detached session host

> **Status:** proposed · **Date:** 2026-12-13

## Context

The session-multiplexer seam
([`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md))
names no tool, and leaves room for more than one technique behind it (principle §19).
[ADR 0006](0006-tmux-detached-host.md) chose tmux as the added technique beside the foreground
baseline. tmux has served every constraint but one Ward now needs: it cannot say whether the program
in a window is busy, so `ward session restart` reads a rendered screen, and a harness whose screen
Ward does not read cannot be restarted at all ([0117](../0117-hosts-beside-tmux/README.md)).

Rex is a terminal host built for agents: it answers the Program Status Protocol's query (OSC 7501),
Claude Code and pi report themselves to it, and it keeps each terminal's report.
[0117](../0117-hosts-beside-tmux/README.md) measured it against the seam,
[0121](../0121-rex-host-replanned/README.md) re-measured it on the public Rex 1.0.1 and planned the
work, [0118](../0118-rex-host-first-slice/README.md) built a first slice in scratch workspaces,
[0122](../0122-rex-host-seam-narrowed/README.md) narrowed the seam so a second host needs no stubs,
and [0124](../0124-rex-host-in-the-record/README.md) makes the record name Rex. This ADR records the
choice those entries rest on, now that the record carries it.

## Options considered

- **tmux alone** — keep one detached host and read busy state from the screen. Nothing new to
  install, and every seam constraint already met. It leaves restart on screen-reading, which a
  harness's second renderer has already broken once
  ([0102](../0102-restart-at-real-prompts/README.md)), and it leaves pi unrestartable. Released tmux
  does not answer OSC 7501, and its own program-state support is on its development branch only
  (0117, measured).
- **Rex beside tmux, one per machine** — Rex keeps the run's own report, gives each terminal its own
  environment, and its ids never move. The costs, all measured in 0117 and 0121: no terminal attach
  and no read-only view (a human joins from Rex's app, and there is no Linux client); no tags or
  metadata on a window, so the binding must live with Ward; a closed-source server whose API moved
  thirteen revisions in two weeks; and a restore of its own after a server restart, which Ward must
  reconcile with the record rather than ignore.
- **herdr beside tmux** — also built for agents, but at the time of 0117 it could not start a pane
  with a command, report an exit status, keep stamps across a restart, or carry OSC 7501 (0117,
  measured). It fails more of the contract than it serves.
- **Replace tmux with Rex** — one host to maintain. It would drop attach and observe from a
  terminal, the Linux client, and every tmux-only capability (relaunch in place, views, hygiene)
  that restart, attach and doctor stand on, for a host whose API is still moving.

## Decision

**Rex, as a second detached host beside tmux**, chosen per machine by `agent.host: rex` in the
machine's own configuration (one placement host per machine), driven through `src/host/rex.ts` with
the `rex` CLI's `--json` output and a pinned minimum API revision. tmux stays the default detached
host and the one the whole-workspace passes look in until Rex answers the capabilities they use.
From format level 10 every launch event names its host, Rex included, and a Rex launch keeps its
binding on the event: the block, the server's `host_id`, and the server's `instance_id` when the run
was placed.

## Why

- **The run's own word beats a reading of its screen.** Busy state from the harness itself is the
  sturdier design 0091 and 0102 named; Rex is the one host that carries it today.
- **Two techniques behind one contract is what §19 asks for.** Each is built to the size of what it
  can honestly do (0118's placement host, 0122's capabilities), and convergence is judged in use.
- **The record is the tag.** Rex windows carry no metadata, and the intent's mapping constraint asks
  for a binding that rests on what does not move or a record that follows what does. Rex's ids do
  not move, so the record holds them, which also keeps the live host a cache over the record (§16):
  a cleared machine state loses nothing.
- **One host per machine.** Which host a machine places into is that machine's business (what it has
  installed, whether a human there uses the app); where a given run went is the record's.

## Consequences

- **A format level.** Naming Rex on a launch event widens the session record, so a workspace must be
  raised to level 10 before a run is placed in Rex, and an older Ward refuses that workspace legibly
  (0124).
- **Rex is not a terminal host.** Attach and observe refuse a Rex-hosted run and say where to watch
  it; whether a host with no terminal client meets the intent's attach and observe constraints is
  0121's IF-003, for intent to rule.
- **A restored run must be adopted, not ignored.** Rex brings blocks back after its server restarts,
  sometimes with Ward's run resumed in them. The recorded instance id is how Ward tells its own
  launch from Rex's restore; adopting a restored run (0121's step 7) needs intent rulings first.
- **Drift is seen locally.** The CLI's `--json` shapes are recorded as projected transcripts that
  say which Rex made them, and the live tier runs only where Rex is installed. A Rex update can turn
  that tier red; CI cannot see it.
- **Reversible at the machine.** Removing `agent.host: rex` places new runs in tmux again; records
  that name Rex stay readable, and their runs are closed or resumed like any other.
