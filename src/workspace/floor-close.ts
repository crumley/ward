// Closing a floor (design/0138-floor-close/;
// intent/01-concepts/03-work-lifecycle.md, Closing a project): the deliberate,
// terminal close of a project, the one writer of the project record's
// `state: closed`. Every rule about a closed floor already reads that stored
// field — its view is retired, its claims route nothing, its identity is free
// for other floors, it takes no task, session or note, and it is never due a
// reflection or a dream — so the verb only has to write it, together with what
// a closed floor must not keep: its open sessions and its claims.
//
// The close runs in three parts:
//
// - the REFUSALS, all at once and before anything is written: the ground
//   floor, the floor's own session asking, an open reflection of the floor, a
//   running session of the floor or of its tasks, and every open task — named
//   with its close command, or, under `--abandon-tasks`, named only when an
//   abandoned close would discard its work;
// - the TASKS, under `--abandon-tasks`: each open task closed as abandoned by
//   the task close itself, one journal commit each, so every gate and teardown
//   a task close holds holds here;
// - the FLOOR, one journal commit under the store lock: its open sessions
//   closed, its claims released, its record closed. Then what this machine
//   held for it is cleared: the sessions' windows, the floor's view, and the
//   Rex group binding.
//
// A floor already closed commits nothing and clears what is left on this
// machine, so the close asked again on another machine, or after a cut-short
// run, finishes the same way.
import { hostedBy, hostForKind, liveStateOf, teardownSession } from '../agent/host.ts';
import { WardError } from '../errors.ts';
import { type ForgeProbe, probeForge } from '../forge/gh.ts';
import { clearRestartNotice } from '../global/restart-notice.ts';
import type { PlacementHost } from '../host/host.ts';
import { forgetFloorGroup } from '../host/rex.ts';
import { readDocument, writeDocument } from '../store/document.ts';
import { withStoreLock } from '../store/lock.ts';
import { type ProjectRecord, projectRecordType, sessionScopeOf } from '../store/types.ts';
import { qualifiedAddress, taskAddress } from './address.ts';
import { claimsOf } from './affinity.ts';
import type { StepResidue } from './converge.ts';
import { refreshEditorWindows } from './editor.ts';
import { isoDate } from './floor-manifest.ts';
import { retireStaleViews } from './floor-move.ts';
import { floorViewDir } from './floor-views.ts';
import { workspaceId } from './identity.ts';
import { type FoundProject, GROUND_FLOOR, readProjects } from './projects.ts';
import { findOpenReflection, unreflectedCount } from './reflection.ts';
import { commitRecords, type FoundTask, readTasks } from './scan.ts';
import { type OpenSessionListing, readOpenSessions, withEvent, writeSession } from './sessions.ts';
import { abandonGuards, type ClosedSession, closeTask } from './tasks.ts';

type Env = Record<string, string | undefined>;

export interface FloorCloseOptions {
  /**
   * `--abandon-tasks`: close the floor's open tasks as abandoned rather than
   * refuse them — each still refused by name where an abandoned close would
   * discard work (`abandonGuards`).
   */
  readonly abandonTasks?: boolean;
  /** The session the caller declares itself to be: one of the floor's own is refused. */
  readonly caller?: string;
  /** The harness run the command stands in, handed to each task close. */
  readonly handle?: string;
  /** A host to use instead of the real one of its kind (the tests' fake). */
  readonly host?: PlacementHost;
  readonly env?: Env;
  /** The forge as a test scripts it; asked for real when absent. */
  readonly probe?: ForgeProbe;
  /** Where this machine keeps its Ward state (the Rex group bindings): the tests' scratch. */
  readonly stateDir?: string;
}

/** One open task the close abandoned. */
export interface AbandonedTask {
  readonly address: string;
  readonly slug: string;
  /** The sessions its close closed. */
  readonly sessions: readonly ClosedSession[];
}

/** One of the floor's sessions the close closed, and what became of its window. */
export interface FloorClosedSession {
  readonly id: string;
  /** What the teardown did with its window; absent for a run in the foreground. */
  readonly window?: string;
}

