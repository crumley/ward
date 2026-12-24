// The --json shapes of the read verbs (design/0005-agent-audience/) and the
// mutation reports (design/0015-mutation-json/): built explicitly here —
// never by serializing internal structs — so the shape is a
// documented contract that survives refactors below it. Evolution is
// additive: fields may be added, existing fields keep their name and
// meaning, optional fields are omitted (never null) when unrecorded. One JSON
// document per invocation, alone on stdout; exit codes are unchanged.
//
// Each builder returns the type inferred from its verb's schema in schema.ts
// (design/0008-json-shape-home/): the schema is the contract's one source of
// truth, and a builder drifting from it is a compile error before it is a
// failing test. The builders stay hand-written because they are what pin key
// order — the byte-determinism (§6) a schema alone cannot promise.
import { join } from 'node:path';
import type { Located } from '../agent/attach.ts';
import type { LiveState, Teardown } from '../agent/host.ts';
import type { Dressed } from '../agent/naming.ts';
import type { Nudge } from '../agent/nudge.ts';
import type { RestartPlan, RestartRow } from '../agent/restart.ts';
import { type EnactedSession, type ResumePlan, tally } from '../agent/resume-all.ts';
import type { SessionLocation } from '../agent/run.ts';
import type { AgentProvenance, Resolved } from '../agent/settings.ts';
import type { PrForgeState } from '../forge/gh.ts';
import type { RepoLocation } from '../global/locate.ts';
import type { RegistryReport, WorkspaceListing } from '../global/registry.ts';
import type { RestartNotice } from '../global/restart-notice.ts';
import type { ProgramState } from '../host/host.ts';
import type { AdoptionReport } from '../shell/adopt.ts';
import {
  type ProjectRecord,
  type RepositoryRecord,
  type SessionRecord,
  sessionScopeOf,
  type TaskRecord,
  type WorkState,
  type WorktreeRecord,
} from '../store/types.ts';
import type { FloorColor } from '../theme/palette.ts';
import { taskAddress } from '../workspace/address.ts';
import type { ClaimReport, ReleaseReport } from '../workspace/affinity.ts';
import type { BriefReport } from '../workspace/briefs.ts';
import type { CadenceReport, ReflectionCadence } from '../workspace/cadence.ts';
import type { ContextChain } from '../workspace/context.ts';
import type { StepReport } from '../workspace/converge.ts';
import type { CreateReport } from '../workspace/create.ts';
import type { DispatchReport, DispatchStanding } from '../workspace/dispatch.ts';
import type { DoctorReport } from '../workspace/doctor.ts';
import type {
  DreamCadenceReport,
  DreamOpenReport,
  DreamPacket,
  DreamRecordReport,
} from '../workspace/dream.ts';
import type { EditorWindow } from '../workspace/editor.ts';
import type { FloorCloseReport } from '../workspace/floor-close.ts';
import { type IdentityReport, identityOf } from '../workspace/floor-identity.ts';
import type { FloorMoveReport, MovedWorktree } from '../workspace/floor-move.ts';
import {
  GUIDE_SUMMARIES,
  GUIDE_TOPICS,
  type Guide,
  type InstalledCopy,
  TERMS,
} from '../workspace/guide.ts';
import type { FloorNoteReport } from '../workspace/projects.ts';
import type {
  ReflectionDue,
  ReflectionHint,
  ReflectionOpenReport,
  ReflectionPacket,
  ReflectionRecordReport,
} from '../workspace/reflection.ts';
import type { AddReport, RefreshReport, RemoveReport } from '../workspace/repos.ts';
import type { RestoreReport } from '../workspace/restore.ts';
import type { SearchResult } from '../workspace/search.ts';
import type {
  HiddenSummary,
  SessionStatus,
  StatusReport,
  TaskDetail,
  TaskStatus,
  WorkingOn,
} from '../workspace/status.ts';
import type { MergeReport } from '../workspace/steward.ts';
import type { TaskMoveReport } from '../workspace/task-move.ts';
import type { CloseReport } from '../workspace/tasks.ts';
import type { UpgradeReport } from '../workspace/upgrade.ts';
import type { Whoami } from '../workspace/whoami.ts';
import type { RebaseReport, WorktreeListing, WorktreeStatus } from '../workspace/worktrees.ts';
import { callerIsAgent } from './caller.ts';
import { invocation } from './invocation.ts';
import { writeOut } from './output.ts';
import type {
  ContextShape,
  DispatchShape,
  DoctorShape,
  EditShape,
  GuideShape,
  PrForgeShape,
  ProgramShape,
  ProjectClaimShape,
  ProjectCloseShape,
  ProjectIdentityShape,
  ProjectListShape,
  ProjectNoteShape,
  ProjectOpenShape,
  ProjectRenameShape,
  ProjectRenumberShape,
  ReflectionCadenceReportShape,
  ReflectionDueShape,
  RepoAddShape,
  RepoListShape,
  RepoPathShape,
  RepoRefreshShape,
  RepoRemoveShape,
  SearchShape,
  SessionAttachShape,
  SessionLiveShape,
  SessionLocateShape,
  SessionMutationShape,
  SessionRestartAllShape,
  SessionRestartRowShape,
  SessionResumeAllShape,
  ShellAdoptShape,
  StatusSessionShape,
  StatusShape,
  StatusTaskShape,
  StatusWorktreeShape,
  TaskBriefShape,
  TaskCloseShape,
  TaskDispatchesShape,
  TaskDispatchShape,
  TaskListShape,
  TaskMoveShape,
  TaskMutationShape,
  TaskShape,
  TaskShowShape,
  WhoamiShape,
  WorkspaceCreateShape,
  WorkspaceListShape,
  WorkspaceMergeShape,
  WorkspacePathShape,
  WorkspaceRegistryShape,
  WorkspaceRestoreShape,
  WorkspaceUpgradeShape,
  WorktreeCreateShape,
  WorktreeListShape,
  WorktreeRebaseShape,
} from './schema.ts';
import {
  type DreamCadenceShape,
  type DreamOpenShape,
  type DreamPacketShape,
  type DreamRecordShape,
  dreamCadenceShape,
  dreamOpenShape,
  dreamPacketShape,
  dreamRecordShape,
  type ReflectionOpenShape,
  type ReflectionPacketShape,
  type ReflectionRecordShape,
  reflectionOpenShape,
  reflectionPacketShape,
  reflectionRecordShape,
} from './schema.ts';

/**
 * How a `--json` document is spaced (design/0050-compact-json-for-pipes/):
 * indented only for a human reading a terminal, compact for everyone else —
 * a pipe, a file, or a declared agent at any stdout. Indentation is a
 * human-audience cue (§8), like color: it carries no meaning, so a caller that
 * parses the document pays for it in bytes and tokens (§12) and gets nothing.
 * The mode is a pure function of the caller, so the same state still yields
 * byte-identical output for the same mode (§6). Injected rather than read
 * inside so the decision is testable without allocating a terminal.
 */
