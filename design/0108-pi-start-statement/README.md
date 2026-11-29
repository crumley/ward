# 0108 — A launched pi session is shown `ward whoami` at its start

> A pi session Ward launches is passed an extension that ships in Ward's own source, with the
> at-start command in a flag the extension registers. The extension shows the session
> `ward whoami --at-start` when it starts or resumes, after `/new`, `/resume` or `/fork`, and after
> a compaction. Nothing is installed in pi's configuration, nothing is written anywhere, and
> `whoami.atStart: false` turns it off.
>
> **Status:** built — awaiting review · **Started:** 2026-11-29

[0106](../0106-whoami-at-start/README.md) built the start statement for Claude Code, which runs a
hook command passed in `--settings` and shows the agent what it printed. It deferred the second
harness. pi has no hooks file. It has extensions: TypeScript modules it loads and hands its session
and agent events. [0103](../0103-session-start-lessons/README.md) read from pi's help that an
extension can be loaded for one launch (`--extension FILE`) and that its events can add a message,
and marked both "not exercised". Until this entry a pi session got nothing, and `ward doctor` said
so.

This entry measures those claims against the real pi 1.4.0, then builds the alternate on what held.
The contract is the one 0106 built against: an optional `atStart` on what Ward hands an adapter. The
pi adapter now honours it instead of ignoring it.

## Serves intent

- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md): how
  pi is told to run the command stays inside the pi adapter and a file only that adapter passes. The
  seam is unchanged, and a pi session without the statement still works from the guidance alone.
- [`intent/01-concepts/05-context-loading.md`](../../intent/01-concepts/05-context-loading.md): the
  statement is status in the mutable tail. It reaches the model as a message in the conversation,
  never in the system prompt, so the cached prefix is the same for every session.
- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md):
  a resumed pi run is told what changed while it was not running, and is not told again what it
  already holds.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md): **§19**, a
  second alternate behind the same baseline and the same contract; **§20**, `ward doctor` says
  whether the statement is passed, and why it is not when it is not.

## Scope

- **In:**
  - `src/harness/pi-at-start.ts`, a pi extension that imports only Node's own modules. It registers
    `--ward-at-start`, runs that command (bounded at 5 s, in its own process group) at
    `session_start` and `session_compact`, and shows the agent what the command printed as a
    `ward-whoami` custom message. It shows nothing when the branch already holds that exact text
    with no compaction after it.
  - The pi adapter passes `--extension <that file> --ward-at-start <command>` on every start and
    every resume when it is handed an `atStart` and the file is there, and passes neither flag
    otherwise.
  - `ward doctor`'s `whoami at start` reads `ok` for pi and names the extension's path. It warns
    when the file is missing from the running build, and still reads `info` when the preference is
    off.
  - The installed guidance's sentence on the start statement names both harnesses. The outgoing
    default joins the lineage.
- **Deferred:**
  - _Verifying the run in a pi statement._ `whoami`'s run check compares the record's handle with
    the run the environment names, which it reads through the adapter's `ambientEnvVar`. pi sets
    `PI_SESSION_ID` only for its own tools' shell commands, and the pi adapter declares no
    `ambientEnvVar`. So a pi statement reads `run: unverified`, and a `/new` (pi's clear, which
    mints a new id, measured) is not reported as a mismatch. Declaring that variable would also
    change how a session Ward did not launch is recorded
    ([0045](../0045-agent-record-reads/README.md)), so it belongs with recording the run a clear
    leaves behind, which 0103 lists and a parallel task takes up. Safe to defer: the statement says
    `unverified`, which is true.
  - _A Ward built as one binary._ Ward runs from its source (`bin` is `src/cli/index.ts`), so the
    extension stands on disk beside the adapter. A compiled Ward would have to write the file into
    `WARD_STATE_DIR` first, which is the alternative weighed below. Safe to defer: doctor warns when
    the file is missing, and the launch then passes nothing rather than a path pi would refuse.
  - _Sessions Ward did not launch_: as for Claude Code (0106).
