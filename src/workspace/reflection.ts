// A floor's reflection (design/0069-floor-reflection/): the loop that turns a
// floor's finished work into durable changes to how the floor works
// (intent/01-concepts/04-reflection-and-evolution.md).
//
// Ward's part is the bookkeeping around a judgement it does not make. It
// calls no model and starts no agent. It says what there is to read (the
// packet), builds the vehicle the result travels in (a stewardship task on
// the ground floor with a worktree of the workspace's own repository), and
// writes the record of what was covered. An agent that is already running
// reads the packet, reads the histories it names, edits the floor's notes in
// the worktree, and hands Ward its summary. The human previews the branch and
// lands it with the gated merge, or does not.
//
// The cursor is the set of closed tasks named in the reflection records that
// have reached the main line. Nothing else stores it. A reflection record
// exists only on its stewardship branch until the merge, so a reflection the
// human declines never advanced anything.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { WardError } from '../errors.ts';
import { readMachine } from '../global/machine.ts';
import { adapterForHandle } from '../harness/index.ts';
import { readDocument, writeDocument } from '../store/document.ts';
import { withStoreLock } from '../store/lock.ts';
import {
  type ReflectionHistory,
  type ReflectionRecord,
  reflectionRecordType,
  type SessionEvent,
  type SessionRecord,
  type TaskRecord,
  type WorktreeRecord,
} from '../store/types.ts';
import {
  addressMatches,
  distinctAddress,
  requireTaskAddress,
  spellAddress,
  taskAddress,
} from './address.ts';
import { briefPath } from './briefs.ts';
import {
  type CadenceContext,
  cadenceOff,
  type DueReason,
  judgeReflection,
  REFLECTION_DEFAULTS,
  type ReflectionCadence,
  readCadenceContext,
  resolveReflectionCadence,
} from './cadence.ts';
import { carriesManifest, floorManifestPaths } from './floor-manifest.ts';
import { gitOrThrow } from './git.ts';
import {
  type FoundProject,
  GROUND_FLOOR_DIR,
  readProjects,
  requireGroundFloor,
  resolveProject,
} from './projects.ts';
import {
  ambiguous,
  commitRecords,
  type FoundTask,
  projectDirs,
  readTasks,
  resolvableAddress,
} from './scan.ts';
import { clearedEvents, continuedBy, findSession, readSessions } from './sessions.ts';
import { refuseStewardshipCopy, resolveWorkspaceMainLine } from './steward.ts';
import { openTask } from './tasks.ts';
import { createWorkspaceWorktree, readTaskWorktrees, worktreeDir } from './worktrees.ts';

/**
 * How many closed tasks a floor holds, covered by no reflection, before Ward
 * says it is due — the default count, and the whole rule in a workspace below
 * the cadence's format level (design/0113-reflection-due/, src/workspace/cadence.ts).
 */
export const REFLECTION_HINT_THRESHOLD = REFLECTION_DEFAULTS.tasks;

/**
 * The most a reflection's summary may hold, in bytes. A summary is the
 * distilled result; the proposals themselves are the diff. The bound is what
 * keeps a transcript from being pasted into the committed record by accident:
 * session histories run to megabytes and no honest summary does.
 */
export const REFLECTION_SUMMARY_LIMIT = 32 * 1024;

// -- reading the floor's reflections ----------------------------------------

export interface FoundReflection {
  /** Workspace-relative path of the record. */
  readonly path: string;
  readonly record: ReflectionRecord;
}

/** A floor's reflection records in `root`'s tree, oldest first. */
export async function readReflections(
  root: string,
  projectDir: string,
): Promise<FoundReflection[]> {
  const dir = join(root, projectDir, 'reflections');
  if (!existsSync(dir)) return [];
  const numbers = readdirSync(dir)
    .filter((name) => /^[1-9]\d*\.md$/.test(name))
    .map((name) => Number(name.slice(0, -3)))
    .sort((a, b) => a - b);
  const found: FoundReflection[] = [];
  for (const number of numbers) {
    const type = reflectionRecordType(projectDir, number);
    found.push({ path: type.relPath, record: (await readDocument(root, type)).data });
  }
  return found;
}

/** Where a floor's reflections have reached, read from the records in one tree. */
interface Cursor {
  readonly last: FoundReflection | undefined;
  /** Record directories of the tasks a reflection has covered. */
  readonly covered: ReadonlySet<string>;
  /** Sessions a reflection read after they closed: never offered again. */
  readonly settled: ReadonlySet<string>;
}

/**
 * The floor's own reflections give its last and the sessions it settled. The
 * tasks covered are read from every floor's reflections
 * (design/0083-reflection-coverage-across-floors/): a closed task moved here
 * from a floor that had already reflected on it (design/0082-task-move/) is
 * covered by that reflection, which names it by its directory now, and is not
 * offered a second time.
 */
async function readCursor(root: string, projectDir: string, except?: string): Promise<Cursor> {
  const reflections = (await readReflections(root, projectDir)).filter(
    (found) => found.path !== except,
  );
  const everywhere: FoundReflection[] = [];
  for (const dir of projectDirs(root)) {
    everywhere.push(
      ...(dir === projectDir ? reflections : await readReflections(root, dir)).filter(
        (found) => found.path !== except,
      ),
    );
  }
  return {
    last: reflections.at(-1),
    covered: new Set(everywhere.flatMap((found) => found.record.tasks.map((task) => task.dir))),
    settled: new Set(
      reflections.flatMap((found) =>
        found.record.sessions
          .filter((session) => session.state === 'closed')
          .map((session) => session.id),
      ),
    ),
  };
}

/**
 * The stewardship acts that tend the notes themselves: a reflection's own
 * vehicle, and a dream's (design/0114-dream/). Neither is finished work on the
 * ground floor for a reflection to read; counted, each would leave one more
 * task for the next reflection of the ground floor to cover.
 */
const OWN_ACTS: ReadonlySet<string> = new Set(['reflection', 'dream']);

/**
 * The floor's closed tasks no reflection in this tree has covered, oldest
 * close first. A reflection's own vehicle is left out: it is the act of
 * reflecting, and counting it would have every reflection leave one more task
 * to reflect on.
 */
