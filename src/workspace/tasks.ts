// The task lifecycle (design/0004-work-spine/): open → active, pause/resume,
// the PR-link set, and the close — outcome delivered|abandoned recorded at
// close, completion gated on the PR set resolved, teardown gated where it
// would destroy unmerged deliverable work (§18)
// (intent/01-concepts/03-work-lifecycle.md).
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import {
  type CloseCaller,
  type ClosingSession,
  endWorkingRuns,
  floorSessionsWorking,
  notIdleRefusal,
  planWorking,
} from '../agent/close-working.ts';
import { teardownSession } from '../agent/host.ts';
import { WardError } from '../errors.ts';
import { type ForgeProbe, type PrForgeState, prBelongsToRemote, probeForge } from '../forge/gh.ts';
import { clearRestartNotice } from '../global/restart-notice.ts';
import type { PlacementHost } from '../host/host.ts';
import { readDocument, readDocumentSync, writeDocument } from '../store/document.ts';
import { withStoreLock } from '../store/lock.ts';
import {
  type RepositoryRecord,
  repositoryRecordType,
  type SessionRecord,
  sessionRecordType,
  type TaskRecord,
  taskRecordType,
  type WorktreeRecord,
} from '../store/types.ts';
import { nextRoom, qualifiedAddress, ROOMS_PER_FLOOR, taskAddress, taskRoom } from './address.ts';
import { checkoutLabel, resolveCheckout, unboundMessage } from './checkouts.ts';
import {
  commandSucceeded,
  describeFailure,
  repositoryCommands,
  repositoryValues,
  runRepositoryCommand,
  shellWord,
} from './commands.ts';
import { editorRefreshDetail, refreshEditorWindows } from './editor.ts';
import { git } from './git.ts';
import { workspaceId } from './identity.ts';
import { type OccupiedPlace, occupantsOf, readProcessTable, shortCommand } from './occupants.ts';
import { taskContainer } from './projects.ts';
import { listRepositories, type RefreshReport, refreshRepositories } from './repos.ts';
import { commitRecords, type FoundTask, readTasks, requireSlug, resolveOpenTask } from './scan.ts';
import { readSessions, withEvent, writeSession } from './sessions.ts';
import { resolveWorkspaceMainLine } from './steward.ts';
import {
  absentBecause,
  readTaskWorktrees,
  registeredCheckouts,
  removeOutsideLink,
  standsOutside,
  workspaceWorktreeRecordPath,
  worktreeDir,
  worktreePlacement,
} from './worktrees.ts';

export interface OpenTaskOptions {
  /**
   * The floor the task opens on — REQUIRED since design/0041-ground-floor/:
   * every task lives on a floor, and a caller with nothing else to say passes
   * the ground floor (`requireGroundFloor`). It is the caller's to resolve, not
   * this module's to default, because the two callers resolve it differently:
   * the CLI weighs `--project` against repository affinity first, and the
   * derived stewardship task always takes the ground floor.
   */
  readonly floor: number;
  readonly purpose?: string;
  /**
   * The registered repositories this task touches
   * (design/0037-repo-floor-affinity/). Recorded on the task, and — when no
   * floor was named — what the floor was derived from. Validated by the
   * caller: the CLI refuses an unregistered name before anything is written.
   */
  readonly repositories?: readonly string[];
  /**
   * The stewardship act this task carries, when Ward derived the task itself
   * (design/0030-upgrade-self-service/). Never set from the CLI's `task open`:
   * the marker means "Ward built this vehicle", and only Ward's own derivation
   * may say so.
   */
  readonly stewardship?: 'upgrade' | 'reflection' | 'dream';
  /** The floor a reflection task reflects on (design/0069-floor-reflection/). */
  readonly reflects?: number;
  /** The one floor a dream task tidies, when it was opened focused (design/0114-dream/). */
  readonly focus?: number;
}

export async function openTask(
  root: string,
  slugInput: string,
  options: OpenTaskOptions,
): Promise<FoundTask> {
  const slug = requireSlug(slugInput);
  // The code-allocation scan through the commit is the serialized critical
  // section (§17): two concurrent opens must not both read the same free
  // code, and their commits must not race (design/0013-telemetry-and-serialized-writes/).
  return withStoreLock(root, `task open ${slug}`, async () => {
    const task = await writeOpenedTask(root, slug, options);
    commitRecords(root, `Open task ${slug} (${taskAddress(task)})`, task.dir);
    return task;
  });
}

/**
 * Allocate a room and write the task record, without the commit: the caller
 * holds the store lock and commits what it wrote. `ward task open` commits
 * the record alone; a hand-off (design/0067-floor-dispatch/) commits it with
 * its brief and its hand-off record, so no commit holds one without the others.
 */
