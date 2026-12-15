// A dream (design/0114-dream/): the routine beside reflection that tidies the
// floors' notes rather than reading finished work
// (intent/01-concepts/04-reflection-and-evolution.md).
//
// Its input is the notes themselves — every open floor's `notes.md`, the
// ground floor's among them — and nothing else: no session history, no task.
// Its work is the dreaming agent's: retire a note that stopped being true,
// merge two that say one thing, move a note to the floor where it belongs, and
// otherwise make the notes cheaper to read. Ward's part is reflection's part:
// a packet that says what there is, a vehicle to propose in, and a record of
// the act, which reaches the main line only with the human's merge. The
// vehicle and the record are reflection's machinery (src/workspace/reflection.ts)
// pointed at a different set of files.
//
// One pass covers every floor by default, where a reflection covers one: a
// duplicate between two floors, or a note filed on the wrong floor, is only
// visible with both in view, and the input is small enough (a few hundred
// lines) to read whole. `--floor N` focuses a dream on one floor and the
// ground floor, for a floor that has grown faster than the rest.
//
// A dream never reads or moves a reflection cursor. It names no task and no
// session, its record lives apart from every floor's `reflections/`, and
// nothing a reflection counts reads it: a dream cannot make unreflected work
// look reflected.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { WardError } from '../errors.ts';
import { readDocument, writeDocument } from '../store/document.ts';
import { readFormat, requireFormatFor } from '../store/format.ts';
import { withStoreLock } from '../store/lock.ts';
import {
  type CadenceRule,
  type DreamCadenceRecord,
  type DreamRecord,
  dreamRecordType,
  type FloorDreamCadenceRecord,
  type ProjectRecord,
  projectRecordType,
  type WorktreeRecord,
  workspaceRecordType,
} from '../store/types.ts';
import type { CadenceChange } from './cadence.ts';
import { resolveCheckout } from './checkouts.ts';
import { carriesManifest, floorManifestPaths } from './floor-manifest.ts';
import { git, gitOrThrow } from './git.ts';
import {
  type FoundProject,
  GROUND_FLOOR_DIR,
  readProjects,
  requireGroundFloor,
  resolveProject,
} from './projects.ts';
import {
  afterRecording,
  branchProposal,
  checkedSummary,
  type ReflectionAct,
  recordedSession,
} from './reflection.ts';
import { commitRecords, type FoundTask, readTasks, resolvableAddress } from './scan.ts';
import { refuseStewardshipCopy, resolveWorkspaceMainLine } from './steward.ts';
import { openTask } from './tasks.ts';
import { createWorkspaceWorktree, readTaskWorktrees, worktreeDir } from './worktrees.ts';

// -- the cadence ------------------------------------------------------------

/**
 * One rule of the cadence: a whole number from 1, or `off`, which turns that
 * rule off — the spelling a reflection's cadence rules take
 * (design/0113-reflection-due/). Only the workspace's rules may be off; a
 * floor's size may not (design/0130-floor-size-and-brief-append/).
 */
export type DreamRule = CadenceRule;

/**
 * When the notes are due a dream: a floor's notes at or past `bytes`, or
 * `days` since the last dream of every floor while the notes have changed
 * since. Both rules off silences the finding.
 */
export interface DreamCadence {
  readonly bytes: DreamRule;
  readonly days: DreamRule;
}

/** The rule keys, in the order every listing gives them. */
export const DREAM_KEYS = ['bytes', 'days'] as const;
export type DreamKey = (typeof DREAM_KEYS)[number];

/**
 * The defaults. 16 KiB of notes is about four thousand tokens, loaded into
 * every session that stands on the floor; past it, the notes cost more to read
 * than most of them earn. Thirty days is long enough that a dream has a
 * month of appends to tidy, and short enough that a note gone untrue does not
 * mislead for a season.
 */
export const DREAM_CADENCE: DreamCadence = { bytes: 16 * 1024, days: 30 };

/**
 * The format level at which a floor may carry its own size
 * (design/0120-note-dates-and-floor-dream-size/). Below it every floor is held
 * to the workspace's size, as every Ward before it held them, so two machines
 * sharing a workspace that has not been raised say the same thing.
 */
export const FLOOR_DREAM_FORMAT_LEVEL = 9;

/** Which level of the record answered for a rule: a floor's, the workspace's, or Ward's default. */
export type DreamSource = 'floor' | 'workspace' | 'default';

/** One rule as it resolved, with the level of the record that answered. */
export interface DreamSetting {
  readonly value: DreamRule;
  readonly from: DreamSource;
}

