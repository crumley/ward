// The Claude Code adapter (design/0029-launched-sessions/, design/0035-agent-command/):
// one implementation of the harness seam (src/harness/adapter.ts) — START a
// run, expose its HANDLE, RESUME it, and LOCATE its history — and nothing
// else. Everything Ward-specific (which session record, which purpose, which
// environment declares the agent) stays OUTSIDE this file and arrives as
// arguments, which is what lets a second harness (src/harness/pi.ts) be added
// without touching the session model, the store, or the CLI.
//
// How the CLI is INVOKED on this machine is configuration, not a constant:
// `agent.command` names the program and any leading words — `['npx', 'claude']`
// where `claude` cannot be run directly — and the adapter only supplies the
// default (`claude`) for a machine that says nothing. Above both sits
// `WARD_CLAUDE_BIN`, the env override that selects the program for one
// invocation: the hermeticity seam tests use — the same pattern as
// `WARD_CONFIG_DIR` and `WARD_GH` — so no test ever spawns the real CLI.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homeDir } from '../global/paths.ts';
import {
  type CommandSource,
  type Env,
  type ExitQuestion,
  flag,
  type HarnessAdapter,
  type HarnessCommand,
  type HistoryFile,
  harnessCommand,
  type InputLine,
  type LocateResult,
  type ReadableHistory,
  type StartRequest,
} from './adapter.ts';

/** The harness name recorded in every handle this adapter mints, and its prefix. */
export const CLAUDE_HARNESS = 'claude';

/** What runs when nobody said otherwise: the CLI under its own name, on PATH. */
export const DEFAULT_CLAUDE_COMMAND: readonly string[] = ['claude'];

/**
 * What Claude Code sets in every process its run starts: that run's session id
 * — the same id `--session-id` assigns and the transcript is named for.
 */
export const CLAUDE_AMBIENT_ENV = 'CLAUDE_CODE_SESSION_ID';

/**
 * What Claude Code sets for everything a run of it starts, naming that run:
 * found in the pane of a detached run whose tmux server a Claude-run `ward`
 * had started (design/0031-detached-session-hosting/, the premise check).
 * Listed by name rather than by a `CLAUDE_CODE_` prefix, because that prefix
 * is also where a human's own configuration lives (`CLAUDE_CODE_USE_BEDROCK`).
 */
export const CLAUDE_RUN_ENV: readonly string[] = [
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  CLAUDE_AMBIENT_ENV,
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_PID',
  'CLAUDE_EFFORT',
];

/** The env override that names the program for one invocation (the test seam). */
export const CLAUDE_BIN_ENV = 'WARD_CLAUDE_BIN';

/** Retained names for callers that predate the seam's shared types. */
export type ClaudeCommandSource = CommandSource;
export type ClaudeCommand = HarnessCommand;
export type { LocateResult } from './adapter.ts';

/**
 * The command that starts the CLI here — the shared resolution
 * (`harnessCommand`) applied to this adapter: `WARD_CLAUDE_BIN`, else the
 * configured `agent.command`, else `['claude']`.
 */
export function claudeCommand(
  configured: readonly string[] | undefined,
  env: Env = process.env,
): ClaudeCommand {
  return harnessCommand(claudeAdapter, configured, env);
}

/** Whether a command's program can be found — the shared, harness-agnostic lookup. */
export { locateProgram } from './adapter.ts';

/**
 * The harness handle: the harness name plus its native run id
 * (intent/01-concepts/02-sessions-and-lifecycle.md — a recorded ATTRIBUTE, not
 * a second identity). The prefix is what makes a handle self-describing: a
 * record carrying `claude:<uuid>` says which adapter can resolve it, so a
 * second harness can never be handed a run it cannot read.
 */
export function claudeHandle(nativeId: string): string {
  return `${CLAUDE_HARNESS}:${nativeId}`;
}

