// `ward whoami` (design/0104-whoami/): where the caller stands, in one read.
// The session its declaration names, checked against the record instead of
// taken on trust; the scope, floor and task that record gives it; whether it
// is its floor's attending; the hand-offs waiting on it and the ones it sent
// that nobody has taken up; the guidance to read before it works; and how the
// installed guidance stands against this build.
//
// Every fact here is one another verb already derives. What this module adds
// is the join: a session that has just started, resumed, or lost its earlier
// turns to compaction asks one question and gets the answers it would
// otherwise assemble from `session show`, `task dispatches`, `task show` and
// `context` — or, more often, would not assemble at all. A read: no lock, no
// write, no forge and no host.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { attendingOf, isAttending, ownFloor } from '../agent/placement.ts';
import { WardError } from '../errors.ts';
import { readMachine } from '../global/machine.ts';
import { type RestartNotice, readRestartNotice } from '../global/restart-notice.ts';
import { ambientHandle } from '../harness/index.ts';
import { type SessionRecord, sessionScopeOf, type WorkState } from '../store/types.ts';
import type { FloorColor } from '../theme/palette.ts';
import { distinctAddress } from './address.ts';
import { type BriefStanding, briefPath, readBrief } from './briefs.ts';
import { contextChain } from './context.ts';
import {
  type DispatchFilter,
  type DispatchStanding,
  matchesDispatchFilter,
  readDispatches,
  senderOf,
} from './dispatch.ts';
import { floorViewDir } from './floor-views.ts';
import { workspaceId } from './identity.ts';
import {
  type ArtifactClassification,
  classifyArtifact,
  INSTALLED_ARTIFACT_LINEAGE,
} from './lineage.ts';
import { readProjects } from './projects.ts';
import { type FoundTask, readTasks } from './scan.ts';
import {
  continuedBy,
  type OpenSessionListing,
  readAllSessions,
  workingTaskOf,
} from './sessions.ts';
import { readTaskWorktrees, worktreePlacement } from './worktrees.ts';

type Env = Record<string, string | undefined>;

/**
 * How the declaration stands against the record:
 * - `human` — nothing is declared: the default caller.
 * - `unrecorded` — a declaration that names no session here (`WARD_AGENT=1`,
 *   or an id from another workspace).
 * - `open` / `closed` — the session it names, as the record has it.
 */
export type WhoamiStanding = 'human' | 'unrecorded' | 'open' | 'closed';

/**
 * One thing the declaration was held against. `verified` and `mismatch` are
 * what a check found; `unverified` says the check could not be made, and why
 * — an identity inherited through the environment is a claim until something
 * confirms it, and what was not confirmed is said rather than implied.
 */
export interface WhoamiCheck {
  readonly check: 'record' | 'machine' | 'run';
  readonly outcome: 'verified' | 'mismatch' | 'unverified';
  readonly detail: string;
}

/** The task a session is responsible for (task scope) or is working (a floor's session). */
export interface WhoamiTask {
  readonly address: string;
  readonly slug: string;
  readonly state: WorkState;
  /** Its brief: where it lives, and how it reads. */
  readonly brief: { readonly path: string; readonly standing: BriefStanding['standing'] };
  /** Its worktrees, each at the path a session works in it through. */
  readonly worktrees: readonly { readonly path: string; readonly branch: string }[];
}

export interface WhoamiFloor {
  readonly floor: number;
  readonly slug: string;
  readonly emoji?: string;
  readonly color?: FloorColor;
}

export interface Whoami {
  readonly root: string;
  readonly machine: string;
  readonly standing: WhoamiStanding;
  /** `WARD_AGENT`, exactly as declared — absent for a human. */
  readonly declared?: string;
  /** The harness run the caller stands in, when its harness names one. */
  readonly run?: string;
  /** The session the declaration names, open or closed. */
  readonly session?: OpenSessionListing;
  /** The floor that session is responsible for or works on. */
  readonly floor?: WhoamiFloor;
  /** Whether it is its floor's attending. */
  readonly attending: boolean;
  /** Its floor's attending, when that is another session. */
  readonly floorAttending?: string;
  readonly task?: WhoamiTask;
  /** Hand-offs no session has picked up, on the floor this session answers for. Oldest first. */
  readonly waiting: readonly DispatchStanding[];
  /** Hand-offs it (or its floor) sent that are still not picked up. Oldest first. */
  readonly sent: readonly DispatchStanding[];
  /** What to read before working where it works: workspace-relative, root first. */
  readonly read: readonly string[];
  /** How the installed root guidance stands against the one this build ships. */
  readonly guidance: ArtifactClassification;
  readonly checks: readonly WhoamiCheck[];
  /**
   * Open sessions recorded with the run the caller stands in — offered when
   * the declaration names none, since one of them is very likely the caller.
   */
  readonly candidates: readonly string[];
  /** A restart withheld from this session on this machine (design/0091-session-restart/). */
  readonly restartWithheld?: RestartNotice;
}

