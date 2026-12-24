# Domain Model

> **Layer:** intent · concept. The what & why; the _how_ is planned in
> [`../../design/`](../../design/). **Status:** living.

This file defines the **concepts** (the nouns) and how they relate, with the reasoning for each. It
is pure _what_: nothing here depends on the filesystem, a multiplexer, a harness, or a model. The
swappable machinery is named as contracts in [`../02-subsystems/`](../02-subsystems/); its build is
planned in [`../../design/`](../../design/).

## The containment hierarchy

Work is organized as a hierarchy of nested scopes. Each level contains the levels below it.

```
Workspace
└── Project          (a coherent body of work; may be heavyweight or ad hoc)
    └── Task         (one unit of deliverable work)
        └── Anchor   (a task-owned scratch medium: a worktree, or a workdir for non-code work)
            └── Room (a scope where deep work happens on an anchor)
```

Not every level is always present. **Levels are elided, not faked:** you add a level only when it
earns its keep; you never create an empty container for ceremony's sake. "Earns its keep" is a
**checkable test per level**, applied at any time — not only at creation:

- The **task is the universal quantum.** Every unit of work is a task, however small — the cheapest
  one-off is one task on the **ground floor** with one elided session
  ([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md), _The standing workspace project_). No
  level is faked there: the ground floor exists in every workspace by intent, for the workspace's
  own work, and is not created for the one-off's sake. A task record is one document, cheap enough
  to always exist; artifact ownership, status rollup, and recovery enumeration all key off it.
- A **project** exists when success is more than "are the tasks done" — when the work has its own
  definition of adding up to something.
- An **anchor** exists when the work needs a place on disk — code to change, data to wrangle. A task
  that only reads and converses needs none.
- A **room** exists when directing and doing are separated — one agent briefing and evaluating while
  another does the hands-on work. A single agent doing both is an elided session acting directly
  (occupancy, below). Directed work that touches no repository still occupies a **workdir** — every
  room needs somewhere to stand (Anchor, below) — so passing the room test implies passing the
  anchor test.

**Elision changes ceremony, never semantics.** The same lifecycle, status derivation, artifact
ownership, and occupancy rules apply whether a level is present or elided — an elided session
occupies an anchor exactly as a room would. And because the tests apply at any time, ad hoc work
that grows can gain a project or a room later, when its question gains an answer, without remodeling
what already exists. **Why:** the hierarchy must scale down to one-off work as gracefully as it
scales up, or the ceremony would defeat the prime directive for small jobs — and one rule set,
uniformly applied, is what keeps the system predictable and lets knowledge compound across
heavyweight work and one-offs instead of splitting them into regimes.

> **On "mission."** A higher-than-project grouping ("mission") is intentionally _not_ a containment
> level. If missions prove useful, the current intent is that a mission is an **attribute of a
> project** (the larger objective a project advances), not a container above it. Deferred — see
> `../00-foundation/open-questions.md`.

### Workspace

The root. Local and personal to one human and their agents. Self-sufficient: holds all metadata,
tooling, and skills needed to understand and resume the work within it. A workspace is configured
with a set of **repositories** it knows how to work in. Its own arc — how one is created, what it
holds when new, how repositories are registered, what "healthy" means for it, and how it moves
forward as Ward changes — is [`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)'s.

### Project

A coherent body of work with its own definition of success: not just "are the tasks done" but "do
they add up to the outcome the project was for." It is the natural scope for a managing persona that
holds the whole picture. Projects may be heavyweight and durable, or **ad hoc and lightweight**.
Some are **ongoing** — a body of work with no finish line, holding tasks for as long as its concern
exists; nothing about a project requires it ever to close. The derivation (below) reads an ongoing
project honestly: `active` while work is in flight or newly possible, **vacant** between tasks, and
its floor is simply never retired.

**A project is closed only when someone closes it.** Its tasks all being closed says that the work
in hand is finished, not that the project is: an ongoing project between tasks and a project whose
purpose is over look the same from their tasks, and only the human knows which one this is. So a
project with no open task is **vacant** — still open, still the home of its claims, its sessions and
its notes, and ready for its next task — and the close is a deliberate act that records a judgment
at the project, the kind of thing a container may record (Status, below). What closing a project
does, and what it refuses, is [`03-work-lifecycle.md`](03-work-lifecycle.md)'s (_Closing a
project_). **Why not let the last task's close close it:** a state that reverses itself the moment a
task opens is not a judgment anyone made, and the close has consequences a derived reading must not
set off on its own — the floor's place, its identity and its sessions are given up, and its
reminders fall silent. A floor read as closed while it was only between tasks would lose them for
nothing; one read as open while it was finished keeps nagging about work nobody will do. The
project's **number stays spent** either way (Identity, below).

A project **may claim repositories** it is the home for: a **routing default** for work opened
against them, never a rule about what its tasks may touch. Explicit placement always wins, and
moving a claim changes only where new work lands — work already placed stays where it is, and the
change is reported with what it left behind. **Why a default and not a rule:** the association
("maintenance on this repository belongs on this floor") is stable enough to be worth recording once
and never stable enough to enforce; and a judgment recorded at a container may change what happens
**next**, but never silently relocates what is already placed (Status, below).

One project is **standing** in every workspace: the workspace's own — the home for work **on** the
workspace itself (upgrades, migrations, reflection adoption), established at creation and never
closing, because its arc is the workspace's, which has no terminal state — the guaranteed instance
of an ongoing project (above). It passes the project test rather than bending it; the argument, and
the stewardship work it houses, are [`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)'s (_The
standing workspace project_).

