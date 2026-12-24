// Rex as a session host (design/0118-rex-host-first-slice/): the one file in
// Ward that speaks Rex. A floor's group is a Rex SESSION, and a Ward session's
// run is one Rex WINDOW holding one terminal BLOCK, started directly (no login
// shell) and kept open when its program exits, so how it ended stays readable.
//
// Rex has no tags: a label is a name anyone can change, and its API carries no
// metadata field (design/0117-hosts-beside-tmux/). So the record is the tag
// (design/0124-rex-host-in-the-record/, format level 10): the launch event names
// `host: rex` and a BINDING — the run's block, a UUIDv7 Rex never reissues and
// keeps across its own restart; the server's `host_id`; and the server's
// `instance_id` when the run was placed. Ward hands the record's bindings to
// `find`, `close` and `programState` (`RecordedRuns`), and the run is found by
// its block AND that instance: within one server instance a block started with
// no login shell holds the placed program until it exits, and a block found
// under another instance holds what Rex brought back after a restart (a login
// shell, or a run Rex resumed by itself), which is not the run Ward placed:
// `find` reads which it is (design/0125-rex-host-real-workspace/). A verb
// acting on the session adopts the run Rex brought back (`adopt`, recorded as a
// `resumed` event by the host under the server's new life) and closes a shell
// Rex left idle in its place (`clearRestored`); an adopted run stands as a job
// of that shell, so it is read by its command line, as before adoption
// (design/0131-rex-host-restore-and-reboot/). Which Rex session is a floor's
// group stays in this machine's Ward state (one small file per floor): it is
// where the next run is placed, never how a placed one is found.
//
// A Rex run is named in Ward by its BLOCK id, where tmux names a window: the
// block is what the record binds, and Rex's window around it is looked up
// from the block when it is to be closed.
//
// Disciplines:
//
// - **Never start a server.** Every call passes `--autostart=false`: a server
//   started by Ward would inherit Ward's environment and hand it to every
//   terminal (0117, measured). A server is the human's to run.
// - **A failed call is not an empty answer.** Rex exits 3 for an id it does not
//   hold (absence) and 4 when no server is running (absence of everything);
//   anything else is "could not determine".
// - **The run's own report is believed only from the run.** A program-status
//   record outlives its program (measured: an idle record stays after exit), so
//   a record counts only while its owner is the terminal's foreground process
//   and the block is still under the server instance that placed the run.
//
// Two environment seams, as tmux has: `WARD_REX_BIN` names the program, and
// `WARD_REX_SERVER` the server (`rex -S ADDRESS`). Unset, Rex's own default
// server is used — the one its app shows — and the program is `rex` on PATH,
// else the one at Rex's install location (`rexProgram`), since Rex puts it on
// PATH only in its own terminals.
import {
  accessSync,
  constants,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { WardError } from '../errors.ts';
import { stateDir } from '../global/paths.ts';
import type { ExitQuestion, InputLine } from '../harness/adapter.ts';
import type { RexBinding } from '../store/types.ts';
import { isSingleEmoji } from '../theme/palette.ts';
import type {
  AdoptResult,
  CloseResult,
  DismissRequest,
  DismissResult,
  FindResult,
  FoundWindow,
  GroupNaming,
  HostCheck,
  NotShown,
  Placement,
  PlacementHost,
  PlaceRequest,
  ProgramState,
  RecordedRuns,
  Relabelled,
  RelabelRequest,
  Relaunched,
  RelaunchRequest,
  Restarting,
  Restored,
  ScreenResult,
  ShowRequest,
  ShowResult,
  Survey,
  SurveyedWindow,
  SurveyRequest,
  TypeRequest,
  TypeResult,
  WhereResult,
} from './host.ts';
import { spokenCommand, spokenProgram } from './spoken-program.ts';
import { squash, TYPEABLE } from './tmux.ts';

type Env = Record<string, string | undefined>;

/**
 * The lowest Rex API revision this host was built and measured against
 * (Rex 1.0.1): `--env` on a new terminal, `program_status` with an owner, and
 * `process` with `last_exit`. Below it the host refuses, legibly.
 */
export const MINIMUM_API_REVISION = 31;

/** Per-call ceiling handed to Rex itself, and the spawn's own past it. */
const CALL_TIMEOUT_MS = 5000;

/** Rex's exit status for a target it does not hold. */
const NOT_FOUND = 3;
/** Rex's exit status when no server is running and autostart is off. */
const NO_SERVER = 4;

const STATES = ['idle', 'working', 'done', 'blocked', 'error'] as const;
type ReportedState = (typeof STATES)[number];

// -- the runner ---------------------------------------------------------------

/** What one rex invocation answered. */
export interface RexReply {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

/**
 * How the host reaches Rex: run one command line, everything after the
 * program and its server options, and read the answer. Production runs the
 * real program ({@link spawnRexRunner}); a test plays back what a real Rex
 * once answered (test/host/scripted-rex.ts). Everything Ward decides from an
 * answer stays in {@link rexHost}.
 */
export interface RexRunner {
  run(argv: readonly string[]): RexReply;
}

/** The real rex: `program`, against the server `prefix` names, from `env`. */
export function spawnRexRunner(program: string, prefix: readonly string[], env: Env): RexRunner {
  return {
    run(argv) {
      const result = Bun.spawnSync([program, ...prefix, ...argv], {
        env,
        timeout: CALL_TIMEOUT_MS + 1000,
        stdin: 'ignore',
      });
      return {
        exitCode: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString(),
        timedOut: result.exitedDueToTimeout === true,
      };
    },
  };
}

/** The options every call carries: never start a server, and answer in time. */
export function serverPrefix(server: string | undefined): string[] {
  return [
    ...(server === undefined ? [] : ['-S', server]),
    '--autostart=false',
    '--timeout',
    `${CALL_TIMEOUT_MS / 1000}s`,
  ];
}

// -- finding the program --------------------------------------------------------

/**
 * Where Rex installs its command line on this platform, under `home`, or
 * undefined where Ward knows no such place (design/0136-rex-program-off-path/).
 * On macOS the Rex app keeps its server, and the `rex` beside it, under
 * Application Support, with `Versions/Current` naming the installed version;
 * Rex puts that directory on PATH only inside its own terminals. No other
 * platform's location has been measured, so none is guessed.
 */
export function rexInstallPath(
  home: string,
  platform: string = process.platform,
): string | undefined {
  if (platform !== 'darwin') return undefined;
  return join(
    home,
    'Library',
    'Application Support',
    'com.superlogical.rex',
    'RexServer',
    'Versions',
    'Current',
    'Rex Server.app',
    'Contents',
    'MacOS',
    'rex',
  );
}

/** The rex Ward runs, and how it was found — or, found nowhere, why, in a sentence a person can act on. */
export type RexProgram =
  | {
      readonly found: true;
      readonly program: string;
      readonly from: 'WARD_REX_BIN' | 'PATH' | 'install location';
    }
  | { readonly found: false; readonly reason: string };

export interface RexProgramOptions {
  /** The platform whose install location is looked at (this one unless given). */
  readonly platform?: string;
  /** Whether a path is a program that can be run (an executable file unless given). */
  readonly runnable?: (path: string) => boolean;
}

function isRunnable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The rex program Ward runs (design/0136-rex-program-off-path/): the one
 * `WARD_REX_BIN` names when it is set; else `rex` on PATH; else the one at
 * Rex's install location on this platform, under `HOME`. Every lookup reads
 * `env` alone — a HOME it does not carry is not guessed from the process.
 */
export function rexProgram(env: Env, options: RexProgramOptions = {}): RexProgram {
  const PATH = env.PATH ?? '';
  const runnable = options.runnable ?? isRunnable;
  const named = env.WARD_REX_BIN;
  if (named !== undefined && named !== '') {
    const runs = named.includes('/')
      ? runnable(named)
        ? named
        : null
      : Bun.which(named, { PATH });
    return runs === null
      ? {
          found: false,
          reason: `WARD_REX_BIN names ${named}, which is not a program Ward can run — correct it, or unset it`,
        }
      : { found: true, program: runs, from: 'WARD_REX_BIN' };
  }
  const onPath = Bun.which('rex', { PATH });
  if (onPath !== null) return { found: true, program: onPath, from: 'PATH' };
  const platform = options.platform ?? process.platform;
  const home = env.HOME === undefined || env.HOME === '' ? undefined : env.HOME;
  const installed = rexInstallPath(home ?? '~', platform);
  if (installed !== undefined && home !== undefined && runnable(installed)) {
    return { found: true, program: installed, from: 'install location' };
  }
  return {
    found: false,
    reason:
      installed === undefined
        ? `rex is not on PATH, and Ward knows no usual location for it on ${platform} — put it ` +
          'on PATH, or set WARD_REX_BIN to the rex program'
        : `rex is not on PATH and not at its usual location (${installed}) — Rex puts it on PATH ` +
          'only in its own terminals; install Rex, or set WARD_REX_BIN to the rex program',
  };
}

/** How doctor names the program Ward found: where it was found, and which one. */
export function programSource(found: Extract<RexProgram, { found: true }>): string {
  switch (found.from) {
    case 'PATH':
      return `rex from PATH (${found.program})`;
    case 'install location':
      return `rex from its install location (${found.program}), not on PATH here`;
    case 'WARD_REX_BIN':
      return `rex named by WARD_REX_BIN (${found.program})`;
  }
}

// -- names (design/0137-rex-floor-identity/) ---------------------------------------

/**
 * What a floor's Rex session is labelled: the floor's emoji, a space, then
 * the group's name — `🏥 main-f7-ward-development` — as a tmux terminal's
 * title leads with the floor's emoji (design/0064-floor-identity-palette/). A
 * floor with no identity is labelled by its name alone. Presentation only: a
 * group is found by the Rex session id this machine's state keeps, and a run
 * by the block its record binds.
 */
export function groupLabel(naming: GroupNaming): string {
  return dressed(naming.name, naming);
}

/**
 * What a run's tab is labelled: the window's name after its group's emoji —
 * `🏥 f7t17 rex-floor-identity` — as the tmux title of that window reads
 * before its ` · <workspace> f<N>`. Presentation only: nothing reads it back.
 */
export function tabLabel(label: string, naming: GroupNaming): string {
  return dressed(label, naming);
}

function dressed(text: string, naming: GroupNaming): string {
  const emoji = naming.identity?.emoji;
  return emoji === undefined || emoji === '' ? text : `${emoji} ${text}`;
}

/**
 * Whether a Rex session's label is the group name `name`: worn plain, as a
 * Ward before design/0137-rex-floor-identity/ named it, or after any one
 * emoji — the floor's, or the one it wore before its identity changed.
 */
export function wearsName(label: string, name: string): boolean {
  if (label === name) return true;
  if (!label.endsWith(` ${name}`)) return false;
  return isSingleEmoji(label.slice(0, label.length - name.length - 1));
}

// -- argv ---------------------------------------------------------------------

export function whoamiArgv(): string[] {
  return ['whoami', '--json'];
}

/** What a placed run is started with: no login shell, kept open at exit, its env alone. */
function terminalOptions(request: Pick<PlaceRequest, 'cwd' | 'env'>): string[] {
  return [
    '--keep-open',
    '--shell',
    'none',
    '--cwd',
    request.cwd,
    ...Object.entries(request.env).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
  ];
}

/** A new floor group holding the run as its first window. */
export function newGroupArgv(group: string, request: PlaceRequest): string[] {
  return [
    'new',
    group,
    '--window',
    request.label,
    ...terminalOptions(request),
    '--json',
    '--',
    ...request.command,
  ];
}

/** A new window for the run in a floor group that stands. */
export function newWindowArgv(rexSession: string, request: PlaceRequest): string[] {
  return [
    'window',
    'new',
    '--session',
    rexSession,
    request.label,
    '--focus=false',
    ...terminalOptions(request),
    '--json',
    '--',
    ...request.command,
  ];
}

export function groupWindowsArgv(rexSession: string): string[] {
  return ['window', 'ls', '--session', rexSession, '--json'];
}

/** Which Rex session and window hold a block. */
export function blockInspectArgv(block: string): string[] {
  return ['block', 'inspect', block, '--json'];
}

/** Every Rex session, with its label — what a group is called. */
export function sessionsArgv(): string[] {
  return ['ls', '--json'];
}

export function processArgv(block: string): string[] {
  return ['block', 'call', '-b', block, 'process'];
}

export function programStatusArgv(block: string): string[] {
  return ['block', 'call', '-b', block, 'program_status'];
}

/** A Rex session's label changed in place: its id, its windows and its blocks are kept. */
export function renameSessionArgv(rexSession: string, label: string): string[] {
  return ['session', 'rename', rexSession, label];
}

/** A window's label changed in place. */
export function renameWindowArgv(rexSession: string, window: string, label: string): string[] {
  return ['window', 'rename', '--session', rexSession, window, label];
}

export function closeWindowArgv(rexSession: string, window: string): string[] {
  return ['window', 'close', '--session', rexSession, window];
}

/** The terminal's size: how many of the captured rows are its screen. */
export function sizeArgv(block: string): string[] {
  return ['block', 'call', '-b', block, 'size'];
}

/** A terminal's screen and scrollback, as text. */
export function captureArgv(block: string): string[] {
  return ['capture', '-b', block];
}

/** Text typed into a terminal exactly as given, with no newline (design/0128-rex-host-restart/). */
export function sendArgv(block: string, text: string): string[] {
  return ['send', '-b', block, '--', text];
}

/** Key presses — `enter`, `escape`, `backspace` — in Rex's key syntax. */
export function keysArgv(block: string, keys: readonly string[]): string[] {
  return ['send-key', '-b', block, ...keys];
}

/**
 * A new run in a new block of the window that holds `block`, placed beside it
 * and started as a placement starts one: no login shell, kept open at exit,
 * its own environment (design/0128-rex-host-restart/).
 */
export function splitArgv(
  block: string,
  run: { readonly cwd: string; readonly env: Readonly<Record<string, string>> },
  command: readonly string[],
): string[] {
  return [
    'split',
    '-b',
    block,
    '--focus=false',
    ...terminalOptions(run),
    '--json',
    '--',
    ...command,
  ];
}

export function closeBlockArgv(block: string): string[] {
  return ['block', 'close', block];
}

/**
 * Make a block's window its session's current tab, and the block its
 * window's focus: server state every client showing that session follows
 * (design/0132-rex-host-attach-and-observe/, measured: exit 0 whether or not
 * any app is connected).
 */
export function focusArgv(block: string, rexSession: string): string[] {
  return ['focus', block, '-s', rexSession];
}

/** The clients connected to the server — or, given a block, those attached to its session. */
export function clientsArgv(block?: string): string[] {
  return ['client', 'ls', ...(block === undefined ? [] : ['-s', block]), '--json'];
}

/**
 * Ask one app to show a session at one tab: a client action, which the app
 * performs only with Remote Control on (Rex's own guide).
 */
export function selectArgv(client: string, rexSession: string, window: string): string[] {
  return ['-C', client, 'do', 'session.select', `session_id=${rexSession}`, `window_id=${window}`];
}

/** One app connected to a server: what `-C` takes, and what a human calls it. */
interface App {
  readonly id: string;
  readonly name: string;
}

/**
 * The apps among a `client ls` answer: every client but Rex's own CLI, which
 * lists itself (measured). What an app's `kind` reads is not measured, so
 * anything that is not the CLI counts — as Rex's own default target does
 * ("the app client is used when exactly one is connected").
 */
export function appsOf(stdout: string): App[] {
  const raw = JSON.parse(stdout) as {
    clients?: { client_id?: unknown; label?: unknown; info?: { kind?: unknown; name?: unknown } }[];
  };
  const apps: App[] = [];
  for (const client of raw.clients ?? []) {
    if (typeof client.client_id !== 'string' || client.info?.kind === 'cli') continue;
    const name =
      typeof client.label === 'string' && client.label !== ''
        ? client.label
        : typeof client.info?.name === 'string'
          ? client.info.name
          : client.client_id;
    apps.push({ id: client.client_id, name });
  }
  return apps;
}

/**
 * An app as a sentence names it: "the Rex app", with the label a person gave
 * it when it has one. An app with no label goes by the product's own name
 * (`Rex`, in the owner's trial), which after "the Rex app" only reads twice.
 */
export function theRexApp(name: string): string {
  return /^rex(\.app)?$/i.test(name.trim()) ? 'the Rex app' : `the Rex app '${name}'`;
}

// -- the floor groups (where the next run is placed) ----------------------------

/** One floor's group on one server: where this machine places that floor's next run. */
export interface GroupBinding {
  readonly type: 'ward-rex-group';
  readonly workspace: string;
  readonly floor: number;
  readonly server: string;
  readonly rexSession: string;
  readonly label: string;
}

const enc = encodeURIComponent;

function groupPath(state: string, workspace: string, floor: number): string {
  return join(state, 'rex', 'groups', enc(workspace), `${floor}.json`);
}

/** Every floor group this machine placed into for one workspace. */
function groupsOf(state: string, workspace: string): GroupBinding[] {
  const dir = join(state, 'rex', 'groups', enc(workspace));
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .map((name) => readJson<GroupBinding>(join(dir, name)))
    .filter((binding): binding is GroupBinding => binding?.type === 'ward-rex-group');
}

/**
 * Forget a floor's group on this machine (design/0138-floor-close/): the
 * binding that says where the floor's next run would be placed. A closed floor
 * places no run, so the binding would only name a Rex session for nothing, and
 * be read by every relabel after. Rex's own session is left to Rex: Ward never
 * ends a group, and its windows went with their sessions. The label of the
 * group forgotten, or undefined when this machine kept none for the floor.
 */
export function forgetFloorGroup(
  workspace: string,
  floor: number,
  env: Env = process.env,
  state: string = stateDir(env),
): string | undefined {
  const path = groupPath(state, workspace, floor);
  const binding = readJson<GroupBinding>(path);
  if (binding === undefined) return undefined;
  rmSync(path, { force: true });
  return binding.type === 'ward-rex-group' ? binding.label : path;
}

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

/** Written beside itself and renamed, so a reader never sees half a binding. */
function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const staged = `${path}.${process.pid}.tmp`;
  writeFileSync(staged, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(staged, path);
}

// -- reading Rex's answers ---------------------------------------------------

interface ProcessInfo {
  readonly pid: number;
  readonly name: string;
}

/** What `block call … process` says, in the terms this host decides on. */
export interface BlockProcess {
  readonly child?: ProcessInfo;
  readonly foreground?: ProcessInfo;
  readonly lastExit?: { readonly code: number; readonly error?: string };
}

function processInfo(value: unknown): ProcessInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { pid, name } = value as { pid?: unknown; name?: unknown };
  return typeof pid === 'number' && typeof name === 'string' ? { pid, name } : undefined;
}

export function parseProcess(stdout: string): BlockProcess {
  const raw = JSON.parse(stdout) as {
    child?: unknown;
    foreground?: unknown;
    last_exit?: { exit_code?: unknown; error?: unknown } | null;
  };
  const child = processInfo(raw.child);
  const foreground = processInfo(raw.foreground);
  const exit = raw.last_exit;
  const lastExit =
    exit !== null && exit !== undefined && typeof exit.exit_code === 'number'
      ? {
          code: exit.exit_code,
          ...(typeof exit.error === 'string' ? { error: exit.error } : {}),
        }
      : undefined;
  return {
    ...(child === undefined ? {} : { child }),
    ...(foreground === undefined ? {} : { foreground }),
    ...(lastExit === undefined ? {} : { lastExit }),
  };
}

/**
 * How a kept block's program ended, in the shape tmux reports it: an exit
 * status, or the signal that ended it. Rex reports a signal as exit -1 with
 * Go's wording ("signal: killed"), which is mapped to the signal's name.
 */
export function exitOf(lastExit: NonNullable<BlockProcess['lastExit']>): {
  exitStatus?: number;
  exitSignal?: string;
} {
  if (lastExit.code >= 0) return { exitStatus: lastExit.code };
  const said = /^signal: (.+)$/.exec(lastExit.error ?? '')?.[1];
  const names: Record<string, string> = {
    killed: 'SIGKILL',
    terminated: 'SIGTERM',
    hangup: 'SIGHUP',
    interrupt: 'SIGINT',
    quit: 'SIGQUIT',
    aborted: 'SIGABRT',
  };
  return { exitSignal: said === undefined ? 'a signal' : (names[said] ?? said) };
}

interface StatusRecord {
  readonly id?: string;
  readonly state?: string;
  readonly kind?: string;
  readonly updated_at?: string;
  readonly owner?: { readonly pid?: number; readonly name?: string } | null;
}

/**
 * The run's own report, read from `program_status` and `process` together, of
 * a block still under the server instance that placed the run (the caller's
 * check): the root record (the one with no id) is believed only while the run
 * has not ended and the record's owner is the terminal's foreground process
 * now — a record left by a process that has gone is not the run's word.
 */
export function believedState(proc: BlockProcess, statusStdout: string): ProgramState {
  if (proc.lastExit !== undefined) return { outcome: 'unreported', reason: 'the run has ended' };
  const records = (JSON.parse(statusStdout) as { records?: StatusRecord[] }).records ?? [];
  const root = records.find((record) => record.id === undefined || record.id === '');
  if (root === undefined) return { outcome: 'unreported', reason: 'the run has reported nothing' };
  const owner = root.owner;
  const foreground = proc.foreground;
  if (
    owner === undefined ||
    owner === null ||
    foreground === undefined ||
    owner.pid !== foreground.pid ||
    owner.name !== foreground.name
  ) {
    const by =
      owner?.pid === undefined ? 'no known process' : `${owner.name ?? '?'} (pid ${owner.pid})`;
    const now = foreground === undefined ? 'nothing' : `${foreground.name} (pid ${foreground.pid})`;
    return {
      outcome: 'unreported',
      reason: `the report kept (${root.state ?? '?'}) was made by ${by}, and ${now} runs there now`,
    };
  }
  // The protocol says to read an unknown state as idle.
  const state: ReportedState = STATES.includes(root.state as ReportedState)
    ? (root.state as ReportedState)
    : 'idle';
  return {
    outcome: 'reported',
    state,
    ...(state === 'blocked' && root.kind !== undefined ? { blockedOn: root.kind } : {}),
    ...(root.updated_at === undefined ? {} : { at: root.updated_at }),
  };
}

/**
 * What a bound block holds after the server restarted under it
 * (design/0121-rex-host-replanned/, the table in _Adoption_): Rex puts a login
 * shell in every block and, where it trusts a program's resume record, starts
 * that program again as a job of the shell (measured on Rex 1.0.1). So the
 * shell idle at its prompt — its foreground is itself — is Rex's stand-in; a
 * job whose command line carries the session's conversation id is the run
 * Rex brought back; anything else is not Ward's. A shell that has itself ended
 * holds nothing either, and reads as the stand-in it was.
 */
export function restoredHolding(
  proc: BlockProcess,
  commandLine: string | undefined,
  conversation: string | undefined,
): Restored {
  if (proc.lastExit !== undefined) return 'shell';
  const { child, foreground } = proc;
  if (foreground === undefined || foreground.pid === child?.pid) return 'shell';
  if (conversation === undefined || conversation === '' || commandLine === undefined) {
    return 'foreign';
  }
  const words = commandLine.trim().split(/\s+/);
  return words.some((word) => word === conversation || word.includes(conversation))
    ? 'run'
    : 'foreign';
}

/**
 * The screen out of a capture: Rex prints scrollback then screen, with the
 * blank rows below the last written one left off, so the screen is the last
 * `rows` lines of what was written (design/0125-rex-host-real-workspace/).
 */
export function screenOf(capture: string, rows: number): string {
  const lines = capture.replace(/\n$/, '').split('\n');
  return lines.slice(Math.max(0, lines.length - rows)).join('\n');
}

/** A word as a POSIX shell reads it back unchanged. */
/** The command line of a process on this machine, or undefined when it cannot be read. */
function psCommandLine(pid: number): string | undefined {
  try {
    const result = Bun.spawnSync(['ps', '-o', 'args=', '-p', String(pid)], {
      stdin: 'ignore',
      timeout: CALL_TIMEOUT_MS,
    });
    const out = result.stdout.toString().trim();
    return result.exitCode === 0 && out !== '' ? out : undefined;
  } catch {
    return undefined;
  }
}

// -- the host -----------------------------------------------------------------

export interface RexHostOptions {
  /** A test's scripted Rex, standing for the program and the server. */
  readonly runner?: RexRunner;
  /** Where the floor groups are kept — this machine's Ward state unless given. */
  readonly stateDir?: string;
  /**
   * Reads a process's command line (`ps -o args=` unless given) — how a run Rex
   * brought back after its restart is told from another program.
   */
  readonly commandLine?: (pid: number) => string | undefined;
  /**
   * How the host waits between two reads while it types (a real pause unless
   * given): a scripted Rex answers at once, so its playback need not wait.
   */
  readonly pause?: (ms: number) => void;
}

/** The Rex host as built: placement, and what a restart asks, its relaunch handing back the new block. */
export type RexHost = PlacementHost &
  Omit<Restarting, 'relaunch'> & { relaunch(request: RelaunchRequest): Relaunched };

/** How long a typed line is given to read back, or to leave the line once submitted. */
const TYPE_WAIT_MS = 2000;
const TYPE_POLL_MS = 100;

/**
 * The Rex host. A placement host (design/0118-rex-host-first-slice/) that can
 * also restart a run (design/0128-rex-host-restart/): read its screen, type
 * its exit line and read it back, dismiss a question, and start it again in a
 * new block of its window. A terminal cannot join a Rex window, so attach
 * asks the Rex app to show it and observe reads its screen instead
 * (`whereIs`, `show`, design/0132-rex-host-attach-and-observe/). Arranging,
 * hand-off lines and hygiene are not offered, so the Ward side says so
 * wherever it would need them.
 */
export function rexHost(env: Env = process.env, options: RexHostOptions = {}): RexHost {
  // A scripted Rex stands for the program, so it is looked for only when it is run.
  const located: RexProgram =
    options.runner === undefined
      ? rexProgram(env)
      : { found: true, program: env.WARD_REX_BIN || 'rex', from: 'WARD_REX_BIN' };
  const program = located.found ? located.program : env.WARD_REX_BIN || 'rex';
  const server =
    env.WARD_REX_SERVER === undefined || env.WARD_REX_SERVER === ''
      ? undefined
      : env.WARD_REX_SERVER;
  // The caller's own terminal is not what any call is about: Rex reads
  // REX_BLOCK and REX_SESSION as the default target, and every call here
  // names its target.
  const clientEnv: Env = { ...env };
  for (const key of ['REX_BLOCK', 'REX_SESSION', 'OSC7577_TOKEN', 'WARD_AGENT']) {
    delete clientEnv[key];
  }
  const rex = options.runner ?? spawnRexRunner(program, serverPrefix(server), clientEnv);
  const state = options.stateDir ?? stateDir(env);
  const pause = options.pause ?? ((ms: number) => Bun.sleepSync(ms));
  /**
   * Blocks a restart holds through its run's exit (`hold`): a clean exit's
   * window is not closed on read while held, so the run can be started again
   * in it. Held for this host's life only — one restart.
   */
  const held = new Set<string>();

  type Answer =
    | { readonly ok: true; readonly stdout: string }
    | { readonly ok: false; readonly absent: boolean; readonly noServer: boolean; reason: string };

  const call = (argv: readonly string[]): Answer => {
    // A program found nowhere is said as that, never as a spawn's error: it
    // says nothing of whether a server runs, or what it holds.
    if (!located.found)
      return { ok: false, absent: false, noServer: false, reason: located.reason };
    let reply: RexReply;
    try {
      reply = rex.run(argv);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { ok: false, absent: false, noServer: false, reason: `${program}: ${reason}` };
    }
    if (reply.timedOut) {
      return {
        ok: false,
        absent: false,
        noServer: false,
        reason: `rex did not answer in ${CALL_TIMEOUT_MS}ms`,
      };
    }
    if (reply.exitCode === 0) return { ok: true, stdout: reply.stdout };
    const reason = reply.stderr.trim().replace(/^Error: /, '') || `rex exited ${reply.exitCode}`;
    return {
      ok: false,
      absent: reply.exitCode === NOT_FOUND || reply.exitCode === NO_SERVER,
      noServer: reply.exitCode === NO_SERVER,
      reason,
    };
  };

  const must = (argv: readonly string[], what: string): string => {
    const answer = call(argv);
    if (!answer.ok) throw new WardError(`rex could not ${what}: ${answer.reason}`);
    return answer.stdout;
  };

  type Who =
    | {
        readonly host: string;
        readonly instance: string;
        readonly version: string;
        readonly revision: number;
      }
    | { readonly error: string; readonly noServer: boolean };
  let identity: Who | undefined;
  /**
   * The server's identity, asked once per host: its host id names the server
   * a run was placed on, and its instance id the server's life since it last
   * started.
   */
  const whoami = (): Who => {
    if (identity !== undefined && !('error' in identity)) return identity;
    const answer = call(whoamiArgv());
    if (!answer.ok) return { error: answer.reason, noServer: answer.noServer };
    const raw = JSON.parse(answer.stdout) as {
      host_id?: unknown;
      instance_id?: unknown;
      rex_version?: unknown;
      api_revision?: unknown;
    };
    identity = {
      host: String(raw.host_id ?? ''),
      instance: String(raw.instance_id ?? ''),
      version: String(raw.rex_version ?? '?'),
      revision: typeof raw.api_revision === 'number' ? raw.api_revision : -1,
    };
    return identity;
  };

  const blockProcess = (
    block: string,
  ):
    | { outcome: 'read'; process: BlockProcess }
    | { outcome: 'absent' }
    | { outcome: 'unknown'; reason: string } => {
    const answer = call(processArgv(block));
    if (answer.ok) return { outcome: 'read', process: parseProcess(answer.stdout) };
    return answer.absent ? { outcome: 'absent' } : { outcome: 'unknown', reason: answer.reason };
  };

  /** The Rex session and window that hold a block, or that Rex holds no such block. */
  const blockPlace = (
    block: string,
  ):
    | { outcome: 'read'; rexSession: string; window: string }
    | { outcome: 'absent' }
    | { outcome: 'unknown'; reason: string } => {
    const answer = call(blockInspectArgv(block));
    if (!answer.ok) {
      return answer.absent ? { outcome: 'absent' } : { outcome: 'unknown', reason: answer.reason };
    }
    const raw = JSON.parse(answer.stdout) as {
      session_id?: unknown;
      block?: { window_id?: unknown } | null;
    };
    const rexSession = typeof raw.session_id === 'string' ? raw.session_id : '';
    const window = typeof raw.block?.window_id === 'string' ? raw.block.window_id : '';
    if (rexSession === '' || window === '') {
      return { outcome: 'unknown', reason: `rex named no window for block ${block}` };
    }
    return { outcome: 'read', rexSession, window };
  };

  /** What each Rex session is labelled — the group's name a human looks for. */
  const labels = (): Map<string, string> => {
    const answer = call(sessionsArgv());
    const named = new Map<string, string>();
    if (!answer.ok) return named;
    const raw = JSON.parse(answer.stdout) as {
      sessions?: { session_id?: unknown; label?: unknown }[];
    };
    for (const session of raw.sessions ?? []) {
      if (typeof session.session_id === 'string' && typeof session.label === 'string') {
        named.set(session.session_id, session.label);
      }
    }
    return named;
  };

  /** The floor's group on this server, when its binding names one Rex still holds. */
  const standingGroup = (workspace: string, floor: number, host: string): GroupBinding | null => {
    const binding = readJson<GroupBinding>(groupPath(state, workspace, floor));
    if (binding?.type !== 'ward-rex-group' || binding.server !== host) return null;
    const answer = call(groupWindowsArgv(binding.rexSession));
    if (answer.ok) return binding;
    if (answer.absent) return null;
    throw new WardError(`rex could not read group ${binding.label}: ${answer.reason}`);
  };

  /**
   * The latest recorded launch that binds this block: an adoption binds the
   * block its launch did, and speaks for it from then on.
   */
  const recordedRun = (block: string, recorded: RecordedRuns | undefined) =>
    recorded?.runs.findLast((run) => run.binding.block === block);

  /**
   * Whether the block holds what Rex brought back rather than what Ward
   * placed: placed under another server life and not adopted, or adopted —
   * either way the run, when there is one, is a job of the shell Rex put
   * there, never the block's first process.
   */
  const throughRestart = (
    run: NonNullable<ReturnType<typeof recordedRun>>,
    instance: string,
  ): boolean => run.binding.instanceId !== instance || run.adopted === true;

  const anotherServer = (session: string, binding: RexBinding, here: string): string =>
    `session ${session} was placed on another Rex server (${binding.hostId}); this one is ${here}`;

  /** What a block holds after a restart, by its process and the session's conversation. */
  const holding = (proc: BlockProcess, recorded: RecordedRuns | undefined): Restored => {
    const pid = proc.foreground?.pid;
    const line =
      pid === undefined || pid === proc.child?.pid
        ? undefined
        : (options.commandLine ?? psCommandLine)(pid);
    return restoredHolding(proc, line, recorded?.conversation);
  };

  type RunRead =
    | { readonly outcome: 'run'; readonly process: BlockProcess }
    | { readonly outcome: 'absent' }
    | { readonly outcome: 'withheld'; readonly reason: string }
    | { readonly outcome: 'unknown'; readonly reason: string };

  /**
   * The run a line may be typed into, read from the block's process before
   * anything is sent (design/0128-rex-host-restart/): a block the record binds
   * to the session, on this server, under the instance that placed it, whose
   * program has not ended and holds the terminal's foreground itself. `rex
   * send` into a block whose program has ended still succeeds (0121,
   * measured), so this read is what keeps a line from going into anything but
   * the run it was meant for.
   */
  const runToType = (block: string, session: string, recorded?: RecordedRuns): RunRead => {
    const run = recordedRun(block, recorded);
    if (run === undefined) {
      return {
        outcome: 'withheld',
        reason: `block ${block} is not one the record of '${session}' binds`,
      };
    }
    const who = whoami();
    if ('error' in who) {
      return who.noServer ? { outcome: 'absent' } : { outcome: 'unknown', reason: who.error };
    }
    if (run.binding.hostId !== who.host) {
      return { outcome: 'unknown', reason: anotherServer(session, run.binding, who.host) };
    }
    if (run.binding.instanceId !== who.instance) {
      return { outcome: 'withheld', reason: restoredRefusal(block, recorded, 'type') };
    }
    const read = blockProcess(block);
    if (read.outcome !== 'read') return read;
    const { child, foreground, lastExit } = read.process;
    if (lastExit !== undefined) return { outcome: 'withheld', reason: 'its run has ended' };
    // An adopted run is a job of the shell Rex put in the block: typed into
    // only while that job is still the session's conversation.
    if (run.adopted === true) {
      if (holding(read.process, recorded) === 'run')
        return { outcome: 'run', process: read.process };
      const now =
        foreground === undefined ? 'nothing' : `${foreground.name} (pid ${foreground.pid})`;
      return {
        outcome: 'withheld',
        reason: `its terminal's foreground is ${now}, not the run Rex brought back and Ward adopted`,
      };
    }
    if (child === undefined || foreground === undefined || foreground.pid !== child.pid) {
      const now =
        foreground === undefined ? 'nothing' : `${foreground.name} (pid ${foreground.pid})`;
      return {
        outcome: 'withheld',
        reason: `its terminal's foreground is ${now}, not the run Ward placed there`,
      };
    }
    return { outcome: 'run', process: read.process };
  };

  /** The block's screen now, or null when it could not be read. */
  const screenNow = (block: string): string | null => {
    const size = call(sizeArgv(block));
    if (!size.ok) return null;
    const rows = (JSON.parse(size.stdout) as { rows?: unknown }).rows;
    const captured = call(captureArgv(block));
    if (!captured.ok) return null;
    return screenOf(captured.stdout, typeof rows === 'number' ? rows : 0);
  };

  /** The state the run reports while it is busy — working, or blocked on a question — else undefined. */
  const reportsBusy = (block: string, proc: BlockProcess): string | undefined => {
    const status = call(programStatusArgv(block));
    if (!status.ok) return undefined;
    const said = believedState(proc, status.stdout);
    return said.outcome === 'reported' && (said.state === 'working' || said.state === 'blocked')
      ? said.state
      : undefined;
  };

  const notRun = (read: Exclude<RunRead, { outcome: 'run' }>): TypeResult =>
    read.outcome === 'absent'
      ? { outcome: 'absent' }
      : read.outcome === 'withheld'
        ? { outcome: 'withheld', reason: read.reason }
        : { outcome: 'unknown', reason: read.reason };

  /**
   * Read until `done` holds or the typing wait runs out — first after one
   * pause, since what was just sent reaches the screen a beat later.
   */
  const until = <T>(read: () => T, done: (seen: T) => boolean): { seen: T; waited: number } => {
    pause(TYPE_POLL_MS);
    let seen = read();
    let waited = TYPE_POLL_MS;
    for (; !done(seen) && waited < TYPE_WAIT_MS; waited += TYPE_POLL_MS) {
      pause(TYPE_POLL_MS);
      seen = read();
    }
    return { seen, waited };
  };

  /**
   * Why a block that has been through a restart of the server is left alone:
   * what it holds now, read and said truthfully (the run Rex brought back, a
   * shell Rex put there, or another program). A line is typed into none of
   * them before adoption; a close refuses only another program, which is not
   * the session's (design/0131-rex-host-restore-and-reboot/).
   */
  const restoredRefusal = (
    window: string,
    recorded: RecordedRuns | undefined,
    act: 'close' | 'type' = 'close',
  ): string => {
    const block = `block ${window}`;
    const since = `${block} has been through a restart of the Rex server since Ward placed it`;
    const endIt = ' (ward doctor names the command that ends it)';
    const typing = act === 'type' ? ' — Ward types nothing into it' : undefined;
    const read = blockProcess(window);
    if (read.outcome !== 'read') {
      const why = read.outcome === 'absent' ? 'Rex no longer holds it' : read.reason;
      const left = typing ?? ' — Ward leaves it standing';
      return `${since}, and what it holds now could not be read (${why})${left}`;
    }
    switch (holding(read.process, recorded)) {
      case 'run':
        return (
          `${since}, and Rex brought this session's conversation back in it by itself; Ward has ` +
          'not adopted that run' +
          (typing ?? ' (ward session resume adopts it)')
        );
      case 'shell':
        return (
          `${since}, and holds a shell Rex started where the run was, not the run` +
          (typing ?? `; Ward leaves it standing${endIt}`)
        );
      case 'foreign':
        return (
          `${since}, and another program runs in it now, not the run` +
          (typing ?? ` — ending it would end that${endIt}`)
        );
    }
  };

  /**
   * Where a run the record binds stands now: its Rex session and tab, by
   * label and id (design/0132-rex-host-attach-and-observe/).
   */
  const whereabouts = (block: string, session: string, recorded: RecordedRuns): WhereResult => {
    const run = recordedRun(block, recorded);
    if (run === undefined) {
      return {
        outcome: 'absent',
        reason: `block ${block} is not one the record of '${session}' binds`,
      };
    }
    const who = whoami();
    if ('error' in who) {
      return who.noServer
        ? { outcome: 'absent', reason: who.error }
        : { outcome: 'unknown', reason: who.error };
    }
    if (run.binding.hostId !== who.host) {
      return { outcome: 'unknown', reason: anotherServer(session, run.binding, who.host) };
    }
    const place = blockPlace(block);
    if (place.outcome === 'absent') return { outcome: 'absent', reason: 'the window is gone' };
    if (place.outcome === 'unknown') return place;
    const listed = call(groupWindowsArgv(place.rexSession));
    if (!listed.ok) {
      return listed.absent
        ? { outcome: 'absent', reason: 'the window is gone' }
        : { outcome: 'unknown', reason: listed.reason };
    }
    const raw = JSON.parse(listed.stdout) as {
      label?: unknown;
      windows?: { window_id?: unknown; label?: unknown }[];
    };
    const tab = raw.windows?.find((window) => window.window_id === place.window)?.label;
    return {
      outcome: 'read',
      where: {
        ...(server === undefined ? {} : { server }),
        group: typeof raw.label === 'string' && raw.label !== '' ? raw.label : place.rexSession,
        groupId: place.rexSession,
        tab: typeof tab === 'string' && tab !== '' ? tab : place.window,
        tabId: place.window,
        window: block,
      },
    };
  };

  type Chosen =
    | { readonly outcome: 'one'; readonly app: App }
    | { readonly outcome: 'none'; readonly not: { why: NotShown; reason: string } }
    | { readonly outcome: 'unknown'; readonly reason: string };

  /**
   * The one app to ask: the one showing the caller's own Rex session, when the
   * caller runs in a Rex terminal of this server and exactly one app shows it;
   * else the one app connected to the server. Several, and none of them the
   * caller's, is a choice Ward does not make: showing a session on every
   * device a person owns is not what they asked.
   */
  const chooseApp = (from: string | undefined): Chosen => {
    if (from !== undefined && from !== '') {
      // A block of another server (the caller's terminal is not on the one
      // Ward was pointed at) is not found here: the rule below decides.
      const theirs = call(clientsArgv(from));
      if (theirs.ok) {
        const apps = appsOf(theirs.stdout);
        if (apps.length === 1 && apps[0] !== undefined) return { outcome: 'one', app: apps[0] };
      }
    }
    const all = call(clientsArgv());
    if (!all.ok) return { outcome: 'unknown', reason: all.reason };
    const apps = appsOf(all.stdout);
    if (apps.length === 1 && apps[0] !== undefined) return { outcome: 'one', app: apps[0] };
    if (apps.length === 0) {
      return {
        outcome: 'none',
        not: { why: 'no-app', reason: 'no Rex app is connected to the server' },
      };
    }
    return {
      outcome: 'none',
      not: {
        why: 'several-apps',
        reason:
          `${apps.length} Rex apps are connected (${apps.map((app) => app.name).join(', ')}) ` +
          'and none shows the terminal this was asked from',
      },
    };
  };

  /** The command a human runs to end one window of this server. */
  const closeCommand = (rexSession: string, window: string): string =>
    spokenCommand([
      spokenProgram('rex', program, env),
      ...(server === undefined ? [] : ['-S', server]),
      ...closeWindowArgv(rexSession, window),
    ]);

  return {
    kind: 'rex',
    check(): HostCheck {
      const who = whoami();
      if ('error' in who) {
        return who.noServer
          ? {
              usable: false,
              reason: `${who.error} — Ward never starts a Rex server; start Rex, then try again`,
            }
          : { usable: false, reason: who.error, runsUnknown: true };
      }
      if (who.revision < MINIMUM_API_REVISION) {
        return {
          usable: false,
          reason:
            `the Rex server speaks API revision ${who.revision}, and Ward's Rex host needs ` +
            `${MINIMUM_API_REVISION} or later — update Rex`,
        };
      }
      return {
        usable: true,
        version: `rex ${who.version} (api ${who.revision})`,
        ...(options.runner === undefined && located.found
          ? { program: programSource(located) }
          : {}),
      };
    },
    prepare(): void {
      // Nothing to make ready: the server is the human's, and `check` has
      // already proved it answers. Ward never starts one.
    },
    place(request: PlaceRequest): Placement {
      const who = whoami();
      if ('error' in who) throw new WardError(`rex could not be reached: ${who.error}`);
      const { workspace, floor } = request.group;
      const existing = standingGroup(workspace, floor, who.host);
      // The group and the tab wear the floor's emoji from the start
      // (design/0137-rex-floor-identity/); a group already standing was
      // brought to its name before this placement (`relabel`).
      const labelled = { ...request, label: tabLabel(request.label, request.naming) };
      let group: string;
      let block: string;
      if (existing === null) {
        group = groupLabel(request.naming);
        const made = JSON.parse(must(newGroupArgv(group, labelled), `create group ${group}`)) as {
          session_id: string;
          initial_windows: { window_id: string; block_ids: string[] }[];
        };
        block = made.initial_windows[0]?.block_ids[0] ?? '';
        writeJson(groupPath(state, workspace, floor), {
          type: 'ward-rex-group',
          workspace,
          floor,
          server: who.host,
          rexSession: made.session_id,
          label: group,
        } satisfies GroupBinding);
      } else {
        group = existing.label;
        const made = JSON.parse(
          must(newWindowArgv(existing.rexSession, labelled), `create a window in ${group}`),
        ) as { window_id: string; block_ids: string[] };
        block = made.block_ids[0] ?? '';
      }
      if (block === '') throw new WardError(`rex created no window for the run in ${group}`);
      return {
        group,
        window: block,
        createdGroup: existing === null,
        binding: { block, hostId: who.host, instanceId: who.instance },
      };
    },
    find(session: string, recorded?: RecordedRuns): FindResult {
      const runs = recorded?.runs ?? [];
      if (recorded === undefined || runs.length === 0) return { outcome: 'answered', windows: [] };
      const who = whoami();
      if ('error' in who) {
        // No server at all is absence: nothing Ward placed is running.
        return who.noServer
          ? { outcome: 'answered', windows: [] }
          : { outcome: 'unknown', reason: who.error };
      }
      const windows: FoundWindow[] = [];
      let named: Map<string, string> | undefined;
      // An adoption binds the block its launch did: the latest launch that
      // binds a block is the one that speaks for it.
      const speaking = new Map(runs.map((run, index) => [run.binding.block, index]));
      for (const [index, run] of runs.entries()) {
        if (speaking.get(run.binding.block) !== index) continue;
        const { binding } = run;
        if (binding.hostId !== who.host) {
          return { outcome: 'unknown', reason: anotherServer(session, binding, who.host) };
        }
        const where = blockPlace(binding.block);
        if (where.outcome === 'unknown') return { outcome: 'unknown', reason: where.reason };
        if (where.outcome === 'absent') continue;
        const read = blockProcess(binding.block);
        if (read.outcome === 'unknown') return { outcome: 'unknown', reason: read.reason };
        if (read.outcome === 'absent') continue;
        // What Rex brought back stands as a job of the shell it put in the
        // block, adopted or not: read by its command line, never by the
        // block's own exit (design/0131-rex-host-restore-and-reboot/).
        const restored = throughRestart(run, who.instance)
          ? holding(read.process, recorded)
          : undefined;
        const ended = restored === undefined ? read.process.lastExit : undefined;
        // A clean exit's window is closed on the next read, within the server
        // instance that placed it (design/0121-rex-host-replanned/): Rex keeps
        // every window open so a failure's is kept, and tmux closes a clean
        // one itself (design/0070-clean-exit-closes-window/). Nothing runs in
        // it, so closing it ends nothing.
        // A block a restart holds is left for the run it is about to start.
        if (ended !== undefined && ended.code === 0 && !held.has(binding.block)) {
          // An earlier run's block that a restart left standing beside the
          // run it started (design/0128-rex-host-restart/) is closed alone:
          // its window holds the newer run.
          const latest = runs.at(-1)?.binding.block === binding.block;
          const closed = call(
            latest
              ? closeWindowArgv(where.rexSession, where.window)
              : closeBlockArgv(binding.block),
          );
          if (closed.ok || closed.absent) continue;
        }
        named ??= labels();
        windows.push({
          window: binding.block,
          groups: [
            { name: named.get(where.rexSession) ?? where.rexSession, stamp: recorded.group },
          ],
          tags: { session, epoch: run.epoch },
          // An adopted run that has ended leaves Rex's shell behind: the run
          // is over, and how it ended is not kept (0121, measured).
          dead: ended !== undefined || (run.adopted === true && restored === 'shell'),
          ...(ended === undefined ? {} : exitOf(ended)),
          // What a restart brought back, read here: an adopted run that is
          // still the conversation reads as any run Ward placed.
          ...(restored === undefined || (run.adopted === true && restored === 'run')
            ? {}
            : { restored }),
        });
      }
      return { outcome: 'answered', windows };
    },
    close(window: string, session: string, recorded?: RecordedRuns): CloseResult {
      const run = recordedRun(window, recorded);
      if (run === undefined) {
        return {
          outcome: 'refused',
          reason: `block ${window} is not one the record of '${session}' binds`,
        };
      }
      const who = whoami();
      if ('error' in who) {
        return who.noServer ? { outcome: 'absent' } : { outcome: 'unknown', reason: who.error };
      }
      if (run.binding.hostId !== who.host) {
        return { outcome: 'unknown', reason: anotherServer(session, run.binding, who.host) };
      }
      // Through a restart the session's close ends its window when it holds
      // the conversation Rex brought back (adopted or not: the block the
      // record binds, and the conversation on its job's command line) or
      // Rex's shell in its place, and refuses anything else
      // (design/0131-rex-host-restore-and-reboot/).
      if (throughRestart(run, who.instance)) {
        const read = blockProcess(window);
        if (read.outcome === 'absent') return { outcome: 'absent' };
        if (read.outcome === 'unknown' || holding(read.process, recorded) === 'foreign') {
          return { outcome: 'refused', reason: restoredRefusal(window, recorded) };
        }
      }
      const where = blockPlace(window);
      if (where.outcome === 'unknown') return { outcome: 'unknown', reason: where.reason };
      if (where.outcome === 'absent') return { outcome: 'absent' };
      const closed = call(closeWindowArgv(where.rexSession, where.window));
      if (closed.ok) return { outcome: 'closed' };
      return closed.absent ? { outcome: 'absent' } : { outcome: 'unknown', reason: closed.reason };
    },
    programState(window: string, session: string, recorded?: RecordedRuns): ProgramState {
      const run = recordedRun(window, recorded);
      if (run === undefined)
        return { outcome: 'unreported', reason: `no run of ${session} placed there` };
      const who = whoami();
      if ('error' in who) return { outcome: 'unreported', reason: who.error };
      if (run.binding.hostId !== who.host) {
        return { outcome: 'unreported', reason: 'the run was placed on another Rex server' };
      }
      const read = blockProcess(window);
      if (read.outcome !== 'read') {
        return {
          outcome: 'unreported',
          reason: read.outcome === 'absent' ? 'the window is gone' : read.reason,
        };
      }
      // After a restart, only the run Rex brought back speaks for the session.
      if (throughRestart(run, who.instance) && holding(read.process, recorded) !== 'run') {
        return { outcome: 'unreported', reason: 'the window no longer holds the run' };
      }
      const status = call(programStatusArgv(window));
      if (!status.ok) return { outcome: 'unreported', reason: status.reason };
      return believedState(read.process, status.stdout);
    },
    screen(window: string, session: string, recorded?: RecordedRuns): ScreenResult {
      const run = recordedRun(window, recorded);
      if (run === undefined) {
        return {
          outcome: 'absent',
          reason: `block ${window} is not one the record of '${session}' binds`,
        };
      }
      const who = whoami();
      if ('error' in who) {
        return who.noServer
          ? { outcome: 'absent', reason: who.error }
          : { outcome: 'unknown', reason: who.error };
      }
      if (run.binding.hostId !== who.host) {
        return { outcome: 'unknown', reason: anotherServer(session, run.binding, who.host) };
      }
      const read = blockProcess(window);
      if (read.outcome === 'absent') return { outcome: 'absent', reason: 'the window is gone' };
      if (read.outcome === 'unknown') return { outcome: 'unknown', reason: read.reason };
      if (read.process.lastExit !== undefined) {
        return { outcome: 'absent', reason: 'the run has ended' };
      }
      if (throughRestart(run, who.instance) && holding(read.process, recorded) !== 'run') {
        return { outcome: 'absent', reason: 'the window no longer holds the run' };
      }
      const size = call(sizeArgv(window));
      if (!size.ok) return { outcome: 'unknown', reason: size.reason };
      const rows = (JSON.parse(size.stdout) as { rows?: unknown }).rows;
      const captured = call(captureArgv(window));
      if (!captured.ok) return { outcome: 'unknown', reason: captured.reason };
      return {
        outcome: 'read',
        screen: screenOf(captured.stdout, typeof rows === 'number' ? rows : 0),
      };
    },
    survey(request: SurveyRequest): Survey {
      const who = whoami();
      if ('error' in who) {
        return who.noServer
          ? { outcome: 'answered', groups: [], windows: [] }
          : { outcome: 'unknown', reason: who.error };
      }
      // The workspace's groups on this server: the ones this machine placed
      // into, any wearing a name the workspace gives a floor's group, and any
      // that holds a block an open record binds here.
      const sessions = new Set(
        groupsOf(state, request.workspace)
          .filter((group) => group.server === who.host)
          .map((group) => group.rexSession),
      );
      if (request.names.length > 0) {
        for (const [rexSession, label] of labels()) {
          if (request.names.some((name) => wearsName(label, name))) sessions.add(rexSession);
        }
      }
      for (const binding of request.blocks) {
        if (binding.hostId !== who.host) continue;
        const where = blockPlace(binding.block);
        if (where.outcome === 'unknown') return { outcome: 'unknown', reason: where.reason };
        if (where.outcome === 'read') sessions.add(where.rexSession);
      }
      const groups: string[] = [];
      const windows: SurveyedWindow[] = [];
      for (const rexSession of [...sessions].sort()) {
        const answer = call(groupWindowsArgv(rexSession));
        if (!answer.ok) {
          if (answer.absent) continue;
          return { outcome: 'unknown', reason: answer.reason };
        }
        const raw = JSON.parse(answer.stdout) as {
          label?: unknown;
          windows?: {
            window_id?: unknown;
            label?: unknown;
            layers?: { blocks?: { block_id?: unknown }[] }[];
          }[];
        };
        const group = typeof raw.label === 'string' ? raw.label : rexSession;
        groups.push(group);
        for (const window of raw.windows ?? []) {
          if (typeof window.window_id !== 'string') continue;
          const blocks = (window.layers ?? [])
            .flatMap((layer) => layer.blocks ?? [])
            .map((block) => block.block_id)
            .filter((id): id is string => typeof id === 'string');
          windows.push({
            group,
            window: window.window_id,
            label: typeof window.label === 'string' ? window.label : '',
            blocks,
            closeCommand: closeCommand(rexSession, window.window_id),
          });
        }
      }
      return { outcome: 'answered', groups, windows };
    },
    relabel(request: RelabelRequest): Relabelled {
      const { workspace } = request;
      const none: Relabelled = { renamed: [], failed: [], restamped: [], groups: [] };
      const bound = groupsOf(state, workspace).sort((a, b) => a.floor - b.floor);
      // A machine that never placed a run of this workspace in Rex, and holds
      // no record of one, asks Rex nothing at all.
      if (bound.length === 0 && request.windows.length === 0) return none;
      const who = whoami();
      if ('error' in who) return who.noServer ? none : { ...none, failed: [who.error] };
      const renamed: string[] = [];
      const failed: string[] = [];
      const restamped: string[] = [];

      // Each group this machine placed into, by the floor it holds now: a group
      // kept under a number its floor has left is moved to the floor's new
      // number first (design/0081-floor-renumber/), so the next placement on
      // that floor finds it, and it is named for the floor it now belongs to.
      const floors = new Map<string, number>();
      for (const binding of bound) {
        if (binding.server !== who.host) continue;
        let floor = binding.floor;
        const to = request.retired.get(binding.floor);
        if (to !== undefined) {
          const taken = readJson<GroupBinding>(groupPath(state, workspace, to));
          if (taken?.type === 'ward-rex-group' && taken.server === who.host) {
            failed.push(
              `${binding.label}: floor ${to} already has a Rex session here (${taken.label}), ` +
                `so this one stays under floor ${binding.floor}`,
            );
          } else {
            writeJson(groupPath(state, workspace, to), { ...binding, floor: to });
            rmSync(groupPath(state, workspace, binding.floor), { force: true });
            restamped.push(`${binding.label} restamped floor ${binding.floor} → ${to}`);
            floor = to;
          }
        }
        if (!floors.has(binding.rexSession)) floors.set(binding.rexSession, floor);
      }

      type GroupRead = {
        readonly label: string;
        readonly windows: readonly { id: string; label: string; blocks: readonly string[] }[];
      };
      const read = new Map<string, GroupRead>();
      const readGroup = (rexSession: string): void => {
        const answer = call(groupWindowsArgv(rexSession));
        if (!answer.ok) {
          // A group Rex no longer holds is nothing to name.
          if (!answer.absent) failed.push(`${rexSession}: ${answer.reason}`);
          return;
        }
        const raw = JSON.parse(answer.stdout) as {
          label?: unknown;
          windows?: {
            window_id?: unknown;
            label?: unknown;
            layers?: { blocks?: { block_id?: unknown }[] }[];
          }[];
        };
        read.set(rexSession, {
          label: typeof raw.label === 'string' ? raw.label : '',
          windows: (raw.windows ?? []).flatMap((window) =>
            typeof window.window_id === 'string'
              ? [
                  {
                    id: window.window_id,
                    label: typeof window.label === 'string' ? window.label : '',
                    blocks: (window.layers ?? [])
                      .flatMap((layer) => layer.blocks ?? [])
                      .map((block) => block.block_id)
                      .filter((id): id is string => typeof id === 'string'),
                  },
                ]
              : [],
          ),
        });
      };
      for (const rexSession of floors.keys()) readGroup(rexSession);

      // The runs the records bind here, and any group holding one that this
      // machine's state does not name (forgotten, or placed by an older Ward).
      const runs = new Map(
        request.windows
          .filter((run) => run.binding.hostId === who.host)
          .map((run) => [run.binding.block, run]),
      );
      const seen = new Set(
        [...read.values()].flatMap((group) => group.windows.flatMap((window) => window.blocks)),
      );
      for (const [block, run] of runs) {
        if (seen.has(block)) continue;
        const place = blockPlace(block);
        if (place.outcome === 'unknown') failed.push(`${block}: ${place.reason}`);
        if (place.outcome !== 'read' || floors.has(place.rexSession)) continue;
        floors.set(place.rexSession, run.floor);
        readGroup(place.rexSession);
      }

      // Each group and each run's tab to the name the records give it now, in
      // place, by id; a window no open record binds keeps the name it has.
      const naming = new Map(request.groups.map((group) => [group.floor, group.naming]));
      const groups: { floor: number; name: string }[] = [];
      for (const [rexSession, floor] of floors) {
        const group = read.get(rexSession);
        if (group === undefined) continue;
        const wanted = naming.get(floor);
        let wears = group.label;
        if (wanted !== undefined) {
          const label = groupLabel(wanted);
          if (group.label !== label) {
            const done = call(renameSessionArgv(rexSession, label));
            if (done.ok) {
              renamed.push(`${group.label} is now ${label}`);
              wears = label;
            } else if (!done.absent) {
              failed.push(`${group.label}: ${done.reason}`);
            }
          }
          for (const window of group.windows) {
            const run = window.blocks.map((block) => runs.get(block)).find((r) => r !== undefined);
            if (run === undefined) continue;
            const tab = tabLabel(run.label, wanted);
            if (window.label === tab) continue;
            const done = call(renameWindowArgv(rexSession, window.id, tab));
            if (!done.ok && !done.absent) failed.push(`${window.label}: ${done.reason}`);
          }
        }
        // The state's binding says what the group is called, for the next
        // placement's report.
        const path = groupPath(state, workspace, floor);
        const binding = readJson<GroupBinding>(path);
        if (
          binding?.type === 'ward-rex-group' &&
          binding.rexSession === rexSession &&
          binding.label !== wears
        ) {
          writeJson(path, { ...binding, label: wears } satisfies GroupBinding);
        }
        groups.push({ floor, name: wears });
      }
      return { renamed, failed, restamped, groups };
    },
    // -- what a restart brought back (design/0131-rex-host-restore-and-reboot/) --
    adopt(window: string, session: string, recorded: RecordedRuns): AdoptResult {
      const run = recordedRun(window, recorded);
      if (run === undefined) {
        return {
          outcome: 'refused',
          reason: `block ${window} is not one the record of '${session}' binds`,
        };
      }
      const who = whoami();
      if ('error' in who) return { outcome: 'unknown', reason: who.error };
      if (run.binding.hostId !== who.host) {
        return { outcome: 'unknown', reason: anotherServer(session, run.binding, who.host) };
      }
      if (run.binding.instanceId === who.instance) {
        return {
          outcome: 'refused',
          reason: `block ${window} has not been through a restart of the Rex server since its run was placed or adopted`,
        };
      }
      const read = blockProcess(window);
      if (read.outcome === 'absent') {
        return { outcome: 'refused', reason: `Rex no longer holds block ${window}` };
      }
      if (read.outcome === 'unknown') return { outcome: 'unknown', reason: read.reason };
      const holds = holding(read.process, recorded);
      if (holds !== 'run') {
        return {
          outcome: 'refused',
          reason:
            holds === 'shell'
              ? `block ${window} holds a shell Rex started where the run was, not the run`
              : `another program runs in block ${window}, not this session's conversation`,
        };
      }
      return {
        outcome: 'adopt',
        binding: { block: window, hostId: who.host, instanceId: who.instance },
      };
    },
    clearRestored(window: string, session: string, recorded: RecordedRuns): CloseResult {
      const run = recordedRun(window, recorded);
      if (run === undefined) {
        return {
          outcome: 'refused',
          reason: `block ${window} is not one the record of '${session}' binds`,
        };
      }
      const who = whoami();
      if ('error' in who) {
        return who.noServer ? { outcome: 'absent' } : { outcome: 'unknown', reason: who.error };
      }
      if (run.binding.hostId !== who.host) {
        return { outcome: 'unknown', reason: anotherServer(session, run.binding, who.host) };
      }
      if (!throughRestart(run, who.instance)) {
        return {
          outcome: 'refused',
          reason: `block ${window} holds the run Ward placed, not a shell Rex left after a restart`,
        };
      }
      // Read again now: only Rex's own idle shell is closed, never a shell
      // someone has started using, and never a run.
      const read = blockProcess(window);
      if (read.outcome === 'absent') return { outcome: 'absent' };
      if (read.outcome === 'unknown') return { outcome: 'unknown', reason: read.reason };
      const holds = holding(read.process, recorded);
      if (holds === 'run') {
        return {
          outcome: 'refused',
          reason: `block ${window} holds this session's conversation again, not an idle shell — Ward leaves it running`,
        };
      }
      if (holds === 'foreign') {
        return { outcome: 'refused', reason: restoredRefusal(window, recorded) };
      }
      const where = blockPlace(window);
      if (where.outcome === 'unknown') return { outcome: 'unknown', reason: where.reason };
      if (where.outcome === 'absent') return { outcome: 'absent' };
      const closed = call(closeWindowArgv(where.rexSession, where.window));
      if (closed.ok) return { outcome: 'closed' };
      return closed.absent ? { outcome: 'absent' } : { outcome: 'unknown', reason: closed.reason };
    },
    whereToWatch(group: string): string {
      return `in the Rex app, session '${group}'`;
    },
    // -- joining from an app (design/0132-rex-host-attach-and-observe/) ---------
    whereIs: whereabouts,
    show(request: ShowRequest): ShowResult {
      const found = whereabouts(request.window, request.session, request.recorded);
      if (found.outcome !== 'read') return found;
      const { where } = found;
      const focused = call(focusArgv(where.window, where.groupId));
      if (!focused.ok) {
        return focused.absent
          ? { outcome: 'absent', reason: 'the window is gone' }
          : { outcome: 'unknown', reason: focused.reason };
      }
      const app = chooseApp(request.from);
      if (app.outcome === 'unknown') return app;
      if (app.outcome === 'none') return { outcome: 'not-shown', where, ...app.not };
      const asked = call(selectArgv(app.app.id, where.groupId, where.tabId));
      if (asked.ok) return { outcome: 'shown', where, client: app.app.name };
      return {
        outcome: 'not-shown',
        where,
        why: 'refused',
        reason: `${theRexApp(app.app.name)} did not show it, saying: ${asked.reason}`,
      };
    },
    // -- restarting (design/0128-rex-host-restart/) ------------------------------
    typeLine(request: TypeRequest): TypeResult {
      const { window: block, session, text } = request;
      if (!TYPEABLE.test(text)) {
        return { outcome: 'withheld', reason: 'the line is not one line of printable ASCII' };
      }
      const first = runToType(block, session, request.recorded);
      if (first.outcome !== 'run') return notRun(first);
      const look = (): { screen: string; read: InputLine | null } | null => {
        const screen = screenNow(block);
        return screen === null ? null : { screen, read: request.inputLine(screen) };
      };
      const shown = look();
      if (shown === null || shown.read === null) {
        return {
          outcome: 'withheld',
          reason: 'its screen does not show an input line',
          why: 'no-prompt',
        };
      }
      if (request.ready !== undefined && !request.ready(shown.screen)) {
        return { outcome: 'withheld', reason: 'its run is in the middle of a turn', why: 'busy' };
      }
      const busyFirst = reportsBusy(block, first.process);
      if (busyFirst !== undefined) {
        return { outcome: 'withheld', reason: `it reports itself ${busyFirst}`, why: 'busy' };
      }
      const typed = call(sendArgv(block, text));
      if (!typed.ok) return { outcome: 'unknown', reason: typed.reason };
      const wanted = squash(text);
      const holds = (seen: InputLine | null | undefined): boolean =>
        seen !== null &&
        seen !== undefined &&
        seen.completing !== true &&
        squash(seen.text) === wanted;
      // Every line typed and not submitted is taken back, as tmux takes it
      // back (design/0102-restart-at-real-prompts/): as many backspaces as
      // were typed, sent only when the line ends with them, and believed only
      // when the line then reads as it did before.
      const takeBack = (seen: InputLine, failure: string): TypeResult => {
        const now = squash(seen.text);
        const before = now.slice(0, now.length - wanted.length);
        const restored = (read: InputLine | null | undefined): boolean => {
          if (read === null || read === undefined) return false;
          const line = squash(read.text);
          if (before !== '') return line === before;
          return line === '' || !(wanted.startsWith(line) || line.includes(wanted));
        };
        const erase = keysArgv(
          block,
          Array.from(text, () => 'backspace'),
        );
        if (now.endsWith(wanted) && call(erase).ok) {
          if (restored(until(look, (again) => restored(again?.read)).seen?.read)) {
            return before !== ''
              ? {
                  outcome: 'withheld',
                  reason: 'its input line already held text — put back as it was',
                  why: 'draft',
                }
              : { outcome: 'withheld', reason: `${failure} — not submitted, and taken back` };
          }
        }
        return {
          outcome: 'unknown',
          reason: `${failure} — not submitted; the typed text may remain on its input line`,
        };
      };
      const back = until(look, (seen) => holds(seen?.read));
      const seen = back.seen?.read ?? null;
      if (seen === null) {
        return {
          outcome: 'unknown',
          reason:
            'its screen stopped showing an input line as the line was typed — not submitted; ' +
            'the typed text may have gone to whatever took its place',
        };
      }
      if (!holds(seen)) {
        return takeBack(
          seen,
          squash(seen.text) === wanted
            ? 'a menu stayed open against its input line'
            : 'its input line did not read back as typed',
        );
      }
      // Rex sends a key whatever the screen shows — it has no key sent only
      // while rows still read the same, as tmux has — so everything the line
      // rests on is read again just before Enter goes: still the run, not
      // busy by its own word, and the line still alone on its input line.
      // What stays is the time one call takes between this read and the key.
      const still = runToType(block, session, request.recorded);
      if (still.outcome !== 'run') {
        return still.outcome === 'withheld'
          ? takeBack(seen, `${still.reason} before the line could be submitted`)
          : notRun(still);
      }
      const busyNow = reportsBusy(block, still.process);
      if (busyNow !== undefined) {
        return takeBack(seen, `it reported itself ${busyNow} before the line could be submitted`);
      }
      const last = look();
      if (last === null || last.read === null) {
        return {
          outcome: 'unknown',
          reason:
            'its screen stopped showing an input line before the line could be submitted — ' +
            'not submitted; the typed text may remain',
        };
      }
      if (!holds(last.read)) {
        return takeBack(last.read, 'its screen changed before the line could be submitted');
      }
      const sent = call(keysArgv(block, ['enter']));
      if (!sent.ok) return { outcome: 'unknown', reason: sent.reason };
      // A run the line ended has ended; one still going must show the line gone.
      const ended = (): boolean => {
        const now = blockProcess(block);
        return now.outcome !== 'read' || now.process.lastExit !== undefined;
      };
      const after = until(
        () => (ended() ? null : (look()?.read?.text ?? null)),
        (line) => line === null || squash(line) !== wanted,
      ).seen;
      if (after !== null && squash(after) === wanted) {
        return { outcome: 'unknown', reason: 'typed and submitted, but the line is still there' };
      }
      return { outcome: 'typed' };
    },
    dismiss(request: DismissRequest): DismissResult {
      const { window: block, session } = request;
      const first = runToType(block, session, request.recorded);
      if (first.outcome === 'absent') return { outcome: 'absent' };
      if (first.outcome !== 'run') return { outcome: 'unknown', reason: first.reason };
      const look = (): ExitQuestion | null | undefined => {
        const screen = screenNow(block);
        return screen === null ? undefined : request.question(screen);
      };
      const asked = look();
      if (asked === undefined) return { outcome: 'unknown', reason: 'could not read its screen' };
      if (asked === null) return { outcome: 'none' };
      const sent = call(keysArgv(block, ['escape']));
      if (!sent.ok) return { outcome: 'unknown', reason: sent.reason };
      if (until(look, (now) => now === null).seen === null) return { outcome: 'dismissed' };
      return { outcome: 'unknown', reason: `${request.key} was sent and the question stayed` };
    },
    hold(window: string): boolean {
      held.add(window);
      return true;
    },
    release(window: string): boolean {
      held.delete(window);
      return true;
    },
    relaunch(request: RelaunchRequest): Relaunched {
      const old = request.window;
      const run = recordedRun(old, request.recorded);
      if (run === undefined) {
        throw new WardError(`block ${old} is not one the record of '${request.session}' binds`);
      }
      const who = whoami();
      if ('error' in who) throw new WardError(`rex could not be reached: ${who.error}`);
      const read = blockProcess(old);
      if (read.outcome !== 'read') {
        throw new WardError(
          `block ${old} could not be read before the run was started again: ` +
            (read.outcome === 'absent' ? 'it is gone' : read.reason),
        );
      }
      // An adopted run that ended leaves Rex's idle shell, not an exit.
      const ended =
        read.process.lastExit !== undefined ||
        (run.adopted === true && holding(read.process, request.recorded) === 'shell');
      if (!ended) {
        throw new WardError(`the run in block ${old} has not ended`);
      }
      // The new run stands beside the old block in its window, then the old
      // block, whose program has ended, is closed: the window is kept, with
      // its label and its place in the group, and the run has a new block.
      const made = JSON.parse(
        must(splitArgv(old, request, request.command), `start the run again beside block ${old}`),
      ) as { block_ids?: (string | null)[] };
      const block = made.block_ids?.[0] ?? '';
      if (block === '') {
        throw new WardError(`rex started no block beside ${old}`);
      }
      held.delete(old);
      // Best effort: a block left standing holds an ended program, and the
      // next read closes it alone (see `find`).
      call(closeBlockArgv(old));
      return { window: block, binding: { block, hostId: who.host, instanceId: who.instance } };
    },
    callerWindow(caller: Readonly<Record<string, string | undefined>>): string | undefined {
      const block = caller.REX_BLOCK;
      return block === undefined || block === '' ? undefined : block;
    },
  };
}
