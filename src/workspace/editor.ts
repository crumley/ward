// An editor window at a scope (design/0141-edit-at-a-scope/;
// intent/02-subsystems/07-human-shell.md, "An editor opens at a scope"): the
// VS Code workspace file `ward edit` writes for a floor or a task, and the
// refresh that keeps an existing one true as the work changes.
//
// The file is DERIVED: every folder and every setting in it is read off the
// record and this machine's checkouts at the moment it is written, so it is
// never a second home for a fact. It stands in the floor's view
// (`floors/<N>-<slug>/`, untracked, design/0057-context-from-root/) — never
// inside a worktree or a canonical checkout, where a settings file would be a
// change to the repository (intent/02-subsystems/05-visual-theming.md).
//
// A file is Ward's by two marks together: its name ends `.code-workspace` and
// its first line is MARKER. The name says which scope it is for —
// `<N>-<slug>.code-workspace` for the floor whose view it stands in,
// `f<N>t<R>-<slug>.code-workspace` for a task — so the refresh can tell what
// each file was written for without anything recorded about it.
import { existsSync, lstatSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { WardError } from '../errors.ts';
import { readConfig } from '../global/config.ts';
import type { RepositoryRecord } from '../store/types.ts';
import { editorTint } from '../theme/editor-tint.ts';
import { type FloorColor, isFloorColor } from '../theme/palette.ts';
import { taskAddress, taskFloor, taskRoom } from './address.ts';
import { resolveCheckout } from './checkouts.ts';
import { carriesView, floorViewDir } from './floor-views.ts';
import { FLOORS_DIR, LEGACY_WORKTREES_DIR } from './layout.ts';
import { type FoundProject, GROUND_FLOOR, readProjects, renumberedFloors } from './projects.ts';
import { listRepositories } from './repos.ts';
import { type FoundTask, readTasks } from './scan.ts';
import { readTaskWorktrees, worktreeDir, worktreePlacement } from './worktrees.ts';

/** The first line of every file Ward writes here: what marks it as Ward's to rewrite. */
export const EDITOR_MARKER =
  '// Written by Ward (ward edit). Ward rewrites this file as the work changes: edits here are replaced.';

export const EDITOR_SUFFIX = '.code-workspace';

/** What a window is opened on: a floor, or one task on it. */
export type EditScope =
  | { readonly kind: 'floor'; readonly project: FoundProject }
  | { readonly kind: 'task'; readonly project: FoundProject; readonly task: FoundTask };

/** One folder of a window. */
export interface EditorFolder {
  readonly name: string;
  /** Absolute. */
  readonly path: string;
  /** Shown read-only: a canonical checkout, or the workspace itself. */
  readonly readOnly: boolean;
}

/** A folder the window would hold but cannot on this machine, and why. */
export interface SkippedFolder {
  readonly name: string;
  readonly reason: string;
}

/** A window, as written. */
export interface EditorWindow {
  readonly scope: 'floor' | 'task';
  readonly floor: number;
  /** The task's address, for a task's window. */
  readonly address?: string;
  /** Workspace-relative path of the file. */
  readonly file: string;
  readonly title: string;
  readonly color?: FloorColor;
  readonly folders: readonly EditorFolder[];
  readonly skipped: readonly SkippedFolder[];
}

/** Everything a window is derived from, read once for a refresh of many. */
export interface EditorSources {
  readonly projects: readonly FoundProject[];
  readonly tasks: readonly FoundTask[];
  readonly repositories: readonly RepositoryRecord[];
  /** `editor.theme` from this machine's config: the base theme, when one is set. */
  readonly theme?: string;
}

export async function readEditorSources(root: string): Promise<EditorSources> {
  const theme = (await readConfig()).editor.theme;
  return {
    projects: await readProjects(root),
    tasks: await readTasks(root),
    repositories: await listRepositories(root),
    ...(theme === undefined ? {} : { theme }),
  };
}

/** The file a scope's window is written to, workspace-relative. */
export function editorFilePath(scope: EditScope): string {
  const view = floorViewDir(scope.project.dir);
  if (scope.kind === 'floor') return `${view}/${basename(scope.project.dir)}${EDITOR_SUFFIX}`;
  return `${view}/${taskAddress(scope.task)}-${scope.task.record.slug}${EDITOR_SUFFIX}`;
}

/**
 * What a scope's window holds, read now:
 *
 * - **a floor** — its open tasks' worktrees, in room order, then the
 *   repositories it claims at their canonical checkouts, read-only;
 * - **the ground floor** — its own worktrees, then every registered
 *   repository, read-only, then the workspace root, read-only (its record is
 *   changed only through Ward, and its upkeep happens in worktrees);
 * - **a task** — that task's worktrees.
 */
export async function editorWindow(
  root: string,
  scope: EditScope,
  sources: EditorSources,
): Promise<EditorWindow> {
  const { project } = scope;
  const floor = project.record.floor;
  const folders: EditorFolder[] = [];
  const skipped: SkippedFolder[] = [];
  const tasks =
    scope.kind === 'task'
      ? [scope.task]
      : sources.tasks
          .filter((task) => task.record.state !== 'closed' && onProject(task, project))
          .sort((a, b) => (taskRoom(a) ?? 0) - (taskRoom(b) ?? 0));
  for (const task of tasks) {
    const placed = await taskFolders(root, task);
    folders.push(...placed.folders);
    skipped.push(...placed.skipped);
  }
  if (scope.kind === 'floor') {
    const names =
      floor === GROUND_FLOOR
        ? sources.repositories.map((repository) => repository.name)
        : (project.record.repositories ?? []);
    for (const name of names) {
      const repository = sources.repositories.find((candidate) => candidate.name === name);
      const label = `${name} · ${repository?.mainLine ?? 'main line'} (read-only)`;
      const checkout = resolveCheckout(root, name);
      if (checkout.path === undefined || !existsSync(checkout.path)) {
        skipped.push({ name: label, reason: 'its canonical checkout is not on this machine' });
        continue;
      }
      folders.push({ name: label, path: checkout.path, readOnly: true });
    }
    if (floor === GROUND_FLOOR) {
      folders.push({ name: 'workspace (read-only)', path: root, readOnly: true });
    }
  }
  const color = isFloorColor(project.record.color ?? '') ? project.record.color : undefined;
  const emoji = project.record.emoji === undefined ? '' : `${project.record.emoji} `;
  const title =
    scope.kind === 'floor'
      ? `${emoji}f${floor} ${project.record.slug}`
      : `${emoji}${taskAddress(scope.task)} ${scope.task.record.slug}`;
  return {
    scope: scope.kind,
    floor,
    ...(scope.kind === 'task' ? { address: taskAddress(scope.task) } : {}),
    file: editorFilePath(scope),
    title,
    ...(color === undefined ? {} : { color }),
    folders,
    skipped,
  };
}

/**
 * A task's worktrees as folders, each named by address and slug (and by its
 * branch where the task has several). A worktree is reached at its placement
 * under the floor's view — the directory itself, or the link onto one that a
 * repository's command made outside the workspace — so the window's path
 * passes the floor's manifest as every other path to the work does.
 */
async function taskFolders(
  root: string,
  task: FoundTask,
): Promise<{ folders: EditorFolder[]; skipped: SkippedFolder[] }> {
  const records = await readTaskWorktrees(root, task.dir);
  const label = `${taskAddress(task)} ${task.record.slug}`;
  const folders: EditorFolder[] = [];
  const skipped: SkippedFolder[] = [];
  for (const record of records) {
    const name = records.length > 1 ? `${label} · ${record.branch}` : label;
    const placement = join(root, worktreePlacement(task, record.branch));
    const actual = worktreeDir(root, record);
    if (existsOrLinked(placement) && existsSync(placement)) {
      folders.push({ name, path: placement, readOnly: false });
    } else if (existsSync(actual)) {
      folders.push({ name, path: actual, readOnly: false });
    } else {
      const where = record.machine === undefined ? '' : ` (made on ${record.machine})`;
      skipped.push({ name, reason: `the worktree is not on this machine${where}` });
    }
  }
  return { folders, skipped };
}

/** The VS Code workspace file for a window: the marker, then the document. */
export function renderEditorFile(root: string, window: EditorWindow, theme?: string): string {
  const fileDir = dirname(join(root, window.file));
  const at = (path: string) => {
    const rel = relative(fileDir, path);
    return rel === '' ? '.' : within(path, root) ? rel : path;
  };
  const settings: Record<string, unknown> = {
    'window.title': `${window.title}${vscodeVariable('separator')}${vscodeVariable('activeEditorShort')}${vscodeVariable('dirty')}`,
  };
  if (theme !== undefined) settings['workbench.colorTheme'] = theme;
  if (window.color !== undefined) {
    settings['workbench.colorCustomizations'] = editorTint(window.color);
  }
  const readOnly = window.folders.filter((folder) => folder.readOnly);
  if (readOnly.length > 0) {
    settings['files.readonlyInclude'] = Object.fromEntries(
      readOnly.map((folder) => [`${folder.path}/**`, true]),
    );
  }
  if (readOnly.some((folder) => folder.path === root)) {
    // The workspace root is read-only and holds the floors' views, the
    // canonical checkouts and Ward's internals: the work beneath it stays
    // writable, and the trees the window already shows as folders of their
    // own (or that are Ward's alone) are kept out of its explorer, its search
    // and its file watcher.
    settings['files.readonlyExclude'] = {
      [`${root}/${FLOORS_DIR}/**`]: true,
      [`${root}/${LEGACY_WORKTREES_DIR}/**`]: true,
    };
    const hidden = [FLOORS_DIR, 'repos', LEGACY_WORKTREES_DIR, '.ward'];
    settings['files.exclude'] = Object.fromEntries(hidden.map((dir) => [dir, true]));
    settings['files.watcherExclude'] = Object.fromEntries(hidden.map((dir) => [`${dir}/**`, true]));
  }
  const document = {
    folders: window.folders.map((folder) => ({ name: folder.name, path: at(folder.path) })),
    settings,
  };
  return `${EDITOR_MARKER}\n${JSON.stringify(document, null, 2)}\n`;
}

/** Write a scope's window to its file in the floor's view. */
export async function writeEditorWindow(
  root: string,
  scope: EditScope,
  sources: EditorSources,
): Promise<EditorWindow> {
  const window = await editorWindow(root, scope, sources);
  await writeFile(join(root, window.file), renderEditorFile(root, window, sources.theme));
  return window;
}

/**
 * Whether the file at `path` is one Ward wrote for a window: the suffix and
 * the marker line, both. Anything else in a view is the human's.
 */
export function isEditorFile(path: string): boolean {
  if (!path.endsWith(EDITOR_SUFFIX)) return false;
  try {
    if (!lstatSync(path).isFile()) return false;
    return readFileSync(path, 'utf8').startsWith(`${EDITOR_MARKER}\n`);
  } catch {
    return false;
  }
}

/** What a refresh did, workspace-relative. */
export interface EditorRefresh {
  /** Files whose contents changed. */
  readonly written: readonly string[];
  readonly removed: readonly string[];
}

/**
 * Rewrite every window file Ward has written, wherever the record now puts
 * its scope; remove the ones whose scope is gone. Run where Ward lays out a
 * floor's working places — a worktree made, a task moved or closed, a floor
 * renamed or renumbered, convergence, restore — so an open window gains and
 * loses folders as the work does. Only files that already exist are touched:
 * a window nobody asked for is never written.
 *
 * - A floor's file follows its floor by number (through a renumber, by the
 *   number the floor left), and goes when the floor is closed or gone.
 * - A task's file follows its task by floor, room and slug, and goes when
 *   the task closes or moves to another floor (its old address names nothing).
 *
 * Never throws: a window is a convenience, and no verb that refreshes one
 * may fail over it (§20). A file that cannot be read or written is left as
 * it was.
 */
export async function refreshEditorWindows(root: string): Promise<EditorRefresh> {
  const found = editorFiles(root);
  if (found.length === 0) return { written: [], removed: [] };
  const written: string[] = [];
  const removed: string[] = [];
  const seen = new Set<string>();
  let sources: EditorSources;
  try {
    sources = await readEditorSources(root);
  } catch {
    return { written, removed };
  }
  const renumbered = renumberedFloors(sources.projects);
  const floorOf = (n: number) => renumbered.get(n) ?? n;
  const open = sources.projects.filter(carriesView);
  for (const file of found) {
    try {
      const scope = scopeOfFile(basename(file), open, sources.tasks, floorOf);
      if (scope === undefined) {
        unlinkSync(join(root, file));
        removed.push(file);
        continue;
      }
      const target = editorFilePath(scope);
      if (!seen.has(target)) {
        seen.add(target);
        // Unchanged bytes are left alone: an editor watching the file reloads
        // the window on every write.
        const window = await editorWindow(root, scope, sources);
        const text = renderEditorFile(root, window, sources.theme);
        if (readOrUndefined(join(root, target)) !== text) {
          await writeFile(join(root, target), text);
          written.push(target);
        }
      }
      if (target !== file) {
        unlinkSync(join(root, file));
        removed.push(file);
      }
    } catch {
      // Left as it was: see above.
    }
  }
  return { written, removed };
}

/** One line saying what a refresh did, for a verb's step report. */
export function editorRefreshDetail(refresh: EditorRefresh): string {
  const parts = [
    ...(refresh.written.length === 0 ? [] : [`${refresh.written.length} rewritten`]),
    ...(refresh.removed.length === 0 ? [] : [`${refresh.removed.length} removed`]),
  ];
  return `editor window files: ${parts.join(', ')}`;
}

/** Every window file Ward wrote under `floors/`, workspace-relative, in a stable order. */
export function editorFiles(root: string): string[] {
  const base = join(root, FLOORS_DIR);
  if (!existsSync(base)) return [];
  const files: string[] = [];
  for (const view of readdirSync(base).sort()) {
    const dir = join(base, view);
    let entries: string[];
    try {
      if (!lstatSync(dir).isDirectory()) continue;
      entries = readdirSync(dir).sort();
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (isEditorFile(join(dir, entry))) files.push(`${FLOORS_DIR}/${view}/${entry}`);
    }
  }
  return files;
}

const FLOOR_FILE = /^(\d+)-[a-z0-9-]+\.code-workspace$/;
const TASK_FILE = /^f(\d+)t(\d+)-([a-z0-9-]+)\.code-workspace$/;

/** The scope a file's name says it was written for, as the record stands now. */
function scopeOfFile(
  name: string,
  open: readonly FoundProject[],
  tasks: readonly FoundTask[],
  floorOf: (n: number) => number,
): EditScope | undefined {
  const asTask = TASK_FILE.exec(name);
  if (asTask !== null) {
    const floor = floorOf(Number(asTask[1]));
    const room = Number(asTask[2]);
    const project = open.find((candidate) => candidate.record.floor === floor);
    const task = tasks.find(
      (candidate) =>
        candidate.record.state !== 'closed' &&
        taskFloor(candidate) === floor &&
        taskRoom(candidate) === room &&
        candidate.record.slug === asTask[3],
    );
    return project === undefined || task === undefined
      ? undefined
      : { kind: 'task', project, task };
  }
  const asFloor = FLOOR_FILE.exec(name);
  if (asFloor === null) return undefined;
  const floor = floorOf(Number(asFloor[1]));
  const project = open.find((candidate) => candidate.record.floor === floor);
  return project === undefined ? undefined : { kind: 'floor', project };
}

/**
 * The scope a task's window is for, or a refusal naming what to do instead.
 * A legacy bare task has no floor and so no view to stand the file in.
 */
export function taskScope(projects: readonly FoundProject[], task: FoundTask): EditScope {
  const floor = taskFloor(task);
  const project = projects.find((candidate) => candidate.record.floor === floor);
  if (floor === undefined || project === undefined) {
    throw new WardError(
      `${taskAddress(task)} is a legacy bare task, which has no floor and so no floor view to ` +
        'hold its window — move it to a floor first: ward task move ADDRESS --to FLOOR',
    );
  }
  return { kind: 'task', project, task };
}

/**
 * The scope a floor's window is for, or a refusal: a closed floor's view is
 * retired, and its window with it.
 */
export function floorScope(project: FoundProject): EditScope {
  if (!carriesView(project)) {
    throw new WardError(
      `floor ${project.record.floor} (${project.record.slug}) is closed — its view is retired, ` +
        'and a window on it would hold nothing (see: ward project list)',
    );
  }
  return { kind: 'floor', project };
}

function onProject(task: FoundTask, project: FoundProject): boolean {
  return task.dir.startsWith(`${project.dir}/tasks/`);
}

function readOrUndefined(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

function existsOrLinked(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function within(path: string, root: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** A VS Code `window.title` variable, `${name}`, spelled without a template placeholder. */
function vscodeVariable(name: string): string {
  return `$\{${name}}`;
}
