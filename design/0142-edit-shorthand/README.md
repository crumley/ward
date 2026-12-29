# 0142 — `we`: the edit shorthand

> `we` is `ward edit`, arguments and all: one more row in the shell catalog, so both
> `ward shell init fish` and `ward shell adopt fish` carry it, and `ward edit`'s scope argument now
> completes to the open floors and open task addresses, which `we` inherits by wrapping.
>
> **Status:** built — awaiting review · **Started:** 2026-12-23

[0141](../0141-edit-at-a-scope/README.md) built `ward edit [FLOOR|ADDRESS]` and deferred a shell
shorthand, reasoning that `ward edit 7` was already short and that the set grows from use. This
entry reverses that one deferral: opening a floor's or a task's window is a take-me-there move a
human makes at every task's open, like joining a session (`wsa`) or reading where things stand
(`ws`), and it is the only one of those still typed in full. 0141 is not superseded as a whole; its
deferral of a shell shorthand is, here.

## Serves intent

- [`human-shell`](../../intent/02-subsystems/07-human-shell.md): a mnemonic shorthand for a common
  operation, thin plumbing that ends in one `ward` verb; _supply nouns by recognition_ (the floor or
  task is completed from the record, never recalled); _churn must be deliverable_ (it lands in both
  installed forms, and doctor names it as not yet adopted). The intent leaves "the initial alias
  bindings" to implementation and lists no set, so a new member needs no intent change.

## Scope

- **In:**
  - The shorthand `we` in the catalog (`src/shell/shorthands.ts`): `command ward edit $argv`, and a
    completion that wraps `ward edit`. `we 7` opens floor 7's window, `we f7t23` that task's, and a
    bare `we` the task whose worktree the shell stands in, which `ward edit` already resolves for a
    human.
  - A suggester on `ward edit`'s `FLOOR|ADDRESS` argument: the open floors, by number and by slug,
    then the open tasks' full addresses, each with the cue its own verbs show.
  - `we N` beside `ward edit FLOOR|ADDRESS` in the editor row of `ward guide terms`, as `wsa N` sits
    in the attending's.
- **Deferred:**
  - _Other shells._ The layer is emitted for fish only (`SHELL_LAYERS`); `we` is a row in the one
    catalog, so a second shell's layer would carry it with the rest.
  - _A completion from anywhere._ The wrapped completion, like every suggester, reads the workspace
    underfoot (contract 3 in `src/cli/suggest.ts`), so `we <TAB>` outside a workspace offers
    nothing, while `we 7` there still resolves through the registry. Safe to defer: it is the
    behavior `wsa`, `wsr` and `wsc` already have, and a feed that reached the registry would answer
    differently from the verb's own completion.
- **Acceptance:**
  1. `bun test test/cli/shell.test.ts`: the emitted layer holds `we` and its wrapping completion,
     and `we`, `we 7` and `we f7t23 --no-open` forward their argv unchanged to `ward edit`, through
     fish against a recording stub.
  2. `bun test test/cli/shell-adopt.test.ts`: adopting `we` writes exactly its function and its
     completion, and doctor's not-adopted line names it.
  3. `bun test test/cli/completion.test.ts`: `ward edit <TAB>` offers the open floors, then the open
     tasks, never a closed one, filtered by the prefix.
  4. `env -u WARD_AGENT mise run check` is clean.

## Design

- **Decisions:** no ADR. Entry-local choices:
  - **`we`, two letters.** The set's pattern is `w` + noun initial + verb initial
    ([0059](../0059-session-shorthands/README.md): `wsa`, `wrr`). `ward edit` has no noun, so the
    name is `w` + the verb's initial, the rule [0062](../0062-status-shorthand/README.md) set for
    `ws`. _Alternative:_ `wed` (`w` + `ed`it), attractive as a word. _Lost_ because it breaks the
    noun-less rule `ws` already follows and costs a keystroke on the move made most. _Cost:_ `we` is
    an English word, so a human may already have a `we` of their own: adoption refuses to overwrite
    a `we.fish` without Ward's marker (`--force` replaces it), while a `we` program on `PATH` is
    shadowed by the function without a word.
  - **The completion wraps `ward edit`, and `ward edit` learns to complete.** _Alternative:_ a new
    `ward shell candidates scopes` feed, with `complete -c we -f -a '(ward shell candidates …)'`, as
    `wrcd` and `wwcd` do. Attractive because the feed's workspace ladder reaches the registry from
    outside a workspace. _Lost_ because `we` forwards to exactly one verb with exactly its argument,
    and the set's rule for such a shorthand is to wrap the verb so the menu is described once
    ([0022](../0022-shell-completion/README.md)); a feed would also leave `ward edit <TAB>` itself
    without a menu. _Cost:_ like `wsa`, `we` completes only once `ward completion fish` is
    installed, and offers nothing outside a workspace.
  - **The suggester is composed, not written.** `editScope()` yields `floorNumber('open')`'s
    suggestions, then `taskIdentity('ADDRESS')`'s, so `we` offers exactly what the floor and task
    verbs offer (both spellings of a floor; full addresses, slug-qualified where a room is held
    twice; never a closed task). It changes only what is offered: the argument still parses as the
    plain string `cmdEdit` reads. Floors first because the verb's usage names `FLOOR` first, and a
    typed `f` leaves only the tasks.
  - **Last in the catalog**, as 0062 placed `ws`: `FISH_SHORTHANDS` is the order both assemblies and
    doctor's not-adopted line present, and appending keeps every existing position.
  - **Doctor needs nothing more.** Its adoption check and drift report are table-driven over
    `FISH_SHORTHANDS`, so an adopted `we` reads current or changed like any other, and an unadopted
    one joins the one dim not-adopted line. The always-fresh layer's bytes change, so a human who
    sourced `ward shell init fish` into a file sees it stale until they re-emit it: that is the
    deliverable churn the intent asks for.
- **Layout:** one row in `src/shell/shorthands.ts`; one value parser in `src/cli/suggest.ts`, bound
  to `edit`'s argument in `src/cli/index.ts`. The two assemblies pick the row up with no change but
  their comment naming the wrapped set.
- **Mechanisms:** `command ward edit $argv`; `complete -c we -w 'ward edit'`. Measured here, in a
  scratch workspace with a private `HOME` and fish configuration: `ward shell adopt fish we` wrote
  `functions/we.fish` and `completions/we.fish`; with `ward completion fish` installed beside them,
  fish's `complete -C 'we '` offered `0`, `workspace`, `1`, `alpha` and `f1t1`, and `we f` offered
  `f1t1`; `we 1 --no-open` wrote floor 1's window file; doctor read the adopted file as matching. No
  editor was opened.
