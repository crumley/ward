#!/usr/bin/env bun
// ward — the Ward CLI. Thin plumbing over the modules below it
// (intent/02-subsystems/07-human-shell.md): optique parses the noun/verb
// tree, the workspace modules do the work, and this layer renders results.
// See design/0001-dev-foundation/ and design/0002-store-and-workspace/.
import { join } from 'node:path';
import { group, object, or } from '@optique/core/constructs';
import { message } from '@optique/core/message';
import { multiple, optional, withDefault } from '@optique/core/modifiers';
import { argument, command, constant, option } from '@optique/core/primitives';
import { choice, integer, string } from '@optique/core/valueparser';
import { run } from '@optique/run';
import picocolors from 'picocolors';
import pkg from '../../package.json' with { type: 'json' };
import { recordRunAfterClear } from '../agent/after-clear.ts';
import {
  attachSession,
  type Ended,
  type Joined,
  joinsFromApp,
  type Located,
  observeSession,
  type Printed,
} from '../agent/attach.ts';
import { pickUpConversation } from '../agent/close-working.ts';
import {
  closeHostedSession,
  describeExit,
  type HostFlag,
  hostedBy,
  hostOf,
  type LiveState,
  liveStateOf,
} from '../agent/host.ts';
import { moveSession } from '../agent/move.ts';
import {
  bothDressed,
  type Dressed,
  dressedBy,
  dressFloor,
  refreshHosted,
  relabelHosted,
  withRelabelled,
} from '../agent/naming.ts';
import { dispatchNotice, type Nudge, nudgeFloor, untypedReasonHere } from '../agent/nudge.ts';
import { isAttending } from '../agent/placement.ts';
import {
  assessSession,
  enactRestartAll,
  leftUndone,
  planRestartAll,
  RestartRefused,
  type RestartRow,
  restartAfterTurn,
  restartSession,
  scheduleSelfRestart,
} from '../agent/restart.ts';
import {
  type EnactedSession,
  enactResumeAll,
  leftBroken,
  planResumeAll,
  type ResumePlan,
  tally,
} from '../agent/resume-all.ts';
import {
  type HostedRun,
  type LaunchedSession,
  launchSession,
  locateSession,
  resumeSession,
  UnresumableError,
} from '../agent/run.ts';
import { WardError } from '../errors.ts';
import { type PrForgeState, probeForge } from '../forge/gh.ts';
import { readConfig } from '../global/config.ts';
import { locateRepo, locateWorkspace } from '../global/locate.ts';
import { readMachine } from '../global/machine.ts';
import { configDir } from '../global/paths.ts';
import {
  listWorkspaces,
  type RegistryReport,
  registerWorkspace,
  resolutionOrder,
  setDefaultWorkspace,
  touchWorkspace,
  unregisterWorkspace,
  viewRegistry,
} from '../global/registry.ts';
import { type RestartNotice, readRestartNotice } from '../global/restart-notice.ts';
import { adapterForHandle, ambientHandle } from '../harness/index.ts';
import { fullHost, type ProgramState, restarting } from '../host/host.ts';
import { DEFAULT_DETACHED_KIND } from '../host/index.ts';
import { QMD_INSTALL } from '../search/qmd.ts';
import {
  type AdoptionReport,
  adoptionDir,
  adoptShorthands,
  diffShorthand,
  inspectAdoption,
  inspectShorthand,
  requireAdoptionShell,
  type ShorthandInspection,
} from '../shell/adopt.ts';
import { CANDIDATE_KINDS, candidates, renderCandidates } from '../shell/candidates.ts';
import { emitShellLayer } from '../shell/layer.ts';
import { FISH_SHORTHAND_NAMES, findShorthand } from '../shell/shorthands.ts';
import { requireFormatFor, requireReadableFormat } from '../store/format.ts';
import {
  type SessionRecord,
  sessionScopeOf,
  type TaskRecord,
  type WorkState,
} from '../store/types.ts';
import { FLOOR_COLORS, type FloorColor, INK, PALETTE, POOL_COLORS } from '../theme/palette.ts';
import {
  distinctAddress,
  parseTaskAddress,
  qualifiedAddress,
  taskAddress,
  taskFloor,
} from '../workspace/address.ts';
import {
  type ClaimReport,
  claimRepository,
  type Placement,
  placeByAffinity,
  recordedRepository,
  releaseRepository,
  requireRegistered,
} from '../workspace/affinity.ts';
import { appendBrief, recordBrief } from '../workspace/briefs.ts';
import {
  type CadenceSource,
  parseCadenceChange,
  REFLECTION_DEFAULTS,
  REFLECTION_KEYS,
  reflectionCadence,
} from '../workspace/cadence.ts';
import { resolveCheckout } from '../workspace/checkouts.ts';
import { contextChain, contextTarget } from '../workspace/context.ts';
import type { StepReport } from '../workspace/converge.ts';
import { createWorkspace } from '../workspace/create.ts';
import {
  type DispatchFilter,
  type DispatchStanding,
  describeSender,
  dispatchTask,
  ownDispatchFilter,
  waitedFor,
} from '../workspace/dispatch.ts';
import { type Finding, runDoctor } from '../workspace/doctor.ts';
import {
  DREAM_KEYS,
  type DreamPacket,
  dreamPacket,
  floorSizeOffRefusal,
  openDream,
  recordDream,
  setDreamCadence,
} from '../workspace/dream.ts';
import {
  type EditScope,
  floorScope,
  readEditorSources,
  taskScope,
  writeEditorWindow,
} from '../workspace/editor.ts';
import { closeFloor, type FloorCloseReport } from '../workspace/floor-close.ts';
import { type IdentityReport, setFloorIdentity } from '../workspace/floor-identity.ts';
import { type FloorMoveReport, renameFloor, renumberFloor } from '../workspace/floor-move.ts';
import {
  type FloorsResolved,
  parseFloorArg,
  resolveFloorArg,
  resolveFloorArgs,
} from '../workspace/floor-ref.ts';
import {
  describeInstalled,
  GUIDE_SUMMARIES,
  GUIDE_TOPICS,
  type GuideTopic,
  installedWorkspaceGuidance,
  readGuide,
} from '../workspace/guide.ts';
import { workspaceId } from '../workspace/identity.ts';
import { discoverWorkspace } from '../workspace/layout.ts';
import { closeCommand, rebaseCommand } from '../workspace/next.ts';
import {
  appendFloorNote,
  GROUND_FLOOR,
  openProjectReport,
  readProjects,
  requireFloorChoice,
  requireGroundFloor,
  resolveProject,
} from '../workspace/projects.ts';
import type { Publication } from '../workspace/publish.ts';
import {
  type DeliveryStanding,
  dueClause,
  openReflection,
  type ReflectionAct,
  type ReflectionDue,
  type ReflectionHint,
  type ReflectionPacket,
  type ReflectionRecordReport,
  recordReflection,
  reflectionHint,
  reflectionPacket,
  spoken,
} from '../workspace/reflection.ts';
import {
  addRepository,
  listRepositories,
  refreshRepositories,
  removeRepository,
} from '../workspace/repos.ts';
import { restoreConverged, restoreWorkspace } from '../workspace/restore.ts';
import {
  type FoundTask,
  readTasks,
  resolvableAddress,
  resolveOpenTask,
} from '../workspace/scan.ts';
import { scopeFromCwd } from '../workspace/scope.ts';
import { searchRecord } from '../workspace/search.ts';
import {
  type ContinuationScope,
  closeSession,
  continuedBy,
  describeScope,
  findSession,
  namedTaskOf,
  nameSessionTask,
  openFloorSession,
  openSession,
  openWorkspaceSession,
  readAllSessions,
  readOpenSessions,
  workingTaskOf,
} from '../workspace/sessions.ts';
import {
  filterLiftsWindow,
  forgeStates,
  glanceOrder,
  type HiddenSummary,
  inReview,
  listDispatches,
  matchesTaskFilter,
  type NeedsYouEntry,
  openPrUrls,
  projectState,
  SETTLED_AFTER_DAYS,
  type SessionRun,
  type SessionStatus,
  type StatusReport,
  settledProject,
  settledTask,
  statusReport,
  type TaskDetail,
  type TaskFilter,
  type TaskStatus,
  taskDetail,
  vacantProject,
  workingOnOf,
} from '../workspace/status.ts';
import {
  mergeWorkspaceBranch,
  refuseStewardshipCopy,
  stewardshipEnclosure,
} from '../workspace/steward.ts';
import { moveTasks, type TaskMoveReport } from '../workspace/task-move.ts';
import {
  addTaskPr,
  type CloseReport,
  closeTask,
  openTask,
  removeTaskPr,
  setTaskState,
} from '../workspace/tasks.ts';
import { selfServiceUpgrade, type UpgradeReport, upgradeWorkspace } from '../workspace/upgrade.ts';
import { readWhoami } from '../workspace/whoami.ts';
import {
  createWorkspaceWorktree,
  createWorktree,
  listWorktrees,
  type RebaseReport,
  readTaskWorktrees,
  rebaseTaskWorktrees,
  standsOutside,
  type WorktreeStatus,
  worktreePlacement,
} from '../workspace/worktrees.ts';
import { callerIsAgent, declaredSession } from './caller.ts';
import {
  colorSupported,
  enterInvocation,
  type Invocation,
  invocation,
  parserColors,
  processInvocation,
} from './invocation.ts';
import {
  contextJson,
  doctorJson,
  dreamCadenceJson,
  dreamOpenJson,
  dreamPacketJson,
  dreamRecordJson,
  editJson,
  guideIndexJson,
  guideJson,
  printJson,
  projectClaimJson,
  projectCloseJson,
  projectIdentityJson,
  projectListJson,
  projectNoteJson,
  projectOpenJson,
  projectRenameJson,
  projectRenumberJson,
  reflectionCadenceJson,
  reflectionOpenJson,
  reflectionPacketJson,
  reflectionRecordJson,
  repoAddJson,
  repoListJson,
  repoPathJson,
  repoRefreshJson,
  repoRemoveJson,
  restartRowJson,
  type SessionOverlay,
  searchJson,
  sessionAttachJson,
  sessionLocateJson,
  sessionMutationJson,
  sessionRestartAllJson,
  sessionResumeAllJson,
  shellAdoptJson,
  statusJson,
  taskBriefJson,
  taskCloseJson,
  taskDispatchesJson,
  taskDispatchJson,
  taskListJson,
  taskMoveJson,
  taskMutationJson,
  taskShowJson,
  whoamiJson,
  workspaceCreateJson,
  workspaceListJson,
  workspaceMergeJson,
  workspacePathJson,
  workspaceRegistryJson,
  workspaceRestoreJson,
  workspaceUpgradeJson,
  worktreeCreateJson,
  worktreeListJson,
  worktreeRebaseJson,
} from './json.ts';
import { describeWhereabouts, shownLines } from './located.ts';
import { exitWhenFlushed, installPipeSafeConsole, pipeSafeStdout, writeOut } from './output.ts';
import { refreshDisplay } from './progress.ts';
import { allSchemasJson, type SessionMoveShape, verbSchemaJson } from './schema.ts';
import {
  askToClose,
  type ExitHistory,
  exitDecision,
  type OnExit,
  type OnUnresumable,
  unresumableDecision,
} from './session-exit.ts';
import {
  anyRepoName,
  floorNumber,
  repoName,
  schemaVerb,
  sessionId,
  taskIdentity,
  workspaceBranch,
  workspaceIdentity,
} from './suggest.ts';
import { resolveTaskArgs, taskArg } from './task-args.ts';
import { isMachineryInvocation, recordInvocation } from './telemetry.ts';
import { atStartLead, PLAIN, whoamiLines } from './whoami.ts';

// A declared agent gets deterministic output: no ANSI, whatever the terminal
// or CI environment would otherwise negotiate (the §8 asymmetry — color is a
// human-audience cue). Interactive affordances, when the shell grows them,
// must branch on the same predicate and never block an agent caller.
// Chosen per invocation, in `main` (design/0074-in-process-cli-tests/): the
// palette is a function of the caller's environment and terminal, and an
// in-process run is a new caller in the same module.
let pc: ReturnType<typeof picocolors.createColors> = picocolors;

/**
 * `--json`: the machine-readable form of a verb — read verbs since 0005,
 * mutation reports since design/0015-mutation-json/.
 */
function jsonFlag() {
  return option('--json', {
    description: message`Emit the result as JSON on stdout (a stable, documented shape).`,
  });
}

/**
 * `task brief --append` (design/0130-floor-size-and-brief-append/), shared by
 * both arities as `--unlink` is by `task pr`'s.
 */
function briefAppendFlag() {
  return option('--append', {
    description: message`Add FILE at the end of the brief as a new section, under a heading with the day and the session adding it; the brief as it stood is kept byte for byte.`,
  });
}

/**
 * `task pr --unlink` (design/0046-task-pr-unlink/): take a PR out of the set
 * rather than add it — the record correction for a PR withdrawn from the work.
 */
function unlinkFlag() {
  return option('--unlink', {
    description: message`Remove URL from the task's PR set instead (a PR withdrawn from the work).`,
  });
}

/**
 * Lift the settled-work window (design/0036-floor-addressed-tasks/): the
 * glanceable surfaces hide work closed longer ago than the window, and this
 * is the one flag that shows all of it. Its own help says what it lifts, so
 * the window is discoverable from `--help` and not only from the footer.
 */
function allFlag() {
  return option('--all', {
    description: message`Include settled work — tasks and floors closed more than a week ago.`,
  });
}

/**
 * `--on-exit` (design/0038-machine-bound-sessions/): the answer to the
 * question Ward asks when a foreground run exits, given in advance. `ask` is
 * the default and degrades to `keep` wherever asking is impossible — a
 * declared agent, a `--json` invocation, a caller with no terminal — so every
 * non-interactive invocation keeps the behavior it has always had.
 */
/**
 * `--detach` / `--foreground` (design/0031-detached-session-hosting/): where
 * this one launch is hosted, over the configured `agent.host`. `--detach`
 * refuses when no detached host can be had; `--foreground` forces the
 * baseline. Neither names a tool: the detached host is the configured one.
 */
function detachFlag() {
  return option('--detach', {
    description: message`Host the run detached (agent.host, else tmux), so it outlives this terminal. Refused when no detached host is usable.`,
  });
}

function foregroundFlag() {
  return option('--foreground', {
    description: message`Run in this terminal, whatever agent.host says.`,
  });
}

function onExitOption() {
  return option('--on-exit', choice(['ask', 'keep', 'close']), {
    description: message`When the run exits: ask whether to close the session (default, humans at a terminal only), keep it open, or close it.`,
  });
}

function onExitFlag() {
  return withDefault(onExitOption(), 'ask' as const);
}

/**
 * `--on-unresumable` (design/0123-bare-rooms-and-replacing-unresumable/): the
 * answer, given in advance, to the question Ward asks when the session to be
 * joined or resumed has no history on the machine it ran on. `ask` is the
 * default and degrades to `keep` for an agent, a `--json` invocation and a
 * caller with no terminal, which get the refusal as they always did.
 */
function onUnresumableOption() {
  return option('--on-unresumable', choice(['ask', 'keep', 'replace']), {
    description: message`When the session has no history to resume on the machine it ran on: ask whether to close it and open a fresh session in its place (default, humans at a terminal only, defaulting to no), keep it open and refuse, or replace it.`,
  });
}

const workspaceCreate = command(
  'create',
  object({
    action: constant('workspace-create'),
    path: argument(string({ metavar: 'PATH' })),
    json: jsonFlag(),
  }),
  {
    brief: message`Create a Ward workspace at PATH (a path that already is one is refused).`,
  },
);

// The gated, Ward-managed merge (design/0019-stewardship-worktrees/): the
// human's act that lands a stewardship branch on the workspace's own main
// line. The noun is the workspace because the main line being merged into is
// the workspace's own — the verb reads true at the level the act operates on.
const workspaceMerge = command(
  'merge',
  object({
    action: constant('workspace-merge'),
    branch: argument(workspaceBranch()),
    preview: option('--preview', {
      description: message`Show what would merge (commit count and diff stat) without merging.`,
    }),
    json: jsonFlag(),
  }),
  {
    brief: message`Land a stewardship branch on the workspace's own main line (the gated merge).`,
  },
);

// Restore (design/0021-restore-from-clone/): the record re-materializing the
// world after a fresh clone — canonical checkouts re-cloned, worktrees
// re-created from surviving branches, lost work named. The converse of every
// other verb: it changes disk to match the record and writes no record.
const workspaceRestore = command(
  'restore',
  object({
    action: constant('workspace-restore'),
    json: jsonFlag(),
  }),
  {
    brief: message`Re-materialize repos/ and the worktrees under floors/ from the record (a fresh clone's verb).`,
  },
);

// The deterministic upgrade (design/0020-deterministic-upgrade/): a tool act
// that writes into TASK's stewardship worktree — untouched installed
// artifacts to current defaults, missing ones installed, customized ones left
// byte-untouched and named as reconciliation residue — then previewed and
// landed through the 0019 rails (workspace merge, the gated act).
const workspaceUpgrade = command(
  'upgrade',
  object({
    action: constant('workspace-upgrade'),
    task: optional(argument(taskIdentity('TASK'))),
    json: jsonFlag(),
  }),
  {
    brief: message`Upgrade installed artifacts deterministically, into TASK's workspace worktree.`,
  },
);

// The machine-level registry (design/0024-global-config-registry/): which
// workspaces exist on this machine, which is the default, which was used
// last. Convenience only — the boundary in
// intent/01-concepts/06-workspace-lifecycle.md — so every one of these verbs
// touches global state and nothing else.
const workspaceRegister = command(
  'register',
  object({
    action: constant('workspace-register'),
    path: optional(argument(string({ metavar: 'PATH' }))),
    json: jsonFlag(),
  }),
  {
    brief: message`Register a workspace on this machine (default: the one containing this directory).`,
  },
);

const workspaceUnregister = command(
  'unregister',
  object({
    action: constant('workspace-unregister'),
    target: argument(workspaceIdentity()),
    json: jsonFlag(),
  }),
  { brief: message`Drop a workspace from the registry — the registry only, nothing on disk.` },
);

const workspaceList = command(
  'list',
  object({ action: constant('workspace-list'), json: jsonFlag() }),
  { brief: message`List the registered workspaces, most recently used first.` },
);

const workspaceDefault = command(
  'default',
  object({
    action: constant('workspace-default'),
    target: argument(workspaceIdentity()),
    json: jsonFlag(),
  }),
  { brief: message`Set the default workspace — what ward answers from outside any workspace.` },
);

const workspacePath = command(
  'path',
  object({
    action: constant('workspace-path'),
    name: optional(argument(workspaceIdentity())),
    json: jsonFlag(),
  }),
  { brief: message`Print a registered workspace's absolute path (the default when unnamed).` },
);

const workspace = command(
  'workspace',
  or(
    workspaceCreate,
    workspaceMerge,
    workspaceRestore,
    workspaceUpgrade,
    workspaceRegister,
    workspaceUnregister,
    workspaceList,
    workspaceDefault,
    workspacePath,
  ),
  { brief: message`Operate on a workspace.` },
);

const repoAdd = command(
  'add',
  object({
    action: constant('repo-add'),
    source: argument(string({ metavar: 'SOURCE' })),
    name: optional(option('--name', string({ metavar: 'NAME' }))),
    // A checkout Ward does not own (design/0065-external-checkouts-and-repo-commands/):
    // SOURCE is where it already stands, and nothing is cloned or moved. The
    // same spelling binds an already-registered external repository on a
    // machine that has not said where its checkout is.
    external: option('--external', {
      description: message`Register against the checkout already standing at SOURCE, outside the workspace: never cloned, moved, or deleted. Also binds an external repository on this machine.`,
    }),
    json: jsonFlag(),
  }),
  {
    brief: message`Register a repository: clone a URL, adopt a local checkout, or use one in place (--external).`,
  },
);

const repoRefresh = command(
  'refresh',
  object({
    action: constant('repo-refresh'),
    name: optional(argument(repoName())),
    // Opt-in at the flag; a human's `repo.refresh.stash: true` preference
    // supplies the default where the flag is absent (cmdRepoRefresh) — nothing
    // below the CLI layer reads configuration (design/0023-refresh-concurrency-ux/).
    stash: option('--stash', {
      description: message`Stash a dirty checkout, refresh it, then restore the stash (a conflicted pop is reported, never resolved).`,
    }),
    json: jsonFlag(),
  }),
  { brief: message`Fetch and fast-forward canonical checkouts to their main lines.` },
);

// Registration's converse (design/0033-repo-remove/): the record and the
// checkout go together, gated on the checkout carrying no evidence of
// unrecorded work — a worktree of an open task, a dirty tree, a stash entry,
// an unlanded branch — with every refusal naming its remedy.
const repoRemove = command(
  'remove',
  object({
    action: constant('repo-remove'),
    name: argument(repoName()),
    json: jsonFlag(),
  }),
  {
    brief: message`Unregister a repository and delete its canonical checkout (refused while work depends on it).`,
  },
);

const repoList = command('list', object({ action: constant('repo-list'), json: jsonFlag() }), {
  brief: message`List the registered repositories.`,
});

// Works from any directory (design/0024-global-config-registry/): without
// --workspace the search runs current → default → most recently used, and the
// first workspace whose record registers the name answers.
const repoPath = command(
  'path',
  object({
    action: constant('repo-path'),
    name: argument(anyRepoName()),
    workspace: optional(
      option('--workspace', workspaceIdentity(), {
        description: message`Ask exactly this workspace (a registered name, or any workspace's path).`,
      }),
    ),
    json: jsonFlag(),
  }),
  { brief: message`Print the absolute path of a repository's canonical checkout.` },
);

const repo = command('repo', or(repoAdd, repoRefresh, repoRemove, repoList, repoPath), {
  brief: message`Operate on the workspace's registered repositories.`,
});

// The interactive shell layer (design/0025-fish-shell-layer/): `init` emits
// the shorthands a human installs, `candidates` is the feed that emitted
// script calls back into. Both live under one noun for the reason
// `ward completion <shell>` holds both its halves — the script and the thing
// the script asks — so the layer and its plumbing can never drift apart.
const shellInit = command(
  'init',
  object({ action: constant('shell-init'), shell: argument(string({ metavar: 'SHELL' })) }),
  {
    brief: message`Emit the shell layer of shorthands (wrr, wrcd, wwcd, wws, wsa, wso, wsr, wsc, ws) — redirect it into your shell config.`,
  },
);

const shellCandidates = command(
  'candidates',
  object({
    action: constant('shell-candidates'),
    kind: argument(choice([...CANDIDATE_KINDS], { metavar: 'KIND' })),
    // Narrows `coordinators` to one floor's attending, for `wsa N`
    // (design/0059-session-shorthands/, design/0089-floor-attending/): one
    // line or none, so `wsa N` never picks; the other kinds ignore it.
    floor: optional(option('--floor', floorNumber())),
  }),
  {
    brief: message`Machinery: one NAME<TAB>CUE line per candidate, for the emitted shell layer to pick from.`,
  },
);

// Adoption (design/0027-shell-adoption/): the other install style, where the
// human takes a shorthand as a file they own rather than sourcing a layer
// ward keeps fresh. `adopt` is the verb because that is the operation — the
// human is taking ownership of a definition ward offered, not letting a
// package manager put something under management (intent's "verbs read true
// to the operation"). `diff` is its own verb rather than a flag on `adopt`
// for the same reason: it writes nothing, and a flag that makes a verb not do
// its verb reads false.
const shellAdopt = command(
  'adopt',
  object({
    action: constant('shell-adopt'),
    shell: argument(string({ metavar: 'SHELL' })),
    names: multiple(argument(choice([...FISH_SHORTHAND_NAMES], { metavar: 'NAME' }))),
    all: option('--all', {
      description: message`Adopt every shorthand ward offers.`,
    }),
    dir: optional(
      option('--dir', string({ metavar: 'PATH' }), {
        description: message`Write into this fish config root instead of the live one (for a dotfiles repo).`,
      }),
    ),
    force: option('--force', {
      description: message`Replace a file that carries no ward marker — one you wrote yourself.`,
    }),
    json: jsonFlag(),
  }),
  {
    brief: message`Adopt ward's fish shorthands as files you own; name none to see what is offered.`,
  },
);

const shellDiff = command(
  'diff',
  object({
    action: constant('shell-diff'),
    shell: argument(string({ metavar: 'SHELL' })),
    names: multiple(argument(choice([...FISH_SHORTHAND_NAMES], { metavar: 'NAME' }))),
    dir: optional(
      option('--dir', string({ metavar: 'PATH' }), {
        description: message`Read from this fish config root instead of the live one.`,
      }),
    ),
  }),
  {
    brief: message`Show what an adopted shorthand holds against what this ward would write.`,
  },
);

const shell = command('shell', or(shellInit, shellCandidates, shellAdopt, shellDiff), {
  brief: message`The interactive shell layer — mnemonic shorthands that work from any directory.`,
});

const project = command(
  'project',
  or(
    command(
      'open',
      object({
        action: constant('project-open'),
        slug: argument(string({ metavar: 'SLUG' })),
        repo: multiple(option('--repo', repoName())),
        // A string, read by requireFloorChoice: the refusal of a bad number
        // is Ward's own, naming what to do instead (design/0077).
        floor: optional(
          option('--floor', string({ metavar: 'N' }), {
            description: message`The floor's number — any from 1 to 999 that no floor has ever held or retired. Left out, the floor takes the next.`,
          }),
        ),
        emoji: optional(
          option('--emoji', string({ metavar: 'EMOJI' }), {
            description: message`The floor's emoji — one that fits what the floor is about, and that no other open floor wears. Left out, Ward picks one.`,
          }),
        ),
        color: optional(
          option('--color', choice([...POOL_COLORS], { metavar: 'COLOR' }), {
            description: message`The floor's color, by name. Left out, Ward picks the one fewest open floors wear.`,
          }),
        ),
        json: jsonFlag(),
      }),
      {
        brief: message`Open a project; it takes the next floor number, or the one --floor names. --emoji names its emoji; --repo claims a repository for it.`,
      },
    ),
    command(
      'claim',
      object({
        action: constant('project-claim'),
        floor: argument(floorNumber()),
        repo: argument(repoName()),
        json: jsonFlag(),
      }),
      {
        brief: message`Claim a repository for a floor: the routing default for tasks opened against it.`,
      },
    ),
    command(
      'release',
      object({
        action: constant('project-release'),
        floor: argument(floorNumber()),
        repo: argument(string({ metavar: 'NAME' })),
        json: jsonFlag(),
      }),
      { brief: message`Drop a floor's claim on a repository.` },
    ),
    command(
      'list',
      object({ action: constant('project-list'), all: allFlag(), json: jsonFlag() }),
      { brief: message`List projects with their derived status.` },
    ),
    command(
      'identity',
      object({
        action: constant('project-identity'),
        floor: argument(floorNumber()),
        color: optional(
          option('--color', choice([...FLOOR_COLORS], { metavar: 'COLOR' }), {
            description: message`The floor's color, by name: blue, green, orange, purple, yellow, teal, red, pink, brown, gray. (silver is the ground floor's.)`,
          }),
        ),
        emoji: optional(
          option('--emoji', string({ metavar: 'EMOJI' }), {
            description: message`The floor's emoji — one that fits what the floor is about, and that no other open floor wears.`,
          }),
        ),
        json: jsonFlag(),
      }),
      {
        brief: message`Set a floor's color or emoji, and dress its host in them. With neither, re-dress the host.`,
      },
    ),
    command(
      'rename',
      object({
        action: constant('project-rename'),
        floor: argument(floorNumber()),
        slug: argument(string({ metavar: 'SLUG' })),
        json: jsonFlag(),
      }),
      {
        brief: message`Give a floor a new slug: its record, its view, its tasks' worktrees and its host follow. Its number and addresses stay.`,
      },
    ),
    command(
      'renumber',
      object({
        action: constant('project-renumber'),
        // A string, not a floor reference: of two floors on one number, only
        // the directory names one, and Ward reads that itself.
        floor: argument(string({ metavar: 'FLOOR' })),
        number: argument(string({ metavar: 'N' })),
        json: jsonFlag(),
      }),
      {
        brief: message`Give a floor another number, once: its record, tasks, sessions, hand-offs, view, worktrees and host follow. Old addresses name nothing afterwards.`,
      },
    ),
    command(
      'close',
      object({
        action: constant('project-close'),
        floor: argument(floorNumber()),
        abandonTasks: option('--abandon-tasks', {
          description: message`Close the floor's open tasks as abandoned with it. A task whose work would be lost — an open pull request, uncommitted changes, commits never proposed — is still refused, by name.`,
        }),
        json: jsonFlag(),
      }),
      {
        brief: message`Close a floor for good: its sessions close, its claims are released, its view and host grouping go. Refused while it has open tasks. Its record and number stay.`,
      },
    ),
    command(
      'note',
      object({
        action: constant('project-note'),
        floor: argument(floorNumber()),
        text: argument(string({ metavar: 'TEXT' })),
        json: jsonFlag(),
      }),
      {
        brief: message`Append one dated fact to a floor's notes.md — what the next session there needs.`,
      },
    ),
  ),
  { brief: message`Operate on projects (floors).` },
);