export function jsonSpacing(
  isTTY: boolean = invocation().stdoutIsTTY,
  isAgent: boolean = callerIsAgent(),
): 0 | 2 {
  return isTTY && !isAgent ? 2 : 0;
}

/** Every `--json` document leaves through here: one document, newline-terminated. */
export function printJson(value: unknown): void {
  writeOut(`${JSON.stringify(value, null, jsonSpacing())}\n`);
}

/**
 * The task shape shared by `task list` and `status`. `address` is derived,
 * never stored (design/0036-floor-addressed-tasks/): `code` keeps naming the
 * room the record carries, and the address composes it with the floor — so an
 * agent addresses a verb by `address` and still reads the record it knows.
 */
export function taskJson(
  record: TaskRecord,
  address: string,
  inReview: boolean,
  forge?: readonly PrForgeState[],
): TaskShape {
  return {
    code: record.code,
    address,
    slug: record.slug,
    state: record.state,
    ...(record.floor === undefined ? {} : { floor: record.floor }),
    ...(record.purpose === undefined ? {} : { purpose: record.purpose }),
    ...(record.repositories === undefined ? {} : { repositories: record.repositories }),
    prs: record.prs,
    ...(record.outcome === undefined ? {} : { outcome: record.outcome }),
    inReview,
    openedAt: record.openedAt,
    ...(record.closedAt === undefined ? {} : { closedAt: record.closedAt }),
    ...(forge === undefined ? {} : { forge: forge.map(prForgeJson) }),
  };
}

/** Live forge state per PR — present only when the forge answered. */
function prForgeJson(state: PrForgeState): PrForgeShape {
  return {
    url: state.url,
    state: state.state,
    ...(state.reviewDecision === undefined ? {} : { reviewDecision: state.reviewDecision }),
    ...(state.baseRefName === undefined ? {} : { baseRefName: state.baseRefName }),
    ...(state.checks === undefined ? {} : { checks: state.checks }),
  };
}

/**
 * One worktree row in `status` (0016): the record's identity plus the
 * derived freshness — `freshness` absent when local git could not be asked,
 * `behindBy`/`checkedOut` present exactly with their conditions.
 */
function statusWorktreeJson(status: WorktreeStatus): StatusWorktreeShape {
  return {
    ...(status.record.repo === undefined ? {} : { repo: status.record.repo }),
    ...(status.record.source === undefined ? {} : { source: status.record.source }),
    branch: status.record.branch,
    path: status.record.path,
    ...(status.record.machine === undefined ? {} : { machine: status.record.machine }),
    ...(status.freshness === undefined ? {} : { freshness: status.freshness }),
    ...(status.behindBy === undefined ? {} : { behindBy: status.behindBy }),
    ...(status.checkedOut === undefined ? {} : { checkedOut: status.checkedOut }),
  };
}

/** In `status`, tasks additionally carry their open sessions and worktrees. */
function statusTaskJson(status: TaskStatus): StatusTaskShape {
  return {
    ...taskJson(status.task, status.address, status.inReview, status.forge),
    openSessions: [...status.openSessions],
    ...(status.worktrees === undefined
      ? {}
      : { worktrees: status.worktrees.map(statusWorktreeJson) }),
  };
}

/** One open session as `status` and `task show` report it — the same row at every scope. */
function statusSessionJson(session: SessionStatus): StatusSessionShape {
  return {
    id: session.id,
    purpose: session.purpose,
    ...(session.machine === undefined ? {} : { machine: session.machine }),
    openedAt: session.openedAt,
    history: session.history,
    ...(session.workingOn === undefined ? {} : { workingOn: { ...session.workingOn } }),
    ...(session.attending === true ? { attending: true as const } : {}),
    ...(session.run === undefined
      ? {}
      : {
          run: {
            kind: session.run.kind,
            state: session.run.state,
            ...(session.run.program === undefined
              ? {}
              : { program: programJson(session.run.program) }),
            ...(session.run.reason === undefined ? {} : { reason: session.run.reason }),
            ...(session.run.restored === undefined ? {} : { restored: session.run.restored }),
          },
        }),
  };
}

/** One hand-off (design/0067-floor-dispatch/): the record, then where it stands. */
export function dispatchJson(standing: DispatchStanding): DispatchShape {
  const { record, task } = standing;
  return {
    task: task.record.code,
    address: standing.address,
    slug: task.record.slug,
    to: record.to,
    ...(standing.floor === undefined ? {} : { floor: standing.floor }),
    ...(record.fromSession === undefined ? {} : { fromSession: record.fromSession }),
    ...(record.fromFloor === undefined ? {} : { fromFloor: record.fromFloor }),
    sentAt: record.sentAt,
    state: standing.state,
    ...(standing.pickedUp === undefined
      ? {}
      : { pickedUp: { session: standing.pickedUp.session, at: standing.pickedUp.at } }),
    taskState: task.record.state,
    ...(task.record.outcome === undefined ? {} : { outcome: task.record.outcome }),
    ...(task.record.closedAt === undefined ? {} : { closedAt: task.record.closedAt }),
  };
}

export function taskDispatchesJson(
  dispatches: readonly DispatchStanding[],
  hidden: number,
): TaskDispatchesShape {
  return { dispatches: dispatches.map(dispatchJson), hidden };
}

/** `task dispatch` — the hand-off just recorded, and what became of its nudge. */
export function taskDispatchJson(
  report: DispatchReport,
  nudges: readonly Nudge[],
): TaskDispatchShape {
  return {
    dispatch: dispatchJson({
      record: report.record,
      task: report.task,
      address: report.address,
      state: 'pending',
    }),
    brief: report.brief,
    nudges: nudges.map((nudge) => ({
      session: nudge.session,
      outcome: nudge.outcome,
      detail: nudge.detail,
    })),
  };
}

