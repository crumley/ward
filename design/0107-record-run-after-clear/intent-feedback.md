# 0107 — Intent feedback

> Intent frictions found while building `The run a clear begins is recorded`.

## IF-001 — The harness handle is written as one per session, and a clear gives a session several

- **Slice:**
  [`02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md), _The
  harness handle_, and [`03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md),
  _Expose a harness handle_ and _Make the run's history locatable from the recorded handle_.
- **Friction:** both slices speak of _the_ handle: recorded once, ideally before the run exists, and
  then used to re-attach and to reflect. A harness that starts a new run for the same conversation
  partway through a session breaks that reading. Claude Code does this on `/clear`. The session's
  work now lies in more than one run's history, and the handle that re-attaches is the newest. The
  intent gives no word for a handle that changes, or for the runs a session held before.
- **Assumption made to keep moving:** a session's handle names the run to re-attach to, and it may
  move when the harness itself begins a new run inside one launched process. Every handle the
  session held stays on its record, because reflection reads all of the session's work and not only
  what followed the last clear. Ward moves the handle only on the harness's own report, from inside
  the run Ward launched, and never by inference.
- **Proposed revision:** add to _The harness handle_: _A harness may begin a new run for a session
  without a new launch (a cleared conversation, say). The handle then follows it, so re-attaching
  continues the conversation the human is in, and the session keeps each earlier handle, because its
  history is all of those runs. The handle moves only on the harness's own word, from the run Ward
  started; a run that merely carries the session's declaration never moves it._ In the harness
  contract, _locatable from the recorded handle_ becomes _from each handle the session has held_.
- **Status:** pending.
