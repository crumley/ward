// The living home of the --json contract (design/0008-json-shape-home/): one
// zod schema per --json verb's output document — read verbs (0005) and
// mutation reports (design/0015-mutation-json/) — and one registry mapping
// the verb's CLI words to its schema. Everything derives from here — the builders
// in json.ts return these inferred types (drift is a compile error), the
// schema tests validate live output against them (drift is a test failure),
// and `ward schema` emits them as JSON Schema (the documentation ships inside
// the binary, so it cannot go stale). Adding a --json verb is a one-place
// change: define its shape, add its registry row.
//
// The shapes are declared standalone — they describe the output contract, not
// the records underneath (0005: shapes are built explicitly, never by
// serializing internals). strictObject makes the emitted JSON Schema exact
// (`additionalProperties: false`): the schema travels with the build that
// emits it, so it always matches, and strictness is what lets the tests catch
// an undocumented field. The additive-evolution policy (0005) is visible in
// the emission: optional fields are simply absent from `required`.
import { z } from 'zod';
import { WardError } from '../errors.ts';
import { FULL_HOST_KINDS, HOST_KINDS } from '../host/host.ts';
import { hostedKindSchema, rexBindingSchema, workStateSchema } from '../store/types.ts';
import { FLOOR_COLORS } from '../theme/palette.ts';

/** A floor color, by its name in the palette (design/0060-floor-identity/). */
const floorColorShape = z.enum(FLOOR_COLORS);

/**
 * Live forge state of one linked PR (0009) — read from the forge at answer
 * time, never stored; the whole array vanishes when the forge is
 * unavailable, which is why every forge-state field is optional.
 */
export const prForgeShape = z.strictObject({
  url: z.string(),
  state: z.enum(['open', 'merged', 'closed', 'unknown']),
  reviewDecision: z.enum(['approved', 'changes-requested', 'review-required']).optional(),
  /** The branch the PR targets, as the forge reports it; absent when unreported (0014). */
  baseRefName: z.string().optional(),
  /**
   * The check rollup, collapsed to one verdict (0043): `none` means the PR
   * has no checks, which is not the same fact as the field being absent —
   * absent means the forge reported no rollup at all.
   */
  checks: z.enum(['passing', 'failing', 'pending', 'none']).optional(),
});
export type PrForgeShape = z.infer<typeof prForgeShape>;

/**
 * What the settled-work window omitted from a listing
 * (design/0036-floor-addressed-tasks/) — always present on the verbs that
 * window, zeros included, so a filtered listing is never mistaken for the
 * whole record. `--all` lifts the filter and the counts go to zero. Under
 * `task list` filters (design/0049-task-list-filters/) the counts are of
 * tasks that matched the filter and were cut by the window — rows excluded
 * by the filter itself were excluded on request, not hidden.
 */
export const hiddenShape = z.strictObject({
  tasks: z.number().int().nonnegative(),
  projects: z.number().int().nonnegative(),
  settledAfterDays: z.number().int().positive(),
});
export type HiddenShape = z.infer<typeof hiddenShape>;

/** The task shape shared by `task list` and `status` (0005). */
export const taskShape = z.strictObject({
  code: z.string(),
  /**
   * The task's full address — `f3t22` on a floor, `f0t1` on the ground floor,
   * `legacy-t18` for a legacy bare task (0036, 0041, 0053). Derived from `code` and the
   * floor, never stored, and the string a task-addressed verb should be given:
   * a bare `code` is a shorthand that resolves only while it is unique among
   * the workspace's open tasks.
   */
  address: z.string(),
  slug: z.string(),
  state: workStateSchema,
  /** The floor — 0 is the ground floor (0041); absent only on a legacy bare task. */
  floor: z.number().int().nonnegative().optional(),
  purpose: z.string().optional(),
  /** The registered repositories this task touches, recorded at open (0037). */
  repositories: z.array(z.string()).optional(),
  prs: z.array(z.string()),
  outcome: z.enum(['delivered', 'abandoned']).optional(),
  inReview: z.boolean(),
  openedAt: z.string(),
  closedAt: z.string().optional(),
  /** One entry per linked PR, in `prs` order (0009). */
  forge: z.array(prForgeShape).optional(),
});
export type TaskShape = z.infer<typeof taskShape>;

/**
 * One worktree of a task in `status` (0016): identity from the record;
 * freshness derived at read time from local git alone — as fresh as the last
 * `repo refresh`, zero network — and absent when git could not be asked.
 */
export const statusWorktreeShape = z.strictObject({
  /** The registered repository — present exactly when the source is one (0019). */
  repo: z.string().optional(),
  /** 'workspace': a worktree of the workspace's own repository — the stewardship case (0019). */
  source: z.enum(['workspace']).optional(),
  branch: z.string(),
  /** Workspace-relative, or absolute for a worktree standing outside the workspace (0065). */
  path: z.string(),
  /** The machine an absolute `path` is on — present exactly when it is absolute (0065). */
  machine: z.string().optional(),
  freshness: z.enum(['current', 'behind', 'dirty', 'drifted', 'unreadable']).optional(),
  /** Commits origin/<mainLine> holds that the worktree lacks — present exactly when behind. */
  behindBy: z.number().int().positive().optional(),
  /** The branch actually checked out — present exactly when drifted onto another branch. */
  checkedOut: z.string().optional(),
});
export type StatusWorktreeShape = z.infer<typeof statusWorktreeShape>;

/** In `status`, tasks additionally carry their open sessions and worktrees. */
export const statusTaskShape = taskShape.extend({
  openSessions: z.array(z.string()),
  /** Per-worktree freshness (0016) — absent on closed tasks, whose worktrees settled at close. */
  worktrees: z.array(statusWorktreeShape).optional(),
});
export type StatusTaskShape = z.infer<typeof statusTaskShape>;

/** One derived attention item (0009): what awaits the human, nothing stored. */
export const needsYouShape = z.strictObject({
  task: z.string(),
  /** The task's full address — what the entry's remedy commands are spelled with (0036). */
  address: z.string(),
  /** 'stale-base' (0014): an open PR whose base is not the repository's main line. */
  reason: z.enum(['awaiting-close', 'changes-requested', 'stale-base']),
  pr: z.string().optional(),
  /** The PR's current base branch, when the reason is stale-base (0014). */
  base: z.string().optional(),
  /** The main line the base should be, when the reason is stale-base (0014). */
  mainLine: z.string().optional(),
});
export type NeedsYouShape = z.infer<typeof needsYouShape>;

/**
 * One open workspace- or floor-scope session in `status`
 * (design/0038-machine-bound-sessions/, design/0051-floor-scope-sessions/):
 * the record's identity and purpose,
 * the machine it ran on where one is recorded, and `history` — whether its
 * harness transcript is on THIS machine, read from the local filesystem at
 * read time and never stored.
 */
/**
 * The task a floor's session is working (design/0078-task-named-windows/):
 * the one its trail names, while that task is open on the session's floor —
 * DERIVED at read time, absent when the session names none or the task it
 * named has closed. `address` is the spelling that resolves to the task now.
 */
export const workingOnShape = z.strictObject({
  address: z.string(),
  slug: z.string(),
});

export const hostKindShape = z.enum(HOST_KINDS);

/**
 * What a live run says of itself (design/0118-rex-host-first-slice/), from a
 * host that keeps the run's own report (OSC 7501, Program Status). `state` is
 * `unreported` when there is none to believe, and `reason` says why — a
 * report the host kept but that its run did not make now is never shown as
 * the run's state.
 */
export const programShape = z.strictObject({
  state: z.enum(['idle', 'working', 'done', 'blocked', 'error', 'unreported']),
  /** What a blocked run waits for, as it said: permission, question, auth. */
  blockedOn: z.string().optional(),
  /** When the host received the report. */
  at: z.string().optional(),
  reason: z.string().optional(),
});
export type ProgramShape = z.infer<typeof programShape>;

/**
 * What a run's window holds after its host restarted under it
 * (design/0125-rex-host-real-workspace/): the run the host brought back
 * (`run`, read as live), a shell the host put there (`shell`), or anything
 * else (`foreign`) — both read as gone. Reported, never acted on.
 */
export const restoredShape = z.enum(['run', 'shell', 'foreign']);

/**
 * Where a session's run stands, on its status row (design/0118-rex-host-first-slice/) —
 * present only for a run whose host keeps the run's own report, so the glance
 * spends no host call on a host that has nothing to add to it.
 */
export const statusRunShape = z.strictObject({
  kind: hostKindShape,
  state: z.enum(['live', 'exited', 'gone', 'unknown']),
  program: programShape.optional(),
  reason: z.string().optional(),
  /** What the run's window holds after its host restarted under it (0125). */
  restored: restoredShape.optional(),
});

export const statusSessionShape = z.strictObject({
  id: z.string(),
  purpose: z.string(),
  /** Absent on a record written before 0038: unrecorded, never guessed. */
  machine: z.string().optional(),
  openedAt: z.string(),
  /** 'unlocatable': no handle this build can resolve, so nothing to look for. */
  history: z.enum(['found', 'gone', 'unlocatable']),
  /** The task a floor's session is working now (0078). */
  workingOn: workingOnShape.optional(),
  /**
   * Present, and true, on the floor's attending (design/0089-floor-attending/):
   * its general session, the first window of its host — on floor 0 the
   * coordinator. Derived from the records, per machine; never stored.
   */
  attending: z.literal(true).optional(),
  /** Where its run stands, from a host that keeps the run's own report (0118). */
  run: statusRunShape.optional(),
});
export type StatusSessionShape = z.infer<typeof statusSessionShape>;

/**
 * One hand-off between floors (design/0067-floor-dispatch/), as every surface
 * that shows one reports it: what was recorded — the task, the floor it went
 * to, who sent it and when — and where it stands, derived at read time from
 * the task and its sessions and never stored.
 */
export const dispatchShape = z.strictObject({
  /** The task's room code, as its record carries it. */
  task: z.string(),
  /** The task's full address now — what every task-addressed verb takes (0036). */
  address: z.string(),
  slug: z.string(),
  /** The floor the work was handed to. */
  to: z.number().int().nonnegative(),
  /**
   * The floor the task stands on now — present exactly when it was moved off
   * `to` since (design/0082-task-move/). `--to` filters on it.
   */
  floor: z.number().int().nonnegative().optional(),
  /** The recorded session that sent it — absent when a human at a terminal did. */
  fromSession: z.string().optional(),
  /** The floor the sender is responsible for or works on — absent above the floors. */
  fromFloor: z.number().int().nonnegative().optional(),
  sentAt: z.string(),
  /**
   * `pending`: no session has been opened on the task. `picked-up`: one has.
   * `closed`: the task is closed, and `outcome` says how.
   */
  state: z.enum(['pending', 'picked-up', 'closed']),
  /** The first session opened on the task, and when — present once one has been. */
  pickedUp: z.strictObject({ session: z.string(), at: z.string() }).optional(),
  /** The task's own recorded state: a paused task's hand-off is still pending or picked up. */
  taskState: workStateSchema,
  outcome: z.enum(['delivered', 'abandoned']).optional(),
  closedAt: z.string().optional(),
});
export type DispatchShape = z.infer<typeof dispatchShape>;

/**
 * `ward task dispatches` (design/0067-floor-dispatch/): the hand-offs a
 * filter selects, oldest first. `hidden` counts matching hand-offs whose task
 * closed longer ago than the settled-work window; `--all` shows them.
 */
export const taskDispatchesShape = z.strictObject({
  dispatches: z.array(dispatchShape),
  hidden: z.number().int().nonnegative(),
});
export type TaskDispatchesShape = z.infer<typeof taskDispatchesShape>;

// -- cadence (design/0113-reflection-due/) -----------------------------------

/** One cadence rule: a whole number from 1, or `off`. */
const cadenceRuleShape = z.union([z.number().int().positive(), z.literal('off')]);

/** One key as it resolved, with the level of the record that set it. */
const cadenceSettingShape = z.strictObject({
  value: cadenceRuleShape,
  /** `floor`, `workspace`, Ward's `default`, or `format` — a workspace below level 7. */
  from: z.enum(['floor', 'workspace', 'default', 'format']),
});