export async function writeOpenedTask(
  root: string,
  slug: string,
  options: OpenTaskOptions,
): Promise<FoundTask> {
  const container = await taskContainer(root, options.floor);
  const room = await allocateRoom(root, container, slug);
  if (room === 0) {
    throw new WardError(
      `floor ${options.floor} has no free room — every one of the ` +
        `${ROOMS_PER_FLOOR} rooms is held by an open task; close or pause one first`,
    );
  }
  const code = `t${room}`;
  const dir = `${container}/${code}-${slug}`;
  const record: TaskRecord = {
    type: 'task',
    code,
    slug,
    state: 'active',
    floor: options.floor,
    ...(options.purpose === undefined ? {} : { purpose: options.purpose }),
    ...(options.stewardship === undefined ? {} : { stewardship: options.stewardship }),
    ...(options.reflects === undefined ? {} : { reflects: options.reflects }),
    ...(options.focus === undefined ? {} : { focus: options.focus }),
    ...(options.repositories === undefined || options.repositories.length === 0
      ? {}
      : { repositories: [...options.repositories] }),
    prs: [],
    openedAt: new Date().toISOString(),
  };
  const address = taskAddress({ dir, record });
  await writeDocument(root, taskRecordType(dir), {
    data: record,
    body:
      `The \`${slug}\` task, addressed \`${address}\` while open — room \`${code}\` on ` +
      `floor ${options.floor}. ` +
      'Its worktree and session records nest beside this document; its status is stored here, ' +
      'at the leaf.',
  });
  return { dir, record };
}

/**
 * The next room in a container's sequence for a task of `slug` — 0 when every
 * room is held. Shared by an open and by a task moved onto a floor
 * (design/0082-task-move/), so a task arriving on a floor takes its room by
 * the same rule as one opened there.
 *
 * Rooms run as a per-container sequence in opening order
 * (design/0036-floor-addressed-tasks/): every floor has its own, and so does
 * the legacy bare pool, which is read but never written again
 * (design/0041-ground-floor/). The cursor is the container's most recently
 * opened task — open or closed, because the sequence is about the order rooms
 * were HANDED OUT, not about what is in flight — and it is read from the
 * records, never stored (§17).
 */
export async function allocateRoom(root: string, container: string, slug: string): Promise<number> {
  const own = (await readTasks(root)).filter((task) => task.dir.startsWith(`${container}/`));
  const cursor = mostRecentRoom(own);
  return nextRoom(
    {
      ...(cursor === undefined ? {} : { mostRecentRoom: cursor }),
      occupied: own
        .filter((task) => task.record.state !== 'closed')
        .flatMap((task) => taskRoom(task) ?? []),
    },
    // A closed task's records SURVIVE at `<code>-<slug>/`, so a free room
    // can still name a directory that is occupied, and writing there would
    // overwrite a closed task's record with a new one (§17, and the record
    // is the truth, §16). Only ever reachable when the same slug comes round
    // again, which is exactly what a DERIVED slug does
    // (design/0030-upgrade-self-service/).
    (candidate) => existsSync(join(root, `${container}/t${candidate}-${slug}`)),
  );
}

/**
 * The room the container handed out most recently, by `openedAt` across every
 * record it holds — the cursor the next room follows. Undefined for an empty
 * container, where the sequence starts at room 1.
 */
function mostRecentRoom(tasks: readonly FoundTask[]): number | undefined {
  let latest: FoundTask | undefined;
  for (const task of tasks) {
    if (taskRoom(task) === undefined) continue;
    if (latest === undefined || task.record.openedAt > latest.record.openedAt) latest = task;
  }
  return latest === undefined ? undefined : taskRoom(latest);
}

export async function setTaskState(
  root: string,
  code: string,
  state: 'active' | 'paused',
): Promise<FoundTask> {
  const verb = state === 'paused' ? 'pause' : 'resume';
  return withStoreLock(root, `task ${verb} ${code}`, async () => {
    const task = await resolveOpenTask(root, code);
    if (task.record.state === state) return task;
    const record: TaskRecord = { ...task.record, state };
    await writeTask(root, task.dir, record);
    const verbed = state === 'paused' ? 'Pause' : 'Resume';
    commitRecords(root, `${verbed} task ${taskAddress(task)}`, task.dir);
    return { dir: task.dir, record };
  });
}

export async function addTaskPr(root: string, code: string, url: string): Promise<FoundTask> {
  return withStoreLock(root, `task pr ${code}`, async () => {
    const task = await resolveOpenTask(root, code);
    if (task.record.prs.includes(url)) return task;
    const record: TaskRecord = { ...task.record, prs: [...task.record.prs, url] };
    await writeTask(root, task.dir, record);
    commitRecords(root, `Link PR to task ${taskAddress(task)}`, task.dir);
    return { dir: task.dir, record };
  });
}

/**
 * Take a pull request out of a task's PR set (design/0046-task-pr-unlink/).
 * The set is what the close reads to decide delivered or abandoned, so a PR
 * withdrawn from the work — closed on purpose, superseded by another — must be
 * removable, or a task that delivered through its other PRs can only close as
 * abandoned, a false outcome on a terminal record. The commit is the trail:
 * the journal says the PR was linked and later unlinked, and when.
 */
export async function removeTaskPr(root: string, code: string, url: string): Promise<FoundTask> {
  return withStoreLock(root, `task pr --unlink ${code}`, async () => {
    const task = await resolveOpenTask(root, code);
    if (!task.record.prs.includes(url)) {
      const set = task.record.prs.length === 0 ? 'none linked' : task.record.prs.join(', ');
      throw new WardError(
        `${taskAddress(task)} has no linked PR ${url} — its PR set: ${set} (see: ward task show ${taskAddress(task)})`,
      );
    }
    const record: TaskRecord = { ...task.record, prs: task.record.prs.filter((pr) => pr !== url) };
    await writeTask(root, task.dir, record);
    commitRecords(root, `Unlink PR from task ${taskAddress(task)}`, task.dir);
    return { dir: task.dir, record };
  });
}

