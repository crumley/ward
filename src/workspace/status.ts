// Derived status (design/0004-work-spine/): recorded at the leaves, derived
// above, progress-biased — any child that can still move forward makes the
// container active; an empty container is active; in-review is an overlay
// computed from the PR set, never stored
// (intent/01-concepts/00-domain-model.md, Status). Since
// design/0009-live-forge-state/ the overlay reads the forge live when it
// answers: in-review means ≥1 OPEN PR (intent's exact rule) rather than the
// has-linked-PRs approximation, and the report carries the derived `needs
// you` items — nothing stored either way.

import { resolve } from 'node:path';
import { hostedBy, hostOf, liveStateOf } from '../agent/host.ts';
import { isAttending } from '../agent/placement.ts';
import { WardError } from '../errors.ts';
import type { PrForgeState } from '../forge/gh.ts';
import { type ForgeProbe, prBelongsToRemote, probeForge } from '../forge/gh.ts';
import { readMachine } from '../global/machine.ts';
import { adapterForHandle } from '../harness/index.ts';
import type { HostKind, ProgramState, Restored } from '../host/host.ts';
import type {
  ProjectRecord,
  RepositoryRecord,
  SessionRecord,
  TaskRecord,
  WorkState,
} from '../store/types.ts';
import {
  addressMatches,
  distinctAddress,
  requireTaskAddress,
  spellAddress,
  taskFloor,
} from './address.ts';
import { type BriefStanding, briefPath, readBrief } from './briefs.ts';
import { readCadenceContext } from './cadence.ts';
import {
  type DispatchFilter,
  type DispatchStanding,
  dispatchOf,
  matchesDispatchFilter,
  readDispatches,
} from './dispatch.ts';
import { recordedWorkspaceId } from './identity.ts';
import { type NextStep, nextStep, prAttention } from './next.ts';
import { type FoundProject, readProjects } from './projects.ts';
import { type ReflectionDue, reflectionDue, unreflectedCount } from './reflection.ts';
import { listRepositories } from './repos.ts';
import { ambiguous, type FoundTask, readTasks } from './scan.ts';
import {
  type OpenSessionListing,
  readAllSessions,
  readSessions,
  workingTaskOf,
} from './sessions.ts';
import { type WorktreeStatus, worktreeStatuses } from './worktrees.ts';

/**
 * How long closed work stays on the glanceable surfaces
 * (design/0036-floor-addressed-tasks/). A week is the span over which "what
 * did I just finish?" is still a live question — a Monday still sees the
 * previous Monday's deliveries — and after which a closed task is history to
 * be queried, not attention to be spent. A named constant, not
 * configuration: the window is a property of the attention surface, and a
 * knob would only ask the human to decide something the surface can decide
 * for them (the prime directive). `--all` is the escape hatch, always.
 */
export const SETTLED_AFTER_DAYS = 7;

const SETTLED_AFTER_MS = SETTLED_AFTER_DAYS * 24 * 60 * 60 * 1000;

/**
 * Whether an instant is older than the window. An absent or unparseable
 * timestamp is NOT settled: hiding a record because its date could not be
 * read would drop work from the surface on the strength of a parse failure.
 */
export function settled(at: string | undefined, now: number = Date.now()): boolean {
  if (at === undefined) return false;
  const instant = Date.parse(at);
  return !Number.isNaN(instant) && now - instant > SETTLED_AFTER_MS;
}

/** A closed task whose close is older than the window — off the glance, still on the record. */
export function settledTask(record: TaskRecord, now: number = Date.now()): boolean {
  return record.state === 'closed' && settled(record.closedAt, now);
}

/**
 * The narrowing `ward task list` takes (design/0049-task-list-filters/).
 * Every field present must hold — the filters combine with AND — and an
 * absent field narrows nothing.
 */
export interface TaskFilter {
  /** A case-insensitive substring of the slug: a slug family, not one slug. */
  readonly slug?: string;
  readonly state?: WorkState;
  readonly floor?: number;
  /** A repository the task records touching. */
  readonly repo?: string;
}

