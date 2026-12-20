// Joining a hosted run (design/0031-detached-session-hosting/): `ward session
// attach` takes part in it, `ward session observe` watches it. Both go through
// a VIEW the host makes for the one client — so one human's attach never
// moves the window another human is looking at, and an observer sees the one
// window it asked for and nothing beside it.
//
// The asymmetry is the seam's (intent/02-subsystems/01-session-multiplexer.md):
// attach is interactive by default and re-creates a run that has gone, because
// attaching is most often done to take part; observe is the deliberate extra
// act, and it never starts or re-creates anything — watching must
// not disturb. Both verify the window is the record's own before showing it.
//
// A host no terminal can join — Rex, whose only clients are its apps
// (design/0132-rex-host-attach-and-observe/) — is joined from the app instead:
// attach re-creates or adopts the run as on tmux, then asks the Rex app to
// bring its tab to the front, and says where it is whether or not an app did;
// observe prints the run's screen once. Neither pretends to have joined.
import { WardError } from '../errors.ts';
import {
  type FoundWindow,
  type FullHostKind,
  type Joining,
  joining,
  type PlacementHost,
  type SessionHost,
  type ShowResult,
  type View,
  type ViewRequest,
  type Whereabouts,
} from '../host/host.ts';
import type { SessionRecord } from '../store/types.ts';
import { workspaceId } from '../workspace/identity.ts';
import {
  appendSessionEvent,
  type OpenSessionListing,
  readAllSessions,
  requireOpenSession,
} from '../workspace/sessions.ts';
import {
  classify,
  describeExit,
  hostedBy,
  hostForKind,
  type LiveState,
  liveStateOf,
  recordedRuns,
} from './host.ts';
import { readNaming, refreshNames, relabelHosted } from './naming.ts';
import { placementFloor } from './placement.ts';
import { resumeSession } from './run.ts';

type Env = Record<string, string | undefined>;

export interface JoinOptions {
  /** Whether the caller has a terminal to hand over (stdin and stdout both TTYs). */
  readonly terminal: boolean;
  readonly env?: Env;
  /** A host to use instead of the one the record names (the tests' fake). */
  readonly host?: PlacementHost;
  /** Told what is about to happen, the instant before the terminal is handed over. */
  readonly onReady?: (prepared: Prepared) => void;
}

/** What a join prepared, reported before the terminal changes hands. */
export interface Prepared {
  readonly record: SessionRecord;
  readonly live: LiveState;
  readonly view: View;
  /** True when attach found the run gone (or ended) and re-created it first. */
  readonly recreated: boolean;
  /** Hosts, and views of them, attach renamed in place ("ward-main-f3 is now main-f3-alpha"). */
  readonly renamed: readonly string[];
}

export interface Joined extends Prepared {
  /** The host client's exit code, once it has left the view. */
  readonly exitCode: number;
  /**
   * Set when an observer's terminal came back because the window it was
   * watching went — not because the human left: what became of the session.
   */
  readonly ended?: Ended;
}

/**
 * Why a watched window is no longer there: its session was `closed`; the
 * window is `gone` with the session still open — the run exited cleanly,
 * which closes its window (design/0070-clean-exit-closes-window/), or the
 * window was ended under it; or the run was `restarted` in another window (a
 * resume cleared the one being watched).
 */
export type Ended = 'closed' | 'gone' | 'restarted';

/**
 * An attach on a host joined only from an app
 * (design/0132-rex-host-attach-and-observe/): the run as it stands once
 * re-created or adopted when it had to be, and whether an app was asked to
 * bring its tab to the front and did — with where the run is either way.
 */
export interface Located {
  readonly record: SessionRecord;
  readonly live: LiveState;
  /** True when attach found the run gone (or ended) and started it again first. */
  readonly recreated: boolean;
  /** True when the host had brought the run back by itself and attach adopted it, starting nothing. */
  readonly adopted: boolean;
  readonly shown: Extract<ShowResult, { outcome: 'shown' | 'not-shown' }>;
  /**
   * Groups attach renamed in place before it looked the run up
   * (design/0137-rex-floor-identity/): "ws-f0-workspace is now 🔧 ws-f0-workspace".
   */
  readonly renamed: readonly string[];
}

