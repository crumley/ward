# 0121 — Intent feedback

## IF-001 — A host may bring a run back after its own restart, and Ward reconciles

**Status:** adjudicated — [#232](https://github.com/crumley/ward/pull/232), merged 2026-12-15: a run
the host brought back is adopted only on evidence binding it to the record, and never started twice

**Slice:**
[`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md),
_The live host is a cache over the record_ and _Map a recorded session reference_.

**What building found.** Rex 1.0.1 restarts a program in the same terminal after its server
restarts, from a resume record the program reported, and does so by default for Claude Code wherever
Rex's hook is installed ([README](README.md), _What a restart brings back_). The run that comes back
is the recorded conversation, in the window Ward recorded, with the identity Ward gave it. The slice
says recovery rebuilds live state from the record, and says nothing of a host that rebuilds it
first. 0117's [IF-002](../0117-hosts-beside-tmux/intent-feedback.md) proposed forbidding it; this
item replaces that proposal.

**Assumption made to keep moving.** A run a host brought back is adopted as the recorded session's
run when the evidence binds it to the record, and is never started a second time.

**Proposed revision.** Add under the cache constraint: _A host may bring a run back after its own
restart. Ward adopts such a run as the recorded session's only when it is bound to the record as any
live run must be, by an identifier nothing else wears and by evidence that it is the recorded
conversation, and records that the host brought it back; a run the host brought back that is not the
record's is reported, never adopted. Why: starting the recorded conversation again beside one the
host already restored forks it, while a run adopted without evidence attaches the record to a
stranger._

## IF-002 — Ward may close its own window when a host has put a shell in it

**Status:** adjudicated — [#232](https://github.com/crumley/ward/pull/232), merged 2026-12-15: a
verb acting on the session may close a window Ward placed in which the host left an idle shell

**Slice:**
[`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md),
_Live state is torn down by the lifecycle, not by hygiene_.

**What building found.** After a Rex server restart, every window whose run was not brought back
holds a fresh login shell in place of the run, including windows Ward kept open to show how a run
ended ([README](README.md), _What a restart brings back_). The teardown rule lets only a session's
deliberate close end live state, so a resume would have to leave that shell standing and place the
run beside it, or wait for a human to end each one after every reboot.

**Assumption made to keep moving.** Ward closes a window it placed and still binds when the host has
put an idle login shell in it, from a verb about to place that session's run again or acting on that
session, and reports one in every other case.

**Proposed revision.** Add to the teardown constraint: _One exception: a window Ward placed and
still binds by the record, in which the host itself has replaced the run with an idle shell, may be
closed by a verb acting on that session, because the shell is the host's placeholder and holds
nothing a session made. A shell someone has started using is not idle, and is reported. Why: the
rule protects unrecorded working state, and a host's placeholder has none, while leaving it makes
every reboot a manual cleanup._

## IF-003 — Attach and observe on a host with no terminal client

**Status:** adjudicated — [#232](https://github.com/crumley/ward/pull/232), merged 2026-12-15:
attach names where the session is or asks a connected client to show it; observe may be any view
that never writes

**Slice:**
[`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md),
_Let a human or agent (re-)attach, and observe read-only_.

**What building found.** Rex has no terminal client: a human joins a session only through its macOS,
iOS or Windows app, and Linux has a Rex server and no client at all ([README](README.md), _Linux_).
So on a Linux machine hosting Ward's runs in Rex, `ward session attach` cannot give the caller's
terminal the run's input, and observe has no read-only view to open. The slice states attach and
observe as constraints any design must honour, and does not say what a host owes when a human can
only join from elsewhere.

**Assumption made to keep moving.** On such a host, attach says where the run is and how to reach it
from an app, and exits non-zero (or asks a connected app to show it, where one allows that), and
observe is a view that reads the window's screen and never writes.

**Proposed revision.** Add to the attach and observe constraint: _A host may offer joining only
through a client elsewhere. Then attach names where the session is and how to join it, and never
pretends to have joined; observe may be any view that never writes, however coarse. Why: what the
constraint protects is that a human can reach the run and that watching never disturbs it, and both
hold when the joining terminal is on another machine._
