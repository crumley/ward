// The Ward-shaped half of detached hosting (design/0031-detached-session-hosting/):
// everything that reads a record — which host a launch selects, which floor a
// window is placed on, whether a window found by its tag is the record's OWN,
// what resume must refuse, and what close tears down. The host itself
// (src/host/) knows none of this; it is handed a floor, tags, and a command.
//
// Ownership is the rule this module exists to keep: a window found carrying a
// session's tag is that session's live half only when its epoch equals the
// `at` of the record's latest launch event and a host it stands in is stamped
// with this workspace's id. A window that fails either check is a stranger —
// reported, never acted on.
import { resolve } from 'node:path';
import pkg from '../../package.json' with { type: 'json' };
import { WardError } from '../errors.ts';
import { clearRestartNotice } from '../global/restart-notice.ts';
import { harnessCommand } from '../harness/adapter.ts';
import { adapterForHandle, withoutRunIdentity } from '../harness/index.ts';
import {
  type CloseResult,
  type FoundWindow,
  type FullHostKind,
  fullHost,
  type HostKind,
  type PlacementHost,
  type ProgramState,
  type RecordedRuns,
  type Restored,
  type SessionHost,
} from '../host/host.ts';
import { DEFAULT_DETACHED_KIND, hostFor } from '../host/index.ts';
import { readFormat } from '../store/format.ts';
import type { RexBinding, SessionEvent, SessionRecord } from '../store/types.ts';
import { workspaceId } from '../workspace/identity.ts';
import {
  closeSession,
  keepBinding,
  type OpenSessionListing,
  readAllSessions,
  recordAdoption,
  requireOpenSession,
} from '../workspace/sessions.ts';
import { readNaming, refreshNames, relabelHosted } from './naming.ts';
import { isAttending, placementFloor } from './placement.ts';
import type { AgentHost, Resolved } from './settings.ts';

type Env = Record<string, string | undefined>;

/**
 * The host a kind names, talked to from an environment that carries no run's
 * identity. A tmux server inherits the environment of the client that starts
 * it, and every window it ever creates inherits the server's: a `ward` run
 * from inside an agent's run would otherwise stamp that run's id, pid, and
 * private sockets onto every hosted run that follows (found by the premise
 * check, design/0031-detached-session-hosting/ build log).
 */
export function hostOf(kind: FullHostKind, env?: Env): SessionHost;
export function hostOf(kind: HostKind, env?: Env): PlacementHost;
export function hostOf(kind: HostKind, env: Env = process.env): PlacementHost {
  return hostFor(kind, withoutRunIdentity(env));
}

/**
 * The host to ask about a run of `kind`: the one a caller handed in when it
 * is that kind, else the kind's own. A caller holding the tmux host for a
 * whole pass (a floor move) must never look for a Rex-placed run in tmux.
 */
export function hostForKind(
  kind: HostKind,
  given: PlacementHost | undefined,
  env: Env = process.env,
): PlacementHost {
  return given !== undefined && given.kind === kind ? given : hostOf(kind, env);
}

/**
 * The format level at which a launch event may name Rex and keep its binding
 * (design/0124-rex-host-in-the-record/). Below it nothing is placed in Rex:
 * the record could not say where the run went, and an older Ward sharing the
 * workspace could not read it if it did.
 */
export const REX_FORMAT_LEVEL = 10;

/**
 * Why a workspace cannot hold a run of `kind` yet, or undefined when it can:
 * Rex needs the workspace at {@link REX_FORMAT_LEVEL}, with the upgrade as the
 * remedy. Asked before anything is recorded or placed.
 */
export function unrecordable(root: string, kind: HostKind): string | undefined {
  if (kind !== 'rex') return undefined;
  const recorded = readFormat(root);
  const level = recorded.state === 'level' ? recorded.level : Number.POSITIVE_INFINITY;
  if (level >= REX_FORMAT_LEVEL) return undefined;
  return (
    `a run hosted in rex is named in the session's record, which needs workspace format ` +
    `${REX_FORMAT_LEVEL}, and this workspace is at format ${level} — raise it with: ` +
    'ward workspace upgrade'
  );
}

/** The two ways a caller states where a run goes, beside the configuration. */
export type HostFlag = 'detach' | 'foreground';

/** What a launch will be hosted by: the foreground, or a detached host made ready. */
export type HostChoice =
  | { readonly kind: 'foreground'; readonly notice?: string }
  | { readonly kind: HostKind; readonly host: PlacementHost; readonly workspace: string };