/** An observe on a host with no read-only view: the run's screen, read once. */
export interface Printed {
  readonly record: SessionRecord;
  readonly live: LiveState;
  readonly where: Whereabouts;
  readonly screen: string;
}

/** A host joined from an app elsewhere: no view, but where a run is and a way to show it. */
type AppJoined = PlacementHost & Required<Pick<PlacementHost, 'show' | 'whereIs' | 'screen'>>;

/**
 * `ward session attach ID`: join the session's live window through a view of
 * its floor host, re-creating the run from the record first when the host no
 * longer holds it live. Refuses — naming the way forward — a session last run
 * in the foreground (Ward cannot see that run, so it will not start a second
 * one over it), a caller with no terminal, an unusable host, a host that
 * cannot answer, and a window wearing the session's tag that is not its own.
 */
export async function attachSession(
  root: string,
  id: string,
  options: JoinOptions,
): Promise<Joined | Located> {
  const env = options.env ?? process.env;
  let open = await requireOpenSession(root, id);
  const fromApp = appJoined(open.record, env, options.host);
  if (fromApp !== undefined) return attachFromApp(root, id, fromApp, options);
  const host = joinableHost(open.record, 'attach', env, options.host);
  const kind = host.kind;
  requireTerminal(id, options.terminal, 'attach');
  usable(host, 'attach');
  const workspace = await workspaceId(root);
  // Names are brought up to date before anything is read by name: a host
  // from an older naming is renamed here, in place, and found again below.
  const { renamed } = await refreshNames(root, host, workspace, kind);
  let { live, own } = await readLive(root, open, host, workspace, kind);
  refuseUnknownOrStranger(id, live, own, host);
  let recreated = false;
  if (live.state !== 'live') {
    // Gone (a clean exit closes its own window), or failed with its window
    // kept: the record says what to rebuild,
    // so attach rebuilds it — a hosted resume, the same path that opened it,
    // which also refuses (with locate's answer) when the history is gone.
    const resumed = await resumeSession(root, id, () => {}, { hostFlag: 'detach' });
    recreated = true;
    open = await requireOpenSession(root, id);
    // Re-created where this machine places runs now, which may be another
    // host than the one it went from: joined there, as a fresh attach.
    const now = hostedBy(open.record);
    if (now !== undefined && now !== kind) return attachSession(root, id, options);
    ({ live, own } = await readLive(root, open, host, workspace, kind));
    if (live.state !== 'live' || own === undefined) {
      // A re-created run that fails at once is kept to say how; one that
      // exits cleanly at once leaves no window, which is all that is known.
      const ended =
        live.state === 'exited' ? `, then ${describeExit(live)}` : ', then left no window';
      throw new WardError(
        `session ${id} was re-created${ended}, and is not running now — ` +
          `see: ward session show ${id}` +
          ('hosted' in resumed ? '' : ' (it was resumed in the foreground)'),
      );
    }
  }
  if (own === undefined || live.group === undefined || live.window === undefined) {
    throw new WardError(`session ${id}: the host answered without a window to show`);
  }
  const view = host.view({
    group: live.group,
    window: live.window,
    mode: 'attach',
    workspace,
    ...(await viewNaming(root, own, live.group, live.floor)),
  });
  return join(root, id, 'attached', view, host, options, {
    live,
    recreated,
    renamed,
  });
}

/**
 * `ward session observe ID`: watch the session's live window, read-only,
 * through a view holding that one window alone. Refuses anything not live —
 * observe watches a running agent; `attach` would re-create it and `locate`
 * reads its history.
 */