export function statusJson(report: StatusReport): StatusShape {
  return {
    workspace: report.workspace,
    ...(report.workspaceId === undefined ? {} : { workspaceId: report.workspaceId }),
    projects: report.projects.map((project) => ({
      floor: project.project.floor,
      slug: project.project.slug,
      state: project.project.state,
      derived: project.derived,
      vacant: project.vacant,
      ...identityJson(project.project),
      ...(project.project.repositories === undefined
        ? {}
        : { repositories: project.project.repositories }),
      sessions: project.sessions.map(statusSessionJson),
      tasks: project.tasks.map(statusTaskJson),
      unreflected: project.unreflected,
      ...(project.reflectionDue === undefined
        ? {}
        : { reflectionDue: reflectionDueJson(project.reflectionDue) }),
    })),
    bareTasks: report.bareTasks.map(statusTaskJson),
    hidden: {
      tasks: report.hidden.tasks,
      projects: report.hidden.projects,
      settledAfterDays: report.hidden.settledAfterDays,
    },
    machine: report.machine,
    sessions: report.sessions.map(statusSessionJson),
    ...(report.needsYou === undefined
      ? {}
      : {
          needsYou: report.needsYou.map((entry) => ({
            task: entry.task,
            address: entry.address,
            reason: entry.reason,
            ...(entry.pr === undefined ? {} : { pr: entry.pr }),
            ...(entry.base === undefined ? {} : { base: entry.base }),
            ...(entry.mainLine === undefined ? {} : { mainLine: entry.mainLine }),
          })),
        }),
    dispatches: report.dispatches.map(dispatchJson),
  };
}

export interface ProjectListEntry {
  readonly record: ProjectRecord;
  readonly derived: WorkState;
  /** Open with no task that is not closed (design/0138-floor-close/). */
  readonly vacant: boolean;
  readonly taskCount: number;
}

export function projectListJson(
  entries: readonly ProjectListEntry[],
  hidden: HiddenSummary,
): ProjectListShape {
  return {
    projects: entries.map((entry) => ({
      floor: entry.record.floor,
      slug: entry.record.slug,
      state: entry.record.state,
      derived: entry.derived,
      vacant: entry.vacant,
      taskCount: entry.taskCount,
      ...(entry.record.repositories === undefined
        ? {}
        : { repositories: entry.record.repositories }),
      ...identityJson(entry.record),
      openedAt: entry.record.openedAt,
      ...(entry.record.closedAt === undefined ? {} : { closedAt: entry.record.closedAt }),
    })),
    hidden: {
      tasks: hidden.tasks,
      projects: hidden.projects,
      settledAfterDays: hidden.settledAfterDays,
    },
  };
}

export interface TaskListEntry {
  readonly record: TaskRecord;
  readonly address: string;
  readonly inReview: boolean;
  readonly forge?: readonly PrForgeState[];
}

export function taskListJson(
  tasks: readonly TaskListEntry[],
  hidden: HiddenSummary,
): TaskListShape {
  return {
    tasks: tasks.map((task) => taskJson(task.record, task.address, task.inReview, task.forge)),
    hidden: {
      tasks: hidden.tasks,
      projects: hidden.projects,
      settledAfterDays: hidden.settledAfterDays,
    },
  };
}

/**
 * `task show` (design/0043-task-next-surface/): the task's own document. It
 * reuses the shared task shape rather than status's — `openSessions` would be
 * a second, thinner spelling of the `sessions` block below it, and one home
 * per fact holds inside a document too.
 */
export function taskShowJson(detail: TaskDetail): TaskShowShape {
  const { status } = detail;
  return {
    task: taskJson(status.task, status.address, status.inReview, status.forge),
    ...(detail.project === undefined
      ? {}
      : {
          project: {
            floor: detail.project.floor,
            slug: detail.project.slug,
            state: detail.project.state,
          },
        }),
    ...(status.worktrees === undefined
      ? {}
      : { worktrees: status.worktrees.map(statusWorktreeJson) }),
    brief: { path: detail.brief.path, standing: detail.brief.standing },
    ...(detail.dispatch === undefined ? {} : { dispatch: dispatchJson(detail.dispatch) }),
    machine: detail.machine,
    sessions: detail.sessions.map(statusSessionJson),
    next: {
      reason: detail.next.reason,
      text: detail.next.text,
      ...(detail.next.pr === undefined ? {} : { pr: detail.next.pr }),
      ...(detail.next.path === undefined ? {} : { path: detail.next.path }),
    },
  };
}

export function worktreeListJson(listings: readonly WorktreeListing[]): WorktreeListShape {
  return listings.map((listing) => ({
    task: listing.taskCode,
    address: listing.taskAddress,
    ...(listing.record.repo === undefined ? {} : { repo: listing.record.repo }),
    ...(listing.record.source === undefined ? {} : { source: listing.record.source }),
    branch: listing.record.branch,
    disposition: listing.record.disposition,
    path: listing.record.path,
    ...(listing.record.machine === undefined ? {} : { machine: listing.record.machine }),
    present: listing.present,
    createdAt: listing.record.createdAt,
  }));
}

/**
 * The registry read verbs and the path verbs
 * (design/0024-global-config-registry/). `default` and `stale` are always
 * present booleans, not optional flags: "is this the default?" and "is this
 * entry still real?" have an answer for every row, and an omitted field would
 * read as unknown rather than false.
 */
export function workspaceListJson(listings: readonly WorkspaceListing[]): WorkspaceListShape {
  return listings.map((entry) => ({
    name: entry.name,
    path: entry.path,
    default: entry.isDefault,
    stale: entry.stale,
    registeredAt: entry.registeredAt,
    ...(entry.lastUsedAt === undefined ? {} : { lastUsedAt: entry.lastUsedAt }),
  }));
}

export function workspacePathJson(listing: WorkspaceListing): WorkspacePathShape {
  return { name: listing.name, path: listing.path };
}

export function repoPathJson(location: RepoLocation): RepoPathShape {
  return {
    repo: location.repo,
    workspace: location.workspace.name,
    workspacePath: location.workspace.path,
    path: location.path,
  };
}

/** One shape for the three registry mutations — the entry as it now reads. */
export function workspaceRegistryJson(report: RegistryReport): WorkspaceRegistryShape {
  return {
    name: report.entry.name,
    path: report.entry.path,
    default: report.entry.isDefault,
    outcome: report.outcome,
  };
}

export function repoListJson(
  records: readonly RepositoryRecord[],
  pathOf: (name: string) => string | undefined,
): RepoListShape {
  return records.map((record) => {
    const path = pathOf(record.name);
    return {
      name: record.name,
      remote: record.remote,
      mainLine: record.mainLine,
      registeredAt: record.registeredAt,
      ...(record.checkout === undefined ? {} : { checkout: record.checkout }),
      ...(path === undefined ? {} : { path }),
    };
  });
}

// -- mutation reports (design/0015-mutation-json/) --------------------------
// Each builder emits the verb's existing typed report — the same steps,
// outcomes, and named trusts the human rendering shows. A verb that refuses
// before producing a report emits nothing here: refusals stay the error path
// (stderr + exit 1, stdout empty), the posture 0005 set.

/** One converge step, its residue carried when it left any (design/0057-context-from-root/). */
function convergeStepJson(step: StepReport): WorkspaceCreateShape['steps'][number] {
  return {
    step: step.step,
    outcome: step.outcome,
    detail: step.detail,
    ...(step.residue === undefined
      ? {}
      : {
          residue: step.residue.map((item) => ({
            path: item.path,
            reason: item.reason,
            ...(item.command === undefined ? {} : { command: item.command }),
          })),
        }),
  };
}

