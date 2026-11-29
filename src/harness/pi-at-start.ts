// The pi extension that shows a launched session `ward whoami` at its start
// (design/0108-pi-start-statement/). pi has no hooks file; what it has is
// extensions, TypeScript modules it loads with `--extension FILE` for one
// launch and hands its session events. This file is one: Ward passes its path
// with every pi run it starts or resumes, and the command to run with the
// flag the extension registers, so nothing is installed in pi's own
// configuration and nothing is written anywhere.
//
// pi loads this file itself (through jiti), outside Ward's process, so it
// imports nothing of Ward's and nothing of pi's: Node's own modules only, and
// the few shapes of pi's extension API it touches are declared below.
//
// Measured on pi 1.4.0 (the design entry has the numbers):
// - `session_start` fires at every process start, with reason `startup`
//   whether the run is new (`--session-id`) or resumed (`--session`), and
//   again in the same process after `/new` (`new`), `/resume` (`resume`),
//   `/fork` and `/clone` (`fork`) and `/reload` (`reload`); `session_compact`
//   fires after a compaction succeeds.
// - pi awaits a handler before it goes on, so a `session_start` handler
//   that waited for the command would hold the start for as long as it ran.
//   The command is started there and not waited for.
// - `pi.sendMessage` without `triggerTurn` puts a message in the session that
//   the model receives with the next request: at once when the run is idle,
//   at the end of the turn when it is not. It starts no turn and spends
//   nothing until the human (or a hand-off) speaks. That is how an answer
//   that comes while the run is idle is posted.
// - A prompt can arrive before the answer does (a hand-off typed at once, or
//   print mode, where the prompt is the start). `before_agent_start` can add
//   a message to the run it starts, and pi awaits it: so the first run waits
//   for the outstanding answer, up to the bound, and carries it — the only
//   wait the command can cause, and the one Claude Code imposes on the first
//   message too. A command that fails, prints nothing, or outlives the bound
//   adds nothing.
import { spawn } from 'node:child_process';

/** The flag this extension registers; Ward passes the at-start command in it. */
export const AT_START_FLAG = 'ward-at-start';

/** The custom message type the statement is posted under, and found again by. */
export const STATEMENT_TYPE = 'ward-whoami';

/** The longest the command may run before it is abandoned, in milliseconds. */
export const AT_START_TIMEOUT_MS = 5000;

/** The most of the command's output that is kept; whoami's answer is under a kilobyte. */
const MAX_OUTPUT = 16 * 1024;

/** The entries of a session branch this extension reads (pi's `SessionEntry`, narrowed). */
export interface BranchEntry {
  readonly type: string;
  readonly customType?: string;
  readonly content?: unknown;
}

/** What of pi's `ExtensionContext` this extension reads. */
export interface PiContext {
  readonly cwd: string;
  readonly sessionManager: { getBranch(): BranchEntry[] };
}

/** What of pi's `ExtensionAPI` this extension uses. */
export interface PiApi {
  registerFlag(
    name: string,
    options: { readonly description?: string; readonly type: 'string' },
  ): void;
  getFlag(name: string): boolean | string | undefined;
  on(
    event: 'session_start' | 'session_compact',
    handler: (event: unknown, ctx: PiContext) => void,
  ): unknown;
  on(
    event: 'before_agent_start',
    handler: (event: unknown, ctx: PiContext) => Promise<{ message: StatementMessage } | undefined>,
  ): unknown;
  sendMessage(message: StatementMessage, options?: { triggerTurn?: boolean }): void;
}

/** The message the statement is posted as: shown in the transcript, sent to the model. */
export interface StatementMessage {
  readonly customType: string;
  readonly content: string;
  readonly display: boolean;
}

/**
 * Whether the branch already shows the agent exactly this statement: the
 * last statement on it is the same text, and no compaction stands after it.
 * It is what keeps a resume with nothing changed from adding a second copy
 * (Claude Code declines to repeat an identical hook output on resume the same
 * way, design/0106-whoami-at-start/). A compaction rebuilds the context from a
 * summary, so a statement before it no longer counts as shown.
 */
