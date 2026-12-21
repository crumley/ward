# 0137 — Rex host: the floor's emoji in Rex's names, and a measured tint

> A floor's Rex session and its runs' tabs wear the floor's emoji at the head of their names, as a
> tmux terminal's title does, and follow the floor's identity, slug and number in place; a tint of
> each terminal in the floor's color was measured and is not built.
>
> **Status:** built — awaiting review · **Started:** 2026-12-20

Every floor has a color and an emoji ([0060](../0060-floor-identity/README.md),
[0064](../0064-floor-identity-palette/README.md)). On tmux the floor host's status line wears both,
and the floor's emoji heads every terminal title, so floors are told apart at a glance. The Rex host
([0118](../0118-rex-host-first-slice/README.md), [0124](../0124-rex-host-in-the-record/README.md),
[0132](../0132-rex-host-attach-and-observe/README.md)) names a floor's Rex session
`<workspace>-f<N>-<slug>` and each run's tab for its session, and nothing in Rex shows the floor's
color or emoji. Rex has no per-session or per-tab color, icon or badge
([0117](../0117-hosts-beside-tmux/README.md), and again below): the only things Ward can set on a
session and a tab are their labels.

So the emoji goes into the labels, and the color was measured as a tint of each terminal's default
colors (`set_theme`, OSC 11), which this entry records and does not build.

## Serves intent

- [`intent/02-subsystems/05-visual-theming.md`](../../intent/02-subsystems/05-visual-theming.md) —
  the floor's per-instance glyph reaches the Rex surface, which cannot paint the accent: the case
  the slice already names ("any surface that cannot paint one (a name, a title)"), so no intent
  feedback is raised.
