// Rex as a session host (design/0118-rex-host-first-slice/): the one file in
// Ward that speaks Rex. A floor's group is a Rex SESSION, and a Ward session's
// run is one Rex WINDOW holding one terminal BLOCK, started directly (no login
// shell) and kept open when its program exits, so how it ended stays readable.
//
// Rex has no tags: a label is a name anyone can change, and its API carries no
// metadata field (design/0117-hosts-beside-tmux/). So the tags tmux stamps on a
// window — session, epoch, workspace, floor — are kept by Ward itself, in this
// machine's Ward state, one small file per placed run (a BINDING) and one per
// floor group. A binding names Rex's own identifiers, which Rex never reissues
// (UUIDv7, measured to survive a server restart), and the pid of the process
// the placement started. A run is found by its block id AND a check that the
// block's process is still that pid: after a server restart Rex brings the
// same block back holding a fresh login shell, which is not the run.
//
// Nothing here is written into a workspace record, so no record shape changes
// and no format level is needed: a launch Rex hosts records no `host` on its
// event, and `hostedBy` learns it from the binding (src/agent/host.ts). The
// cost is that the binding is machine-local — design 0118 names it.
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
//   and the block's own process is still the placed run.
//
// Two environment seams, as tmux has: `WARD_REX_BIN` names the program, and
// `WARD_REX_SERVER` the server (`rex -S ADDRESS`). Unset, Rex's own default
// server is used — the one its app shows.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { WardError } from '../errors.ts';
import { stateDir } from '../global/paths.ts';
import type {
  CloseResult,
  FindResult,
  FoundWindow,
  HostCheck,
  Placement,
  PlacementHost,
  PlaceRequest,
  ProgramState,
} from './host.ts';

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

// -- argv ---------------------------------------------------------------------

export function whoamiArgv(): string[] {
  return ['whoami', '--json'];
}

