# Contributing to Ward

How we build **in this repository** — the engineering qualities every contribution honors. These are
about _working on Ward well_; they are distinct from [`intent/`](intent/) (what Ward _is_) and from
[`AGENTS.md`](AGENTS.md) (the four-leg discipline). Where a rule can be **enforced by a tool**, it
is — fast automated feedback is the whole point.

## Opinionated, automated formatting and linting — on everything

The more fast, automated checks tell a contributor (human or agent) that an artifact is in the right
form, the faster artifacts _reach_ the right form and stay aligned, consistent, and high-quality
over time. So Ward is **deliberately opinionated** and pushes every check into tooling:

- **Markdown** is formatted by **dprint** and link-checked by **lychee**
  ([`dprint.json`](dprint.json), [`lychee.toml`](lychee.toml)).
- **Code** is held to the same bar: TypeScript is formatted **and** linted by **Biome**
  ([`biome.json`](biome.json)) and strictly typed (`tsc`, [`tsconfig.json`](tsconfig.json)). This
  closes the gap this file used to record ("only markdown is covered, because no code exists yet") —
  wired in by [`design/0001-dev-foundation/`](design/0001-dev-foundation/README.md), before
  significant code, exactly as mandated.
- **The CI workflows** are linted by **actionlint**. They are the files that run the gate — so they
  are held to the same bar as everything else.
- **One command each way** ([`mise.toml`](mise.toml)): run `mise run fmt` as you write (fixes code
  and markdown in place; it stops at a Biome error, before dprint, so fix that error and rerun or
  the Markdown stays unformatted) and `mise run check` before you push — the no-writes gate covering
  code **and** markdown (Biome + dprint + `tsc` + `bun test` + lychee + actionlint). CI runs the
  **same** gate as its three tiers — `mise run static`, `mise run test:fast`, `mise run test:live` —
  one job each, in parallel, on **ubuntu only**. Ward is developed on macOS and run on Linux, and
  both have to stay green: macOS is covered by your own `mise run check` on a Mac, since CI dropped
  its macOS jobs on 2026-12-29 (GitHub's macOS runners often never arrived, and pull requests waited
  on them). The `check (macos-latest)` status is a placeholder reported from Linux while the ruleset
  on main still requires that name. `check` is exactly those three tasks, so a green
  `mise run check` locally is the whole of what CI asks, and a red CI job names the one task to
  rerun. The tiers are below, under
  [Tests: three kinds, three tiers](#tests-three-kinds-three-tiers).
- **The toolchain is pinned.** `mise.toml` pins the tools (bun, dprint, lychee, actionlint);
  `bun.lock` pins the JS dependencies (Biome, TypeScript among them). `mise install` provisions
  everything, identically on a laptop and in CI. Optional sugar: with **direnv**, [`.envrc`](.envrc)
  puts the pinned toolchain on PATH the moment you enter the directory (`direnv allow` once).
- **So is the tmux the live tier proves.** `mise.toml`'s `[vars]` name one tmux release (with its
  libevent and utf8proc, each by sha256); `mise run tmux:pinned` builds it from source into
  `~/.cache/ward/tmux/<version>/`, and `mise run test:live` puts it first on PATH whenever it is
  there. CI builds it once per change to `mise.toml` and caches it, and the live tier refuses to run
  in CI against any other tmux. Ward itself still runs on any tmux from 3.2, and builds no fallback
  for a release between that floor and the pin
  ([ADR 0007](design/decisions/0007-tmux-floor-no-fallbacks.md)); the pin is what the gate proves,
  so that a runner image moving its tmux cannot turn a PR red. A nightly workflow
  ([`nightly.yml`](.github/workflows/nightly.yml)) runs the live tier against the Linux runner's own
  tmux instead, so drift away from the pin is seen without blocking anyone.
