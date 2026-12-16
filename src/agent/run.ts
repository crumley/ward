// Starting, resuming, and locating the agent RUN behind a recorded session
// (design/0029-launched-sessions/, design/0044-pi-harness/) — the Ward-shaped
// half of the agent-harness seam. The adapters (src/harness/) know how to
// build an argv, name a handle, and find a run's history; this module knows
// what Ward wants done: which record to write first, what environment declares
// the agent, which events to append, how a failure is recorded rather than
// lost — and which adapter to route to. A launch routes by the configured
// `agent.harness`; a resume, a locate, or a close routes by the recorded
// handle's prefix, so a run keeps the harness it was born under whatever the
// configuration later says.
//
// The invariant everything here is arranged around: RECORD, THEN LAUNCH. The
// session document — state `open`, handle, working directory, purpose — is
// written and committed BEFORE any process exists, so a crash between the two
// leaves an honest record of an open session with a handle that resolves to
// nothing (`ward session locate` says so), never a running agent Ward has
// never heard of. The record is the source of truth (§16); a process is not.
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { WardError } from '../errors.ts';
import { readMachine } from '../global/machine.ts';
import { clearRestartNotice } from '../global/restart-notice.ts';
import {
  type HarnessAdapter,
  type LocateResult,
  type RunResult,
  runHarness,
} from '../harness/adapter.ts';
import { adapterForHandle, adapterNamed } from '../harness/index.ts';
import type { PlacementHost } from '../host/host.ts';
import type { SessionRecord } from '../store/types.ts';
import { workspaceId } from '../workspace/identity.ts';
import {
  appendSessionEvent,
  clearedEvents,
  findSession,
  type OpenSessionListing,
  type OpenSessionOptions,
  openFloorSession,
  openWorkspaceSession,
  readOpenSessions,
  recordResume,
  requireOpenSession,
} from '../workspace/sessions.ts';
import { atStartCommand } from './at-start.ts';
import { readAgentConfig } from './config.ts';
import {
  adoptRestored,
  chooseHost,
  guardResume,
  type HostChoice,
  type HostFlag,
  hostOf,
  joinOf,
  type LiveState,
  liveStateOf,
  type PlacedRun,
  placeLaunch,
  type ResumeGate,
} from './host.ts';
import { launchName, readNaming } from './naming.ts';
import { attendingFloorOf, attendingOf, isCoordinator } from './placement.ts';
import type { Resolved } from './settings.ts';
import { setTerminalTitle } from './title.ts';

/**
 * A launch's outcome: a foreground run that has exited (the caller waited on
 * it), or a run placed in a detached host that is still going
 * (design/0031-detached-session-hosting/) — the open returns once the host
 * holds it, because Ward is no longer the run's parent.
 */
export type LaunchedSession =
  | { readonly record: SessionRecord; readonly run: RunResult }
  | { readonly record: SessionRecord; readonly hosted: HostedRun };

export interface HostedRun extends PlacedRun {
  /**
   * The window as ONE read found it, a beat after it was placed: `exited`
   * (with how it ended) when the run had already failed by then, `gone` when
   * it had already exited cleanly and closed its window
   * (design/0070-clean-exit-closes-window/), otherwise `live`. A report, not
   * a guarantee — `live` says the run was going when read, and a run that
   * ends a moment later is told by every later read (`ward session show`):
   * from the window kept for it when it failed, as no window when it did
   * not. Callers that need "has it ended" ask again; they never treat this
   * `live` as settled.
   */
  readonly live: LiveState | undefined;
  /**
   * True when nothing was started: the host had brought the session's run back
   * by itself after its own restart, and the resume adopted it
   * (design/0131-rex-host-restore-and-reboot/).
   */
  readonly adopted?: boolean;
}

export interface LaunchOptions {
  /** `--detach` or `--foreground`, over the configured `agent.host`. */
  readonly hostFlag?: HostFlag | undefined;
  /** Told when a configured host is unavailable and the run degrades to the foreground. */
  readonly onNotice?: (notice: string) => void;
}

