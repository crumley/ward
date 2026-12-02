# 0114 — Dream: tidying the notes across the workspace

> Three verbs let an agent that is already running tidy every floor's notes in one pass (or one
> floor's), proposed on a stewardship branch built with reflection's own machinery, with a
> `dream due` finding in `ward doctor` that says when the notes have grown or gone long untended.
>
> **Status:** built — awaiting review · **Started:** 2026-12-01

The notes are where a floor keeps what it has learned ([0055](../0055-floor-manifests/README.md)),
and every session on the floor loads them. Sessions append one dated line at a time
(`ward project note`), and a reflection ([0069](../0069-floor-reflection/README.md)) rewrites one
floor's notes from that floor's finished work. Nothing reads the notes as a whole. A note that
stopped being true stays until a reflection of its own floor happens to meet it, two floors keep the
same lesson in two wordings, and a lesson about the whole workspace sits on the floor where it was
first learned. Every session pays to load all of it. On the floor where Ward is built, the notes
have reached 30 KB.

This entry adds the member of the reflection family that tidies what has already been learned rather
than reading finished work. It reuses reflection's vehicle, its file check, its summary bound and
its revision path ([0098](../0098-reflection-revision/README.md)), points them at every floor's
notes, and adds the reminder that says when a dream is due. Like a reflection, it calls no model and
starts no agent: Ward says what there is, builds the vehicle, and records the act, and the human's
merge is what lands it.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — _Dream: tidying what the workspace already knows_: the input, the work, the scope across every
  floor (focusable on one), the rule that it never moves a reflection cursor, the human's merge, its
  own due reminder, and that search finds what it lands at once.
