# 0106 — A launched session is shown `ward whoami` at its start

> A session Ward launches in Claude Code is passed one command to run when it starts, when it
> resumes, and after a clear or a compaction: `ward whoami --at-start`. What it prints — where the
> session stands, in under a kilobyte — is in front of the agent at the moments it has nothing else
> to go on. It is passed with the launch, touches no file of the user's, and one key turns it off.
>
> **Status:** built — awaiting review · **Started:** 2026-11-29

[0104](../0104-whoami/README.md) made "where do I stand" one verb, and the installed guidance asks
every session to run it. That is the baseline, and it has the weakness every instruction in a
guidance file has: it is carried out when the agent thinks to. The step it replaces — asking what
waits on the floor at every start and resume — was already in the guidance and was the step skipped
([0103](../0103-session-start-lessons/README.md)).

A harness can close that gap where it lets a tool run a command at a session's boundaries and shows
the agent the output. Claude Code does, and Ward starts Claude Code itself, with an argument list it
already composes. So the command can travel with the launch. This entry builds that for the harness
that has it, behind the baseline that needs nothing, which is the shape the design rules ask of a
mechanism the intent leaves open: a universal technique, an environment-specific alternate, and a
seam that holds both.

[0029](../0029-launched-sessions/README.md) is not superseded as a whole; one sentence of it is,
here. It was built so that recording a run's id cost the agent nothing, and that still holds: the
handle is assigned before the process exists and nothing is asked of the agent. What no longer holds
is that nothing of Ward's enters a launched run's context. What enters is not bookkeeping for Ward's
benefit but the session's own standing, for the agent's — and whether that is on by default is among
what 0103 leaves for the human.

## Serves intent

- [`intent/01-concepts/05-context-loading.md`](../../intent/01-concepts/05-context-loading.md) —
  current status belongs in the mutable tail, behind the stable prefix. The statement arrives as a
  message after the first turn, measured, and the cached prefix is the same for every session.
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  what a harness can do at a session boundary stays behind the adapter, as one optional field of
  what Ward hands it; an adapter whose harness cannot do it ignores the field, and nothing depends
  on it.
- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md)
  — a resume turns an open session back into a running one, and the run that comes back is told what
  changed while it was not there.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§12**:
  the statement is bounded and priced. **§19**: a baseline and an alternate behind one contract.
  **§20**: when it will not happen, `ward doctor` says so and why.

## Scope

- **In:**
  - `ward whoami --at-start`: the answer `ward whoami` gives, under one line that says what it is
    and names the two verbs that say more. It prints only when the declared session is recorded; for
    any other caller, and on any failure of its own, it prints nothing and exits 0. It is not
    recorded as usage: the harness asked, not the agent.
  - The launch, the resume and the restart of a session pass the adapter an at-start command. The
    Claude Code adapter carries it as a `SessionStart` hook, with no matcher and a five-second
    timeout, inside the one `--settings` value Ward passes — the same value that carries a named
    run's title setting.
  - `whoami.atStart` in the global configuration, `true` unless set: `false` passes no command.
  - `ward doctor` gains `whoami at start`: on; off by preference; not passed to the configured
    harness; or defeated by a `--settings` in `agent.args`, as a warning.
  - A row of `whoami` names at most four hand-offs and counts the rest.
  - The installed guidance names `ward whoami`, says a launched session is shown it and when, and
    names `ward guide`. The outgoing default joins the lineage, so an untouched workspace is brought
    forward by its next upgrade.
- **Deferred:**
  - _The second harness._ It has no hooks; it can load an extension per launch whose session events
    add a message. Safe to defer: its sessions have the baseline, and doctor says the alternate is
    not passed.
  - _Sessions Ward did not launch._ A task session a human or a parent agent started is passed
    nothing. Safe to defer: the guidance tells it to run the verb, which is all a launched session
    had until now.
  - _Recording the run id a clear leaves behind_, _a workspace-level key_, and _merging a human's
    own `--settings`_: each is set out, with its options, in 0103. Safe to defer: the first is
    reported by `whoami`'s run check, the second by nobody having asked, the third by doctor's
    warning.
  - _Saying the loaded guidance is older than the file._ Not knowable from outside the run (0105).