function unreflected(
  project: FoundProject,
  tasks: readonly FoundTask[],
  cursor: Cursor,
): FoundTask[] {
  return tasks
    .filter(
      (task) =>
        task.dir.startsWith(`${project.dir}/tasks/`) &&
        task.record.state === 'closed' &&
        !OWN_ACTS.has(task.record.stewardship ?? '') &&
        !cursor.covered.has(task.dir),
    )
    .sort((a, b) => (a.record.closedAt ?? '').localeCompare(b.record.closedAt ?? ''));
}

/**
 * How many closed tasks on a floor no landed reflection has covered — the
 * number `ward status` carries for each floor. `tasks` is the caller's own
 * read of the workspace, so a listing of every floor costs one directory read
 * per floor and no second pass over the task records.
 */
export async function unreflectedCount(
  root: string,
  project: FoundProject,
  tasks: readonly FoundTask[],
): Promise<number> {
  return unreflected(project, tasks, await readCursor(root, project.dir)).length;
}

// -- the vehicle ------------------------------------------------------------

/** An open reflection task for a floor, with its workspace worktree when it has one. */
export interface OpenReflection {
  readonly task: FoundTask;
  readonly worktree?: WorktreeRecord;
}

/**
 * The open reflection of `floor`, if there is one — found by the marker Ward
 * wrote on the task (`stewardship: reflection`, `reflects: N`), never by its
 * slug (design/0030-upgrade-self-service/, for the same reason).
 */
export async function findOpenReflection(
  root: string,
  floor: number,
  tasks?: readonly FoundTask[],
): Promise<OpenReflection | undefined> {
  for (const task of tasks ?? (await readTasks(root))) {
    if (task.record.state === 'closed') continue;
    if (task.record.stewardship !== 'reflection' || task.record.reflects !== floor) continue;
    const worktree = (await readTaskWorktrees(root, task.dir)).find(
      (record) => record.source === 'workspace',
    );
    return { task, ...(worktree === undefined ? {} : { worktree }) };
  }
  return undefined;
}

/**
 * The files a reflection may change on its branch, workspace-relative: the
 * reflected floor's notes, and the ground floor's, where knowledge about the
 * whole workspace belongs. A closed floor carries no notes, so its reflection
 * may change the ground floor's alone.
 */
function editablePaths(project: FoundProject): string[] {
  const ground = floorManifestPaths(GROUND_FLOOR_DIR).notes;
  const own = carriesManifest(project.record) ? [floorManifestPaths(project.dir).notes] : [];
  return [...new Set([...own, ground])];
}

/**
 * The act that carries a lesson out of the notes and into a repository the
 * floor works on, where every agent working there meets it
 * (design/0092-reflection-repository-lessons/). It travels as ordinary work
 * — a task and a pull request — never on the reflection's branch, which may
 * change the notes alone. The task opens where the repository's work lives:
 * `--repo` routes it to the floor claiming that repository, this one for its
 * own claims and another for a repository it only uses, which for the ground
 * floor is every one (design/0116-cross-floor-deliveries/). The floor's
 * claims name where to look first; with none, the act names no repository.
 */
function repositoryAct(project: FoundProject): ReflectionAct {
  const claims = project.record.repositories ?? [];
  const repos = claims.length === 0 ? 'a repository the floor works on' : claims.join(', ');
  return {
    step: 'deliver',
    detail:
      `carry what is true of ${repos} into it — its guidance, intent, skills or code — as a ` +
      'task and pull request on the floor that works on it (--repo opens it on the floor ' +
      'claiming the repository), and name each task when recording (--delivers ADDRESS, once ' +
      'for each, on any floor)',
    command: `ward task open SLUG --repo ${claims.length === 1 ? claims[0] : 'NAME'}`,
  };
}

/** One act left for someone after a verb ran, with its exact command. */
export interface ReflectionAct {
  readonly step: string;
  readonly detail: string;
  readonly command?: string;
}

export interface ReflectionOpenReport {
  readonly floor: number;
  readonly slug: string;
  /** `opened`: a new vehicle. `reused`: the floor's reflection was already open. */
  readonly outcome: 'opened' | 'reused';
  /** The stewardship task's address. */
  readonly task: string;
  readonly branch: string;
  /** Workspace-relative path of the stewardship worktree. */
  readonly path: string;
  /** Closed tasks the reflection will cover. */
  readonly tasks: number;
  /** The files the reflecting agent may change in the worktree, workspace-relative. */
  readonly editable: readonly string[];
  readonly remaining: readonly ReflectionAct[];
}

/**
 * Build the vehicle for a floor's reflection: a task on the ground floor
 * marked as that floor's reflection, and a worktree of the workspace's own
 * repository cut from the main line as it stands. Convergent: with the
 * floor's reflection already open, it re-establishes the worktree if it is
 * missing and reports the same vehicle.
 *
 * The worktree is a copy of the record at the moment it was cut, and that
 * copy is the reflection's window: what was closed in it is what the
 * reflection covers, however long the reading takes and whatever closes
 * meanwhile.
 */
export async function openReflection(root: string, floor: number): Promise<ReflectionOpenReport> {
  refuseStewardshipCopy(root);
  const project = await resolveProject(root, floor);
  const existing = await findOpenReflection(root, floor);
  if (existing === undefined) {
    const waiting = unreflected(
      project,
      await readTasks(root),
      await readCursor(root, project.dir),
    );
    if (waiting.length === 0) {
      // No vehicle for no work: an empty stewardship task would read as a
      // proposal awaiting the human where there is none (0030's rule).
      throw new WardError(
        `floor ${floor} has no closed task a reflection has not covered — nothing to reflect ` +
          `on yet (see: ward reflection packet ${floor})`,
      );
    }
  }
  const task =
    existing?.task ??
    (await openTask(root, `reflect-floor-${floor}`, {
      floor: await requireGroundFloor(root),
      purpose: `Reflect on floor ${floor} (${project.record.slug}) since its last reflection`,
      stewardship: 'reflection',
      reflects: floor,
    }));
  const address = await resolvableAddress(root, task);
  const { record: worktree } = await createWorkspaceWorktree(
    root,
    address,
    existing?.worktree?.branch,
  );
  const copy = worktreeDir(root, worktree);
  const covered = unreflected(project, await readTasks(copy), await readCursor(copy, project.dir));
  return {
    floor,
    slug: project.record.slug,
    outcome: existing === undefined ? 'opened' : 'reused',
    task: address,
    branch: worktree.branch,
    path: worktree.path,
    tasks: covered.length,
    editable: editablePaths(project),
    remaining: [
      {
        step: 'read',
        detail: 'what the reflection covers, and where each session history stands',
        command: `ward reflection packet ${floor}`,
      },
      {
        step: 'propose',
        detail: `edit ${editablePaths(project).join(' and ')} in ${worktree.path}`,
      },
      repositoryAct(project),
      {
        step: 'record',
        detail:
          'hand Ward the summary and the tasks that deliver to the repositories; it writes the ' +
          'record and commits the branch',
        command: `ward reflection record ${floor} FILE [--delivers ADDRESS]...`,
      },
    ],
  };
}