// -- close ----------------------------------------------------------------

export type Outcome = 'delivered' | 'abandoned';

export interface CloseStep {
  readonly step: string;
  readonly detail: string;
}

/** One session a task's close closed. */
export interface ClosedSession {
  readonly id: string;
  readonly scope: 'task' | 'project';
  /**
   * The one command that picks its conversation up again — present on a
   * floor session the close closed (design/0129-task-close-closes-floor-sessions/).
   */
  readonly resume?: string;
}

export interface CloseReport {
  readonly task: FoundTask;
  readonly outcome: Outcome;
  readonly steps: readonly CloseStep[];
  /** Every session the close closed: the task's own, then the floor's working it. */
  readonly sessions: readonly ClosedSession[];
}

export interface CloseOptions {
  /** A host to use instead of the real one of its kind (the tests' fake). */
  readonly host?: PlacementHost;
  readonly env?: Record<string, string | undefined>;
  /**
   * `--assume-idle` (design/0129-task-close-closes-floor-sessions/): the
   * operator's word that each floor session's run the close would end sits
   * idle, where Ward cannot read it.
   */
  readonly assumeIdle?: boolean;
  /** Who is asking — a floor session's own run is never ended under it. */
  readonly caller?: CloseCaller;
}

export async function closeTask(
  root: string,
  code: string,
  outcome: Outcome,
  options: CloseOptions = {},
): Promise<CloseReport> {
  const { host } = options;
  const env = options.env ?? process.env;
  const task = await resolveOpenTask(root, code);
  const steps: CloseStep[] = [];

  // Every gate is checked before anything mutates: a refused close must
  // leave the task exactly as it found it, or retrying it closes less than
  // the first attempt did (§6 — the only safe operation repeats cleanly).
  // The gates run outside the store lock — they are read-only and may wait
  // on the forge — so the lock covers only the brief mutate-and-commit span.
  steps.push(...(await resolvePrSet(root, task, outcome)));
  const worktrees = await readTaskWorktrees(root, task.dir);
  for (const worktree of worktrees) {
    validateTeardown(root, task.record, worktree, outcome);
  }
  // Nothing may be running in a worktree the close would remove, whatever
  // the outcome (design/0126-close-refuses-running-process/).
  const occupancy = refuseOccupiedWorktrees(root, task, worktrees);
  if (occupancy !== undefined) steps.push(occupancy);
  // The local delivered-close gate (design/0019-stewardship-worktrees/): a
  // workspace-anchored worktree has no forge and no PR — its delivery claim
  // is verified against the workspace repository's own history, before any
  // teardown, exactly as 0012 verifies a merged PR against the main line.
  if (outcome === 'delivered') {
    for (const worktree of worktrees) {
      if (worktree.source === 'workspace') {
        steps.push(verifyWorkspaceReachability(root, task.dir, worktree));
      }
    }
  }

  const closedSessions: ClosedSession[] = [];
  const record = await withStoreLock(root, `task close ${code}`, async () => {
    // Re-resolve under the lock: a concurrent close of the same code loses
    // here with the legible "no open task" refusal instead of half-applying.
    await resolveOpenTask(root, code);

    // The floor sessions working the task (design/0129-task-close-closes-floor-sessions/):
    // read under the lock, every one refused or none, and each idle run ended
    // at its prompt before the first write — a draft found as its exit line
    // is typed still refuses with the record untouched.
    const plan = await planWorking(root, await floorSessionsWorking(root, task), options);
    if (plan.refused.length > 0) throw notIdleRefusal(task, plan.refused);
    await endWorkingRuns(root, task, plan.closing, options);

    const sessions = await readSessions(root, task.dir);
    const open = sessions.filter((session) => session.state === 'open');
    const swept: SessionRecord[] = [];
    for (const session of open) {
      const closedAt = new Date().toISOString();
      // The cascade closes like `session close` does, event and all: a session
      // swept up by its task's close is still a session that closed, and the
      // trail must say so (design/0029-launched-sessions/).
      const closed: SessionRecord = withEvent(
        { ...session, state: 'closed', closedAt },
        { event: 'closed', at: closedAt },
      );
      await writeDocument(root, sessionRecordType(task.dir, session.id), {
        data: closed,
        body: `Session \`${session.id}\` of task \`${task.record.code}\`.`,
      });
      swept.push(closed);
    }
    const floorClosed = await closeWorkingRecords(root, task, plan.closing);
    steps.push({ step: 'sessions', detail: sessionsDetail(open, plan.closing) });

    for (const worktree of worktrees) {
      steps.push(await removeWorktree(root, task, worktree, outcome));
    }
    if (worktrees.length === 0) steps.push({ step: 'worktrees', detail: 'none to tear down' });

    const closedRecord: TaskRecord = {
      ...task.record,
      state: 'closed',
      outcome,
      closedAt: new Date().toISOString(),
    };
    await writeTask(root, task.dir, closedRecord);
    commitRecords(
      root,
      `Close task ${taskAddress(task)} (${outcome})`,
      task.dir,
      ...floorClosed.map((closed) => sessionRecordType(closed.scopeDir, closed.record.id).relPath),
    );
    steps.push({ step: 'record', detail: `closed with outcome ${outcome}` });
    // An editor window on the floor loses the task's folders, and the task's
    // own window goes (design/0141-edit-at-a-scope/).
    const windows = await refreshEditorWindows(root);
    if (windows.written.length + windows.removed.length > 0) {
      steps.push({ step: 'editor windows', detail: editorRefreshDetail(windows) });
    }
    // A swept session whose latest run was placed in a detached host has its
    // own window ended, as `session close` would — record first, window second
    // (design/0031-detached-session-hosting/).
    for (const closed of [
      ...swept.map((record) => ({ scopeDir: task.dir, record })),
      ...floorClosed,
    ]) {
      const teardown = await teardownSession(root, closed, env, host);
      if (teardown !== undefined) {
        steps.push({ step: 'live windows', detail: `${closed.record.id}: ${teardown.detail}` });
      }
    }
    if (floorClosed.length > 0) {
      // A closed session has no run left to restart (design/0091-session-restart/).
      const workspace = await workspaceId(root);
      for (const closed of floorClosed) clearRestartNotice(workspace, closed.record.id);
    }
    closedSessions.push(
      ...swept.map((closed) => ({ id: closed.id, scope: 'task' as const })),
      ...floorClosed.map((closed) => ({
        id: closed.record.id,
        scope: 'project' as const,
        ...(closed.record.handle === undefined
          ? {}
          : { resume: `ward session resume ${closed.record.id}` }),
      })),
    );
    return closedRecord;
  });

  for (const worktree of worktrees) {
    // The workspace's own repository has no canonical checkout to refresh —
    // the root already is its current main line.
    if (worktree.repo === undefined) continue;
    await refreshRepositories(root, worktree.repo).catch(() => undefined);
  }

  return { task: { dir: task.dir, record }, outcome, steps, sessions: closedSessions };
}