export interface FloorCloseReport {
  readonly floor: number;
  readonly slug: string;
  readonly dir: string;
  /** `closed` — closed now; `satisfied` — it was closed already, and only this machine's half ran. */
  readonly outcome: 'closed' | 'satisfied';
  readonly closedAt: string;
  readonly tasks: readonly AbandonedTask[];
  readonly sessions: readonly FloorClosedSession[];
  /** The repositories it claimed, released in the close's commit. */
  readonly released: readonly string[];
  /** The identity it wore, free now for another floor. */
  readonly identity: Pick<ProjectRecord, 'color' | 'emoji'>;
  /** Closed tasks on the floor no landed reflection covered: what the close leaves unread. */
  readonly unreflected: number;
  readonly view: {
    readonly dir: string;
    /** Whether the view was retired by this run. */
    readonly retired: boolean;
    readonly residue: readonly StepResidue[];
  };
  /** The Rex group this machine forgot for the floor, by its label. */
  readonly rexGroup?: string;
}

/** Close a floor for good: `ward project close FLOOR [--abandon-tasks]`. */
export async function closeFloor(
  root: string,
  floor: number,
  options: FloorCloseOptions = {},
): Promise<FloorCloseReport> {
  const env = options.env ?? process.env;
  const project = await requireClosable(root, floor);
  if (project.record.state === 'closed') {
    return {
      ...(await clearMachine(root, project, options)),
      outcome: 'satisfied',
      closedAt: project.record.closedAt ?? '',
      tasks: [],
      sessions: [],
      released: [],
    };
  }

  // Every refusal at once, before anything is written: one attempt says
  // everything there is to clear.
  const open = openTasksOf(await readTasks(root), project);
  const refusals = [
    ...(await standingRefusals(root, project, options)),
    ...(await taskRefusals(root, open, options)),
  ];
  if (refusals.length > 0) throw refused(project, refusals);

  // The tasks first, each by the task close itself: its gates, its teardown,
  // its sessions, its journal commit.
  const tasks: AbandonedTask[] = [];
  for (const task of open) {
    const report = await closeTask(root, qualifiedAddress(task), 'abandoned', {
      ...(options.host === undefined ? {} : { host: options.host }),
      env,
      caller: { session: options.caller, handle: options.handle },
    });
    tasks.push({
      address: taskAddress(task),
      slug: task.record.slug,
      sessions: report.sessions,
    });
  }

  const closing = await withStoreLock(root, `project close ${floor}`, async () => {
    // Asked again under the lock: a task opened, or a session started, since
    // the refusals were read is refused here with nothing written.
    const current = await requireClosable(root, floor);
    const late = [
      ...(await standingRefusals(root, current, options)),
      ...openTasksOf(await readTasks(root), current).map(
        (task) => `task ${taskAddress(task)} opened on the floor meanwhile — close it first`,
      ),
    ];
    if (late.length > 0) throw refused(current, late);

    const closedAt = new Date().toISOString();
    const sessions = (await readOpenSessions(root)).filter((listing) => ofFloor(listing, current));
    const closed: OpenSessionListing[] = [];
    for (const listing of sessions) {
      const record = withEvent(
        { ...listing.record, state: 'closed', closedAt },
        { event: 'closed', at: closedAt },
      );
      await writeSession(root, listing.scopeDir, record);
      closed.push({ scopeDir: listing.scopeDir, record });
    }
    const released = [...claimsOf(current.record)];
    const record: ProjectRecord = { ...current.record, state: 'closed', closedAt };
    delete (record as { repositories?: string[] }).repositories;
    const existing = await readDocument(root, projectRecordType(current.dir));
    await writeDocument(root, projectRecordType(current.dir), {
      data: record,
      body: closingBody(existing.body, closedAt, released),
    });
    // Every record written stands under the floor's directory: its own
    // sessions beside its record, its tasks' under them.
    commitRecords(root, `Close floor ${floor} (${current.record.slug})`, current.dir);
    // Record first, window second, as a session's own close does
    // (design/0031-detached-session-hosting/).
    const windows: FloorClosedSession[] = [];
    for (const listing of closed) {
      const teardown = await teardownSession(root, listing, env, options.host);
      windows.push({
        id: listing.record.id,
        ...(teardown === undefined ? {} : { window: teardown.detail }),
      });
    }
    return { project: { dir: current.dir, record }, closedAt, released, windows, closed };
  });

  const id = await workspaceIdOrUndefined(root);
  if (id !== undefined) {
    for (const listing of closing.closed) clearRestartNotice(id, listing.record.id);
  }
  return {
    ...(await clearMachine(root, closing.project, options)),
    outcome: 'closed',
    closedAt: closing.closedAt,
    tasks,
    sessions: closing.windows,
    released: closing.released,
  };
}

