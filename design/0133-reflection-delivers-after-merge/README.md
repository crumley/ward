# 0133 — A delivery added to a reflection after it merged

> `ward reflection record FLOOR --delivers ADDRESS`, with no FILE, adds a task to the floor's latest
> merged reflection as one journal commit on the workspace's main line. It is add-only. The stored
> shape is unchanged, and no format level is taken.
>
> **Status:** built — awaiting review · **Started:** 2026-12-15

[0101](../0101-reflection-repository-deliveries/README.md) gave a reflection's record a typed list
of the tasks that carry its lessons into repositories. Every form of `--delivers` wrote through the
open reflection's copy: the first recording, a re-recording, and the revision of
[0098](../0098-reflection-revision/README.md). [0116](../0116-cross-floor-deliveries/README.md)
deferred _adding deliveries to a reflection that has landed_, because no verb wrote a landed
reflection record on the main line. In practice a lesson often becomes a repository task only after
the reflection that found it has merged: the human reviews the notes, merges them, and the task
opens later. That task could then be named only in prose, or in the next reflection's summary.

This entry adds the after-merge form. The existing forms are unchanged.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — _What reflection produces_, the repositories the work touched: a lesson carried into a
  repository stays traceable from the reflection that found it, whenever its task opens.
- [`intent/01-concepts/06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md)
  — _journal and stewardship_: naming a task that already exists writes down an act already taken
  and proposes nothing, so it lands as journal on the main line, the way `ward task move` already
  rewrites a landed record's deliveries (0101).
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§16**:
  the delivery is still recorded once, by the task's record directory, and where it stands is
  derived from that task.

Intent says that adopting a reflection's proposals is stewardship. A delivery is not a proposal: the
notes change only through the branch as before, and the record gains a pointer to work that exists.
So no intent feedback is raised.

## Scope

- **In:**
  - `ward reflection record FLOOR --delivers ADDRESS...` with no FILE, when the floor has no
    reflection open on a branch, or its open reflection's own record is already on the main line
    (merged, its task not yet closed). Ward adds each named task to the end of the floor's latest
    merged reflection's `deliveries`, writes that record through the store, and commits it on the
    workspace's main line in one journal commit (`Name a delivery of reflection N of floor F`).
    Nothing else in the record or its body changes.
  - Add-only. It never removes or reorders a delivery. A task already listed is a no-op that says
    so: the report lists it under `alreadyNamed`, and when nothing is new the outcome is `unchanged`
    and nothing is committed.
  - Refusals, each before anything is written:
    - _No merged reflection on the floor:_ "floor F has no merged reflection to add a delivery to",
      pointing at `ward reflection open F`.
    - _An address that names no task:_ the existing `--delivers` refusal (`no task at ...`).
    - _An open, unmerged reflection not yet recorded:_ its deliveries belong on its branch with its
      first recording, which needs the summary. The refusal names that command
      (`ward reflection record F FILE --delivers ADDRESS`).
    - An open, unmerged reflection that has been recorded is not refused. The same command line is
      the existing revision form there (0098 with 0101), and it adds the delivery on the branch. The
      landed record is not touched.
    - Run in a stewardship copy, the verb is refused as every mutation is (`refuseStewardshipCopy`).
    - In a workspace below level 5 the store refuses a record carrying `deliveries`, as it does now.
  - `--json` (add-only): `outcome` gains `delivered`, and the report gains two optional fields.
    `landed: true` says the record was amended on the main line, and `alreadyNamed` lists the
    addresses named again. On this form, `branch` is the main line's name and `commit` its new head.
    `changed` and `remaining` are empty. The revision form now also reports `alreadyNamed`.
  - The root `AGENTS.md` template's reflection bullet gains a sentence naming the form. The outgoing
    hash joins the lineage. The `--delivers` and `record` help text name it too. `--delivers` also
    stops saying "a task on the reflected floor", which 0116 made untrue.
- **Deferred:**
  - _A selector for an older reflection._ Only the floor's latest merged reflection can be amended.
    Safe to defer: a task opened from an older reflection's lesson can still be named by the latest,
    and the summary can say where the lesson came from. A selector (say `--number N`) can be added
    later without changing anything this entry writes, and no case has needed one yet.
  - _The same form for a dream's record._ A dream ([0114](../0114-dream/README.md)) records no
    deliveries today, so there is nothing to add to after it merges. Out of scope here.
  - _Taking a delivery back._ Unchanged from 0101: the list is additive, and an abandoned delivery
    reads as one.
- **Acceptance:**
  1. `bun test test/cli/reflection.test.ts`, the case "after the merge". With no reflection on the
     floor, the form is refused and nothing changes. With one open and unrecorded, it is refused,
     naming the first recording. After the merge, with the task still open, a delivery is added:
     `delivered`, `landed`, one commit on the main line touching only the record, the record equal
     to before except `deliveries`, the branch left as it was, and the task still closes. Naming
     only listed tasks is `unchanged`, reports `alreadyNamed`, commits nothing, and the plain output
     says so. A repeat beside a new task appends the new one and moves nothing. An address naming no
     task is refused. The next packet reads all three. With the next reflection open and recorded,
     the same command line revises that branch and leaves the landed record alone.
  2. `bun test test/workspace/lineage.test.ts`: the template is re-pinned, and 0130's hash is in its
     history.
  3. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _No FILE and a delivery, routed by whether the reflection has landed._ A separate verb
    (`reflection deliver`) was the alternative. It was attractive because a branch write and a
    main-line write would never share a command line. It lost because the form was settled before
    the build, and because the command line already means "add these to the reflection" in every
    state. What changes is only where the record lives. The cost is that the report has to say which
    happened, which is why it carries `landed` and names the main line as its branch.
  - _"Merged" is read from the main line, not from the task's state._ A reflection counts as landed
    once its record is in the workspace root's tree. That covers the usual window between the merge
    and the close, when the reflection task is still open. Reading "open task means unmerged" was
    the simpler alternative. It lost because it would refuse, or write onto an already merged
    branch, exactly when the human has just merged and is opening the follow-up tasks. The cost is
    one directory read of the floor's reflections on every no-FILE recording that names a delivery.
  - _The latest merged reflection, with no selector._ See _Deferred_. The latest is almost always
    the one whose lessons are being carried out, and naming it by default keeps the form to one
    argument. With a newer reflection open and recorded, the same command line goes to that branch.
    That reflection is the one in progress, and its record is where the next reader looks.
  - _One journal commit, through the store._ The record is read and written with
    `readDocument`/`writeDocument`, which hold the format checks, under the store lock the verb
    already takes. It is committed with `commitRecords`, which warns when the root stands off the
    recorded main line, as every journal write does. Writing onto the merged branch and merging
    again was the alternative. It lost because it would turn bookkeeping into a second review and
    leave the human a merge to make for a pointer.
  - _`unchanged` for a no-op, `alreadyNamed` for what was repeated._ Refusing a repeat was the
    alternative. It lost because naming a task twice is harmless and often happens when a list is
    re-run, and an add-only list has nothing to protect from it. Saying so in the report is enough.
  - _No format level._ The stored shape is 0101's `deliveries: [{ task }]` at level 5. An older Ward
    reads an amended record exactly as it reads one recorded on a branch.
- **Layout:** `deliverToLanded` and `splitDeliveries` sit beside `deliveryTasks` in
  `src/workspace/reflection.ts`, and `recordReflection` routes to `deliverToLanded` under its lock
  before it looks for a vehicle's worktree. The report shape gains its fields in
  `src/cli/schema.ts`, and `src/cli/index.ts` renders the landed form in its own short block.
- **Mechanisms:** none new. Resolution of `--delivers`, the packet's reading of the last
  reflection's deliveries, and the rewrites on task move, floor rename and renumber are 0101's and
  0116's, and they already act on landed records.
