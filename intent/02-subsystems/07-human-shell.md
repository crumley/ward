# Subsystem: Human Shell / Interaction Layer

> **Layer:** intent · subsystem (seam). The contract any design must honor; the _how_ is planned in
> [`../../design/`](../../design/). **Status:** living.

## Responsibility

The thin convenience layer through which a human **drives Ward interactively**, plus the **usage
signal** it produces — and the shape of the structured CLI underneath it. Serves the two-audiences
principle (§8) and feeds the compounding loop
([`../01-concepts/04-reflection-and-evolution.md`](../01-concepts/04-reflection-and-evolution.md)).

## Constraints any design must honor

- **All real logic lives in the Ward tool;** this layer only plumbs to it and presents results.
  _Why:_ keeping it thin keeps the core testable and portable across shells.
- **The structured CLI is organized around nouns and verbs** — nouns are the domain concepts
  (workspace, project, task, worktree, room, session, repo), verbs are the operations (create, list,
  open, close, resume, dispatch…). _Why:_ a noun/verb structure is discoverable and predictable for
  both audiences and stays coherent as it grows.
- **The machine-readable output contract is discoverable from the tool itself.** The structured
  CLI's machine-readable output shapes are **self-describing**: the running tool can state them, so
  an agent never has to read Ward's repository to learn a shape, and what it learns cannot drift
  from the build it is calling. _Why:_ a contract documented only beside the source is one the agent
  audience (§8) must go looking for, and one that can silently disagree with the binary in hand
  (§6). (The exact verb is a design choice; the capability is the constraint.)
- **The interactive layer adds mnemonic shorthands** for common operations — thin plumbing,
  **evolvable** as telemetry reveals real usage. And because churn is expected, churn must be
  **deliverable**: whatever installed form the shorthands take in the human's shell configuration,
  that form is **cheaply re-obtainable** from the tool, and its **staleness is visible** — surfaced
  with the same posture as version skew (below): through the surfaces where the human looks for what
  needs them, never as chatter on every invocation. _Why:_ an evolvable set that quietly fossilizes
  in the human's shell configuration is worse than a fixed one — the human keeps yesterday's
  shorthands while believing they hold today's.
