// `ward edit [FLOOR|ADDRESS]` (design/0141-edit-at-a-scope/) as a caller
// sees it: the file written and named, then this machine's editor command run
// on it — a stub `code` on a private PATH here, which records what it was
// handed — or, for a declared agent and under `--no-open`, nothing run at all.
// A command that cannot be found or that fails is refused after the file is
// written; a task with no worktree, a closed floor and a bare room for an
// agent are refused before anything is.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { editShape } from '../../src/cli/schema.ts';
import { openProject } from '../../src/workspace/projects.ts';
import { addRepository } from '../../src/workspace/repos.ts';
import { openTask } from '../../src/workspace/tasks.ts';
import { createWorktree } from '../../src/workspace/worktrees.ts';
import { applyGitTestEnv, callWardEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

test('a floor by number: the file is written, then the editor is handed it', async () => {
  const result = await edit(['1']);
  expect(result.stderr).toBe('');
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toBe(
    'wrote floors/1-alpha/1-alpha.code-workspace (2 folders)\nopened with code\n',
  );
  expect(launched()).toEqual([[join(ws, 'floors/1-alpha/1-alpha.code-workspace')]]);
});

test('a floor by slug, a task by address, and a task from the worktree it is standing in', async () => {
  expect((await edit(['alpha'])).exitCode).toBe(0);
  const task = await edit(['f1t1']);
  expect(task.stdout).toBe(
    'wrote floors/1-alpha/f1t1-feature.code-workspace (1 folder)\nopened with code\n',
  );
  const here = await edit([], {}, join(ws, 'floors/1-alpha/f1t1-feature'));
  expect(here.stderr).toBe('');
  expect(here.stdout).toStartWith('task f1t1 — from the working directory\nwrote floors/1-alpha/');
  expect(launched().map((argv) => argv.at(-1))).toEqual([
    join(ws, 'floors/1-alpha/1-alpha.code-workspace'),
    join(ws, 'floors/1-alpha/f1t1-feature.code-workspace'),
    join(ws, 'floors/1-alpha/f1t1-feature.code-workspace'),
  ]);
});

test('the editor command is this machine’s: its leading words, then the file', async () => {
  config({ editor: { command: ['code', '--new-window'] } });
  const result = await edit(['0']);
  expect(result.stdout).toEndWith('opened with code --new-window\n');
  expect(launched()).toEqual([
    ['--new-window', join(ws, 'floors/0-workspace/0-workspace.code-workspace')],
  ]);
});

test('a declared agent, and --no-open, are given the file and no window', async () => {
  const agent = await edit(['f1t1'], { WARD_AGENT: 'workspace-1@test' });
  expect(agent.stderr).toBe('');
  expect(agent.stdout).toBe(
    'wrote floors/1-alpha/f1t1-feature.code-workspace (1 folder)\n' +
      'no window opened for a declared agent — the file is above\n',
  );
  const quiet = await edit(['1', '--no-open']);
  expect(quiet.stdout).toBe('wrote floors/1-alpha/1-alpha.code-workspace (2 folders)\n');
  expect(launched()).toEqual([]);
});

test('--json is the documented shape, with the command run, or none for an agent', async () => {
  const opened = await edit(['1', '--json']);
  expect(opened.stderr).toBe('');
  const report = editShape.parse(JSON.parse(opened.stdout));
  expect(report).toMatchObject({
    scope: 'floor',
    floor: 1,
    file: 'floors/1-alpha/1-alpha.code-workspace',
    path: join(ws, 'floors/1-alpha/1-alpha.code-workspace'),
    title: '🐳 f1 alpha',
    color: 'blue',
    skipped: [],
    launched: ['code', join(ws, 'floors/1-alpha/1-alpha.code-workspace')],
  });
  expect(report.folders.map((folder) => folder.readOnly)).toEqual([false, true]);
  const agent = await edit(['f1t1', '--json'], { WARD_AGENT: 'workspace-1@test' });
  const quiet = editShape.parse(JSON.parse(agent.stdout));
  expect(quiet).toMatchObject({ scope: 'task', floor: 1, address: 'f1t1' });
  expect(quiet.launched).toBeUndefined();
});

test('no editor on PATH, or one that fails, is refused after the file is written', async () => {
  const missing = await edit(['1'], { PATH: '/nonexistent' });
  expect(missing.exitCode).toBe(1);
  expect(missing.stdout).toBe('');
  expect(missing.stderr).toBe(
    `error: wrote ${join(ws, 'floors/1-alpha/1-alpha.code-workspace')}, but 'code' is not on ` +
      'PATH to open it — open the file in your editor, or name the command that does: ' +
      `editor.command in ${join(configDir, 'config.md')}\n`,
  );
  expect(existsSync(join(ws, 'floors/1-alpha/1-alpha.code-workspace'))).toBe(true);
  stub('failing', 'echo "cannot open" >&2\nexit 3');
  config({ editor: { command: ['failing'] } });
  const failed = await edit(['1']);
  expect(failed.exitCode).toBe(1);
  expect(failed.stderr).toStartWith('error: wrote ');
  expect(failed.stderr).toContain('but failing exited 3: cannot open');
});

test('refusals before anything is written: no worktree, a closed floor, a bare room for an agent', async () => {
  await openTask(ws, 'bare', { floor: 1 });
  const none = await edit(['f1t2']);
  expect(none.stderr).toBe(
    'error: f1t2 has no worktree for a window to hold — make one: ward worktree create f1t2, ' +
      'or open its floor: ward edit 1\n',
  );
  await openProject(ws, 'later');
  await callWardEnv(['project', 'close', '2'], ws, { NO_COLOR: '1' });
  const closed = await edit(['2']);
  expect(closed.stderr).toStartWith('error: floor 2 (later) is closed');
  const bare = await edit(['t1'], { WARD_AGENT: 'workspace-1@test' });
  expect(bare.stderr).toStartWith('error: t1 is a bare room');
  const agentHere = await edit([], { WARD_AGENT: 'workspace-1@test' });
  expect(agentHere.stderr).toStartWith('error: no task given — a declared agent passes scope');
  expect(existsSync(join(ws, 'floors/1-alpha/f1t2-bare.code-workspace'))).toBe(false);
  expect(launched()).toEqual([]);
});

// -- scaffolding -------------------------------------------------------------------

let scratch: string;
let ws: string;
let bin: string;
let configDir: string;
let log: string;
let caseId = 0;

function edit(argv: string[], env: Record<string, string> = {}, cwd = ws) {
  return callWardEnv(['edit', ...argv], cwd, {
    NO_COLOR: '1',
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    WARD_CONFIG_DIR: configDir,
    ...env,
  });
}

/** Each run of the stub `code`: the arguments it was handed. */
function launched(): string[][] {
  if (!existsSync(log)) return [];
  return readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
}

function stub(name: string, body: string): void {
  const path = join(bin, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

function config(data: Record<string, unknown>): void {
  writeFileSync(
    join(configDir, 'config.md'),
    `---\n${JSON.stringify({ type: 'ward-config', ...data })}\n---\n`,
  );
}

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
});

beforeEach(async () => {
  caseId += 1;
  bin = join(scratch, `bin-${caseId}`);
  configDir = join(scratch, `config-${caseId}`);
  log = join(scratch, `launched-${caseId}.jsonl`);
  mkdirSync(bin, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  // The stand-in editor: one JSON line per run, its arguments.
  stub(
    'code',
    `printf '[' >> '${log}'; sep=''\nfor a in "$@"; do printf '%s"%s"' "$sep" "$a" >> '${log}'; sep=','; done\nprintf ']\\n' >> '${log}'`,
  );
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
  const remote = join(scratch, `remote-${caseId}.git`);
  preparedRemote(remote, { branch: 'main', files: { 'README.md': 'demo\n' } });
  await addRepository(ws, remote, 'demo');
  await openProject(ws, 'alpha', { repositories: ['demo'], emoji: '🐳' });
  await openTask(ws, 'feature', { floor: 1 });
  await createWorktree(ws, 'f1t1', 'demo');
});

afterAll(() => removeDir(scratch));