// -- what an abandoned close would discard (design/0138-floor-close/) --------

/**
 * Why closing this open task as abandoned would discard work nobody has
 * looked at, each as one clause — empty when it would lose nothing. A floor's
 * close asked to abandon its open tasks (`ward project close --abandon-tasks`)
 * reads this for every task before it closes any, and refuses the tasks it
 * names rather than discarding their work: authority to set a floor's work
 * aside is not authority to destroy it (§18). The clauses are the gates a
 * delivered close holds and an abandoned close lifts — a pull request still
 * open, a tree with uncommitted changes, commits that never reached a pull
 * request — plus the forge that cannot say, and a process standing in a
 * worktree the close would remove.
 */
export async function abandonGuards(
  root: string,
  task: FoundTask,
  probe?: ForgeProbe,
): Promise<string[]> {
  const reasons: string[] = [];
  const { prs } = task.record;
  if (prs.length > 0) {
    const forge = probe ?? (await probeForge(prs));
    const states = prs.map((url) => (forge.live ? forge.states.get(url) : undefined));
    for (const [index, url] of prs.entries()) {
      const state = states[index]?.state ?? 'unknown';
      if (state === 'open') reasons.push(`its pull request ${url} is still open`);
      if (state === 'unknown')
        reasons.push(`could not read its pull request ${url} from the forge`);
    }
  }
  const worktrees = await readTaskWorktrees(root, task.dir);
  for (const worktree of worktrees) {
    const absolute = worktreeDir(root, worktree);
    if (!existsSync(absolute)) continue;
    const status = git(absolute, 'status', '--porcelain');
    if (status.exitCode !== 0) {
      reasons.push(`could not read ${worktree.path} with git`);
      continue;
    }
    if (status.stdout.trim() !== '') {
      reasons.push(`${worktree.path} has uncommitted changes`);
      continue;
    }
    if (prs.length === 0 && unproposed(root, worktree)) {
      reasons.push(`${worktree.path} holds commits that never reached a pull request`);
    }
  }
  const places: OccupiedPlace[] = worktrees
    .map((worktree) => ({ label: worktree.path, path: worktreeDir(root, worktree) }))
    .filter((place) => existsSync(place.path));
  if (places.length > 0) {
    const table = readProcessTable(process.env);
    if (!('unavailable' in table)) {
      for (const p of occupantsOf(table, places, process.pid).running) {
        reasons.push(`pid ${p.pid} (${shortCommand(p.command)}) is running in ${p.place}`);
      }
    }
  }
  return reasons;
}

/**
 * Whether a worktree's branch holds commits its main line lacks: the
 * registered repository's, read as `aheadOfMain` reads it, or — for a
 * worktree of the workspace's own repository — the workspace's recorded main
 * line in its own history.
 */
function unproposed(root: string, worktree: WorktreeRecord): boolean {
  if (worktree.repo !== undefined) return aheadOfMain(root, worktree.repo, worktree.branch);
  const count = git(
    root,
    'rev-list',
    '--count',
    `${resolveWorkspaceMainLine(root)}..${worktree.branch}`,
  );
  return count.exitCode === 0 && Number.parseInt(count.stdout.trim(), 10) > 0;
}

