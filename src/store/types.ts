// The Ward-owned record types this entry builds: the workspace record and the
// seeded artifact-type catalog. Adding a type is additive — define its schema
// and DocumentType here; the document layer does the rest.
import { z } from 'zod';
import { agentSettingsSchema } from '../agent/settings.ts';
import { FLOOR_COLORS, isSingleEmoji } from '../theme/palette.ts';
import type { DocumentType } from './document.ts';

/**
 * What a workspace id may be spelled with (design/0054-workspace-id/): tmux's
 * safe alphabet, the one design/0031-detached-session-hosting/ munges host
 * names to — which is also URL-unreserved, filename-safe, and YAML-plain. The
 * shape checked is the property consumers depend on, not the minting format,
 * so a later format is still a valid id.
 */
export const WORKSPACE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * One cadence rule (design/0113-reflection-due/): a whole number from 1 — the
 * count or the days the rule waits for — or `off`, which turns that rule off.
 * A key that is absent means the level below decides; there is no spelling of
 * "the default" in the record, because absence already says it.
 */
export const cadenceRuleSchema = z.union([z.number().int().positive(), z.literal('off')]);
export type CadenceRule = z.infer<typeof cadenceRuleSchema>;

/**
 * When a floor is due a reflection (design/0113-reflection-due/): `tasks`, the
 * count of closed tasks no reflection has covered, and `days`, the age of the
 * oldest of them. The floor is due when either rule is met.
 */
export const reflectionCadenceSchema = z.object({
  tasks: cadenceRuleSchema.optional(),
  days: cadenceRuleSchema.optional(),
});
export type ReflectionCadenceRecord = z.infer<typeof reflectionCadenceSchema>;

/**
 * The dream's part of a floor's cadence (design/0120-note-dates-and-floor-dream-size/):
 * `bytes` alone, the size this floor's notes may reach before a dream is due,
 * overriding the workspace's. The time rule is one clock for the workspace and
 * has no floor spelling, so a floor's record cannot carry a key nothing reads.
 * Guarded by format level 9: a Ward at level 8 would drop it when it rewrites
 * the floor's record.
 */
export const floorDreamCadenceSchema = z.object({
  bytes: cadenceRuleSchema.optional(),
});
export type FloorDreamCadenceRecord = z.infer<typeof floorDreamCadenceSchema>;

/**
 * The cadence block (design/0113-reflection-due/), carried by the workspace
 * record (the workspace's defaults) and by a floor's record (that floor's
 * override, per key). One sub-block per routine, named for the routine's verb
 * family, so a later routine adds its own beside `reflection` without moving
 * it. Guarded by format level 7: an older Ward would drop the block when it
 * rewrites the record. A floor's `dream` part is its size alone (level 9).
 */
export const cadenceSchema = z.object({
  reflection: reflectionCadenceSchema.optional(),
  dream: floorDreamCadenceSchema.optional(),
});
export type CadenceRecord = z.infer<typeof cadenceSchema>;

/**
 * When the notes are due a dream (design/0114-dream/): `bytes`, the size a
 * floor's notes reach, and `days` since the last dream of every floor. The
 * workspace's part; a floor may override `bytes` alone
 * (design/0120-note-dates-and-floor-dream-size/).
 */
export const dreamCadenceSchema = z.object({
  bytes: cadenceRuleSchema.optional(),
  days: cadenceRuleSchema.optional(),
});
export type DreamCadenceRecord = z.infer<typeof dreamCadenceSchema>;

/**
 * The workspace record's cadence block: the routines' parts a floor may
 * override, and the dream's whole part (design/0114-dream/), its clock
 * included, which only the workspace carries. Guarded by format level 8.
 */
export const workspaceCadenceSchema = cadenceSchema.extend({
  dream: dreamCadenceSchema.optional(),
});
export type WorkspaceCadenceRecord = z.infer<typeof workspaceCadenceSchema>;

