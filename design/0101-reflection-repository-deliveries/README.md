# 0101 — A typed "for the repositories" section in a reflection's record

> A reflection's record names, as a typed field, the tasks it opened to carry its lessons into the
> floor's repositories, so the next reflection and the human can see whether they landed. The field
> is guarded by format level 5.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28 · **Partly superseded:** a delivery
> may be a task on any floor, not only the reflected one, by
> [0116](../0116-cross-floor-deliveries/README.md)

[0092](../0092-reflection-repository-lessons/README.md) asked a reflection for the lessons that
belong in a repository rather than in the floor's notes. Its `deliver` act said to carry each one as
a task and a pull request on the floor and to name each in the summary. The summary is free text
([0069](../0069-floor-reflection/README.md)), so what a reflection delivered was recorded only as
prose. Ward could not tell from the record which tasks a reflection opened, the next reflection
could not ask whether they landed, and the human's preview showed prose where a short list would do.

0092 deferred a typed section until real summaries showed what it should hold. The first round of
reflections produced them. Each delivery names a repository, the task that carries it, and sometimes
a pull request already open. The task is the one thing that names all of it, since the task record
carries the repositories it touches and its pull requests.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — what a reflection produces reaches the repositories, and whether it did is a fact the next
  reflection reads, not one it has to infer from prose.
- [`intent/01-concepts/06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md)
  — version skew: the new shape waits behind a format level, so an older Ward refuses the workspace
  rather than misreading it.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§16**:
  a delivery is recorded once, by the task's record directory, and where it stands is derived from
  that task.

## Scope

- **In:**
  - `ward reflection record FLOOR [FILE] --delivers ADDRESS`, repeatable. Each address must name a
    task, open or closed, that stands on the reflected floor. Anything else is refused, naming the
    address, before anything is written.
  - The reflection record gains `deliveries: [{ task: <record dir> }]`, present when it names at
    least one. The repository and pull requests are not copied: they are on the task.
  - `--delivers` adds to what this reflection's record already names, and never removes. This holds
    on a first recording, on a re-recording with `FILE` (which keeps the earlier deliveries), and on
    the revision with no `FILE` ([0098](../0098-reflection-revision/README.md)). The revision writes
    the record's `deliveries` and nothing else of it, in the same `Revise reflection N` commit as
    the notes. A revision that names only deliveries already there is `unchanged`.
  - The record report lists the deliveries. The packet's `since` carries the last reflection's
    deliveries. Both give each delivery's address, slug, state, outcome, repositories and pull
    requests, as the task stands now.
  - `ward reflection open`'s `deliver` act and `record` act name the flag. The root `AGENTS.md`
    template's reflection bullet names it, and the revision. The outgoing hash joins the lineage.
  - `ward task move`, `ward project rename` and `ward project renumber` rewrite `deliveries[].task`
    beside `tasks[].dir` in every floor's reflections.
  - **Format level 5.** Its `needs` recognises a reflection record that carries `deliveries`. A
    reflection with none stays a level-2 shape.
- **Deferred:**
  - _Taking a delivery back._ A task named by mistake stays in the list, and if it is closed
    `abandoned` the next packet says so. Safe to defer: the list is additive by design (see
    _Decisions_), and an abandoned delivery is an honest entry.
  - _Lessons not carried, and why._ A reflection that decides a lesson does not belong in a
    repository says so in the summary. Safe to defer: there is no task to point to, so a typed field
    would only be prose in a list.
  - _Checking that every repository lesson was delivered._ Ward cannot read the summary for meaning,
    so it cannot tell a lesson that went undelivered from one that was never found.
- **Acceptance:**
  1. `bun test test/cli/reflection.test.ts`: `--delivers` with an address that names nothing, or
     with a task on another floor, is refused and writes nothing. A recording names one delivery. A
     revision adds a second, leaves the rest of the record unchanged, and ignores a repeat. A
     revision with only a repeat is `unchanged`. A re-recording with `FILE` keeps both. After the
     merge, the next packet shows both with their states, and `ward task move` of one rewrites the
     landed record's delivery to the task's new directory.
  2. `bun test test/workspace/floor-rename.test.ts`: a rename rewrites a reflection's delivery.
  3. `bun test test/store/format.test.ts`: a reflection with `deliveries` needs level 5, one without
     needs level 2, and the record shapes are re-pinned. `test/cli/format-guard.test.ts` passes at
     the new level.
  4. `bun test test/workspace/lineage.test.ts`: the template is pinned and 0091's hash is in its
     history.
  5. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _A typed field in the front matter, with a format level, over a section of the summary._ A
    `## For the repositories` heading in the body, checked at `record`, needed no shape change and
    no level. It lost on durability. Addresses in prose are not rewritten when a task moves, and a
    closed task's room is reused, so the list would come to name other tasks. Record directories
    written into prose would fix that, at the cost of a summary few would want to read. The typed
    field is validated when it is written, so a later read can trust it, and the moves keep it true.
  - _Why it needs a level._ The reflection schema is not strict, so an older Ward reads a record
    with `deliveries` and drops the field without complaint. But an older Ward also rewrites
    reflection records, whenever a task or a floor moves ([0082](../0082-task-move/README.md),
    [0080](../0080-floor-rename/README.md), [0081](../0081-floor-renumber/README.md)). It would
    write them back without `deliveries`, losing them silently. At level 5 such a Ward refuses the
    workspace instead ([0066](../0066-workspace-format-guard/README.md)). The cost is the usual one:
    once a workspace is raised, every machine sharing it needs this Ward before it touches the
    record again. A reflection with no deliveries is not a level-5 shape, so the level bites only
    once a delivery is recorded, and `ward workspace upgrade` raises the marker as it did for every
    earlier level.
  - _Additive, never replacing._ Replacing the list with exactly the addresses given on each call
    would allow removing one. It lost because every recording would then have to restate every
    delivery, and a re-recording that forgot the flag would silently empty the list. The cost: a
    mistaken delivery stays. It reads as whatever its task became.
  - _The revision may add deliveries._ A review often asks for a lesson to be carried into a
    repository. The task for it is opened after the first recording, and naming it is work the
    review asked for, not a second reading. So the revision writes this one field and leaves the
    reading's fields (`through`, the sessions, the summary) as they were.
  - _Resolved against the workspace, not the reflection's copy._ The delivery tasks are opened after
    the copy is cut, so only the workspace has them. The record stores the directory, which stays
    valid in the copy and on the main line alike.
- **Layout:** `deliveryTasks` (resolution and refusals) and `deliveryFacts` (where a delivery stands
  now) sit beside `recordReflection` in `src/workspace/reflection.ts`. The field is on
  `reflectionSchema` in `src/store/types.ts`, and the level is the fifth entry of `FORMAT_LEVELS`.
  The rewrites are beside the existing `tasks[].dir` rewrites in `src/workspace/task-move.ts` and
  `src/workspace/floor-move.ts`.
- **Mechanisms:**
  - An address resolves to an open task first and to a closed one second, as `ward task move` does.
    An address several tasks answer to is refused with the usual candidates.
  - The copy carries its own `workspace.md`, and the store checks a record's level against it when
    the record is written. A reflection opened before the workspace was raised therefore refuses
    `--delivers` until its worktree is rebased onto the raised main line
    (`ward worktree rebase TASK`).