/** Whether a task record passes every filter given. */
export function matchesTaskFilter(record: TaskRecord, filter: TaskFilter): boolean {
  if (filter.slug !== undefined && !record.slug.toLowerCase().includes(filter.slug.toLowerCase())) {
    return false;
  }
  if (filter.state !== undefined && record.state !== filter.state) return false;
  if (filter.floor !== undefined && record.floor !== filter.floor) return false;
  if (filter.repo !== undefined && !(record.repositories ?? []).includes(filter.repo)) return false;
  return true;
}

/**
 * Whether a filter is itself the request for settled history. Asking for
 * closed tasks is asking for the record of finished work, which the window
 * would otherwise cut to its last week — so `--state closed` reaches the
 * whole history without `--all`. No other filter lifts the window.
 */
export function filterLiftsWindow(filter: TaskFilter): boolean {
  return filter.state === 'closed';
}

/**
 * A floor that has settled: it was closed (design/0138-floor-close/), and the
 * newest of its own close and its tasks' closes is older than the window. A
 * floor whose tasks have all closed is not settled — it is vacant
 * (`vacantProject`), still open and still where its next task lands
 * (intent/02-subsystems/07-human-shell.md, settled work), and neither is a
 * floor with no tasks at all: an empty container is `active`.
 */
export function settledProject(
  record: ProjectRecord,
  tasks: readonly TaskRecord[],
  now: number = Date.now(),
): boolean {
  if (record.standing === true) return false; // the workspace's own floor never leaves the glance
  if (record.state !== 'closed') return false;
  const closes = [record.closedAt, ...tasks.map((task) => task.closedAt)].filter(
    (at): at is string => at !== undefined,
  );
  if (closes.length === 0) return false;
  return settled(
    // biome-ignore lint/complexity/useMathMinMax: ISO timestamps are strings, which Math.max cannot compare
    closes.reduce((newest, at) => (at > newest ? at : newest)),
    now,
  );
}

/**
 * Open work first, closed after, stable within each group: the glance reads
 * top-down from what can still move to what is finished.
 */
export function glanceOrder<T>(items: readonly T[], state: (item: T) => WorkState): T[] {
  return [
    ...items.filter((item) => state(item) !== 'closed'),
    ...items.filter((item) => state(item) === 'closed'),
  ];
}

/**
 * The derivation rule: precedence `active ▸ paused`; a closed child is
 * history, not input, so a container whose children have all closed rolls up
 * as an empty one does — `active` (design/0138-floor-close/). A container is
 * closed only by its own recorded close, never by its children's.
 */
export function deriveStatus(children: readonly WorkState[]): WorkState {
  if (children.includes('active')) return 'active';
  if (children.includes('paused')) return 'paused';
  return 'active';
}

/**
 * A floor's shown state: a non-active record speaks for itself — `closed`
 * only once someone closed it (`ward project close`, design/0138-floor-close/)
 * — and an active one derives from its tasks that are not closed.
 */
export function projectState(record: ProjectRecord, taskStates: readonly WorkState[]): WorkState {
  if (record.state !== 'active') return record.state;
  return deriveStatus(taskStates);
}

/**
 * Whether a floor is vacant (design/0138-floor-close/): open, and holding no
 * task that is not closed — between tasks, or waiting for its first. An
 * overlay on `active`, like in-review on a task: derived, never stored, never
 * a rollup input, and never a reason to leave the glance.
 */
export function vacantProject(record: ProjectRecord, taskStates: readonly WorkState[]): boolean {
  return record.state === 'active' && taskStates.every((state) => state === 'closed');
}

/**
 * In-review is derived, never stored: ≥1 open PR on a non-closed task. With
 * live forge state the rule is applied exactly — cleared only when every
 * linked PR is known resolved, so an unreadable PR degrades toward the
 * approximation, never toward false certainty. Without forge state (`forge`
 * undefined) the recorded approximation stands — linked PRs on a non-closed
 * task (design/0004-work-spine/).
 */
export function inReview(task: TaskRecord, forge?: readonly PrForgeState[]): boolean {
  if (task.state === 'closed') return false;
  if (forge !== undefined) {
    return forge.some((pr) => pr.state === 'open' || pr.state === 'unknown');
  }
  return task.prs.length > 0;
}

