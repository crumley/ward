# 0113 — Reflection due: one rule, three surfaces, a cadence in the record

> A floor is due a reflection when enough closed tasks wait on one or the oldest has waited long
> enough; `ward doctor`, `ward status` and `ward task close` all ask one function, and the cadence
> is set in the workspace record with a per-floor override, behind format level 7.
>
> **Status:** built — awaiting review · **Started:** 2026-12-01

[0069](../0069-floor-reflection/README.md) gave `ward status` and `ward task close` a hint: a floor
with five or more closed tasks no landed reflection has covered says so. The number was a constant,
there was no rule for time, and `ward doctor` said nothing. Two surfaces asked two different
questions, too: the close line was quiet while the floor's reflection was open, and the status row
was not. A floor that closes one task a month never reached five, so its oldest unread work aged
past the point where its sessions could still be recalled, and nothing said so.

This entry makes being due one answer. A floor is due when the count of its uncovered closed tasks
reaches a number, or the oldest of them closed more than a number of days ago. Doctor gains a
finding for it, and the status row and the close line say exactly what the finding says. The two
numbers are configuration: defaults for the workspace, and an override per floor, both kept in the
record because the cadence is about the floors and travels with them.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — _cadence reflection_ gets a trigger: Ward says when a floor's finished work is due a reflection,
  by count and by age, and the human starts it. Reflection stays asynchronous and non-blocking.
