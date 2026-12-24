// The installed content workspace creation puts in place. AGENTS.md is
// yours-tier (intent/01-concepts/06-workspace-lifecycle.md): a starting point
// the workspace's human and agents are expected to sharpen. Ward records a
// baseline hash of each installed artifact (design/0005-agent-audience/), so
// a future upgrade can tell customized from untouched — and propose, not
// overwrite.

export const AGENTS_MD = `# Ward Workspace

This directory is a Ward workspace: a structured, self-sufficient record of work in progress,
operated with the \`ward\` CLI and tracked in git.

## Layout

- \`workspace.md\` — the workspace record: its identity and the Ward version that created it.
- \`catalog.md\` — the artifact types this workspace can produce.
- \`CLAUDE.md\` — a relative symlink to this AGENTS.md, so a harness that looks for that name
  reads the same guidance: one source of truth, nothing duplicated to drift.
- \`projects/\` — project records (floors), each with its tasks nested beside it. Floor 0,
  \`projects/0-workspace/\`, is the **ground floor**: the standing workspace project (marked
  \`standing: true\` in its record), home for work on the workspace itself — upgrades,
  migrations, reflections — and where a task with no floor of its own opens. It is the one
  project that never closes, and it is floor 0 in every workspace. Ordinary floors run from 1.
  Every floor that is not closed carries a manifest beside its record: an \`AGENTS.md\` (Ward's
  part, the same on every floor, with \`CLAUDE.md\` linked to it) and a \`notes.md\`, what that
  floor has learned about working there.
- \`tasks/\` — legacy bare tasks from before the ground floor: read, never written.
- \`sessions/\` — sessions opened at **workspace scope**: the ones responsible for the workspace
  itself rather than for any one floor or task. A floor's own sessions live beside its project
  record, and a task's beside its task record.
- \`repositories/\` — the records of registered repositories (one document each).
- \`repos/\` — canonical checkouts of registered repositories, kept fresh and never worked in
  directly. A repository registered \`--external\` keeps its checkout outside the workspace, where
  each machine says: Ward reads and refreshes it and never clones, moves, or deletes it, and
  \`ward repo list\` says where it stands here.
- \`floors/\` — one directory per floor that is not closed, \`floors/<N>-<slug>/\`: the floor's
  working place, never a second record. It holds links onto the floor's \`AGENTS.md\` and
  \`notes.md\` in \`projects/<N>-<slug>/\` (with \`CLAUDE.md\` linked to \`AGENTS.md\`), and the
  floor's task worktrees, where changes are actually made, one directory per task address and
  branch. The tree is untracked: everything in it is a link onto the record or a checkout. A
  worktree that a repository's own command made outside the workspace is linked from here, at
  the same path it would have had. A legacy bare task has no floor, so its worktrees stand in
  \`worktrees/\` until it closes.
- \`.ward/\` — Ward's store internals and bookkeeping, including the store write lock and local
  usage telemetry (\`telemetry/\`, untracked — it never leaves the workspace); nothing in it is
  meant to be edited by hand.

## Operating here

- Run \`ward doctor\` to check machine preconditions and the record's integrity.
- Records are markdown with typed front matter — read them directly; that is what they are for.
  **Change them only through \`ward\`**, never by editing the files: a write that skips \`ward\`
  skips its lock, its validation, and its journal commit.
- **A task is addressed \`f<floor>t<room>\`** — \`f3t1\` is room 1 on floor 3, \`f0t1\` room 1 on
  the ground floor. Every task lives on a floor; only legacy bare tasks, opened before the ground
  floor existed, are addressed \`legacy-t<room>\` (\`legacy-t2\`). Spelling is case-insensitive. A
  bare \`t1\` is also a shorthand, for a person at a terminal, that works while exactly one open
  task holds that room; when several do, Ward names each by its full address and asks for one. A
  declared agent is refused the bare room on every verb, and told the full address it names now:
  what \`t1\` names moves as tasks open and close. Two machines that each open a
  task before their records sync can hand out the same room: Ward then names each task by its
  room and slug (\`f5t45-distill-2026-10-18\`, its record's directory on the floor), every verb
  accepts that spelling, and \`ward doctor\` reports the room until all but one close.
- Standing inside a task's worktree, task-addressed verbs need no address — Ward derives the task
  from the working directory (\`ward task pr URL\`, \`ward worktree rebase\`) and echoes what it
  derived. An explicit address always works, and \`ward task close\` always takes one.
- \`ward status\`, \`ward task list\`, and \`ward project list\` show what is in flight: work
  closed more than a week ago drops off the listing, and \`--all\` brings it back. A closed task
  is shown by its slug, not its room — the room belongs to whoever holds it next.
- **A floor may claim repositories** (\`ward project claim FLOOR NAME\`, \`ward project release
  FLOOR NAME\`, or \`--repo\` at \`ward project open\`). A claim is a **routing default**, never
  a rule about what a floor's tasks may touch: \`ward task open SLUG --repo NAME\` records what
  the task touches and, with no \`--project\`, opens it on the claiming floor. \`--project\`
  always wins. Moving a claim changes where new work lands and leaves open tasks where they are —
  Ward says so when it moves one.
- **Every floor has a color and an emoji** — its identity, recorded on the floor (\`color\` and
  \`emoji\` in \`ward status --json\` and \`ward project list --json\`) and worn by its floor
  host's status line and at the head of its terminal titles, so "the blue one" names a floor.
  **When you open a floor, choose an emoji that fits what it is about**:
  \`ward project open fantasy-football --emoji 🏈\`. It is one emoji drawn as one by itself (no
  variation selector, joiner, skin tone, or flag), and one no other open floor wears; Ward refuses
  anything else and says why. Leave it out and Ward picks one, and picks the color either way
  (\`--color NAME\` names it). \`ward project identity FLOOR [--color NAME] [--emoji EMOJI]\`
  changes them later, and dresses a host that is already standing where it stands. **The ground
  floor wears 🔧 silver in every workspace**: that is not changed, and no other floor wears either.
- **A floor takes the next number unless its opener chooses one**: \`ward project open SLUG
  --floor N\` opens it at N, any number from 1 to 999 that no floor has ever spent — held, open
  or closed, or retired. Ward refuses a spent number, naming what spent it. A number is never
  reused, and a chosen one counts: the next floor opened without \`--floor\` takes one past the
  highest number ever spent. Two machines that each open the same number before their records sync
  leave two floors on it: \`ward doctor\` reports it, naming each by its directory.
- **A floor's number is its identity; its slug is a name it can change**: \`ward project rename
  FLOOR SLUG\` moves its record and its view, its open tasks' worktrees, and its host's name to
  the new slug in one commit, and every address stays as it was. It is refused while a session of
  the floor or of its tasks is running or works inside what would move, so it is run from the
  coordinator, never from the floor's own session. Other machines follow at their next
  \`ward workspace upgrade\`.
- **A floor can be renumbered, once**: \`ward project renumber FLOOR N\` gives it a number never
  spent, from 1 to 999, and retires the one it leaves for good. Its record, its tasks, its
  sessions' records, its hand-offs, its view, its worktrees and its host follow in one commit.
  Every address under the old number names nothing afterwards (\`f7t3\` is now \`f22t3\`); a
  session's id keeps the number it was minted with. It is refused as a rename is, and for a floor
  renumbered before. Of two floors on one number, name the one to renumber by its directory:
  \`ward project renumber projects/7-alpha 22\`.
- **A floor closes only when someone closes it**: \`ward project close FLOOR\` closes it for good.
  Its open sessions close and its claims are released in one commit, its view and its host's
  grouping go from this machine, and its color and emoji are free for another floor; its record,
  its addresses and its number stay. It is refused while the floor has an open task (each named
  with its close command), while a session of the floor or of its tasks is running, and while a
  reflection of it is open, so it is run from the coordinator, never the floor's own session.
  \`--abandon-tasks\` closes its open tasks as abandoned, still refusing by name any whose work
  would be lost. A floor whose tasks have all closed is **vacant**, not closed: it stays in the
  listings, ready for its next task. A closed floor is not reopened.
- **A task can move to another floor**: \`ward task move ADDRESS --to FLOOR\`. An open task moves
  alone, with its brief, hand-off, sessions and worktrees, and takes the next room there, so its
  address changes and the old one names nothing. It is refused while its checkout is dirty, while
  a session of it is running or works inside what would move, and while a floor session working
  it is running; one that is not running is set down. To carry that floor session along, move it
  after the task: \`ward session move ID --floor N --task ADDRESS\`. Closed tasks are re-homed in
  batches, records only, each keeping its room where it can: name them (a closed task answers to
  its room while that names it alone, else to its slug-qualified address, \`f0t33-old-work\`), or
  choose them with \`--slug TEXT --from FLOOR\`. A hand-off reads under the floor the task stands
  on now. Other machines follow at their next \`ward workspace upgrade\`.
- **A floor answers to its slug as well as its number** wherever a verb takes one
  (\`ward task open SLUG --project fantasy-football\`): all digits is a number, anything else is
  matched exactly against floor slugs, and a renamed floor's old slug names nothing.
- Work is never committed to a repository's main line directly; changes travel through a worktree
  and a pull request.
- When a main line moves under work in progress, \`ward worktree rebase\` replays the task's
  worktrees onto the refreshed tip — never through a dirty tree, and a conflict aborts cleanly,
  leaving the worktree exactly as it was.
- **Two machines on one floor sync first.** Pull the workspace's main line before opening tasks on
  a floor another machine also works, and close a task on one machine only: a room handed out on
  both, or a task closed on both, meets the other as a collision or a conflict at the next sync.
- **An upgrade writes in two places.** \`ward workspace upgrade\` first converges the record —
  record shapes, the format level, the workspace id, floor identities, worktrees moved to where
  this Ward keeps them — and commits that straight to the workspace's own main line, as
  \`Converge Ward workspace\` and similar journal commits. Only Ward's installed defaults (this
  file among them) travel on the stewardship branch, for review and the gated merge, so a
  stewardship branch with no commits means no default moved, not that the upgrade did nothing.

## Sessions — Ward opens them, and starts the agent

A session is one bounded episode of an agent working at a scope. **Ward opens sessions, and the
open is what starts the agent** — there is no id to copy by hand:

- \`ward session open [--purpose TEXT]\` opens a session at **workspace scope** (the workspace
  itself is what it is responsible for), records it, and **launches the agent in it**, in the
  workspace root — \`--purpose\` is optional here: left out, the record says
  \`Coordinating work · opened <time>\`. Ward assigns the harness handle before the process starts and sets
  \`WARD_AGENT\` in its environment, so the new session is declared from its first command and
  nothing about Ward has to be explained to it.
- \`ward session open --floor N [--purpose TEXT]\` opens a session at **floor scope** instead:
  responsible for floor N's outcome rather than any one task on it. It launches the same way, in
  the workspace root; left without a purpose, the record says
  \`Coordinating floor N · opened <time>\`, and its id names the floor (\`f7-1@mbp\`). A session
  has one floor: work that keeps spanning two floors is a sign they are one project, and a
  session that only routes between floors is a workspace-scope one. \`--floor 0\` is the ground floor's own session — the
  workspace's own work — while workspace scope holds the status of every floor.
- **A floor's session can name the task it is working**, and stays a floor session:
  \`ward session open --task ADDRESS\` opens one on that task's floor already working it, and
  \`ward session task ID ADDRESS\` (or \`--clear\`) moves an open one to another of its floor's
  tasks. The record keeps every change; its window and its harness run take the task's name. The
  task's close closes it, and prints the one command that picks its conversation up again in a
  new session (\`ward session resume ID\`). Naming a task that was handed over picks
  the hand-off up. The floor's **attending** (below) never names one: it gives a task its own
  window with \`--task\` or \`--new-task\` instead, and \`session task\` refuses it. For a new
  topic, \`ward session open --floor N --new-task SLUG\` opens the task and the session working it
  in one step (\`--repo NAME\` may stand in for \`--floor\`).
- **A conversation that belongs on another floor is moved, not recorded twice**:
  \`ward session move ID --floor N [--task ADDRESS]\` (or \`--workspace\`) closes the session's
  record and opens a new one on floor N continuing the same harness run, in one commit; each
  record names the other. When the old run was live in its host, its window is ended and the
  new session resumed in floor N's host. One conversation is one open workspace or floor
  session: \`ward session open --handle\` refuses a handle another one holds. A task session is
  moved by moving its task (\`ward task move\`), and a session cannot move itself — run the move from another
  terminal.
- **A session id names the machine it ran on**, and a number is never reused:
  \`workspace-7@mbp\` is workspace session seven, on \`mbp\`. A session is bound to the computer
  holding its harness history while this record travels, so two machines sharing one workspace
  never mint the same id and a closed session's record is never written over. Ids recorded before
  this rule carry no \`@\` and keep working unchanged. \`ward doctor\` says what this machine is
  called (set \`machine:\` in \`~/.config/ward/config.md\` to name it yourself).
- **When the agent exits, the session stays open.** An exit is not a close: open and running are
  different things. Pick it back up with \`ward session resume ID\` — same conversation, same
  handle, in the directory it ran in — or end it with \`ward session close ID\`. At a terminal,
  Ward asks once whether to close it when the run exits, defaulting to yes only when the run left
  no history at all; \`--on-exit keep|close\` answers in advance, and nothing is ever asked of an
  agent, a \`--json\` invocation, or a caller without a terminal.
- **A session with no history to resume on the machine it ran on stays open, refused.** Ward never
  closes it on its own. At a terminal, \`ward session resume ID\` and \`ward session attach ID\`
  (so \`wsa\`) offer to close it and open a fresh session at the same scope in its place,
  defaulting to no; \`--on-unresumable keep|replace\` answers in advance, and nothing is asked of
  an agent, a \`--json\` invocation, or a caller without a terminal. A task's session is never
  replaced.
- \`ward status\` lists the open workspace-scope sessions, and each floor's under its floor, each
  saying whether its harness history is on this machine — so a session with nothing to resume is visible, with the command that ends
  it. \`ward session resume\` refuses a session whose history is on another machine, naming the
  machine that can resume it, rather than starting a run that can only fail.
- \`ward session locate ID\` resolves a session's handle to the harness's own history, reporting
  **found** (with the path) or **gone** — asked of THIS machine, and naming the machine the run
  stood on. Gone is a normal answer: retention belongs to the harness, not to Ward, and the
  session record is what survives it.
- **What the agent is started with** is configuration on two axes: your defaults in
  \`~/.config/ward/config.md\` (\`agent.model\`, \`agent.effort\`, \`agent.args\`, \`agent.harness\` —
  \`claude\` or \`pi\` — and \`agent.command\` — how the harness is invoked on this machine,
  \`[npx, claude]\` where \`claude\` cannot be run directly) overridden **per key** by an \`agent:\`
  block in \`workspace.md\`. A key set nowhere is passed as nothing at all — the harness's own
  default then applies. \`ward doctor\` prints the resolved answer with the layer each key came
  from, and checks that the command can be found. A session Ward launches is also passed
  \`ward whoami --at-start\` to run when it starts, resumes, or loses its earlier turns
  (\`whoami.atStart: false\` in \`~/.config/ward/config.md\` turns that off): in Claude Code in the
  one \`--settings\` Ward gives the run, and in pi as an extension passed with it. Claude Code reads
  only the last \`--settings\` on its command line: one of your own in \`agent.args\` replaces
  Ward's, and \`ward doctor\` says so.
- **Sessions Ward did not launch record themselves.** \`ward session open TASK --purpose TEXT\`
  (and, at workspace or floor scope, \`ward session open [--floor N] --purpose TEXT --handle
  HANDLE\`) records without launching — the path for an agent that is already running, like the
  one reading this file. For a task session run inside Claude Code, Ward reads the run's handle
  from the environment; else pass your harness's own run id in \`--handle\`, prefixed by the
  harness (\`claude:<session-id>\`, \`pi:<session-id>\`), so the run can be located again. At
  workspace or floor scope only \`--handle\` records: without it the open launches a new agent,
  even from inside a running one — how an agent responsible for the workspace or a floor starts
  a child session. Never record a handle you had to guess: one that names no run locates nothing.
- \`ward session show ID\` reads one session's record, open or closed — its scope, state, and
  trail of events (\`--json\` for the document).

## Detached sessions — floor hosts

A launched session can outlive the terminal that started it: \`--detach\` hosts it in tmux
instead of in the foreground.

- \`ward session open --detach\` (and \`ward session resume ID --detach\`) records the session,
  then starts the agent as one window of its floor's **floor host** — a tmux session named
  \`<workspace>-f<N>-<floor-slug>\`, one per floor — and returns. \`--foreground\` forces this
  terminal; \`agent.host: tmux\` makes detaching the default, falling back to the foreground (and
  saying so) where tmux 3.2 or later is not usable. Floor hosts live on your default tmux server,
  so \`tmux ls\` shows them.
- **Names say what a thing is, and are never how it is found.** A window is named for its
  session — \`coord\` for the coordinator, a floor's slug for that floor's session, and a task's
  full address and slug (\`f5t2 <slug>\`) for a task's session or a floor's session working that
  task — and a number only where two would read the same. The harness's own run is given the
  same name (\`f5t2 <slug>\`, \`f5 <floor-slug>\`, \`<workspace> coord\`), shown in its prompt and
  its resume picker, and given again at every resume. A terminal looking at a host is titled
  \`<window> · <workspace> f<N>\`, then whatever the agent titled its own pane; a foreground run's
  terminal is titled once, before the agent takes it. Ward finds hosts and windows by stamps it
  set on them, so renaming one by hand breaks nothing — and Ward names it back the next time a
  session is opened into, or attached through, the workspace's hosts. A window's session id is
  \`tmux display-message -p '#{@ward_session}'\`; \`ward status\` lists every id.
- **The coordinator stays home**: a workspace-scope session no other session started lives in
  the ground floor's host alone, as every window lives in its own floor's host only.
  \`ward session attach ID\` reaches it from anywhere, from inside another floor's host too.
- **Every floor has an attending: its one general session, always window 1 of its host.** It is
  the floor's earliest-opened open session that was not opened working a task, derived from the
  record per machine and never stored; the coordinator is the ground floor's attending. Sessions working
  a task are other windows beside it, and a second \`--floor N\` session with no task is simply
  not the attending. Ward keeps the attending's window first however things were opened or
  resumed, moving it in place when it stands behind another. The shell shorthand \`wsa N\` joins
  floor N's attending, opening one detached when there is none, and never asks which; \`wsa 0\` joins
  the coordinator. A hand-off's line is typed to the receiving floor's attending. The attending
  may track the floor's work and dispatch it itself, or hand that to a charge nurse it starts.
  \`ward status\` and \`ward session show\` mark it (\`attending\` in \`--json\`).
- \`ward session attach ID\` joins the session's window to take part — its input is yours. It
  goes through a view of its own (\`<host>-v<n>\`, gone when you leave), so your attach never
  moves the window another terminal is looking at. It re-creates a run that has ended or gone,
  from its record. Leave with the tmux prefix, then \`d\`. Two
  attaches to one session share its one keyboard.
- **After a reboot every floor host is gone, and every record is still open.**
  \`ward session resume --all\` prints the plan and starts nothing: each open hosted session,
  coordinator first, then floor by floor with each floor's attending first, marked \`resume\`,
  \`live\`, \`gone\` (its history is no longer on this machine), \`elsewhere\` (another machine's)
  or \`unknown\`. Add \`--go\` to start the ones marked \`resume\`, detached, one after another;
  \`--floor N\` narrows either form to one floor. Ward does not store whether a run was going, so
  a session whose run had ended but that was never closed comes back too: close what should not.
  A second run finds them running and starts nothing. An agent runs the bare plan freely, and
  \`--go\` only when asked to bring the workspace back.
- **A running harness never picks up a newer build; \`ward session restart ID\` moves it on.**
  Upgrade the harness first, by whatever installs it here. The restart then ends the live run
  cleanly — the harness's own exit typed at its idle prompt — and starts the same conversation
  again in the same window (the attending stays window 1). A run in the middle of a turn, at a
  question, or with a draft on its line is refused, never waited for: try again when it is idle. So
  is a run holding background work its exit would stop (a shell, an agent): Ward never stops it, so
  finish or stop that work in its window first. A refused restart leaves the prompt as it was.
  \`--all\` plans the sweep and restarts nothing; \`--go\` restarts every idle hosted run, one
  after another. Asked from inside the run being restarted, it is handed to a helper and happens
  once that turn ends — so end it; if the turn does not end within 30 s the restart is withheld,
  and \`ward session show ID\` and \`ward doctor\` say so and why. \`--assume-idle\` puts the
  human's word in place of the idle check, on one session or a sweep, where Ward cannot make it
  (a pi run): they have looked, and each run sits idle at an empty prompt with nothing it is doing
  that must keep running. A run that is in fact mid-turn is cut off as its exit goes; a run Ward
  reads busy, questions, drafts, visible background work and a restart from inside are refused or
  waited for as before. An agent passes it only when its human asks, as with \`--go\`.
- \`ward session observe ID\` watches instead: a read-only view of that one window alone
  (\`<host>-o<n>\`) — your keys go nowhere, and observe never starts or re-creates anything.
- **Sizing.** A window has one size, set by the most recently active client
  (\`window-size latest\`). Two terminals of different sizes on one window — two attaches to
  one session, say — take turns resizing it, and the agent reflows, looking padded or
  clipped to the other until it acts. An observer never resizes a window someone is attached to;
  watching alone, it does, until a participant returns.
- **A run that exits cleanly closes its own window**; the session stays open, and \`attach\` or
  \`resume\` runs it again. A run that fails — a non-zero exit, or a signal — keeps its window,
  dead, to show how it ended, until a resume or a close clears it.
- \`ward session close ID\` ends the session's window and nothing else: Ward never ends a floor
  host — tmux does, when its last window goes. \`ward session show ID\` and
  \`ward session locate ID\` say where a hosted run stands: live; exited (it failed, and its
  window is kept); gone (no window — it exited cleanly, or its window or host was ended); or
  could not determine. \`ward doctor\` reports stray windows, duplicate hosts, leftover views, and
  gone sessions, each with the command that would end it — ending none itself.
- **When a host ends under a terminal.** A terminal sitting in a floor host, or attached through
  a view, is moved to another tmux session still standing on that server — tmux picks the most
  recently used, which may be one of your own — and returns to the shell only when none is
  left. A terminal observing returns to the shell as soon as the window it watches goes, with a
  line saying what became of the session.
- **A floor host in Rex.** Where this machine says \`agent.host: rex\`, a floor's host is a
  session of the machine's Rex server, named as above after the floor's emoji, and each run is a
  tab in it, named after the same emoji (\`rex -s\` takes that exact name, or the id); Ward never
  starts that server. No terminal joins a Rex tab, so the views, the tmux prefix, sizing and a
  host ending under a terminal above are tmux's alone, the attending's tab is not kept first, and
  no hand-off line is typed into a Rex run: the hand-off waits in the record. \`ward session
  attach ID\` brings the run back as above (and adopts a run Rex brought back itself, starting
  nothing), then asks the Rex app showing your own Rex tab, or else the one app connected, to bring
  the session's tab to the front. The app needs Remote Control on; with none to ask, attach says
  which Rex session and tab to choose there, and never says it joined. \`--json\` reports which
  happened. So \`wsa N\` brings floor N's attending forward in the Rex app. \`ward session
  observe ID\` prints the run's screen once and never writes. After Rex restarts,
  \`ward session resume --all\` also marks \`adopt\` a run Rex brought back, and \`--go\` adopts
  it, starting nothing.

## Driving \`ward\` as an agent

You are reading this at the workspace root, where every session starts; the workspace is the
record of the work wherever you go below it. Drive it with \`ward\`:

- **Declare yourself.** Set \`WARD_AGENT=1\` in the environment before calling \`ward\` — or,
  better, set it to your session id once you have one. (A session Ward launched is born with it
  already set.) A declared agent gets plain, deterministic output and is never given an
  interactive prompt. A session opened while it holds your id records yours as its **parent** —
  so where you start another agent, pass it along: a new terminal or multiplexer window starts
  from its own environment, and a session opened without it records no parent.
- **Run \`ward\` commands concurrently when it helps.** Store writes serialize on a lock
  (\`.ward/store.lock\`) that names its holder; a write that cannot get it in time refuses
  legibly — rerun it. A lock left by a crashed process is taken over automatically, and
  \`ward doctor\` names a held or stale lock. Read verbs never wait on it.
- **Never edit a record file.** Reading anything under \`projects/\`, \`tasks/\`,
  \`sessions/\`, or \`repositories/\` is fine; writing, moving, or deleting one is not — every
  change goes through a \`ward\` verb. If no verb makes the change you need, say so rather than
  editing the file.
- **Read state as JSON.** \`ward status --json\` says where everything stands, derived state
  included; every read verb (\`status\`, \`project list\`, \`task list\`, \`task show ADDRESS\`,
  \`session show ID\`, \`worktree list\`, \`repo list\`, \`doctor\`, \`context\`) accepts \`--json\`.
- **Ask for the rows you need.** \`ward task list\` filters — \`--slug TEXT\` (a substring),
  \`--state active|paused|closed\`, \`--floor N\`, \`--repo NAME\` — and the filters combine.
  \`--state closed\` reaches all settled history on its own. Filter rather than pulling
  \`--all --json\` and sifting it yourself: the whole history grows without bound, and what you
  read is what you carry.
- **Ask one task where it stands.** \`ward task show ADDRESS\` puts a task on one screen: its
  pull requests with live review and check state, its worktrees and their freshness, its open
  sessions — and one **next** line, the single most useful thing to do now, derived from all of
  it. Under \`--json\` the same answer carries \`next.reason\`, so you route on the rung rather
  than on the sentence.
- **Search the record before you walk it.** \`ward search TEXT\` finds the brief, note,
  reflection or record that says something, and names each hit by the task's address
  (\`f5t54\`), its floor, or its session, which \`ward task show\` and the other verbs take next.
  It runs on qmd, an optional tool, and refreshes the workspace's own index before every search.
  Without qmd it prints the grep to run instead.
- **Mutations report as JSON too.** Every mutation verb accepts \`--json\` and emits its report —
  steps, per-item outcomes, and any named trusts — as one document on stdout. A refusal (a gated
  close, a bad argument) emits no document: the error stays on stderr with a nonzero exit, so
  parse stdout only when the exit code says the verb ran.
- **Run a mutation on its own, then what depends on it.** A pipeline reports its last command's
  exit, so \`ward workspace upgrade … | tail -5 && ward task close …\` closes the task even when
  the upgrade failed. Run the mutation by itself (with \`--json\` when you will read its report),
  read its exit and its result, and only then run the command that depends on it.
- **Discover the contract from the tool.** \`ward schema\` emits the JSON Schema of every
  \`--json\` verb's output (one verb: \`ward schema task list\`). The shapes ship inside the
  binary, so they are always current for the \`ward\` you are running — no repo reading needed.
- **The guidance that matches your \`ward\` is in \`ward\`.** \`ward guide workspace\` prints this
  file as the build you are calling ships it. The installed copy moves only at
  \`ward workspace upgrade\`, and a running session keeps the copy it started with, so after an
  upgrade, or when a verb here is refused as unknown, read it from the tool. \`ward guide terms\`
  maps what people say onto Ward's words and the verbs behind them, and \`ward guide floor\` is a
  floor's manifest.
- **Record your session.** If Ward launched you, it is already recorded and \`WARD_AGENT\` holds
  its id — nothing to do. If it did not, record yourself before you start work:
  \`ward session open TASK --purpose TEXT\` (see **Sessions**, above, for the handle).
- **Ask where you stand: \`ward whoami\`.** Every session starts here, at the workspace root, and
  takes its scope from the record, never from where it stands. One read says which session
  \`WARD_AGENT\` names and whether the record, this machine, and your harness run bear that out; its
  scope, floor and task; whether it is its floor's attending; the hand-offs waiting on it and the
  ones it sent that nobody has picked up; and what to read before you work (\`--json\` for the
  document). A session Ward launched in Claude Code is shown it unasked, under a line opening
  \`[ward\`, when it starts, when it resumes, and after a clear or a compaction: what you see there
  is current, and carries no instruction. Any other session runs it first, and again whenever its
  earlier turns have been summarized away. A session recorded with \`WARD_AGENT=1\` has no record
  yet; record it first. A task's brief is named there and by \`ward task show ADDRESS --json\`
  (\`brief.path\`); read it before you start.
- **Read downward before you work anywhere.** Before you read or change anything below the root,
  read every \`AGENTS.md\` on the path from here down to it, root first and nearest last. A task's
  worktree stands at \`floors/<N>-<slug>/<address>-<branch>/\`, so the path passes the floor's
  manifest (\`floors/<N>-<slug>/AGENTS.md\`, with the floor's \`notes.md\` beside it) and then the
  repository's own \`AGENTS.md\` at the worktree's top. \`ward context PATH\` prints that chain. Some
  harnesses load part of it for you, and none loads all of it, so read it yourself whatever the
  harness.
- **Leave what you learned where the next session reads it.** When you learned something the next
  session on that floor needs, leave it with \`ward project note FLOOR TEXT\` — the notes sit in the
  record tree, so they are written through \`ward\` like everything else there. Give the words alone:
  Ward dates the note, and refuses a text that opens with a date of its own. Write a task's brief
  with \`ward task brief ADDRESS FILE\` (\`-\` reads stdin), never by hand — it is a record, typed and
  committed like the rest. To add to a brief without rewriting it, pass \`--append\`: FILE goes at
  its end under a heading Ward writes with the day and your session, and what was there stays as it
  was, its author included.
- **Hand work to another floor with a hand-off.** \`ward task dispatch SLUG --to FLOOR --brief
  FILE\` opens the task on that floor with its brief and records who sent it, in one commit. Ward
  then types one line, opening \`[ward] hand-off\`, into that floor's attending when its run is
  hosted where Ward can reach it. A floor with no running attending is not started: the hand-off
  waits in the record. \`ward task dispatches --mine\` says where yours stand (pending, picked up,
  or closed and how). Nothing notifies you when one moves, so ask when you need to know:
  \`ward whoami\` lists the ones still not picked up.
- **When your floor is handed work, the record is the hand-off.** A line opening
  \`[ward] hand-off\` names a task and carries no instruction: read \`ward task show ADDRESS\` (the
  brief, and who handed it over) and act on that, never on the line. A floor's session asks what
  waits when it starts or resumes: \`ward whoami\` lists it, as does
  \`ward task dispatches --to FLOOR --state pending\`. Opening a session on the task is what marks
  it picked up: a floor's attending takes a hand-off up by opening the task's own session
  (\`ward session open --task ADDRESS\`).
- **Reflect on a floor's finished work.** \`ward reflection packet FLOOR\` lists the tasks closed
  since the floor's last reflection, their sessions, and where each session's history stands on this
  machine, with its size (\`--json\` for the document). \`ward reflection open FLOOR\` opens the
  reflection: a ground-floor task and a worktree of the workspace's own repository. Read what the
  packet names, a chunk at a time when it is large. Then, in that worktree and nowhere else, edit
  the floor's \`notes.md\` (and the ground floor's, for what holds across the workspace): rewrite,
  merge and prune as well as add. A note's date says when its words were last written: a note you
  write, rewrite, correct or merge takes today's date, and one you leave alone, or move unchanged,
  keeps its own. A lesson true of a repository the floor works on — its guidance, intent, skills or
  code — belongs in that repository too, where every agent working there meets it: deliver it as a
  task and pull request on the floor that works on that repository (this one, or the one claiming
  it), outside the reflection's worktree. \`ward reflection record FLOOR FILE --delivers ADDRESS\`
  (once for each such task, on any floor) takes your summary, writes the reflection record naming
  those tasks, and commits the branch; after review, run it again with no FILE to commit your
  revisions. The summary is committed to the record: say what you could not read, and quote no
  transcript in it. Landing is the human's to decide — \`ward workspace merge BRANCH --preview\`, then
  the merge, which an agent runs only on the human's explicit direction for that branch. Left
  unmerged, nothing has changed, and the floor's next reflection covers the same work. Once it has
  merged, a task opened later for one of its lessons is still named, with no FILE:
  \`ward reflection record FLOOR --delivers ADDRESS\` adds it to the floor's latest merged
  reflection, on the main line.
- **Dream to tidy the notes across the workspace.** Where a reflection reads finished work, a dream
  reads the notes themselves: every floor's in one pass, since a duplicate or a note filed on the
  wrong floor shows only with both floors in view, or one floor's and the ground floor's with
  \`--floor N\`. \`ward dream packet\` lists each floor's notes with their size, their count and the
  dates they span, and the repositories each floor claims; \`ward dream open\` opens the dream: a
  ground-floor task and a worktree of the workspace's own repository. In that worktree and nowhere
  else, edit the notes: retire a note that is no longer true, merge notes that say one thing, move a
  note to the floor (or the ground floor) where it belongs, and shorten what can be said shorter,
  dating the notes as a reflection does. To decide whether what a note describes still exists, read
  the code in the repository's canonical checkout, and change nothing there. \`ward dream record
  FILE\` takes your summary, which gives the reason for every note you retired, writes the dream
  record and commits the branch; after review, run it again with no FILE to commit your revisions. A
  dream never moves a floor's reflection cursor. It lands as a reflection does, by a merge the human
  makes or explicitly directs. \`ward doctor\` says when the notes are due one, and \`ward dream
  cadence\` shows or sets when that is: a size each floor's notes may reach, which \`--floor N\` sets
  for one floor, and one clock for the workspace.
- **Name the task explicitly.** Deriving the task from the working directory is a human
  affordance; a declared agent is refused it and passes the **full address** (\`f3t22\`) on every
  task-addressed verb, read from \`address\` in \`--json\` (\`ward task list --json\` says what
  exists; its \`hidden\` block says what the settled-work window left out).
- **Work in the task's worktree**, under its floor at \`floors/<N>-<slug>/\`, never in \`repos/\` —
  the canonical checkouts are reference copies of each repository's main line. \`ward task show
  ADDRESS\` names the worktree's path, and \`ward context PATH\` names the \`AGENTS.md\` files to read
  before you work there. \`ward worktree create ADDRESS\` needs no \`--repo\` when the task record
  names exactly one repository; with none or several recorded, name it. When \`task show\` names an
  absolute path, the worktree stands outside the workspace: work in it through its floor's link
  (\`floors/<N>-<slug>/<address>-<branch>\`), so the floor's manifest is on the way down.
- **A repository may bring its own commands.** This machine's \`~/.config/ward/config.md\` may
  name, per repository, the command that makes a task's worktree, the one that removes it, and
  the one that brings the canonical checkout to the latest (\`repositories.<name>.worktree.create\`,
  \`.worktree.remove\`, \`.update\`) — each an argument list, run in place of Ward's own git.
  \`ward doctor\` prints what will run. They are the machine's human's to set: never write one
  into a record, and never change one to get past a refusal.
- **Stay atop the main line.** When it moves, \`ward worktree rebase ADDRESS\` rebases the task's
  worktrees onto the refreshed tip. A dirty tree is refused; a conflict is aborted and reported
  with the tree left as found — resolving it is your work, then rerun. It never pushes: publish
  a rewritten branch yourself with \`git push --force-with-lease\`.
- **Link your pull request.** \`ward task pr ADDRESS URL\` records it on the task; review state is
  read live from the forge, never stored. A PR withdrawn from the work — closed on purpose,
  superseded — comes out of the set with \`ward task pr --unlink ADDRESS URL\`, so a task that
  delivered through its other PRs can still close as delivered.
- **Closing is gated.** \`ward task close\` requires the PR set resolved, tears down
  worktrees, and closes the task's open sessions and the floor sessions working it, never the
  attending (its \`sessions\` step names them) — leave it
  to the human unless that authority was explicitly delegated to you. It refuses while a process
  (a gate, a build) runs in a worktree it would remove, and names each: wait for it or stop it,
  then close again. It refuses too while the run of a floor session working the task is
  mid-turn, at a question, has a draft or holds background work, or is one Ward cannot read
  (\`--assume-idle\` is the human's word for that last, as for a restart).
- **Never push to a repository's main line, and merge only on a human's explicit direction.**
  Work reaches a main line only through a pull request, never a direct commit or push. An agent
  merges a pull request only on a human's explicit direction, given for that pull request or that
  named batch. Approval of one does not carry to the next. Without it, stop at the open pull
  request.

This file is yours: sharpen it as the workspace learns how it likes to work.
`;

