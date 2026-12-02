# Workspace Lifecycle

> **Layer:** intent · concept. The what & why; the _how_ is planned in
> [`../../design/`](../../design/). **Status:** living.

Every other level of the hierarchy has an arc this tree describes: sessions open and close
([`02-sessions-and-lifecycle.md`](02-sessions-and-lifecycle.md)), tasks run from creation to a
delivered or abandoned close ([`03-work-lifecycle.md`](03-work-lifecycle.md)), rooms are occupied
and freed, anchors are set up and torn down ([`00-domain-model.md`](00-domain-model.md)). This file
gives the **workspace** — the root that contains all of it — the same treatment: how one comes into
existence, what it holds when it is new, how its repository set is populated, what it depends on
outside itself, what "healthy" means for it, and what happens to it as Ward changes underneath.

**Why this needs its own slice:** the workspace's arc was previously stated only as subordinate
clauses in slices about other topics — the workflow policy "injected at creation"
([`03-work-lifecycle.md`](03-work-lifecycle.md)), the persona cast "picked when the workspace is
created" ([`01-scopes-and-personas.md`](01-scopes-and-personas.md)), versioning filed under
reflection ([`04-reflection-and-evolution.md`](04-reflection-and-evolution.md), which now keeps the
inward axis only). Each was correct; together they were not a lifecycle, and nothing could link to
one. An idea with no home is an idea nothing checks (`../README.md`, one home per idea).

## Creation is a deliberate act, never implicit

A workspace comes into existence because a human **asks for one at a location**. It is never created
as a side effect of running a command somewhere that lacks one.

**Why:** Ward discovers the workspace by looking outward from the working directory
([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md), workspace-awareness),
so an accidentally-created workspace silently captures every command run beneath it — and creation
mints the workspace's **identity** ([`00-domain-model.md`](00-domain-model.md), Identity), which the
record and anything outside it that recognizes the workspace key on from then on, so an accidental
one is expensive to undo. Creation is cheap; guessing at it is not.

### What creation establishes

A new workspace is not an empty directory. Creation puts in place everything a cold-start reader —
human or agent — needs for the workspace to be **self-sufficient** from its first moment
([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §3):

- **The metadata root** — where recorded state lives
  ([`../02-subsystems/00-metadata-store.md`](../02-subsystems/00-metadata-store.md)), including the
  registered artifact-type catalog Ward seeds. _Why:_ every later operation writes here; nothing is
  discoverable until the record has a home.
- **Its immutable id** — the workspace's identity ([`00-domain-model.md`](00-domain-model.md),
  Identity), minted here once and never changed by a move, a rename, or a clone. A workspace made
  before the id existed is given one when it is first brought forward (**update**, _Putting a
  workspace right_, below) — the one time an id is minted outside creation, and still only once.
  _Why:_ anything outside the record that must recognize this workspace — the state a multiplexer
  keeps for its live sessions, above all — needs a key that does not change when the workspace
  moves; minting it at creation means no such state is ever keyed by something less durable first.
- **The version stamp** — which version of Ward created it (_How a workspace evolves_, below).
  _Why:_ a workspace created without a stamp is one no future CLI can safely reason about (_Version
  skew_, below).
- **The guidance an agent needs to work here** — the root `AGENTS.md`
  ([`05-context-loading.md`](05-context-loading.md)) and a Ward-provided **skill for working in a
  Ward workspace**: how the hierarchy is addressed, how work is started and closed, which actions
  are gated. _Why:_ §3 asks that an agent arriving cold can understand and resume the work from what
  is recorded — and the record alone cannot deliver that, because it states what is _true_, not how
  to _act_ on it. An agent left to infer Ward's operating rules from the shape of the directory
  infers them differently every time, which is determinism (§6) and the agent audience (§8) both
  lost. Shipping the instructions alongside the record is what makes "start an agent at the root and
  it knows how to work here" true rather than hoped for. Both are **harness-neutral** (§5).
- **Ward's opinionated defaults, as workspace-owned artifacts** — the workflow policy
  ([`03-work-lifecycle.md`](03-work-lifecycle.md)), the lifecycle hooks, and the persona cast the
  human picks or accepts ([`01-scopes-and-personas.md`](01-scopes-and-personas.md)). _Why:_ a
  workspace is productive immediately and free to diverge afterwards (_How a workspace evolves_,
  below).
- **The standing workspace project** — the home for the workspace's own work (_The standing
  workspace project_, below). _Why:_ the workspace's arc begins at creation, and its first
  stewardship acts — the first upgrade, the first reflection — need a home every workspace keeps in
  the same place.