const reflectionCadenceShape = z.strictObject({
  tasks: cadenceSettingShape,
  days: cadenceSettingShape,
});

/**
 * A floor due a reflection (0113): by the count of closed tasks no reflection
 * has covered (`tasks`), the age of the oldest of them (`days`), or both. The
 * one answer `status`, `task close` and `doctor` share.
 */
const reflectionDueShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  /** Closed tasks on the floor no landed reflection has covered. */
  unreflected: z.number().int().positive(),
  reasons: z.array(z.enum(['tasks', 'days'])),
  /** The oldest uncovered task's recorded close, and whole days since it. */
  oldestClosedAt: z.string().optional(),
  oldestDays: z.number().int().nonnegative().optional(),
  cadence: reflectionCadenceShape,
  command: z.string(),
});
export type ReflectionDueShape = z.infer<typeof reflectionDueShape>;

/**
 * `ward task dispatch` (design/0067-floor-dispatch/): the hand-off as
 * recorded, the brief written with it, and what became of the nudge — one
 * entry per open session of the target floor, empty when the floor has none.
 * A nudge never fails the verb: the hand-off is recorded before one is tried.
 */
export const taskDispatchShape = z.strictObject({
  dispatch: dispatchShape,
  /** Workspace-relative path of the brief recorded with the hand-off. */
  brief: z.string(),
  nudges: z.array(
    z.strictObject({
      session: z.string(),
      /**
       * `typed`: the notice was submitted to the session's run. `withheld`: its
       * run is live and nothing was typed, or what was typed was taken back.
       * `not-running`: its run has ended or is gone. `unreachable`: Ward cannot
       * type to it from this machine. `unknown`: the host could not say.
       */
      outcome: z.enum(['typed', 'withheld', 'not-running', 'unreachable', 'unknown']),
      detail: z.string(),
    }),
  ),
});
export type TaskDispatchShape = z.infer<typeof taskDispatchShape>;

export const statusShape = z.strictObject({
  workspace: workStateSchema,
  /**
   * The workspace's immutable id (0054) — absent exactly while a workspace made
   * before it has not been upgraded; never derived from the path or the name.
   */
  workspaceId: z.string().optional(),
  projects: z.array(
    z.strictObject({
      /** The floor number — 0 is the ground floor, the standing project's (0041). */
      floor: z.number().int().nonnegative(),
      slug: z.string(),
      state: workStateSchema,
      derived: workStateSchema,
      /**
       * Open, and holding no task that is not closed (0138): between tasks, or
       * waiting for its first. An overlay on `active` — a floor is `closed` only
       * once someone closed it (`ward project close`).
       */
      vacant: z.boolean(),
      /**
       * The floor's visual identity (0060): its color, by palette name, and its
       * emoji — what its host wears. Absent on a floor not yet given one.
       */
      color: floorColorShape.optional(),
      emoji: z.string().optional(),
      /** The repositories this floor claims — a routing default (0037). */
      repositories: z.array(z.string()).optional(),
      /** The floor's OWN open sessions (0051) — project scope, not its tasks'. */
      sessions: z.array(statusSessionShape),
      tasks: z.array(statusTaskShape),
      /**
       * Closed tasks on the floor no landed reflection has covered (0069),
       * counted over the floor's whole record, settled work included.
       */
      unreflected: z.number().int().nonnegative(),
      /**
       * Present when the floor is due a reflection (0113): the same answer
       * `doctor` and `task close` give.
       */
      reflectionDue: reflectionDueShape.optional(),
    }),
  ),
  /** Legacy bare tasks under `tasks/` — read, never written again (0041). */
  bareTasks: z.array(statusTaskShape),
  /** This machine's name (0038) — which sessions below can be resumed here. */
  machine: z.string(),
  /** The OPEN workspace-scope sessions (0038); task sessions ride their task rows. */
  sessions: z.array(statusSessionShape),
  /** Present exactly when the forge answered; empty means nothing awaits (0009). */
  needsYou: z.array(needsYouShape).optional(),
  /**
   * The hand-offs between floors whose task is on the glance (0067), oldest
   * first — one list for the workspace, since each belongs to the floor it
   * went to and the floor it came from. Empty when there are none.
   */
  dispatches: z.array(dispatchShape),
  /** What the settled-work window hid from the listing above (0036). */
  hidden: hiddenShape,
});
export type StatusShape = z.infer<typeof statusShape>;

export const projectListShape = z.strictObject({
  projects: z.array(
    z.strictObject({
      /** The floor number — 0 is the ground floor, the standing project's (0041). */
      floor: z.number().int().nonnegative(),
      slug: z.string(),
      state: workStateSchema,
      derived: workStateSchema,
      /**
       * Open, and holding no task that is not closed (0138): between tasks, or
       * waiting for its first. An overlay on `active` — a floor is `closed` only
       * once someone closed it (`ward project close`).
       */
      vacant: z.boolean(),
      taskCount: z.number().int().nonnegative(),
      /** The repositories this floor claims — a routing default (0037). */
      repositories: z.array(z.string()).optional(),
      /**
       * The floor's visual identity (0060): its color, by palette name, and its
       * emoji — what its host wears. Absent on a floor not yet given one.
       */
      color: floorColorShape.optional(),
      emoji: z.string().optional(),
      openedAt: z.string(),
      closedAt: z.string().optional(),
    }),
  ),
  /** What the settled-work window hid from `projects` (0036). */
  hidden: hiddenShape,
});
export type ProjectListShape = z.infer<typeof projectListShape>;

/**
 * `task list` (0005), windowed since 0036: the listing is an object rather
 * than a bare array because a windowed array is indistinguishable from a
 * complete one — the document has to be able to say what it left out.
 */
export const taskListShape = z.strictObject({
  tasks: z.array(taskShape),
  hidden: hiddenShape,
});
export type TaskListShape = z.infer<typeof taskListShape>;

/**
 * The derived next step (design/0043-task-next-surface/): `reason` is the
 * rung of the ladder that matched — what an agent routes on — and `text` is
 * the same answer as one imperative line, identical for both audiences (§8).
 * `pr` and `path` carry the noun the step is about where it has one, so
 * acting on the step never means parsing the sentence.
 */
export const nextShape = z.strictObject({
  reason: z.enum([
    'closed',
    'resume',
    'create-worktree',
    'restore-worktree',
    'commit-or-stash',
    'rebase',
    'open-pr',
    'address-review',
    'fix-checks',
    'merge',
    'await-review',
    'close',
    'forge-unknown',
  ]),
  text: z.string(),
  pr: z.string().optional(),
  path: z.string().optional(),
});
export type NextShape = z.infer<typeof nextShape>;

/**
 * `ward task show ADDRESS` (0043): one task in full — its record and derived
 * state, the floor it sits on, its worktrees' freshness, its brief, its open
 * sessions, and the next step. `worktrees` is absent on a closed task, whose worktrees
 * settled at the close, exactly as it is in `status`.
 */
export const taskShowShape = z.strictObject({
  task: taskShape,
  /** The floor — absent only for a legacy bare task (0041). */
  project: z
    .strictObject({
      floor: z.number().int().nonnegative(),
      slug: z.string(),
      state: workStateSchema,
    })
    .optional(),
  worktrees: z.array(statusWorktreeShape).optional(),
  /**
   * The task's brief (design/0056-worktree-context-bridge/, design 0057): where
   * it lives and how it reads — `typed` (valid front matter), `untyped` (none:
   * a brief from before the type, still the brief), `invalid` (front matter
   * that is not a valid brief), or `absent`. The path is named even when
   * absent: it is where `ward task brief` writes.
   */
  brief: z.strictObject({
    /** Workspace-relative path of the brief, `<task dir>/brief.md`. */
    path: z.string(),
    standing: z.enum(['typed', 'untyped', 'invalid', 'absent']),
  }),
  /** The hand-off that opened the task (0067) — absent when nobody handed it over. */
  dispatch: dispatchShape.optional(),
  /** This machine's name (0038) — which of the sessions below can be resumed here. */
  machine: z.string(),
  /** The task's OPEN sessions; closed ones stay closed and are not listed. */
  sessions: z.array(statusSessionShape),
  next: nextShape,
});
export type TaskShowShape = z.infer<typeof taskShowShape>;

export const worktreeListShape = z.array(
  z.strictObject({
    task: z.string(),
    /** The task's full address (0036) — `task` stays the room the record carries. */
    address: z.string(),
    /** The registered repository — present exactly when the source is one (0019). */
    repo: z.string().optional(),
    /** 'workspace': a worktree of the workspace's own repository — the stewardship case (0019). */
    source: z.enum(['workspace']).optional(),
    branch: z.string(),
    disposition: z.literal('deliverable'),
    /** Workspace-relative, or absolute for a worktree standing outside the workspace (0065). */
    path: z.string(),
    /** The machine an absolute `path` is on — present exactly when it is absolute (0065). */
    machine: z.string().optional(),
    present: z.boolean(),
    createdAt: z.string(),
  }),
);
export type WorktreeListShape = z.infer<typeof worktreeListShape>;

export const repoListShape = z.array(
  z.strictObject({
    name: z.string(),
    remote: z.string(),
    mainLine: z.string(),
    registeredAt: z.string(),
    /** 'external': the checkout stands outside the workspace and is not Ward's (0065). */
    checkout: z.enum(['external']).optional(),
    /**
     * Absolute path of the canonical checkout on this machine — absent exactly
     * when it is external and this machine has not bound one (0065).
     */
    path: z.string().optional(),
  }),
);
export type RepoListShape = z.infer<typeof repoListShape>;

/**
 * One registered workspace (design/0024-global-config-registry/), as
 * `workspace list` reports it: MRU-ordered rows, the default marked, and
 * `stale` telling the truth about an entry whose path no longer holds a
 * workspace — reported, never hidden and never silently resolved to (§20).
 * `lastUsedAt` is absent until an invocation has run inside it.
 */
export const workspaceListShape = z.array(
  z.strictObject({
    name: z.string(),
    path: z.string(),
    default: z.boolean(),
    stale: z.boolean(),
    registeredAt: z.string(),
    lastUsedAt: z.string().optional(),
  }),
);
export type WorkspaceListShape = z.infer<typeof workspaceListShape>;

/** `workspace path`: the resolved workspace — the path is what the shell uses. */
export const workspacePathShape = z.strictObject({
  name: z.string(),
  path: z.string(),
});
export type WorkspacePathShape = z.infer<typeof workspacePathShape>;

/**
 * `repo path`: the canonical checkout, plus which workspace answered — the
 * search may have crossed workspaces, and the caller should be able to see
 * which one claimed the name.
 */
export const repoPathShape = z.strictObject({
  repo: z.string(),
  workspace: z.string(),
  workspacePath: z.string(),
  path: z.string(),
});
export type RepoPathShape = z.infer<typeof repoPathShape>;

const findingShape = z.strictObject({
  check: z.string(),
  severity: z.enum(['ok', 'info', 'warn', 'error']),
  message: z.string(),
});

/**
 * One resolved agent-configuration key (design/0028-agent-configuration/):
 * the value and the layer that answered for it. `value` is present exactly
 * when `provenance` is anything but `absent` — an absent key has no value to
 * carry, and the omission is the contract: a caller assembling a launch
 * command leaves that flag off entirely rather than passing a Ward-invented
 * default. Optional-omitted rather than null, the shape convention here.
 */
function resolvedAgentKey<T extends z.ZodType>(value: T) {
  return z.strictObject({
    provenance: z.enum(['workspace', 'global', 'default', 'absent']),
    value: value.optional(),
  });
}

/** The agent configuration as it resolves where doctor is standing. */
export const doctorAgentShape = z.strictObject({
  harness: resolvedAgentKey(z.string()),
  /** Where a launched run is hosted (design/0031-detached-session-hosting/). */
  host: resolvedAgentKey(z.string()),
  model: resolvedAgentKey(z.string()),
  effort: resolvedAgentKey(z.string()),
  args: resolvedAgentKey(z.array(z.string())),
  /**
   * How the harness is invoked on this machine — the program and its leading
   * words (design/0035-agent-command/). Absent means the adapter's own default
   * program runs.
   */
  command: resolvedAgentKey(z.array(z.string())),
});

