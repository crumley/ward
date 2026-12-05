// The agent-harness adapter seam (intent/02-subsystems/03-agent-harness.md):
// the small fixed surface every harness Ward can run exposes — START a run,
// name its HANDLE, RESUME it, and LOCATE its history — with everything
// Ward-specific staying outside. There is one adapter per harness
// (src/harness/claude.ts, src/harness/pi.ts); the registry
// (src/harness/index.ts) routes by NAME for a launch (which adapter the
// configured `agent.harness` selects) and by HANDLE PREFIX for a resume, a
// locate, or a status probe (a `claude:` session is claude's to resolve
// whatever the configuration now says, so a workspace can mix harnesses and a
// handle is never handed to an adapter that cannot read it).
//
// The machinery a launch needs REGARDLESS of harness lives here, because it is
// the same question for every adapter: how the invoking command resolves
// (design/0035-agent-command/), whether that program can be found, and how a
// process is spawned in the foreground and waited on. Only the two things that
// genuinely differ per harness — the argv it takes and where it keeps a run's
// history — are the adapter's own.

type Env = Record<string, string | undefined>;

/**
 * A harness's input line as read off one screenful (design/0067-floor-dispatch/,
 * design/0076-tmux-remaining-races/): what it holds, and the screen rows the
 * reading rests on — 0-based, `first` to `last` inclusive. Those rows are
 * what the host checks again, inside tmux, at the instant it submits: while
 * they read as they did, the screen is the one this reading was made of.
 */
export interface InputLine {
  readonly text: string;
  readonly rows: { readonly first: number; readonly last: number };
  /**
   * A completion menu stands open against the line (Claude Code's slash-command
   * menu, design/0102-restart-at-real-prompts/): Enter would take the menu's
   * highlighted entry rather than send the line as it reads, so a line read
   * this way is never submitted. Absent when no menu is open.
   */
  readonly completing?: true;
}

/**
 * The question a harness asks when its exit line would stop work still
 * running (design/0102-restart-at-real-prompts/): the rows it stands on, for
 * the host to check again as it answers, and what it says would stop.
 */
export interface ExitQuestion {
  readonly rows: { readonly first: number; readonly last: number };
  /** The work the question lists, one entry per row it names (`shell · sleep 900`). */
  readonly stopping: readonly string[];
}

export type { Env };

/**
 * What Ward hands an adapter to start a run. `model` and `effort` are optional
 * in the strict sense 0028 built: absent means the flag is omitted ENTIRELY,
 * never passed empty and never defaulted — the harness's own default then
 * stands (design/0028-agent-configuration/, IF-002). Each adapter spells
 * `effort` in its own CLI's word (`--effort` for claude, `--thinking` for pi):
 * the vocabulary belongs to the harness, and Ward passes the value through.
 */
export interface StartRequest {
  /** The session id Ward assigns BEFORE the process exists — the handle's native half. */
  readonly nativeId: string;
  readonly model?: string | undefined;
  readonly effort?: string | undefined;
  /**
   * The name the run's own surfaces show for it — its prompt box, its resume
   * picker (design/0078-task-named-windows/) — passed where the harness takes
   * one, and omitted entirely when absent, like model and effort. Ward's
   * flags come before the human's `agent.args`, so a name a human passes
   * there has the last word.
   */
  readonly name?: string | undefined;
  /**
   * A shell command line whose output the run is shown when it starts, when
   * it is resumed, and when it loses its earlier turns to a clear or a
   * compaction (design/0106-whoami-at-start/). Passed where the harness can
   * run a command at those moments, and ignored by an adapter whose harness
   * cannot — nothing may depend on it having run. The adapter bounds it and
   * a failure of the command is never a failure of the run.
   */
  readonly atStart?: string | undefined;
  /** Extra arguments, appended verbatim and last (agent.args). */
  readonly args: readonly string[];
}

export interface LocateResult {
  /** The path the history would have — reported whether or not it is there. */
  readonly path: string;
  readonly outcome: 'found' | 'gone';
}

/** One file of a run's history, as a reader finds it on this machine. */
export interface HistoryFile {
  readonly path: string;
  readonly bytes: number;
}

/**
 * Everything of one run's history a READER can open on this machine
 * (design/0099-packet-history-lookup/): the run's own transcript, wherever the
 * harness filed it, and the transcripts of the sub-agents it started. A
 * reader is not a resume: `locate` answers where a resume would look, and a
 * history filed under another directory is readable but not resumable from
 * the recorded one.
 */
export interface ReadableHistory {
  /** The run's own transcript. */
  readonly run: HistoryFile;
  /** Sub-agent transcripts the run keeps beside its own, in name order. */
  readonly subagents: readonly HistoryFile[];
}

/** Where the command the adapter will run came from — reported by doctor. */
export type CommandSource = 'override' | 'configured' | 'default';

