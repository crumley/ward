# 0091 — Intent feedback

> Intent frictions found while designing the session restart.

This file is the entry's adjudication surface and is read on its own — an adjudication session loads
it without the entry's README, so each intent-feedback item carries enough context to be ruled on
directly.

What is proposed, in one paragraph: `ward session restart ID` ends a live hosted run cleanly — it
reads the run's screen, refuses unless the harness shows it idle at an empty prompt, types the
harness's own exit command (`/exit` for Claude Code) through the read-back discipline Ward already
uses for hand-off notices, waits for the process to exit — and then starts the same conversation
again in the same window, through the recorded handle, so the run is on the newest installed harness
binary. `--all` sweeps every live hosted run; `--upgrade` first runs a per-machine upgrade command.
A run restarted from inside itself (an agent calling the verb as a tool) is handed to a helper the
terminal host owns, which waits for the requesting turn to end. Each launch now records the harness
version it ran.

## IF-001 — the harness seam's fixed surface has no clean stop and no version

- **Slice:**
  [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md),
  _Integrate behind a thin adapter_ ("a small fixed surface — _start / handle / resume / locate_").
- **Friction:** restarting a run needs three things only the harness can answer: the command that
  ends a run cleanly (Claude Code `/exit`, pi `/quit`), whether the run is idle or mid-turn, and
  which version the installed CLI is. None is on the listed surface. Design 0067 already reached
  past it for the input-line reader that hand-off notices need, without the slice saying so. Each is
  optional in fact: a harness whose screen Ward cannot read is simply never stopped by Ward.
- **Assumption made to keep moving:** the adapter gains optional `exitLine`, `busy(screen)` and
  `version` members; a harness without them reads as unsupported for restart and is refused by name,
  as one without an input-line reader is never typed into.
- **Proposed revision:** name an optional **stop** capability beside the fixed four — end a run
  cleanly, only at a point the harness itself shows idle, and never by signal — and an optional
  **version** report, with the rule that a harness lacking either is never stopped or versioned by
  guesswork.
- **Status:** pending

## IF-002 — nothing says when Ward may end a run, and a restart is not among the lifecycle operations

- **Slice:**
  [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md),
  _The lifecycle operations_ and _Open vs. running_; related to 0067's
  [IF-004](../0067-floor-dispatch/intent-feedback.md) (what live delivery may do to a session
  someone else is using).
- **Friction:** the operations are open, close, resume and wake. A restart ends the running half of
  an open thread and resumes it at once; the record's state never moves, so it fits _Open vs.
  running_ — but ending someone's run is a stronger act than typing a notice into it, and no slice
  bounds it. Measured on Claude Code 2.1.332, its exit command submitted mid-turn ends the run at
  once and abandons the turn, so the bound matters: the design refuses a busy run rather than
  waiting for it, and makes one exception, a run that asked for its own restart, whose requesting
  turn is waited out.
- **Assumption made to keep moving:** a restart is a composition (a clean stop, then resume), not a
  fifth operation; Ward ends a run only at an idle prompt, and waits only for a turn that is the
  requester's own.
- **Proposed revision:** under _Resume_, say that a running thread may be restarted — stopped
  cleanly and resumed through its handle — to change what runs it, and state the bound: never while
  a turn is in progress, except the turn that asked for it.
- **Status:** pending

## IF-003 — the session-log minimum names the model but not the harness version

- **Slice:**
  [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md),
  _Recording per scope_ (the session-log minimum);
  [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) §11.
- **Friction:** what a run was started with is provenance, and the minimum lists the model. The
  harness build is the same kind of fact — a conversation may be resumed across several builds — and
  once a run is going it cannot be read back from outside the process: the binary it started from is
  often already replaced on disk (observed: a run still on 2.1.325 six days after the installed CLI
  moved on and its directory was removed).
- **Assumption made to keep moving:** every launch and resume records the version the command
  reports, on its `opened` or `resumed` event, absent when the read fails.
- **Proposed revision:** add "the harness version, where the harness reports one" to the minimum,
  per launch rather than per session, with the same _why_ as the model.
- **Status:** pending