/** The native run id inside a `claude:` handle — null for anything else. */
export function claudeNativeId(handle: string): string | null {
  const prefix = `${CLAUDE_HARNESS}:`;
  if (!handle.startsWith(prefix)) return null;
  const id = handle.slice(prefix.length);
  return id === '' ? null : id;
}

/**
 * The argv of a fresh run, without the command that starts the CLI (that is
 * the adapter's, prepended at spawn). `--session-id <uuid>` is the whole trick
 * this rests on: Claude Code accepts the id of the conversation it is about to
 * create, so Ward assigns the handle and the process is born under it — no
 * prompt, no hook, and no token spent asking the agent what its id turned out
 * to be. (What a run is shown at its start is a separate matter, and the
 * caller's to choose: `atStart`, design/0106-whoami-at-start/.)
 *
 * Order is deliberate: Ward's own flags first, then the human's `agent.args`
 * LAST, so a human can always override what Ward passed — the last word on a
 * command line usually wins, and the tail is theirs.
 */
export function startArgv(request: StartRequest): string[] {
  return [
    '--session-id',
    request.nativeId,
    ...launchFlags(request.name, request.atStart),
    ...flag('--model', request.model),
    ...flag('--effort', request.effort),
    ...request.args,
  ];
}

/**
 * The argv of a resumed run. `claude --resume <id>` continues the SAME
 * conversation under the SAME id — only `--fork-session` mints a new one — so
 * a handle recorded at open stays valid across every resume.
 *
 * No `--model` and no `--effort`: a resumed run restores the model it was
 * saved with, and passing today's configuration would silently re-model an old
 * conversation mid-thread. `args` DOES ride along, because those are
 * per-invocation flags (`--dangerously-skip-permissions` is the motivating
 * case) that a resumed process needs exactly as much as a fresh one.
 */
export function resumeArgv(
  nativeId: string,
  args: readonly string[],
  name?: string,
  atStart?: string,
): string[] {
  return ['--resume', nativeId, ...launchFlags(name, atStart), ...args];
}

/**
 * Claude Code's own setting that keeps its terminal title its own
 * description of the work when the session has a name. Measured on 2.1.325
 * (design/0078-task-named-windows/): `--name` alone pins the terminal title to
 * `✳ <name>` and stops the description Claude otherwise writes there after the
 * first prompt; with this setting the name stays in the prompt box, the
 * transcript and the resume picker, and the title goes on describing the work.
 */
export const KEEP_DESCRIPTIVE_TITLE = JSON.stringify({ terminalTitleFromRename: false });

/** The longest Claude Code lets the at-start command run before it gives up on it, in seconds. */
export const AT_START_TIMEOUT_SECONDS = 5;

/**
 * The settings Ward passes a run, as the one JSON value `--settings` takes:
 * the title setting when the run has a name, and a `SessionStart` hook when
 * it has an at-start command (design/0106-whoami-at-start/). Claude Code
 * fires that hook at startup, on `--resume`, after `/clear` and after a
 * compaction, and shows the model what the command printed; hooks given this
 * way run beside the human's own, which are left exactly as they are.
 * Undefined when there is nothing to pass.
 *
 * One value, never two flags: measured on 2.1.332, Claude Code reads only the
 * LAST `--settings` on its command line, whole — an earlier one is dropped,
 * not merged. So everything of Ward's travels in one flag, and a `--settings`
 * a human passes in `agent.args` comes later and replaces all of it.
 */
export function claudeSettings(
  name: string | undefined,
  atStart: string | undefined,
): string | undefined {
  if (name === undefined && atStart === undefined) return undefined;
  return JSON.stringify({
    ...(name === undefined ? {} : { terminalTitleFromRename: false }),
    ...(atStart === undefined
      ? {}
      : {
          hooks: {
            SessionStart: [
              {
                hooks: [{ type: 'command', command: atStart, timeout: AT_START_TIMEOUT_SECONDS }],
              },
            ],
          },
        }),
  });
}

