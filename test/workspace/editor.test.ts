// Editor windows at a scope (design/0141-edit-at-a-scope/): what a floor's,
// the ground floor's and a task's VS Code workspace file holds, written into
// the floor's view and never into a checkout; and the refresh that keeps a
// file that already exists true as worktrees are made, tasks move and close,
// and floors are renamed, renumbered and closed — while a file nobody asked
// for is never written, and a file of the human's is never touched.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { editorTint } from '../../src/theme/editor-tint.ts';
import {
  EDITOR_MARKER,
  editorFiles,
  floorScope,
  isEditorFile,
  readEditorSources,
  refreshEditorWindows,
  taskScope,
  writeEditorWindow,
} from '../../src/workspace/editor.ts';
import { staleViews } from '../../src/workspace/floor-move.ts';
import { git } from '../../src/workspace/git.ts';
import { openProject, readProjects } from '../../src/workspace/projects.ts';
import { addRepository } from '../../src/workspace/repos.ts';
import { resolveOpenTask } from '../../src/workspace/scan.ts';
import { openTask } from '../../src/workspace/tasks.ts';
import { createWorktree } from '../../src/workspace/worktrees.ts';
import { applyGitTestEnv, callWard, makeTempDir, removeDir } from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

// -- what a window holds -------------------------------------------------------------

test("a floor's window: its work, then its claimed repositories read-only, in its colour", async () => {
  await floorWithWork();
  const window = await write('floor', 1);
  expect(window.file).toBe('floors/1-alpha/1-alpha.code-workspace');
  expect(window.title).toBe('🐳 f1 alpha');
  expect(window.folders).toEqual([
    { name: 'f1t1 feature', path: join(ws, 'floors/1-alpha/f1t1-feature'), readOnly: false },
    { name: 'demo · main (read-only)', path: join(ws, 'repos/demo'), readOnly: true },
  ]);
  const file = read(window.file);
  expect(file.marker).toBe(EDITOR_MARKER);
  expect(file.document.folders).toEqual([
    { name: 'f1t1 feature', path: 'f1t1-feature' },
    { name: 'demo · main (read-only)', path: '../../repos/demo' },
  ]);
  expect(file.document.settings).toEqual({
    'window.title': `🐳 f1 alpha${vscode('separator')}${vscode('activeEditorShort')}${vscode('dirty')}`,
    'workbench.colorCustomizations': editorTint('blue'),
    'files.readonlyInclude': { [`${join(ws, 'repos/demo')}/**`]: true },
  });
  // Nothing was written into the worktree or the checkout, and the record is untouched.
  expect(git(join(ws, 'floors/1-alpha/f1t1-feature'), 'status', '--porcelain').stdout).toBe('');
  expect(git(join(ws, 'repos/demo'), 'status', '--porcelain').stdout).toBe('');
  expect(git(ws, 'status', '--porcelain').stdout).toBe('');
});

test("the ground floor's window: its work, every repository and the workspace, read-only", async () => {
  await floorWithWork();
  await openTask(ws, 'upkeep', { floor: 0 });
  await callWard(['worktree', 'create', 'f0t1', '--workspace'], ws);
  const window = await write('floor', 0);
  expect(window.title).toBe('🔧 f0 workspace');
  expect(window.folders.map((folder) => [folder.name, folder.readOnly])).toEqual([
    ['f0t1 upkeep', false],
    ['demo · main (read-only)', true],
    ['workspace (read-only)', true],
  ]);
  const { settings, folders } = read(window.file).document;
  expect(folders.at(-1)).toEqual({ name: 'workspace (read-only)', path: '../..' });
  expect(settings['workbench.colorCustomizations']).toEqual(editorTint('silver'));
  expect(settings['files.readonlyInclude']).toEqual({
    [`${join(ws, 'repos/demo')}/**`]: true,
    [`${ws}/**`]: true,
  });
  // The work beneath the root stays writable; the trees shown as folders of
  // their own, and Ward's internals, are kept out of the root's explorer.
  expect(settings['files.readonlyExclude']).toEqual({
    [`${ws}/floors/**`]: true,
    [`${ws}/worktrees/**`]: true,
  });
  expect(settings['files.exclude']).toEqual({
    floors: true,
    repos: true,
    worktrees: true,
    '.ward': true,
  });
  expect(settings['files.watcherExclude']).toEqual({
    'floors/**': true,
    'repos/**': true,
    'worktrees/**': true,
    '.ward/**': true,
  });
});

test("a task's window holds its worktrees, named by branch when it has several", async () => {
  await floorWithWork();
  await createWorktree(ws, 'f1t1', 'demo', 'second');
  const window = await write('task', 'f1t1');
  expect(window.file).toBe('floors/1-alpha/f1t1-feature.code-workspace');
  expect(window.title).toBe('🐳 f1t1 feature');
  expect(window.address).toBe('f1t1');
  expect(window.folders.map((folder) => [folder.name, folder.path])).toEqual([
    ['f1t1 feature · feature', join(ws, 'floors/1-alpha/f1t1-feature')],
    ['f1t1 feature · second', join(ws, 'floors/1-alpha/f1t1-second')],
  ]);
  expect(read(window.file).document.settings['files.readonlyInclude']).toBeUndefined();
});