/** Every PR URL whose live state matters: the non-closed tasks' linked sets. */
export function openPrUrls(records: readonly TaskRecord[]): string[] {
  return records.filter((record) => record.state !== 'closed').flatMap((record) => record.prs);
}

/**
 * One task's live forge states, in PR-set order — or undefined when the
 * forge did not answer, the task is closed (its set was resolved at close;
 * probing settled work spends latency for nothing), or there is nothing
 * linked.
 */
export function forgeStates(
  record: TaskRecord,
  probe: ForgeProbe,
): readonly PrForgeState[] | undefined {
  if (!probe.live || record.state === 'closed' || record.prs.length === 0) return undefined;
  return record.prs.map((url) => probe.states.get(url) ?? { url, state: 'unknown' });
}

export interface NeedsYouEntry {
  readonly task: string;
  /** The task's full address — what every human-facing line says (0036). */
  readonly address: string;
  readonly reason: 'awaiting-close' | 'changes-requested' | 'stale-base';
  /** The PR awaiting action, when the reason names one. */
  readonly pr?: string;
  /** The PR's current base branch, when the reason is stale-base. */
  readonly base?: string;
  /** The main line the base should be — the repository record's, when the reason is stale-base. */
  readonly mainLine?: string;
}

/**
 * The "what needs me?" surface (intent/02-subsystems/07-human-shell.md): the
 * unambiguous, purely derivable conditions — a fully merged PR set awaiting
 * the human's gated close (§18), an open PR with changes requested, and an
 * open PR whose base is not the repository's main line
 * (design/0014-stale-base-warning/: merged as-is it delivers into a branch
 * that may never land — the incident 0012's close gate now refuses, caught
 * here while it is still cheap to retarget). Derived from records plus live
 * forge state, nothing stored; a task with an unreadable PR never claims
 * awaiting-close (all-merged must be known, not assumed); a PR no repository
 * record can answer for, or whose base the forge did not report, warns
 * nothing — honest silence, and the close gate still backstops.
 */
export function deriveNeedsYou(
  tasks: readonly TaskStatus[],
  repositories: readonly RepositoryRecord[],
): NeedsYouEntry[] {
  const entries: NeedsYouEntry[] = [];
  for (const status of tasks) {
    const forge = status.forge;
    if (forge === undefined || forge.length === 0) continue;
    if (forge.every((pr) => pr.state === 'merged')) {
      entries.push({ task: status.task.code, address: status.address, reason: 'awaiting-close' });
      continue;
    }
    for (const pr of forge) {
      if (pr.state !== 'open') continue;
      // The same per-PR classification the next-step ladder derives from
      // (design/0043-task-next-surface/): one home for "what is this PR
      // waiting on", so the two surfaces cannot disagree about one PR.
      if (prAttention(pr) === 'changes-requested') {
        entries.push({
          task: status.task.code,
          address: status.address,
          reason: 'changes-requested',
          pr: pr.url,
        });
      }
      const stale = staleBase(pr, repositories);
      if (stale !== undefined) {
        entries.push({
          task: status.task.code,
          address: status.address,
          reason: 'stale-base',
          pr: pr.url,
          ...stale,
        });
      }
    }
  }
  return entries;
}

/**
 * An open PR's base and the main line it should be — when it verifiably is
 * not: the PR maps to a repository record (0012's URL→remote identity) and
 * its reported base differs from that repository's recorded main line. Only
 * OPEN PRs qualify (a merged PR's base is history; the close gate owns that
 * end). Undefined everywhere the question cannot be answered honestly.
 */
function staleBase(
  pr: PrForgeState,
  repositories: readonly RepositoryRecord[],
): { base: string; mainLine: string } | undefined {
  if (pr.state !== 'open' || pr.baseRefName === undefined) return undefined;
  const repo = repositories.find((record) => prBelongsToRemote(pr.url, record.remote));
  if (repo === undefined || pr.baseRefName === repo.mainLine) return undefined;
  return { base: pr.baseRefName, mainLine: repo.mainLine };
}