// -- the packet -------------------------------------------------------------

/** Where a session's harness history stands on this machine. */
export interface PacketHistory {
  readonly standing: ReflectionHistory;
  /** The history file — present exactly when `found`. A local path: never recorded. */
  readonly path?: string;
  /** Its size in bytes — present exactly when `found`. */
  readonly bytes?: number;
  /**
   * The transcripts of the sub-agents the run started, kept beside its own
   * (design/0099-packet-history-lookup/) — present when `found` and there are
   * any. A sub-agent that recorded a task session under its parent's handle
   * did its work here, not in the run's own transcript.
   */
  readonly subagents?: readonly { readonly path: string; readonly bytes: number }[];
  /**
   * The other sessions in this packet whose history is this same file — a
   * moved session's pair, or sessions recorded under one handle. Read once.
   */
  readonly sharedWith?: readonly string[];
}

export interface PacketSession {
  readonly id: string;
  readonly purpose: string;
  readonly state: 'open' | 'closed';
  readonly machine?: string;
  readonly openedAt: string;
  readonly closedAt?: string;
  readonly events: readonly SessionEvent[];
  /**
   * The pair a move made (design/0084-session-move/): the session this one
   * continues, and the one that continues it. Both share one harness history,
   * so a reader takes from it only the stretch between this record's open and
   * its close.
   */
  readonly continues?: string;
  readonly continuedBy?: string;
  /** Where the history of the run the record names now stands. */
  readonly history: PacketHistory;
  /**
   * The runs the session held before a clear, oldest first
   * (design/0107-record-run-after-clear/): the conversation as it stood until
   * each clear, which is the session's work as much as what came after.
   * Present when the session was ever cleared.
   */
  readonly earlier?: readonly {
    readonly handle: string;
    readonly clearedAt: string;
    readonly history: PacketHistory;
  }[];
}

export interface PacketTask {
  /** The task's record directory, workspace-relative: what names a closed task for good. */
  readonly dir: string;
  readonly slug: string;
  readonly purpose?: string;
  readonly outcome?: 'delivered' | 'abandoned';
  readonly openedAt: string;
  readonly closedAt?: string;
  readonly prs: readonly string[];
  /** Workspace-relative path of the task's brief — present when it has one. */
  readonly brief?: string;
  readonly sessions: readonly PacketSession[];
}

export interface ReflectionPacket {
  readonly floor: number;
  readonly slug: string;
  /** The machine asked: every history standing below is its answer. */
  readonly machine: string;
  /** The floor's last reflection in the tree read — absent before its first. */
  readonly since?: {
    readonly number: number;
    readonly through: string;
    readonly path: string;
    /**
     * What that reflection carried out to the floor's repositories, each task
     * with where it stands now (design/0101-reflection-repository-deliveries/):
     * the next reflection starts by reading whether they landed.
     */
    readonly deliveries: readonly DeliveryStanding[];
  };
  /** The floor's open reflection, when one is. Its worktree's copy is then the window. */
  readonly vehicle?: { readonly task: string; readonly branch?: string; readonly path?: string };
  /** The floor's notes and manifest, workspace-relative — present while the floor carries them. */
  readonly notes?: string;
  readonly manifest?: string;
  /** The files a reflection of this floor may change on its branch. */
  readonly editable: readonly string[];
  /** Closed tasks no reflection has covered, oldest close first. */
  readonly tasks: readonly PacketTask[];
  /** The floor's own sessions not yet read to their close. */
  readonly floorSessions: readonly PacketSession[];
  /** Tasks still open on the floor: context, not covered. */
  readonly open: readonly {
    readonly address: string;
    readonly slug: string;
    readonly state: 'active' | 'paused';
    readonly openedAt: string;
  }[];
  /** Sessions in the window whose history is not readable here, by id. */
  readonly unread: readonly string[];
  /**
   * What reading every history found here comes to: each file counted once,
   * however many sessions share it, sub-agent transcripts included.
   */
  readonly readable: { readonly files: number; readonly bytes: number };
}

/**
 * What there is to reflect on for one floor. Read-only and model-free.
 *
 * With the floor's reflection open, the window is read from its worktree's
 * copy of the record, so the packet names exactly what `reflection record`
 * will write down. With none open it is read from the workspace itself and
 * says what a reflection opened now would cover. Session records are read
 * from the workspace either way: a closed task's sessions are closed in both,
 * and the trail of a floor session still running is only current there.
 */
export async function reflectionPacket(root: string, floor: number): Promise<ReflectionPacket> {
  const project = await resolveProject(root, floor);
  const vehicle = await findOpenReflection(root, floor);
  const copy =
    vehicle?.worktree !== undefined && existsSync(worktreeDir(root, vehicle.worktree))
      ? worktreeDir(root, vehicle.worktree)
      : undefined;
  // The vehicle's own record, once written, is read past: the packet goes on
  // naming what this reflection covers until the merge makes it history.
  const own =
    copy === undefined || vehicle === undefined
      ? undefined
      : await ownRecord(copy, project.dir, vehicle.task.dir);
  const window = await readWindow(root, copy ?? root, project, own?.path);
  const everyone = await readTasks(root);
  const manifest = floorManifestPaths(project.dir);
  const carries = carriesManifest(project.record);
  return {
    floor,
    slug: project.record.slug,
    machine: window.machine,
    ...(window.cursor.last === undefined
      ? {}
      : {
          since: {
            number: window.cursor.last.record.number,
            through: window.cursor.last.record.through,
            path: window.cursor.last.path,
            deliveries: (window.cursor.last.record.deliveries ?? []).map((delivery) =>
              deliveryFacts(delivery.task, everyone),
            ),
          },
        }),
    ...(vehicle === undefined
      ? {}
      : {
          vehicle: {
            task: await resolvableAddress(root, vehicle.task),
            ...(vehicle.worktree === undefined
              ? {}
              : { branch: vehicle.worktree.branch, path: vehicle.worktree.path }),
          },
        }),
    ...(carries ? { notes: manifest.notes, manifest: manifest.agents } : {}),
    editable: editablePaths(project),
    tasks: window.tasks,
    floorSessions: window.floorSessions,
    open: everyone
      .filter(
        (task) => task.dir.startsWith(`${project.dir}/tasks/`) && task.record.state !== 'closed',
      )
      .map((task) => ({
        address: taskAddress(task),
        slug: task.record.slug,
        state: task.record.state as 'active' | 'paused',
        openedAt: task.record.openedAt,
      })),
    unread: [...window.tasks.flatMap((task) => task.sessions), ...window.floorSessions]
      .filter((session) => session.history.standing !== 'found')
      .map((session) => session.id),
    readable: readableTotal(window),
  };
}