/**
 * Select the host for one launch (design/0031-detached-session-hosting/,
 * the explicit-flag / configured-default decision). `--foreground` forces the
 * baseline. `--detach` asks for the configured detached host (tmux when the
 * configuration names none) and is REFUSED when it cannot be had — detaching
 * was the point of the invocation. A configured `agent.host` that cannot be
 * had DEGRADES to the foreground and says so — a preference must never be the
 * reason an agent cannot start. Readiness includes the workspace id the host
 * is stamped with, and the server-hygiene preamble, run here — before any
 * store lock is taken.
 */
export async function chooseHost(
  root: string,
  flag: HostFlag | undefined,
  configured: Resolved<AgentHost>,
  env: Env = process.env,
  given?: PlacementHost,
): Promise<HostChoice> {
  if (flag === 'foreground') return { kind: 'foreground' };
  const wanted = configured.provenance === 'absent' ? 'foreground' : configured.value;
  if (flag === undefined && wanted === 'foreground') return { kind: 'foreground' };
  const kind: HostKind = wanted === 'foreground' ? DEFAULT_DETACHED_KIND : wanted;
  const host = given ?? hostOf(kind, env);
  const problem = unrecordable(root, kind) ?? (await unready(root, host));
  if (problem === undefined) return { kind, host, workspace: await workspaceId(root) };
  if (flag === 'detach') {
    throw new WardError(
      `cannot detach: ${problem}. Nothing was recorded; run in the foreground with ` +
        'ward session open --foreground, or see: ward doctor',
    );
  }
  return {
    kind: 'foreground',
    notice:
      `host ${kind} unavailable (${problem}) — running in the foreground; ` +
      'this session ends with this terminal',
  };
}