export type ResolvedDreamCadence = Readonly<Record<DreamKey, DreamSetting>>;

/**
 * The dream's cadence over Ward's defaults, per key: the workspace record's
 * part, and — for one floor — that floor's size over it. The time rule is the
 * workspace's alone: a dream reads every floor in one pass, so when one is due
 * by time is a question about the workspace.
 *
 * A floor may raise or lower its size but never turn it off
 * (design/0130-floor-size-and-brief-append/): a floor's `off`, which a Ward before that
 * ruling could write, is read as no size of its own, so the floor is held to
 * the workspace's. `ward doctor` names such a floor (`floorsSizedOff`).
 */
export function resolveDreamCadence(
  recorded: DreamCadenceRecord | undefined,
  floor?: FloorDreamCadenceRecord,
): ResolvedDreamCadence {
  const pick = (key: DreamKey): DreamSetting => {
    const own = recorded?.[key];
    return own === undefined
      ? { value: DREAM_CADENCE[key], from: 'default' }
      : { value: own, from: 'workspace' };
  };
  const own = floor?.bytes;
  const bytes: DreamSetting =
    own === undefined || own === 'off' ? pick('bytes') : { value: own, from: 'floor' };
  return { bytes, days: pick('days') };
}

/**
 * The refusal for turning one floor's size off, naming the spelling the
 * caller used (`--bytes off`, `--off`): what a floor may do instead, and the
 * workspace-wide form that does turn the size off.
 */
export function floorSizeOffRefusal(floor: number | string, spelling: string): WardError {
  return new WardError(
    `${spelling} with --floor would turn floor ${floor}'s dream size off, and a floor may raise ` +
      'or lower the size its notes may reach but never turn it off — every session there loads ' +
      `them. Set a size: ward dream cadence --floor ${floor} --bytes N; return to the ` +
      `workspace's: ward dream cadence --floor ${floor} --bytes default; turn the size off for ` +
      'every floor: ward dream cadence --bytes off',
  );
}

/**
 * The floors whose record still turns their size off — written by a Ward
 * before a floor's `off` was refused — at a level that reads a floor's size.
 * Each is held to the workspace's size (`resolveDreamCadence`).
 */
export async function floorsSizedOff(root: string): Promise<number[]> {
  const context = await readDreamContext(root);
  if (context.level < FLOOR_DREAM_FORMAT_LEVEL) return [];
  return (await readProjects(root))
    .filter(
      (project) =>
        carriesManifest(project.record) && project.record.cadence?.dream?.bytes === 'off',
    )
    .map((project) => project.record.floor);
}

/** What every floor's resolution shares: the workspace's level and its dream part. */
export interface DreamContext {
  readonly level: number;
  readonly workspace: DreamCadenceRecord | undefined;
}

/**
 * The cadence's context at `root` — THE ONE PLACE a dream's settings are read
 * (design/0114-dream/, Settings; design/0120-note-dates-and-floor-dream-size/):
 * the dream's part of the workspace record's cadence block and the level that
 * says whether a floor's own size is read at all.
 */
export async function readDreamContext(root: string): Promise<DreamContext> {
  const recorded = readFormat(root);
  const level = recorded.state === 'level' ? recorded.level : Number.POSITIVE_INFINITY;
  const workspace = (await readDocument(root, workspaceRecordType)).data.cadence?.dream;
  return { level, workspace };
}

/**
 * The size one floor's notes are held to: its own, when the workspace is at
 * the level that reads one, else the workspace's, else Ward's default.
 */
export function floorDreamLimit(context: DreamContext, record: ProjectRecord): DreamSetting {
  const own = context.level >= FLOOR_DREAM_FORMAT_LEVEL ? record.cadence?.dream : undefined;
  return resolveDreamCadence(context.workspace, own).bytes;
}

export interface DreamCadenceReport {
  /** `workspace` — the workspace's part; `floor` — one floor's size. */
  readonly scope: 'workspace' | 'floor';
  readonly floor?: number;
  /** `shown` — nothing was asked to change; `changed` — committed; `unchanged` — it already said this. */
  readonly outcome: 'shown' | 'changed' | 'unchanged';
  /** What this level of the record holds, after the verb: a floor's holds `bytes` at most. */
  readonly recorded: DreamCadenceRecord;
  /** The cadence as it resolves at this level: a floor's size over the workspace's, and the workspace's clock. */
  readonly effective: ResolvedDreamCadence;
  /** Both rules resolve to off: the notes (of this floor) are never said to be due a dream. */
  readonly off: boolean;
}

