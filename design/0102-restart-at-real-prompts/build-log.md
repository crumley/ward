# 0102 — Build log

## 2026-11-29 — reproduced, built, and run against the real harness

How the failure was found. The real runs' screens were read with `tmux capture-pane -p` only, and no
key was sent to any real window. The sweep's own transcript (the coordinator's tool results) holds
the refusals and two real screens with `/exit` and the menu standing. Every real run read
`#{alternate_on}` 0, and the scratch probe's runs read 1. `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`
put a scratch run in the main-screen renderer, and there `/exit` raised the menu beneath the line
and `claudeInputLine` read null. That was the whole failure. The same trial run under origin/main's
build (97dc6e1, extracted with `git archive`) refused with the sweep's words and left the sweep's
screen.

What building found beyond the entry's plan:

- **2.1.325 shows a turn only by its spinner.** On its main-screen renderer, mid-turn status rows
  carry no `esc to interrupt`. The busy reader now reads the spinner row too. Without that, a
  corrected exit line would have reached busy 2.1.325 runs, the very builds a restart moves off.
- **A real restart ended a run and still said "the line is still there".** In the main-screen
  renderer the dead pane's last frame keeps `❯ /exit` in its box. The first live restart of a
  one-window host was refused `unknown` after its run had exited, and the run was left down until a
  `resume`. The post-submit check now asks whether the pane lives before it believes the line.
- **The menu's descriptions wrap.** On 2.1.325 a long description continues on a row indented past
  the command column. A menu reader that knew only command rows read `/` alone as no line.
- **A stand-in cannot see Escape in line mode.** The stand-ins that ask the background question read
  one raw byte (`stty -icanon`, `dd bs=1 count=1`, `od -c`), log `cancelled` for `033`, and log
  anything else as the work being stopped. So a case passes only if Ward sent Escape alone.

Measured against real Claude Code, by hand: `env -i`, a scratch `CLAUDE_CONFIG_DIR` holding a copy
of the machine's skills and a status line shaped like its own, a dummy key, and `ANTHROPIC_BASE_URL`
at a local Bun stub. The stub can stream a 70-line reply (`LONG`), hold a turn open (`HOLD`), and
answer with a `Bash` tool call run in the background (`BGSHELL` → `sleep 900`). The runs were in a
trial workspace on private servers, one tmux 3.8 and one tmux 3.7c built from source. 2.1.325 was
installed into the scratchpad from npm, and 2.1.332 is the machine's.

| Case (main-screen renderer unless said)                                    | 2.1.325      | 2.1.332 |
| -------------------------------------------------------------------------- | ------------ | ------- |
| `/exit` typed: menu beneath the line, read as `completing`                 | yes          | yes     |
| `/exit` typed: no menu, line reads `/exit`                                 | yes          | yes     |
| `/exit` + Enter at idle: exit status                                       | 0            | 0       |
| Mid-turn busy read (clause / spinner)                                      | spinner only | both    |
| Background shell: status row names `1 shell`                               | yes          | yes     |
| `/exit` with a shell: the question; Esc → prompt, shell still running      | yes          | yes     |
| Fullscreen: menu above the rule, read as `completing`; `/exit` reads alone | yes          | yes     |

End to end through `ward session restart` (this branch), each run started on 2.1.325 and restarted
onto 2.1.332, at 125×57:

- idle, tmux 3.8 and 3.7c: `restarted`, same window and pane, now running 2.1.332;
- idle, fullscreen renderer, tmux 3.7c (started and restarted on 2.1.332): `restarted`;
- left with `/exit` and the menu standing (the sweep's screen): refused `draft`, put back as it was;
- a draft (`half a thought`): refused `draft`, put back as it was;
- a background shell: refused `background` with nothing typed;
- the same with the status-row check removed from a scratch copy of the build, so only the backstop
  could catch it: the question was raised, cancelled with Escape, refused `background`
  (`shell · sleep 900`), and the shell was still running;
- a terminal attached to a host whose only window was the run (an outer private tmux holding the
  client): polled every 100 ms through the restart, the client never left its host, and the window
  read dead once;
- the same host, `/exit` and Enter typed by hand: the window closed, the host ended, and the
  terminal was moved into floor 1's host (the _Open question_).

Not reproduced: a run signed in to a real account (the classifier, remote control and hooks of a
real run are absent from the scratch config). The renderer, not the account, is what moved the menu:
the fullscreen renderer read fine even with the machine's cached feature flags copied in. What makes
a long-lived config choose the main-screen renderer was not traced. Neither was what a background
agent (as opposed to a shell) draws, beyond the `↓ to manage` hint a real run shows with a subagent
working.

Commands:

    env -u WARD_AGENT bun test test/agent/claude-screens.test.ts test/agent/restart.test.ts test/host/tmux-scripted.test.ts
    WARD_RECORD_TMUX=1 PATH=~/.cache/ward/tmux/3.8/bin:$PATH bun test --preload ./test/live-tier.ts test/host/tmux-conformance-live.test.ts -t dismissing-a-question
    PATH=~/.cache/ward/tmux/3.8/bin:$PATH bun test --preload ./test/live-tier.ts test/host/tmux-restart-live.test.ts test/host/tmux-conformance-live.test.ts
    WARD_TMUX_PIN=native PATH=<tmux 3.7c>/bin:$PATH bun test --preload ./test/live-tier.ts test/host/tmux-restart-live.test.ts test/host/tmux-nudge-live.test.ts test/host/tmux-conformance-live.test.ts
