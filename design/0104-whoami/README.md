# 0104 — `ward whoami`: where the caller stands, in one read

> `ward whoami` says which session the caller's declaration names and whether the record, the
> machine and the harness run bear that out; its scope, floor and task; whether it is its floor's
> attending; the hand-offs waiting on it and the ones it sent that nobody picked up; and what to
> read before it works. One read replaces four the guidance asked a session to make.
>
> **Status:** built — awaiting review · **Started:** 2026-11-29

A session finds out what it is by assembly. It reads `WARD_AGENT` from its environment, asks
`ward session show` for the record, asks `ward task dispatches --to FLOOR --state pending` whether
anything waits, asks `ward task show` for its brief and worktree, and asks `ward context` what to
read on the way down. The installed guidance describes each step.
[0103](../0103-session-start-lessons/README.md) shows what happens to steps that are described: the
pending check is the one skipped, and it is the one whose skipping has left hand-offs unseen for
hours.

The first step has a quieter fault. `WARD_AGENT` is inherited: a child process, a second harness
started from an agent's shell, and a run whose conversation was cleared all carry the value of a
session that may not be theirs, and every later read takes it on trust. Nothing in the four reads
holds the declaration against anything.

This entry makes the assembly one verb, and makes the verb check what it is told.

## Serves intent

- [`intent/01-concepts/05-context-loading.md`](../../intent/01-concepts/05-context-loading.md) — a
  session learns its scope from its record, which its declared identity names: this is that reading,
  done once and in full, with the path its guidance loads along stated beside it.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — agents
  identify themselves by an ambient signal; this is the first verb that says whether the signal
  names what the caller thinks it does. And "what is waiting" becomes a query a session can make of
  its own floor in one step.
- [`intent/02-subsystems/02-messaging-coordination.md`](../../intent/02-subsystems/02-messaging-coordination.md)
  — the message flow is inspectable by an agent at any time: what was sent to its floor and what it
  sent that is still outstanding are in the answer, derived from the record.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§20**:
  a check that could not be made is reported as unverified, with why, never passed over. **§17**:
  every fact is derived at the read; nothing is stored.

## Scope

- **In:**
  - `ward whoami [--json]`, a read verb at the top level: no lock, no write, no forge, no host.
  - **Standing.** `human` when nothing is declared; `unrecorded` when the declaration names no
    session here (`WARD_AGENT=1`, an id from another workspace); `open` or `closed` for the session
    it names. All four are answers with exit 0: a caller asking who it is has not made an error by
    being nobody yet.
  - **Three checks**, each `verified`, a `mismatch`, or `unverified` with its reason: the record
    (the session exists and is open), the machine (the record's is this one), and the run (the
    record's handle is the harness run the caller stands in). A harness that names no run in the
    environment leaves the last unverified.
  - **What the session answers for:** its floor, with slug, color and emoji; whether it is the
    attending, and who is when it is not; the task it is responsible for or working, with the
    brief's path and standing and each worktree's path.
  - **Hand-offs.** `waiting`: pending ones on the floor a floor's session or the coordinator answers
    for. `sent`: pending ones a floor's session's floor sent, or that any other session sent itself.
    Oldest first.
  - **What to read:** every `AGENTS.md` from the root down to each of the task's worktrees, or to
    the floor's view when there is none, with a floor's `notes.md` beside its manifest.
  - **How the installed guidance stands:** said only when the root `AGENTS.md` is an untouched older
    default or is missing.
  - A restart withheld from the session on this machine ([0091](../0091-session-restart/README.md)).
  - For an unrecorded declaration made inside a harness run: the open sessions recorded with that
    run's handle, since one of them is very likely the caller.
- **Deferred:**
  - _Deriving the session from the working directory for a human._ A human in a task's worktree
    could be told the task. Safe to defer: `ward task show` already answers that with no address,
    and a human has no session to be told about.
  - _The run's live state in its host._ `ward session show` reads it; this verb does not, so that it
    never waits on a multiplexer. Safe to defer: a caller asking is, by asking, running.
  - _The rest of `ward doctor`._ Only the one finding keyed to a session is carried. Safe to defer:
    doctor is one call away and is about the workspace.
  - _Recording the handle a clear leaves behind._ The run check reports the mismatch and writes
    nothing. Safe to defer: the record is no worse than before, and the stale handle is now visible
    where it was silent (0103, left for the human).
- **Acceptance:**
  1. `bun test test/cli/whoami.test.ts`: a human and an unrecorded declaration are answered, not
     refused; an unrecorded declaration inside a recorded run is offered that run's sessions; an
     attending is shown what waits on its floor and what its floor sent, and a picked-up hand-off
     leaves both lists; a second general session is told who the attending is; the coordinator
     answers for floor 0; a task session gets its task, brief, worktree and the chain down to it,
     and is not shown its floor's outgoing hand-offs; a run that is not the recorded one, a missing
     run, another machine and a closed session each read as what they are; an older default is named
     and a workspace's own text is not remarked on.
  2. `ward whoami --json` validates against `ward schema whoami` in a live workspace
     (`test/cli/schema.test.ts`), answers alike spawned and in-process (`test/cli/parity.test.ts`),
     and is refused like every record read in a workspace this build is too old for
     (`test/cli/format-guard.test.ts`).
  3. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _Never a refusal._ The alternative was to exit non-zero for an unrecorded or closed declaration,
    as `ward session show` does for an id that names nothing; it is attractive because a script can
    branch on the exit. It lost because the caller most in need of this verb is the one whose
    declaration is wrong, and a refusal gives it one line where the answer gives it the run it
    stands in, the sessions that run is recorded on, and the command that records one. A script
    branches on `standing`. The cost is that exit 0 no longer means "you are a recorded session".
  - _The run check is the harness's own id against the recorded handle._ The alternative was to
    trust `WARD_AGENT`, as every verb has; the declaration is cheap and usually right. It lost on
    one measurement: a harness mints a new run id when its conversation is cleared, the environment
    of everything it starts follows, and the record keeps the old handle — after which a resume
    restores a conversation the session left behind. The check costs nothing where the harness names
    its run and says `unverified` where it does not.
  - _A task session is not shown its floor's hand-offs._ The alternative was the rule `--mine`
    applies, a floor's hand-offs for anyone on the floor. It lost because a task session answers for
    its task: a list of what else arrived on the floor is an invitation to wander. A floor's own
    sessions and the coordinator are the ones who take hand-offs up, so they are the ones shown
    them.
  - _Plain name, top level._ `whoami` is the word a caller already reaches for, and the shell
    contract allows the prevailing convention where one exists, as it does for `doctor`. A name from
    the hospital is among the choices 0103 leaves open; a rename touches the command's name and its
    schema key.
  - _Rows that would say "none" are left out._ The answer is read at the start of a session (0106),
    so every row costs context each time. A session with nothing waiting and nothing sent gets four
    or five lines.
- **Layout:** the derivation is `src/workspace/whoami.ts`, a join over reads that already exist —
  the session listing, the attending rule, the dispatch standings, the brief, the worktree records,
  the context chain, the artifact lineage — and it introduces no rule of its own beyond which
  hand-offs a scope answers for. The text is `src/cli/whoami.ts`, pure over the report, so the same
  lines serve a human, an agent, and the harness that runs it for one.
- **Mechanisms:** one pass over the session records finds the declared session and the attending of
  its floor; one over the tasks resolves the address every other verb takes; one over the hand-offs
  fills both lists. The shape is `whoamiShape`, registered among the read verbs, so
  `ward schema whoami` states it.