- [`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)
  — sessions stay grouped by floor and labelled as a human recognizes the work, and the recorded
  reference still maps to the run by its block, never by a name, so renaming breaks nothing.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — §20: each
  Rex fact below is marked measured, read or reasoned, and what a private server cannot show (an
  app) is listed with the steps that would measure it.

## Scope

- **In:**
  - **Names.** A floor's Rex session is labelled `<emoji> <workspace>-f<N>-<slug>`
    (`🏥 main-f7-ward-development`, the ground floor `🔧 main-f0-workspace`), and a run's tab
    `<emoji> <window name>` (`🏥 f7t17 rex-floor-identity`, `🏥 coord`), the emoji being the floor's
    whose group it stands in. A floor whose record carries no identity is named plain. A placement
    names a new group and a new tab this way from the start.
  - **Renaming in place.** The placement seam gains an optional `relabel`, which Rex implements: by
    id, it brings each of the workspace's groups to the name the records give its floor now, and
    each tab holding a run an open record binds to that run's name; a tab no record binds keeps its
    own. A group still kept under a floor number since retired is moved to the number its floor
    holds now (this machine's state, `rex/groups/`), then renamed.
  - **When.** Before every Rex placement (`session open`, `resume`, an attach that re-creates), on
    `session attach` of a Rex-hosted run (before its whereabouts are read), and after
    `project identity`, `project rename`, `project renumber`, `task move`, `session task` and
    `workspace upgrade`. Each reports what it renamed as it does for tmux; `project identity`
    reports the Rex group among the hosts dressed.
  - **Names an older Ward left.** Nothing is found by name, so a plain-named group and tab are found
    as before and renamed forward at the next of those verbs; no migration step. Doctor's survey,
    which also looks for groups wearing a floor's name, matches that name plain or after any one
    emoji.
  - **Guidance.** The installed `AGENTS.md`'s _A floor host in Rex_ bullet says the Rex session and
    its tabs are named after the floor's emoji, and that `rex -s` takes that exact name or the id. A
    lineage pin.
- **Deferred:**
  - **The tint.** Measured below, not built: whether it can show at all under the app is not
    measurable without one, and the measured behaviour makes it costly (_Recommendation_). Safe to
    defer because the emoji already tells floors apart, and nothing the tint would need is recorded.
  - **Two floor sessions told apart by one ordinal.** After a renumber a floor's older session keeps
    its id's number (`f7-1@m`) and a new one takes `f60-1@m`, so both tabs read `delta 1`. This is
    `distinguish`'s (0061), the same on tmux, and only a label: safe to defer, worth its own task.
  - **What the Rex app shows** (a tab's label or its terminal's title, the sidebar, a tab seen
    outside its session): no app connects to a private server. The steps are under _Not measured_.
    Each can change whether the tab emoji is worth its two cells, never how a run is found.
- **Acceptance:**
  1. `env -u WARD_AGENT -u REX_SERVER -u REX_BLOCK -u REX_SESSION -u TMUX caffeinate -is mise run
     check`
     exits 0.
  2. `bun test test/host/rex-scripted.test.ts`: the `relabel` scenario plays back (an older Ward's
     plain group and tab renamed, asked again renames nothing, surveyed by the plain name from a
     machine that never named it, a placement wearing the emoji, an identity change, a renumber
     moving the group to the new number where the next placement finds it, a hand-made window left
     as it is); the names; a machine that never placed into Rex asks it nothing; no server is
     nothing; a group Rex no longer holds is left; a renumber onto a floor already bound here is
     refused, saying so.
  3. `bun test test/agent/rex-placement.test.ts`: placement first hands Rex every floor's naming and
     the runs the open records bind; a closed session's run is not handed; the merges of two hosts'
     answers.
  4. Where Rex is installed, each alone with the Rex variables unset:
     `bun test --preload ./test/live-tier.ts test/host/rex-conformance-live.test.ts` (the
     transcripts re-record equal), and `test/cli/rex-session-live.test.ts`, whose third case drives
     the whole of it through the CLI against a private server: the dressed names at open; names
     reset by hand to an older Ward's plain ones still found, doctor naming no stray, an attach
     naming them forward; `project identity`, `project rename` and `project renumber` each carrying
     the group and tab, the next run placed in the same Rex session under the new number.

## Design

### Decisions

- **The emoji heads the Rex session's own label.** The alternative was tmux's rule
  ([0061](../0061-host-names-and-titles/README.md)): keep the group's name plain, since it is the
  one name a human types (`tmux attach -t`). It was attractive because
  `rex -s main-f7-ward-development` would keep working. It lost because the Rex session's label is
  the one thing the app shows to choose between floors, with no title of Ward's beside it to carry
  the emoji instead; and no Ward command needs the name typed: every command Ward prints addresses
  Rex by id (`rex window close --session session:… window:…`), and Rex resolves `-s` by the exact
  label or the full id only (measured), so a person typing it needed the exact label already. The
  cost: `rex -s main-f7-ward-development` no longer finds the session; `rex ls` shows its label to
  paste, or its id. A trailing emoji (`main-f7-ward-development 🏥`) was considered and lost for the
  same exact-match reason, and because the head is where tmux's title puts it.
- **A tab wears its group's emoji too.** The alternative was a plain tab, as a tmux window's name
  is. It was attractive as shorter, and because every tab in one Rex session would repeat one emoji.
  It lost because a tab's label plays the part of a tmux terminal's title, which leads with the
  floor's emoji (0064), and Rex keeps the label apart from the title a program sets (measured:
  Claude Code's `✳ …` title does not replace it), so the label is the only per-tab text Ward has.
  The cost: two cells a tab, and a run of another floor placed in this group reads `🏥 🌊f5t2 slug`,
  as its tmux title does.
- **Rename in place, by id, and name back.** The alternative was naming only what is created from
  now on. It lost because the groups and tabs already standing would keep plain names until each
  floor's last run ended, and no step a person runs should be needed. The cost, as on tmux: a Rex
  session or tab renamed by hand is renamed back at the next placement or attach.
- **Only verbs that act rename; reads never do.** `status`, `session show`, `doctor` and `observe`
  read names as they stand, as 0131 keeps every read from writing. The cost: a group an older Ward
  named reads plain in `session show` until the next placement or attach.
- **A renumber moves the group's binding to the floor's new number.** The alternative was to let the
  next placement on the new number open a new Rex session. It lost because the floor's kept windows
  would stay in a session named for a number nobody uses, and the floor would have two. The cost:
  when both numbers are already bound here (a collision two machines made), the group stays where it
  is and the verb says so; nothing is merged.
- **Survey matches the name plain or after any one emoji.** So doctor still finds a group an older
  Ward named, or one whose machine state was lost, and one whose floor's emoji changed while nothing
  relabelled it. The cost: a session someone else labels `🐱 main-f7-ward-development` is surveyed
  as this workspace's, as one labelled plain already was.
- **No format level.** Nothing in the record changes; names stay presentation, derived per call.

### Layout

- `src/host/host.ts`: `relabel` on the placement seam, `RelabelRequest` and `Relabelled`.
- `src/host/rex.ts`: `groupLabel`, `tabLabel`, `wearsName`, the rename argv, the dressed placement
  and `relabel`.
- `src/agent/naming.ts`: `relabelHosted` builds the request from the records (every floor's naming,
  the retired numbers, the open runs' bindings); `withRelabelled`, `dressedBy` and `bothDressed`
  fold Rex's answer into what the tmux refresh reports.
- The callers: `src/agent/host.ts` (placement), `src/agent/attach.ts`,
  `src/workspace/floor-move.ts`, `src/workspace/task-move.ts`, `src/cli/index.ts` (identity,
  upgrade, session task); `src/workspace/templates.ts` with its lineage.

### Mechanisms

- **Relabel** asks Rex nothing on a machine whose state names no group of the workspace and whose
  records bind no Rex run. Otherwise: `whoami`; each group this machine placed into, restamped when
  its floor was renumbered; `window ls` of each (its label, its tabs and their blocks);
  `block
  inspect` for any bound block in none of them, adding its group; then `session rename` and
  `window rename` where a name differs, and the state's binding brought to the name worn.

### Measured

On Rex 1.0.1 (API revision 31), the newest the public documentation names no later version of, on a
private server started from an empty environment with every call naming it (`-S`,
`--autostart=false`):

- **Labels.** A session's and a window's label take an emoji and keep it across a server restart.
  `rex new LABEL` does not refuse a label another session wears. `-s` resolves a session by its
  exact label or its full id: not by the label without its emoji, nor the emoji alone, nor an id's
  prefix (`session target … not found`). `session rename ID LABEL` and
  `window rename --session S W LABEL` exit 0 with no output, and 3 for an id Rex does not hold. A
  window's label is not its terminal's title: a program's OSC 2 changes `block call title` and
  leaves the label. Blocks carry labels too (`session.set_block_label`, `shell` by default).
- **Nothing else marks a session or tab.** `rex api list` offers labels for sessions, windows and
  blocks, and an icon only for a configured host (another server); no color, icon or badge for a
  session or tab. Program status (OSC 7501) is the run's own report, which restart reads to decide
  whether a run is busy (0091, 0128), so Ward writing one would corrupt it; a bell and a desktop
  notification are events, not marks.
- **`set_theme`** takes `background`, `foreground`, `cursor` (each `#RRGGBB`), `palette` (a list of
  `index=#RRGGBB`) and `scheme` (`light` or `dark`; empty, it is read from the background's
  brightness). Each call replaces the whole set: a field left out returns to Rex's built-in color,
  and `{}` clears them all. It "applies at once if the caller owns the block or no client does, and
  otherwise when the caller becomes the owner" (`api describe`). Read back from inside the terminal:
  before any theme, it answers no OSC 10 or 11 query at all (the app draws its own defaults); after
  one, it answers the set colors, and a color-scheme query (`CSI ? 996 n`) answers dark or light to
  match. `rex capture --format=html` carries no default colors, and `--format=vt` with
  `extra_palette` carries the 256-color palette only.