/**
 * `ward dream cadence [--floor FLOOR] [--bytes V] [--days V] [--off]`: show the
 * dream cadence, or change it on the workspace record — or, with a floor, that
 * floor's size on its record — and commit: the reflection cadence's verb
 * (design/0113-reflection-due/), for the dream's part of the same block.
 * Nothing asked is a read; a part whose keys all end up dropped is removed.
 * A floor carries no clock: `days` with a floor is refused, naming the
 * workspace's setting. A floor may raise or lower its size but never turn it
 * off (design/0130-floor-size-and-brief-append/): `off` with a floor is refused.
 */
export async function setDreamCadence(
  root: string,
  request: Partial<Record<DreamKey, CadenceChange>>,
  floor?: number,
): Promise<DreamCadenceReport> {
  if (floor !== undefined && request.days !== undefined) {
    throw new WardError(
      "the time since the last dream is one clock for the whole workspace, never a floor's — " +
        'set it without --floor: ward dream cadence --days N|off|default',
    );
  }
  if (floor !== undefined && request.bytes === 'off') {
    throw floorSizeOffRefusal(floor, '--bytes off');
  }
  const asked = DREAM_KEYS.filter((key) => request[key] !== undefined);
  const describe = (
    outcome: DreamCadenceReport['outcome'],
    context: DreamContext,
    workspace: DreamCadenceRecord,
    own?: FloorDreamCadenceRecord,
  ): DreamCadenceReport => {
    const effective = resolveDreamCadence(
      workspace,
      context.level >= FLOOR_DREAM_FORMAT_LEVEL ? own : undefined,
    );
    return {
      scope: floor === undefined ? 'workspace' : 'floor',
      ...(floor === undefined ? {} : { floor }),
      outcome,
      recorded: own ?? workspace,
      effective,
      off: effective.bytes.value === 'off' && effective.days.value === 'off',
    };
  };
  const apply = <T extends DreamCadenceRecord>(before: T): T => {
    const after: { bytes?: CadenceRule; days?: CadenceRule } = {};
    for (const key of DREAM_KEYS) {
      const change = request[key];
      const value = change === undefined ? before[key] : change === 'default' ? undefined : change;
      if (value !== undefined) after[key] = value;
    }
    return after as T;
  };
  const said = (after: DreamCadenceRecord) => {
    const parts = DREAM_KEYS.flatMap((key) =>
      after[key] === undefined
        ? []
        : [after[key] === 'off' ? `${key} off` : `${after[key]} ${key}`],
    );
    return parts.length === 0 ? 'inherited' : parts.join(', ');
  };
  if (floor === undefined) {
    if (asked.length === 0) {
      const context = await readDreamContext(root);
      return describe('shown', context, context.workspace ?? {});
    }
    return withStoreLock(root, 'dream cadence', async () => {
      const context = await readDreamContext(root);
      const document = await readDocument(root, workspaceRecordType);
      const before = document.data.cadence?.dream ?? {};
      const after = apply(before);
      if (DREAM_KEYS.every((key) => before[key] === after[key])) {
        return describe('unchanged', context, after);
      }
      const { dream: _old, ...others } = document.data.cadence ?? {};
      const cadence = { ...others, ...(Object.keys(after).length === 0 ? {} : { dream: after }) };
      const { cadence: _dropped, ...rest } = document.data;
      const data = { ...rest, ...(Object.keys(cadence).length === 0 ? {} : { cadence }) };
      requireFormatFor(root, 'workspace', data);
      await writeDocument(root, workspaceRecordType, { data, body: document.body });
      commitRecords(
        root,
        `Set the workspace's dream cadence: ${said(after)}`,
        workspaceRecordType.relPath,
      );
      return describe('changed', context, after);
    });
  }
  if (asked.length === 0) {
    const context = await readDreamContext(root);
    const project = await resolveProject(root, floor);
    return describe('shown', context, context.workspace ?? {}, project.record.cadence?.dream ?? {});
  }
  return withStoreLock(root, `dream cadence ${floor}`, async () => {
    const context = await readDreamContext(root);
    const project = await resolveProject(root, floor);
    if (!carriesManifest(project.record)) {
      throw new WardError(
        `floor ${floor} is closed — it carries no notes and is never due a dream, so it has no ` +
          'size to set; see: ward project list',
      );
    }
    const type = projectRecordType(project.dir);
    const document = await readDocument(root, type);
    const before: FloorDreamCadenceRecord = document.data.cadence?.dream ?? {};
    const after = apply(before);
    const workspace = context.workspace ?? {};
    if (before.bytes === after.bytes) return describe('unchanged', context, workspace, after);
    const { dream: _old, ...others } = document.data.cadence ?? {};
    const cadence = { ...others, ...(after.bytes === undefined ? {} : { dream: after }) };
    const { cadence: _dropped, ...rest } = document.data;
    const data = { ...rest, ...(Object.keys(cadence).length === 0 ? {} : { cadence }) };
    // Below level 9 the floor's size is a shape the workspace does not
    // describe: refused here with the upgrade as the remedy, nothing written.
    requireFormatFor(root, 'project', data);
    await writeDocument(root, type, { data, body: document.body });
    commitRecords(root, `Set the dream size of floor ${floor}: ${said(after)}`, type.relPath);
    return describe('changed', context, workspace, after);
  });
}