### Task

One unit of deliverable work — the level at which work is started, tracked, paused, resumed, and
closed (lifecycle: `03-work-lifecycle.md`). A task **has an identity** and may exist **purely
locally** or be **linked to a remote work item**; when linked, it can be **referenced by either its
local identity or its remote identity** (the work-item id) — both routes resolve to the same task. A
task can span **multiple worktrees across multiple repositories** — the change it represents is not
always confined to one repo. Tasks, too, may be ad hoc and lightweight.

### Anchor

The task-owned **scratch medium a room occupies**: a place where work-in-progress is allowed to be
messy, from which durable output is deliberately cut into a governed record. A task owns one or more
anchors. An anchor is one of two kinds:

- **Worktree** — a branch of a single repository, checked out so it can be changed independently of
  the repository's main line. Worktrees are where code actually changes; the governed record they
  feed is **git commits, delivered through pull requests** (`03-work-lifecycle.md`). Each worktree
  belongs to one repository — possibly the **workspace's own**, the stewardship case
  ([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md), _journal and stewardship_) — and one
  branch, and carries a **disposition**, fixed at creation:
  - **`deliverable`** — carries changes destined for the main line. The default, and the kind the
    maintenance toil serves (`03-work-lifecycle.md`).
  - **`sandbox`** — a checkout for work that reads, runs, or instruments code without ever
    delivering it: research, experiments, instrumented investigation. **A sandbox never opens a PR**
    — that single testable promise is what exempts it from the delivery machinery (no rebase
    cadence, no PR/CI watching, no bearing on task completion). Its base is **pinned**: refreshed
    only by deliberate request, never on cadence — shifting the code mid-study corrupts the study.
    **Why fixed at creation, not flippable:** a sandbox is by construction a bad PR base — a stale
    bottom, instrumentation noise throughout. Work worth delivering is **carried into a fresh
    `deliverable` worktree** off current main — a deliberate re-authoring for the destination, the
    same shape as capturing an artifact elsewhere (below) — never a flag flip. **And its scratch is
    disposable by that same declaration:** the fixed disposition is itself the explicit statement
    that nothing in the sandbox is destined to be kept — value leaves it only by being cut into the
    governed record (an artifact, or a fresh `deliverable` worktree). So tearing a sandbox down is a
    local, autonomous act, not the gated deletion of unmerged work
    (`../00-foundation/01-principles.md` §18): the authority was granted when the sandbox was
    created.
- **Workdir** — a task-owned working directory for **deep work that changes no repository**:
  research, analysis, data wrangling. It holds the scratch — datasets, notebooks, half-run
  experiments — and the governed record it feeds is **artifacts with provenance** in the store
  (Artifacts, below). **Why a workdir and not the task's artifact store itself:** the store's
  contract is typed, validated, provenanced documents only
  (`../02-subsystems/00-metadata-store.md`); an agent standing _inside_ the record would strew
  exactly the untyped scratch that contract forbids. Work-in-progress needs a home outside the
  record; the workdir is that home.

**Why one noun for both:** every room needs somewhere to stand — a working directory to load context
from, and a place where in-progress mess is permitted — whether or not the work touches code. Naming
the common shape keeps one rule set (occupancy, turnover, teardown, recovery) instead of a special
case per kind, and is what lets deep non-code work have a real room (`4A12`, a brief, a resident
directing from outside) instead of an unaddressable ad-hoc session. ("Anchor" and "workdir" are the
settled names — deliberately plain, since no hospital-metaphor word fits without strain. The
metaphor's memorability is spent where it pays: on addresses — floors and rooms — not on every
noun.)

### Room

The scope in which **deep work happens** on an anchor. A room is where hands-on agents do detailed
work under direction. It is the innermost scope and the one most jealously guarded for focused
context.