export interface TaskStatus {
  readonly task: TaskRecord;
  /** The derived address — `f3t22` on a floor, `legacy-t18` in the legacy bare pool (0036, 0053). */
  readonly address: string;
  readonly inReview: boolean;
  /** Live forge state per linked PR; absent when the forge did not answer. */
  readonly forge?: readonly PrForgeState[];
  readonly openSessions: readonly string[];
  /**
   * Per-worktree freshness against the main line, derived from local git at
   * read time (design/0016-worktree-freshness/). Absent on closed tasks —
   * their worktrees were settled at the gated close, and asking again spends
   * reads on settled work (the 0009 posture, applied to git).
   */
  readonly worktrees?: readonly WorktreeStatus[];
}

export interface ProjectStatus {
  readonly project: FoundProject['record'];
  /** Derived from the project's tasks — the stored state only pauses/closes it explicitly. */
  readonly derived: WorkState;
  /** Open with no task that is not closed (design/0138-floor-close/): shown, never settled. */
  readonly vacant: boolean;
  /**
   * The floor's OWN open sessions (design/0051-floor-scope-sessions/) —
   * project scope, responsible for the floor rather than a task on it. They
   * ride the floor's row the way a task's sessions ride the task's.
   */
  readonly sessions: readonly SessionStatus[];
  readonly tasks: readonly TaskStatus[];
  /**
   * Closed tasks on the floor no landed reflection has covered
   * (design/0069-floor-reflection/) — counted over the floor's whole record,
   * not the window: settled work drops off the glance and is still unread.
   */
  readonly unreflected: number;
  /**
   * Present when the floor is due a reflection (design/0113-reflection-due/):
   * the same answer doctor and the task-close line give.
   */
  readonly reflectionDue?: ReflectionDue;
}

function dueField(due: ReflectionDue | undefined): { reflectionDue?: ReflectionDue } {
  return due === undefined ? {} : { reflectionDue: due };
}

/**
 * What the window took off the glance (design/0036-floor-addressed-tasks/):
 * always present, so a reader — human footer or agent — can never mistake a
 * filtered listing for the whole record. Under `--all` the counts are zero
 * and the field still stands: absent would read as "unknown", which is the
 * one thing it never is.
 */
export interface HiddenSummary {
  readonly tasks: number;
  readonly projects: number;
  readonly settledAfterDays: number;
}

/**
 * Whether a session's harness history is on THIS machine — read from the
 * local filesystem alone, never from a network or a harness process, so the
 * sessions block costs status one `existsSync` per open workspace session.
 * `unlocatable` is the honest third answer: a session with no handle, or one
 * another harness minted, has nothing this build knows how to look for.
 */
export type SessionHistory = 'found' | 'gone' | 'unlocatable';

/**
 * One open session, as `status` reports it
 * (design/0038-machine-bound-sessions/): a workspace-scope session in the
 * workspace's own block, a floor's on the floor's row
 * (design/0051-floor-scope-sessions/), a task's in `task show`. Task sessions
 * stay on their task lines in `status`, where their work is.
 */
export interface SessionStatus {
  readonly id: string;
  readonly purpose: string;
  /** The machine it ran on — absent on a record written before 0038. */
  readonly machine?: string;
  readonly openedAt: string;
  readonly history: SessionHistory;
  /** The task a floor's session is working now (design/0078-task-named-windows/). */
  readonly workingOn?: WorkingOn;
  /**
   * Whether it is its floor's attending (design/0089-floor-attending/): the
   * floor's general session, the first window of its host — the coordinator
   * on floor 0. Present only when true.
   */
  readonly attending?: true;
  /**
   * Where its run stands (design/0118-rex-host-first-slice/) — present only for
   * a run whose host keeps the run's own report, so the glance asks no host
   * that has nothing to add to what the record already says.
   */
  readonly run?: SessionRun;
}

/** A hosted run as a status row carries it: where it stands, and what it says of itself. */
export interface SessionRun {
  readonly kind: HostKind;
  readonly state: 'live' | 'exited' | 'gone' | 'unknown';
  readonly program?: ProgramState;
  readonly reason?: string;
  /** What the window holds after its host restarted (design/0125-rex-host-real-workspace/). */
  readonly restored?: Restored;
}

/**
 * The task a floor's session is working, as every surface reports it
 * (design/0078-task-named-windows/): the address that names it now, and its
 * slug. Derived from the session's trail and the task's state, never stored.
 */
