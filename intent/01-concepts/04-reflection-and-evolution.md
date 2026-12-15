# Reflection & Evolution

> **Layer:** intent · concept. The what & why; the _how_ is planned in
> [`../../design/`](../../design/). **Status:** living.

Ward is meant to **compound**: a workspace gets better the longer it is worked in, and Ward itself
improves over time. This file covers the **reflection loop** within a workspace — the inward axis of
that evolution. The outward axis, a workspace moving forward as Ward changes underneath it, is
[`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)'s; the two are related but deliberately not
conflated (_The relationship between reflection and migration_, below).

## Reflection is a family of goal-directed routines, not one routine

The single most important idea here: **reflection is scoped and goal-directed.** It is not one
undifferentiated "look back at everything" pass. Different reflections have different **goals** and
operate over different **scopes and intervals**, and Ward pursues several kinds:

- **Cadence reflection** — on a regular interval, over the work since the last reflection.
- **Scope-boundary reflection** — when a scope reaches a natural close, reflect over _that scope's
  arc_. When a **project finishes**, reflect at the project level: what went well, what didn't, what
  to improve, what to create, what to debate, what to introduce, what to do differently next time.
  Likewise when a **task closes**, reflect on that task — whatever its outcome; an **abandoned**
  close is often the richest arc to read (`03-work-lifecycle.md`, task states).
- **Recovery reflection** — when a cold-start recovery completes, reflect over the **recovery
  episode**: its recorded per-thread outcomes and the rounds' conclusions
  (`02-sessions-and-lifecycle.md`), plus the harness histories of the threads involved. A recovery
  that struggled — failed re-attaches, unresolvable handles, wakes that misfired — is concentrated
  evidence of recording gaps and brittle mechanisms; a clean one confirms the record was sufficient.
  **Why an event trigger:** the moment recovery ends is when the evidence is freshest and the
  human's pain most recent; waiting for a cadence pass would dilute exactly the focused, actionable
  signal reflection is scoped to catch.
- **Dream** — not over finished work but over what the workspace **already knows**: every level's
  notes, read together, retiring what stopped being true, merging what is said twice, and moving
  what sits at the wrong level (_Dream: tidying what the workspace already knows_, below).

> **Why scope the reflection?** This is the prime directive applied to reflection itself. A
> reflection that ranges over **all scopes at all times** yields **generalized**, weakly actionable
> improvements. A reflection with a **specific interest** — this project, this task, this kind of
> friction — yields **focused, actionable** ones. Directing attention is exactly what Ward exists to
> do, so it directs its _own_ introspection the same way.

The set of reflection types is **evolvable, not hard-coded.** New goals (a security retrospective, a
"what slowed us down" pass) can be added as the workspace learns what is worth reflecting on — the
same opinionated-but-evolvable pattern used everywhere (`03-work-lifecycle.md`).

### What reflection produces

Whatever its goal, a reflection proposes improvements to how the workspace works:

- **The notes each level keeps** — a floor's notes, and the workspace's own (the ground floor's):
  durable lessons about working at that level, one fact at a time, loaded by every session there
  behind Ward's part of the level's manifest ([`05-context-loading.md`](05-context-loading.md), the
  mutable tail). Sessions **append** to them as they learn; a reflection is how they are
  **rewritten**. _Why first:_ they are the smallest thing a reflection can improve, the one every
  session at that level reads, and the one the workspace always has a home for — a lesson that
  reaches the notes reaches the next session without anyone remembering to look.
- **Skills** — create or improve skills, capturing patterns so future agents do not rediscover them.
- **Tooling** — create or improve CLI tooling that removes recurring friction.
- **Personas** — **create, refine, retire, or recommend** personas in light of what worked and what
  surprised, to better fit the work the workspace actually does (fed by the teaching loop,
  `01-scopes-and-personas.md`).
- **Standards** — capture and evolve the **standards** work is held to (the bar the attending and
  residents set and refine), so a lesson learned once raises the bar for future sessions.
- **The repositories the work touched** — a lesson true of a repository (its guidance, its
  standards, its intent, its code) is carried into that repository as ordinary work, through its own
  review. _Why:_ what is true of a repository holds for everyone working in it, with Ward or
  without, and a lesson kept only in the workspace reaches only the sessions that read it there.
- **Ward itself** — surface improvements that belong upstream in the Ward CLI.

Reflection is **asynchronous and non-blocking**: it runs on its cadence or at a boundary and
produces proposals without interrupting active work. **Adopting** a proposal is a deliberate act
with a second meaning: it is the sanctioned moment the stable context prefix may be rewritten — the
**adoption boundary** of [`05-context-loading.md`](05-context-loading.md) — so improvement lands as
a batched, priced cache re-prime rather than continuous churn
([`../00-foundation/01-principles.md`](../00-foundation/01-principles.md) §12).

Adoption also has a **place**. Where adopted proposals change the workspace's installed artifacts or
its record, they land through the **stewardship path** — staged on a branch of the workspace's own
repository and carried to its main line by the human's gated merge
([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md), _journal and stewardship_), with the work
living in the **standing workspace project** alongside upgrades and migrations. The adoption
boundary is thereby a **merge**: previewable as one diff, landed as one deliberate act — the
batching above made mechanical. Proposals themselves remain ordinary artifacts; it is **adoption**
that is stewardship.

### What a note's date says

Every note carries a date, and it means one thing: **when the note's words were last written.** A
note written, rewritten, corrected, or merged from others takes the date of that edit; a note read
and left alone keeps its date, and so does one moved unchanged to another level. _Why this meaning:_
the date a reader can act on is how old the words they are relying on are — old words about
something that moves deserve a second look. The date a note was first written is lost to the first
rewrite, and a merge has several. "Last confirmed true" cannot hold either: a tidying pass does not
verify every note it keeps, and if it moved every date it read, every date would move at once and
say nothing.

**When the notes were last looked at is the pass's fact, not the note's.** It is answered by the
dated record of the reflection or dream that read them, which also says what it left unverified
(_Dream_, below). _Why:_ that is a fact about the whole reading, said once where it happened, rather
than stamped on every bullet the pass did not change.

**The date is not part of what a writer says.** When a session appends a note, it gives Ward the
words and Ward writes the date; a rewrite in a reflection or a dream sets it by the rule above.
_Why:_ a date that comes from two hands, in whatever form each chose, is a date no reader can trust
to mean one thing, and a writer who supplies one beside Ward's leaves the note dated twice.

## Reflection must scale by chunking and rolling up

We **cannot assume users reflect often, or often enough.** A reflection may have to cover a long or
very active interval — far more than fits in a single context window, or even several. So reflection
is a **map-reduce**, not a single pass:

1. **Chunk** the work into smaller pieces (by time, task, scope, or volume).
2. **Distill** each chunk independently to its **core learnings** — a small, dense summary that fits
   comfortably in context.
3. **Roll up** the distilled learnings into a **single coherent reflection** and its proposals.

**Why:** this keeps reflection tractable regardless of how much has accumulated, so a long-deferred
reflection degrades into _more chunks_ rather than failing. (How cross-chunk learnings that only
emerge in aggregate are preserved is an open question, `../00-foundation/open-questions.md`.)

### Why it stays cheap

Reflection processes only what is new since it last ran for a given goal; the workspace records
where each reflection last reached, so the next run knows its interval. (Whether the cursor is a
timestamp or something else is a _how_.)

## Reflection that is due: a floor is told its work is waiting

Reflection is asynchronous and nobody is made to run it, and we cannot assume anyone remembers to.
So Ward **derives, per floor, whether a reflection is due**, and says so. _Why tell at all:_ the
cost of waiting is real and grows quietly. A late reflection is still possible (it chunks, above),
but the harness histories it would read expire on their own schedule, and every week of unreflected
work is a week of sessions working without what the last ones learned.

- **Two rules, either of which makes a floor due:** enough closed work no reflection has covered, or
  the **oldest** such work waiting long enough. _Why two:_ each alone fails one kind of floor. A
  count alone never comes due on a quiet floor, whose two or three closed tasks would wait until
  their histories were gone; an age alone lets a busy floor pile up a month's work in a fortnight
  before anyone is told, and pays for it in chunks. Whichever comes first is the floor's actual
  need.
- **One rule, every surface.** Wherever Ward mentions it — where everything stands, a task's close,
  the self-diagnosis — it applies the same rule to the same record, so no two surfaces disagree
  about whether a floor is due. _Why:_ a reminder that one surface raises and another denies teaches
  the human to trust neither (§20's loop, applied to advice).
- **It warns; it never blocks, and it is never ill health.** The self-diagnosis reports a due floor
  as a recommendation, with the step that would act on it, and the workspace stays healthy. _Why:_
  health is the agreement between the record and the world
  ([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md), _Workspace integrity_), and unreflected
  work breaks nothing; reporting it as a failure would bury the real failures among reminders, and
  stop a caller that waits for a healthy answer over something that was never wrong. Reflection
  stays non-blocking (above) at the moment it is asked for, too.
- **The cadence is the workspace's to set, and a floor's to override — including off.** The
  workspace carries a default; a floor may set its own, or say it wants no reminder at all. _Why:_
  floors differ — a busy development floor and a floor of occasional personal errands do not need
  the same rhythm, and a floor whose work leaves nothing to learn should not be nagged. Ward's
  shipped default exists so a new workspace gets the reminder without configuring anything.
- **The setting lives in the record and travels with it, never in one machine's configuration.**
  _Why:_ the cadence is a fact about the floor, not about the computer looking at it. Two machines
  sharing a workspace must agree on whether a floor is due, and a floor's rhythm must survive a
  fresh clone (§3) — exactly what the global-state boundary keeps out of per-machine configuration
  ([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md), _What may live outside the workspace_).
  It is changed through Ward, like every record write (§17).
- **"Due" is derived, never stored.** It is a reading of the reflection cursor against the floor's
  closed work and the floor's cadence, recomputed wherever it is asked (§16, §17). _Why:_ a stored
  flag would be a second copy of what the cursor already says, and would go stale the moment a
  reflection lands or a task closes on another machine.

Being told is the whole trigger: **nothing starts a reflection by itself.** A human, or an agent
they have asked, runs it. (Whether Ward should ever start one — and what would run it when nobody is
attached — stays open: _Open questions_, below, and _What runs the cadence_ in
[`06-workspace-lifecycle.md`](06-workspace-lifecycle.md).)

## Dream: tidying what the workspace already knows

Every other member of the family reads **finished work** and proposes what to learn from it. Dream
reads what has **already been learned** — the notes — and makes it truer and cheaper to read.

**Why it is needed.** Notes grow by appending: each session adds what it learned, and a reflection
rewrites one floor's at a time. Over months a note stops being true (the quirk was fixed, the tool
replaced), the same lesson is written on two floors, and a fact about the whole workspace sits on
the floor where it happened to be learned. Every session at that level pays to read all of it — the
prime directive's cost (§1, §12), charged on every start, for words that no longer help.

- **What it does.** It retires notes that are no longer true, merges duplicates, moves a note to the
  floor or level where it belongs, and otherwise makes the notes shorter and clearer. **Each
  retirement states its reason** in the dream's summary. _Why:_ a retired note is something someone
  once learned; its reason is what lets the human judge the deletion at review, and what keeps the
  "why it went" when the note itself is gone.
- **What it may read.** Every floor's notes and the workspace's own, and — read-only — the
  repositories' main lines, to check whether what a note describes still exists. **Not** session
  histories. _Why:_ dream's question is whether what we know is still true and well placed, not what
  happened; the repositories answer the first, and histories are large, held per machine, and
  expiring. Keeping the input to the notes keeps a dream one small pass.
- **Why it spans every floor at once, where reflection is per floor.** Reflection is scoped because
  a focused interest yields actionable lessons and a floor's histories are too large to read
  together (_Why scope the reflection?_, above). Neither reason holds here. Duplicates and misplaced
  notes are **relations between floors** — visible only when every floor's notes are in view at
  once, and invisible to any one floor's pass. And the input is small (a few hundred lines in a
  long-lived workspace), so one pass over all of it is tractable. A dream may still be focused on
  one floor when that is all the human wants tidied. This is a deliberate deviation, and its reason
  is the point: scope follows where the evidence lives.
- **It never moves a reflection cursor.** _Why:_ the cursor records which finished work has been
  read for lessons. A dream reads none, so advancing it would hide unreflected work from the next
  reflection — the lessons in it lost without anyone deciding to lose them.
- **It is a proposal, landed by the human.** A dream is stewardship work exactly as a reflection is:
  a task in the standing workspace project and a worktree of the workspace's own repository, where
  the notes are edited and nowhere else, its summary recorded with the change, and the **human's
  merge** the only way it lands; left unmerged, nothing has changed
  ([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md), _journal and stewardship_). _Why:_ the
  notes are in every session's stable context, so rewriting them is an **adoption boundary**
  ([`05-context-loading.md`](05-context-loading.md)) — a batched, priced cache re-prime — and
  deleting knowledge is a decision the human should see as one diff, not discover later as a gap.
- **It comes due too.** Notes grown past a size, or long enough since the last dream, make a dream
  due, reported with the same posture as a due reflection — a recommendation, never ill health — and
  configured in the same workspace settings (above). _Why:_ the same reasons — nobody remembers, and
  the cost grows quietly — with a different measure, because what accumulates here is text to read
  rather than work to learn from.
- **The size is each floor's; the clock is the workspace's.** The size a floor's notes may reach is
  a workspace default that a floor may raise or lower but never turn off, kept in the record as the
  reflection cadence is (_Reflection that is due_, above); how long since the last dream is one
  setting for the whole workspace. _Why the size is per floor:_ a floor's notes are what every
  session there pays to load, and floors earn different amounts — a busy, intricate floor holds more
  that is true and said nowhere else than a floor of occasional errands. One size for every floor
  has to be set for the floor that needs the most, and then lets every other floor grow to it
  unremarked: the pressure is lost exactly where keeping it was cheap. _Why the clock is not:_ a
  dream reads every floor in one pass (above), so when one is due is a question about the workspace,
  not about any one floor. _Why a floor cannot turn the size off:_ every floor's notes are loaded by
  every session there, so every floor's notes always feel the size's pressure; the workspace's clock
  is not a substitute, since it measures time since the last dream and says nothing about one
  floor's notes outgrowing what its sessions should pay to load.
- **What it lands is found at once.** Searching the record answers from the record as it stands, so
  notes a dream rewrote are what the next search finds, with no step of the dream's own. _Why it
  matters:_ a tidied note that search still answered with its retired wording would undo the tidy
  for anyone who looked it up rather than loaded it. (Search refreshes before it answers —
  [`design/0095`](../../design/0095-record-search/README.md).)

## The relationship between reflection and migration

Two axes of evolution, not to be conflated — which is why they are described in different slices:

- **Reflection** improves a _single workspace_ from _its own_ accumulated experience and teaching
  loop. Driven by what happened inside it. **This slice.**
- **Migration/update** brings a workspace in line with a _new version of Ward_. Driven by changes to
  the CLI, external to the workspace. The version stamp, update vs. migrate, and the reconciliation
  of artifacts the workspace has customized are
  [`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)'s.