/**
 * The run's name where it has one, then Ward's settings — or nothing at all.
 * The name stays in the prompt box, the transcript and the resume picker;
 * the title setting keeps it out of the terminal title, which a hosted
 * window's title already leads with (0061).
 */
function launchFlags(name: string | undefined, atStart: string | undefined): string[] {
  return [...flag('--name', name), ...flag('--settings', claudeSettings(name, atStart))];
}

/**
 * Where Claude Code keeps a run's transcript:
 * `<config>/projects/<munged-cwd>/<session-id>.jsonl`, where the munged cwd is
 * the ABSOLUTE working directory with every non-alphanumeric character
 * replaced by `-`. The working directory is part of the address, which is why
 * Ward records the directory a session ran in and resolves from that.
 *
 * `CLAUDE_CONFIG_DIR` is honored: a human who moved their Claude home moved
 * their transcripts with it, and reading the default anyway would report every
 * run as gone.
 */
export function transcriptPath(nativeId: string, cwd: string, env: Env = process.env): string {
  return join(projectsDir(env), mungeCwd(cwd), `${nativeId}.jsonl`);
}

/** Where Claude Code files its transcripts, one directory per working directory. */
function projectsDir(env: Env): string {
  return join(env.CLAUDE_CONFIG_DIR ?? join(homeDir(env), '.claude'), 'projects');
}

/** The cwd as Claude Code spells it in a transcript directory name. */
export function mungeCwd(cwd: string): string {
  return resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-');
}

/**
 * Resolve a handle to its history, reporting FOUND and GONE as distinct
 * outcomes — the seam's explicit constraint. Gone is not an error: harness
 * retention is the harness's (Claude Code discards transcripts after
 * `cleanupPeriodDays`, 30 by default), so a handle that no longer resolves is
 * an ordinary, recordable fact. The path comes back either way, because "we
 * looked HERE and it is not there" is what makes a gone answer actionable.
 */
export function locateClaudeRun(
  nativeId: string,
  cwd: string,
  env: Env = process.env,
): LocateResult {
  const path = transcriptPath(nativeId, cwd, env);
  return { path, outcome: existsSync(path) ? 'found' : 'gone' };
}

/**
 * Every file of a run's history a reader can open here
 * (design/0099-packet-history-lookup/). The transcript is looked for first
 * under the recorded working directory and then under every other directory
 * Claude Code keeps: a run started in a repository's checkout is filed under
 * that checkout's directory, whatever directory the session recorded. Beside
 * the transcript, `<id>/subagents/agent-*.jsonl` holds what each sub-agent of
 * the run wrote — where a sub-agent that recorded a session of its own under
 * its parent's handle keeps its work. A session id is a UUID, so one name
 * found in two directories is the same run filed twice, and the recorded
 * directory's copy is the one read.
 */
export function claudeReadableHistory(
  nativeId: string,
  cwd: string,
  env: Env = process.env,
): ReadableHistory | null {
  const root = projectsDir(env);
  const recorded = mungeCwd(cwd);
  let others: string[] = [];
  try {
    others = readdirSync(root)
      .filter((name) => name !== recorded)
      .sort();
  } catch {
    // No projects directory at all: only the recorded one can answer, and it will not.
  }
  for (const dir of [recorded, ...others]) {
    const run = historyFile(join(root, dir, `${nativeId}.jsonl`));
    if (run === undefined) continue;
    return { run, subagents: subagentFiles(join(root, dir, nativeId, 'subagents')) };
  }
  return null;
}

function historyFile(path: string): HistoryFile | undefined {
  try {
    const stat = statSync(path);
    return stat.isFile() ? { path, bytes: stat.size } : undefined;
  } catch {
    return undefined;
  }
}

function subagentFiles(dir: string): HistoryFile[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.startsWith('agent-') && name.endsWith('.jsonl'))
    .sort()
    .map((name) => historyFile(join(dir, name)))
    .filter((file): file is HistoryFile => file !== undefined);
}

