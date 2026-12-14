# 0124 — Rex host, step 4: the record names Rex

> From format level 10 a launch event names Rex as its host and keeps where the run stands (its
> block, the server's host id and instance id), so a Rex-hosted run is found from the record alone;
> below that level nothing is placed in Rex, and `ward workspace upgrade` is the remedy.
>
> **Status:** built — awaiting review · **Started:** 2026-12-13 · **Partly superseded:** what a
> block under another server instance reads as, by [0125](../0125-rex-host-real-workspace/README.md)

[0118](../0118-rex-host-first-slice/README.md) placed runs in Rex without naming Rex in the record:
the binding lived in one machine's Ward state (`rex/runs/<session>/<epoch>.json`), so a cleared
state directory turned a live Rex run into one Ward could not find, and any other machine read it as
a foreground run. It deferred the record to a format level as long as Rex was tried in scratch
workspaces. [0121](../0121-rex-host-replanned/README.md)'s _Order of work_ makes that level step 4,
and fixes what the record must hold: the block id; the server's `host_id`, which survives a restart
and tells two servers on one machine apart; and the server's `instance_id`, which changes at every
start and tells Ward's own launch from a run Rex brought back. Step 3
([0122](../0122-rex-host-seam-narrowed/README.md)) made every place that should follow the record's
host enum derive from `hostedKindSchema`, so widening it here is one change.

The stack choice this step writes into the record is
[ADR 0008](../decisions/0008-rex-second-detached-host.md).

## Serves intent

- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — the mapping constraint: a Rex run is bound through identifiers nothing else comes to wear, and
  the record now holds them, so the binding rests on what does not move; and the cache constraint:
  with the record as the tag, nothing essential about a placed run lives only on one machine.
- [`intent/01-concepts/06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md)
  — _Version skew_: the widened session record is guarded by a format level, so an older Ward
  refuses before it reads, and a newer Ward writes the new shape only into a workspace raised to it.

## Scope

- **In:**
  - `rex` in `hostedKindSchema`: a session's `opened` or `resumed` event may say `host: rex`.
  - `binding` on a launch event (`block`, `hostId`, `instanceId`), written by the store write that
    recorded the launch, once the run is placed.
  - `by: host` on a `resumed` event, for a run the host brought back itself and Ward adopted (0121's
    _Adoption_). Schema only: nothing writes it yet.
  - **Format level 10** for all three (_The format level_).
  - The Rex host finds, closes and reads a run from the bindings the record hands it, never from
    files of its own; the machine-local run bindings of 0118 are no longer written or read.
  - Below level 10 a Rex placement is refused before anything is recorded or placed, naming the
    level and `ward workspace upgrade` (_Decisions_).
  - `agent.host: rex` stays a value of the machine's configuration only, as 0118 decided.
- **Deferred:**
  - **Steps 5 to 8 of 0121**: the Rex host in the real workspace, restart, restore and adoption,
    attach, observe, doctor and guidance. Safe to defer because each verb that needs more than
    placement already refuses a Rex-hosted run by what the host cannot do (0122), and the record
    shape adoption will write is in place, so step 7 needs no second level.
  - **Adopting a run Rex brought back.** Until step 7, a block found under another server instance
    reads as no window: `ward session show` says gone, and a resume would start a second run beside
    Rex's restored one, as under 0118. Safe to defer because Rex hosting is still tried only in
    scratch workspaces, and the record now holds the instance id step 7 needs to tell the two apart.
  - **The sweeps** (restart, resume `--all`, doctor's inventory, name refreshes) stay on
    `DEFAULT_DETACHED_KIND`, as 0122 left them. Safe to defer because a Rex-hosted session is
    counted out of each exactly as before.
  - **The floor's group stays machine-local**: which Rex session holds a floor's windows on this
    server is kept in `rex/groups/` under Ward's state, as 0118 built it. Safe to defer because it
    says only where the next run is placed, never how a placed run is found: with it cleared, the
    next placement makes a new group, and every recorded run is still found by its block.
- **Acceptance:**
  1. `env -u WARD_AGENT caffeinate -is mise run check` exits 0.
  2. `bun test test/agent/rex-placement.test.ts`: where a launch was hosted, read from its event
     alone; a 0118 binding left in the state directory not read; the record's runs handed to the
     host; the level the new shapes need; a placement completing its launch event in a second
     commit; below level 10, `--detach` refused and a configured Rex degraded, each with the remedy,
     nothing placed.
  3. `bun test test/host/rex-scripted.test.ts`: every scenario from its transcript, and the faults
     (no binding asks Rex nothing, another server, a block after a server restart neither found nor
     closed, a block Rex no longer holds, a close Rex refused).
  4. `bun test test/cli/host-unavailable.test.ts`: the refusal below level 10 through the CLI,
     before Rex is asked.
  5. Where Rex is installed, `bun test test/host/rex-conformance-live.test.ts` and
     `bun test test/cli/rex-session-live.test.ts` pass on a private server, the second clearing the
     state directory and finding the run again from the record.
  6. `bun test test/store/format.test.ts` passes with the shapes re-pinned at level 10.

## Design

### Decisions

- **Completed launch event, in a second commit under the same lock.** The launch is recorded and
  committed before placement, so a placement that fails still leaves the attempt on the record
  (0031). Rex names the block only once it has made it, so the binding cannot be on the event at
  that first commit. The event is completed in place, still under the store lock, and committed
  again (`Record where session ID runs in rex`). The alternative was a separate `placed` event. It
  was attractive because the trail stays strictly append-only. It lost because every reader that
  asks where the latest launch stands would have to pair two events, and 0121 put the fields on the
  launch event. The cost: two commits per Rex launch, and the one rewrite of an entry in the trail,
  confined to the latest launch event, inside the write that created it, before any other writer can
  act. Between the two commits a reader (reads take no lock) sees `host: rex` with no binding, which
  reads as no window, exactly as a tmux launch reads before its window is made.
- **Refuse below level 10; do not keep 0118's machine-local behaviour there.** Keeping the old path
  below the level would let a workspace not yet raised still use Rex. It lost because it keeps two
  homes for one fact, and the one it keeps is the one that loses runs when a state directory is
  cleared. The refusal follows how every host failure is handled (0031): `--detach` is refused, and
  a configured `agent.host: rex` degrades to the foreground, saying why. Both name the level and
  `ward workspace upgrade`, and both are decided before Rex is asked or anything is written. The
  store's own guard (`requireFormatFor`) would refuse the write anyway; this refusal comes first so
  it can say what to do. The cost: one `ward workspace upgrade` on a workspace before Rex is tried
  in it.
- **Drop 0118's machine-local run bindings; read none as a fallback.** Reading them for one release
  would keep a session placed by the first slice findable. It lost because 0118 was tried in scratch
  workspaces only, a fallback would be a second binding path through every read, and a stale file
  could disagree with the record. The cost: a run placed by 0118 and still open reads as a
  foreground run; its window stays in Rex until a human closes it in the app, and its state files
  are inert.
- **The run is known by its block; its instance replaces the pid check.** 0118 found a run by its
  window, its block and the pid of the process the launch started, so that a block Rex restored with
  a login shell was not taken for the run. Within one server instance, a block started with no login
  shell holds the placed program until it exits and is never respawned, so the instance id says what
  the pid did, and survives being written down: a pid does not identify a process across a reboot.
  The block is what the record binds, so it is also the handle the seam passes (`FoundWindow.window`
  for Rex is a block id); Rex's window around it is read from `block inspect` when it is closed. The
  alternative was recording the window and the Rex session too. It lost because both are derived
  from the block by one call (measured), and every field on the record is one more an older Ward
  must refuse. The cost: one `block inspect` per run on each find and close, and a `ls` per find for
  the group's label.
- **A block under another instance is not the run, and is never closed by Ward here.** After a
  server restart the block holds Rex's restore: a login shell, or a run Rex resumed itself (0121).
  Until adoption is built (step 7) it reads as no window, and a close refuses it, saying a restart
  came between. Closing a restored shell is 0121's IF-002, which needs an intent ruling first.
- **`HostedKind` is every host; `FullHostKind` is the ones that answer the full seam.** With Rex in
  the record's enum, the type the record uses can no longer mean "the host the sweeps use".
  `FULL_HOST_KINDS` in `src/host/host.ts` names those (tmux), `DEFAULT_DETACHED_KIND` and the sweeps
  take it, and the sweeps' `--json` `kind` keeps its one value.

### Layout

- `src/store/types.ts`: `rexBindingSchema` and the event's `binding` and `by`.
- `src/store/format.ts`: level 10. `REX_FORMAT_LEVEL` in `src/agent/host.ts` is the constant the
  refusal and the tests read.
- `src/host/host.ts`: `RecordedRuns`, handed to `find`, `close` and `programState` by a caller that
  holds the record; `Placement.binding`; `FULL_HOST_KINDS`.
- `src/agent/host.ts`: `recordedRuns(record, workspace, floor)`, `unrecordable(root, kind)`, and
  `placeLaunch` completing the launch event through `keepBinding` (`src/workspace/sessions.ts`).
  `hostedBy` reads the launch event alone.

### Mechanisms

- **Find.** No recorded runs asks Rex nothing. Otherwise `whoami` once (its `host_id` and
  `instance_id`); a binding on another server is could-not-determine; a binding under another
  instance is skipped without a call; then `block inspect` (absent: no window), `block call process`
  (ended or live), and `ls` once for the group's label. Each window's group carries the stamp the
  record handed in, since the record it came from is this workspace's.
- **Close.** Only a block the record binds to the session, on this server, under this instance;
  `block inspect` names its Rex session and window, and `window close` ends it.
- **Program state.** Only under the placing instance; then 0118's owner check, unchanged.
- **Measured on Rex 1.0.1**, on a private server: `whoami --json` carries `instance_id` beside
  `host_id`; `block inspect BLOCK --json` names the block's `session_id` and `block.window_id`;
  `window close WINDOW` without `--session` closes it (not relied on); and the transcripts were
  re-recorded with the new calls.
- **The trial**, in a scratch workspace created by this build at level 10 with `agent.host: rex` and
  a private server: `ward session open --detach` wrote `host: rex` and the binding on the `opened`
  event in a second commit; `ward session show` and `ward status` showed the run and its reported
  state; with the state directory removed, both still found it and its state as it changed; the
  installed Ward, which reads up to level 9, refused the workspace with the too-new message;
  `ward session close` ended the window. In a scratch workspace lowered to level 9, `--detach` was
  refused with the upgrade as the remedy and nothing was recorded.

### The format level

Level 10. A Ward at level 9 parses `host` as `tmux` alone, so it fails on a Rex-hosted session
record wherever it lists sessions; a Ward from before the guard (0066) is not stopped and fails the
same way. The level's `needs` recognizes a session record any of whose events names `host: rex`,
carries a `binding`, or carries `by`, so the store refuses to write one into a workspace below the
level. A tmux or foreground launch needs nothing, and every other surface answers at any level.