One looks inward at experience; the other outward at the evolving platform. Both keep the workspace
healthy over long timescales, and they meet at the artifacts each is allowed to change: reflection
**proposes** improvements to the workspace's own skills, personas, and standards, while an upgrade
**proposes** Ward's new defaults for the same artifacts — and in both directions the workspace's
customizations are folded in deliberately, never overwritten (§14).

## Canonical home for

- **Reflection as a family of goal-directed routines** — cadence, scope-boundary, recovery, and
  dream — and _why_ it is scoped rather than "look at everything."
- **The notes each level keeps** as reflection's first product — appended by sessions, rewritten by
  reflection and dream — and **what a note's date says**: when its words were last written, written
  by Ward on an append, never by the writer.
- **Reflection due** — the per-floor reminder: two rules (uncovered count, oldest age), one rule on
  every surface, a warning never a failure, a cadence the workspace sets and a floor overrides or
  turns off, kept in the record rather than per machine, derived rather than stored.
- **Dream** — what it reads and changes, why it spans every floor where reflection is per floor,
  that it never moves a reflection cursor, that it lands only through the human's merge, its own due
  reminder (a size each floor may raise or lower but never turn off, one clock for the workspace),
  and that what it lands is found by search at once.
- **The map-reduce shape** (chunk → distill → roll up) and the **reflection cursor** that keeps it
  incremental.