- **Supply nouns by recognition, never by recall — and make it delightful.** Making the human recall
  an exact handle, or re-run a command with the right flag, is precisely the friction Ward exists to
  remove; a verb that needs a noun (a command that needs a **room**, say) must offer a low-ceremony
  way to pick it from the valid candidates. Ward owes this through **two mechanisms**, distinct in
  where they run and what they can show, serving that one purpose. _Why:_ the prime directive is to
  spend the human's attention only where a real decision is needed
  ([`../00-foundation/00-vision.md`](../00-foundation/00-vision.md)). This is a **quality bar, not
  just a feature** — fast, low-ceremony noun resolution is the difference between a tool people
  fight and one they reach for.
  - **Shell completion** — Ward **autocompletes** partially-typed nouns, verbs, and identities at
    the shell's own completion surface. It runs **out of process, before any command exists**: no
    TTY, no prompt, and so no agent hazard — a human-audience affordance that is harmless to every
    other caller. Its cues are **limited to what the shell's completion protocol carries** — the
    candidate plus a plain-text description (the slug behind a code, the main line behind a repo
    name); the accent-and-glyph requirement below does **not** apply at this surface, where it is
    unbuildable, not merely unbuilt. _Why the split matters:_ completion is the cheap, always-on
    half — every noun it fills in is a picker session that never needs to happen — and it must be
    shippable and judgeable on its own, not read as a partial build of the picker.
  - **Interactive resolution (the picker)** — a mode the human **enters deliberately**, by
    explicitly asking for a pick; it is **independent of shell completion**, not a side effect of
    omitting an argument. In it, the human is **prompted to quickly pick what they meant** from the
    valid candidates, shown with the richest cues the picking surface can carry — at best the full
    set the human already holds, identity handle plus **accent color and type glyph**
    ([`05-visual-theming.md`](05-visual-theming.md)), so "the blue 🗂️ one" is selectable, not just
    `4A12`. The constraints are three: **deliberate entry**, a **deterministic result for every
    non-interactive invocation**, and **unreachable by an agent caller**. **Where** the picking runs
    is an implementation choice with a stated consequence: a picker at the shell layer is cheap and
    agent-safe but limited to the text cues that surface can carry; a picker Ward runs in its own
    process, owning its rendering and branching on caller identity, is what unlocks accent and
    glyph. _Why explicit entry:_ a prompt that springs from a missing argument makes the same
    invocation blocking or failing depending on who typed it; a deliberately entered mode keeps
    every non-interactive invocation deterministic for both audiences. _Why the venue is free:_
    everything this mode protects is held by those three constraints; pinning where it runs would
    only forbid a cheaper surface that delivers the same deliberately-chosen pick — the constraint
    serves the human's delight, and must never argue against a surface that delivers it.

  **The three constraints govern every interactive moment this layer takes, not only the picker** —
  and **deliberate entry is satisfied by demonstrable presence** as well as by an argument the human
  typed. The case that establishes it: when a **foreground run the human just exited** returns the
  terminal, the shell may ask them one thing about it — whether that session is done
  ([`../01-concepts/02-sessions-and-lifecycle.md`](../01-concepts/02-sessions-and-lifecycle.md),
  where the answer is the human's close and never Ward's). A second: when a **resume or attach the
  human typed at a terminal is refused** because the session has nothing to resume, the shell may
  ask whether to close it and open a fresh one in its place. That answer is also the human's close,
  never Ward's, and since a missing history may be a lost conversation, its default keeps the
  session. The other two constraints hold literally and unchanged: a **deterministic default**, the
  question **pre-answerable** so any invocation can settle it in advance, and nothing ever asked of
  an agent caller or of one whose streams are not terminals. _Why presence counts:_ what the entry
  rule protects against is a prompt springing from a missing argument, which makes the same
  invocation blocking for one caller and failing for another; a foreground run the human started and
  left is not ambiguous about who is there, and it is the one moment their answer costs them nothing
  to give.

  **Ward prefers the full address when it speaks.** Where a noun has both a full address and a
  shorter accepted form, what Ward **prints** is the full one, and it **accepts the shorthand while
  that shorthand is unique** — refusing, with every candidate named, when it is not. _Why:_ a
  shorthand that is unique today is ambiguous the moment a second holder appears, so a human who
  copied one off a listing has copied something that will stop working; and completion offers the
  full form for the same reason — a menu must never fill in a word the verb would then refuse.

  _Asymmetry (§8):_ all of these are **human-audience** affordances; an **agent** caller (which
  declares itself, below) passes explicit context and gets **deterministic** handling — a missing
  argument outside the picker is a deterministic error naming the fix, never a blocking interactive
  prompt, and a question a present human would be asked is simply not asked of it.
- **"What needs me?" is a first-class query.** What the surface presents is **everything waiting on
  the human**, from two springs: the requests **addressed** to them — gated actions awaiting
  authority (§18), toil the machinery surfaced (what is blocked, conflicted, ready —
  [`../01-concepts/03-work-lifecycle.md`](../01-concepts/03-work-lifecycle.md)), wakes the human
  asked for — recorded by the messaging seam
  ([`02-messaging-coordination.md`](02-messaging-coordination.md)) — and the conditions
  **derivable** from the record and the world's live state (for example, a task's PR set fully
  merged and awaiting the gated close, changes requested awaiting action, work aimed at a target
  that cannot deliver it — a PR based on a branch that is not the main line —, version skew), which
  are presented directly and **never stored as requests just to be presentable** (§17). This layer's
  job is to present both as **one glanceable, deduplicated answer**, and to make acting on each —
  grant, decline, jump to the session — one step; which items are recorded and which derived is the
  implementation's business, invisible at the surface. Where a condition is derivable but its
  **addressee** is not — a review pending on a reviewer the record does not name is the standing
  case — the surface **presents it rather than dropping it, and presents it as either-way**: naming
  both the act the human would take if the item is theirs and the waiting if it is not. _Why the
  either-way form:_ the two failure modes are asymmetric in the same direction as §20's. Claiming an
  attribution Ward cannot support tells a human to act on what is not theirs and trains them to
  distrust the whole surface; omitting the item leaves the surface silent about the state most
  delivered work sits in, which is exactly the "answer scoped to what happened to be recorded" this
  constraint exists to forbid. Saying both costs a word and is true. _Why:_ the human's attention is
  the scarcest context in the system
  ([`../01-concepts/01-scopes-and-personas.md`](../01-concepts/01-scopes-and-personas.md), the
  human); a workspace that can restore a dozen threads but cannot say which one is waiting on its
  human has managed everyone's context but theirs — and an answer scoped to what happened to be
  recorded would be exactly such a workspace, silent about the waiting it could have derived.
