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
// shell, or a run Rex resumed by itself), which is not the run Ward placed —
// adopting the second is design 0121's step 7. Which Rex session is a floor's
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
// server is used — the one its app shows.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { WardError } from '../errors.ts';
import { stateDir } from '../global/paths.ts';
import type { RexBinding } from '../store/types.ts';
import type {
  CloseResult,
  FindResult,
  FoundWindow,
  HostCheck,
  Placement,
  PlacementHost,
  PlaceRequest,
  ProgramState,
  RecordedRuns,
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

export function closeWindowArgv(rexSession: string, window: string): string[] {
  return ['window', 'close', '--session', rexSession, window];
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

// -- the host -----------------------------------------------------------------

export interface RexHostOptions {
  /** A test's scripted Rex, standing for the program and the server. */
  readonly runner?: RexRunner;
  /** Where the floor groups are kept — this machine's Ward state unless given. */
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

  /** The recorded launch that placed this block, whatever its epoch. */
  const recordedRun = (block: string, recorded: RecordedRuns | undefined) =>
    recorded?.runs.find((run) => run.binding.block === block);

  const anotherServer = (session: string, binding: RexBinding, here: string): string =>
    `session ${session} was placed on another Rex server (${binding.hostId}); this one is ${here}`;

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
      const who = whoami();
      if ('error' in who) throw new WardError(`rex could not be reached: ${who.error}`);
      const { workspace, floor } = request.group;
      const existing = standingGroup(workspace, floor, who.host);
      let group: string;
      let block: string;
      if (existing === null) {
        group = request.naming.name;
        const made = JSON.parse(must(newGroupArgv(group, request), `create group ${group}`)) as {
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
          must(newWindowArgv(existing.rexSession, request), `create a window in ${group}`),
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
      for (const run of runs) {
        const { binding } = run;
        if (binding.hostId !== who.host) {
          return { outcome: 'unknown', reason: anotherServer(session, binding, who.host) };
        }
        // Under another server instance the block holds what Rex brought back
        // after a restart — a login shell, or a run it resumed itself — which
        // is not the run Ward placed: it reads as no window at all.
        if (binding.instanceId !== who.instance) continue;
        const where = blockPlace(binding.block);
        if (where.outcome === 'unknown') return { outcome: 'unknown', reason: where.reason };
        if (where.outcome === 'absent') continue;
        const read = blockProcess(binding.block);
        if (read.outcome === 'unknown') return { outcome: 'unknown', reason: read.reason };
        if (read.outcome === 'absent') continue;
        const ended = read.process.lastExit;
        named ??= labels();
        windows.push({
          window: binding.block,
          groups: [
            { name: named.get(where.rexSession) ?? where.rexSession, stamp: recorded.group },
          ],
          tags: { session, epoch: run.epoch },
          dead: ended !== undefined,
          ...(ended === undefined ? {} : exitOf(ended)),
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
      if (run.binding.instanceId !== who.instance) {
        return {
          outcome: 'refused',
          reason:
            `block ${window} has been through a restart of the Rex server since Ward placed the ` +
            'run, so what it holds now is what Rex brought back, not that run — ending it would ' +
            'end that',
        };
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
      if (run.binding.hostId !== who.host || run.binding.instanceId !== who.instance) {
        return { outcome: 'unreported', reason: 'the window no longer holds the run' };
      }
      const read = blockProcess(window);
      if (read.outcome !== 'read') {
        return {
          outcome: 'unreported',
          reason: read.outcome === 'absent' ? 'the window is gone' : read.reason,
        };
      }
      const status = call(programStatusArgv(window));
      if (!status.ok) return { outcome: 'unreported', reason: status.reason };
      return believedState(read.process, status.stdout);
    },
    whereToWatch(group: string): string {
      return `in the Rex app, session '${group}'`;
    },
  };
}