/**
 * Close the records of the floor sessions working the task, each with a
 * `closed` event naming the task (design/0129-task-close-closes-floor-sessions/):
 * the mark `ward session resume` reads to pick the conversation up. No commit:
 * the task's close commits them with its own record.
 */
async function closeWorkingRecords(
  root: string,
  task: FoundTask,
  closing: readonly ClosingSession[],
): Promise<{ scopeDir: string; record: SessionRecord }[]> {
  const closed: { scopeDir: string; record: SessionRecord }[] = [];
  for (const { listing } of closing) {
    const closedAt = new Date().toISOString();
    const record = withEvent(
      { ...listing.record, state: 'closed', closedAt },
      { event: 'closed', at: closedAt, task: qualifiedAddress(task) },
    );
    await writeSession(root, listing.scopeDir, record);
    closed.push({ scopeDir: listing.scopeDir, record });
  }
  return closed;
}

/** The `sessions` step: the task's own closed, then the floor's working it and how each ran. */
function sessionsDetail(own: readonly SessionRecord[], floor: readonly ClosingSession[]): string {
  if (own.length === 0 && floor.length === 0) return 'none open';
  const parts: string[] = [];
  if (own.length > 0) parts.push(`closed ${own.map((s) => s.id).join(', ')}`);
  if (floor.length > 0) {
    const each = floor.map((one) => `${one.listing.record.id} (${endingClause(one)})`);
    parts.push(
      `closed the floor session${floor.length === 1 ? '' : 's'} working it: ${each.join(', ')}`,
    );
  }
  return parts.join('; ');
}

function endingClause(one: ClosingSession): string {
  switch (one.ending) {
    case 'exit':
      return `${one.detail}; its run exited at its prompt`;
    case 'window':
      return `${one.detail}; its window ended`;
    case 'none':
      return one.detail;
  }
}

/**
 * Completion requires the PR set resolved (every PR merged for a delivered
 * close). The forge is asked through the same probe status reads
 * (design/0009-live-forge-state/); when it cannot answer — for the whole set
 * or any one PR — the human's stated outcome is trusted and the trust is
 * reported. A delivered close then verifies each merged PR actually reached
 * the main line (design/0012-close-gate-reachability/): on a forge, "merged"
 * means merged into the PR's base, and a base that never reached the main
 * line strands the work — the one place that difference destroys a
 * deliverable is exactly here, where the answer decides teardown.
 */
async function resolvePrSet(root: string, task: FoundTask, outcome: Outcome): Promise<CloseStep[]> {
  const { record } = task;
  const step = 'pr set';
  if (record.prs.length === 0) return [{ step, detail: 'no linked PRs' }];
  const probe = await probeForge(record.prs);
  if (!probe.live) {
    return [{ step, detail: `forge unavailable — trusting the stated outcome '${outcome}'` }];
  }
  const states = record.prs.map(
    (url) => probe.states.get(url) ?? { url, state: 'unknown' as const },
  );
  if (states.some((pr) => pr.state === 'unknown')) {
    return [{ step, detail: `could not read every PR — trusting the stated outcome '${outcome}'` }];
  }
  if (states.some((pr) => pr.state === 'open')) {
    throw new WardError(
      'a linked PR is still open — merge or close it first, or pause the task instead',
    );
  }
  if (outcome === 'delivered' && states.some((pr) => pr.state !== 'merged')) {
    throw new WardError(
      'a linked PR was closed without merging — a delivered close requires every PR merged; ' +
        'use --outcome abandoned if this work is being set aside',
    );
  }
  const resolved = { step, detail: `resolved (${states.map((pr) => pr.state).join(', ')})` };
  if (outcome !== 'delivered') return [resolved];
  return [resolved, ...(await verifyMainLine(root, taskAddress(task), states))];
}

// -- main-line reachability (design/0012-close-gate-reachability/) ---------

const TRUST = "trusting the stated outcome 'delivered'";

/**
 * One step per merged PR: verify its merge commit is reachable from
 * origin/<mainLine> in the repository's canonical checkout. The precise
 * question is affordable here — the close is a low-frequency gated act whose
 * answer changes what happens next (§20) — and every unanswerable case
 * degrades honestly: the stated outcome is trusted and the trust is named,
 * the same posture as an unavailable forge. Only a *fresh* "not reachable"
 * refuses, because that is the one answer proven against the current main
 * line rather than assumed.
 */
async function verifyMainLine(
  root: string,
  address: string,
  prs: readonly PrForgeState[],
): Promise<CloseStep[]> {
  const repositories = await listRepositories(root);
  const refreshed = new Map<string, RefreshReport>();
  const steps: CloseStep[] = [];
  for (const pr of prs) {
    steps.push(await verifyReachability(root, address, pr, repositories, refreshed));
  }
  return steps;
}

