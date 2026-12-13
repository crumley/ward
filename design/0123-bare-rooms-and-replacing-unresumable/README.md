# 0123 — Agents name tasks by full address; a session with no history can be replaced at a terminal

> A declared agent is refused a bare room (`t1`) on every verb that takes a task, and told the full
> address it names now, and a close echoes the full address. At a terminal, `ward session resume`
> and `ward session attach` offer to close a session with no history to resume and open a fresh one
> in its place, defaulting to no.
>
> **Status:** built — awaiting review · **Started:** 2026-12-13

ward #61 recorded a close that landed on the wrong task. A sweep closing old work by bare room ran
`ward task close t18` seconds after another floor opened a new `t18`, and the new task was closed as
delivered. [0036](../0036-floor-addressed-tasks/README.md) made a task's address `f<floor>t<room>`
and kept the bare room as a shorthand while it is unique among open tasks, and
[0058](../0058-room-collisions/README.md) and the room sequence made reuse rarer. Neither closes the
gap the incident went through: a bare room names whichever open task holds that room right now, and
that changes as tasks open and close. A person typing `t1` sees the echo and the slug and knows what
they meant. An agent acting on a listing it read earlier does not, and nothing in the shorthand
tells it the task has changed. The close's own echo made this worse: it printed the spelling typed,
so `Task t18 closed` said nothing about which task that was.

ward #177 recorded a loop that [0110](../0110-unresumable-says-how-to-end/README.md) broke by
refusing with the close named. 0110 left one question open: what `wsa` does when the session it
would join has no history. This entry builds its option B. At a terminal, the human is asked whether
to close the session and open a fresh one at the same scope in its place, and the default is no.

## Serves intent

- [`intent/01-concepts/00-domain-model.md`](../../intent/01-concepts/00-domain-model.md),
  _Identity_: the full address is what Ward speaks and the shorthand is what a human types, so the
  close echoes the full address and an agent is held to it (see IF-001).
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md),
  _Asymmetry (§8)_: the shorthand is a human-audience affordance, and an agent passes explicit
  context and gets deterministic handling.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md), the
  three constraints on every interactive moment: the replacement question has a deterministic
  default (no), is pre-answerable (`--on-unresumable`), and is never asked of an agent, a `--json`
  invocation, or a caller without a terminal (see IF-002).
- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md),
  _Recovery_: an unresumable thread is surfaced to the human and never closed on its behalf. The
  close here is the human's answer, not Ward's decision.

## Scope

- **In:**
  - **Bare rooms.** A task-address argument typed as a bare room (`t1`, or `t1-slug`) is refused to
    a declared agent (`WARD_AGENT` set) before the verb runs, on every verb whose argument or option
    is a task address. The refusal names the open task the room names now
    (`t1 is f3t1 (slug) now;
    pass f3t1`), every holder when several floors hold it, or none. A
    person is served as before. `f<floor>t<room>`, `legacy-t<room>`, and either qualified by a slug
    are full addresses and pass for everyone.
  - **The close's echo** prints the address that names the task (the room address, or the
    slug-qualified one where another open task holds the room), never the spelling typed. The
    journal commit already did.
  - **Replacing an unresumable session.** When `ward session resume ID` or `ward session attach ID`
    (and so `wsa`) is refused because the session has no history on the machine it ran on, a human
    at a terminal sees the refusal, then
    `Close session ID and open a fresh session in its place?
    [y/N]`. Enter, `n`, or end of input
    leave it open with the refusal's exit 1. `y` closes it as `ward session close` does and opens a
    fresh session at the same scope through `ward session open`'s own path: the workspace, or the
    same floor, working the same task when a floor session was working one that is still open. A
    resume runs the successor where the resume would have (the configured host, or
    `--detach`/`--foreground`). An attach hosts it and joins it at once.
  - `--on-unresumable ask|keep|replace` on both verbs answers in advance and is honored for every
    caller, as `--on-exit` is. It is refused beside `resume --all`, which never asks.
  - A task's session is never replaced, whatever the answer. Its successor is recorded by the agent
    working the task, and Ward has nothing to open in its place.
  - The workspace `AGENTS.md` template says both, and its lineage moves.
