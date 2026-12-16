// `ward session restart` (design/0091-session-restart/): end a live hosted run
// cleanly while it is idle and start the same conversation again in the same
// window, so the run is on whatever harness build is installed now.
//
// Three parts, kept in one module because they share one vocabulary — the
// steps a session can be in:
//
// - ASSESSING reads, and writes nothing: what the host holds of the session,
//   whether its harness can be ended and read, whether its history is here to
//   resume from, whether the caller stands in its own window, and whether the
//   run is idle. The plan of `--all` is one assessment per open hosted session.
// - RESTARTING one session is one critical section under the store lock: the
//   assessment again, the window held, the harness's exit line typed through
//   the read-back discipline, the pane seen dead, the `resumed` event written,
//   and the run started again in the same window and pane (or, for a window
//   standing in another floor's host, placed fresh in its own).
// - From INSIDE — the caller stands in the very pane it asks to restart — the
//   restart is handed to a helper the host owns (`--after-turn`), which waits
//   a short grace for the requesting turn to end, then restarts; a helper that
//   gives up leaves a restart notice (src/global/restart-notice.ts), so a
//   withheld restart is never silent.
//
// The busy signal is the harness's screen (the adapter's `busy`), the interim
// technique; a host that keeps a run's own program-status report
// (`PlacementHost.programState`) decides instead wherever it answers.
//
// `--assume-idle` (design/0115-restart-assume-idle/, narrowed by
// design/0119-assume-idle-measured-busy-refuses/) puts the operator's word in
// place of that signal where there is none: a run whose idle Ward cannot read
// is restarted all the same, and its row says the idle was assumed. A run
// Ward reads busy, by either technique, is refused with or without it. Nothing
// else gives way — no exit line or input-line reader, no history, another
// machine, a question or dialog on the screen, a draft, background work, a
// run that does not end in time, and the caller's own turn are refused or
// waited for exactly as without it.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WardError } from '../errors.ts';
import { readMachine } from '../global/machine.ts';
import { clearRestartNotice, writeRestartNotice } from '../global/restart-notice.ts';
import { harnessCommand } from '../harness/adapter.ts';
import { adapterForHandle, withoutRunIdentity } from '../harness/index.ts';
import {
  type FoundWindow,
  type FullHostKind,
  type HostKind,
  lacks,
  type PlacementHost,
  type RecordedRuns,
  type Restarting,
  restarting,
} from '../host/host.ts';
import { DEFAULT_DETACHED_KIND } from '../host/index.ts';
import type { SessionRecord } from '../store/types.ts';
import { sessionScopeOf } from '../store/types.ts';
import { workspaceId } from '../workspace/identity.ts';
import {
  appendSessionEvent,
  keepBinding,
  type OpenSessionListing,
  readAllSessions,
  recordResume,
  requireOpenSession,
} from '../workspace/sessions.ts';
import {
  adoptRestored,
  classify,
  describeExit,
  hostedBy,
  hostOf,
  type LiveState,
  latestLaunch,
  placeLaunch,
  recordedRuns,
} from './host.ts';
import { readNaming } from './naming.ts';
import { isAttending, isCoordinator, placementFloor } from './placement.ts';
import { resumeRunOf } from './run.ts';

type Env = Record<string, string | undefined>;

/**
 * The host whole-workspace passes use ({@link DEFAULT_DETACHED_KIND}), the
 * plan's `kind`. Each session is restarted in the host its record names
 * (design/0128-rex-host-restart/), and the sweep covers each such host
 * (design/0131-rex-host-restore-and-reboot/), naming it on every row.
 */
const KIND: FullHostKind = DEFAULT_DETACHED_KIND;

/** What a restart asks of its host (design/0128-rex-host-restart/): see {@link Restarting}. */
type RestartHost = PlacementHost & Restarting;

/**
 * Where a session stands for a restart:
 *
 * - `restart` — live and idle, measured or (`--assume-idle`, where Ward
 *   cannot read idle) assumed: a restart ends it and starts it again.
 * - `self` — the caller's own window: handed to a helper, last in a sweep.
 * - `busy` — live, in the middle of a turn: refused, never waited for, and
 *   never passed by `--assume-idle` (design/0119-assume-idle-measured-busy-refuses/).
 * - `no-prompt` — live, and its screen shows no input line (a question, a dialog).
 * - `draft` — live and idle, but its input line holds someone's words; known
 *   only once the exit line has been typed and read back.
 * - `background` — live and idle, but it holds background work (shells or
 *   agents) its exit would stop: refused, and named (design/0102).
 * - `unsupported` — live, but this build cannot end this harness, or cannot
 *   read whether it is idle and the operator did not say (`--assume-idle`);
 *   or the caller stands in a run whose turn end it cannot read.
 * - `no-history` — live, but its harness has written no history to resume
 *   from (a run never sent a message): ending it would lose the run.
 * - `not-running` — no live window here: `resume` is the verb.
 * - `elsewhere` — the record names another machine.
 * - `unknown` — the host did not answer.
 */
export type RestartStep =
  | 'restart'
  | 'self'
  | 'busy'
  | 'no-prompt'
  | 'draft'
  | 'background'
  | 'unsupported'
  | 'no-history'
  | 'not-running'
  | 'elsewhere'
  | 'unknown';