export interface HarnessCommand {
  /** The program and its leading words — everything BEFORE Ward's own flags. */
  readonly command: readonly string[];
  readonly source: CommandSource;
}

export interface RunRequest {
  /** The argv AFTER the command: Ward's flags, then the human's `agent.args`. */
  readonly argv: readonly string[];
  /** The configured `agent.command`, when a layer set one (see `harnessCommand`). */
  readonly command?: readonly string[] | undefined;
  /** Absolute working directory the run stands in. */
  readonly cwd: string;
  /** Extra environment for the child, merged over the caller's own. */
  readonly env: Readonly<Record<string, string>>;
}

export type RunResult =
  | { readonly outcome: 'exited'; readonly exitCode: number }
  /** The process never started — a missing binary, a permission error. */
  | { readonly outcome: 'failed'; readonly cause: string };

/**
 * A harness Ward can run, behind the thin surface the seam names. Everything
 * here is adapter-specific; the generic helpers below take an adapter and do
 * the rest. `name` is BOTH the value written in `agent.harness` AND the handle
 * prefix — one string, so a configured harness and a recorded handle can never
 * spell the same harness two ways.
 */
export interface HarnessAdapter {
  /** The harness's name: the `agent.harness` value and the handle prefix. */
  readonly name: string;
  /** What runs when nobody configured a command: the CLI under its own name. */
  readonly defaultCommand: readonly string[];
  /** The env var that overrides the command for one invocation (the test seam). */
  readonly binEnvVar: string;
  /**
   * The clause the `gone` message appends about who owns retention — the
   * harness's own policy, which differs between harnesses (claude discards old
   * transcripts, pi keeps them until a human deletes one).
   */
  readonly retentionNote: string;
  /**
   * The variable this harness sets in the environment of everything its run
   * starts, naming that run's native id — absent for a harness that sets none.
   * It is how a session Ward did not launch can be recorded with its handle
   * without the agent spelling one out (design/0045-agent-record-reads/).
   */
  readonly ambientEnvVar?: string;
  /**
   * Every variable this harness sets in the environment of everything its run
   * starts that names THAT run or its process (its id, its pid, its private
   * sockets and tokens) — never configuration a human exports. A detached host
   * a run starts must not inherit them, or every later hosted run would wear
   * the first one's identity (design/0031-detached-session-hosting/).
   */
  readonly runEnvVars?: readonly string[];
  /**
   * What this harness's input line holds, read off a screenful of its run —
   * or null when the screen does not show one (a dialog is up, the harness is
   * still starting, the layout is one this build does not know). It is what
   * lets Ward type a notice into a hosted run and submit it only where a
   * typed line is a message (design/0067-floor-dispatch/): anywhere else the
   * same keys answer whatever is asking. Absent for a harness whose screen
   * this build cannot read, and such a run is never typed into.
   */
  inputLine?(screen: string): InputLine | null;
  /**
   * False keeps hand-off notices out of this harness's runs even though its
   * input line can be read (design/0115-restart-assume-idle/): the line is
   * read so a restart can type and verify its exit line, while what a notice
   * submitted mid-turn does there (pi steers it into the running turn rather
   * than queueing it) is not yet decided. Absent means notices are typed
   * wherever {@link inputLine} reads a line.
   */
  readonly takesNotices?: false;
  /**
   * The line that ends a run cleanly when typed at its idle input line
   * (design/0091-session-restart/): `/exit`, `/quit`. Absent for a harness
   * Ward does not know how to end, and such a run is never restarted.
   */
  readonly exitLine?: string;
  /**
   * Whether a screenful of the run shows a turn in progress — read before
   * anything is typed (design/0091-session-restart/, the screen technique of
   * the busy signal). Only asked of a screen {@link inputLine} reads. Absent
   * for a harness whose busy screen this build cannot read.
   */
  busy?(screen: string): boolean;
  /**
   * The background work a screenful of the run says it holds — shells or
   * agents it started that outlive a turn — as the run's own words name it
   * (`1 shell`), or null when it names none (design/0102-restart-at-real-prompts/).
   * Its exit line would stop that work, so a run that names some is not
   * restarted. Only asked of a screen {@link inputLine} reads, before anything
   * is typed.
   */
  backgroundWork?(screen: string): string | null;
  /**
   * The question the run asks when its exit line was sent while background
   * work runs, or null when the screen shows none
   * (design/0102-restart-at-real-prompts/). Ward answers it only one way: the
   * harness's cancel key ({@link cancelKey}), which stops nothing.
   */
  exitQuestion?(screen: string): ExitQuestion | null;
  /** The key that dismisses {@link exitQuestion} and leaves the run as it was. */
  readonly cancelKey?: 'Escape';
  /** The handle recorded for a run: the name, then its native id. */
  handle(nativeId: string): string;
  /** The native id inside one of THIS adapter's handles — null for any other. */
  nativeId(handle: string): string | null;
  /** The argv of a fresh run, without the command that starts the CLI. */
  startArgv(request: StartRequest): string[];
  /**
   * The argv of a resumed run — no model or effort (see each adapter), and
   * the run's `name` again when given, so a name that changed since the last
   * launch is what the resumed run shows (design/0078-task-named-windows/),
   * and `atStart` again, since what a harness is passed at launch lasts only
   * as long as that process (design/0106-whoami-at-start/). `history` is the
   * file `locate` found, for a harness that can be handed its history by path
   * and so resume exactly what was found wherever it is filed
   * (design/0109-pi-histories-elsewhere/); an adapter whose harness resumes by
   * id alone ignores it.
   */
  resumeArgv(
    nativeId: string,
    args: readonly string[],
    name?: string,
    atStart?: string,
    history?: string,
  ): string[];
  /** Resolve a native id to its history on THIS machine — found, or gone. */
  locate(nativeId: string, cwd: string, env?: Env): LocateResult;
  /**
   * Every file of a run's history a reader can open here, looked for past
   * the recorded working directory — or null when the run's own transcript is
   * on this machine nowhere. Absent for a harness that files a run in one
   * place only and starts no sub-agents of its own; `locate` then answers.
   */
  readableHistory?(nativeId: string, cwd: string, env?: Env): ReadableHistory | null;
  /**
   * What the harness handed the at-start command about the boundary it ran
   * at (design/0107-record-run-after-clear/): which kind it was — `clear`
   * among them — and the run it now stands in, as a handle. Null for input
   * this adapter cannot read. Absent for a harness that hands its command
   * nothing, or whose clear keeps the run it had.
   */
  boundaryInput?(input: string): { readonly source: string; readonly run: string } | null;
}

