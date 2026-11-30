# 0110 — An unresumable session's refusal says how to end it

> When a resume finds no history on this machine, the refusal names the possible causes, among them
> a run that ended before its first message. It also says what the open session still is (a
> coordinator, or a floor's attending, the session `wsa` joins) and gives the close before the fresh
> start. Nothing about which session is picked changes. That is a question for the human, below.
>
> **Status:** built — awaiting review · **Started:** 2026-11-30

ward #177 reported a loop. `wsa` picks an open coordinator whose pi history does not exist. The
attach resumes it, the resume refuses and appends `resume-failed`, and the session stays open, so
the next `wsa` picks it again. The refusal said "the harness owns retention" and suggested
`ward session open --purpose TEXT`. A fresh open does not help: the old record is still the
coordinator, or still the floor's attending, so `wsa` keeps choosing it. pi's own note said a
missing session "was removed on purpose or its storage moved". The likely cause is neither of those.
pi writes no session file until a conversation has its first message, and Claude Code writes no
transcript before then either.

The intent already settles what Ward may do with such a session.
[Recovery](../../intent/01-concepts/02-sessions-and-lifecycle.md) says an unresumable thread is
recorded with its cause and "surfaced to the human as something that needs them", and that Ward
never closes it on the session's behalf. This entry makes the surfacing complete: the refusal says
what is known, what the open record still does, and the one command that ends it.

## Serves intent

- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md),
  _Recovery_, the three outcomes per thread: unresumable is surfaced to the human, never swept.
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md): each
  harness's retention clause is its own, and it now covers the history that was never written.

## Scope

- **In:**
  - The refusal on this machine (`refuseUnresumable` in `src/agent/run.ts`) says what was looked for
    and where, then gives the harness's own note on why that may be missing (the adapter's
    `retentionNote`, which `ward session locate` already prints). It ends with: the attempt is
    recorded, the session stays open, and Ward never closes it. When the session is a coordinator,
    it says the session is still one `wsa` joins. When it is its floor's attending on this machine,
    it says the session is still what `wsa N` joins. Then it gives `ward session close ID, then wsa`
    (or `wsa N`), with the scope's `ward session open` beside it. For any other session it gives the
    close and then the open.
  - pi's `retentionNote` names the first-message boundary (measured, below) and the three causes:
    never written, removed, or filed where Ward does not look. Claude Code's names the same boundary
    beside `cleanupPeriodDays`.
  - The refusal for another machine's session is unchanged.
- **Deferred, needing a ruling** (put to the human with ward #177):
  - _What `wsa` does when the session it would join cannot be resumed._ The options are listed under
    _Open question_.
- **Acceptance:**
  1. `bun test test/agent/machine-sessions.test.ts`: refusing a coordinator, a floor's attending and
     a second general floor session names the close, names what each still is (nothing for the
     second), and carries the harness's note. The existing case still records `resume-failed` and
     leaves the session open.
  2. `bun test test/agent/launch.test.ts`: `ward session locate` still prints the note.
  3. `env -u WARD_AGENT mise run check` is green.

## What was measured

On pi 1.4.0 and tmux 3.8, in a scratch workspace driven by Ward at `d284afe`, with
`WARD_CONFIG_DIR`, `WARD_STATE_DIR` and `PI_CODING_AGENT_DIR` pointed at scratch directories, a
private tmux server (`WARD_TMUX_SOCKET`), and `agent: {harness: pi, args: [--offline]}`:

1. `ward session open --detach` started a coordinator in the floor-0 host. `/quit` was typed at the
   idle prompt before any message, and the window closed.
2. No `.jsonl` file existed anywhere under the scratch agent dir.
3. `ward shell candidates coordinators` (the feed `wsa` reads) still listed the session.
   `ward session show` read it `open`, with its host `gone`.
4. `ward session resume workspace-1@probe --detach`, run twice, refused both times, and the record
   held two `resume-failed` events. The session was still the only candidate. (Attach reaches the
   same refusal through `resumeSession`. The fish function itself was not run.)
5. On this branch, the refusal names the pi note, says the session is still a coordinator `wsa`
   joins, and gives `ward session close workspace-1@probe, then wsa`. After that close, the
   candidate feed is empty, so `wsa` opens a fresh coordinator.

The issue was reported on pi 1.6.0, and its reading of 1.6.0's source matches what 1.4.0 does.

## Open question

When the session `wsa` would join has no history on this machine, what should `wsa` do?

- **A. Refuse and tell (this entry).** Nothing is chosen for the human. The loop ends after one
  refusal, because that refusal names the command that breaks it.
- **B. Ask at the terminal.** `wsa` (or `ward session attach` at a terminal) offers to close the
  session and open a fresh one, defaulting to no. The human still decides, but in one keystroke.
  Agents and callers without a terminal are never asked.
- **C. Close at exit when nothing was written.** When a hosted run exits cleanly and the harness has
  written no history for it, Ward closes the session, as the foreground exit question already
  defaults to doing for a run that left no history. This prevents the state rather than handling it
  later. But it is Ward closing a session on its behalf, which the intent rules out today. It would
  be an intent change.
- **D. Skip it when picking.** The candidate feed and the attending derivation pass over a session
  whose history is gone. That changes which session is the floor's attending (window 1) on the
  strength of one lookup, and it leaves the stale record open beside its successor.