test('a base theme named on this machine is written as the window theme', async () => {
  await floorWithWork();
  config({ editor: { theme: 'Gyokuro Dark' } });
  const window = await write('floor', 1);
  expect(read(window.file).document.settings['workbench.colorTheme']).toBe('Gyokuro Dark');
});

test('a worktree missing on this machine is left out, and says why', async () => {
  await floorWithWork();
  removeDir(join(ws, 'floors/1-alpha/f1t1-feature'));
  const window = await write('floor', 1);
  expect(window.folders.map((folder) => folder.name)).toEqual(['demo · main (read-only)']);
  expect(window.skipped).toEqual([
    { name: 'f1t1 feature', reason: 'the worktree is not on this machine' },
  ]);
});

test('a closed floor is refused a window, and an open task resolves to its own', async () => {
  await floorWithWork();
  await openProject(ws, 'later');
  await callWard(['project', 'close', '2'], ws);
  const closed = (await readProjects(ws)).find((project) => project.record.floor === 2);
  expect(() => floorScope(closed ?? fail())).toThrow(/floor 2 \(later\) is closed/);
  const task = await resolveOpenTask(ws, 'f1t1');
  expect(taskScope(await readProjects(ws), task).kind).toBe('task');
});

// -- whose file it is ------------------------------------------------------------------

test("a file is Ward's only by its suffix and its marker line together", async () => {
  await floorWithWork();
  const window = await write('floor', 1);
  expect(isEditorFile(join(ws, window.file))).toBe(true);
  const view = join(ws, 'floors/1-alpha');
  writeFileSync(join(view, 'mine.code-workspace'), '{"folders":[]}\n');
  writeFileSync(join(view, 'notes.txt'), `${EDITOR_MARKER}\n`);
  expect(isEditorFile(join(view, 'mine.code-workspace'))).toBe(false);
  expect(isEditorFile(join(view, 'notes.txt'))).toBe(false);
  expect(editorFiles(ws)).toEqual([window.file]);
});

// -- the refresh ---------------------------------------------------------------------

test('nothing is written where nobody asked for a window', async () => {
  await floorWithWork();
  await createWorktree(ws, 'f1t1', 'demo', 'second');
  expect(editorFiles(ws)).toEqual([]);
  expect(await refreshEditorWindows(ws)).toEqual({ written: [], removed: [] });
});

test('a new worktree joins the floor and task windows already written', async () => {
  await floorWithWork();
  await write('floor', 1);
  await write('task', 'f1t1');
  await createWorktree(ws, 'f1t1', 'demo', 'second');
  expect(names('floors/1-alpha/1-alpha.code-workspace')).toEqual([
    'f1t1 feature · feature',
    'f1t1 feature · second',
    'demo · main (read-only)',
  ]);
  expect(names('floors/1-alpha/f1t1-feature.code-workspace')).toEqual([
    'f1t1 feature · feature',
    'f1t1 feature · second',
  ]);
});

test('an unchanged window is not rewritten', async () => {
  await floorWithWork();
  const window = await write('floor', 1);
  const before = statSync(join(ws, window.file)).mtimeMs;
  await Bun.sleep(5);
  expect(await refreshEditorWindows(ws)).toEqual({ written: [], removed: [] });
  expect(statSync(join(ws, window.file)).mtimeMs).toBe(before);
});

test("closing a task takes its folder from the floor's window and removes its own", async () => {
  await floorWithWork();
  await write('floor', 1);
  await write('task', 'f1t1');
  const closed = await callWard(['task', 'close', 'f1t1', '--outcome', 'abandoned'], ws);
  expect(closed.stderr).toBe('');
  expect(closed.stdout).toContain('editor windows (editor window files: 1 rewritten, 1 removed)');
  expect(names('floors/1-alpha/1-alpha.code-workspace')).toEqual(['demo · main (read-only)']);
  expect(existsSync(join(ws, 'floors/1-alpha/f1t1-feature.code-workspace'))).toBe(false);
});

test('a renamed floor takes its windows into the new view, and the old view is retired', async () => {
  await floorWithWork();
  await write('floor', 1);
  await write('task', 'f1t1');
  const renamed = await callWard(['project', 'rename', '1', 'beta'], ws);
  expect(renamed.stderr).toBe('');
  expect(readdirSync(join(ws, 'floors')).sort()).toEqual(['0-workspace', '1-beta']);
  expect(editorFiles(ws)).toEqual([
    'floors/1-beta/1-beta.code-workspace',
    'floors/1-beta/f1t1-feature.code-workspace',
  ]);
  expect(read('floors/1-beta/1-beta.code-workspace').document.settings['window.title']).toStartWith(
    '🐳 f1 beta',
  );
  expect(names('floors/1-beta/1-beta.code-workspace')[0]).toBe('f1t1 feature');
});