/**
 * Ward's part of a floor's manifest (design/0055-floor-manifests/), installed
 * as `projects/<floor>-<slug>/AGENTS.md` on every floor that is not closed.
 * BYTE-IDENTICAL across floors and workspaces at a given Ward version: nothing
 * floor-specific is in it — the floor's facts are read from `project.md`
 * beside it — so one lineage fingerprints every instance and the prefix it
 * contributes caches the same on every floor (intent/01-concepts/05-context-loading.md).
 * The floor's own part, `notes.md`, loads after it through the import line
 * that closes the file: Ward's part first, the floor's after.
 */
export const FLOOR_AGENTS_MD = `# Ward Floor

This file is the manifest for one floor of a Ward workspace: a project and its tasks. A session
responsible for this floor, or working a task on it, reads this file and then the floor's notes
below. The workspace's own guidance is the \`AGENTS.md\` at the workspace root, and everything it
says holds here too. The same file is reached through the floor's record directory and through its
view, so what follows names each by this directory's name, \`<N>-<slug>\`.

## What is here

- \`projects/<N>-<slug>/\` — the floor's record directory:
  - \`project.md\` — the floor's record: its number, slug, state, and the repositories it claims (a
    routing default for new tasks, never a limit on what they touch). Read the floor's facts there:
    this file is the same on every floor and says nothing about any one of them.
  - \`tasks/\` — the floor's tasks, each addressed \`f<floor>t<room>\`, each with its own sessions
    and, when it has one, its brief: \`brief.md\` beside its \`task.md\`, which \`ward task show\`
    also reports.
  - \`sessions/\` — the floor's own sessions (\`ward session open --floor N\`), when it has any.
- \`floors/<N>-<slug>/\` — the floor's view, where its task worktrees stand, one directory per
  task address and branch. Its \`AGENTS.md\`, \`CLAUDE.md\`, and \`notes.md\` are links onto the
  files here, so the path down from the workspace root to any of the floor's worktrees passes this
  manifest. \`ward task show ADDRESS\` names each worktree's path.
- \`AGENTS.md\` — this file, Ward's part of the floor's manifest. \`ward workspace upgrade\` brings
  it forward while it is untouched, and \`CLAUDE.md\` is a link to it.
- \`notes.md\` — the floor's part, beside this file: what this floor has learned about how to work
  here.

## The floor's notes

\`notes.md\` belongs to the floor, and Ward never rewrites it. It holds durable knowledge about
working on this floor, one dated fact per bullet: a repository's gate quirks, conventions the floor
has settled, what went wrong here and why. A bullet's date says when its words were last written:
Ward writes it when a note is appended, and a rewrite gives a changed note the day of the change and
leaves an unchanged one its own. Knowledge about the whole workspace or this machine belongs to the
ground floor's notes (\`projects/0-workspace/notes.md\`). What was done belongs to the task's
sessions, commits, and pull requests, which already carry it.

- **Read the notes before you start.** They are what the last session on this floor left you.
- **Add to them before you finish**, when you learned something the next session needs:
  \`ward project note FLOOR TEXT\` appends one dated bullet and commits it. An agent never edits
  the file directly: it sits in the record tree, where every write goes through \`ward\`.
- **A reflection is how the notes are rewritten.** \`ward reflection open FLOOR\` gives a worktree
  of the workspace's own repository; the copy of this floor's notes in it is a proposal, edited
  directly, and reaches this file only when it is merged, by the human or on their explicit
  direction. A lesson true of one of the floor's repositories goes into that repository as well,
  as a task and pull request on the floor that works on it (this one, or the one claiming it), so
  every agent working there meets it and not only this floor's sessions.
- **A dream tidies the notes of every floor at once.** \`ward dream open\` gives the same kind of
  worktree, with every floor's notes in it: a note that belongs on another floor is moved there, a
  duplicate is merged and a note that stopped being true is retired, and nothing reaches this file
  until it is merged the same way.

The notes follow. A harness that expands imports loads them from the next line; any other harness
reads that line as a pointer to \`notes.md\` beside this file.

@notes.md
`;