async function verifyReachability(
  root: string,
  address: string,
  pr: PrForgeState,
  repositories: readonly RepositoryRecord[],
  refreshed: Map<string, RefreshReport>,
): Promise<CloseStep> {
  const step = 'reachability';
  if (pr.mergeCommit === undefined) {
    return {
      step,
      detail: `${pr.url} — the forge reports no merge commit; cannot verify it reached the main line — ${TRUST}`,
    };
  }
  const repo = repositories.find((candidate) => prBelongsToRemote(pr.url, candidate.remote));
  if (repo === undefined) {
    return {
      step,
      detail: `${pr.url} — no registered repository matches its remote; cannot verify it reached the main line — ${TRUST}`,
    };
  }
  // Freshness first: against a stale origin/<mainLine> a landed merge reads
  // as unreachable, so the canonical checkout refreshes through the same
  // machinery worktree create and rebase use (design/0011-worktree-rebase/),
  // once per repository per close.
  const refresh = await refreshOnce(root, repo.name, refreshed);
  const fresh = refresh.outcome === 'refreshed' || refresh.outcome === 'current';
  const target = `origin/${repo.mainLine}`;
  const canonical = resolveCheckout(root, repo.name).path;
  const reachable =
    canonical !== undefined &&
    existsSync(canonical) &&
    git(canonical, 'merge-base', '--is-ancestor', pr.mergeCommit, target).exitCode === 0;
  const short = pr.mergeCommit.slice(0, 7);
  if (reachable) {
    // Sound even when the refresh failed: the main line only gains history,
    // so an ancestor of the last-fetched tip is an ancestor of the current one.
    return { step, detail: `${pr.url} — merge commit ${short} reaches ${target} in ${repo.name}` };
  }
  if (!fresh) {
    // "Not reachable from a tip we could not refresh" proves nothing — an
    // honest "cannot verify" beats a false "unreachable" (§20).
    return {
      step,
      detail: `${pr.url} — cannot refresh ${checkoutLabel(root, repo.name)} (${refresh.detail}); reachability unverifiable — ${TRUST}`,
    };
  }
  // The remedy never says "merge the branch that received it": that branch
  // is only known to be ahead of where it forked, and one that fell behind
  // the main line would revert later work if merged
  // (design/0111-close-refusal-safe-remedy/).
  throw new WardError(
    `${pr.url} is merged, but its merge commit ${short} is not reachable from ${target} in ` +
      `${checkoutLabel(root, repo.name)} — it merged into a base branch that never reached the main line, so a ` +
      `delivered close would tear down the worktree and strand the work. If another PR already ` +
      `landed this work on ${repo.mainLine}, take this one out of the set: ` +
      `ward task pr --unlink ${address} ${pr.url}. Otherwise re-land it first: cherry-pick its ` +
      `commits onto a new branch cut from ${target}, open that PR, link it, and close once it ` +
      `merges. Do not merge the branch it landed on into ${repo.mainLine}: that branch can be ` +
      `behind ${repo.mainLine}, and merging it would revert later work.`,
  );
}

async function refreshOnce(
  root: string,
  name: string,
  cache: Map<string, RefreshReport>,
): Promise<RefreshReport> {
  const cached = cache.get(name);
  if (cached !== undefined) return cached;
  let report: RefreshReport;
  try {
    report = (await refreshRepositories(root, name))[0] ?? {
      name,
      outcome: 'failed',
      detail: 'refresh produced no report',
    };
  } catch (error) {
    report = { name, outcome: 'failed', detail: (error as Error).message };
  }
  cache.set(name, report);
  return report;
}

// -- workspace-anchored reachability (design/0019-stewardship-worktrees/) --

/**
 * The delivered close of a stewardship worktree asserts what every delivered
 * close asserts — the work reached the main line — and verifies it against
 * the workspace repository's own history rather than any forge's word
 * (intent/01-concepts/06-workspace-lifecycle.md, completion verified on the
 * workspace's own main line). Unlike the forge path there is no trust to
 * degrade to: the repository is the workspace itself, always local, so the
 * question is always answerable — a tip that has not reached the main line
 * refuses, before any teardown, with the landing verb as the remedy.
 */
function verifyWorkspaceReachability(
  root: string,
  taskDir: string,
  worktree: WorktreeRecord,
): CloseStep {
  const step = 'reachability';
  // Resolved through the recorded name (0020): a drifted root must not make
  // "reached the main line" mean "reached whatever branch the root is on".
  const mainLine = resolveWorkspaceMainLine(root);
  const branchRef = git(root, 'rev-parse', '--verify', '--quiet', `refs/heads/${worktree.branch}`);
  let tip: string;
  if (branchRef.exitCode === 0) {
    tip = branchRef.stdout.trim();
  } else if (existsSync(worktreeDir(root, worktree))) {
    // The branch ref is gone but the worktree still stands (a detached copy):
    // what teardown would destroy is its HEAD, so that is what must be proven.
    tip = git(worktreeDir(root, worktree), 'rev-parse', 'HEAD').stdout.trim();
  } else {
    return {
      step,
      detail:
        `branch '${worktree.branch}' no longer exists and ${worktree.path} is gone — ` +
        'nothing left to verify',
    };
  }
  const short = tip.slice(0, 7);
  // Reaching the main line is not delivering: a branch that never took a
  // commit reaches it from the moment it is cut
  // (design/0097-empty-stewardship-close/).
  if (carriedNothing(root, mainLine, tip, workspaceWorktreeRecordPath(taskDir, worktree.branch))) {
    throw new WardError(
      `branch '${worktree.branch}' holds no commit of its own — its tip ${short} is a commit ` +
        `${mainLine} already had when ${worktree.path} was made, so nothing was proposed and ` +
        'there is nothing to deliver. Do the work on the branch and land it first, or close ' +
        'with --outcome abandoned.',
    );
  }
  if (git(root, 'merge-base', '--is-ancestor', tip, mainLine).exitCode === 0) {
    return {
      step,
      detail:
        `branch '${worktree.branch}' (tip ${short}) reaches ${mainLine} ` +
        "in the workspace's own history",
    };
  }
  throw new WardError(
    `branch '${worktree.branch}' has not reached the workspace's main line — its tip ${short} ` +
      `is not an ancestor of ${mainLine}, so a delivered close would tear down ` +
      `${worktree.path} and strand the work. Land it first: ward workspace merge ` +
      `${worktree.branch} — or close with --outcome abandoned to discard it.`,
  );
}

