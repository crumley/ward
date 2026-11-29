# 0100 — A hand-off that waits is said where people already look

> `ward doctor` names each floor's hand-offs that no session has picked up, as a warning once the
> oldest has waited a day, and every listing of a pending hand-off says how long it has waited. A
> hand-off that reached no running attending is no longer silent.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28

A hand-off ([0067](../0067-floor-dispatch/README.md)) is recorded first and announced second: the
nudge types one line into the receiving floor's attending
([0089](../0089-floor-attending/README.md)) when that run is live in a host Ward can reach. When it
is not, because no attending is open, its run has exited, it runs in a foreground terminal or on
another machine, or its input line is not ready, the hand-off waits in the record. From then on it
shows as `[pending]` on two rows of `ward status`, in `ward task dispatches`, and on stderr at the
next `ward session open --floor N` or `resume` of that floor. Each of those has to be asked. None of
them says whether the work has waited five minutes or two days. A working workspace has had two
hand-offs to one floor wait unseen through an afternoon, because the floor's attending was not
recognised and nothing raised them.

Ward has no daemon and starts nothing between invocations, so a nudge can only happen inside a verb
someone runs. The honest places are the ones that already describe the record's loose ends to a
human or an agent: `ward doctor`, and the age on each listing that already names the hand-off.

## Serves intent

- [`intent/02-subsystems/02-messaging-coordination.md`](../../intent/02-subsystems/02-messaging-coordination.md)
  — recorded first: live delivery is an optimization, and a message that live delivery missed is
  still found from the record, at a place where someone looks.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§20**:
  how long work has waited is part of what is true about it, and a check that knows it says it.
  **§17**: the age is derived from the recorded `sentAt` and stored nowhere.

## Scope

- **In:**
  - `ward doctor` gains a `hand-offs` check, with one finding per floor that holds pending
    hand-offs. Each finding goes on the floor the task stands on now. It names the hand-offs oldest
    first with their ages, the read that lists them, and the open that picks the oldest up. The
    finding is `info`, and `warn` once the oldest has waited 24 hours. With nothing waiting there is
    no finding.
  - A pending hand-off waiting an hour or more reads `pending for 26h` (hours below two days, days
    after) wherever its state is rendered: both rows of `ward status`, `ward task dispatches`
    (`--mine` included), and `ward task show`. Below an hour it reads `pending`, as before.
  - Nothing is recorded, and no JSON shape changes. The age is a rendering of `sentAt`, which every
    `--json` read already carries.
- **Deferred:**
  - _Typing the waiting hand-offs into an attending when its run starts or resumes._ This would be
    the most direct nudge, since it reaches the agent that should act. A run that is starting shows
    no input line Ward can read, so the line would have to wait for one, and Ward does not wait
    between invocations. A harness's starting prompt is the other route, and 0067 deferred it (its
    IF-005). Safe to defer: the floor's session is still told at the door on stderr, and the
    workspace manifest tells it to ask.
  - _A note in the next hand-off to the same floor._ Its typed line could count the hand-offs still
    waiting there. Safe to defer: that line and its report are being reworked separately, and doctor
    already says the same thing to whoever asks.
  - _A configurable threshold._ A day is the one point where "not seen yet" becomes "missed", and a
    setting for it would be configuration with no second use. Safe to defer: the age is shown from
    an hour, so a reader judges sooner cases for themself.
- **Acceptance:**
  1. `bun test test/workspace/dispatch.test.ts`: `waitedFor` says nothing below an hour, then hours,
     then days from 48 hours, and nothing for an unreadable time. With hand-offs to two floors, one
     of them picked up, `waitingHandOffs` returns each floor's pending ones oldest first, overdue
     only past a day. `runDoctor` gives exactly one `info` finding and one `warn` finding with the
     messages above, and none once every hand-off is picked up.
  2. `bun test test/cli/dispatch.test.ts`: the existing renderings of a fresh hand-off still read
     `[pending]`.
  3. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _Doctor, not `ward status`, raises it._ `ward status` already lists every pending hand-off
    twice, and a third line there would add bulk without adding urgency. Doctor is where Ward
    reports what is loose in the record, ranks it by severity, and gives each finding its remedy. It
    is also what a coordinator and a human run when something seems stuck. The cost is that doctor
    must be asked, but every remaining surface also shows the age, which makes a long wait visible
    to anyone already looking at the row.
  - _Pending is enough; the attending's state is not consulted._ The finding could have been held
    back while the receiving floor's attending is running, on the theory that the line was typed. It
    lost because a typed line is not a pick-up (0067): a running attending that saw the line and did
    not open the task's session has still not taken the work, and reading the host would make
    doctor's answer depend on tmux for a question the record answers alone.
  - _The age from an hour up._ A minute-level age would change every listing's text on every read
    and turn each test of a fresh hand-off into one that races the clock. Under an hour, `pending`
    already says what there is to say.
- **Layout:** `waitedFor`, `waitingHandOffs` and the threshold sit with the other derived reads in
  `src/workspace/dispatch.ts`. Doctor's finding is in `src/workspace/doctor.ts` beside the record's
  other loose-end checks, and the rendering is in `renderDispatchState`.
- **Mechanisms:** one pass over `readDispatches`, grouped by the floor the task stands on now
  ([0082](../0082-task-move/README.md)), which is the floor that has the work to do.