/**
 * What this machine is called, and which layer said so
 * (design/0038-machine-bound-sessions/) — the name that becomes the second
 * half of every session id allocated here. `stored` is the pin
 * (design/0085-machine-name-pinned/); `hostname` is a name derived this run
 * and not (yet) pinned.
 */
export const doctorMachineShape = z.strictObject({
  name: z.string(),
  source: z.enum(['override', 'configured', 'stored', 'hostname']),
});

export const doctorShape = z.strictObject({
  healthy: z.boolean(),
  workspaceRoot: z.string().nullable(),
  /** This machine's name and its source (0038). */
  machineName: doctorMachineShape,
  /** The workspace's immutable id (0054); null outside a workspace or before it is minted. */
  workspaceId: z.string().nullable(),
  /**
   * The format guard (0066): the highest workspace format this ward reads; the
   * level the workspace underfoot records (null outside one, or when its
   * marker cannot be interpreted); and whether this ward may read it. When
   * `readable` is false, `workspace` holds the one finding that says so.
   */
  format: z.strictObject({
    reads: z.number().int(),
    workspace: z.number().int().nullable(),
    readable: z.boolean(),
  }),
  /** Null outside a workspace, where only half the resolution exists. */
  agent: doctorAgentShape.nullable(),
  machine: z.array(findingShape),
  workspace: z.array(findingShape),
});
export type DoctorShape = z.infer<typeof doctorShape>;

// -- mutation reports (design/0015-mutation-json/) --------------------------
// Every mutation verb emits its existing typed report — the same steps,
// outcomes, and named trusts the human rendering shows — never a serialized
// internal and never a bare success boolean. The shapes are deliberately
// separate from the read-verb shapes above: a mutation report describes the
// state the verb just recorded (§16), while the read shapes carry derived
// overlays (inReview, live forge state) computed at read time.

/**
 * One establishment step of the convergence both `workspace create` and
 * `workspace upgrade` run (0002; design/0042-upgrade-owns-convergence/):
 * check-then-do, named, with what the step found.
 */
const convergeStepShape = z.strictObject({
  step: z.string(),
  outcome: z.enum(['established', 'satisfied']),
  detail: z.string(),
  /**
   * What the step left in place on purpose (design/0057-context-from-root/):
   * a worktree the migration would not move, or what still holds
   * `worktrees/` — each with why, and the command that clears it where there
   * is one. Present exactly when the step left something.
   */
  residue: z
    .array(
      z.strictObject({
        path: z.string(),
        reason: z.string(),
        command: z.string().optional(),
      }),
    )
    .optional(),
});

export const workspaceCreateShape = z.strictObject({
  root: z.string(),
  steps: z.array(convergeStepShape),
});
export type WorkspaceCreateShape = z.infer<typeof workspaceCreateShape>;

/** `repo add`: the record as written, plus how the run converged (0003). */
export const repoAddShape = z.strictObject({
  name: z.string(),
  outcome: z.enum(['registered', 'converged', 'satisfied']),
  remote: z.string(),
  mainLine: z.string(),
  registeredAt: z.string(),
  /** 'external': registered against a checkout outside the workspace (0065). */
  checkout: z.enum(['external']).optional(),
  /** Absolute path of the canonical checkout on this machine (0065). */
  path: z.string(),
});
export type RepoAddShape = z.infer<typeof repoAddShape>;

/**
 * `repo refresh`: one row per repository, in registration order whatever
 * order they finished in; a `failed` row keeps the exit-1 posture. `dirty`
 * and `conflicted` are the two skipped-on-purpose outcomes — informational,
 * exit 0 (design/0023-refresh-concurrency-ux/).
 */
export const repoRefreshShape = z.array(
  z.strictObject({
    name: z.string(),
    outcome: z.enum(['refreshed', 'current', 'dirty', 'conflicted', 'failed']),
    detail: z.string(),
  }),
);
export type RepoRefreshShape = z.infer<typeof repoRefreshShape>;

/**
 * `repo remove` (design/0033-repo-remove/): the record as it stood when
 * unregistered — the remote is the re-add argument, so the document carries
 * its own undo — plus what became of the checkout. Refusals (a held worktree,
 * a dirty tree, an unlanded branch) stay the error path and emit no document.
 */
export const repoRemoveShape = z.strictObject({
  name: z.string(),
  remote: z.string(),
  mainLine: z.string(),
  /** 'kept': an external checkout, which Ward never deletes (0065). */
  checkout: z.enum(['deleted', 'missing', 'kept']),
  /** Where a kept external checkout still stands, when this machine had it bound (0065). */
  path: z.string().optional(),
});
export type RepoRemoveShape = z.infer<typeof repoRemoveShape>;

export const projectOpenShape = z.strictObject({
  floor: z.number().int().positive(),
  /**
   * Whether the opener chose the number (`--floor N`) rather than taking the
   * next (0077). Either way it is one no floor has ever spent, and the next
   * floor opened without a choice takes one past the highest spent.
   */
  chosen: z.boolean(),
  slug: z.string(),
  state: workStateSchema,
  /** Repositories claimed at open — a routing default, absent when none (0037). */
  repositories: z.array(z.string()).optional(),
  /**
   * Claims named at open that another open floor held, each taken from it as
   * `project claim` takes one — absent when none moved (0139).
   */
  moved: z
    .array(
      z.strictObject({
        repository: z.string(),
        /** The floor routing chose until now: the lowest open floor that held it. */
        from: z.number().int().nonnegative(),
        /** Further open floors that held it too, each released — a doubled claim. */
        alsoFrom: z.array(z.number().int().nonnegative()).optional(),
        /** Open tasks touching the repository that stay where they are. */
        staying: z.array(
          z.strictObject({
            address: z.string(),
            slug: z.string(),
            floor: z.number().int().nonnegative().optional(),
          }),
        ),
      }),
    )
    .optional(),
  openedAt: z.string(),
  /** The identity the floor was assigned at open (0060). */
  color: floorColorShape.optional(),
  emoji: z.string().optional(),
});
export type ProjectOpenShape = z.infer<typeof projectOpenShape>;

/**
 * `project claim` and `project release` (design/0037-repo-floor-affinity/):
 * one shape for both, because both answer the same question — which floor now
 * claims this repository, and what did the change leave behind. `staying` is
 * the consequence a moved claim must not hide: open tasks touching the
 * repository stay on the floors they were opened on, and the document names
 * them so an agent can act on the same fact the human is told.
 */
export const projectClaimShape = z.strictObject({
  /** The floor number — 0 is the ground floor, which may claim like any other (0041). */
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  repository: z.string(),
  outcome: z.enum(['claimed', 'moved', 'satisfied', 'released', 'absent']),
  /** The floor the claim came from — present exactly when it moved. */
  from: z.number().int().nonnegative().optional(),
  /**
   * Further open floors that also held the claim, each released — present only
   * when a doubled claim moved (0139).
   */
  alsoFrom: z.array(z.number().int().nonnegative()).optional(),
  /** The floor's claims after the change, in sorted order. */
  repositories: z.array(z.string()),
  /** Open tasks touching the repository that stay where they are (claim only). */
  staying: z.array(
    z.strictObject({
      address: z.string(),
      slug: z.string(),
      floor: z.number().int().nonnegative().optional(),
    }),
  ),
});
export type ProjectClaimShape = z.infer<typeof projectClaimShape>;

/**
 * `project identity` (design/0060-floor-identity/): the identity the floor's
 * record now carries, and what became of dressing its host in it. A color
 * shared with another open floor is allowed and named, never silent. `host`
 * is the live half: `themed` names every host and view dressed, `absent`
 * says no host stands for the floor (the next one opens wearing it), and
 * `unknown` that the host could not say.
 */
export const projectIdentityShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  color: floorColorShape,
  emoji: z.string(),
  outcome: z.enum(['changed', 'satisfied']),
  /** The other open floors wearing the same color. */
  sharedColorWith: z.array(z.number().int().nonnegative()),
  host: z.strictObject({
    outcome: z.enum(['themed', 'absent', 'unknown']),
    /** The hosts and views dressed, by the names a human attaches to. */
    groups: z.array(z.string()),
    /** Why the host could not say — present exactly on `unknown`. */
    reason: z.string().optional(),
  }),
});
export type ProjectIdentityShape = z.infer<typeof projectIdentityShape>;

/**
 * `project rename` (design/0080-floor-rename/): where the floor stood and
 * stands, the record files the journal commit rewrote, what became of each
 * open task's worktree on this machine, the view, and the hosts renamed.
 * `satisfied` says the floor already stood at that slug: nothing was
 * committed, and the disk half was asked again.
 */
export const projectRenameShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  from: z.strictObject({ slug: z.string(), dir: z.string() }),
  to: z.strictObject({ slug: z.string(), dir: z.string() }),
  outcome: z.enum(['moved', 'satisfied']),
  records: z.array(z.string()),
  worktrees: z.array(
    z.strictObject({
      address: z.string(),
      branch: z.string(),
      path: z.string(),
      outcome: z.enum(['moved', 'linked', 'recorded', 'placed', 'left']),
      from: z.string().optional(),
      reason: z.string().optional(),
    }),
  ),
  view: z.strictObject({
    dir: z.string(),
    retired: z.array(z.string()),
    residue: z.array(
      z.strictObject({ path: z.string(), reason: z.string(), command: z.string().optional() }),
    ),
  }),
  /** Absent when no host is usable on this machine. */
  hosts: z.strictObject({ renamed: z.array(z.string()), failed: z.array(z.string()) }).optional(),
});
export type ProjectRenameShape = z.infer<typeof projectRenameShape>;

/**
 * `project close` (design/0138-floor-close/): the floor closed for good.
 * `closed` — closed by this run; `satisfied` — it was closed already, nothing
 * was committed, and only this machine's half was asked again. `tasks` are
 * the open tasks `--abandon-tasks` closed as abandoned, each with the sessions
 * its close closed; `sessions` the floor's own sessions (and any left open on
 * its tasks) closed with it, each with what became of its window; `released`
 * the claims the close dropped; `identity` what the floor wore, free now for
 * another floor; `unreflected` its closed tasks no landed reflection covered.
 */
export const projectCloseShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  dir: z.string(),
  outcome: z.enum(['closed', 'satisfied']),
  closedAt: z.string(),
  tasks: z.array(
    z.strictObject({
      address: z.string(),
      slug: z.string(),
      sessions: z.array(
        z.strictObject({
          id: z.string(),
          scope: z.enum(['task', 'project']),
          resume: z.string().optional(),
        }),
      ),
    }),
  ),
  sessions: z.array(z.strictObject({ id: z.string(), window: z.string().optional() })),
  released: z.array(z.string()),
  identity: z.strictObject({ color: floorColorShape.optional(), emoji: z.string().optional() }),
  unreflected: z.number().int().nonnegative(),
  view: z.strictObject({
    dir: z.string(),
    retired: z.boolean(),
    residue: projectRenameShape.shape.view.shape.residue,
  }),
  /** The Rex group binding this machine forgot for the floor, by the group's label. */
  rexGroup: z.string().optional(),
});
export type ProjectCloseShape = z.infer<typeof projectCloseShape>;

const floorPlaceShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  dir: z.string(),
});

/**
 * `project renumber` (design/0081-floor-renumber/): the rename's report, with
 * the number on each side. `floor` is the number the floor holds now.
 * `named` lists the floor's open sessions given a fresh `task-named` event,
 * each with the task it works by its address now. `hosts.restamped` names the
 * hosts found stamped with the old number and stamped anew.
 */