// -- reading the dreams ------------------------------------------------------

export interface FoundDream {
  /** Workspace-relative path of the record. */
  readonly path: string;
  readonly record: DreamRecord;
}

/** The workspace's dream records in `tree`, oldest first. */
export async function readDreams(tree: string): Promise<FoundDream[]> {
  const dir = join(tree, GROUND_FLOOR_DIR, 'dreams');
  if (!existsSync(dir)) return [];
  const numbers = readdirSync(dir)
    .filter((name) => /^[1-9]\d*\.md$/.test(name))
    .map((name) => Number(name.slice(0, -3)))
    .sort((a, b) => a - b);
  const found: FoundDream[] = [];
  for (const number of numbers) {
    const type = dreamRecordType(GROUND_FLOOR_DIR, number);
    found.push({ path: type.relPath, record: (await readDocument(tree, type)).data });
  }
  return found;
}

/** An open dream, with its workspace worktree when it has one. */
export interface OpenDream {
  readonly task: FoundTask;
  readonly worktree?: WorktreeRecord;
}

/**
 * The open dream, if there is one — found by the marker Ward wrote on its task
 * (`stewardship: dream`), never by its slug. One at a time: two dreams open at
 * once would each rewrite the same files.
 */
export async function findOpenDream(
  root: string,
  tasks?: readonly FoundTask[],
): Promise<OpenDream | undefined> {
  for (const task of tasks ?? (await readTasks(root))) {
    if (task.record.state === 'closed' || task.record.stewardship !== 'dream') continue;
    const worktree = (await readTaskWorktrees(root, task.dir)).find(
      (record) => record.source === 'workspace',
    );
    return { task, ...(worktree === undefined ? {} : { worktree }) };
  }
  return undefined;
}

/**
 * The floors a dream covers: every floor that carries notes, or — focused —
 * that floor and the ground floor, where what holds across the workspace goes.
 * A closed floor carries no notes and is never covered.
 */
async function coveredFloors(root: string, focus: number | undefined): Promise<FoundProject[]> {
  const projects = (await readProjects(root)).filter((project) => carriesManifest(project.record));
  if (focus === undefined) return projects;
  if (!projects.some((project) => project.record.floor === focus)) {
    const exists = (await readProjects(root)).some((project) => project.record.floor === focus);
    throw new WardError(
      exists
        ? `floor ${focus} is closed and carries no notes — nothing for a dream to tidy there`
        : `no project on floor ${focus} — see: ward project list`,
    );
  }
  return projects.filter((project) => project.record.floor === focus || isGround(project));
}

function isGround(project: FoundProject): boolean {
  return project.dir === GROUND_FLOOR_DIR;
}

/** The files a dream may change on its branch: the covered floors' notes. */
function editablePaths(floors: readonly FoundProject[]): string[] {
  return floors.map((project) => floorManifestPaths(project.dir).notes);
}

// -- the packet -------------------------------------------------------------

/** One floor's notes, as the packet measures them. */
export interface DreamNotes {
  readonly floor: number;
  readonly slug: string;
  /** Workspace-relative path of the notes. */
  readonly path: string;
  /** Present on the ground floor: what holds across the workspace belongs here. */
  readonly ground?: true;
  /** Present when the file is not there at all (a floor whose manifest was never established). */
  readonly missing?: true;
  readonly bytes: number;
  readonly lines: number;
  /** Bullets: one note each, the notes' unit. */
  readonly notes: number;
  /** Bullets that open with a date (`- YYYY-MM-DD`), and the oldest and newest such date. */
  readonly dated: number;
  readonly oldest?: string;
  readonly newest?: string;
  /**
   * The size this floor's notes are held to, and the level of the record that
   * set it: the floor's own, the workspace's, or Ward's default
   * (design/0120-note-dates-and-floor-dream-size/).
   */
  readonly limit: DreamSetting;
  /** At or past that size: what the `dream due` finding warns at. */
  readonly over: boolean;
  /**
   * The repositories the floor claims, each with its canonical checkout on
   * this machine when it has one: where a note about one may be checked,
   * read-only, against what the code says now.
   */
  readonly repositories: readonly { readonly name: string; readonly checkout?: string }[];
}