test('a renumbered floor takes its windows to its new number', async () => {
  await floorWithWork();
  await write('floor', 1);
  await write('task', 'f1t1');
  const renumbered = await callWard(['project', 'renumber', '1', '40'], ws);
  expect(renumbered.stderr).toBe('');
  expect(editorFiles(ws)).toEqual([
    'floors/40-alpha/40-alpha.code-workspace',
    'floors/40-alpha/f40t1-feature.code-workspace',
  ]);
  expect(names('floors/40-alpha/40-alpha.code-workspace')[0]).toBe('f40t1 feature');
});

test("a task moved to another floor leaves its old floor's window for the new one's", async () => {
  await floorWithWork();
  await openProject(ws, 'beta', { emoji: '🌲' });
  await write('floor', 1);
  await write('floor', 2);
  await write('task', 'f1t1');
  const moved = await callWard(['task', 'move', 'f1t1', '--to', '2'], ws);
  expect(moved.stderr).toBe('');
  expect(names('floors/1-alpha/1-alpha.code-workspace')).toEqual(['demo · main (read-only)']);
  expect(names('floors/2-beta/2-beta.code-workspace')).toEqual(['f2t1 feature']);
  // The task's own window named an address that now names nothing.
  expect(editorFiles(ws)).toEqual([
    'floors/1-alpha/1-alpha.code-workspace',
    'floors/2-beta/2-beta.code-workspace',
  ]);
});

test("a closed floor's window goes with its view; a file of the human's keeps the view", async () => {
  await floorWithWork();
  await callWard(['task', 'close', 'f1t1', '--outcome', 'abandoned'], ws);
  await write('floor', 1);
  const closed = await callWard(['project', 'close', '1'], ws);
  expect(closed.stderr).toBe('');
  expect(existsSync(join(ws, 'floors/1-alpha'))).toBe(false);

  await openProject(ws, 'gamma');
  await write('floor', 2);
  writeFileSync(join(ws, 'floors/2-gamma/mine.code-workspace'), '{}\n');
  await callWard(['project', 'close', '2'], ws);
  expect(readdirSync(join(ws, 'floors/2-gamma')).sort()).toEqual([
    'AGENTS.md',
    'CLAUDE.md',
    'mine.code-workspace',
    'notes.md',
  ]);
  expect((await staleViews(ws)).map((view) => view.others)).toEqual([
    ['floors/2-gamma/mine.code-workspace'],
  ]);
});

// -- scaffolding -------------------------------------------------------------------

let scratch: string;
let ws: string;
let caseId = 0;

/** Floor 1 `alpha` (blue, 🐳) claiming `demo`, with task f1t1 and its worktree. */
async function floorWithWork(): Promise<void> {
  await openProject(ws, 'alpha', { repositories: ['demo'], emoji: '🐳' });
  await openTask(ws, 'feature', { floor: 1 });
  await createWorktree(ws, 'f1t1', 'demo');
}

async function write(kind: 'floor', floor: number): Promise<ReturnType<typeof writeEditorWindow>>;
async function write(kind: 'task', address: string): Promise<ReturnType<typeof writeEditorWindow>>;
async function write(kind: 'floor' | 'task', at: number | string) {
  const sources = await readEditorSources(ws);
  if (kind === 'floor') {
    const project = sources.projects.find((candidate) => candidate.record.floor === at);
    return writeEditorWindow(ws, floorScope(project ?? fail()), sources);
  }
  const task = await resolveOpenTask(ws, String(at));
  return writeEditorWindow(ws, taskScope(sources.projects, task), sources);
}

interface EditorFile {
  readonly marker: string;
  readonly document: {
    folders: { name: string; path: string }[];
    settings: Record<string, unknown>;
  };
}

function read(file: string): EditorFile {
  const text = readFileSync(join(ws, file), 'utf8');
  const [marker = '', ...rest] = text.split('\n');
  return { marker, document: JSON.parse(rest.join('\n')) };
}

function names(file: string): string[] {
  return read(file).document.folders.map((folder) => folder.name);
}

function config(data: Record<string, unknown>): void {
  writeFileSync(
    join(process.env.WARD_CONFIG_DIR ?? fail(), 'config.md'),
    `---\n${JSON.stringify({ type: 'ward-config', ...data })}\n---\n`,
  );
}

/** A VS Code title variable as the file spells it, `${name}`. */
function vscode(name: string): string {
  return `$\{${name}}`;
}

function fail(): never {
  throw new Error('unreachable');
}

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
});

beforeEach(async () => {
  caseId += 1;
  const configDir = join(scratch, `config-${caseId}`);
  process.env.WARD_CONFIG_DIR = configDir;
  process.env.WARD_STATE_DIR = join(scratch, `state-${caseId}`);
  await Bun.write(join(configDir, '.keep'), '');
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
  const remote = join(scratch, `remote-${caseId}.git`);
  preparedRemote(remote, { branch: 'main', files: { 'README.md': 'demo\n' } });
  await addRepository(ws, remote, 'demo');
});

afterAll(() => removeDir(scratch));
