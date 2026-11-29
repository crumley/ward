# 0106 — Intent feedback

> Intent frictions found while building `A launched session is shown ward whoami at its start`.

## IF-001 — The harness contract has no word for what a harness can do at a session's boundaries

- **Slice:** [`03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md), _Constraints
  any design must honor_, beside the optional fork and the optional usage report.
- **Friction:** the contract's surface is start, handle, resume and locate, with two optional
  capabilities. A harness that can run a command when a session starts, resumes, or has its context
  rebuilt, and show the agent what the command printed, is a third: present in one harness Ward runs
  and absent in the other. The build needed somewhere to put it and found no clause, so the
  adapter's start request grew a field on the build's own authority.
- **Assumption made to keep moving:** it is an optional capability in the sense the other two are.
  Ward offers it where the harness has it, the baseline that needs no harness support (a verb the
  guidance names) must stand without it, and nothing may depend on it having run.
- **Proposed revision:** add a constraint: _**Optionally tell a session where it stands at its
  boundaries.** Where a harness can run a command at a session's start, on resume, and when its
  context is rebuilt, Ward may use it to put the session's own standing in front of the agent; where
  it cannot, the session asks for itself, and nothing may depend on the harness having done it. The
  command is passed with the run, never installed in the harness's own configuration._ _Why:_ what a
  session most needs after a compaction is what it can least be relied on to remember to ask for,
  and a harness's own configuration belongs to the human.
- **Status:** pending.

## IF-002 — Context loading does not say how current status reaches a session, or that it may be repeated

- **Slice:** [`05-context-loading.md`](../../intent/01-concepts/05-context-loading.md), _Evolving
  context lives in a mutable tail behind the stable prefix_, and the sentence that no level is
  reached by a pointer, a variable, or a file named for one harness.
- **Friction:** the slice names "current status" as mutable-tail content and says a session learns
  its scope from its own record, but says nothing of how the status gets into the tail, and nothing
  of a context that is rebuilt mid-session. A statement computed per session and delivered through
  one harness's mechanism sits close to what the slice rules out for guidance: something reached
  through a harness-specific route. It is not guidance, and the slice does not draw that line.
- **Assumption made to keep moving:** the rule against harness-specific routes governs _guidance_,
  the stable levels every session must find under any harness. A session's own standing is status,
  belongs to the tail, and may be delivered by a harness as a convenience over the session asking —
  provided the asking is always possible and says the same thing.
- **Proposed revision:** add to the mutable-tail section: _A session's own standing — the record it
  is, what waits on it — is status, not guidance. It is derived from the record on request, and a
  harness may be used to put it in front of a session at its start and whenever its context is
  rebuilt. That delivery is a convenience and is never the only way: the same answer is one verb
  away under every harness, and no level's guidance is ever delivered this way._ Note in the same
  place that a rebuilt context (a compaction, a clear) is a second start as far as status is
  concerned.
- **Status:** pending.