export function alreadyShown(branch: readonly BranchEntry[], text: string): boolean {
  for (let i = branch.length - 1; i >= 0; i--) {
    const entry = branch[i];
    if (entry === undefined) continue;
    if (entry.type === 'compaction') return false;
    if (entry.type === 'custom_message' && entry.customType === STATEMENT_TYPE) {
      return entry.content === text;
    }
  }
  return false;
}

/**
 * Run a shell command line, bounded, and resolve to what it printed on
 * standard output when it exited 0 — or to '' when it failed, could not
 * start, or was still running at the bound. Never rejects.
 *
 * The command runs in a process group of its own, so ending it ends the
 * whole command line and not only the shell (`sleep 9; ward …` killed at the
 * shell alone leaves the sleep running, orphaned). It is ended at the bound,
 * and when pi exits first — a group of its own is out of reach of the hangup
 * that ends the rest of the run's processes, so it is ended here or not at
 * all. The bound's timer does not hold the process open.
 */
export function runBounded(command: string, cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn('/bin/sh', ['-c', command], {
        cwd,
        detached: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      resolve('');
      return;
    }
    const end = () => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    };
    let out = '';
    let settled = false;
    const finish = (text: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.removeListener('exit', end);
      resolve(text);
    };
    const timer = setTimeout(() => {
      end();
      finish('');
    }, timeoutMs);
    timer.unref();
    process.once('exit', end);
    child.stdout?.on('data', (chunk: Buffer) => {
      if (out.length < MAX_OUTPUT) out += chunk.toString('utf8');
    });
    child.on('error', () => finish(''));
    child.on('close', (code) => finish(code === 0 ? out.slice(0, MAX_OUTPUT).trimEnd() : ''));
  });
}

/**
 * The message to show for what the command printed, or undefined when it
 * printed nothing or the branch already shows exactly that.
 */
export function statementFor(
  branch: readonly BranchEntry[],
  text: string,
): StatementMessage | undefined {
  if (text === '' || alreadyShown(branch, text)) return undefined;
  return { customType: STATEMENT_TYPE, content: text, display: true };
}

/** One run of the command: its answer, and whether a delivery has taken it. */
interface Outstanding {
  readonly text: Promise<string>;
  taken: boolean;
}

/**
 * The extension: pi calls this once per runtime, at load. A start or a
 * compaction starts the command and returns at once. Its answer is then
 * delivered by whichever comes first: the answer itself, posted while the run
 * is idle, or a run starting, which waits for it and carries it.
 */
export default function wardAtStart(pi: PiApi): void {
  pi.registerFlag(AT_START_FLAG, {
    description: 'A command whose output the session is shown when it starts (passed by Ward)',
    type: 'string',
  });
  let outstanding: Outstanding | undefined;
  const begin = (ctx: PiContext) => {
    const command = pi.getFlag(AT_START_FLAG);
    if (typeof command !== 'string' || command === '') return;
    const run: Outstanding = {
      text: runBounded(command, ctx.cwd, AT_START_TIMEOUT_MS),
      taken: false,
    };
    outstanding = run;
    void run.text.then((text) => {
      if (run.taken) return;
      run.taken = true;
      // The context may belong to a runtime that has since been replaced (a
      // `/new` while the command ran): pi then throws, nothing is posted, and
      // the new runtime's own start posts its statement.
      try {
        const message = statementFor(ctx.sessionManager.getBranch(), text);
        if (message !== undefined) pi.sendMessage(message, { triggerTurn: false });
      } catch {
        // A stale runtime: nothing to show it to.
      }
    });
  };
  pi.on('session_start', (_event, ctx) => begin(ctx));
  pi.on('session_compact', (_event, ctx) => begin(ctx));
  pi.on('before_agent_start', async (_event, ctx) => {
    const run = outstanding;
    if (run === undefined || run.taken) return undefined;
    run.taken = true;
    const message = statementFor(ctx.sessionManager.getBranch(), await run.text);
    return message === undefined ? undefined : { message };
  });
}
