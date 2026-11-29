# 0093 — The attending is chosen by how a session opened, not by what it named since

> A floor session is general, and so can be its floor's attending, when it was not opened working a
> task; naming a task later with `ward session task`, clearing it, or the task closing no longer
> takes that away. The hand-off report and the doctor note say "no attending" when that is what they
> mean.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28

[0089](../0089-floor-attending/README.md) made a floor's **attending** the earliest-opened open
floor session "that has never named a task", and chose "once a task session, always a task session"
so that a task ending could never move the attending under a run that did nothing. It paid for that
with a cost it named: a floor session from before 0089 that ever named a task can never be the
attending.

That cost landed on a real floor. A floor's only general session, opened as the floor's own, running
in window 1 of its host and reached by `wsa N`, had named a task for twenty minutes with
`ward session task` (0078) before 0089 refused that to an attending, and cleared it. Ever since, the
floor has had no attending: `ward session show` does not mark it,
`ward shell candidates
coordinators --floor N` answers nothing (so `wsa N` opens a second general
session beside it rather than joining it), every hand-off to the floor is typed to no one while the
report says the floor "has no open session" (it has one, and it is live), and `ward doctor` offers
`wsa N` as the remedy, which would open that second session. No record change can repair it without
hand-editing a trail, which the record forbids, so the rule itself must absorb the history.

This entry keeps 0089's stability and drops its cost by asking a different, earlier fact: how the
session was opened. **0089 is not superseded as a whole; its definition of a general session is,
here**, with the decision "Once a task session, always a task session" that defended it. Everything
else in 0089 — window 1, `wsa N`, the hand-off target, the refusal, `resume --all` ordering, per
machine, a moved session judged as new — stands unchanged and simply reads the new definition.

## Serves intent

- [`scopes-and-personas`](../../intent/01-concepts/01-scopes-and-personas.md): the session opened to
  answer for the floor is the one that keeps answering for it; a stretch of task work it did before
  the attending existed does not cost the floor its attending.
- [`human-shell`](../../intent/02-subsystems/07-human-shell.md): `wsa N` joins the floor's own
  session the human has been using, rather than opening a second one beside it.
- [`messaging-coordination`](../../intent/02-subsystems/02-messaging-coordination.md): a hand-off is
  typed to the session responsible for the floor, and a hand-off that reaches no one says why in the
  system's own terms.
- [`principles`](../../intent/00-foundation/01-principles.md): **§6**, the attending is still a pure
  function of the records; **§16**, still derived and stored nowhere, so the fix needs no record
  change and no migration.

## Scope

- **In:**
  - **The definition** (`src/agent/placement.ts`). A floor session is _general_ unless it was
    **opened working a task**: its open wrote a `task-named` event stamped with the opening instant
    (`openedAt`), which is what `--task`, `--new-task`, and `ward session move --task` write
    (`openedRecord` in `src/workspace/sessions.ts`). A later `task-named` (`ward session task`, a
    floor rename's or renumber's fresh naming) or `task-cleared` never changes it. The attending is
    the earliest-opened open general session on the machine, as before.
  - **The hand-off report.** When a hand-off is typed to no one, `ward task dispatch` says which:
    `floor N has no open session` when there is none on this machine, and
    `floor N has no attending
    — IDS is/are open there, none its general session … Open one: wsa N`
    when there are open sessions and none is the attending. An attending that could not be typed to
    was already its own `not told` line; it now names the session as the floor's attending.
  - **The doctor note.** Unchanged in when it fires; its words now say why: above floor 0, each
    session in the host was opened working a task, so `wsa N` (which opens a general session) is the
    right remedy.
  - **The manifest.** The root `AGENTS.md` template's attending sentence reads "the floor's
    earliest-opened open session that was not opened working a task"; the outgoing default joins the
    lineage.
- **Deferred:**
  - _Telling an attending that holds a task apart in the window label._ Under this rule an attending
    can be working a task it named before it became the attending (see the decision below); its
    window reads as that task, by 0078. Safe to defer because it is visible in `status` and
    `session
    show` (`attending · working …`), the case needs a second general session to name a
    task while the first closes, and the label rule is 0061's.
