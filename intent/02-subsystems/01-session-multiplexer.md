# Subsystem: Session Multiplexer

> **Layer:** intent · subsystem (seam). The contract any design must honor; the _how_ is planned in
> [`../../design/`](../../design/). **Status:** living.

## Responsibility

Host **live agent sessions** so they can be started, attached to, observed, detached from, and
resumed — by both humans and agents — and survive a human walking away. It is where a session is
**running**; the store is where it is **open**
([`../01-concepts/02-sessions-and-lifecycle.md`](../01-concepts/02-sessions-and-lifecycle.md)).

## Constraints any design must honor

- **Start** a session for a given scope/identity — the **baseline** any design must offer. A session
  may legitimately be **hosted in the caller's own terminal**, in the foreground: the
  harness-neutral, dependency-free rung, and the one that is available before any hosting technique
  is. The consequence is named, not hidden — such a session **ends when the terminal does**. _Why
  that is admissible:_ nothing essential depends on liveness (below); the record is the truth and
  resume rebuilds the thread from it, so a session that dies with its terminal loses a process, not
  a thread.
- **Keep it alive when detached** — the capability the multiplexer **adds** on top of that baseline.
  _Why:_ work must survive a human walking away and be **re-attachable** rather than restarted, and
  that is worth a hosting dependency where detachment is actually needed. _Why it is stated
  separately:_ paired with start it reads as one indivisible requirement, so a foreground start
  looks like a violation of the seam rather than what it is — the plainer of two techniques serving
  one contract (§19), with detachment added when the work asks for it.
- Let a human or agent **(re-)attach**, and **observe read-only**. **Attach is interactive by
  default**: the plain act joins the session's input, and watching without writing is always
  available as a deliberate extra act — observe — rather than the default. Concurrent attach is
  **shared by design**: two attachers to one session share its one input, and nothing obliges a
  design to make attach single-writer. **Observe is the protected grain** — however many watch,
  observing never writes. _Why:_ attaching is most often done to take part, and the common case is
  one human on several terminals, so the default serves acting; what must be guaranteed is watching
  without disturbing. Which act is the default is a usage question, revisited from command telemetry
  ([`07-human-shell.md`](07-human-shell.md)) rather than fixed here. A host may offer joining only
  through a client elsewhere. Then attach names where the session is and how to join it, or asks a
  connected client to show it, and never pretends to have joined; observe may be any view that never
  writes, however coarse. _Why:_ what the constraint protects is that a human can reach the run and
  that watching never disturbs it, and both hold when the joining terminal is on another machine.
- **Map a recorded session reference** (its identity and **harness handle**) back to a live session
  — to **attach** when it is running, and to **re-create** it (a resume into the host) when it is
  not — and **make sure the mapped-to live session belongs to the record**: confirm it by evidence
  the launch placed in it, or bind through an identifier structured so that nothing else comes to
  wear it by accident; never by a bare name or address alone. The link **outlasts change**: some
  identifiers move over a session's life (a name is edited, a re-created session gets a new
  address), and the session stays linked to its record through every such move — the binding rests
  on what does not move, or the record follows what does. Joining a live process and rebuilding a
  stopped one are different acts with different words
  ([`../01-concepts/02-sessions-and-lifecycle.md`](../01-concepts/02-sessions-and-lifecycle.md));
  _why the check:_ every host address (a name, a socket path, a pid, a window id) is recyclable, and
  a mapping satisfied by a stranger attaches a human to the wrong run.
- **The live host is a cache over the record, never the source of truth** (§16). Nothing essential
  lives _only_ here; if every pane vanished on a reboot, the record would still hold every open
  thread and recovery would rebuild the live state. _Why:_ liveness is fragile and machine-local;
  treating a pane as authoritative loses threads at the reboot — the moment the system exists to
  protect. A host may bring a run back after its own restart. Ward adopts such a run as the recorded
  session's only when it is bound to the record as any live run must be (above), by an identifier
  nothing else wears and by evidence that it is the recorded conversation, and records that the host
  brought it back; it never starts the recorded conversation a second time beside it, and a run the
  host brought back that is not the record's is reported, never adopted. _Why:_ starting the
  recorded conversation again beside one the host already restored forks it, while a run adopted
  without evidence attaches the record to a stranger.