export const projectRenumberShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  from: floorPlaceShape,
  to: floorPlaceShape,
  outcome: projectRenameShape.shape.outcome,
  records: z.array(z.string()),
  named: z.array(z.strictObject({ session: z.string(), task: z.string() })),
  worktrees: projectRenameShape.shape.worktrees,
  view: projectRenameShape.shape.view,
  /** Absent when no host is usable on this machine. */
  hosts: z
    .strictObject({
      restamped: z.array(z.string()),
      renamed: z.array(z.string()),
      failed: z.array(z.string()),
    })
    .optional(),
});
export type ProjectRenumberShape = z.infer<typeof projectRenumberShape>;

const taskPlaceShape = z.strictObject({ address: z.string(), dir: z.string() });

/**
 * `task move` (design/0082-task-move/): the floor moved to, and per task the
 * address and record directory it had and has — `room` says whether its room
 * number came along — then the record files the journal commit wrote, the
 * floor sessions set down because they were working the task, and, for an
 * open task, what became of its worktrees and of the links left in the view it
 * left. `next` holds whole command lines left to the caller. `satisfied`:
 * every task already stood on the floor; nothing was committed.
 */
export const taskMoveShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  outcome: z.enum(['moved', 'satisfied']),
  tasks: z.array(
    z.strictObject({
      slug: z.string(),
      state: workStateSchema,
      from: taskPlaceShape,
      to: taskPlaceShape,
      room: z.enum(['kept', 'new']),
      outcome: z.enum(['moved', 'satisfied']),
    }),
  ),
  records: z.array(z.string()),
  cleared: z.array(z.strictObject({ session: z.string(), task: z.string() })),
  worktrees: projectRenameShape.shape.worktrees,
  unlinked: z.array(z.string()),
  /** Absent when no host was asked: a closed task's move, or no host usable here. */
  hosts: projectRenameShape.shape.hosts,
  next: z.array(z.string()),
});
export type TaskMoveShape = z.infer<typeof taskMoveShape>;

/**
 * `project note` (design/0055-floor-manifests/): the one bullet appended to a
 * floor's `notes.md`, and where. `seeded` says the file had to be created
 * first — a floor the backfill had not yet reached.
 */
export const projectNoteShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  /** Workspace-relative path of the notes file. */
  path: z.string(),
  /** The UTC date the bullet carries, `YYYY-MM-DD`. */
  date: z.string(),
  text: z.string(),
  seeded: z.boolean(),
});
export type ProjectNoteShape = z.infer<typeof projectNoteShape>;

// -- reflection (design/0069-floor-reflection/) ------------------------------

const reflectionActShape = z.strictObject({
  step: z.string(),
  detail: z.string(),
  /** The exact command, where the act has one. */
  command: z.string().optional(),
});

/**
 * Where one harness history stands on the machine asked. `path` and `bytes`
 * are present exactly when `found`: the size is what lets a reader plan its
 * chunks before opening a file that may run to megabytes.
 */
const reflectionHistoryShape = z.strictObject({
  standing: z.enum(['found', 'gone', 'elsewhere', 'unlocatable']),
  path: z.string().optional(),
  bytes: z.number().int().nonnegative().optional(),
  /**
   * The run's sub-agent transcripts, kept beside its own (0099) — where a
   * sub-agent that recorded a session under its parent's handle did its work.
   */
  subagents: z
    .array(z.strictObject({ path: z.string(), bytes: z.number().int().nonnegative() }))
    .optional(),
  /** The other sessions in this packet whose history is this same file: read it once. */
  sharedWith: z.array(z.string()).optional(),
});

const reflectionSessionShape = z.strictObject({
  id: z.string(),
  purpose: z.string(),
  state: z.enum(['open', 'closed']),
  machine: z.string().optional(),
  openedAt: z.string(),
  closedAt: z.string().optional(),
  /** The session's lifecycle trail, as recorded. */
  events: z.array(
    z.strictObject({
      event: z.string(),
      at: z.string(),
      cause: z.string().optional(),
      host: z.string().optional(),
      task: z.string().optional(),
      session: z.string().optional(),
      handle: z.string().optional(),
    }),
  ),
  /**
   * A moved session's pair (0084): the session it continues and the one that
   * continues it. The two share one harness history; each covers the stretch
   * between its own open and close.
   */
  continues: z.string().optional(),
  continuedBy: z.string().optional(),
  /** Where the harness history of the run the record names stands on the machine asked. */
  history: reflectionHistoryShape,
  /**
   * The runs the session held before a clear (0107), oldest first: each its
   * own history, the conversation as it stood until that clear. `history`
   * above is the run the record names now.
   */
  earlier: z
    .array(
      z.strictObject({
        handle: z.string(),
        clearedAt: z.string(),
        history: reflectionHistoryShape,
      }),
    )
    .optional(),
});

/**
 * A reflection's delivery (0101): the task it opened to carry a lesson into a
 * repository, by record directory, with where that task stands now — absent
 * fields mean the directory names no task any more.
 */
const reflectionDeliveryShape = z.strictObject({
  task: z.string(),
  address: z.string().optional(),
  slug: z.string().optional(),
  state: z.enum(['active', 'paused', 'closed']).optional(),
  outcome: z.enum(['delivered', 'abandoned']).optional(),
  repositories: z.array(z.string()).optional(),
  prs: z.array(z.string()).optional(),
});

/**
 * `reflection packet`: what one floor's reflection would read. With the
 * floor's reflection open (`vehicle`), `tasks` is exactly what `reflection
 * record` will write down as covered.
 */
export const reflectionPacketShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  /** The machine asked: every `history` is its answer. */
  machine: z.string(),
  /** The floor's last reflection — absent before its first. */
  since: z
    .strictObject({
      number: z.number().int(),
      through: z.string(),
      path: z.string(),
      /** What that reflection delivered to the repositories, each task as it stands now. */
      deliveries: z.array(reflectionDeliveryShape),
    })
    .optional(),
  /** The floor's open reflection, when one is. */
  vehicle: z
    .strictObject({ task: z.string(), branch: z.string().optional(), path: z.string().optional() })
    .optional(),
  /** Workspace-relative; present while the floor carries a manifest. */
  notes: z.string().optional(),
  manifest: z.string().optional(),
  /** The files a reflection of this floor may change on its branch. */
  editable: z.array(z.string()),
  /** Closed tasks no reflection has covered, oldest close first. */
  tasks: z.array(
    z.strictObject({
      /** The task's record directory: what names a closed task for good. */
      dir: z.string(),
      slug: z.string(),
      purpose: z.string().optional(),
      outcome: z.enum(['delivered', 'abandoned']).optional(),
      openedAt: z.string(),
      closedAt: z.string().optional(),
      prs: z.array(z.string()),
      brief: z.string().optional(),
      sessions: z.array(reflectionSessionShape),
    }),
  ),
  /** The floor's own sessions not yet read to their close. */
  floorSessions: z.array(reflectionSessionShape),
  /** Tasks still open on the floor: context, not covered. */
  open: z.array(
    z.strictObject({
      address: z.string(),
      slug: z.string(),
      state: z.enum(['active', 'paused']),
      openedAt: z.string(),
    }),
  ),
  /** Sessions in the window whose history is not readable here, by id. */
  unread: z.array(z.string()),
  /** Every history file found here, each counted once, sub-agents' included (0099). */
  readable: z.strictObject({
    files: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
  }),
});
export type ReflectionPacketShape = z.infer<typeof reflectionPacketShape>;

/** `reflection open`: the vehicle, built or found. */
export const reflectionOpenShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  outcome: z.enum(['opened', 'reused']),
  /** The stewardship task's address. */
  task: z.string(),
  branch: z.string(),
  /** Workspace-relative path of the stewardship worktree. */
  path: z.string(),
  /** Closed tasks the reflection will cover. */
  tasks: z.number().int().nonnegative(),
  editable: z.array(z.string()),
  remaining: z.array(reflectionActShape),
});
export type ReflectionOpenShape = z.infer<typeof reflectionOpenShape>;

/** `reflection record`: the record written and the commit that carries it. */
export const reflectionRecordShape = z.strictObject({
  floor: z.number().int().nonnegative(),
  slug: z.string(),
  number: z.number().int().positive(),
  /**
   * `revised`: no summary was given, and the notes' revision was committed
   * under the record as written; `unchanged`: there was no revision (0098).
   * `delivered`: the reflection had landed, and a delivery was added to its
   * record on the main line; naming only tasks it already lists is
   * `unchanged` there too (0133).
   */
  outcome: z.enum(['recorded', 'replaced', 'revised', 'unchanged', 'delivered']),
  task: z.string(),
  /** The stewardship branch; for a landed reflection, the main line the commit is on (0133). */
  branch: z.string(),
  /** Present when the reflection had landed and its record was amended on the main line (0133). */
  landed: z.literal(true).optional(),
  /** Tasks named by `--delivers` that the record already listed, by address (0133). */
  alreadyNamed: z.array(z.string()).optional(),
  /** The record's path, relative to the workspace and to the worktree. */
  path: z.string(),
  commit: z.string(),
  tasks: z.number().int().nonnegative(),
  sessions: z.number().int().nonnegative(),
  unread: z.array(z.string()),
  /** The proposal files the branch carries beside the record. */
  changed: z.array(z.string()),
  /** The tasks the record names as its deliveries (0101), each as it stands now. */
  deliveries: z.array(reflectionDeliveryShape),
  remaining: z.array(reflectionActShape),
});
export type ReflectionRecordShape = z.infer<typeof reflectionRecordShape>;

// -- dream (design/0114-dream/) ------------------------------------------------

/** One dream rule as it resolved, with the level of the record that answered. */
const dreamSettingShape = z.strictObject({
  value: cadenceRuleShape,
  /** `floor`: set on the floor's record (0120); `workspace`: on the workspace record; `default`: Ward's. */
  from: z.enum(['floor', 'workspace', 'default']),
});

/** The cadence the `dream due` finding reads, as the packet reports it. */
const dreamRulesShape = z.strictObject({
  /** A floor's notes at or past this many bytes make a dream due; `off`, never. */
  bytes: cadenceRuleShape,
  /** This many days since the last dream of every floor, with the notes changed since; `off`, never. */
  days: cadenceRuleShape,
});

/**
 * `dream packet`: what a dream would tidy — every floor's notes, or with
 * `focus` one floor's and the ground floor's. With a dream open (`vehicle`),
 * the notes are measured in its worktree's copy.
 */
export const dreamPacketShape = z.strictObject({
  focus: z.number().int().nonnegative().optional(),
  /** The workspace's last dream — absent before the first. */
  since: z
    .strictObject({
      number: z.number().int().positive(),
      through: z.string(),
      path: z.string(),
      focus: z.number().int().nonnegative().optional(),
    })
    .optional(),
  /** The open dream, when one is. */
  vehicle: z
    .strictObject({
      task: z.string(),
      focus: z.number().int().nonnegative().optional(),
      branch: z.string().optional(),
      path: z.string().optional(),
    })
    .optional(),
  /** The files a dream with this focus may change on its branch. */
  editable: z.array(z.string()),
  floors: z.array(
    z.strictObject({
      floor: z.number().int().nonnegative(),
      slug: z.string(),
      /** Workspace-relative path of the notes. */
      path: z.string(),
      /** The ground floor: what holds across the workspace belongs here. */
      ground: z.literal(true).optional(),
      /** The floor carries no notes file at all. */
      missing: z.literal(true).optional(),
      bytes: z.number().int().nonnegative(),
      lines: z.number().int().nonnegative(),
      /** Bullets: one note each. */
      notes: z.number().int().nonnegative(),
      /** Bullets that open with a date, and the oldest and newest of those dates. */
      dated: z.number().int().nonnegative(),
      oldest: z.string().optional(),
      newest: z.string().optional(),
      /** The size this floor's notes are held to, and the level of the record that set it (0120). */
      limit: dreamSettingShape,
      /** At or past that size: what the `dream due` finding warns at. */
      over: z.boolean(),
      /** The floor's claimed repositories, each with its canonical checkout here when it has one. */
      repositories: z.array(z.strictObject({ name: z.string(), checkout: z.string().optional() })),
    }),
  ),
  total: z.strictObject({
    files: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    notes: z.number().int().nonnegative(),
  }),
  cadence: dreamRulesShape,
});
export type DreamPacketShape = z.infer<typeof dreamPacketShape>;

