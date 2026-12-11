# 0119 — `--assume-idle` never passes a measured busy

> Narrows [0115](../0115-restart-assume-idle/README.md)'s `--assume-idle` to the one gap it was made
> for: the operator's word stands in for an idle reading Ward cannot make, and a run Ward reads
> busy, from its own status report or its screen, is refused with the flag as without it.
>
> **Status:** built — awaiting review · **Started:** 2026-12-10

0115 gave `ward session restart` the operator's word, `--assume-idle`, for a run whose idle state
Ward cannot read (a pi run today). It let the same word pass a second refusal: a run Ward had read
busy. On one session that is a deliberate act against a visible reading. On a sweep it is not: one
`--all --assume-idle --go` given for the pi runs Ward cannot read also cuts off every Claude Code
run that Ward can see is mid-turn, because the word is given once for the whole plan and the plan's
`restart*` mark is easy to read past. The word carries the human's knowledge where Ward has none. It
was never meant to outvote a measurement, and principle §18 asks that ending a run someone is using
be refused, not risked.

This entry takes that second pass away. **0115 is not superseded as a whole; one affordance is,
here:** what the word passes. Its first decision (_A measured `busy` is passed too_) is reversed,
and with it the parts of its output that only a busy reading on an assumed row could produce.
Everything else 0115 built stands as written: the flag, its name, pi's input-line reader, the
helper's measured wait, the plan carrying the word to its enactment, `idle` on each row and
`assumeIdle` on the sweep.

## Serves intent

- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§18**:
  a run Ward reads busy is refused rather than ended, whatever the caller passes. **§20**: the
  refusal names the measured busy and says the flag does not pass it, so the operator learns why the
  word did not carry.
- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md)
  — _Resume_: the bound on when a restart may end a run is narrower than the one 0115's
  [IF-001](../0115-restart-assume-idle/intent-feedback.md) proposes; [IF-001](intent-feedback.md)
  here amends that proposal.
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  _Integrate behind a thin adapter_: the word stands in for the adapter's idle reading only where
  the adapter has none; [IF-002](intent-feedback.md) tightens 0115's
  [IF-002](../0115-restart-assume-idle/intent-feedback.md) to say so.

## Scope

- **In:**
  - **What the word passes.** Only `unsupported` for a harness that has an exit line and an
    input-line reader but no idle reader, when the host reports no program status for the run. A
    reported `working` or `blocked`, and a screen the adapter reads busy, are `busy` with the flag
    as without it.
  - **The refusal says why.** Under the flag a `busy` row's `detail` ends
    `— measured busy, which --assume-idle does not pass; try again when it is idle`, and carries the
    `signal` that measured it. Without the flag the row reads as before.
  - **Every surface says the narrower thing:** the plan and the sweep (the header no longer says "or
    reads busy"), the single restart and the self-restart helper (both through `assess`), text and
    `--json`, the schema's descriptions of `signal` and `idle`, the flag's help, and the workspace
    `AGENTS.md` restart bullet, whose outgoing default goes into the lineage.
  - **Removed as unreachable.** On an assumed row `signal` was present only when a technique read
    the run busy. That reading now refuses, so an assumed row never carries `signal`, and the code
    that kept it (the `against` reading and its `though …` detail) is gone. `shutdown` no longer
    takes the flag: an assumed row is one whose adapter has no busy reader, so the busy check as the
    exit is typed is the adapter's either way, and a run Ward reads idle under the flag is typed to
    with its busy check, exactly as without the flag. The last branch of `assess` tested
    `busy === undefined && !reads`; a reported status returns before it, so it tests `busy` alone.
- **Deferred:**
  - **A per-row word.** Giving the word for named sessions of a sweep only would let an operator
    vouch for some runs and not others. Safe to defer because, once a busy reading refuses, the
    sweep's word reaches only runs Ward cannot read at all, which is the set the operator has to
    look at either way.
  - **Reading pi's idle state** stays issue #208's, as 0115 left it.
- **Acceptance:**
  1. `env -u WARD_AGENT mise run check` is green.
  2. `bun test test/agent/restart.test.ts`. Under the flag: a Claude Code screen read mid-turn, a
     reported `working` (Claude Code and pi) and a reported `blocked` are `busy` with their `signal`
     and the measured-busy clause; pi idle and pi in fact mid-turn are `restart`, `idle: assumed`,
     with no `signal`. A busy Claude Code run under the flag is refused with nothing held, typed or
     recorded; one read idle is typed to with its busy check. The helper's restart after the turn is
     measured and typed with its busy check. A sweep on the word refuses a busy Claude Code row and
     restarts the pi rows.
  3. `test/host/tmux-restart-live.test.ts` on the pinned tmux: a busy stand-in under `--assume-idle`
     is refused, typed nothing, and its error says it was measured busy; `--all --assume-idle --go`
     refuses a draft and a busy run and restarts the run after each.

## Design

### Decisions

- **A measured busy refuses under the word.** Keeping 0115's rule was the alternative. It was
  attractive because the screen reader errs towards busy (0102 reads anything spinner-shaped above
  the line as a turn), so a human who has looked can know better. It lost because the flag is given
  once per plan: on a sweep it is the word for the runs Ward cannot read, and it also overrode every
  reading Ward did make, on runs the operator had no reason to look at. A false busy costs a rerun
  once the run settles; a true busy overridden costs a turn. The cost of this choice: a run the
  screen misreads as busy cannot be restarted by Ward until the reading clears, and is ended by hand
  in its window, as any refusal is.
- **The refusal stays `busy`, not a new step.** A `busy-measured` step was considered so a reader
  could tell the flag was refused. It lost because `step` says what happens, and what happens is the
  busy refusal it has always been; the sweep's `assumeIdle` and the row's `detail` already say that
  the word was given and did not carry. A new step would also break every reader that counts `busy`
  as "try again later" (`leftUndone` charges it).

### Layout

Unchanged from 0115: `assess` in `src/agent/restart.ts` is the one place that decides what the word
passes, and the CLI, the schema and the template only describe it.

### Mechanisms

- **Assessment order under the flag**, replacing 0115's steps 7, 8 and 10: 7. program status: a
  reported idle is `restart`, measured; a reported working or blocked is `busy`; 8. the screen: no
  line is `no-prompt`; read busy is `busy`; 10. `restart`, with `idle: assumed` when the adapter has
  no idle reader (only the flag lets such a run this far), else `measured`.
- **The shutdown** is 0091's and 0102's with no exception for the word: `typeLine` gets the
  adapter's `ready` predicate wherever the adapter reads busy.