/** Every distinct history file the window found, and their bytes together. */
function readableTotal(window: Window): { files: number; bytes: number } {
  const sizes = new Map<string, number>();
  for (const session of windowSessions(window)) {
    for (const { path, bytes, subagents } of [
      session.history,
      ...(session.earlier ?? []).map((run) => run.history),
    ]) {
      if (path !== undefined && bytes !== undefined) sizes.set(path, bytes);
      for (const file of subagents ?? []) sizes.set(file.path, file.bytes);
    }
  }
  return { files: sizes.size, bytes: [...sizes.values()].reduce((sum, size) => sum + size, 0) };
}

function windowSessions(window: Pick<Window, 'tasks' | 'floorSessions'>): PacketSession[] {
  return [...window.tasks.flatMap((task) => task.sessions), ...window.floorSessions];
}

/**
 * Each found history that more than one session in the window points at
 * names the others (design/0099-packet-history-lookup/): one conversation
 * recorded twice is read once.
 */
function markShared(
  tasks: readonly PacketTask[],
  floorSessions: readonly PacketSession[],
): { tasks: PacketTask[]; floorSessions: PacketSession[] } {
  const holders = new Map<string, string[]>();
  for (const session of windowSessions({ tasks, floorSessions })) {
    const path = session.history.path;
    if (path === undefined) continue;
    holders.set(path, [...(holders.get(path) ?? []), session.id]);
  }
  const mark = (session: PacketSession): PacketSession => {
    const path = session.history.path;
    const others = (path === undefined ? [] : (holders.get(path) ?? [])).filter(
      (id) => id !== session.id,
    );
    return others.length === 0
      ? session
      : { ...session, history: { ...session.history, sharedWith: others } };
  };
  return {
    tasks: tasks.map((task) => ({ ...task, sessions: task.sessions.map(mark) })),
    floorSessions: floorSessions.map(mark),
  };
}

interface Window {
  readonly machine: string;
  readonly cursor: Cursor;
  readonly tasks: readonly PacketTask[];
  readonly floorSessions: readonly PacketSession[];
}

/**
 * The reflection window: `tree` (the workspace root, or a stewardship copy)
 * says which tasks are closed and what earlier reflections covered; `root`
 * supplies the session records and is where histories are located. `except`
 * names one reflection record to read as if it were not there: the vehicle's
 * own, so a second recording describes the same interval as the first.
 */
async function readWindow(
  root: string,
  tree: string,
  project: FoundProject,
  except?: string,
): Promise<Window> {
  const machine = (await readMachine()).name;
  const cursor = await readCursor(tree, project.dir, except);
  const tasks: PacketTask[] = [];
  for (const task of unreflected(project, await readTasks(tree), cursor)) {
    const brief = briefPath(task.dir);
    tasks.push({
      ...packetTaskFacts(task.dir, task.record),
      ...(existsSync(join(root, brief)) ? { brief } : {}),
      sessions: (await readSessions(root, task.dir)).map((session) =>
        packetSession(root, session, machine),
      ),
    });
  }
  // On the ground floor the coordinator is the floor's attending
  // (design/0089-floor-attending/), and its sessions — with the helpers it
  // started — are recorded at workspace scope, not under floor 0: read both,
  // or a ground-floor reflection would never see the work its attending did.
  const ground = project.record.floor === 0 ? await readSessions(root, '') : [];
  const floorSessions = [...(await readSessions(root, project.dir)), ...ground]
    .filter((session) => !cursor.settled.has(session.id))
    .map((session) => packetSession(root, session, machine));
  return { machine, cursor, ...markShared(tasks, floorSessions) };
}

function packetTaskFacts(dir: string, record: TaskRecord): Omit<PacketTask, 'sessions' | 'brief'> {
  return {
    dir,
    slug: record.slug,
    ...(record.purpose === undefined ? {} : { purpose: record.purpose }),
    ...(record.outcome === undefined ? {} : { outcome: record.outcome }),
    openedAt: record.openedAt,
    ...(record.closedAt === undefined ? {} : { closedAt: record.closedAt }),
    prs: record.prs,
  };
}

function packetSession(root: string, record: SessionRecord, machine: string): PacketSession {
  const successor = continuedBy(record);
  return {
    id: record.id,
    purpose: record.purpose,
    state: record.state,
    ...(record.machine === undefined ? {} : { machine: record.machine }),
    openedAt: record.openedAt,
    ...(record.closedAt === undefined ? {} : { closedAt: record.closedAt }),
    events: record.events ?? [],
    ...(record.continues === undefined ? {} : { continues: record.continues }),
    ...(successor === undefined ? {} : { continuedBy: successor }),
    history: historyOf(root, record, machine),
    ...earlierOf(root, record, machine),
  };
}

/** The histories of the runs a clear moved the session off, each looked up as the current one is. */
function earlierOf(
  root: string,
  record: SessionRecord,
  machine: string,
): Pick<PacketSession, 'earlier'> {
  const cleared = clearedEvents(record);
  if (cleared.length === 0) return {};
  return {
    earlier: cleared.map((event) => ({
      handle: event.handle,
      clearedAt: event.at,
      history: historyOf(root, { ...record, handle: event.handle }, machine),
    })),
  };
}

/**
 * Where a session's history stands here. `elsewhere` is answered from the
 * record alone — the session ran on another machine, so this one's filesystem
 * has nothing to say about it. `unlocatable` is a session with no handle, or
 * one no harness Ward has can resolve.
 */