export const workspaceRecordSchema = z.object({
  type: z.literal('workspace'),
  name: z.string().min(1),
  wardVersion: z.string().min(1),
  /**
   * The name of the workspace's own main line — recorded from the repository
   * at creation (or backfilled by converge/upgrade), never assumed, exactly
   * as a registered repository's is (design/0020-deterministic-upgrade/;
   * intent/01-concepts/06-workspace-lifecycle.md, the main line's name is
   * recorded — here too). With it recorded, a root checkout standing on
   * another branch is ordinary record↔disk drift doctor can name, instead of
   * a quiet redefinition of what the main line is (0019's IF-001, resolved).
   * Optional so every pre-0020 record stays valid unchanged; doctor points
   * the absence at the upgrade that records it.
   */
  mainLine: z.string().min(1).optional(),
  /**
   * The workspace-local agent configuration — the narrower of the two axes
   * (design/0028-agent-configuration/): the same block the global config
   * carries, overriding it per key for agents started in THIS workspace ("in
   * this workspace, the model is Sonnet"). The workspace record is the
   * workspace's configuration home, so the override needs no new file and no
   * new resolution order — a workspace either carries the block or does not.
   * Optional, and therefore additive: every record written before this entry
   * stays valid unchanged, and no workspace upgrade is needed to keep working
   * — an unconfigured workspace simply inherits the global layer.
   */
  agent: agentSettingsSchema.optional(),
  createdAt: z.string().min(1),
  /**
   * The workspace's routine cadences (design/0113-reflection-due/): the
   * defaults every floor inherits, per key, unless its own record overrides
   * the key. Kept in the record rather than in a machine's config because the
   * cadence is about the floors, which travel, and not about the computer.
   * Written only by `ward reflection cadence`; absent means Ward's defaults.
   */
  cadence: workspaceCadenceSchema.optional(),
  /**
   * The workspace's immutable id (design/0054-workspace-id/;
   * intent/01-concepts/00-domain-model.md, Identity): minted once by
   * convergence — at creation, or at the first upgrade of a workspace made
   * before it existed — and never rewritten, so a move, a rename, or a clone
   * keeps it. Validated to the tmux-safe alphabet because that is the property
   * its outside consumers rely on (a floor host's `@ward_workspace` stamp,
   * design/0031-detached-session-hosting/). Optional only so a pre-0054 record
   * stays valid until its upgrade mints one; doctor names the absence. Last in
   * the shape, so the line lands where a converge commit appends it and never
   * beside the version stamp an upgrade's stewardship commit rewrites.
   */
  id: z.string().regex(WORKSPACE_ID_PATTERN).optional(),
  /**
   * The format level this workspace's record needs of the Ward that reads it
   * (design/0066-workspace-format-guard/). Written at creation and raised by
   * `ward workspace upgrade`; a Ward that reads less refuses the workspace
   * before parsing anything. The guard reads this line by itself
   * (src/store/format.ts), never through this schema, so it keeps working on
   * a record whose shape has otherwise moved on. Absent means level 0 — every
   * record written before the marker. Last in the shape, so the line a raise
   * appends lands at the end, clear of the lines other writes touch.
   */
  format: z.number().int().nonnegative().optional(),
});
export type WorkspaceRecord = z.infer<typeof workspaceRecordSchema>;

export const workspaceRecordType: DocumentType<WorkspaceRecord> = {
  name: 'workspace',
  relPath: 'workspace.md',
  schema: workspaceRecordSchema,
};

export const catalogSchema = z.object({
  type: z.literal('catalog'),
  artifactTypes: z.array(
    z.object({
      name: z.string().min(1),
      description: z.string().min(1),
    }),
  ),
});
export type Catalog = z.infer<typeof catalogSchema>;

export const catalogType: DocumentType<Catalog> = {
  name: 'catalog',
  relPath: 'catalog.md',
  schema: catalogSchema,
};

export const repositorySchema = z.object({
  type: z.literal('repository'),
  name: z.string().min(1),
  remote: z.string().min(1),
  mainLine: z.string().min(1),
  registeredAt: z.string().min(1),
  /**
   * `external` marks a repository whose canonical checkout the workspace does
   * not contain (design/0065-external-checkouts-and-repo-commands/): it stands
   * somewhere else on each machine, Ward never clones, moves, or deletes it,
   * and where it stands is that machine's fact — bound outside the record, so
   * no path travels in it. Absent means the contained checkout at
   * `repos/<name>/`, which is every record written before this field.
   */
  checkout: z.literal('external').optional(),
});
export type RepositoryRecord = z.infer<typeof repositorySchema>;

/** Repository records are one document per repository: repositories/<name>.md. */
export function repositoryRecordType(name: string): DocumentType<RepositoryRecord> {
  return { name: 'repository', relPath: `repositories/${name}.md`, schema: repositorySchema };
}

/** Leaf work states (intent/01-concepts/03-work-lifecycle.md). */
export const workStateSchema = z.enum(['active', 'paused', 'closed']);
export type WorkState = z.infer<typeof workStateSchema>;