export function workspaceCreateJson(report: CreateReport): WorkspaceCreateShape {
  return {
    root: report.root,
    steps: report.steps.map(convergeStepJson),
  };
}

/** `ward search` (design/0095-record-search/): the result, verbatim. */
export function searchJson(result: SearchResult): SearchShape {
  if (result.mode === 'unavailable') return { ...result };
  return { ...result, hits: result.hits.map((hit) => ({ ...hit })) };
}

/** `ward whoami` (design/0104-whoami/): where the caller stands, without the session's trail. */
export function whoamiJson(report: Whoami): WhoamiShape {
  const record = report.session?.record;
  const notice = report.restartWithheld;
  return {
    root: report.root,
    machine: report.machine,
    standing: report.standing,
    ...(report.declared === undefined ? {} : { declared: report.declared }),
    ...(report.run === undefined ? {} : { run: report.run }),
    ...(record === undefined
      ? {}
      : {
          session: {
            id: record.id,
            scope: sessionScopeOf(record),
            state: record.state,
            purpose: record.purpose,
            workingDirectory: record.workingDirectory,
            ...(record.handle === undefined ? {} : { handle: record.handle }),
            ...(record.machine === undefined ? {} : { machine: record.machine }),
            ...(record.parent === undefined ? {} : { parent: record.parent }),
            ...(record.continues === undefined ? {} : { continues: record.continues }),
            openedAt: record.openedAt,
            ...(record.closedAt === undefined ? {} : { closedAt: record.closedAt }),
          },
        }),
    ...(report.floor === undefined ? {} : { floor: { ...report.floor } }),
    attending: report.attending,
    ...(report.floorAttending === undefined ? {} : { floorAttending: report.floorAttending }),
    ...(report.task === undefined
      ? {}
      : {
          task: {
            address: report.task.address,
            slug: report.task.slug,
            state: report.task.state,
            brief: { ...report.task.brief },
            worktrees: report.task.worktrees.map((worktree) => ({ ...worktree })),
          },
        }),
    waiting: report.waiting.map(dispatchJson),
    sent: report.sent.map(dispatchJson),
    read: [...report.read],
    guidance: {
      path: 'AGENTS.md',
      standing: report.guidance.standing,
      ...(report.guidance.era === undefined ? {} : { era: report.guidance.era }),
    },
    checks: report.checks.map((check) => ({ ...check })),
    candidates: [...report.candidates],
    ...(notice === undefined
      ? {}
      : {
          restartWithheld: {
            at: notice.at,
            step: notice.step,
            reason: notice.reason,
            retry: notice.retry,
          },
        }),
  };
}

function installedCopyJson(installed: InstalledCopy | undefined) {
  if (installed === undefined) return {};
  return {
    installed: {
      path: installed.path,
      standing: installed.standing,
      ...(installed.era === undefined ? {} : { era: installed.era }),
    },
  };
}

/** `ward guide` with no topic (design/0105-guide/): the index. */
export function guideIndexJson(version: string, installed: InstalledCopy | undefined): GuideShape {
  return {
    version,
    topics: GUIDE_TOPICS.map((topic) => ({ topic, summary: GUIDE_SUMMARIES[topic] })),
    ...installedCopyJson(installed),
  };
}

/** `ward guide TOPIC` (design/0105-guide/): the topic's text, as this build ships it. */
export function guideJson(version: string, guide: Guide): GuideShape {
  return {
    version,
    topic: guide.topic,
    text: guide.text,
    ...installedCopyJson(guide.installed),
    ...(guide.topic === 'terms'
      ? {
          terms: TERMS.map((term) => ({
            said: term.said,
            means: term.means,
            verbs: [...term.verbs],
          })),
        }
      : {}),
  };
}

/** `ward context` (design/0057-context-from-root/): the chain, verbatim. */
/** `ward edit` (design/0141-edit-at-a-scope/): the window written, and what opened it. */
export function editJson(
  root: string,
  window: EditorWindow,
  launched: readonly string[] | undefined,
): EditShape {
  return {
    scope: window.scope,
    floor: window.floor,
    ...(window.address === undefined ? {} : { address: window.address }),
    file: window.file,
    path: join(root, window.file),
    title: window.title,
    ...(window.color === undefined ? {} : { color: window.color }),
    folders: window.folders.map((folder) => ({ ...folder })),
    skipped: window.skipped.map((folder) => ({ ...folder })),
    ...(launched === undefined ? {} : { launched: [...launched] }),
  };
}

export function contextJson(report: ContextChain): ContextShape {
  return {
    root: report.root,
    path: report.path,
    chain: report.chain.map((level) => ({
      dir: level.dir,
      agents: level.agents,
      ...(level.link === undefined ? {} : { link: level.link }),
      resolves: level.resolves,
      claude: level.claude,
    })),
  };
}

export function repoAddJson(report: AddReport): RepoAddShape {
  return {
    name: report.record.name,
    outcome: report.outcome,
    remote: report.record.remote,
    mainLine: report.record.mainLine,
    registeredAt: report.record.registeredAt,
    ...(report.record.checkout === undefined ? {} : { checkout: report.record.checkout }),
    path: report.path,
  };
}

export function repoRefreshJson(reports: readonly RefreshReport[]): RepoRefreshShape {
  return reports.map((report) => ({
    name: report.name,
    outcome: report.outcome,
    detail: report.detail,
  }));
}

/** The removed record verbatim — its remote is the re-add argument (design/0033-repo-remove/). */
export function repoRemoveJson(report: RemoveReport): RepoRemoveShape {
  return {
    name: report.record.name,
    remote: report.record.remote,
    mainLine: report.record.mainLine,
    checkout: report.checkout,
    ...(report.path === undefined ? {} : { path: report.path }),
  };
}

export function projectOpenJson(
  record: ProjectRecord,
  chosen = false,
  moved: readonly ClaimReport[] = [],
): ProjectOpenShape {
  return {
    floor: record.floor,
    chosen,
    slug: record.slug,
    state: record.state,
    ...(record.repositories === undefined ? {} : { repositories: record.repositories }),
    ...(moved.length === 0
      ? {}
      : {
          // A moved report always names its `from`; the guard only narrows it.
          moved: moved.flatMap((report) =>
            report.from === undefined
              ? []
              : [
                  {
                    repository: report.repository,
                    from: report.from,
                    ...(report.alsoFrom === undefined ? {} : { alsoFrom: [...report.alsoFrom] }),
                    staying: stayingJson(report.staying),
                  },
                ],
          ),
        }),
    openedAt: record.openedAt,
    ...identityJson(record),
  };
}

