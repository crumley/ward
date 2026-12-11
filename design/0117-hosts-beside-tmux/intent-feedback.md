# 0117 — Intent feedback

## IF-001 — A host may keep the run's own report of its state

**Status:** pending

**Slice:**
[`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md),
_Constraints any design must honor_.

**What building found.** The multiplexer slice promises start, keep-alive, attach, observe and the
mapping of a record to a live session, and says nothing about the run's state. Yet whether a run is
busy is now something Ward acts on (restart refuses a busy run,
[0091](../0091-session-restart/README.md)), and it is a property some hosts keep and others cannot:
Rex keeps each program's own OSC 7501 report per terminal, while tmux 3.8 and herdr 0.9.5 keep none
([README](README.md), _Busy status_). Which host to build next turns on that difference, and nothing
in intent says it matters.

**Assumption made to keep moving.** A host's report of the run's state, where it keeps one, is
preferred over any reading of the screen; a host that keeps none is still a complete host, and Ward
falls back to the screen.

**Proposed revision.** Add to the slice's constraints: _A host may report what the run says of its
own state; where it does, that report is read before any inference from what the run draws, and is
trusted only while it belongs to the run now in the window. Why: a run's own word is the one signal
that does not depend on how it draws itself, and a report left behind by an exited program must
never authorize acting on its successor._ Record the screen as the baseline under §19.

## IF-002 — A host that resumes programs itself must not resume Ward's runs

**Status:** declined — superseded by [0121](../0121-rex-host-replanned/intent-feedback.md)'s IF-001:
a host may bring a run back, and Ward adopts it (ruled 2026-12-10)

**Slice:**
[`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md),
_The live host is a cache over the record_.

**What building found.** Both candidate hosts can bring a program back after their own restart
without Ward: pi tells the terminal its resume command (OSC 7577) and Rex runs it when a rule trusts
it; herdr's agent reports carry a `resume_argv` it runs after a restart ([README](README.md), _Rex
and herdr against the seam_). A run started that way has no `resumed` event, misses the environment
Ward gives each launch, and may stand in a window Ward does not know, while a bulk resume
(`ward session resume --all --go`) would start the same conversation a second time.

**Assumption made to keep moving.** Ward's hosted runs are brought back by Ward alone, from the
record; a host's own resume is left off for them.

**Proposed revision.** Add under the cache constraint: _Bringing a run back after a restart is the
record's act: a host's own ability to restart programs is not used for Ward's runs, and where a host
does it anyway, the result is a stray to report, never a session to adopt. Why: a run the record did
not start is one the record cannot vouch for, and two resumes of one conversation fork it._