export const projectSchema = z
  .object({
    type: z.literal('project'),
    /**
     * The floor number (design/0041-ground-floor/). **Floor 0 is reserved**
     * for the standing workspace project — the ground floor, at
     * `projects/0-workspace/` in every workspace — and ordinary floors run
     * monotonically from 1. Reserved rather than allocated because a number
     * that differs per workspace cannot be named by anything Ward authors:
     * the manifest, a default, a brief written once and read everywhere.
     */
    floor: z.number().int().nonnegative(),
    slug: z.string().min(1),
    /**
     * The standing workspace project's marker
     * (design/0018-standing-workspace-project/): present-and-true on exactly
     * the one project that is the workspace's own — the home for stewardship
     * work, the project that never closes. Written only by workspace creation;
     * `ward project open` never writes it, which is what keeps the standing
     * project single. Optional so every pre-0018 record stays valid unchanged.
     */
    standing: z.literal(true).optional(),
    /**
     * The floor this project stood on before it moved: to the ground floor
     * (design/0041-ground-floor/), written by the converge step that moves a
     * pre-0041 standing project down to floor 0, or to the number a renumber
     * gave it (design/0081-floor-renumber/), which is why a floor is
     * renumbered once. Floor numbers are never reused
     * (intent/01-concepts/00-domain-model.md, Identity), so the number the
     * project vacated has to stay retired, and the record is the only place
     * that can still say it once the directory is gone. Read by the
     * allocator, and by the name refresh that restamps a host still stamped
     * with the old number.
     */
    previousFloor: z.number().int().positive().optional(),
    /**
     * The registered repositories this floor claims
     * (design/0037-repo-floor-affinity/): a routing default for `ward task
     * open --repo NAME`, not a rule about what the floor's tasks may touch.
     * It is stored at the project rather than derived from its tasks because
     * it is a JUDGMENT about where work on a repository belongs — the one kind
     * of thing the domain model allows a container to record
     * (intent/01-concepts/00-domain-model.md, Status) — and it must answer
     * before the floor holds any task at all, which is exactly when a
     * derivation from its tasks would answer nothing. Optional, so every record
     * written before this entry stays valid unchanged.
     */
    repositories: z.array(z.string().min(1)).optional(),
    state: workStateSchema,
    openedAt: z.string().min(1),
    closedAt: z.string().min(1).optional(),
    /**
     * This floor's routine cadences (design/0113-reflection-due/): each key
     * set here overrides the workspace record's for this floor alone, and a
     * key left out inherits it. Written only by `ward reflection cadence
     * --floor` and, for the dream's size, `ward dream cadence --floor`.
     */
    cadence: cadenceSchema.optional(),
    /**
     * The floor's visual identity (design/0060-floor-identity/;
     * intent/02-subsystems/05-visual-theming.md): a color, by its name in the
     * floor palette (src/theme/palette.ts), and one emoji. Assigned by Ward
     * when the floor opens — distinct from the other open floors where the
     * palette allows — changed only through `ward project identity`, and worn
     * by the floor's host. Recorded rather than derived from the floor number
     * so the same floor looks the same on every machine and after every
     * restart, and so a human may change it. Optional so every record written
     * before this entry stays valid; `ward workspace upgrade` backfills an
     * open floor that lacks one. Last in the shape, so the lines land where
     * that backfill appends them.
     */
    color: z.enum(FLOOR_COLORS).optional(),
    emoji: z
      .string()
      .refine(isSingleEmoji, { message: "a floor's emoji is exactly one emoji" })
      .optional(),
  })
  /**
   * The reserved number belongs to the standing workspace project and to
   * nothing else (design/0041-ground-floor/): floor 0 IS the ground floor, so
   * a record claiming that number without the marker is refused outright — it
   * would give the workspace a second, unmarked ground floor that every
   * caller would then have to decide whether to believe.
   *
   * The converse — the marker on a floor ≥ 1 — is deliberately NOT refused
   * here: that is exactly the shape every workspace created by ward 0018–0040
   * carries, and a schema that rejected it would make those workspaces
   * unreadable by the very verbs that fix them (converge relocates the floor;
   * doctor names it with its remedy). A legacy standing floor is a state to
   * report, not a record to refuse.
   */
  .refine((record) => record.floor !== 0 || record.standing === true, {
    message:
      'floor 0 is reserved for the standing workspace project — a project record on floor 0 ' +
      'must carry `standing: true`',
  });
export type ProjectRecord = z.infer<typeof projectSchema>;

export function projectRecordType(dir: string): DocumentType<ProjectRecord> {
  return { name: 'project', relPath: `${dir}/project.md`, schema: projectSchema };
}

