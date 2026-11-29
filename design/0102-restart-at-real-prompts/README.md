# 0102 — Restart at real prompts

> Corrects [0091](../0091-session-restart/README.md) where its first real sweep failed: a restart
> now ends an idle real Claude Code run whatever renderer it draws, takes back every line it typed
> and did not submit, and refuses, naming it, a run whose exit would stop background work.
>
> **Status:** built — awaiting review · **Started:** 2026-11-29

The first real use of `ward session restart --all --go` refused all eleven idle Claude Code runs on
the development machine. Each refusal read "its screen stopped showing an input line as the line was
typed", and each run was left with `/exit` typed and unsubmitted on its prompt. One run also had
background shells (a live review page), and submitting its `/exit` by hand raised a "Background work
is running" question whose highlighted answer stops them. And where a run was ended by hand and its
host had no other window, the terminals attached to that host were moved into another floor's host
before the run came back.

0091 had passed its own probe against the real harness: an idle Claude Code 2.1.332 run restarted in
place. This entry finds what that probe did not share with a real run, rebuilds the fixtures and the
live coverage from the screens the real runs draw, and corrects the parts of 0091 that rested on the
probe's screen. **0091 is not superseded as a whole.** Its verb, steps, sweep, lock discipline,
helper and placement all stand. Four of its affordances are replaced here: the exit line, the screen
readers (input line and busy), what a withheld line leaves behind, and a run that answers its exit
with a question.

## Why the probe passed and the real runs failed

**Claude Code has two renderers, and the probe ran the other one.** A fresh `CLAUDE_CONFIG_DIR`,
which is what the probe used, starts Claude Code 2.1.325 and 2.1.332 in their fullscreen renderer:
the alternate screen (`#{alternate_on}` 1), with the input line pinned to the bottom row. This
machine's long-lived configuration runs the main-screen renderer (`#{alternate_on}` 0 on every real
run, read with `tmux list-panes -a -F '#{alternate_on}'`). The two draw the slash-command menu in
different places, and that menu opens whenever a line starting with `/` is typed:

- **Fullscreen.** The menu stands above the upper rule, and the status rows stay beneath the line.
  `claudeInputLine` reads the line, so 0091's probe saw `/exit` read back and submitted it.
- **Main screen.** The menu replaces the status rows beneath the line, and its highlighted entry is
  marked `❯`:

      ───────────────────────────────────────── f7 ward-development ─
      ❯ /exit
      ────────────────────────────────────────────────────────────────
        ❯ /exit                             Exit the CLI
          /context                          Visualize current context usage as a colored grid
          /usage-credits                    Configure usage credits or request them from your admin

  `claudeInputLine` rejects any `❯` beneath the line, because that is how a question's options look.
  So it read no line at all, and every restart was withheld as "stopped showing an input line".

The screen above is a real run's, as the sweep left it (kept with its transcript replaced as
`test/fixtures/claude-2.1.325-main-screen/real-sweep-exit-typed.txt`). It was reproduced on a
private server: real Claude Code under a scratch config, forced into the main-screen renderer with
`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`. Against it, the build 0091 merged (origin/main 97dc6e1)
refused with the same words and left the same `/exit` and menu on the prompt.

Every other hypothesis was tested and failed to reproduce it on its own:

- **Skills and plugins.** A scratch config holding every one of the machine's skills, its
  status-line layout (two custom rows plus the auto-mode row) and its cached feature flags still
  drew the fullscreen layout, and read fine.
- **The tmux version.** The real server is 3.7c. tmux 3.7c built from source behaved like the pinned
  3.8 in both renderers.
- **Window size, history, a named run.** At 125×57, with a screen scrolled full and with `--name`,
  the reading was unchanged.
- **Timing.** In both renderers the menu is on the screen 30 ms after the keys.