A room **occupies exactly one anchor**. Two independent reasons converge on this rule, which is
usually the sign a rule is right: **(1) context economy** — a room's context assembles
deterministically from its single working directory (`05-context-loading.md`), so sequential rooms
on one anchor share token caches; a room spanning two anchors would assemble from two hierarchies
with no principled ordering. **(2) the lease** — one anchor means one exclusive claim; a room
holding several would turn occupancy into a cross-room lock table, with the deadlocks that implies.
(And a room is one physical place; the metaphor's memorability is load-bearing — _Identity_, below.)

A room is a **reusable resource that hosts sessions**, not a session itself — like a real ward room
that is turned over and assigned to new work. Because opening a room only makes sense once you know
what work it is for, **opening a room mints its first session**: the brief that conjures the room
conjures the agent that will work in it (no "open room with nothing happening in it" state). A room
is **occupied** while one or more sessions work in it, and becomes **free** again when its last
session closes — occupancy is **derived from the room's sessions, never stored on the room** (see
_Status_, below) — at which point it can be **reassigned**, its code reused. The permanence rule
lives on the **session**, not the room: **closed stays closed** is a _session_ guarantee
(`02-sessions-and-lifecycle.md`); a room is a slot that empties and refills. **Why a reusable slot,
not a closed-forever scope:** rooms are addressed by a small, memorable code (`4A12`) sized to
in-flight cardinality; permanently retiring a code on every close would burn the address space the
human keeps in their head.

**Occupancy is a property of the anchor.** An anchor may host **sequential** rooms over its life,
but has **at most one occupant at a time** — and the occupant is a **room or, when levels are
elided, a session acting directly** (the elided single agent stands in for the room it didn't stand
up). Parallel deep work belongs on separate anchors, where it cannot collide; _coordinated_
parallelism on one anchor is already served by one room hosting several sessions. **Why one
occupant:** two writers on one branch generate the very conflicts the anchor boundary exists to
prevent — and stating the rule on the anchor (rather than "one room per worktree") closes the gap
where an elided session edits a worktree out from under an occupied room.

**An occupied anchor is written only through its occupant.** Anyone may _read_ it — brief references
into a sibling worktree's dataset stay allowed and encouraged (_Working directory_, below) — but a
write from outside routes as a request to the occupant, and Ward's own maintenance toil defers the
same way (`03-work-lifecycle.md`). **Why:** this is the no-lost-updates discipline — _one owner per
mutable record, others read or request_ (`../02-subsystems/00-metadata-store.md`,
`../00-foundation/01-principles.md` §17) — applied to anchors; a rebase landing under a working
agent is a lost update by Ward's own machinery.

## Repositories and the main line

A workspace knows a set of repositories. For each, the workspace **contains a canonical checkout**
that **tracks its main line** (its default branch), kept fresh on a cadence (`03-work-lifecycle.md`)
so new worktrees branch from current code. The checkout is independent of every worktree and never
worked in directly — which is what lets any agent, including one standing in a worktree, read the
current main line locally at any moment. The _what_ is: the workspace maintains current, canonical,
checkouts of its repositories, contained by default, distinct from the per-task worktrees branched
off them; the rest of the arc — registration, adopt-or-clone, why containment, and its one recorded
exception — is [`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)'s.

The workspace's **own** repository is not a member of this set: it is registered nowhere, needs no
remote and no separate canonical checkout — the workspace root **is** its main-line checkout, and it
never leaves that main line, whose **name is recorded at creation like any repository's** (the
recorded-not-assumed rule, applied to the workspace itself) — so a root moved off it is detectable
drift, not a quiet redefinition of the main line. Stewardship worktrees branch from it directly; its
two writers — the journal and stewardship — are
[`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)'s.

## Status: recorded at the leaves, derived above

Each **leaf** unit of work records **its own** state — a task is _active_, _paused_, or _closed_
(`03-work-lifecycle.md`); a session is _open_ or _closed_ (`02-sessions-and-lifecycle.md`; _running_
is a **derived live overlay** — a process attached right now — never a stored state). These are the
only genuinely leaf-recorded states. The status of a **containing** scope is **derived** from its
children, not stored as a separate field — and that includes the **room**: a room is the innermost
_container_ and its sessions are its leaves, so **room occupancy is derived from its sessions** — a
room is _occupied_ iff it holds at least one non-closed session, _free_ otherwise. Likewise a
project's status is a _query_ over its tasks' states, the workspace's over its projects'. Only
judgments that **cannot** be derived from children — a priority, a **routing default** (Project,
above), a "waiting on an external decision" note, an attention flag, **a project's close** (Project,
above) — are recorded at the higher scope. Such a judgment governs what happens **next**; changing
one never silently relocates what is already placed.

**Why derive, not store.** A stored roll-up goes stale the instant a child changes, and would make
every child transition write its parent — a lost-update hazard (`../00-foundation/01-principles.md`
§17). Deriving keeps "where does everything stand?" always correct (§6) and is why the status
personas — charge nurse, house supervisor — can run a fast model: their work is mostly reading and
rolling up, not reasoning. (A _cached_ roll-up is allowed only as an explicit cache over the leaf
truth, never a second source of truth, §16.)

