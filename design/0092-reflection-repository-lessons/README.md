# 0092 — Repository lessons from a reflection, and three operating rules

> A reflection now asks for the lessons that belong in the floor's repositories, delivered as tasks
> and pull requests on the floor, and the workspace manifest gains three rules that running
> reflections across many floors showed every workspace needs.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28

[0069](../0069-floor-reflection/README.md) gave a floor a reflection: a packet to read, a
stewardship worktree in which the floor's `notes.md` is rewritten, and a record that reaches the
main line through the gated merge. Its guidance names the notes and nothing else: the manifest's
reflection bullet, the floor manifest's, and the acts `ward reflection open` prints. Many of the
lessons a reflection finds are not about working on the floor at all. A repository's gate, its test
isolation rules, a design ruling its maintainer stated: these are true for anyone working in that
repository, through Ward or not, and a floor's notes reach only the sessions that read that floor.
The intent already counts skills, tooling and standards among what reflection produces
([`04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)); the
guidance did not carry that as far as the repositories the floor works on.

The same reflections surfaced three facts about operating a workspace that no manifest said. A
pipeline reports its last command's exit, so a mutation piped into `tail` and chained with `&&` to a
dependent verb runs that verb whatever the mutation did; an upgrade task was closed with nothing
done. `ward workspace upgrade` commits its convergence phase straight to the workspace's main line
([0042](../0042-upgrade-owns-convergence/README.md)) while only the installed defaults ride the
stewardship branch, and nothing a session reads says so, so journal commits on the main line during
an upgrade read as a mistake. Two machines working one floor without syncing hand out the same room
([0058](../0058-room-collisions/README.md)) or close one task twice and conflict at the next sync.

## Serves intent

- [`04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md): what
  a reflection produces reaches the repositories the floor's work touched, not only its notes.
- [`06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md): the journal and
  stewardship split is stated where an agent running an upgrade reads it.
- [`principles`](../../intent/00-foundation/01-principles.md): **§8**, the manifest serves the agent
  audience with rules it would otherwise learn by breaking something.

## Scope

- **In:**
  - The root `AGENTS.md` template: a "Driving `ward`" rule to run a mutation on its own and read its
    result before what depends on it; an "Operating here" bullet saying which upgrade writes land on
    the main line and which on the stewardship branch; a bullet on syncing before two machines work
    one floor, and closing a task on one machine only; and, in the reflection bullet, repository
    lessons delivered as tasks and pull requests.
  - The floor manifest's reflection bullet says the same.
  - `ward reflection open` reports a `deliver` act between `propose` and `record`, naming the
    floor's claimed repositories when it has any and the `ward task open` that starts the work.
  - Both templates' outgoing hashes join their lineages, so an untouched manifest upgrades
    ([0020](../0020-deterministic-upgrade/README.md)). No record shape and no format level moves.
- **Deferred:**
  - _Rewriting a renamed floor's `notes.md` heading._ [0080](../0080-floor-rename/README.md) left it
    on the old slug because Ward never rewrites a floor's notes
    ([0055](../0055-floor-manifests/README.md)), and that rule is the notes' whole contract with the
    floor. Safe to defer: the heading is cosmetic, nothing reads it, and a reflection, which may
    rewrite the notes, can correct it. Whether a seeded line Ward wrote may follow a rename is a
    decision for the notes' contract, not a build detail.
  - _A "for the repositories" section in the reflection record, and the claimed repositories in the
    packet._ Safe to defer: the summary is free text and the `deliver` act already asks it to name
    each delivery; a typed section would be a record-shape change and a format level, worth making
    once real summaries show what it should hold.
  - _The packet's history lookup_ (histories under another harness project directory, a sub-agent's
    transcript beside its parent's, one shared history counted once per session), _`ward task close`
    warning on an upgrade task whose branch has no commits_, _a second `reflection record` after
    review_, and _what a hand-off says when its attending's input line is not ready_. Each is a
    behaviour change with its own tests, and none blocks the guidance here.
- **Acceptance:**
  1. `bun test test/cli/reflection.test.ts`: `reflection open` reports
     `read, propose, deliver, record`, and the `deliver` act's detail and command.
  2. `bun test test/workspace/lineage.test.ts test/workspace/floor-manifest.test.ts`: both defaults
     are pinned and each outgoing hash is in its history.
  3. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _The repository act is an act, not an editable path._ The alternative was to let the
    reflection's branch carry repository changes too. It would keep a reflection's whole output in
    one place. It lost because the stewardship worktree is a copy of the workspace's own repository:
    a change to another repository has to travel through that repository's own worktree and pull
    request, which is exactly what a task on the floor already is. The cost is that a reflection's
    repository changes are not previewed in the same diff as its notes; the summary names them
    instead.
  - _The act names the floor's claims, not the repositories its tasks touched._ Touched repositories
    are a better guess for one reflection, and would mean reading every covered task's record into
    an act that is a sentence. The claim is the floor's stated routing default and already in hand.
    The cost: a floor that claims nothing is told "a repository the floor works on".
  - _The pipeline rule is guidance, not a check._ Ward cannot see how its caller composed a shell
    command, and its exit codes are already honest; the failure is in the caller's composition.
- **Layout:** `repositoryAct` sits beside the other reflection acts in
  `src/workspace/reflection.ts`; the template text stays in `src/workspace/templates.ts`.
- **Mechanisms:** none new. The lineage entries follow 0020's rule.