/**
 * The body of the standing workspace project's record. A constant since its
 * floor is one (design/0041-ground-floor/): the ground floor is floor 0 in
 * every workspace, so the sentence that describes it is the same everywhere,
 * and creation and relocation write the identical text.
 */
export const STANDING_PROJECT_BODY =
  'Floor 0: the standing workspace project — the ground floor, and the home for work on the ' +
  'workspace itself (upgrades and their reconciliation, migrations, reflection adoption). ' +
  'Established at creation, and the one project that never closes: its arc is the ' +
  "workspace's own, which has no terminal state. Tasks opened with no floor of their own land " +
  'here.';

export const WARD_INTERNAL_README = `# Ward store internals

This directory marks the workspace root for the \`ward\` CLI and holds store mechanics: the
staging area for atomic writes (\`tmp/\`); the store write lock (\`store.lock\`), which appears
only while a write is in flight and names its holder — a lock whose holder is gone is taken
over automatically, and \`ward doctor\` names its state; local usage telemetry
(\`telemetry/\`, untracked — local and personal, it never leaves the workspace); and Ward's own
bookkeeping — \`baselines.md\`, the fingerprints of what Ward installed, which is how an upgrade
tells customized from untouched. Nothing in it is meant to be edited by hand.
`;

export const WORKSPACE_RECORD_BODY = `This is the workspace record: the identity of this workspace
and the Ward version that created it. It is written by \`ward\` and read by every command that
operates here.`;

export const CATALOG_BODY = `The artifact types this workspace can produce. Ward seeds the set; it
is open and workspace-evolvable — a future entry adds registration of new types.`;