// Reflection (design/0069-floor-reflection/): three verbs around a judgement
// Ward does not make. `packet` says what there is to read, `open` builds the
// stewardship vehicle, `record` writes down what was covered. Landing is the
// existing gated merge.
const reflection = command(
  'reflection',
  or(
    command(
      'packet',
      object({
        action: constant('reflection-packet'),
        floor: argument(floorNumber('any')),
        json: jsonFlag(),
      }),
      {
        brief: message`What a floor's reflection would read: closed tasks since the last one, their sessions, and where each history stands.`,
      },
    ),
    command(
      'open',
      object({
        action: constant('reflection-open'),
        floor: argument(floorNumber('any')),
        json: jsonFlag(),
      }),
      {
        brief: message`Open a floor's reflection: a ground-floor task and a worktree of the workspace's own repository to propose in.`,
      },
    ),
    command(
      'record',
      object({
        action: constant('reflection-record'),
        floor: argument(floorNumber('any')),
        file: optional(argument(string({ metavar: 'FILE' }))),
        delivers: multiple(
          option('--delivers', taskIdentity('ADDRESS'), {
            description: message`A task, on any floor, that carries one of the reflection's lessons into a repository; repeat for each. Added to what the reflection already names: with no FILE and the reflection merged, to the floor's latest landed reflection, on the main line.`,
          }),
        ),
        json: jsonFlag(),
      }),
      {
        brief: message`Record a floor's reflection from the summary in FILE (- for stdin) and commit it, with the notes changes, on its branch; with no FILE, commit a revision of the notes under the record as written, or, once it has merged, add --delivers tasks to it.`,
      },
    ),
    // The cadence (design/0113-reflection-due/): when a floor is due a
    // reflection. With no rule named it shows; with one it sets and commits.
    command(
      'cadence',
      object({
        action: constant('reflection-cadence'),
        floor: optional(
          option('--floor', floorNumber('any'), {
            description: message`The floor whose own cadence to show or set. Left out, the workspace's defaults, which every floor inherits per rule.`,
          }),
        ),
        tasks: optional(
          option('--tasks', string({ metavar: 'N|off|default' }), {
            description: message`Due once this many closed tasks wait on a reflection; off turns the count rule off; default drops the setting here so it is inherited.`,
          }),
        ),
        days: optional(
          option('--days', string({ metavar: 'N|off|default' }), {
            description: message`Due once the oldest closed task no reflection has covered closed more than this many days ago; off and default as for --tasks.`,
          }),
        ),
        off: option('--off', {
          description: message`Turn the reminder off here: both rules off.`,
        }),
        json: jsonFlag(),
      }),
      {
        brief: message`Show or set when a floor is due a reflection: a count of unreflected closed tasks, or the age of the oldest (defaults 5 tasks, 14 days).`,
      },
    ),
  ),
  { brief: message`Reflect on a floor's finished work, proposed on a stewardship branch.` },
);

// Dream (design/0114-dream/): reflection's three acts over the notes
// themselves — every floor's in one pass, or one floor's with --floor.
const dream = command(
  'dream',
  or(
    command(
      'packet',
      object({
        action: constant('dream-packet'),
        floor: optional(
          option('--floor', floorNumber('any'), {
            description: message`Focus on this floor's notes and the ground floor's.`,
          }),
        ),
        json: jsonFlag(),
      }),
      {
        brief: message`What a dream would tidy: every floor's notes, with their sizes and ages, and the repositories each may be checked against.`,
      },
    ),
    command(
      'open',
      object({
        action: constant('dream-open'),
        floor: optional(
          option('--floor', floorNumber(), {
            description: message`Focus the dream on this floor's notes and the ground floor's.`,
          }),
        ),
        json: jsonFlag(),
      }),
      {
        brief: message`Open a dream: a ground-floor task and a worktree of the workspace's own repository to tidy the notes in.`,
      },
    ),
    command(
      'record',
      object({
        action: constant('dream-record'),
        file: optional(argument(string({ metavar: 'FILE' }))),
        json: jsonFlag(),
      }),
      {
        brief: message`Record the open dream from the summary in FILE (- for stdin) and commit it, with the notes changes, on its branch; with no FILE, commit a revision of the notes under the record as written.`,
      },
    ),
    // The dream's part of the workspace's cadence (design/0114-dream/), set
    // as the reflection cadence is: with no rule named it shows. With --floor,
    // one floor's own size (design/0120-note-dates-and-floor-dream-size/).
    command(
      'cadence',
      object({
        action: constant('dream-cadence'),
        floor: optional(
          option('--floor', floorNumber('any'), {
            description: message`Show or set this floor's own size, which raises or lowers the workspace's for it; the clock stays the workspace's.`,
          }),
        ),
        bytes: optional(
          option('--bytes', string({ metavar: 'N|off|default' }), {
            description: message`Due once a floor's notes reach this many bytes; off turns the size rule off for every floor (a floor may raise or lower its size, never turn it off); default drops the setting so the level below applies (the workspace's for a floor, else Ward's).`,
          }),
        ),
        days: optional(
          option('--days', string({ metavar: 'N|off|default' }), {
            description: message`Due once this many days have passed since the last dream of every floor, with the notes changed since; off and default as for --bytes.`,
          }),
        ),
        off: option('--off', {
          description: message`Turn the reminder off: both rules off, for the whole workspace (refused with --floor).`,
        }),
        json: jsonFlag(),
      }),
      {
        brief: message`Show or set when the notes are due a dream: a floor's notes past a size (each floor may set its own), or days since the last dream (defaults 16384 bytes, 30 days).`,
      },
    ),
  ),
  { brief: message`Tidy the notes across the workspace, proposed on a stewardship branch.` },
);

const task = command(
  'task',
  or(
    command(
      'open',
      object({
        action: constant('task-open'),
        slug: argument(string({ metavar: 'SLUG' })),
        project: optional(option('--project', floorNumber())),
        repo: multiple(option('--repo', repoName())),
        purpose: optional(option('--purpose', string({ metavar: 'TEXT' }))),
        json: jsonFlag(),
      }),
      {
        brief: message`Open a task, bare or under a floor — --repo records what it touches and can place it.`,
      },
    ),
    // Filters (design/0049-task-list-filters/): fetch the rows wanted rather
    // than the whole history. They AND together, compose with --all, and an
    // unmatched filter is an empty listing, never an error.
    command(
      'list',
      object({
        action: constant('task-list'),
        slug: optional(
          option('--slug', string({ metavar: 'TEXT' }), {
            description: message`Only tasks whose slug contains TEXT (case-insensitive).`,
          }),
        ),
        state: optional(
          option('--state', choice(['active', 'paused', 'closed'], { metavar: 'STATE' }), {
            description: message`Only tasks in this state — closed reaches all settled history, no --all needed.`,
          }),
        ),
        floor: optional(
          option('--floor', floorNumber('any'), {
            description: message`Only tasks on this floor.`,
          }),
        ),
        repo: optional(
          option('--repo', repoName(), {
            description: message`Only tasks that record touching this repository.`,
          }),
        ),
        all: allFlag(),
        json: jsonFlag(),
      }),
      {
        brief: message`List tasks, open and closed — settled ones hidden unless --all; filter by slug, state, floor, repo.`,
      },
    ),
    // The one-screen answer (design/0043-task-next-surface/): where one task
    // stands, and the single next step derived from it. A read verb — no
    // lock, no writes — so it resolves closed tasks too, behind the same
    // settled-work window every glanceable surface obeys.
    command(
      'show',
      object({
        action: constant('task-show'),
        code: optional(argument(taskIdentity('ADDRESS'))),
        all: allFlag(),
        json: jsonFlag(),
      }),
      {
        brief: message`Where one task stands and what comes next. ADDRESS is inferred inside a task's worktree.`,
      },
    ),
    command(
      'pause',
      object({
        action: constant('task-pause'),
        code: optional(argument(taskIdentity('ADDRESS'))),
        json: jsonFlag(),
      }),
      { brief: message`Set a task down, resumable. ADDRESS is inferred inside a task's worktree.` },
    ),
    command(
      'resume',
      object({
        action: constant('task-resume'),
        code: optional(argument(taskIdentity('ADDRESS'))),
        json: jsonFlag(),
      }),
      { brief: message`Pick a paused task back up. ADDRESS is inferred inside a task's worktree.` },
    ),
    command(
      'pr',
      // Two arities, the one-argument form first: optique commits to the first
      // alternative whose full parse succeeds, so `pr URL` binds URL and
      // `pr ADDRESS URL` falls through to the explicit form.
      or(
        object({
          action: constant('task-pr'),
          url: argument(string({ metavar: 'URL' })),
          unlink: unlinkFlag(),
          json: jsonFlag(),
        }),
        object({
          action: constant('task-pr'),
          code: argument(taskIdentity('ADDRESS')),
          url: argument(string({ metavar: 'URL' })),
          unlink: unlinkFlag(),
          json: jsonFlag(),
        }),
      ),
      {
        brief: message`Link a pull request to a task (--unlink removes one). ADDRESS is inferred inside a task's worktree.`,
      },
    ),
    command(
      'brief',
      // Two arities, as `task pr` has: `brief FILE` inside a task's worktree,
      // `brief ADDRESS FILE` anywhere. The body comes from a file, never an
      // inline string (intent/02-subsystems/07-human-shell.md, long free text
      // accepts a file); `-` reads it from stdin.
      or(
        object({
          action: constant('task-brief'),
          file: argument(string({ metavar: 'FILE' })),
          append: briefAppendFlag(),
          json: jsonFlag(),
        }),
        object({
          action: constant('task-brief'),
          code: argument(taskIdentity('ADDRESS')),
          file: argument(string({ metavar: 'FILE' })),
          append: briefAppendFlag(),
          json: jsonFlag(),
        }),
      ),
      {
        brief: message`Record a task's brief from FILE (- for stdin), replacing any brief it had; --append adds FILE as a dated section at its end instead.`,
      },
    ),
    // The hand-off (design/0067-floor-dispatch/): `task open` with a
    // recipient. It opens the task on the floor named, records the brief with
    // it, and records who handed it over — then tells that floor's session,
    // when one is running where Ward can type to it.
    command(
      'dispatch',
      object({
        action: constant('task-dispatch'),
        slug: argument(string({ metavar: 'SLUG' })),
        to: option('--to', floorNumber(), {
          description: message`The floor the work is handed to.`,
        }),
        brief: option('--brief', string({ metavar: 'FILE' }), {
          description: message`The task's brief (- for stdin): what the receiving floor reads.`,
        }),
        repo: multiple(option('--repo', repoName())),
        purpose: optional(option('--purpose', string({ metavar: 'TEXT' }))),
        json: jsonFlag(),
      }),
      {
        brief: message`Hand a task to another floor: open it there with its brief, record who sent it, tell that floor.`,
      },
    ),
    command(
      'dispatches',
      object({
        action: constant('task-dispatches'),
        from: optional(
          option('--from', floorNumber('any'), {
            description: message`Only hand-offs sent from this floor.`,
          }),
        ),
        to: optional(
          option('--to', floorNumber('any'), {
            description: message`Only hand-offs sent to this floor.`,
          }),
        ),
        state: optional(
          option('--state', choice(['pending', 'picked-up', 'closed'], { metavar: 'STATE' }), {
            description: message`Only hand-offs standing here — closed reaches all settled history.`,
          }),
        ),
        mine: option('--mine', {
          description: message`Only the hand-offs your own floor (or session) sent.`,
        }),
        all: allFlag(),
        json: jsonFlag(),
      }),
      {
        brief: message`Where hand-offs between floors stand: pending, picked up, or closed and how.`,
      },
    ),
    // Moving tasks between floors (design/0082-task-move/): one open task with
    // everything it holds, taking the next room on the target floor, or any
    // number of closed ones, re-homed with their rooms where they can keep them.
    command(
      'move',
      object({
        action: constant('task-move'),
        codes: multiple(argument(taskIdentity('ADDRESS'))),
        to: option('--to', floorNumber(), {
          description: message`The floor the task moves to.`,
        }),
        slug: optional(
          option('--slug', string({ metavar: 'TEXT' }), {
            description: message`With --from: also every closed task on that floor whose slug contains TEXT.`,
          }),
        ),
        from: optional(
          option('--from', floorNumber('any'), {
            description: message`The floor --slug chooses closed tasks from.`,
          }),
        ),
        json: jsonFlag(),
      }),
      {
        brief: message`Move a task to another floor: an open one with its worktrees and sessions, taking the next room there; closed ones in batches, keeping their rooms. A floor session working it follows with: ward session move ID --floor N --task ADDRESS.`,
      },
    ),
    command(
      'close',
      object({
        action: constant('task-close'),
        code: argument(taskIdentity('ADDRESS')),
        outcome: withDefault(
          option('--outcome', choice(['delivered', 'abandoned'])),
          'delivered' as const,
        ),
        assumeIdle: option('--assume-idle', {
          description: message`Your word, in place of Ward's idle check, for each floor session working the task whose run Ward cannot read (in the foreground, on another machine, or a harness or host whose idle or draft this build cannot see): you have looked, and it sits idle at an empty prompt with nothing you need kept running. The close then closes it and ends what of its run is here. A run Ward reads busy, at a question, or holding background work is refused all the same. An agent passes it only when its human asks.`,
        }),
        json: jsonFlag(),
      }),
      {
        brief: message`Close a task: PR set resolved, worktrees torn down, the sessions working it closed, outcome recorded.`,
      },
    ),
  ),
  { brief: message`Operate on tasks — the unit of trackable work.` },
);

const worktree = command(
  'worktree',
  or(
    command(
      'create',
      object({
        action: constant('worktree-create'),
        task: optional(argument(taskIdentity('TASK'))),
        repo: optional(option('--repo', repoName())),
        // The workspace's own repository is registered nowhere and has no name
        // in the repository set, so it is addressed plainly rather than by a
        // faked registration (design/0019-stewardship-worktrees/).
        workspace: option('--workspace', {
          description: message`Anchor in the workspace's own repository (the stewardship case).`,
        }),
        branch: optional(option('--branch', string({ metavar: 'NAME' }))),
        // design/0140-worktree-on-remote-branch/
        track: option('--track', {
          description: message`Work on the branch origin already holds: start at its tip and track it.`,
        }),
        json: jsonFlag(),
      }),
      {
        brief: message`Create a deliverable worktree off the refreshed main line (--repo NAME or --workspace).`,
      },
    ),
    command(
      'rebase',
      object({
        action: constant('worktree-rebase'),
        task: optional(argument(taskIdentity('TASK'))),
        json: jsonFlag(),
      }),
      {
        brief: message`Rebase a task's worktrees onto the refreshed main line, never through a dirty tree.`,
      },
    ),
    command('list', object({ action: constant('worktree-list'), json: jsonFlag() }), {
      brief: message`List worktrees across all tasks.`,
    }),
  ),
  { brief: message`Operate on task worktrees.` },
);

// Sessions (design/0029-launched-sessions/): with no TASK, `session open`
// opens a session at WORKSPACE scope — or, with `--floor N`, at that floor's
// (design/0051-floor-scope-sessions/) — and LAUNCHES the agent in it: Ward
// assigns the handle before the process starts, so nothing is ever hand-copied
// and the handle costs the agent's context nothing. With a TASK it stays the
// record-only verb 0004 built (reading the handle from the harness run the
// caller stands in); `--handle` is the record-only path at workspace and floor
// scope, for a session Ward did not start.
const session = command(
  'session',
  or(
    command(
      'open',
      object({
        action: constant('session-open'),
        task: optional(argument(taskIdentity('TASK'))),
        purpose: optional(
          option('--purpose', string({ metavar: 'TEXT' }), {
            description: message`What the session is for. Optional at workspace and floor scope (recorded as "Coordinating work · opened <time>", or "Coordinating floor N · …"); a task session states one.`,
          }),
        ),
        floor: optional(
          option('--floor', floorNumber(), {
            description: message`Open the session at this floor's scope — responsible for the floor's outcome, standing at the workspace root.`,
          }),
        ),
        working: optional(
          option('--task', taskIdentity('ADDRESS'), {
            description: message`Open a floor's session working this open task of its floor: its window and its harness run take the task's name. Implies --floor.`,
          }),
        ),
        newTask: optional(
          option('--new-task', string({ metavar: 'SLUG' }), {
            description: message`Open a task on the floor first, then the floor's session working it, in one step: --purpose is both of theirs. Needs --floor, or a --repo that a floor claims.`,
          }),
        ),
        repo: multiple(
          option('--repo', repoName(), {
            description: message`With --new-task: a registered repository the new task touches (repeatable) — and, with no --floor, the floor that claims it.`,
          }),
        ),
        handle: optional(option('--handle', string({ metavar: 'TEXT' }))),
        dir: optional(option('--dir', string({ metavar: 'PATH' }))),
        detach: detachFlag(),
        foreground: foregroundFlag(),
        onExit: onExitFlag(),
        json: jsonFlag(),
      }),
      {
        brief: message`Open a session: with no TASK, at workspace or --floor scope, launching the agent.`,
      },
    ),
    command(
      'resume',
      object({
        action: constant('session-resume'),
        id: optional(argument(sessionId())),
        all: option('--all', {
          description: message`Every open session whose latest run was hosted, instead of one ID: print the plan — what would come back, coordinator first, then floor by floor — and start nothing.`,
        }),
        go: option('--go', {
          description: message`With --all: enact the plan — start every session it marks resume, detached, one after another.`,
        }),
        floor: optional(
          option('--floor', floorNumber(), {
            description: message`With --all: only the sessions whose window belongs in this floor's host.`,
          }),
        ),
        detach: detachFlag(),
        foreground: foregroundFlag(),
        // Optional here, not defaulted: --all must tell "not given" from "ask".
        onExit: optional(onExitOption()),
        onUnresumable: optional(onUnresumableOption()),
        json: jsonFlag(),
      }),
      {
        brief: message`Re-attach to a session's agent run, in the directory it ran in — or, with --all, plan and bring back every hosted session.`,
      },
    ),
    command(
      'restart',
      object({
        action: constant('session-restart'),
        id: optional(argument(sessionId())),
        all: option('--all', {
          description: message`Every open session whose run is live in its host, instead of one ID: print the plan — which would restart and which are busy — and restart nothing.`,
        }),
        go: option('--go', {
          description: message`With --all: enact the plan — restart every session it marks restart, one after another.`,
        }),
        floor: optional(
          option('--floor', floorNumber(), {
            description: message`With --all: only the sessions whose window belongs in this floor's host.`,
          }),
        ),
        assumeIdle: option('--assume-idle', {
          description: message`Your word, in place of Ward's idle check: you have looked at each run this restarts and it sits idle at an empty, ordinary prompt, with no work you need kept running. Restart it even where Ward cannot tell idle from busy (a pi run). A run Ward reads busy is refused all the same: your word stands in for a reading Ward cannot make, never against one it made. The exit is typed at the prompt as keys: if a run is in fact mid-turn it ends at once and that turn is cut off, and anything the run is still doing when it exits is stopped. A question, a dialog, a draft on the line, background work Ward can see, and a run that does not end in time are still refused, and a restart from inside still waits for its own turn to end. An agent passes it only when its human asks.`,
        }),
        // The restart helper's own form (design/0091-session-restart/): never typed by hand.
        afterTurn: option('--after-turn', { hidden: true }),
        json: jsonFlag(),
      }),
      {
        brief: message`End a session's live run cleanly while it is idle and start the same conversation again in its window — or, with --all, plan and do that for every live hosted session.`,
      },
    ),
    command(
      'attach',
      object({
        action: constant('session-attach'),
        id: argument(sessionId()),
        onUnresumable: withDefault(onUnresumableOption(), 'ask' as const),
        json: jsonFlag(),
      }),
      {
        brief: message`Join a detached session's live window, taking part — re-created from the record when it is gone; in Rex, bring its tab to the front in the Rex app.`,
      },
    ),
    command('observe', object({ action: constant('session-observe'), id: argument(sessionId()) }), {
      brief: message`Watch a detached session's live window, read-only — its one window alone; in Rex, print its screen once.`,
    }),
    command(
      'task',
      object({
        action: constant('session-task'),
        id: argument(sessionId()),
        task: optional(argument(taskIdentity('ADDRESS'))),
        clear: option('--clear', {
          description: message`Set the task down: the session reads as its floor's again.`,
        }),
        json: jsonFlag(),
      }),
      {
        brief: message`Name the task a floor's session is working — or, with --clear, set it down.`,
      },
    ),
    command(
      'move',
      object({
        action: constant('session-move'),
        id: argument(sessionId()),
        floor: optional(
          option('--floor', floorNumber(), {
            description: message`The floor the conversation moves to: a new floor session continues it there.`,
          }),
        ),
        workspace: option('--workspace', {
          description: message`Move it to workspace scope instead: a new workspace session continues it.`,
        }),
        task: optional(
          option('--task', taskIdentity('ADDRESS'), {
            description: message`An open task on the target floor for the new session to work.`,
          }),
        ),
        purpose: optional(
          option('--purpose', string({ metavar: 'TEXT' }), {
            description: message`The new record's purpose (default: the old one's).`,
          }),
        ),
        json: jsonFlag(),
      }),
      {
        brief: message`Carry a session's conversation to another floor: its record closes, a new one continues the same run there.`,
      },
    ),
    command(
      'show',
      object({
        action: constant('session-show'),
        id: argument(sessionId('any')),
        json: jsonFlag(),
      }),
      { brief: message`One session's record, open or closed — its scope, state, and trail.` },
    ),
    command(
      'locate',
      object({
        action: constant('session-locate'),
        id: argument(sessionId('any')),
        json: jsonFlag(),
      }),
      { brief: message`Resolve a session's handle to its harness history — found, or gone.` },
    ),
    command(
      'close',
      object({
        action: constant('session-close'),
        id: argument(sessionId()),
        json: jsonFlag(),
      }),
      { brief: message`Close a session record; closed stays closed.` },
    ),
  ),
  {
    brief: message`Open, resume, attach, observe, name the task of, move, show, locate, and close agent sessions.`,
  },
);
const status = command(
  'status',
  object({ action: constant('status'), all: allFlag(), json: jsonFlag() }),
  { brief: message`Where everything stands — derived from the leaves, never stored.` },
);

const doctor = command('doctor', object({ action: constant('doctor'), json: jsonFlag() }), {
  brief: message`Check machine preconditions and, inside a workspace, its integrity.`,
});

// The reading rule as one command (design/0057-context-from-root/): every
// AGENTS.md from the workspace root down to PATH. A read verb — no lock.
const context = command(
  'context',
  object({
    action: constant('context'),
    path: optional(argument(string({ metavar: 'PATH' }))),
    json: jsonFlag(),
  }),
  {
    brief: message`Every AGENTS.md from the workspace root down to PATH (default: here), root first.`,
  },
);

// Where the caller stands (design/0104-whoami/): the session its declaration
// names, held against the record, with what waits on it. A read verb — no lock.
const whoami = command(
  'whoami',
  object({
    action: constant('whoami'),
    // The form a harness runs for a session Ward launched
    // (design/0106-whoami-at-start/): the same answer under one line saying
    // what it is, nothing at all for a caller the record cannot vouch for,
    // and never a failure.
    atStart: option('--at-start', {
      description: message`As a harness runs it when a session starts: silent unless the declared session is recorded, and never an error.`,
    }),
    // The handle the run was launched under, which Ward writes into the
    // command it passes that run (design/0107-record-run-after-clear/): with
    // it, a clear the harness reports moves the record to the run the clear
    // began.
    launchedAs: optional(
      option('--launched-as', string({ metavar: 'HANDLE' }), {
        description: message`With --at-start: the handle Ward launched this run under, so a clear inside it moves the record to the new run.`,
      }),
    ),
    json: jsonFlag(),
  }),
  {
    brief: message`Where you stand: your session, checked against the record, its floor and task, and what waits on it.`,
  },
);

// The record searched by content (design/0095-record-search/): a read verb —
// no store lock — that refreshes the workspace's own qmd index, kept outside
// the workspace, before it searches. Flags follow the precedent qmd
// integrations set: TERM, `-n/--max`, `--json`.
const search = command(
  'search',
  object({
    action: constant('search'),
    term: argument(string({ metavar: 'TERM' })),
    max: withDefault(
      option('-n', '--max', integer({ min: 1 }), {
        description: message`Maximum results to show.`,
      }),
      20,
    ),
    json: jsonFlag(),
  }),
  {
    brief: message`Search the workspace record by content; hits name their task, floor, or session.`,
  },
);

// The guidance this build ships (design/0105-guide/): read from the build,
// so it matches the verbs the caller is about to run whatever the workspace's
// installed copy says. Needs no workspace, like `schema`.
const guide = command(
  'guide',
  object({
    action: constant('guide'),
    topic: optional(argument(choice([...GUIDE_TOPICS], { metavar: 'TOPIC' }))),
    json: jsonFlag(),
  }),
  {
    brief: message`The guidance this build ships, matched to its verbs — topics: workspace, floor, terms.`,
  },
);

// The self-describing contract (design/0008-json-shape-home/): the verb is
// named by its own CLI words (`ward schema task list`), so discovering a
// shape and invoking its verb agree by construction. Needs no workspace —
// the contract is the build's, not the record's.
const schema = command(
  'schema',
  object({
    action: constant('schema'),
    verb: multiple(argument(schemaVerb())),
  }),
  {
    brief: message`Emit the JSON Schema of a --json read verb's output (all verbs when none given).`,
  },
);

// An editor window at a scope (design/0141-edit-at-a-scope/): the floor's
// or the task's VS Code workspace file, written into the floor's view, then
// opened with this machine's editor command. A declared agent is given the
// file and no window.
const edit = command(
  'edit',
  object({
    action: constant('edit'),
    scope: optional(argument(string({ metavar: 'FLOOR|ADDRESS' }))),
    noOpen: option('--no-open', {
      description: message`Write the window's file and print its path; open nothing.`,
    }),
    json: jsonFlag(),
  }),
  {
    brief: message`Open an editor window on a floor or a task (default: the task whose worktree you stand in).`,
  },
);

const version = object({
  version: option('-v', '--version', {
    description: message`Print the ward version.`,
  }),
});

const cli = or(
  group('Where things stand', or(status, whoami, doctor, search, context)),
  group('Work', or(project, task, worktree, edit, reflection, dream)),
  group('Sessions', session),
  group('The workspace', or(workspace, repo, shell)),
  group('Reference', or(guide, schema)),
  version,
);

/**
 * The CLI, as a callable (design/0074-in-process-cli-tests/): answer one
 * invocation — its arguments, terminal, input, output and exit — against the
 * process's environment and working directory. The bin entry at the foot of
 * this file hands it the process's own invocation; the in-process runner
 * (in-process.ts) hands it one that captures.
 */
export async function main(invoked: Invocation): Promise<void> {
  const leave = enterInvocation(invoked);
  try {
    await answer(invoked);
  } finally {
    leave();
  }
}