/**
 * How long a hosted launch waits before reading its window back: long enough
 * for a run that cannot start (a missing program, a bad flag) to have died
 * on an idle machine, short enough not to be felt. It is a courtesy, not a
 * bound: on a loaded machine a run can take longer than this to start and
 * fail, and the open then reports `live` honestly (see {@link HostedRun}).
 * No wait is long enough to turn the report into a promise about a process
 * Ward is not the parent of, so the beat stays short.
 */
const VERIFY_BEAT_MS = 300;

/**
 * Called with the record as it stands the instant before the process starts.
 * It exists so the caller can REPORT the record first — the CLI prints its
 * `--json` document there — which is the record-then-launch ordering made
 * observable instead of merely promised.
 */
type Recorded = (record: SessionRecord) => void;

/**
 * The scope a launched session opens at: the workspace itself, or one floor
 * (design/0051-floor-scope-sessions/), optionally working one of its tasks
 * (design/0078-task-named-windows/). A task session is never launched — it
 * stays the record-only verb 0004 built.
 */
export type LaunchScope =
  | { readonly floor?: undefined; readonly task?: undefined }
  | { readonly floor: number; readonly task?: string | undefined };

/**
 * Open a workspace- or floor-scope session and run the agent in it, in the
 * foreground. The two differ only in the record — its scope, where it lives,
 * the default purpose — and never in how the agent is started: a floor
 * session stands where a workspace session stands, at the root.
 *
 * The adapter is chosen from the resolved `agent.harness` (default `claude`) —
 * a launch has no handle yet, so the configured harness is what selects it.
 * The handle is ASSIGNED, not discovered: Ward mints a UUID and passes it as
 * the harness's externally-supplied session id, so the run is born under an id
 * Ward already recorded. That is the directive's constraint met exactly — the
 * id costs no tokens and puts no Ward context into the agent's window.
 *
 * The child is told `WARD_AGENT=<session id>`: a Ward-launched session is born
 * declared, so its very first `ward` call already gets agent-shaped output and
 * is attributable to this session.
 *
 * When the run exits, the session STAYS OPEN. An exit is not a close — open ≠
 * running (intent/01-concepts/02-sessions-and-lifecycle.md) — so the record
 * still says what it said, and the resume affordance the caller prints is what
 * turns it back into a run.
 */