- **That reflection is asynchronous and produces proposals**, not silent edits — with adoption
  landing through the stewardship merge, in the standing workspace project (both
  [`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)'s).
- **The two axes of evolution** and why they are not conflated — inward from experience (here),
  outward from a new Ward ([`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)).

The build of each (default goals, chunk heuristics, cursor form) is planned in
[`design/`](../../design/).

## Open questions

- **Reflection-type taxonomy.** Which goal-directed reflections ship by default, and how a new type
  is added.
- **Cadence/boundary triggers — narrowed.** Settled: recovery completion is an event trigger, and
  cadence reflection and dream are **human-initiated on a derived reminder** — a floor is told when
  its reflection is due by count or by age, a workspace when its notes need a dream, each on a
  cadence kept in the record (_Reflection that is due_ and _Dream_, above). Still open: whether Ward
  should ever **start** a reflection itself rather than say one is due (which meets _What runs the
  cadence_, [`06-workspace-lifecycle.md`](06-workspace-lifecycle.md)); and whether a scope-boundary
  reflection — a project finishing, a task closing — is fired at the boundary or, as today, folded
  into the floor's next due reflection.
- **Cross-chunk learnings.** How insights that emerge only in aggregate survive the roll-up.

(_Versioning, migration, and reconciliation moved to
[`06-workspace-lifecycle.md`](06-workspace-lifecycle.md), which carries their open questions —
including migration safety._)