export interface DreamPacket {
  /** The floor the packet is focused on — absent when it covers every floor. */
  readonly focus?: number;
  /** The workspace's last dream in the tree read — absent before the first. */
  readonly since?: {
    readonly number: number;
    readonly through: string;
    readonly path: string;
    readonly focus?: number;
  };
  /**
   * The open dream, when one is. Its worktree's copy is then what the packet
   * measures: the notes as the dream has them so far.
   */
  readonly vehicle?: {
    readonly task: string;
    readonly focus?: number;
    readonly branch?: string;
    readonly path?: string;
  };
  /** The files a dream with this focus may change on its branch. */
  readonly editable: readonly string[];
  readonly floors: readonly DreamNotes[];
  readonly total: { readonly files: number; readonly bytes: number; readonly notes: number };
  /** The workspace's cadence: the size a floor with none of its own is held to, and the clock. */
  readonly cadence: DreamCadence;
}

/**
 * What there is to tidy. Read-only and model-free. With a dream open, its
 * focus is the packet's unless another is asked for, and the notes are
 * measured in its worktree's copy.
 */
export async function dreamPacket(root: string, focusInput?: number): Promise<DreamPacket> {
  const vehicle = await findOpenDream(root);
  const focus = focusInput ?? vehicle?.task.record.focus;
  const copy =
    vehicle?.worktree !== undefined && existsSync(worktreeDir(root, vehicle.worktree))
      ? worktreeDir(root, vehicle.worktree)
      : undefined;
  const tree = copy ?? root;
  const context = await readDreamContext(root);
  const resolved = resolveDreamCadence(context.workspace);
  const cadence = { bytes: resolved.bytes.value, days: resolved.days.value };
  const floors = await coveredFloors(root, focus);
  const measured = floors.map((project) =>
    measureNotes(root, tree, project, floorDreamLimit(context, project.record)),
  );
  const last = (await readDreams(tree)).at(-1);
  return {
    ...(focus === undefined ? {} : { focus }),
    ...(last === undefined
      ? {}
      : {
          since: {
            number: last.record.number,
            through: last.record.through,
            path: last.path,
            ...(last.record.focus === undefined ? {} : { focus: last.record.focus }),
          },
        }),
    ...(vehicle === undefined
      ? {}
      : {
          vehicle: {
            task: await resolvableAddress(root, vehicle.task),
            ...(vehicle.task.record.focus === undefined
              ? {}
              : { focus: vehicle.task.record.focus }),
            ...(vehicle.worktree === undefined
              ? {}
              : { branch: vehicle.worktree.branch, path: vehicle.worktree.path }),
          },
        }),
    editable: editablePaths(floors),
    floors: measured,
    total: {
      files: measured.filter((notes) => notes.missing === undefined).length,
      bytes: measured.reduce((sum, notes) => sum + notes.bytes, 0),
      notes: measured.reduce((sum, notes) => sum + notes.notes, 0),
    },
    cadence,
  };
}

const DATED = /^- (\d{4}-\d{2}-\d{2})\b/;

function measureNotes(
  root: string,
  tree: string,
  project: FoundProject,
  limit: DreamSetting,
): DreamNotes {
  const path = floorManifestPaths(project.dir).notes;
  const facts = {
    floor: project.record.floor,
    slug: project.record.slug,
    path,
    ...(isGround(project) ? { ground: true as const } : {}),
  };
  const repositories = (project.record.repositories ?? []).map((name) => {
    const checkout = resolveCheckout(root, name).path;
    return checkout === undefined || !existsSync(checkout) ? { name } : { name, checkout };
  });
  let text: string;
  try {
    text = readFileSync(join(tree, path), 'utf8');
  } catch {
    return {
      ...facts,
      missing: true,
      bytes: 0,
      lines: 0,
      notes: 0,
      dated: 0,
      limit,
      over: false,
      repositories,
    };
  }
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const bullets = lines.filter((line) => line.startsWith('- '));
  const dates = bullets
    .map((line) => DATED.exec(line)?.[1])
    .filter((date): date is string => date !== undefined)
    .sort();
  const bytes = Buffer.byteLength(text, 'utf8');
  const oldest = dates[0];
  const newest = dates.at(-1);
  return {
    ...facts,
    bytes,
    lines: lines.length,
    notes: bullets.length,
    dated: dates.length,
    ...(oldest === undefined || newest === undefined ? {} : { oldest, newest }),
    limit,
    over: limit.value !== 'off' && bytes >= limit.value,
    repositories,
  };
}