### The derivation rule

Rolling child states up to a container follows one rule, **progress-biased**:

- **Precedence (highest wins): `active` ▸ `paused`.** Any child that can still be moved forward
  makes the container `active`; if none can but some are only set down, it is `paused`.
- **A closed child is history, not input.** It neither holds its container open nor closes it: a
  container whose children have all closed rolls up exactly as an empty one does. A container is
  `closed` only by its own recorded close — for a project, the deliberate act above (Project) —
  never because its children closed.
- **An empty container is `active`.** A freshly-opened project with no tasks, a project whose tasks
  have all closed, or a new workspace with no projects, reads `active` — there is nothing blocking
  it, and the human **pauses** it explicitly if they don't want it on the active list. A project in
  that state is shown **vacant**: a presentation overlay on `active`, like `in-review` below, never
  a stored state and never a rollup input.
- **`in-review` is a derived overlay, not a rollup input.** A task in review (it has open PRs —
  `03-work-lifecycle.md`) counts as `active` for its container; review is a flavor of "in flight,"
  surfaced as a presentation detail, not a competing rollup state.

**Why this precedence:** Ward's status is **just enough to route attention**, not a
project-management state machine. The question the status personas answer is "where can I still make
progress?", so any in-flight child wins — a project is not stuck just because one of its tasks is
set down. **Why empty = active:** the alternative (a distinct empty/idle state) adds a state to
reason about for no routing benefit; "active with nothing in it yet" is the honest reading of a
brand-new scope, and "active with nothing in it now" of one between tasks. **Why say vacant at all,
then:** the human reading a listing asks a second question the rollup does not answer — is anything
happening there? — and a vacant project answers it without pretending the project is done. **Why
closed children are not input:** read as input, they close every ongoing project the moment its last
task closes and reopen it with the next, so the rollup would say "closed" of a project nobody closed
(Project, above).

## Sessions, agents, and personas

These three are distinct and often confused:

- **Agent** — a running AI instance doing work, within exactly one scope and working directory at a
  time.
- **Persona** — a **name** plus a **role** plus a disposition, shaping how an agent behaves. A
  persona _has_ a **role**, and the two evolve differently: **roles are a fixed, closed vocabulary**
  (the ward roles — house supervisor, attending, charge nurse, resident, medical student —
  `01-scopes-and-personas.md`), while **personas are an open, evolvable cast** the workspace tailors
  to its work. **Many personas may share one role** (a strict charge nurse and a relaxed one are two
  personas, one role). A persona's name **and** its role are **internal** and must never leak to
  remote artifacts (`../00-foundation/01-principles.md` §4) — and the _closed_ role vocabulary is
  part of what makes that leak-guard enforceable (`../02-subsystems/06-remote-provider.md`).
- **Session** — one bounded episode of an agent working at a scope: opened, possibly _running_, then
  closed, and possibly resumed or woken. A session is recorded so it survives a pause and a reboot,
  including its **harness handle** (the locator for its underlying harness run). (Lifecycle:
  `02-sessions-and-lifecycle.md`.)

A single scope commonly has **multiple agents with different personas** working together — this is
normal, not exceptional (e.g. charge nurse, attending, and residents collaborate around a project's
work). The mapping of personas to scopes is the role model in `01-scopes-and-personas.md`.

## Working directory: the second axis of a session

A session has a **scope** (what it is responsible for) _and_ a **working directory** (where it
works, and so the path along which it loads context). A session's scope is one of **workspace /
project / task / room** — the levels at which someone is _responsible_. An **anchor is not a
scope**: it is a resource a room occupies (Anchor, above); responsibility for what happens on an
anchor lies with the room (or elided session) occupying it.

- Every session **starts at the workspace root**, whatever its scope, so it loads workspace-wide
  context and skills first and reads its scope from its own record.
- Narrow scopes then **work in** the specific directory of the thing they work on — a repository or
  an anchor — loading the context and skills on the path down to it, and stay specialized.

The mechanism (e.g. `AGENTS.md` files read downward through the hierarchy) is a _how_ —
`05-context-loading.md`. The _what_ is that scope and working directory are independent: the scope
is fixed when a session starts, and the directory it works in follows the work. **Why two axes:**
what an agent is responsible for and where it works are genuinely different choices; separating them
is what lets a project-scope agent read broadly while a room stays narrow.

**Reaching beyond the working directory.** A narrow, worktree-scoped session is not walled off from
the rest of its task or project. Its **brief** may reference artifacts that live _outside_ the
worktree but within the enclosing scope — a decision note at the task level, a dataset from a
sibling worktree, a project-level analysis. Such references are **allowed and encouraged**, but each
carries a **short summary and why it might matter**, so the agent can judge for itself when to pull
it into context and when to leave it out. **Why:** this is context economy
(`../00-foundation/01-principles.md` §12) made concrete — the agent spends tokens on what _it_
decides is relevant, rather than having everything in scope forced into the window or hidden from it
entirely.