export const taskSchema = z.object({
  type: z.literal('task'),
  code: z.string().min(1),
  slug: z.string().min(1),
  state: workStateSchema,
  /**
   * The floor the task sits on — 0 for the ground floor
   * (design/0041-ground-floor/), where every task with no floor named of its
   * own now opens. Optional because a legacy bare task, opened under `tasks/`
   * before the ground floor existed, carries no floor at all and never will:
   * those records are read exactly as they were written (design/0036).
   */
  floor: z.number().int().nonnegative().optional(),
  purpose: z.string().min(1).optional(),
  /**
   * The stewardship act this task exists to carry
   * (design/0030-upgrade-self-service/): present exactly on a task **Ward
   * derived** to act on the workspace itself, absent on every task a human or
   * an agent opened. Today's one value is `upgrade`, and it is what makes "is
   * an upgrade already in flight here?" a question the RECORD answers (§16)
   * rather than a guess at a slug string — a slug is free text a human may
   * spell any way, and matching one would both miss a renamed upgrade task
   * and collide with unrelated work that happens to say "upgrade". Optional,
   * so every record written before this entry stays valid unchanged.
   *
   * `reflection` (design/0069-floor-reflection/) marks the task Ward opened to
   * carry one floor's reflection to the gated merge. A Ward from before that
   * entry rejects the value, which is why the workspace format moved with it
   * (src/store/format.ts, level 2).
   *
   * `dream` (design/0114-dream/) marks the task Ward opened to carry one
   * dream, the tidying of the floors' notes, to the gated merge. An older Ward
   * rejects the value, which is why it rides a format level (level 8).
   */
  stewardship: z.enum(['upgrade', 'reflection', 'dream']).optional(),
  /**
   * The floor a reflection task reflects on (design/0069-floor-reflection/):
   * written with `stewardship: reflection` and only with it. The task itself
   * sits on the ground floor, like all stewardship, so its own `floor` cannot
   * say which floor's work it reads; this field does, and it is what makes
   * "is a reflection of floor N already open?" a question the record answers.
   */
  reflects: z.number().int().nonnegative().optional(),
  /**
   * The one floor a dream task tidies (design/0114-dream/): written with
   * `stewardship: dream` and only with it, and only when the dream was opened
   * focused on a floor. Absent, the dream tidies every floor's notes.
   */
  focus: z.number().int().nonnegative().optional(),
  /**
   * The registered repositories this task touches
   * (design/0037-repo-floor-affinity/), recorded at open from `--repo NAME`.
   * It is what `ward worktree create` reads when no repository is named, and
   * what the floor was derived from when affinity placed the task. Not
   * derivable from the worktrees: a task records what it is FOR before any
   * worktree exists, and it may finish without ever creating one. Optional,
   * so every record written before this entry stays valid unchanged.
   */
  repositories: z.array(z.string().min(1)).optional(),
  /** The PR-link set: URLs only — review state is the forge's truth, read live. */
  prs: z.array(z.string().min(1)),
  outcome: z.enum(['delivered', 'abandoned']).optional(),
  openedAt: z.string().min(1),
  closedAt: z.string().min(1).optional(),
});
export type TaskRecord = z.infer<typeof taskSchema>;

export function taskRecordType(dir: string): DocumentType<TaskRecord> {
  return { name: 'task', relPath: `${dir}/task.md`, schema: taskSchema };
}

export const worktreeSchema = z
  .object({
    type: z.literal('worktree'),
    /** The registered repository — present exactly when the source is one. */
    repo: z.string().min(1).optional(),
    /**
     * `workspace` marks the stewardship case: a worktree of the workspace's
     * own repository, which is registered nowhere and carries no name in the
     * repository set (design/0019-stewardship-worktrees/) — absence of `repo`
     * over a fabricated name, the codebase-wide convention.
     */
    source: z.literal('workspace').optional(),
    branch: z.string().min(1),
    disposition: z.literal('deliverable'),
    /**
     * The directory of the worktree itself: workspace-relative, or absolute
     * when a repository's own command made it outside the workspace
     * (design/0065-external-checkouts-and-repo-commands/).
     */
    path: z.string().min(1),
    /**
     * The machine whose filesystem an absolute `path` names — present exactly
     * then. The record travels to every machine sharing the workspace and the
     * directory does not, so the record says where it stands rather than
     * leaving every other machine to read it as missing.
     */
    machine: z.string().min(1).optional(),
    createdAt: z.string().min(1),
  })
  .refine((record) => (record.repo === undefined) !== (record.source === undefined), {
    message: "exactly one of 'repo' and 'source: workspace' names the worktree's repository",
  })
  .refine((record) => record.path.startsWith('/') === (record.machine !== undefined), {
    message: "'machine' is recorded exactly when 'path' is absolute",
  });
export type WorktreeRecord = z.infer<typeof worktreeSchema>;

export function worktreeRecordType(
  taskDir: string,
  fileName: string,
): DocumentType<WorktreeRecord> {
  return {
    name: 'worktree',
    relPath: `${taskDir}/worktrees/${fileName}.md`,
    schema: worktreeSchema,
  };
}

/**
 * A task's brief (design/0056-worktree-context-bridge/): the seeded `brief`
 * artifact type's runtime schema, and the first artifact Ward validates. A
 * brief is a handoff that conjures and orients the agent working the task
 * (intent/01-concepts/00-domain-model.md, Briefs), so its front matter says
 * who it is for and where it came from; the body is the handoff itself.
 */