export interface WorkingOn {
  readonly address: string;
  readonly slug: string;
}

/** The task a session's trail names while it stays open on its floor, as reported. */
export function workingOnOf(
  record: SessionRecord,
  tasks: readonly FoundTask[],
): WorkingOn | undefined {
  const task = workingTaskOf(record, tasks);
  return task === undefined
    ? undefined
    : { address: distinctAddress(task, tasks), slug: task.record.slug };
}

export interface StatusReport {
  readonly workspace: WorkState;
  /**
   * The workspace's immutable id (design/0054-workspace-id/), as the record
   * carries it — absent on a workspace made before the id, until its upgrade.
   */
  readonly workspaceId?: string;
  readonly projects: readonly ProjectStatus[];
  readonly bareTasks: readonly TaskStatus[];
  /**
   * This machine's name (design/0038-machine-bound-sessions/) — what makes
   * the sessions below readable: which of them can be resumed here, and which
   * belong to a computer that is not this one.
   */
  readonly machine: string;
  /** The OPEN workspace-scope sessions — the ones no task line can carry. */
  readonly sessions: readonly SessionStatus[];
  /** Present exactly when the forge answered — its absence marks forge state unavailable. */
  readonly needsYou?: readonly NeedsYouEntry[];
  /**
   * The hand-offs between floors (design/0067-floor-dispatch/) whose task is
   * on the glance: each with where it stands, derived from its task. One list
   * for the workspace, because a hand-off belongs to two floors at once — the
   * one it was sent to and the one it came from.
   */
  readonly dispatches: readonly DispatchStanding[];
  /** What the settled-work window omitted from the listing above (0036). */
  readonly hidden: HiddenSummary;
}

export interface StatusOptions {
  /** Lift the settled-work window: show every task and every floor (0036). */
  readonly all?: boolean;
  /**
   * The moment the report is taken at — whether a floor is due a reflection
   * depends on it (design/0113-reflection-due/). The clock when absent; a
   * test fixes it.
   */
  readonly now?: Date;
}

/**
 * The whole report. The derivation — status, in-review, needs-you, freshness
 * — runs over EVERY record, exactly as it always has; the window is applied
 * afterwards, to what is shown. A rollup that skipped settled children would
 * be a different answer to "where does everything stand", and the answer is
 * not what this entry changes.
 */