- **Pins are kept moving.** [`.github/dependabot.yml`](.github/dependabot.yml) opens weekly, grouped
  PRs for the two machine-updatable pinning homes — the GitHub Actions and the JS dependencies in
  `bun.lock`. The binaries in `mise.toml`, and the tmux pin, are outside Dependabot's reach and stay
  a deliberate hand-reviewed bump. Bumping tmux: change `tmux_version` and `tmux_sha256` in
  `mise.toml` (the sha256 of the release's `tmux-<version>.tar.gz`), run `mise run tmux:pinned` and
  `mise run test:live`, and push; CI's cache key is `mise.toml`'s hash, so it rebuilds.

- **Every tier gates.** The live tier is not advisory: a red live job blocks a PR exactly as a red
  type check does, on every PR.
- **Run the gate as it will run in CI.** Run it with `WARD_AGENT` unset
  (`env -u WARD_AGENT
  mise run check`): a session Ward launched carries it, and tests that drive
  `ward` read it. The same holds for a single file (`env -u WARD_AGENT mise x -- bun test FILE`). A
  fresh checkout or worktree needs `mise run deps` before any test. After a rebase, rerun the whole
  gate and push only on its success, joined so a failure stops the push:
  `env -u WARD_AGENT mise run check && git push --force-with-lease`.
- **Run one full gate at a time on a machine.** Two at once, from two worktrees, starve each other
  of time and pseudo-terminals and fail tests that pass alone. Look for another first
  (`ps -axo pid,etime,command | grep '[m]ise .*run check'`) and wait for it to finish; a low load
  average does not say that none is running.
- **Read a saved gate log through a filter.** `mise` prefixes each line with its task
  (`[test:fast]  2576 pass`) and the output may hold colour codes, so a pattern anchored to the
  start of the line matches nothing:

  ```sh
  sed $'s/\x1b\\[[0-9;]*m//g' LOG | grep -E '[0-9]+ (pass|fail|skip)$|\(fail\)'
  ```

  An empty result is not a pass. The gate's exit code is the verdict; the counts say what ran.
- **A cancelled CI job with no steps is not a test failure.** GitHub found no runner for it, though
  `gh pr checks` reports it as failed. `gh run view RUN --json jobs` gives each job's `conclusion`
  and `steps`; rerun such jobs with `gh run rerun RUN --failed` once the run has completed.

**Why so strict:** an automated check is feedback an agent gets in seconds, on every iteration; a
convention enforced only by review is feedback it gets late, inconsistently, or never. Strong
tooling is how quality compounds instead of eroding.

## Fast iteration, fast feedback

The test setup must make the **write → fail fast → fix → pass fast** loop tight, for both unit and
integration tests. A contributor should be able to write a test, watch it fail in seconds, change
the code, and watch it pass — without a slow build or a heavy harness in the way. This is a
**quality of the setup**, stated independently of any framework: whatever runner a build chooses,
rapid feedback is a selection criterion, not an afterthought.

## Tests: three kinds, three tiers

Ward's suite is a deliberate mixture of unit and integration tests. Most tests check Ward's own
logic and should run in milliseconds, so the suite stays a loop a contributor runs constantly; a
smaller tier does the whole thing for real — a real tmux, a real terminal, the real CLI process — to
prove that the pieces the fast tests take on trust actually meet. The cost model is measured, not
guessed: a spawned `ward` process costs on the order of 100 ms, a fresh workspace about the same and
half a dozen git processes, and a real-tmux case seconds, while an in-process call costs
microseconds. A suite that pays the expensive price by default gets slow, and a slow gate is a gate
people route around.

**The default: no real tmux, no spawned process, no fresh workspace** — unless that is what is under
test. Reach for each only when the thing you are verifying lives there:

- **A unit test** calls Ward's code in-process and checks what it decides: a parser, an argv
  builder, a derivation over records, a plan. It is the default for any new behavior. Where the code
  talks to tmux, git, the forge or a harness, the test hands it a fake (a scripted runner, a
  [`FakeHost`](test/agent/fake-host.ts), a fake `gh`) and asserts what Ward _asked for_ and what it
  did with the answer. A workspace a unit test needs is built in the cheapest form that is still
  real, and shared or reused where the cases do not write to it.
- **A CLI test** runs `ward` as a user does and checks the contract a caller sees: argument parsing,
  the exit code, stdout versus stderr, `--json` shapes, the wording of a refusal. Run the verb
  in-process wherever the case is about Ward's behavior; spawn a real process only where the process
  boundary is the point — the entry point itself, environment and terminal detection, signals, or a
  pipe — and keep at least one spawned case per such path, so in-process coverage elsewhere is
  backed by the real thing.
- **A live test** drives a real tmux on a private server, usually through a real pseudo-terminal,
  and checks what only the real program can show: that the argv Ward builds does what Ward assumed,
  and how tmux, a terminal and Ward behave together (attach, observe, switch-client, titles, a
  window that dies). It is the integration tier, and it is expensive and the most exposed to the
  outside world, so it is reserved.

**When a test earns the live tier.** A case belongs there when what it proves depends on tmux's real
behavior — an argv's effect rather than its spelling, an interaction between a client, a server and
a run — and no fake could be trusted to answer the same way. A case whose question is Ward's own
logic (what it decides given what tmux reported) is a unit test with a scripted runner, even if it
was first written against a real tmux. When a live case moves down a tier, the change says what it
still proves and which live case now proves the part it no longer does: nothing is dropped silently.

**The tiers, and how to run each.** The tiers are CI jobs and mise tasks; the kinds above map onto
them by what a file needs, and a file's name decides its tier:

| Tier   | Holds                                 | Run it with          | How it runs                                   |
| ------ | ------------------------------------- | -------------------- | --------------------------------------------- |
| static | lint, format, types, links, workflows | `mise run static`    | Biome, dprint, `tsc`, lychee, actionlint      |
| fast   | unit and CLI tests: every other file  | `mise run test:fast` | parallel, isolated workers                    |
| live   | files named `*-live.test.ts`          | `mise run test:live` | one file at a time, against the pinned tmux   |
| all    | everything above                      | `mise run check`     | what CI runs, and what to run before you push |

One file is quicker still: `mise x -- bun test test/path/to/file.test.ts`, or from outside the
checkout `mise --cd CHECKOUT x -- bun test …`. A bare `bun test` runs whichever Bun your shell
finds, which may not be the pinned one (the first line of output names the version), and
`bun --cwd CHECKOUT test` looks for a script named `test` and finds none. The fast tier must pass on
a machine with no tmux at all (its CI job installs none). The live tier needs the pinned tmux —
`mise run tmux:pinned` builds it once — and warns, locally, when it finds another;
`WARD_TMUX_PIN=native mise run test:live` runs it against whatever tmux you have. Live tests talk
only to a private server of their own and never to a human's tmux. The suites and their helpers are
mapped in [`test/README.md`](test/README.md).

## Tests: high assertion density, setup at the bottom

A test should be **readable top-down** — its first lines say _what_ is being verified, not _how_ it
is wired up:

- **Lead with the assertions / the cases.** Open the file with the dense statement of what is
  covered. Push fixtures, mocks, builders, and other boilerplate **below** the cases (or into
  helpers), so a reader grasps the _what_ before deciding whether they care about the _how_.
- **Prefer table-driven tests.** A table of `(input → expected)` cases is information-dense and
  cheap to extend — a new case is a new row, not a new function. The intent invariants are the
  model: a derived-status check is a tight list of `states → status` rows.

**Why:** you read a test to learn what it guarantees; dense-first, boilerplate-last makes that fast,
and table tests keep the density while staying easy to grow.

## Changes the gate pins

Some changes fail a test on purpose until the change says it meant them:

- **An installed default** (the root `AGENTS.md` template, the floor manifest, the `.ward` README,
  the catalog): append the outgoing default's sha256 to its history (`src/workspace/lineage.ts`,
  `FLOOR_AGENTS_MD_HISTORY` in `src/workspace/floor-manifest.ts`) and re-pin the current hash in
  `test/workspace/lineage.test.ts` or `test/workspace/floor-manifest.test.ts`. A workspace still
  carrying the old bytes would otherwise read as customized and stop upgrading. Both templates are
  exported from `src/workspace/templates.ts` (`AGENTS_MD`, `FLOOR_AGENTS_MD`); only the floor
  manifest's history lives in `floor-manifest.ts`. Hash the outgoing text from a copy of the file as
  it was (`git show HEAD:src/workspace/templates.ts > SCRATCH/templates.ts`, or `origin/main:`),
  imported by its absolute path in the recompute command below: never through `git stash`, whose
  list every worktree of the repository shares, so parallel builders can pop each other's work.
  Template prose is hand-wrapped at 100 columns and no formatter rewraps it (a few older lines run
  past): reflow only the sentences you changed, so sibling template changes do not conflict, and
  check the lines you added with `git diff -U0 src/workspace/templates.ts | grep -E '^\+.{101}'`.
  macOS `awk` counts bytes, so `awk 'length > 100'` also flags every line holding an em dash.