## Artifacts

An **artifact** is **any durable piece of output that should be shareable across sessions and
agents** — not just a brief. Decisions, notes, generated data files, scripts, analyses, status
snapshots, handoffs: if it should outlive the session that made it and be usable by others, it is an
artifact. Artifacts are how a scope's accumulated output persists outside any one agent's memory and
outside the code itself: they are the **durable context that informs the work**, carried between
agent sessions. The _output_ of a task is generally (but not always) **git commits in its
worktrees**; the artifacts are the context that made that work possible and that lets a later
session resume it. (Where artifacts live and in what format is a _how_ —
`../02-subsystems/00-metadata-store.md`.) **Why a first-class noun:** durable shared output is the
connective tissue between sessions and scopes; without naming it, it scatters and is lost.

The artifact **type set is open and workspace-evolvable.** Ward seeds a few first-class types — the
**brief** (below), the **decision**, the **note** — and a workspace extends the set as it learns
what it produces (a reflection may propose a new type,
[`04-reflection-and-evolution.md`](04-reflection-and-evolution.md)). The catalog contract — Ward's
own closed records versus the open artifact tier, each type with a runtime-validated schema — is the
store's ([`../02-subsystems/00-metadata-store.md`](../02-subsystems/00-metadata-store.md)).

### Artifacts carry provenance (lineage)

Beyond its **type**, every artifact records **how and why it came to exist**: which persona created
it, in what working directory, from which session, what context/intent it served, and **which other
artifacts it derived from**. **Why:** a month later the question is "where did this CSV with these
calculations come from?" Provenance lets a human or agent trace it — "this CSV came from that Python
script (itself an artifact of another task), which computed one field wrong" — and fix the error at
its root. Lineage makes durable output trustworthy and debuggable, not just present
(`../00-foundation/01-principles.md` §11).

### Artifacts are discoverable across their scope, and read-mostly across tasks

- **Discoverable upward and across.** An artifact created at a scope is **discoverable throughout
  that scope**: a task's artifact is visible at the project scope and can be referenced — for
  example, included in a **brief** to a _different_ task that finds it relevant. **Why:** the value
  of durable output is realized only if other work can find and reuse it.
- **Owned by their origin.** A task **must not alter another task's artifact** without specific
  guidance to do so. **Why:** silent cross-task mutation breaks provenance and surprises the owner;
  sharing is read-mostly by default, and writing across a boundary is a deliberate, instructed act.

### Briefs

A **brief** is one artifact _type_: a handoff document created at one scope to **conjure and orient
another agent** — what the room or task is for, where and at what scope it operates, what is
expected, and why it is being brought into existence. Like every artifact, a brief carries its
provenance — **who created it and why** — and, in addition, **who it is for** (the target
scope/persona), **using stable identities wherever possible** so the handoff stays unambiguous
later. It may also reference in-scope artifacts beyond the working directory, each with a short
summary (see _Working directory_, above). A resident briefs a room it starts. A room _may_ fold its
brief into the durable output that lands in the worktree, but need not — so the model accounts for
briefs that live as scope artifacts independent of any worktree.

### Capturing artifacts elsewhere is part of closing work

Artifacts live in the workspace by default, but some deserve a wider home. **Part of closing a task
is deciding whether any of its artifacts should also be captured elsewhere** — committed into the
worktree's files, posted to a remote issue, promoted to a project-level artifact, and so on.
Capturing an artifact across the boundary is a **deliberate act of re-authoring, not a wholesale
copy**: the agent composes a version fit for the destination — stripped of local provenance and
internal front matter — exactly as it would for any code or remote comment it produces. **Why:** the
workspace is local and personal; an artifact valuable to others (or to the remote record) crosses
the privacy boundary only by deliberate translation (`03-work-lifecycle.md`,
`../00-foundation/01-principles.md` §4).

## Identity: human-memorable, scope-relative when that is enough

Things that can be **addressed** carry an **identity** so a human or agent can refer to them
unambiguously _enough_. Identity has two parts:

- A **human-readable slug** that conveys meaning (e.g. derived from a name).
- A **short code** — a few characters — easy to say aloud and type.

**Identity is not always globally unique, and need not be.** The goal is that a human can **keep it
in their head, say it, and type it**, and an agent can **infer what is meant given enough context**
— not that every code is unique across the entire machine. Two design commitments follow:

- **Lean on memorable conventions, not entropy.** Borrow the hospital metaphor: a **project is a
  floor**, addressed by a **floor number** (ordinary floors `1`, `2`, `3…`, starting at 1; `0` is
  reserved — below); its **rooms carry the floor number plus a room code** — e.g. `4A12` is room
  `A12` on floor `4` — so a room's address already names its floor and its room in a few keystrokes.
  "The resident on `4A12`" costs no lookup. A convention that mirrors the structure beats a random
  string. **Why:** memorability _is_ context management — a name you can hold in your head costs no
  lookup.