- **Version control over itself** — the workspace is tracked as a git repository
  ([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §15) from creation, with
  the ignore policy in place and the name of its own main line recorded (_The workspace's own main
  line_, below). _Why:_ the first thing worth rolling back is a bad migration (_Version skew_,
  below); a workspace that becomes tracked only later has an untracked origin no rollback can reach.
- **Its repository set** — possibly empty (_The repository set_, below).

**Creation is one-time, and a path that is already a workspace is refused — never clobbered.**
Creation acts on a **location** a human deliberately chose, so it operates only where no workspace
stands. Asked to create one where a workspace already exists, Ward **refuses** and names the
operation that owns bringing an existing workspace forward — **update** (_Putting a workspace
right_, below; _How a workspace evolves_, below).

**Why:** "did I already init this?" must never be a dangerous question, and a refusal that says what
to run instead answers it safely. Convergence is not given up; it moves to where the map already put
it. Update is the operation whose question is "is this workspace the generation this CLI expects?",
and giving creation a second job that another operation already owns is what leaves a workspace with
two remedies for one condition and no way to say which is meant.

Convergence itself keeps every property it had, under update: it inherits idempotency
([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §6) — it validates what is
present, adds what is missing, and leaves customized artifacts alone — and nothing is adjudicated at
the **same version**, because the trigger rule below is a default that moved, so the only
differences are the human's own edits and asking them to adjudicate those would be the nagging this
slice forbids everywhere else.

### What a workspace never holds

**Credentials and secrets are not workspace state.** Ward _uses_ the machine's git and forge
credentials; it does not record, copy, or manage them. **Why:** the workspace is git-tracked (§15)
and its whole content is a candidate for the record a human might one day push or share, while §4
makes local, personal context something that crosses outward only by deliberate translation — a
stored token is the one piece of local state whose leak is unrecoverable. Authentication is
therefore a **machine precondition** (below), reported by `doctor`, never a thing `init` sets up.

## The repository set

A workspace knows a set of repositories it works in ([`00-domain-model.md`](00-domain-model.md),
Repositories). Populating that set is part of the workspace's arc, not a detail of task execution.

- **A repository joins by a deliberate act, and the workspace records enough to resolve it** — its
  identity within the workspace, its remote, and the **name of its main line**. _Why:_ the toil
  branches new worktrees from the canonical checkout and refreshes it on a cadence
  ([`03-work-lifecycle.md`](03-work-lifecycle.md)); all of that is unreachable if the record cannot
  say what the repository is and what its checkout tracks.
- **The canonical checkout lives inside the workspace, by default.** For every registered repository
  not registered external (below), the workspace **contains** a checkout tracking that repository's
  main line — one per repository, independent of every worktree, never worked in directly. _Why
  three jobs converge on containment:_ an agent standing in a worktree can always read the current
  main line **locally** — diff against it, trace what landed — without leaving its own branch or
  touching the network; the refresh and rebase toil ([`03-work-lifecycle.md`](03-work-lifecycle.md))
  has one fixed, known target per repository; and a cold reader finds every repository's main line
  in the same place in every workspace, which is self-sufficiency (§3) extended from the record to
  the code the record is about. **Contained is not tracked:** the workspace's own repository (§15)
  ignores the checkouts and worktrees within it — they are the world the record describes, not the
  record. Worktrees are contained by default as well; one that a repository's own command makes may
  stand outside, the record naming where and on which machine.
- **A repository may be registered external: the workspace does not contain its checkout.** The
  exception is explicit and recorded. The repository's record says the workspace does not contain
  its checkout; where the checkout stands is each machine's own fact (_What may live outside the
  workspace_, below); and Ward reads and refreshes it and never clones, moves, or deletes it. _Why
  allow it:_ some checkouts cannot be duplicated or moved — too large, or kept by tooling that
  expects them where they are — and a rule with no exception leaves those repositories outside Ward
  altogether. _What it costs:_ two of the three benefits hold (the main line is still read locally,
  and the toil still has one known target per repository); the third is traded knowingly: a cold
  reader no longer finds this main line in the same place in every workspace, and learns from the
  record that it is external and from Ward where it stands on this machine.
- **The main line is recorded from the repository, not assumed.** _Why:_ repositories disagree about
  their default branch, and every downstream rule — never merge to main, branch from current, rebase
  onto the refreshed line — names a branch the workspace must have gotten right.
- **Both adoption and cloning must be possible, and both converge on the contained checkout.** A
  repository registered external (above) is neither: its checkout is used where it stands. A human
  without a local checkout has Ward clone one into place; a human with one has Ward **adopt** it —
  the existing checkout supplies the content (moved in, or used as a local source; the mechanism is
  [`design/`](../../design/)'s), so nothing already on disk is fetched again. _Why the destination
  is still Ward's:_ the make-work the prime directive rejects is the needless re-download, not the
  placement ([`../00-foundation/00-vision.md`](../00-foundation/00-vision.md)) — containment buys
  the three benefits above and costs the human nothing they chose.
- **No repository is required, and none is special.** The set may be empty (creation, above), and
  nothing in it privileges Ward's own source: a workspace need never contain the `ward` repository,
  and one that does — as the bootstrap workspace does
  ([`../03-walkthrough-getting-started.md`](../03-walkthrough-getting-started.md)) — registered it
  the way any workspace registers any repository: because its human works on it. _Why say so:_ the
  bootstrap story is vivid enough to read as a rule, and a tool whose workspaces quietly required
  its own source would have smuggled in a dependency no principle argues for.
- **Registration is local and reversible, so it is autonomous** (§18). Fetching a repository reads
  from the remote; nothing crosses the boundary outward, so no authority is required.
- **A repository leaves by a deliberate act, symmetrically local and autonomous** (§18) — and the
  act is **refused** while any open task's worktree stands on its checkout or the checkout carries
  evidence of unrecorded work: a dirty tree, a stash, a branch holding commits the remote's main
  line lacks. _Why refusal, not a question:_ the canonical checkout is the object store every
  worktree of the repository borrows, so removing it under live tasks is not an ambiguous case to
  adjudicate but the destruction of their anchor; the remedy is closing those tasks, and the
  fail-safe of [`03-work-lifecycle.md`](03-work-lifecycle.md) applied to departure is what guards
  everything else. _Why autonomous:_ with those gates satisfied the checkout is re-creatable from
  its remote to the commit and the record's deletion is one journal commit from revert — local and
  reversible, the same reason registration needs no authority. A repository registered external
  leaves without the unrecorded-work gate, because its removal deletes nothing: Ward forgets the
  repository and touches nothing in its checkout. The refusal over an open task's worktree holds.

## Preconditions: self-sufficiency is about the record, not the machine

**§3 promises that everything needed to _understand and resume_ the work lives in the workspace. It
does not promise the workspace runs anywhere.** A workspace depends on tools it does not contain —
git, an agent harness, the multiplexer, network access to its remotes and forge, and the credentials
above. Restored onto a bare machine, its record is intact and it still cannot do anything.

Drawing this line is what gives the **`doctor` command**
([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md)) something to be
_about_: the record is Ward's responsibility, the environment is the machine's, and doctor is the
seam where the second is checked against what the first needs. Preconditions come in two kinds —
**required** (without which Ward cannot operate) and **optional** (capabilities Ward takes advantage
of when present, and works without otherwise). _Why keep optional ones real:_ that is how Ward stays
opinionated without being brittle (§19 — a contract may be satisfied by more than one technique).
Either kind is checked as a **capability, not a presence**: a tool that is installed but cannot
serve — credentials expired the canonical case, already a drift class below — is a broken
precondition wearing a healthy one's name, and a check that stops at "installed" green-lights
exactly the failure the runtime surfaces will be degrading around (§20).

**Doctor has a third subject: Ward's per-user footprint.** The files Ward emitted or wrote
**outside** any workspace — global configuration, the workspace registry, installed shell artifacts
— are neither preconditions (nothing needs them; every verb works without them) nor record↔world
drift (no record mentions them). They are reported against what the running Ward would produce
today, **never repaired and never an error**: by the global-state boundary (below), their worst
state costs a shortcut.

**Doctor also carries upkeep that has come due.** A floor whose reflection is due, or notes that
need a dream ([`04-reflection-and-evolution.md`](04-reflection-and-evolution.md), which owns both
rules), are neither a broken precondition nor drift: nothing is wrong, something is waiting. Doctor
reports each as a **recommendation naming the step that acts on it, and the workspace stays
healthy** (why it is never ill health is stated with the rule, in that slice). _Why doctor carries
it at all:_ doctor is where a human asks what this workspace needs from them, and upkeep that has
come due is part of the answer — doctor diagnoses **and recommends**.

**What may live outside the workspace.** Ward carries global, machine-level configuration alongside
workspace-local configuration
([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md)). The durable boundary:
**global state may hold preferences and conveniences only — never anything the understanding or
resumption of work depends on.** _Why:_ the moment recovery needs a fact that lives outside the
workspace, §3 is false and a restored or relocated workspace is silently incomplete. **A key whose
validity depends on the machine** — how a harness is reached, say — is a preference in exactly this
sense, and the machine's own global configuration is its natural home: set there, each machine
carries what works for it and the workspace record carries nothing machine-shaped. A workspace may
still override such a key, and then it is **workspace policy, not a promise about every machine the
workspace will stand on**: its failure costs a launch, never the understanding or resumption of the
work, and the health check names it on the machine where it does not hold. A machine may likewise
hold **where something the record names stands on that machine, and how it is made there** — the
location of a checkout the workspace does not contain, the command that makes a repository's
worktrees — **provided the record names the dependency**, so that a machine lacking the fact is
refused with the remedy rather than guessed around. _Why this stays inside the boundary:_ the record
alone still says what the work is and what it stands on; what a new machine lacks is one named fact,
and supplying it is one command, not a reconstruction of the work.

## Workspace integrity: what can drift, and what Ward may do about it

A workspace's record describes a world — anchors on disk, runs inside a harness, branches in
repositories — and that world can move without the record moving with it. **Integrity is the
agreement between the record and the world**, and it is what a health check checks. The durable
statement is the **classes of drift**, not a catalog of checks — the catalog will grow, exactly as
the maintenance toil's does ([`03-work-lifecycle.md`](03-work-lifecycle.md)):

- **Record ↔ disk** — an anchor the record knows that is no longer there, a worktree on disk that no
  record claims, or the root checkout standing off the workspace's recorded main line (_The
  workspace's own main line_, below).
- **Record ↔ harness** — a session whose harness handle no longer resolves
  ([`02-sessions-and-lifecycle.md`](02-sessions-and-lifecycle.md)), so it can never be resumed.
- **Record ↔ repository** — a registered repository whose remote moved or whose main line was
  renamed.
- **Record ↔ Ward** — version skew between the CLI and the workspace (below).
- **Machine preconditions** — a required tool missing, an optional one newly available, credentials
  expired.

**The repair posture follows the existing rules rather than inventing one:** report everything
found, repair autonomously only what is **local and reversible**, and route anything outward-facing
or destructive to the human as a gated action (§18) surfaced through "what needs me?"
([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md)). **Why not auto-repair
everything:** several drifts are ambiguous in the direction that matters — an untracked worktree is
either garbage or the human's unrecorded work, and §17 makes guessing wrong a silent loss. Reporting
is always safe; repairing is not.

## The workspace's own main line: journal and stewardship

The workspace is itself a git repository
([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §15), so it has a main
line of its own — and that main line has **two kinds of writer**, separated here so that every other
rule about main lines can stay absolute.

**The journal: Ward's bookkeeping lands directly.** Every lifecycle verb records its effect as a
commit on the workspace's main line — a task opened, a worktree created, a close completed. These
commits are **the record advancing, not work product**: each was authorized at its verb (gated where
gating applies, §18), and each merely writes down an act already taken. **Why direct:** review is
for proposals, and a journal entry proposes nothing — routing bookkeeping through a review boundary
would ask the human to approve, one commit at a time, what has already happened, attention spent
where no decision exists ([`../00-foundation/00-vision.md`](../00-foundation/00-vision.md)). This
scopes the cardinal rule ([`03-work-lifecycle.md`](03-work-lifecycle.md)) without softening it: what
may never reach a main line directly is _work_, and the journal is the record of work happening.

**Publishing that main line is backup, not delivery.** Where the workspace's repository has a
remote, sending the workspace's own main line to it — a **fast-forward**, never forced — is **not**
the gated "pushing to a main line"
([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §18). An unforced push is
mechanically incapable of anything but adding commits the local main line already holds, so it
delivers no work and decides nothing: it copies a record that has already been written, which is
§15's recoverability pointed off the machine. What stays gated is untouched — the **merge** that
puts stewardship work onto this main line is the human's act, and pushing a **repository's** main
line (the shared kind in the repository set, that other people read and work from) is gated exactly
as §18 says, because there a push is how work reaches other people. **Why the line falls here:** §18
gates an act because it is hard to undo and because it makes a local decision someone else's; a
fast-forward of one's own journal is neither — every commit in it was authorized at the verb that
wrote it, and none of it is proposed to anyone. **Why this is not a technicality:** a workspace kept
locally-first accumulates journal commits its remote has never seen, and the forge review technique
below cannot show a truthful diff until they are published — a stewardship branch read against a
stale base buries the change under the record's own recent history. Gating the backup would cost the
review surface and buy no safety.

**Stewardship: deliberate change travels like work, because it is work.** Change to what the
workspace _is_ — an upgrade's reconciliation, a structural migration, the adoption of a reflection's
proposals ([`04-reflection-and-evolution.md`](04-reflection-and-evolution.md)) — is work product
about the workspace itself, and it takes the path every deliverable takes: **a task, a branch, a
worktree, and a merge that is the human's gated act** (§18). The worktree is **of the workspace's
own repository** — contained under the workspace like any other anchor and ignored by the record's
git ([`00-domain-model.md`](00-domain-model.md), Anchor).

**Why this shape** — several reasons converge:

- **Preview before commitment.** §15 promises rollback because the first thing worth rolling back is
  a bad migration; better than rolling one back is reading it first. A stewardship branch makes the
  whole change — record, installed artifacts, baselines, stamp — **one reviewable diff** against the
  main line, and the worktree is a **candidate workspace**: integrity can be checked against the
  upgraded copy before a single record on the main line has moved.
- **Decisions land atomically with what makes them detectable.** The installed baseline must move
  with the artifact it fingerprints or divergence detection is blinded (§17; _How a workspace
  evolves_, below); on a branch the two ride one commit and arrive as one.
- **Ordinary work is never interrupted.** The workspace's root checkout **never leaves its main
  line**; a stewardship branch exists only inside its worktree. The journal keeps landing on main
  beside the stewardship work — nothing is frozen by the existence of a proposal.
- **The merge is the adjudication.** Reconciliation already ties "upgraded" to a completed
  adjudication (below); a gated, Ward-managed merge is that adjudication made mechanical — one
  deliberate act that lands exactly what the human has decided.

**The review boundary is the branch, not a forge.** A workspace's repository commonly has no remote,
and needs none. Ward therefore provides the preview — the diff, and reads against the candidate copy
— and the **gated merge** itself; where the workspace does have a forge remote, the same boundary
may be reviewed as a pull request instead (§19 — one contract, more than one technique). The
invariant is only this: **stewardship reaches the workspace's main line through a branch the human
explicitly merges.**

**Where the forge technique is used, the forge reviews and never lands.** The pull request is a
**review surface only**; the landing act remains the local gated merge. **Why:** the workspace root
is the authoritative checkout of this main line, so a merge performed on the forge creates a commit
the root does not have — the record diverges from its own remote at the exact moment the human
believes the change landed, and the next journal write extends the diverged history
([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §17). A merge button
technically satisfies the invariant above — a human explicitly pressed it — and still produces the
outcome that invariant exists to prevent, which is why it reads as the **local** merge rather than
as any deliberate act. **And the consequence falls on the surface Ward opens:** a review surface
must say this **on itself** — naming the local merge as the landing act — so a reviewer who has read
no design entry is told the button is the wrong act rather than left to infer it. Ward does not
control the forge's buttons, so the honesty has to travel with the request Ward does control
([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §20).

**A stewardship copy is not a second workspace.** The worktree materializes the record — the
workspace document and all — so a workspace-discovering command standing inside it finds what looks
like a root. The rule: a root that is itself a worktree of an enclosing workspace is a **stewardship
copy**. Reads serve preview — checking the candidate is the point — but **the journal never writes
there**: a lifecycle verb invoked inside a stewardship copy addresses the enclosing workspace, or
refuses plainly (§20). **Why:** a journal entry recorded on a stewardship branch would merge back
into the main line as false history — the record corrupted by its own machinery (§17).

**The main line's name is recorded — here too.** The repository set's rule — the main line is
recorded from the repository, not assumed — applies to the workspace's own repository as well:
creation records the name of the workspace's main line in the workspace's own record. **Why:** "the
root checkout never leaves its main line" is an invariant, and an invariant nothing can check is a
hope — with the name recorded, a root standing on another branch is ordinary drift (_Workspace
integrity_, above), named by doctor rather than quietly redefining what the main line is. And
because journal writes are the record advancing, they do not stop for it: **a journal commit landing
off the recorded main line proceeds — refusing would wedge the record's own bookkeeping — but never
silently** (§20). The verb says so as it writes, so the human learns at the moment it matters, not
at the next health check. (This is the drift case, distinct from the stewardship copy above, which
is refused: there the write would merge back into the main line as false history; here it lands on a
branch history the human has chosen, and the honest response is a loud proceed.)

**Completion is verified on the workspace's own main line.** A stewardship task's `delivered` close
asserts what every delivered close asserts — the work reached the main line — and verifies it
against the workspace repository's own history rather than any forge's word
([`03-work-lifecycle.md`](03-work-lifecycle.md), Completion — the same verification duty, pointed
inward).

**Migration must not deadlock on its own record-keeping.** Version skew blocks structural writes
(below) — but opening and running the stewardship task that performs a migration takes record writes
of its own: the task, its sessions, its worktree. Those writes, made **in the shape the workspace
currently has**, are the carve-out; blocking them would leave the workspace unable to run the very
task that unblocks it — the same deadlock reconciliation refuses by running as ordinary work
(_Reconciliation_, below).

### The standing workspace project

Every workspace carries **one standing project for the workspace itself** — the home for stewardship
work: upgrades and their reconciliation, migrations, reflections, and whatever else operates **on**
the workspace rather than in it.

- **It passes the project test; it does not bend it.** A project exists when success is more than
  "are the tasks done" ([`00-domain-model.md`](00-domain-model.md)) — and this project's success is
  the workspace staying healthy and evolving across its whole life. Establishing it at creation is
  not an empty container for ceremony's sake: its first clients are guaranteed by Ward's own
  machinery — the first upgrade, the first reflection — and an empty project is honestly `active`
  ([`00-domain-model.md`](00-domain-model.md), derivation), the true reading of a workspace whose
  own arc has just begun.
- **It never closes.** The workspace has no terminal state (_A workspace is not closed_, below), and
  this is the one project whose arc _is_ the workspace's own — the guaranteed instance of an
  **ongoing project** ([`00-domain-model.md`](00-domain-model.md), Project). Its identity is
  **fixed, and the same in every workspace** — the reserved floor `0`
  ([`00-domain-model.md`](00-domain-model.md), Identity) — which is what lets anything written
  outside a workspace refer to it at all: a default Ward ships, a brief read in several workspaces.
  The concrete address form is [`design/`](../../design/)'s.
- **And the rollup consequence is blessed, not accidental.** With a standing project in every
  workspace, the workspace-level status derives `active` over an empty standing project — **a
  workspace is never done being a workspace**, and the status now says so plainly instead of reading
  `closed` between arcs. The derivation rule is untouched; this is its honest reading.
- **It concentrates the workspace's own history in one place.** "What has been done _to_ this
  workspace?" — every upgrade adjudicated, every migration, every reflection adopted — is answered
  by one project's record, in the same place in every workspace (§3).

(The standing project is where workspace-**directed** work belongs; it is not a new requirement on
unrelated odd jobs, which stay ordinary tasks like any other — opened on the ground floor when they
have no floor of their own, which is the cheapest one-off
([`00-domain-model.md`](00-domain-model.md)).)

## How a workspace evolves: what Ward installs, and how it survives your changes

Ward ships on its own timeline; a workspace is created by some version and then persists
([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §14). Everything Ward
installed at creation therefore has a second life: it must move forward as Ward moves, **without
undoing what the workspace has become**. This section owns that arc — what is installed, who owns
it, how divergence is found, and what "upgraded" is allowed to mean.

**Two halves move forward, not one, and they move differently.** The **record's own shape** — the
standing project and its floor, the ignore policy, the reserved directories, the guidance bridge,
the recorded main-line name, the record of what was installed — is Ward's bookkeeping, with nothing
of the human's inside it to adjudicate, so it is **converged directly** on the workspace's own main
line as **journal** (_The workspace's own main line_, above). The **installed artifacts** are what
the human is expected to have made their own, so they are **reconciled through the gated vehicle**
as **stewardship**. The rest of this section is about the second half; the ordering between them is
not a matter of tidiness, because the reconciliation task itself must open on the standing project's
floor — the record's shape has to be converged before a vehicle for the artifacts can exist at all.

### Compose first; reconcile only what composition cannot separate

The cheapest conflict is the one that cannot occur. So wherever an installed artifact can be built
from parts, **Ward's contribution and the human's are separately addressable and composed in a
defined order — Ward's first, the human's after.** An upgrade then replaces Ward's part wholesale,
because nothing of the human's is inside it: no divergence, no detection, no adjudication.

Two independent reasons fix that order, which is usually the sign it is right. **Override:** later
content wins, so the human can shadow anything Ward says without editing what Ward owns. **Token
economy (§12):** Ward's part is identical across every workspace at that version, so it caches,
while anything mutable placed ahead of it would invalidate the shared prefix — this is the two-zone
model of [`05-context-loading.md`](05-context-loading.md) applied to _authorship_ rather than
volatility.

**Why this is the primary move, not an optimization:** a merge conflict Ward manufactured through
its own file layout is not a real decision, and the prime directive says the human's attention is
spent only where a real decision is needed
([`../00-foundation/00-vision.md`](../00-foundation/00-vision.md)). Reconciling well is worse than
not having to reconcile.

Composition does not reach everything, and the residue is what reconciliation exists for:

- **Deletion.** A human can shadow one of Ward's defaults by appending; they cannot _un-say_ it.
- **Semantic drift.** When Ward's part renames or reframes something the human's part builds on,
  their content is stale without ever having been touched.
- **Artifacts that do not compose.** Hooks are executable, so composition means chaining with its
  own ordering rules; a persona cast has the deletion problem acutely.
- **Editing across the line anyway.** Nothing prevents it (_Ward does not defend its own presence_,
  below).

(_How_ the parts are composed — an include directive, a file Ward generates from parts, the
`AGENTS.md` hierarchy — is left to [`design/`](../../design/), and §19 permits more than one
technique converging through use.)

**Settled — the artifact-type catalog is a worked instance of this rule.** The catalog is
**composed**: Ward's **seed** (the types Ward ships) and the workspace's **registrations** are
separately addressable documents read as one catalog, later content winning per type name — so the
workspace can evolve even a seeded type by re-registering it in its own document, without editing
what Ward owns. The registration verb — Ward holding the human's pen — writes **only the workspace's
document**, which dissolves the question this settles (a Ward-driven write reading as "customized"
against the installed baseline, with the wrong connotation): the seed is written by exactly two
acts, creation and upgrade (replaced wholesale, as above), and any other change to it is drift,
named plainly. The seed **names its manager in its own text** and points edits at the registration
surface — the artifact itself teaches the boundary, so the mistake is prevented where it would be
made rather than diagnosed after. What was true either way remains binding: the installed baseline
is **never refreshed on Ward-driven writes** — a baseline that tracks every write always matches,
which blinds divergence detection and would let an upgrade clobber the workspace's registered types
as "untouched" (§17). (The registration verb itself, and the on-disk shape — a catalog directory
holding the seed beside the workspace's own files, or another layout — are
[`design/`](../../design/)'s.)

### Installed artifacts come in two tiers

- **Yours** — nearly everything: the root `AGENTS.md`, the workspace's skills, the workflow policy,
  the lifecycle hooks, the persona cast. Ward installs these as a **starting point**, and the human
  and their agents are **expected to change them**. _Why:_ the workspace is supposed to compound
  (§13), and it compounds by being shaped to the work it actually does; an artifact the human may
  not touch cannot absorb what the workspace learns, and reflection's proposals
  ([`04-reflection-and-evolution.md`](04-reflection-and-evolution.md)) would have nowhere to land.
- **Ward's** — a small set the CLI owns and **replaces wholesale on update, without adjudication**,
  chiefly the **reconciliation machinery** itself. The replacement is **reported, never silent**
  (§15, §8). _Why not adjudicated:_ nobody wants to be asked to merge their own merge tool — the
  ceremony would cost more than it protects. This is not a lock: a human who edits it anyway has
  stepped outside the path Ward is built for, and Ward will overwrite it and say so.

**The test for membership:** an artifact belongs to Ward's tier **iff its content is what makes the
record mean what it says** — such that a workspace operating on an altered version of it would
produce records Ward could not trust. Everything else is preference and local convention, and is the
human's.

Applied: the **reconciliation machinery** passes, because it is what makes a version stamp mean
anything — a stamp advanced by machinery that presented the changes wrongly is a claim about an
adjudication that did not really happen. The **workflow policy**, the **lifecycle hooks**, the
**persona cast**, and the root **`AGENTS.md`** all fail: a workspace that merges on a different
policy or names its personas differently still produces records that mean exactly what they say.

**Not offered for adjudication — a consequence of the test, not its definition.** Because these
carry meaning rather than preference, there is no coherent "decline" to offer for them, which is why
Ward's tier is replaced wholesale rather than presented to the human (_Reconciliation_, below). _Why
a test rather than a list:_ every item admitted is a promise of customization withdrawn, so
admission must be argued from what the record has to mean, never adopted for convenience mid-build.

This is the same ownership rule the store applies to documents — Ward-owned **records** versus the
open, workspace-evolvable **artifact types**
([`../02-subsystems/00-metadata-store.md`](../02-subsystems/00-metadata-store.md)) — but a different
kind of thing: records are the data Ward **writes**, these are the instructional and executable
content Ward **ships**.

### Divergence must be detectable, so Ward records what it installed

For every artifact it installs, Ward records **which version it installed and enough to recognize
later whether the artifact still matches it**. **Why:** without that, an upgrade has only two moves
— clobber the file or never touch it — and both fail the workspace (§14).

Detection only has to answer **changed or not**, on a workspace still being used as a Ward
workspace. It is not tamper-evidence and need not survive an adversarial or half-dismantled
workspace (_Ward does not defend its own presence_, below). _Why say so:_ the store's own contract
warns against machinery sized past its real load, and a cheap check is what this one is.

**Comparison is always current-versus-current-default**, never a delta between two Ward versions. To
recap what an upgrade would change, Ward compares the artifact **as it now stands** against **the
default as it now ships**. _Why:_ it removes the merge base and all version-delta algebra from the
model, and with them the incoherent case where a change is proposed on the assumption that an
earlier, declined change had landed. The question is never "what changed between v3 and v4" but
"here is yours, here is ours, here is what differs and why it matters."

### Update vs. migrate

- **Update** — bring a workspace's installed artifacts (skills, scaffolding, generated config,
  `AGENTS.md`) in line with the current CLI.
- **Migrate** — transform the workspace's **structure or schema** forward when the shape itself
  changed between versions.

You can update without migrating; migration is the heavier path reserved for structural change.
**Why distinguish them:** most upgrades are routine updates, and reserving "migration" for
structural change keeps the risky path rare and explicit — but the distinction earns its keep most
sharply below, where it is what stops the upgrade machinery from deadlocking on itself.

### Reconciliation is one task, and its close asserts adjudication

**What triggers adjudication is a default that moved, not a file that differs.** An artifact needs
the human only where **Ward's default moved since the default the workspace's copy was installed
from** _and_ the copy no longer matches that default. The key is **content, not version numbers**: a
workspace's stamp may stand still while Ward's defaults move many times, so whether a default moved
is read from the lineage of defaults Ward actually shipped, and the stamp keeps only the job
_Version skew_ gives it — the schema generation — never a claim about artifact deltas. Where the
default moved and the copy was untouched, the new default simply applies — there is no decision to
make. Where the copy was customized but the default stood still, there is nothing new to say about
it, and raising it would be asking the human to adjudicate their own edits. **Why this precise
trigger:** "differs from what Ward ships" is true of every customized workspace permanently, so
triggering on it would turn every upgrade — and every re-run of creation — into a re-litigation of
choices already made.

(This does not reintroduce version deltas into what the human sees. Whether a default moved is a
question about **Ward's own shipped versions**, answerable on Ward's side alone; what gets
**presented** is still the artifact as it stands against the default as it now ships, and a
difference already covered by a recorded decline is shown as chosen rather than raised as news.)

When an upgrade finds artifacts that meet that trigger, Ward **neither overwrites them nor silently
skips them**. It opens **one task for the upgrade** ([`03-work-lifecycle.md`](03-work-lifecycle.md))
— an ordinary one, recorded, addressable, pausable, resumable, owned by a resident — covering every
artifact that needs a decision. The **Ward-owned reconciliation skill** is what that task runs, and
its job is to **present each change and what it implies** so the human can decide.

**What a `delivered` close asserts is adjudication, not conformance:** that this version's changes
were presented, their ramifications explained, and **decided**. Folding a change in is one outcome
of deciding; **declining it is another, and both complete the task.** A workspace whose human read
every proposed change and kept their own version of all of them **is** at the new version.

**Why declining completes rather than blocks.** Ward's part is to surface what changed and why it
matters; the human's part is to decide (§14 — they own their workflow). Once both have happened,
raising the same change again spends the scarcest context in the system (§1) on a decision already
made. An upgrade notice that keeps returning after the human has considered and refused it is not
diligence, it is nagging — and "what needs me?"
([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md)) is worth reading only
if everything in it still needs the human.

**Declining a change is not the same as abandoning the adjudication.** A task the human sets aside
without deciding closes **abandoned**, and the stamp stays where it was — honestly skewed, still
working, still surfaced (_Version skew_, below) — because nothing was considered. The distinction is
the whole point: Ward stops asking once it has been answered, not once it has been ignored.

**The record advances artifact by artifact, inside the one task.** As each artifact is adjudicated —
folded in or declined — that decision is **recorded then**, not accumulated in the session and
written at the close. **Why:** §16 prefers recorded state over live state, and an upgrade
interrupted at its fifth artifact must not, on resume, re-raise the four already settled. That would
be the same nagging at a smaller scale, and the record is what prevents it.

**And the branch is where that record lives until it lands.** The reconciliation task is stewardship
work (_The workspace's own main line_, above): it anchors in a worktree of the workspace's own
repository, and each artifact's decision — the fold-in or the recorded decline, with the baseline
refresh that accompanies it — lands as a commit on its branch the moment it is made. An interrupted
upgrade resumes by reading its own branch. The human's gated merge is the adjudication act that
carries the whole to the main line, and the `delivered` close then verifies arrival exactly as any
close does (§18; [`03-work-lifecycle.md`](03-work-lifecycle.md), Completion).

**Declining is recorded, and that record has a job.** A declined difference is marked as **chosen,
not drifted** — which is what stops `doctor` reporting the artifact as divergence on every run
(_Workspace integrity_, above), and what lets a later recap say "this differs because you decided it
should" instead of raising it as news. The record retains **what** was declined, not merely that
something was.

**What is not declinable: structural migration.** A human may complete an upgrade having declined
every artifact change; they may not complete one having skipped a required migration, because there
the record's shape genuinely would not match the claim the stamp makes. Preference is theirs;
structure is not a preference.

**Why a task, and not a flag, a prompt, or a silent merge:** three reasons converge, which is
usually the sign a rule is right.

1. **It may not finish now.** Reconciliation needs judgment and often a conversation; work that
   spans human attention is exactly what the task lifecycle exists to hold. A modal prompt at
   upgrade time demands the decision at the worst possible moment — mid-command, with no context
   loaded.
2. **It is work like any other.** Recorded, resumable across a reboot, visible in "what needs me?",
   and reflected on when it closes
   ([`04-reflection-and-evolution.md`](04-reflection-and-evolution.md)) — so upgrade friction
   becomes evidence Ward can learn from rather than a papercut nobody records.
3. **It makes "upgraded" mean something.** Tying the stamp to a completed adjudication is what keeps
   the version from being a claim about files nobody looked at.

**What the stamp therefore means.** After reconciliation the workspace's artifacts are **not** byte
copies of Ward's defaults — that is the intended outcome, not a shortfall. The stamp records that
this version's changes were **considered and decided**, never that the workspace conforms to them.
**Why:** conformance and customization cannot both be the goal, and choosing conformance would make
every upgrade a silent rollback of the fit the workspace has accumulated — precisely what §14 exists
to prevent. **After first install, Ward's defaults are proposals.**

**Where nothing needs deciding, the upgrade is a tool act.** Artifacts whose copies are untouched
take the new default deterministically — no task opens and no adjudication is asked for; the human's
one act is the gated merge of the stewardship branch. **And where residue is left, the stamp says
what it asserts.** An upgrade may advance the stamp while customized artifacts still await
reconciliation; the stamp then means **the mechanical upgrade landed and the residue was named** —
in the upgrade's own report, and kept visible artifact by artifact by `doctor` until a
reconciliation decides it. The gated merge of a diff that names its residue is the human's
adjudication of that upgrade; nothing is hidden by the stamp.

**And this is why update and migrate are separate paths.** Artifact reconciliation runs **as
ordinary work in a fully functioning workspace**: the record's shape is unchanged, so nothing is
blocked while the task is open. Structural **migration** is the path that gates writes (_Version
skew_, below). **Why the line matters here:** if reconciliation blocked the workspace the way
migration does, the workspace could not run the very task that unblocks it — the upgrade machinery
would deadlock on itself.

## Ward does not defend its own presence

A human may take Ward's guidance out of their `AGENTS.md`, delete the workspace's skills, and keep
working in the directory. That is a legitimate choice, and **Ward neither prevents it nor recovers
from it.** There is no operation that restores a workspace to Ward's shape, and nothing in this
slice should be read as protecting Ward's own artifacts against the human whose workspace it is.

**Why state a non-goal:** it is what keeps the machinery proportionate. Everything above —
detection, reconciliation, the owned tier — is designed for the path Ward is actually for: a human
who wants to keep using Ward and is **augmenting** it, sharpening an `AGENTS.md`, adding skills,
adjusting a policy that does not fit. Designed instead against a human dismantling it, the same
machinery would need tamper-evidence, restore paths, and locks — heavyweight answers to a problem
the workspace's owner is entitled to create.

The line this does **not** cross: **not recovering is not the same as failing badly.** Ward still
runs, and `doctor` still reports plainly what is missing and what follows from it — "agents started
here no longer load Ward's operating rules; expect them to behave differently" — because guiding the
user beats failing cryptically
([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md)). Integrity therefore
distinguishes **drift** (the record and the world disagree — a finding) from **deliberate
departure** (the human removed something — reported once, then left alone), the same posture a
recorded decline earns an artifact (_Reconciliation_, above).

There is a boundary worth naming inside the happy path, because it is the same line the tiers draw:
**augmenting** Ward — adding skills, local conventions, sharper standards — is the point, while
**contradicting the semantics the record depends on** (instructing agents that a room may span two
anchors, or that merging to a main line directly is fine) is not prevented, but is how a workspace
stops meaning what its records say. Ward's answer to that is the layering above, not enforcement.

## Version skew: what a mismatched CLI may do

What this slice owns beyond the stamp and the update/migrate paths above is **behavior on mismatch**
— what Ward does when the CLI in hand and the workspace in front of it are not the same generation:

- **What blocks is a _schema_ mismatch, not any version difference.** Where the versions differ but
  the record's shape did not change between them — **artifact-only skew** — nothing is blocked: the
  workspace runs normally and the skew is merely surfaced. _Why:_ the hazard below is writing a
  shape the schema does not describe, and where no shape changed there is no hazard. This is also
  what makes reconciliation possible at all: it runs as ordinary work in a fully functioning
  workspace (_How a workspace evolves_, above), which it could not do if every generational
  difference froze writes.
- **Newer CLI, older workspace, schema changed.** Reads proceed, with the skew **surfaced**;
  **structural writes do not proceed** until the workspace is **brought forward**. A **structural
  write** is one that would put into the record a shape the workspace's current level does not
  describe; every other write proceeds. _Why:_ a CLI writing records in a shape the workspace's
  schema does not describe is silent corruption of the source of truth (§16, §17) — and inspection
  is exactly what a human needs in order to decide about the upgrade. _Why so narrow:_ what must
  wait is the shape the workspace's level does not describe, not the work; a workspace that stopped
  taking work the day a machine's binary updated would be blocked by an upgrade nobody has yet
  chosen to run.
- **Older CLI, newer workspace, schema changed.** The CLI **refuses to read or write the record**.
  _Why:_ an older CLI can neither write the newer shape correctly nor migrate forward out of the
  situation, and there is no version of "try anyway" that fails loudly enough to be safe. _Why reads
  too:_ an older reader cannot tell a shape it misreads from one it reads, so a status built on it
  is wrong while looking right (§16), and the write that follows is correct only for what was
  misread. What must still answer is enough for a human to learn which Ward this is and that it is
  the thing to change.
- **Skew is surfaced, not nagged.** It is a recorded request for the human's attention — one item in
  "what needs me?" ([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md)) —
  presented to a human caller and delivered to a declared **agent** caller as a deterministic result
  it can act on, never as prose in output the agent must parse around (§8).
- **Migration is gated, and rides version control.** Transforming the structure of the record is
  outward of nothing but irreversible in practice, so it takes the human's explicit authority (§18),
  and it travels the stewardship path (_The workspace's own main line_, above) — its own branch,
  previewed as a diff, merged into the workspace's own history (§15) so it can be rolled back.
  _Why:_ keeping the risky path rare and explicit (above) means little unless the rare path is also
  recoverable — and a migration is the change most worth reading before it lands.
- **Raising what the record requires of its reader is convergence, and it is announced.** The level
  moves together with the shapes it guards, in the step that converges the record's shape (_How a
  workspace evolves_, above), so no commit on the main line holds a shape without the marker that
  keeps an older CLI away from it. What the human is owed is the **announcement**: the upgrade says,
  where it cannot be missed, that older CLIs sharing this workspace refuse from here on. The gate
  above is for a transformation that **rewrites existing records**. _Why not gate the raise:_
  convergence already writes new shapes directly, and a level that waited for a merge would leave
  them unguarded in between — the hazard the level exists to close.

## Putting a workspace right: four operations, one map

Four operations converge a workspace toward good order. They overlap enough to be confused, so the
division of labor is stated here once:

| Operation                 | Asks                                                                                               | Owns                                                                                                                                                                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Recovery** (cold start) | "Which threads were in flight, and are they back?"                                                 | Re-establishing live work from the record ([`02-sessions-and-lifecycle.md`](02-sessions-and-lifecycle.md), Recovery); its CLI verb reads as `attach` ([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md), verbs read true).                                     |
| **Doctor**                | "Can this machine run this workspace, and does the record still match the world?"                  | Preconditions and integrity (above).                                                                                                                                                                                                                                                    |
| **Restore**               | "Is the world the record describes still on disk, and can it be honestly rebuilt from the record?" | Re-materializing the canonical checkouts and anchors from recorded state, and naming what cannot be — lost work is adjudicated, never fabricated. Governed by the repair posture (_Workspace integrity_, above).                                                                        |
| **Update / migrate**      | "Is this workspace the generation this CLI expects?"                                               | Bringing **any existing workspace, whatever version made it**, to the shape this Ward expects: the record's shape **converged** directly (journal), the installed artifacts **reconciled** through the gated vehicle (above). At the same version it converges and adjudicates nothing. |

**Why four and not one:** they run at different moments, on different evidence, with different risk.
Recovery runs after every reboot and touches live state; doctor is safe to run at any time and
changes little; restore runs when a record stands on a machine without its world — a fresh clone, a
relocation — and does only local, reversible work; migration is rare and gated. Collapsing them
would drag the riskiest into the most frequent. They compose in one direction: **doctor diagnoses
and recommends the other three; restore runs before recovery, and recovery assumes restore has run
and the environment is already sound.** A recovery that fails on a missing tool has found a doctor's
finding the hard way — which is itself the signal a recovery reflection reads
([`04-reflection-and-evolution.md`](04-reflection-and-evolution.md)).

## A workspace is not closed

Unlike every level inside it, a workspace has **no terminal state**. It is not completed, closed, or
archived by Ward; it persists, and its history persists with it. **Why:** the workspace is the frame
the record is kept in, and the record is meant to be read long after the work is done — floor
numbers are retired but never reused for exactly this reason
([`00-domain-model.md`](00-domain-model.md), Identity). Its **standing project** shares the rule —
the one project with no terminal state, because its arc is the workspace's own (_The standing
workspace project_, above). A human may of course delete the directory; that is an act on files, not
a lifecycle Ward models. **Why say so explicitly:** every other noun here closes, so silence would
read as an omission rather than a decision.

## Canonical home for

- **Workspace creation** — that it is a deliberate, located act; **what creation establishes** (the
  metadata root, the **immutable workspace id** — minted at creation, or once at update for a
  workspace that predates it — the version stamp, the **guidance an agent needs to work here** — the
  root `AGENTS.md` and Ward's workspace skill — Ward's defaults as workspace-owned artifacts,
  version control over itself, the repository set); that it is **one-time** — a path that is already
  a workspace is **refused**, never clobbered, and the refusal names the update path; and that
  **credentials are never workspace state**.
- **The repository set's lifecycle** — deliberate registration recording remote and main line; the
  **contained canonical checkout** (inside the workspace, one per repository, independent of every
  worktree, ignored by the workspace's own git); its recorded exception, the **external** checkout
  the workspace does not contain; the main line read from the repository rather than assumed;
  adopt-or-clone **converging on the contained checkout**; that **no repository is required or
  special** — Ward's own source included; registration and **removal** as local, autonomous acts,
  removal refused while an open task's worktree stands on the checkout or it carries unrecorded
  work.
- **Preconditions** — that §3's self-sufficiency is about the **record, not the machine**; the
  required/optional split that gives `doctor` its subject; that doctor also carries **upkeep that
  has come due** as recommendations, never ill health (the rules are
  [`04-reflection-and-evolution.md`](04-reflection-and-evolution.md)'s); and the **global-state
  boundary** (preferences only; nothing resumption depends on).
- **Workspace integrity** — the classes of drift between record and world, and the **repair
  posture** (report all, repair only the local and reversible, gate the rest).
- **The workspace's own main line** — the **journal** (Ward's bookkeeping landing directly: the
  record advancing, not work product), and that **fast-forward-publishing that main line to a remote
  is backup, not §18's gated push** — the gate staying on the merge onto it and on any repository's
  main line; versus **stewardship** (deliberate change to the workspace itself, traveling as work: a
  branch in a worktree of the workspace's own repository, the root checkout never leaving its main
  line, previewed, landed by the human's gated Ward-managed merge — a pull request only where a
  remote exists, and then as a **review surface only**, the local merge still the landing act and
  the surface obliged to say so; the branch-and-merge boundary is the invariant); the **stewardship
  copy** rule (reads serve preview; the journal never writes there); the **main line's name recorded
  at creation** — a root standing elsewhere is drift doctor names, and a journal write landing off
  the recorded line proceeds loudly, never silently; **completion verified on the workspace's own
  history**; and the **migration record-keeping carve-out** (the record writes that open and run a
  migration's own task are never blocked by the skew that task fixes).
- **The standing workspace project** — one per workspace, established at creation, home of
  stewardship work, the guaranteed instance of an ongoing project — never closes, and the
  workspace-level rollup reading `active` over it while empty is **blessed**: a workspace is never
  done being a workspace.
- **How a workspace evolves** — the **version stamp**; **update vs. migrate**; **composition first**
  (Ward's contribution and the human's separately addressable, Ward's ordered first, so most
  divergence never occurs) and the residue composition cannot separate; the **two tiers of installed
  artifact** and the **membership test** (Ward owns an artifact iff its content is what makes the
  record mean what it says; not being offered for adjudication is a consequence, not the
  definition), Ward's tier replaced without adjudication but never silently; that Ward **records
  what it installed** so divergence is detectable, with what is **presented** always
  current-versus-current-default rather than a version delta; that **adjudication is triggered by a
  default that moved**, never by a file that merely differs; **reconciliation as one task per
  upgrade whose `delivered` close asserts adjudication** — declining a change **completes** it,
  abandoning without deciding does not — with each artifact's decision **recorded as it is made**;
  that a **recorded decline marks a difference chosen rather than drifted**; that **structural
  migration is not declinable**; and that the stamp therefore records **changes considered and
  decided, not conformance** — after first install, Ward's defaults are proposals.
- **That Ward does not defend its own presence** — no prevention and no recovery from a workspace
  the human has stripped, balanced by the obligation to **degrade legibly**, and the **drift versus
  deliberate departure** distinction that follows for integrity reporting.
- **Version-skew behavior** — that **blocking follows the schema, not the version number** (an
  artifact-only mismatch blocks nothing), newer-CLI/older-workspace, older-CLI/newer-workspace, skew
  as a "what needs me?" item rather than a nag, and migration as a gated act that rides version
  control — including that **artifact reconciliation does not block the workspace** the way
  structural migration does, or the upgrade machinery would deadlock on itself.
- **The recovery / doctor / restore / update map** — what each owns and how they compose, including
  that **update owns convergence of the record's shape** as well as reconciliation of the installed
  artifacts, and that the two travel differently (journal versus stewardship). (Recovery itself is
  [`02-sessions-and-lifecycle.md`](02-sessions-and-lifecycle.md)'s; its `attach` verb is
  [`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md)'s.)
- **That a workspace has no terminal state.**

## Left to implementation

- The command names and their surface
  ([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md) owns the noun/verb
  shape); the on-disk layout a creation produces, including the path convention for the contained
  canonical checkouts and worktrees and the ignore policy that keeps them untracked; the concrete
  precondition and integrity check sets and how each is probed; the form of the global
  configuration; how a structural write is recognized in order to be blocked under skew; **how the
  installed baseline is recorded and compared** to detect divergence (a fingerprint, a retained
  pristine copy, or a merge base); the contents of the workspace skill and the root `AGENTS.md`; the
  reconciliation skill's own procedure; the **form of the workspace id** and where the record keeps
  it; and the **stewardship surface** — the preview and merge verbs, stewardship branch naming, how
  a stewardship copy is recognized, where the workspace records its own main-line name, the form of
  the off-main-line surfacing at write time, and the standing workspace project's concrete address.
  Planned in [`design/`](../../design/).

## Open questions

- **Repository rename and remote-moves.** How a renamed repository, a moved remote, or a renamed
  main line is reconciled. Deferred: the set only adds and removes. (Removal, the third limb this
  question once carried, is settled above — refused under live tasks, autonomous otherwise.)
- **More than one workspace on a machine — settled in part.** More than one workspace per machine
  **is expected** (the bootstrap workspace beside any other project's is the ordinary case), and a
  machine-level registry of workspaces is **permitted under a stated test**: it may hold only what
  is derivable from the workspaces themselves, and no verb may depend on it for correctness —
  deleting it costs shortcuts, never the understanding or resumption of work (_What may live outside
  the workspace_, above; [`design/0024`](../../design/0024-global-config-registry/README.md) is the
  worked instance). Still open is a narrower case the workspace id makes visible: **two checkouts of
  one workspace on one machine** share its id (a clone shares it — _What creation establishes_,
  above), so anything outside the record that recognizes the workspace by that id cannot tell them
  apart. Whether that arrangement is supported, or named as one workspace standing in two places, is
  unsettled.
- **What runs the cadence.** Refresh, rebase, and cadence reflection are specified as recurring
  ([`03-work-lifecycle.md`](03-work-lifecycle.md),
  [`04-reflection-and-evolution.md`](04-reflection-and-evolution.md)) but nothing states what fires
  them when no session is attached — a resident background process, or opportunistic work on CLI
  invocation. It bears on this slice because "what is running while I am away?" is a
  workspace-scoped question, and on the store's no-resident-process constraint
  ([`../02-subsystems/00-metadata-store.md`](../02-subsystems/00-metadata-store.md)). (_Settled in
  part for cadence reflection and dream: nothing fires them; whether one is due is derived whenever
  a surface is asked, and a human or their agent runs it —
  [`04-reflection-and-evolution.md`](04-reflection-and-evolution.md). Refresh and rebase, and
  whether Ward should ever start a reflection itself, remain open._)
- **Precedence between composed layers.** "Later wins" is well defined for configuration and fuzzy
  for two conflicting instructions sitting in one context window. What an agent should do when the
  human's layer contradicts Ward's, beyond ordering, is unsettled.
- **Deletion, not just shadowing.** Composition lets a human override by appending but never
  _un-say_ a default. Whether removing one of Ward's defaults outright is supported, and what an
  upgrade then proposes about it. (**Configuration** now has an answer — a narrower layer replaces a
  collection-valued setting rather than merging into it
  ([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md), _Opinionated
  configuration_) — but it does not carry over: keys have identity and a last-writer, and composed
  instruction layers have neither, so the question stands for context composition.)
- **Semantic drift across an upgrade.** When Ward's layer renames or reframes something the human's
  layer builds on, their content is stale without having been touched. Whether that is detectable at
  all, or only surfaced as a recap for the human to judge.
- **Migration safety.** Whether migration is always idempotent, re-runnable, and reversible via the
  workspace's own version history (§15).
- **Improvements bound for Ward itself.** Reflection may propose improvements that belong upstream
  in the Ward CLI ([`04-reflection-and-evolution.md`](04-reflection-and-evolution.md)); carrying one
  out of the workspace is a crossing of the local↔remote boundary (§4) that nothing currently
  governs.
- _(Records Ward rewrites on the human's behalf vs. the installed baseline — **now settled as
  compose**; see "the artifact-type catalog is a worked instance," under Compose first, above.)_
