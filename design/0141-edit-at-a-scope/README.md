# 0141 — An editor window at a scope

> `ward edit [FLOOR|ADDRESS]` writes a VS Code workspace file for a floor or a task into the floor's
> view, tinted in the floor's color, and opens it with this machine's editor command; a file that
> already exists is rewritten wherever Ward lays out the floor's working places.
>
> **Status:** built — awaiting review · **Started:** 2026-12-23 · **Partly superseded:** the
> deferral of a shell shorthand, by [0142](../0142-edit-shorthand/README.md)

A floor's work is spread over several directories: its claimed repositories' canonical checkouts,
and one worktree per task and branch under its view. Opening an editor on that set was a hand job
repeated at every task's open and close, and nothing told one editor window from another. The
visual-theming seam already named "an editor window" as a surface the floor's identity must reach;
design [`0060`](../0060-floor-identity/README.md) deferred it.

This entry builds the surface the human-shell intent now describes (_An editor opens at a scope_): a
window per floor and per task, derived from the record, never recorded, refreshed in place. It
amends [`0057`](../0057-context-from-root/README.md)'s rule that a floor's view holds only its links
and its tasks' worktrees: a window's file is a third thing Ward writes there, untracked and derived
like the rest.

## Serves intent

- [`human-shell`](../../intent/02-subsystems/07-human-shell.md) — _An editor opens at a scope_: the
  floor's and the task's windows, canonical checkouts shown read-only, the window derived and
  refreshed where Ward lays out working places, the launch command on the machine's axis, and no
  window opened for an agent.
- [`visual-theming`](../../intent/02-subsystems/05-visual-theming.md) — the floor's color worn by
  the editor window's bars, and its emoji by its title, generated beside the work and never inside
  an anchor or a canonical checkout; teardown removes the generated state.
- [`context-loading`](../../intent/01-concepts/05-context-loading.md) — a worktree a repository's
  command made outside the workspace is opened through its floor's link, the path that passes the
  floor's manifest.

## Scope

- **In:**
  - **`ward edit [FLOOR|ADDRESS] [--no-open] [--json]`.** A value that reads as a task address is a
    task (a bare room is refused a declared agent, as on every task verb); anything else is a floor
    by number or slug. No value at all is the task whose worktree the caller stands in, echoed, and
    is refused a declared agent.
  - **What a window holds.** A floor's: its open tasks' worktrees in room order, then its claimed
    repositories' canonical checkouts. The ground floor's: its worktrees, every registered
    repository, then the workspace root. A task's: its worktrees. A worktree folder is named
    `<address> <slug>`, with `· <branch>` when the task has several; a checkout
    `<name> · <mainLine> (read-only)`; the root `workspace (read-only)`. A folder not on this
    machine is left out and named, with why.
  - **The file**: `floors/<N>-<slug>/<N>-<slug>.code-workspace` for a floor,
    `floors/<N>-<slug>/<address>-<slug>.code-workspace` for a task. Its first line is a marker
    comment; its settings are the window title, the tint, the base theme when one is configured, and
    the read-only and exclude globs below.
  - **The refresh**: after a worktree is made (repository or stewardship), a task closes or moves, a
    floor is renamed, renumbered or closed, and at convergence and restore, every file Ward wrote is
    rewritten for its scope as the record now stands, or removed when the scope is gone. Only files
    that exist are touched, and unchanged bytes are not rewritten.
  - **Machine settings**: `editor.command` (an argument list, default `[code]`) and `editor.theme`
    (a theme label, unset by default) in `~/.config/ward/config.md`.
  - **The retirement of a view** counts a window file as Ward's, so a floor's close and a rename's
    retirement remove it with the view's links.
  - A `ward guide terms` row, the `edit` schema shape, and the format-guard and parity entries.