/** Claude Code as a harness adapter — the seam's surface, over the functions above. */
/**
 * A full-width rule, as Claude Code draws above and below its input line —
 * the upper one carrying the session's name near its right end when the run
 * was given one (`──── ws coord ─`, measured on 2.1.332 with `--name`, which
 * every hosted run has since design/0078-task-named-windows/).
 */
const INPUT_RULE = /^[─━]{8,}(?: \S(?:.*\S)? [─━]{1,8})?$/u;

/** The most rows an input line is read across — a typed notice wraps onto a few. */
const INPUT_ROWS_MAX = 8;

/** The most rows Claude Code's own status area takes below its input line. */
const BELOW_INPUT_MAX = 6;

/**
 * One row of Claude Code's slash-command menu (design/0102-restart-at-real-prompts/):
 * a command, indented two columns and led by the mark of the highlighted entry
 * or by two spaces in its place — a description's wrapped continuation, or
 * the menu's scroll hint (`↓ 53 more`).
 * Measured on 2.1.325 and 2.1.332 in both renderers: the main-screen renderer
 * draws the menu beneath the input line, in place of the status rows; the
 * fullscreen renderer draws it above the upper rule.
 */
const MENU_ROW = /^ {2}(?:❯ | {2})\/\S/u;
const MENU_MORE = /^ {4}[↑↓] \d+ more$/u;
/** A description too long for its row wraps onto the next, indented past the command column. */
const MENU_WRAP = /^ {6,}\S/u;
const MENU_HIGHLIGHT = /^ {2}❯ /u;
/** The most rows the menu takes: it shows a screenful of commands and a scroll hint. */
const MENU_ROWS_MAX = 40;

const isMenuRow = (row: string): boolean =>
  MENU_ROW.test(row) || MENU_MORE.test(row) || MENU_WRAP.test(row);

/** Rows that are a slash-command menu and nothing else: one highlighted entry among them. */
function isMenu(rows: readonly string[]): boolean {
  return (
    rows.length > 0 &&
    rows.length <= MENU_ROWS_MAX &&
    MENU_ROW.test(rows[0] ?? '') &&
    rows.every(isMenuRow) &&
    rows.filter((row) => MENU_HIGHLIGHT.test(row)).length === 1
  );
}

/**
 * What Claude Code's input line holds, from a screenful of it
 * (design/0067-floor-dispatch/): the rows between the last two full-width
 * rules on the screen, when the first of them opens with the prompt mark, any
 * further ones are its indented continuation, and only a few status rows
 * follow. Wrapped rows are joined with one space. An
 * empty line reads as whatever placeholder Claude Code shows in it — this
 * says where the line is, not whether it is empty; a caller that needs to
 * know types into it and reads again.
 *
 * The rows the reading rests on run from the upper rule to the last status
 * row beneath the lower one: every row this rule looked at to decide the
 * screen is the input line's, and nothing above it, where the transcript
 * scrolls while a turn runs (design/0076-tmux-remaining-races/).
 *
 * A slash-command menu open against the line — beneath it, where the
 * main-screen renderer puts it in place of the status rows, or right above
 * the upper rule, where the fullscreen renderer does — still reads as the
 * line, marked `completing`: Enter there takes the menu's highlighted entry,
 * so such a line is read (to be taken back) and never submitted
 * (design/0102-restart-at-real-prompts/).
 *
 * Null for every screen that is not that one. A permission question is drawn
 * under ONE rule with its options beneath — no second rule, no prompt mark at
 * the left edge — and so are the trust question at startup and the pickers:
 * each is a screen where Enter answers a question rather than sending a
 * message. Measured against Claude Code 2.1.325 and 2.1.332; a later layout
 * that draws the line differently reads as null, which withholds a notice
 * and loses nothing.
 */