- **Two pull requests that both changed a template** (the root `AGENTS.md`, or the floor manifest
  and its `FLOOR_AGENTS_MD_HISTORY`) conflict on the lineage when the second is rebased.
  `ward worktree rebase` aborts on that conflict, so rebase in the worktree itself
  (`git fetch && git rebase origin/main`) and resolve it this way: keep both sides' template text;
  keep main's history, and append main's current pin to it as the entry for the era main's change
  ended; add your own "current since" comment after it; recompute the pin and change only the final
  pin in the test. `lineageOf` is local to the test and not an export, so recompute with the two
  imports, from the worktree's top:
  `bun -e "import {AGENTS_MD} from './src/workspace/templates.ts'; import {sha256OfText} from './src/workspace/lineage.ts'; console.log(sha256OfText(AGENTS_MD))"`
  (`FLOOR_AGENTS_MD` for the floor manifest). While `lineage.ts` still holds conflict markers that
  command cannot import it, so hash without it:
  `bun -e "import {AGENTS_MD} from './src/workspace/templates.ts'; console.log(new Bun.CryptoHasher('sha256').update(AGENTS_MD).digest('hex'))"`
  (from a scratch copy of main's `templates.ts` when that file is conflicted too, or for main's
  pin). When both sides appended the same outgoing hash, git keeps one copy and the conflict is only
  over the "current since" comment. Then check the rest of what both sides may have pinned: the
  format-guard entries, the convergence step counts and the schema. Run `mise run deps` after a
  rebase that moves `bun.lock`.