- [`intent/01-concepts/06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md)
  — the dream is stewardship on the workspace's own main line: a ground-floor task, a worktree of
  the workspace's own repository, and the gated merge; doctor reports upkeep that has come due as a
  recommendation, never as ill health.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — the
  verbs and their `--json` documents, discoverable through `ward schema`, and the guidance an agent
  reads to drive them.

## Scope

- **In:**
  - **`ward dream packet [--floor N] [--json]`** — read-only. Every open floor's notes (the ground
    floor's marked `ground`), each with its path, size in bytes, lines, notes (bullets), how many
    are dated and the oldest and newest date, whether it is past the size, and the repositories the
    floor claims with each one's canonical checkout on this machine; the totals; the workspace's
    last dream; the open dream, if any; the files a dream with this focus may change; and the
    cadence in force. `--floor N` focuses it on that floor and the ground floor. With a dream open,
    the packet takes its focus and measures the notes in its worktree.
  - **`ward dream open [--floor N] [--json]`** — a task on the ground floor named `dream` (or
    `dream-floor-N`), marked `stewardship: dream` and, when focused, `focus: N`, and a worktree of
    the workspace's own repository on `steward/dream` (or `steward/dream-floor-N`). Convergent: with
    a dream open it reports the same one, and it refuses a different focus while one is open.
  - **`ward dream record [FILE] [--json]`** — FILE (or `-`) is the summary, which gives the reason
    for every note retired. Ward writes the dream record into the worktree and commits it with the
    notes' changes. With a summary again it replaces the record under the same number; with none it
    revises, committing the notes' changes under the record as written.
  - **What a dream may change:** every open floor's `notes.md`, or with a focus that floor's and the
    ground floor's. Anything else the branch changes refuses the record.
  - **The dream record:** `projects/0-workspace/dreams/<n>.md`, numbered across the workspace from
    1, its body the summary. It names its number, the task that carried it, the session that wrote
    it, its focus when it had one, and `from` and `through` times.
  - **`dream due`** in `ward doctor`: one warning when a floor's notes reach a size (16 KiB), or
    when 30 days have passed since the last dream of every floor and the notes have changed since.
    The workspace stays healthy. Silent while a dream is open.
  - **A dream's own task is not finished work** for the ground floor's reflection, as a reflection's
    own task is not, and a dream's close adds no reflection hint.
  - **Search** indexes dream records (kind `dream`) beside reflections.
  - **`ward dream cadence [--bytes V] [--days V] [--off] [--json]`** — shows the dream's cadence, or
    sets it on the workspace record and commits: `cadence.dream.{bytes,days}`, beside the reflection
    cadence's part of the same block ([0113](../0113-reflection-due/README.md)), each a whole number
    from 1, `off`, or `default` to drop the setting.
  - **Format level 8**, for the dream task marker, the dream record, and the dream's part of the
    workspace's cadence.
  - The root manifest teaches the three verbs and the agent's side of a dream; the floor manifest
    says a dream rewrites the notes too.
- **Deferred:**
  - **A per-floor size override.** A floor whose notes are long by nature could want a larger size.
    Safe to defer because one workspace setting covers it until a floor shows the need, and the
    reflection cadence's per-floor override shows where it would go.
  - **Ward starting the dreaming agent.** As for reflection: the verbs are the contract a launcher
    would drive, and what is lost meanwhile is that somebody has to ask.
  - **Checking what a dream deleted.** Ward checks which files changed, not what the edit says; the
    summary's reasons and the preview are where a retirement is judged.
- **Acceptance:**
  1. `bun test test/cli/dream.test.ts` passes: the loop end to end (packet, open, a retirement, a
     merge and a move between floors, record, revise, replace, preview, merge, close, the next
     packet), the reflection cursor untouched on every floor before, during and after a landed
     dream, the focused dream and its file check, the refusals, both `dream due` rules, the renumber
     of a focused dream's floor, the search kind, and the format level.
  2. `bun test test/search/qmd-real.test.ts` passes where qmd is installed: after a dream's branch
     is merged, `ward search` finds the rewritten note and no longer finds the retired one, with no
     step between the merge and the search, and before the merge it still answers from the main
     line.
  3. `bun test test/store/format.test.ts` passes with the shapes re-pinned at level 8, and
     `bun test test/cli/format-guard.test.ts` passes with the three verbs among those a too-old Ward
     refuses.
  4. `ward schema dream packet`, `ward schema dream open` and `ward schema dream record` each emit a
     schema.
  5. `mise run check` passes.

## Design

### The flow

```
ward dream packet --json
ward dream open
```

The agent reads every notes file the packet lists, and may read a repository's canonical checkout to
see whether what a note describes still exists. It edits the notes in the worktree `open` reported,
writes its summary with a reason for each note it retired, and hands it over:

```
ward dream record summary.md
```

The human reads the proposal and lands it, or closes the task unmerged:

```
ward workspace merge steward/dream --preview
ward workspace merge steward/dream
ward task close f0t3
```

### Decisions

**A `dream` group beside `reflection`, not a mode of it.** `ward reflection open --dream` was
attractive: the acts are the same three and the machinery is shared. It lost on the argument: every
reflection verb takes a floor, and a dream takes none by default. It also lost on the JSON contract
of one shape per verb ([0008](../0008-json-shape-home/README.md)): a dream's packet is a list of
notes files, not a window of tasks and sessions. The cost is one more noun at the top of the CLI,
under _Work_ beside `reflection`.

**Every floor in one pass, with `--floor` to focus.** A per-floor dream would have matched
reflection's shape exactly. It lost because the two jobs a reflection of one floor cannot do,
finding a duplicate between floors and moving a note to the floor where it belongs, need two floors
in view, and the notes are small enough to read whole (about 100 KB across sixteen floors in the
busiest workspace measured). A focused dream may change the focused floor and the ground floor,
which is where a note found to hold across the workspace goes; any other floor's notes are out of
its reach. That keeps the focused proposal as small as the human asked for. The cost: a misplaced
note found while focused stays where it is until a dream of every floor.

**The record lives on the ground floor and is numbered across the workspace.** A dream belongs to no
floor, so the reflection rule (the record lives with the floor it describes) has no floor to point
at. The ground floor is where the workspace's own work stands, and `projects/0-workspace/dreams/` is
one directory read. It is apart from every `reflections/` directory, so no reflection reads it. A
top-level `dreams/` directory was considered; it lost because every other per-act record already
lives under a project directory, and search's mask, the floor-move code and doctor all expect that.

**The record holds no list of what changed.** A list of floors, or the notes' size before and after,
looked useful in the record. It lost on two counts. A revision commits more changes under the record
as written, so any measure in it would go stale on the branch. And floor numbers and paths change
under rename and renumber, which would make the record one more thing those verbs rewrite. The diff
is what changed, and the summary says why. The record keeps its number, its task, its session, its
focus as said at the time, and its times. The verb's report carries the measure (`notes.before` and
`notes.after`, in bytes and notes), where it is current.

**One dream open at a time.** Two open dreams would each rewrite the same files on two branches, and
the second merge would conflict on every line the first had touched. `open` reports the open one
when asked again with the same focus, and refuses a different focus, naming the task and how to
close it.

**A dream never touches a reflection cursor.** The dream module does not import the cursor and reads
no reflection record; the reflection module reads no dream record. The one point where they meet is
the uncovered set: a closed task marked `stewardship: dream` is left out of the ground floor's
uncovered set, beside a reflection's own task ([0069](../0069-floor-reflection/README.md)). Counted,
it would be finished work for the ground floor's next reflection to read, and it is not: its product
is the notes, and its reasons are in its record. Leaving it out hides no other task: every floor's
uncovered set is the same before, during and after a dream, which the test asserts
([IF-001](intent-feedback.md)).

**The time rule counts only a dream of every floor, and only when the notes moved.** A focused dream
tidied one floor, so it does not reset the clock for the others. The size rule is measured on the
notes as they stand, so it clears as soon as a dream that shrank them lands, focused or not. Thirty
days with no note added or changed since the last dream leaves nothing new to tidy, so the time rule
also asks git whether any covered floor's notes changed on the main line after that dream's merge.
It reads first parents only, so the dream's own merge is where it starts. Before the first dream,
the clock runs from the workspace's creation. The cost is one `git log` per doctor run, bounded by
the notes paths.

**Size per floor, in bytes.** A total across floors grows with the number of floors, which says
nothing about whether any one floor's notes cost too much to load. A session loads one floor's notes
and the ground floor's, so the per-floor size is what each session pays. Bytes is what the file
system and every packet already report. 16 KiB is about four thousand tokens.

**The command the finding names follows the reason.** When the size rule alone fires for one floor,
the finding names `ward dream open --floor N`, the smallest proposal that clears it. Otherwise it
names `ward dream open`.

### Settings

The cadence is read only through `dreamCadence(root)`, which returns `{ bytes, days }`, each a whole
number from 1 or `off`, as the reflection cadence's rules are spelled
([0113](../0113-reflection-due/README.md)). It reads `cadence.dream` on the workspace record over
Ward's defaults, per key. The part sits on the workspace record alone, where the reflection cadence
also has a floor override. A dream is the workspace's act, not a floor's, and its time rule is one
clock for every floor. The size rule is per floor, but one size suits every floor until a floor
shows otherwise (see _Deferred_). `ward dream cadence` mirrors `ward reflection cadence` (the same
`N|off|default` values and `--off`), and reuses its value parser. It writes the dream's part and
keeps every other routine's part as it found it. The workspace record's cadence schema is the shared
block extended with `dream`, so a floor's record cannot carry a part nothing reads. A Ward at level
7 would drop the unknown part when it rewrote the workspace record, so level 8's `needs` test
recognizes a workspace record carrying it.

### Layout

`src/workspace/dream.ts` holds the dream: reading the dream records, the open vehicle, the packet,
`open`, `record`, the due rule and the cadence. It imports reflection's machinery rather than
copying it. `branchProposal` (the check on which files a branch may change, refusing with each path
named), `checkedSummary` (the summary bound, worded for the act), `afterRecording` (the acts left
after recording, given the revise command and what declining leaves), `changedSince` and
`recordedSession` are exported from `src/workspace/reflection.ts` for both. The vehicle is
`openTask` with the marker and `createWorkspaceWorktree`, as reflection's is. Landing is
`ward workspace merge`, unchanged. Doctor asks `dreamDue` and only words the answer. The record type
is in `src/store/types.ts`, and `task.focus` beside `task.reflects`.

### Mechanisms

- **Measuring the notes** reads each file once: bytes, lines, bullets (lines opening `-`), and the
  dates of bullets that open `- YYYY-MM-DD`. A floor whose manifest was never established reports
  `missing`.
- **Recording** finds the vehicle's own record in the copy by the task it names. The number is its
  own, or one past the last dream in the copy. The file check is `branchProposal` with the record's
  path and the covered notes. The before measure is read from the merge base with `git show`, so a
  file the dream deleted still counts there.
- **Search** needs no step of the dream's. `ward search` refreshes the index before every search
  ([0095](../0095-record-search/README.md)), so a merged dream's notes are what the next search
  finds. The mask now includes `projects/*/dreams/*.md`, so a retired note's reason, kept in the
  summary, is found too. A changed mask re-registers the collection at the next search, as 0095
  built.
- **A renumber** carries an open dream's `focus` to the floor's new number, as it carries a
  reflection task's `reflects`. On a number two floors shared, nothing says which floor the dream
  meant, so it is left alone. A landed record's `focus` is a quotation and is left as it was said.

### The format level

Level 8. `stewardship` on a task is a closed set, and a Ward before this entry rejects `dream` in
it, so every verb that lists tasks would fail on a schema error. The dream record is a new type an
older Ward never reads, and it rides the same level. `focus` is a new field, which an older reader
drops, and it is only ever written with the marker. The level's `needs` test recognizes a dream
record and a task marked as one, so `dream open` on a workspace below level 8 is refused with the
upgrade as the remedy and writes nothing. The packet needs no new shape and answers at any level.
Level 7 is the reflection cadence's ([0113](../0113-reflection-due/README.md)).
