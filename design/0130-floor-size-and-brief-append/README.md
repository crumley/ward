# 0130 — A floor's dream size is never off, and a brief takes an addition

> `ward dream cadence` refuses to turn one floor's dream size off, `ward task brief --append` adds a
> dated, signed section without rewriting the brief, and the pi at-start test's bounded-command case
> stops depending on how fast a shell starts.
>
> **Status:** built — awaiting review · **Started:** 2026-12-14

[0120](../0120-note-dates-and-floor-dream-size/README.md) let a floor set the size its notes may
reach before a dream is due, and let it set that size to `off`, on the assumption recorded in its
IF-001. The reflection slice's _Dream_ section now settles the question the other way: a floor may
raise or lower the size but never turn it off, because every session on a floor loads its notes, so
every floor's notes should feel the size's pressure. This entry builds that rule, including what a
floor already recorded as `off` reads as.

A task's brief ([0056](../0056-worktree-context-bridge/README.md)) has one write verb, and it
replaces the whole brief. Adding a later ruling to a brief therefore rewrites its `session:` to
whoever added it and leaves no mark of which text came later, which loses exactly the provenance the
brief type exists to carry. This entry adds an appending form that keeps the brief as it stood.

The third change is a test. The bounded-command case in `test/agent/pi-at-start.test.ts` gave each
answering command 2 s, and under several concurrent gates the first command's answer came back as
the bound's empty string. [#210](https://github.com/crumley/ward/pull/210) had already removed the
race from its past-the-bound half; this entry removes the wall clock from the answering half.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — _Dream_, the bullet _The size is each floor's; the clock is the workspace's_: a floor's size is
  a workspace default it may raise or lower, and the refusal is what keeps it from being turned off.
  The bullet says a floor may raise or lower its size but never turn it off, and gives the reason.
- [`intent/01-concepts/00-domain-model.md`](../../intent/01-concepts/00-domain-model.md) — _Briefs_:
  a brief carries who created it and why. An addition no longer overwrites that, and it carries its
  own day and session.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — §11: a
  later addition to a brief is traceable to the session that made it, apart from the original.

## Scope

- **In:**
  - **A floor's size off is refused.** `ward dream cadence --floor N --bytes off` and
    `ward dream cadence --floor N --off` (alone or beside `--bytes`) are refused before anything is
    read or written. The refusal names the spelling used, says a floor may raise or lower its size,
    and gives the three forms that are allowed: `--floor N --bytes N`, `--floor N --bytes default`,
    and the workspace-wide `ward dream cadence --bytes off`. The workspace's own `off`, by
    `--bytes off`, `--days off` or `--off`, is unchanged.
  - **A floor already recorded as `off`** (written by a Ward from 0120) is read as having no size of
    its own: it is held to the workspace's size, else Ward's default, on every surface
    (`dream
    packet`, the `dream due` finding, `dream cadence --floor N`). `ward doctor` adds one
    `dream size` warning naming every such floor with the command that clears each, and
    `ward dream cadence --floor N` says so under its listing. `--bytes default` or a size clears it.
    No format level: the recorded shape is unchanged, and a Ward from 0120 reading the same record
    still reads `off`, which is the behaviour it shipped with.
  - **`ward task brief ADDRESS FILE --append`** (and `FILE --append` inside the task's worktree; `-`
    reads stdin). The text's body, any brief front matter set aside as the plain form does, goes at
    the end of `brief.md` after a blank line, under `## Added YYYY-MM-DD by session ID` (the UTC
    day, as `ward project note` dates a note; `by session ID` only when the caller declared a
    recorded session). Everything before it, front matter and author included, stays byte for byte.
    One commit, `Add to the brief for task ADDRESS`. The `--json` report keeps the brief's own front
    matter and adds `appended: {heading, on, session?}`; `replaced` is false.
  - **Refused, writing nothing:** `--append` on a task with no brief, naming the plain form; on an
    untyped or invalid brief, naming the re-record; and an empty body, as the plain form refuses it.
  - The workspace `AGENTS.md` template's brief bullet names `--append` (lineage moved), and the
    guide's brief row names it.
  - **The bounded-command test:** its answering cases run with a bound that never falls within a
    test, side by side; the past-the-bound case keeps its 100 ms bound against a 30 s command; the
    file's `until` has no deadline of its own; the case's timeout is 30 s.
