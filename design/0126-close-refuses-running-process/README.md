# 0126 — A close refuses while a process runs in its worktree

> `ward task close` reads this machine's processes before it removes anything and refuses while any
> stands in a worktree it would remove, naming each; Ward never stops a process itself.
>
> **Status:** built — awaiting review · **Started:** 2026-12-14

A task close tears its worktrees down ([0004](../0004-work-spine/README.md)). Its gates so far ask
what the worktree holds — uncommitted changes, commits that never reached a pull request, a merge
that never reached the main line ([0012](../0012-close-gate-reachability/README.md)) — and never
whether anything is using it. A close run while a test gate was still running in a task's worktree
removed the files under that gate, and every remaining test failed with "Module not found": the gate
reported failures that were not the work's, and the run it stood for was lost. Nothing in the record
says a process is running there, so the close has to ask the machine.

This entry adds that question as one more gate, checked with the others before anything mutates: a
process standing in a worktree the close would remove refuses the close, whatever the outcome. The
refusal names each process, and the caller decides whether to wait for it or stop it.

## Serves intent

- [`intent/01-concepts/03-work-lifecycle.md`](../../intent/01-concepts/03-work-lifecycle.md) —
  _Completion_, steps 4 and 5: the close stays the moment the worktree is torn down, and the
  teardown waits for any run still using it, so cleanup never fails work that is still in flight.
  The slice does not yet name this gate: [IF-001](intent-feedback.md#if-001).
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md) — §6: a
  refused close changes nothing, so rerunning it once the process has ended closes exactly what the
  first attempt would have; §20: when the machine's processes cannot be read, the close says so and
  proceeds rather than guessing either way.

## Scope

- **In:**
  - The gate. Before the store lock is taken, every worktree the close would remove on this machine
    (one whose directory exists here) is checked against one read of the machine's process table. A
    process counts when its working directory is the worktree or beneath it, or when its command
    line names the worktree or a path beneath it as a whole word. Any counted process refuses the
    close with a message that names, for each, its pid, its command line shortened to one line, the
    worktree, and which of the two ways it was found; and it says to wait for the process or stop
    it, then rerun. The refusal is checked with the other gates, so no session is closed, no window
    ended and no record written.
  - The caller is not counted. The asking process and its ancestors (the shell the close was typed
    in, the harness that ran it, a terminal multiplexer above them) are left standing in a removed
    directory, and the close's `processes` step says so with their pids. A child of the caller is
    not the caller: a gate started from the same harness is what the close waits for.
  - An unreadable table: the `processes` step reads
    `could not check for running processes — <reason>`, and the close proceeds.
  - A `processes` step in every close that removes a worktree here:
    `none running in the
    worktrees`, the caller left standing, or the unreadable reason. A
    refusal emits no `--json` document, as every refused close.
  - The workspace `AGENTS.md` template's _Closing is gated_ bullet names the refusal, with the
    lineage bookkeeping that keeps the outgoing text recognizable.
- **Deferred:**
  - **An override flag.** Safe to defer because the refusal is lifted by the one act it asks for:
    once the process ends, the same close goes through unchanged. A flag that removes a worktree
    under a running process would be the one way to recreate the failure this entry prevents, so it
    waits until a case shows that waiting or stopping the process is not enough.
  - **A doctor finding for a machine that cannot list its processes.** §20 asks the diagnostic
    surface to name a degraded capability's break. Safe to defer because the close's own step
    already carries the precise reason (lsof not found, /proc unreadable), at the one moment the
    answer matters, and the platforms Ward runs on ship the means (/proc on Linux, lsof in macOS's
    base system), so the degraded path is not one anyone is expected to stand on.
  - **Open files.** A process holding a file inside the worktree open, from a working directory
    elsewhere and without naming it on its command line, is not counted. Safe to defer because
    listing every open file under a worktree means walking it (`lsof +D`), which takes seconds on a
    worktree with installed dependencies, while the runs that matter (gates, builds, test runners,
    editors opened on a path) stand in the worktree or name it.
  - **Re-checking under the lock.** A process started between the gate and the removal is not seen.
    Safe to defer because every other close gate has the same shape (checked before the lock, so a
    refusal never holds the store), and the window is the length of one close.