- **Deferred:**
  - _Refusing bare rooms inside the record._ A bare `t<room>` stored in an old record (a session's
    task, a legacy brief) still resolves as it always has, because the check reads only what a
    caller typed. Safe to defer because the incident came from a typed argument, and records written
    since 0036 store full or slug-qualified addresses.
  - _Telling an empty run from a lost conversation._ The question's default stays no because Ward
    cannot tell a run that never wrote history from one whose history was removed or filed
    elsewhere. 0110's option C (closing at exit when nothing was written) would need that
    distinction and an intent change. Safe to defer because the question already ends the loop in
    one keystroke.
  - _A picker over several coordinators._ `wsa` with several open coordinators still picks, then
    attaches, and the question applies to the one picked. Nothing changes there.
- **Acceptance:**
  1. `bun test test/cli/bare-rooms.test.ts`: which spellings are bare; the refusal's three forms;
     eleven task-addressed verbs refuse an agent's bare room and leave the journal untouched; an
     agent's full address is served; a person's bare room is served; and a close prints
     `Task f1t2 closed`.
  2. `bun test test/cli/room-collisions.test.ts test/cli/legacy-address.test.ts`: the close echo for
     a shared room is the slug-qualified address, and the legacy address is unchanged.
  3. `bun test test/cli/session-exit.test.ts`: the replacement rule as a table: asked only of a
     human at a terminal, default no; pre-answered for every caller; never for a task's session.
  4. `bun test test/agent/machine-sessions.test.ts`: `--on-unresumable replace` replaces a
     coordinator, a floor's attending, and a floor session working a task (whose successor works the
     same task). Without an answer, a pipe, `keep`, and `--json` keep the refusal, a task's session
     is never replaced, and `resume --all --on-unresumable` is refused.
  5. `bun test --preload ./test/live-tier.ts test/agent/unresumable-question-live.test.ts`: on a
     real pseudo-terminal, Enter keeps the session and exits 1, and `y` on a resume replaces the
     coordinator. On a private tmux server, `y` on an attach replaces a floor's attending and joins
     its successor.
  6. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _Check bare rooms once, after parsing, in the CLI._ The alternative was to refuse inside the
    task resolvers (`resolveOpenTask`, the read resolver, task move's, reflection's), which every
    verb already calls. That was attractive because it is one layer down and covers any future
    caller. It lost because the resolvers also read addresses out of the record, where an old bare
    `t<room>` is data rather than a caller's choice, and because whether the caller is an agent is a
    fact about the invocation, which the workspace layer does not read. The cost is that a verb
    whose task argument does not go through `taskIdentity` is not covered. Every task argument does
    today.
  - _Mark rather than re-parse._ The task-address value parser returns a `BareRoom` for a bare room
    and text for anything else, and `resolveTaskArgs` turns each `BareRoom` back into text or
    refuses it. This follows how a floor slug is resolved ([0088](../0088-floor-by-slug/README.md)):
    the parse result's type says which fields still need the check, so a verb cannot receive an
    unchecked bare room. Matching on field names (`code`, `task`) instead would have been smaller,
    and would break silently the first time a verb named its field differently.
  - _Refuse even a bare room that resolves uniquely._ A unique bare room could pass, which would
    keep agents' existing calls working. It is refused because uniqueness at the moment of the call
    is exactly what the incident had. The refusal costs the agent one retry and names the address to
    retry with.
  - _The replacement question defaults to no._ The exit question
    ([0038](../0038-machine-bound-sessions/README.md)) defaults to yes when a run left no history,
    because it has just watched that run. Here the run is long gone, and a missing history may be a
    lost conversation, so Enter keeps the thread.
  - _Same scope, not same purpose._ The successor takes `ward session open`'s default purpose. The
    old purpose described a conversation that is not continued, and carrying it would suggest one.
- **Layout:** `src/cli/task-args.ts` holds the bare-room mark and its check. `UnresumableError` in
  `src/agent/run.ts` carries the record on the one refusal that may be answered, so the CLI can tell
  it from the refusal for another machine's session, which stays a plain `WardError`. The decision
  is `unresumableDecision` in `src/cli/session-exit.ts`, beside the exit question's.
- **Mechanisms:** `offerReplacement` in the CLI catches `UnresumableError`, asks or not by the
  decision, and closes through `closeHostedSession`. `openSuccessor` then calls `openSessionAt`,
  which now returns the new id when the run is hosted, so attach can join it.
