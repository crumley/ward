# 0115 — Restart on the operator's word: `--assume-idle`

> `ward session restart` gains `--assume-idle`, on one session and on the sweep: the human's word
> that the runs it targets are idle stands in for Ward's idle check where Ward cannot make it or
> reads a run busy, and nothing else gives way. pi gains an input-line reader so its exit can be
> typed and read back.
>
> **Status:** built — awaiting review; partly superseded by
> [`0119-assume-idle-measured-busy-refuses/`](../0119-assume-idle-measured-busy-refuses/README.md)
> (what the word passes: a measured `busy` now refuses on it too) · **Started:** 2026-12-04

A restart ([0091](../0091-session-restart/README.md),
[0102](../0102-restart-at-real-prompts/README.md)) ends a live hosted run only once it reads the run
idle, because an exit line submitted mid-turn ends the run at once and abandons the turn. That check
is the right default, and it leaves a gap: a run whose harness Ward cannot read is refused whether
or not it is idle. pi is that harness today. Its adapter has an exit line and no screen reader, so
every live pi run reads `unsupported`, and `--all --go` skips all of them. The human at the machine
can see that a pi run sits at an empty prompt, and has no way to tell Ward so.

This entry adds that way. The flag passes the idle check and only the idle check. Every other check
0091 and 0102 built still stands, and so does the read-back discipline of
[0067](../0067-floor-dispatch/README.md), which is why pi needs an input-line reader before its exit
can be typed at all. Detecting pi's idle state automatically is separate work (issue #208): it
belongs in the adapter's `busy` reader or the host's program-status read, and this entry leaves both
seams as it found them.

## Serves intent

- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md)
  — _Open vs. running_ and _Resume_: a restart on the human's word still ends only the running half
  and resumes the same conversation through the recorded handle. When a restart may end a run is not
  yet in intent; [IF-001](intent-feedback.md) proposes the bound this entry builds to.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§18**:
  ending a run Ward cannot read is taken only on the human's explicit word, and the guidance keeps
  an agent from giving that word for them. **§20**: every row says whether its idle was measured or
  assumed, so a restart on the word never reads as one Ward checked.
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  _Integrate behind a thin adapter_: what pi's screen means is pi's adapter's, and the verb reads no
  harness by name. The stop capability 0091's [IF-001](../0091-session-restart/intent-feedback.md)
  proposes needs one more clause; [IF-002](intent-feedback.md) proposes it.

## Scope

- **In:**
  - **The flag.** `ward session restart ID --assume-idle` and
    `ward session restart --all [--floor N] [--go] --assume-idle`. The plan, the enactment and the
    self-restart helper all carry it. The enactment takes it from the plan, so a plan made on the
    word is never enacted without it.
  - **What it passes.** Two refusals. One is `unsupported` for a harness that has an exit line and
    an input-line reader but no idle reader. The other is `busy`, whether the run's own program
    status or its screen said so.
  - **What it does not pass.** Everything else, by the same steps as before:
    - `unsupported` for a harness with no exit line or no input-line reader, since there is then no
      exit Ward can verify;
    - `no-history`, `elsewhere`, `not-running` and `unknown`;
    - `no-prompt` for a question, a dialog or a screen Ward does not recognize;
    - `draft`, found by the read-back;
    - `background`, both before typing and as the exit question 0102 cancels with Escape;
    - `timeout`, which still leaves the run going with its exit rule put back and never sends a
      signal or a second key;
    - the caller's own turn (`self`): the helper still waits for that turn to end, by measurement.
  - **pi's input line.** `piInputLine` reads pi 1.8.0's editor, and pi's exit line becomes `/quit`
    (with the trailing space, as 0102 settled for Claude Code). See _Measured on pi 1.8.0_.
  - **Self-restart of a run with no idle reader** is `unsupported` under the flag, naming the
    command to run from another window.
  - **Output.** Each `restart` row carries `idle: measured | assumed`. On an assumed row, `signal`
    is present exactly when a technique read the run busy, and `detail` says which. The sweep's
    document carries `assumeIdle`. In text, an assumed row reads `restart*` with a footnote, the
    plan's header says the plan stands on the word, its closing command repeats `--assume-idle`, and
    a single restart's line ends `idle assumed on your word`. `ward schema session restart` shows
    both fields.
  - **Help and guidance.** The flag's help says what the operator asserts, what a wrong word costs,
    what is still refused, and that an agent passes the flag only when its human asks. The workspace
    `AGENTS.md` restart bullet says the same in brief; the outgoing default goes into the lineage.
  - **Notices stay out of pi.** Hand-off notices ([0067](../0067-floor-dispatch/README.md)) type
    into any run whose input line the adapter reads. pi's can now be read, so the adapter says
    `takesNotices: false`, and a pi attending stays `unreachable` for notices as before.