- **Any resolved conflict**: read `git diff origin/main -- FILE` for each file that conflicted,
  before `git rebase --continue` and as a step of its own. The gate checks Markdown's format and
  links, not its content: a file pasted into itself passes, and one has merged that way.
- **A record shape**: re-pin with `WARD_PIN_SHAPES=1 bun test test/store/format.test.ts`, after
  adding any new record type to `recordShapes()`. A raised format level is appended to
  `FORMAT_LEVELS` in `src/store/format.ts`.
- **A new CLI verb** is listed in `REFUSED` or `STILL_RUNS` in `test/cli/format-guard.test.ts`, and
  a verb that reads a new process global adds a step to `test/cli/parity.test.ts`.
- **A convergence step** changes the step counts the create and upgrade tests assert.
- **An argv builder or tmux format**: re-record the host transcripts with
  `WARD_RECORD_TMUX=1 bun test --preload ./test/live-tier.ts test/host/tmux-conformance-live.test.ts`
  (the pinned tmux first on PATH), and review the JSON diff. Append new format fields last.

Those pins are deliberate, and nothing else is pinned. **Everywhere else a test takes an expected
value from the code that produces it**, never from a literal: the format level from `FORMAT_LEVEL`
(or the level a feature needs from its constant, such as `CADENCE_FORMAT_LEVEL`, or from
`levelNeededBy`), the at-start command from `atStartCommandFor(handle)`, a timeout from its exported
constant. A composed value is spelled out once, in the test of the function that composes it, and
every other test asks that function. A literal there breaks whenever a sibling pull request moves
the value, which is how two pull requests that each pass alone turn main red together.

## Conventions in the code

- **The CLI runs in-process in tests**, so CLI code reads its process through `invocation()`
  (`readStdin()`, `stdinIsTTY`, `stdoutIsTTY`) and leaves through `exitWhenFlushed`, never through
  `Bun.stdin`, `process.stdout.isTTY` or `process.exit`. Per-invocation setup belongs in `answer()`,
  not at module top level. Pass `env` explicitly to `Bun.spawn`, `homeDir(env)` and `Bun.which`: Bun
  ignores a runtime change to `process.env` for them.
- **A module-level `const` below the CLI's top-level run, or below a `test.each` table, is in its
  temporal dead zone** when the run reads it. Declare it above, or inline it. An import cycle does
  the same at load: `src/store/types.ts` imports `agentSettingsSchema` from `src/agent/settings.ts`,
  so `settings.ts` cannot import anything that reaches `store/types.ts` (`src/host/host.ts`, say),
  and Bun fails with "Cannot access X before initialization".
- **Floor arguments** parse through `floorNumber()` and are resolved once (`resolveFloorArgs`), so a
  new floor option accepts slugs for free. A refusal that depends on the record is a `WardError`
  after parsing, not a parse failure, which would print the whole usage.
- **Paths come from their accessors.** A repository's checkout through `src/workspace/checkouts.ts`
  (`resolveCheckout`, `checkoutPath`), never by spelling `repos/<name>`; a worktree's directory from
  `worktreeDir(root, record)`, since its recorded path may be absolute.
- **Code that moves a task directory** rewrites `tasks[].dir` in every floor's reflections: the
  reflection cursor is the union of all of them.

## Markdown conventions (recap)

Hard-wrapped prose, relative cross-links kept live, numbered files for reading order — all enforced
by dprint + lychee. dprint pads a table's columns to their widest cell, so one wider cell rewrites
every row of the table, which buries the change and conflicts with any sibling that touches it: keep
a new cell in an `intent/` table within the column, or put the detail in the prose, and never drop
meaning to make it fit. See [`AGENTS.md`](AGENTS.md) → Conventions for the four-leg rules these sit
under.
