# 0119 — Intent feedback

> Intent frictions found while narrowing `ward session restart --assume-idle`.

This file is the entry's adjudication surface and is read on its own — an adjudication session loads
it without the entry's README, so each intent-feedback item carries enough context to be ruled on
directly.

What was built, in one paragraph. `ward session restart` ends a live hosted run only once it has
read the run idle, from the run's own status report where the host keeps one and from the harness's
screen otherwise. `--assume-idle` (design 0115) let the human's word replace that check in two
cases: where Ward cannot read idle at all (a pi run today), and where Ward read the run busy. This
entry removes the second case. The word now stands in only for a reading Ward cannot make; a run
Ward reads busy is refused with the flag as without it, and the refusal says it was measured busy.
Everything else 0115 bounded is unchanged: questions, drafts, visible background work, a run that
does not end in time and the caller's own turn are refused or waited for, and an agent gives the
word only when its human asks.

## IF-001 — 0115 IF-001's proposed bound still lets the word override a busy reading

- **Slice:**
  [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md),
  _Resume_; it amends the proposed revision of design 0115's
  [IF-001](../0115-restart-assume-idle/intent-feedback.md), still pending.
- **Friction:** 0115 IF-001 proposes that a running thread is restarted "only while Ward reads it
  idle, or on the human's explicit word that it is idle, where Ward cannot read it or reads it
  busy". The clause "or reads it busy" no longer matches the code: a busy reading now refuses on the
  word too. Adopted as written, intent would permit what Ward refuses.
- **Assumption made to keep moving:** a restart ends a run when Ward reads it idle, or, where Ward
  has no way to read it, on the human's word that it is idle. A run Ward reads busy is never ended.
- **Proposed revision:** in 0115 IF-001's proposed sentence, replace "or on the human's explicit
  word that it is idle, where Ward cannot read it or reads it busy" with "or, where Ward cannot read
  it, on the human's explicit word that it is idle; never while Ward reads it busy, whatever the
  word". The rest of that sentence stands.
- **Status:** pending.

## IF-002 — 0115 IF-002's stop capability should say the word only fills a missing reading

- **Slice:**
  [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md),
  _Integrate behind a thin adapter_; it amends the proposed revision of design 0115's
  [IF-002](../0115-restart-assume-idle/intent-feedback.md), still pending.
- **Friction:** 0115 IF-002 proposes the stop capability may end a run "only when the run is known
  to be idle, from the run's own report or the adapter's reading, or when the human has said it is".
  That still reads true of the code, but it leaves open whether the human's word outranks a reading
  that says busy, which this entry settles the other way.
- **Assumption made to keep moving:** the idle reading, from the run's report or the adapter, is
  required where either can be made; the human's word stands in only where neither can.
- **Proposed revision:** in 0115 IF-002's proposed sentence, replace "or when the human has said it
  is" with "or, where neither can read it, when the human has said it is".
- **Status:** pending.