export function claudeInputLine(screen: string): InputLine | null {
  const rows = screen.split('\n').map((row) => row.replace(/\s+$/u, ''));
  const lower = rows.findLastIndex((row) => INPUT_RULE.test(row));
  if (lower < 2) return null;
  const upper = rows.slice(0, lower).findLastIndex((row) => INPUT_RULE.test(row));
  if (upper === -1) return null;
  const box = rows.slice(upper + 1, lower);
  if (box.length === 0 || box.length > INPUT_ROWS_MAX) return null;
  if (!/^❯(?:\s|$)/u.test(box[0] ?? '')) return null;
  // A wrapped line continues indented, with no gap: anything else between
  // the rules is a transcript that happens to sit between two of them.
  if (box.slice(1).some((row) => !/^ {2}\S/u.test(row))) return null;
  const below = rows.slice(lower + 1).filter((row) => row !== '');
  const menuBelow = isMenu(below);
  // Beneath the line is the status area and nothing else: a question's
  // options are longer, and carry the mark that says which one Enter takes.
  if (!menuBelow && (below.length > BELOW_INPUT_MAX || below.some((row) => row.includes('❯')))) {
    return null;
  }
  let top = upper;
  while (top > 0 && isMenuRow(rows[top - 1] ?? '')) top -= 1;
  const menuAbove = top < upper && isMenu(rows.slice(top, upper));
  const text = box
    .map((row, index) => (index === 0 ? row.slice(1) : row).trim())
    .filter((row) => row !== '')
    .join(' ');
  const status = rows.slice(lower + 1).findLastIndex((row) => row !== '');
  const read = { text, rows: { first: upper, last: lower + 1 + status } };
  return menuBelow || menuAbove ? { ...read, completing: true } : read;
}

/**
 * Claude Code's spinner row, drawn just above its input line while a turn
 * runs: a glyph, a word ending in an ellipsis, and its timer
 * (`✳ Churning… (2s · ↓ 2 tokens)`). At rest the same place says what the
 * turn took (`✻ Worked for 0s · done 10:34 AM`), with no ellipsis.
 */
const SPINNER = /^[^\s\p{L}\p{N}] \p{L}[^\s…]*…(?:\s|$)/u;
/** How many non-blank rows above the input line are looked at for the spinner. */
const SPINNER_ROWS = 4;

/**
 * Whether Claude Code is in the middle of a turn (design/0091-session-restart/,
 * design/0102-restart-at-real-prompts/): either of two marks, since a build
 * may draw one without the other. Its status rows beneath the input line end
 * `· esc to interrupt` (2.1.332), and its spinner row stands just above the
 * line (2.1.325 and 2.1.332 — 2.1.325's main-screen renderer draws no
 * clause, so the spinner is its only mark). Typing hides the clause (the
 * slash menu replaces the status rows), so it is read only off a screen
 * nothing has been typed into. A screen with no input line is not read as
 * busy here: it is the caller's `no-prompt`, a question waiting on its human.
 */
export function claudeBusy(screen: string): boolean {
  const read = claudeInputLine(screen);
  if (read === null) return false;
  const all = screen.split('\n');
  const rows = all.slice(read.rows.first, read.rows.last + 1);
  if (rows.some((row) => /\besc to interrupt\b/u.test(row))) return true;
  const above = all
    .slice(0, read.rows.first)
    .map((row) => row.replace(/\s+$/u, ''))
    .filter((row) => row !== '' && !isMenuRow(row))
    .slice(-SPINNER_ROWS);
  return above.some((row) => SPINNER.test(row));
}

/**
 * The background work Claude Code's status rows name
 * (design/0102-restart-at-real-prompts/): `· 1 shell`, `· 2 shells`, and the
 * `↓ to manage` hint it shows whenever a background shell or agent is held.
 * Measured on 2.1.325 and 2.1.332, both renderers. Null when none is named.
 */
export function claudeBackgroundWork(screen: string): string | null {
  const read = claudeInputLine(screen);
  if (read === null) return null;
  const all = screen.split('\n').map((row) => row.replace(/\s+$/u, ''));
  const lower = all.findLastIndex((row, index) => index <= read.rows.last && INPUT_RULE.test(row));
  const status = all.slice(lower + 1, read.rows.last + 1).join('\n');
  const counted = status.match(/\b\d+ (?:shells?|agents?|tasks?)\b/gu);
  if (counted !== null) return counted.join(', ');
  return /↓ to manage\b/u.test(status) ? 'background tasks' : null;
}

