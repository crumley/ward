// A close refuses while a process runs in a worktree it would remove
// (design/0126-close-refuses-running-process/), against this machine's real
// process table: a process standing in the worktree, or naming it on its
// command line, refuses the close with nothing changed; once it ends the
// close goes through; the caller standing there is left standing and said;
// and a table that cannot be read is said and does not block.
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { GROUND_FLOOR } from '../../src/workspace/projects.ts';
import { addRepository } from '../../src/workspace/repos.ts';
import { resolveOpenTask } from '../../src/workspace/scan.ts';
import { openSession, readSessions } from '../../src/workspace/sessions.ts';
import { closeTask, openTask } from '../../src/workspace/tasks.ts';
import { createWorktree } from '../../src/workspace/worktrees.ts';
import { applyGitTestEnv, callWard, makeTempDir, removeDir } from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

test.each([
  ['standing in the worktree', (dir: string) => start('exec sleep 30', dir)],
  // `; :` keeps sh from exec'ing sleep in its place, which would drop the path.
  ['naming it on its command line', (dir: string) => start('sleep 30; :', scratch, `${dir}/x`)],
])('a process %s refuses the close, which changes nothing', async (_, launch) => {
  const proc = await launch(wtDir);

  const refusal = closeTask(ws, 't1', 'abandoned');
  expect(refusal).rejects.toThrow(`pid ${proc.pid}`);
  await refusal.catch((error: Error) => {
    expect(error.message).toContain(`cannot close f0t1: a process is running in a worktree`);
    expect(error.message).toContain(`(in ${wtPath}, by `);
    expect(error.message).toContain('nothing was changed');
  });
  const task = await resolveOpenTask(ws, 't1');
  expect(task.record.state).toBe('active');
  expect((await readSessions(ws, task.dir)).map((s) => s.state)).toEqual(['open']);
  expect(existsSync(wtDir)).toBe(true);

  proc.kill();
  await proc.exited;
  const report = await closeTask(ws, 't1', 'abandoned');
  expect(report.steps).toContainEqual({
    step: 'processes',
    detail: 'none running in the worktrees',
  });
  expect(existsSync(wtDir)).toBe(false);
});

test('the CLI refusal: stderr names the process, exit 1, and no document', async () => {
  const proc = await start('exec sleep 30', wtDir);
  const result = await callWard(['task', 'close', 'f0t1', '--outcome', 'abandoned', '--json'], ws);
  expect(result.stderr).toContain(`cannot close f0t1: a process is running in a worktree`);
  expect(result.stderr).toContain(`pid ${proc.pid}  `);
  expect(result.stderr).toContain(`(in ${wtPath}, by working directory)`);
  expect(result.stdout).toBe('');
  expect(result.exitCode).toBe(1);
});

test("the caller's own process standing in the worktree is left standing, and said", async () => {
  const before = process.cwd();
  process.chdir(wtDir);
  try {
    const report = await closeTask(ws, 't1', 'abandoned');
    const step = report.steps.find((s) => s.step === 'processes');
    expect(step?.detail).toContain(`own caller (pid ${process.pid} `);
  } finally {
    process.chdir(before);
  }
  expect(existsSync(wtDir)).toBe(false);
});

test('a process table that cannot be read is said, and the close proceeds', async () => {
  await start('exec sleep 30', wtDir);
  const saved = { lsof: process.env.WARD_LSOF, proc: process.env.WARD_PROC_ROOT };
  process.env.WARD_LSOF = join(scratch, 'no-lsof');
  process.env.WARD_PROC_ROOT = join(scratch, 'no-proc');
  try {
    const report = await closeTask(ws, 't1', 'abandoned');
    const step = report.steps.find((s) => s.step === 'processes');
    expect(step?.detail).toStartWith('could not check for running processes — ');
  } finally {
    restore('WARD_LSOF', saved.lsof);
    restore('WARD_PROC_ROOT', saved.proc);
  }
  expect(existsSync(wtDir)).toBe(false);
});

test('a task with no worktree has nothing to check', async () => {
  await openTask(ws, 'bare', { floor: GROUND_FLOOR });
  const report = await closeTask(ws, 't2', 'abandoned');
  expect(report.steps.map((s) => s.step)).not.toContain('processes');
});

// -- setup ----------------------------------------------------------------
// Each case gets a fresh workspace whose task f0t1 has one worktree of the
// registered repository `demo` and one open session.

let scratch: string;
let ws: string;
let wtPath: string;
let wtDir: string;
let caseId = 0;
const started: Bun.Subprocess[] = [];

/**
 * Start a shell running `script` in `cwd`, and return once it has run its
 * first command: a marker it touches says its working directory and command
 * line are the ones the table will read, with no sleep to guess at.
 */
async function start(script: string, cwd: string, ...extra: string[]): Promise<Bun.Subprocess> {
  const marker = join(scratch, `ready-${caseId}-${started.length}`);
  const argv = ['sh', '-c', `touch "$0"; ${script}`, marker, ...extra];
  const proc = Bun.spawn(argv, { cwd, stdout: 'ignore', stderr: 'ignore' });
  started.push(proc);
  for (let waited = 0; !existsSync(marker); waited += 10) {
    if (waited > 10_000) throw new Error(`${argv.join(' ')} never started`);
    await Bun.sleep(10);
  }
  return proc;
}

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
});

beforeEach(async () => {
  caseId += 1;
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
  const remote = join(scratch, `remote-${caseId}.git`);
  preparedRemote(remote, { branch: 'main', files: { 'README.md': 'demo\n' } });
  await addRepository(ws, remote, 'demo');
  await openTask(ws, 'feature', { floor: GROUND_FLOOR });
  const { record } = await createWorktree(ws, 't1', 'demo');
  wtPath = record.path;
  wtDir = join(ws, record.path);
  await openSession(ws, 't1', 'work', {});
});

afterEach(async () => {
  for (const proc of started.splice(0)) {
    proc.kill();
    await proc.exited;
  }
});

afterAll(() => {
  removeDir(scratch);
});