export const briefSchema = z.object({
  type: z.literal('brief'),
  /**
   * Who the brief is for: the task's full address when it was recorded
   * (design/0036-floor-addressed-tasks/). The brief lives in its task's
   * directory, so containment names the task for good; the address is what a
   * reader of the file alone can act on.
   */
  for: z.string().min(1),
  /** When this version of the brief was recorded. `ward task brief` replaces, so it moves. */
  createdAt: z.string().min(1),
  /**
   * Provenance, present exactly when a source exists: the recorded session
   * the writer declared itself as (`WARD_AGENT`). Absent for a human writer
   * or an agent that declared itself without a session id, never guessed.
   */
  session: z.string().min(1).optional(),
});
export type BriefRecord = z.infer<typeof briefSchema>;

/** A task's brief: `<task dir>/brief.md`, beside the task record. */
export function briefRecordType(taskDir: string): DocumentType<BriefRecord> {
  return { name: 'brief', relPath: `${taskDir}/brief.md`, schema: briefSchema };
}

/**
 * A hand-off (design/0067-floor-dispatch/): the record that a task was opened
 * on a floor by someone handing work to it, written in the same commit as the
 * task and its brief. It says who sent the work and when, and nothing about
 * where the work stands: whether it has been picked up, and how it ended, are
 * read from the task's sessions and the task record at the leaves
 * (intent/01-concepts/00-domain-model.md, Status). A document of its own
 * rather than fields on the task record, so a Ward from before it, which
 * rewrites a task record without the fields it does not know, cannot drop it.
 */
export const dispatchSchema = z.object({
  type: z.literal('dispatch'),
  /** The task handed over: its full address when it was sent, as a brief's `for` is. */
  task: z.string().min(1),
  /** The floor the work was handed to. */
  to: z.number().int().nonnegative(),
  /**
   * The recorded session that sent it, present exactly when the sender
   * declared one that exists here: absent for a human at a terminal, never
   * guessed.
   */
  fromSession: z.string().min(1).optional(),
  /**
   * The floor the sender is responsible for or works on, present exactly when
   * `fromSession` names a floor's own session or a session of a task on a
   * floor. Recorded beside the session because the floor is who asks where
   * its hand-offs stand, long after that one session has closed.
   */
  fromFloor: z.number().int().nonnegative().optional(),
  sentAt: z.string().min(1),
});
export type DispatchRecord = z.infer<typeof dispatchSchema>;

/** A task's hand-off: `<task dir>/dispatch.md`, beside the task record and the brief. */
export function dispatchRecordType(taskDir: string): DocumentType<DispatchRecord> {
  return { name: 'dispatch', relPath: `${taskDir}/dispatch.md`, schema: dispatchSchema };
}

/**
 * The level a session is responsible for (design/0029-launched-sessions/;
 * intent/01-concepts/00-domain-model.md — a session's scope is workspace /
 * project / task / room). Every session recorded before 0029 is a task
 * session, and workspace scope is the one 0029 launches. `project` — a floor's
 * own session (design/0051-floor-scope-sessions/) — arrived the way 0029 said
 * it would, as a new value with the verb that opens one; `room` will do the
 * same. Data, not a migration: no existing record changes when the enum grows.
 */
export const sessionScopeSchema = z.enum(['workspace', 'project', 'task']);
export type SessionScope = z.infer<typeof sessionScopeSchema>;

/**
 * The detached hosts a launch can be placed in (design/0031-detached-session-hosting/):
 * the `agent.host` values other than the foreground baseline. A new host is a
 * new value here and an implementation under src/host/. `rex`
 * (design/0124-rex-host-in-the-record/) arrived at format level 10: an older
 * Ward's enum is `tmux` alone, so a launch event naming Rex is one it cannot
 * parse.
 */
export const hostedKindSchema = z.enum(['tmux', 'rex']);
export type HostedKind = z.infer<typeof hostedKindSchema>;

/**
 * What the record keeps of a run Rex holds (design/0124-rex-host-in-the-record/),
 * on the launch event that placed it: Rex windows carry no tags, so the record
 * itself is the tag. `block` is the terminal block the run was started in, a
 * UUIDv7 Rex never reissues and keeps across its own restart; `hostId` is the
 * server's `host_id`, which also survives a restart and tells two servers on
 * one machine apart; `instanceId` is the server's `instance_id` when the run
 * was placed, which changes at every server start, so a block found under
 * another instance holds something the host brought back, not the run Ward
 * placed. Launch provenance, like `host`: whether the run is live is read from
 * Rex at read time, never stored.
 */
export const rexBindingSchema = z.object({
  block: z.string().min(1),
  hostId: z.string().min(1),
  instanceId: z.string().min(1),
});
export type RexBinding = z.infer<typeof rexBindingSchema>;