/**
 * Where the caller stands. `declared` is `WARD_AGENT` as the caller holds it
 * (undefined for a human); `env` is read only for the harness's own run id.
 */
export async function readWhoami(
  root: string,
  declared: string | undefined,
  env: Env = process.env,
): Promise<Whoami> {
  const machine = (await readMachine()).name;
  const run = ambientHandle(env) ?? undefined;
  const all = await readAllSessions(root);
  const guidance = await rootGuidance(root);
  const base = {
    root,
    machine,
    ...(declared === undefined ? {} : { declared }),
    ...(run === undefined ? {} : { run }),
    guidance,
  };
  const listing = declared === undefined ? undefined : named(all, declared);
  if (listing === undefined) {
    return {
      ...base,
      standing: declared === undefined ? 'human' : 'unrecorded',
      attending: false,
      waiting: [],
      sent: [],
      read: ['AGENTS.md'],
      checks: declared === undefined ? [] : [unrecorded(declared)],
      candidates: run === undefined ? [] : holdersOf(all, run),
    };
  }
  const { record } = listing;
  const tasks = await readTasks(root);
  const floor = await floorOf(root, listing);
  const task = await taskOf(root, listing, tasks);
  const open = record.state === 'open';
  const attending = isAttending(record, all);
  const other =
    open && !attending && floor !== undefined
      ? attendingOf(all, floor.floor, record.machine)?.record.id
      : undefined;
  const dispatches = open ? await readDispatches(root) : [];
  const restartWithheld = await withheld(root, record.id);
  return {
    ...base,
    standing: record.state,
    session: listing,
    ...(floor === undefined ? {} : { floor }),
    attending,
    ...(other === undefined ? {} : { floorAttending: other }),
    ...(task === undefined ? {} : { task: task.report }),
    waiting: pending(dispatches, waitingFilter(listing)),
    sent: pending(dispatches, sentFilter(listing)),
    read: await reading(root, floor, task),
    checks: [recordCheck(record), machineCheck(record, machine), runCheck(record, run)],
    candidates: [],
    ...(restartWithheld === undefined ? {} : { restartWithheld }),
  };
}

/** The session an id names: the open one when a recycled legacy id names several. */
function named(all: readonly OpenSessionListing[], id: string): OpenSessionListing | undefined {
  const matches = all.filter((listing) => listing.record.id === id);
  return matches.find((listing) => listing.record.state === 'open') ?? matches.at(-1);
}

/** The open sessions recorded with one harness run, in id order. */
function holdersOf(all: readonly OpenSessionListing[], run: string): string[] {
  return all
    .filter(({ record }) => record.state === 'open' && record.handle === run)
    .map(({ record }) => record.id)
    .sort();
}

async function rootGuidance(root: string): Promise<ArtifactClassification> {
  const lineage = INSTALLED_ARTIFACT_LINEAGE.find((artifact) => artifact.path === 'AGENTS.md');
  if (lineage === undefined) return { standing: 'missing' };
  return classifyArtifact(root, lineage);
}

async function withheld(root: string, id: string): Promise<RestartNotice | undefined> {
  try {
    return await readRestartNotice(await workspaceId(root), id);
  } catch {
    return undefined; // No workspace id, so no notice is keyed by it.
  }
}

// -- the session's floor and task -------------------------------------------

async function floorOf(
  root: string,
  listing: OpenSessionListing,
): Promise<WhoamiFloor | undefined> {
  // A legacy bare task stands on no floor: its session answers for none.
  if (sessionScopeOf(listing.record) === 'task' && !listing.scopeDir.startsWith('projects/')) {
    return undefined;
  }
  const number = ownFloor(listing);
  const project = (await readProjects(root)).find((found) => found.record.floor === number);
  if (project === undefined) return undefined;
  const { slug, emoji, color } = project.record;
  return {
    floor: number,
    slug,
    ...(emoji === undefined ? {} : { emoji }),
    ...(color === undefined ? {} : { color }),
  };
}

interface TaskStanding {
  readonly found: FoundTask;
  readonly report: WhoamiTask;
}

async function taskOf(
  root: string,
  listing: OpenSessionListing,
  tasks: readonly FoundTask[],
): Promise<TaskStanding | undefined> {
  const found =
    sessionScopeOf(listing.record) === 'task'
      ? tasks.find((task) => task.dir === listing.scopeDir)
      : workingTaskOf(listing.record, tasks);
  if (found === undefined) return undefined;
  const worktrees = (await readTaskWorktrees(root, found.dir)).map((record) => ({
    path: worktreePlacement(found, record.branch),
    branch: record.branch,
  }));
  return {
    found,
    report: {
      address: distinctAddress(found, tasks),
      slug: found.record.slug,
      state: found.record.state,
      brief: {
        path: briefPath(found.dir),
        standing: (await readBrief(root, found.dir)).standing,
      },
      worktrees,
    },
  };
}