- **Acceptance:**
  1. `bun test test/agent/harness.test.ts`: an at-start command becomes a `SessionStart` hook in the
     single `--settings` a run is passed, beside the title setting when the run is named and alone
     when it is not; a resume is passed it again; without one the argv is what it was.
  2. `bun test test/agent/launch.test.ts test/agent/floor-sessions.test.ts`: a launch and a resume
     through the CLI carry it by default, and `whoami.atStart: false` leaves the name and the title
     setting alone.
  3. `bun test test/cli/whoami.test.ts`: `--at-start` is the plain answer under the lead line and
     under 700 bytes; it is silent, with exit 0, for a caller with no declaration, an unrecorded
     one, an id from elsewhere, outside any workspace, and in a workspace this build cannot read; it
     leaves no usage row where plain `whoami` leaves one; six waiting hand-offs are four named and a
     count.
  4. `bun test test/agent/doctor.test.ts`: the finding is `ok` by default, `info` when off and for
     the second harness, and `warn` when `agent.args` carries `--settings`, without making the
     workspace unhealthy.
  5. `bun test test/workspace/lineage.test.ts`: the outgoing guidance is a known default and the new
     one is pinned.
  6. By hand, against real Claude Code 2.1.332 under a scratch configuration, started by
     `ward session open --floor N --detach` on a private tmux server: the first request carries the
     statement; the first request after `/compact` carries it again; after `/clear` it carries it
     with the run check reading as a mismatch; a `ward session resume` with nothing changed adds
     nothing, and one after a hand-off arrived adds the statement with that hand-off in it.
  7. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _Passed with the launch, never installed._ The alternative is an entry in the harness's own
    settings, which is how a tool reaches sessions it did not start. It lost twice over: it writes a
    file Ward does not own, and it runs in every session on the machine, where a declaration
    inherited through a shell would put one session's standing in front of another. Ward composes
    the argument list of every run it starts and of every resume, so the command rides there. The
    cost is that a session started by hand gets nothing but the guidance.
  - _One `--settings`, holding everything Ward passes._ A second flag beside the existing one would
    have left the title setting's tests untouched. Measured: Claude Code reads only the last
    `--settings` on its command line, and drops any before it whole. Two flags would have silently
    lost whichever came first. The same measurement means a `--settings` a human puts in
    `agent.args` replaces Ward's, which was already true of the title setting and is now said by
    doctor.
  - _The statement is `whoami`'s own answer, and one line._ The alternative was text written for the
    occasion: what Ward is, what its verbs do, what to do first. A session in a Ward workspace has
    the installed guidance loaded before this arrives, so a second account would be a copy that
    drifts, and an instruction given here and there is given twice. Where an instruction in such a
    statement has been watched it was not followed, and it contradicted the guide beside it
    ([prior art](../0103-session-start-lessons/prior-art.md)). The lead line names two verbs and
    asks for nothing.
  - _Silent for a caller the record cannot vouch for._ Plain `whoami` answers an unrecorded
    declaration, because the caller asked. At a session's start nobody asked: a run that inherited a
    declaration naming nothing here is not a Ward session, and telling it how to become one would be
    exactly the message-in-every-session this entry declines.
  - _The guard is in the command as well as the verb._ `ward whoami --at-start 2>/dev/null || true`
    looks redundant beside a verb that never fails. It is not: measured, a command that cannot be
    found exits 127 and shows the human a failure line in their transcript, and the verb cannot
    guard against its own absence.
  - _A global key, not a key in the workspace's `agent:` block._ The block is the natural home, on
    both axes. It is also part of the workspace record's shape, and a key there needs a format
    level. A preference about what a human wants put in front of their agents is the global axis's
    to hold in any case.
  - _No matcher._ A hook can be limited to some sources. Every source is a moment the context was
    just built or rebuilt, and on resume the harness itself declines to repeat a statement the
    conversation already holds — measured — so the cost of firing everywhere is paid only where
    something changed.
- **Layout:** `src/agent/at-start.ts` owns the command and the preference: Ward-shaped, and outside
  the adapters, like the session id the adapters are handed. The seam gains one optional field,
  `atStart`, on what Ward hands an adapter to start a run, and one optional argument to a resume.
  `src/harness/claude.ts` owns how Claude Code is told — `claudeSettings` composes the one value —
  and the timeout, which is the harness's unit. The second adapter is untouched.
- **Mechanisms:** the hook's command runs in the run's own environment, where `WARD_AGENT` is the
  session Ward launched and the harness's run id is current, so the statement is verified by the
  time it is printed and the run check catches a clear. The harness shows the agent a command's
  standard output only when it exits 0, cancels it at the timeout, and holds the first message until
  it returns; `ward whoami` answers in under 0.2 s in a workspace of several hundred records.
