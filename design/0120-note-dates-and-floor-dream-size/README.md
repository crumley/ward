# 0120 — What a note's date says, and a dream size each floor may set

> `ward project note` refuses a text that brings its own date, the guidance states what a note's
> date means for a reflection or a dream that rewrites notes, and each floor may set (or turn off)
> the size its notes may reach before a dream is due, at format level 9.
>
> **Status:** built — awaiting review; partly superseded by
> [`0130-floor-size-and-brief-append/`](../0130-floor-size-and-brief-append/README.md) (a floor's
> size may no longer be turned off) · **Started:** 2026-12-13

The first dream ([0114](../0114-dream/README.md)) showed two gaps. Notes are `- YYYY-MM-DD — text`,
and `ward project note` stamps the day a note is appended, but nothing said what the date becomes
when a reflection or a dream rewrites, merges or shortens a note by hand: in that dream some merged
notes kept the earliest date of their parts and others took the latest. Agents had also typed a date
of their own into `ward project note`, leaving the note dated twice.

The dream's size rule was one number for every floor. The floor where Ward is built holds about
twice the default in notes that are true and said nowhere else, while every other floor stays under
half of it. Raising the one number to fit that floor let every quiet floor grow to it before
anything was said. The reflection cadence ([0113](../0113-reflection-due/README.md)) already has a
per-floor override; 0114 deferred one for the dream's size until a floor showed the need. One has.

## Serves intent

- [`intent/01-concepts/04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)
  — _What a note's date says_: Ward writes the date on an append and refuses a second one from the
  writer, and the guidance a reflecting or dreaming agent reads states the rule for a rewrite.
  _Dream_, _The size is each floor's; the clock is the workspace's_: a floor's record may override
  the workspace's size, and the time rule stays one workspace setting.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — the
  dream's size is the second setting that reaches the project rung, kept in the floor's record and
  never on the global axis.
- [`intent/00-foundation/glossary.md`](../../intent/00-foundation/glossary.md) — _Notes (a level's)_
  and _Dream_, as the intent change for this entry wrote them.

## Scope

- **In:**
  - **A leading date is refused.** `ward project note FLOOR TEXT` refuses a text that opens with an
    ISO date (behind an optional `-`) followed by a separator (a dash, an en or em dash, a colon, a
    comma, plain space) or by nothing. The refusal says Ward dates every note and gives the command
    again without the date. Nothing is written. A date further in, or one run into a word
    (`2026-12-02's`), passes.
  - **The date rule in the guidance.** The root `AGENTS.md` template: _Leave what you learned_ says
    to give the words alone; _Reflect on a floor's finished work_ states the rule (a note written,
    rewritten, corrected or merged takes today's date, one left alone or moved unchanged keeps its
    own); the dream bullet dates the notes as a reflection does and names the per-floor size. The
    floor manifest says the same in one sentence beside "one dated fact per bullet".
  - **`cadence.dream.bytes` on a floor's record**, overriding the workspace's `cadence.dream.bytes`
    for that floor. It resolves floor, then workspace, then Ward's default (16,384). `off` turns the
    floor's size rule off. `cadence.dream.days` stays on the workspace record alone.
  - **`ward dream cadence --floor FLOOR [--bytes N|off|default] [--off]`** shows or sets one floor's
    size. `--off` with `--floor` turns that floor's size off. `--days` with `--floor` is refused,
    naming the workspace setting. A closed floor's size cannot be set. The `--json` report gains
    `scope` and `floor`, and each rule's `from` may now be `floor`.
  - **`ward dream packet`** names, for every floor, the size it is held to and where that came from
    (`limit: {value, from}`), and `over` is measured against it. The text packet says so for a floor
    with its own.
  - **`ward doctor`'s `dream due`** names each floor past its size with that size and its source:
    `floor 7's notes are 33069 bytes, past its size of 16384 (Ward's default)`.
  - **Format level 9**, for the dream's part of a floor's record.
- **Deferred:**
  - **A check of the date rule** in `reflection record` or `dream record` (a changed bullet whose
    date did not move). Safe to defer because a reflow or a typo fix changes the words too, so the
    check would be noisy, and the merge preview already shows every changed line with its date. If
    the next dream shows dates drifting again, the check can be added without a record change.
  - **A per-floor clock.** Not deferred so much as declined: a dream reads every floor in one pass,
    so when one is due by time is a question about the workspace (intent, _Dream_).