// -- hand-offs ----------------------------------------------------------------

/**
 * Whose waiting hand-offs a session answers for: a floor's own session its
 * floor's, a workspace-scope session the ground floor's. A task session
 * answers for its task, not for what else arrives on the floor.
 */
function waitingFilter(listing: OpenSessionListing): DispatchFilter | undefined {
  return sessionScopeOf(listing.record) === 'task'
    ? undefined
    : { to: ownFloor(listing), state: 'pending' };
}

/**
 * The hand-offs a session asks after as its own: a floor's own session its
 * floor's — a floor's hand-offs outlive any one of its sessions, the rule
 * `ward task dispatches --mine` applies — and every other session the ones
 * it sent itself. A task session shares its floor with whatever else that
 * floor has handed away, and none of that is its to chase.
 */
function sentFilter(listing: OpenSessionListing): DispatchFilter | undefined {
  const sender = senderOf(listing);
  if (sessionScopeOf(listing.record) === 'project' && sender.floor !== undefined) {
    return { from: sender.floor, state: 'pending' };
  }
  if (sender.session !== undefined) return { session: sender.session, state: 'pending' };
  return undefined;
}

function pending(
  dispatches: readonly DispatchStanding[],
  filter: DispatchFilter | undefined,
): DispatchStanding[] {
  if (filter === undefined) return [];
  return dispatches.filter((standing) => matchesDispatchFilter(standing, filter));
}

// -- what to read -------------------------------------------------------------

/**
 * The guidance on the way down to where the session works: every `AGENTS.md`
 * the reading rule names (design/0057-context-from-root/), and a floor's
 * `notes.md` beside its manifest. A task's worktrees are where it works; a
 * session with none works from its floor's view.
 */
async function reading(
  root: string,
  floor: WhoamiFloor | undefined,
  task: TaskStanding | undefined,
): Promise<string[]> {
  const targets = (task?.report.worktrees ?? []).map((worktree) => worktree.path);
  if (targets.length === 0 && floor !== undefined) {
    targets.push(floorViewDir(`projects/${floor.floor}-${floor.slug}`));
  }
  if (targets.length === 0) targets.push('.');
  const files: string[] = [];
  const add = (file: string) => {
    if (!files.includes(file)) files.push(file);
  };
  for (const target of targets) {
    let chain: ReturnType<typeof contextChain>['chain'];
    try {
      chain = contextChain(root, join(root, target)).chain;
    } catch (error) {
      if (error instanceof WardError) continue;
      throw error;
    }
    for (const level of chain) {
      add(level.agents);
      const notes = level.dir === '.' ? undefined : `${level.dir}/notes.md`;
      if (notes !== undefined && level.link !== undefined && existsSync(join(root, notes))) {
        add(notes);
      }
    }
  }
  return files;
}

// -- the checks ---------------------------------------------------------------

function unrecorded(declared: string): WhoamiCheck {
  return {
    check: 'record',
    outcome: 'mismatch',
    detail: `no session here has id '${declared}'`,
  };
}

function recordCheck(record: SessionRecord): WhoamiCheck {
  if (record.state === 'open') {
    return { check: 'record', outcome: 'verified', detail: 'the session is recorded and open' };
  }
  const successor = continuedBy(record);
  return {
    check: 'record',
    outcome: 'mismatch',
    detail:
      `the session was closed${record.closedAt === undefined ? '' : ` at ${record.closedAt}`}` +
      (successor === undefined ? '' : ` and continues as ${successor}`),
  };
}

function machineCheck(record: SessionRecord, machine: string): WhoamiCheck {
  if (record.machine === undefined) {
    return { check: 'machine', outcome: 'unverified', detail: 'the record names no machine' };
  }
  return record.machine === machine
    ? { check: 'machine', outcome: 'verified', detail: `recorded on ${machine}, this machine` }
    : {
        check: 'machine',
        outcome: 'mismatch',
        detail: `recorded on ${record.machine}; this machine is ${machine}`,
      };
}

/**
 * The record's handle against the run the caller stands in. They part ways
 * when the conversation was cleared (a harness mints a new run id for the
 * cleared conversation, and the record still names the old one), and when
 * the declaration was inherited by a run that is not the session's own.
 */
function runCheck(record: SessionRecord, run: string | undefined): WhoamiCheck {
  if (record.handle === undefined) {
    return { check: 'run', outcome: 'unverified', detail: 'the record carries no harness handle' };
  }
  if (run === undefined) {
    return {
      check: 'run',
      outcome: 'unverified',
      detail: 'this environment names no harness run to hold the handle against',
    };
  }
  return record.handle === run
    ? { check: 'run', outcome: 'verified', detail: `this run is the recorded ${run}` }
    : {
        check: 'run',
        outcome: 'mismatch',
        detail:
          `this run is ${run}; the record's handle is ${record.handle} — the conversation was ` +
          'cleared since it was recorded, or the declaration was inherited from another run',
      };
}
