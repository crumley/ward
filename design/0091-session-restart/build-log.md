# 0091 — Build log

## 2026-11-28 — built, and run against the real harness

What building forced or revealed, beyond what the entry planned:

- **A run that has never been sent a message has nothing to resume.** Restarting a fresh real Claude
  Code 2.1.332 run on a private server was refused with the history path named: Claude Code writes
  its transcript only at the first message. Ending such a run would have thrown it away, so the
  build added the `no-history` step (refused, charged to a sweep as a thing a rerun may change).
- **A named run draws its name into the rule above its input line.** On 2.1.332 the upper rule of
  every hosted run reads `──── ws coord ─` (the `--name` every hosted run is given since design
  0078), and `claudeInputLine` matched only an unbroken rule. So it read no input line on every
  named run, and the first real restart was refused `no-prompt` at an idle prompt. The rule now
  allows a short label before its last few dashes. The same reader decides whether a hand-off notice
  (design 0067) is typed, so notices to named runs on this build were being withheld too. The screen
  is kept as `test/fixtures/claude-2.1.332/named-idle.txt`.
- **A restart can end the run and then fail to record itself.** In the self-restart probe the helper
  inherited a `HOME` with no git identity (an artifact of the probe's wrapper), and the commit of
  the `resumed` event failed after `/exit` had ended the run. The run was left down, and the notice
  named `ward session restart`, which cannot bring back a run that is down. A restart that ended the
  run and could not finish now raises `RestartBroke`, whose message and notice name
  `ward session resume ID`.
- **tmux writes the time a held pane died onto its screen.** `Pane is dead (status 0, <date>)` made
  the conformance recording change every run. The transcript normalizer keeps the line and replaces
  the date.
- **A detached line is quoted word by word.** `shellQuote` leaves a safe-looking path bare, so the
  recorded `cd /path` and the played-back `cd '<scratch>'` disagreed. `detachedLine` now quotes
  every word, which gives one spelling whatever a value holds.
- **The stand-in has to look busy while its tool call runs.** The first live self-restart case
  passed for the wrong reason: the stand-in drew its busy row only on its next poll, so the helper
  saw an idle screen while the scheduling call was still running. It now draws busy before it runs
  the call, as the real harness does.

Measured end to end with real Claude Code 2.1.332 (`env -i`, scratch `CLAUDE_CONFIG_DIR`, dummy key,
`ANTHROPIC_BASE_URL` at a local stub; a private tmux 3.8 server; a trial workspace in the
scratchpad, never the real one):

- `ward session restart ID` at the trust question and at the auto-mode dialog: refused `no-prompt`.
- Mid-turn, with a streamed reply held open: refused `busy`, nothing typed.
- Idle: `restarted`. Window `@1`, pane `%1` and index 1 were kept, the pane pid changed, the
  conversation was resumed whole, and the exit rule read `failed`.
- From inside, as Claude Code's own Bash tool call: `scheduled`. The tool result returned and the
  turn ran 4 s more; the `resumed` event was written 4.6 s after the tool result. Same window and
  pane, a new pid, no pane in a mode, and the whole conversation was there.

Commands:

    env -u WARD_AGENT bun test test/agent/restart.test.ts
    PATH=~/.cache/ward/tmux/3.8/bin:$PATH bun test --preload ./test/live-tier.ts test/host/tmux-restart-live.test.ts
    WARD_RECORD_TMUX=1 PATH=~/.cache/ward/tmux/3.8/bin:$PATH bun test --preload ./test/live-tier.ts test/host/tmux-conformance-live.test.ts