export async function observeSession(
  root: string,
  id: string,
  options: JoinOptions,
): Promise<Joined | Printed> {
  const env = options.env ?? process.env;
  const open = await requireOpenSession(root, id);
  const fromApp = appJoined(open.record, env, options.host);
  if (fromApp !== undefined) return printScreen(root, id, fromApp, env);
  const host = joinableHost(open.record, 'observe', env, options.host);
  const kind = host.kind;
  requireTerminal(id, options.terminal, 'observe');
  usable(host, 'observe');
  const workspace = await workspaceId(root);
  const { live, own } = await readLive(root, open, host, workspace, kind);
  refuseUnknownOrStranger(id, live, own, host);
  if (live.state !== 'live' || own === undefined || live.window === undefined) {
    const why = live.state === 'exited' ? describeExit(live) : 'it has no window';
    throw new WardError(
      `session ${id} is not running (${why}) — observe watches a live run. ` +
        `Re-create it with ward session attach ${id}, or read its history with ` +
        `ward session locate ${id}`,
    );
  }
  const view = host.view({
    group: live.group ?? '',
    window: live.window,
    mode: 'observe',
    workspace,
    // The view observe makes wears the floor it watches; the host itself is
    // left exactly as it is — watching changes nothing.
    ...(await viewNaming(root, own, live.group, live.floor)),
  });
  const joined = await join(root, id, 'observed', view, host, options, {
    live,
    recreated: false,
    renamed: [],
  });
  // The host returns an observer's terminal when the watched window goes
  // (the host's own rule for an observe view), and tmux says only that the
  // client detached — so the reason is read here, once, and never guessed:
  // a host that cannot answer, or a window still standing, says nothing.
  const ended = await endedUnder(root, id, live.window, host, workspace, kind);
  return ended === undefined ? joined : { ...joined, ended };
}

/**
 * Attach on a host joined from an app (design/0132-rex-host-attach-and-observe/):
 * the run is brought back as on tmux — adopted when the host brought it back
 * itself, re-created from the record when it has gone or ended — then its tab
 * is made current and the app asked to show it. No terminal is handed over,
 * so none is needed, and the run is never written to. `attached` is recorded
 * only when an app showed it: the trail says a human joined only when one could.
 */
async function attachFromApp(
  root: string,
  id: string,
  host: AppJoined,
  options: JoinOptions,
): Promise<Joined | Located> {
  const env = options.env ?? process.env;
  usable(host, 'attach');
  let open = await requireOpenSession(root, id);
  let live = await appLive(root, open, host, env);
  let recreated = false;
  let adopted = false;
  if (live.state !== 'live' || live.restored === 'run') {
    // Gone, ended, Rex's idle shell where the run was, or the run Rex brought
    // back and nobody has adopted yet: resume is the one path that does each
    // (design/0131-rex-host-restore-and-reboot/), and starts nothing over a
    // run it adopts.
    const resumed = await resumeSession(root, id, () => {}, { hostFlag: 'detach' });
    adopted = 'hosted' in resumed && resumed.hosted.adopted === true;
    recreated = !adopted;
    open = await requireOpenSession(root, id);
    const now = hostedBy(open.record);
    if (now === undefined) {
      throw new WardError(
        `session ${id} was re-created in the foreground (no host was usable), and has ended — ` +
          `see: ward session show ${id}`,
      );
    }
    if (now !== host.kind) return attachSession(root, id, options);
    live = await appLive(root, open, host, env);
    if (live.state !== 'live' || live.window === undefined) {
      const ended =
        live.state === 'exited' ? `, then ${describeExit(live)}` : ', then left no window';
      throw new WardError(
        `session ${id} was ${adopted ? 'adopted' : 're-created'}${ended}, and is not running ` +
          `now — see: ward session show ${id}` +
          ('hosted' in resumed ? '' : ' (it was resumed in the foreground)'),
      );
    }
  }
  if (live.window === undefined) {
    throw new WardError(`session ${id}: the host answered without a window to show`);
  }
  // Names are brought up to date before the run's whereabouts are read, as a
  // tmux attach renames its host first (design/0137-rex-floor-identity/).
  const renamed = (await relabelHosted(root, host))?.renamed ?? [];
  const recorded = recordedRuns(open.record, await workspaceId(root), live.floor);
  const shown = host.show({
    window: live.window,
    session: id,
    recorded,
    ...(env.REX_BLOCK === undefined || env.REX_BLOCK === '' ? {} : { from: env.REX_BLOCK }),
  });
  if (shown.outcome === 'absent' || shown.outcome === 'unknown') {
    throw new WardError(
      `cannot bring session ${id} to the front in ${host.kind}: ${shown.reason} — ` +
        `see: ward session show ${id}`,
    );
  }
  const record =
    shown.outcome === 'shown' ? await appendSessionEvent(root, id, 'attached') : open.record;
  return { record, live, recreated, adopted, shown, renamed };
}