/** The open tasks a moved claim leaves where they are, as both claim documents carry them. */
function stayingJson(staying: ClaimReport['staying']): ProjectClaimShape['staying'] {
  return staying.map((task) => ({
    address: task.address,
    slug: task.slug,
    ...(task.floor === undefined ? {} : { floor: task.floor }),
  }));
}

/** A floor's identity as a listing carries it — both halves, or neither (0060). */
function identityJson(record: ProjectRecord): { color?: FloorColor; emoji?: string } {
  return identityOf(record) ?? {};
}

/** `project identity` — the record's identity now, and what the host made of it. */
export function projectIdentityJson(report: IdentityReport, host: Dressed): ProjectIdentityShape {
  return {
    floor: report.project.floor,
    slug: report.project.slug,
    color: report.identity.color,
    emoji: report.identity.emoji,
    outcome: report.outcome,
    sharedColorWith: [...report.sharedColorWith],
    host: {
      outcome: host.outcome,
      groups: host.outcome === 'themed' ? [...host.groups] : [],
      ...(host.outcome === 'unknown' ? { reason: host.reason } : {}),
    },
  };
}

/**
 * `project claim` and `project release` (design/0037-repo-floor-affinity/) —
 * one shape for both: the floor's claims as they now stand, plus what the
 * change left behind. `staying` is empty on a release, which never moves
 * routing away from work in flight.
 */
export function projectClaimJson(
  report: ClaimReport | ReleaseReport,
  staying: ClaimReport['staying'] = [],
): ProjectClaimShape {
  const from = 'from' in report ? report.from : undefined;
  const alsoFrom = 'alsoFrom' in report ? report.alsoFrom : undefined;
  return {
    floor: report.project.floor,
    slug: report.project.slug,
    repository: report.repository,
    outcome: report.outcome,
    ...(from === undefined ? {} : { from }),
    ...(alsoFrom === undefined ? {} : { alsoFrom: [...alsoFrom] }),
    repositories: [...(report.project.repositories ?? [])],
    staying: stayingJson(staying),
  };
}

/** `project rename` — the move, as the report carries it. */
export function projectRenameJson(report: FloorMoveReport): ProjectRenameShape {
  return {
    floor: report.floor,
    from: { slug: report.from.slug, dir: report.from.dir },
    to: { slug: report.to.slug, dir: report.to.dir },
    ...floorMoveJson(report),
    ...(report.hosts === undefined
      ? {}
      : { hosts: { renamed: [...report.hosts.renamed], failed: [...report.hosts.failed] } }),
  };
}

/** `project close` (design/0138-floor-close/): the report, field for field. */
export function projectCloseJson(report: FloorCloseReport): ProjectCloseShape {
  return {
    floor: report.floor,
    slug: report.slug,
    dir: report.dir,
    outcome: report.outcome,
    closedAt: report.closedAt,
    tasks: report.tasks.map((task) => ({
      address: task.address,
      slug: task.slug,
      sessions: task.sessions.map((session) => ({ ...session })),
    })),
    sessions: report.sessions.map((session) => ({ ...session })),
    released: [...report.released],
    identity: {
      ...(report.identity.color === undefined ? {} : { color: report.identity.color }),
      ...(report.identity.emoji === undefined ? {} : { emoji: report.identity.emoji }),
    },
    unreflected: report.unreflected,
    view: {
      dir: report.view.dir,
      retired: report.view.retired,
      residue: report.view.residue.map((entry) => ({ ...entry })),
    },
    ...(report.rexGroup === undefined ? {} : { rexGroup: report.rexGroup }),
  };
}

/**
 * `project renumber` (design/0081-floor-renumber/) — the move as a rename
 * reports it, with the number each side stood on, the sessions given a
 * fresh `task-named`, and the hosts restamped.
 */
export function projectRenumberJson(report: FloorMoveReport): ProjectRenumberShape {
  return {
    floor: report.floor,
    from: { ...report.from },
    to: { ...report.to },
    ...floorMoveJson(report),
    named: report.named.map((entry) => ({ ...entry })),
    ...(report.hosts === undefined
      ? {}
      : {
          hosts: {
            restamped: [...report.hosts.restamped],
            renamed: [...report.hosts.renamed],
            failed: [...report.hosts.failed],
          },
        }),
  };
}

/** What a rename and a renumber report alike: the commit's records, the worktrees, the view. */
function floorMoveJson(
  report: FloorMoveReport,
): Pick<ProjectRenameShape, 'outcome' | 'records' | 'worktrees' | 'view'> {
  return {
    outcome: report.outcome,
    records: [...report.records],
    worktrees: movedWorktreesJson(report.worktrees),
    view: {
      dir: report.view.dir,
      retired: [...report.view.retired],
      residue: report.view.residue.map((item) => ({ ...item })),
    },
  };
}

/** `task move` (design/0082-task-move/) — each task's two addresses, the commit's records, the disk half. */
export function taskMoveJson(report: TaskMoveReport): TaskMoveShape {
  return {
    floor: report.floor,
    slug: report.slug,
    outcome: report.outcome,
    tasks: report.tasks.map((task) => ({
      slug: task.slug,
      state: task.state,
      from: { ...task.from },
      to: { ...task.to },
      room: task.room,
      outcome: task.outcome,
    })),
    records: [...report.records],
    cleared: report.cleared.map((entry) => ({ ...entry })),
    worktrees: movedWorktreesJson(report.worktrees),
    unlinked: [...report.unlinked],
    ...(report.hosts === undefined
      ? {}
      : { hosts: { renamed: [...report.hosts.renamed], failed: [...report.hosts.failed] } }),
    next: [...report.next],
  };
}

/** What became of each worktree a move asked about, as a rename, renumber and task move report it. */
function movedWorktreesJson(worktrees: readonly MovedWorktree[]): ProjectRenameShape['worktrees'] {
  return worktrees.map((worktree) => ({
    address: worktree.address,
    branch: worktree.branch,
    path: worktree.path,
    outcome: worktree.outcome,
    ...(worktree.from === undefined ? {} : { from: worktree.from }),
    ...(worktree.reason === undefined ? {} : { reason: worktree.reason }),
  }));
}

/** `project note` — the appended bullet, as the report carries it. */
export function projectNoteJson(report: FloorNoteReport): ProjectNoteShape {
  return {
    floor: report.floor,
    slug: report.slug,
    path: report.path,
    date: report.date,
    text: report.text,
    seeded: report.seeded,
  };
}

/**
 * The task record as the mutation wrote it — no derived overlays (§16) beyond
 * the address, which is derived from the record and its containment and is
 * what the next verb is addressed by (0036).
 */