async function answer(invoked: Invocation): Promise<void> {
  // Output first, before anything can print (design/0048-pipe-safe-output/):
  // every console write is routed through tracked stream writes, so a document
  // larger than a pipe's buffer arrives whole and every exit waits for it.
  installPipeSafeConsole();

  // Local usage telemetry, armed before anything can exit: one row per
  // invocation — read verbs included — appended at process exit so it carries
  // the outcome, covers optique's own help/usage exits, and costs the command
  // nothing while it runs (design/0013-telemetry-and-serialized-writes/).
  recordInvocation(invoked.argv);

  // The registry's recency, kept current before anything can exit
  // (design/0024-global-config-registry/): an invocation from inside a
  // registered workspace is what makes it the most recently used one, which is
  // what `ward` falls back to from elsewhere. Awaited so nothing dangles, and
  // it is a single small read in the steady state — the write happens only when
  // the order actually changes. The interaction layer's own machinery — a
  // completion callback, a shell-layer candidate feed — is not usage
  // (design/0022-shell-completion/ IF-002, design/0025-fish-shell-layer/), so
  // it never churns the MRU.
  await touchInvokedWorkspace(invoked.argv);

  // The palette, from the same rule picocolors applies to a process at load,
  // read from this invocation; a declared agent never gets color.
  pc = picocolors.createColors(!callerIsAgent() && colorSupported(invoked));

  // Bare `ward` (no arguments) keeps its 0001 behavior — version plus a help
  // pointer — handled before optique, whose or-of-commands rejects empty input.
  // Completion never reaches here: both the script generation and the per-TAB
  // callback carry `completion <shell> …` (design/0022-shell-completion/).
  if (invoked.argv.length === 0) {
    printVersion(false);
    await exitWhenFlushed(0);
  }

  // `completion: 'command'` adds `ward completion <shell>` — the script
  // generator AND the per-TAB callback the generated script calls back into, so
  // suggestions are derived from this very tree and can never drift from it
  // (design/0022-shell-completion/). Awaited because the dynamic suggesters in
  // suggest.ts read the record asynchronously, which makes the whole parser
  // async-mode; nothing else about parsing changes.
  const parsed = await run(cli, {
    programName: 'ward',
    args: invoked.argv,
    colors: parserColors(invoked),
    help: 'option',
    completion: 'command',
    // Help, usage errors, and completion leave through the same flushed door as
    // every verb (design/0048-pipe-safe-output/): a completion script or help
    // page bigger than a pipe's buffer must arrive whole too.
    stdout: (line) => writeOut(`${line}\n`),
    stderr: (line) => console.error(line),
    onExit: (code) => exitWhenFlushed(code) as never,
  });

  try {
    // A floor named by its slug becomes its number here, once, before any verb
    // runs (design/0088-floor-by-slug/): every verb below takes numbers. A bare
    // room is refused to a declared agent here too, naming the full address
    // (design/0123-bare-rooms-and-replacing-unresumable/): every verb below takes text.
    const result = await resolveTaskArgs(
      await resolveFloors(parsed),
      callerIsAgent(),
      requireWorkspace,
    );
    if ('action' in result) {
      switch (result.action) {
        case 'workspace-create':
          await cmdWorkspaceCreate(result.path, result.json);
          break;
        case 'workspace-merge':
          await cmdWorkspaceMerge(result.branch, result.preview, result.json);
          break;
        case 'workspace-restore':
          await cmdWorkspaceRestore(result.json);
          break;
        case 'workspace-upgrade':
          await cmdWorkspaceUpgrade(result.task, result.json);
          break;
        case 'workspace-register': {
          const report = await registerWorkspace(result.path ?? process.cwd());
          renderRegistry(report, result.json);
          break;
        }
        case 'workspace-unregister': {
          renderRegistry(await unregisterWorkspace(result.target), result.json);
          break;
        }
        case 'workspace-default': {
          renderRegistry(await setDefaultWorkspace(result.target), result.json);
          break;
        }
        case 'workspace-list':
          await cmdWorkspaceList(result.json);
          break;
        case 'workspace-path': {
          // Nothing but the path on stdout: this verb exists to be substituted
          // into a shell command (`cd (ward workspace path)`), so any extra
          // line would land in the caller's argument.
          const listing = await locateWorkspace(result.name);
          if (result.json) printJson(workspacePathJson(listing));
          else console.log(listing.path);
          break;
        }
        case 'repo-path':
          await cmdRepoPath(result.name, result.workspace, result.json);
          break;
        case 'shell-init':
          // stdout carries the script and nothing else — it is redirected into
          // a file the shell will source (§18: Ward emits, the human installs).
          // The emitted bytes are `emitShellLayer`'s, because doctor compares an
          // installed file against them (design/0026-shell-staleness-doctor/).
          writeOut(emitShellLayer(result.shell));
          break;
        case 'shell-candidates': {
          // Machinery, and shaped like it: one NAME<TAB>CUE line per candidate,
          // no color, no header, and NOTHING on an empty set — a picker with no
          // candidates is an empty picker, never an error in the human's shell
          // mid-keystroke (§20).
          const found = await candidates(result.kind, process.cwd(), result.floor);
          if (found.length > 0) console.log(renderCandidates(found));
          break;
        }
        case 'shell-adopt':
          await cmdShellAdopt(result.shell, result.names, {
            all: result.all,
            force: result.force,
            json: result.json,
            ...(result.dir === undefined ? {} : { dir: result.dir }),
          });
          break;
        case 'shell-diff':
          await cmdShellDiff(result.shell, result.names, result.dir);
          break;
        case 'repo-add':
          await cmdRepoAdd(result.source, result.name, result.external, result.json);
          break;
        case 'repo-refresh':
          await cmdRepoRefresh(result.name, result.json, result.stash);
          break;
        case 'repo-remove':
          await cmdRepoRemove(result.name, result.json);
          break;
        case 'repo-list':
          await cmdRepoList(result.json);
          break;
        case 'project-open': {
          const root = await requireMutableWorkspace();
          // Validated before anything is written: a claim on an unregistered
          // name routes nothing, so it is a bad argument, not a stored fact.
          for (const name of result.repo) requireRegistered(root, name);
          const chosen = result.floor === undefined ? undefined : requireFloorChoice(result.floor);
          const { record, moved } = await openProjectReport(root, result.slug, {
            repositories: result.repo,
            ...(chosen === undefined ? {} : { floor: chosen }),
            ...(result.color === undefined ? {} : { color: result.color }),
            ...(result.emoji === undefined ? {} : { emoji: result.emoji }),
          });
          if (result.json) {
            printJson(projectOpenJson(record, chosen !== undefined, moved));
            break;
          }
          console.log(
            `${pc.green('opened')} floor ${pc.bold(String(record.floor))} — ` +
              `${floorGlyph(record)}${record.slug}${floorColorCue(record)}` +
              (record.repositories === undefined
                ? ''
                : pc.dim(` (claims ${record.repositories.join(', ')})`)),
          );
          // A claim taken from another floor is said as `project claim` says
          // it (design/0139-claim-held-twice/), with the work it left behind.
          for (const report of moved) renderClaim(report);
          break;
        }
        case 'project-claim': {
          const root = await requireMutableWorkspace();
          const report = await claimRepository(root, result.floor, result.repo);
          if (result.json) {
            printJson(projectClaimJson(report, report.staying));
            break;
          }
          renderClaim(report);
          break;
        }
        case 'project-release': {
          const root = await requireMutableWorkspace();
          const report = await releaseRepository(root, result.floor, result.repo);
          if (result.json) {
            printJson(projectClaimJson(report));
            break;
          }
          console.log(
            report.outcome === 'absent'
              ? pc.dim(`floor ${report.project.floor} does not claim ${report.repository}`)
              : `${pc.yellow('released')} ${report.repository} from floor ` +
                  `${pc.bold(String(report.project.floor))} — ${report.project.slug}`,
          );
          break;
        }
        case 'project-list':
          await cmdProjectList(result.all, result.json);
          break;
        case 'project-identity': {
          const root = await requireMutableWorkspace();
          const report = await setFloorIdentity(root, result.floor, {
            ...(result.color === undefined ? {} : { color: result.color }),
            ...(result.emoji === undefined ? {} : { emoji: result.emoji }),
          });
          // The record first, then the live half: a host already standing is
          // dressed where it stands, never re-created.
          // A Rex group is dressed by its name alone: the floor's emoji at
          // the head of the group's and its tabs' (design/0137-rex-floor-identity/).
          const hosts = bothDressed(
            await dressFloor(
              root,
              result.floor,
              hostOf(DEFAULT_DETACHED_KIND),
              DEFAULT_DETACHED_KIND,
            ),
            dressedBy(await relabelHosted(root, hostOf('rex')), result.floor),
          );
          if (result.json) {
            printJson(projectIdentityJson(report, hosts));
            break;
          }
          renderIdentity(report, hosts);
          break;
        }
        case 'project-rename': {
          const root = await requireMutableWorkspace();
          const caller = declaredSession();
          const report = await renameFloor(root, result.floor, result.slug, {
            ...(caller === undefined ? {} : { caller }),
          });
          if (result.json) {
            printJson(projectRenameJson(report));
            break;
          }
          renderRename(report);
          break;
        }
        case 'project-renumber': {
          const root = await requireMutableWorkspace();
          const caller = declaredSession();
          const report = await renumberFloor(root, result.floor, result.number, {
            ...(caller === undefined ? {} : { caller }),
          });
          if (result.json) {
            printJson(projectRenumberJson(report));
            break;
          }
          renderRenumber(report);
          break;
        }
        case 'project-close': {
          const root = await requireMutableWorkspace();
          const caller = declaredSession();
          const handle = ambientHandle() ?? undefined;
          const report = await closeFloor(root, result.floor, {
            abandonTasks: result.abandonTasks,
            ...(caller === undefined ? {} : { caller }),
            ...(handle === undefined ? {} : { handle }),
          });
          if (result.json) {
            printJson(projectCloseJson(report));
            break;
          }
          renderFloorClose(report);
          break;
        }
        case 'project-note': {
          const root = await requireMutableWorkspace();
          const report = await appendFloorNote(root, result.floor, result.text);
          if (result.json) {
            printJson(projectNoteJson(report));
            break;
          }
          console.log(
            `${pc.green('noted')} on floor ${pc.bold(String(report.floor))} — ${report.slug}` +
              pc.dim(` (${report.path}${report.seeded ? ', seeded' : ''})`),
          );
          break;
        }
        case 'reflection-packet': {
          const packet = await reflectionPacket(await requireWorkspace(), result.floor);
          if (result.json) {
            printJson(reflectionPacketJson(packet));
            break;
          }
          renderReflectionPacket(packet);
          break;
        }
        case 'reflection-open': {
          const report = await openReflection(await requireMutableWorkspace(), result.floor);
          if (result.json) {
            printJson(reflectionOpenJson(report));
            break;
          }
          console.log(
            `${pc.green(report.outcome)} the reflection of floor ${pc.bold(String(report.floor))} — ` +
              `${report.slug}: task ${pc.bold(report.task)}, branch ${report.branch}\n` +
              `  ${report.path} ${pc.dim(`(${report.tasks} closed task${report.tasks === 1 ? '' : 's'} to cover)`)}\n` +
              `  a reflection may change: ${report.editable.join(', ')}`,
          );
          renderReflectionActs(report.remaining);
          break;
        }
        case 'reflection-cadence': {
          await cmdReflectionCadence(result);
          break;
        }
        case 'reflection-record': {
          const root = await requireMutableWorkspace();
          const text =
            result.file === undefined
              ? undefined
              : result.file === '-'
                ? await invocation().readStdin()
                : await readSummaryFile(result.file);
          const report = await recordReflection(
            root,
            result.floor,
            text,
            declaredSession(),
            result.delivers,
          );
          if (result.json) {
            printJson(reflectionRecordJson(report));
            break;
          }
          if (report.landed === true) {
            renderLandedDelivery(report);
            break;
          }
          console.log(
            `${pc.green(report.outcome)} reflection ${report.number} of floor ` +
              `${pc.bold(String(report.floor))} — ${report.slug} ` +
              pc.dim(`(${report.path}, commit ${report.commit} on ${report.branch})`) +
              `\n  covers ${report.tasks} closed task${report.tasks === 1 ? '' : 's'} and ` +
              `${report.sessions} session${report.sessions === 1 ? '' : 's'}` +
              (report.unread.length === 0
                ? ''
                : `; ${report.unread.length} with no history readable here`) +
              (report.outcome === 'unchanged'
                ? '\n  nothing to revise — the notes are as last committed'
                : '') +
              (report.changed.length === 0
                ? '\n  proposes no change to the notes'
                : `\n  proposes changes to ${report.changed.join(', ')}`) +
              alreadyNamedLine(report.alreadyNamed) +
              report.deliveries
                .map((delivery) => `\n  delivers ${renderDelivery(delivery)}`)
                .join(''),
          );
          renderReflectionActs(report.remaining);
          break;
        }
        case 'dream-packet': {
          const packet = await dreamPacket(await requireWorkspace(), result.floor);
          if (result.json) {
            printJson(dreamPacketJson(packet));
            break;
          }
          renderDreamPacket(packet);
          break;
        }
        case 'dream-open': {
          const report = await openDream(await requireMutableWorkspace(), result.floor);
          if (result.json) {
            printJson(dreamOpenJson(report));
            break;
          }
          console.log(
            `${pc.green(report.outcome)} a dream of ` +
              (report.focus === undefined
                ? 'every floor'
                : `floor ${pc.bold(String(report.focus))}`) +
              `: task ${pc.bold(report.task)}, branch ${report.branch}\n  ${report.path}\n` +
              `  a dream may change: ${report.editable.join(', ')}`,
          );
          renderReflectionActs(report.remaining);
          break;
        }
        case 'dream-cadence': {
          // A floor may raise or lower its size, never turn it off
          // (design/0130-floor-size-and-brief-append/): --off with a floor is
          // refused whatever stands beside it.
          if (result.off && result.floor !== undefined) {
            throw floorSizeOffRefusal(result.floor, '--off');
          }
          if (result.off && (result.bytes !== undefined || result.days !== undefined)) {
            throw new WardError(
              '--off sets both rules off — name it alone, or set --bytes and --days',
            );
          }
          const bytes = result.off
            ? 'off'
            : result.bytes === undefined
              ? undefined
              : parseCadenceChange('--bytes', result.bytes);
          const days = result.off
            ? 'off'
            : result.days === undefined
              ? undefined
              : parseCadenceChange('--days', result.days);
          const writes = bytes !== undefined || days !== undefined;
          const root = writes ? await requireMutableWorkspace() : await requireWorkspace();
          const report = await setDreamCadence(
            root,
            {
              ...(bytes === undefined ? {} : { bytes }),
              ...(days === undefined ? {} : { days }),
            },
            result.floor,
          );
          if (result.json) {
            printJson(dreamCadenceJson(report));
            break;
          }
          const said = report.outcome === 'shown' ? '' : ` — ${pc.green(report.outcome)}`;
          const whose =
            report.floor === undefined ? 'the workspace' : `floor ${String(report.floor)}`;
          console.log(`Dream cadence of ${pc.bold(whose)}${said}`);
          for (const key of DREAM_KEYS) {
            const setting = report.effective[key];
            console.log(
              `  ${key.padEnd(5)} ${String(setting.value).padEnd(5)} ${pc.dim(DREAM_SOURCE_WORDS[setting.from])}`,
            );
          }
          if (report.off) {
            console.log(
              pc.dim(
                report.floor === undefined
                  ? '\nthe reminder is off: nothing says the notes are due'
                  : `\nthe reminder is off for floor ${report.floor}: nothing says its notes are due`,
              ),
            );
          }
          if (report.floor !== undefined && report.recorded.bytes === 'off') {
            console.log(
              pc.dim(
                `\nfloor ${report.floor}'s record turns its size off, which a floor may not do: ` +
                  "it is held to the workspace's size — clear it: " +
                  `ward dream cadence --floor ${report.floor} --bytes default`,
              ),
            );
          }
          break;
        }
        case 'dream-record': {
          const root = await requireMutableWorkspace();
          const text =
            result.file === undefined
              ? undefined
              : result.file === '-'
                ? await invocation().readStdin()
                : await readSummaryFile(result.file);
          const report = await recordDream(root, text, declaredSession());
          if (result.json) {
            printJson(dreamRecordJson(report));
            break;
          }
          const { before, after } = report.notes;
          console.log(
            `${pc.green(report.outcome)} dream ${report.number} ` +
              pc.dim(`(${report.path}, commit ${report.commit} on ${report.branch})`) +
              (report.outcome === 'unchanged'
                ? '\n  nothing to revise — the notes are as last committed'
                : '') +
              (report.changed.length === 0
                ? '\n  proposes no change to the notes'
                : `\n  proposes changes to ${report.changed.join(', ')}`) +
              `\n  the notes: ${before.notes} notes in ${before.bytes} bytes before, ` +
              `${after.notes} in ${after.bytes} after`,
          );
          renderReflectionActs(report.remaining);
          break;
        }
        case 'task-open': {
          const root = await requireMutableWorkspace();
          for (const name of result.repo) requireRegistered(root, name);
          const placement = await placeTask(root, result.project, result.repo);
          const opened = await openTask(root, result.slug, {
            floor: placement.floor ?? (await requireGroundFloor(root)),
            ...(result.repo.length === 0 ? {} : { repositories: result.repo }),
            ...(result.purpose === undefined ? {} : { purpose: result.purpose }),
          });
          if (result.json) {
            printJson(taskMutationJson(opened.record, taskAddress(opened)));
            break;
          }
          console.log(
            `${pc.green('opened')} ${pc.bold(taskAddress(opened))} — ${opened.record.slug}` +
              renderPlacement(placement, opened.record.floor),
          );
          break;
        }
        case 'task-list':
          await cmdTaskList(
            {
              ...(result.slug === undefined ? {} : { slug: result.slug }),
              ...(result.state === undefined ? {} : { state: result.state }),
              ...(result.floor === undefined ? {} : { floor: result.floor }),
              ...(result.repo === undefined ? {} : { repo: result.repo }),
            },
            result.all,
            result.json,
          );
          break;
        case 'task-show': {
          const target = await resolveTaskTarget(
            result.code,
            'ward task show ADDRESS',
            result.json,
            'read',
          );
          await cmdTaskShow(target.root, target.code, result.all, result.json);
          break;
        }
        case 'task-pause': {
          const target = await resolveTaskTarget(
            result.code,
            'ward task pause ADDRESS',
            result.json,
          );
          const paused = await setTaskState(target.root, target.code, 'paused');
          if (result.json) {
            printJson(
              taskMutationJson(paused.record, await resolvableAddress(target.root, paused)),
            );
            break;
          }
          console.log(
            `${pc.yellow('paused')} ${pc.bold(await resolvableAddress(target.root, paused))} — ${paused.record.slug}`,
          );
          break;
        }
        case 'task-resume': {
          const target = await resolveTaskTarget(
            result.code,
            'ward task resume ADDRESS',
            result.json,
          );
          const resumed = await setTaskState(target.root, target.code, 'active');
          if (result.json) {
            printJson(
              taskMutationJson(resumed.record, await resolvableAddress(target.root, resumed)),
            );
            break;
          }
          console.log(
            `${pc.green('resumed')} ${pc.bold(await resolvableAddress(target.root, resumed))} — ${resumed.record.slug}`,
          );
          break;
        }
        case 'task-pr': {
          const code = 'code' in result ? result.code : undefined;
          const target = await resolveTaskTarget(code, 'ward task pr ADDRESS URL', result.json);
          const linked = result.unlink
            ? await removeTaskPr(target.root, target.code, result.url)
            : await addTaskPr(target.root, target.code, result.url);
          if (result.json) {
            printJson(
              taskMutationJson(linked.record, await resolvableAddress(target.root, linked)),
            );
            break;
          }
          console.log(
            (result.unlink
              ? `${pc.green('unlinked')} ${result.url} from ${pc.bold(await resolvableAddress(target.root, linked))} `
              : `${pc.green('linked')} ${result.url} to ${pc.bold(await resolvableAddress(target.root, linked))} `) +
              pc.dim(`(${linked.record.prs.length} in the set)`),
          );
          break;
        }
        case 'task-brief': {
          const code = 'code' in result ? result.code : undefined;
          const target = await resolveTaskTarget(code, 'ward task brief ADDRESS FILE', result.json);
          const text =
            result.file === '-' ? await invocation().readStdin() : await readBriefFile(result.file);
          const report = await (result.append ? appendBrief : recordBrief)(
            target.root,
            target.code,
            text,
            declaredSession(),
          );
          if (result.json) {
            printJson(taskBriefJson(report));
            break;
          }
          const done =
            report.appended === undefined
              ? report.replaced
                ? 'replaced'
                : 'recorded'
              : `added '${report.appended.heading}' to`;
          console.log(
            `${pc.green(done)} the brief for ` +
              `${pc.bold(report.address)} ${pc.dim(`(${report.path})`)}`,
          );
          break;
        }
        case 'task-dispatch':
          await cmdTaskDispatch(
            result.slug,
            result.to,
            result.brief,
            result.repo,
            result.purpose,
            result.json,
          );
          break;
        case 'task-dispatches':
          await cmdTaskDispatches(
            {
              ...(result.from === undefined ? {} : { from: result.from }),
              ...(result.to === undefined ? {} : { to: result.to }),
              ...(result.state === undefined ? {} : { state: result.state }),
            },
            result.mine,
            result.all,
            result.json,
          );
          break;
        case 'task-move': {
          const root = await requireMutableWorkspace();
          const caller = declaredSession();
          const report = await moveTasks(root, result.codes, result.to, {
            ...(caller === undefined ? {} : { caller }),
            ...(result.slug === undefined ? {} : { slug: result.slug }),
            ...(result.from === undefined ? {} : { from: result.from }),
          });
          if (result.json) {
            printJson(taskMoveJson(report));
            break;
          }
          renderTaskMove(report);
          break;
        }
        case 'task-close':
          await cmdTaskClose(result.code, result.outcome, result.assumeIdle, result.json);
          break;
        case 'worktree-create': {
          const target = await resolveTaskTarget(
            result.task,
            'ward worktree create ADDRESS --repo NAME | --workspace',
            result.json,
          );
          // With no `--repo` and no `--workspace`, the task's own record can
          // answer — but only when it names exactly one repository
          // (design/0037-repo-floor-affinity/). Several, or none, is not a guess
          // Ward gets to make, and the refusal is the one that always stood.
          const repo =
            result.repo ??
            (result.workspace
              ? undefined
              : recordedRepository(await resolveOpenTask(target.root, target.code)));
          if (result.workspace === (repo !== undefined)) {
            throw new WardError(
              'name the worktree source: --repo NAME for a registered repository, or ' +
                "--workspace for the workspace's own (exactly one of the two)",
            );
          }
          if (result.track && repo === undefined) {
            throw new WardError(
              "--track places a worktree on a registered repository's remote branch — " +
                "the workspace's own repository has no remote it is cut from (--repo NAME)",
            );
          }
          const created: Awaited<ReturnType<typeof createWorktree>> =
            repo === undefined
              ? await createWorkspaceWorktree(target.root, target.code, result.branch)
              : await createWorktree(target.root, target.code, repo, result.branch, {
                  track: result.track,
                });
          if (result.json) {
            printJson(
              worktreeCreateJson(
                created.task.record.code,
                await resolvableAddress(target.root, created.task),
                created.record,
              ),
            );
            break;
          }
          console.log(
            `${pc.green('created')} ${created.record.path} ` +
              pc.dim(
                `(${created.record.repo ?? "the workspace's own repository"}, ` +
                  `branch ${created.record.branch}, deliverable)`,
              ),
          );
          if (created.tracking !== undefined) {
            console.log(pc.dim(`  at ${created.tracking}'s tip, tracking it`));
          }
          // Made outside the workspace by its repository's command (0065): say
          // where the floor reaches it, since that is the path to work through.
          if (standsOutside(created.record)) {
            console.log(
              pc.dim(
                `  reached from ${worktreePlacement(created.task, created.record.branch)} — ` +
                  'work through that path, so its floor is on the way down',
              ),
            );
          }
          break;
        }
        case 'worktree-rebase': {
          const target = await resolveTaskTarget(
            result.task,
            'ward worktree rebase ADDRESS',
            result.json,
          );
          await cmdWorktreeRebase(target.root, target.code, result.json);
          break;
        }
        case 'worktree-list':
          await cmdWorktreeList(result.json);
          break;
        case 'session-open':
          await cmdSessionOpen(
            result.task,
            result.floor,
            result.working,
            { slug: result.newTask, repo: result.repo },
            result.purpose,
            result.handle,
            result.dir,
            hostFlagOf(result.detach, result.foreground),
            result.onExit,
            result.json,
          );
          break;
        case 'session-resume': {
          const id = resumeTarget(result);
          if (id === undefined) {
            await cmdSessionResumeAll(result.go, result.floor, result.json);
            break;
          }
          await cmdSessionResume(
            id,
            hostFlagOf(result.detach, result.foreground),
            result.onExit ?? 'ask',
            result.onUnresumable ?? 'ask',
            result.json,
          );
          break;
        }
        case 'session-restart': {
          const id = restartTarget(result);
          if (id === undefined) {
            await cmdSessionRestartAll(result.go, result.floor, result.assumeIdle, result.json);
          } else await cmdSessionRestart(id, result.afterTurn, result.assumeIdle, result.json);
          break;
        }
        case 'session-attach':
          await cmdSessionJoin('attach', result.id, result.onUnresumable, result.json);
          break;
        case 'session-observe':
          await cmdSessionJoin('observe', result.id);
          break;
        case 'session-task':
          await cmdSessionTask(result.id, result.task, result.clear, result.json);
          break;
        case 'session-move':
          await cmdSessionMove(
            result.id,
            result.floor,
            result.workspace,
            result.task,
            result.purpose,
            result.json,
          );
          break;
        case 'session-show':
          await cmdSessionShow(result.id, result.json);
          break;
        case 'session-locate':
          await cmdSessionLocate(result.id, result.json);
          break;
        case 'session-close': {
          const { record: closed, teardown } = await closeHostedSession(
            await requireMutableWorkspace(),
            result.id,
          );
          if (result.json) {
            printJson(sessionMutationJson(closed, { teardown }));
            break;
          }
          console.log(`${pc.dim('closed')} session ${pc.bold(closed.id)}`);
          if (teardown !== undefined) console.log(pc.dim(`  ${teardown.kind}: ${teardown.detail}`));
          break;
        }
        case 'status':
          await cmdStatus(result.all, result.json);
          break;
        case 'doctor':
          await cmdDoctor(result.json);
          break;
        case 'context':
          await cmdContext(result.path, result.json);
          break;
        case 'edit':
          await cmdEdit(result.scope, result.noOpen, result.json);
          break;
        case 'whoami':
          await (result.atStart ? cmdWhoamiAtStart(result.launchedAs) : cmdWhoami(result.json));
          break;
        case 'search':
          await cmdSearch(result.term, result.max, result.json);
          break;
        case 'guide':
          await cmdGuide(result.topic, result.json);
          break;
        case 'schema':
          cmdSchema(result.verb);
          break;
      }
    } else {
      printVersion(result.version);
    }
  } catch (error) {
    if (error instanceof WardError) {
      console.error(`${pc.red('error:')} ${error.message}`);
      await exitWhenFlushed(1);
    }
    throw error;
  }
}

/**
 * The parse result with every floor slug resolved to its number
 * (design/0088-floor-by-slug/), against the workspace the verb itself would
 * act in. The shell layer's candidate feed is machinery that never errors in
 * the human's shell mid-keystroke (design/0025-fish-shell-layer/): a slug it
 * cannot resolve yields an empty feed, not a refusal.
 */
async function resolveFloors<T extends object>(parsed: T): Promise<FloorsResolved<T>> {
  try {
    return await resolveFloorArgs(parsed, requireWorkspace);
  } catch (error) {
    const machinery = 'action' in parsed && parsed.action === 'shell-candidates';
    if (machinery && error instanceof WardError) await exitWhenFlushed(0);
    throw error;
  }
}

// -- rendering ------------------------------------------------------------

function printVersion(explicit: boolean): void {
  const versionLine = `${pc.bold('ward')} ${pc.cyan(pkg.version)}`;
  if (explicit) {
    console.log(versionLine);
  } else {
    // Bare `ward`: version plus a one-line pointer at help.
    console.log(`${versionLine} — ${pkg.description}`);
    console.log(pc.dim('run `ward --help` for usage'));
  }
}

async function cmdWorkspaceCreate(path: string, json: boolean): Promise<void> {
  const report = await createWorkspace(path);
  if (json) {
    printJson(workspaceCreateJson(report));
    return;
  }
  console.log(`Workspace at ${pc.bold(report.root)}\n`);
  for (const step of report.steps) printStep(step);
  const established = report.steps.filter((step) => step.outcome === 'established').length;
  const satisfied = report.steps.length - established;
  console.log(`\nWorkspace ready — ${established} established, ${satisfied} already satisfied.`);
}

/**
 * `ward search TERM` (design/0095-record-search/). Without qmd the answer is
 * the grep to run, exit 0 — degraded, never failed (§20). With it, each hit
 * leads with what it belongs to (a task's address, a floor, a session), then
 * its kind, title and path.
 */
async function cmdSearch(term: string, max: number, json: boolean): Promise<void> {
  const root = await requireWorkspace();
  const result = await searchRecord(root, term, max);
  if (json) {
    printJson(searchJson(result));
    return;
  }
  if (result.mode === 'unavailable') {
    console.log(`${pc.yellow('!')} qmd is not available. Search manually with:\n`);
    console.log(`  ${result.hint}\n`);
    console.log(pc.dim(`  install qmd to search by relevance: ${QMD_INSTALL}`));
    return;
  }
  if (result.refresh === 'created')
    console.log(pc.dim(`created the record's index ${result.index}`));
  if (result.refresh === 'moved')
    console.log(pc.dim(`moved the record's index ${result.index} here`));
  if (result.hits.length === 0) {
    console.log(`no record mentions ${pc.bold(term)}`);
    return;
  }
  for (const hit of result.hits) {
    const owner =
      hit.task?.address ??
      hit.session ??
      (hit.floor === undefined ? undefined : `floor ${hit.floor}`) ??
      hit.repository ??
      'workspace';
    const state =
      hit.task !== undefined && hit.task.state !== 'active' ? pc.dim(` (${hit.task.state})`) : '';
    const score = pc.dim(`${Math.round(hit.score * 100)}%`);
    console.log(`${pc.bold(owner)}${state}  ${pc.cyan(hit.kind)}  ${hit.title}  ${score}`);
    console.log(pc.dim(`  ${hit.path}`));
    const line = hit.snippet.split('\n').find((text) => text.trim() !== '');
    if (line !== undefined) console.log(`  ${line.trim()}`);
  }
}

/**
 * `ward context [PATH]` (design/0057-context-from-root/). The chain starts at
 * the workspace the caller stands in — and from inside a stewardship copy at
 * the workspace that encloses it, since the copy's own root is one more level
 * of the chain, not where the walk begins.
 */
async function cmdContext(path: string | undefined, json: boolean): Promise<void> {
  const found = await requireWorkspace();
  const root = stewardshipEnclosure(found) ?? found;
  // A worktree standing outside the workspace is walked through its floor's
  // link onto it (design/0065-external-checkouts-and-repo-commands/).
  const report = contextChain(root, await contextTarget(root, path ?? process.cwd()));
  if (json) {
    printJson(contextJson(report));
    return;
  }
  console.log(
    `Read these before working in ${pc.bold(report.path)} ${pc.dim('(root first, nearest last)')}\n`,
  );
  report.chain.forEach((level, index) => {
    const link = level.link === undefined ? '' : ` → ${level.link}`;
    const state = level.resolves ? '' : ` ${pc.red('(does not resolve)')}`;
    const claude = {
      linked: pc.dim('CLAUDE.md → AGENTS.md'),
      absent: pc.dim('no CLAUDE.md'),
      file: pc.yellow('CLAUDE.md is a file of its own'),
      elsewhere: pc.yellow('CLAUDE.md links elsewhere'),
    }[level.claude];
    console.log(`  ${index + 1}. ${level.agents}${link}${state}  ${claude}`);
  });
  if (report.chain.length === 0) console.log(pc.dim('  no AGENTS.md on this path'));
}

/**
 * `ward edit [FLOOR|ADDRESS]` (design/0141-edit-at-a-scope/). The argument is
 * a task when it reads as an address (a bare room is refused a declared
 * agent, as on every task verb), and otherwise a floor by number or slug;
 * none at all is the task whose worktree the caller stands in. The file is
 * written first, so a launch that cannot happen still leaves it, named.
 */
async function cmdEdit(
  scopeArg: string | undefined,
  noOpen: boolean,
  json: boolean,
): Promise<void> {
  const root = await requireWorkspace();
  const agent = callerIsAgent();
  const sources = await readEditorSources(root);
  const usage = 'ward edit FLOOR|ADDRESS';
  let scope: EditScope;
  if (scopeArg === undefined || parseTaskAddress(scopeArg) !== null) {
    const typed = scopeArg === undefined ? undefined : taskArg(scopeArg);
    const { code } = await resolveTaskArgs({ code: typed }, agent, async () => root);
    const target = await resolveTaskTarget(code, usage, json, 'read');
    const task = await resolveOpenTask(root, target.code);
    scope = taskScope(sources.projects, task);
    if ((await readTaskWorktrees(root, task.dir)).length === 0) {
      const address = taskAddress(task);
      throw new WardError(
        `${address} has no worktree for a window to hold — make one: ward worktree create ` +
          `${address}, or open its floor: ward edit ${taskFloor(task)}`,
      );
    }
  } else {
    const parsed = parseFloorArg(scopeArg);
    if (typeof parsed === 'object' && 'error' in parsed)
      throw new WardError(`${parsed.error} — ${usage}`);
    const floor = await resolveFloorArg(root, parsed);
    scope = floorScope(await resolveProject(root, floor));
  }
  const window = await writeEditorWindow(root, scope, sources);
  const path = join(root, window.file);
  const open = !agent && !noOpen;
  const command = open ? [...(await readConfig()).editor.command, path] : undefined;
  if (command !== undefined) await openEditor(command, path);
  if (json) {
    printJson(editJson(root, window, command));
    return;
  }
  const count = window.folders.length;
  console.log(
    `${pc.dim('wrote')} ${window.file} ${pc.dim(`(${count} folder${count === 1 ? '' : 's'})`)}`,
  );
  for (const skipped of window.skipped) {
    console.log(pc.yellow(`  left out ${skipped.name}: ${skipped.reason}`));
  }
  if (command !== undefined)
    console.log(`${pc.dim('opened with')} ${command.slice(0, -1).join(' ')}`);
  else if (agent) console.log(pc.dim('no window opened for a declared agent — the file is above'));
}