/** `dream open`: the vehicle, built or found. */
export const dreamOpenShape = z.strictObject({
  outcome: z.enum(['opened', 'reused']),
  focus: z.number().int().nonnegative().optional(),
  /** The stewardship task's address. */
  task: z.string(),
  branch: z.string(),
  /** Workspace-relative path of the stewardship worktree. */
  path: z.string(),
  editable: z.array(z.string()),
  remaining: z.array(reflectionActShape),
});
export type DreamOpenShape = z.infer<typeof dreamOpenShape>;

const dreamMeasureShape = z.strictObject({
  bytes: z.number().int().nonnegative(),
  notes: z.number().int().nonnegative(),
});

/** `dream record`: the record written and the commit that carries it. */
export const dreamRecordShape = z.strictObject({
  number: z.number().int().positive(),
  /** As `reflection record`'s (0098). */
  outcome: z.enum(['recorded', 'replaced', 'revised', 'unchanged']),
  focus: z.number().int().nonnegative().optional(),
  task: z.string(),
  branch: z.string(),
  /** The record's path, relative to the workspace and to the worktree. */
  path: z.string(),
  commit: z.string(),
  /** The notes files the branch changes. */
  changed: z.array(z.string()),
  /** The covered notes where the branch was cut, and on the branch now. */
  notes: z.strictObject({ before: dreamMeasureShape, after: dreamMeasureShape }),
  remaining: z.array(reflectionActShape),
});
export type DreamRecordShape = z.infer<typeof dreamRecordShape>;

/**
 * `dream cadence` (0114, 0120): the dream's part of the workspace's cadence,
 * or one floor's size, shown or changed.
 */
export const dreamCadenceShape = z.strictObject({
  /** `workspace`: the workspace's part; `floor`: one floor's size (0120). */
  scope: z.enum(['workspace', 'floor']),
  floor: z.number().int().nonnegative().optional(),
  outcome: z.enum(['shown', 'changed', 'unchanged']),
  /** What this level of the record holds (a floor's, `bytes` at most); an absent key is inherited. */
  recorded: z.strictObject({
    bytes: cadenceRuleShape.optional(),
    days: cadenceRuleShape.optional(),
  }),
  effective: z.strictObject({ bytes: dreamSettingShape, days: dreamSettingShape }),
  /** Both rules resolve to off: the notes are never said to be due. */
  off: z.boolean(),
});
export type DreamCadenceShape = z.infer<typeof dreamCadenceShape>;

/**
 * `reflection cadence` (0113): the cadence at one level of the record — the
 * workspace's defaults, or one floor's override — shown, or changed there.
 */
export const reflectionCadenceReportShape = z.strictObject({
  scope: z.enum(['workspace', 'floor']),
  floor: z.number().int().nonnegative().optional(),
  /** `shown`: nothing was asked to change; `changed`: committed; `unchanged`: it already said this. */
  outcome: z.enum(['shown', 'changed', 'unchanged']),
  /** What this level of the record holds; an absent key is inherited. */
  recorded: z.strictObject({
    tasks: cadenceRuleShape.optional(),
    days: cadenceRuleShape.optional(),
  }),
  /** The cadence as it resolves here — for the workspace, what a floor with no override gets. */
  effective: reflectionCadenceShape,
  /** Both rules resolve to off: nothing at this level is ever said to be due. */
  off: z.boolean(),
});
export type ReflectionCadenceReportShape = z.infer<typeof reflectionCadenceReportShape>;

/**
 * The task record as a mutation wrote it — shared by `task open`, `task
 * pause`, `task resume`, and `task pr`, and carried inside `task close`,
 * because each writes the same record and reports it back. `outcome` and
 * `closedAt` are recorded only by a close.
 */
export const taskMutationShape = z.strictObject({
  code: z.string(),
  /** The task's full address (0036) — what a task-addressed verb should be given. */
  address: z.string(),
  slug: z.string(),
  state: workStateSchema,
  /** The floor — 0 is the ground floor (0041); absent only on a legacy bare task. */
  floor: z.number().int().nonnegative().optional(),
  purpose: z.string().optional(),
  /** The registered repositories this task touches (0037). */
  repositories: z.array(z.string()).optional(),
  prs: z.array(z.string()),
  outcome: z.enum(['delivered', 'abandoned']).optional(),
  openedAt: z.string(),
  closedAt: z.string().optional(),
});
export type TaskMutationShape = z.infer<typeof taskMutationShape>;

/**
 * `task close`: the gate's step list, verbatim. The named trusts (forge
 * unavailable, reachability unverifiable — 0012) live in each step's
 * `detail`, exactly as the human reads them; a refused close emits no
 * document at all (the error posture below).
 */
export const taskCloseShape = z.strictObject({
  task: taskMutationShape,
  outcome: z.enum(['delivered', 'abandoned']),
  steps: z.array(z.strictObject({ step: z.string(), detail: z.string() })),
  /**
   * Every session the close closed (design/0129-task-close-closes-floor-sessions/):
   * the task's own (`task`), then the floor sessions that were working it
   * (`project`) — never the floor's attending. `resume` is the one command
   * that picks a floor session's conversation up again, in a new session
   * continuing the same harness run.
   */
  sessions: z.array(
    z.strictObject({
      id: z.string(),
      scope: z.enum(['task', 'project']),
      resume: z.string().optional(),
    }),
  ),
  /**
   * Present when the closed task's floor holds enough closed tasks no
   * reflection has covered to be worth saying (design/0069-floor-reflection/).
   * Advice, never a gate: the close above has already happened.
   */
  reflection: reflectionDueShape.optional(),
});
export type TaskCloseShape = z.infer<typeof taskCloseShape>;

/** `worktree create`: the record as written, flat like the `worktree list` rows. */
export const worktreeCreateShape = z.strictObject({
  task: z.string(),
  /** The task's full address (0036). */
  address: z.string(),
  /** The registered repository — present exactly when the source is one (0019). */
  repo: z.string().optional(),
  /** 'workspace': a worktree of the workspace's own repository — the stewardship case (0019). */
  source: z.enum(['workspace']).optional(),
  branch: z.string(),
  disposition: z.literal('deliverable'),
  /** Workspace-relative, or absolute when the repository's command made it elsewhere (0065). */
  path: z.string(),
  /** The machine an absolute `path` is on — present exactly when it is absolute (0065). */
  machine: z.string().optional(),
  createdAt: z.string(),
});
export type WorktreeCreateShape = z.infer<typeof worktreeCreateShape>;

/**
 * `task brief` (design/0056-worktree-context-bridge/): the brief as recorded
 * — its front matter, where it lives, and whether it replaced one. With
 * `--append` (0130) the front matter is the brief's own, kept as it was, and
 * `appended` names the section added.
 */
export const taskBriefShape = z.strictObject({
  task: z.string(),
  /** The task's full address (0036). */
  address: z.string(),
  /** Workspace-relative path of the brief. */
  path: z.string(),
  for: z.string(),
  createdAt: z.string(),
  /** The recorded session that wrote it — present exactly when the caller declared one. */
  session: z.string().optional(),
  replaced: z.boolean(),
  /** The section `--append` added at the end — present exactly when the text was appended (0130). */
  appended: z
    .strictObject({
      /** The heading Ward wrote above the added text. */
      heading: z.string(),
      /** The UTC day it was added. */
      on: z.string(),
      /** The recorded session that added it — present exactly when the caller declared one. */
      session: z.string().optional(),
    })
    .optional(),
});
export type TaskBriefShape = z.infer<typeof taskBriefShape>;

/**
 * `worktree rebase` (0011): one row per worktree. `dirty` is a respected
 * refusal (exit 0); `conflict` and `failed` broke the verb's promise and keep
 * the exit-1 posture, with the document still emitted.
 */
export const worktreeRebaseShape = z.strictObject({
  task: z.string(),
  /** The task's full address (0036). */
  address: z.string(),
  reports: z.array(
    z.strictObject({
      /** The registered repository — present exactly when the source is one (0019). */
      repo: z.string().optional(),
      /** 'workspace': a worktree of the workspace's own repository (0019). */
      source: z.enum(['workspace']).optional(),
      branch: z.string(),
      path: z.string(),
      outcome: z.enum(['rebased', 'current', 'dirty', 'conflict', 'failed']),
      detail: z.string(),
    }),
  ),
});
export type WorktreeRebaseShape = z.infer<typeof worktreeRebaseShape>;

/**
 * `workspace merge` (design/0019-stewardship-worktrees/): the gated act that
 * lands a stewardship branch on the workspace's own main line. One shape for
 * all three outcomes — `merged` carries the merge commit, `previewed` the
 * diff stat, `already-merged` neither; a refusal (dirty root, conflict,
 * unknown branch) emits no document at all (the 0015 posture).
 */
export const workspaceMergeShape = z.strictObject({
  branch: z.string(),
  mainLine: z.string(),
  outcome: z.enum(['merged', 'already-merged', 'previewed']),
  /** Commits the branch holds beyond the main line, at the moment of asking. */
  commits: z.number().int().nonnegative(),
  /** The landed merge commit (short) — present exactly when merged. */
  mergeCommit: z.string().optional(),
  /** `git diff --stat` against the merge base — present exactly when previewed. */
  diffStat: z.string().optional(),
});
export type WorkspaceMergeShape = z.infer<typeof workspaceMergeShape>;

/**
 * `workspace restore` (design/0021-restore-from-clone/): the record
 * re-materializing the world — one row per registered repository and per
 * worktree of a non-closed task, plus the honest note about open session
 * records that cannot be live here. `lost` is a worktree-only outcome: the
 * recorded branch is reachable nowhere, the record is kept, nothing is
 * fabricated. A `lost` or `failed` row keeps the exit-1 posture with the
 * document still emitted (the repo-refresh convention).
 */
export const workspaceRestoreShape = z.strictObject({
  root: z.string(),
  repositories: z.array(
    z.strictObject({
      name: z.string(),
      outcome: z.enum(['restored', 'satisfied', 'failed']),
      detail: z.string(),
    }),
  ),
  worktrees: z.array(
    z.strictObject({
      task: z.string(),
      /** The registered repository — present exactly when the source is one (0019). */
      repo: z.string().optional(),
      /** 'workspace': a worktree of the workspace's own repository (0019). */
      source: z.enum(['workspace']).optional(),
      branch: z.string(),
      path: z.string(),
      outcome: z.enum(['restored', 'satisfied', 'lost', 'failed']),
      detail: z.string(),
    }),
  ),
  /**
   * The floors' views under `floors/`, established after the worktrees
   * (design/0057-context-from-root/): how many open floors, and the links
   * this run wrote.
   */
  floorViews: z.strictObject({
    floors: z.number().int().nonnegative(),
    written: z.array(z.string()),
    detail: z.string(),
  }),
  /** Open session records found in the record — named, never restored. */
  sessions: z.strictObject({
    open: z.number().int().nonnegative(),
    detail: z.string(),
  }),
});
export type WorkspaceRestoreShape = z.infer<typeof workspaceRestoreShape>;

/**
 * `workspace upgrade` (design/0020-deterministic-upgrade/): the deterministic
 * upgrade's report — one row per installed artifact naming the mechanical
 * action taken, the reconciliation residue (customized artifacts left
 * byte-untouched, named for a human or agent to merge), the recorded
 * main-line name, the stamp, and the commit landed on the stewardship branch.
 * A refusal (no workspace worktree, dirty copy) emits no document (0015).
 *
 * `vehicle` (design/0030-upgrade-self-service/) says where the stewardship
 * task, branch, and worktree came from, and governs which optional fields are
 * present — the same outcome-conditional convention `workspace merge` uses:
 *
 * - `given` — the caller named the task. `task`/`branch`/`path` present.
 * - `derived` — the bare-human path built the vehicle. Adds `derived` (the
 *   steps it echoed) and `pullRequest` (the forge review surface, or its
 *   absence with the reason).
 * - `none` — no installed default had moved, so nothing was manufactured:
 *   `task`, `branch`, and `path` are all absent, and `outcome` is `current`.
 *   `converged` still reports what phase 1 did.
 *
 * `task`/`branch`/`path` leaving the required set is the one non-additive
 * evolution here, taken now while the only consumers are this repository's own
 * tests, with `vehicle` arriving beside them so their presence is always
 * derivable from one field (0019's `repo`/`source` precedent).
 */