// -- refusals --------------------------------------------------------------------

/** The floor `floor` names, refused when it is one a close cannot be asked of. */
async function requireClosable(root: string, floor: number): Promise<FoundProject> {
  const on = (await readProjects(root)).filter((project) => project.record.floor === floor);
  const [project, ...others] = on;
  if (project === undefined) {
    throw new WardError(`no project on floor ${floor} — see: ward project list`);
  }
  if (others.length > 0) {
    throw new WardError(
      `floor ${floor} is held by ${on.length} floors (${on.map((p) => p.dir).join(', ')}) — ` +
        `renumber one first (ward project renumber ${others[0]?.dir ?? project.dir} N), then close it`,
    );
  }
  if (floor === GROUND_FLOOR || project.record.standing === true) {
    throw new WardError(
      `floor ${floor} is the ground floor, the workspace's own project — it never closes`,
    );
  }
  return project;
}

/**
 * What refuses the close whatever its tasks: the caller being one of the
 * floor's own sessions, an open reflection of the floor, and a running
 * session of the floor or of one of its tasks — each as one clause with what
 * clears it.
 */
async function standingRefusals(
  root: string,
  project: FoundProject,
  options: FloorCloseOptions,
): Promise<string[]> {
  const env = options.env ?? process.env;
  const refusals: string[] = [];
  const floor = project.record.floor;
  const sessions = (await readOpenSessions(root)).filter((listing) => ofFloor(listing, project));
  const caller = options.caller;
  if (caller !== undefined && sessions.some((listing) => listing.record.id === caller)) {
    refusals.push(
      `this is session ${caller}, one of the floor's own, which the close would end — close ` +
        'the floor from the coordinator or a terminal',
    );
  }
  const reflection = await findOpenReflection(root, floor);
  if (reflection !== undefined) {
    refusals.push(
      `reflection ${taskAddress(reflection.task)} of this floor is open and still reading its ` +
        'work — land it or close it first',
    );
  }
  for (const listing of sessions) {
    if (listing.record.id === caller) continue;
    const live = await runningClause(root, listing, env, options.host);
    if (live !== undefined) refusals.push(live);
  }
  return refusals;
}

/** "session X is running in …" for a hosted run that is live, or one Ward could not read. */
async function runningClause(
  root: string,
  listing: OpenSessionListing,
  env: Env,
  host: PlacementHost | undefined,
): Promise<string | undefined> {
  const kind = hostedBy(listing.record);
  if (kind === undefined) return undefined;
  const check = hostForKind(kind, host, env).check();
  if (!check.usable) {
    // No such host here: nothing Ward placed there runs on this machine, unless
    // the host could not even be asked.
    return check.runsUnknown === true
      ? `could not tell whether session ${listing.record.id} is running (${check.reason})`
      : undefined;
  }
  const live = await liveStateOf(root, listing, env, host);
  const id = listing.record.id;
  if (live?.state === 'live') {
    return (
      `session ${id} is running in ${live.group ?? 'its host'} — let it exit, or close it ` +
      `(ward session close ${id})`
    );
  }
  if (live?.state === 'unknown') {
    return `could not tell whether session ${id} is running (${live.reason ?? 'the host did not say'})`;
  }
  return undefined;
}

/**
 * The open tasks, refused: each with its close command, or under
 * `--abandon-tasks` only those an abandoned close would discard work from.
 */