/**
 * Run this machine's editor command on the file. A command that cannot be
 * found, or that fails, is refused after the file is written, naming both the
 * file and the setting that names the command.
 */
async function openEditor(command: readonly string[], path: string): Promise<void> {
  const [program, ...args] = command;
  const env = process.env;
  const found = program === undefined ? null : Bun.which(program, { PATH: env.PATH ?? '' });
  const setting = `editor.command in ${join(configDir(), 'config.md')}`;
  if (program === undefined || found === null) {
    throw new WardError(
      `wrote ${path}, but '${program ?? ''}' is not on PATH to open it — open the file in your ` +
        `editor, or name the command that does: ${setting}`,
    );
  }
  const run = Bun.spawn([found, ...args], {
    env,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  });
  const [exit, stderr] = await Promise.all([run.exited, new Response(run.stderr).text()]);
  if (exit !== 0) {
    const said = stderr.trim() === '' ? '' : `: ${stderr.trim()}`;
    throw new WardError(
      `wrote ${path}, but ${command.slice(0, -1).join(' ')} exited ${exit}${said} (see: ${setting})`,
    );
  }
}

/**
 * `ward whoami` (design/0104-whoami/): the declared session, checked against
 * the record, and what its scope puts in front of it. It answers a caller
 * that declared nothing and one whose declaration names no session too, so
 * it is never a refusal: what could not be confirmed is part of the answer.
 */
async function cmdWhoami(json: boolean): Promise<void> {
  const root = await requireWorkspace();
  const report = await readWhoami(root, declaredSession());
  if (json) {
    printJson(whoamiJson(report));
    return;
  }
  for (const line of whoamiLines(report, pc)) console.log(line);
}

/**
 * `ward whoami --at-start` (design/0106-whoami-at-start/): what a harness
 * shows a launched run at its start, on resume, and after a clear or a
 * compaction. The answer `ward whoami` gives, under one line that says what
 * it is and how to ask again. It prints only for a session the record knows
 * — a run that inherited a declaration naming nothing here is told nothing —
 * and no failure of its own may reach the run: whatever goes wrong, it says
 * nothing and exits clean.
 */
async function cmdWhoamiAtStart(launchedAs: string | undefined): Promise<void> {
  try {
    const root = discoverWorkspace(process.cwd());
    if (root === null) return;
    requireReadableFormat(root);
    const declared = declaredSession();
    const held =
      launchedAs !== undefined && declared !== undefined
        ? await afterClear(root, declared, launchedAs)
        : undefined;
    const report = await readWhoami(root, declared);
    if (report.session !== undefined) {
      const lines = whoamiLines(report, PLAIN);
      writeOut(`${[atStartLead(pkg.version), ...lines].join('\n')}\n`);
    }
    if (held === 'held') await exitWhenFlushed(0);
  } catch {
    // Silent: the run starts without it, and `ward whoami` says why when asked.
  }
}

/** How long the at-start command waits for the harness's input before it goes on without it. */
const BOUNDARY_INPUT_WAIT_MS = 1_000;

/**
 * The record brought forward when the harness says this boundary is a clear
 * (design/0107-record-run-after-clear/). What the harness handed the command
 * is read from stdin — briefly, and never from a terminal, where nobody is
 * going to type it — and read by the adapter the launched handle belongs to.
 * Whatever goes wrong, the run starts the same, and `ward whoami` reports the
 * mismatch this would have mended.
 */
async function afterClear(
  root: string,
  declared: string,
  launchedAs: string,
): Promise<'held' | undefined> {
  if (invocation().stdinIsTTY) return;
  const adapter = adapterForHandle(launchedAs);
  if (adapter?.boundaryInput === undefined) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const text = await Promise.race([
    invocation().readStdin(),
    new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), BOUNDARY_INPUT_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  // An input that never closed holds the process open on its read: say
  // nothing more about the boundary, and leave once the answer is out.
  if (text === undefined) return 'held';
  const input = adapter.boundaryInput(text);
  if (input === null || input.source !== 'clear') return;
  try {
    await recordRunAfterClear(root, declared, launchedAs, input);
  } catch {
    // A closed or unknown session, a held lock, a workspace below the level
    // the event needs: each leaves the record as it was.
  }
}

/**
 * One converge step, with whatever it left in place beneath it
 * (design/0057-context-from-root/): each item named with why, and the command
 * that clears it where there is one — undimmed, because it is the human's.
 */
function printStep(step: StepReport): void {
  console.log(`  ${renderOutcome(step)}  ${step.step} ${pc.dim(`(${step.detail})`)}`);
  for (const item of step.residue ?? []) {
    console.log(`               ${pc.yellow('!')} ${item.path} — ${item.reason}`);
    if (item.command !== undefined) console.log(`                 ${pc.cyan(item.command)}`);
  }
}

function renderOutcome(step: StepReport): string {
  return step.outcome === 'established' ? pc.green('established') : pc.dim('  satisfied');
}

/**
 * The gated merge (design/0019-stewardship-worktrees/): a mutation at the
 * workspace root, so the stewardship-copy guard applies; a refusal (dirty
 * root, conflict, unknown branch) throws before any document is printed —
 * stderr + exit 1 with stdout empty, the 0015 posture.
 */
async function cmdWorkspaceMerge(branch: string, preview: boolean, json: boolean): Promise<void> {
  const report = await mergeWorkspaceBranch(await requireMutableWorkspace(), branch, preview);
  if (json) {
    printJson(workspaceMergeJson(report));
    return;
  }
  const plural = report.commits === 1 ? 'commit' : 'commits';
  if (report.outcome === 'merged') {
    console.log(
      `${pc.green('merged')} '${pc.bold(report.branch)}' into ${report.mainLine} — ` +
        `${report.commits} ${plural}, merge commit ${report.mergeCommit ?? '?'}`,
    );
    return;
  }
  if (report.outcome === 'already-merged') {
    console.log(
      pc.dim(`'${report.branch}' is already merged into ${report.mainLine} — nothing to do`),
    );
    return;
  }
  console.log(
    `would merge '${pc.bold(report.branch)}' into ${report.mainLine} — ${report.commits} ${plural}`,
  );
  if (report.diffStat !== undefined && report.diffStat !== '') console.log(pc.dim(report.diffStat));
  console.log(pc.dim(`merge with: ward workspace merge ${report.branch}`));
}

/**
 * Restore (design/0021-restore-from-clone/): per-item rows in three groups —
 * repositories, worktrees, sessions — mirroring the report. A `lost` or
 * `failed` row keeps the exit-1 posture with the rows still rendered (the
 * repo-refresh convention): the verb completed and reported; the verdict
 * lives in $?. Loud rows stay undimmed — a lost branch must not whisper.
 */
async function cmdWorkspaceRestore(json: boolean): Promise<void> {
  const report = await restoreWorkspace(await requireMutableWorkspace());
  const converged = restoreConverged(report);
  if (json) {
    printJson(workspaceRestoreJson(report));
    if (!converged) await exitWhenFlushed(1);
    return;
  }
  console.log(`Restoring workspace at ${pc.bold(report.root)}\n`);
  console.log(pc.bold('  repositories'));
  if (report.repositories.length === 0) {
    console.log(pc.dim('    none registered'));
  }
  for (const item of report.repositories) {
    console.log(`    ${renderRestore(item.outcome)}  ${item.name} ${pc.dim(`(${item.detail})`)}`);
  }
  console.log(pc.bold('  worktrees'));
  if (report.worktrees.length === 0) {
    console.log(pc.dim('    none recorded on open tasks'));
  }
  for (const item of report.worktrees) {
    const source = item.record.repo ?? 'workspace';
    const identity = `${item.record.path} ${pc.dim(`(${source}:${item.record.branch})`)}`;
    const loud = item.outcome === 'lost' || item.outcome === 'failed';
    const detail = loud ? ` — ${item.detail}` : ` ${pc.dim(`(${item.detail})`)}`;
    console.log(`    ${renderRestore(item.outcome)}  ${identity}${detail}`);
  }
  console.log(pc.bold('  floor views'));
  console.log(pc.dim(`    ${report.floorViews.detail}`));
  console.log(pc.bold('  sessions'));
  console.log(
    report.sessions.open === 0
      ? pc.dim(`    ${report.sessions.detail}`)
      : `    ${report.sessions.detail}`,
  );
  const count = (outcome: string) =>
    [...report.repositories, ...report.worktrees].filter((item) => item.outcome === outcome).length;
  if (converged) {
    console.log(
      `\nWorkspace restored — ${count('restored')} restored, ${count('satisfied')} already satisfied.`,
    );
    return;
  }
  console.log(
    `\n${pc.red('Restore incomplete')} — ${count('restored')} restored, ` +
      `${count('satisfied')} satisfied, ${count('lost')} lost, ${count('failed')} failed; ` +
      'the rows above carry the remedies.',
  );
  await exitWhenFlushed(1);
}

function renderRestore(outcome: 'restored' | 'satisfied' | 'lost' | 'failed'): string {
  return {
    restored: pc.green(' restored'),
    satisfied: pc.dim('satisfied'),
    lost: pc.red('     lost'),
    failed: pc.red('   failed'),
  }[outcome];
}

/**
 * The upgrade verb's two paths (design/0030-upgrade-self-service/), resolved
 * here because they differ in what the caller supplied, not in what the
 * upgrade does:
 *
 * - **A task, named or derived from the working directory** — 0020's path,
 *   unchanged: write into that task's stewardship worktree and stop.
 * - **Nothing at all, typed by a human standing outside any task worktree** —
 *   the self-service path: derive the vehicle, upgrade, publish for review,
 *   and name what remains. A **declared agent** is refused it and passes the
 *   task explicitly, exactly as it is refused every other derivation (§8,
 *   0006, 0024): the affordance is the human's.
 */
async function cmdWorkspaceUpgrade(task: string | undefined, json: boolean): Promise<void> {
  const root = await requireMutableWorkspace();
  // Under --json every echo moves to stderr: stdout carries one document,
  // alone (0005), and a derivation echo is a human affordance, not data.
  const echo = json ? console.error : console.log;
  const code = task ?? (await impliedUpgradeTask(root, echo));
  const report =
    code === undefined
      ? await selfServiceUpgrade(root, {
          echo: (step) => echo(pc.dim(`${step.step} ${step.detail}`)),
        })
      : await upgradeWorkspace(root, code);
  renderUpgrade(report, json);
  // A floor renumbered elsewhere leaves this machine's host stamped with the
  // number it left (design/0081-floor-renumber/): the name refresh restamps
  // it from the record, as an attach or a launch here would.
  const refreshed = withRelabelled(
    await refreshHosted(root, hostOf(DEFAULT_DETACHED_KIND), DEFAULT_DETACHED_KIND),
    await relabelHosted(root, hostOf('rex')),
  );
  for (const line of [...(refreshed?.restamped ?? []), ...(refreshed?.renamed ?? [])]) {
    echo(pc.dim(line));
  }
}

/**
 * The task a bare `ward workspace upgrade` addresses, or undefined when the
 * caller supplied nothing the verb can build on — the self-service case. The
 * agent refusal and the cwd derivation are `resolveTaskTarget`'s, kept
 * word-for-word: only the "nothing here either" ending differs, because for
 * this one verb standing at the workspace root is not a missing argument, it
 * is where the act belongs.
 */
async function impliedUpgradeTask(
  root: string,
  echo: (line: string) => void,
): Promise<string | undefined> {
  if (callerIsAgent()) {
    throw new WardError(
      'no task given — a declared agent passes scope explicitly: ward workspace upgrade TASK ' +
        '(see: ward task list --json)',
    );
  }
  const scope = await scopeFromCwd(root, process.cwd());
  if (scope === null) return undefined;
  const address = await resolvableAddress(root, scope.task);
  echo(pc.dim(`task ${address} — from the working directory`));
  return address;
}

/**
 * The upgrade's rendering: one row per installed artifact with the mechanical
 * action taken, then the record lines, then — set apart — the reconciliation
 * residue, the forge review surface, and **what remains**: the tool's part
 * ends at naming what only the human can decide and land (0020, 0030).
 */
function renderUpgrade(report: UpgradeReport, json: boolean): void {
  if (json) {
    printJson(workspaceUpgradeJson(report));
    return;
  }
  console.log(
    report.task === undefined
      ? `Checking the workspace against ward ${pc.cyan(report.stamp.wardVersion)}'s defaults\n`
      : `Upgrading workspace via task ${pc.bold(report.task)} ` +
          pc.dim(`(branch ${report.branch}, in ${report.path})`) +
          '\n',
  );
  // Phase 1 first, in create's step style: the record's own shape is what
  // phase 2 stands on, and it is reported whether or not a vehicle followed.
  // Raising the format is the one converge step that takes something away —
  // from every older Ward that shares this workspace — so its line is printed
  // undimmed and marked, where it cannot be read past
  // (design/0066-workspace-format-guard/).
  for (const step of report.converged) {
    if (step.step === 'workspace format' && step.detail.includes('→')) {
      console.log(`  ${renderOutcome(step)}  ${step.step} ${pc.yellow('!')} ${step.detail}`);
    } else {
      printStep(step);
    }
  }
  if (report.converged.length > 0) console.log('');
  for (const artifact of report.artifacts) {
    console.log(
      `  ${renderUpgradeAction(artifact.action)}  ${artifact.path} ${pc.dim(`(${artifact.detail})`)}`,
    );
  }
  console.log(
    `  ${renderUpgradeAction(report.mainLine.action === 'recorded' ? 'upgraded' : 'current')}  ` +
      `main line ${pc.dim(`('${report.mainLine.name}' ${report.mainLine.action})`)}`,
  );
  console.log(
    `  ${renderUpgradeAction(report.baselines === 'updated' ? 'upgraded' : 'current')}  ` +
      `baselines ${pc.dim(`(${report.baselines})`)}`,
  );
  if (report.residue.length > 0) {
    console.log(`\n${pc.bold('reconciliation residue')} — yours (or an agent's) to merge:`);
    for (const path of report.residue) {
      console.log(`  ${pc.yellow('!')} ${path} ${pc.dim('— left byte-untouched')}`);
    }
  }
  if (report.outcome === 'current') {
    // Converging something and finding the artifacts current is work done, not
    // nothing to do — the two phases answer separately.
    const established = report.converged.filter((step) => step.outcome === 'established').length;
    console.log(
      established === 0
        ? `\n${pc.dim('nothing to upgrade — everything already current')}`
        : `\nrecord converged — ${established} established; installed artifacts already current`,
    );
  } else {
    console.log(`\ncommitted ${pc.bold(report.commit ?? '?')} on ${report.branch}`);
  }
  if (report.pullRequest !== undefined) renderPublication(report.pullRequest);
  if (report.remaining.length === 0) return;
  // The verb ends by handing the rest back, in the order the human does it:
  // reviewing, landing, and closing are theirs, and this is the whole of what
  // Ward owes them at the end — the acts, named, with the exact commands.
  console.log(`\n${pc.bold('what remains is yours')}:`);
  report.remaining.forEach((act, index) => {
    console.log(`  ${index + 1}. ${pc.bold(act.step)} — ${act.detail}`);
    if (act.command !== undefined) console.log(`     ${pc.cyan(act.command)}`);
  });
}

/**
 * The forge half, reported whether or not it worked (§20): a pull request that
 * exists is named with its URL, and one that does not is named with the reason
 * — the task, the worktree, and the commit stand either way, and the remaining
 * acts below already point at the local review surface instead.
 */
function renderPublication(publication: Publication): void {
  const base = publication.base;
  if (base !== undefined && base.outcome === 'unpublished') {
    console.log(`  ${pc.yellow('!')} ${base.detail}`);
  }
  switch (publication.outcome) {
    case 'opened':
      console.log(`  ${pc.green('pull request')} ${publication.url ?? '?'}`);
      break;
    case 'existing':
      console.log(
        `  ${pc.dim('pull request')} ${publication.url ?? '?'} ${pc.dim('(already open)')}`,
      );
      break;
    case 'skipped':
      console.log(`  ${pc.dim(`no pull request — ${publication.detail}`)}`);
      break;
    case 'failed':
      console.log(`  ${pc.yellow('!')} no pull request — ${publication.detail}`);
      break;
  }
}

function renderUpgradeAction(action: 'upgraded' | 'installed' | 'current' | 'kept'): string {
  return {
    upgraded: pc.green(' upgraded'),
    installed: pc.green('installed'),
    current: pc.dim('  current'),
    kept: pc.yellow('     kept'),
  }[action];
}

/** Note this invocation's workspace as the most recently used, if registered. */
async function touchInvokedWorkspace(argv: readonly string[]): Promise<void> {
  if (isMachineryInvocation(argv)) return;
  const root = discoverWorkspace(process.cwd());
  if (root !== null) await touchWorkspace(root);
}

/**
 * The three registry mutations, rendered alike: what happened, the entry it
 * happened to, and whether it is the default — with `unchanged` making a
 * repeated act legible as the no-op it was (§6).
 */
function renderRegistry(report: RegistryReport, json: boolean): void {
  if (json) {
    printJson(workspaceRegistryJson(report));
    return;
  }
  const verb = {
    registered: pc.green('registered'),
    satisfied: pc.dim('unchanged'),
    unregistered: pc.dim('unregistered'),
    'default-set': pc.green('default set'),
  }[report.outcome];
  const mark = report.entry.isDefault ? pc.dim(' (default)') : '';
  console.log(`${verb} ${pc.bold(report.entry.name)} ${pc.dim(report.entry.path)}${mark}`);
}

/**
 * The registered workspaces, most recently used first, the default marked
 * with a star. A stale entry — its path no longer holds a workspace — is
 * shown and named rather than hidden: the registry is a convenience, and the
 * honest report is what lets the human drop it (§20).
 */
async function cmdWorkspaceList(json: boolean): Promise<void> {
  const { listings, unreadable } = await viewRegistry();
  if (json) {
    printJson(workspaceListJson(listings));
    return;
  }
  if (listings.length === 0) {
    console.log(
      pc.dim(
        unreadable
          ? 'the registry could not be read — ward doctor names the file and the reason'
          : 'no workspaces registered — register one with: ward workspace register [PATH]',
      ),
    );
    return;
  }
  for (const entry of listings) {
    const mark = entry.isDefault ? pc.green('*') : ' ';
    const stale = entry.stale ? pc.yellow(' (stale — no workspace at that path)') : '';
    console.log(`  ${mark} ${pc.bold(entry.name)} ${pc.dim(entry.path)}${stale}`);
  }
}

/**
 * The canonical checkout's path, alone on stdout so it can be substituted
 * into a shell command. When the answer came from another workspace — the
 * registry resolved it, not the caller's location — that derivation is echoed
 * on stderr, the 0006 precedent: an implicit input is never silent, and
 * stderr keeps stdout to the one thing the caller asked for. A name that
 * resolved as a shorthand rather than as itself is the same kind of implicit
 * input, and is echoed the same way (design/0025-fish-shell-layer/).
 */
async function cmdRepoPath(
  name: string,
  workspaceTarget: string | undefined,
  json: boolean,
): Promise<void> {
  // A human gets the shorthand rungs; a declared agent resolves exactly (§8).
  const location = await locateRepo(name, process.cwd(), workspaceTarget, !callerIsAgent());
  if (location.matched !== 'exact') {
    console.error(
      pc.dim(`repository ${location.repo} — '${name}' matched it by ${location.matched}`),
    );
  }
  if (location.workspace.source !== 'cwd') {
    console.error(
      pc.dim(
        `workspace ${location.workspace.name} — ${location.workspace.path} (${
          location.workspace.source === 'named' ? 'named' : 'from the registry'
        })`,
      ),
    );
  }
  if (json) printJson(repoPathJson(location));
  else console.log(location.path);
}

/**
 * `ward shell adopt <shell> [NAME…]` (design/0027-shell-adoption/) — the one
 * verb in Ward that writes into the human's shell configuration, and it
 * writes only what it was named.
 *
 * Naming nothing is the selection surface, not a default action: it prints
 * the offering with each shorthand's standing and writes nothing at all. §18
 * is the whole reason — Ward emits and the human installs, so the human's act
 * of naming a shorthand IS the install, and a verb that adopted everything
 * when asked for nothing would be taking that act for them.
 */
async function cmdShellAdopt(
  shell: string,
  names: readonly string[],
  options: { all: boolean; force: boolean; json: boolean; dir?: string },
): Promise<void> {
  requireAdoptionShell(shell);
  if (options.all && names.length > 0) {
    throw new WardError(
      '--all adopts every shorthand; naming some as well says two different things — ' +
        'drop one (ward shell adopt fish with no names lists what is offered)',
    );
  }
  const dir = adoptionDir(options.dir);
  const wanted = options.all ? [...FISH_SHORTHAND_NAMES] : names;
  const report: AdoptionReport =
    wanted.length === 0
      ? {
          shell,
          dir,
          offeredOnly: true,
          shorthands: (await inspectAdoption(dir)).map((seen) => ({
            name: seen.name,
            summary: seen.summary,
            status: seen.status,
            files: [],
          })),
        }
      : {
          shell,
          dir,
          offeredOnly: false,
          shorthands: await adoptShorthands(wanted, dir, { force: options.force }),
        };
  if (options.json) {
    printJson(shellAdoptJson(report));
    return;
  }
  renderAdoption(report);
}

function renderAdoption(report: AdoptionReport): void {
  console.log(`ward's ${report.shell} shorthands — ${pc.bold(report.dir)}`);
  console.log();
  for (const shorthand of report.shorthands) {
    console.log(
      `  ${renderShorthandStatus(shorthand.status)}  ${pc.bold(shorthand.name.padEnd(6))}${
        shorthand.summary
      }`,
    );
    for (const file of shorthand.files) {
      console.log(`      ${renderFileOutcome(file.outcome)}  ${pc.dim(file.relativePath)}`);
    }
  }
  console.log();
  if (report.offeredOnly) {
    // The selection surface says how to select — naming nothing wrote
    // nothing, and the next step must not need the README.
    console.log(
      pc.dim(
        `adopt one by name (ward shell adopt ${report.shell} ${
          report.shorthands[0]?.name ?? 'NAME'
        }) or every one (--all); ` + `see a changed one with ward shell diff ${report.shell} NAME`,
      ),
    );
    return;
  }
  if (report.shorthands.some((shorthand) => shorthand.status === 'yours')) {
    console.log(
      pc.dim(
        'a file carrying no ward marker is yours and was kept — --force replaces it, ' +
          "if it was meant to be ward's",
      ),
    );
    return;
  }
  console.log(
    pc.dim(
      'these files are yours now: track them, edit them, keep them. ' +
        "ward doctor tells you when ward's own definition has moved on",
    ),
  );
}

function renderShorthandStatus(status: ShorthandInspection['status']): string {
  switch (status) {
    case 'current':
      return pc.green('current  ');
    case 'changed':
      return pc.yellow('changed  ');
    case 'yours':
      return pc.cyan('yours    ');
    case 'unreadable':
      return pc.yellow('unreadable');
    case 'available':
      return pc.dim('available');
  }
}

function renderFileOutcome(outcome: 'written' | 'unchanged' | 'kept' | 'replaced'): string {
  switch (outcome) {
    case 'written':
      return pc.green('written  ');
    case 'replaced':
      return pc.green('replaced ');
    case 'unchanged':
      return pc.dim('unchanged');
    case 'kept':
      return pc.cyan('kept     ');
  }
}

/**
 * `ward shell diff <shell> [NAME…]` — the "here's the diff" choice, writing
 * nothing. Silence when nothing differs, because an empty diff is exactly
 * what `diff` prints when two files agree, and exit 0 either way: a shorthand
 * that has moved on is news, not a failure.
 */
async function cmdShellDiff(
  shell: string,
  names: readonly string[],
  dir: string | undefined,
): Promise<void> {
  requireAdoptionShell(shell);
  const root = adoptionDir(dir);
  const wanted = names.length === 0 ? FISH_SHORTHAND_NAMES : names;
  for (const name of wanted) {
    const shorthand = findShorthand(name);
    if (shorthand === undefined) continue;
    writeOut(diffShorthand(await inspectShorthand(shorthand, root)));
  }
}

/**
 * Resolve the workspace a verb operates on. The walk up from the working
 * directory always wins (design/0002-store-and-workspace/): standing inside a
 * workspace means that workspace, always, for both audiences.
 *
 * Standing nowhere, a HUMAN gets the registry's answer — the default
 * workspace, else the most recently used — echoed on stderr so the implicit
 * input is visible, exactly as an inferred task code is (0006). A declared
 * agent is refused it, for 0006's reason: an agent's cwd is incidental state
 * its harness manages, and resolving a mutation against a machine-level
 * preference would turn that incidental state into a target. The two `path`
 * verbs are the deliberate exception — they are registry queries by
 * construction, so both audiences may ask them from anywhere.
 *
 * Whichever way the workspace was found, it is refused here when it needs a
 * newer Ward than this one (design/0066-workspace-format-guard/) — before the
 * verb reads a record, a read verb included: a `ward status` built from
 * records this Ward misreads is the failure the guard exists to prevent.
 */
async function requireWorkspace(): Promise<string> {
  const root = await resolveWorkspace();
  requireReadableFormat(root);
  return root;
}

async function resolveWorkspace(): Promise<string> {
  const root = discoverWorkspace(process.cwd());
  if (root !== null) return root;
  if (callerIsAgent()) {
    throw new WardError(
      'no Ward workspace encloses this directory — a declared agent stands in one explicitly: ' +
        'run from inside it (ward workspace list names the registered ones), or create one: ' +
        'ward workspace create PATH',
    );
  }
  const fallback = resolutionOrder(await listWorkspaces())[0];
  if (fallback === undefined) {
    throw new WardError(
      'no Ward workspace encloses this directory — create one with: ward workspace create PATH ' +
        '(or register an existing one: ward workspace register PATH)',
    );
  }
  console.error(pc.dim(`workspace ${fallback.name} — ${fallback.path} (from the registry)`));
  return fallback.path;
}

/**
 * The stewardship-copy guard (design/0019-stewardship-worktrees/): a
 * stewardship worktree materializes the record, so discovery finds what looks
 * like a root there. Reads proceed against the candidate copy — that preview
 * is the copy's purpose — but every mutating verb resolves its workspace
 * through this instead: a record written in a copy would merge back into the
 * main line as false history, so the refusal names the enclosing workspace.
 */
async function requireMutableWorkspace(): Promise<string> {
  const root = await requireWorkspace();
  refuseStewardshipCopy(root);
  return root;
}

interface TaskTarget {
  readonly root: string;
  readonly code: string;
  /** The claiming worktree's path, only when the task was inferred from the cwd. */
  readonly worktreePath?: string;
}

/**
 * Resolve the task a verb addresses: an explicit code always wins; without
 * one, a human standing inside a claimed worktree gets the task the location
 * already implies (intent/02-subsystems/07-human-shell.md), echoed so the
 * derivation is visible. A declared agent is refused the inference and a
 * caller standing nowhere claimed gets a deterministic error naming the fix —
 * never a prompt (design/0006-scope-from-cwd/).
 *
 * `access` says which workspace resolution applies: a mutation carries the
 * stewardship-copy guard, a read does not — reading against a stewardship
 * copy is exactly what that copy is for (design/0019-stewardship-worktrees/).
 */
/** A brief file, read relative to where the caller stands, refused legibly when absent. */
async function readBriefFile(path: string): Promise<string> {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    throw new WardError(`no file at '${path}' — pass the brief as a file, or - for stdin`);
  }
  return file.text();
}

async function resolveTaskTarget(
  explicit: string | undefined,
  usage: string,
  json = false,
  access: 'read' | 'write' = 'write',
): Promise<TaskTarget> {
  const root = access === 'write' ? await requireMutableWorkspace() : await requireWorkspace();
  if (explicit !== undefined) return { root, code: explicit };
  if (callerIsAgent()) {
    throw new WardError(
      `no task given — a declared agent passes scope explicitly: ${usage} ` +
        '(see: ward task list --json)',
    );
  }
  const scope = await scopeFromCwd(root, process.cwd());
  if (scope === null) {
    throw new WardError(
      `no task given and no task worktree encloses this directory — name one: ${usage} ` +
        '(see: ward task list)',
    );
  }
  // Under --json the derivation echo moves to stderr: stdout carries one JSON
  // document, alone (0005), and the echo is a human affordance, not data.
  const echo = json ? console.error : console.log;
  const address = await resolvableAddress(root, scope.task);
  echo(pc.dim(`task ${address} — from the working directory`));
  return { root, code: address, worktreePath: scope.worktree.path };
}

async function cmdRepoAdd(
  source: string,
  name: string | undefined,
  external: boolean,
  json: boolean,
): Promise<void> {
  const root = await requireMutableWorkspace();
  const report = await addRepository(root, source, name, { external });
  if (json) {
    printJson(repoAddJson(report));
    return;
  }
  const verb = {
    registered: pc.green('registered'),
    converged: pc.green('converged'),
    satisfied: pc.dim('already registered'),
  }[report.outcome];
  console.log(`${verb} ${pc.bold(report.record.name)}`);
  console.log(`  remote    ${report.record.remote}`);
  console.log(`  main line ${report.record.mainLine}`);
  console.log(
    report.record.checkout === 'external'
      ? `  checkout  ${report.path} ${pc.dim('(external — bound on this machine, never moved or deleted)')}`
      : `  checkout  ${pc.dim(`repos/${report.record.name}/`)}`,
  );
}

/**
 * Removal renders its own undo (design/0033-repo-remove/): the remote goes on
 * the last line as the exact re-add command, so the act is legibly reversible
 * at the moment it completes — after it, `repo list` no longer knows the
 * remote. Refusals never reach here: they are WardErrors on stderr.
 */