export const workspaceUpgradeShape = z.strictObject({
  vehicle: z.enum(['given', 'derived', 'none']),
  /**
   * Phase 1: the convergence run against the workspace root, step by step
   * (design/0042-upgrade-owns-convergence/). Always present, on every
   * `vehicle` — including `none`, where the workspace's record may still have
   * been brought forward while its installed artifacts were already current.
   */
  converged: z.array(convergeStepShape),
  /** Present exactly when `vehicle` is not `none`. */
  task: z.string().optional(),
  /** Present exactly when `vehicle` is not `none`. */
  branch: z.string().optional(),
  /** Workspace-relative path of the stewardship worktree written into — with the task. */
  path: z.string().optional(),
  outcome: z.enum(['upgraded', 'current']),
  mainLine: z.strictObject({
    name: z.string(),
    action: z.enum(['recorded', 'already-recorded']),
  }),
  stamp: z.strictObject({
    wardVersion: z.string(),
    action: z.enum(['advanced', 'current']),
  }),
  baselines: z.enum(['updated', 'current']),
  artifacts: z.array(
    z.strictObject({
      path: z.string(),
      action: z.enum(['upgraded', 'installed', 'current', 'kept']),
      detail: z.string(),
    }),
  ),
  /** Paths left byte-untouched because their content is the human's own. */
  residue: z.array(z.string()),
  /** The upgrade commit on the stewardship branch (short) — when one landed. */
  commit: z.string().optional(),
  /** The vehicle Ward derived, step by step — present exactly when `vehicle` is `derived`. */
  derived: z
    .array(
      z.strictObject({
        step: z.enum(['task', 'worktree']),
        outcome: z.enum(['derived', 'reused']),
        detail: z.string(),
      }),
    )
    .optional(),
  /**
   * The forge review surface — present exactly when `vehicle` is `derived`.
   * `url` is present exactly for `opened`/`existing`; `skipped` means there
   * was no forge to ask and nothing outward was attempted; `failed` means the
   * forge said no. `base` reports the fast-forward publish of the main line
   * that makes the pull request diff the upgrade alone, and is present
   * whenever a forge was found.
   */
  pullRequest: z
    .strictObject({
      outcome: z.enum(['opened', 'existing', 'skipped', 'failed']),
      url: z.string().optional(),
      detail: z.string(),
      base: z
        .strictObject({
          ref: z.string(),
          outcome: z.enum(['published', 'current', 'unpublished']),
          detail: z.string(),
        })
        .optional(),
    })
    .optional(),
  /**
   * What the verb deliberately left to the human, in the order they do it —
   * review, merge, publish, close — each with the exact command where there is
   * one. Empty when nothing remains. Merging is never Ward's act (§18), so
   * this array is how the verb ends rather than trailing off.
   */
  remaining: z.array(
    z.strictObject({
      step: z.string(),
      detail: z.string(),
      command: z.string().optional(),
    }),
  ),
});
export type WorkspaceUpgradeShape = z.infer<typeof workspaceUpgradeShape>;

/**
 * The three registry mutations share one shape
 * (design/0024-global-config-registry/): each acts on exactly one entry and
 * reports it as it now reads, with `outcome` carrying how the run converged —
 * `satisfied` is what makes the idempotency visible (§6). An unregistered
 * entry reports `default: false`: it is out of the registry, so it is not the
 * default any more.
 */
export const workspaceRegistryShape = z.strictObject({
  name: z.string(),
  path: z.string(),
  default: z.boolean(),
  outcome: z.enum(['registered', 'satisfied', 'unregistered', 'default-set']),
});
export type WorkspaceRegistryShape = z.infer<typeof workspaceRegistryShape>;

/**
 * Where a hosted run stands now (design/0031-detached-session-hosting/) —
 * DERIVED at read time from the host, never stored: `live` running, `exited`
 * (it failed — a non-zero status or a signal) with its window kept to show
 * how, `gone` (no window: it exited cleanly, which closes its window, or the
 * window was ended — design/0070-clean-exit-closes-window/), or `unknown`
 * when the host could not answer (never read as gone).
 */
export const sessionLiveShape = z.strictObject({
  kind: hostKindShape,
  state: z.enum(['live', 'exited', 'gone', 'unknown']),
  /** The floor whose host the window belongs in, derived from the records. */
  floor: z.number().int().nonnegative(),
  /** The host the window stands in — what a human attaches to. */
  host: z.string().optional(),
  window: z.string().optional(),
  exitStatus: z.number().int().optional(),
  exitSignal: z.string().optional(),
  reason: z.string().optional(),
  /** Windows wearing this session's tag that are not its own — reported, never touched. */
  strangers: z.array(z.string()),
  /** The command that joins the host, when there is one to join. */
  join: z.string().optional(),
  /** The run's own report, from a host that keeps one, while the run is live (0118). */
  program: programShape.optional(),
  /** What the window holds after its host restarted under the run (0125). */
  restored: restoredShape.optional(),
});
export type SessionLiveShape = z.infer<typeof sessionLiveShape>;

/**
 * The session record as written — shared by `session open`, `session resume`,
 * and `session close`, and read back by `session show`
 * (design/0045-agent-record-reads/). `scope` names the level the session works at
 * (design/0029-launched-sessions/) and `task` is present exactly when that
 * scope is a task, `floor` exactly when it is a project
 * (design/0051-floor-scope-sessions/): a workspace-scope session addresses the
 * workspace, which is identified by location and has no code to carry. `events` is the append-only
 * lifecycle trail, absent on a record written before 0029 and never
 * fabricated.
 */
export const sessionMutationShape = z.strictObject({
  id: z.string(),
  scope: z.enum(['workspace', 'project', 'task']),
  task: z.string().optional(),
  /** The floor a project-scope session is responsible for (0051); present exactly then. */
  floor: z.number().int().nonnegative().optional(),
  purpose: z.string(),
  workingDirectory: z.string(),
  handle: z.string().optional(),
  /** The machine the session ran on (0038); absent on a record written before it. */
  machine: z.string().optional(),
  /** What the agent was started with — present only where Ward did the starting. */
  model: z.string().optional(),
  effort: z.string().optional(),
  /** The session that started this one (0052); absent when none did, or before it. */
  parent: z.string().optional(),
  /** The session this one continues (0084): the record closed when this one took its handle. */
  continues: z.string().optional(),
  state: z.enum(['open', 'closed']),
  events: z
    .array(
      z.strictObject({
        event: z.enum([
          'opened',
          'resumed',
          'resume-failed',
          'attached',
          'observed',
          'task-named',
          'task-cleared',
          'continued',
          'cleared',
          'closed',
        ]),
        at: z.string(),
        /** Why it failed on `resume-failed`; on `resumed`, how the previous hosted run ended. */
        cause: z.string().optional(),
        /** On `task-named` (0078): the slug-qualified address of the task named. */
        task: z.string().optional(),
        /** On `continued` (0084): the id of the session that continues this one. */
        session: z.string().optional(),
        /** On `cleared` (0107): the handle held before the clear — the earlier run. */
        handle: z.string().optional(),
        /** The detached host a launch was placed in (0031); absent for a foreground run. */
        host: hostedKindSchema.optional(),
        /** Where a Rex-hosted launch stands (0124): its block, the server's host and instance ids. */
        binding: rexBindingSchema.strict().optional(),
        /** On a `resumed` event the host brought back itself (0121, adoption): `host`. */
        by: z.literal('host').optional(),
      }),
    )
    .optional(),
  openedAt: z.string(),
  closedAt: z.string().optional(),
  /**
   * Where the run stands now (design/0031-detached-session-hosting/) — present
   * when the latest launch was placed in a detached host and the session is
   * open. DERIVED at read time from the host, never stored: `live` running,
   * `exited` (failed) with its window kept to show how, `gone` (no window: a
   * clean exit, or a window that was ended), or `unknown` when the host could
   * not answer (never read as gone).
   */
  live: sessionLiveShape.optional(),
  /** The task a floor's session is working now (0078) — derived from the trail. */
  workingOn: workingOnShape.optional(),
  /** Present, and true, on a floor's attending (0089) — derived from the records, per machine. */
  attending: z.literal(true).optional(),
  /** On `session open --new-task` alone: the task opened for the session to work, as `task open` reports it. */
  openedTask: taskMutationShape.optional(),
  /**
   * A restart of this session that its helper gave up on (design/0091-session-restart/):
   * present while this machine's restart notice stands — until the session is
   * next launched, resumed, restarted, or closed. Read from this machine's
   * Ward state, never from the record.
   */
  restartWithheld: z
    .strictObject({
      at: z.string(),
      /** The restart step that stopped it: busy, no-prompt, draft, timeout, unknown, failed, … */
      step: z.string(),
      reason: z.string(),
      /** The command that asks for the restart again. */
      retry: z.string(),
    })
    .optional(),
  /** What `session close` did to the live half (0031): present when the latest launch was hosted. */
  teardown: z
    .strictObject({
      kind: hostKindShape,
      outcome: z.enum(['closed', 'absent', 'refused', 'unknown']),
      window: z.string().optional(),
      detail: z.string(),
    })
    .optional(),
});
export type SessionMutationShape = z.infer<typeof sessionMutationShape>;

/**
 * `ward session move` (design/0084-session-move/): the two records the move
 * wrote in one commit — `from`, closed with its `continued` event (and, when
 * its latest run was hosted, what ending its window did, as `teardown`), and
 * `to`, the open continuation (with `live` when its run was resumed in its
 * new floor's host). `next` is present when the move started nothing and
 * names what to run, with why.
 */
export const sessionMoveShape = z.strictObject({
  from: sessionMutationShape,
  to: sessionMutationShape,
  /** Where the continuation's run was placed, when the move resumed it. */
  hosted: z
    .strictObject({
      group: z.string(),
      window: z.string(),
      floor: z.number().int().nonnegative(),
      /** The command that joins the host — absent on a host no command joins (0118). */
      join: z.string().optional(),
    })
    .optional(),
  next: z.string().optional(),
});
export type SessionMoveShape = z.infer<typeof sessionMoveShape>;

/**
 * `ward session resume --all` (design/0068-bulk-session-resume/): the plan,
 * and — when `enacted` — what became of it, in one document. `sessions` lists
 * every open session whose latest launch was hosted, in the order they are
 * resumed: the coordinator, then floor by floor. `step` is what the plan says
 * of each; `outcome` is present exactly on a `resume` row of an enacted run.
 * The per-session events (`resumed`, `resume-failed`) are the durable record;
 * this document is the run's report of them.
 */