export function taskMutationJson(record: TaskRecord, address: string): TaskMutationShape {
  return {
    code: record.code,
    address,
    slug: record.slug,
    state: record.state,
    ...(record.floor === undefined ? {} : { floor: record.floor }),
    ...(record.purpose === undefined ? {} : { purpose: record.purpose }),
    ...(record.repositories === undefined ? {} : { repositories: record.repositories }),
    prs: record.prs,
    ...(record.outcome === undefined ? {} : { outcome: record.outcome }),
    openedAt: record.openedAt,
    ...(record.closedAt === undefined ? {} : { closedAt: record.closedAt }),
  };
}

/** The close report: steps verbatim — the trust language lives in `detail`. */
export function taskCloseJson(report: CloseReport, hint?: ReflectionHint): TaskCloseShape {
  return {
    task: taskMutationJson(report.task.record, taskAddress(report.task)),
    outcome: report.outcome,
    steps: report.steps.map((step) => ({ step: step.step, detail: step.detail })),
    sessions: report.sessions.map((session) => ({
      id: session.id,
      scope: session.scope,
      ...(session.resume === undefined ? {} : { resume: session.resume }),
    })),
    ...(hint === undefined ? {} : { reflection: reflectionDueJson(hint) }),
  };
}

/** A floor due a reflection (design/0113-reflection-due/), as status and task close carry it. */
export function reflectionDueJson(due: ReflectionDue): ReflectionDueShape {
  return {
    floor: due.floor,
    unreflected: due.unreflected,
    reasons: [...due.reasons],
    ...(due.oldestClosedAt === undefined ? {} : { oldestClosedAt: due.oldestClosedAt }),
    ...(due.oldestDays === undefined ? {} : { oldestDays: due.oldestDays }),
    cadence: cadenceJson(due.cadence),
    command: due.command,
  };
}

function cadenceJson(cadence: ReflectionCadence): ReflectionDueShape['cadence'] {
  return {
    tasks: { value: cadence.tasks.value, from: cadence.tasks.from },
    days: { value: cadence.days.value, from: cadence.days.from },
  };
}

/** `reflection cadence` (design/0113-reflection-due/). */
export function reflectionCadenceJson(report: CadenceReport): ReflectionCadenceReportShape {
  return {
    scope: report.scope,
    ...(report.floor === undefined ? {} : { floor: report.floor }),
    outcome: report.outcome,
    recorded: {
      ...(report.recorded.tasks === undefined ? {} : { tasks: report.recorded.tasks }),
      ...(report.recorded.days === undefined ? {} : { days: report.recorded.days }),
    },
    effective: cadenceJson(report.effective),
    off: report.off,
  };
}

/**
 * `reflection packet` (design/0069-floor-reflection/). The packet is already
 * the wire shape; this is the boundary where it is checked as one, so a field
 * added to the report and not to the schema fails here and not in a reader.
 */
/** `dream packet` (design/0114-dream/): the packet is already the shape. */
export function dreamPacketJson(packet: DreamPacket): DreamPacketShape {
  return dreamPacketShape.parse(packet);
}

export function dreamCadenceJson(report: DreamCadenceReport): DreamCadenceShape {
  return dreamCadenceShape.parse(report);
}

export function dreamOpenJson(report: DreamOpenReport): DreamOpenShape {
  return dreamOpenShape.parse(report);
}

export function dreamRecordJson(report: DreamRecordReport): DreamRecordShape {
  return dreamRecordShape.parse(report);
}

export function reflectionPacketJson(packet: ReflectionPacket): ReflectionPacketShape {
  return reflectionPacketShape.parse(packet);
}

export function reflectionOpenJson(report: ReflectionOpenReport): ReflectionOpenShape {
  return reflectionOpenShape.parse(report);
}

export function reflectionRecordJson(report: ReflectionRecordReport): ReflectionRecordShape {
  return reflectionRecordShape.parse(report);
}

export function worktreeCreateJson(
  taskCode: string,
  address: string,
  record: WorktreeRecord,
): WorktreeCreateShape {
  return {
    task: taskCode,
    address,
    ...(record.repo === undefined ? {} : { repo: record.repo }),
    ...(record.source === undefined ? {} : { source: record.source }),
    branch: record.branch,
    disposition: record.disposition,
    path: record.path,
    ...(record.machine === undefined ? {} : { machine: record.machine }),
    createdAt: record.createdAt,
  };
}

/** `task brief` — the brief as recorded. */
export function taskBriefJson(report: BriefReport): TaskBriefShape {
  return {
    task: report.task.record.code,
    address: report.address,
    path: report.path,
    for: report.record.for,
    createdAt: report.record.createdAt,
    ...(report.record.session === undefined ? {} : { session: report.record.session }),
    replaced: report.replaced,
    ...(report.appended === undefined ? {} : { appended: report.appended }),
  };
}

export function worktreeRebaseJson(
  taskCode: string,
  address: string,
  reports: readonly RebaseReport[],
): WorktreeRebaseShape {
  return {
    task: taskCode,
    address,
    reports: reports.map((report) => ({
      ...(report.record.repo === undefined ? {} : { repo: report.record.repo }),
      ...(report.record.source === undefined ? {} : { source: report.record.source }),
      branch: report.record.branch,
      path: report.record.path,
      outcome: report.outcome,
      detail: report.detail,
    })),
  };
}

/** The gated merge's report (design/0019-stewardship-worktrees/) — outcome-conditional fields. */
export function workspaceMergeJson(report: MergeReport): WorkspaceMergeShape {
  return {
    branch: report.branch,
    mainLine: report.mainLine,
    outcome: report.outcome,
    commits: report.commits,
    ...(report.mergeCommit === undefined ? {} : { mergeCommit: report.mergeCommit }),
    ...(report.diffStat === undefined ? {} : { diffStat: report.diffStat }),
  };
}

/** The restore report (design/0021-restore-from-clone/) — per-item rows, sessions named. */
export function workspaceRestoreJson(report: RestoreReport): WorkspaceRestoreShape {
  return {
    root: report.root,
    repositories: report.repositories.map((item) => ({
      name: item.name,
      outcome: item.outcome,
      detail: item.detail,
    })),
    worktrees: report.worktrees.map((item) => ({
      task: item.taskCode,
      ...(item.record.repo === undefined ? {} : { repo: item.record.repo }),
      ...(item.record.source === undefined ? {} : { source: item.record.source }),
      branch: item.record.branch,
      path: item.record.path,
      outcome: item.outcome,
      detail: item.detail,
    })),
    floorViews: {
      floors: report.floorViews.floors,
      written: [...report.floorViews.written],
      detail: report.floorViews.detail,
    },
    sessions: { open: report.sessions.open, detail: report.sessions.detail },
  };
}