/**
 * Whether a workspace worktree's branch took no commit of its own: its tip is
 * an ancestor of the commit that recorded the worktree on the main line, and
 * stands on that line's first-parent chain. The first test says nothing was
 * committed after the branch was cut; the second keeps a delivered branch out
 * of it when its record was written again later (a task moved after its work
 * landed), because `ward workspace merge` lands a branch with `--no-ff`, so
 * its commits are never first parents of the main line. When the recording
 * commit cannot be found, the answer is no: an unproven "empty" must not turn
 * a delivered close into a refusal.
 */
function carriedNothing(root: string, mainLine: string, tip: string, recordPath: string): boolean {
  const recorded = git(
    root,
    'log',
    '-1',
    '--format=%H',
    '--diff-filter=A',
    mainLine,
    '--',
    recordPath,
  );
  const commit = recorded.stdout.trim();
  if (recorded.exitCode !== 0 || commit === '') return false;
  if (git(root, 'merge-base', '--is-ancestor', tip, commit).exitCode !== 0) return false;
  const chain = git(root, 'rev-list', '--first-parent', commit);
  return chain.exitCode === 0 && chain.stdout.split('\n').includes(tip);
}

/**
 * The §18 gate, checked before anything mutates: a dirty tree or, for a task
 * with no PR record, a branch ahead of the main line refuses a delivered
 * close — `--outcome abandoned` is the explicit authority that forces it.
 */
function validateTeardown(
  root: string,
  task: TaskRecord,
  worktree: WorktreeRecord,
  outcome: Outcome,
): void {
  if (outcome !== 'delivered') return;
  const absolute = worktreeDir(root, worktree);
  if (!existsSync(absolute)) return;
  if (git(absolute, 'status', '--porcelain').stdout.trim() !== '') {
    throw new WardError(
      `${worktree.path} has uncommitted changes — commit or discard them, ` +
        'or close with --outcome abandoned to discard the worktree',
    );
  }
  // A workspace-anchored worktree's delivery question is owned by the
  // reachability gate (verifyWorkspaceReachability) — stronger than the
  // ahead-of-main heuristic, and never forge-shaped.
  if (worktree.repo === undefined) return;
  if (task.prs.length === 0 && aheadOfMain(root, worktree.repo, worktree.branch)) {
    throw new WardError(
      `${worktree.path} holds commits that never reached a PR — open one and link it ` +
        '(ward task pr), or close with --outcome abandoned to discard them',
    );
  }
}

/**
 * Refuse the close while a process stands in a worktree it would remove
 * (design/0126-close-refuses-running-process/): removed under a running gate
 * or build, the worktree's files vanish mid-run and the run fails for reasons
 * that are not its own. Ward never stops the process; the refusal names each
 * one so the caller can wait for it or stop it. The caller's own shell and
 * its ancestors are left standing, and said. When the machine's processes
 * cannot be read the close proceeds and says so — degrading honestly (§20)
 * rather than refusing every close on a machine that cannot answer.
 */
function refuseOccupiedWorktrees(
  root: string,
  task: FoundTask,
  worktrees: readonly WorktreeRecord[],
): CloseStep | undefined {
  const places: OccupiedPlace[] = worktrees
    .map((worktree) => ({ label: worktree.path, path: worktreeDir(root, worktree) }))
    .filter((place) => existsSync(place.path));
  if (places.length === 0) return undefined;
  const step = 'processes';
  const table = readProcessTable(process.env);
  if ('unavailable' in table) {
    return { step, detail: `could not check for running processes — ${table.unavailable}` };
  }
  const { running, own } = occupantsOf(table, places, process.pid);
  if (running.length > 0) {
    const address = taskAddress(task);
    const lines = running.map(
      (p) => `  pid ${p.pid}  ${shortCommand(p.command)}  (in ${p.place}, by ${p.by})`,
    );
    const count = running.length === 1 ? 'a process is' : `${running.length} processes are`;
    throw new WardError(
      `cannot close ${address}: ${count} running in a worktree the close would remove —\n` +
        `${lines.join('\n')}\n` +
        `wait for ${running.length === 1 ? 'it' : 'them'} to finish or stop ` +
        `${running.length === 1 ? 'it' : 'them'}, then rerun the close; nothing was changed`,
    );
  }
  if (own.length > 0) {
    const named = own.map((p) => `pid ${p.pid} ${shortCommand(p.command, 32)}`).join(', ');
    return {
      step,
      detail: `none running; left standing in a removed directory: this close's own caller (${named})`,
    };
  }
  return { step, detail: 'none running in the worktrees' };
}