- **Deferred:**
  - **Rewriting a recorded `off` at upgrade.** `ward workspace upgrade` could drop a floor's `off`
    so the record says what Ward reads. Safe to defer because the reading is already the workspace's
    size everywhere, doctor names each such floor with a one-line fix, and a record change made
    without the human would remove a setting they chose without telling them.
  - **Appending to an untyped brief.** Safe to defer because such a brief is a leftover from before
    the type, doctor already names it with the verb that types it in place, and appending to it
    would add a section Ward cannot attribute in a file it cannot read as a brief.
  - **The extension's own 5 s bound in the fake-pi cases.** The cases that drive the extension
    through a fake pi still run the command under `AT_START_TIMEOUT_MS`. Safe to defer because that
    bound is the shipped behaviour under test, it is 2.5 times the old 2 s, and no failure of those
    cases has been seen; making it injectable changes the extension's interface for a test.
  - **A child exit the test runtime never reports.** Looped beside full gates, the case still timed
    out in a few runs in a hundred: one answering command's child was gone from the process table,
    yet Bun's `node:child_process` had delivered neither its `exit` nor its stdout's end, so no
    bound-free wait can finish. The extension runs under pi's Node, not Bun, and there its own bound
    answers such a loss with nothing shown. Safe to defer because it is a defect of the test runtime
    rather than of the command or the bound, and it now fails as a timeout naming the case rather
    than as a wrong answer; retrying a lost child in the test would hide it.
- **Acceptance:**
  1. `bun test test/cli/dream-floor-size.test.ts`: every spelling of a floor's off is refused with
     the record unchanged; the workspace's off still works; a floor recorded off is held to the
     workspace's size in the packet and the finding, named once by doctor and by
     `dream cadence --floor N`, and cleared by `--bytes default`.
  2. `bun test test/workspace/briefs.test.ts`: an addition keeps the brief's bytes as a prefix and
     its author, carries the day and session, commits alone; a second lands after the first; plain
     replace is unchanged; each refusal writes nothing; the CLI appends from stdin and reports
     `appended` in `--json`.
  3. `bun test test/workspace/lineage.test.ts`: the template's new text is current and the outgoing
     one is in its history.
  4. `bun test test/agent/pi-at-start.test.ts` passes 20 times in a row while a full gate runs.
  5. `env -u WARD_AGENT mise run check` exits 0.

## Design

- **Decisions:**
  - **Refuse in the verb, keep the schema.** Narrowing the floor's record schema to reject `off` was
    the alternative, attractive because the record could then never say it; it lost because a record
    written by 0120 would then fail to read at all, on every verb that reads projects. The refusal
    sits in `setDreamCadence`, where every caller passes, and the CLI refuses `--off` with a floor
    before it turns into `--bytes off`, so the message names what was typed. The cost is a record
    shape that can still hold a value no verb writes.
  - **A recorded `off` reads as the workspace's size.** Honouring it until cleared was the
    alternative, attractive because it changes nothing under anyone; it lost because the rule is
    that every floor's notes feel the pressure, and a floor left off would not. Refusing to read the
    workspace was not considered: a dream setting is a recommendation, never ill health. The cost is
    a floor that starts being reported due with no change of its own, which the doctor line
    explains.
  - **One doctor line, not one per floor.** A finding per floor was the alternative; it lost because
    one cause (the ruling) explains all of them and one line with each clear command is read once.
    The packet and status say nothing extra: the doctor line and `dream cadence` are where a cadence
    is looked at.
  - **Append raw bytes, not a re-rendered document.** Writing through `writeDocument` with the
    joined body was the alternative, attractive because it is the store's one write path; it lost
    because re-rendering the front matter is not guaranteed to reproduce the bytes a human or an
    older Ward wrote, and the addition must leave the original exactly as it was. The write still
    takes the store lock, checks the workspace is readable at its format, and lands through a
    temporary file and a rename, as `writeDocument` does. The cost is a second, small write path.
  - **The heading is Ward's, with day and session only.** A timestamp to the second was the
    alternative; it lost because the note convention already dates by UTC day and the commit carries
    the exact time. A heading that also named the purpose was left to the added text itself, which
    may open with headings of its own.
  - **A bound that never falls, not a larger bound.** Raising 2 s was the alternative; it lost
    because any number is a guess about how loaded a machine will be. The answering cases ask what a
    command that ends says, which no bound decides, so they pass the largest delay a timer takes
    (2^31 - 1 ms; one past it fires at once). The case's 30 s timeout is not a margin on the answer:
    it only ends a hang, and a slow machine then fails as a timeout, never as a wrong answer.
  - **The inner pid is written whole.** The past-the-bound half read the inner process's pid from a
    file the inner shell writes. A bound that fell between the redirection's truncate and the `echo`
    left the file empty, read as pid 0, and signalling pid 0 reaches the test's own process group,
    so the process read as alive forever. The shell now writes the pid aside and renames it into
    place, and the case asserts the pid it read is a real one.
- **Layout:** the floor-size rule lives in `src/workspace/dream.ts` beside the resolution it changes
  (`resolveDreamCadence`, `floorSizeOffRefusal`, `floorsSizedOff`), and doctor only asks it.
  `appendBrief` sits beside `recordBrief` in `src/workspace/briefs.ts`, sharing `briefBody` and
  `recordedSession`, so both forms read the text and the caller the same way.
- **Mechanisms:** `resolveDreamCadence` treats a floor's `off` as absent, so every caller that
  resolves a floor's size (`floorDreamLimit`, the packet, `dreamDue`, `dream cadence`) changes at
  once. `floorsSizedOff` reads the projects at a level that reads a floor's size at all (below level
  9 a floor's part is ignored already).
