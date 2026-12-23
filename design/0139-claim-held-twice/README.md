# 0139 — A repository claimed by one open floor: at open, at claim, and in doctor

> `ward project open SLUG --repo NAME` takes the claim from the floor holding it, by the rule
> `ward project claim` follows, and that rule now takes it from every other open floor holding it;
> `ward doctor` names a repository more than one open floor claims, with the command that settles
> it.
>
> **Status:** built — awaiting review · **Started:** 2026-12-22

[0037](../0037-repo-floor-affinity/README.md) made a claim a routing default with one claimant per
repository among open floors: a second `project claim` moves it, and the report names the floor it
came from and the open tasks it leaves behind. `project open --repo` was built beside that rule
rather than through it. It wrote the new floor's claim and left the old holder's in place, so after
two opens naming one repository, two open floors claimed it. Routing (`claimant`) then read the
first floor in floor order, the lowest, without saying so. A workspace that opened three floors for
one repository over time routed every `ward task open --repo NAME` to the oldest of them, even after
all its tasks had closed. Doctor checked claims only against the registered set and said nothing.

This entry routes `project open --repo` through the claim's one rule and gives doctor the finding
that brings a workspace already holding a doubled claim back to one claimant. A doubled claim can
still arise after this entry: two machines that each claim a repository before their records sync
leave two floors holding it, as they leave two floors on one number
([0077](../0077-floor-chosen-number/README.md)).

## Serves intent

- [`00-domain-model.md`](../../intent/01-concepts/00-domain-model.md): _Project_. A claim is a
  routing default, and moving one is reported with what it left behind. A claim moved at open is now
  reported as a claim moved by `project claim` is.
- [`06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md): the integrity
  check names what the record holds that it should not, with the act that settles it, and changes
  nothing itself.
- [`01-principles.md`](../../intent/00-foundation/01-principles.md): **§20**. Routing that picks one
  of several claimants is said out loud, in doctor's finding, until it is settled.

## Scope

- **In:**
  - **One rule for moving a claim** (`takeClaim`, `src/workspace/affinity.ts`). The target floor
    ends up holding the claim, and every other open floor holding it is released. It writes the
    records under the caller's store lock and leaves the commit to the caller. `project claim` and
    `project open --repo` both use it.
  - **`project claim` settles a doubled claim.** Claimed for a third floor, the claim is taken from
    every holder; the report's `from` is the floor routing chose until then (the lowest), and a new
    optional `alsoFrom` lists the others. Claimed for a floor already holding it while another floor
    holds it too, the outcome is `moved` from the others, no longer `satisfied`: `satisfied` now
    means this floor is the only open claimant.
  - **`project open --repo` takes a held claim**, in the same commit as the new floor. The text
    report adds, after the `opened floor …` line, the lines `project claim` prints for a moved claim
    (`moved demo from floor 1 to floor 2 — second`, then the open tasks that stay). `--json` gains
    an optional `moved` array (`repository`, `from`, optional `alsoFrom`, `staying`), absent when
    every claim named was free.
  - **Doctor**: a `warn` under `floor claims` for each repository claimed by more than one open
    floor. It names the floors, the floor routing picks meanwhile (the lowest), and the command that
    settles it (`ward project claim FLOOR NAME`, and the spelling that keeps today's routing). The
    workspace stays healthy, since routing still answers.
  - **Tests**: `test/workspace/affinity.test.ts` and `test/cli/affinity.test.ts`.
- **Deferred:**
  - **A migration at `ward workspace upgrade`.** _Why safe:_ which floor should keep a doubled claim
    is a judgment, since each holder was put there on purpose. Choosing for the human would make an
    upgrade silently re-route work. Routing meanwhile is deterministic (the lowest open holder), and
    doctor names it until one `project claim` settles it. No record shape changes, so there is no
    format level either.
  - **Closed floors' claims.** _Why safe:_ they are inert, so they route nothing and are neither
    counted as doubled nor released here. Releasing a floor's claims when it closes belongs to the
    verb that closes it.
  - **Refusing `project open --repo` instead of moving the claim.** _Why safe:_ see Design.
- **Acceptance:**
  1. `mise run check` green.
  2. `bun test test/workspace/affinity.test.ts`: open takes a held claim and names the tasks that
     stay, in one commit with the floor it came from, and reports nothing for a free claim. A
     doubled claim routes to the lowest floor. Claiming it for a third floor releases both holders,
     and claiming it for one of its holders releases the other. A closed floor's claim is neither
     doubled nor taken. Doctor warns with the floors, the routing and the command, and is silent
     once the claim is settled.
  3. `bun test test/cli/affinity.test.ts`: both renderings of `project open --repo` taking a claim,
     and of `project claim` settling a doubled one (`from floors 1 and 2`, `alsoFrom`), and the two
     new fields in `ward schema`.
  4. In a scratch workspace: open three floors with `--repo` on one repository; each open after the
     first reports the move; `ward project list` shows the claim on the last floor only, and
     `ward doctor` names no doubled claim. A record holding a doubled claim from an older Ward gets
     doctor's finding, and the `project claim` it names clears it.

## Design

- **Decisions:** no new ADRs. Entry-local:
  - **Move the claim at open, rather than refuse the open.** A refusal
    (`demo is claimed by floor
    8; claim it with ward project claim`) would leave the human to
    choose, which was attractive because a moved claim re-routes work the human may not have meant
    to move. It lost because naming `--repo` at open is the same statement as `project claim`
    straight after it, and 0037 already ruled what that statement means: routing goes here now. Two
    spellings of one act should not have two outcomes. The cost is that an open can quietly take a
    claim from a floor the human forgot held it. The report names the floor it came from and every
    open task left behind, as a claim does.
  - **Release every other holder, rather than only the one routing chose.** Releasing only the
    lowest holder was the smaller change and matched the code. It lost because a doubled claim would
    then survive the very command doctor names to settle it. With every holder released, one
    `project claim` ends any doubled claim, whichever floor keeps it. The cost is that `from` alone
    no longer says where the claim was; `alsoFrom` carries the rest, and `from` keeps its old
    meaning: the floor routing chose.
  - **Doctor reports, and never settles.** As above: which floor keeps the claim is the human's.
- **Layout:** the rule lives in `affinity.ts` beside `claimant`. `projects.ts` now imports from
  `affinity.ts`, which already imports `projects.ts`. Neither module reads the other's bindings at
  load, only functions cross the cycle, so nothing is read before it is initialized.
- **Mechanisms:** `openProjectReport` returns the record and the moved claims. `openProject` keeps
  its signature, the record alone, for its many callers. `doubledClaims` reads the open floors'
  claims in floor order, so the first holder it lists is the one `claimant` routes to.