/**
 * One lifecycle event on a session (intent/01-concepts/02-sessions-and-lifecycle.md,
 * the session log): append-only entries for opened / resumed / resume-failed /
 * closed. Events are not states — the stored state stays `open | closed` — but
 * they make FAILURE a recorded fact: without a resume-failed event a session
 * whose re-attach keeps failing is indistinguishable from one that is open and
 * healthy. `attached` and `observed` (design/0031-detached-session-hosting/)
 * record a human joining a hosted run — taking part, or watching read-only —
 * so the trail says who looked, not only who started it. `task-named` and
 * `task-cleared` (design/0078-task-named-windows/) record a floor's session
 * taking up one of its floor's tasks and setting it down: appended, never
 * overwritten, so the trail says what the session worked and when.
 * `continued` (design/0084-session-move/) is written on a session as it is
 * closed because a new record at another scope carries its conversation on:
 * the episode here ended, and the event names the session that continues it.
 * `cleared` (design/0107-record-run-after-clear/) is written when the
 * conversation was cleared inside a run Ward launched: the harness began a
 * new run there, the record's `handle` moved to it, and the event keeps the
 * handle it held before, so the earlier history stays reachable.
 */
export const sessionEventSchema = z.object({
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
  at: z.string().min(1),
  /**
   * The task a `task-named` event names (design/0078-task-named-windows/):
   * its slug-qualified address (`f7t54-task-named-windows`), which names one
   * task for good — a room passes to whoever holds it next, a room and slug
   * together do not. Present on `task-named`, and on the `closed` event of a
   * floor session a task's close closed, naming that task
   * (design/0129-task-close-closes-floor-sessions/): the mark `session resume`
   * picks its conversation up by. A field every level already reads, so an
   * older Ward keeps it and only reads the session as closed.
   */
  task: z.string().min(1).optional(),
  /**
   * The session that continues this one, on a `continued` event
   * (design/0084-session-move/): its bare id, which names one record for good.
   * Present exactly on `continued`.
   */
  session: z.string().min(1).optional(),
  /**
   * The handle the session held BEFORE a clear, on a `cleared` event
   * (design/0107-record-run-after-clear/): the earlier run, whose history is
   * the conversation as it stood until the clear. The record's own `handle`
   * names the run the clear began. Present exactly on `cleared`.
   */
  handle: z.string().min(1).optional(),
  /**
   * Why it failed — on `resume-failed`, per the intent's "with its cause". A
   * `resumed` event may carry one too (design/0031-detached-session-hosting/):
   * how the previous hosted run FAILED, read from the window its host kept
   * for it before the new run replaced it ("previous run exited 3"). A run
   * that exited cleanly leaves no window (design/0070-clean-exit-closes-window/),
   * so a resume after one carries no cause.
   */
  cause: z.string().min(1).optional(),
  /**
   * The detached host this launch was placed in, on an `opened` or `resumed`
   * event (design/0031-detached-session-hosting/) — absent for a foreground
   * run, so every earlier record reads as what it was. Launch provenance, never
   * live state: where the run stands now and whether it is running are derived
   * from the host at read time. On the EVENT rather than the record because a
   * session can be opened in one place and resumed in another, and the latest
   * launch is the one whose `at` is the hosted window's epoch.
   */
  host: hostedKindSchema.optional(),
  /**
   * Where a Rex-hosted launch stands (design/0124-rex-host-in-the-record/):
   * written on the `opened` or `resumed` event that names `host: rex`, by the
   * same store write, once the run is placed. Absent on a tmux launch, whose
   * window carries its own tags, and on a Rex launch whose placement failed.
   */
  binding: rexBindingSchema.optional(),
  /**
   * Who brought the run back, on a `resumed` event: `host` when the host
   * restored the recorded run itself after its own restart, and Ward adopted
   * it rather than starting a second one (design/0121-rex-host-replanned/,
   * Adoption). Such an event carries the same block and the server's new
   * instance. Absent on every resume Ward started. Nothing writes it yet:
   * the shape is in place so the record does not widen again for adoption.
   */
  by: z.literal('host').optional(),
});
export type SessionEvent = z.infer<typeof sessionEventSchema>;