export const sessionResumeAllShape = z.strictObject({
  /** The machine the plan is an answer about. */
  machine: z.string(),
  /** False for the plan alone — nothing was started; true when `--go` enacted it. */
  enacted: z.boolean(),
  kind: z.enum(FULL_HOST_KINDS),
  /** The `--floor` narrowing, when one was given. */
  floor: z.number().int().nonnegative().optional(),
  sessions: z.array(
    z.strictObject({
      id: z.string(),
      scope: z.enum(['workspace', 'project', 'task']),
      task: z.string().optional(),
      purpose: z.string(),
      machine: z.string().optional(),
      /** The floor whose host its window belongs in. */
      floor: z.number().int().nonnegative(),
      /**
       * The coordinator: resumed first. Its window stands in the floor-0 host
       * alone (design/0086-coordinator-stays-home/); this field was `floats`
       * while it was linked into every floor host.
       */
      coordinator: z.boolean(),
      /**
       * Its floor's attending (design/0089-floor-attending/): resumed before the
       * floor's other sessions, as the first window of the floor's host. The
       * coordinator is floor 0's.
       */
      attending: z.boolean(),
      /**
       * The host its latest launch was placed in, where the plan looked for it
       * (design/0131-rex-host-restore-and-reboot/): the sweep covers every
       * host, and the plan's `kind` is the default one. Optional: added after
       * the shape was published.
       */
      host: hostKindShape.optional(),
      /**
       * `adopt` (design/0131-rex-host-restore-and-reboot/): the host brought
       * the run back by itself after its own restart, and enacting records it
       * as the session's run, starting nothing.
       */
      step: z.enum(['adopt', 'resume', 'live', 'gone', 'elsewhere', 'unknown']),
      /** Why the step is what it is. */
      detail: z.string(),
      outcome: z.enum(['resumed', 'adopted', 'exited', 'failed']).optional(),
      /** Why an attempt failed, or how a placed run ended. */
      cause: z.string().optional(),
      /** The window as last read: by the plan, or a beat after an attempt placed it. */
      live: sessionLiveShape,
    }),
  ),
  /** Open sessions whose latest run was not hosted — counted, never resumed here. */
  notHosted: z.number().int().nonnegative(),
  /** Open hosted sessions the `--floor` narrowing left out. */
  outside: z.number().int().nonnegative(),
  summary: z.strictObject({
    adopt: z.number().int().nonnegative(),
    resume: z.number().int().nonnegative(),
    live: z.number().int().nonnegative(),
    gone: z.number().int().nonnegative(),
    elsewhere: z.number().int().nonnegative(),
    unknown: z.number().int().nonnegative(),
    resumed: z.number().int().nonnegative(),
    adopted: z.number().int().nonnegative(),
    exited: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
});
export type SessionResumeAllShape = z.infer<typeof sessionResumeAllShape>;

const restartStepShape = z.enum([
  'restart',
  'self',
  'busy',
  'no-prompt',
  'draft',
  'background',
  'unsupported',
  'no-history',
  'not-running',
  'elsewhere',
  'unknown',
]);

/** One session as a restart assessed it, and — once attempted — what became of it. */
const restartRowShape = z.strictObject({
  id: z.string(),
  scope: z.enum(['workspace', 'project', 'task']),
  purpose: z.string(),
  /** The floor whose host its window belongs in. */
  floor: z.number().int().nonnegative(),
  coordinator: z.boolean(),
  /** Its floor's attending (0089): restarted before the floor's other sessions. */
  attending: z.boolean(),
  /**
   * The host its latest launch was placed in, which the row was assessed and
   * restarted in (design/0131-rex-host-restore-and-reboot/): the sweep covers
   * every host, and the plan's `kind` is the default one. Optional: added
   * after the shape was published.
   */
  host: hostKindShape.optional(),
  step: restartStepShape,
  /** Why the step is what it is. */
  detail: z.string(),
  /**
   * Which technique decided idle or busy: the run's own report, or its screen.
   * Absent on a row whose idle was `assumed`: no technique could read it
   * (design/0119-assume-idle-measured-busy-refuses/).
   */
  signal: z.enum(['program-status', 'screen']).optional(),
  /**
   * On a `restart` row (design/0115-restart-assume-idle/): `measured` when Ward
   * read the run idle, `assumed` when it restarts on the operator's word
   * (`--assume-idle`) because it has no way to read idle. A run it reads busy
   * is a `busy` row, on the word or not (design/0119-assume-idle-measured-busy-refuses/).
   */
  idle: z.enum(['measured', 'assumed']).optional(),
  /** Present on a row that was attempted. */
  outcome: z.enum(['restarted', 'scheduled', 'refused', 'timeout', 'failed']).optional(),
  /** On a refused row: the step the restart was stopped at, as it was found under the lock. */
  refusedAt: z.union([restartStepShape, z.literal('timeout')]).optional(),
  /** Why an attempt was refused or failed. */
  reason: z.string().optional(),
  /** Where the run stands after a restart: `inPlace` when it kept its window. */
  window: z
    .strictObject({ group: z.string(), window: z.string(), inPlace: z.boolean() })
    .optional(),
});

/**
 * `ward session restart ID` (design/0091-session-restart/): the one session,
 * `restarted` (its run ended and started again) or `scheduled` (handed to a
 * helper that restarts it when the caller's own turn ends). A refusal emits
 * no document.
 */
export const sessionRestartOneShape = restartRowShape;

/**
 * `ward session restart --all` (design/0091-session-restart/): the plan, and
 * — when `enacted` — what became of it, in one document, in sweep order: the
 * coordinator, then floor by floor, each floor's attending first; a `self`
 * row last.
 */
export const sessionRestartAllShape = z.strictObject({
  machine: z.string(),
  enacted: z.boolean(),
  kind: z.enum(FULL_HOST_KINDS),
  floor: z.number().int().nonnegative().optional(),
  /** Whether the sweep was planned on the operator's word that the runs are idle (`--assume-idle`). */
  assumeIdle: z.boolean(),
  sessions: z.array(restartRowShape),
  /** Open sessions whose latest run was not hosted — counted, never restarted. */
  notHosted: z.number().int().nonnegative(),
  /** Open hosted sessions the `--floor` narrowing left out. */
  outside: z.number().int().nonnegative(),
});

/** `ward session restart`: one session (`ID`), or the sweep (`--all`), told apart by `sessions`. */
export const sessionRestartShape = z.union([sessionRestartOneShape, sessionRestartAllShape]);
export type SessionRestartRowShape = z.infer<typeof restartRowShape>;
export type SessionRestartAllShape = z.infer<typeof sessionRestartAllShape>;

/**
 * `ward session resume`: one session's record (`ID`), or the bulk document
 * (`--all`). The two are told apart by `sessions`, which only the bulk one has.
 */
export const sessionResumeShape = z.union([sessionMutationShape, sessionResumeAllShape]);

/**
 * `ward shell adopt <shell>` (design/0027-shell-adoption/): the offering and
 * the write report in one document, because they are one verb's answer —
 * naming nothing lists what is offered (`offeredOnly: true`, every shorthand
 * carrying its standing and no file rows), naming shorthands writes them and
 * reports what each file's write did. `status` is always the standing AFTER
 * the run, so an agent reads the result rather than the intent.
 */
export const shellAdoptShape = z.strictObject({
  shell: z.string(),
  /** The fish configuration root written into — `--dir`'s path, or the live one. */
  dir: z.string(),
  /** True when the run only listed the offering: nothing was written. */
  offeredOnly: z.boolean(),
  shorthands: z.array(
    z.strictObject({
      name: z.string(),
      summary: z.string(),
      status: z.enum(['available', 'current', 'changed', 'yours', 'unreadable']),
      /** One row per file this shorthand owns; empty when the run only listed. */
      files: z.array(
        z.strictObject({
          /** Relative to `dir` — the files are location-independent by construction. */
          path: z.string(),
          outcome: z.enum(['written', 'unchanged', 'kept', 'replaced']),
        }),
      ),
    }),
  ),
});
export type ShellAdoptShape = z.infer<typeof shellAdoptShape>;

/**
 * `ward session attach ID --json` on a session hosted where no terminal can
 * join it (Rex, design/0132-rex-host-attach-and-observe/): what attach did to
 * bring the run back (`recreated` started it again from the record; `adopted`
 * took up the run the host had brought back itself, starting nothing), and
 * whether an app was asked to show its tab and did (`shown`, with the app as
 * `client`) or why not (`notShown`, with `reason`). `where` names the run's
 * group and tab either way — a human joins from an app, never pretended.
 */
export const sessionAttachShape = z.strictObject({
  id: z.string(),
  host: hostKindShape,
  recreated: z.boolean(),
  adopted: z.boolean(),
  shown: z.boolean(),
  /** The app that showed the run's tab, by its label or name; present exactly when shown. */
  client: z.string().optional(),
  /** Why no app showed it; present exactly when not shown. */
  notShown: z.enum(['no-app', 'several-apps', 'refused']).optional(),
  reason: z.string().optional(),
  where: z.strictObject({
    /** The server Ward was pointed at (`WARD_REX_SERVER`); absent for the default server. */
    server: z.string().optional(),
    /** The floor's group, by its label and by id. */
    group: z.string(),
    groupId: z.string(),
    /** The tab holding the run, by its label and by id. */
    tab: z.string(),
    tabId: z.string(),
    /** The run's block — what the record binds. */
    window: z.string(),
  }),
  live: sessionLiveShape,
});
export type SessionAttachShape = z.infer<typeof sessionAttachShape>;

/**
 * `session locate` (design/0029-launched-sessions/): the recorded handle
 * resolved to the harness's history. `outcome` carries the seam's required
 * distinction — `found` or `gone`, both exit 0, because retention belongs to
 * the harness and a discarded transcript is a fact reflection must be able to
 * read. `path` is reported either way: "we looked HERE" is what makes a gone
 * answer actionable.
 */
export const sessionLocateShape = z.strictObject({
  id: z.string(),
  scope: z.enum(['workspace', 'project', 'task']),
  task: z.string().optional(),
  /** The floor a project-scope session is responsible for (0051); present exactly then. */
  floor: z.number().int().nonnegative().optional(),
  state: z.enum(['open', 'closed']),
  handle: z.string(),
  harness: z.string(),
  /** The harness's own run id, out of the handle — what `--resume` takes. */
  nativeId: z.string(),
  /** The directory the run stood in; part of the transcript's address. */
  workingDirectory: z.string(),
  /** The machine the run stood on (0038) — where a `gone` history may still be. */
  machine: z.string().optional(),
  outcome: z.enum(['found', 'gone']),
  path: z.string(),
  /**
   * The runs the session held before a clear (0107), oldest first, each
   * located as the handle above is: found or gone, with the path either way.
   * Present when the session was ever cleared.
   */
  earlier: z
    .array(
      z.strictObject({
        handle: z.string(),
        clearedAt: z.string(),
        nativeId: z.string(),
        outcome: z.enum(['found', 'gone']),
        path: z.string(),
      }),
    )
    .optional(),
  /**
   * The live half (design/0031-detached-session-hosting/): where the run
   * stands in its detached host, derived at read time — null for a session
   * whose latest run was in the foreground, or that is closed.
   */
  host: sessionLiveShape.omit({ join: true }).nullable(),
});
export type SessionLocateShape = z.infer<typeof sessionLocateShape>;

/**
 * `ward context PATH` (design/0057-context-from-root/): every `AGENTS.md` on
 * the path from the workspace root down to PATH, root first and nearest last
 * — the chain the root manifest's reading rule walks. Each entry says whether
 * the file is a link (a floor view's is) and where it points, whether it
 * resolves, and what serves Claude Code's filename beside it.
 */
export const contextShape = z.strictObject({
  /** The workspace root, absolute. */
  root: z.string(),
  /** PATH, workspace-relative (`.` for the root itself). */
  path: z.string(),
  chain: z.array(
    z.strictObject({
      /** The directory, workspace-relative (`.` for the root). */
      dir: z.string(),
      /** The `AGENTS.md`, workspace-relative. */
      agents: z.string(),
      /** The link's text, present exactly when the `AGENTS.md` is a link. */
      link: z.string().optional(),
      /** Whether the `AGENTS.md` can be read: a dangling link cannot. */
      resolves: z.boolean(),
      /**
       * The `CLAUDE.md` beside it: `linked` onto this `AGENTS.md`, `absent`,
       * a regular `file`, or a link aimed `elsewhere`.
       */
      claude: z.enum(['linked', 'absent', 'file', 'elsewhere']),
    }),
  ),
});
export type ContextShape = z.infer<typeof contextShape>;

/** How a workspace's installed copy of a piece of guidance stands against this build's. */
const installedCopyShape = z.strictObject({
  /** Workspace-relative path of the installed copy. */
  path: z.string(),
  /**
   * `stale` is an untouched older default (`era` names it), which an upgrade
   * brings forward; `customized` is the workspace's own text, which it leaves.
   */
  standing: z.enum(['current', 'stale', 'customized', 'missing']),
  era: z.string().optional(),
});

/**
 * `ward guide [TOPIC]` (design/0105-guide/): the guidance this build ships.
 * With no topic the document is the index; with one it carries the topic's
 * text. `version` is the build the text was read from. `installed` is present
 * when the caller stands in a workspace and the topic is installed there as
 * one file — the workspace guidance is; a floor's manifest is installed once
 * per floor, and the terms are not installed at all.
 */
export const guideShape = z.union([
  z.strictObject({
    version: z.string(),
    topics: z.array(z.strictObject({ topic: z.string(), summary: z.string() })),
    installed: installedCopyShape.optional(),
  }),
  z.strictObject({
    version: z.string(),
    topic: z.enum(['workspace', 'floor', 'terms']),
    text: z.string(),
    installed: installedCopyShape.optional(),
    /** The rows of the terms table — present for the `terms` topic. */
    terms: z
      .array(z.strictObject({ said: z.string(), means: z.string(), verbs: z.array(z.string()) }))
      .optional(),
  }),
]);
export type GuideShape = z.infer<typeof guideShape>;

/**
 * `ward whoami` (design/0104-whoami/): where the caller stands. `standing`
 * is load-bearing: `human` is a caller that declared nothing, `unrecorded` a
 * declaration that names no session in this workspace, and `open` or `closed`
 * the state of the session it names — everything about a session is present
 * only for the last two. `checks` says what the declaration was held against
 * and what could not be: an id inherited through the environment is a claim
 * until the record confirms it.
 */
export const whoamiShape = z.strictObject({
  /** The workspace root, absolute. */
  root: z.string(),
  /** This machine's name, as session ids spell it. */
  machine: z.string(),
  standing: z.enum(['human', 'unrecorded', 'open', 'closed']),
  /** `WARD_AGENT` exactly as declared — absent for a human. */
  declared: z.string().optional(),
  /** The harness run the caller stands in, when its harness names one. */
  run: z.string().optional(),
  /** The session the declaration names, without its trail (`ward session show` has that). */
  session: z
    .strictObject({
      id: z.string(),
      scope: z.enum(['workspace', 'project', 'task']),
      state: z.enum(['open', 'closed']),
      purpose: z.string(),
      workingDirectory: z.string(),
      handle: z.string().optional(),
      machine: z.string().optional(),
      /** The session that started it. */
      parent: z.string().optional(),
      /** The session whose conversation it continues (design/0084-session-move/). */
      continues: z.string().optional(),
      openedAt: z.string(),
      closedAt: z.string().optional(),
    })
    .optional(),
  /** The floor the session is responsible for, or works on — absent above none and for a legacy bare task. */
  floor: z
    .strictObject({
      floor: z.number().int().nonnegative(),
      slug: z.string(),
      emoji: z.string().optional(),
      color: z.string().optional(),
    })
    .optional(),
  /** Whether the session is its floor's attending (design/0089-floor-attending/). */
  attending: z.boolean(),
  /** Its floor's attending on this machine, when that is another session. */
  floorAttending: z.string().optional(),
  /** The task it is responsible for (task scope), or is working (a floor's session). */
  task: z
    .strictObject({
      /** The full address every task-addressed verb takes. */
      address: z.string(),
      slug: z.string(),
      state: workStateSchema,
      brief: z.strictObject({
        /** Workspace-relative; named even when no brief is there. */
        path: z.string(),
        standing: z.enum(['absent', 'typed', 'untyped', 'invalid']),
      }),
      /** Each worktree at the path a session works in it through, workspace-relative. */
      worktrees: z.array(z.strictObject({ path: z.string(), branch: z.string() })),
    })
    .optional(),
  /** Hand-offs nobody has picked up on the floor this session answers for, oldest first. */
  waiting: z.array(dispatchShape),
  /** Hand-offs it, or its floor, sent that nobody has picked up, oldest first. */
  sent: z.array(dispatchShape),
  /** What to read before working where it works: workspace-relative, root first. */
  read: z.array(z.string()),
  /**
   * How the installed root guidance stands against the one this build ships:
   * `stale` is an untouched older default (`era` names it), `customized` the
   * workspace's own text.
   */
  guidance: z.strictObject({
    path: z.string(),
    standing: z.enum(['current', 'stale', 'customized', 'missing']),
    era: z.string().optional(),
  }),
  checks: z.array(
    z.strictObject({
      check: z.enum(['record', 'machine', 'run']),
      outcome: z.enum(['verified', 'mismatch', 'unverified']),
      detail: z.string(),
    }),
  ),
  /** Open sessions recorded with this run — offered when the declaration names none. */
  candidates: z.array(z.string()),
  /** A restart withheld from the session on this machine (design/0091-session-restart/). */
  restartWithheld: z
    .strictObject({ at: z.string(), step: z.string(), reason: z.string(), retry: z.string() })
    .optional(),
});
export type WhoamiShape = z.infer<typeof whoamiShape>;

/**
 * `ward search TERM` (design/0095-record-search/). `mode` is load-bearing, as
 * in other qmd integrations' routing searches: `qmd` means the index answered
 * and `hits` holds what it found; `unavailable` means qmd is absent and
 * `hint` holds a grep over the record that answers the same question.
 */
export const searchShape = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('qmd'),
    term: z.string(),
    /** The workspace's own qmd index: `ward-<workspace id>`. */
    index: z.string(),
    /** What bringing the index up to the record took before searching. */
    refresh: z.enum(['created', 'moved', 'updated']),
    hits: z.array(
      z.strictObject({
        /** The record file, workspace-relative. */
        path: z.string(),
        kind: z.enum([
          'manifest',
          'project',
          'notes',
          'reflection',
          'dream',
          'task',
          'brief',
          'hand-off',
          'session',
          'repository',
          'record',
        ]),
        title: z.string(),
        /** qmd's relevance, 0–1. */
        score: z.number(),
        snippet: z.string(),
        /** The floor the file sits on, when it sits on one. */
        floor: z.number().int().optional(),
        /** The task it belongs to: the address Ward speaks, and the task's state. */
        task: z.strictObject({ address: z.string(), state: z.string() }).optional(),
        /** The session it is the record of. */
        session: z.string().optional(),
        /** The repository it is the record of. */
        repository: z.string().optional(),
      }),
    ),
  }),
  z.strictObject({
    mode: z.literal('unavailable'),
    term: z.string(),
    /** A grep over the record trees that answers the same question. */
    hint: z.string(),
  }),
]);
export type SearchShape = z.infer<typeof searchShape>;