// -- the vehicle ------------------------------------------------------------

export interface DreamOpenReport {
  readonly outcome: 'opened' | 'reused';
  /** The floor it is focused on — absent when it covers every floor. */
  readonly focus?: number;
  /** The stewardship task's address. */
  readonly task: string;
  readonly branch: string;
  /** Workspace-relative path of the stewardship worktree. */
  readonly path: string;
  /** The files the dreaming agent may change in the worktree, workspace-relative. */
  readonly editable: readonly string[];
  readonly remaining: readonly ReflectionAct[];
}

/**
 * Build the vehicle for a dream: a task on the ground floor marked as a dream
 * (and with the floor it focuses on, when it does), and a worktree of the
 * workspace's own repository cut from the main line. Convergent: with a dream
 * already open it re-establishes the worktree if it is missing and reports the
 * same vehicle — and refuses a focus other than the open one's, since one
 * branch cannot be two proposals.
 */
export async function openDream(root: string, focus?: number): Promise<DreamOpenReport> {
  refuseStewardshipCopy(root);
  const existing = await findOpenDream(root);
  if (existing !== undefined && focus !== existing.task.record.focus) {
    const address = await resolvableAddress(root, existing.task);
    const held = existing.task.record.focus;
    throw new WardError(
      `a dream is already open (task ${address}, ` +
        `${held === undefined ? 'every floor' : `focused on floor ${held}`}) — one dream at a ` +
        `time: record and land it, or close it (ward task close ${address} --outcome ` +
        `abandoned), then open ${focus === undefined ? 'one of every floor' : `one on floor ${focus}`}`,
    );
  }
  const floors = await coveredFloors(root, focus);
  const task =
    existing?.task ??
    (await openTask(root, focus === undefined ? 'dream' : `dream-floor-${focus}`, {
      floor: await requireGroundFloor(root),
      purpose:
        focus === undefined
          ? "Tidy every floor's notes"
          : `Tidy floor ${focus}'s notes, and the ground floor's`,
      stewardship: 'dream',
      ...(focus === undefined ? {} : { focus }),
    }));
  const address = await resolvableAddress(root, task);
  const { record: worktree } = await createWorkspaceWorktree(
    root,
    address,
    existing?.worktree?.branch,
  );
  const editable = editablePaths(floors);
  const packet = `ward dream packet${focus === undefined ? '' : ` --floor ${focus}`}`;
  return {
    outcome: existing === undefined ? 'opened' : 'reused',
    ...(focus === undefined ? {} : { focus }),
    task: address,
    branch: worktree.branch,
    path: worktree.path,
    editable,
    remaining: [
      {
        step: 'read',
        detail: "every covered floor's notes, with their sizes and ages",
        command: packet,
      },
      {
        step: 'tidy',
        detail:
          `edit the notes in ${worktree.path}: retire what is no longer true, merge duplicates, ` +
          'move a note to the floor it belongs on, and make the rest cheaper to read — a note ' +
          "may be checked, read-only, against the code in a repository's canonical checkout",
      },
      {
        step: 'record',
        detail:
          'hand Ward the summary, with the reason for each note retired; it writes the record ' +
          'and commits the branch',
        command: 'ward dream record FILE',
      },
    ],
  };
}

// -- recording --------------------------------------------------------------

export interface DreamRecordReport {
  /** This workspace's Nth dream. */
  readonly number: number;
  /** As a reflection's (design/0098-reflection-revision/): `recorded`, `replaced`, `revised`, `unchanged`. */
  readonly outcome: 'recorded' | 'replaced' | 'revised' | 'unchanged';
  readonly focus?: number;
  readonly task: string;
  readonly branch: string;
  /** The record's path, relative to the workspace (and to the worktree). */
  readonly path: string;
  /** The commit on the stewardship branch (short). */
  readonly commit: string;
  /** The notes files the branch changes. */
  readonly changed: readonly string[];
  /**
   * What the covered notes come to on the main line where the branch was cut,
   * and on the branch now: what the tidying saved, or cost.
   */
  readonly notes: {
    readonly before: { readonly bytes: number; readonly notes: number };
    readonly after: { readonly bytes: number; readonly notes: number };
  };
  readonly remaining: readonly ReflectionAct[];
}