async function cmdRepoRemove(name: string, json: boolean): Promise<void> {
  const root = await requireMutableWorkspace();
  const report = await removeRepository(root, name);
  if (json) {
    printJson(repoRemoveJson(report));
    return;
  }
  console.log(`${pc.green('removed')} ${pc.bold(report.record.name)}`);
  if (report.checkout === 'kept') {
    // An external checkout was never Ward's (0065): it is left exactly as it
    // stood, and the undo is the registration that named it.
    const where = report.path ?? 'PATH';
    console.log(`  checkout  ${pc.dim(where)} left in place ${pc.dim('(external)')}`);
    console.log(`  re-add with ${pc.dim(`ward repo add ${where} --external`)}`);
    return;
  }
  console.log(
    `  checkout  ${pc.dim(`repos/${report.record.name}/`)} ` +
      (report.checkout === 'deleted' ? 'deleted' : pc.dim('was already gone')),
  );
  console.log(`  re-add with ${pc.dim(`ward repo add ${report.record.remote}`)}`);
}

/**
 * Refresh (design/0023-refresh-concurrency-ux/): the repositories run
 * concurrently and the rows are rendered as they settle, so the display is
 * the verb's own progress rather than a report printed after the fact. Under
 * `--json` there is no display at all — exactly one document on stdout,
 * unchanged in shape and in exit posture. `conflicted` joins `dirty` on the
 * informational side of that posture: the checkout was skipped, which is the
 * fail-safe working, not the verb failing. Only `failed` exits 1.
 */
async function cmdRepoRefresh(
  name: string | undefined,
  json: boolean,
  stash: boolean,
): Promise<void> {
  const root = await requireMutableWorkspace();
  // The `repo.refresh.stash` preference answers for a human who left the flag
  // off; a declared agent is read from the flag alone, so its invocation means
  // the same thing on every machine — the registry-fallback asymmetry (0024),
  // applied to a preference instead of a place.
  const stashing = stash || (!callerIsAgent() && (await readConfig()).repo.refresh.stash);
  const display = json ? null : refreshDisplay(pc, pipeSafeStdout);
  const reports = await refreshRepositories(root, name, {
    stash: stashing,
    ...(display === null ? {} : { observe: display.observe }),
  });
  if (json) {
    // The document is emitted whatever the rows say; a failed row keeps the
    // human path's exit-1 verdict — the caller reads the outcome from the
    // document and the verdict from $?, and the two never disagree (0005's
    // doctor posture).
    printJson(repoRefreshJson(reports));
    if (reports.some((report) => report.outcome === 'failed')) await exitWhenFlushed(1);
    return;
  }
  display?.settle();
  if (reports.length === 0) {
    console.log(pc.dim('no repositories registered — add one with: ward repo add SOURCE'));
    return;
  }
  if (reports.some((report) => report.outcome === 'failed')) await exitWhenFlushed(1);
}

async function cmdRepoList(json: boolean): Promise<void> {
  const root = await requireWorkspace();
  const records = await listRepositories(root);
  if (json) {
    printJson(repoListJson(records, (name) => resolveCheckout(root, name).path));
    return;
  }
  if (records.length === 0) {
    console.log(pc.dim('no repositories registered — add one with: ward repo add SOURCE'));
    return;
  }
  for (const record of records) {
    // An external checkout's place is the one thing the record cannot say
    // (0065), so the listing does: where it stands here, or that it is unbound.
    const external =
      record.checkout === 'external'
        ? ` ${pc.dim('external:')} ${resolveCheckout(root, record.name).path ?? pc.yellow('not bound on this machine')}`
        : '';
    console.log(
      `  ${pc.bold(record.name)} ${pc.dim('—')} ${record.remote} ${pc.dim(`(${record.mainLine})`)}${external}`,
    );
  }
}

/**
 * One task's identity and state, rendered the same way on every surface
 * (design/0036-floor-addressed-tasks/).
 *
 * An OPEN task is named by its full address — `f3t22` — because that is what
 * a verb takes and what disambiguates it from the other floors' room 22. A
 * CLOSED task is named by its SLUG and dated: the room is a slot it has left,
 * and printing the number would name whoever holds it next. The record still
 * carries both (`code` and `address` in `--json`); what changes here is what
 * the human is told.
 */
function renderTaskIdentity(
  record: TaskRecord,
  address: string,
  isInReview: boolean,
  note = '',
): string {
  if (record.state === 'closed') {
    const outcome = record.outcome === undefined ? '' : ` · ${record.outcome}`;
    const when = record.closedAt === undefined ? '' : ` · ${record.closedAt.slice(0, 10)}`;
    return `${pc.dim('·')} ${record.slug}${note} ${pc.dim(`[closed${outcome}${when}]`)}`;
  }
  const review = isInReview ? pc.cyan(' · in-review') : '';
  return `${pc.bold(address)} ${record.slug}${note} [${renderState(record.state)}${review}]`;
}

/**
 * The footer that keeps the window honest: what was hidden, why, and the one
 * flag that shows it. Silent when nothing was hidden — a surface that
 * announced a filter it did not apply would spend attention for nothing.
 */
function renderHidden(hidden: HiddenSummary, command: string): void {
  if (hidden.tasks === 0 && hidden.projects === 0) return;
  const parts: string[] = [];
  if (hidden.tasks > 0) parts.push(`${hidden.tasks} settled task${hidden.tasks === 1 ? '' : 's'}`);
  if (hidden.projects > 0) {
    parts.push(`${hidden.projects} settled floor${hidden.projects === 1 ? '' : 's'}`);
  }
  console.log(
    pc.dim(
      `${parts.join(' and ')} hidden (closed more than ${hidden.settledAfterDays} days ago) — ` +
        command,
    ),
  );
}

/**
 * How the floor was chosen, said out loud (§20). A floor the caller did not
 * name is never silent: affinity says which claim routed it, and the ground
 * floor says it took the task because nothing else did — beside the hint that
 * would place the next one elsewhere (design/0041-ground-floor/).
 */
function renderPlacement(placement: Placement, floor: number | undefined): string {
  const parts = [
    ...(placement.floor === undefined ? [`floor ${floor} — the ground floor`] : []),
    ...(placement.note === undefined ? [] : [placement.note]),
  ];
  return parts.length === 0 ? '' : pc.dim(` (${parts.join('; ')})`);
}

/**
 * Where a `task open` lands (design/0037-repo-floor-affinity/). An explicit
 * `--project` always wins — the human named the floor, and a default that
 * could override an instruction would not be a default. When it disagrees
 * with the affinity, the echo says so rather than silently doing the right
 * thing for an unstated reason. With no `--project`, the claim routes; with
 * neither, the caller falls back to the ground floor
 * (design/0041-ground-floor/), which is what a `Placement` with no floor now
 * means — every task lives on a floor.
 */
async function placeTask(
  root: string,
  project: number | undefined,
  repositories: readonly string[],
): Promise<Placement> {
  if (project === undefined) return placeByAffinity(root, repositories);
  if (repositories.length === 0) return { floor: project };
  const byAffinity = await placeByAffinity(root, repositories).catch(() => ({}) as Placement);
  if (byAffinity.floor === undefined || byAffinity.floor === project) return { floor: project };
  return {
    floor: project,
    note: `floor ${project} as named — affinity would have said floor ${byAffinity.floor}`,
  };
}

/**
 * A claim's report: what moved, and — the part that must never be silent —
 * the open tasks touching the repository that stay on the floors they were
 * opened on. Routing changed; placement did not, and only the human can
 * decide whether that is fine.
 */
function renderClaim(report: ClaimReport): void {
  const floor = pc.bold(String(report.project.floor));
  if (report.outcome === 'satisfied') {
    console.log(pc.dim(`floor ${report.project.floor} already claims ${report.repository}`));
  } else if (report.outcome === 'moved') {
    // A doubled claim moves from every floor that held it (0139).
    const from = [report.from, ...(report.alsoFrom ?? [])].map(String);
    console.log(
      `${pc.green('moved')} ${report.repository} from floor${from.length === 1 ? '' : 's'} ` +
        `${spoken(from)} to floor ${floor} — ${report.project.slug}`,
    );
  } else {
    console.log(
      `${pc.green('claimed')} ${report.repository} for floor ${floor} — ${report.project.slug}`,
    );
  }
  if (report.outcome === 'satisfied' || report.staying.length === 0) return;
  const named = report.staying.map((task) => `${task.address} (${task.slug})`).join(', ');
  console.log(
    pc.dim(
      `ward now routes to floor ${report.project.floor}; ${report.staying.length} open ` +
        `task${report.staying.length === 1 ? '' : 's'} touching it ` +
        `${report.staying.length === 1 ? 'remains' : 'remain'} where ` +
        `${report.staying.length === 1 ? 'it was' : 'they were'} opened: ${named}`,
    ),
  );
}

/**
 * A floor's emoji, leading its name wherever a floor is listed
 * (design/0060-floor-identity/) — the same glyph its host shows, so it is
 * learned once. Nothing for a floor that has no identity yet.
 */
function floorGlyph(project: { readonly emoji?: string | undefined }): string {
  return project.emoji === undefined ? '' : `${project.emoji} `;
}

/**
 * A floor's color, by name — the word a human says and an agent resolves —
 * painted as its host paints it (the swatch behind its own ink) where the
 * terminal takes color.
 */
function floorColorCue(project: { readonly color?: FloorColor | undefined }): string {
  if (project.color === undefined) return '';
  return ` ${pc.dim('·')} ${paintSwatch(project.color)}`;
}

function paintSwatch(color: FloorColor): string {
  if (!pc.isColorSupported) return color;
  const swatch = PALETTE[color];
  return `\x1b[48;5;${swatch.xterm};38;5;${INK[swatch.ink]}m ${color} \x1b[0m`;
}

function renderIdentity(report: IdentityReport, hosts: Dressed): void {
  const floor = pc.bold(String(report.project.floor));
  const wears = `${report.identity.emoji} ${paintSwatch(report.identity.color)}`;
  console.log(
    report.outcome === 'changed'
      ? `${pc.green('identified')} floor ${floor} — ${report.project.slug} as ${wears}`
      : pc.dim(`floor ${report.project.floor} — ${report.project.slug} is `) + wears,
  );
  if (report.sharedColorWith.length > 0) {
    const others = report.sharedColorWith.map((other) => `floor ${other}`).join(', ');
    console.log(pc.dim(`${report.identity.color} is also worn by ${others}`));
  }
  if (hosts.outcome === 'themed') {
    console.log(pc.dim(`dressed ${hosts.groups.join(', ')}`));
  } else if (hosts.outcome === 'unknown') {
    console.log(
      pc.yellow(`could not dress the floor's host (${hosts.reason}) — it will pick this up `) +
        pc.yellow('at the next attach, or run this again'),
    );
  } else {
    console.log(pc.dim('no host is standing for this floor — the next one opens wearing it'));
  }
}

function renderRename(report: FloorMoveReport): void {
  const floor = pc.bold(String(report.floor));
  console.log(
    report.outcome === 'moved'
      ? `${pc.green('renamed')} floor ${floor} — ${report.from.slug} → ${report.to.slug} ` +
          pc.dim(`(${report.to.dir}/)`)
      : pc.dim(`floor ${report.floor} is already ${report.to.slug} (${report.to.dir}/)`),
  );
  renderFloorMove(report);
}

/** `project close` (design/0138-floor-close/): what closed, what was released, what was cleared. */
function renderFloorClose(report: FloorCloseReport): void {
  const floor = pc.bold(String(report.floor));
  console.log(
    report.outcome === 'closed'
      ? `${pc.green('closed')} floor ${floor} — ${report.slug} ${pc.dim(`(${report.dir}/)`)}`
      : pc.dim(`floor ${report.floor} (${report.slug}) was already closed`),
  );
  for (const task of report.tasks) {
    console.log(`  ${pc.yellow('abandoned')} ${pc.bold(task.address)} ${task.slug}`);
  }
  for (const session of report.sessions) {
    console.log(
      `  ${pc.dim('closed session')} ${session.id}` +
        (session.window === undefined ? '' : pc.dim(` (${session.window})`)),
    );
  }
  if (report.released.length > 0) {
    console.log(`  ${pc.dim('released')} ${report.released.join(', ')}`);
  }
  const identity = [report.identity.emoji, report.identity.color].filter(
    (part): part is string => part !== undefined,
  );
  if (report.outcome === 'closed' && identity.length > 0) {
    console.log(pc.dim(`  ${identity.join(' ')} is free for another floor`));
  }
  if (report.view.retired) console.log(pc.dim(`  retired ${report.view.dir}/`));
  for (const entry of report.view.residue) {
    console.log(`  ${pc.yellow('kept')} ${entry.path} ${pc.dim(`— ${entry.reason}`)}`);
  }
  if (report.rexGroup !== undefined) {
    console.log(pc.dim(`  forgot the Rex group ${report.rexGroup} on this machine`));
  }
  if (report.unreflected > 0) {
    console.log(
      pc.dim(
        `${report.unreflected} closed task${report.unreflected === 1 ? '' : 's'} on this floor ` +
          `no reflection covered — a closed floor is never due one`,
      ),
    );
  }
}

/** `project renumber` (design/0081-floor-renumber/): the rename's lines, with the numbers. */
function renderRenumber(report: FloorMoveReport): void {
  console.log(
    report.outcome === 'moved'
      ? `${pc.green('renumbered')} ${report.to.slug} — floor ${report.from.floor} → ` +
          `${pc.bold(String(report.to.floor))} ${pc.dim(`(${report.to.dir}/)`)}`
      : pc.dim(`${report.to.slug} is already floor ${report.to.floor} (${report.to.dir}/)`),
  );
  for (const { session, task } of report.named) {
    console.log(pc.dim(`session ${session} works ${task}`));
  }
  for (const line of report.hosts?.restamped ?? []) console.log(pc.dim(line));
  renderFloorMove(report);
  if (report.outcome === 'moved') {
    console.log(
      pc.dim(
        `addresses under floor ${report.from.floor} name nothing now: its tasks are ` +
          `f${report.to.floor}t<room>`,
      ),
    );
  }
}

/** `task move` (design/0082-task-move/): each task's old and new address, then the disk half. */
function renderTaskMove(report: TaskMoveReport): void {
  for (const task of report.tasks) {
    if (task.outcome === 'satisfied') {
      console.log(pc.dim(`${task.to.address} ${task.slug} is already on floor ${report.floor}`));
      continue;
    }
    console.log(
      `${pc.green('moved')} ${task.from.address} ${task.slug} → ${pc.bold(task.to.address)} ` +
        pc.dim(`(floor ${report.floor}, ${task.room === 'kept' ? 'room kept' : 'next room'})`),
    );
  }
  for (const { session, task } of report.cleared) {
    console.log(pc.dim(`session ${session} no longer works ${task}`));
  }
  renderFloorMove({
    outcome: report.outcome,
    worktrees: report.worktrees,
    view: { dir: '', retired: [], residue: [] },
    ...(report.hosts === undefined ? {} : { hosts: { ...report.hosts, restamped: [] } }),
  });
  for (const path of report.unlinked) console.log(pc.dim(`removed ${path}`));
  const moved = report.tasks.filter((task) => task.outcome === 'moved');
  const open = moved.find((task) => task.state !== 'closed');
  if (open !== undefined) {
    console.log(
      pc.dim(`${open.from.address} no longer names it: the task is ${open.to.address} now`),
    );
  }
  for (const line of report.next) console.log(pc.dim(`next: ${line}`));
}

/** What a rename and a renumber both report: the worktrees, the view, the hosts. */
function renderFloorMove(
  report: Pick<FloorMoveReport, 'outcome' | 'worktrees' | 'view' | 'hosts'>,
): void {
  for (const worktree of report.worktrees) {
    const at = `${worktree.address} ${worktree.branch}`;
    switch (worktree.outcome) {
      case 'moved':
        console.log(`  ${pc.green('moved')}  ${at} → ${worktree.path}`);
        break;
      case 'linked':
        console.log(`  ${pc.green('linked')}  ${at} ${pc.dim(`(outside: ${worktree.path})`)}`);
        break;
      case 'recorded':
        console.log(
          `  ${pc.dim('recorded')}  ${at} → ${worktree.path} ${pc.dim('(no checkout here)')}`,
        );
        break;
      case 'placed':
        break;
      case 'left':
        console.log(
          `  ${pc.yellow('left')}  ${at} at ${worktree.path} — ${worktree.reason ?? ''} ` +
            pc.dim('(then: ward workspace upgrade)'),
        );
        break;
    }
  }
  for (const dir of report.view.retired) console.log(pc.dim(`retired ${dir}/`));
  for (const item of report.view.residue) {
    console.log(pc.yellow(`kept ${item.path} — ${item.reason}`));
  }
  for (const line of report.hosts?.renamed ?? []) console.log(pc.dim(line));
  for (const line of report.hosts?.failed ?? []) {
    console.log(pc.yellow(`could not rename a host (${line}) — it is renamed at the next attach`));
  }
  if (report.outcome === 'moved') {
    console.log(pc.dim('other machines follow at their next pull: ward workspace upgrade there'));
  }
}

/**
 * The ground floor says what it is on the line that names it
 * (design/0041-ground-floor/): floor 0 is not just the first row, it is the
 * floor every workspace has and the home of work on the workspace itself, and
 * a reader who has never seen this workspace before should not have to infer
 * that from the slug.
 */
function groundFloorNote(project: { readonly floor: number }): string {
  return project.floor === GROUND_FLOOR ? pc.dim(' (ground floor)') : '';
}

function renderState(state: WorkState): string {
  return { active: pc.green('active'), paused: pc.yellow('paused'), closed: pc.dim('closed') }[
    state
  ];
}

/**
 * A floor's state as a listing shows it: `vacant` in place of `active` for an
 * open floor with no task in flight (design/0138-floor-close/), so a floor
 * between tasks never reads as one somebody closed.
 */
function renderFloorState(state: WorkState, vacant: boolean): string {
  return vacant ? 'vacant' : renderState(state);
}

async function cmdProjectList(all: boolean, json: boolean): Promise<void> {
  const root = await requireWorkspace();
  const projects = await readProjects(root);
  const tasks = await readTasks(root);
  const now = Date.now();
  let hiddenProjects = 0;
  let hiddenTasks = 0;
  const entries = projects.flatMap((project) => {
    const own = tasks.filter((task) => task.dir.startsWith(`${project.dir}/`));
    const states = own.map((task) => task.record.state);
    const derived = projectState(project.record, states);
    if (
      !all &&
      settledProject(
        project.record,
        own.map((task) => task.record),
        now,
      )
    ) {
      hiddenProjects += 1;
      hiddenTasks += own.length;
      return [];
    }
    return [
      {
        record: project.record,
        derived,
        vacant: vacantProject(project.record, states),
        taskCount: own.length,
      },
    ];
  });
  const hidden = {
    tasks: hiddenTasks,
    projects: hiddenProjects,
    settledAfterDays: SETTLED_AFTER_DAYS,
  };
  if (json) {
    printJson(projectListJson(entries, hidden));
    return;
  }
  if (entries.length === 0 && hiddenProjects === 0) {
    console.log(pc.dim('no projects — open one with: ward project open SLUG'));
    return;
  }
  for (const entry of entries) {
    const claims =
      entry.record.repositories === undefined
        ? ''
        : ` · repos: ${entry.record.repositories.join(', ')}`;
    console.log(
      `  floor ${pc.bold(String(entry.record.floor))} — ` +
        `${floorGlyph(entry.record)}${entry.record.slug}` +
        `${groundFloorNote(entry.record)} [${renderFloorState(entry.derived, entry.vacant)}] ` +
        pc.dim(`(${entry.taskCount} tasks${claims})`) +
        floorColorCue(entry.record),
    );
  }
  renderHidden(hidden, 'ward project list --all');
}

async function cmdTaskList(filter: TaskFilter, all: boolean, json: boolean): Promise<void> {
  const root = await requireWorkspace();
  // Filter first, then window: `hidden` counts only tasks that matched the
  // filter and were cut by the window — what the caller asked for and did
  // not get. A task the filter excluded was excluded on request, not hidden
  // (design/0049-task-list-filters/).
  const everyone = await readTasks(root);
  const tasks = everyone.filter((task) => matchesTaskFilter(task.record, filter));
  const now = Date.now();
  const windowed = all || filterLiftsWindow(filter);
  const shown = glanceOrder(
    windowed ? tasks : tasks.filter((task) => !settledTask(task.record, now)),
    (task) => task.record.state,
  );
  const probe = await probeForge(openPrUrls(shown.map((task) => task.record)));
  const hidden = {
    tasks: tasks.length - shown.length,
    projects: 0,
    settledAfterDays: SETTLED_AFTER_DAYS,
  };
  const entries = shown.map((task) => {
    const forge = forgeStates(task.record, probe);
    return {
      record: task.record,
      // Among the whole workspace, not the filtered rows: a filter that left
      // out one of two tasks sharing a room must not make the other's room
      // address look unique (design/0058-room-collisions/).
      address: distinctAddress(task, everyone),
      inReview: inReview(task.record, forge),
      ...(forge === undefined ? {} : { forge }),
    };
  });
  if (json) {
    printJson(taskListJson(entries, hidden));
    return;
  }
  const filtered = filterWords(filter);
  if (entries.length === 0 && hidden.tasks === 0) {
    console.log(
      pc.dim(
        filtered.length === 0
          ? 'no tasks — open one with: ward task open SLUG'
          : `no tasks match ${filtered.join(' ')}`,
      ),
    );
    return;
  }
  for (const entry of entries) {
    const { record } = entry;
    const floor = record.floor === undefined ? '' : pc.dim(` (floor ${record.floor})`);
    const prs = entry.forge === undefined ? '' : pc.dim(` — prs: ${forgeSummary(entry.forge)}`);
    console.log(`  ${renderTaskIdentity(record, entry.address, entry.inReview, floor)}${prs}`);
  }
  // The footer's command keeps the filter, so the one flag it names shows
  // the hidden rows of THIS listing rather than the whole history.
  renderHidden(hidden, ['ward task list', ...filtered, '--all'].join(' '));
  renderForgeUnavailable(
    !probe.live,
    shown.map((task) => task.record),
  );
}

/** A filter spelled back as the flags that express it, quoted where a shell would need it. */
function filterWords(filter: TaskFilter): string[] {
  const quote = (value: string) =>
    /^[\w.@:/+-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
  return [
    ...(filter.slug === undefined ? [] : [`--slug ${quote(filter.slug)}`]),
    ...(filter.state === undefined ? [] : [`--state ${filter.state}`]),
    ...(filter.floor === undefined ? [] : [`--floor ${filter.floor}`]),
    ...(filter.repo === undefined ? [] : [`--repo ${quote(filter.repo)}`]),
  ];
}

/**
 * `ward task show ADDRESS` (design/0043-task-next-surface/): one task, one
 * screen, ending in the single line that says what to do now. The blocks run
 * in the order the question is asked — what is this, what is out for review,
 * where is the work, who is on it, what next — and each is skipped when it is
 * empty rather than printed as a heading over nothing.
 */
async function cmdTaskShow(root: string, code: string, all: boolean, json: boolean): Promise<void> {
  const detail = await taskDetail(root, code, { all });
  if (json) {
    printJson(taskShowJson(detail));
    return;
  }
  const { status } = detail;
  const record = status.task;
  console.log(
    `${pc.bold(status.address)} ${record.slug} [${renderState(record.state)}` +
      `${status.inReview ? pc.cyan(' · in-review') : ''}` +
      `${record.state === 'closed' && record.outcome !== undefined ? pc.dim(` · ${record.outcome}`) : ''}]`,
  );
  const floor =
    detail.project === undefined
      ? 'legacy bare task (no floor)'
      : `${detail.project.floor} — ${detail.project.slug}${detail.project.floor === GROUND_FLOOR ? ' (ground floor)' : ''}`;
  renderField('floor', floor);
  if (record.purpose !== undefined) renderField('purpose', record.purpose);
  if (record.repositories !== undefined) renderField('repos', record.repositories.join(', '));
  renderField('opened', record.openedAt);
  if (record.closedAt !== undefined) renderField('closed', record.closedAt);
  renderField('brief', renderBrief(detail.brief, status.address));
  if (detail.dispatch !== undefined) {
    renderField(
      'handed',
      `over by ${describeSender(detail.dispatch.record)} at ${detail.dispatch.record.sentAt} ` +
        `[${renderDispatchState(detail.dispatch)}]`,
    );
  }

  if (record.prs.length > 0) {
    console.log(`\n${pc.bold('pull requests')}`);
    for (const line of renderPrLines(record.prs, status.forge)) console.log(line);
  }
  if (status.worktrees !== undefined && status.worktrees.length > 0) {
    console.log(`\n${pc.bold('worktrees')}`);
    for (const worktree of status.worktrees) {
      console.log(renderWorktreeFreshness(status.address, worktree));
    }
  }
  if (detail.sessions.length > 0) {
    console.log(`\n${pc.bold('sessions')}`);
    for (const session of detail.sessions) {
      console.log(
        `    ${pc.bold(session.id)} — ${session.purpose} ` +
          pc.dim(`(${sessionNote(detail.machine, session)})`),
      );
    }
  }
  console.log(`\n${pc.bold('next')}\n    ${detail.next.text}`);
  renderForgeUnavailable(status.forge === undefined, [record]);
}

/**
 * The brief line (design/0056, design 0057): the path, and how it reads. A
 * typed brief is the path alone; the other standings say what to do.
 */
function renderBrief(brief: TaskDetail['brief'], address: string): string {
  switch (brief.standing) {
    case 'typed':
      return brief.path;
    case 'untyped':
      return `${brief.path} ${pc.dim(`(untyped — it still serves; type it: ward task brief ${address} ${brief.path})`)}`;
    case 'invalid':
      return `${brief.path} ${pc.yellow('(invalid front matter — see ward doctor)')}`;
    case 'absent':
      return pc.dim(`none — record one with: ward task brief ${address} FILE`);
  }
}

/** A header field: an aligned dim label, the value plain. */
function renderField(label: string, value: string): void {
  console.log(`  ${pc.dim(label.padEnd(8))} ${value}`);
}

/**
 * `task dispatch` (design/0067-floor-dispatch/): the record, then the nudge.
 * The hand-off is committed before a key is typed anywhere, and the nudge is
 * reported whatever became of it — it is never the reason the verb fails.
 */
async function cmdTaskDispatch(
  slug: string,
  to: number,
  briefFile: string,
  repos: readonly string[],
  purpose: string | undefined,
  json: boolean,
): Promise<void> {
  const root = await requireMutableWorkspace();
  for (const name of repos) requireRegistered(root, name);
  const text = briefFile === '-' ? await invocation().readStdin() : await readBriefFile(briefFile);
  const declared = declaredSession();
  const report = await dispatchTask(root, slug, {
    to,
    brief: text,
    ...(purpose === undefined ? {} : { purpose }),
    ...(repos.length === 0 ? {} : { repositories: repos }),
    ...(declared === undefined ? {} : { declared }),
  });
  let nudges: Nudge[];
  try {
    nudges = await nudgeFloor(root, to, dispatchNotice(report.record, report.task.record.slug));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    nudges = [{ session: '?', outcome: 'unknown', detail: reason }];
  }
  if (json) {
    printJson(taskDispatchJson(report, nudges));
    return;
  }
  console.log(
    `${pc.green('handed')} ${pc.bold(report.address)} — ${report.task.record.slug} to floor ` +
      `${pc.bold(String(to))} ${pc.dim(`(brief ${report.brief}; from ${describeSender(report.record)})`)}`,
  );
  // Typed to nobody: say which it was — no open session at all, or open ones
  // none of which is the floor's attending (design/0093-attending-by-opening/).
  // An attending whose run is not live is a nudge of its own, below.
  const untyped = nudges.length === 0 ? await untypedReasonHere(root, to) : undefined;
  if (untyped?.reason === 'no-attending') {
    console.log(
      pc.dim(
        `floor ${to} has no attending — ${untyped.open.join(', ')} ` +
          `${untyped.open.length === 1 ? 'is' : 'are'} open there, none its general session; ` +
          `the hand-off waits in the record, and shows in ward status. Open one: wsa ${to}`,
      ),
    );
  } else if (nudges.length === 0) {
    console.log(
      pc.dim(
        `floor ${to} has no open session — the hand-off waits in the record, and shows in ` +
          'ward status',
      ),
    );
  }
  for (const nudge of nudges) {
    const line = `${nudge.session} (floor ${to}'s attending): ${nudge.detail}`;
    console.log(
      nudge.outcome === 'typed'
        ? `${pc.green('told')} ${line}`
        : `${pc.yellow('not told')} ${line} ${pc.dim('— the hand-off waits in the record')}`,
    );
  }
  console.log(pc.dim(`where it stands: ward task dispatches --to ${to}`));
}

async function cmdTaskDispatches(
  given: DispatchFilter,
  mine: boolean,
  all: boolean,
  json: boolean,
): Promise<void> {
  const root = await requireWorkspace();
  const filter = mine ? { ...given, ...(await ownDispatchFilter(root, declaredSession())) } : given;
  const listing = await listDispatches(root, filter, { all });
  if (json) {
    printJson(taskDispatchesJson(listing.dispatches, listing.hidden));
    return;
  }
  if (listing.dispatches.length === 0 && listing.hidden === 0) {
    console.log(pc.dim('no hand-offs — hand a task to a floor with: ward task dispatch'));
    return;
  }
  for (const standing of listing.dispatches) console.log(`  ${renderDispatch(standing)}`);
  if (listing.hidden > 0) {
    console.log(
      pc.dim(
        `${listing.hidden} settled hand-off${listing.hidden === 1 ? '' : 's'} hidden ` +
          `(closed more than ${SETTLED_AFTER_DAYS} days ago) — show with --all`,
      ),
    );
  }
}

/** One hand-off's line: the task, the two floors, and where it stands. */
function renderDispatch(standing: DispatchStanding): string {
  const { record, task } = standing;
  const from =
    record.fromFloor !== undefined
      ? `floor ${record.fromFloor}`
      : (record.fromSession ?? 'a human');
  const moved = standing.floor === undefined ? '' : `, now on floor ${standing.floor}`;
  return (
    `${pc.bold(standing.address)} ${task.record.slug} ${pc.dim(`${from} → floor ${record.to}${moved}`)} ` +
    `[${renderDispatchState(standing)}]`
  );
}

function renderDispatchState(standing: DispatchStanding): string {
  switch (standing.state) {
    case 'pending': {
      // The age says what no daemon would (design/0100-hand-off-waiting/).
      const age = waitedFor(standing.record.sentAt);
      return pc.yellow(age === undefined ? 'pending' : `pending for ${age}`);
    }
    case 'picked-up':
      return (
        pc.green('picked up') +
        (standing.pickedUp === undefined ? '' : pc.dim(` by ${standing.pickedUp.session}`))
      );
    case 'closed':
      return pc.dim(
        `closed${standing.task.record.outcome === undefined ? '' : ` · ${standing.task.record.outcome}`}`,
      );
  }
}

/** The floor a session is responsible for — undefined for any but a floor's own, or an unknown id. */
/**
 * The floor an open task stands on — the floor a session opened with only
 * `--task` belongs to (design/0078-task-named-windows/). A legacy bare task
 * stands on none, and a floor's session cannot work it.
 */
async function floorOfTask(root: string, address: string): Promise<number> {
  const task = await resolveOpenTask(root, address);
  const floor = taskFloor(task);
  if (floor === undefined) {
    throw new WardError(
      `${address.toLowerCase()} is a legacy bare task, on no floor — a floor's session works its ` +
        `own floor's tasks; open a session on the task itself: ward session open ${address} ` +
        '--purpose TEXT',
    );
  }
  return floor;
}

async function floorOfSession(root: string, id: string): Promise<number | undefined> {
  try {
    const { record } = await findSession(root, id);
    return record.state === 'open' ? record.floor : undefined;
  } catch (error) {
    if (error instanceof WardError) return undefined; // resume refuses it, in its own words
    throw error;
  }
}

/**
 * The hand-offs waiting on a floor, said to whoever opens or resumes that
 * floor's session (design/0067-floor-dispatch/) — on stderr, so a `--json`
 * document stays alone on stdout. Silent when nothing waits.
 */
async function notePendingDispatches(root: string, floor: number | undefined): Promise<void> {
  if (floor === undefined) return;
  const waiting = (await listDispatches(root, { to: floor, state: 'pending' })).dispatches;
  if (waiting.length === 0) return;
  console.error(
    pc.yellow(
      `floor ${floor} has ${waiting.length} hand-off${waiting.length === 1 ? '' : 's'} waiting ` +
        `(${waiting.map((standing) => standing.address).join(', ')}) — ` +
        `see: ward task dispatches --to ${floor} --state pending`,
    ),
  );
}

/** A summary file, read relative to where the caller stands, refused legibly when absent. */
async function readSummaryFile(path: string): Promise<string> {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    throw new WardError(`no file at '${path}' — pass the summary as a file, or - for stdin`);
  }
  return file.text();
}

