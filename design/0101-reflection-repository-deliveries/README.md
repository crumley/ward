# 0101 — A typed "for the repositories" section in a reflection's record

> A reflection's record would name, as typed fields, the tasks it opened to carry its lessons into
> the floor's repositories, so the next reflection and the human can see whether they landed. This
> needs a record-shape change and a format level, and it is proposed here, not built.
>
> **Status:** proposed · **Started:** 2026-11-28

[0092](../0092-reflection-repository-lessons/README.md) asked a reflection for the lessons that
belong in a repository rather than in the floor's notes. Its `deliver` act says to carry each one as
a task and a pull request on the floor and to name each in the summary. The summary is free text
([0069](../0069-floor-reflection/README.md)), so what a reflection delivered is recorded only as
prose. Ward cannot tell from the record which tasks a reflection opened. The next reflection cannot
ask whether they landed, and the human's preview shows prose where a short list would do.

0092 deferred a typed section until real summaries showed what it should hold. The first round of
reflections has produced them. Each delivery names a repository, the task that carries it, and
sometimes a pull request already open. Some name a lesson that was not carried and say why. This
entry sets out the shape and the two ways to hold it, and leaves the choice open because one of the
two needs a format level.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — what a reflection produces reaches the repositories, and whether it did is a fact the next
  reflection reads, not one it has to infer from prose.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§16**:
  the delivery is recorded once, by the task's record directory, and where it stands is derived from
  that task.

## Scope

- **In (proposed):**
  - `ward reflection record FLOOR FILE --delivers ADDRESS` (repeatable) names each task the
    reflection opened for a repository. The task must exist and stand on the reflected floor, and it
    is recorded by record directory, which a task keeps through closes and room reuse.
  - The record gains `deliveries: [{ task: <dir> }]`. The repository and pull requests are not
    copied: they are on the task record, and copying them would make a second record of each.
  - The packet gains the previous reflection's deliveries, each with its task's state and outcome,
    so the next reflection starts by reading what the last one sent out.
  - The record report lists the deliveries. `ward reflection open`'s `deliver` act names the flag.
- **Deferred:**
  - _Lessons not carried, and why._ A reflection that decides a lesson does not belong in a
    repository says so in the summary. Safe to defer: there is no task to point to, so a typed field
    would only be prose in a list.
  - _Checking that every repository lesson was delivered._ Ward cannot read the summary for meaning,
    so it cannot tell a lesson that went undelivered from one that was never found.
- **Acceptance (once ruled):**
  1. `bun test test/cli/reflection.test.ts`: a record with two `--delivers` names both task
     directories. An address on another floor, or one that names nothing, is refused before anything
     is written. The next packet shows both tasks with their states.
  2. `bun test test/store/format.test.ts`, re-pinned at the new level, and
     `test/cli/format-guard.test.ts`.
  3. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions (open):**
  - _Where the list lives — the open question for a ruling._
    - **A typed field in the front matter (proposed).** Ward validates each address when the record
      is written, and later reads can trust the list. It needs a format level. The reflection schema
      is not strict, so an older Ward would read a record with `deliveries` and drop the field
      without complaint. But an older Ward also rewrites reflection records: `ward task move` and
      `ward project renumber`/`rename` rewrite `tasks[].dir` in every floor's reflections
      ([0082](../0082-task-move/README.md)). An older Ward doing that would write the record back
      without `deliveries`, losing them silently. A level makes that Ward refuse the workspace
      instead, as level 2 did for reflection records
      ([0066](../0066-workspace-format-guard/README.md)). The same moves must then rewrite
      `deliveries[].task` too.
    - **A conventional section of the summary.** A `## For the repositories` heading in the body,
      one bullet per delivery opening with its task address, checked by `record` (the heading
      parses, and each address names a task on the floor). No shape changes and no level is needed.
      It loses on durability: addresses in prose are not rewritten when a task moves, and a room is
      reused after a close, so the list would come to name other tasks. Writing record directories
      into the prose would fix that, at the cost of a summary few people would want to read.
  - _Tasks only, not pull requests._ A delivery might be just a pull request opened from an existing
    task. Naming the task covers it, because the task carries its pull requests and `ward task show`
    reads their state live.
- **Layout (proposed):** the flag and validation in `recordReflection`, the field in
  `reflectionSchema`, a new entry in `FORMAT_LEVELS`, and the move and renumber rewrites beside the
  existing `tasks[].dir` rewrite.
- **Mechanisms:** none yet.