/**
 * `ward edit [FLOOR|ADDRESS]` (design/0141-edit-at-a-scope/): the editor
 * window written for a floor or a task, what it holds, and the command that
 * opened it. `launched` is absent when no window was opened: a declared
 * agent's call, or `--no-open`.
 */
export const editShape = z.strictObject({
  scope: z.enum(['floor', 'task']),
  floor: z.number().int().nonnegative(),
  /** The task's full address, for a task's window. */
  address: z.string().optional(),
  /** The workspace file, workspace-relative. */
  file: z.string(),
  /** The same, absolute: what an editor is handed. */
  path: z.string(),
  title: z.string(),
  color: floorColorShape.optional(),
  folders: z.array(
    z.strictObject({
      name: z.string(),
      /** Absolute. */
      path: z.string(),
      readOnly: z.boolean(),
    }),
  ),
  /** Folders the window would hold but cannot on this machine, each with why. */
  skipped: z.array(z.strictObject({ name: z.string(), reason: z.string() })),
  /** The command run to open the window, file last. */
  launched: z.array(z.string()).optional(),
});
export type EditShape = z.infer<typeof editShape>;

/**
 * The registry: each key is exactly what the caller types after `ward` (minus
 * `--json`), so discovering a shape and invoking its verb agree by
 * construction. Order matches the documented verb list; JSON.stringify
 * preserves it, keeping `ward schema` byte-deterministic (§6).
 *
 * The read verbs (0005/0008): what an agent polls between actions. Their
 * argv is derivable from the key alone, which the schema tests rely on.
 */
export const readVerbShapes: Readonly<Record<string, z.ZodType>> = {
  status: statusShape,
  'project list': projectListShape,
  'task list': taskListShape,
  'task dispatches': taskDispatchesShape,
  'worktree list': worktreeListShape,
  'repo list': repoListShape,
  'workspace list': workspaceListShape,
  doctor: doctorShape,
  context: contextShape,
  whoami: whoamiShape,
  guide: guideShape,
};

/**
 * Read verbs whose argv is NOT derivable from the key alone: each takes an
 * identity. The path verbs (design/0024-global-config-registry/) answer from
 * the machine's registry rather than the workspace the caller stands in;
 * `session locate` (design/0029-launched-sessions/) and `session show`
 * (design/0045-agent-record-reads/) take a session id. They
 * are read verbs in every other sense — no mutation, one document on stdout —
 * so they are registered here and proven live in their own entry's suite, the
 * same split the mutation verbs use.
 */
export const argumentReadVerbShapes: Readonly<Record<string, z.ZodType>> = {
  'workspace path': workspacePathShape,
  'repo path': repoPathShape,
  'reflection packet': reflectionPacketShape,
  'dream packet': dreamPacketShape,
  'session locate': sessionLocateShape,
  'session show': sessionMutationShape,
  'task show': taskShowShape,
  search: searchShape,
  edit: editShape,
};

/**
 * The mutation verbs (0015): each emits its typed report under `--json`, in
 * lifecycle order. Their argv needs arguments and sequencing, so their live
 * proof is the sequenced suite in test/cli/mutation-json.test.ts, not the
 * derived read-verb table.
 */
export const mutationVerbShapes: Readonly<Record<string, z.ZodType>> = {
  'workspace create': workspaceCreateShape,
  'repo add': repoAddShape,
  'repo refresh': repoRefreshShape,
  'repo remove': repoRemoveShape,
  'project open': projectOpenShape,
  'project claim': projectClaimShape,
  'project release': projectClaimShape,
  'project identity': projectIdentityShape,
  'project rename': projectRenameShape,
  'project renumber': projectRenumberShape,
  'project close': projectCloseShape,
  'project note': projectNoteShape,
  'reflection open': reflectionOpenShape,
  'reflection record': reflectionRecordShape,
  'reflection cadence': reflectionCadenceReportShape,
  'dream open': dreamOpenShape,
  'dream record': dreamRecordShape,
  'dream cadence': dreamCadenceShape,
  'task open': taskMutationShape,
  'task pause': taskMutationShape,
  'task resume': taskMutationShape,
  'task pr': taskMutationShape,
  'task close': taskCloseShape,
  'worktree create': worktreeCreateShape,
  'task brief': taskBriefShape,
  'task dispatch': taskDispatchShape,
  'task move': taskMoveShape,
  'worktree rebase': worktreeRebaseShape,
  'session open': sessionMutationShape,
  'session resume': sessionResumeShape,
  'session attach': sessionAttachShape,
  'session restart': sessionRestartShape,
  'session task': sessionMutationShape,
  'session move': sessionMoveShape,
  'session close': sessionMutationShape,
  'workspace merge': workspaceMergeShape,
  'workspace restore': workspaceRestoreShape,
  'workspace upgrade': workspaceUpgradeShape,
  'workspace register': workspaceRegistryShape,
  'workspace unregister': workspaceRegistryShape,
  'workspace default': workspaceRegistryShape,
  'shell adopt': shellAdoptShape,
};

/** The whole `--json` contract: read verbs, the identity-taking reads, then the mutations. */
export const jsonVerbShapes: Readonly<Record<string, z.ZodType>> = {
  ...readVerbShapes,
  ...argumentReadVerbShapes,
  ...mutationVerbShapes,
};

/** The whole contract: every --json verb's JSON Schema, keyed by its CLI words. */
export function allSchemasJson(): unknown {
  return Object.fromEntries(
    Object.entries(jsonVerbShapes).map(([verb, shape]) => [verb, z.toJSONSchema(shape)]),
  );
}

/** One verb's JSON Schema; an unknown verb is refused legibly, never guessed at. */
export function verbSchemaJson(verb: string): unknown {
  const shape = jsonVerbShapes[verb];
  if (shape === undefined) {
    throw new WardError(
      `no --json verb named '${verb}' — known verbs: ${Object.keys(jsonVerbShapes).join(', ')}`,
    );
  }
  return z.toJSONSchema(shape);
}