export async function launchSession(
  root: string,
  at: LaunchScope,
  purpose: string | undefined,
  workingDirectory: string | undefined,
  startedBy: string | undefined,
  onRecorded: Recorded = () => {},
  launch: LaunchOptions = {},
): Promise<LaunchedSession> {
  const nativeId = randomUUID();
  // Resolved BEFORE the record is written, because what the run is started
  // with is part of what the record says (the session-log minimum names the
  // model): the record must be complete the moment it exists, not patched
  // after the process is up.
  const agent = await readAgentConfig(root);
  const adapter = adapterNamed(resolvedHarness(agent.harness));
  const model = chosenFlag('model', agent.model);
  const effort = chosenFlag('effort', agent.effort);
  const options = {
    handle: adapter.handle(nativeId),
    ...model,
    ...effort,
    ...(workingDirectory === undefined ? {} : { workingDirectory }),
    ...(startedBy === undefined ? {} : { startedBy }),
  };
  // Named before the record exists (design/0078-task-named-windows/), from
  // what the open is about to record — never from the id it will be given.
  const name = await launchName(root, at, purpose, startedBy);
  const atStart = await atStartCommand(options.handle);
  const argv = adapter.startArgv({
    nativeId,
    ...model,
    ...effort,
    ...(name === undefined ? {} : { name }),
    ...(atStart === undefined ? {} : { atStart }),
    args: argsOf(agent.args),
  });
  const named = at.task === undefined ? {} : { task: at.task };
  const open = (extra: Partial<OpenSessionOptions>) =>
    at.floor === undefined
      ? openWorkspaceSession(root, purpose, { ...options, ...extra })
      : openFloorSession(root, at.floor, purpose, { ...options, ...named, ...extra });
  // Chosen BEFORE the record is written, because the record says where the
  // run was placed — and before the store lock, because the host's readiness
  // check and hygiene preamble are not the critical section's to pay for.
  const choice = await chooseHost(root, launch.hostFlag, agent.host);
  if (choice.kind === 'foreground') {
    if (choice.notice !== undefined) launch.onNotice?.(choice.notice);
    const record = await open({});
    onRecorded(record);
    await titleForeground(root, { record, scopeDir: '' });
    const run = await runHarness(adapter, {
      argv,
      command: commandOf(agent.command),
      cwd: resolve(root, record.workingDirectory),
      env: { WARD_AGENT: record.id },
    });
    return { record, run };
  }
  // Hosted: the record and its `opened` event first, then — inside the same
  // store write — the floor host found or minted and the window created.
  let placed: { listing: OpenSessionListing; run: PlacedRun } | undefined;
  let recorded: string | undefined;
  try {
    const record = await open({
      host: choice.kind,
      withinLock: async (listing) => {
        recorded = listing.record.id;
        const run = await placeLaunch(root, choice, listing, {
          harness: adapter,
          configuredCommand: commandOf(agent.command),
          argv,
        });
        placed = { listing: run.listing ?? listing, run };
      },
    });
    return {
      record: placed?.listing.record ?? record,
      hosted: await verified(root, choice, placed),
    };
  } catch (error) {
    if (recorded === undefined) throw error;
    throw new WardError(
      `the agent did not start in ${choice.kind} — ${messageOf(error)}. Session ${recorded} is ` +
        `recorded and open: resume it with ward session resume ${recorded}`,
    );
  }
}

/**
 * Name the terminal a foreground run is about to take
 * (design/0061-host-names-and-titles/). A title is never the reason a run
 * does not start, so a failure to work one out is passed over in silence.
 */
async function titleForeground(root: string, listing: OpenSessionListing): Promise<void> {
  try {
    setTerminalTitle((await readNaming(root)).foreground(listing));
  } catch {
    // The run starts untitled.
  }
}

/**
 * A launch of the session answers any restart notice it had
 * (design/0091-session-restart/): the run it was about is replaced. Best
 * effort, like the notice's removal itself.
 */
async function forgetRestartNotice(root: string, id: string): Promise<void> {
  try {
    clearRestartNotice(await workspaceId(root), id);
  } catch {
    // No workspace id, no notice keyed by it.
  }
}

/** A resumed run's harness name — and a name is never why a resume does not happen. */
async function resumeName(root: string, listing: OpenSessionListing): Promise<string | undefined> {
  try {
    return (await readNaming(root)).harness(listing);
  } catch {
    return undefined;
  }
}