- **Size codes to real cardinality.** A person is not working on a thousand projects at once, and a
  hospital floor does not have ten thousand rooms. Identifiers should carry only as many
  digits/prefixes as the realistic number of _in-flight_ things requires. **Why:** this is personal,
  small-scale, and human; over-provisioned identity is just noise to remember.
- **Time is another ambiguity-breaker.** Because codes are sized to in-flight cardinality and may be
  reused over time, a bare code can be ambiguous across _history_ — but it rarely has to stand
  alone. "The resident in `4A12`" may be ambiguous over weeks; "the resident in `4A12` on Tuesday"
  is not. **Why:** anchoring to a moment (or to any surrounding context) is usually enough, so
  identity can stay short instead of buying global uniqueness with entropy.

**Identity need not mirror containment.** A room is _contained_ under a task and an anchor, but it
is _addressed_ by its floor number + room code alone (`4A12`); the task and anchor it belongs to are
**attributes discoverable from the room's record**, not parts of its address. The two are different
lookups on purpose — addressing optimizes for memory, containment for structure. The cost to accept
is that room codes run as a simple per-floor sequence (opening order on the floor), not grouped by
task.

Where global uniqueness genuinely is needed, it can be composed (e.g. floor number + room code, and
the slug where two holders meet). A **session** composes: its id is **unique over the workspace's
history, across the machines that share it** — the slug, a **discriminator that is never reused**,
and the **machine** the session ran on (`riley-1@mbp`, then `riley-2@mbp`) — so a **bare session id
is a sufficient address** for every operation that touches it (resume, close, dispatch, recovery),
without dragging a scope qualifier through every call. **Why workspace-unique rather than
scope-relative:** a scope-relative id is ambiguous the moment two scopes both hold a `riley-1`,
which forces every session operation to carry `(scope, id)` — a sign the model, not the intent, was
wrong; keeping the APIs single-keyed is what the bare address buys. **Why over history rather than
among the open sessions, and why the machine is in it:** unlike a room code, a session id is also
the address of the **session's record**. Handing a closed session's discriminator to a new one
overwrites that record — the handle, the events, the purpose — which spends _closed stays closed_
(`02-sessions-and-lifecycle.md`) on an id nobody needed to recycle, and "time and context" cannot
disambiguate a record that no longer exists. And a workspace **travels**: two machines sharing one
are two allocators, each reading its own view, so an id that does not name its machine is minted
twice and the two records collide when the workspace syncs. A **room** may reuse its code precisely
because it is a slot that empties and refills, not a record; a session is a record, so its id is
permanent.

Two machines can still fill one slot at once: each hands out the next room from its own view, and
when their records meet, two open tasks hold the same room. Rooms do not buy uniqueness with the
machine, because a slot is sized to the work in flight and almost every room has one holder. The
collision is broken by context instead: the task's slug, already part of its record, qualifies the
room for as long as the collision lasts. Ward names a collision wherever it speaks the room and
never picks between the holders.

The **workspace** is the one thing whose identity is not a name a human types. It carries an
**immutable id**, minted once — when the workspace is created, or, for a workspace made before the
id existed, when it is first brought forward
([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md), _What creation establishes_) — and never
changed afterwards: not when the workspace is **moved** on disk, not when its root is **renamed**,
not when it is **cloned** onto another machine. A clone **shares** the id, because the record
travels in git and a clone is the same workspace standing somewhere else — the same reading that
makes session ids name their machine (above). Its **location** is where it stands on one machine, an
attribute discovered by looking outward from the working directory
([`../02-subsystems/07-human-shell.md`](../02-subsystems/07-human-shell.md)), not what it is. **Why
an id rather than its location:** inside the workspace nothing needs one — every command already
stands in it — but things **outside the record** must recognize which workspace they belong to:
state a multiplexer keeps for a workspace's live sessions, anything else on the machine that
survives between commands. Recognized by its path, that state is stranded the moment the workspace
moves, and confused with another workspace that later takes the path; recognized by its name, it
collides with any other workspace given the same name. An id minted once and carried in the record
is the only key that is right in every place the workspace will ever stand. **Why not a name to
remember:** no human addresses a workspace by it — they stand in one — so it is free of the
memorability rules above, and it is the one identity here that must be unique with no help from
context — on any machine, against any other workspace.

A **task composes its address the way a room does**: a task on a floor is addressed by its **floor
number plus its room** (`f3t1` is room 1 on floor 3), and a task opened directly under the workspace
— no floor to compose with — is addressed by its room alone. Composition is what keeps the address
unambiguous while the room stays small: several floors may hold a room 1 at once, and only the
composed form tells them apart.

