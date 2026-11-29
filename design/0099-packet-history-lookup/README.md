# 0099 — The reflection packet finds what is readable

> `ward reflection packet` now looks for a session's history wherever the harness filed it, lists
> the sub-agent transcripts beside it, and counts a shared history once, so the packet stops
> reporting as unreadable, or as larger, histories that are on the disk and one file.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28

The packet ([0069](../0069-floor-reflection/README.md)) tells a reflecting agent what there is to
read: each session in the window with where its history stands on the machine asked, and each found
history's size, so the reading can be planned in chunks before a file is opened. It answers with the
adapter's `locate`, the question a resume asks ([0029](../0029-launched-sessions/README.md)): where
the harness would look for this run from the directory the session recorded. A reader needs a wider
question, and reflections across eight floors of one workspace found three places where the narrow
one under-reports.

Claude Code files a transcript under the directory its process ran in. A session recorded at the
workspace root whose run was started inside a repository's canonical checkout is filed under that
checkout's directory, and the packet reports it `gone`. A sub-agent that records a task session
under its parent run's handle shares that handle, and its own work is in
`<handle>/subagents/agent-*.jsonl` beside the parent's transcript, which the packet never names. So
the session reads as found, but the file it points at holds the parent's conversation, not the
sub-agent's. Several sessions that share one handle each report the same file with its full size,
and an agent that adds up the sizes to plan its chunks counts that file once for every session.

## Serves intent

- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) — a
  run's history is locatable from the handle for reflection as well as for resume. Where a harness
  files a run, and what it keeps beside it, stays the adapter's knowledge.
- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — reflection scales by chunking, and a plan is only as good as the sizes it is made from.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§20**:
  a history that is on this disk is not reported as unreadable.

## Scope

- **In:**
  - The harness seam gains an optional `readableHistory(nativeId, cwd)`: the run's own transcript,
    looked for past the recorded directory, and the sub-agent transcripts kept beside it, each with
    its size. Null means the run's transcript is on this machine nowhere. `locate` is unchanged and
    still answers resume, `session locate` and `status`.
  - The Claude Code adapter implements it. It looks under the recorded directory first and then
    under every other directory in its `projects` home, in name order. The sub-agents are
    `<dir>/<id>/subagents/agent-*.jsonl`, in name order, with `.meta.json` files left out.
  - The packet uses it whenever an adapter has it, and otherwise uses `locate` as before. A found
    history gains `subagents` (path and bytes, when there are any) and `sharedWith` (the other
    sessions in this packet whose history is the same file). The packet gains `readable`, the number
    of distinct history files found here and their bytes together, sub-agents included.
  - The packet's text form says the same: the total under the header, and on each session line the
    sub-agent count, their bytes and their directory, and the sessions it shares a history with.
  - The reflection record is unchanged: it keeps each session's standing, never a path, and a
    session found this way is `found`.
- **Deferred:**
  - _Telling which sub-agent transcript belongs to which session._ A sub-agent that recorded a
    session under its parent's handle wrote one of the files under `subagents/`, and Ward cannot
    tell which without reading them. Safe to defer: the packet names them all with their sizes, the
    reader opens them, and the record's standings stay true either way.
  - _The pi adapter._ pi files a run under its working directory and starts no sub-agents of its
    own, so `locate` is still its answer. Safe to defer: the method is optional, and a pi session
    reads exactly as before.
  - _Sessions minted under the machine's former name_ — settled: not built. A session's standing is
    `elsewhere` straight from its record when the machine it names is not this one, and the
    filesystem is never asked, so after a machine is renamed every session minted under the old name
    reads "on another machine" although its history is on this disk. With `readableHistory` the
    packet could ask the disk first, by handle, and report `found`. It is not done, because there is
    almost nothing left for it to find. A packet lists only work no landed reflection has covered.
    The first round of reflections already covered the tasks whose sessions carry the old name, so
    those sessions now stand behind the reflection cursor and appear in no packet. Against that, the
    change would alter what a session id's machine suffix means: the suffix would stop being the
    last word on where a history is, and the record would write `found` for a session whose
    `machine` names another computer. That is a lasting change to buy a lookup with almost nothing
    left to find.
- **Acceptance:**
  1. `bun test test/cli/reflection.test.ts`: a session whose run was filed under a checkout's
     directory is `found` at that path. Two sessions on one handle each name the other in
     `sharedWith` and list the run's two sub-agent transcripts, without the meta file. `readable`
     counts four files and their bytes once each. The text form says the total, the sub-agents and
     the sharing. The record written afterwards holds no history path.
  2. `bun test test/agent/harness.test.ts`: `claudeReadableHistory` is null with no projects
     directory, with no transcript anywhere, and with a sub-agents directory alone. It finds the run
     under another directory with its sub-agents, prefers the recorded directory when both hold the
     run, and `locateClaudeRun` still looks only under the recorded directory.
  3. `ward schema reflection packet` carries `readable`, `subagents` and `sharedWith`.
  4. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _A reader's method on the seam, beside `locate`, over widening `locate`._ Making `locate` look
    in every directory would fix the packet with no new method. It lost because `locate` is what a
    resume trusts. `claude --resume` from the recorded directory does not find a run filed under
    another one, and a `found` that resume then fails on is the worst answer the seam can give. The
    cost is a second method that adapters may implement, and a packet that can say `found` where
    `ward session locate` says `gone`. Both answers are correct for the act they serve.
  - _The adapter scans its own directories, rather than Ward recording where each run was filed._
    Recording the run's real working directory at open would make the lookup exact. It lost because
    Ward cannot know it for a session it did not launch, which is exactly the case here, and because
    it would add a record field. The scan reads one directory listing and one `stat` per directory
    until the run is found. That is a few dozen entries on a working machine, against a packet that
    already stats every history.
  - _`sharedWith` names sessions, and `readable` counts files._ A per-session flag such as "counted
    elsewhere" would let a reader add up the sizes without double counting, but it would make one
    session the owner of a file that belongs to none of them. Naming the others says what is true,
    and the total does the arithmetic once.
- **Layout:** the directory knowledge, the transcript names and the `subagents` layout all live in
  `src/harness/claude.ts`. The seam's types are in `src/harness/adapter.ts`. `historyOf` and the
  window's sharing pass are in `src/workspace/reflection.ts`.
- **Mechanisms:** a session id is a UUID, so a transcript of that name under any directory is that
  run. Sharing is found after the window is read, by grouping found sessions on their path.