- **Deferred:**
  - **Reading pi's idle state** (issue #208). This is safe to defer because, without it, a pi run
    restarts only on the human's word and the row says so. While pi works, its upper rule reads
    `── ⠧ Working ───` (measured on 1.8.0). This entry does not read it: #208 prefers pi's own
    lifecycle signals to its drawn screen, and the choice is that work's to make.
  - **Notices into pi.** This is safe to defer because pi attendings were unreachable for notices
    before this entry and still are. Whether a hand-off line should steer a running pi turn is
    decided apart from restart.
  - **Interrupting or killing a run.** This is not an override of any kind. The issue rules it a
    separate operation, and the flag never escalates past the typed exit line.
- **Acceptance:**
  1. `env -u WARD_AGENT mise run check` is green.
  2. `bun test test/agent/pi-screens.test.ts`. Every pi 1.8.0 fixture reads as its table says: the
     line, `completing`, or no line.
  3. `bun test test/agent/restart.test.ts`. Each case in the `--assume-idle` assessment table: what
     passes (pi idle and mid-turn, Claude Code read busy, a reported `working`), what stays
     measured, and what is still refused (a pi selector, a permission question, a reported
     `blocked`, background work, no history, no exit, another machine, a silent host, a pi caller).
     Without the flag, pi names `--assume-idle`. A pi restart holds, types `/quit` with pi's reader
     and no busy check, and resumes in place. A draft, a lost prompt and an unread screen still
     refuse and record nothing. A timeout is left going with no second key and no close. The helper
     is handed `--assume-idle`, still waits out the caller's busy turn, and keeps the flag in the
     withheld notice's retry. A sweep on the word restarts pi rows, leaves a selector, records a
     draft refusal and goes on to the row after it. The help text names the assertion, the cost and
     the agent rule.
  4. `test/host/tmux-restart-live.test.ts` on the pinned tmux: a stand-in drawing busy is restarted
     by `--assume-idle` (`idle: assumed`, `signal: screen`); `--all --assume-idle --go` refuses a
     draft, keeps it on the line, and restarts the busy run after it.
  5. By hand, against real pi 1.8.0 on a private tmux server in a scratch workspace with a scratch
     agent dir and a local model stub (_Measured on pi 1.8.0_).

## Design

### Decisions

- **The name is `--assume-idle`, not `--force`.** `--force` would be shorter and familiar, which
  made it attractive. It lost because it says nothing about what is asserted, and it reads as a
  licence to do whatever it takes, which the flag is not: it never kills, never answers a question,
  never clears a draft. The cost is a longer flag.
- **A measured `busy` is passed too, not only a missing reader.** The narrower rule, passing only
  `unsupported`, was attractive because a busy reading is evidence against the human's word. It lost
  on two counts. The request names idle-detection refusals as what the flag passes. And the screen
  reader can read busy wrongly: 0102 chose to treat anything spinner-shaped in the transcript above
  the line as busy, because that direction only refuses. A human who has looked at the window knows
  better than such a reading. The cost: on a sweep, every run Ward reads busy is ended mid-turn if
  the human has not in fact looked at it. So the plan marks each such row `restart*` and says what
  it read before `--go` is given, and the JSON carries `idle: assumed` with the `signal` that
  disagreed.
- **pi gets a reader for its line, not a blind exit.** Without an input-line reader, the exit can
  only be sent as keys plus Enter, never read back. That is the one thing this floor never does at a
  harness: Enter answers whatever is on screen, and pi's selectors take Enter as a choice. So pi
  gains `piInputLine`, measured on 1.8.0. The flag then stands in only for the idle check, and a
  selector, a draft or a screen Ward does not know still refuses. The cost is one more screen reader
  to keep current with pi's layout. A layout it does not know reads as no line, which refuses and
  loses nothing.
- **The helper's wait is never on the word.** From inside, the helper waits for the requesting turn
  to end, by reading the run busy and then idle (0091). The human's word is about the run at rest,
  and cannot say when this turn is over. So the helper assesses its wait without the flag, and takes
  it back only for the restart that follows. A turn still running after the grace is withheld, as
  before, with the flag kept in the notice's retry command. A run with no idle reader gives the
  helper nothing to wait on, so a self-restart of it is refused and names the command to run from
  another window. Waiting a fixed time was the alternative. It lost because a turn has no fixed
  length, and guessing its end is the very risk 0091 refused.
- **A declared agent may pass the flag.** The ruling is on the task: the assertion is the human's,
  and an agent gives it only when the human asks, as it runs `--go` on a sweep. Ward cannot tell a
  human's request from an agent's own judgment, so a refusal in code would only stop the case the
  human did ask for. The rule therefore lives in the help text and in the workspace `AGENTS.md`.
- **The idle basis is its own field.** Folding it into `step` (a `restart-assumed` step) was
  considered. It would break every reader that knows `restart` means "will be restarted". `step`
  keeps meaning what will happen, and `idle` says on whose word.