/** How one enacted restart came out. */
export type RestartOutcome = 'restarted' | 'scheduled' | 'refused' | 'timeout' | 'failed';

/** Which technique decided whether the run was idle (design/0091, _The busy signal_). */
export type BusySignal = 'program-status' | 'screen';

/**
 * Whose word a `restart` row's idle rests on (design/0115-restart-assume-idle/):
 * `measured` — Ward read it idle; `assumed` — the operator said so
 * (`--assume-idle`) where Ward has no way to read it (design/0119-assume-idle-measured-busy-refuses/).
 */
export type IdleBasis = 'measured' | 'assumed';

export interface RestartRow {
  readonly record: SessionRecord;
  /** The host the session's latest launch was placed in, which the row was assessed in. */
  readonly host: HostKind;
  readonly floor: number;
  readonly coordinator: boolean;
  readonly attending: boolean;
  readonly step: RestartStep;
  /** One clause saying why the step is what it is. */
  readonly detail: string;
  readonly signal?: BusySignal;
  /** On a `restart` row: whether its idle was measured or assumed on the operator's word. */
  readonly idle?: IdleBasis;
  /** Where the run stands in its host, as assessed. */
  readonly live: LiveState;
  /** Present on an enacted row that was attempted. */
  readonly outcome?: RestartOutcome;
  /** The step that stopped a refused row, when it differs from the plan's. */
  readonly refusedAt?: RestartStep | 'timeout';
  readonly reason?: string;
  /** Where the run stands after a restart. */
  readonly placed?: { readonly group: string; readonly window: string; readonly inPlace: boolean };
  /** On a `background` row: the work its screen shows, as the harness names it. */
  readonly work?: string;
}

export interface RestartOptions {
  /** A host to use instead of the real one of its kind (the tests' fake). */
  readonly host?: PlacementHost;
  /** More hosts to use instead of the real ones, by kind (the tests' fakes). */
  readonly hosts?: readonly PlacementHost[];
  /** The caller's environment: where it stands (the host's `callerVariables`) and what a helper inherits. */
  readonly env?: Env;
  /**
   * The operator's word that the targeted runs are idle at an empty, ordinary
   * prompt (`--assume-idle`, design/0115-restart-assume-idle/): passes the
   * idle check where Ward cannot make it, and nothing else — a run Ward reads
   * busy is refused all the same (design/0119-assume-idle-measured-busy-refuses/).
   */
  readonly assumeIdle?: boolean;
}

export interface PlanOptions extends RestartOptions {
  readonly floor?: number | undefined;
}

export interface RestartPlan {
  readonly machine: string;
  readonly kind: FullHostKind;
  readonly floor?: number;
  /** Whether the plan was made on the operator's word that the runs are idle. */
  readonly assumeIdle: boolean;
  /** In the order a sweep takes them; a `self` row last. */
  readonly sessions: readonly RestartRow[];
  /**
   * Open sessions in the narrowing whose latest run was not hosted — a
   * foreground run, or a session that recorded itself.
   */
  readonly notHosted: number;
  readonly outside: number;
}

/** A restart that did not happen, with the step that stopped it. Nothing was changed. */
export class RestartRefused extends WardError {
  readonly step: RestartStep | 'timeout';
  readonly reason: string;
  constructor(step: RestartStep | 'timeout', reason: string) {
    super(reason);
    this.name = 'RestartRefused';
    this.step = step;
    this.reason = reason;
  }
}

/**
 * A restart that ended the run and could not bring it back. The session is
 * open and its run is down: `resume` is what brings it back, so that is the
 * command this error carries.
 */
export class RestartBroke extends WardError {
  readonly retry: string;
  constructor(message: string, retry: string) {
    super(message);
    this.name = 'RestartBroke';
    this.retry = retry;
  }
}

/** How long a typed exit line is given to end the run. Measured: 0.1 s. */
export const EXIT_WAIT_MS = 5000;
const EXIT_POLL_MS = 100;
/** How long a helper waits for the requesting turn to end (design/0091, settled at 30 s). */
export const TURN_GRACE_MS = 30_000;
const TURN_POLL_MS = 500;
/** The variable only the scheduling verb sets, naming the session its helper may restart. */
export const RESTART_OF_ENV = 'WARD_RESTART_OF';

