# 0116 — A reflection's deliveries on another floor

> `ward reflection record --delivers` accepts a task on any floor, not only the reflected one, so a
> floor that learns something about a repository another floor works on (the ground floor, always)
> can record where the lesson went. The record's shape is unchanged, and no format level is taken.
>
> **Status:** built — awaiting review · **Started:** 2026-12-04 · **Partly superseded:** a delivery
> may be added to a reflection after it merged, by
> [0133](../0133-reflection-delivers-after-merge/README.md)

[0101](../0101-reflection-repository-deliveries/README.md) gave a reflection's deliveries a typed
field, so the next reflection and the human can follow each lesson carried into a repository. It
refused any task that did not stand on the reflected floor, because the `deliver` act opened the
task there. The ground floor claims no repository: it is workspace upkeep and coordination, and what
its reflections learn is nearly always true of a repository another floor owns. Its first reflection
to find repository lessons had to name the two tasks it opened (one on the floor that builds Ward,
one on the floor that builds the review tool) only in its summary's prose. Any floor can meet the
same wall with a repository it uses and does not own.

This entry lifts the refusal for every floor and has the `deliver` act open the task where the
repository's work lives.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — _What reflection produces_, the repositories the work touched: a lesson is carried into the
  repository as ordinary work, and this entry lets that work be wherever the repository's work is
  done while the reflection still names it.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§16**:
  the delivery is still recorded once, by the task's record directory, and where it stands is
  derived from that task, whatever floor holds it.

Intent is silent on which floor a delivery's task stands on: it says the lesson is carried into the
repository "as ordinary work, through its own review", and nothing ties that work to the reflected
floor. The same-floor rule was 0101's, not intent's, so no intent feedback is raised.

## Scope

- **In:**
  - `--delivers ADDRESS` resolves the address against every task in the workspace, as before, and no
    longer refuses one that stands on another floor. An address that names nothing, or names several
    tasks, is still refused before anything is written.
  - The `deliver` act of `ward reflection open` names the floor that works on the repository rather
    than the reflected floor, and its command routes by the repository's claim:
    `ward task open SLUG --repo NAME`, with no `--project`. For a floor's own claim that is this
    floor; for a repository it only uses, the floor claiming it.
  - The root `AGENTS.md` template's reflection bullet and the floor manifest's say the task opens on
    the floor that works on the repository (this one, or the one claiming it), and that `--delivers`
    takes a task on any floor. Both outgoing hashes join their lineages.
- **Deferred:**
  - _Refusing the reflection's own vehicle, or another stewardship task, as a delivery._ A
    ground-floor reflection could already name one before this entry, and a non-ground floor now
    can. Safe to defer: the entry is honest (it reads as what that task became), the list is
    additive by 0101's design, and no lesson is lost by it.
  - _A typed field for lessons not carried._ Unchanged from 0101, for the same reason.
  - _Adding deliveries to a reflection that has landed._ `--delivers` writes through the open
    reflection's copy (0101, and the revision of [0098](../0098-reflection-revision/README.md)), so
    once the branch is merged and its task closed, no verb names a delivery for it. The ground
    floor's reflection that met the refusal is in that state: its two tasks stay named in its
    summary's prose. Safe to defer: the prose already says where they went and nothing about them is
    lost, while a verb that writes a landed reflection record on the main line would be a new write
    path into records the human has already merged.
- **Acceptance:**
  1. `bun test test/cli/reflection.test.ts`: a ground-floor reflection records a delivery on floor 1
     and its revision adds a second; after the merge, `ward project rename`, `ward project renumber`
     and `ward task move` each leave the landed record naming both tasks where they stand, and the
     ground floor's next packet reads them there. An address that names nothing is still refused
     with nothing written. The `deliver` act says the new routing.
  2. `bun test test/workspace/lineage.test.ts test/workspace/floor-manifest.test.ts`: both templates
     are re-pinned and each outgoing hash is in its history.
  3. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _What the same-floor rule guarded: nothing the record needs._ A delivery is stored as the task's
    record directory, `projects/<N>-<slug>/tasks/t<room>-<slug>`, which already names the task's
    floor, so a delivery on another floor needs no new field. `ward task move` rewrites
    `deliveries[].task` in the reflections of **every** floor (it walks every project directory),
    and `ward project rename` and `ward project renumber` rewrite every delivery that stands under
    the moved floor's directory, again on every floor's reflections. Both already had to, since a
    moved task leaves its floor's reflections naming a task on another floor; 0101's own acceptance
    case moves a delivery to another floor and shows the record and the packet following it. The
    packet resolves deliveries against every task in the workspace. And the reflection cursor reads
    only `tasks[].dir`, never the deliveries, so naming another floor's task neither marks it
    reflected on nor changes what that floor's packet or its due reminder counts.
  - _Every floor, over the ground floor alone._ Lifting it for the ground floor alone was attractive
    as the narrowest change: it is the floor that always needs it, and keeping the rule elsewhere
    kept each floor's deliveries on the floor whose next reflection reads them. It lost because
    nothing above depends on the floor, so the exception would be a rule with no reason behind it,
    and an ordinary floor meets the same case whenever it learns something about a repository it
    uses and another floor owns. Routing the task to the repository's own floor puts it where that
    repository's sessions and reflections will meet it. The cost: a floor's deliveries can now be
    followed only from its own reflection record, not by listing its own tasks; the record and the
    packet already say where each stands.
  - _The record keeps the directory, not the address._ The address `f7t84` names a different task
    once a floor is renumbered, a task moves, or a closed task's room is reissued, while the
    directory is rewritten by each of those moves. The report and the packet derive the address from
    the directory as they did.
  - _No format level._ The stored shape is exactly 0101's: `deliveries: [{ task }]`, already guarded
    by level 5. A Ward that refused cross-floor deliveries reads a record holding one correctly, and
    rewrites it correctly on every move, so it has nothing to misread.
  - _The act's command routes by claim, over `--project` of the reflected floor._ The old command
    would have opened a ground-floor reflection's Ward lesson on the ground floor. Routing by
    `--repo` sends it to the claiming floor, and for a floor's own claims it lands on that floor as
    before. The cost: a lesson about a repository no floor claims lands on the ground floor, where
    the human may move it (`ward task move`), and the task still answers to `--delivers` wherever it
    stands.
- **Layout:** `deliveryTasks` in `src/workspace/reflection.ts` loses its floor argument and its
  refusal; `repositoryAct` beside it carries the new routing. The templates change in
  `src/workspace/templates.ts`, with the outgoing hashes in `src/workspace/lineage.ts` and
  `FLOOR_AGENTS_MD_HISTORY`.
- **Mechanisms:** none new. Resolution, the additive list, revision, the packet and the rewrites on
  move, rename and renumber are 0101's, unchanged.