- **Acceptance:**
  1. `bun test test/agent/pi.test.ts`: an at-start command becomes the extension and its flag, after
     the name and before `agent.args`, on a start and on a resume. With no command, or no file,
     neither flag is passed. The adapter's own surface passes the real file.
  2. `bun test test/agent/pi-at-start.test.ts`: the extension answers a start at once and posts when
     the command answers. A prompt that comes first waits for the answer and carries it. A statement
     already on the branch is not posted again unless a compaction stands after it. Nothing is
     posted with no command, for a failing or silent command, or to a replaced runtime. Past the
     bound the whole command line is killed.
  3. `bun test test/agent/pi-launch.test.ts`: `ward session open` and `ward session resume` with
     `harness: pi` pass the extension and `AT_START_COMMAND`. `whoami.atStart: false` passes
     neither. Doctor reads `ok` and names the path.
  4. `bun test test/agent/doctor.test.ts`: the finding is `ok` for pi, and `info` when off.
  5. `bun test test/agent/pi-real.test.ts` (skipped where pi is not installed): the real pi loads
     the file, the statement reaches the model once per context, a failing command adds nothing, and
     a missing extension path stops pi with exit 1.
  6. `bun test test/workspace/lineage.test.ts`: the outgoing guidance is a known default.
  7. By hand, as under _What was measured_: `ward session open --floor 1 --detach` with
     `harness: pi` on a private tmux server shows the statement in the pi window. The first request
     carries it. An unchanged resume adds no copy, and a resume after `ward task dispatch` adds the
     statement with the hand-off waiting in it.
  8. `env -u WARD_AGENT mise run check` is green.

## What was measured

All of this was measured on pi 1.4.0 (`@earendil-works/pi-coding-agent`), with `PI_CODING_AGENT_DIR`
pointed at a scratch directory under `env -i`, so no file under `~/.pi` was read or written and no
credential was used. The scratch `models.json` defines one provider, `stub`
(`api: openai-completions`, `apiKey: dummy`), whose `baseUrl` is a local Bun server. The server
keeps every request body and streams `ok` back. Print-mode cases ran as
`pi --model stub/stub-model -e FILE --ward-at-start CMD … -p TEXT`. Interactive cases ran in a
window of a private tmux server (`tmux -L f7t76probe`) and were driven with `send-keys -l`. The
scripts are in the task's scratch directory (`probe/stub-api.ts`, `probe-ext.ts`, `tm.sh`, `req.py`)
and are not shipped.