/** The deterministic upgrade's report (design/0020-deterministic-upgrade/). */
export function workspaceUpgradeJson(report: UpgradeReport): WorkspaceUpgradeShape {
  return {
    vehicle: report.vehicle,
    converged: report.converged.map(convergeStepJson),
    ...(report.task === undefined ? {} : { task: report.task }),
    ...(report.branch === undefined ? {} : { branch: report.branch }),
    ...(report.path === undefined ? {} : { path: report.path }),
    outcome: report.outcome,
    mainLine: { name: report.mainLine.name, action: report.mainLine.action },
    stamp: { wardVersion: report.stamp.wardVersion, action: report.stamp.action },
    baselines: report.baselines,
    artifacts: report.artifacts.map((artifact) => ({
      path: artifact.path,
      action: artifact.action,
      detail: artifact.detail,
    })),
    residue: [...report.residue],
    ...(report.commit === undefined ? {} : { commit: report.commit }),
    ...(report.derived === undefined
      ? {}
      : {
          derived: report.derived.map((step) => ({
            step: step.step,
            outcome: step.outcome,
            detail: step.detail,
          })),
        }),
    ...(report.pullRequest === undefined
      ? {}
      : {
          pullRequest: {
            outcome: report.pullRequest.outcome,
            ...(report.pullRequest.url === undefined ? {} : { url: report.pullRequest.url }),
            detail: report.pullRequest.detail,
            ...(report.pullRequest.base === undefined
              ? {}
              : {
                  base: {
                    ref: report.pullRequest.base.ref,
                    outcome: report.pullRequest.base.outcome,
                    detail: report.pullRequest.base.detail,
                  },
                }),
          },
        }),
    remaining: report.remaining.map((act) => ({
      step: act.step,
      detail: act.detail,
      ...(act.command === undefined ? {} : { command: act.command }),
    })),
  };
}

/** The derived live half and the close's teardown, when a hosted session has them. */
export interface SessionOverlay {
  readonly live?: (LiveState & { readonly join?: string }) | undefined;
  readonly teardown?: Teardown | undefined;
  /** The task a floor's session is working now (design/0078-task-named-windows/). */
  readonly workingOn?: WorkingOn | undefined;
  /** The task `session open --new-task` opened for the session to work (0078). */
  readonly openedTask?: TaskMutationShape | undefined;
  /** Whether the session is its floor's attending (design/0089-floor-attending/). */
  readonly attending?: boolean | undefined;
  /** A withheld restart's notice, standing on this machine (design/0091-session-restart/). */
  readonly restartWithheld?: RestartNotice | undefined;
}

export function sessionMutationJson(
  record: SessionRecord,
  overlay: SessionOverlay = {},
): SessionMutationShape {
  return {
    id: record.id,
    // Always present, including for a record written before 0029: the scope a
    // record states, or the one a carried task implies. An agent reading this
    // never has to infer the level from which fields happen to be here.
    scope: sessionScopeOf(record),
    ...(record.task === undefined ? {} : { task: record.task }),
    ...(record.floor === undefined ? {} : { floor: record.floor }),
    purpose: record.purpose,
    workingDirectory: record.workingDirectory,
    ...(record.handle === undefined ? {} : { handle: record.handle }),
    ...(record.machine === undefined ? {} : { machine: record.machine }),
    ...(record.model === undefined ? {} : { model: record.model }),
    ...(record.effort === undefined ? {} : { effort: record.effort }),
    ...(record.parent === undefined ? {} : { parent: record.parent }),
    ...(record.continues === undefined ? {} : { continues: record.continues }),
    state: record.state,
    ...(record.events === undefined
      ? {}
      : {
          events: record.events.map((event) => ({
            event: event.event,
            at: event.at,
            ...(event.cause === undefined ? {} : { cause: event.cause }),
            ...(event.host === undefined ? {} : { host: event.host }),
            ...(event.binding === undefined ? {} : { binding: event.binding }),
            ...(event.by === undefined ? {} : { by: event.by }),
            ...(event.task === undefined ? {} : { task: event.task }),
            ...(event.session === undefined ? {} : { session: event.session }),
            ...(event.handle === undefined ? {} : { handle: event.handle }),
          })),
        }),
    openedAt: record.openedAt,
    ...(record.closedAt === undefined ? {} : { closedAt: record.closedAt }),
    ...(overlay.live === undefined ? {} : { live: liveJson(overlay.live) }),
    ...(overlay.workingOn === undefined ? {} : { workingOn: { ...overlay.workingOn } }),
    ...(overlay.attending === true ? { attending: true as const } : {}),
    ...(overlay.openedTask === undefined ? {} : { openedTask: overlay.openedTask }),
    ...(overlay.restartWithheld === undefined
      ? {}
      : {
          restartWithheld: {
            at: overlay.restartWithheld.at,
            step: overlay.restartWithheld.step,
            reason: overlay.restartWithheld.reason,
            retry: overlay.restartWithheld.retry,
          },
        }),
    ...(overlay.teardown === undefined
      ? {}
      : {
          teardown: {
            kind: overlay.teardown.kind,
            outcome: overlay.teardown.outcome,
            ...(overlay.teardown.window === undefined ? {} : { window: overlay.teardown.window }),
            detail: overlay.teardown.detail,
          },
        }),
  };
}

/** One restart row (design/0091-session-restart/), as `session restart` reports it. */
export function restartRowJson(row: RestartRow): SessionRestartRowShape {
  return {
    id: row.record.id,
    scope: sessionScopeOf(row.record),
    purpose: row.record.purpose,
    floor: row.floor,
    coordinator: row.coordinator,
    attending: row.attending,
    host: row.host,
    step: row.step,
    detail: row.detail,
    ...(row.signal === undefined ? {} : { signal: row.signal }),
    ...(row.idle === undefined ? {} : { idle: row.idle }),
    ...(row.outcome === undefined ? {} : { outcome: row.outcome }),
    ...(row.refusedAt === undefined ? {} : { refusedAt: row.refusedAt }),
    ...(row.reason === undefined ? {} : { reason: row.reason }),
    ...(row.placed === undefined ? {} : { window: { ...row.placed } }),
  };
}

/** `ward session restart --all` (design/0091-session-restart/): the plan, enacted or not. */
export function sessionRestartAllJson(
  plan: RestartPlan,
  rows: readonly RestartRow[],
  enacted: boolean,
): SessionRestartAllShape {
  return {
    machine: plan.machine,
    enacted,
    kind: plan.kind,
    ...(plan.floor === undefined ? {} : { floor: plan.floor }),
    assumeIdle: plan.assumeIdle,
    sessions: rows.map(restartRowJson),
    notHosted: plan.notHosted,
    outside: plan.outside,
  };
}