function historyOf(root: string, record: SessionRecord, machine: string): PacketHistory {
  if (record.machine !== undefined && record.machine !== machine) return { standing: 'elsewhere' };
  const adapter = adapterForHandle(record.handle);
  const nativeId = adapter?.nativeId(record.handle ?? '') ?? null;
  if (adapter === null || nativeId === null) return { standing: 'unlocatable' };
  const cwd = resolve(root, record.workingDirectory);
  // A reader looks wherever the harness may have filed the run, and takes the
  // sub-agents' transcripts with it (design/0099-packet-history-lookup/); a
  // harness with no such lookup is asked where a resume would look.
  if (adapter.readableHistory !== undefined) {
    const readable = adapter.readableHistory(nativeId, cwd);
    if (readable === null) return { standing: 'gone' };
    return {
      standing: 'found',
      path: readable.run.path,
      bytes: readable.run.bytes,
      ...(readable.subagents.length === 0 ? {} : { subagents: readable.subagents }),
    };
  }
  const located = adapter.locate(nativeId, cwd);
  if (located.outcome !== 'found') return { standing: 'gone' };
  let bytes = 0;
  try {
    bytes = statSync(located.path).size;
  } catch {
    return { standing: 'gone' };
  }
  return { standing: 'found', path: located.path, bytes };
}

// -- recording --------------------------------------------------------------

export interface ReflectionRecordReport {
  readonly floor: number;
  readonly slug: string;
  /** This floor's Nth reflection. */
  readonly number: number;
  /**
   * `recorded` the first time; `replaced` when a summary was given and this
   * vehicle had already recorded one; `revised` when no summary was given and
   * the notes' revision was committed under the record as written;
   * `unchanged` when there was no revision to commit. `delivered` when the
   * reflection had landed and a delivery was added to its record on the main
   * line (design/0133-reflection-delivers-after-merge/); naming only tasks it
   * already lists there is `unchanged`.
   */
  readonly outcome: 'recorded' | 'replaced' | 'revised' | 'unchanged' | 'delivered';
  /** The stewardship task's address. */
  readonly task: string;
  /** The stewardship branch; for a landed reflection, the main line the commit is on. */
  readonly branch: string;
  /**
   * Present when the reflection had landed: the record was amended on the main
   * line, not on a branch, and `commit` is the main line's.
   */
  readonly landed?: true;
  /** Tasks named by `--delivers` that the record already listed, by address: nothing added for them. */
  readonly alreadyNamed?: readonly string[];
  /** The record's path, relative to the workspace (and to the worktree). */
  readonly path: string;
  /** The commit on the stewardship branch (short). */
  readonly commit: string;
  /** Closed tasks covered. */
  readonly tasks: number;
  /** Sessions in the window. */
  readonly sessions: number;
  /** Sessions whose history was not readable on this machine, by id. */
  readonly unread: readonly string[];
  /** The proposal files the commit carries beside the record. */
  readonly changed: readonly string[];
  /** The tasks the record names as its deliveries, each with where it stands. */
  readonly deliveries: readonly DeliveryStanding[];
  readonly remaining: readonly ReflectionAct[];
}

/**
 * Record a floor's reflection on its stewardship branch: write the reflection
 * record into the worktree, and commit it there together with the changes
 * the reflecting agent made to the floor's notes. One commit carries the
 * proposal and the cursor advance, so the merge lands both or neither.
 *
 * Run at the workspace root, like `ward workspace upgrade TASK`: it is the
 * enclosing workspace's act, writing into the candidate copy. The commit is
 * stewardship work on a branch, not a journal entry, which is why writing it
 * in a stewardship copy is the rule working rather than an exception to it
 * (intent/01-concepts/06-workspace-lifecycle.md, journal and stewardship).
 *
 * With no summary (`summaryInput` undefined) it revises instead
 * (design/0098-reflection-revision/): the vehicle must have recorded already,
 * its record stays exactly as written, and the notes' changes since are
 * checked against the same list and committed on the branch.
 *
 * A change outside the files a reflection may touch is refused before
 * anything is written, naming each path.
 */