/** Read a placed window back a beat later, so an exit already over is reported now. */
async function verified(
  root: string,
  choice: Extract<HostChoice, { host: unknown }>,
  placed: { listing: OpenSessionListing; run: PlacedRun } | undefined,
): Promise<HostedRun> {
  if (placed === undefined) throw new WardError('the host placed nothing');
  await Bun.sleep(VERIFY_BEAT_MS);
  const live = await liveStateOf(root, placed.listing, process.env, choice.host);
  return { ...placed.run, live };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Resume a recorded session: re-attach to its underlying run, in the directory
 * it ran in, and record the attempt either way. The adapter is the RECORDED
 * handle's, never the configuration's — the run is the harness it was born
 * under, so a `claude:` session resumes through claude even in a workspace now
 * configured for pi.
 *
 * LOCATE COMES FIRST (design/0038-machine-bound-sessions/). A harness history
 * that is not on this machine cannot be resumed here, and spawning a run that
 * can only fail spends a process and a terminal to learn what one lookup
 * already knew. Found here is resumed here whatever machine the record names —
 * facts beat assumptions, and a transcript may have been carried across — while
 * gone splits by what the record says:
 *
 * - **another machine** — refused before anything is written or spawned, with
 *   the machine that CAN resume it named. No `resumed` event: nothing was
 *   attempted here, and an event saying otherwise would falsify the trail.
 * - **this machine, or unrecorded** — the thread is UNRESUMABLE, the intent's
 *   third per-thread outcome (intent/01-concepts/02-sessions-and-lifecycle.md,
 *   Recovery): `resume-failed` is appended with its cause, the session stays
 *   open, and the caller is refused with the fresh-start affordance.
 *
 * The `resumed` event is otherwise appended BEFORE the launch, because the
 * attempt is the fact, and an attempt that dies with the process it was about
 * to start must still be visible. A spawn that never gets off the ground
 * appends `resume-failed` with its cause.
 *
 * Model and effort are deliberately not passed (see each adapter's
 * `resumeArgv`); `agent.args` is, because those are per-invocation flags; and
 * so is the run's name, worked out afresh (design/0078-task-named-windows/),
 * and the at-start command (design/0106-whoami-at-start/), which a harness
 * holds only for the life of the process it was passed to.
 */
export async function resumeSession(
  root: string,
  id: string,
  onRecorded: Recorded = () => {},
  launch: LaunchOptions = {},
): Promise<LaunchedSession> {
  const open = await requireOpenSession(root, id);
  const { adapter, nativeId } = adapterAndIdOf(open.record);
  // A run the host brought back by itself after its own restart is the
  // recorded conversation, already going: it is adopted, never started a
  // second time beside it (design/0131-rex-host-restore-and-reboot/).
  const adopted = await adoptRestored(root, id);
  if (adopted !== undefined) {
    const listing = { scopeDir: open.scopeDir, record: adopted.record };
    const group = adopted.group ?? '';
    return {
      record: adopted.record,
      hosted: {
        floor: adopted.floor,
        group,
        window: adopted.window,
        createdGroup: false,
        ...joinOf(hostOf(adopted.kind), group),
        listing,
        live: await liveStateOf(root, listing),
        adopted: true,
      },
    };
  }
  // A run still going in its host is not a run to resume, whatever its
  // transcript says — refused first, with the way to join it, before a
  // missing history is recorded as a failure it is not. (Read-only: the
  // binding check, and any clearing, happen again under the lock.)
  await guardResume(root, open);
  const history = adapter.locate(nativeId, resolve(root, open.record.workingDirectory));
  if (history.outcome === 'gone') {
    await refuseUnresumable(root, open.record, history.path, adapter.retentionNote);
  }
  const agent = await readAgentConfig(root);
  // The name again, from the record as it stands now: a floor session that
  // has moved to another task comes back under that task's name
  // (design/0078-task-named-windows/).
  const argv = adapter.resumeArgv(
    nativeId,
    argsOf(agent.args),
    await resumeName(root, open),
    await atStartCommand(adapter.handle(nativeId)),
    history.path,
  );
  const choice = await chooseHost(root, launch.hostFlag, agent.host);
  // The gate runs whatever this resume's host: a window still running from a
  // hosted launch refuses a foreground resume exactly as a hosted one.
  // A dead window the gate finds is cleared only once its replacement stands
  // (or, in the foreground, once the event is recorded): its host is never
  // left empty in between, so tmux never ends it under a human sitting in it.
  let gate: ResumeGate | undefined;
  const guard = async (listing: OpenSessionListing) => {
    gate = await guardResume(root, listing);
    return gate.cause;
  };
  const clearDead = () => gate?.clearDead();
  if (choice.kind !== 'foreground') {
    let placed: { listing: OpenSessionListing; run: PlacedRun } | undefined;
    let wrote = false;
    try {
      const record = await recordResume(root, id, {
        host: choice.kind,
        guard,
        withinLock: async (listing) => {
          wrote = true;
          try {
            const run = await placeLaunch(root, choice, listing, {
              harness: adapter,
              configuredCommand: commandOf(agent.command),
              argv,
            });
            placed = { listing: run.listing ?? listing, run };
          } finally {
            // Cleared even when the placement failed: left standing, the dead
            // window would wear this session's tag under an epoch the record
            // has moved past, and attach would refuse it as a stranger.
            clearDead();
          }
        },
      });
      await forgetRestartNotice(root, id);
      return {
        record: placed?.listing.record ?? record,
        hosted: await verified(root, choice, placed),
      };
    } catch (error) {
      if (!wrote) throw error;
      const cause = `${choice.kind}: ${messageOf(error)}`;
      await appendSessionEvent(root, id, 'resume-failed', cause);
      throw new WardError(
        `the agent did not start in ${choice.kind} — ${messageOf(error)}. Session ${id} is still ` +
          'open and the failure is recorded on it (resume-failed)',
      );
    }
  }
  if (choice.notice !== undefined) launch.onNotice?.(choice.notice);
  const record = await recordResume(root, id, { guard, withinLock: async () => clearDead() });
  await forgetRestartNotice(root, id);
  onRecorded(record);
  await titleForeground(root, { record, scopeDir: open.scopeDir });
  const run = await runHarness(adapter, {
    argv,
    command: commandOf(agent.command),
    cwd: resolve(root, record.workingDirectory),
    env: { WARD_AGENT: record.id },
  });
  if (run.outcome === 'failed') {
    return { record: await appendSessionEvent(root, id, 'resume-failed', run.cause), run };
  }
  return { record, run };
}

/**
 * What a resume of this session would run, worked out exactly as
 * `resumeSession` works it out — the recorded handle's adapter, its native
 * id, `resumeArgv` with `agent.args` and the run's name as it stands now —
 * plus where its history is. For a caller that starts the run itself
 * (design/0091-session-restart/, which re-creates a run in the window it
 * already has).
 */
export async function resumeRunOf(
  root: string,
  listing: OpenSessionListing,
): Promise<{
  readonly adapter: HarnessAdapter;
  readonly nativeId: string;
  readonly argv: readonly string[];
  readonly configuredCommand: readonly string[] | undefined;
  readonly history: LocateResult;
}> {
  const { adapter, nativeId } = adapterAndIdOf(listing.record);
  const agent = await readAgentConfig(root);
  const history = adapter.locate(nativeId, resolve(root, listing.record.workingDirectory));
  const argv = adapter.resumeArgv(
    nativeId,
    argsOf(agent.args),
    await resumeName(root, listing),
    await atStartCommand(adapter.handle(nativeId)),
    history.outcome === 'found' ? history.path : undefined,
  );
  return {
    adapter,
    nativeId,
    argv,
    configuredCommand: commandOf(agent.command),
    history,
  };
}

export interface SessionLocation extends LocateResult {
  readonly record: SessionRecord;
  readonly handle: string;
  /** The harness that minted the handle — reported so `--json` names it. */
  readonly harness: string;
  readonly nativeId: string;
  /**
   * Where the run stands in its detached host, derived now — undefined for a
   * session whose latest run was in the foreground, or that is closed
   * (design/0031-detached-session-hosting/).
   */
  readonly live: LiveState | undefined;
  /**
   * The runs the session held before a clear, oldest first
   * (design/0107-record-run-after-clear/), each located as the current one
   * is — the conversation as it stood until that clear.
   */
  readonly earlier: readonly EarlierRun[];
}

/** A run a session held before a clear, located. */
export interface EarlierRun extends LocateResult {
  readonly handle: string;
  readonly clearedAt: string;
  readonly nativeId: string;
}

/**
 * Where a session's history lives — found, or gone. Both are ordinary
 * outcomes, never an error exit: harness retention is the harness's, and
 * reflection must be able to learn what it CANNOT read. The lookup uses the
 * RECORDED working directory, because a run's history is addressed by the
 * directory it stood in — not wherever the caller is asking from — and the
 * RECORDED handle's adapter, because the run is the harness it was born under.
 */
export async function locateSession(
  root: string,
  id: string,
  host?: PlacementHost,
): Promise<SessionLocation> {
  // Closed sessions locate too: reflection reads finished work, and refusing
  // a closed id would put the harness history of everything that ever
  // completed out of reach.
  const found = await findSession(root, id);
  const { adapter, nativeId } = adapterAndIdOf(found.record);
  return {
    record: found.record,
    handle: found.record.handle ?? '',
    harness: adapter.name,
    nativeId,
    ...adapter.locate(nativeId, resolve(root, found.record.workingDirectory)),
    live: await liveStateOf(root, found, process.env, host),
    earlier: earlierRuns(root, found.record),
  };
}

/**
 * The two honest refusals for a session whose history is not here, and the
 * one event that separates them. Both name a way forward, because a session
 * that cannot be resumed is not a session that must be abandoned: the work
 * continues in a fresh run, which is a DIFFERENT act with a different word
 * (intent/01-concepts/02-sessions-and-lifecycle.md — continuing a gone thread
 * is never called resume).
 *
 * The refusal on this machine says what is known — no history where the
 * harness would keep it — and leaves the cause to the harness's own note,
 * which names the possibilities (a run that ended before its first message
 * wrote none, design/0110-unresumable-says-how-to-end/). It names the close
 * as well as the fresh open, because Ward never closes an unresumable session
 * on its behalf and an open one stays what it was: a coordinator or a floor's
 * attending is still the session `wsa` joins, so a fresh open alone would
 * leave the human meeting the same refusal there.
 */
async function refuseUnresumable(
  root: string,
  record: SessionRecord,
  path: string,
  note: string,
): Promise<void> {
  const here = (await readMachine()).name;
  const there = record.machine;
  if (there !== undefined && there !== here) {
    throw new WardError(
      `session ${record.id} ran on ${there}; its history is not on ${here} (looked at ${path}). ` +
        `Resume it on ${there}, or start a fresh session here: ${freshOpen(record)}`,
    );
  }
  await appendSessionEvent(root, record.id, 'resume-failed', `history not found at ${path}`);
  const role = await standingRole(root, record, here);
  throw new UnresumableError(
    record,
    `session ${record.id} has no harness history on ${here} (looked at ${path}) — ${note}. ` +
      'The attempt is recorded as resume-failed, and the session stays open: Ward never closes ' +
      `it for you${role === undefined ? '' : `, and while it is open it is still ${role.is}`}. ` +
      `If its run held nothing to keep, end it and start afresh: ward session close ${record.id}, ` +
      `then ${role === undefined ? freshOpen(record) : `${role.join} (or ${freshOpen(record)})`}`,
  );
}

/**
 * The refusal for a session whose history is not on this machine, the machine
 * it ran on (or none recorded). It carries the record so that a caller with a
 * human at its terminal can offer to close it and open a fresh session in its
 * place (design/0123-bare-rooms-and-replacing-unresumable/); the refusal for another
 * machine's session is a plain WardError, since its history may well exist
 * where it ran.
 */
export class UnresumableError extends WardError {
  readonly record: SessionRecord;
  constructor(record: SessionRecord, message: string) {
    super(message);
    this.record = record;
  }
}

/**
 * What an open session still is to the shell's way in, when it is anything:
 * a coordinator `wsa` offers, or its floor's attending on this machine, the
 * one `wsa N` joins rather than opening another — with the shorthand that
 * would open its successor once it is closed.
 */
async function standingRole(
  root: string,
  record: SessionRecord,
  machine: string,
): Promise<{ readonly is: string; readonly join: string } | undefined> {
  if (isCoordinator(record)) return { is: 'a coordinator wsa joins', join: 'wsa' };
  const floor = attendingFloorOf(record);
  if (floor === undefined) return undefined;
  const attending = attendingOf(await readOpenSessions(root), floor, machine);
  if (attending?.record.id !== record.id) return undefined;
  return { is: `floor ${floor}'s attending, the session wsa ${floor} joins`, join: `wsa ${floor}` };
}

/**
 * The open that starts a fresh run at the same scope — a floor session's
 * successor is another floor session, not a workspace one.
 */
function freshOpen(record: SessionRecord): string {
  // A purpose is optional at workspace and floor scope, so the command is
  // whole as printed (design/0134-plain-tmux-suggestions/).
  return record.floor === undefined
    ? 'ward session open'
    : `ward session open --floor ${record.floor}`;
}

/**
 * The adapter that can read a session's handle, and the native id inside it. A
 * session with no handle, or one whose harness Ward no longer has, is refused
 * by name rather than guessed at: the handle says which adapter can resolve it.
 */
/**
 * Each handle a clear moved the session off, located where the current one
 * is: the same working directory, by its own harness. A handle no adapter
 * reads is left out — there is nothing to say about where it is.
 */
function earlierRuns(root: string, record: SessionRecord): EarlierRun[] {
  const cwd = resolve(root, record.workingDirectory);
  return clearedEvents(record).flatMap((event) => {
    const adapter = adapterForHandle(event.handle);
    const nativeId = adapter?.nativeId(event.handle) ?? null;
    if (adapter === null || nativeId === null) return [];
    return [
      { handle: event.handle, clearedAt: event.at, nativeId, ...adapter.locate(nativeId, cwd) },
    ];
  });
}

function adapterAndIdOf(record: SessionRecord): { adapter: HarnessAdapter; nativeId: string } {
  if (record.handle === undefined) {
    throw new WardError(
      `session '${record.id}' has no harness handle — Ward did not launch it, so there is no ` +
        "run to re-attach to; record one by giving your harness's own run id to ward session " +
        'open --handle, prefixed by the harness (claude: or pi:)',
    );
  }
  const adapter = adapterForHandle(record.handle);
  if (adapter === null) {
    throw new WardError(
      `session '${record.id}' carries handle '${record.handle}', which no harness Ward has can ` +
        "resolve — an adapter reads its own '<harness>:<id>' handles",
    );
  }
  const nativeId = adapter.nativeId(record.handle);
  if (nativeId === null) {
    throw new WardError(
      `session '${record.id}' carries handle '${record.handle}' with no id after its prefix`,
    );
  }
  return { adapter, nativeId };
}

/** The resolved harness value — always present, since its default is `claude`. */
function resolvedHarness(resolved: Resolved<string>): string {
  return resolved.provenance === 'absent' ? 'claude' : resolved.value;
}

/**
 * A resolved key as an optional field: present when a layer answered, ABSENT
 * when nobody did — so the spread contributes nothing and the flag is omitted
 * from the command entirely (design/0028-agent-configuration/). Ward never
 * invents a model or an effort.
 */
function chosenFlag<K extends string>(
  key: K,
  resolved: Resolved<string>,
): Partial<Record<K, string>> {
  return resolved.provenance === 'absent' ? {} : ({ [key]: resolved.value } as Record<K, string>);
}

/** `args` always resolves (its default is the empty list), so it is never absent. */
function argsOf(resolved: Resolved<readonly string[]>): readonly string[] {
  return resolved.provenance === 'absent' ? [] : resolved.value;
}

/**
 * `agent.command` when a layer set it, else undefined — and the adapter's own
 * default program then runs (design/0035-agent-command/). Not recorded on the
 * session: how a harness is reached on THIS machine is a fact about the
 * machine, not about what the run was (the model is; the launcher is not).
 */
function commandOf(resolved: Resolved<readonly string[]>): readonly string[] | undefined {
  return resolved.provenance === 'absent' ? undefined : resolved.value;
}