/** `ward session resume --all` (design/0068-bulk-session-resume/): the plan, enacted or not. */
export function sessionResumeAllJson(
  plan: ResumePlan,
  sessions: readonly EnactedSession[],
  enacted: boolean,
): SessionResumeAllShape {
  return {
    machine: plan.machine,
    enacted,
    kind: plan.kind,
    ...(plan.floor === undefined ? {} : { floor: plan.floor }),
    sessions: sessions.map((session) => ({
      id: session.record.id,
      scope: sessionScopeOf(session.record),
      ...(session.record.task === undefined ? {} : { task: session.record.task }),
      purpose: session.record.purpose,
      ...(session.record.machine === undefined ? {} : { machine: session.record.machine }),
      floor: session.floor,
      coordinator: session.coordinator,
      attending: session.attending,
      host: session.host,
      step: session.step,
      detail: session.detail,
      ...(session.outcome === undefined ? {} : { outcome: session.outcome }),
      ...(session.cause === undefined ? {} : { cause: session.cause }),
      live: liveJson({
        ...session.live,
        ...(session.join === undefined ? {} : { join: session.join }),
      }),
    })),
    notHosted: plan.notHosted,
    outside: plan.outside,
    summary: tally(sessions),
  };
}

/** `ward session attach --json` on a host joined from an app (design/0132-rex-host-attach-and-observe/). */
export function sessionAttachJson(located: Located): SessionAttachShape {
  const { shown } = located;
  return {
    id: located.record.id,
    host: located.live.kind,
    recreated: located.recreated,
    adopted: located.adopted,
    shown: shown.outcome === 'shown',
    ...(shown.outcome === 'shown'
      ? { client: shown.client }
      : { notShown: shown.why, reason: shown.reason }),
    where: { ...shown.where },
    live: liveJson(located.live),
  };
}

function liveJson(live: NonNullable<SessionOverlay['live']>): SessionLiveShape {
  return {
    kind: live.kind,
    state: live.state,
    floor: live.floor,
    ...(live.group === undefined ? {} : { host: live.group }),
    ...(live.window === undefined ? {} : { window: live.window }),
    ...(live.exitStatus === undefined ? {} : { exitStatus: live.exitStatus }),
    ...(live.exitSignal === undefined ? {} : { exitSignal: live.exitSignal }),
    ...(live.reason === undefined ? {} : { reason: live.reason }),
    strangers: [...live.strangers],
    ...(live.join === undefined ? {} : { join: live.join }),
    ...(live.program === undefined ? {} : { program: programJson(live.program) }),
    ...(live.restored === undefined ? {} : { restored: live.restored }),
  };
}

/** A run's own report as the `--json` documents carry it (design/0118-rex-host-first-slice/). */
export function programJson(program: ProgramState): ProgramShape {
  if (program.outcome === 'unreported') {
    return {
      state: 'unreported',
      ...(program.reason === undefined ? {} : { reason: program.reason }),
    };
  }
  return {
    state: program.state,
    ...(program.blockedOn === undefined ? {} : { blockedOn: program.blockedOn }),
    ...(program.at === undefined ? {} : { at: program.at }),
  };
}

/**
 * `ward shell adopt <shell>` (design/0027-shell-adoption/). The offering and
 * the write report share a document because they are one verb's two answers,
 * and the difference is `offeredOnly` plus whether the file rows are there —
 * so an agent reads "what is on offer and where it stands" and "what I just
 * wrote" through one shape.
 */
export function shellAdoptJson(report: AdoptionReport): ShellAdoptShape {
  return {
    shell: report.shell,
    dir: report.dir,
    offeredOnly: report.offeredOnly,
    shorthands: report.shorthands.map((shorthand) => ({
      name: shorthand.name,
      summary: shorthand.summary,
      status: shorthand.status,
      files: shorthand.files.map((file) => ({
        path: file.relativePath,
        outcome: file.outcome,
      })),
    })),
  };
}

/** `session locate` (0029): the handle resolved, found or gone, with the path either way. */
export function sessionLocateJson(location: SessionLocation): SessionLocateShape {
  return {
    id: location.record.id,
    scope: sessionScopeOf(location.record),
    ...(location.record.task === undefined ? {} : { task: location.record.task }),
    ...(location.record.floor === undefined ? {} : { floor: location.record.floor }),
    state: location.record.state,
    handle: location.handle,
    harness: location.harness,
    nativeId: location.nativeId,
    workingDirectory: location.record.workingDirectory,
    ...(location.record.machine === undefined ? {} : { machine: location.record.machine }),
    outcome: location.outcome,
    path: location.path,
    ...(location.earlier.length === 0
      ? {}
      : {
          earlier: location.earlier.map((run) => ({
            handle: run.handle,
            clearedAt: run.clearedAt,
            nativeId: run.nativeId,
            outcome: run.outcome,
            path: run.path,
          })),
        }),
    host: location.live === undefined ? null : liveJson(location.live),
  };
}

export function doctorJson(report: DoctorReport): DoctorShape {
  const finding = (f: DoctorReport['machine'][number]) => ({
    check: f.check,
    severity: f.severity,
    message: f.message,
  });
  return {
    healthy: report.healthy,
    workspaceRoot: report.workspaceRoot,
    machineName: { name: report.machineName.name, source: report.machineName.source },
    workspaceId: report.workspaceId,
    format: { ...report.format },
    agent: report.agent === null ? null : agentConfigJson(report.agent),
    machine: report.machine.map(finding),
    workspace: report.workspace.map(finding),
  };
}

/**
 * The resolved agent configuration as data (design/0028-agent-configuration/):
 * the same resolution the human reads as one doctor line, keyed so an agent
 * can act on it without parsing prose (§8). An `absent` key carries no
 * `value` — omitted, never null, and never a stand-in default: the omission
 * IS the answer, and a caller building a launch command passes no flag for it.
 */
function agentConfigJson(agent: NonNullable<DoctorReport['agent']>): DoctorShape['agent'] {
  return {
    harness: resolvedKeyJson(agent.harness),
    host: resolvedKeyJson(agent.host),
    model: resolvedKeyJson(agent.model),
    effort: resolvedKeyJson(agent.effort),
    // Copied, not aliased: the report's array is readonly, and the JSON
    // document is the caller's to keep.
    args: resolvedListJson(agent.args),
    command: resolvedListJson(agent.command),
  };
}

function resolvedListJson(resolved: Resolved<readonly string[]>): {
  provenance: AgentProvenance;
  value?: string[];
} {
  return resolved.provenance === 'absent'
    ? { provenance: 'absent' }
    : { provenance: resolved.provenance, value: [...resolved.value] };
}

function resolvedKeyJson(resolved: Resolved<string>): {
  provenance: AgentProvenance;
  value?: string;
} {
  return resolved.provenance === 'absent'
    ? { provenance: 'absent' }
    : { provenance: resolved.provenance, value: resolved.value };
}