/**
 * A delivery added to a landed reflection (design/0133-reflection-delivers-after-merge/):
 * the record on the main line, and its deliveries as they stand now.
 */
function renderLandedDelivery(report: ReflectionRecordReport): void {
  console.log(
    (report.outcome === 'unchanged'
      ? `${pc.yellow('unchanged')} reflection ${report.number} of floor `
      : `${pc.green('delivered')} — added to landed reflection ${report.number} of floor `) +
      `${pc.bold(String(report.floor))} — ${report.slug} ` +
      pc.dim(`(${report.path}, commit ${report.commit} on ${report.branch})`) +
      alreadyNamedLine(report.alreadyNamed) +
      report.deliveries.map((delivery) => `\n  delivers ${renderDelivery(delivery)}`).join(''),
  );
}

/** The tasks a recording named that the record already listed: said, never added twice. */
function alreadyNamedLine(addresses: readonly string[] | undefined): string {
  if (addresses === undefined || addresses.length === 0) return '';
  return `\n  already named, nothing added for: ${addresses.join(', ')}`;
}

function renderReflectionActs(acts: readonly ReflectionAct[]): void {
  console.log('\nNext:');
  for (const act of acts) {
    console.log(`  ${pc.bold(act.step)} — ${act.detail}`);
    if (act.command !== undefined) console.log(`    ${act.command}`);
  }
}

/** Where a dream rule's value came from, as `dream cadence` says it. */
const DREAM_SOURCE_WORDS = {
  floor: "set on the floor's record",
  workspace: 'set on the workspace record',
  default: "Ward's default",
} as const;

function renderDreamPacket(packet: DreamPacket): void {
  const since =
    packet.since === undefined
      ? 'never dreamt'
      : `since dream ${packet.since.number} (${packet.since.through}` +
        `${packet.since.focus === undefined ? '' : `, floor ${packet.since.focus}`})`;
  console.log(
    `${packet.focus === undefined ? 'Every floor' : `Floor ${pc.bold(String(packet.focus))} and the ground floor`}: ` +
      `${packet.total.notes} notes in ${packet.total.files} files, ${packet.total.bytes} bytes, ${since}` +
      pc.dim(
        ` — due at ${packet.cadence.bytes} bytes a floor unless the floor sets its own, or ` +
          `${packet.cadence.days} days`,
      ),
  );
  if (packet.vehicle !== undefined) {
    console.log(
      `  dream open: task ${pc.bold(packet.vehicle.task)}` +
        (packet.vehicle.path === undefined
          ? ''
          : `, ${packet.vehicle.path} (branch ${packet.vehicle.branch}) — measured there`),
    );
  }
  for (const notes of packet.floors) {
    const range =
      notes.oldest === undefined
        ? 'undated'
        : `${notes.oldest} to ${notes.newest} (${notes.dated} dated)`;
    console.log(
      `\n  ${pc.bold(`floor ${notes.floor}`)} ${notes.slug}${notes.ground === true ? pc.dim(' (ground)') : ''} ` +
        pc.dim(notes.path) +
        (notes.missing === true
          ? pc.yellow(' [no notes file]')
          : `\n      ${notes.notes} notes, ${notes.lines} lines, ${notes.bytes} bytes` +
            `${notes.over ? pc.yellow(' [past its size]') : ''} — ${range}` +
            (notes.limit.from === 'floor'
              ? pc.dim(`\n      held to ${notes.limit.value} bytes, set on the floor's record`)
              : '')),
    );
    for (const repo of notes.repositories) {
      console.log(
        pc.dim(
          `      claims ${repo.name}${repo.checkout === undefined ? '' : ` — check read-only in ${repo.checkout}`}`,
        ),
      );
    }
  }
  if (packet.vehicle === undefined) {
    console.log(
      `\nOpen it with: ward dream open${packet.focus === undefined ? '' : ` --floor ${packet.focus}`}`,
    );
  }
}

function renderReflectionPacket(packet: ReflectionPacket): void {
  const since =
    packet.since === undefined
      ? 'never reflected on'
      : `since reflection ${packet.since.number} (${packet.since.through})`;
  console.log(
    `Floor ${pc.bold(String(packet.floor))} — ${packet.slug}: ${packet.tasks.length} closed ` +
      `task${packet.tasks.length === 1 ? '' : 's'} to reflect on, ${since}` +
      pc.dim(` — histories as ${packet.machine} sees them`),
  );
  if (packet.vehicle !== undefined) {
    console.log(
      `  reflection open: task ${pc.bold(packet.vehicle.task)}` +
        (packet.vehicle.path === undefined
          ? ''
          : `, ${packet.vehicle.path} (branch ${packet.vehicle.branch})`),
    );
  }
  for (const delivery of packet.since?.deliveries ?? []) {
    console.log(`  reflection ${packet.since?.number} delivered ${renderDelivery(delivery)}`);
  }
  if (packet.notes !== undefined) console.log(pc.dim(`  notes: ${packet.notes}`));
  if (packet.readable.files > 0) {
    console.log(
      pc.dim(
        `  readable here: ${packet.readable.files} history file` +
          `${packet.readable.files === 1 ? '' : 's'}, ${packet.readable.bytes} bytes ` +
          '(each counted once, sub-agents included)',
      ),
    );
  }
  const session = (found: ReflectionPacket['floorSessions'][number]): string =>
    `      ${found.id} [${found.state}] ${renderPacketHistory(found.history)} ` +
    pc.dim(`— ${found.purpose}`) +
    (found.continues === undefined && found.continuedBy === undefined
      ? ''
      : pc.dim(
          `\n        one conversation with ${[found.continues, found.continuedBy].filter((id) => id !== undefined).join(', ')}` +
            ` — its history from ${found.openedAt}${found.closedAt === undefined ? '' : ` to ${found.closedAt}`}`,
        )) +
    (found.earlier ?? [])
      .map(
        (run) =>
          `\n        ${pc.dim(`before the clear at ${run.clearedAt}:`)} ` +
          renderPacketHistory(run.history),
      )
      .join('');
  for (const task of packet.tasks) {
    console.log(
      `\n  ${pc.bold(task.slug)} [${task.outcome ?? 'closed'}] ` +
        pc.dim(`${task.dir}${task.closedAt === undefined ? '' : `, closed ${task.closedAt}`}`),
    );
    if (task.brief !== undefined) console.log(pc.dim(`      brief: ${task.brief}`));
    for (const pr of task.prs) console.log(pc.dim(`      pr: ${pr}`));
    for (const found of task.sessions) console.log(session(found));
  }
  if (packet.floorSessions.length > 0) {
    console.log("\n  the floor's own sessions");
    for (const found of packet.floorSessions) console.log(session(found));
  }
  if (packet.open.length > 0) {
    console.log(
      pc.dim(
        `\n  still open, not covered: ${packet.open.map((task) => `${task.address} (${task.slug})`).join(', ')}`,
      ),
    );
  }
  if (packet.tasks.length > 0 && packet.vehicle === undefined) {
    console.log(`\nOpen it with: ward reflection open ${packet.floor}`);
  }
}

/** One delivery (design/0101): the task, and where it stands now. */
function renderDelivery(delivery: DeliveryStanding): string {
  if (delivery.address === undefined) return `${delivery.task} ${pc.yellow('[no task there now]')}`;
  const state =
    delivery.state === 'closed'
      ? `closed${delivery.outcome === undefined ? '' : ` · ${delivery.outcome}`}`
      : (delivery.state ?? '');
  const repos =
    delivery.repositories === undefined || delivery.repositories.length === 0
      ? ''
      : pc.dim(` (${delivery.repositories.join(', ')})`);
  const prs = (delivery.prs ?? []).length === 0 ? '' : pc.dim(` ${(delivery.prs ?? []).join(' ')}`);
  return `${pc.bold(delivery.address)} ${delivery.slug ?? ''}${repos} [${state}]${prs}`;
}

function renderPacketHistory(
  history: ReflectionPacket['floorSessions'][number]['history'],
): string {
  switch (history.standing) {
    case 'found': {
      const subagents = history.subagents ?? [];
      return (
        `${history.path} (${history.bytes} bytes)` +
        (subagents.length === 0
          ? ''
          : pc.dim(
              ` + ${subagents.length} sub-agent transcript${subagents.length === 1 ? '' : 's'} ` +
                `(${subagents.reduce((sum, file) => sum + file.bytes, 0)} bytes) in ` +
                (subagents[0]?.path ?? '').replace(/\/[^/]*$/, ''),
            )) +
        (history.sharedWith === undefined
          ? ''
          : pc.dim(` — the same history as ${history.sharedWith.join(', ')}`))
      );
    }
    case 'gone':
      return pc.yellow('history gone');
    case 'elsewhere':
      return pc.yellow('history on another machine');
    case 'unlocatable':
      return pc.yellow('no handle to locate');
  }
}

async function cmdReflectionCadence(asked: {
  floor?: number | undefined;
  tasks?: string | undefined;
  days?: string | undefined;
  off: boolean;
  json: boolean;
}): Promise<void> {
  if (asked.off && (asked.tasks !== undefined || asked.days !== undefined)) {
    throw new WardError('--off sets both rules off — name it alone, or set --tasks and --days');
  }
  const tasks = asked.off
    ? 'off'
    : asked.tasks === undefined
      ? undefined
      : parseCadenceChange('--tasks', asked.tasks);
  const days = asked.off
    ? 'off'
    : asked.days === undefined
      ? undefined
      : parseCadenceChange('--days', asked.days);
  const writes = tasks !== undefined || days !== undefined;
  const root = writes ? await requireMutableWorkspace() : await requireWorkspace();
  const report = await reflectionCadence(root, {
    ...(asked.floor === undefined ? {} : { floor: asked.floor }),
    ...(tasks === undefined ? {} : { tasks }),
    ...(days === undefined ? {} : { days }),
  });
  if (asked.json) {
    printJson(reflectionCadenceJson(report));
    return;
  }
  const where = report.floor === undefined ? "the workspace's defaults" : `floor ${report.floor}`;
  const said = report.outcome === 'shown' ? '' : ` — ${pc.green(report.outcome)}`;
  console.log(`Reflection cadence of ${pc.bold(where)}${said}`);
  for (const key of REFLECTION_KEYS) {
    const setting = report.effective[key];
    console.log(
      `  ${key.padEnd(5)} ${String(setting.value).padEnd(4)} ${pc.dim(cadenceSource(setting.from))}`,
    );
  }
  if (report.effective.tasks.from === 'format') {
    console.log(
      pc.dim(
        `\nthis workspace's format predates the cadence: a floor is due at ${REFLECTION_DEFAULTS.tasks} ` +
          'unreflected closed tasks, with no time rule and no doctor finding, until: ward workspace upgrade',
      ),
    );
  } else if (report.off) {
    console.log(pc.dim('\nthe reminder is off here: nothing says this floor is due'));
  }
}

function cadenceSource(from: CadenceSource): string {
  switch (from) {
    case 'floor':
      return "set on the floor's record";
    case 'workspace':
      return 'the workspace default';
    case 'default':
      return "Ward's default";
    case 'format':
      return "the workspace's format";
  }
}

async function cmdTaskClose(
  code: string,
  outcome: 'delivered' | 'abandoned',
  assumeIdle: boolean,
  json: boolean,
): Promise<void> {
  const root = await requireMutableWorkspace();
  const caller = { session: declaredSession(), handle: ambientHandle() ?? undefined };
  const report = await closeTask(root, code, outcome, { assumeIdle, caller });
  const hint = await closeHint(root, report);
  if (json) {
    printJson(taskCloseJson(report, hint));
    return;
  }
  // The address that names the task, never the spelling typed: a bare room
  // names whichever task holds it now, and the echo is what says which one
  // that was (design/0123-bare-rooms-and-replacing-unresumable/). A room two
  // tasks hold is spoken slug-qualified, as everywhere else (0058).
  const address = await resolvableAddress(root, report.task);
  console.log(`Closing task ${pc.bold(address)} — ${report.task.record.slug}\n`);
  for (const step of report.steps) {
    console.log(`  ${pc.green('✓')} ${step.step} ${pc.dim(`(${step.detail})`)}`);
  }
  const verb = outcome === 'delivered' ? pc.green('delivered') : pc.yellow('abandoned');
  console.log(`\nTask ${pc.bold(address)} closed — ${verb}.`);
  // Each floor session the close closed, with the one command that picks its
  // conversation up (design/0129-task-close-closes-floor-sessions/).
  const resumable = report.sessions.filter((session) => session.resume !== undefined);
  if (resumable.length > 0) {
    console.log(`\nTo pick a closed floor session's conversation up again:`);
    for (const session of resumable) {
      console.log(`  ${pc.bold(session.id)}  ${session.resume}`);
    }
  }
  if (hint !== undefined) {
    console.log(pc.dim(`floor ${hint.floor} has ${dueClause(hint)} — see: ${hint.command}`));
  }
}

/**
 * The reflection hint for a close that has already happened
 * (design/0069-floor-reflection/). It is advice about the floor, so nothing
 * that goes wrong reading it may turn a completed close into a failed verb:
 * any error is no hint. A reflection's own close carries none.
 */
async function closeHint(root: string, report: CloseReport): Promise<ReflectionHint | undefined> {
  const record = report.task.record;
  if (
    record.floor === undefined ||
    record.stewardship === 'reflection' ||
    record.stewardship === 'dream'
  ) {
    return undefined;
  }
  try {
    return await reflectionHint(root, record.floor);
  } catch {
    return undefined;
  }
}

async function cmdWorktreeRebase(root: string, code: string, json: boolean): Promise<void> {
  const { task, reports } = await rebaseTaskWorktrees(root, code);
  const address = await resolvableAddress(root, task);
  // A dirty refusal is the fail-safe honored, not a failure — the same exit
  // posture as repo refresh; conflict and failed broke the verb's promise.
  const broken = reports.some((r) => r.outcome === 'conflict' || r.outcome === 'failed');
  if (json) {
    // The per-worktree outcomes are the document, conflicts included — the
    // verb completed and reported; only the exit code carries the verdict.
    printJson(worktreeRebaseJson(task.record.code, address, reports));
    if (broken) await exitWhenFlushed(1);
    return;
  }
  if (reports.length === 0) {
    console.log(
      pc.dim(
        `no worktrees on task ${address} — create one with: ward worktree create ADDRESS --repo NAME`,
      ),
    );
    return;
  }
  for (const report of reports) {
    console.log(`  ${renderRebase(report)}  ${report.record.path} ${pc.dim(`(${report.detail})`)}`);
  }
  if (broken) await exitWhenFlushed(1);
}

function renderRebase(report: RebaseReport): string {
  return {
    rebased: pc.green(' rebased'),
    current: pc.dim(' current'),
    dirty: pc.yellow('   dirty'),
    conflict: pc.red('conflict'),
    failed: pc.red('  failed'),
  }[report.outcome];
}

async function cmdWorktreeList(json: boolean): Promise<void> {
  const listings = await listWorktrees(await requireWorkspace());
  if (json) {
    printJson(worktreeListJson(listings));
    return;
  }
  if (listings.length === 0) {
    console.log(pc.dim('no worktrees — create one with: ward worktree create ADDRESS --repo NAME'));
    return;
  }
  const machine = (await readMachine()).name;
  for (const { taskAddress: address, record, present } of listings) {
    // An outside worktree made on another machine is not missing — it is
    // somewhere this machine cannot look (0065).
    const elsewhere = !present && record.machine !== undefined && record.machine !== machine;
    const where = present
      ? pc.dim(record.path)
      : elsewhere
        ? pc.dim(`${record.path} (on ${record.machine})`)
        : pc.yellow(`${record.path} (missing)`);
    // A workspace-anchored worktree names its source plainly — the workspace
    // repo has no name in the repository set (0019).
    const source = record.repo ?? 'workspace';
    console.log(
      `  ${pc.bold(address)} ${source}:${record.branch} ` +
        `${pc.dim(`(${record.disposition})`)} ${where}`,
    );
  }
}

/**
 * `session open` (design/0029-launched-sessions/), three paths through one
 * verb:
 *
 * - **TASK given** — the record-only session 0004 built. With no `--handle`,
 *   the handle is read from the harness run the caller stands in, when there
 *   is one (design/0045-agent-record-reads/).
 * - **no TASK, `--handle` given** — a record-only session at workspace scope,
 *   or at `--floor N`'s (design/0051-floor-scope-sessions/), for a run Ward did
 *   not start: an agent already running records itself by naming its run.
 * - **no TASK, no `--handle`** — the launched path, always: Ward assigns the
 *   handle, writes the record, and runs the agent in the foreground. The run
 *   the caller stands in is NOT read here — an agent at workspace or floor
 *   scope opening a session is starting a child agent, and must be able to;
 *   recording itself stays explicit, through `--handle`.
 *
 * Omitting TASK means workspace (or floor) scope EXPLICITLY, which is why this
 * verb no longer infers a task from the working directory as 0006 gave it: the
 * same bare invocation cannot mean both "the task I am standing in" and "the
 * workspace". A task session names its task, which is also what a declared
 * agent was always required to do. A session has one scope, so TASK and
 * `--floor` together are refused rather than resolved.
 *
 * `--new-task SLUG` (design/0078-task-named-windows/, build log 2026-11-22)
 * puts one step in front of the floor paths: the task is opened first — its
 * own commit, because the launch's name is worked out from the record before
 * the session exists — and the floor's session is then opened working it,
 * exactly as `--task` opens one. A failure after the task's commit leaves the
 * task open, and the refusal says so and names it.
 */
async function cmdSessionOpen(
  task: string | undefined,
  given: number | undefined,
  working: string | undefined,
  fresh: FreshTask,
  purpose: string | undefined,
  handle: string | undefined,
  dir: string | undefined,
  hostFlag: HostFlag | undefined,
  onExit: OnExit,
  json: boolean,
): Promise<void> {
  const rest = [purpose, handle, dir, hostFlag, onExit, json] as const;
  if (fresh.slug === undefined) {
    if (fresh.repo.length > 0) {
      throw new WardError(
        '--repo names what a new task touches — it goes with --new-task SLUG; a task that is ' +
          'already open records its repositories where it was opened',
      );
    }
    await openSessionAt(task, given, working, undefined, ...rest);
    return;
  }
  if (task !== undefined || working !== undefined) {
    const named = task ?? working;
    throw new WardError(
      `--new-task opens the task the session works, and ${task === undefined ? '--task' : 'a TASK'} ` +
        `names one already open — open a session on ${named} without --new-task, or a new task ` +
        'without naming another',
    );
  }
  // Refused here as well as below, because below is after the task's commit.
  if (hostFlag !== undefined && handle !== undefined) {
    throw new WardError(
      `--${hostFlag} chooses where a launched run is hosted — a session opened with --handle ` +
        'records a run Ward does not start',
    );
  }
  const root = await requireMutableWorkspace();
  const opened = await openFreshTask(root, fresh.slug, fresh.repo, given, purpose);
  const address = taskAddress(opened.task);
  if (!json) {
    console.log(
      `${pc.green('opened')} ${pc.bold(address)} — ${opened.task.record.slug}` +
        renderPlacement(opened.placement, opened.task.record.floor),
    );
  }
  try {
    await openSessionAt(undefined, opened.task.record.floor, address, opened.task, ...rest);
  } catch (error) {
    // The session may have been recorded before the failure (a run that did
    // not start): then its own message already says how to resume it, and
    // offering to open another would leave two sessions on one task. Past
    // the record, only Ward's own refusals are restated — anything else (an
    // exit the run took) is not a failure of the open.
    const qualified = qualifiedAddress(opened.task);
    const recorded = await readOpenSessions(root).then(
      (listings) => listings.some((listing) => namedTaskOf(listing.record) === qualified),
      () => false,
    );
    if (recorded && !(error instanceof WardError)) throw error;
    const why = error instanceof Error ? error.message : String(error);
    throw new WardError(
      `task ${address} ${opened.task.record.slug} is opened and stays open — ${why}` +
        (recorded
          ? ''
          : `; open its floor's session on it with: ward session open --task ${address}`),
    );
  }
}

/** What `session open` was given toward a new task: `--new-task SLUG` and its `--repo`s. */
interface FreshTask {
  readonly slug: string | undefined;
  readonly repo: readonly string[];
}

/**
 * Open the task a `session open --new-task` works. The floor is `--floor`'s,
 * or — with none — the one that claims the `--repo`s named, as `task open`
 * routes (design/0037-repo-floor-affinity/). Unlike `task open` there is no
 * ground-floor fallback: a bare `session open` means workspace scope, so a
 * floor that nothing named would be a session the caller did not ask for.
 * Everything the session open would refuse for the workspace as a whole is
 * checked BEFORE the task's commit, so a refusal there writes nothing.
 */
async function openFreshTask(
  root: string,
  slug: string,
  repositories: readonly string[],
  given: number | undefined,
  purpose: string | undefined,
): Promise<{ readonly task: FoundTask; readonly placement: Placement }> {
  for (const name of repositories) requireRegistered(root, name);
  const placement = await placeTask(root, given, repositories);
  if (placement.floor === undefined) {
    throw new WardError(
      '--new-task opens its task on a floor, and none was named — name it with --floor N' +
        (repositories.length === 0
          ? ', or route it with --repo NAME, a repository a floor claims'
          : ` (${placement.note ?? `no floor claims ${repositories.join(', ')}`})`),
    );
  }
  // The session will carry a `task-named` event, which needs format 3: an
  // older workspace refuses it now rather than after the task is written.
  requireFormatFor(root, 'session', { events: [{ event: 'task-named' }] });
  const task = await openTask(root, slug, {
    floor: placement.floor,
    ...(repositories.length === 0 ? {} : { repositories }),
    ...(purpose === undefined ? {} : { purpose }),
  });
  return { task, placement };
}

/** `session open` once any new task is opened: the three paths described above. */
async function openSessionAt(
  task: string | undefined,
  given: number | undefined,
  working: string | undefined,
  created: FoundTask | undefined,
  purpose: string | undefined,
  handle: string | undefined,
  dir: string | undefined,
  hostFlag: HostFlag | undefined,
  onExit: OnExit,
  json: boolean,
): Promise<string | undefined> {
  const root = await requireMutableWorkspace();
  // The task the session opened, carried on its report (`openedTask`).
  const overlay: SessionOverlay =
    created === undefined
      ? {}
      : { openedTask: taskMutationJson(created.record, taskAddress(created)) };
  if (working !== undefined && task !== undefined) {
    throw new WardError(
      `a session has one scope — a task session is its task's (ward session open ${task}); ` +
        `a floor's session working one names it (ward session open --task ${working})`,
    );
  }
  // A floor's session working a task stands on that task's floor
  // (design/0078-task-named-windows/), so --task alone names the floor too.
  const floor = given ?? (working === undefined ? undefined : await floorOfTask(root, working));
  // Only a launch is hosted: a record-only open starts nothing to place.
  if (hostFlag !== undefined && (task !== undefined || handle !== undefined)) {
    throw new WardError(
      `--${hostFlag} chooses where a launched run is hosted — a session opened with ` +
        `${task === undefined ? '--handle' : 'a TASK'} records a run Ward does not start`,
    );
  }
  // The session this one is opened from, when the caller declares one
  // (design/0052-session-parent-link/) — read on every path, because who
  // started a session is a fact about the open, not about its scope or
  // whether Ward launches it. The store decides whether it names a session.
  const startedBy = declaredSession();
  const started = startedBy === undefined ? {} : { startedBy };
  const at = dir === undefined ? {} : { workingDirectory: dir };
  if (task !== undefined) {
    if (floor !== undefined) {
      throw new WardError(
        `a session has one scope — name the task (ward session open ${task}) or the floor ` +
          `(ward session open --floor ${floor}), not both`,
      );
    }
    // An agent recording its own task session is standing in its harness's
    // run: the handle is read from there rather than composed by the agent,
    // which guesses when it does not know its run id — and a guessed handle
    // locates nothing. `--handle` still wins; outside any run there is none.
    const recorded = handle ?? ambientHandle() ?? undefined;
    renderSessionOpened(
      await openSession(root, task, purpose, {
        ...(recorded === undefined ? {} : { handle: recorded }),
        ...at,
        ...started,
      }),
      json,
      overlay,
    );
    return undefined;
  }
  // At workspace and floor scope only an explicit `--handle` records: with
  // none, the open launches even from inside a harness run, because that is
  // how an agent responsible for the workspace or a floor starts a child
  // session. Reading the ambient run here would turn every such launch into a
  // record of the caller itself.
  const named = working === undefined ? {} : { task: working };
  if (handle !== undefined) {
    await notePendingDispatches(root, floor);
    const options = { handle, ...at, ...started, ...named };
    renderSessionOpened(
      floor === undefined
        ? await openWorkspaceSession(root, purpose, options)
        : await openFloorSession(root, floor, purpose, options),
      json,
      overlay,
    );
    return undefined;
  }
  // Record, then launch. The document (or the human's line) is emitted from
  // the callback, so what the caller reads is the record as it stood BEFORE
  // any process existed — the ordering the whole design rests on, made
  // visible rather than merely promised.
  const scope = floor === undefined ? {} : { floor, ...named };
  await notePendingDispatches(root, floor);
  const launched = await launchSession(
    root,
    scope,
    purpose,
    dir,
    startedBy,
    (opened) => {
      if (json) printJson(sessionMutationJson(opened, overlay));
      else {
        console.log(
          `${pc.green('opened')} session ${pc.bold(opened.id)} ` +
            pc.dim(`(${describeScope(opened)}, handle ${opened.handle ?? '?'})`),
        );
        console.log(
          pc.dim(`launching the agent in ${opened.workingDirectory} — WARD_AGENT is set`),
        );
      }
    },
    { hostFlag, onNotice: warnNotice },
  );
  if ('hosted' in launched) {
    renderHosted('opened', launched.record, launched.hosted, json, overlay);
    return launched.record.id;
  }
  const { record, run } = launched;
  if (run.outcome === 'failed') {
    throw new WardError(
      `the agent did not start — ${run.cause}. Session ${record.id} is recorded and open: ` +
        `fix the harness (agent.command configures how it is started; ward doctor checks it) ` +
        `and resume it with ` +
        `ward session resume ${record.id}`,
    );
  }
  await afterRun(root, record.id, onExit, json);
  // The run's verdict is the invocation's: ward wrapped it, and swallowing a
  // nonzero exit would tell a script the agent succeeded when it did not. The
  // question is asked first — the human answers about the session, then the
  // exit code answers for the run.
  if (run.exitCode !== 0) await exitWhenFlushed(run.exitCode);
  return undefined;
}

/**
 * `session resume` — re-attach to the recorded run. The `resumed` event is on
 * the record before the process starts, and a spawn that never gets off the
 * ground has already appended `resume-failed` with its cause by the time this
 * refuses, so the trail says what happened either way.
 */