export const sessionSchema = z
  .object({
    type: z.literal('session'),
    id: z.string().min(1),
    /**
     * The scope this session works at. Optional ONLY so every record written
     * before design/0029 stays valid unchanged — those carry a `task` and
     * nothing else, which reads as `task` scope and always did. Every record
     * written from now on says its scope outright.
     */
    scope: sessionScopeSchema.optional(),
    /** The task addressed — present exactly when the scope is a task. */
    task: z.string().min(1).optional(),
    /**
     * The floor addressed — present exactly when the scope is a project
     * (design/0051-floor-scope-sessions/). The floor number, not the slug:
     * it is the project's identity, monotonic and never reused, and the one
     * every other record already addresses a floor by.
     */
    floor: z.number().int().nonnegative().optional(),
    purpose: z.string().min(1),
    workingDirectory: z.string().min(1),
    /** Free-form harness handle (which harness, which native run), when known. */
    handle: z.string().min(1).optional(),
    /**
     * The machine the session ran on (design/0038-machine-bound-sessions/):
     * the slug `src/global/machine.ts` resolves, recorded because a session
     * is bound to the computer holding its harness history while the record
     * travels to every clone of the workspace. The id spells it too
     * (`workspace-7@gcp`), but a spelling is a presentation choice and this
     * is a fact — so resume and status read the field, never a substring.
     * Optional so every record written before this entry stays valid
     * unchanged; an absent machine reads as unrecorded and is never guessed.
     */
    machine: z.string().min(1).optional(),
    /**
     * What the agent was actually STARTED with, recorded at launch
     * (design/0029-launched-sessions/) — present exactly when the resolution
     * supplied one, absent when Ward passed no flag at all. The intent's
     * session-log minimum names the model
     * (intent/01-concepts/02-sessions-and-lifecycle.md), and recording it here
     * is what keeps the workspace self-sufficient once a per-user
     * configuration layer exists: reproduction reads the session, not the
     * machine that happened to launch it (0028's IF-001, its thin half).
     */
    model: z.string().min(1).optional(),
    effort: z.string().min(1).optional(),
    /**
     * The session that started this one (design/0052-session-parent-link/):
     * the id of the session whose run opened it, captured at open from the
     * caller's declared identity and present exactly when that names a
     * session in this workspace. Recorded because it cannot be derived later —
     * where two sessions happen to be hosted says nothing about who started
     * whom. Optional so every earlier record parses unchanged, and absent for
     * a session a human opened.
     */
    parent: z.string().min(1).optional(),
    /**
     * The session this one continues (design/0084-session-move/): the bare id
     * of the record closed when this one opened to carry the same harness
     * handle at another scope. Recorded on the successor, at its open, as
     * `parent` is — the predecessor names its successor on its `continued`
     * event. Absent on every session that began a conversation of its own.
     */
    continues: z.string().min(1).optional(),
    state: z.enum(['open', 'closed']),
    /** The append-only lifecycle trail; absent on records written before 0029. */
    events: z.array(sessionEventSchema).optional(),
    openedAt: z.string().min(1),
    closedAt: z.string().min(1).optional(),
  })
  // The scope and its referent must agree — the same shape the worktree record
  // uses for `repo` vs `source: workspace`: absence of a referent, never a
  // fabricated one. A workspace-scope session addresses the workspace, which
  // is identified by location and has no code to carry.
  .refine((record) => ((record.scope ?? 'task') === 'task') === (record.task !== undefined), {
    message: "a task session names its task; a workspace session names none — 'task' must match",
  })
  .refine((record) => (record.scope === 'project') === (record.floor !== undefined), {
    message: "a project session names its floor, and only it does — 'floor' must match",
  });
export type SessionRecord = z.infer<typeof sessionSchema>;

/** The scope a record states, or the one a pre-0029 record implies by carrying a task. */
export function sessionScopeOf(record: SessionRecord): SessionScope {
  return record.scope ?? 'task';
}

/**
 * Session records live under the scope they belong to: a task's beside its
 * task record, a floor's beside its project record
 * (design/0051-floor-scope-sessions/), and a workspace-scope session's in
 * `sessions/` at the root —
 * the workspace's own level, exactly as `tasks/` holds the bare tasks that
 * elide the project level (levels are elided, not faked). `scopeDir` is the
 * empty string for the workspace itself.
 */
export function sessionRecordType(scopeDir: string, id: string): DocumentType<SessionRecord> {
  const dir = scopeDir === '' ? 'sessions' : `${scopeDir}/sessions`;
  return { name: 'session', relPath: `${dir}/${id}.md`, schema: sessionSchema };
}

/** Where a session's harness history stood, on the machine a reflection ran on. */
export const reflectionHistorySchema = z.enum(['found', 'gone', 'elsewhere', 'unlocatable']);
export type ReflectionHistory = z.infer<typeof reflectionHistorySchema>;

/**
 * One reflection of one floor (design/0069-floor-reflection/): what it
 * covered, what could not be read where it ran, and — as the body — the
 * reflecting agent's summary. Written by `ward reflection record` into the
 * reflection's stewardship worktree, so it reaches the main line only with
 * the gated merge.
 *
 * The record is also the floor's reflection cursor. A closed task listed
 * under `tasks` in a reflection on the main line has been reflected on; one
 * listed nowhere has not. There is no second copy of that fact to drift, and
 * a reflection that is never merged leaves the cursor exactly where it was.
 *
 * It holds identifiers and standings, never a transcript path and never
 * transcript text: a path names one machine's home directory, and the text is
 * the harness's to keep.
 */