- **Acceptance:**
  1. The derivation table (`test/agent/attending.test.ts`): opened with a task, however early, is
     not the attending; opened with a task and cleared, still not; opened general, named a task
     later and cleared, is the attending when earliest; opened general and still working a task it
     named later, is the attending once the earlier one closes; only task sessions, none.
  2. Through the CLI (`test/cli/session-task.test.ts`): the live floor's history reproduced — a
     second general session names a task, the first closes, the name is cleared — reads
     `attending: true` throughout, is refused a new task as any attending is, is not displaced by a
     later general session, and a session opened with `--task` and cleared never becomes it.
  3. The floor feed for `wsa N` answers that session (`test/cli/shell-floor-attending.test.ts`).
  4. `ward task dispatch` reads "no attending" with open task sessions and none general, "no open
     session" with none, and names the attending in its `not told` line
     (`test/cli/dispatch.test.ts`).
  5. Doctor gives the live floor's state a clean bill, and the task-windows-only note says each was
     opened working a task (`test/agent/host-findings.test.ts`).
  6. Run read-only against a workspace in the live state with this build:
     `ward session show ID
     --json` reads `attending: true`,
     `ward shell candidates coordinators --floor N` answers it, `ward doctor` drops the "no
     attending" note, `ward session resume --all --floor N` marks it attending, and the hand-off
     target for the floor is it — with no record touched.
  7. `mise run check` passes.

## Design

- **Decisions:** no ADR. Entry-local choices:
  - **General by how it opened, not by what it names now.** The rule nearest to 0089's words was
    "the earliest-opened open floor session that names no task _now_" (a cleared name does not
    disqualify). It was attractive because it reads like the old sentence with one word changed, and
    it would also recover the live floor. It lost on stability: it makes eligibility move with every
    `session task` and `--clear`. A session opened with `--task` long before today's attending, its
    task done and cleared, would become the earliest general session and take window 1, the
    hand-offs, and `wsa N` from the attending under a human using it; and a second general session
    clearing its name would do the same. Whether a session was opened working a task is a fact fixed
    at the open, so under this rule the attending changes only when sessions open and close — the
    property 0089 wanted, now without the cost it paid for it. The cost of this choice: an attending
    can hold a task. A second general session may name a task (only the attending is refused), and
    if the attending then closes, that session becomes the attending with its task in hand: window 1
    reads as the task, and hand-offs are typed to it. It can clear the task, and is refused a new
    one.
  - **Not "never named" with an exception for history before the refusal.** Excusing only namings
    made before 0089's refusal existed would recover the live floor and keep every other case as
    0089 had it. It lost because it makes the rule depend on a Ward version, which the record does
    not hold per event, and leaves a rule that reads differently for two identical trails.
  - **"Opened with a task" read from the trail, not a new field.** A recorded flag on the open would
    be one read, but it needs a format level and a migration for records that already exist, and the
    trail already says it: the open writes `task-named` at `openedAt` itself, and nothing else
    writes a naming at that instant. Derived, the live record qualifies as it stands. The cost: the
    discriminator is an equality of two timestamps, so a future open path that names its task in a
    second write must stamp it with `openedAt` too, or it would read as general.
  - **A task closing changes nothing.** A session opened general whose named task closes stays
    general and, if it is the earliest, is the attending — as it already was while the task was
    open. A session opened with a task stays a task session when its task closes. Neither moves the
    attending.
  - **The refusal stays.** `ward session task` on the attending is still refused. It no longer
    protects the attending's status (naming could not take it away now), but it keeps the floor's
    window 1 the floor's own conversation, which is what 0089 refused it for.
  - **Three ways a hand-off reaches no one, three messages.** "No open session", "no attending", and
    an attending that is not running are different states with different remedies (nothing to do;
    `wsa N`; `wsa N` re-creates the run). The report already listed the last per session; the first
    two now read from the records (`untypedReason` in `src/agent/nudge.ts`) instead of from an empty
    nudge list, which could not tell them apart. JSON is unchanged: an empty `nudges` list still
    means none was attempted.
- **Layout:** the definition is `openedWithTask` and `isGeneralFloorSession` in
  `src/agent/placement.ts`; every reader of the attending (`attendingOf`, `isAttending`: placement,
  the name refresh's lead, `resume --all`, status, `session show`, the floor feed, the nudge, the
  doctor note) reads it through them and changed not at all.
- **Mechanisms:**
  - _The live floor, once this build is installed._ Nothing is rewritten. The next read marks the
    session attending; `wsa N` joins it; the next hand-off is typed to it. Its window already stands
    first in its host; if it did not, the next placement or attach would move it there (0089's
    refresh).
  - _`wsa N` on a floor in the old state, before this build._ The floor feed answers nothing, so
    `wsa N` opens a second general session detached and joins it; that new session then became the
    attending under 0089. Under this rule the older session is the attending again, so a second
    general session opened that way stops being the attending once this build is installed; it is an
    ordinary second general session, closed when no longer wanted.

## Open questions

- **Should an attending be able to hold a task?** The rejected alternative ("names no task now",
  restricted to sessions opened general) would leave a floor with no attending while its earliest
  general session works a task, rather than make that session the attending with its task in hand;
  `wsa N` would then open another, which the first would displace again when it cleared its task.
  This entry chose the stable reading. The other is defensible if a task-holding attending turns out
  to be confusing in practice.