The **bare room number is a shorthand**, accepted while it is **unique among the workspace's open
tasks** and refused — naming every candidate — when it is not. Tasks are the primary lifecycle unit
and are _operated on_ constantly, so the short form has to keep working; but the short form working
_usually_ is not a reason to make it the only spelling, and a shorthand that silently picks between
two live tasks is worse than one that asks. The full address is what Ward speaks; the shorthand is
what a human types, and it is accepted **only from a human**: a declared agent passes the full
address, and is refused the shorthand with the address it names now. _Why:_ what a bare room names
moves as tasks open and close, and an agent acting on what it read earlier cannot see the move.

**Rooms on a floor run as a sequence in opening order**, sized to two digits, **coming round again
only after the floor's rooms have been used** — not reissued the moment a task closes.
Reuse-on-close is the failure this rule exists to prevent: an address that changes hands seconds
after a close is an address the record cannot be trusted on (§11, §16), in briefs, in logs, and in a
human's memory — and it removes exactly the margin that lets **time** disambiguate a reused code
(above). Each container keeps its own sequence: every floor, and the workspace's bare pool.

**Floor numbers are monotonic and never reused.** A closed project's floor number is retired —
retained for history — and the next project takes the next number. **Why:** the floor number is the
_root_ of room addresses (`4A12`) recorded in briefs, logs, and provenance; reusing floor `4` would
make every historical `4A12` ambiguous at the address root, exactly where the record must stay
trustworthy (§11). Rooms reuse codes because in-flight room cardinality demands it; a workspace's
lifetime project count is dozens, so monotonic floor numbers stay short and cost nothing to
remember.

**The ordering of floors carries no semantics Ward assigns.** A workspace may adopt conventions
about which floors hold which kind of work — low numbers for what recurs, high numbers for what
arrives and leaves — and Ward neither enforces nor infers them. **Why:** floor numbers are monotonic
and never reused, so Ward cannot allocate "the next low floor" without breaking the rule that makes
historical room addresses trustworthy; the convention is a workspace's practice, and belongs in its
own guidance.

**Floor `0` is reserved for the standing workspace project**
([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)) — the one address every workspace shares.
**Why reserved rather than allocated:** it is the one project every workspace has, and things
written _outside_ any single workspace need to name it — a default Ward ships, a brief written once
and read in three workspaces. A number allocated per workspace is a different number in each, so no
such text could name it and be right twice. Ordinary floors are unaffected: they are allocated
monotonically from `1`, and never reused. Moving an existing standing project onto floor `0` retires
the number it vacated, like any other closed floor.

**What gets an identity** (current intent):

| Thing     | Identity                                                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project   | slug + code; the **code is a floor number** (`1`, `2`, `3…`) — **monotonic, never reused**; floor **`0` is reserved** for the standing workspace project                       |
| Task      | slug + **floor number + room** (`f3t1`); the bare room is a **shorthand for a human while unique** among open tasks; when remote-linked, **referenceable by its work-item id** |
| Room      | **floor number + room code** (`4A12`), by memorable convention; addresses the room workspace-wide without naming its task or anchor                                            |
| Session   | slug + code + **the machine it ran on**, unique over the workspace's history across the machines sharing it — the code is **never reused** (a bare id addresses it)            |
| Worktree  | natural key (repository + branch); its **disposition** is an attribute, not identity                                                                                           |
| Workdir   | natural key (task + name); scope-relative is enough                                                                                                                            |
| Workspace | an **immutable id**, minted once and never changed — survives a move, a rename, and a clone (a clone shares it); its location is an attribute, not its identity                |
| Artifact  | addressed by scope + type + name                                                                                                                                               |

A session also stores a **harness handle** — the locator for its underlying harness run — but that
is a recorded _attribute_, not a second identity (like a task's remote-work-item link;
`02-sessions-and-lifecycle.md`). Every addressable thing has exactly one identity.

## Messaging, dispatch, and waking

The hierarchy is also a communication structure:

- **Dispatch** — a scope hands a unit of work (or context) _downward_ to something within it, and
  can see where it landed.
- **Report** — a scope reports status _upward_ to the scope that contains it.
- **Wake / nudge** — a scope can ask to be notified, or be notified by another scope, when a
  condition is met — e.g. a room **reporting a milestone**, or a room **completing** (the two wake
  flavors; `../02-subsystems/02-messaging-coordination.md`). A waiting scope can block on a result,
  or detach and ask to be woken later.

These are important concepts, and Ward is **opinionated about how they work** — _how_ a message is
delivered, _how_ dispatch routes, _how_ a wait is satisfied — because they overlap heavily with the
multiplexer. That opinion is recorded in `../02-subsystems/02-messaging-coordination.md`; the _what_
here is only that these three flows exist and are first-class.