- **Deferred:**
  - **The installed `AGENTS.md` text about `floors/`.** It says everything in the tree is a link
    onto the record or a checkout; a window file is now a third kind. Safe to defer because the file
    is untracked, derived and marked as Ward's in its own first line, and an agent is never told to
    edit it; changing the template moves the lineage pin every sibling template PR conflicts on, so
    it rides the next template change.
  - **`ward doctor` findings.** Doctor says nothing about editors. An editor is optional, a machine
    without VS Code (a Linux VM) would only be warned about something nobody asked for, and
    `ward edit` names its own failure with the setting to change.
  - **A shell shorthand.** `ward edit 7` is already short; the human-shell intent keeps shorthands
    thin and driven by telemetry, which has nothing to say about a verb that does not exist yet.
  - **Other editors' formats.** The file is VS Code's (and its forks', which read the same format).
    `editor.command` can name a fork (`cursor`, `codium`); an editor with another format would need
    a writer of its own. Safe to defer: nothing here is recorded, so a second writer replaces this
    one without a migration.
  - **A window for a legacy bare task.** It has no floor view to hold the file; it is refused,
    naming `ward task move`.
- **Acceptance:**
  1. `bun test test/theme/editor-tint.test.ts`: every floor color paints the forty-six standard
     accent attributes in order; blue is gyokuro's blue standard attribute for attribute; pink keeps
     the accent's pink; brown, gray and silver take their swatch as the bar and hold every ink at
     4.5:1.
  2. `bun test test/workspace/editor.test.ts`: the floor, ground-floor and task windows' folders,
     relative paths and settings; a configured base theme; a missing worktree left out with its
     reason; a file is Ward's only by suffix and marker; no file is written where none was asked
     for, and an unchanged one is not rewritten; worktree create, task close, rename, renumber, task
     move and floor close each leave the files as the record now says, and the human's own file is
     kept, keeping the view.
  3. `bun test test/cli/edit.test.ts`: the stub editor is handed the file (and the configured
     leading words); an agent and `--no-open` launch nothing; `--json` parses as the `edit` shape; a
     missing or failing editor is refused after the file is written, naming the setting; a task with
     no worktree, a closed floor, a bare room and an agent's missing argument are refused.
  4. `env -u WARD_AGENT mise run check` is clean.

## Design

- **Decisions:**
  - **Generated on demand, refreshed only where it exists** (ruled). _Alternative:_ write every
    floor's file at every change. _Lost_ because a window nobody opened is clutter in every view and
    churn on every write. _Cost:_ a window opened by hand from a stale copy elsewhere is not
    followed.
  - **One sweep, run after the verbs that move work**, rather than a refresh inside
    `establishFloorView`. _Alternative:_ hook the view's own establishment, which every listed
    caller already runs. _Lost_ because the view is established _before_ a worktree is made (its
    parent must exist) and _before_ a rename's worktrees move, so a refresh there writes yesterday's
    folders. _Cost:_ seven call sites (worktree create twice, task close, task move, floor move,
    floor close, converge, restore) instead of one.
  - **A file's scope is read from its name**, `<N>-<slug>` or `f<N>t<R>-<slug>`, and followed
    through a renumber by the number the floor left (`previousFloor`). _Alternative:_ a Ward key in
    the file's JSON naming its scope. _Lost_ because the name already says it and VS Code shows the
    name in its recent list, so the two could only disagree. _Cost:_ a task moved to another floor
    loses its own window (its old address names nothing); both floors' windows follow it.
  - **Ward's by marker and suffix together.** A `.code-workspace` file without the marker line is
    the human's: never rewritten, never removed, and it keeps a stale view from being retired, as
    any other file of theirs does.
  - **The editor command is `editor.command`, an argument list, default `[code]`**, run with the
    file as its last argument. _Alternatives:_ a shell string (lost: every other command Ward runs
    is a list, so no value is parsed by a shell); `$VISUAL`/`$EDITOR` (lost: those name terminal
    editors that cannot read a workspace file). With none set and no `code` on PATH, the file is
    written and the verb exits 1 naming the file, the program and the setting. The command is
    awaited, so a failure is reported; `code` hands off to the running app and returns at once.
  - **The base theme is a machine setting, `editor.theme`, unset by default.** _Alternative:_ always
    write `Gyokuro Dark`. _Lost_ because a theme that is not installed makes VS Code fall back with
    a warning, and a human's own theme is theirs. Unset, the window keeps the user's theme and the
    tint lies over it, which is how the accent files are meant to be used.
  - **A declared agent gets the file and its path, never a window** (the exploration's pick, and the
    intent). `--no-open` gives a human the same.
  - **A task with several worktrees** shows each, named by branch; **with none** it is refused,
    naming `ward worktree create` and the floor's window instead; **an outside worktree** is opened
    at its placement, the floor's link onto it, falling back to its recorded path when the link is
    missing, and left out when neither is on this machine.
  - **Close, rename, renumber**: a closed task's own window is removed and the floor's loses its
    folders; a rename or renumber moves both kinds of file into the new view before the old view is
    retired; a closed floor's files go with its view, by the retirement that already removes the
    view's links.
  - **The title** is `<emoji> f<N> <slug>` or `<emoji> <address> <slug>`, then VS Code's
    `${separator}${activeEditorShort}${dirty}`, so the window names its scope the way the floor's
    host and terminal titles do.
  - **The ground floor's root folder**: read-only as a whole (`files.readonlyInclude` on the root),
    with `floors/**` and `worktrees/**` excluded from that, so the work beneath stays writable;
    `floors`, `repos`, `worktrees` and `.ward` hidden from its explorer, search and watcher, since
    the window shows the worktrees and checkouts as folders of their own. _Alternative:_ list the
    record's directories one by one. _Lost_ because a new top-level directory would then be writable
    by default. _Cost:_ the exclude globs are relative and apply to every folder of the window, so a
    repository with a top-level `repos/` or `floors/` directory would have it hidden in the ground
    floor's window.
  - **The tint** (ruled: "the gyokuro accent files, same colors and attributes over a base", read by
    the attending as below). It is the **standard** variation's forty-six attributes, the bars and
    borders, not the enhanced one's tabs, selections and lists, since a tint over a base theme
    should leave the editor itself to the theme. Each accent paints those attributes from eight
    roles (bar, deep band, border, three inks, inactive ink, remote). Eight floor colors take the
    roles of their matching accent, copied once into `src/theme/editor-tint.ts`, and reproduce the
    accent file exactly (measured below). Brown has no accent, and gray and silver have none that
    reads as them (`black` and `white` keep other relations between their roles), so their roles are
    derived from the floor's swatch by the relations the colored accents keep: the deep band is the
    bar darkened by 30 percent, the inactive ink halfway to white, the border 35 percent toward
    white, the inks near-white or near-black tints, held at 4.5:1 or replaced by pure white or
    black.

    | Floor  | Swatch    | Window bar | From                                     |
    | ------ | --------- | ---------- | ---------------------------------------- |
    | blue   | `#005FD7` | `#0080FF`  | `blue-standard`                          |
    | green  | `#008700` | `#39FF14`  | `lime-standard`                          |
    | orange | `#FF8700` | `#FF6600`  | `orange-standard`                        |
    | purple | `#8700D7` | `#9D00FF`  | `purple-standard`                        |
    | yellow | `#FFD700` | `#FFFF00`  | `yellow-standard`                        |
    | teal   | `#00AFAF` | `#00CED1`  | `cyan-standard`                          |
    | red    | `#D70000` | `#DC143C`  | `red-standard`                           |
    | pink   | `#FF5FAF` | `#B83280`  | `pink-standard`, darker than the swatch  |
    | brown  | `#AF5F00` | `#AF5F00`  | derived; white ink (the tint fell short) |
    | gray   | `#585858` | `#585858`  | derived                                  |
    | silver | `#BCBCBC` | `#BCBCBC`  | derived                                  |

    Pink keeps the accent's own pink: the ruling asks for the accents' colors, and the swatch is for
    a terminal background behind ink. Deriving pink from the swatch instead is a one-row change in
    `TINT_SOURCES`.
- **Layout:** `src/theme/editor-tint.ts` is a leaf beside the palette: the eight-role tables, the
  attribute list and the derivation, testable without a workspace. `src/workspace/editor.ts` owns
  the window: what a scope holds, the file's path and bytes, whose file it is, and the refresh. The
  CLI resolves the argument, writes, and runs the command; the verbs that move work call the refresh
  after their disk half.
- **Mechanisms:** a folder inside the workspace is written relative to the file (`f1t1-feature`,
  `../../repos/demo`), one outside it absolute. Read-only is `files.readonlyInclude` with each
  checkout's absolute path and `/**`. The refresh lists `floors/*/*.code-workspace` carrying the
  marker, reads the record once, maps each name to its scope, renders, and writes only changed
  bytes; any error leaves that file as it was and never fails the verb that called it.
- **Measured and reasoned.** Measured here: the eight accent-sourced tints equal their
  `*-standard.jsonc` files key for key and in order (a scratch comparison against the gyokuro
  checkout, not part of the suite, which cannot read another repository); the derived inks'
  contrast; every file and launch the tests above assert, through a stub `code` on a private PATH;
  and a scratch workspace driven by hand through edit, worktree create, rename, task close and floor
  close. Reasoned from VS Code's documented behavior and not measured, since no window was opened:
  that an open window follows its rewritten workspace file, that workspace-level
  `workbench.colorCustomizations`, `workbench.colorTheme` and `window.title` apply from a
  `.code-workspace` file, that `files.readonlyInclude` and `files.readonlyExclude` accept absolute
  globs, and that the relative exclude globs apply per folder.