async function cmdSessionResume(
  asked: string,
  hostFlag: HostFlag | undefined,
  onExit: OnExit,
  onUnresumable: OnUnresumable,
  json: boolean,
): Promise<void> {
  const root = await requireMutableWorkspace();
  // A floor session a task's close closed is picked up in a successor
  // continuing the same run (design/0129-task-close-closes-floor-sessions/):
  // the closed record stays closed, and the successor is what resumes.
  let id = asked;
  const picked = await pickUpConversation(root, asked);
  if (picked !== undefined) {
    const note =
      `session ${asked} was closed with its task — its conversation continues as ` +
      `${picked.to.record.id}, on floor ${picked.to.record.floor ?? '?'}`;
    if (json) console.error(note);
    else console.log(`${pc.green('picked up')} ${pc.dim(note)}`);
    id = picked.to.record.id;
  }
  await notePendingDispatches(root, await floorOfSession(root, id));
  let launched: LaunchedSession;
  try {
    launched = await resumeSession(
      root,
      id,
      (resumed) => {
        if (json) printJson(sessionMutationJson(resumed));
        else {
          console.log(
            `${pc.green('resuming')} session ${pc.bold(resumed.id)} ` +
              pc.dim(`(${resumed.handle ?? '?'}, in ${resumed.workingDirectory})`),
          );
        }
      },
      { hostFlag, onNotice: warnNotice },
    );
  } catch (error) {
    const successor = await offerReplacement(root, error, onUnresumable, json);
    await openSuccessor(root, successor, hostFlag, onExit, json);
    return;
  }
  if ('hosted' in launched) {
    renderHosted(
      launched.hosted.adopted === true ? 'adopted' : 'resumed',
      launched.record,
      launched.hosted,
      json,
    );
    return;
  }
  const { record, run } = launched;
  if (run.outcome === 'failed') {
    throw new WardError(
      `the agent did not start — ${run.cause}. Session ${record.id} is still open and the ` +
        'failure is recorded on it (resume-failed); locate its history with: ' +
        `ward session locate ${record.id}`,
    );
  }
  await afterRun(root, record.id, onExit, json);
  if (run.exitCode !== 0) await exitWhenFlushed(run.exitCode);
}

/** What `session restart` was handed (design/0091-session-restart/). */
interface RestartArgs {
  readonly id: string | undefined;
  readonly all: boolean;
  readonly go: boolean;
  readonly floor: number | undefined;
  readonly afterTurn: boolean;
  readonly assumeIdle: boolean;
}

/**
 * Which restart this is: the ID of one session, or undefined for `--all`.
 * Every combination that means nothing is refused by name, before anything
 * is read.
 */
function restartTarget(args: RestartArgs): string | undefined {
  const plan = 'ward session restart --all';
  if (!args.all) {
    const stray = args.go ? '--go' : args.floor !== undefined ? '--floor' : undefined;
    if (stray !== undefined) {
      throw new WardError(
        `${stray} belongs to the sweep — ${plan} prints what would restart, and ${plan} --go ` +
          `restarts it${args.id === undefined ? '' : `; one session is ward session restart ${args.id}`}`,
      );
    }
    if (args.id === undefined) {
      throw new WardError(
        'name the session to restart by its id (ward status lists them), or see what a sweep ' +
          `would restart: ${plan}`,
      );
    }
    return args.id;
  }
  if (args.id !== undefined) {
    throw new WardError(
      `--all restarts every live hosted session and ${args.id} names one — pass one or the ` +
        `other: ward session restart ${args.id}, or ${plan}`,
    );
  }
  if (args.afterTurn) {
    throw new WardError("--after-turn is the restart helper's own form and names one session");
  }
  return undefined;
}

/**
 * `session restart ID` (design/0091-session-restart/). From another terminal
 * the run is restarted now, or refused with the step that stopped it; from
 * inside the session's own window the restart is handed to a helper the host
 * owns, and the caller is told to end its turn. `--after-turn` is that
 * helper's own form.
 */
async function cmdSessionRestart(
  id: string,
  afterTurn: boolean,
  assumeIdle: boolean,
  json: boolean,
): Promise<void> {
  const root = await requireMutableWorkspace();
  const options = { assumeIdle };
  // A run whose recorded host cannot relaunch a window is refused by what that
  // host lacks, rather than looked for where it is not
  // (design/0118-rex-host-first-slice/, design/0122-rex-host-seam-narrowed/).
  const kind = hostedBy((await findSession(root, id)).record);
  if (kind !== undefined && restarting(hostOf(kind)) === undefined) {
    throw new WardError(
      `not restarted: session ${id} runs in ${kind}, and restart is not built for runs ` +
        `hosted there yet — see where it stands: ward session show ${id}`,
    );
  }
  let row: RestartRow;
  try {
    if (afterTurn) row = await restartAfterTurn(root, id, options);
    else {
      const { step } = await assessSession(root, id, options);
      row =
        step === 'self'
          ? await scheduleSelfRestart(root, id, options)
          : await restartSession(root, id, options);
    }
  } catch (error) {
    if (error instanceof RestartRefused) {
      throw new WardError(`not restarted (${error.step}): ${error.reason}`);
    }
    throw error;
  }
  if (json) {
    printJson(restartRowJson(row));
    return;
  }
  if (row.outcome === 'scheduled') {
    console.log(
      `${pc.cyan('scheduled')} restart of session ${pc.bold(id)} — it happens when this turn ` +
        'ends: end your turn now. A helper waits up to 30 s for this run to go idle, then ends ' +
        `it and starts it again in its window. If it cannot, ward session show ${id} says why.`,
    );
    return;
  }
  const where =
    row.placed === undefined
      ? ''
      : pc.dim(
          ` (${row.placed.group}, window ${row.placed.window}${row.placed.inPlace ? '' : ", placed fresh in its own floor's host"})`,
        );
  const word = row.idle === 'assumed' ? pc.dim(` — idle assumed on your word (${row.detail})`) : '';
  console.log(`${pc.green('restarted')} session ${pc.bold(id)}${where}${word}`);
}

/**
 * `session restart --all` (design/0091-session-restart/) — the plan, and
 * with `--go` its enactment, in the shape of `session resume --all`.
 */
async function cmdSessionRestartAll(
  go: boolean,
  floor: number | undefined,
  assumeIdle: boolean,
  json: boolean,
): Promise<void> {
  const root = go ? await requireMutableWorkspace() : await requireWorkspace();
  const plan = await planRestartAll(root, { floor, assumeIdle });
  const width = Math.max(0, ...plan.sessions.map(({ record }) => record.id.length));
  const row = (session: RestartRow) => {
    if (json) return;
    // A restart on the operator's word reads differently from a measured one.
    const word = session.outcome ?? (session.idle === 'assumed' ? 'restart*' : session.step);
    const paint =
      word === 'restarted' || word === 'restart' || word === 'restart*'
        ? pc.green
        : word === 'scheduled' || word === 'self'
          ? pc.cyan
          : word === 'failed' || word === 'timeout' || word === 'refused'
            ? pc.red
            : pc.yellow;
    // A row in another host than the sweep's own says which (design/0131).
    const on = session.host === plan.kind ? '' : `${session.host}: `;
    const note = `${on}${session.reason ?? session.detail}`;
    console.log(`  ${paint(word.padEnd(11))} ${session.record.id.padEnd(width)}  ${pc.dim(note)}`);
  };
  if (!json) {
    const where =
      (plan.floor === undefined ? '' : `, floor ${plan.floor} only`) +
      (plan.assumeIdle ? ', idle assumed on your word where Ward cannot tell' : '');
    console.log(
      plan.sessions.length === 0
        ? `no open session on ${plan.machine} is hosted detached${where} — nothing to restart`
        : go
          ? `restarting on ${plan.machine}${where}, one after another:`
          : `${pc.bold('plan')} — nothing was restarted. On ${plan.machine}${where}:`,
    );
  }
  const rows = go
    ? await enactRestartAll(root, plan, { onSession: row })
    : plan.sessions.map((session) => {
        row(session);
        return session;
      });
  if (json) printJson(sessionRestartAllJson(plan, rows, go));
  else {
    if (plan.notHosted > 0) {
      console.log(
        pc.dim(
          `${plan.notHosted} open session${plan.notHosted === 1 ? ' was' : 's were'} not hosted — ` +
            'restart cannot reach a run in a terminal it does not own',
        ),
      );
    }
    if (plan.sessions.some((s) => s.idle === 'assumed')) {
      console.log(
        pc.dim(
          'restart* — idle assumed on your word, not measured: a run that is in fact mid-turn ' +
            'is cut off when its exit goes',
        ),
      );
    }
    if (!go && plan.sessions.some((s) => s.step === 'restart' || s.step === 'self')) {
      console.log(
        `restart them: ward session restart --all${plan.floor === undefined ? '' : ` --floor ${plan.floor}`}${plan.assumeIdle ? ' --assume-idle' : ''} --go`,
      );
    }
  }
  if (go && leftUndone(rows)) await exitWhenFlushed(1);
}

/** What `session resume` was handed, before it is known to be one session or all of them. */
interface ResumeArgs {
  readonly id: string | undefined;
  readonly all: boolean;
  readonly go: boolean;
  readonly floor: number | undefined;
  readonly detach: boolean;
  readonly foreground: boolean;
  readonly onExit: OnExit | undefined;
  readonly onUnresumable: OnUnresumable | undefined;
}

/**
 * Which resume this is (design/0068-bulk-session-resume/): the ID of the one
 * session, or undefined for `--all`. The two forms share a verb and not their
 * flags, so every combination that means nothing is refused here, by name,
 * before anything is read — a bulk resume that quietly ignored `--foreground`
 * or an ID would be doing something other than what was typed.
 */
function resumeTarget(args: ResumeArgs): string | undefined {
  const plan = 'ward session resume --all';
  if (!args.all) {
    const stray = args.go ? '--go' : args.floor !== undefined ? '--floor' : undefined;
    if (stray !== undefined) {
      throw new WardError(
        `${stray} belongs to the bulk resume — ${plan} prints what would come back, ` +
          `and ${plan} --go starts it${args.id === undefined ? '' : `; one session is ward session resume ${args.id}`}`,
      );
    }
    if (args.id === undefined) {
      throw new WardError(
        'name the session to resume by its id (ward status lists them), or see what a bulk ' +
          `resume would bring back: ${plan}`,
      );
    }
    return args.id;
  }
  if (args.id !== undefined) {
    throw new WardError(
      `--all resumes every hosted session and ${args.id} names one — pass one or the other: ` +
        `ward session resume ${args.id}, or ${plan}`,
    );
  }
  if (args.foreground) {
    throw new WardError(
      '--all hosts every run detached — one terminal cannot hold several runs in the ' +
        'foreground. Resume one session here with ward session resume, its id (ward status ' +
        'lists them) and --foreground',
    );
  }
  if (args.onExit !== undefined) {
    throw new WardError(
      '--on-exit answers for a foreground run when it exits — --all starts detached runs and ' +
        'returns while they are going, so there is no exit to answer for',
    );
  }
  if (args.onUnresumable !== undefined) {
    throw new WardError(
      '--on-unresumable answers for the one session a resume names — --all passes over a ' +
        'session it cannot resume and reports it, so there is no question to answer',
    );
  }
  // `--detach` beside `--all` says what is already true, and is let through.
  return undefined;
}

/**
 * `session resume --all` (design/0068-bulk-session-resume/) — the plan, and
 * with `--go` its enactment. The bare form is a read: it prints, floor by
 * floor, what would come back, and writes nothing. `--go` walks the same plan
 * and prints each session as it is settled, so a human watching sees the
 * floors come back in order; under `--json` the one document is emitted at
 * the end, because it is the report of the whole run.
 *
 * The verdict is the exit code's, as `worktree rebase` set the precedent: the
 * verb ran and reported, and exits 1 when something it tried — or could not
 * read — is not running.
 */
async function cmdSessionResumeAll(
  go: boolean,
  floor: number | undefined,
  json: boolean,
): Promise<void> {
  const root = go ? await requireMutableWorkspace() : await requireWorkspace();
  const plan = await planResumeAll(root, { floor });
  const floors = new Map(
    (await readProjects(root)).map(({ record }) => [
      record.floor,
      `${floorGlyph(record)}${record.slug}`,
    ]),
  );
  const width = Math.max(0, ...plan.sessions.map(({ record }) => record.id.length));
  let heading: string | undefined;
  const row = (session: EnactedSession) => {
    if (json) return;
    const under = session.coordinator
      ? 'coordinator'
      : `floor ${session.floor} — ${floors.get(session.floor) ?? '?'}`;
    if (under !== heading) console.log(pc.bold(under));
    heading = under;
    console.log(
      `  ${resumeWord(session)} ${session.record.id.padEnd(width)}  ${resumeNote(plan, session)}`,
    );
  };
  if (!json) console.log(resumeLead(plan, go));
  const sessions = go
    ? await enactResumeAll(root, plan, { onSession: row })
    : plan.sessions.map((session) => {
        row(session);
        return session;
      });
  if (json) printJson(sessionResumeAllJson(plan, sessions, go));
  else for (const line of resumeClosing(plan, sessions, go)) console.log(line);
  if (go && leftBroken(sessions)) await exitWhenFlushed(1);
}

/** The line above the rows: what this is, and — for a plan — that nothing happened. */
function resumeLead(plan: ResumePlan, go: boolean): string {
  const where = plan.floor === undefined ? '' : `, floor ${plan.floor} only`;
  if (plan.sessions.length === 0) {
    return `no open session on ${plan.machine} was hosted detached${where} — nothing to resume`;
  }
  if (
    go &&
    !plan.sessions.some((session) => session.step === 'resume' || session.step === 'adopt')
  ) {
    return `nothing to resume on ${plan.machine}${where} — where things stand:`;
  }
  return go
    ? `resuming on ${plan.machine}${where}, one after another:`
    : `${pc.bold('plan')} — nothing was started. On ${plan.machine}${where}, in the order they would come back:`;
}

/** The row's one word: the outcome once attempted, the plan's step otherwise. */
function resumeWord(session: EnactedSession): string {
  const word = session.outcome ?? session.step;
  const paint = {
    adopt: pc.cyan,
    adopted: pc.green,
    resume: pc.cyan,
    resumed: pc.green,
    live: pc.dim,
    gone: pc.yellow,
    elsewhere: pc.dim,
    unknown: pc.yellow,
    exited: pc.red,
    failed: pc.red,
  }[word];
  // Padded to the longest word, `elsewhere`, so the ids line up.
  return paint(word.padEnd('elsewhere'.length));
}

/** `rex: ` before a row's detail when the row is not in the sweep's own host. */
function onHost(plan: ResumePlan, session: EnactedSession): string {
  return session.host === plan.kind ? '' : `${session.host}: `;
}

function resumeNote(plan: ResumePlan, session: EnactedSession): string {
  switch (session.outcome) {
    case 'resumed':
      return pc.dim(`${session.group ?? '?'}, window ${session.live.window ?? '?'}`);
    case 'adopted':
      return pc.dim(
        `${session.host} brought it back; recorded as its run in ${session.group ?? '?'}, ` +
          `window ${session.live.window ?? '?'}`,
      );
    case 'exited':
      return `${session.cause ?? 'ended'} — see: ward session show ${session.record.id}`;
    case 'failed':
      return session.cause ?? 'did not start';
    default:
      // A row in another host than the sweep's own says which (design/0131).
      return session.step === 'resume'
        ? `${pc.dim(`${onHost(plan, session)}${session.detail}`)}  ${session.record.purpose}`
        : pc.dim(`${onHost(plan, session)}${session.detail}`);
  }
}

/** What follows the rows: the counts, what needs the human, and the next command. */
function resumeClosing(
  plan: ResumePlan,
  sessions: readonly EnactedSession[],
  go: boolean,
): string[] {
  const counts = tally(sessions);
  const said = (n: number, text: string) => (n === 0 ? [] : [`${n} ${text}`]);
  const lines: string[] = [];
  const summary = [
    ...(go
      ? [
          ...said(counts.adopted, 'adopted'),
          ...said(counts.resumed, 'resumed'),
          ...said(counts.exited, 'ended at once'),
          ...said(counts.failed, 'failed'),
        ]
      : [...said(counts.adopt, 'to adopt'), ...said(counts.resume, 'to resume')]),
    ...said(counts.live, 'already running'),
    ...said(counts.gone, 'with no history here'),
    ...said(counts.elsewhere, 'on another machine'),
    ...said(counts.unknown, 'could not be read'),
  ];
  if (summary.length > 0) lines.push('', `${summary.join(', ')}.`);
  if (counts.gone > 0) {
    lines.push(
      pc.yellow(
        `${counts.gone === 1 ? '1 session' : `${counts.gone} sessions`} cannot be resumed: the ` +
          'harness history is gone. Nothing was attempted and no event was written; each stays ' +
          'open until you close it or start a fresh session in its place. To close: ' +
          sessions
            .filter((s) => s.step === 'gone')
            .map((s) => `ward session close ${s.record.id}`)
            .join('; '),
      ),
    );
  }
  if (plan.notHosted > 0) {
    lines.push(
      pc.dim(
        `${plan.notHosted} open session${plan.notHosted === 1 ? ' was' : 's were'} not hosted ` +
          '(run in a terminal, or recorded by its own agent) — Ward cannot see those runs and ' +
          'starts nothing over them: ward status',
      ),
    );
  }
  if (plan.outside > 0) {
    lines.push(
      pc.dim(`${plan.outside} more hosted on other floors — leave out --floor to plan them all`),
    );
  }
  if (!go && (counts.resume > 0 || counts.adopt > 0)) {
    lines.push(
      pc.dim(
        'Every open hosted session is here, including any whose run had already ended before ' +
          'its host went away: Ward does not store whether a run was going. Close what should ' +
          'not come back with ward session close and its id from the rows above, then:',
      ),
      `start them: ward session resume --all${plan.floor === undefined ? '' : ` --floor ${plan.floor}`} --go`,
    );
  }
  if (go) {
    const joins = [...new Set(sessions.flatMap((s) => (s.join === undefined ? [] : [s.join])))];
    for (const join of joins) lines.push(`join: ${join}`);
    if (leftBroken(sessions)) {
      lines.push(
        pc.yellow(
          'Not everything came back. Each failure is recorded on its session where a run was ' +
            'attempted; run the plan again to see where things stand: ward session resume --all',
        ),
      );
    }
  }
  return lines;
}

/**
 * `session show` (design/0045-agent-record-reads/) — one session's record,
 * open or closed, at any scope: the read that answers "did that session
 * close, and when?" without opening the record file. Its document is the
 * record exactly as the session mutations emit it, so what a caller learns
 * from `session close --json` and from a later `session show --json` is one
 * shape.
 */
/** This machine's restart notice for a session (design/0091-session-restart/), if one stands. */
async function standingRestartNotice(root: string, id: string): Promise<RestartNotice | undefined> {
  try {
    return await readRestartNotice(await workspaceId(root), id);
  } catch {
    return undefined;
  }
}

async function cmdSessionShow(id: string, json: boolean): Promise<void> {
  const root = await requireWorkspace();
  const listing = await findSession(root, id);
  const { record } = listing;
  // The live half, when the latest launch was hosted: derived here, per read,
  // from the host itself (design/0031-detached-session-hosting/).
  const live = await liveStateOf(root, listing);
  const workingOn = workingOnOf(record, await readTasks(root));
  const attending = isAttending(record, await readAllSessions(root));
  const restartWithheld = await standingRestartNotice(root, record.id);
  if (json) {
    printJson(sessionMutationJson(record, { live, workingOn, attending, restartWithheld }));
    return;
  }
  const state = record.state === 'open' ? pc.green('open') : pc.dim('closed');
  console.log(`${pc.bold(record.id)} ${state} — ${record.purpose}`);
  const row = (label: string, value: string) => console.log(`  ${label.padEnd(9)}${value}`);
  row('scope', describeScope(record));
  if (record.machine !== undefined) row('machine', record.machine);
  row('dir', record.workingDirectory);
  row('handle', record.handle ?? pc.dim('none recorded'));
  if (record.parent !== undefined) row('parent', record.parent);
  // The continuation's link, both ways (design/0084-session-move/).
  if (record.continues !== undefined) row('moved', `from ${record.continues}, continuing it`);
  const successor = continuedBy(record);
  if (successor !== undefined) row('moved', `to ${successor}, which continues it`);
  if (workingOn !== undefined) row('working', `${workingOn.address} ${workingOn.slug}`);
  if (attending) {
    row(
      'attends',
      record.floor === undefined
        ? "floor 0 — the coordinator is the ground floor's attending, window 1 of the floor-0 host"
        : `floor ${record.floor} — its attending, window 1 of its host, what wsa ${record.floor} joins`,
    );
  }
  row('opened', record.openedAt);
  if (record.closedAt !== undefined) row('closed', record.closedAt);
  if (live !== undefined) row('live', describeLive(live));
  if (restartWithheld !== undefined) {
    row(
      'restart',
      pc.yellow(
        `withheld at ${restartWithheld.at} (${restartWithheld.step}): ${restartWithheld.reason} — ` +
          `ask again: ${restartWithheld.retry}`,
      ),
    );
  }
  if (record.events !== undefined && record.events.length > 0) {
    console.log(`\n${pc.bold('events')}`);
    for (const event of record.events) {
      const cause = event.cause === undefined ? '' : pc.dim(` — ${event.cause}`);
      const host =
        event.host === undefined
          ? ''
          : pc.dim(
              ` (in ${event.host}${event.binding === undefined ? '' : ` ${event.binding.block}`}` +
                `${event.by === undefined ? '' : `, brought back by the ${event.by}`})`,
            );
      const task = event.task === undefined ? '' : ` ${event.task}`;
      const by = event.session === undefined ? '' : ` as ${event.session}`;
      const from = event.handle === undefined ? '' : pc.dim(` (was ${event.handle})`);
      console.log(`  ${event.at} ${event.event}${task}${by}${from}${host}${cause}`);
    }
  }
}

/**
 * `session task` (design/0078-task-named-windows/): name the task a floor's
 * session is working, or set it down. The record first; then, for a session
 * whose latest run was hosted, every window of the workspace is brought to
 * its name in place — so the window says the task at once. The harness's own
 * name for the run follows at its next resume: Ward never types into a run to
 * rename it.
 */
async function cmdSessionTask(
  id: string,
  address: string | undefined,
  clear: boolean,
  json: boolean,
): Promise<void> {
  const root = await requireMutableWorkspace();
  if (clear && address !== undefined) {
    throw new WardError(
      `--clear sets the task down — name no task with it (ward session task ${id} --clear)`,
    );
  }
  if (!clear && address === undefined) {
    throw new WardError(
      `name the task the session is working (ward session task ${id} ADDRESS), or set it ` +
        `down with: ward session task ${id} --clear`,
    );
  }
  const named = await nameSessionTask(root, id, address);
  const kind = hostedBy(named.record);
  // A host that renames in place is refreshed; a Rex tab is relabelled by
  // the block its run holds (design/0137-rex-floor-identity/).
  const host = kind === undefined ? undefined : fullHost(hostOf(kind));
  const refreshed = !named.changed
    ? undefined
    : host !== undefined
      ? await refreshHosted(root, host, host.kind)
      : kind === undefined
        ? undefined
        : withRelabelled(undefined, await relabelHosted(root, hostOf(kind)));
  const workingOn = workingOnOf(named.record, await readTasks(root));
  if (json) {
    printJson(sessionMutationJson(named.record, { workingOn }));
    return;
  }
  const session = pc.bold(named.record.id);
  const task = workingOn === undefined ? undefined : `${workingOn.address} ${workingOn.slug}`;
  console.log(
    named.changed
      ? task === undefined
        ? `${pc.green('cleared')} the task of session ${session}`
        : `${pc.green('named')} ${task} on session ${session}`
      : `${pc.dim('unchanged')} — session ${session} ${task === undefined ? 'names no task' : `already works ${task}`}`,
  );
  if (refreshed !== undefined) {
    for (const line of refreshed.failed) console.log(pc.yellow(`  could not rename: ${line}`));
  }
  if (named.changed) {
    console.log(
      pc.dim(
        `  ${kind === undefined ? '' : 'its window is renamed now; '}the harness takes the name ` +
          `at its next resume (ward session resume ${named.record.id})`,
      ),
    );
  }
}

/**
 * `session move` (design/0084-session-move/): carry a workspace or floor
 * session's conversation to another floor (or to the workspace) as a
 * continuation — the old record closed, a new one continuing the same handle,
 * in one commit — then end the old window and resume the new session in its
 * floor's host when the old run was live there. src/agent/move.ts holds the
 * order and the refusals; this renders it.
 */
async function cmdSessionMove(
  id: string,
  floor: number | undefined,
  workspace: boolean,
  task: string | undefined,
  purpose: string | undefined,
  json: boolean,
): Promise<void> {
  if ((floor === undefined) === !workspace) {
    throw new WardError(
      `name where the conversation moves — ward session move ${id} --floor N, or ` +
        `ward session move ${id} --workspace`,
    );
  }
  if (task !== undefined && floor === undefined) {
    throw new WardError(
      "--task names a task on the target floor — a workspace session works no one floor's task",
    );
  }
  const root = await requireMutableWorkspace();
  const target: ContinuationScope =
    floor === undefined ? { scope: 'workspace' } : { scope: 'project', floor, task };
  const caller = { session: declaredSession(), handle: ambientHandle() ?? undefined };
  const moved = await moveSession(root, id, target, { purpose, caller });
  const tasks = await readTasks(root);
  if (json) {
    const live =
      moved.hosted?.live === undefined
        ? undefined
        : { ...moved.hosted.live, ...joinField(moved.hosted) };
    printJson({
      from: sessionMutationJson(moved.from, { teardown: moved.teardown }),
      to: sessionMutationJson(moved.to, { live, workingOn: workingOnOf(moved.to, tasks) }),
      ...(moved.hosted === undefined
        ? {}
        : {
            hosted: {
              group: moved.hosted.group,
              window: moved.hosted.window,
              floor: moved.hosted.floor,
              ...joinField(moved.hosted),
            },
          }),
      ...(moved.next === undefined ? {} : { next: moved.next }),
    } satisfies SessionMoveShape);
    return;
  }
  console.log(
    `${pc.green('moved')} session ${pc.bold(moved.from.id)} → ${pc.bold(moved.to.id)} ` +
      pc.dim(`(${describeScope(moved.to)}, handle ${moved.to.handle ?? '?'})`),
  );
  const working = workingOnOf(moved.to, tasks);
  if (working !== undefined) console.log(pc.dim(`  working ${working.address} ${working.slug}`));
  if (moved.teardown !== undefined) {
    console.log(pc.dim(`  ${moved.teardown.kind}: ${moved.teardown.detail}`));
  }
  if (moved.hosted !== undefined) {
    console.log(
      pc.dim(
        `  resumed in host ${moved.hosted.group} (floor ${moved.hosted.floor}), window ` +
          `${moved.hosted.window}`,
      ),
    );
    if (moved.hosted.join !== undefined) console.log(`join it: ${moved.hosted.join}`);
    else if (moved.hosted.watch !== undefined) console.log(`watch it ${moved.hosted.watch}`);
  }
  if (moved.next !== undefined) console.log(`next: ${moved.next}`);
}

/**
 * `session locate` — the handle resolved to its harness history. Found and
 * gone are DISTINCT OUTCOMES and both exit 0: retention belongs to the
 * harness, so a discarded transcript is an ordinary fact reflection must be
 * able to read, not a failure of this verb
 * (intent/02-subsystems/03-agent-harness.md).
 */
async function cmdSessionLocate(id: string, json: boolean): Promise<void> {
  const location = await locateSession(await requireWorkspace(), id);
  if (json) {
    printJson(sessionLocateJson(location));
    return;
  }
  // The machine is named where the record has one: "gone" means gone HERE,
  // and which computer holds the history is the difference between a thread
  // that is lost and one that is simply somewhere else.
  const machine = location.record.machine;
  const where = pc.dim(
    `(${location.handle}, ran ${machine === undefined ? '' : `on ${machine} `}` +
      `in ${location.record.workingDirectory})`,
  );
  const live =
    location.live === undefined ? '' : `\n${pc.dim(`live: ${describeLive(location.live)}`)}`;
  // The runs a clear moved the session off (design/0107-record-run-after-clear/):
  // the conversation before each clear, still the session's history.
  const earlier = location.earlier.map(
    (run) =>
      `\n${pc.dim(`before the clear at ${run.clearedAt}:`)} ` +
      (run.outcome === 'found'
        ? `${pc.green('found')} ${run.path}`
        : `${pc.yellow('gone')} ${pc.dim(`— no transcript at ${run.path}`)}`) +
      ` ${pc.dim(`(${run.handle})`)}`,
  );
  if (location.outcome === 'found') {
    console.log(`${pc.green('found')} ${location.path} ${where}${live}${earlier.join('')}`);
    return;
  }
  console.log(
    `${pc.yellow('gone')} — ${pc.dim(`no transcript at ${location.path}`)} ${where}${live}` +
      earlier.join(''),
  );
  // The retention clause is the resolving adapter's own — claude discards old
  // transcripts, pi keeps a session until a human deletes it — so the line
  // tells the truth about the harness this run was born under.
  const note = adapterForHandle(location.handle)?.retentionNote;
  if (note !== undefined) console.log(pc.dim(note));
}

/**
 * `session attach` / `session observe` (design/0031-detached-session-hosting/):
 * hand this terminal to a view of the session's live window, and exit with
 * the host client's code once it leaves. Interactive by nature — there is no
 * `--json`, and a caller without a terminal is refused, naming what it can do
 * instead. What was prepared is said on stderr first, so it is on screen once
 * the client detaches.
 */
async function cmdSessionJoin(
  verb: 'attach' | 'observe',
  id: string,
  onUnresumable: OnUnresumable = 'keep',
  json = false,
): Promise<void> {
  const root = await requireMutableWorkspace();
  const terminal = invocation().stdinIsTTY && invocation().stdoutIsTTY;
  // A document reports what an attach did without a terminal changing hands:
  // an attach that joins this terminal to a view has nothing to report.
  if (json && !(await joinsFromApp(root, id))) {
    throw new WardError(
      `--json reports an attach that brings a run forward in an app (a Rex-hosted session); ` +
        `session ${id}'s attach joins this terminal to its window, with nothing to report — ` +
        `drop --json, or read where it stands: ward session show ${id} --json`,
    );
  }
  let joined: Joined | Located | Printed;
  try {
    joined = await joinOnce(verb, root, id, terminal);
  } catch (error) {
    const successor = await offerReplacement(root, error, onUnresumable, json);
    // The fresh session is hosted where the old one was, and joined at once:
    // the human asked to attach, and attaching is what they get.
    const fresh = await openSuccessor(root, successor, 'detach', 'keep', json);
    if (fresh === undefined) return;
    joined = await joinOnce(verb, root, fresh, terminal);
  }
  if ('screen' in joined) {
    reportPrinted(joined);
    return;
  }
  if ('shown' in joined) {
    if (json) printJson(sessionAttachJson(joined));
    else reportLocated(joined);
    return;
  }
  // An observer whose window went is back at the shell without having left:
  // say why, since tmux says only that the client detached.
  if (joined.ended !== undefined) console.error(describeEnded(joined.record.id, joined.ended));
  if (joined.exitCode !== 0) await exitWhenFlushed(joined.exitCode);
}