**The version mattered in a second way that the probe could not have shown.** A restart exists to
move a run off an older build, so the runs it restarts are by definition not on the build the prober
has just installed. Eleven of the twelve real runs were still on 2.1.325 (the twelfth's text mapping
is `…/2.1.325.upgrading/claude`, as `lsof` shows). On 2.1.325's main-screen renderer, a turn in
progress draws **no `esc to interrupt` clause**: its status rows look idle, and only the spinner row
above the line (`✽ Jitterbugging… (3s · ↓ 2 tokens)`) shows the turn. 0091's busy reader looked for
the clause alone. On that build it would have read every busy run as idle, and 0091 measured that
`/exit` submitted mid-turn ends the run at once. The sweep was saved from this only because the menu
made every attempt fail earlier.

## Serves intent

- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  _Integrate behind a thin adapter_: what Claude Code's screen means (its menu, its spinner, its
  background work, its exit question, the key that cancels it) is the adapter's, and the host only
  checks rows and sends one guarded key.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§18**:
  a run's background work is the human's, so a restart that would stop it is refused, never
  answered. **§20**: every refusal names its reason, and a refused attempt leaves the prompt as it
  was found.
- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md)
  — _Open vs. running_: a restart must not end a run it cannot bring back unchanged, and the
  background work a run holds is part of what is running.

## Scope

- **In:**
  - Claude Code's exit line becomes `/exit` (see _The exit line_).
  - `claudeInputLine` reads the line with the slash menu open, below it or above it, and marks it
    `completing`. Such a line is never submitted.
  - `claudeBusy` reads the spinner row as well as the status clause.
  - `typeLine` takes back every line it typed and did not submit, verified against the screen. This
    is 0067's erase discipline, which until now covered only a draft.
  - The `background` step: a run that names background work is refused before anything is typed. A
    run that answers its exit with the background-work question has that question cancelled with
    Escape (the new `SessionHost.dismiss`), and is then refused the same way.
  - `typeLine` treats a line still showing in a pane its run left dead as submitted.
  - Fixtures from both builds and both renderers, a conformance scenario for the guarded Escape, and
    live cases for background work and for a host's only window.
- **Deferred:**
  - **Keeping a host alive through an exit done by hand.** Safe to defer, because restart's own path
    already holds the window, and the by-hand path behaves as design 0070 decided. See _Open
    question_.
  - **Reading program status (OSC 7501).** Still 0091's open item. The screen remains the busy
    signal.
  - **Exiting a run with background work by moving that work to the background** (the question's
    second answer). Deferred because nothing has measured what a resumed run can still reach of work
    moved out from under it. It is argued below and refused for now.
- **Acceptance:**
  1. `bun test test/agent/claude-screens.test.ts test/agent/restart.test.ts test/agent/input-line.test.ts`.
     Every fixture in `test/fixtures/claude-2.1.3*` reads as its table says: the line, `completing`,
     busy, background work, and the exit question's listed work.
  2. `bun test test/host/tmux-scripted.test.ts`. A line read back with a menu open is taken back and
     never submitted. A draft is put back. An erase that leaves part of the line is not believed. A
     line still showing in a dead pane counts as submitted. `dismiss` sends Escape only while the
     question's rows still read as recognized.
  3. `PATH=~/.cache/ward/tmux/3.8/bin:$PATH bun test --preload ./test/live-tier.ts test/host/tmux-conformance-live.test.ts test/host/tmux-restart-live.test.ts`,
     and the same run under tmux 3.7c (`WARD_TMUX_PIN=native`). The cases: a stand-in naming
     `1 shell` is refused `background` with nothing typed. A stand-in that asks the background
     question is cancelled with Escape and left going. A human attached to a host whose only window
     is the run is still on that window, in that host, after the restart.
  4. By hand, against real Claude Code. The method and the results are in
     [`build-log.md`](build-log.md).

## Design

### Decisions

**The exit line: `/exit` with a trailing space.** Typing `/exit` opens the slash menu, and Enter
with the menu open takes the menu's highlighted entry, not the line. The space completes the
command's name. Measured on 2.1.325 and 2.1.332, in both renderers, the menu then closes, the line
reads back as `/exit`, Enter submits it, and the run exits 0. Enter then sends exactly what was
typed and read back, which is the discipline 0067 set: Enter goes only when the screen provably
holds exactly the intended line at an idle prompt.

Three alternatives were measured:

- **Accept the open menu and submit when its highlighted entry is `/exit`.** Attractive because it
  needs no change to the line. It lost because it ties Enter to the menu's ranking, not to the line,
  and in the fullscreen renderer the highlight sits above the rows the submit check covers. So
  "Enter sends what was read back" would become "Enter sends what some other row says".
- **Escape, then Enter.** Escape does close the menu and keep the text (measured). It lost because
  it sends Escape to a run Ward has not yet re-read. At an idle prompt with text, a second Escape
  clears the line or opens the rewind picker, and one more key is one more chance for a race.
- **Ctrl-D twice at an empty prompt.** It exits 0, as 0091's notes measured. It lost because the
  emptiness of a Claude Code line cannot be read: it shows a placeholder. On a draft, Ctrl-D deletes
  rather than exits. And nothing would be read back before the key.

The trailing space costs one character of harness knowledge in the adapter, measured and commented
there. A later build that keeps the menu open after a space would read back as `completing`, which
withholds the line and takes it back, so the failure is a named refusal, never a wrong key.

**A menu-open line reads as a line, marked `completing`.** Before this entry, a menu beneath the
line made the whole screen read as no input line. That left a run with `/exit` and the menu standing
indistinguishable from a question, and it left the typed text impossible to verify or take back. Now
a menu is recognized by its own shape: rows of commands indented two columns, exactly one led by
`❯`, plus wrapped descriptions and the `↓ N more` hint. The line it stands against reads as a line,
marked `completing`. A question's numbered options (`❯ 1. Yes`) and two highlighted entries are no
menu, and still read as no line. `typeLine` never submits a `completing` line. A run left with
`/exit` and the menu open, as the failed sweep left eleven, therefore reads as a draft, and the
restart refuses it as `draft` and puts it back as it was.

**Busy is either mark.** The busy clause (`· esc to interrupt`) or the spinner row (a glyph, a word
ending `…`, within the four rows above the line) means busy. Neither mark alone holds across the two
builds, as measured. Reading something like a spinner in the transcript can only refuse, never type,
which is the safe direction.

**Background work: refuse, never answer.** A run's background shells and agents outlive its turns,
and whoever started them meant them to run: in the real case it was a review page in a human's
browser. The exit question offers three answers. **1. Exit and stop tasks** kills that work. **2.
Move to background and exit** keeps it running, but nothing measured says the resumed run can still
see, manage or collect it, so a restart would turn tracked work into orphaned processes. **3.
Stay**, or Escape, stops nothing. A restart is a convenience, and stopping or orphaning a human's
work is not a price it may pay unasked. So Ward refuses twice:

- **Before typing.** The `background` step is read off the same screen as busy, from the status
  rows' `· N shell(s)` / `N agent(s)` count or the `↓ to manage` hint that Claude Code shows while
  it holds any. The refusal names the count and the command to attach.
- **After typing, as a backstop.** A shell can start between the read and the key, and a later build
  may stop naming its work in the status rows. So while the exit is waited for, the screen is read
  for the question itself (its heading, the `Stay` answer, the `Esc to cancel` hint). If the
  question is there, it is dismissed with Escape through `SessionHost.dismiss`, which sends the key
  only while the question's rows still read as recognized (the same `if-shell` guard as the
  submitting key: `keyWhileArgv`). Then the hold is released and the restart is refused as
  `background`, naming what the question listed. If Escape cannot be sent, the refusal is `unknown`
  and says to answer the question in the window.

Ward never sends Enter at that question. Answering it the other way would need a ruling on what a
restart may stop, which the record carries nowhere today. `background` is charged to a sweep as a
step a rerun may change.

**Every typed line that is not submitted is taken back.** This applies to the restart and, since it
lives in `typeLine`, to a hand-off nudge too. When the read-back is not the line alone (a menu open,
other text, a screen that changed before the key), the typed characters are erased with as many
backspaces, sent only when the line ends with them. The take-back is believed only when the line
then reads as it did before. A line that was empty reads back as its placeholder: it is restored
when what shows is empty, or is neither a prefix of the typed text nor contains it, so a partial
erase (`/ex`) is never believed. A draft put back stays `draft`. Anything else taken back is
withheld, with its reason ending "not submitted, and taken back". What cannot be verified stays
`unknown` and says the text may remain. The erase was verified against the menu-open screen on both
builds: Backspace edits the line beneath an open menu, and the menu closes as the `/` goes.