async function taskRefusals(
  root: string,
  open: readonly FoundTask[],
  options: FloorCloseOptions,
): Promise<string[]> {
  if (open.length === 0) return [];
  if (options.abandonTasks !== true) {
    return [
      ...open.map(
        (task) =>
          `task ${taskAddress(task)} (${task.record.slug}) is open — ward task close ` +
          `${taskAddress(task)}`,
      ),
      'or close them all as abandoned with the floor: --abandon-tasks',
    ];
  }
  const probe = options.probe ?? (await probeForge(open.flatMap((task) => task.record.prs)));
  const refusals: string[] = [];
  for (const task of open) {
    const reasons = await abandonGuards(root, task, probe);
    if (reasons.length === 0) continue;
    refusals.push(
      `task ${taskAddress(task)} (${task.record.slug}) would lose work if abandoned: ` +
        `${reasons.join('; ')} — settle it, then close it (ward task close ${taskAddress(task)})`,
    );
  }
  return refusals;
}

function refused(project: FoundProject, refusals: readonly string[]): WardError {
  return new WardError(
    `cannot close floor ${project.record.floor} (${project.record.slug}); nothing was changed:\n` +
      refusals.map((reason) => `  - ${reason}`).join('\n'),
  );
}

// -- the floor's record ----------------------------------------------------------

/** The floor's tasks that are not closed. */
function openTasksOf(tasks: readonly FoundTask[], project: FoundProject): FoundTask[] {
  return tasks.filter(
    (task) => task.dir.startsWith(`${project.dir}/tasks/`) && task.record.state !== 'closed',
  );
}

/**
 * Whether an open session is the floor's: one of its own, or one of a task
 * on it — by where its record stands, so of two floors on one number only the
 * one asked about counts.
 */
function ofFloor(listing: OpenSessionListing, project: FoundProject): boolean {
  if (sessionScopeOf(listing.record) === 'project') return listing.scopeDir === project.dir;
  return listing.scopeDir.startsWith(`${project.dir}/tasks/`);
}

/**
 * The record's prose with one closing paragraph appended: the prose is the
 * workspace's, and the close rewrites none of it, but a body that still says
 * the floor claims a repository it released reads as current. The paragraph
 * says the floor closed, when, and which claims went with it.
 */
export function closingBody(body: string, closedAt: string, released: readonly string[]): string {
  const claims =
    released.length === 0
      ? ''
      : `, and released its claim${released.length === 1 ? '' : 's'} on ${released.join(', ')}`;
  const paragraph =
    `Closed ${isoDate(new Date(closedAt))} (\`ward project close\`): it takes no tasks, ` +
    `sessions or notes${claims}.`;
  const trimmed = body.replace(/\s+$/u, '');
  return trimmed === '' ? paragraph : `${trimmed}\n\n${paragraph}`;
}

// -- this machine's half ---------------------------------------------------------

/**
 * What this machine held for a closed floor, cleared: its view retired (Ward's
 * links only, anything else kept and named), and its Rex group binding
 * forgotten. Idempotent, so a floor closed elsewhere, or a close cut short,
 * is finished by asking again.
 */
async function clearMachine(
  root: string,
  project: FoundProject,
  options: FloorCloseOptions,
): Promise<
  Pick<
    FloorCloseReport,
    'floor' | 'slug' | 'dir' | 'identity' | 'unreflected' | 'view' | 'rexGroup'
  >
> {
  const env = options.env ?? process.env;
  const dir = floorViewDir(project.dir);
  // The floor's editor windows go with its view (design/0141-edit-at-a-scope/).
  await refreshEditorWindows(root);
  const { retired, residue } = await retireStaleViews(root, dir);
  const id = await workspaceIdOrUndefined(root);
  const rexGroup =
    id === undefined
      ? undefined
      : forgetFloorGroup(id, project.record.floor, env, options.stateDir);
  return {
    floor: project.record.floor,
    slug: project.record.slug,
    dir: project.dir,
    identity: {
      ...(project.record.color === undefined ? {} : { color: project.record.color }),
      ...(project.record.emoji === undefined ? {} : { emoji: project.record.emoji }),
    },
    unreflected: await unreflectedCount(root, project, await readTasks(root)),
    view: { dir, retired: retired.includes(dir), residue },
    ...(rexGroup === undefined ? {} : { rexGroup }),
  };
}

async function workspaceIdOrUndefined(root: string): Promise<string | undefined> {
  try {
    return await workspaceId(root);
  } catch {
    return undefined;
  }
}