export const reflectionSchema = z.object({
  type: z.literal('reflection'),
  /** The floor reflected on. */
  floor: z.number().int().nonnegative(),
  /** This floor's Nth reflection, from 1: the file's name. */
  number: z.number().int().positive(),
  /** The stewardship task that carried it, by its record directory. */
  task: z.string().min(1),
  /** The recorded session that wrote it, when the caller declared one. */
  session: z.string().min(1).optional(),
  /** The machine it ran on: every `history` below is that machine's answer. */
  machine: z.string().min(1),
  /** When the floor's previous reflection was recorded; absent on its first. */
  from: z.string().min(1).optional(),
  /** When this one was recorded. */
  through: z.string().min(1),
  /** The closed tasks covered, by record directory. Never covered again. */
  tasks: z.array(
    z.object({
      dir: z.string().min(1),
      outcome: z.enum(['delivered', 'abandoned']).optional(),
      closedAt: z.string().min(1).optional(),
    }),
  ),
  /**
   * The sessions in the interval: every covered task's, and the floor's own.
   * A session recorded here as `closed` is not offered again; one recorded
   * `open` — a floor's session still running — is, from `through` on.
   */
  sessions: z.array(
    z.object({
      id: z.string().min(1),
      state: z.enum(['open', 'closed']),
      history: reflectionHistorySchema,
    }),
  ),
  /**
   * The tasks this reflection opened to carry its lessons into the floor's
   * repositories (design/0101-reflection-repository-deliveries/), by record
   * directory, which a task keeps through closes and room reuse and which a
   * move rewrites. Absent when it named none. The repository and pull requests
   * are on the task itself, and are read from there.
   */
  deliveries: z.array(z.object({ task: z.string().min(1) })).optional(),
});
export type ReflectionRecord = z.infer<typeof reflectionSchema>;

/** A floor's reflections live beside its project record: `<project dir>/reflections/<n>.md`. */
export function reflectionRecordType(
  projectDir: string,
  number: number,
): DocumentType<ReflectionRecord> {
  return {
    name: 'reflection',
    relPath: `${projectDir}/reflections/${number}.md`,
    schema: reflectionSchema,
  };
}

/**
 * One dream (design/0114-dream/): the tidying of the floors' notes in one
 * pass, proposed on a stewardship branch. Written by `ward dream record` into
 * the dream's worktree, so it reaches the main line only with the gated
 * merge; its body is the dreaming agent's summary, which gives the reason for
 * every note it retired.
 *
 * It is no cursor of anything a reflection reads: it names no task and no
 * session, and a floor's reflections never read it. Its one reader is the
 * `dream due` finding, which asks when the last dream of every floor landed.
 */
export const dreamSchema = z.object({
  type: z.literal('dream'),
  /** The workspace's Nth dream, from 1: the file's name. */
  number: z.number().int().positive(),
  /** The stewardship task that carried it, by its record directory. */
  task: z.string().min(1),
  /** The recorded session that wrote it, when the caller declared one. */
  session: z.string().min(1).optional(),
  /**
   * The floor it was focused on, as numbered when it was recorded — absent
   * when it tidied every floor. A quotation: a later renumber leaves it.
   */
  focus: z.number().int().nonnegative().optional(),
  /** When the previous dream was recorded; absent on the first. */
  from: z.string().min(1).optional(),
  /** When this one was recorded. */
  through: z.string().min(1),
});
export type DreamRecord = z.infer<typeof dreamSchema>;

/** The workspace's dreams live on the ground floor: `projects/0-workspace/dreams/<n>.md`. */
export function dreamRecordType(groundDir: string, number: number): DocumentType<DreamRecord> {
  return { name: 'dream', relPath: `${groundDir}/dreams/${number}.md`, schema: dreamSchema };
}

export const baselinesSchema = z.object({
  type: z.literal('baselines'),
  /** One entry per installed artifact: the exact content Ward put in place. */
  artifacts: z.array(
    z.object({
      path: z.string().min(1),
      sha256: z.string().length(64),
      wardVersion: z.string().min(1),
      installedAt: z.string().min(1),
    }),
  ),
});
export type Baselines = z.infer<typeof baselinesSchema>;

/**
 * The installed-artifact baselines live under .ward/ because they are Ward's
 * bookkeeping, not the human's record: altering them breaks what divergence
 * detection means (intent/01-concepts/06-workspace-lifecycle.md, the
 * membership test), so they sit with the store mechanics no human edits.
 */
export const baselinesType: DocumentType<Baselines> = {
  name: 'baselines',
  relPath: '.ward/baselines.md',
  schema: baselinesSchema,
};

/** The artifact types Ward seeds at creation (intent/02-subsystems/00-metadata-store.md). */
export const seededArtifactTypes: Catalog['artifactTypes'] = [
  {
    name: 'brief',
    description: 'A handoff composed at one scope to conjure and orient an agent at another.',
  },
  {
    name: 'decision',
    description: 'A choice made in the course of work, recorded with its why.',
  },
  {
    name: 'note',
    description: 'A durable observation worth keeping beyond the session that made it.',
  },
];
