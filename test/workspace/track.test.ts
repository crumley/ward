// A worktree on a branch origin already holds (design/0140-worktree-on-remote-branch/):
// `--track` places it at origin's tip and tracks it; without the flag a name
// origin holds is refused rather than shadowed by a fresh branch; a local
// branch of the name is moved forward only when that loses nothing; and the
// result reads, rebases and closes like any other worktree, origin's branch
// left where it stands. Remotes are local bare repositories — no network.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitOrThrow } from '../../src/workspace/git.ts';
import { GROUND_FLOOR } from '../../src/workspace/projects.ts';
import { addRepository, checkoutPath, refreshRepositories } from '../../src/workspace/repos.ts';
import { resolveOpenTask } from '../../src/workspace/scan.ts';
import { closeTask, openTask } from '../../src/workspace/tasks.ts';
import {
  createWorktree,
  rebaseTaskWorktrees,
  worktreeStatuses,
} from '../../src/workspace/worktrees.ts';
import { applyGitTestEnv, callWard, makeTempDir, removeDir } from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

test('--track stands at origin tip, tracks it, and is recorded like any worktree', async () => {
  const tip = pushBranch('bot/bump', 'bump.txt');
  const { record, tracking } = await createWorktree(ws, 't1', 'demo', 'bot/bump', {
    track: true,
  });
  expect(tracking).toBe('origin/bot/bump');
  expect(record).toEqual({
    type: 'worktree',
    repo: 'demo',
    branch: 'bot/bump',
    disposition: 'deliverable',
    path: 'floors/0-workspace/f0t1-bot-bump',
    createdAt: record.createdAt,
  });
  const wt = join(ws, record.path);
  expect(rev(wt, 'HEAD')).toBe(tip);
  expect(existsSync(join(wt, 'bump.txt'))).toBe(true);
  expect(upstreamOf(wt)).toBe('origin/bot/bump');
  // Freshness reads it as any other worktree: current, then behind main.
  expect((await statuses()).map((s) => s.freshness)).toEqual(['current']);
  commitToMain('advance.txt');
  await refreshRepositories(ws, 'demo');
  expect((await statuses()).map((s) => s.detail)).toEqual(['behind origin/main by 1 commit']);
});

test('rebasing a tracked branch says to push with a lease, and pushes nothing', async () => {
  const tip = pushBranch('bot/bump', 'bump.txt');
  const { record } = await createWorktree(ws, 't1', 'demo', 'bot/bump', { track: true });
  commitToMain('advance.txt');
  const { reports } = await rebaseTaskWorktrees(ws, 'f0t1');
  expect(reports.map((r) => r.outcome)).toEqual(['rebased']);
  expect(reports[0]?.detail).toContain('origin/bot/bump differs');
  expect(reports[0]?.detail).toContain('push with: git push --force-with-lease');
  expect(remoteTip('bot/bump')).toBe(tip);
  expect(upstreamOf(join(ws, record.path))).toBe('origin/bot/bump');
});

test('without --track, a name origin holds is refused, naming --track', async () => {
  pushBranch('bot/bump', 'bump.txt');
  const attempt = createWorktree(ws, 't1', 'demo', 'bot/bump');
  expect(attempt).rejects.toThrow(/origin already has a branch 'bot\/bump'/);
  expect(attempt).rejects.toThrow(/rerun with --track/);
  await attempt.catch(() => undefined);
  expect(nothingMade()).toBe(true);
});

test('a name nobody holds is cut fresh from main as before, and --track refuses it', async () => {
  const attempt = createWorktree(ws, 't1', 'demo', 'nowhere', { track: true });
  expect(attempt).rejects.toThrow(/--track: origin has no branch 'nowhere'/);
  await attempt.catch(() => undefined);
  expect(nothingMade()).toBe(true);
  const { record, tracking } = await createWorktree(ws, 't1', 'demo', 'nowhere');
  expect(tracking).toBeUndefined();
  const wt = join(ws, record.path);
  expect(rev(wt, 'HEAD')).toBe(rev(checkoutPath(ws, 'demo'), 'origin/main'));
  // Ward sets no upstream on a fresh branch (git's own autoSetupMerge may).
  expect(git(wt, 'rev-parse', '--abbrev-ref', '@{upstream}').stdout.trim()).not.toBe(
    'origin/nowhere',
  );
});