- **Notices are kept out of pi by the adapter, not by harness name.** `takesNotices: false` says
  what differs: pi steers a line submitted mid-turn into the running turn, read from
  `interactive-mode.js` in 1.8.0, where Claude Code queues it. Letting notices through would change
  hand-off behaviour without a decision on that difference.

### Layout

- `src/harness/pi.ts` owns `piInputLine` and the adapter's `exitLine`, `inputLine` and
  `takesNotices`. `src/harness/adapter.ts` documents `takesNotices`, and `src/agent/nudge.ts` reads
  it.
- `src/agent/restart.ts` owns the flag's meaning. It lives in `assess` (the order of checks, and
  `idle` on each `restart` row), in `shutdown` (no `ready` predicate on the word), in the helper
  (the flag carried and its wait made without it), and in `enactRestartAll` (the flag taken from the
  plan). Nothing outside this module decides what the word passes.
- The CLI owns the flag, its help, and the two renderings. `src/cli/schema.ts` and `src/cli/json.ts`
  add `idle` and `assumeIdle`.

### Mechanisms

- **Assessment order under the flag:**
  1. host state;
  2. machine;
  3. an exit line and an input-line reader, else `unsupported`;
  4. without the flag, an idle reader, else `unsupported` naming the flag;
  5. history;
  6. inside the window, `self`, or `unsupported` when nothing could see the turn end;
  7. program status: a reported idle is `restart`, measured; a reported working or blocked is
     `busy`, or under the flag is noted and the screen read anyway;
  8. the screen: no line is `no-prompt`; busy is `busy`, or under the flag is noted;
  9. background work;
  10. `restart`, with `idle: assumed` when something was noted or nothing could read idle, else
      `measured`.
- **The shutdown under the word** is 0091's and 0102's, except that `typeLine` gets no `ready`
  predicate. The hold, the read-back, the take-back of a line not submitted, the guarded Enter, the
  exit question's Escape, the bounded wait and the release on every refusal are unchanged.
- **pi's reader.**
  - It finds the last two full-width rules. The upper one may carry a label: pi draws
    `── ⠧ Working ───` there mid-turn.
  - The box between them holds one to eight rows. A blank row in a box of more than one row, or a
    row led by `→`, means a selector or dialog, so no line.
  - The rows beneath are the footer and at most an autocomplete menu. A menu is marked by `→` on the
    first row beneath the lower rule, and reads `completing`.
  - The submit check covers rows from the upper rule to the footer's last row.
  - An empty editor reads `''`, since pi draws no placeholder. So a draft is found as typed text
    before the exit line, and put back.

### Measured on pi 1.8.0

Measured on a private tmux server, with a scratch `HOME` and agent dir, `--offline`, and a local
OpenAI-compatible stub that streams until a release file appears. No credentials were read or used.
The screens are kept in `test/fixtures/pi-1.8.0/`.

- `/quit` opens the autocomplete menu (`→ quit  Quit pi`) beneath the lower rule. A trailing space
  closes it, and Enter then exits 0.
- Erasing the typed `/quit` with six backspaces restores the idle screen exactly.
- A selector (`/settings`) is drawn between the same rules, with a `>` search row, a blank row and
  `→`-led options.
- Mid-turn the line is still drawn, and the upper rule reads `⠧ Working`. `/quit` typed and
  submitted mid-turn exits 0 within 0.3 s. The turn is saved with `stopReason: aborted`. The source
  agrees: built-in commands are matched before the streaming check.
- `/quit` while a `!` command runs exits 0, and the command is killed. pi asks no background-work
  question, so this is part of what a wrong word costs.
- Through Ward, in a scratch workspace whose `agent.harness` is pi:
  - `ward session restart ID` refused `unsupported`, naming `--assume-idle`.
  - `--all --assume-idle` planned `restart*`.
  - `--assume-idle --json` restarted the run in place (same window and pane, new process, the same
    session file resumed, one `resumed` event, exit rule back to `failed`).
  - A draft was refused `draft` and left on the line. An open selector was refused `no-prompt` and
    left open.
  - A run mid-turn was refused without the flag. With the flag it was restarted, and its turn was
    saved as aborted: the wrong-word cost, observed.

### Test plan

- **Fast tier.** `test/agent/pi-screens.test.ts` reads every pi fixture.
  `test/agent/restart.test.ts` covers the assessment table on the word, the pi restart, the refusals
  the word does not pass, the helper's flag and its wait, the sweep with a refusal in the middle,
  the help text, and `ward schema session restart` (its keys come from the shape).
  `test/agent/nudge.test.ts` checks that pi stays unreachable for notices.
- **Live tier.** Two cases in `test/host/tmux-restart-live.test.ts` against the sh stand-in: the
  single verb on a busy run, and the sweep with a draft before a busy run.
- **By hand**, before any change to `piInputLine`: rerun the probe above on the installed pi, and
  recapture its fixtures.
