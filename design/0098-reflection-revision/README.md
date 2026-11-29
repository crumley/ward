# 0098 — Revising a recorded reflection after review

> `ward reflection record FLOOR` with no summary commits a revision of the notes on the reflection's
> branch, under the record as written, and the record's report names that act after review, so a
> review's changes no longer have to be committed by hand.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28

A floor's reflection ([0069](../0069-floor-reflection/README.md)) is proposed on a stewardship
branch: the agent edits the notes in the worktree, `ward reflection record FLOOR FILE` writes the
record and commits both, and the human previews the branch before the gated merge. Review is where
the human reads the proposal, and a review usually asks for changes to the notes. Nothing in the
loop says how to make them. The record's report lists review, merge, close and decline, and moves
straight from review to merge.

Recording again with a summary already replaces the record (0069), but that is a second reading: it
reads the window again, restamps `through`, and takes each session's state as it is now. A session
still open at the first reading that has closed since would be recorded as closed, so the next
reflection would never offer it again, although its last stretch was never read. A review asks for
none of that. In practice the revisions were committed on the branch by hand with plain git. That
skipped the check on which files a reflection may change, and every commit message was different.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — proposals are adopted through the stewardship path, and a review that shapes a proposal is part
  of that path, so it travels through it.
- [`intent/01-concepts/06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md)
  — the stewardship branch stays the one place the proposal is made, and the human's merge is still
  the only way it lands.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§6**: a
  revision asked for again with nothing new commits nothing. **§20**: the record keeps saying what
  was actually read and when.

## Scope

- **In:**
  - `FILE` becomes optional on `ward reflection record`. With no `FILE`, once the vehicle has
    recorded, the verb revises. It runs the same check on the branch's changes against the files a
    reflection may change. It commits the changed notes as `Revise reflection N of floor F`, and it
    leaves the record file exactly as written. With nothing changed since the last commit it commits
    nothing and reports `unchanged`.
  - With no `FILE` before the first recording, the verb refuses and names the first recording's
    form.
  - The report's `outcome` gains `revised` and `unchanged`. Its `remaining` acts gain `revise`
    between `review` and `merge`, with the worktree to edit in and the command.
- **Deferred:**
  - _Replacing the summary without a second reading._ A review might also ask for the summary to
    change. Recording again with a `FILE` still does what 0069 built: it replaces the summary and
    reads the window again. Safe to defer: the summary is free text the human has already read in
    the preview, and a revision that must change it can be recorded in full, with the reading that
    implies.
  - _Teaching revision in the workspace manifest._ The root `AGENTS.md` names the first recording.
    The revise act is in the verb's own report, which is what an agent reads straight after
    recording. Safe to defer: changing the template is a lineage change that can ride the next one.
- **Acceptance:**
  1. `bun test test/cli/reflection.test.ts`: after a recording, an edit to the notes in the copy and
     `ward reflection record 1` report `revised` with the record's own counts. The record file is
     byte-identical, the copy is clean, and the new commit's subject is
     `Revise reflection 1 of floor 1` and touches only the notes. A second call reports `unchanged`
     and moves no commit.
  2. The same file: `ward reflection record 1` before any recording refuses, prints no document, and
     writes nothing.
  3. The same file: the record report's acts are `review, revise, merge, close, decline`.
  4. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _No summary means "revise", rather than a new `--amend` flag or a verb of its own._ A flag would
    say more, and a `reflection revise` verb would give the act its own name in the CLI. Both lost
    to the shape of the act. It is the same verb at the same place, the workspace root, writing into
    the same copy with the same check, and the only difference is that there is no new summary.
    `FILE` already carries the summary, so its absence is what says there is none. The cost is that
    the meaning of a missing argument has to be learnt, and the report's `revise` act is where it is
    taught.
  - _The record stays as written._ A revision could restamp `through` and take the sessions' states
    afresh, which would keep "the record describes the branch's last commit" true in a narrow sense.
    It lost because `through` and the sessions' states say what was read and when, and a revision
    reads nothing. The record from the first reading stays true. The cost is that the record's own
    commit is not the branch's last.
- **Layout:** in `src/workspace/reflection.ts`, `recordReflection` takes an optional summary,
  `checkedSummary` holds the summary's three refusals, and `afterRecording` builds the acts shared
  by both paths.
- **Mechanisms:** the editable-paths check is the one recording runs, against the branch's merge
  base, so a stray file committed by hand still refuses the revision. The revision commits only the
  editable files changed since `HEAD`.