test.each([
  ['level with origin', 0],
  ['behind origin', 1],
])('a local branch %s is moved to origin tip and tracked', async (_, behind) => {
  const canonical = checkoutPath(ws, 'demo');
  const first = pushBranch('shared', 'one.txt');
  gitOrThrow(canonical, 'fetch', 'origin');
  gitOrThrow(canonical, 'branch', 'shared', first);
  const tip = behind === 0 ? first : pushBranch('shared', 'two.txt');
  // Without --track the local branch is refused, and the refusal names --track.
  expect(createWorktree(ws, 't1', 'demo', 'shared')).rejects.toThrow(/rerun with --track/);
  const { record } = await createWorktree(ws, 't1', 'demo', 'shared', { track: true });
  expect(rev(join(ws, record.path), 'HEAD')).toBe(tip);
  expect(upstreamOf(join(ws, record.path))).toBe('origin/shared');
});

test('a local branch holding commits origin lacks is refused and left untouched', async () => {
  const canonical = checkoutPath(ws, 'demo');
  pushBranch('shared', 'one.txt');
  gitOrThrow(canonical, 'fetch', 'origin');
  // Diverged: a commit of its own on main, which origin's branch lacks.
  const own = gitOrThrow(canonical, 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'mine');
  gitOrThrow(canonical, 'branch', 'shared', own.stdout.trim());
  const before = rev(canonical, 'refs/heads/shared');
  const attempt = createWorktree(ws, 't1', 'demo', 'shared', { track: true });
  expect(attempt).rejects.toThrow(/holds commits origin\/shared lacks/);
  expect(attempt).rejects.toThrow(/branch -D shared/);
  await attempt.catch(() => undefined);
  expect(rev(canonical, 'refs/heads/shared')).toBe(before);
  expect(nothingMade()).toBe(true);
});

test('a branch checked out in another worktree is refused, naming where', async () => {
  pushBranch('shared', 'one.txt');
  await createWorktree(ws, 't1', 'demo', 'shared', { track: true });
  await openTask(ws, 'second', { floor: GROUND_FLOOR });
  const attempt = createWorktree(ws, 'f0t2', 'demo', 'shared', { track: true });
  expect(attempt).rejects.toThrow(/already checked out at floors\/0-workspace\/f0t1-shared/);
  await attempt.catch(() => undefined);
});

test('closing the task removes the worktree and leaves origin branch where it stands', async () => {
  const tip = pushBranch('bot/bump', 'bump.txt');
  const { record } = await createWorktree(ws, 't1', 'demo', 'bot/bump', { track: true });
  await closeTask(ws, 'f0t1', 'abandoned');
  expect(existsSync(join(ws, record.path))).toBe(false);
  expect(remoteTip('bot/bump')).toBe(tip);
});

test("a repository's create command is given origin's branch as {base}, and checked", async () => {
  const tip = pushBranch('bot/bump', 'bump.txt');
  const seen = join(scratch, `seen-${caseId}`);
  configure([
    script(`printf '%s\\n' "$@" > "${seen}"\ngit worktree add -q -b "$1" "$2" "$3"`),
    '{branch}',
    '{path}',
    '{base}',
  ]);
  const { record } = await createWorktree(ws, 't1', 'demo', 'bot/bump', { track: true });
  expect((await Bun.file(seen).text()).split('\n')[2]).toBe('origin/bot/bump');
  expect(rev(join(ws, record.path), 'HEAD')).toBe(tip);
  expect(upstreamOf(join(ws, record.path))).toBe('origin/bot/bump');
});

test('a create command that ignores {base} is caught, and nothing is recorded', async () => {
  pushBranch('bot/bump', 'bump.txt');
  configure([
    script('git worktree add -q -b "$1" "$2" origin/main'),
    '{branch}',
    '{path}',
    '{base}',
  ]);
  const attempt = createWorktree(ws, 't1', 'demo', 'bot/bump', { track: true });
  expect(attempt).rejects.toThrow(/not at origin\/bot\/bump/);
  await attempt.catch(() => undefined);
  expect(recordsMade()).toEqual([]);
});