- **What keeps a theme.** It survives the program exiting and another starting in the same terminal,
  a full-screen program on the alternate screen (which reads the theme's colors), the terminal's
  `reset` method and a program's RIS (`ESC c`). It does not survive a server restart: the restored
  terminal answers no default colors again.
- **OSC 10, 11 and 4 from a program** change the same defaults at once, as a layer over the theme:
  they outlast the program, a later `set_theme` and RIS, until OSC 110, 111 or 104 put the theme's
  colors back; they do not survive a server restart either.
- **Ownership** could not be held from the CLI: `session.own_block` from a one-shot call is released
  when the call disconnects, and from a `rex do` script it returned no owner. So whether a theme set
  while an app owns the block waits, applies or is overwritten by the app's own was not measured.
- **The names, live** (`test/cli/rex-session-live.test.ts`, third case): as _Acceptance_ 4 says.

### Not measured

Each needs the Rex app, which a private server never has. A small script that acts only on the
terminal it runs in (its own `$REX_BLOCK`) tints it with OSC 11 at 12% and 25% of a floor's color
over the background, waits for Enter and restores it with OSC 111; then, asked first and only when
no theme was set on that terminal before, does the same with `set_theme` on its own block and
restores it with `set_theme {}`. Run by hand in a tab of the real app, it answers:

1. Whether a tab's text shows its label or its terminal's title, and where the Rex session's label
   is shown (sidebar, picker, window title): whether the tab emoji is worth its two cells.
2. Whether OSC 11 tints the whole tab, or only cells drawn after it.
3. Whether `set_theme` from the CLI applies while the app shows the tab, or waits for an owner it
   will never be; and whether the app's own theme is pushed with `set_theme` (the terminal then
   answers its background before the script changes anything).
4. Whether 12% of a floor's color reads as that floor in a dark and a light theme, and whether any
   of the sample lines (dim text, bright black, gray 244) stops being legible.

### Recommendation

Do not tint, for now. The emoji carries the floor in the one place the app lists floors. A tint
would need Ward to apply it at every placement and again after every server restart (neither the
theme nor an OSC override survives one); it replaces default colors the app draws for itself,
against a background Ward cannot read (no theme answers no OSC 11), so a fixed blend can land on an
unreadable dim or gray in one of the light and dark themes; it changes what programs read as the
terminal's scheme, so a harness that picks its own light or dark palette from OSC 11 or
`CSI ? 996 n` could switch palettes; and `set_theme` may never apply under an app that owns the
block. If the trial shows OSC 11 tints cleanly under the app at a low blend in both themes, the
cheapest place is the run's own start (OSC 11 written into the terminal before the harness, by a
wrapper in the launch argv), re-applied on adoption after a restart; `set_theme` only if step 3
shows it applies under an owning app.