/**
 * The command that starts a harness here: the adapter's `binEnvVar` when set
 * (one program, the whole command — a test's stub, or an emergency), else the
 * configured `agent.command`, else the adapter's default. The env override
 * sits ABOVE the configuration because it is the narrowest layer there is —
 * one invocation — and narrower wins on every axis this configuration has; it
 * is also what keeps every hermetic test pointing at its stub whatever a
 * scratch config says (design/0035-agent-command/).
 */
export function harnessCommand(
  adapter: HarnessAdapter,
  configured: readonly string[] | undefined,
  env: Env = process.env,
): HarnessCommand {
  const override = env[adapter.binEnvVar];
  if (override !== undefined && override !== '') return { command: [override], source: 'override' };
  if (configured !== undefined && configured.length > 0) {
    return { command: configured, source: 'configured' };
  }
  return { command: adapter.defaultCommand, source: 'default' };
}

/**
 * Whether a command's program can be found: an absolute or relative path
 * checked as such (relative to `cwd`, where the launch would stand), a bare
 * name searched on PATH. Returns the resolved location, or null — the same
 * question doctor asks of `gh`, asked before a launch dies on it. Harness-
 * agnostic: the program is a program whichever adapter named it.
 */
export function locateProgram(program: string, cwd: string, env: Env = process.env): string | null {
  return Bun.which(program, { cwd, ...(env.PATH === undefined ? {} : { PATH: env.PATH }) });
}

/**
 * Run a harness in the FOREGROUND, inheriting stdio, and wait for it. The
 * terminal is the human's conversation with the agent; Ward's job is to hand
 * it over intact and take it back when the run exits. Nothing here interprets
 * the exit code — an agent exiting is not a session ending (open ≠ running,
 * intent/01-concepts/02-sessions-and-lifecycle.md), and deciding what an exit
 * MEANS is Ward's business, not the adapter's.
 */
export async function runHarness(
  adapter: HarnessAdapter,
  request: RunRequest,
  env: Env = process.env,
): Promise<RunResult> {
  // The command's own words come first, Ward's flags after them, the human's
  // args last: `npx claude --session-id … --dangerously-skip-permissions`.
  const command = [...harnessCommand(adapter, request.command, env).command, ...request.argv];
  try {
    const child = Bun.spawn(command, {
      cwd: request.cwd,
      env: { ...env, ...request.env },
      stdio: ['inherit', 'inherit', 'inherit'],
    });
    return { outcome: 'exited', exitCode: await child.exited };
  } catch (error) {
    // A binary that is not there is the ordinary failure — reported with its
    // cause so the caller can record it (the seam's resume-failed event) and
    // name the fix, never a stack trace at the human.
    const reason = error instanceof Error ? error.message : String(error);
    return { outcome: 'failed', cause: `${command[0]}: ${reason}` };
  }
}

/** A flag and its value, or nothing at all — the "omitted means omitted" rule. */
export function flag(name: string, value: string | undefined): string[] {
  return value === undefined ? [] : [name, value];
}