export async function recordReflection(
  root: string,
  floor: number,
  summaryInput: string | undefined,
  declared: string | undefined,
  delivers: readonly string[] = [],
  now: Date = new Date(),
): Promise<ReflectionRecordReport> {
  refuseStewardshipCopy(root);
  const summary = summaryInput === undefined ? undefined : checkedSummary(summaryInput);
  const session = declared === undefined ? undefined : await recordedSession(root, declared);
  const project = await resolveProject(root, floor);

  return withStoreLock(root, `reflection record ${floor}`, async () => {
    const vehicle = await findOpenReflection(root, floor);
    // After the merge (design/0133-reflection-delivers-after-merge/): with no
    // summary and a delivery to name, a floor whose reflection is not open on
    // a branch — none open, or the open one already on the main line —
    // has the delivery added to its latest landed reflection, as a journal
    // commit. An open reflection not yet merged takes it on its branch below.
    if (summary === undefined && delivers.length > 0) {
      const landed = await readReflections(root, project.dir);
      if (vehicle === undefined || landed.some((found) => found.record.task === vehicle.task.dir)) {
        return await deliverToLanded(root, project, landed.at(-1), delivers);
      }
    }
    if (vehicle === undefined) {
      throw new WardError(
        `floor ${floor} has no open reflection — open one first: ward reflection open ${floor}`,
      );
    }
    const address = await resolvableAddress(root, vehicle.task);
    const worktree = vehicle.worktree;
    if (worktree === undefined || !existsSync(worktreeDir(root, worktree))) {
      throw new WardError(
        `the reflection task ${address} has no worktree on disk — re-establish it: ` +
          `ward reflection open ${floor}`,
      );
    }
    const copy = worktreeDir(root, worktree);
    const own = await ownRecord(copy, project.dir, vehicle.task.dir);
    if (summary === undefined && own === undefined && delivers.length > 0) {
      throw new WardError(
        `floor ${floor}'s reflection is open and not yet merged, so its deliveries are named on ` +
          `its branch, with its first recording, which needs the summary: ` +
          `ward reflection record ${floor} FILE --delivers ADDRESS — nothing was recorded`,
      );
    }
    if (summary === undefined && own === undefined) {
      throw new WardError(
        `floor ${floor}'s reflection has not been recorded yet — the first recording needs the ` +
          `summary: ward reflection record ${floor} FILE`,
      );
    }
    const last = (await readCursor(copy, project.dir)).last;
    const number = own?.record.number ?? (last?.record.number ?? 0) + 1;
    const type = reflectionRecordType(project.dir, number);

    const editable = editablePaths(project);
    const { changed, dirty } = branchProposal(root, worktree, type.relPath, editable, 'reflection');
    // The deliveries (design/0101-reflection-repository-deliveries/): what an
    // earlier recording of this vehicle named, and what this call adds. Read
    // from the workspace, where the tasks were opened after the copy was cut.
    const everyone = await readTasks(root);
    const before = own?.record.deliveries ?? [];
    const { added, alreadyNamed } = splitDeliveries(everyone, delivers, before);
    const deliveries = [...before, ...added.map((task) => ({ task: task.dir }))];
    const facts = {
      ...(alreadyNamed.length === 0 ? {} : { alreadyNamed }),
      floor,
      slug: project.record.slug,
      number,
      task: address,
      branch: worktree.branch,
      path: type.relPath,
      changed,
      deliveries: deliveries.map((delivery) => deliveryFacts(delivery.task, everyone)),
      remaining: afterRecording(worktree, address, editable, {
        revise: `ward reflection record ${floor}`,
        declined: 'the floor stays unreflected',
      }),
    };

    if (summary === undefined && own !== undefined) {
      // The revision: the record stands as written — the reading it describes
      // has not been done again — and only the notes move.
      // A delivery named now is the one thing a revision adds to the record:
      // it is work the review asked for, not a second reading.
      const recorded = own.record;
      const paths = [...dirty];
      if (added.length > 0) {
        const current = await readDocument(copy, type);
        await writeDocument(copy, type, {
          data: { ...current.data, deliveries },
          body: current.body,
        });
        paths.push(type.relPath);
      }
      const outcome = paths.length === 0 ? ('unchanged' as const) : ('revised' as const);
      if (paths.length > 0) {
        commitRecords(copy, `Revise reflection ${number} of floor ${floor}`, ...paths);
      }
      return {
        ...facts,
        outcome,
        commit: gitOrThrow(copy, 'rev-parse', '--short', 'HEAD').stdout.trim(),
        tasks: recorded.tasks.length,
        sessions: recorded.sessions.length,
        unread: recorded.sessions.filter((s) => s.history !== 'found').map((s) => s.id),
      };
    }

    // The window, read past the vehicle's own earlier record: re-recording
    // covers what the first recording did, not what it left.
    const window = await readWindow(root, copy, project, own?.path);
    const sessions = [...window.tasks.flatMap((task) => task.sessions), ...window.floorSessions];
    const previous = window.cursor.last;
    const record: ReflectionRecord = {
      type: 'reflection',
      floor,
      number,
      task: vehicle.task.dir,
      ...(session === undefined ? {} : { session }),
      machine: window.machine,
      ...(previous === undefined ? {} : { from: previous.record.through }),
      through: now.toISOString(),
      tasks: window.tasks.map((task) => ({
        dir: task.dir,
        ...(task.outcome === undefined ? {} : { outcome: task.outcome }),
        ...(task.closedAt === undefined ? {} : { closedAt: task.closedAt }),
      })),
      sessions: sessions.map((found) => ({
        id: found.id,
        state: found.state,
        history: found.history.standing,
      })),
      ...(deliveries.length === 0 ? {} : { deliveries }),
    };
    await writeDocument(copy, type, { data: record, body: summary ?? '' });
    commitRecords(copy, `Reflect on floor ${floor} (reflection ${number})`, type.relPath, ...dirty);
    return {
      ...facts,
      outcome: own === undefined ? ('recorded' as const) : ('replaced' as const),
      commit: gitOrThrow(copy, 'rev-parse', '--short', 'HEAD').stdout.trim(),
      tasks: record.tasks.length,
      sessions: record.sessions.length,
      unread: record.sessions.filter((s) => s.history !== 'found').map((s) => s.id),
    };
  });
}

/**
 * The tasks named by `--delivers`, each resolved and refused before anything
 * is written: it must name a task. The task may stand on any floor
 * (design/0116-cross-floor-deliveries/): a lesson belongs in a repository,
 * and the repository's work lives where its floor works on it, which for the
 * ground floor is never the ground floor. The record keeps the task's
 * directory, which names its floor, and a move, rename or renumber rewrites
 * it on every floor's reflections. An open task answers first, as
 * everywhere; a closed one answers while its room names it alone, so a
 * delivery that has already landed can still be named.
 */
function deliveryTasks(everyone: readonly FoundTask[], inputs: readonly string[]): FoundTask[] {
  const found = new Map<string, FoundTask>();
  for (const input of inputs) {
    const wanted = requireTaskAddress(input);
    const matches = everyone.filter((task) => addressMatches(task, wanted));
    let task: FoundTask | undefined;
    for (const pool of [
      matches.filter((candidate) => candidate.record.state !== 'closed'),
      matches.filter((candidate) => candidate.record.state === 'closed'),
    ]) {
      if (pool.length > 1) throw ambiguous(input, pool, everyone);
      task ??= pool[0];
      if (task !== undefined) break;
    }
    if (task === undefined) {
      throw new WardError(
        `--delivers ${input}: no task at ${spellAddress(wanted)} — nothing was recorded ` +
          '(see: ward task list)',
      );
    }
    found.set(task.dir, task);
  }
  return [...found.values()];
}

/**
 * The tasks `--delivers` names, resolved and refused as `deliveryTasks` does,
 * split into those the record does not list yet and, by address, those it
 * already does. The list is add-only: a repeat adds nothing and moves nothing.
 */
function splitDeliveries(
  everyone: readonly FoundTask[],
  inputs: readonly string[],
  before: readonly { readonly task: string }[],
): { added: FoundTask[]; alreadyNamed: string[] } {
  const named = deliveryTasks(everyone, inputs);
  const listed = (task: FoundTask): boolean =>
    before.some((delivery) => delivery.task === task.dir);
  return {
    added: named.filter((task) => !listed(task)),
    alreadyNamed: named.filter(listed).map((task) => distinctAddress(task, everyone)),
  };
}