/** How far below its heading the exit question's cancel hint may stand. */
const EXIT_QUESTION_ROWS = 16;

/**
 * The question Claude Code asks when `/exit` is submitted while background
 * work runs (design/0102-restart-at-real-prompts/), measured on 2.1.325 and
 * 2.1.332 in both renderers:
 *
 *     Background work is running
 *     The following will stop when you exit:
 *     shell · sleep 900
 *     ❯ 1. Exit and stop tasks
 *       2. Move to background and exit
 *       3. Stay
 *     Enter to confirm · Esc to cancel
 *
 * Enter takes the highlighted "Exit and stop tasks"; Esc cancels and leaves
 * the run at its prompt with every task still running.
 */
export function claudeExitQuestion(screen: string): ExitQuestion | null {
  const rows = screen.split('\n').map((row) => row.replace(/\s+$/u, ''));
  const first = rows.findLastIndex((row) => /^\s*Background work is running$/u.test(row));
  if (first === -1) return null;
  const tail = rows.slice(first, first + EXIT_QUESTION_ROWS);
  const end = tail.findIndex((row) => /\bEsc to cancel\b/u.test(row));
  if (end === -1) return null;
  const body = tail.slice(0, end + 1);
  if (!body.some((row) => /\bStay$/u.test(row))) return null;
  const stopping = body.map((row) => row.trim()).filter((row) => /^\S+ · \S/u.test(row));
  return { rows: { first, last: first + end }, stopping };
}

/**
 * What Claude Code hands a `SessionStart` hook on its standard input
 * (design/0107-record-run-after-clear/), measured on 2.1.332: one JSON object
 * with `source` (`startup`, `resume`, `clear` or `compact`) and `session_id`,
 * the id of the run the hook fires in. After `/clear` that is the NEW run's
 * id — the same id `CLAUDE_CODE_SESSION_ID` holds in the hook's environment,
 * and the one Claude Code itself names for `--resume` when the run exits.
 * Nothing in it names the run before the clear. Null for anything else.
 */
export function claudeBoundaryInput(input: string): { source: string; run: string } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { source, session_id: id } = parsed as { source?: unknown; session_id?: unknown };
  if (typeof source !== 'string' || source === '') return null;
  if (typeof id !== 'string' || !/^[0-9a-f-]{8,64}$/iu.test(id)) return null;
  return { source, run: claudeHandle(id) };
}

export const claudeAdapter: HarnessAdapter = {
  name: CLAUDE_HARNESS,
  defaultCommand: DEFAULT_CLAUDE_COMMAND,
  binEnvVar: CLAUDE_BIN_ENV,
  retentionNote:
    'the harness owns retention (claude writes no transcript until a conversation has its first ' +
    'message, and discards transcripts after cleanupPeriodDays, 30 by default) — the ' +
    "session's own record is what survives",
  ambientEnvVar: CLAUDE_AMBIENT_ENV,
  runEnvVars: CLAUDE_RUN_ENV,
  handle: claudeHandle,
  nativeId: claudeNativeId,
  startArgv,
  resumeArgv,
  locate: locateClaudeRun,
  readableHistory: claudeReadableHistory,
  boundaryInput: claudeBoundaryInput,
  inputLine: claudeInputLine,
  // The trailing space completes the command's name, so the slash-command
  // menu that `/exit` alone raises never stands open when Enter goes
  // (design/0102-restart-at-real-prompts/): Enter then sends the line as typed
  // — measured on 2.1.325 and 2.1.332, both renderers, exit 0.
  exitLine: '/exit ',
  busy: claudeBusy,
  backgroundWork: claudeBackgroundWork,
  exitQuestion: claudeExitQuestion,
  cancelKey: 'Escape',
};
