# 0115 — Intent feedback

> Intent frictions found while building `ward session restart --assume-idle`.

This file is the entry's adjudication surface and is read on its own — an adjudication session loads
it without the entry's README, so each intent-feedback item carries enough context to be ruled on
directly.

What was built, in one paragraph. `ward session restart` normally ends a live hosted run only once
it has read the run idle. That reading comes from the run's own status report where the terminal
host keeps one, and from the harness's screen otherwise. A run whose idle state Ward cannot read is
refused. `--assume-idle` lets the human's word replace that check: on one session or a sweep,
restart even where Ward cannot read idle (a pi run today) or reads the run busy. Nothing else gives
way: questions, drafts, background work Ward can see, a run that does not end in time, and the
caller's own turn are refused or waited for as before. If the word is wrong, the turn in progress is
cut off (measured on pi 1.8.0: the turn is saved as aborted). By the owner's ruling, an agent passes
the flag only when its human asks; this is guidance, not a refusal in code.

## IF-001 — the bound on when Ward may end a run needs the human's word in it

- **Slice:**
  [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md),
  _Resume_; it extends the proposed revision of design 0091's
  [IF-002](../0091-session-restart/intent-feedback.md), still pending.
- **Friction:** 0091's IF-002 proposes this bound for a restart: "never while a turn is in progress,
  except the turn that asked for it." Under that bound, Ward ends a run only when it knows the run
  is idle. `--assume-idle` adds a third case: the human says the run is idle where Ward cannot tell,
  or where Ward reads it busy. If the human is wrong, a turn in progress is ended. The proposed
  sentence would make the flag a breach of intent. Intent today says nothing at all, so the flag is
  unbounded there.
- **Assumption made to keep moving:** a restart ends a run when Ward reads it idle, or when the
  human has said it is idle. The human's word stands in for the idle reading only. Every other
  condition on ending a run still holds: no question or dialog is answered, no draft is cleared, no
  visible background work is stopped, the end is the harness's own clean exit and never a signal,
  and a restart from inside still waits for its own turn. An agent gives the word only when its
  human asks.
- **Proposed revision:** replace the bound in 0091 IF-002's proposed revision with: "A running
  thread may be restarted — stopped cleanly and resumed through its handle — to change what runs it.
  It is restarted only while Ward reads it idle, or on the human's explicit word that it is idle,
  where Ward cannot read it or reads it busy; a wrong word cuts off the turn in progress, and that
  risk is the human's to take. Never while a turn is in progress by Ward's own reading alone, except
  the turn that asked for the restart, which is waited out. The word passes the idle check and
  nothing else, and an agent gives it only when its human asks."
- **Status:** pending.

## IF-002 — the harness seam's stop capability needs "or asserted idle"

- **Slice:**
  [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md),
  _Integrate behind a thin adapter_; it extends the proposed revision of design 0091's
  [IF-001](../0091-session-restart/intent-feedback.md), still pending.
- **Friction:** 0091's IF-001 proposes an optional stop capability: "end a run cleanly, only when
  the run is known to be idle, and never by signal." This build stops a pi run that is not known to
  be idle, on the human's word. The capability also turns out to have two parts, not one. One is the
  exit, together with a way to see it typed: the adapter's exit line and its input-line reader. The
  other is the idle reading. The word can replace the second part but never the first, because an
  exit Ward cannot read back would be sent into whatever the screen shows.
- **Assumption made to keep moving:** a harness can be restarted when its adapter has an exit line
  and an input-line reader. The idle reading, from the adapter or from the run's own status report,
  is required unless the human has said the run is idle.
- **Proposed revision:** amend 0091 IF-001's proposed sentence to: "an optional **stop** capability
  beside the fixed four — end a run cleanly through the harness's own exit, typed only where the
  adapter can read it back, and never by signal; only when the run is known to be idle, from the
  run's own report or the adapter's reading, or when the human has said it is."
- **Status:** pending.