- [`intent/01-concepts/06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md)
  — doctor reports a state of the record that needs attention without calling the workspace broken;
  and _version skew_: the new block waits behind a format level, so an older Ward refuses rather
  than dropping it.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) —
  configuration resolves per key from the narrower level to the broader, and a declared agent reads
  the same answer as structure (`--json`, `ward schema`).
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§16**:
  the cadence is recorded once, at the level that set it, and whether a floor is due is derived from
  the record each time it is asked.

## Scope

- **In:**
  - **The rule.** A floor is due when its uncovered closed tasks number at least `tasks`, or the
    oldest of them closed more than `days` days before now. Age is read from the task's recorded
    `closedAt`. A rule set to `off` never fires; both off is the reminder turned off. Defaults:
    `tasks` 5, `days` 14.
  - **Nothing is said** for a closed floor, a floor whose cadence is off, or a floor whose
    reflection is open.
  - **The record.** A `cadence:` block with a `reflection:` sub-block (`tasks`, `days`), on the
    workspace record (the defaults every floor inherits) and on a floor's record (that floor's
    override). Each key is a whole number from 1 or `off`; an absent key is inherited.
  - **The verb.** `ward reflection cadence [--floor FLOOR] [--tasks V] [--days V] [--off] [--json]`.
    With no rule named it shows that level's cadence and where each key came from. With one it
    writes that level and commits. `V` is a number, `off`, or `default` (drop the key at this
    level). `--off` sets both rules off. A level left with no keys loses its block. A closed floor
    is refused. Registered in `ward schema` as `reflection cadence`.
  - **Doctor.** One `warn` finding per due floor, check `reflection due`, naming the count, the age
    when the time rule fired, the cadence, and `ward reflection packet FLOOR`. It never makes the
    workspace unhealthy.
  - **Status and close.** The floor's status row says `N closed tasks unreflected`, adding
    `, oldest D days` when the time rule fired. The close line says
    `floor N has … no reflection has covered[, the oldest closed D days ago] — see: …`. Under
    `--json` both carry the same object (`reflectionDue` on the status project, `reflection` on the
    close report): the floor, the count, the reasons, the oldest close and its age, the cadence with
    each key's source, and the command.
  - **Format level 7.** Its `needs` recognises a workspace or floor record that carries `cadence`.
  - A row in `ward guide terms` for the verb.
- **Deferred:**
  - _A per-machine layer._ The cadence lives only in the record. Safe to defer because the cadence
    is a fact about the floor, the same on every machine that shares it; a machine-level key would
    let two machines disagree about whether the same floor is due, which is the disagreement this
    entry removes.
  - _A reminder anywhere else._ Ward runs nothing between invocations, so nothing pushes the
    reminder; it is said where a human or agent already looks. Safe to defer: the three surfaces are
    the ones read at the moments that matter (a check-up, a glance, a close).
  - _Settings for other routines._ The block has room for them (see _Decisions_); this entry defines
    only `reflection`.
- **Acceptance:**
  1. `bun test test/workspace/cadence.test.ts`: each rule alone, both, neither, the boundary at
     exactly `days`, a task with no recorded close, each rule off and both off; resolution per key
     with the floor over the workspace over the default; and below level 7 the old rule whatever is
     recorded.
  2. `bun test test/cli/reflection-due.test.ts`: at a fixed moment, doctor, the status report and
     the close hint name the same floors for the same reasons, across neither, count, age, both,
     override, off at each level, a closed floor and an open reflection; the finding is a `warn` and
     leaves `healthy` as it was; the CLI words the time rule on the close line and the status row
     and carries it under `--json`; the verb shows, sets, reports `unchanged`, writes `off`, drops
     keys and blocks with `default`, and refuses bad values, `--off` with a rule, an unknown floor
     and a closed one; a workspace at format 6 refuses the write, keeps the old rule on all three
     surfaces with no doctor finding, and after `ward workspace upgrade` applies the new one.
  3. `bun test test/store/format.test.ts` with the shapes re-pinned, and
     `test/cli/format-guard.test.ts` with the verb in `REFUSED`.
  4. `bun test test/cli/reflection.test.ts`: the close hint's existing case, with the richer
     `--json` object.
  5. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _One function, worded three ways._ `reflectionDue` in `src/workspace/reflection.ts` returns the
    verdict for one floor; `reflectionsDue` maps it over every floor for doctor; `reflectionHint` is
    it for the floor of a closed task. Each surface only formats the answer. The alternative was
    keeping the status row on its own threshold check, as 0069 had it: it was a line shorter, and it
    is how the row came to disagree with the close line about an open reflection. Every surface now
    goes quiet while the floor's reflection is open, the status row included; that is the one
    visible change for a workspace below level 7.
  - _The cadence in the record, not in a machine's config._ The agent block shows both layers are
    possible ([0028](../0028-agent-configuration/README.md)). The record won because whether a floor
    is due must read the same on every machine sharing it; a global key would make it a property of
    the reader. The cost is a format level and a verb, where a config key needed neither.
  - _A `cadence:` block with one sub-block per routine._ A flat `reflection:` block on the record
    was shorter. It lost because a second routine with a cadence would add a second top-level block,
    and each new block on the workspace record is one more key an older Ward drops. Under
    `cadence:`, a routine adds its own sub-block (`cadence.dream`, say) beside `reflection` with its
    own keys, and its own level recognises its sub-block, so the newest level that applies still
    wins. The verb follows the same split: `ward <routine> cadence`, one per routine, the same flags
    pattern (`N|off|default`, `--off`, `--floor`).
  - _Off is a value, `default` is a flag word._ `off` is written in the record as the string
    `"off"`, so turning a rule off at a floor survives whatever the workspace says. Unsetting is not
    written at all: the key is dropped, since absence already means "inherited". A `null` or a
    `default` value in the record would be a second spelling of absence. Both rules off is the
    reminder off; there is no separate switch, because a switch beside two rules can contradict
    them.
  - _Per key, not per block._ A floor that sets `tasks` keeps inheriting `days`. Whole-block
    override was simpler to explain, and it would make setting one rule silently restate the other
    at its default.
  - _Below level 7, the old rule, everywhere._ A newer Ward could have applied the new defaults to a
    workspace not yet raised, since the defaults need no new shape. It does not, because two
    machines sharing that workspace, one with this Ward and one without, would then disagree about
    the same floor. Until the upgrade the rule is a count of five, no time rule and no doctor
    finding, and the cadence verb's read says so (`from: format`). Writing a cadence there is
    refused by the store's level check, naming `ward workspace upgrade`.
  - _Older than `days`, strictly; a count of at least `tasks`._ The count rule keeps 0069's "five or
    more". The age rule fires once the oldest task is more than `days` old, so a task closed exactly
    fourteen days ago is not yet due. The age is shown in whole days.
  - _Time is a parameter._ `judgeReflection` takes `now`; `reflectionDue`, `statusReport` (an
    option) and `runDoctor` pass it through and default to the clock. The tests fix it, as
    `waitingHandOffs` does for hand-offs ([0100](../0100-hand-off-waiting/README.md)).
- **Layout:** `src/workspace/cadence.ts` holds the defaults, the level, resolution, the pure rule
  (`judgeReflection`), and the verb's read and write. The schemas are in `src/store/types.ts` beside
  the records that carry them. `src/workspace/reflection.ts` joins the rule to the cursor
  (`reflectionDue`), because only it knows which closed tasks are uncovered. Doctor, status and the
  CLI import the answer and word it.
- **Mechanisms:**
  - `readCadenceContext` reads the workspace's level and its defaults once; status and doctor pass
    it to every floor's `reflectionDue`, which then reads the floor's own override from the project
    record it already has.
  - The write takes the store lock, rewrites only the routine's sub-block, keeps any other routine's
    keys, drops an empty block, and commits `Set … reflection cadence: …` with only that record's
    path. A write that changes nothing is `unchanged` and makes no commit.
  - The record keeps `cadence` after `createdAt` on the workspace record and after `closedAt` on a
    floor's, clear of the lines convergence appends (`id`, `format`, `color`, `emoji`).
