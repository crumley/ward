# 0105 — `ward guide`: the guidance, read from the build

> `ward guide` prints the guidance this build ships — the workspace guidance and the floor manifest
> exactly as creation installs them, and a table from what people say to Ward's terms and verbs —
> and says how a workspace's installed copy stands against it. `ward --help` lists its commands by
> purpose.
>
> **Status:** built — awaiting review · **Started:** 2026-11-29

Ward's guidance reaches an agent as an installed file. The file moves only when someone runs
`ward workspace upgrade`, and a running session keeps the copy it loaded when it started. The binary
moves whenever the canonical checkout is refreshed. So the two drift, in one direction: a verb has
been on `PATH` for most of a day before the guidance named it, and after an upgrade every running
session still held the old text ([0103](../0103-session-start-lessons/README.md)). An agent in that
gap has a tool that can do something its instructions do not mention, and no way to find out short
of reading the repository — which is exactly what the shell contract says it must never have to do
for a JSON shape.

`ward schema` already answers that for shapes: the contract ships in the binary, so it cannot
disagree with the build in hand. This entry gives the guidance the same footing. It also adds the
one piece of guidance that had no home: the words. A floor is a project; a room is a task's number
and not a place; a hand-off is `task dispatch`. Each term is explained where the guidance uses it,
and nothing maps what a human actually says onto them.

## Serves intent

- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — what
  the tool states about itself cannot drift from the build that states it, and an agent never reads
  Ward's repository to learn how to drive Ward. The contract says so of output shapes; this extends
  the same property to the guidance. And the noun/verb tree is the discoverability surface: the help
  lists it by what a caller is trying to do.
- [`intent/01-concepts/06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md)
  — the installed guidance is the human's to customize and Ward's to bring forward only by an
  upgrade. Nothing here touches the installed file; it reports how it stands.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§8**:
  one text for both audiences, as Markdown and as a document. **§14**: Ward and the workspace evolve
  independently, and this is the read that shows the gap between them.

## Scope

- **In:**
  - `ward guide [TOPIC] [--json]`, at the top level. It needs no workspace, and runs in one this
    build is too old to read: the guidance is the build's, not the record's.
  - With no topic, an index: each topic in a line and, inside a workspace, how the installed
    `AGENTS.md` stands.
  - `ward guide workspace` and `ward guide floor` print the texts creation and upgrade install, byte
    for byte, on stdout alone. When the installed workspace guidance is not this text, one line on
    stderr says whether it is an older default an upgrade brings forward or the workspace's own.
  - `ward guide terms`: seventeen rows of what is said, what it is in Ward, and the verbs that act
    on it. `--json` carries the rows.
  - `ward --help` lists the commands under five headings: _Where things stand_, _Work_, _Sessions_,
    _The workspace_, _Reference_. The usage block above the menu is unchanged in content and follows
    the same order.
- **Deferred:**
  - _A diff between the installed copy and the build's._ It would show an agent what changed. The
    lineage keeps fingerprints of older defaults, not their texts
    ([0020](../0020-deterministic-upgrade/README.md)), so there is nothing to diff an old default
    against. Safe to defer: `ward workspace upgrade` shows the diff on its branch, which is where a
    human decides.
  - _One section at a time._ The workspace guidance is about 34 KB and a topic prints all of it.
    Safe to defer: an agent that needs one verb has `--help`, and one that needs the whole text
    after an upgrade needs the whole text.
  - _Telling a running session its loaded copy is behind._ Nothing outside a run can see what it
    loaded. Safe to defer: a restart reloads it ([0091](../0091-session-restart/README.md)), and
    this verb is what a session reads in the meantime.
  - _The terms in the installed guidance, or a skill._ Both are among what 0103 leaves for the
    human; neither is needed for the table to be found, since the guidance names the verb.
- **Acceptance:**
  1. `bun test test/cli/guide.test.ts`: the index lists every topic and the installed copy's
     standing, and outside a workspace answers a declared agent with no such line; the workspace and
     floor topics equal the installed files byte for byte; over an older default the text is still
     this build's and stderr names the default; an unknown topic is a usage error naming the topics;
     the terms print as the table and `--json` carries the rows.
  2. In the same file: every verb a terms row names resolves to a command this build has, each flag
     it spells appears in that command's help, and each shorthand is one the shell layer emits.
  3. In the same file: the help's menu is exactly the five groups and their commands, each command
     once.
  4. `ward guide` runs in a workspace of a newer format (`test/cli/format-guard.test.ts`), answers
     alike spawned and in-process (`test/cli/parity.test.ts`), and `ward guide --json` validates
     against `ward schema guide` (`test/cli/schema.test.ts`).
  5. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _Print the installed constants; keep no second text._ The alternative was a guide written for
    the purpose, shorter and organized by task, as a skill's would be. It is attractive: 34 KB is a
    lot to print. It lost because it would be a second account of the same rules, maintained by hand
    beside the first, and the first is the one every session has already loaded. What an agent needs
    from this verb is the difference between what it loaded and what is true now, and the only text
    guaranteed to be what is true now is the one the build installs.
  - _The terms are the one new text, and the binary is their only home._ The alternative was a table
    in `AGENTS.md`, where it would be in front of every session without being asked for. It lost for
    now on cost: the table is about 1,100 tokens, most sessions never need it, and a change to the
    installed guidance is a change every workspace must upgrade to receive. In the binary it costs
    nothing until asked for and cannot be stale.
  - _The table is held against the command tree._ A table of verbs is the kind of text that rots
    first. Each row's verbs are data, and a test resolves every one through the real parser and
    looks for each flag in the command's own help, so a renamed verb fails the suite rather than
    misleading an agent.
  - _A note about the installed copy goes to stderr._ The alternative was a header line above the
    text. It lost because the text is then no longer the text: it could not be compared with the
    file, or piped anywhere, without stripping a line.
  - _Group the menu; keep the usage block._ Replacing eighty lines of usage with one would put the
    menu on the first screen. It was not done here: the block is the only single call that lists
    every verb with its flags, and nothing on record shows it costing anyone. Grouping is additive
    and is taken; shortening is left open (0103).
- **Layout:** `src/workspace/guide.ts` holds the topics, the terms as data, and the reading of the
  installed copy through the artifact lineage. The CLI owns only the rendering. The groups are
  optique's own `group` around the existing commands, so completion and parsing are untouched but
  for the order candidates are offered in.
- **Mechanisms:** the workspace is looked for and never required, so the verb answers from anywhere;
  the installed copy is classified with the same lineage read the upgrade uses, so "older default"
  here and "will be upgraded" there cannot disagree.