/**
 * Add deliveries to a floor's latest landed reflection
 * (design/0133-reflection-delivers-after-merge/): a lesson often becomes a
 * repository task only after the reflection that found it has merged. The
 * record on the workspace's main line gains the tasks at the end of its
 * `deliveries`, in one journal commit, and nothing else of it changes. Naming
 * a task already listed adds nothing; with nothing to add, nothing is
 * committed. Called under the store lock.
 */
async function deliverToLanded(
  root: string,
  project: FoundProject,
  landed: FoundReflection | undefined,
  delivers: readonly string[],
): Promise<ReflectionRecordReport> {
  const floor = project.record.floor;
  if (landed === undefined) {
    throw new WardError(
      `floor ${floor} has no merged reflection to add a delivery to — a reflection names its ` +
        `deliveries when it is recorded (ward reflection open ${floor}); nothing was recorded`,
    );
  }
  const everyone = await readTasks(root);
  const recorded = landed.record;
  const before = recorded.deliveries ?? [];
  const { added, alreadyNamed } = splitDeliveries(everyone, delivers, before);
  const deliveries = [...before, ...added.map((task) => ({ task: task.dir }))];
  const type = reflectionRecordType(project.dir, recorded.number);
  if (added.length > 0) {
    const current = await readDocument(root, type);
    await writeDocument(root, type, { data: { ...current.data, deliveries }, body: current.body });
    commitRecords(
      root,
      `Name ${added.length === 1 ? 'a delivery' : `${added.length} deliveries`} of reflection ` +
        `${recorded.number} of floor ${floor}`,
      type.relPath,
    );
  }
  const vehicle = everyone.find((task) => task.dir === recorded.task);
  return {
    floor,
    slug: project.record.slug,
    number: recorded.number,
    outcome: added.length === 0 ? 'unchanged' : 'delivered',
    task: vehicle === undefined ? recorded.task : distinctAddress(vehicle, everyone),
    branch: resolveWorkspaceMainLine(root),
    landed: true,
    ...(alreadyNamed.length === 0 ? {} : { alreadyNamed }),
    path: type.relPath,
    commit: gitOrThrow(root, 'rev-parse', '--short', 'HEAD').stdout.trim(),
    tasks: recorded.tasks.length,
    sessions: recorded.sessions.length,
    unread: recorded.sessions.filter((s) => s.history !== 'found').map((s) => s.id),
    changed: [],
    deliveries: deliveries.map((delivery) => deliveryFacts(delivery.task, everyone)),
    remaining: [],
  };
}

/** One delivery as a report or a packet says it: the task, and where it stands now. */
export interface DeliveryStanding {
  /** The task's record directory, as recorded. */
  readonly task: string;
  /** Present while the directory names a task: its address, slug and state now. */
  readonly address?: string;
  readonly slug?: string;
  readonly state?: 'active' | 'paused' | 'closed';
  readonly outcome?: 'delivered' | 'abandoned';
  readonly repositories?: readonly string[];
  readonly prs?: readonly string[];
}

function deliveryFacts(dir: string, everyone: readonly FoundTask[]): DeliveryStanding {
  const task = everyone.find((candidate) => candidate.dir === dir);
  if (task === undefined) return { task: dir };
  return {
    task: dir,
    address: distinctAddress(task, everyone),
    slug: task.record.slug,
    state: task.record.state,
    ...(task.record.outcome === undefined ? {} : { outcome: task.record.outcome }),
    ...(task.record.repositories === undefined ? {} : { repositories: task.record.repositories }),
    prs: task.record.prs,
  };
}

/**
 * What a stewardship branch proposes beyond the main line, committed or not,
 * checked against the short list of files its act may change before a byte is
 * written: a reflection's, and a dream's (design/0114-dream/), which shares
 * the rule. `record` is the act's own record, which the verb writes. Returns
 * the listed files the branch changes, and those of them not yet committed.
 */
export function branchProposal(
  root: string,
  worktree: WorktreeRecord,
  record: string,
  editable: readonly string[],
  act: 'reflection' | 'dream',
): { changed: string[]; dirty: string[] } {
  const copy = worktreeDir(root, worktree);
  const mainLine = resolveWorkspaceMainLine(root);
  const base = gitOrThrow(copy, 'merge-base', mainLine, 'HEAD').stdout.trim();
  const touched = changedSince(copy, base);
  const foreign = touched.filter((path) => path !== record && !editable.includes(path));
  if (foreign.length > 0) {
    throw new WardError(
      `the ${act} branch changes ${foreign.join(', ')} — a ${act} may change only ` +
        `${spoken(editable)}; nothing was recorded. Take the other changes off the ` +
        `branch (in ${worktree.path}), or carry them in a task of their own`,
    );
  }
  return {
    changed: touched.filter((path) => editable.includes(path)),
    dirty: changedSince(copy, 'HEAD').filter((path) => editable.includes(path)),
  };
}

/**
 * A summary as given, trimmed, or a refusal saying what is wrong with it. A
 * dream's summary (design/0114-dream/) is held to the same bound, for the
 * same reason.
 */
export function checkedSummary(input: string, act: 'reflection' | 'dream' = 'reflection'): string {
  const summary = input.trim();
  if (summary === '') throw new WardError(`a ${act} needs a summary — the file is empty`);
  const size = Buffer.byteLength(summary, 'utf8');
  if (size > REFLECTION_SUMMARY_LIMIT) {
    throw new WardError(
      `the summary is ${size} bytes and a ${act}'s summary holds at most ` +
        `${REFLECTION_SUMMARY_LIMIT} — it is the distilled result, committed to the record; ` +
        'quote no transcript in it, and put durable facts in the notes instead',
    );
  }
  if (summary.startsWith('---\n')) {
    throw new WardError(
      'the file opens with front matter — pass the summary text alone; Ward writes the front matter',
    );
  }
  return summary;
}

/**
 * What is left once a reflection is on its branch. Review comes first, and a
 * review that asks for changes is answered on the branch: the notes edited in
 * the worktree, then `record` again with no summary (design/0098-reflection-revision/).
 * A dream's branch (design/0114-dream/) is left with the same acts: `revise`
 * is its own record verb, and `declined` says what an unmerged one leaves.
 */