/**
 * Tear one worktree down. Teardown speaks to the repository the worktree is
 * of: the canonical checkout for a registered one, the workspace root itself
 * for the stewardship case (design/0019-stewardship-worktrees/). A
 * repository's own removal command runs in place of `git worktree remove`
 * when this machine names one (design/0065-external-checkouts-and-repo-commands/);
 * with none, git removes it wherever it stands — a worktree a custom command
 * made is still a git worktree of the canonical checkout, which is the
 * contract that lets it be removed without knowing how it was made.
 */
async function removeWorktree(
  root: string,
  task: FoundTask,
  worktree: WorktreeRecord,
  outcome: Outcome,
): Promise<CloseStep> {
  const step = `worktree ${worktree.path}`;
  const absolute = worktreeDir(root, worktree);
  const canonical = worktree.repo === undefined ? root : resolveCheckout(root, worktree.repo).path;
  const outside = standsOutside(worktree);
  // The floor's link onto an outside worktree goes with it — or stays, with
  // the worktree, when it stands on another machine.
  const unlink = (): void => {
    if (outside) removeOutsideLink(root, worktreePlacement(task, worktree.branch), absolute);
  };
  if (!existsSync(absolute)) {
    const absent = await absentBecause(worktree);
    if (absent !== undefined) {
      return {
        step,
        detail:
          `stands on machine '${absent.elsewhere}' — not removed from here; remove it there ` +
          `(git worktree remove ${shellWord(worktree.path)})`,
      };
    }
    if (canonical !== undefined && existsSync(canonical)) git(canonical, 'worktree', 'prune');
    unlink();
    return { step, detail: 'already gone' };
  }
  if (canonical === undefined) {
    throw new WardError(
      `cannot remove ${worktree.path}: ${unboundMessage(worktree.repo ?? '')}, then close`,
    );
  }
  const remove =
    worktree.repo === undefined
      ? undefined
      : (await repositoryCommands(worktree.repo)).worktree?.remove;
  if (remove !== undefined && worktree.repo !== undefined) {
    // The path is about to be handed to somebody's tool, and it comes from a
    // record a pull can rewrite: it is given only what git itself lists as a
    // worktree of this checkout.
    const known = (registeredCheckouts(canonical) ?? []).some(
      (checkout) =>
        !checkout.prunable &&
        existsSync(checkout.path) &&
        realpathSync(checkout.path) === realpathSync(absolute),
    );
    if (!known) {
      throw new WardError(
        `cannot remove ${worktree.path}: it is not a worktree of ` +
          `${checkoutLabel(root, worktree.repo)} that git knows, so the removal command is not ` +
          'run on it — remove the directory by hand if it should go, then close',
      );
    }
    const repo = readDocumentSync(root, repositoryRecordType(worktree.repo)).data;
    const run = await runRepositoryCommand(
      'worktree.remove',
      remove,
      {
        ...repositoryValues(root, repo, canonical),
        task: taskAddress(task),
        branch: worktree.branch,
        path: absolute,
        outcome,
      },
      canonical,
    );
    if (!commandSucceeded(run)) {
      throw new WardError(
        `cannot remove ${worktree.path}: the removal command failed — ${describeFailure(run)}`,
      );
    }
    // The command's word is not taken for it: the directory is looked at.
    if (existsSync(absolute)) {
      throw new WardError(
        `cannot remove ${worktree.path}: the removal command exited 0 but the directory is ` +
          'still there — a removal command must remove the worktree it is given ({path})',
      );
    }
    git(canonical, 'worktree', 'prune');
    unlink();
    return {
      step,
      detail:
        outcome === 'abandoned'
          ? 'discarded by the removal command'
          : 'removed by the removal command',
    };
  }
  const args =
    outcome === 'abandoned'
      ? ['worktree', 'remove', '--force', absolute]
      : ['worktree', 'remove', absolute];
  const result = git(canonical, ...args);
  if (result.exitCode !== 0) {
    throw new WardError(`cannot remove ${worktree.path}: ${result.stderr.trim()}`);
  }
  unlink();
  return { step, detail: outcome === 'abandoned' ? 'discarded' : 'removed' };
}

/**
 * Whether the branch holds commits the main line lacks. A contained checkout
 * stands on its main line, kept there by registration and refresh, so its
 * HEAD is the comparison. An external checkout stands wherever its owner left
 * it, so the comparison is the ref Ward keeps current there:
 * origin/<mainLine>, by the record
 * (design/0065-external-checkouts-and-repo-commands/).
 */
function aheadOfMain(root: string, repo: string, branch: string): boolean {
  const checkout = resolveCheckout(root, repo);
  if (checkout.path === undefined) return false;
  const mainLine = checkout.external
    ? `origin/${readDocumentSync(root, repositoryRecordType(repo)).data.mainLine}`
    : git(checkout.path, 'symbolic-ref', '--short', 'HEAD').stdout.trim();
  const count = git(checkout.path, 'rev-list', '--count', `${mainLine}..${branch}`);
  return count.exitCode === 0 && Number.parseInt(count.stdout.trim(), 10) > 0;
}

async function writeTask(root: string, dir: string, record: TaskRecord): Promise<void> {
  const existing = await readDocument(root, taskRecordType(dir));
  await writeDocument(root, taskRecordType(dir), { data: record, body: existing.body });
}