async function unready(root: string, host: PlacementHost): Promise<string | undefined> {
  const check = host.check();
  if (!check.usable) return check.reason;
  try {
    await workspaceId(root);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  try {
    host.prepare();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/** The latest launch event — `opened` or `resumed` — whose `at` is the window's epoch. */
export function latestLaunch(record: SessionRecord): SessionEvent | undefined {
  return [...(record.events ?? [])]
    .reverse()
    .find((event) => event.event === 'opened' || event.event === 'resumed');
}

/**
 * The host the latest launch was placed in — undefined when it ran in the
 * foreground. The launch event says so, for every host
 * (design/0124-rex-host-in-the-record/): a launch the first Rex slice placed
 * (design/0118-rex-host-first-slice/), which named its host only in one
 * machine's Ward state, reads as a foreground run.
 */
export function hostedBy(record: SessionRecord): HostKind | undefined {
  return latestLaunch(record)?.host;
}

/**
 * What the record says of a session's runs, for a host whose windows carry no
 * tags (design/0124-rex-host-in-the-record/): every launch that kept a binding,
 * by its epoch, on this workspace's group for the session's placement floor.
 */
export function recordedRuns(
  record: SessionRecord,
  workspace: string,
  floor: number,
): RecordedRuns {
  const runs: { epoch: string; binding: RexBinding; adopted?: boolean }[] = [];
  for (const event of record.events ?? []) {
    if ((event.event === 'opened' || event.event === 'resumed') && event.binding !== undefined) {
      runs.push({
        epoch: event.at,
        binding: event.binding,
        // A run the host brought back and Ward adopted
        // (design/0131-rex-host-restore-and-reboot/).
        ...(event.by === 'host' ? { adopted: true } : {}),
      });
    }
  }
  const handle = record.handle;
  const conversation =
    handle === undefined ? null : (adapterForHandle(handle)?.nativeId(handle) ?? null);
  return {
    group: { workspace, floor },
    runs,
    ...(runs.length === 0 || conversation === null ? {} : { conversation }),
  };
}

// -- placement -----------------------------------------------------------------

export interface PlacedRun {
  readonly floor: number;
  readonly group: string;
  readonly window: string;
  readonly createdGroup: boolean;
  /** The command a human runs to join the floor's host — absent where no command joins it. */
  readonly join?: string;
  /** Where a human finds the run when no command joins it (design/0118-rex-host-first-slice/). */
  readonly watch?: string;
  /**
   * The session as it stands once placed: its launch event completed with the
   * host's binding where the host tags nothing (design/0124-rex-host-in-the-record/),
   * else the listing the placement was handed. Absent only where a caller
   * reports a run it did not place.
   */
  readonly listing?: OpenSessionListing;
}

export interface RunToPlace {
  readonly harness: Parameters<typeof harnessCommand>[0];
  readonly configuredCommand: readonly string[] | undefined;
  readonly argv: readonly string[];
}

/**
 * Place a just-recorded launch in its floor's host. Called INSIDE the store
 * write that recorded the launch, so the records read here are current and no
 * concurrent launch can interleave its own lookup-or-mint.
 */
export async function placeLaunch(
  root: string,
  choice: Extract<HostChoice, { host: PlacementHost }>,
  launched: OpenSessionListing,
  run: RunToPlace,
  env: Env = process.env,
): Promise<PlacedRun> {
  const all = await readAllSessions(root);
  const epoch = latestLaunch(launched.record)?.at;
  if (epoch === undefined) throw new WardError(`session ${launched.record.id} has no launch event`);
  const floor = placementFloor(launched, all);
  // Names first (design/0061-host-names-and-titles/): a host standing under
  // an older name is renamed before the window lands in it, so the join
  // command reported below names the host as it is now called.
  const naming = await readNaming(root, all);
  const full = fullHost(choice.host);
  if (full !== undefined) await refreshNames(root, full, choice.workspace, full.kind, naming);
  // A host that renames by id (Rex) is brought to its names the same way,
  // so a group an older Ward named plain wears its floor's emoji from now
  // (design/0137-rex-floor-identity/).
  else await relabelHosted(root, choice.host, naming);
  const placement = choice.host.place({
    group: { workspace: choice.workspace, floor },
    naming: naming.group(floor),
    tags: { session: launched.record.id, epoch },
    label: naming.label(launched),
    cwd: resolve(root, launched.record.workingDirectory),
    env: { WARD_AGENT: launched.record.id },
    command: [...harnessCommand(run.harness, run.configuredCommand, env).command, ...run.argv],
    version: pkg.version,
    // The floor's attending stands first in its host whenever it is placed
    // (design/0089-floor-attending/); every other window goes after the last.
    ...(isAttending(launched.record, all) ? { first: true } : {}),
  });
  // A host whose windows carry no tags hands back what the record must keep
  // to find the run again: the launch event is completed with it here, still
  // under the lock that recorded the launch.
  const listing =
    placement.binding === undefined
      ? launched
      : await keepBinding(root, launched, placement.binding);
  return {
    floor,
    group: placement.group,
    window: placement.window,
    createdGroup: placement.createdGroup,
    ...joinOf(choice.host, placement.group),
    listing,
  };
}

/** How a human reaches a group: the command that joins it, or where to look. */
export function joinOf(
  host: PlacementHost,
  group: string,
): { readonly join?: string; readonly watch?: string } {
  if (host.joinCommand !== undefined) return { join: host.joinCommand(group) };
  if (host.whereToWatch !== undefined) return { watch: host.whereToWatch(group) };
  return {};
}

// -- the live half, read -------------------------------------------------------

/**
 * Where a hosted session's run stands now — derived per read, never stored.
 * `exited` is a run that FAILED (a non-zero status, or a signal), its window
 * kept to say how. `gone` is no window at all, and covers two things that
 * cannot be told apart from here: a run that exited cleanly, which closes
 * its own window (design/0070-clean-exit-closes-window/), and a window or
 * host that was ended under the run — a reboot, a `kill-window`.
 */
export interface LiveState {
  readonly kind: HostKind;
  readonly state: 'live' | 'exited' | 'gone' | 'unknown';
  /** The placement floor, derived from the records. */
  readonly floor: number;
  /**
   * The host the window stands in — the placement floor's when it is linked
   * into several (an older Ward's floating coordinator).
   */
  readonly group?: string;
  readonly window?: string;
  readonly exitStatus?: number;
  readonly exitSignal?: string;
  /** Why the state could not be determined. */
  readonly reason?: string;
  /** Windows wearing this session's tag that are NOT its own (another epoch or workspace). */
  readonly strangers: readonly string[];
  /**
   * What a live run says of itself (design/0118-rex-host-first-slice/) —
   * present only from a host that keeps such a report, and only while the run
   * is live; a report the host kept but that is not the run's own word reads
   * `unreported`, with why.
   */
  readonly program?: ProgramState;
  /**
   * What the run's window holds after its host restarted under it
   * (design/0125-rex-host-real-workspace/): the run the host brought back
   * reads `live`, a shell the host put there or anything else reads `gone` —
   * reported, never acted on.
   */
  readonly restored?: Restored;
}

/**
 * Classify what the host answers for one session against the record: the
 * window that verifies (tag, epoch, workspace stamp) is the session's own;
 * every other tagged window is a stranger.
 */
export function classify(
  record: SessionRecord,
  answer: ReturnType<PlacementHost['find']>,
  workspace: string,
  floor: number,
  kind: HostKind,
): { live: LiveState; own?: FoundWindow } {
  if (answer.outcome === 'unknown') {
    return { live: { kind, state: 'unknown', floor, reason: answer.reason, strangers: [] } };
  }
  const epoch = latestLaunch(record)?.at;
  const isOwn = (window: FoundWindow) =>
    window.tags.session === record.id &&
    window.tags.epoch === epoch &&
    window.groups.some((group) => group.stamp?.workspace === workspace);
  // Session ids repeat across workspaces (every workspace has a
  // `workspace-1@<machine>`), so a window standing only in ANOTHER
  // workspace's hosts is that workspace's business, not a stranger of ours.
  const elsewhere = (window: FoundWindow) =>
    window.groups.length > 0 &&
    window.groups.every(
      (group) => group.stamp !== undefined && group.stamp.workspace !== workspace,
    );
  const own = answer.windows.find(isOwn);
  const strangers = answer.windows
    .filter((window) => !isOwn(window) && !elsewhere(window))
    .map((window) => window.window);
  if (own === undefined) return { live: { kind, state: 'gone', floor, strangers } };
  const home =
    own.groups.find(
      (group) => group.stamp?.workspace === workspace && group.stamp.floor === floor,
    ) ?? own.groups.find((group) => group.stamp?.workspace === workspace);
  const stands = own.restored === 'shell' || own.restored === 'foreign' ? 'gone' : undefined;
  return {
    own,
    live: {
      kind,
      state: stands ?? (own.dead ? 'exited' : 'live'),
      floor,
      ...(home === undefined ? {} : { group: home.name }),
      window: own.window,
      ...(own.exitStatus === undefined ? {} : { exitStatus: own.exitStatus }),
      ...(own.exitSignal === undefined ? {} : { exitSignal: own.exitSignal }),
      ...(own.restored === undefined ? {} : { restored: own.restored }),
      strangers,
    },
  };
}

/**
 * The live half of a session whose latest launch was hosted — undefined for
 * a foreground one, or a closed one (its window went with its close). A
 * workspace with no id cannot have placed anything, so it reads as unknown.
 */
export async function liveStateOf(
  root: string,
  listing: OpenSessionListing,
  env: Env = process.env,
  host?: PlacementHost,
): Promise<LiveState | undefined> {
  const kind = hostedBy(listing.record);
  if (kind === undefined || listing.record.state !== 'open') return undefined;
  const floor = placementFloor(listing, await readAllSessions(root));
  let workspace: string;
  try {
    workspace = await workspaceId(root);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { kind, state: 'unknown', floor, reason, strangers: [] };
  }
  const using = hostForKind(kind, host, env);
  const runs = recordedRuns(listing.record, workspace, floor);
  const { live } = classify(
    listing.record,
    using.find(listing.record.id, runs),
    workspace,
    floor,
    kind,
  );
  // The run's own word, where the host keeps it: asked only of a live run.
  if (live.state !== 'live' || live.window === undefined || using.programState === undefined) {
    return live;
  }
  return { ...live, program: using.programState(live.window, listing.record.id, runs) };
}

/** "exited 3" / "killed by SIGKILL" — how a kept, dead pane's run ended, for a human. */
export function describeExit(live: Pick<LiveState, 'exitStatus' | 'exitSignal'>): string {
  if (live.exitSignal !== undefined && live.exitSignal !== '')
    return `killed by ${live.exitSignal}`;
  return live.exitStatus === undefined ? 'exited' : `exited ${live.exitStatus}`;
}

// -- resume's gate -------------------------------------------------------------

/** What resume's gate found, for a resume it let through. */
export interface ResumeGate {
  /** How the previous hosted run ended — the `resumed` event's cause. */
  readonly cause?: string;
  /**
   * End the previous run's dead window, when the gate found one. Called by
   * the resume AFTER the replacement is placed (or, for a foreground resume,
   * after the event is recorded), still under the store lock: a host whose
   * only window was the dead one never stands empty, so it is never ended and
   * minted again under whoever is sitting in it. Does nothing when there was
   * no dead window.
   */
  readonly clearDead: () => void;
}

/**
 * The gate a resume passes under the store lock when the latest launch was
 * hosted: refuse over a LIVE window (two processes on one conversation), and
 * over a host that cannot answer; over a dead window of this session's own
 * (a run that failed), hand back how it ended and the means to clear it;
 * proceed when there is nothing — which is also how a run that exited
 * cleanly reads, so its `resumed` event carries no cause. The gate itself
 * ends nothing — the dead window was verified here,
 * against the launch it belongs to, and is cleared by the id it had then,
 * because the `resumed` event about to be written makes it another life's.
 * A stranger is never touched.
 */
export async function guardResume(
  root: string,
  open: OpenSessionListing,
  env: Env = process.env,
  host?: PlacementHost,
): Promise<ResumeGate> {
  const nothing: ResumeGate = { clearDead: () => {} };
  const kind = hostedBy(open.record);
  if (kind === undefined) return nothing;
  const using = hostForKind(kind, host, env);
  // No usable host here means no server Ward could have placed into is
  // reachable from this machine: there is nothing live to collide with.
  if (!using.check().usable) return nothing;
  const floor = placementFloor(open, await readAllSessions(root));
  const workspace = await workspaceId(root);
  const runs = recordedRuns(open.record, workspace, floor);
  const { live, own } = classify(
    open.record,
    using.find(open.record.id, runs),
    workspace,
    floor,
    kind,
  );
  const id = open.record.id;
  switch (live.state) {
    case 'unknown':
      throw new WardError(
        `cannot tell whether session ${id} is still running in ${kind} (${live.reason}) — ` +
          'refusing to start a second run over it; check the host, then resume again',
      );
    case 'live':
      throw new WardError(
        `session ${id} is still running in ${kind} host ${live.group ?? '?'} ` +
          `(window ${live.window ?? '?'}) — ${joinClause(using, live.group ?? '')}`,
      );
    case 'exited':
      return {
        cause: `previous run ${describeExit(live)}`,
        clearDead: () => {
          if (own !== undefined) using.close(own.window, id, runs);
        },
      };
    case 'gone':
      // A shell the host left idle where the run was is its placeholder in
      // Ward's own window: cleared once the new run stands, as a dead window
      // is (design/0131-rex-host-restore-and-reboot/). Anything else in the
      // window is left standing, and doctor names it.
      if (own !== undefined && own.restored === 'shell' && using.clearRestored !== undefined) {
        const clear = using.clearRestored.bind(using);
        return { clearDead: () => void clear(own.window, id, runs) };
      }
      return nothing;
  }
}

// -- adoption ------------------------------------------------------------------

/** A run the host brought back after its own restart, now the record's. */
export interface Adopted {
  readonly record: SessionRecord;
  readonly kind: HostKind;
  readonly floor: number;
  readonly group?: string;
  /** The run's id in the host — its block, on Rex. */
  readonly window: string;
}

/**
 * Adopt the run a host brought back by itself after its own restart
 * (design/0131-rex-host-restore-and-reboot/): when the session's window holds
 * its conversation, confirmed by the block the record binds and the
 * conversation id on the run's own command line, record it as the session's
 * run (a `resumed` event `by: host`) and start nothing. Undefined when there
 * is nothing to adopt — a host that never brings runs back, a run Ward placed
 * in this life of the host, a shell, another program, or no window. The host
 * is read once to decide and again under the store lock before anything is
 * written; a host that cannot answer under the lock refuses.
 */
export async function adoptRestored(
  root: string,
  id: string,
  env: Env = process.env,
  host?: PlacementHost,
): Promise<Adopted | undefined> {
  const open = await requireOpenSession(root, id);
  const kind = hostedBy(open.record);
  if (kind === undefined || open.record.state !== 'open') return undefined;
  const using = hostForKind(kind, host, env);
  if (using.adopt === undefined || !using.check().usable) return undefined;
  const adopt = using.adopt.bind(using);
  const look = async (listing: OpenSessionListing) => {
    const floor = placementFloor(listing, await readAllSessions(root));
    const workspace = await workspaceId(root);
    const runs = recordedRuns(listing.record, workspace, floor);
    const { live, own } = classify(listing.record, using.find(id, runs), workspace, floor, kind);
    return { floor, runs, live, own };
  };
  const first = await look(open);
  if (first.own === undefined || first.live.state !== 'live' || first.own.restored !== 'run') {
    return undefined;
  }
  let adopted: Omit<Adopted, 'record'> | undefined;
  const record = await recordAdoption(root, id, kind, async (listing) => {
    const now = await look(listing);
    if (now.own === undefined || now.live.state !== 'live' || now.own.restored !== 'run') {
      return undefined;
    }
    const answer = adopt(now.own.window, id, now.runs);
    if (answer.outcome === 'unknown') {
      throw new WardError(
        `cannot tell whether session ${id}'s window still holds the run ${kind} brought back ` +
          `(${answer.reason}) — nothing was recorded; check the host, then try again`,
      );
    }
    if (answer.outcome === 'refused') return undefined;
    adopted = {
      kind,
      floor: now.floor,
      ...(now.live.group === undefined ? {} : { group: now.live.group }),
      window: now.own.window,
    };
    return answer.binding;
  });
  return record === undefined || adopted === undefined ? undefined : { record, ...adopted };
}

/** "join it instead of resuming: CMD", or where to watch it where no command joins. */
function joinClause(host: PlacementHost, group: string): string {
  const { join, watch } = joinOf(host, group);
  if (join !== undefined) return `join it instead of resuming: ${join}`;
  return `it is not resumed over a live run${watch === undefined ? '' : `; watch it ${watch}`}`;
}

// -- close's teardown ----------------------------------------------------------

export interface Teardown {
  readonly kind: HostKind;
  readonly outcome: 'closed' | 'absent' | 'refused' | 'unknown';
  readonly window?: string;
  readonly detail: string;
}

/**
 * Tear down a just-closed session's live half: its own verified window, live
 * or dead alike, and nothing else — never a host, and never a stranger
 * (intent/02-subsystems/01-session-multiplexer.md: teardown only by the
 * deliberate close). Undefined when the latest launch ran in the foreground.
 */
export async function teardownSession(
  root: string,
  closed: OpenSessionListing,
  env: Env = process.env,
  host?: PlacementHost,
): Promise<Teardown | undefined> {
  const kind = hostedBy(closed.record);
  if (kind === undefined) return undefined;
  const using = hostForKind(kind, host, env);
  const check = using.check();
  if (!check.usable) {
    // A host that could not be asked may still hold the run: never "nothing to end".
    return check.runsUnknown === true
      ? {
          kind,
          outcome: 'unknown',
          detail:
            `could not determine whether its window still runs (${check.reason}) — if it does, ` +
            'it is left standing; ward doctor names it once it can ask',
        }
      : { kind, outcome: 'absent', detail: `no ${kind} here (${check.reason}) — nothing to end` };
  }
  let workspace: string;
  try {
    workspace = await workspaceId(root);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { kind, outcome: 'unknown', detail: reason };
  }
  const floor = placementFloor(closed, await readAllSessions(root));
  const runs = recordedRuns(closed.record, workspace, floor);
  const { live, own } = classify(
    closed.record,
    using.find(closed.record.id, runs),
    workspace,
    floor,
    kind,
  );
  const strangers =
    live.strangers.length === 0
      ? ''
      : `; left standing, not this run's: ${live.strangers.join(', ')}`;
  if (live.state === 'unknown') {
    return { kind, outcome: 'unknown', detail: `could not determine (${live.reason})` };
  }
  if (own === undefined) {
    return { kind, outcome: 'absent', detail: `no window was running${strangers}` };
  }
  const result: CloseResult = using.close(own.window, closed.record.id, runs);
  const detail =
    result.outcome === 'closed'
      ? `ended window ${own.window}${strangers}`
      : result.outcome === 'absent'
        ? `window ${own.window} was already gone${strangers}`
        : `left window ${own.window} standing: ${result.reason}`;
  return { kind, outcome: result.outcome, window: own.window, detail };
}

/**
 * `ward session close`, hosted-aware: the record mutation, then — inside the
 * same store write — the teardown of the session's own window.
 */
export async function closeHostedSession(
  root: string,
  id: string,
  env: Env = process.env,
): Promise<{ record: SessionRecord; teardown?: Teardown }> {
  let teardown: Teardown | undefined;
  const record = await closeSession(root, id, async (closed) => {
    teardown = await teardownSession(root, closed, env);
  });
  // A closed session has no run left to restart (design/0091-session-restart/).
  clearRestartNotice(await workspaceId(root), id);
  return { record, ...(teardown === undefined ? {} : { teardown }) };
}