export async function statusReport(
  root: string,
  options: StatusOptions = {},
): Promise<StatusReport> {
  const tasks = await readTasks(root);
  const projects = await readProjects(root);
  const repositories = await listRepositories(root);
  const probe = await probeForge(openPrUrls(tasks.map((task) => task.record)));
  const at = options.now ?? new Date();
  const now = at.getTime();
  const cadence = await readCadenceContext(root);

  // Which open sessions are their floor's attendings (design/0089-floor-attending/):
  // derived over every scope at once, since the coordinator, floor 0's
  // attending, is recorded at workspace scope.
  const everySession = await readAllSessions(root);
  const attendings = new Set(
    everySession
      .filter(({ record }) => isAttending(record, everySession))
      .map(({ record }) => record.id),
  );
  const projectStatuses: ProjectStatus[] = [];
  let hiddenTasks = 0;
  let hiddenProjects = 0;
  for (const project of projects) {
    const own = tasks.filter((task) => task.dir.startsWith(`${project.dir}/`));
    const sessions = await openSessionStatuses(
      root,
      listed(await readSessions(root, project.dir), project.dir),
      tasks,
      attendings,
    );
    const states = own.map((task) => task.record.state);
    const derived = projectState(project.record, states);
    // A floor whose session is still open is in flight whatever its tasks
    // say: the window hides settled work, and a floor someone is still
    // responsible for is not settled.
    if (
      options.all !== true &&
      sessions.length === 0 &&
      settledProject(
        project.record,
        own.map((task) => task.record),
        now,
      )
    ) {
      hiddenProjects += 1;
      hiddenTasks += own.length;
      continue;
    }
    const shown = options.all === true ? own : own.filter((task) => !settledTask(task.record, now));
    hiddenTasks += own.length - shown.length;
    projectStatuses.push({
      project: project.record,
      derived,
      vacant: vacantProject(project.record, states),
      sessions,
      unreflected: await unreflectedCount(root, project, tasks),
      ...dueField(await reflectionDue(root, project, tasks, at, cadence)),
      tasks: glanceOrder(
        await taskStatuses(root, shown, probe, tasks),
        (status) => status.task.state,
      ),
    });
  }

  const bare = tasks.filter((task) => task.dir.startsWith('tasks/'));
  const workspace = deriveStatus([
    ...projects.map((project) =>
      projectState(
        project.record,
        tasks
          .filter((task) => task.dir.startsWith(`${project.dir}/`))
          .map((task) => task.record.state),
      ),
    ),
    ...bare.map((task) => task.record.state),
  ]);

  const shownBare =
    options.all === true ? bare : bare.filter((task) => !settledTask(task.record, now));
  hiddenTasks += bare.length - shownBare.length;
  const bareStatuses = glanceOrder(
    await taskStatuses(root, shownBare, probe, tasks),
    (status) => status.task.state,
  );
  const all = [...projectStatuses.flatMap((project) => project.tasks), ...bareStatuses];
  const id = await recordedWorkspaceId(root);
  return {
    workspace,
    ...(id === undefined ? {} : { workspaceId: id }),
    projects: projectStatuses,
    bareTasks: bareStatuses,
    machine: (await readMachine()).name,
    sessions: await openSessionStatuses(
      root,
      listed(await readSessions(root, ''), ''),
      [],
      attendings,
    ),
    ...(probe.live ? { needsYou: deriveNeedsYou(all, repositories) } : {}),
    dispatches: (await listDispatches(root, {}, options, now)).dispatches,
    hidden: { tasks: hiddenTasks, projects: hiddenProjects, settledAfterDays: SETTLED_AFTER_DAYS },
  };
}

/**
 * The OPEN sessions of a scope, each with the one derived fact that says what
 * can be done about it. Shared by the workspace block, each floor's row
 * (design/0051-floor-scope-sessions/), and `task show`
 * (design/0043-task-next-surface/), so a session reads the same everywhere.
 */
async function openSessionStatuses(
  root: string,
  listings: readonly OpenSessionListing[],
  tasks: readonly FoundTask[] = [],
  attendings: ReadonlySet<string> = new Set(),
): Promise<SessionStatus[]> {
  const statuses: SessionStatus[] = [];
  for (const listing of listings) {
    const { record } = listing;
    if (record.state !== 'open') continue;
    const workingOn = workingOnOf(record, tasks);
    const run = await runOf(root, listing);
    statuses.push({
      id: record.id,
      purpose: record.purpose,
      ...(record.machine === undefined ? {} : { machine: record.machine }),
      openedAt: record.openedAt,
      history: sessionHistory(root, record),
      ...(workingOn === undefined ? {} : { workingOn }),
      ...(attendings.has(record.id) ? { attending: true as const } : {}),
      ...(run === undefined ? {} : { run }),
    });
  }
  return statuses;
}

/** Records read from one scope directory, as listings that can be found again. */
function listed(records: readonly SessionRecord[], scopeDir: string): OpenSessionListing[] {
  return records.map((record) => ({ record, scopeDir }));
}

/**
 * A run's standing for its status row, asked only of a host that keeps the
 * run's own report (design/0118-rex-host-first-slice/). A host that cannot
 * answer is said as `unknown`, with why — never as an error that loses the glance.
 */
