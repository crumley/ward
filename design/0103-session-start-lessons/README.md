# 0103 — What a session is told when it starts

> An investigation of how a tool can orient an agent without a file in the project — a session-start
> statement computed per session, one verb that says where the caller stands, a guide read from the
> binary — measured against Claude Code and against what this system's sessions have actually got
> wrong. It decides what Ward adopts; entries 0104, 0105 and 0106 build it.
>
> **Status:** built — awaiting review · **Started:** 2026-11-29

Everything a Ward session knows about Ward it learns from `AGENTS.md`: one file, the same for every
session, installed at `ward workspace upgrade` and loaded once when a run starts. Three things
follow from that shape, and each has cost something. The file cannot say anything about _this_
session, so the facts a session most needs — which record it is, what waits on its floor — are
behind verbs the file asks it to remember to run. The file is as old as the last upgrade, so it can
describe a Ward older than the one on `PATH`. And a long session loses its earlier turns to
compaction, after which whatever it had worked out about itself is a summary.

A terminal multiplexer in use beside Ward takes a different route to the same end
([prior art](prior-art.md)): it has the agent's harness run one of its own commands at the start of
every session and puts the output in front of the agent. That is worth studying because it worked
where it was watched, and because the parts that did not work are as instructive as the ones that
did. This entry reads the technique, measures what the harness really does with it, checks each
lesson against a failure this system has on record, and settles what Ward takes. (Entry 0102 is
concurrent work on session restart; this investigation and its three builds take 0103 to 0106.)

## Serves intent

- [`intent/01-concepts/05-context-loading.md`](../../intent/01-concepts/05-context-loading.md) — a
  session's scope comes from its record and its guidance from the path it works along; this entry
  finds where a session is left to assemble the first of those by hand, and keeps what is added in
  the mutable tail, behind the stable prefix.
- [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md) — the
  tool describes itself: what the shell contract asks of the machine-readable shapes, this entry
  extends to the guidance and to the caller's own standing.
- [`intent/02-subsystems/03-agent-harness.md`](../../intent/02-subsystems/03-agent-harness.md) —
  whatever a harness can do at a session boundary stays behind the adapter, and nothing may depend
  on a harness being able to do it.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — **§12**:
  what is put in a context is priced, here in bytes. **§20**: what was not verified is said.
  **§19**: a harness-native technique is built beside a baseline that needs none.

## Scope

- **In:** the findings below — what the technique is, what was measured, what this system's record
  shows — and a decision per lesson: adopt, adapt, or decline, each with its reason. The builds are
  three entries, each its own change:
  - `0104-whoami/` — `ward whoami`, the baseline: one read that says where the caller stands.
  - `0105-guide/` — `ward guide`, the guidance and a terms table read from the build, and a
    top-level help listed by purpose.
  - `0106-whoami-at-start/` — a session Ward launches in Claude Code is shown `ward whoami` at its
    start, on resume, and after a clear or a compaction.
- **Deferred:** everything under _Left for the human_ below. Each item there names its options and
  the one this entry would take; none is built, because each either writes a file Ward does not own,
  changes a recorded shape, or is a matter of taste that a build should not settle by shipping. Safe
  to defer: every one of them is an addition to what 0104 to 0106 build, and none is needed for
  those to work.
- **Acceptance:**
  1. Every number under _What was measured_ is reproducible with the probe it names: real Claude
     Code 2.1.332 under a scratch configuration directory, a dummy key and a local stand-in for the
     API that keeps each request body.
  2. Each lesson under _The lessons_ carries a decision and the entry that builds it, or the reason
     it is not built.
  3. `env -u WARD_AGENT mise run check` is green (this entry is prose: links and formatting).

## Design

### The technique

A tool that wants an agent to know about it has three places to say so. A file in the project is
loaded by every harness and is the same for every session. A skill is loaded when the agent decides
the task calls for it. And a harness's session-start hook runs a command the tool names and gives
the agent what it printed, at the start of every session and again at the moments a session's
context is rebuilt. The third is the only one that can say something computed — about this session,
at this moment, by this version of the tool.

The multiplexer studied uses all three, with a clear division of labour: the hook's output is short
and is about _this_ session (its identifiers, how to pass them, a caveat that they are inherited and
unverified, the one command that verifies them, where the long guide is); the long guide is printed
by the binary, so it always matches the installed version; and one verb answers "where am I" with
verified facts. [`prior-art.md`](prior-art.md) has the details and the sizes.