- **An extension loads per launch by flag.** `-e FILE` loads a file outside every discovery path,
  alongside the human's own extensions. `--no-extensions` stops discovery, not explicit `-e` paths
  (pi's help). The startup banner lists it under `[Extensions]`. Startup takes 0.22 s with or
  without it (three runs of each).
- **A flag the extension registers is parsed.**
  `pi.registerFlag('ward-at-start', {type:
  'string'})` and `pi.getFlag` return the value.
  **Without the extension the flag is fatal**: `Error: Unknown option: --ward-at-start`, exit 1. So
  is an `-e` path that does not exist: `Failed to load extension … Extension path does not exist`,
  exit 1.
- **Events.** `session_start` fires at every process start with reason `startup`, for a new run
  (`--session-id`) and a resumed one (`--session`) alike. In the same process it fires again with
  `new` after `/new`, which mints a new session id and file, and with `resume` after picking a
  session in `/resume`. The declared reasons also include `fork` and `reload`. `session_compact`
  fires after `/compact` succeeds. A `/compact` on a session below `keepRecentTokens` fails with
  "Nothing to compact" and fires nothing.
- **Putting text in front of the agent.**
  `pi.sendMessage({customType, content, display: true},
  {triggerTurn: false})` while idle appends
  a `custom_message` entry to the session file at once. It is drawn in the transcript under
  `[ward-whoami]`, and the next request carries it as a `user` message before the prompt. While a
  turn streams, pi defers it to the end of the turn. pi's source says so, and it was seen: a prompt
  sent before the answer got the statement after its reply. A `before_agent_start` handler that
  returns `{message}` adds it to the run it starts, after the prompt, and it is stored the same way.
  A compaction rebuilds the context as a summary user message. The statement posted after it comes
  next.
- **What is awaited.** pi awaits a `session_start` handler. One that awaited a `sleep 2` command
  held the first prompt's `before_agent_start` until 2028 ms. One that does not await it saw
  `before_agent_start` at 14 ms. It also awaits `before_agent_start`.
- **A slow or failing command.** pi's own `pi.exec` times out with `killed: true, code: 0`. Its 5 s
  SIGKILL timer is not unref'd, so a print run waited 7.2 s, against 0.22 s, to exit after a 2 s
  timeout. A command that is not found gives exit 127 and nothing on standard output. Killing only
  the shell at the bound left `sleep 31` running, orphaned. A process group of its own fixes that,
  but such a group is also out of reach of the hangup that ends a closed pane. With the `exit`
  cleanup below, neither a `/quit` mid-command nor `kill-window` left the sleep behind (checked with
  `pgrep`).
- **The built extension, interactively.** At start, with the run idle, the statement appeared under
  `[ward-whoami]`, and the first prompt's request held `[statement, hello]`. `/quit` and
  `--session ID` with the same output added nothing: the next request held one copy. With changed
  output it added the new text. After `/compact` it was posted after the summary. After `/new` it
  was posted to the new session, and after `/resume` to the resumed one. With `sleep 3; echo …` and
  a prompt sent at 1.5 s, no request went out for the next second, and the first request held
  `[early, statement]`. With `sleep 30` the first request went out at the 5 s bound with the prompt
  alone. With a failing command nothing was drawn and nothing was sent.
- **End to end through Ward.** The worktree's `ward` ran against a scratch workspace, with
  `WARD_CONFIG_DIR`, `WARD_STATE_DIR`, `PI_CODING_AGENT_DIR` and `WARD_TMUX_SOCKET=f7t76e2e`
  redirected, and with
  `agent: {harness: pi, model: stub/stub-model, command: [env,
  PI_CODING_AGENT_DIR=…, pi]}`.
  `ward session open --floor 1 --detach` drew the real `ward whoami --at-start` answer
  (`f1-1@probe — floor 1 probe-floor, its attending`, with `unverified run`) in the pi window. The
  first request carried it. `ward session resume f1-1@probe
  --detach` with nothing changed added
  no copy. After `ward task dispatch probe-handoff --to 1`, the next resume's request carried the
  statement with `waiting 1 hand-off not picked up on floor 1: f1t1 probe-handoff`. Doctor read
  `✓ whoami at start — a pi session Ward launches is shown ward whoami …`.

## Design

- **Decisions:**
  - _A file of Ward's own source, passed by path, never written anywhere._ The alternative was to
    write the extension into `WARD_STATE_DIR` at launch, content-addressed, which the brief named as
    acceptable. Its appeal is that it would survive a Ward compiled to one binary. It lost because
    Ward runs from its source, so the file is already on disk, versioned with the adapter that
    passes it. A file written at launch is one more write, one more place for a stale copy, and
    something to clean up. The cost is the compiled-Ward case, which doctor reports.
  - _The command travels in a flag the extension registers._ The other choices were an environment
    variable, or baking the command into a generated file. A flag keeps the adapter's whole
    contribution in the argv it already returns, as Claude's hook rides in `--settings`. It also
    keeps resume and restart passing the same thing as launch with no new plumbing. The cost is that
    pi refuses the flag without the extension. The adapter passes both or neither, and it passes
    them only while the file exists. A path pi would refuse would turn a missing file into a launch
    that fails.
  - _The file is checked at every launch and resume._ The path names the running build, which may
    not be the build that launched the session. A session launched by a worktree's Ward and resumed
    by the installed one gets the installed one's file.
  - _Never awaited at the start, awaited by the first prompt._ Awaiting in `session_start` would
    hold the start for as long as the command runs, up to the bound (measured). Posting only when
    the answer comes would let an early prompt go out first, with the statement deferred behind its
    reply: a hand-off typed into a just-started attending, or print mode, where the prompt is the
    start. So the command starts at the event, and whichever comes first delivers its answer: the
    answer itself, posted while idle, or the next run, which waits for it up to the bound and
    carries it. Claude Code also holds the first message for its hook. Here only a prompt that comes
    in the first moments waits, and the start never does.
  - _Deduplicated against the branch, not remembered in memory._ A fresh process has no memory of
    what it showed. The session file does: the last `ward-whoami` message on the branch, with no
    compaction after it. This matches what Claude Code does on resume (0106: an identical output is
    not repeated, a changed one is). Without it, every resume of a long-lived attending would add a
    copy.
  - _Our own bounded spawn, not `pi.exec`._ `pi.exec` kills only the shell, and its kill timer keeps
    a print run alive 5 s past its end (measured). The extension spawns `/bin/sh -c` in its own
    process group, kills the group at the bound or when pi exits, and its timer is unref'd.
  - _Shown in the transcript (`display: true`)._ The human sees what the agent was told, in the
    place they read the conversation. Claude Code shows the human a hook's output less visibly, but
    a hidden message telling the agent where it stands is harder to trust than a visible one.
  - _No `before_agent_start` system-prompt change._ The statement is status, and the system prompt
    is the stable prefix ([context loading](../../intent/01-concepts/05-context-loading.md)).
- **Layout:** `src/harness/pi-at-start.ts` is the extension. It is loaded by pi, not by Ward, so it
  imports nothing of Ward's or pi's and declares the four API members it uses. `src/harness/pi.ts`
  owns where the file is (`PI_AT_START_EXTENSION`), whether it is there, and the two flags. The
  command itself stays in `src/agent/at-start.ts`, untouched, as does the seam in
  `src/harness/adapter.ts`.
- **Mechanisms:** at load the extension registers its flag and three handlers. `session_start` and
  `session_compact` start the command and record it as outstanding. When the answer comes, if no run
  has taken it, it is posted with `sendMessage(…, {triggerTurn: false})`. `before_agent_start` takes
  an outstanding answer, awaits it, and returns it as the run's message. Either way the answer is
  skipped when the branch already shows it. A `sendMessage` to a runtime replaced while the command
  ran (pi throws "stale") is caught, and the new runtime's own `session_start` posts for it.