- **The human is the default caller; agents identify themselves.** A human typing in their own shell
  declares nothing. An agent caller carries its context — persona, scope, working directory — via an
  **ambient signal Ward sets when it starts an agent** (an environment variable and fields
  propagated to subprocesses); when that signal is present Ward **requires** the context, when
  absent it requires nothing. _Why:_ remove ceremony from the common interactive case while still
  capturing rich provenance from the side that can afford to be explicit.
- **Record command usage as local telemetry** — one row per **command the caller invoked**, carrying
  the caller's context **as it exists**: working directory, scope as far as it resolves, and
  human-or-agent today; persona as it comes to exist. It is **local and personal** (§4) and
  **never** surfaced to remote artifacts. **Machinery invocations the interaction layer makes of
  itself are not usage and are not recorded** — a shell-completion callback today, anything of the
  same kind later: from the caller's seat they never ran Ward; the surface's own plumbing did.
  _Why:_ over time the signal is analyzed (a natural reflection type) to decide what needs a new
  alias, which flows are clumsy, which tooling is missing — how the interaction layer compounds —
  and rows written per keystroke would bury the commands under the machinery, degrading the very
  analysis this constraint exists to enable. Rows are recorded in the enclosing workspace; an
  invocation outside any workspace records nothing.
- **Settled work leaves the glanceable surface, and stays retrievable.** Work that has been finished
  for longer than a stated window drops off the surfaces that answer "where does everything stand?"
  and "what needs me?", and is shown again **on request**. The surface **says what it left out** and
  how to see it, and the record itself is untouched — nothing is deleted, and nothing is hidden from
  a caller who asks. _Why:_ these surfaces exist to route attention, and a listing that never
  forgets defeats that by volume long before it stops being complete — a glance in which two live
  items sit among seventy finished ones has spent the human's attention on exactly what it was built
  to save. Silently filtering would be the opposite failure (§20), which is why the window and its
  escape are both stated at the surface. A floor is finished only once it has been **closed**: a
  **vacant** floor — open, with no task in flight — stays on the glance and says it is vacant
  ([`../01-concepts/00-domain-model.md`](../01-concepts/00-domain-model.md), Project). _Why:_ it is
  still where its next task will land, and a floor that dropped off the glance between tasks would
  read as gone when it was only between tasks.
