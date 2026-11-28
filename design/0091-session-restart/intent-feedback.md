# 0091 — Intent feedback

> Intent frictions found while designing the session restart.

This file is the entry's adjudication surface and is read on its own — an adjudication session loads
it without the entry's README, so each intent-feedback item carries enough context to be ruled on
directly.

What is proposed, in one paragraph: `ward session restart ID` ends a live hosted run cleanly — it
reads whether the run is idle (from the run's own program-status report where the terminal host
keeps one, from the harness's status line on screen otherwise), refuses unless it is, types the
harness's own exit command (`/exit` for Claude Code) through the read-back discipline Ward already
uses for hand-off notices, waits for the process to exit — and then starts the same conversation
again in the same window, through the recorded handle, so the run is on whatever harness build is
installed now. Upgrading the harness is the human's own act, done first. `--all` sweeps every live
hosted run. A run restarted from inside itself (an agent calling the verb as a tool) is handed to a
helper the terminal host owns, which waits for the requesting turn to end.

## IF-001 — the harness seam's fixed surface has no clean stop

- **Slice:**
  [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md),
  _Integrate behind a thin adapter_ ("a small fixed surface — _start / handle / resume / locate_").
- **Friction:** restarting a run needs two things only the harness can answer: the command that ends
  a run cleanly (Claude Code `/exit`, pi `/quit`), and whether the run is idle or mid-turn. Neither
  is on the listed surface. Design 0067 already reached past it for the input-line reader that
  hand-off notices need, without the slice saying so. The run-state half is partly answered outside
  the adapter: both Claude Code and pi report their own state with a terminal escape sequence (the
  Program Status Protocol, OSC 7501), which a terminal host can keep per pane, so the adapter only
  has to read state where the host cannot. Both are optional in fact: a harness Ward cannot read is
  simply never stopped by Ward.
- **Assumption made to keep moving:** the adapter gains an optional `exitLine` and an optional
  `busy(screen)` baseline; a harness the host reports no state for and the adapter cannot read is
  unsupported for restart and refused by name, as one without an input-line reader is never typed
  into.
- **Proposed revision:** name an optional **stop** capability beside the fixed four — end a run
  cleanly, only when the run is known to be idle, and never by signal — and say that a run's state
  is read from the run's own report where the host keeps one, and from the adapter otherwise.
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
  fifth operation; Ward ends a run only when it is idle, and waits only for a turn that is the
  requester's own.
- **Proposed revision:** under _Resume_, say that a running thread may be restarted — stopped
  cleanly and resumed through its handle — to change what runs it, and state the bound: never while
  a turn is in progress, except the turn that asked for it.
- **Status:** pending