/** What a placed run is started with: no login shell, kept open at exit, its env alone. */
function terminalOptions(request: PlaceRequest): string[] {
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

export function processArgv(block: string): string[] {
  return ['block', 'call', '-b', block, 'process'];
}

export function programStatusArgv(block: string): string[] {
  return ['block', 'call', '-b', block, 'program_status'];
}

export function closeWindowArgv(rexSession: string, window: string): string[] {
  return ['window', 'close', '--session', rexSession, window];
}

// -- the bindings (Ward's own tags for what it placed) -----------------------

/** One placed run: what tmux would have stamped on its window, and Rex's ids for it. */
export interface RunBinding {
  readonly type: 'ward-rex-run';
  /** The workspace's immutable id. */
  readonly workspace: string;
  readonly floor: number;
  /** The Ward session id. */
  readonly session: string;
  /** The `at` of the launch event that placed it. */
  readonly epoch: string;
  /** The Rex server's `host_id` the run was placed on. */
  readonly server: string;
  readonly rexSession: string;
  /** The Rex session's label when placed — what a human looks for in the app. */
  readonly group: string;
  readonly window: string;
  readonly block: string;
  /** The process the placement started, when Rex named one. */
  readonly pid?: number;
  readonly process?: string;
}

/** One floor's group on one server. */
export interface GroupBinding {
  readonly type: 'ward-rex-group';
  readonly workspace: string;
  readonly floor: number;
  readonly server: string;
  readonly rexSession: string;
  readonly label: string;
}

const enc = encodeURIComponent;

function runsDir(state: string, session: string): string {
  return join(state, 'rex', 'runs', enc(session));
}

function runPath(state: string, session: string, epoch: string): string {
  return join(runsDir(state, session), `${enc(epoch)}.json`);
}

function groupPath(state: string, workspace: string, floor: number): string {
  return join(state, 'rex', 'groups', enc(workspace), `${floor}.json`);
}

/**
 * Whether this machine holds a Rex binding for one launch of a session — the
 * sync, file-only question `hostedBy` asks (src/agent/host.ts). No Rex call.
 */
export function rexBound(session: string, epoch: string, env: Env = process.env): boolean {
  return existsSync(runPath(stateDir(env), session, epoch));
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

function runBindings(state: string, session: string): RunBinding[] {
  const dir = runsDir(state, session);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .map((name) => readJson<RunBinding>(join(dir, name)))
    .filter((binding): binding is RunBinding => binding?.type === 'ward-rex-run');
}

// -- reading Rex's answers ---------------------------------------------------

interface ProcessInfo {
  readonly pid: number;
  readonly name: string;
}

/** What `block call … process` says, in the terms this host decides on. */
interface BlockProcess {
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
 * The run's own report, read from `program_status` and `process` together: the
 * root record (the one with no id) is believed only when the block still runs
 * the placed process and the record's owner is the terminal's foreground
 * process now — a record left by a process that has gone is not the run's word.
 */
export function believedState(
  binding: Pick<RunBinding, 'pid'>,
  proc: BlockProcess,
  statusStdout: string,
): ProgramState {
  if (proc.lastExit !== undefined) return { outcome: 'unreported', reason: 'the run has ended' };
  if (binding.pid !== undefined && proc.child?.pid !== binding.pid) {
    return { outcome: 'unreported', reason: 'the window no longer holds the run' };
  }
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

// -- the host -----------------------------------------------------------------

export interface RexHostOptions {
  /** A test's scripted Rex, standing for the program and the server. */
  readonly runner?: RexRunner;
  /** Where the bindings live — this machine's Ward state unless given. */
  readonly stateDir?: string;
}

/**
 * The Rex host. A placement host only (design/0118-rex-host-first-slice/):
 * joining, arranging, typing, relaunching and hygiene are not offered, so the
 * Ward side says so wherever it would need them.
 */
export function rexHost(env: Env = process.env, options: RexHostOptions = {}): PlacementHost {
  const program =
    env.WARD_REX_BIN === undefined || env.WARD_REX_BIN === '' ? 'rex' : env.WARD_REX_BIN;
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

  type Answer =
    | { readonly ok: true; readonly stdout: string }
    | { readonly ok: false; readonly absent: boolean; readonly noServer: boolean; reason: string };

  const call = (argv: readonly string[]): Answer => {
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
    | { readonly host: string; readonly version: string; readonly revision: number }
    | { readonly error: string; readonly noServer: boolean };
  let identity: Who | undefined;
  /** The server's identity, asked once per host: its host id names the server bindings sit on. */
  const whoami = (): Who => {
    if (identity !== undefined && !('error' in identity)) return identity;
    const answer = call(whoamiArgv());
    if (!answer.ok) return { error: answer.reason, noServer: answer.noServer };
    const raw = JSON.parse(answer.stdout) as {
      host_id?: unknown;
      rex_version?: unknown;
      api_revision?: unknown;
    };
    identity = {
      host: String(raw.host_id ?? ''),
      version: String(raw.rex_version ?? '?'),
      revision: typeof raw.api_revision === 'number' ? raw.api_revision : -1,
    };
    return identity;
  };

  const serverId = (): string => {
    const who = whoami();
    if ('error' in who) throw new WardError(`rex could not be reached: ${who.error}`);
    return who.host;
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

  /** The floor's group on this server, when its binding names one Rex still holds. */
  const standingGroup = (workspace: string, floor: number, host: string): GroupBinding | null => {
    const binding = readJson<GroupBinding>(groupPath(state, workspace, floor));
    if (binding?.type !== 'ward-rex-group' || binding.server !== host) return null;
    const answer = call(groupWindowsArgv(binding.rexSession));
    if (answer.ok) return binding;
    if (answer.absent) return null;
    throw new WardError(`rex could not read group ${binding.label}: ${answer.reason}`);
  };

  /** The binding for one window of one session, whatever its epoch. */
  const bindingFor = (window: string, session: string): RunBinding | undefined =>
    runBindings(state, session).find((binding) => binding.window === window);

  return {
    kind: 'rex',
    check(): HostCheck {
      const who = whoami();
      if ('error' in who) {
        return {
          usable: false,
          reason: who.noServer
            ? `${who.error} — Ward never starts a Rex server; start Rex, then try again`
            : who.error,
        };
      }
      if (who.revision < MINIMUM_API_REVISION) {
        return {
          usable: false,
          reason:
            `the Rex server speaks API revision ${who.revision}, and Ward's Rex host needs ` +
            `${MINIMUM_API_REVISION} or later — update Rex`,
        };
      }
      return { usable: true, version: `rex ${who.version} (api ${who.revision})` };
    },
    prepare(): void {
      // Nothing to make ready: the server is the human's, and `check` has
      // already proved it answers. Ward never starts one.
    },
    place(request: PlaceRequest): Placement {
      const host = serverId();
      const { workspace, floor } = request.group;
      const existing = standingGroup(workspace, floor, host);
      let rexSession: string;
      let group: string;
      let window: string;
      let block: string;
      if (existing === null) {
        group = request.naming.name;
        const made = JSON.parse(must(newGroupArgv(group, request), `create group ${group}`)) as {
          session_id: string;
          initial_windows: { window_id: string; block_ids: string[] }[];
        };
        rexSession = made.session_id;
        window = made.initial_windows[0]?.window_id ?? '';
        block = made.initial_windows[0]?.block_ids[0] ?? '';
        writeJson(groupPath(state, workspace, floor), {
          type: 'ward-rex-group',
          workspace,
          floor,
          server: host,
          rexSession,
          label: group,
        } satisfies GroupBinding);
      } else {
        rexSession = existing.rexSession;
        group = existing.label;
        const made = JSON.parse(
          must(newWindowArgv(rexSession, request), `create a window in ${group}`),
        ) as { window_id: string; block_ids: string[] };
        window = made.window_id;
        block = made.block_ids[0] ?? '';
      }
      if (window === '' || block === '') {
        throw new WardError(`rex created no window for the run in ${group}`);
      }
      // The process the run is: what find checks the block still holds. A run
      // that already ended leaves none, and is found as ended.
      const read = blockProcess(block);
      const child = read.outcome === 'read' ? read.process.child : undefined;
      writeJson(runPath(state, request.tags.session, request.tags.epoch), {
        type: 'ward-rex-run',
        workspace,
        floor,
        session: request.tags.session,
        epoch: request.tags.epoch,
        server: host,
        rexSession,
        group,
        window,
        block,
        ...(child === undefined ? {} : { pid: child.pid, process: child.name }),
      } satisfies RunBinding);
      return { group, window, createdGroup: existing === null };
    },
    find(session: string): FindResult {
      const bindings = runBindings(state, session);
      if (bindings.length === 0) return { outcome: 'answered', windows: [] };
      const who = whoami();
      if ('error' in who) {
        // No server at all is absence: nothing Ward placed is running.
        return who.noServer
          ? { outcome: 'answered', windows: [] }
          : { outcome: 'unknown', reason: who.error };
      }
      const windows: FoundWindow[] = [];
      for (const binding of bindings) {
        if (binding.server !== who.host) {
          return {
            outcome: 'unknown',
            reason:
              `session ${session} was placed on another Rex server (${binding.server}); ` +
              `this one is ${who.host}`,
          };
        }
        const read = blockProcess(binding.block);
        if (read.outcome === 'unknown') return { outcome: 'unknown', reason: read.reason };
        if (read.outcome === 'absent') continue;
        const proc = read.process;
        const ended = proc.lastExit !== undefined;
        // A live block holding some other process (a login shell Rex restored
        // after a restart) is not the run: it reads as no window at all.
        if (!ended && (binding.pid === undefined || proc.child?.pid !== binding.pid)) continue;
        windows.push({
          window: binding.window,
          groups: [
            {
              name: binding.group,
              stamp: { workspace: binding.workspace, floor: binding.floor },
            },
          ],
          tags: { session: binding.session, epoch: binding.epoch },
          dead: ended,
          ...(proc.lastExit === undefined ? {} : exitOf(proc.lastExit)),
        });
      }
      return { outcome: 'answered', windows };
    },
    close(window: string, session: string): CloseResult {
      const binding = bindingFor(window, session);
      if (binding === undefined) {
        return {
          outcome: 'refused',
          reason: `window ${window} is not one Ward placed for '${session}' on this machine`,
        };
      }
      const forget = () => rmSync(runPath(state, binding.session, binding.epoch), { force: true });
      const read = blockProcess(binding.block);
      if (read.outcome === 'unknown') return { outcome: 'unknown', reason: read.reason };
      if (read.outcome === 'absent') {
        forget();
        return { outcome: 'absent' };
      }
      const proc = read.process;
      if (proc.lastExit === undefined && proc.child?.pid !== binding.pid) {
        return {
          outcome: 'refused',
          reason:
            `window ${window} now holds another process (${proc.child?.name ?? 'unknown'}, ` +
            `pid ${proc.child?.pid ?? '?'}), not the run Ward placed — ending it would end that`,
        };
      }
      const closed = call(closeWindowArgv(binding.rexSession, window));
      if (closed.ok || closed.absent) {
        forget();
        return closed.ok ? { outcome: 'closed' } : { outcome: 'absent' };
      }
      return { outcome: 'unknown', reason: closed.reason };
    },
    programState(window: string, session: string): ProgramState {
      const binding = bindingFor(window, session);
      if (binding === undefined) return { outcome: 'unreported', reason: 'no run Ward placed' };
      const read = blockProcess(binding.block);
      if (read.outcome !== 'read') {
        return {
          outcome: 'unreported',
          reason: read.outcome === 'absent' ? 'the window is gone' : read.reason,
        };
      }
      const status = call(programStatusArgv(binding.block));
      if (!status.ok) return { outcome: 'unreported', reason: status.reason };
      return believedState(binding, read.process, status.stdout);
    },
    whereToWatch(group: string): string {
      return `in the Rex app, session '${group}'`;
    },
  };
}