/**
 * Record the open dream on its branch: the dream record and the agent's
 * changes to the notes, in one commit. Recording again with a summary
 * replaces the record under the same number; with none it revises — the
 * record stays as written and the notes' changes since are committed beside
 * it — exactly as a reflection's recording does, through the same checks:
 * a change outside the covered notes refuses the record before anything is
 * written, and the summary is bounded.
 */
export async function recordDream(
  root: string,
  summaryInput: string | undefined,
  declared: string | undefined,
  now: Date = new Date(),
): Promise<DreamRecordReport> {
  refuseStewardshipCopy(root);
  const summary = summaryInput === undefined ? undefined : checkedSummary(summaryInput, 'dream');
  const session = declared === undefined ? undefined : await recordedSession(root, declared);

  return withStoreLock(root, 'dream record', async () => {
    const vehicle = await findOpenDream(root);
    if (vehicle === undefined) {
      throw new WardError('no dream is open — open one first: ward dream open');
    }
    const address = await resolvableAddress(root, vehicle.task);
    const worktree = vehicle.worktree;
    if (worktree === undefined || !existsSync(worktreeDir(root, worktree))) {
      throw new WardError(
        `the dream task ${address} has no worktree on disk — re-establish it: ward dream open` +
          (vehicle.task.record.focus === undefined ? '' : ` --floor ${vehicle.task.record.focus}`),
      );
    }
    const copy = worktreeDir(root, worktree);
    const focus = vehicle.task.record.focus;
    const dreams = await readDreams(copy);
    const own = dreams.find((found) => found.record.task === vehicle.task.dir);
    if (summary === undefined && own === undefined) {
      throw new WardError(
        'the dream has not been recorded yet — the first recording needs the summary: ' +
          'ward dream record FILE',
      );
    }
    const previous = dreams.filter((found) => found !== own).at(-1);
    const number = own?.record.number ?? (previous?.record.number ?? 0) + 1;
    const type = dreamRecordType(GROUND_FLOOR_DIR, number);
    const editable = editablePaths(await coveredFloors(copy, focus));
    const { changed, dirty } = branchProposal(root, worktree, type.relPath, editable, 'dream');
    const facts = {
      number,
      ...(focus === undefined ? {} : { focus }),
      task: address,
      branch: worktree.branch,
      path: type.relPath,
      changed,
      notes: {
        before: measureAt(
          copy,
          editable,
          gitOrThrow(copy, 'merge-base', resolveWorkspaceMainLine(root), 'HEAD').stdout.trim(),
        ),
        after: measureAt(copy, editable),
      },
      remaining: afterRecording(worktree, address, editable, {
        revise: 'ward dream record',
        declined: 'the notes stay as they are',
      }),
    };
    const commit = () => gitOrThrow(copy, 'rev-parse', '--short', 'HEAD').stdout.trim();

    if (summary === undefined) {
      // The revision: the record stands as written, and only the notes move.
      if (dirty.length > 0) commitRecords(copy, `Revise dream ${number}`, ...dirty);
      return { ...facts, outcome: dirty.length === 0 ? 'unchanged' : 'revised', commit: commit() };
    }

    const record: DreamRecord = {
      type: 'dream',
      number,
      task: vehicle.task.dir,
      ...(session === undefined ? {} : { session }),
      ...(focus === undefined ? {} : { focus }),
      ...(previous === undefined ? {} : { from: previous.record.through }),
      through: now.toISOString(),
    };
    await writeDocument(copy, type, { data: record, body: summary });
    commitRecords(
      copy,
      `Dream ${number}${focus === undefined ? '' : ` (floor ${focus})`}`,
      type.relPath,
      ...dirty,
    );
    return {
      ...facts,
      outcome: own === undefined ? 'recorded' : 'replaced',
      commit: commit(),
    };
  });
}

/**
 * The covered notes' bytes and bullets, as the worktree has them now, or —
 * given `base`, the commit the branch was cut from — as they stood there.
 */