- **Acceptance:**
  1. `bun test test/workspace/occupants.test.ts`: the decision over a table (working directory,
     command line, a sibling worktree sharing a prefix, the caller's ancestry, the table's own
     helpers, several worktrees) and both readers' parsers, including a fabricated /proc tree.
  2. `bun test test/workspace/close-occupied.test.ts`, against this machine's real processes: a
     process standing in the worktree, and one naming it on its command line, each refuse the close
     with the task, its session and its worktree unchanged, and the close goes through once the
     process has ended; the CLI refusal names the pid on stderr with exit 1 and an empty stdout; the
     caller standing in the worktree is named in the step and the close proceeds; an unreadable
     table is said and the close proceeds.
  3. `bun test test/workspace/lineage.test.ts`: the template's new text is the current default, and
     the outgoing one is in its history.
  4. `env -u WARD_AGENT mise run check` exits 0.

## Design

- **Decisions:**
  - **Refuse, never stop.** Ward never signals the process. Stopping it was the attractive
    alternative, since it makes every close succeed; it lost because the process is someone's run (a
    gate whose result is wanted, an editor with unsaved text), and which of them may be stopped is
    the caller's to decide. The cost is a second command after the process ends.
  - **The caller's ancestry is excluded and named, not counted.** Counting it was the alternative,
    attractive because it is uniform; it lost because a human who closes a task from a shell
    standing in its worktree could then never close it without first leaving, and an agent's harness
    runs the close from a shell standing wherever its last command left it. The cost is that the
    caller's own shell is left in a directory that no longer exists, which the step says and the
    next `cd` mends.
  - **Every visible process counts, an idle shell included.** Exempting an interactive shell that
    has no children was the alternative, attractive because another terminal left sitting in the
    worktree loses nothing when it goes; it lost because telling an idle shell from a busy one by
    its process tree misreads a shell running a builtin loop, and the refusal already names the
    shell, so leaving the directory is one command. The cost is a refusal a human may find fussy.
  - **The command line counts as well as the working directory.** Working directory alone was the
    alternative, attractive because it is exact; it lost because a run started from elsewhere with
    the worktree's path as an argument (`bun <worktree>/src/cli/index.ts`, `sh -c … <worktree>`)
    loses its files just the same, and the table already holds every command line. The cost is a
    refusal for a process that only names the path, such as a `tail -f` on a log inside; matching
    whole words keeps a sibling worktree whose name starts the same from counting.
  - **An unreadable table proceeds, and says so.** Refusing was the alternative, attractive because
    it never removes a worktree under a run it could not see; it lost because with no override flag
    a machine that cannot list its processes could never close a task with a worktree again, and the
    answer it would wait for is not coming. This follows the close's existing posture toward an
    unavailable forge (0012): trust aloud. The cost is that the gate is absent exactly there, and
    the step's text is the only sign.
  - **Only the caller's own processes are seen.** Neither reader asks for elevated rights: /proc
    hides another user's working directory, and lsof lists only what the caller may inspect. A
    process the caller cannot see is one the caller could not stop either, and the worktree's files
    are the caller's.
- **Layout:** `src/workspace/occupants.ts` owns the question — reading the table and deciding which
  rows stand in which worktree — and knows nothing of tasks; `closeTask` in `src/workspace/tasks.ts`
  asks it as one gate beside `validateTeardown` and phrases the refusal. Keeping the gate a single
  call before the lock leaves the close's mutate-and-commit span as it was, so a later change to
  what the close does with sessions composes with it.
- **Mechanisms:**
  - The table is one snapshot of every visible process: pid, parent pid, command line, and working
    directory where readable. On Linux it is read from `/proc/<pid>/{stat,cmdline,cwd}` without
    spawning anything; the parent pid is read after the last `)` of `stat`, since a command name may
    hold spaces and parentheses. Elsewhere it is `ps -axww -o pid=,ppid=,command=` joined with
    `lsof -n -P -w -d cwd -F pn`, which lists every process's working directory in one pass (about
    0.2 to 0.4 s here); lsof exits 1 when it could not read some process, so its output, not its
    status, decides whether the table was read. The two helpers' own pids are not counted. Two test
    seams move the readers: `WARD_PROC_ROOT` (the /proc root) and `WARD_LSOF` (the lsof to run).
  - A worktree is matched under both its recorded spelling and its real path, because the kernel
    reports real paths (`/private/tmp` for `/tmp` on macOS).
  - The caller's ancestry is the chain of parent pids from the asking process, within the table.