### What was measured

On Claude Code 2.1.332, with a hook passed on the command line in `--settings`:

- **Can a hook be passed per launch?** Yes. `--settings` takes hooks as JSON, they fire beside the
  hooks in the user's own settings (both ran, the user's first), and no file is written.
- **Do two `--settings` flags combine?** No. Only the **last** one on the command line is read,
  whole: an earlier flag's hook did not fire when a later flag set an unrelated key, in either order
  of keys.
- **Which moments fire it?** Startup, `--resume`, `/clear` and `/compact`, each named in the hook's
  input as `source`. It fires after the folder-trust question is answered, never before.
- **Where does the output go?** Into a system-role message placed after the first user message,
  prefixed `SessionStart:<source> hook success:`. It is not in the system prompt, so the cached
  prefix is untouched.
- **After a compaction?** The earlier statement is summarized away with the rest, and the hook's
  fresh output is in the first request after it.
- **After a clear?** Fresh output, in a new conversation — and under a **new run id**: the harness's
  own session id changes, in the hook's input and in the environment of everything the run starts.
- **On resume?** The hook runs. Its output is added only when it differs from what the conversation
  already holds: an identical statement is not repeated; one that changed while the run was down is.
- **What does a start cost in time?** A trivial hook: nothing measurable (0.24 s with it, 0.20 to
  0.27 s without, in print mode). The start waits for the hook: a 3 s hook added 3 s. Interactively
  the prompt appears at once and the first message is held until the hook returns.
- **A command that is missing?** Exit 127. The agent is told nothing; the human sees a
  `hook failed … command not found` line in the transcript. Guarded with `2>/dev/null || true`,
  nothing is shown to anyone.
- **A command that exits non-zero?** Its standard output is discarded, the agent is told nothing,
  and the human sees the failure with the command's standard error.
- **A command that hangs?** Cancelled at the hook's own `timeout`, silently. With a 2 s timeout the
  start took 2.2 s.
- **A long output?** 19.5 KB was replaced by a pointer to a file and a preview. The channel is for a
  paragraph, not a document.
- **What does the hook's command see?** The run's environment — `WARD_AGENT` as Ward set it, the
  harness's own run id — and the run's working directory.
- **What does `ward whoami` cost at that point?** 0.14 to 0.18 s in a workspace of 377 tasks and 339
  session records. Its answer is 500 to 900 bytes: by the usual four bytes to a token, 125 to 225
  tokens. (Estimated from bytes; no tokenizer was run.)

Not measured, and said so: whether a compaction re-reads the project's guidance file (the scratch
setup never loaded one into a request, so there was nothing to watch change); an automatic
compaction, as against `/compact`; the `fork` source another tool's hook on the same machine matches
on. `claude -p --output-format stream-json --verbose` with a hook in `--settings` shows each hook's
outcome and is the command that would settle the first two.

The second harness Ward runs has no hooks. It offers two per-launch routes of its own, read from its
help and documentation and not exercised: `--append-system-prompt TEXT`, which is fixed for the life
of the process, and `--extension FILE`, whose `session_start` and `before_agent_start` events can
add a message to a run.

### What this system's record shows

Each lesson was held against what has gone wrong in a working workspace, because a technique that is
elegant and fixes nothing is context spent for decoration.

- **Hand-offs that waited unseen: recorded, more than once.** Two hand-offs to one floor waited
  through an afternoon ([0100](../0100-hand-off-waiting/README.md)); a floor's general session was
  not recognised as its attending, so hand-offs to it were typed to nobody
  ([0093](../0093-attending-by-opening/README.md)); a hand-off was not typed because the receiving
  run's screen was not at an input line, and the lesson written down afterwards was to ask for
  pending hand-offs at every start and resume. The guidance already asks for exactly that, and the
  asking is what gets skipped.
- **Identity taken on trust: recorded.** Agents that did not know their run id invented one, and
  session records carry a handle that names nothing ([0045](../0045-agent-record-reads/README.md));
  usage rows carry a task's address where a session id belongs; work was opened on the wrong floor
  and redone on the right one.