**A line still showing in a dead pane counts as submitted.** In the main-screen renderer, the last
frame a run draws before it exits keeps `❯ /exit` in its box. Under the restart's hold, the dead
pane keeps that frame, and the post-submit read saw "the line is still there". A real restart was
refused `unknown` this way after the run had already ended, which left it down until a resume. The
check now asks whether the pane is alive before it says the line stayed. It asks only when the line
still reads, so the recorded conformance transcripts are unchanged.

### Layout

- `src/harness/claude.ts` holds the readers: `claudeInputLine` (menu-aware), `claudeBusy` (clause or
  spinner), `claudeBackgroundWork` and `claudeExitQuestion`. The adapter exports them with the exit
  line and `cancelKey: 'Escape'`.
- `src/harness/adapter.ts` adds `InputLine.completing`, `ExitQuestion`, and the optional
  `backgroundWork`, `exitQuestion` and `cancelKey` to the seam. A harness without them is restarted
  as before. pi has no screen reader, so it stays `unsupported`.
- `src/host/host.ts` and `src/host/tmux.ts` add `dismiss` and `keyWhileArgv`, the guarded single key
  (`submitArgv` is now `keyWhileArgv(…, 'Enter')`, with the same argv), plus the take-back in
  `typeLine`.
- `src/agent/restart.ts` adds the `background` step to the assessment and `refuseExitQuestion` to
  shutdown's wait for the dead pane.

### Mechanisms

Shutdown is unchanged until the exit line is sent. While it waits for the pane to die, each poll of
a live pane reads the screen once for the exit question. If the question is there: dismiss, release
and refuse. If not, the poll goes on. The hold is released on every refusal, as before. A refusal
that comes after a submitted line leaves nothing typed, because the question took the line, and the
run is back at an empty prompt (measured).

### Test plan

Fast tier: `test/agent/claude-screens.test.ts` reads every fixture through all four readers.
`test/agent/restart.test.ts` covers the `background` step (from a real screen), the question path on
the fake host's new `ask`/`dismiss`, and 2.1.325's busy screen. `test/host/tmux-scripted.test.ts`
covers the take-back and the dismiss fault cases. Conformance: `dismissing-a-question`, recorded on
tmux 3.8, plays back in the fast tier. Live tier: the background, background-question and
only-window cases in `tmux-restart-live.test.ts`. Against the real harness, by hand, before any
build that touches these readers: **on the build the runs being restarted are running, and in the
renderer the real runs draw** (`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1` for a scratch config), not
only on the new build in a fresh config's fullscreen renderer. That is the gap that let 0091 pass.

## Open question

**A host that loses its last window to an exit done by hand.** Restart's own path never lets a host
end. It holds the window (`remain-on-exit on`) before the exit line goes, and the pane is dead for
well under a second while the attached client stays in its host. This was measured live on real
Claude Code with a terminal attached to a one-window host, and it is the live case in
`tmux-restart-live.test.ts`. A run exited by hand is different. Design 0070's exit rule closes a
cleanly exited window, so a host whose only window it was ends, and tmux moves its terminals to
another session on the server (measured: into floor 1's host). 0070 decided that case on purpose
(_When the closing window is the host's last_: tmux ends the host, and 0031's
`detach-on-destroy off` moves each participant to a session still standing). Ward could do otherwise
in three ways, each of which reopens a decision of 0070 or 0031, and so none is built here:

- keep a cleanly exited window when it is its host's last, dead, until a resume or a close clears
  it. This is 0070's rule bent for one case, and it brings back the dead clean windows 0070 removed.
- keep a placeholder window in every host, so no run's window is ever the last. Every host would
  then hold a window that is no session's, which doctor would have to learn not to call a stray.
- end the host's clients with it (`detach-on-destroy on`), so a terminal returns to its shell rather
  than landing in another floor. That is the opposite of what 0031 chose for a host ended under its
  human.

Which, if any, is a ruling for the human. Until then the way back is the one the field report found:
`ward session resume ID --detach`, or `wsa N`.