test('the verb says the worktree tracks origin, and refuses --track with --workspace', async () => {
  pushBranch('bot/bump', 'bump.txt');
  const made = await callWard(
    ['worktree', 'create', 'f0t1', '--repo', 'demo', '--branch', 'bot/bump', '--track'],
    ws,
  );
  expect(made.stderr).toBe('');
  expect(made.exitCode).toBe(0);
  expect(made.stdout).toContain("at origin/bot/bump's tip, tracking it");
  const refused = await callWard(['worktree', 'create', 'f0t1', '--workspace', '--track'], ws);
  expect(refused.stderr).toContain("--track places a worktree on a registered repository's");
  expect(refused.exitCode).not.toBe(0);
});

// -- setup ----------------------------------------------------------------
// A fresh workspace per case with one registered repository `demo` (bare
// remote, branch `main`) and one ground-floor task t1 with no worktree yet.
// Branches reach origin through a staging clone, as a contributor or a bot
// would push them.

let scratch: string;
let remote: string;
let ws: string;
let configDir: string;
let caseId = 0;

function rev(dir: string, ref: string): string {
  return gitOrThrow(dir, 'rev-parse', ref).stdout.trim();
}

function remoteTip(branch: string): string {
  return rev(remote, `refs/heads/${branch}`);
}

function upstreamOf(dir: string): string {
  return gitOrThrow(dir, 'rev-parse', '--abbrev-ref', '@{upstream}').stdout.trim();
}

function stage(): string {
  const dir = join(scratch, `stage-${caseId}`);
  if (!existsSync(dir)) gitOrThrow('.', 'clone', remote, dir);
  return dir;
}

/** Push a commit to `branch` on origin (made from main the first time), returning its sha. */
function pushBranch(branch: string, file: string): string {
  const dir = stage();
  const exists = git(dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).exitCode;
  gitOrThrow(dir, 'checkout', ...(exists === 0 ? [branch] : ['-b', branch, 'origin/main']));
  writeFileSync(join(dir, file), `${file}\n`);
  gitOrThrow(dir, 'add', '-A');
  gitOrThrow(dir, 'commit', '-m', `add ${file}`);
  gitOrThrow(dir, 'push', 'origin', branch);
  return rev(dir, 'HEAD');
}

function commitToMain(file: string): void {
  const dir = stage();
  gitOrThrow(dir, 'checkout', 'main');
  gitOrThrow(dir, 'pull', '--ff-only', 'origin', 'main');
  writeFileSync(join(dir, file), `${file}\n`);
  gitOrThrow(dir, 'add', '-A');
  gitOrThrow(dir, 'commit', '-m', `advance main: ${file}`);
  gitOrThrow(dir, 'push', 'origin', 'main');
}

async function statuses() {
  return worktreeStatuses(ws, (await resolveOpenTask(ws, 'f0t1')).dir);
}

function recordsMade(): string[] {
  const dir = join(ws, 'projects', '0-workspace', 'tasks');
  const task = readdirSync(dir).find((name) => name.startsWith('t1-')) ?? '';
  const worktrees = join(dir, task, 'worktrees');
  return existsSync(worktrees) ? readdirSync(worktrees) : [];
}

/** No record, no directory, and no worktree registered in the canonical checkout. */
function nothingMade(): boolean {
  const listed = git(checkoutPath(ws, 'demo'), 'worktree', 'list', '--porcelain').stdout;
  return (
    recordsMade().length === 0 &&
    !existsSync(join(ws, 'floors', '0-workspace', 'f0t1-bot-bump')) &&
    listed.split('\n\n').filter((block) => block.trim() !== '').length === 1
  );
}

function configure(create: string[]): void {
  mkdirSync(configDir, { recursive: true });
  writeFileSync(
    join(configDir, 'config.md'),
    `---\n${JSON.stringify({ type: 'ward-config', repositories: { demo: { worktree: { create } } } })}\n---\n`,
  );
}

function script(body: string): string {
  const path = join(scratch, `wt-${caseId}`);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
});

beforeEach(async () => {
  caseId += 1;
  configDir = join(scratch, `config-${caseId}`);
  process.env.WARD_CONFIG_DIR = configDir;
  process.env.WARD_STATE_DIR = join(scratch, `state-${caseId}`);
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
  remote = join(scratch, `remote-${caseId}.git`);
  preparedRemote(remote, { branch: 'main', files: { 'src/lib.ts': 'export {};\n' } });
  await addRepository(ws, remote, 'demo');
  await openTask(ws, 'feature', { floor: GROUND_FLOOR });
});

afterAll(() => {
  removeDir(scratch);
});
