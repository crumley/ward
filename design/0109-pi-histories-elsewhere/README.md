# 0109 — A pi history filed outside the run's own folder is found and resumed

> The pi adapter looks for a run's history where pi files a run started in the recorded directory,
> then across the agent dir's own trees, one and two levels down, taking a file there only when its
> header names the run. A resume hands pi the file it found, by path, so what `locate` found is
> exactly what pi opens.
>
> **Status:** built — awaiting review · **Started:** 2026-11-30

[0044](../0044-pi-harness/README.md) built `locate` for pi on its default layout: one folder per
working directory, `<agentDir>/sessions/--<cwd>--/`, or the one flat folder
`PI_CODING_AGENT_SESSION_DIR` names. pi also takes `--session-dir DIR` per launch, with precedence
over both, and a teammate launcher uses it to file its helpers' histories in a tree of its own,
`<agentDir>/team-sessions/<key>/` (ward #178). Such a history exists, and its file is named for the
recorded handle's id, but `ward session locate` read it as gone and `ward session resume` refused
before pi was started. Resuming by id would not have helped either: pi's own `--session ID` lookup
searches only the run's folder and the `sessions/` tree.

## Serves intent

- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md):
  locate distinguishes found from gone. An existing history reported gone is the wrong answer to
  that question, and it is the answer recovery, status and reflection all read.
- [`intent/01-concepts/02-sessions-and-lifecycle.md`](../../intent/01-concepts/02-sessions-and-lifecycle.md):
  resume continues the same thread. The file found is the file resumed, and a gone history is still
  refused, never replaced by a fresh run under the old id.

## Scope

- **In:**
  - `locatePiRun` looks in the run's own folder first, as before. When the file is not there, it
    looks under the agent dir: in each directory directly under it, and in each directory one level
    below those. A file there counts only when its name ends `_<id>.jsonl` and its first line is a
    pi session header (`"type":"session"`) with that id.
  - Two or more such files are copies of one conversation. The one whose header `cwd` is the
    recorded working directory is taken. If that does not leave exactly one, none is taken and the
    answer is gone.
  - The seam's `resumeArgv` takes an optional fifth argument, the path `locate` found. The pi
    adapter passes `--session <path>`, and pi opens that file wherever it is. Claude Code's adapter
    ignores it. Both resume paths pass it: `ward session resume` (and attach, which resumes through
    it) and `ward session restart`.
- **Deferred:**
  - _A `--session-dir` outside the agent dir._ A history filed in an arbitrary directory (a
    `mktemp -d`, for example) is still reported gone. Ward cannot find it from the id and the
    working directory alone. Finding it would mean recording where the run keeps its history, a
    field on the session record, which needs a format level and a ruling on what
    `session open --handle` takes. Gone still names where Ward looked, so the human can tell the
    difference.
  - _pi's `sessionDir` setting_ (`settings.json`, global or per project). Ward does not read it. A
    setting that points inside the agent dir is covered by the wider search, and one outside it is
    the case above.
  - _Saying "ambiguous" rather than gone_ for several copies that the header cannot separate. The
    seam's answer is found or gone, and this case needs two copies of a session file in pi's own
    trees.
- **Acceptance:**
  1. `bun test test/agent/pi.test.ts`: a history under `team-sessions/<key>/`, one level down, or in
     another directory's folder is found. A file whose header names another session or has no header
     is not. Neither is one three levels down. The run's own folder wins over a copy elsewhere. Of
     two copies, the one whose header names the recorded directory is found, and neither is found
     when no header does. A flat session dir falls back to the agent dir too, and gone names the
     flat dir. A resume handed a path passes it to `--session`.
  2. `bun test test/agent/pi-launch.test.ts`: a session recorded with `--handle` whose history
     stands under `team-sessions/` locates `found` at that path, and `ward session resume` starts pi
     with `--session <that path>`. An ordinary resume passes the path of the file in the run's own
     folder.
  3. `env -u WARD_AGENT mise run check` is green.

## What was measured

On pi 1.4.0, with `PI_CODING_AGENT_DIR` pointed at a scratch directory under `env -i` and a dummy
API key, so the first prompt is written to the session file and the request fails with 401:

- `pi --session-id ID --session-dir DIR -p hello` writes `DIR/<timestamp>_ID.jsonl` and nothing
  under `sessions/`.
- With that history under `<agentDir>/team-sessions/k1/`, a scratch workspace's
  `ward session open --floor 0 --handle pi:ID` then `ward session locate` read `gone` on main
  (`d284afe`), and `found`, at that file, on this branch.
- With DIR a fresh `mktemp`-style directory outside the agent dir, locate reads `gone` on both (the
  deferred case).
- `pi --session ID` from the recorded directory answers `No session found matching 'ID'`.
  `pi --session <that file>` opens it and appends to it: the file grew from 6 lines to 8, and no
  second file was written anywhere under the agent dir.

The reported case ran pi 1.6.0 with a teammate launcher, which was not available here. The layout
the issue gives (`<agent-dir>/team-sessions/<team-session-key>/<timestamp>_<session-id>.jsonl`) is
what the tests and the measurement used.

## Design

- **Decisions:**
  - _Search the agent dir, not record the storage._ Recording where each run keeps its history would
    also cover a directory outside the agent dir. But it needs a record field, a format level, and a
    way for a session Ward did not launch to say where its history is. The search needs none of
    these, and it covers the reported case with nothing recorded.
  - _Two levels, no deeper._ pi's own layouts are one folder deep (`sessions/<cwd>/`) or flat. The
    teammate launcher's is one folder deep under its own tree. Going deeper would walk extension
    packages (`extensions/<pkg>/node_modules/…`) on every gone lookup, and `ward status` locates
    every open session.
  - _The header decides, not the name._ pi's own exact-id lookup reads headers, and so does this.
    The file name only says which files to open.
  - _Resume by path, always._ For a file in the run's own folder, `--session <path>` and
    `--session <id>` open the same file. pi's id lookup resolves to the path, then opens it the same
    way (`main.js`, `resolveSessionPath`). Passing the path every time means lookup and resume never
    disagree. The cost is a longer argv in the pi window's process list.
  - _Copies are never chosen between on a guess._ Taking the newest or the first would resume a
    conversation the human might not mean. The issue asked for the same.