- **Live state is torn down by the lifecycle, not by hygiene.** _The lifecycle_ here is one act: a
  session's **deliberate close**, made by a caller holding the authority that close requires — and
  it tears down that session's own live hosting, confirmed as the record's (above), and nothing
  else. _Hygiene_ is every pass that inspects the live host without closing a session — doctor,
  recovery after a reboot, a recurring or cleanup run: when it finds something live that no open
  record explains (a stray, an orphan, a duplicate), it **reports** it to the human with the remedy
  that would end it, and never ends it itself. _Why:_ a cache of processes is not a cache of bytes —
  killing a live session discards an agent's unrecorded working state even though the record
  survives, so teardown spends the authority of a deliberate close (§18), never a heuristic's. One
  exception: a window Ward placed and still binds by the record, in which the host itself has
  replaced the run with an idle shell, may be closed by a verb acting on that session, because the
  shell is the host's placeholder and holds nothing a session made. A shell someone has started
  using is not idle, and is reported. _Why:_ the rule protects unrecorded working state, and a
  host's placeholder has none, while leaving it makes every reboot a manual cleanup.
- **Group sessions by the work they belong to** (by the scope or the lineage that owns them —
  derived from the record, never from co-location) and **label them as a human recognizes the
  work**: by its name, with its floor/room code wherever the code tells two apart or is what a
  command takes, so a human with a dozen sessions open finds the right one at a glance. _Why:_
  navigability is context management for the human
  ([`../00-foundation/00-vision.md`](../00-foundation/00-vision.md)).
- Support **visual grouping/identification** coordinated with the theming seam
  ([`05-visual-theming.md`](05-visual-theming.md)).

## What this is NOT

- **Not the source of truth.** Anything that must survive a reboot lives in the store
  ([`00-metadata-store.md`](00-metadata-store.md)), not here.
- **Not a commitment to one specific multiplexer or grouping scheme.** The contract — start,
  keep-alive-when-detached, re-attach, observe read-only, map a recorded reference back to a live
  session — is what must hold; the tool may change.
- **Not a requirement that every start be hosted here.** Starting is the baseline and a foreground
  session in the caller's terminal satisfies it; this seam is where a session gains the ability to
  outlive the caller.
- **Not the messaging channel.** Live delivery may _ride on_ the multiplexer
  ([`02-messaging-coordination.md`](02-messaging-coordination.md)), but this seam's job is hosting
  sessions, not routing messages.

## Canonical home for

- The **session-multiplexer contract**: a persistent attach/detach host for live sessions, grouped
  and labeled by work, treated as a cache over the durable record, mapped to it only once ownership
  is assured, and torn down only by a session's deliberate close (save a host's own idle
  placeholder, which a verb acting on that session may clear) — and the **baseline/added split**
  within it: starting is the baseline (a foreground session in the caller's terminal satisfies it,
  and ends with it), keeping a session alive when detached is what this seam adds.

## Left to implementation

- The specific multiplexer; the exact grouping/window/pane layout and naming; how a recorded session
  maps to and from a live pane; how read-only observation is exposed; how the surface is themed.
  Planned in [`design/`](../../design/).

## Open questions

- **Messaging vs. multiplexer overlap** — how much of dispatch/wake rides on the multiplexer vs. the
  store (with [`02-messaging-coordination.md`](02-messaging-coordination.md)). _Provisionally:_ this
  seam's responsibility ends at hosting; anything message-shaped that later rides on a host is the
  messaging seam's design, built on the record.