/**
 * Observe on a host with no read-only view (design/0132-rex-host-attach-and-observe/):
 * the run's screen, read once and printed — a view that never writes,
 * however coarse. Refuses what is not live, as tmux's observe does; a run the
 * host brought back and nobody adopted is the conversation, and is read.
 * Nothing is recorded: a read never writes.
 */
async function printScreen(root: string, id: string, host: AppJoined, env: Env): Promise<Printed> {
  usable(host, 'observe');
  const open = await requireOpenSession(root, id);
  const live = await appLive(root, open, host, env);
  if (live.state !== 'live' || live.window === undefined) {
    const why = live.state === 'exited' ? describeExit(live) : 'it has no window';
    throw new WardError(
      `session ${id} is not running (${why}) — observe reads a live run. ` +
        `Re-create it with ward session attach ${id}, or read its history with ` +
        `ward session locate ${id}`,
    );
  }
  const recorded = recordedRuns(open.record, await workspaceId(root), live.floor);
  const found = host.whereIs(live.window, id, recorded);
  const read = found.outcome === 'read' ? host.screen(live.window, id, recorded) : found;
  if (found.outcome !== 'read' || read.outcome !== 'read') {
    throw new WardError(
      `cannot read session ${id}'s screen in ${host.kind}: ` +
        `${'reason' in read ? read.reason : 'no answer'} — see: ward session show ${id}`,
    );
  }
  return { record: open.record, live, where: found.where, screen: read.screen };
}

/** Where a run on an app-joined host stands; could-not-determine refuses, never re-creates. */
async function appLive(
  root: string,
  open: OpenSessionListing,
  host: PlacementHost,
  env: Env,
): Promise<LiveState> {
  const live = await liveStateOf(root, open, env, host);
  if (live === undefined) {
    throw new WardError(
      `session ${open.record.id} is not hosted — see: ward session show ${open.record.id}`,
    );
  }
  if (live.state === 'unknown') {
    throw new WardError(
      `cannot tell whether session ${open.record.id} is running (${live.reason ?? 'no reason'}) — ` +
        'refusing to join or re-create it; check the host, then try again',
    );
  }
  return live;
}

/**
 * The host a session's record names, when no terminal can join it and it
 * says where a run is and shows it from an app instead — undefined for a
 * run in the foreground, and for a host a terminal joins.
 */
function appJoined(
  record: SessionRecord,
  env: Env,
  given: PlacementHost | undefined,
): AppJoined | undefined {
  const kind = hostedBy(record);
  if (kind === undefined) return undefined;
  const host = hostForKind(kind, given, env);
  if (joining(host) !== undefined) return undefined;
  return host.show !== undefined && host.whereIs !== undefined && host.screen !== undefined
    ? (host as AppJoined)
    : undefined;
}

/**
 * Whether a session's attach brings its run forward in an app rather than
 * joining this terminal to it (design/0132-rex-host-attach-and-observe/) —
 * what `--json` can report on.
 */
export async function joinsFromApp(
  root: string,
  id: string,
  env: Env = process.env,
): Promise<boolean> {
  const open = await requireOpenSession(root, id);
  return appJoined(open.record, env, undefined) !== undefined;
}

/** What became of the window an observer was watching — undefined while it still stands. */
async function endedUnder(
  root: string,
  id: string,
  watched: string,
  host: SessionHost,
  workspace: string,
  kind: FullHostKind,
): Promise<Ended | undefined> {
  try {
    const listing = (await readAllSessions(root)).find(({ record }) => record.id === id);
    if (listing === undefined || listing.record.state !== 'open') return 'closed';
    const { live } = await readLive(root, listing, host, workspace, kind);
    if (live.state === 'unknown' || live.window === watched) return undefined;
    return live.window === undefined ? 'gone' : 'restarted';
  } catch {
    return undefined;
  }
}

/**
 * Where a view of `group` says its terminal stands, and what it wears
 * (design/0060-floor-identity/): those of the floor the group is stamped for —
 * which is not the session's own when its window was moved, or was linked
 * into other hosts by an older Ward.
 */