async function runOf(root: string, listing: OpenSessionListing): Promise<SessionRun | undefined> {
  const kind = hostedBy(listing.record);
  if (kind === undefined) return undefined;
  const host = hostOf(kind);
  if (host.programState === undefined) return undefined;
  try {
    const live = await liveStateOf(root, listing, process.env, host);
    if (live === undefined) return undefined;
    return {
      kind,
      state: live.state,
      ...(live.program === undefined ? {} : { program: live.program }),
      ...(live.reason === undefined ? {} : { reason: live.reason }),
      ...(live.restored === undefined ? {} : { restored: live.restored }),
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { kind, state: 'unknown', reason };
  }
}

function sessionHistory(root: string, record: SessionRecord): SessionHistory {
  const adapter = adapterForHandle(record.handle);
  if (adapter === null) return 'unlocatable';
  const nativeId = adapter.nativeId(record.handle ?? '');
  if (nativeId === null) return 'unlocatable';
  return adapter.locate(nativeId, resolve(root, record.workingDirectory)).outcome;
}

/**
 * Status rows for `tasks`. `everyone` is the whole workspace's task set, so
 * each row's `address` is the one that names its task among all of them — the
 * slug-qualified address where two tasks hold one room
 * (design/0058-room-collisions/) — however narrow the listing.
 */
async function taskStatuses(
  root: string,
  tasks: readonly FoundTask[],
  probe: ForgeProbe,
  everyone: readonly FoundTask[],
): Promise<TaskStatus[]> {
  const statuses: TaskStatus[] = [];
  for (const task of tasks) {
    const sessions = await readSessions(root, task.dir);
    const forge = forgeStates(task.record, probe);
    const worktrees =
      task.record.state === 'closed' ? undefined : await worktreeStatuses(root, task.dir);
    statuses.push({
      task: task.record,
      address: distinctAddress(task, everyone),
      inReview: inReview(task.record, forge),
      ...(forge === undefined ? {} : { forge }),
      openSessions: sessions
        .filter((session) => session.state === 'open')
        .map((session) => session.id),
      ...(worktrees === undefined ? {} : { worktrees }),
    });
  }
  return statuses;
}

// -- hand-offs (design/0067-floor-dispatch/) --------------------------------

export interface DispatchListing {
  readonly dispatches: readonly DispatchStanding[];
  /** How many matching hand-offs the settled-work window left out. */
  readonly hidden: number;
}

/**
 * The hand-offs a filter selects, behind the settled-work window every
 * glanceable surface obeys (design/0036-floor-addressed-tasks/): one whose
 * task closed longer ago than the window is history, counted in `hidden` and
 * shown with `all`. Asking for `closed` is asking for that history, so it
 * lifts the window as `ward task list --state closed` does.
 */
export async function listDispatches(
  root: string,
  filter: DispatchFilter = {},
  options: { readonly all?: boolean } = {},
  now: number = Date.now(),
): Promise<DispatchListing> {
  const matching = (await readDispatches(root)).filter((standing) =>
    matchesDispatchFilter(standing, filter),
  );
  if (options.all === true || filter.state === 'closed') {
    return { dispatches: matching, hidden: 0 };
  }
  const shown = matching.filter((standing) => !settledTask(standing.task.record, now));
  return { dispatches: shown, hidden: matching.length - shown.length };
}

// -- one task, in full (design/0043-task-next-surface/) ---------------------
// The same derivation the whole-workspace report runs, narrowed to one task
// and completed with what a status row has no room for: the sessions with
// their history, the floor the task sits on, and the derived next step. It
// lives here rather than in a module of its own because it IS the status
// derivation — a second module would be a second place for the rules to drift.

export interface TaskDetail {
  /** The task's status row, exactly as `status` derives it. */
  readonly status: TaskStatus;
  /** The floor the task sits on — absent only for a legacy bare task (0041). */
  readonly project?: ProjectRecord;
  /**
   * The task's brief (design/0056, design 0057): where it lives and how it
   * reads leniently. Named even when absent — it is where `ward task brief`
   * writes. This is where an agent finds its task's brief.
   */
  readonly brief: { readonly path: string; readonly standing: BriefStanding['standing'] };
  /** The hand-off that opened the task (design/0067-floor-dispatch/) — absent when nobody handed it over. */
  readonly dispatch?: DispatchStanding;
  /** This machine's name — what makes the session rows readable (0038). */
  readonly machine: string;
  /**
   * The task's OPEN sessions, each saying whether its history is on this
   * machine — its own, then its floor's sessions working it (0078).
   */
  readonly sessions: readonly SessionStatus[];
  /** The one imperative line: what moves this task forward now. */
  readonly next: NextStep;
}

/**
 * One task in full, addressed as every task-addressed verb is addressed. A
 * read: it takes no lock, writes nothing, and asks the forge exactly for this
 * task's PR set rather than the workspace's.
 */
export async function taskDetail(
  root: string,
  input: string,
  options: StatusOptions = {},
): Promise<TaskDetail> {
  const task = await resolveTaskForRead(root, input, options);
  const probe = await probeForge(openPrUrls([task.record]));
  const everyone = await readTasks(root);
  const [status] = await taskStatuses(root, [task], probe, everyone);
  if (status === undefined) throw new WardError(`could not read task ${input}`);
  const dispatch = await dispatchOf(root, task, everyone);
  const floor = taskFloor(task);
  const found =
    floor === undefined
      ? undefined
      : (await readProjects(root)).find((candidate) => candidate.record.floor === floor);
  const project = found?.record;
  // Its floor's sessions that are working it (design/0078-task-named-windows/)
  // are its sessions too: they are where the task is being worked.
  const working =
    found === undefined
      ? []
      : (await readSessions(root, found.dir)).filter(
          (record) => workingTaskOf(record, everyone)?.dir === task.dir,
        );
  return {
    status,
    ...(project === undefined ? {} : { project }),
    brief: { path: briefPath(task.dir), standing: (await readBrief(root, task.dir)).standing },
    ...(dispatch === undefined ? {} : { dispatch }),
    machine: (await readMachine()).name,
    sessions: await openSessionStatuses(
      root,
      [
        ...listed(await readSessions(root, task.dir), task.dir),
        ...listed(working, found?.dir ?? ''),
      ],
      everyone,
    ),
    next: nextStep({
      record: task.record,
      address: status.address,
      ...(status.worktrees === undefined ? {} : { worktrees: status.worktrees }),
      ...(status.forge === undefined ? {} : { forge: status.forge }),
    }),
  };
}

/**
 * The task a READ verb is asking about — open work first, settled work behind
 * the window.
 *
 * Resolution is the identity rule (0036) applied in order: a room addresses
 * whoever holds it now, so an open task always wins, and only when no open
 * task holds the address does a closed one answer. Closed work then obeys the
 * same settled-work window every glanceable surface obeys — a task closed
 * longer ago than the window is refused with `--all` named, never silently
 * hidden (§20). Reading one named task is not a listing, so nothing is
 * dropped for volume; what the window buys here is that an address whose room
 * has been quiet for weeks is not answered as if it were live work.
 */
export async function resolveTaskForRead(
  root: string,
  input: string,
  options: StatusOptions = {},
  now: number = Date.now(),
): Promise<FoundTask> {
  const wanted = requireTaskAddress(input);
  const everyone = await readTasks(root);
  const matches = everyone.filter((task) => addressMatches(task, wanted));
  const open = matches.filter((task) => task.record.state !== 'closed');
  const resolved = pickOne(open, input, everyone);
  if (resolved !== undefined) return resolved;

  const closed = matches.filter((task) => task.record.state === 'closed');
  const shown =
    options.all === true ? closed : closed.filter((task) => !settledTask(task.record, now));
  const settledMatch = pickOne(shown, input, everyone);
  if (settledMatch !== undefined) return settledMatch;
  if (closed.length > 0) {
    throw new WardError(
      `${input.toLowerCase()} is closed and settled — closed more than ${SETTLED_AFTER_DAYS} ` +
        `days ago, so it is off the glance; show it with: ward task show ${input.toLowerCase()} --all`,
    );
  }
  throw new WardError(
    wanted.legacy === true
      ? `no task at ${spellAddress(wanted)} — the legacy pool (tasks/) holds no task in room ` +
          `${wanted.room} (see: ward task list)`
      : wanted.floor === undefined
        ? `no task has code '${input}' — see: ward task list`
        : `no task at ${spellAddress(wanted)} — floor ${wanted.floor} holds no task in room ` +
          `${wanted.room} (see: ward task list)`,
  );
}

/** Exactly one candidate, or none; several is a refusal that names every one. */
function pickOne(
  matches: readonly FoundTask[],
  input: string,
  everyone: readonly FoundTask[],
): FoundTask | undefined {
  if (matches.length === 0) return undefined;
  if (matches.length === 1) return matches[0];
  throw ambiguous(input, matches, everyone);
}