/**
 * An attach on a host joined from an app (design/0132-rex-host-attach-and-observe/):
 * what was done to the run, then whether its tab was brought to the front,
 * and where it is either way — never "attached" where nothing was.
 */
function reportLocated(located: Located): void {
  const id = located.record.id;
  const { shown } = located;
  if (located.adopted) {
    console.log(pc.dim(`adopted session ${id}: Rex had brought its run back; nothing was started`));
  } else if (located.recreated) {
    console.log(pc.dim(`re-created session ${id} from its record (it was not running)`));
  }
  for (const moved of located.renamed) console.error(pc.dim(`renamed: ${moved}`));
  const lines = shownLines(pc.bold(id), shown);
  console.log(lines.said);
  if (lines.nothing !== undefined) console.log(pc.yellow(lines.nothing));
  if (lines.hint !== undefined) console.log(pc.yellow(lines.hint));
}

/**
 * Observe on a host with no read-only view (design/0132-rex-host-attach-and-observe/):
 * where the run is, on stderr, then its screen as it is now, on stdout — once.
 */
function reportPrinted(printed: Printed): void {
  const id = printed.record.id;
  console.error(
    pc.dim(
      `session ${id}'s screen now, in Rex ${describeWhereabouts(printed.where)} — Rex has no ` +
        `read-only view, so this is one reading; to take part: ward session attach ${id}`,
    ),
  );
  console.log(printed.screen);
}

/** One attach or observe, with the lines said before the terminal changes hands. */
function joinOnce(
  verb: 'attach' | 'observe',
  root: string,
  id: string,
  terminal: boolean,
): Promise<Joined | Located | Printed> {
  return (verb === 'attach' ? attachSession : observeSession)(root, id, {
    terminal,
    onReady: (prepared) => {
      if (prepared.recreated) {
        console.error(pc.dim(`re-created session ${id} from its record (it was not running)`));
      }
      for (const moved of prepared.renamed) console.error(pc.dim(`renamed: ${moved}`));
      const how = verb === 'observe' ? 'watching read-only' : 'attaching';
      console.error(
        pc.dim(
          `${how}: session ${id}, ${describeLive(prepared.live)} — leave with the tmux ` +
            'prefix, then d',
        ),
      );
    },
  });
}

/**
 * The question for a session that cannot be resumed
 * (design/0123-bare-rooms-and-replacing-unresumable/), asked only where
 * `unresumableDecision` allows. Anything but that refusal, and any answer but
 * yes, leaves by rethrowing: the session stays open and the refusal stands as
 * it was. A yes (or `--on-unresumable replace`) closes the session the way
 * `ward session close` does and hands back the record, so the caller can open
 * its successor at the same scope.
 */
async function offerReplacement(
  root: string,
  error: unknown,
  answer: OnUnresumable,
  json: boolean,
): Promise<SessionRecord> {
  if (!(error instanceof UnresumableError)) throw error;
  const decision = unresumableDecision({
    tty: invocation().stdinIsTTY && invocation().stdoutIsTTY,
    agent: callerIsAgent(),
    json,
    replaceable: sessionScopeOf(error.record) !== 'task',
    answer,
  });
  if (decision === 'keep') throw error;
  const id = error.record.id;
  if (decision === 'ask-default-no') {
    // The refusal first, whole: it is what the human is deciding about.
    console.error(`${pc.red('error:')} ${error.message}\n`);
    const replace = await askToClose(
      `Close session ${pc.bold(id)} and open a fresh session in its place?`,
      false,
    );
    if (!replace) {
      console.error(pc.dim(`session ${id} stays open`));
      await exitWhenFlushed(1);
    }
  }
  const { record: closed } = await closeHostedSession(root, id);
  if (!json) console.log(`${pc.dim('closed')} session ${pc.bold(closed.id)}`);
  return closed;
}

/**
 * Open the fresh session that takes a closed one's place: the same scope, and
 * for a floor session working a task that is still open, the same task. The
 * open is `ward session open`'s own path, so it is recorded, hosted and
 * reported exactly as one typed by hand. Returns the new session's id when
 * its run is hosted, the one a caller can join.
 */
async function openSuccessor(
  root: string,
  closed: SessionRecord,
  hostFlag: HostFlag | undefined,
  onExit: OnExit,
  json: boolean,
): Promise<string | undefined> {
  const working = workingTaskOf(closed, await readTasks(root));
  return openSessionAt(
    undefined,
    closed.floor,
    working === undefined ? undefined : taskAddress(working),
    undefined,
    undefined,
    undefined,
    undefined,
    hostFlag,
    onExit,
    json,
  );
}

function describeEnded(id: string, ended: Ended): string {
  switch (ended) {
    case 'closed':
      return `session ${id} was closed — the window you were watching ended with it`;
    case 'gone':
      // The record is open and the window is not there: the run exited
      // cleanly (which closes its window), or the window was ended under it.
      return (
        `session ${id}'s run ended — the window you were watching is gone, and the session ` +
        `is still open (run it again: ward session attach ${id}; end it: ward session close ${id})`
      );
    case 'restarted':
      return (
        `session ${id} was restarted in a new window — the one you were watching is gone; ` +
        `watch it again: ward session observe ${id}`
      );
  }
}

/** `--detach` and `--foreground` as the one choice they are; both together is refused. */
function hostFlagOf(detach: boolean, foreground: boolean): HostFlag | undefined {
  if (detach && foreground) {
    throw new WardError('--detach and --foreground choose opposite hosts — pass one of them');
  }
  if (detach) return 'detach';
  return foreground ? 'foreground' : undefined;
}

/** A configured host that degraded to the foreground — said on stderr, never hidden. */
function warnNotice(notice: string): void {
  console.error(pc.yellow(notice));
}

/**
 * A run placed in a detached host (design/0031-detached-session-hosting/):
 * Ward is no longer its parent, so the verb reports where it stands and how to
 * join it, then returns. Under --json the one document carries the record and
 * the window as read back a beat after placing it.
 */
function renderHosted(
  verb: 'opened' | 'resumed' | 'adopted',
  record: SessionRecord,
  hosted: HostedRun,
  json: boolean,
  overlay: SessionOverlay = {},
): void {
  const live = hosted.live === undefined ? undefined : { ...hosted.live, ...joinField(hosted) };
  if (json) {
    printJson(sessionMutationJson(record, { ...overlay, live }));
    return;
  }
  console.log(
    `${pc.green(verb)} session ${pc.bold(record.id)} ` +
      pc.dim(`(${describeScope(record)}, handle ${record.handle ?? '?'})`),
  );
  const created = hosted.createdGroup ? ', created' : '';
  if (verb === 'adopted') {
    // Nothing was started (design/0131-rex-host-restore-and-reboot/).
    const kind = hosted.live?.kind ?? 'its host';
    console.log(
      pc.dim(
        `${kind} brought its run back by itself after its server restarted, in host ` +
          `${hosted.group} (floor ${hosted.floor}), window ${hosted.window} — recorded as this ` +
          "session's run; nothing was started",
      ),
    );
  } else {
    console.log(
      pc.dim(
        `hosted in host ${hosted.group}${created} (floor ${hosted.floor}), window ${hosted.window}` +
          ' — WARD_AGENT is set in its pane',
      ),
    );
  }
  if (hosted.live?.state === 'gone') {
    // A run that exits cleanly closes its window, and its floor host goes with
    // its last one: there may be nothing left to join, so the join command is
    // not offered — the session is open, and resume is what runs it again.
    console.error(
      pc.yellow(
        'the run has already ended and left no window — it exited cleanly, or its window ' +
          `was ended. The session is still open; run it again: ward session resume ${record.id}`,
      ),
    );
  } else {
    if (hosted.live !== undefined && hosted.live.state !== 'live') {
      console.error(
        pc.yellow(`the run is ${describeLive(hosted.live)} — see: ward session show ${record.id}`),
      );
    }
    if (hosted.join !== undefined) console.log(`join it: ${hosted.join}`);
    else if (hosted.watch !== undefined) console.log(`watch it ${hosted.watch}`);
  }
  console.log(pc.dim(`end it: ward session close ${record.id}`));
}

/** The join command as an optional field: absent where no command joins the host. */
function joinField(placed: { readonly join?: string }): { join?: string } {
  return placed.join === undefined ? {} : { join: placed.join };
}

/** The run's own word, after where it runs — said only by a host that keeps it. */
function describeOwnWord(program: ProgramState | undefined): string {
  if (program === undefined) return '';
  if (program.outcome === 'unreported') {
    return ` — it reports nothing${program.reason === undefined ? '' : ` (${program.reason})`}`;
  }
  return ` — it reports itself ${describeProgram(program)}`;
}

/** One line for a hosted session's live half. */
function describeLive(live: LiveState): string {
  const where = `${live.kind} host ${live.group ?? '?'}, window ${live.window ?? '?'}`;
  const strangers =
    live.strangers.length === 0 ? '' : ` — not its own: ${live.strangers.join(', ')}`;
  if (live.restored !== undefined) return `${describeRestored(live, where)}${strangers}`;
  switch (live.state) {
    case 'live':
      return `running in ${where}${strangers}${describeOwnWord(live.program)}`;
    case 'exited':
      return `${describeExit(live)}, window kept in ${where}${strangers}`;
    case 'gone':
      // No window says only that there is none: a clean exit closes its own
      // (design/0070-clean-exit-closes-window/), and so does anything that
      // ends the window or its host. Which it was is not kept anywhere.
      return (
        `not running (no ${live.kind} window, floor ${live.floor} — it exited cleanly, ` +
        `or its window was ended)${strangers}`
      );
    case 'unknown':
      return `could not determine (${live.reason ?? 'no reason'})`;
  }
}

/**
 * A window the host restarted under (design/0125-rex-host-real-workspace/):
 * what it holds now, and that Ward leaves it as it stands.
 */
function describeRestored(live: LiveState, where: string): string {
  const after = `${live.kind} restarted since Ward placed the run`;
  // A read never writes: the verbs that act on the session adopt the run or
  // close the shell (design/0131-rex-host-restore-and-reboot/).
  switch (live.restored) {
    case 'run':
      return (
        `running in ${where} — ${after}, and brought this conversation back itself ` +
        `(not yet adopted: ward session resume records it, starting nothing)` +
        describeOwnWord(live.program)
      );
    case 'shell':
      return (
        `not running — a shell stands where the run was (${where}), left by ${live.kind}; ` +
        'ward session resume closes it and starts the run again'
      );
    default:
      return (
        `not running — ${after}, and something else runs in its window (${where}); ` +
        'Ward leaves it as it stands (see: ward doctor)'
      );
  }
}

function renderSessionOpened(
  record: SessionRecord,
  json: boolean,
  overlay: SessionOverlay = {},
): void {
  if (json) {
    printJson(sessionMutationJson(record, overlay));
    return;
  }
  console.log(
    `${pc.green('opened')} session ${pc.bold(record.id)} ` +
      pc.dim(`(${describeScope(record)}, in ${record.workingDirectory})`),
  );
}

/**
 * The moment after a foreground run exits (design/0038-machine-bound-sessions/).
 * The session is open — an exit is not a close — and the only party who knows
 * whether the thread is done is the human who just left it. So where one is
 * demonstrably present (a terminal on both ends, no `--json`, no declared
 * agent) Ward asks them once, with the default set by what the run left
 * behind; everywhere else it prints the still-open line it always printed.
 *
 * The close, when it comes, is `closeSession` — the same `closed` event and
 * the same journal commit as `ward session close`, because a session closed
 * from this question is not a lesser kind of closed.
 */
async function afterRun(root: string, id: string, onExit: OnExit, json: boolean): Promise<void> {
  const history = await runHistory(root, id);
  const decision = exitDecision({
    history,
    tty: invocation().stdinIsTTY && invocation().stdoutIsTTY,
    agent: callerIsAgent(),
    json,
    onExit,
  });
  if (decision === 'keep') {
    renderStillOpen(id, json);
    return;
  }
  if (decision !== 'close') {
    // One line of what Ward knows, then the question. The line is the reason
    // the default is what it is, said out loud, so Enter is an informed key.
    console.log(
      history === 'gone'
        ? pc.dim('\nthe run left no history (nothing to resume)')
        : pc.dim(
            `\nhistory at ${await historyPath(root, id)} — resume later with: ` +
              `ward session resume ${id}`,
          ),
    );
    if (!(await askToClose(`Close session ${pc.bold(id)}?`, decision === 'ask-default-yes'))) {
      renderStillOpen(id, json);
      return;
    }
  }
  await closeSession(root, id);
  // Under --json stdout already carries the invocation's one document (0005),
  // and a second one would break that contract for the scripts that read it.
  if (!json) console.log(`${pc.dim('closed')} session ${pc.bold(id)}`);
}

/**
 * Whether the run left a history behind. A session Ward cannot resolve a
 * handle for — none recorded, or another harness's — is `unlocatable` rather
 * than an error: the question is about closing a session, and refusing to ask
 * it because the harness is unknown would be the tail wagging the dog.
 */
async function runHistory(root: string, id: string): Promise<ExitHistory> {
  try {
    return (await locateSession(root, id)).outcome;
  } catch {
    return 'unlocatable';
  }
}

/** Where the history was found — named in the line that precedes the question. */
async function historyPath(root: string, id: string): Promise<string> {
  try {
    return (await locateSession(root, id)).path;
  } catch {
    return 'the harness';
  }
}

/**
 * The affordance after a run exits: the session is STILL OPEN. An exit is not
 * a close — open ≠ running — and the one-line resume is what turns the record
 * back into a run without the human remembering an id format.
 */
function renderStillOpen(id: string, json: boolean): void {
  if (json) return; // stdout already carries the one document (0005)
  console.log(
    pc.dim(
      `\nsession ${id} is still open — an exit is not a close. ` +
        `Resume it: ward session resume ${id}`,
    ),
  );
}

/** A due floor on its status row: `5 closed tasks unreflected, oldest 20 days`. */
function statusDue(due: ReflectionDue): string {
  const count = `${due.unreflected} closed task${due.unreflected === 1 ? '' : 's'} unreflected`;
  return due.reasons.includes('days') && due.oldestDays !== undefined
    ? `${count}, oldest ${due.oldestDays} day${due.oldestDays === 1 ? '' : 's'}`
    : count;
}

async function cmdStatus(all: boolean, json: boolean): Promise<void> {
  const report = await statusReport(await requireWorkspace(), { all });
  if (json) {
    printJson(statusJson(report));
    return;
  }
  console.log(`Workspace: ${renderState(report.workspace)}\n`);
  if (report.projects.length === 0 && report.bareTasks.length === 0) {
    console.log(pc.dim('nothing in flight — an empty workspace is active, not idle'));
    renderSessions(report);
    renderHidden(report.hidden, 'ward status --all');
    return;
  }
  const handed = new Map(report.dispatches.map((standing) => [standing.address, standing]));
  for (const project of report.projects) {
    console.log(
      `${pc.bold(`floor ${project.project.floor}`)} — ` +
        `${floorGlyph(project.project)}${project.project.slug}` +
        `${groundFloorNote(project.project)} [${renderFloorState(project.derived, project.vacant)}]` +
        floorColorCue(project.project) +
        // Said only when the floor is due a reflection — the one answer the
        // close line and doctor give too (design/0113-reflection-due/).
        (project.reflectionDue === undefined
          ? ''
          : pc.dim(` · ${statusDue(project.reflectionDue)}`)),
    );
    // The floor's own sessions lead its row (design/0051-floor-scope-sessions/):
    // whoever is responsible for the floor reads before the work on it.
    for (const session of project.sessions) {
      console.log(`  ${pc.dim('session')} ${renderSessionRow(report.machine, session)}`);
    }
    for (const task of project.tasks) {
      console.log(renderTaskStatus(task, handed.get(task.address)));
    }
    // What this floor handed to others (design/0067-floor-dispatch/): the
    // sender's view, on the sender's row, so asking where a hand-off stands
    // is reading one's own floor.
    for (const standing of report.dispatches) {
      if (standing.record.fromFloor !== project.project.floor) continue;
      console.log(`  ${pc.dim('handed off')} ${renderDispatch(standing)}`);
    }
  }
  if (report.bareTasks.length > 0) {
    console.log(pc.bold('bare tasks'));
    for (const task of report.bareTasks) {
      console.log(renderTaskStatus(task));
    }
  }
  renderSessions(report);
  // Hand-offs sent from above the floors — a workspace-scope session, a human
  // — have no floor row to sit on.
  const unfloored = report.dispatches.filter((standing) => standing.record.fromFloor === undefined);
  if (unfloored.length > 0) {
    console.log(`\n${pc.bold('handed off')}`);
    for (const standing of unfloored) console.log(`  ${renderDispatch(standing)}`);
  }
  const allTasks = [
    ...report.projects.flatMap((project) => project.tasks),
    ...report.bareTasks,
  ].map((status) => status.task);
  renderHidden(report.hidden, 'ward status --all');
  renderForgeUnavailable(report.needsYou === undefined, allTasks);
  if (report.needsYou !== undefined && report.needsYou.length > 0) {
    console.log(`\n${pc.bold('needs you')}`);
    for (const entry of report.needsYou) {
      console.log(`  ${pc.yellow('!')} ${renderNeedsYou(entry)}`);
    }
  }
}

/**
 * The open workspace-scope sessions (design/0038-machine-bound-sessions/).
 * Task sessions ride their task lines, where their work is; these have no
 * task row to sit on, and until this block they were visible only to
 * `session locate` and the records themselves. Each row says the one thing
 * that decides what to do with it: the history is here (resume), it is on
 * another machine (go there), or there is none (close it — with the command
 * to hand, since the whole point is that nothing is worth resuming).
 */
function renderSessions(report: StatusReport): void {
  if (report.sessions.length === 0) return;
  console.log(`\n${pc.bold('sessions')}`);
  for (const session of report.sessions) {
    console.log(`  ${renderSessionRow(report.machine, session)}`);
  }
}

/** One open session's line — the same at workspace scope and on a floor's row. */
function renderSessionRow(here: string, session: SessionStatus): string {
  const working =
    session.workingOn === undefined
      ? ''
      : `${pc.cyan(`working ${session.workingOn.address} ${session.workingOn.slug}`)} · `;
  const attending = session.attending === true ? `${pc.green('attending')} · ` : '';
  const run = session.run === undefined ? '' : ` ${describeRun(session.run)}`;
  return (
    `${pc.bold(session.id)} — ${attending}${working}${session.purpose} ` +
    pc.dim(`(${sessionNote(here, session)})`) +
    run
  );
}

/**
 * A status row's run (design/0118-rex-host-first-slice/): its own word while it
 * runs, else where it stands — `[rex: working]`, `[rex: exited 3]`.
 */
function describeRun(run: SessionRun): string {
  const said =
    run.state === 'live'
      ? run.program === undefined || run.program.outcome === 'unreported'
        ? 'running, unreported'
        : describeProgram(run.program)
      : run.state === 'unknown'
        ? 'could not determine'
        : run.state === 'gone'
          ? run.restored === 'shell'
            ? 'not running, a shell in its window'
            : run.restored === 'foreign'
              ? 'not running, something else in its window'
              : 'not running'
          : 'ended';
  const paint = run.state === 'live' ? pc.cyan : pc.yellow;
  const back = run.restored === 'run' ? ', brought back by the host' : '';
  return paint(`[${run.kind}: ${said}${back}]`);
}

/** What a run says of itself, in a word or two: `working`, `blocked on permission`. */
function describeProgram(program: Extract<ProgramState, { outcome: 'reported' }>): string {
  return program.blockedOn === undefined
    ? program.state
    : `${program.state} on ${program.blockedOn}`;
}

function sessionNote(here: string, session: SessionStatus): string {
  const machine = session.machine;
  if (session.history === 'found') return 'history here';
  const elsewhere = machine !== undefined && machine !== here;
  if (elsewhere) return `on ${machine} — resume it there`;
  const whose = machine === undefined ? 'machine unrecorded · ' : '';
  if (session.history === 'unlocatable') return `${whose}no harness handle`;
  return `${whose}history gone — close with: ward session close ${session.id}`;
}

/**
 * One task in `status`: the identity line, then a line per linked pull
 * request, then a line per worktree. The PR set is no longer summarized as a
 * count on the identity line (design/0043-task-next-surface/) — the lines
 * below carry everything the count carried and the URL besides, and stating
 * the same fact twice is the one-home rule broken inside a single block. A
 * CLOSED task keeps its one-line form: its PR set was resolved at the close,
 * and there is nothing left to open.
 */
function renderTaskStatus(status: TaskStatus, dispatch?: DispatchStanding): string {
  const sessions =
    status.openSessions.length === 0
      ? ''
      : pc.dim(` — sessions: ${status.openSessions.join(', ')}`);
  const lines = [
    `  ${renderTaskIdentity(status.task, status.address, status.inReview)}${sessions}`,
  ];
  // A task another floor handed over says so, and says while it waits: the
  // receiving floor reads its row and sees what nobody has picked up yet.
  if (dispatch !== undefined && status.task.state !== 'closed') {
    lines.push(
      `    ${pc.dim(`handed over by ${describeSender(dispatch.record)}`)} ` +
        `[${renderDispatchState(dispatch)}]`,
    );
  }
  if (status.task.state !== 'closed') {
    for (const line of renderPrLines(status.task.prs, status.forge)) lines.push(line);
  }
  for (const worktree of status.worktrees ?? []) {
    lines.push(renderWorktreeFreshness(status.address, worktree));
  }
  return lines.join('\n');
}

/**
 * One line per linked pull request, in PR-set order: the URL plain — the link
 * is the point, and dimming the thing the human came to click would be
 * exactly backwards — then its live state, dim, beside it. When the forge did
 * not answer, the URL still prints, with `state unknown`: a surface that
 * showed nothing rather than a link would spend the read and return less than
 * the record already holds (§20).
 */
function renderPrLines(urls: readonly string[], forge?: readonly PrForgeState[]): string[] {
  return urls.map((url) => {
    const state = forge?.find((pr) => pr.url === url);
    return `    ${url} ${pc.dim(`— ${prStateNote(state)}`)}`;
  });
}

/** A PR's live state in one phrase — `open · review: … · checks: …`, or the resolved word. */
function prStateNote(state: PrForgeState | undefined): string {
  if (state === undefined || state.state === 'unknown') return 'state unknown';
  if (state.state === 'merged') return 'merged';
  if (state.state === 'closed') return 'closed unmerged';
  return `open · review: ${renderReview(state.reviewDecision)} · checks: ${state.checks ?? 'unknown'}`;
}

/**
 * The review decision as the human says it. `review-required` and an absent
 * decision are the same fact at this surface — nobody has ruled yet — so both
 * read `none yet` rather than exposing the forge's two spellings of nothing.
 */
function renderReview(decision: PrForgeState['reviewDecision']): string {
  if (decision === 'approved') return 'approved';
  if (decision === 'changes-requested') return 'changes requested';
  return 'none yet';
}

/**
 * One sub-line per worktree under its task (design/0016-worktree-freshness/):
 * which worktrees are behind, which are clean — readable at a glance, from
 * local git alone, as fresh as the last `repo refresh`. The task line stays
 * the compact rollup; the sub-line carries the path (which worktree), the
 * verdict, and — where behind — the remedy. Rebasing is the caller's act:
 * status is a read verb and names the command, never runs it.
 */
function renderWorktreeFreshness(address: string, status: WorktreeStatus): string {
  const head = `    ${pc.dim(status.record.path)} — `;
  if (status.freshness === undefined) return `${head}${pc.dim('freshness unavailable (git)')}`;
  const detail = status.detail ?? status.freshness;
  if (status.freshness === 'current') return head + pc.dim(detail);
  if (status.freshness === 'behind') {
    return head + pc.yellow(detail) + pc.dim(` — rebase with: ${rebaseCommand(address)}`);
  }
  if (status.freshness === 'unreadable') return head + pc.red(detail);
  return head + pc.yellow(detail); // dirty | drifted — occupancy and drift, in warning color
}

/** One line per PR set, counted by live state, e.g. `1 open (changes requested) · 1 merged`. */
function forgeSummary(states: readonly PrForgeState[]): string {
  const parts: string[] = [];
  const of = (state: PrForgeState['state']) => states.filter((pr) => pr.state === state);
  const open = of('open');
  if (open.length > 0) {
    const blocked = open.filter((pr) => pr.reviewDecision === 'changes-requested').length;
    const note =
      blocked === 0 ? '' : ` (${blocked === open.length ? '' : `${blocked} `}changes requested)`;
    parts.push(`${open.length} open${note}`);
  }
  if (of('merged').length > 0) parts.push(`${of('merged').length} merged`);
  if (of('closed').length > 0) parts.push(`${of('closed').length} closed unmerged`);
  if (of('unknown').length > 0) parts.push(`${of('unknown').length} unreadable`);
  return parts.join(' · ');
}

/**
 * The degraded-mode marker: when the forge did not answer and live state
 * would have been shown, say so once — everything above renders exactly as
 * it does without a forge (design/0009-live-forge-state/).
 */
function renderForgeUnavailable(unavailable: boolean, tasks: readonly TaskRecord[]): void {
  const wanted = tasks.some((task) => task.state !== 'closed' && task.prs.length > 0);
  if (!unavailable || !wanted) return;
  console.log(
    pc.dim('\nforge state unavailable (gh) — in-review means linked PRs, not live review state'),
  );
}

function renderNeedsYou(entry: NeedsYouEntry): string {
  switch (entry.reason) {
    case 'awaiting-close':
      return (
        `task ${pc.bold(entry.address)} — PR set fully merged; ` +
        `close it: ${closeCommand(entry.address)}`
      );
    case 'changes-requested':
      return `task ${pc.bold(entry.address)} — changes requested on ${entry.pr ?? 'a linked PR'}`;
    case 'stale-base': {
      // The incident's cause, caught while it is still cheap to fix
      // (design/0014-stale-base-warning/): name the PR, its base, the main
      // line, the stake, and the remedy — retargeting is the human's move
      // (§18); ward names it, never runs it.
      const pr = entry.pr ?? 'a linked PR';
      const main = entry.mainLine ?? 'the main line';
      return (
        `task ${pc.bold(entry.address)} — PR ${pr} is based on '${entry.base ?? 'another branch'}', ` +
        `not the main line '${main}' — merging as-is delivers into a branch that may never land ` +
        `(the close gate would refuse it); retarget first: gh pr edit ${pr} --base ${main}`
      );
    }
  }
}

async function cmdDoctor(json: boolean): Promise<void> {
  const report = await runDoctor(process.cwd());
  if (json) {
    printJson(doctorJson(report));
    if (!report.healthy) await exitWhenFlushed(1);
    return;
  }
  console.log(pc.bold('Machine'));
  for (const finding of report.machine) {
    console.log(renderFinding(finding));
  }
  if (report.workspaceRoot === null) {
    console.log(`\n${pc.dim('No workspace found from this directory — machine checks only.')}`);
  } else {
    console.log(`\n${pc.bold('Workspace')} ${pc.dim(report.workspaceRoot)}`);
    for (const finding of report.workspace) {
      console.log(renderFinding(finding));
    }
  }
  console.log(
    report.healthy
      ? `\n${pc.green('healthy')} — nothing needs attention`
      : `\n${pc.red('unhealthy')} — problems above need attention`,
  );
  if (!report.healthy) await exitWhenFlushed(1);
}

/**
 * `ward guide [TOPIC]` (design/0105-guide/). With no topic, the index: each
 * topic in a line, and how this workspace's installed guidance stands. With
 * one, its text alone on stdout — the note about the installed copy goes to
 * stderr, so the text can be read, piped or compared as it is. The workspace
 * is only looked for, never required: the guidance is the build's.
 */
async function cmdGuide(topic: GuideTopic | undefined, json: boolean): Promise<void> {
  const root = discoverWorkspace(process.cwd());
  if (topic === undefined) {
    const installed = root === null ? undefined : await installedWorkspaceGuidance(root);
    if (json) {
      printJson(guideIndexJson(pkg.version, installed));
      return;
    }
    console.log(
      `${pc.bold('ward')} ${pc.cyan(pkg.version)} — the guidance this build ships, read from ` +
        'the build and so matched to its verbs',
    );
    for (const entry of GUIDE_TOPICS) {
      console.log(`  ${pc.bold(`ward guide ${entry}`.padEnd(22))}${GUIDE_SUMMARIES[entry]}`);
    }
    if (installed !== undefined) console.log(pc.dim(describeInstalled(installed)));
    return;
  }
  const report = await readGuide(topic, root);
  if (json) {
    printJson(guideJson(pkg.version, report));
    return;
  }
  if (report.installed !== undefined && report.installed.standing !== 'current') {
    console.error(pc.dim(`ward ${pkg.version} — ${describeInstalled(report.installed)}`));
  }
  writeOut(report.text.endsWith('\n') ? report.text : `${report.text}\n`);
}

/**
 * `ward schema [VERB...]`: the one verb whose only rendering is JSON — the
 * schema document is itself the artifact both audiences read (§8), and a
 * prose paraphrase of it could drift from the thing it paraphrases.
 */
function cmdSchema(words: readonly string[]): void {
  printJson(words.length === 0 ? allSchemasJson() : verbSchemaJson(words.join(' ')));
}

function renderFinding(finding: Finding): string {
  const symbol = {
    ok: pc.green('✓'),
    info: pc.cyan('i'),
    warn: pc.yellow('!'),
    error: pc.red('✗'),
  }[finding.severity];
  return `  ${symbol} ${finding.check} ${pc.dim('—')} ${finding.message}`;
}

// The bin entry (design/0074-in-process-cli-tests/): run as a program, the CLI
// answers the process's own invocation. Imported — by the in-process runner —
// it does nothing until `main` is called. At the foot of the file, so every
// module-level declaration above is initialized before any verb runs.
if (import.meta.main) await main(processInvocation());