- **Acceptance:**
  1. `bun test test/cli/dream-floor-size.test.ts` passes: the resolution table, the level a floor's
     part needs, set/show/unchanged/default through the CLI, the packet's `limit` and `over`, the
     doctor finding, a floor turned off beside a workspace size, a floor's size kept across a
     reflection cadence change and a renumber, the refusals, and the level guard.
  2. `bun test test/workspace/floor-manifest.test.ts` passes, with the leading-date refusals and the
     dates that pass.
  3. `bun test test/cli/dream.test.ts` passes with the finding's new wording and the report's
     `scope`.
  4. `bun test test/store/format.test.ts` passes with the shapes re-pinned at level 9, and
     `bun test test/workspace/lineage.test.ts test/workspace/floor-manifest.test.ts` with both
     templates re-pinned.
  5. `mise run check` passes.

## Design

### Decisions

**Refuse a leading date; never strip it.** Stripping the date and stamping today never fails, but a
different date the writer typed on purpose would be dropped without a word. Stripping only today's
date and refusing any other loses nothing, but it is two behaviours to explain. A refusal changes
nothing the writer said, is the same every time, and teaches the rule to the writers who broke it,
which were agents. The cost is one rerun, and the refusal hands over the command to rerun.

**What counts as a leading date.** An ISO day as the text's first token, behind an optional bullet
marker, followed by a separator or nothing. Plain space counts as a separator:
`2026-12-02 gate
quirk` would read as a second date just as surely as with a dash. A possessive or a
date later in the sentence is the note's own matter. The cost is that a note whose subject is a day
must not open with it, which is one rewording.

**The date rule is guidance, not a check.** See _Deferred_. Ward writes the date only on an append;
a rewrite happens in a worktree by hand, so the rule is stated where the rewriting agent reads it:
the reflection bullet of the root manifest (the dream bullet points at it) and the floor manifest.

**A floor may turn its size off.** A floor's reflection cadence and the workspace's dream cadence
both accept `off`, and the intent's "a workspace default a floor may override" reads naturally to
include it. Refusing `off` on a floor would keep every floor under pressure, at the cost of one rule
spelled differently from its neighbours. The intent does not say which; see
[IF-001](intent-feedback.md).

**The floor's dream part holds `bytes` and nothing else.** The floor's cadence schema gains a
`dream` sub-block of its own (`floorDreamCadenceSchema`), not the workspace's, so a floor's record
cannot carry `days`, a key nothing would read. The workspace's block extends the shared one and
replaces `dream` with its whole part, as 0114 built it.

**`--days` with `--floor` is a refusal, not ignored.** Silently dropping it would tell a human their
setting took. The refusal names the workspace's command.

**Below level 9 a floor's part is not read.** A floor part can only reach a workspace below level 9
by a hand edit or a newer Ward's write on another machine before the upgrade. Reading it there would
make two machines sharing the workspace, one at each version, disagree about which floor is due.
Below the level every floor is held to the workspace's size, as every older Ward holds it.

### Settings

The size a floor is held to is read only through `floorDreamLimit(context, record)` in
`src/workspace/dream.ts`, which asks `resolveDreamCadence(workspace, floor)` (floor, then workspace,
then Ward's default, per key; the clock never from a floor). `readDreamContext(root)` reads the
workspace's level and its dream part once, so the packet and `dreamDue` resolve every floor from one
read, as `readCadenceContext` does for reflection. `setDreamCadence(root, request, floor)` writes
the floor's part beside its reflection part, keeping that part as found (and
`ward reflection cadence --floor` keeps the dream part, through `withReflection`'s spread); a floor
whose parts are all dropped loses its `cadence` block.

### Mechanisms

- **The refusal** is `refuseLeadingDate(floor, text)` in `src/workspace/projects.ts`, called by
  `appendFloorNote` before the store lock is taken, so nothing is read or written. The rerun command
  quotes the words with `shellWord`, so it can be pasted as printed.
- **`dreamDue`** is silent when the clock is off and every covered floor's size resolves to off.
  Each floor past its own size is listed with `limit` and `from`, and doctor words them. The command
  it names follows the reason as in 0114: one floor over its size alone names `--floor N`.
- **The JSON shapes** move together: `dream packet`'s floor rows gain `limit`; `dream cadence` gains
  `scope` and `floor`, and its `from` gains `floor`.

### The format level

Level 9. A Ward at level 8 reads a floor's cadence through a schema with no `dream` part, so it
drops the part whenever it rewrites the floor's record (a rename, a renumber, a reflection cadence
change, an identity change), and the setting is lost without a word. The level's `needs` recognizes
a `project` record whose `cadence.dream` is set, so `ward dream cadence --floor` on a workspace
below it is refused with the upgrade as the remedy and writes nothing. A floor with no dream part
needs nothing, and every other surface answers at any level. The template changes need no level.