- **Scope lost to compaction: not recorded.** The one compaction loss on record is a harness's
  scheduled jobs disappearing, not a session forgetting its floor or task. A statement repeated
  after compaction is therefore insurance, not a fix for an observed failure, and is priced as such.
- **Guidance behind the tool: recorded.** A verb was on `PATH` eleven hours before the installed
  guidance named it, and once the guidance was upgraded every running session still held the old
  copy: a run reads it once, so bringing it forward means restarting the run
  ([0091](../0091-session-restart/README.md)).
- **Vocabulary: recorded.** One shorthand named five live tasks at once
  ([0036](../0036-floor-addressed-tasks/README.md)); a build used one persona's name for another's
  and was renamed before it merged; and the glossary's account of a room is not the one the CLI
  speaks (0105's intent feedback).
- **Help: thin.** A month of usage holds about thirty invocations that failed to parse out of three
  thousand, and eleven requests for help. Nothing on record shows an agent lost in `--help`.

### The lessons

- **One verb says where the caller stands, verified.** **Adopt.** `ward whoami`: the session, held
  against the record, the machine and the harness run; its floor, task and place on the floor;
  hand-offs waiting on it and sent by it; what to read. It replaces four reads the guidance asked
  for. _Built by 0104._
- **Say what was not verified, and name what verifies it.** **Adopt.** `whoami` reports each check
  as verified, a mismatch, or unverified with the reason. The session-start statement is `whoami`'s
  own answer, so it is verified when it is printed and needs no caveat of its own. _Built by 0104._
- **A statement computed per session, at its start.** **Adapt.** Ward passes it with the launch
  instead of installing it in the user's settings, so it appears in exactly the sessions Ward
  launched and nothing of the user's is edited. It is one line and `whoami`'s answer: no paragraph
  on what the tool can do, because `AGENTS.md` is already loaded. _Built by 0106._
- **Repeat it when the context is rebuilt.** **Adopt, as insurance.** The same hook fires after a
  compaction and a clear and on resume, where the harness repeats it only if it changed. No scope
  loss is on record to justify it; a hand-off that arrived while a run was down is, and resume now
  shows it. _Built by 0106._
- **A guide printed by the binary.** **Adapt.** `ward guide` prints the very text creation installs,
  so there is no second copy, and says how the installed copy stands. It is not a skill: see below.
  _Built by 0105._
- **A table from the human's words to the tool's.** **Adopt.** `ward guide terms`, each verb in it
  held against the command tree by test. _Built by 0105._
- **Help grouped by purpose.** **Adopt the grouping**, which costs nothing; keep the full usage
  block, which is the one place every verb's flags are listed in one call. _Built by 0105._
- **A skill beside the hook.** **Decline for now.** A skill is how a tool reaches an agent in a
  project that carries no file of its own. A Ward workspace always carries one, loaded before
  anything else, so a skill would be a second way to arrive at the same guidance, with trigger words
  to maintain.
- **A blocking `wait`.** **Decline as the mechanism.** A wake that lives in a blocked process is the
  realization the messaging contract rules out, because it does not survive a reboot. What a sender
  needs between turns is said at every session boundary instead: `whoami` lists the hand-offs it
  sent that nobody has picked up. A recorded wake remains unbuilt and is its own entry.
- **A standing instruction in the statement.** **Decline.** The studied hook asks the agent to do
  something unprompted while the guide beside it says to do it only when asked, and where it was
  watched the instruction was never carried out. Ward's statement states facts and names two verbs.
  An instruction belongs in the guidance, once. _Built by 0106._
- **Installing into the user's harness settings.** **Decline.** It edits a file Ward does not own,
  and it puts the statement in every session on the machine, including ones no terminal of the tool
  is in front of. Passing it per launch has neither cost. _Built by 0106._
- **Any other hook point.** **None earns its place.** A hook that refuses a hand edit of a record is
  settled the other way, on grounds this investigation does not touch: guidance reaches every
  harness, and a blocking hook stands between a human and their own files. The record shows two hand
  edits, each of which exposed a missing verb rather than a missing lock.

### What a session-start statement can say that the guidance cannot

Asked of each candidate: is it a fact about this session, and does stating it remove a step that is
skipped today?

- **Its session, scope, floor and task, and whether it is the attending** — yes and yes. They are
  one record's worth of facts that the guidance spends a paragraph teaching a session to fetch.
- **Hand-offs pending for its floor** — yes and yes; this is the step the record shows skipped.
- **Hand-offs it sent that nobody picked up** — yes. Nothing notifies a sender, and this is the
  cheapest honest substitute.
- **The path chain to read** — a fact about the session's task, cheap to state, with no skipped read
  on record. Included as one row because it names files rather than explaining them.
- **A diagnosis that concerns this session** — only the one that is cheap and specific: a restart
  that was withheld from it. The rest of `ward doctor` reads the forge and the host and is about the
  workspace, not the session.
- **How the installed guidance stands** — yes: an untouched older default is named, with the verb
  that prints the current text. It cannot say that the copy a running session _loaded_ is older than
  the file now on disk; nothing outside the run can see that.

### Cost, failure, and the way out

The statement stays under a kilobyte by construction: one line of lead, one row per fact that is
present, and no more than four hand-offs named in a row. A missing, slow or failing `ward` costs a
start nothing but the wait, bounded at five seconds: errors are discarded and the exit is forced
clean, which the measurements above show is the difference between silence and a failure line in the
human's transcript. It is turned off with one key in the global configuration, and `ward
doctor`
says whether it is on and what would defeat it.

### Left for the human

Each of these is a choice this entry does not make. The first option listed is what 0104 to 0106 do
today.

1. **Whether a launched session is shown anything by default.**
   [0029](../0029-launched-sessions/README.md) was built so that recording a run's id put nothing of
   Ward's in the agent's context; 0106 puts 125 to 225 tokens of orientation there. _On by default,
   one key turns it off_ (built) · _off by default_ · _not at all_. This entry takes the first:
   0029's concern was bookkeeping the agent gains nothing from, and this is the reverse.
2. **The names.** `ward whoami` follows the prevailing convention, as the shell contract allows for
   `doctor`. From the hospital: `ward badge` (who you are and which floor you are on) or
   `ward chart` for the verb; _the board_ (the assignment board read on coming on shift), _sign-in_
   or _shift report_ for what a session is shown at its start, which the code calls only "at start".
   `ward guide` could be `ward handbook`. This entry takes the plain names for the verbs and would
   call the statement _the board_.
3. **Sessions Ward did not launch.** _They run `ward whoami` because the guidance says to_ (built) ·
   _the workspace carries a harness settings file with the same hook, as an installed artifact_,
   which reaches every Claude Code session started in the workspace at the cost of one
   harness-specific file Ward installs and upgrades · _a line in the user's own settings_, which
   this entry would not do. It takes the first until a hand-started session is seen to need more.
4. **A `--settings` of the human's own in `agent.args`** replaces everything Ward passes, the title
   setting included, since only the last flag is read. _`ward doctor` warns_ (built) · _Ward merges
   the human's JSON into its own flag_ · _Ward writes one settings file per run_. The first, until
   someone is bitten.
5. **A clear changes the run id, and the record keeps the old one.** A later `ward session resume`
   brings back the conversation from before the clear. _`whoami` reports the mismatch_ (built) ·
   _the at-start command records the new handle_, which is a record write made from inside a harness
   hook and wants its own entry · _the guidance says not to clear a Ward session_. This entry would
   build the second next.
6. **Where the terms table lives.** _In `ward guide terms`, costing no context until asked for_
   (built) · _in `AGENTS.md`, always loaded_, about 1,100 tokens in every session. The first.
7. **The usage block at the top of `ward --help`.** _Kept above the grouped menu_ (built) ·
   _replaced by one line, with each verb's flags under `ward COMMAND --help`_. The first: it is the
   only single call that lists every verb's flags, and nothing on record shows it costing anyone.
8. **Turning the statement off for one workspace.** The key is global because the workspace record's
   `agent:` block is a recorded shape, and a key there needs a format level. _Global only_ (built) ·
   _a workspace key behind a new format level_. The first, until one workspace wants it.
9. **The second harness.** _Not passed anything; `ward doctor` says so_ (built) · _an extension file
   shipped with Ward and passed with `--extension`_. The second, once that harness is in daily use
   here.
10. **A recorded wake.** _Not built; `whoami` restates what a sender is waiting on_ · _a wake
    condition recorded with a hand-off and resolved by the verbs that already read it_, as the
    messaging contract describes. Its own entry.