function positive(env: Env, name: string, fallback: number): number {
  const value = Number(env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

// -- assessing ----------------------------------------------------------------

interface Assessed extends RestartRow {
  readonly own?: FoundWindow;
  /** The window does not stand in its placement floor's host (design/0090). */
  readonly misplaced: boolean;
}

interface Context {
  readonly root: string;
  /** The host the sessions this context assesses were placed in. */
  readonly kind: HostKind;
  readonly host: RestartHost;
  readonly workspace: string;
  readonly machine: string;
  readonly all: readonly OpenSessionListing[];
  /** The window the caller stands in, on this host — undefined when none. */
  readonly callerWindow: string | undefined;
  /** The operator's word that the runs are idle (`--assume-idle`). */
  readonly assumeIdle: boolean;
}

async function contextOf(
  root: string,
  options: RestartOptions,
  kind: HostKind = KIND,
): Promise<Context> {
  const env = options.env ?? process.env;
  const given = givenHost(options, kind) ?? hostOf(kind, env);
  const check = given.check();
  if (!check.usable) {
    throw new WardError(
      `cannot restart: ${kind} is not usable here (${check.reason}) — a restart ends and ` +
        'starts runs in their hosts; see: ward doctor',
    );
  }
  const host = restarting(given);
  if (host === undefined) {
    throw new WardError(
      `cannot restart: ${lacks(given, 'relaunching')}, which a restart needs to start the run ` +
        'again in its window',
    );
  }
  return {
    root,
    kind,
    host,
    workspace: await workspaceId(root),
    machine: (await readMachine()).name,
    all: await readAllSessions(root),
    callerWindow: host.callerWindow(env),
    assumeIdle: options.assumeIdle === true,
  };
}

/** The host of `kind` a caller handed in, if any. */
function givenHost(options: RestartOptions, kind: HostKind): PlacementHost | undefined {
  return [options.host, ...(options.hosts ?? [])].find((host) => host?.kind === kind);
}

/**
 * The context for one session: its record names the host its run was placed
 * in (design/0128-rex-host-restart/); a session never hosted is looked for in
 * the default host, where it reads as not running.
 */
async function contextFor(root: string, id: string, options: RestartOptions): Promise<Context> {
  const kind = hostedBy((await requireOpenSession(root, id)).record) ?? KIND;
  return contextOf(root, options, kind);
}

/** What the record binds of a session's runs — handed to a host whose windows carry no tags. */
function runsOf(ctx: Context, record: SessionRecord, floor: number): RecordedRuns {
  return recordedRuns(record, ctx.workspace, floor);
}

/** `recorded` for a request, where the record binds anything at all. */
function boundBy(runs: RecordedRuns): { recorded?: RecordedRuns } {
  return runs.runs.length === 0 ? {} : { recorded: runs };
}

async function assess(ctx: Context, listing: OpenSessionListing): Promise<Assessed> {
  const { record } = listing;
  const floor = placementFloor(listing, ctx.all);
  const runs = runsOf(ctx, record, floor);
  const { live, own } = classify(
    record,
    ctx.host.find(record.id, runs),
    ctx.workspace,
    floor,
    ctx.kind,
  );
  const base = {
    record,
    host: ctx.kind,
    floor,
    coordinator: isCoordinator(record),
    attending: isAttending(record, ctx.all),
    live,
    misplaced:
      own !== undefined &&
      !own.groups.some(
        (group) => group.stamp?.workspace === ctx.workspace && group.stamp.floor === floor,
      ),
    ...(own === undefined ? {} : { own }),
  };
  const at = (step: RestartStep, detail: string, signal?: BusySignal): Assessed => ({
    ...base,
    step,
    detail,
    ...(signal === undefined ? {} : { signal }),
  });
  // A measured busy is refused on the operator's word too
  // (design/0119-assume-idle-measured-busy-refuses/): the word stands in for a
  // reading Ward cannot make, never against one it made.
  const busyAt = (said: string, signal: BusySignal): Assessed =>
    at(
      'busy',
      ctx.assumeIdle
        ? `${said} — measured busy, which --assume-idle does not pass; try again when it is idle`
        : said,
      signal,
    );
  if (live.state === 'unknown') {
    return at('unknown', `could not tell whether it is running (${live.reason ?? 'no reason'})`);
  }
  if (live.state !== 'live' || own === undefined) {
    if (record.machine !== undefined && record.machine !== ctx.machine) {
      return at('elsewhere', `ran on ${record.machine} — restart it there`);
    }
    const how =
      live.state === 'exited' ? `its last run ${describeExit(live)}` : `no ${ctx.kind} window`;
    return at(
      'not-running',
      `not running (${how}) — bring it back with ward session resume ${record.id}`,
    );
  }
  const window = own.window;
  // A run the host brought back by itself after its own restart reads live
  // (design/0125-rex-host-real-workspace/): a restart adopts it first, then
  // restarts it as any run (design/0131-rex-host-restore-and-reboot/). The
  // assessment reads it as it stands; only the restart writes.
  const back =
    own.restored === 'run'
      ? ` — ${ctx.kind} brought it back after its server restarted, and the restart adopts it first`
      : '';
  const adapter = adapterForHandle(record.handle);
  const name = adapter?.name ?? `handle '${record.handle ?? ''}'`;
  // No exit line, or no reader to see it typed and read back: no way to end
  // the run that Ward can verify, and no operator's word supplies one.
  if (adapter === null || adapter.exitLine === undefined || adapter.inputLine === undefined) {
    return at(
      'unsupported',
      `this build cannot end a ${name} run by itself — end it by hand in its window, ` +
        `then: ward session attach ${record.id}`,
    );
  }
  const busy = adapter.busy;
  // The run's own word first, the screen second (design/0121-rex-host-replanned/,
  // the reordered gate): where the host keeps the run's report, it stands in
  // for an adapter with no idle reader, so a run that says it is idle is
  // restartable with no word from the operator.
  const reported = ctx.host.programState?.(window, record.id, runs);
  const reads = reported?.outcome === 'reported';
  if (busy === undefined && !reads && !ctx.assumeIdle) {
    return at(
      'unsupported',
      `this build cannot tell whether a ${name} run is idle — end it by hand in its window, ` +
        `then: ward session attach ${record.id}; or, when you have looked and it sits idle ` +
        `at an empty prompt: ward session restart ${record.id} --assume-idle`,
    );
  }
  const run = await resumeRunOf(ctx.root, listing);
  if (run.history.outcome === 'gone') {
    return at(
      'no-history',
      `its harness has no history to resume from yet (${run.history.path}) — ending it would ` +
        'lose the run',
    );
  }
  if (ctx.callerWindow !== undefined && ctx.callerWindow === window) {
    // From inside, the restart is handed to a helper the host owns; a host
    // with no such helper (Rex, design/0128-rex-host-restart/) cannot take it.
    if (ctx.host.runDetached === undefined) {
      return at(
        'unsupported',
        `the caller stands in its window, and ${ctx.kind} has no helper Ward can hand a restart ` +
          `from inside to — restart it from another terminal: ward session restart ${record.id}`,
      );
    }
    // The helper waits for the caller's own turn to end by reading it busy,
    // then idle: with nothing to read that by, it could only guess, and the
    // operator's word is about the run at rest, never about this turn.
    if (busy === undefined && !reads) {
      return at(
        'unsupported',
        `the caller stands in its window, and this build cannot see a ${name} run's turn end, ` +
          `so a helper could not wait for it — restart it from another window: ` +
          `ward session restart ${record.id} --assume-idle`,
      );
    }
    return at('self', 'the caller stands in its window: a helper restarts it when this turn ends');
  }
  if (reported?.outcome === 'reported') {
    const working = reported.state === 'working' || reported.state === 'blocked';
    if (working) return busyAt(`it reports itself ${reported.state}`, 'program-status');
    return measured(
      at('restart', `idle (it reports itself ${reported.state})${back}`, 'program-status'),
    );
  }
  const screen = ctx.host.screen(window, record.id, runs);
  if (screen.outcome === 'unknown')
    return at('unknown', `could not read its screen (${screen.reason})`);
  if (screen.outcome === 'absent') return at('not-running', `not running (${screen.reason})`);
  if (adapter.inputLine(screen.screen) === null) {
    return at(
      'no-prompt',
      'its screen shows no input line — a question or a dialog is waiting on its human',
      'screen',
    );
  }
  if (busy?.(screen.screen) === true) return busyAt('in the middle of a turn', 'screen');
  const background = adapter.backgroundWork?.(screen.screen) ?? null;
  if (background !== null) {
    return {
      ...at(
        'background',
        `it holds background work (${background}) that exiting would stop — finish or stop it ` +
          `in its window, then restart: ward session attach ${record.id}`,
        'screen',
      ),
      work: background,
    };
  }
  const where = `in ${live.group ?? '?'}, window ${window}`;
  // Here no program status was reported (a report returned above), so the
  // screen is the only technique: with no reader for it, idle rests on the
  // operator's word (step 4 let only that case through), and no technique
  // read anything, so an assumed row carries no `signal`.
  if (busy === undefined) {
    return assumed(
      at(
        'restart',
        `idle assumed on the operator's word: this build cannot tell whether a ${name} run is idle — ${where}`,
      ),
    );
  }
  return measured(at('restart', `idle ${where}${back}`, 'screen'));
}

function measured(row: Assessed): Assessed {
  return { ...row, idle: 'measured' };
}

function assumed(row: Assessed): Assessed {
  return { ...row, idle: 'assumed' };
}

/** One session's step, read now — what `restart ID` decides by. Writes nothing. */
export async function assessSession(
  root: string,
  id: string,
  options: RestartOptions = {},
): Promise<RestartRow> {
  const ctx = await contextFor(root, id, options);
  return rowOf(await assess(ctx, await requireOpenSession(root, id)));
}

/** Read what a sweep would do, and do none of it. */
export async function planRestartAll(
  root: string,
  options: PlanOptions = {},
): Promise<RestartPlan> {
  const all = await readAllSessions(root);
  const open = all.filter(({ record }) => record.state === 'open');
  const within = (listing: OpenSessionListing) =>
    options.floor === undefined || options.floor === placementFloor(listing, all);
  // A context per host the narrowing holds runs in, made once. The sweep's
  // own host refuses the whole sweep when it is not usable, as it always
  // did, unless another host holds runs to plan: then only its rows say so.
  const contexts = new Map<HostKind, Promise<Context>>();
  const contextFor = (kind: HostKind): Promise<Context> => {
    let made = contexts.get(kind);
    if (made === undefined) {
      made = contextOf(root, options, kind);
      contexts.set(kind, made);
    }
    return made;
  };
  const elsewhere = open.some((listing) => {
    const kind = hostedBy(listing.record);
    return kind !== undefined && kind !== KIND && within(listing);
  });
  try {
    await contextFor(KIND);
  } catch (error) {
    if (!elsewhere) throw error;
  }
  const rows: RestartRow[] = [];
  let notHosted = 0;
  let outside = 0;
  for (const listing of open) {
    const kind = hostedBy(listing.record);
    if (!within(listing)) {
      if (kind !== undefined) outside += 1;
      continue;
    }
    if (kind === undefined) {
      notHosted += 1;
      continue;
    }
    let ctx: Context;
    try {
      ctx = await contextFor(kind);
    } catch (error) {
      rows.push(unreadable(listing, all, kind, messageOf(error)));
      continue;
    }
    rows.push(rowOf(await assess(ctx, listing)));
  }
  rows.sort(inRestartOrder);
  return {
    machine: (await readMachine()).name,
    kind: KIND,
    ...(options.floor === undefined ? {} : { floor: options.floor }),
    assumeIdle: options.assumeIdle === true,
    sessions: rows,
    notHosted,
    outside,
  };
}

/** The row of a session whose host could not be used here: never attempted. */
function unreadable(
  listing: OpenSessionListing,
  all: readonly OpenSessionListing[],
  kind: HostKind,
  reason: string,
): RestartRow {
  const floor = placementFloor(listing, all);
  return {
    record: listing.record,
    host: kind,
    floor,
    coordinator: isCoordinator(listing.record),
    attending: isAttending(listing.record, all),
    step: 'unknown',
    detail: reason,
    live: { kind, state: 'unknown', floor, reason, strangers: [] },
  };
}

function rowOf(assessed: Assessed): RestartRow {
  const { own: _own, misplaced: _misplaced, ...row } = assessed;
  return row;
}

/** Coordinator first, floors ascending, each floor's attending first; a `self` row last. */
function inRestartOrder(a: RestartRow, b: RestartRow): number {
  return (
    Number(a.step === 'self') - Number(b.step === 'self') ||
    Number(b.coordinator) - Number(a.coordinator) ||
    a.floor - b.floor ||
    Number(b.attending) - Number(a.attending) ||
    Number(ownsFloor(b)) - Number(ownsFloor(a)) ||
    a.record.openedAt.localeCompare(b.record.openedAt) ||
    a.record.id.localeCompare(b.record.id)
  );
}

function ownsFloor(row: RestartRow): boolean {
  return sessionScopeOf(row.record) === 'project' && row.record.floor === row.floor;
}

// -- restarting one -----------------------------------------------------------

/**
 * Restart one session now. Refused with {@link RestartRefused} — nothing
 * changed, no event — unless it assesses `restart` under the store lock;
 * `self` is refused here too, since the caller would be ending itself (the
 * CLI schedules it instead, {@link scheduleSelfRestart}).
 */
export async function restartSession(
  root: string,
  id: string,
  options: RestartOptions = {},
): Promise<RestartRow> {
  const env = options.env ?? process.env;
  // A run the host brought back after its own restart is adopted first —
  // recorded as the session's run, its own commit — and then restarted as any
  // run is (design/0131-rex-host-restore-and-reboot/).
  const kind = hostedBy((await requireOpenSession(root, id)).record);
  if (kind !== undefined) await adoptRestored(root, id, env, givenHost(options, kind));
  const ctx0 = await contextFor(root, id, options);
  const exitWait = positive(env, 'WARD_RESTART_EXIT_WAIT_MS', EXIT_WAIT_MS);
  let assessed: Assessed | undefined;
  let held: string | undefined;
  let placed: RestartRow['placed'];
  let wrote = false;
  try {
    await recordResume(root, id, {
      host: ctx0.kind,
      guard: async (open) => {
        const ctx = { ...ctx0, all: await readAllSessions(root) };
        const now = await assess(ctx, open);
        assessed = now;
        if (now.step !== 'restart' || now.own === undefined)
          throw new RestartRefused(now.step, now.detail);
        const runs = runsOf(ctx, open.record, now.floor);
        return shutdown(ctx.host, now, runs, exitWait, (window) => {
          held = window;
        });
      },
      withinLock: async (listing) => {
        wrote = true;
        placed = await relaunch(root, ctx0, listing, assessed, held, env);
      },
    });
  } catch (error) {
    const resume = `ward session resume ${id}`;
    if (!wrote) {
      if (held === undefined) throw error;
      // Ended, and the record of the restart could not be written: the run
      // is down with its window kept, and nothing says it was brought back.
      throw new RestartBroke(
        `session ${id}'s run was ended, but its restart could not be recorded — ` +
          `${messageOf(error)}. Its window is kept; bring it back with: ${resume}`,
        resume,
      );
    }
    await appendSessionEvent(root, id, 'resume-failed', `restart: ${messageOf(error)}`).catch(
      () => {},
    );
    throw new RestartBroke(
      `session ${id}'s run was ended but did not start again — ${messageOf(error)}. The session ` +
        `is still open and the failure is recorded on it (resume-failed): ${resume}`,
      resume,
    );
  }
  clearRestartNotice(ctx0.workspace, id);
  const done = assessed as Assessed;
  return {
    ...rowOf(done),
    outcome: 'restarted',
    ...(placed === undefined ? {} : { placed }),
  };
}

/**
 * End the run: hold its window, type the exit line where the run is idle,
 * and see its pane die. Returns the `resumed` event's cause — how the run
 * ended, when not cleanly. Anything that leaves the run going puts the
 * window back to its exit rule and refuses.
 */
async function shutdown(
  host: RestartHost,
  assessed: Assessed,
  runs: RecordedRuns,
  exitWait: number,
  onHeld: (window: string) => void,
): Promise<string | undefined> {
  const { record } = assessed;
  const own = assessed.own as FoundWindow;
  const adapter = adapterForHandle(record.handle);
  if (adapter?.exitLine === undefined || adapter.inputLine === undefined) {
    throw new RestartRefused('unsupported', 'this build cannot end this harness');
  }
  // The busy check is made again as the line is typed wherever the adapter
  // has one. A row assumed on the operator's word is one whose adapter has
  // none (design/0119-assume-idle-measured-busy-refuses/), so the word never
  // needs to set it aside. The read-back is made either way.
  const busy = adapter.busy;
  if (!host.hold(own.window)) {
    throw new RestartRefused('unknown', `could not hold window ${own.window} for the restart`);
  }
  const typed = host.typeLine({
    window: own.window,
    session: record.id,
    text: adapter.exitLine,
    inputLine: adapter.inputLine,
    ...(busy === undefined ? {} : { ready: (screen: string) => !busy(screen) }),
    ...boundBy(runs),
  });
  if (typed.outcome !== 'typed') {
    host.release(own.window);
    const step: RestartStep =
      typed.outcome === 'withheld' && typed.why !== undefined
        ? typed.why
        : typed.outcome === 'absent'
          ? 'not-running'
          : 'unknown';
    const reason = typed.outcome === 'absent' ? 'its window went' : typed.reason;
    throw new RestartRefused(step, `the exit line was not sent: ${reason}`);
  }
  for (let waited = 0; ; waited += EXIT_POLL_MS) {
    const found = host.find(record.id, runs);
    const window =
      found.outcome === 'answered'
        ? found.windows.find((w) => w.window === own.window && w.tags.epoch === own.tags.epoch)
        : own;
    if (window === undefined) return undefined; // gone: a clean exit the hold did not keep
    if (!window.dead) refuseExitQuestion(host, own.window, record.id, adapter, runs);
    if (window.dead) {
      onHeld(own.window);
      if (window.exitSignal !== undefined && window.exitSignal !== '') {
        return `previous run killed by ${window.exitSignal}`;
      }
      return window.exitStatus === undefined || window.exitStatus === 0
        ? undefined
        : `previous run exited ${window.exitStatus}`;
    }
    if (waited >= exitWait) {
      host.release(own.window);
      throw new RestartRefused(
        'timeout',
        `${adapter.exitLine} was sent and the run had not ended after ${exitWait} ms — it is ` +
          'left going; look at it with: ward session attach ' +
          record.id,
      );
    }
    await Bun.sleep(EXIT_POLL_MS);
  }
}

/**
 * The exit line was sent and the run answered with a question instead of
 * ending — it holds background work the exit would stop
 * (design/0102-restart-at-real-prompts/). That work is never Ward's to stop:
 * the question is dismissed with the harness's cancel key, which stops
 * nothing and leaves the run at its prompt, and the restart is refused naming
 * what it would have stopped. Returns when no such question is on the screen.
 */
function refuseExitQuestion(
  host: RestartHost,
  window: string,
  session: string,
  adapter: NonNullable<ReturnType<typeof adapterForHandle>>,
  runs: RecordedRuns,
): void {
  const recognize = adapter.exitQuestion;
  if (recognize === undefined || adapter.cancelKey === undefined) return;
  const screen = host.screen(window, session, runs);
  if (screen.outcome !== 'read') return;
  const asked = recognize(screen.screen);
  if (asked === null) return;
  const what = asked.stopping.length === 0 ? 'background work' : asked.stopping.join('; ');
  const dismissed = host.dismiss({
    window,
    session,
    key: adapter.cancelKey,
    question: recognize,
    ...boundBy(runs),
  });
  host.release(window);
  if (dismissed.outcome === 'dismissed' || dismissed.outcome === 'none') {
    throw new RestartRefused(
      'background',
      `its run holds background work its exit would stop (${what}) — the question it asked was ` +
        `cancelled, and nothing was stopped; finish or stop that work in its window, then ` +
        `restart: ward session attach ${session}`,
    );
  }
  const why = dismissed.outcome === 'absent' ? 'its window went' : dismissed.reason;
  throw new RestartRefused(
    'unknown',
    `its run asked before stopping background work (${what}) and the question could not be ` +
      `cancelled (${why}) — answer it in its window: ward session attach ${session}`,
  );
}

/**
 * Start the run again: in the held window, in place — or, when the window
 * stood in another floor's host or was not kept, placed fresh in its own
 * floor's host, with the held window closed once the new one stands. On a
 * host whose windows carry no tags the run starts in a new block of the same
 * window (design/0128-rex-host-restart/), and the `resumed` event is completed
 * with its binding under the same lock, as a placement completes its launch.
 */
async function relaunch(
  root: string,
  ctx: Context,
  listing: OpenSessionListing,
  assessed: Assessed | undefined,
  held: string | undefined,
  env: Env,
): Promise<RestartRow['placed']> {
  const id = listing.record.id;
  const epoch = latestLaunch(listing.record)?.at;
  if (epoch === undefined) throw new WardError(`session ${id} has no launch event`);
  const run = await resumeRunOf(root, listing);
  const floor = assessed?.floor ?? placementFloor(listing, await readAllSessions(root));
  const runs = runsOf(ctx, listing.record, floor);
  if (held !== undefined && assessed?.misplaced !== true) {
    const naming = await readNaming(root);
    const relaunched = ctx.host.relaunch({
      window: held,
      session: id,
      tags: { session: id, epoch },
      label: naming.label(listing),
      cwd: resolve(root, listing.record.workingDirectory),
      env: { WARD_AGENT: id },
      command: [...harnessCommand(run.adapter, run.configuredCommand, env).command, ...run.argv],
      ...boundBy(runs),
    });
    if (relaunched === undefined) {
      return { group: assessed?.live.group ?? '', window: held, inPlace: true };
    }
    await keepBinding(root, listing, relaunched.binding);
    return { group: assessed?.live.group ?? '', window: relaunched.window, inPlace: true };
  }
  const placed = await placeLaunch(
    root,
    { kind: ctx.kind, host: ctx.host, workspace: ctx.workspace },
    listing,
    { harness: run.adapter, configuredCommand: run.configuredCommand, argv: run.argv },
    env,
  );
  if (held !== undefined) ctx.host.close(held, id, runs);
  return { group: placed.group, window: placed.window, inPlace: false };
}

// -- from inside ----------------------------------------------------------------

/**
 * Hand a restart of the caller's own session to a helper the host owns, and
 * return at once. Refused unless the session assesses `self`: everything that
 * does not need the run idle is checked here, where the caller can read why.
 */
export async function scheduleSelfRestart(
  root: string,
  id: string,
  options: RestartOptions = {},
): Promise<RestartRow> {
  const env = options.env ?? process.env;
  const ctx = await contextFor(root, id, options);
  const assessed = await assess(ctx, await requireOpenSession(root, id));
  if (assessed.step !== 'self') throw new RestartRefused(assessed.step, assessed.detail);
  const runDetached = ctx.host.runDetached?.bind(ctx.host);
  if (runDetached === undefined) {
    throw new RestartRefused('unsupported', `${ctx.kind} has no helper to hand the restart to`);
  }
  const callerVariables = ctx.host.callerVariables ?? [];
  const helperEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(withoutRunIdentity(env))) {
    if (value !== undefined && !callerVariables.includes(key)) helperEnv[key] = value;
  }
  helperEnv[RESTART_OF_ENV] = id;
  clearRestartNotice(ctx.workspace, id);
  // The operator's word travels with the helper (design/0115-restart-assume-idle/),
  // for the restart it makes once the turn has ended — never for the wait.
  runDetached(
    [
      ...helperCommand(env),
      'session',
      'restart',
      id,
      '--after-turn',
      ...(ctx.assumeIdle ? ['--assume-idle'] : []),
    ],
    root,
    helperEnv,
  );
  return { ...rowOf(assessed), outcome: 'scheduled' };
}

/** How the helper runs Ward: the same runtime and entry as this process's. */
function helperCommand(env: Env): string[] {
  const override = env.WARD_RESTART_HELPER;
  if (override !== undefined && override !== '') return [override];
  return [process.execPath, fileURLToPath(new URL('../cli/index.ts', import.meta.url))];
}

/**
 * The helper's half: wait up to the grace for the run to read idle, then
 * restart it — or leave a restart notice saying why not. Refused unless the
 * scheduling verb named this session, so the waiting form is no public way
 * around the busy refusal.
 */
export async function restartAfterTurn(
  root: string,
  id: string,
  options: RestartOptions = {},
): Promise<RestartRow> {
  const env = options.env ?? process.env;
  if (env[RESTART_OF_ENV] !== id) {
    throw new WardError(
      `--after-turn is the restart helper's own form, started by ward session restart ${id} from ` +
        `inside the session's window — run it yourself instead: ward session restart ${id}`,
    );
  }
  const grace = positive(env, 'WARD_RESTART_GRACE_MS', TURN_GRACE_MS);
  // The wait is for the requesting turn to end, read as Ward reads it: the
  // operator's word that the run is idle cannot say when THIS turn is over,
  // so it is set aside here and given back to the restart that follows.
  const ctx = { ...(await contextFor(root, id, options)), assumeIdle: false };
  const deadline = Date.now() + grace;
  let assessed = await assess(ctx, await requireOpenSession(root, id));
  while (assessed.step === 'busy' && Date.now() < deadline) {
    await Bun.sleep(TURN_POLL_MS);
    assessed = await assess(
      { ...ctx, all: await readAllSessions(root) },
      await requireOpenSession(root, id),
    );
  }
  try {
    if (assessed.step !== 'restart') {
      const why =
        assessed.step === 'busy'
          ? `the turn had not ended after ${Math.round(grace / 1000)} s`
          : assessed.detail;
      throw new RestartRefused(assessed.step, why);
    }
    return await restartSession(root, id, options);
  } catch (error) {
    const step = error instanceof RestartRefused ? error.step : 'failed';
    await writeRestartNotice({
      workspace: ctx.workspace,
      session: id,
      at: new Date().toISOString(),
      step,
      reason: messageOf(error),
      retry:
        error instanceof RestartBroke
          ? error.retry
          : `ward session restart ${id}${options.assumeIdle === true ? ' --assume-idle' : ''}`,
    });
    throw error;
  }
}

// -- the sweep -----------------------------------------------------------------

/**
 * Enact a plan: restart every `restart` row, one after another, then schedule
 * a `self` row last. Each row is re-assessed under the lock as it is reached,
 * so one that went busy since the plan is refused, not cut off. A failure
 * never stops the rows after it.
 */
export async function enactRestartAll(
  root: string,
  plan: RestartPlan,
  options: RestartOptions & { readonly onSession?: (row: RestartRow) => void } = {},
): Promise<RestartRow[]> {
  const enacted: RestartRow[] = [];
  // The plan was made on the operator's word or not; its enactment is made on
  // the same, whatever the caller passes (design/0115-restart-assume-idle/).
  const each = { ...options, assumeIdle: plan.assumeIdle };
  const settle = (row: RestartRow) => {
    enacted.push(row);
    options.onSession?.(row);
  };
  for (const row of plan.sessions) {
    if (row.step === 'restart')
      settle(await attempt(row, () => restartSession(root, row.record.id, each)));
    else if (row.step === 'self')
      settle(await attempt(row, () => scheduleSelfRestart(root, row.record.id, each)));
    else settle(row);
  }
  return enacted;
}

async function attempt(row: RestartRow, act: () => Promise<RestartRow>): Promise<RestartRow> {
  try {
    return await act();
  } catch (error) {
    if (error instanceof RestartRefused) {
      return {
        ...row,
        outcome: error.step === 'timeout' ? 'timeout' : 'refused',
        refusedAt: error.step,
        reason: error.reason,
      };
    }
    return { ...row, outcome: 'failed', reason: messageOf(error) };
  }
}

/** The steps a rerun may change — the ones an enacted sweep's exit code is charged with. */
const RERUN_MAY_CHANGE: ReadonlySet<RestartStep | 'timeout'> = new Set([
  'busy',
  'no-prompt',
  'draft',
  'background',
  'unknown',
  'no-history',
  'timeout',
]);

/**
 * Whether an enacted sweep leaves something it should have done undone: an
 * attempt that failed or timed out, or a row left (or refused) at a step a
 * rerun may change. `not-running`, `elsewhere` and `unsupported` are standing
 * facts, reported and not charged.
 */
export function leftUndone(rows: readonly RestartRow[]): boolean {
  return rows.some(
    (row) =>
      row.outcome === 'failed' ||
      row.outcome === 'timeout' ||
      (row.outcome === undefined && RERUN_MAY_CHANGE.has(row.step)) ||
      (row.outcome === 'refused' && RERUN_MAY_CHANGE.has(row.refusedAt ?? row.step)),
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// -- for a close ------------------------------------------------------------------

/**
 * Assess open sessions for a caller other than a restart — a task's close
 * (design/0129-task-close-closes-floor-sessions/) — by the very reading a
 * restart makes, one row each. Writes nothing.
 */
export async function assessOpenSessions(
  root: string,
  listings: readonly OpenSessionListing[],
  options: RestartOptions = {},
): Promise<RestartRow[]> {
  // Each in the host its record names (design/0128-rex-host-restart/), one
  // context per host.
  const contexts = new Map<HostKind, Context>();
  const rows: RestartRow[] = [];
  for (const listing of listings) {
    const kind = hostedBy(listing.record) ?? KIND;
    let ctx = contexts.get(kind);
    if (ctx === undefined) {
      ctx = await contextOf(root, options, kind);
      contexts.set(kind, ctx);
    }
    rows.push(rowOf(await assess(ctx, listing)));
  }
  return rows;
}

/**
 * End one idle run as a restart ends it — the window held, the exit line
 * typed through the read-back, the pane seen dead — and start nothing
 * (design/0129-task-close-closes-floor-sessions/). The window is left held
 * and dead for the caller's teardown. Refused with {@link RestartRefused},
 * the run left going, unless the session assesses `restart` now; a draft on
 * its line or a background-work question its exit raises refuses here too.
 * Writes no record: the caller's close is the record.
 */
export async function endIdleRun(
  root: string,
  id: string,
  options: RestartOptions = {},
): Promise<void> {
  const ctx = await contextFor(root, id, options);
  const env = options.env ?? process.env;
  const exitWait = positive(env, 'WARD_RESTART_EXIT_WAIT_MS', EXIT_WAIT_MS);
  const now = await assess(ctx, await requireOpenSession(root, id));
  if (now.step !== 'restart' || now.own === undefined) {
    throw new RestartRefused(now.step, now.detail);
  }
  await shutdown(ctx.host, now, endingRuns(ctx, now), exitWait, () => {});
}

/**
 * The runs an ending hands its host. A run the host brought back after its
 * own restart is the session's live run by the evidence the host reads (the
 * block the record binds, the conversation on its command line), so a close
 * ends it as it ends any run, by its exit line
 * (design/0131-rex-host-restore-and-reboot/) — without recording an
 * adoption, since the close is the record: the host is asked for the binding
 * that adopts it, and that binding stands in for the record's latest run for
 * this ending alone. Anything else the host answers refuses the ending.
 */
function endingRuns(ctx: Context, now: Assessed): RecordedRuns {
  const runs = runsOf(ctx, now.record, now.floor);
  const own = now.own;
  if (own === undefined || own.restored !== 'run') return runs;
  const answer = ctx.host.adopt?.(own.window, now.record.id, runs);
  if (answer?.outcome !== 'adopt') {
    throw new RestartRefused(
      'unknown',
      `the run ${ctx.kind} brought back could not be confirmed as this session's (${
        answer === undefined ? `${ctx.kind} cannot adopt a run` : answer.reason
      })`,
    );
  }
  return {
    ...runs,
    runs: [...runs.runs, { epoch: own.tags.epoch, binding: answer.binding, adopted: true }],
  };
}