function measureAt(
  copy: string,
  paths: readonly string[],
  base?: string,
): { bytes: number; notes: number } {
  let bytes = 0;
  let notes = 0;
  for (const path of paths) {
    let text: string | undefined;
    if (base === undefined) {
      try {
        text = readFileSync(join(copy, path), 'utf8');
      } catch {
        text = undefined;
      }
    } else {
      const shown = git(copy, 'show', `${base}:${path}`);
      text = shown.exitCode === 0 ? shown.stdout : undefined;
    }
    if (text === undefined) continue;
    bytes += Buffer.byteLength(text, 'utf8');
    notes += text.split('\n').filter((line) => line.startsWith('- ')).length;
  }
  return { bytes, notes };
}

// -- dream due --------------------------------------------------------------

export interface DreamDue {
  /**
   * The floors whose notes are at or past the size each is held to, largest
   * first, with that size and where it was set.
   */
  readonly over: readonly {
    readonly floor: number;
    readonly bytes: number;
    readonly limit: number;
    readonly from: DreamSource;
  }[];
  /** Days since the last dream of every floor (or since the workspace began), when past the cadence. */
  readonly days?: number;
  /** The last dream of every floor on the main line — absent before the first. */
  readonly since?: string;
  readonly command: string;
}

/**
 * Whether the notes are due a dream, read from the record at `root`: a floor's
 * notes past the size it is held to (its own, else the workspace's), or the
 * cadence's days since the last dream that covered every floor while some
 * floor's notes have changed since. A focused dream
 * tidies one floor and does not reset the clock; the size rule is measured on
 * the notes as they are, so it clears as soon as a dream that shrank them
 * lands. Silent while a dream is open (the branch is the reminder) and when
 * the clock and every floor's size are off.
 */
export async function dreamDue(
  root: string,
  now: Date = new Date(),
): Promise<DreamDue | undefined> {
  const context = await readDreamContext(root);
  const cadence = resolveDreamCadence(context.workspace);
  const floors = await coveredFloors(root, undefined);
  const limits = floors.map((project) => floorDreamLimit(context, project.record));
  if (cadence.days.value === 'off' && limits.every((limit) => limit.value === 'off')) {
    return undefined;
  }
  if ((await findOpenDream(root)) !== undefined) return undefined;
  const over = floors
    .map((project, index) => measureNotes(root, root, project, limits[index] ?? cadence.bytes))
    .flatMap((notes) =>
      notes.over && notes.limit.value !== 'off'
        ? [
            {
              floor: notes.floor,
              bytes: notes.bytes,
              limit: notes.limit.value,
              from: notes.limit.from,
            },
          ]
        : [],
    )
    .sort((a, b) => b.bytes - a.bytes);
  const clock = cadence.days.value;
  const whole = (await readDreams(root)).filter((found) => found.record.focus === undefined).at(-1);
  const since =
    whole?.record.through ?? (await readDocument(root, workspaceRecordType)).data.createdAt;
  const days = Math.floor((now.getTime() - Date.parse(since)) / 86_400_000);
  const stale =
    clock !== 'off' &&
    days >= clock &&
    notesChangedSince(
      root,
      since,
      whole?.path,
      floors.map((project) => floorManifestPaths(project.dir).notes),
    );
  if (over.length === 0 && !stale) return undefined;
  const command =
    !stale && over.length === 1 ? `ward dream open --floor ${over[0]?.floor}` : 'ward dream open';
  return {
    over,
    ...(stale ? { days } : {}),
    ...(whole === undefined ? {} : { since: whole.record.through }),
    command,
  };
}

/**
 * Whether any of `paths` changed on the main line after the last dream of
 * every floor landed (`landed`, its record's path) — read along the first
 * parents, so the dream's own merge, which brought the record and its
 * tidying, is where the count starts and not a change after it. Before the
 * first dream, after `since`, the workspace's start.
 */
function notesChangedSince(
  root: string,
  since: string,
  landed: string | undefined,
  paths: readonly string[],
): boolean {
  if (paths.length === 0) return false;
  const merge =
    landed === undefined
      ? ''
      : git(root, 'log', '--first-parent', '-1', '--format=%H', '--', landed).stdout.trim();
  const log =
    merge === ''
      ? git(root, 'log', '-1', '--format=%H', `--since=${since}`, '--', ...paths)
      : git(root, 'log', '--first-parent', '-1', '--format=%H', `${merge}..HEAD`, '--', ...paths);
  if (log.exitCode !== 0) {
    // No history to ask (an untracked workspace): the files' own times answer.
    return paths.some((path) => {
      try {
        return statSync(join(root, path)).mtimeMs > Date.parse(since);
      } catch {
        return false;
      }
    });
  }
  return log.stdout.trim() !== '';
}