export function afterRecording(
  worktree: WorktreeRecord,
  address: string,
  editable: readonly string[],
  act: { readonly revise: string; readonly declined: string },
): ReflectionAct[] {
  return [
    {
      step: 'review',
      detail: 'read the proposal before landing it',
      command: `ward workspace merge ${worktree.branch} --preview`,
    },
    {
      step: 'revise',
      detail:
        `answer the review on the branch: edit ${spoken(editable)} in ${worktree.path}, ` +
        'then record again with no FILE — the record stays as written and the revision is ' +
        'committed beside it',
      command: act.revise,
    },
    {
      step: 'merge',
      detail: "land it on the workspace's own main line — the gated act, and the human's",
      command: `ward workspace merge ${worktree.branch}`,
    },
    {
      step: 'close',
      detail: 'close the task once it has landed; the close verifies the branch reached main',
      command: `ward task close ${address}`,
    },
    {
      step: 'decline',
      detail: `or leave it unmerged: ${act.declined} and nothing else changes`,
      command: `ward task close ${address} --outcome abandoned`,
    },
  ];
}

/** A list as a sentence says it: `a`, `a and b`, `a, b and c`. */
export function spoken(items: readonly string[]): string {
  return items.length <= 2
    ? items.join(' and ')
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** The reflection this vehicle already recorded in its copy, if it has. */
async function ownRecord(
  copy: string,
  projectDir: string,
  taskDir: string,
): Promise<FoundReflection | undefined> {
  return (await readReflections(copy, projectDir)).find((found) => found.record.task === taskDir);
}

/**
 * Every path that differs from `base` in the worktree at `dir`: committed
 * since, staged, unstaged, or untracked. A rename counts as both its paths.
 */
export function changedSince(dir: string, base: string): string[] {
  const committed = gitOrThrow(dir, 'diff', '--name-only', '--no-renames', '-z', base, 'HEAD');
  const working = gitOrThrow(dir, 'status', '--porcelain', '--no-renames', '-z', '-uall');
  const paths = new Set<string>(committed.stdout.split('\0').filter((path) => path !== ''));
  for (const entry of working.stdout.split('\0')) {
    if (entry.length > 3) paths.add(entry.slice(3));
  }
  return [...paths].sort();
}

export async function recordedSession(root: string, id: string): Promise<string | undefined> {
  try {
    return (await findSession(root, id)).record.id;
  } catch (error) {
    if (error instanceof WardError) return undefined; // declared, but no session: no provenance
    throw error;
  }
}

// -- reflection due (design/0113-reflection-due/) ---------------------------

/**
 * A floor that is due a reflection, and why. The one answer `ward doctor`,
 * `ward status` and `ward task close` each word in their own way.
 */
export interface ReflectionDue {
  readonly floor: number;
  /** Closed tasks on the floor no landed reflection has covered. */
  readonly unreflected: number;
  /** The rules met: `tasks` (the count) and/or `days` (the oldest one's age). */
  readonly reasons: readonly DueReason[];
  /** The oldest uncovered task's recorded close, and whole days since it. */
  readonly oldestClosedAt?: string;
  readonly oldestDays?: number;
  /** The cadence the floor was judged by, each key with the level that set it. */
  readonly cadence: ReflectionCadence;
  readonly command: string;
}

/** The answer under the name the close report has always carried. */
export type ReflectionHint = ReflectionDue;

/**
 * Whether a floor is due a reflection, at `now`: THE one function every
 * surface asks. Nothing is due on a closed floor, on a floor whose cadence is
 * off, or while the floor's reflection is already open — the human has been
 * told, and the branch is the reminder. Otherwise the cadence's rule decides
 * (`judgeReflection`). `tasks` is the caller's own read of the workspace and
 * `context` its read of the workspace record, so a listing of every floor
 * reads each once.
 */
export async function reflectionDue(
  root: string,
  project: FoundProject,
  tasks: readonly FoundTask[],
  now: Date = new Date(),
  context?: CadenceContext,
): Promise<ReflectionDue | undefined> {
  if (project.record.state === 'closed') return undefined;
  const { level, workspace } = context ?? (await readCadenceContext(root));
  const cadence = resolveReflectionCadence(level, workspace, project.record.cadence?.reflection);
  if (cadenceOff(cadence)) return undefined;
  const uncovered = unreflected(project, tasks, await readCursor(root, project.dir));
  const verdict = judgeReflection(
    cadence,
    uncovered.map((task) =>
      task.record.closedAt === undefined ? {} : { closedAt: task.record.closedAt },
    ),
    now,
  );
  if (!verdict.due) return undefined;
  const floor = project.record.floor;
  if ((await findOpenReflection(root, floor, tasks)) !== undefined) return undefined;
  return {
    floor,
    unreflected: verdict.unreflected,
    reasons: verdict.reasons,
    ...(verdict.oldestClosedAt === undefined ? {} : { oldestClosedAt: verdict.oldestClosedAt }),
    ...(verdict.oldestDays === undefined ? {} : { oldestDays: verdict.oldestDays }),
    cadence,
    command: `ward reflection packet ${floor}`,
  };
}

/** Every floor due a reflection, lowest floor first — what doctor reports. */
export async function reflectionsDue(
  root: string,
  now: Date = new Date(),
): Promise<ReflectionDue[]> {
  const context = await readCadenceContext(root);
  const tasks = await readTasks(root);
  const due: ReflectionDue[] = [];
  for (const project of await readProjects(root)) {
    const found = await reflectionDue(root, project, tasks, now, context);
    if (found !== undefined) due.push(found);
  }
  return due;
}

/**
 * The one line `ward task close` adds when the closed task's floor is due a
 * reflection (`reflectionDue`). Never a prompt and never a gate.
 */
export async function reflectionHint(
  root: string,
  floor: number,
  now: Date = new Date(),
): Promise<ReflectionHint | undefined> {
  return reflectionDue(root, await resolveProject(root, floor), await readTasks(root), now);
}

/**
 * What makes a floor due, in words every surface shares: the count, and the
 * oldest one's age when the time rule is what fired.
 */
export function dueClause(due: ReflectionDue): string {
  const count = `${due.unreflected} closed task${due.unreflected === 1 ? '' : 's'}`;
  const age =
    due.reasons.includes('days') && due.oldestDays !== undefined
      ? `, the oldest closed ${due.oldestDays} day${due.oldestDays === 1 ? '' : 's'} ago`
      : '';
  return `${count} no reflection has covered${age}`;
}