async function viewNaming(
  root: string,
  own: FoundWindow,
  group: string | undefined,
  placed: number,
): Promise<Pick<ViewRequest, 'title' | 'identity'>> {
  const floor = own.groups.find((g) => g.name === group)?.stamp?.floor ?? placed;
  const { title, identity } = (await readNaming(root)).group(floor);
  return { title, ...(identity === undefined ? {} : { identity }) };
}

async function join(
  root: string,
  id: string,
  event: 'attached' | 'observed',
  view: View,
  host: SessionHost & Joining,
  options: JoinOptions,
  prepared: Omit<Prepared, 'record' | 'view'>,
): Promise<Joined> {
  // Recorded before the terminal is handed over: the trail says a human
  // joined even if the client is then killed rather than detached.
  const record = await appendSessionEvent(root, id, event);
  const ready: Prepared = { ...prepared, record, view };
  options.onReady?.(ready);
  const exitCode = await host.enter(view);
  return { ...ready, exitCode };
}

/**
 * The host a session's record names, when it can join a terminal to a window.
 * Refuses a run in the foreground, and a run whose host cannot join one —
 * said by what that host cannot do, never attempted
 * (design/0118-rex-host-first-slice/, design/0122-rex-host-seam-narrowed/).
 */
function joinableHost(
  record: SessionRecord,
  verb: 'attach' | 'observe',
  env: Env,
  given: PlacementHost | undefined,
): SessionHost & Joining {
  const kind = hostedBy(record);
  const id = record.id;
  if (kind === undefined) {
    throw new WardError(
      `session ${id} last ran in the foreground — in a terminal Ward cannot see into, so it ` +
        `will not ${verb} or start a second run over it. If that run has ended, host it ` +
        `detached with: ward session resume ${id} --detach`,
    );
  }
  const host = joining(hostForKind(kind, given, env));
  if (host === undefined) {
    throw new WardError(
      `session ${id} runs in ${kind}, which Ward cannot ${verb} from a terminal in this build — ` +
        `watch it in the ${kind} app, where its window carries the session's name`,
    );
  }
  return host;
}

function requireTerminal(id: string, terminal: boolean, verb: 'attach' | 'observe'): void {
  if (terminal) return;
  throw new WardError(
    `${verb} joins this terminal to session ${id}, and there is no terminal here ` +
      `(stdin or stdout is not a TTY). Where it stands: ward session show ${id}; ` +
      `to start it detached without joining it: ward session resume ${id} --detach`,
  );
}

function usable(host: PlacementHost, verb: 'attach' | 'observe'): void {
  const check = host.check();
  if (!check.usable) {
    throw new WardError(
      `cannot ${verb}: ${host.kind} is not usable here (${check.reason}) — see: ward doctor`,
    );
  }
}

async function readLive(
  root: string,
  open: OpenSessionListing,
  host: SessionHost,
  workspace: string,
  kind: FullHostKind,
): Promise<{ live: LiveState; own?: FoundWindow }> {
  const floor = placementFloor(open, await readAllSessions(root));
  return classify(open.record, host.find(open.record.id), workspace, floor, kind);
}

/**
 * Could-not-determine refuses, never re-creates: a host that cannot answer
 * may be holding the run live. And a window that wears the session's tag but
 * is not its own (another life's epoch, an unstamped holder) is never joined,
 * and never replaced by a second run beside it — the human decides.
 */
function refuseUnknownOrStranger(
  id: string,
  live: LiveState,
  own: FoundWindow | undefined,
  host: SessionHost,
): void {
  if (live.state === 'unknown') {
    throw new WardError(
      `cannot tell whether session ${id} is running (${live.reason ?? 'no reason'}) — ` +
        'refusing to join or re-create it; check the host, then try again',
    );
  }
  if (own === undefined && live.strangers.length > 0) {
    const remedies = live.strangers.map((window) => host.closeCommand(window)).join('; ');
    throw new WardError(
      `session ${id} has no window of its own, but ${live.strangers.join(', ')} wears its ` +
        'tag — from another run, or moved where Ward did not put it. Ward will not join it ' +
        `or start a second run beside it. Look at it; if nothing in it matters, end it: ${remedies}`,
    );
  }
}