> **How dispatch routes.** Two paths, by whether the sender knows the target: **direct** when it
> does (address the target identity, e.g. via the CLI resolving it to a session handle), and
> **through the originating scope's status persona** — charge nurse or house supervisor — when it
> does not, since a session knows its neighbors, not the whole workspace
> (`01-scopes-and-personas.md`). The routing _mechanism_ is owned by the messaging seam
> (`../02-subsystems/02-messaging-coordination.md`); the _what_ here is only that work flows down to
> an addressable target and the dispatcher can see where it landed.

## Forking a context (side quests)

Within any scope, work sometimes uncovers a sub-problem that would, if pursued inline, blow up the
scope's context with a detour. The model supports **forking**: a new context that inherits the
relevant context of its origin, resolves the side quest, and reports back a clean result — leaving
the origin's context focused.

A fork is **not always a pure peer detour.** A fork may be created at a **different scope and/or
persona** than its origin when that serves the work — e.g. forking a narrower, specialized context
to chase a deep sub-problem, then returning its result upward. What every fork shares is the
contract: inherit what is needed, do the side work elsewhere, return a clean result so the origin
stays focused. It inherits either by **exact-clone** (branch the origin's real session, where the
harness supports it) or by a **distilled brief** (a fresh session seeded with a compacted brief) —
the brief mode is the harness-neutral baseline. **Why:** protecting the origin's context from
detours is the prime directive in miniature. (Mechanics and modes in `01-scopes-and-personas.md`.)

## Canonical home for

- **The containment hierarchy** — Workspace → Project → Task → Anchor → Room — and the
  _levels-are-elided-not-faked_ rule with its **per-level existence tests** (task as the universal
  quantum; elision changes ceremony, never semantics); that projects may be **ongoing** — no finish
  line, never required to close; that a project is **closed only when someone closes it**, and one
  with no open task is **vacant**, not closed (the close itself is
  [`03-work-lifecycle.md`](03-work-lifecycle.md)'s).
- **Anchors** — the scratch-medium/governed-record symmetry; the worktree (with its
  `deliverable | sandbox` **disposition**, fixed at creation — a sandbox never opens a PR; its
  repository possibly the workspace's own, the stewardship case) and the workdir; the
  **one-anchor-per-room** rule; **occupancy on the anchor** (at most one occupant — a room or an
  elided session; an occupied anchor is written only through its occupant).
- **The Agent / Persona / Session distinction**, and _multiple personas per scope_.
- **The two axes of a session** — scope and working directory (assembly in
  [`05-context-loading.md`](05-context-loading.md)) — and the **scope vocabulary**: a session's
  scope is workspace / project / task / room; an anchor is a resource, not a scope.
- **Status: recorded at the leaves, derived above** — including the **derivation rule** (precedence
  `active ▸ paused`, a closed child is history rather than input, a container is closed only by its
  own close, empty container is `active`, `vacant` and `in-review` are derived overlays) and **room
  occupancy derived from its sessions** (a room stores no occupancy of its own).
- **Artifacts**, their **provenance/lineage**, the seeded types (**brief**, **decision**, **note**)
  within the open, workspace-evolvable type set, and cross-scope discoverability/ownership.
- **Identity** — slug + short code, the floor/room convention (floor numbers monotonic, never
  reused), **composed task addresses** (`f3t1`) with the bare room as a human's shorthand while
  unique, rooms running in opening order round a floor, bare workspace-unique ids for open sessions,
  the **workspace's immutable id** (minted once, surviving move, rename, and clone) as what anything
  outside the record recognizes it by, identity-need-not-mirror-containment.
- **The dispatch / report / wake flows** and **forking** as concepts (mechanisms in
  [`../02-subsystems/02-messaging-coordination.md`](../02-subsystems/02-messaging-coordination.md)
  and [`01-scopes-and-personas.md`](01-scopes-and-personas.md)).

Every other slice links here rather than redefining these nouns.

## Open questions

- **Provenance depth**, and how a cross-task artifact reference is recorded so the borrower doesn't
  appear to own it. **Cross-task mutation:** what "specific guidance to alter another task's
  artifact" looks like concretely.
- **Dispatch routing.** _Settled:_ both paths hold — direct addressing when the sender knows the
  target, routing through the originating scope's status persona when it does not. The remaining
  **mechanism** is owned by
  [`../02-subsystems/02-messaging-coordination.md`](../02-subsystems/02-messaging-coordination.md).

_Recently settled here:_ the **per-level existence tests** (the hierarchy, above); **anchor** and
**workdir** as settled names (Anchor, above); the **two-tier artifact taxonomy** (Artifacts, above,
with the store); **composed task addresses** with the bare room as a shorthand and rooms running in
opening order, and **floor numbers** monotonic (Identity, above). Indexed in
[`../00-foundation/open-questions.md`](../00-foundation/open-questions.md).