- **Workspace- and scope-aware from any working directory.** Invoked anywhere **inside** an
  initialized workspace — at the root or deep in a subdirectory — Ward **discovers the workspace
  itself**, with no flag and no "which workspace?" prompt. It goes further: when the working
  directory sits inside a known structure (a worktree → room → task → project), Ward **derives the
  scope from the location** and does not make the human restate what the directory already implies.
  _Why:_ the prime directive is to spend the human's attention only where a real decision is needed
  ([`../00-foundation/00-vision.md`](../00-foundation/00-vision.md)); making someone name the
  workspace or scope they are standing in is exactly the friction Ward exists to remove. _Asymmetry
  (§8):_ this is a **human-audience** affordance — an **agent** caller may still be **required** to
  pass scope explicitly, since it is cheap for an agent to be precise and explicitness keeps its
  calls deterministic. _The boundary:_ the locations that imply scope are the **occupied work
  locations** — the anchors a caller works in (a worktree, a workdir, a room's working directory) —
  **never the record tree** that describes them: standing among a task's records is browsing the
  ledger, not doing the work. _Why:_ occupation is a deliberate act that names its purpose; a browse
  location that silently targeted a write would spend exactly the attention this constraint exists
  to save, on the least recoverable kind of mistake.

  **Outside a workspace**, the same reasoning holds: a human in a neutral directory who has one
  workspace should not have to restate what their machine already implies. There Ward **may resolve
  to a registered default** for a **human** caller — **echoing what it resolved**, never prompting —
  and **refuses** that resolution to a declared **agent**, which must stand in a workspace or name
  one explicitly. Verbs whose **purpose** is to answer about the registry itself serve both
  audiences from anywhere: there the registry is the subject of the query, not an inference about
  the caller's location.
- **An editor opens at a scope.** The human can open their editor on a **floor** or on a **task** by
  naming it, the way they name it everywhere else. A floor's window holds the repositories the floor
  claims, shown at their main line and **not editable there**, and the floor's work in progress, one
  folder per anchor, each named by its task's address and slug. The ground floor's window holds
  every repository, the ground floor's work in progress and the workspace itself, since its work is
  the workspace's upkeep. A task's window holds that task's anchors. Every window wears its floor's
  visual identity ([`05-visual-theming.md`](05-visual-theming.md)). _Why these scopes:_ the floor
  and the task are what the human thinks in, and gathering the right folders by hand at every task's
  open and close is exactly the toil Ward exists to absorb. _Why read-only:_ a canonical checkout is
  a reference copy that is never worked in
  ([`../01-concepts/00-domain-model.md`](../01-concepts/00-domain-model.md), _Repositories and the
  main line_), so a window that let it be edited would invite the one change that must travel
  through an anchor instead. What a window holds is **derived from the record, never recorded**:
  Ward writes it when asked and refreshes it wherever it already lays out the floor's working
  places, so an open window gains and loses anchors as work opens and closes, and it goes when the
  floor's working places do. _Why derived:_ it is a view of facts the record already carries, and a
  stored copy would drift from them. **Which editor runs, and how, is the machine's:** the command
  Ward executes to open one lives on the global axis, written by this machine's human, never in a
  record a pull can change. An **agent** caller is given what was written and where, and no window
  is opened for it. _Why:_ a window is the human's surface, and an agent that opened one would put
  on the human's screen something they did not ask for.
- **Long free-text arguments accept a file, not only an inline string.** Any argument that can carry
  substantial text — a brief's title or body the clearest case
  ([`../01-concepts/00-domain-model.md`](../01-concepts/00-domain-model.md), Briefs) — must accept a
  **file** as well as an inline value. _Why:_ long inline text is where **agents** struggle most
  (shell escaping, newlines, quoting), and a malformed brief corrupts the handoff; a file argument
  removes the failure mode, and helping the agent here helps the human downstream (§8).
- **A self-diagnosis command.** Ward offers a **`doctor`-style** command that inspects the machine,
  the current working directory, and the workspace, reports what is healthy, and **recommends
  improvements** — including **optional external tools Ward can take advantage of when installed**.
  For such a tool, healthy means **capable, not merely present**: installed but unable to serve —
  unauthenticated, unreachable, expired — is a distinct finding with its remedy, because
  installed-but-broken is likelier a misconfiguration than a choice, and catching misconfiguration
  is what a diagnostic is _for_. The check set also closes the degradation loop (§20): **any
  "unavailable" another verb can honestly report must be a condition doctor can name and explain** —
  a surface that degrades pointing at a tool doctor then green-lights has spent the human's
  attention twice and answered nothing. _Why:_ a well-designed CLI guides the user to a good setup
  instead of failing cryptically when one is missing, and surfacing optional capabilities is how
  Ward stays opinionated without being brittle. (The exact verb — `doctor` or the prevailing
  convention — is a design choice; the **capability** is the constraint.) _What it checks_ — the
  machine **preconditions** and the **integrity** of the record against the world, plus the repair
  posture that decides what it may fix versus report — is
  [`../01-concepts/06-workspace-lifecycle.md`](../01-concepts/06-workspace-lifecycle.md)'s; this
  layer owns only the surface. It must also work **outside** a workspace, where only the machine can
  be checked. _Why:_ the first run happens before any workspace exists.
- **Version skew is surfaced, not nagged.** When the CLI and the workspace are different generations
  ([`../01-concepts/06-workspace-lifecycle.md`](../01-concepts/06-workspace-lifecycle.md)), that
  fact reaches the human through the **"what needs me?"** surface above, and reaches a declared
  **agent** caller as a deterministic result it can act on — never as prose in output the agent must
  parse around (§8). _Why:_ a condition that blocks structural writes is exactly a request for the
  human's attention, and repeating it as chatter on every invocation trains both audiences to ignore
  it.
- **Opinionated configuration, global and workspace-local.** Ward's configuration follows the
  conventions of well-designed CLIs on **both** axes: **global** behavior that holds regardless of
  working directory, and **workspace-local** behavior that takes effect once the working directory
  is inside an initialized workspace. _Why:_ a delightful, predictable developer experience is a
  stated **quality bar**, not a nicety — a tool people reach for configures itself the way the best
  CLIs do, and a location-blind or surprising configuration model is friction the prime directive
  rejects. **What may live on the global axis is bounded** by
  [`../01-concepts/06-workspace-lifecycle.md`](../01-concepts/06-workspace-lifecycle.md)'s
  global-state boundary: preferences and conveniences only — never anything the understanding or
  resumption of work depends on. Which axis wins is settled, **per key**: the workspace-local axis
  overrides the global one **key by key**, never as a whole block, and a key set at neither level is
  **unset** — not defaulted by either. A **collection-valued** setting **replaces** at the level
  that sets it rather than merging into what a broader level offered, so an empty collection is a
  value and means "none". _Why:_ the narrower layer must be able to **un-say** what the broader one
  added, not only add to it — merging leaves a human unable to remove a global entry from inside the
  workspace that disagrees with it, and whole-block override would make setting one key silently
  discard every other. (Composition into an agent's context is the same tension without the same
  answer — [`../01-concepts/06-workspace-lifecycle.md`](../01-concepts/06-workspace-lifecycle.md),
  _Deletion, not just shadowing_.) These two axes are the rungs configuration resolves on **today**:
  the narrower rungs of the model-selection ladder
  ([`04-model-selection.md`](04-model-selection.md)) — project, task, room/session — are **not yet
  built**, so a harness, model, or thinking-depth choice presently holds for a whole workspace and
  cannot yet be made for one task. The ladder's promise stands; this line keeps it honest until
  resolution is widened. Two settings reach the project rung: a **floor's reflection cadence** and
  the **size a floor's notes may reach before a dream is due** are each a workspace-local default
  that a floor's own record may override, and neither is ever set on the global axis, because each
  is a fact about the floor that every machine sharing the workspace must agree on
  ([`../01-concepts/04-reflection-and-evolution.md`](../01-concepts/04-reflection-and-evolution.md),
  _Reflection that is due_ and _Dream_).
- **A guided setup, runnable at any time.** Ward offers a **guided, interactive setup** that walks
  the human through inspecting and changing that configuration — the **global** axis always, the
  **workspace-local** axis additionally when invoked inside a workspace — and the workspace choices
  Ward installed as defaults (the persona cast the clearest case;
  [`../01-concepts/06-workspace-lifecycle.md`](../01-concepts/06-workspace-lifecycle.md)). It is
  **not a first-run wizard**: it is re-runnable whenever something should change, presents current
  values rather than blank prompts — and, where a choice depends on an external capability, that
  capability's **live health** (the same precise findings doctor reports, §20), so the human enacts
  change against reality rather than assumption — and **converges** — a run changes only what the
  human chooses, the same idempotency creation inherits (§6). _Why:_ configuration reachable only by
  knowing which file or flag to edit makes discovery the human's job; a guided pass over what is
  configurable is the interactive-resolution quality bar (above) applied to configuration.
  _Boundaries:_ it does **not** create a workspace as a side effect — creation stays a deliberate,
  located act
  ([`../01-concepts/06-workspace-lifecycle.md`](../01-concepts/06-workspace-lifecycle.md)) — and
  `doctor` stays the diagnoser: doctor **reports and recommends**, setup is where the human
  **enacts** change, guided. _Asymmetry (§8):_ a human-audience affordance; an agent changes
  configuration through the structured noun/verb surface and is never routed into a guided flow.
  (The exact verb — `setup` or the prevailing convention — is a design choice; the capability is the
  constraint.)
- **Verbs read true to the operation.** A CLI verb matches what it does: the per-thread open→running
  operation is **`resume`**; the workspace-wide cold start that re-attaches every in-flight thread
  reads as **`attach`** (or "resume the workspace"), **not** `recover`
  ([`../01-concepts/02-sessions-and-lifecycle.md`](../01-concepts/02-sessions-and-lifecycle.md),
  Recovery). _Why:_ the verb is a primary discoverability surface; a name that mismatches the act
  makes both audiences guess.

## What this is NOT

- **Not a requirement that humans authenticate or self-describe** — the **absence** of the agent
  signal _is_ "human," and nothing more is asked of them.
- **Not a fixed alias set** — aliases are expected to churn as telemetry reveals real usage.
- **Not interactive prompting of agent callers.** Pickers and autocomplete are for the **human**; a
  declared agent passes explicit arguments and receives a deterministic result or error, never a
  blocking prompt (§8). _Why:_ a hidden prompt would stall an autonomous agent and break
  determinism.
- **Not telemetry that ever leaves the workspace** — it is local, like everything personal.
- **Not location-blind.** Inside a workspace, Ward does not ask the human which workspace or scope
  they are in when the working directory already determines it; "which workspace?" is never a
  prompt.

## Canonical home for

- The **human-shell contract** (thin CLI plumbing), the **noun/verb CLI shape**, **interactive
  resolution and autocomplete of missing/ambiguous arguments** (a delightful, human-audience
  affordance) and the **three constraints that govern every interactive moment** — deliberate entry
  (satisfied by demonstrable presence), a deterministic result for every non-interactive invocation,
  and unreachable by an agent caller — the **"what needs me?" attention surface** (one glanceable,
  deduplicated answer over the recorded requests to the human, including the **either-way**
  presentation of a condition whose addressee the record cannot decide), **workspace/scope-awareness
  from any working directory**, **opening an editor at a scope** (a floor's or a task's window,
  derived from the record, its launch command the machine's), **file inputs for long free-text
  arguments**, the **`doctor` self-diagnosis** capability (its _surface_ — what it checks is
  [`../01-concepts/06-workspace-lifecycle.md`](../01-concepts/06-workspace-lifecycle.md)'s),
  **surfacing version skew through the attention surface rather than as output chatter**,
  **opinionated global + workspace-local configuration** (workspace overrides global **per key**;
  collection-valued settings **replace** at the level that sets them), the **guided setup**
  capability (any-time, convergent, current-values-first, human-audience; never a side-effect
  workspace creator), **verbs that read true to the operation**, the **human-default caller
  identity** rule, and **local usage telemetry**.

## Left to implementation

- The exact command tree and naming; **the interactive picker and autocomplete UX — how candidates
  for a missing/ambiguous noun are sourced, scoped, and ranked, and how their visual cues (accent,
  glyph) are rendered in the prompt**; the guided setup's step set and which configuration and
  installed choices it walks through; the specific environment-variable name and the set of context
  fields it carries (which required vs. inferred); the initial alias bindings; the telemetry storage
  format, fields, and analysis tooling; **how the workspace root and the enclosing scope are
  discovered from the working directory** (the marker file and walk-up mechanism); the **`doctor`
  check set** and which optional external tools it knows about; and the **file-argument
  conventions** (which arguments accept a file path, `-`/stdin, or an `@file` form); **which editor
  is opened by default, the form of what it is handed, how a window is titled and tinted, and how
  "not editable there" is expressed to it**. Planned in [`design/`](../../design/).

## Open questions

- **Caller-identity enforcement** — pin the exact ambient mechanism and what is _required_ vs.
  inferred.
- **Candidate scoping and ranking for interactive resolution.** When a noun is missing or a visual
  reference ("the blue one") is ambiguous, which candidates are offered and in what order — the
  visible/contextual set first, recency, scope proximity? (Pairs with the theming seam's
  ambiguous-visual-reference question, [`05-visual-theming.md`](05-visual-theming.md).)
- **Telemetry analysis loop** — is it a dedicated reflection type
  ([`../01-concepts/04-reflection-and-evolution.md`](../01-concepts/04-reflection-and-evolution.md))?
