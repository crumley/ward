// Closing a floor (design/0138-floor-close/): `ward project close FLOOR`
// writes the project record's `state: closed` — the one writer of it — with
// the floor's open sessions closed and its claims released in the same
// journal commit, then clears what this machine held for it: the sessions'
// windows, the view, the Rex group binding. Refused, with nothing written,
// for the ground floor, the floor's own session, an open reflection, a
// running session, and open tasks — which `--abandon-tasks` closes as
// abandoned, still refusing by name any whose work would be lost. A floor
// whose tasks have all closed is vacant, not closed.
// All fixtures synthetic: a bare repository as the remote, a fake session host.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type ProjectCloseShape,
  projectCloseShape,
  projectListShape,
} from '../../src/cli/schema.ts';
import type { ForgeProbe } from '../../src/forge/gh.ts';
import type { FoundWindow } from '../../src/host/host.ts';
import { readDocument, writeDocument } from '../../src/store/document.ts';
import { projectRecordType, taskRecordType } from '../../src/store/types.ts';
import { claimRepository } from '../../src/workspace/affinity.ts';
import { closeFloor, closingBody } from '../../src/workspace/floor-close.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import { GROUND_FLOOR, openProject, readProjects } from '../../src/workspace/projects.ts';
import { addRepository } from '../../src/workspace/repos.ts';
import { readTasks } from '../../src/workspace/scan.ts';
import { openFloorSession, readOpenSessions } from '../../src/workspace/sessions.ts';
import { openTask } from '../../src/workspace/tasks.ts';
import { createWorktree } from '../../src/workspace/worktrees.ts';
import { fakeHost } from '../agent/fake-host.ts';
import { applyGitTestEnv, callWardEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

// -- the close ------------------------------------------------------------------------

test('a close closes the floor, its sessions and its claims in one commit, then clears the machine', async () => {
  await claimRepository(ws, 1, 'demo');
  await seedClosedTask(2, 'done');
  const session = await openFloorSession(ws, 1, 'attending', { handle: 'claude:a', host: 'tmux' });
  const id = await workspaceId(ws);
  // Its run has ended, its window kept dead: not running, and ended with the session.
  const host = fakeHost({ windows: [window(session.id, session.events?.at(-1)?.at, true)] });
  const binding = rexBinding(id, 1);
  const before = commitCount();

  const report = await closeFloor(ws, 1, { host });

  expect(report).toMatchObject({
    floor: 1,
    slug: 'alpha',
    dir: 'projects/1-alpha',
    outcome: 'closed',
    tasks: [],
    sessions: [{ id: session.id, window: 'ended window @1' }],
    released: ['demo'],
    unreflected: 1,
    view: { dir: 'floors/1-alpha', retired: true, residue: [] },
    rexGroup: `🌊 ${name()}-f1-alpha`,
  });
  expect(report.identity).toEqual({ color: 'blue', emoji: '🌊' });
  expect(subjectsSince(before)).toEqual(['Close floor 1 (alpha) (ward 0.1.0)']);
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');

  // The record: closed, its claim gone, its prose kept and one paragraph added.
  const project = await readDocument(ws, projectRecordType('projects/1-alpha'));
  expect(project.data.state).toBe('closed');
  expect(project.data.closedAt).toBe(report.closedAt);
  expect(project.data.repositories).toBeUndefined();
  expect(project.body).toStartWith('Floor 1: the `alpha` project.');
  expect(project.body).toEndWith(
    `\n\nClosed ${report.closedAt.slice(0, 10)} (\`ward project close\`): it takes no tasks, ` +
      'sessions or notes, and released its claim on demo.\n',
  );
  // The session's record closed, its window ended; the view and the binding gone.
  expect(await readOpenSessions(ws)).toEqual([]);
  expect(host.closed).toEqual(['@1']);
  expect(existsSync(join(ws, 'floors/1-alpha'))).toBe(false);
  expect(existsSync(binding)).toBe(false);
  // The record stays where it was, manifest and notes included.
  expect(existsSync(join(ws, 'projects/1-alpha/notes.md'))).toBe(true);
  expect(existsSync(join(ws, 'projects/1-alpha/tasks/t2-done/task.md'))).toBe(true);

  // A closed floor takes nothing more.
  await expect(openTask(ws, 'more', { floor: 1 })).rejects.toThrow(/floor 1 is closed/);

  // Asked again it commits nothing and finishes this machine's half.
  const again = await closeFloor(ws, 1, { host });
  expect(again).toMatchObject({ outcome: 'satisfied', closedAt: report.closedAt, sessions: [] });
  expect(subjectsSince(before)).toHaveLength(1);
});

test('closing a floor abandons its open tasks under --abandon-tasks, each by its own close', async () => {
  await openTask(ws, 'idle-work', { floor: 1 });
  await createWorktree(ws, 'f1t1', 'demo');
  await openTask(ws, 'no-worktree', { floor: 1 });
  const before = commitCount();

  const report = await closeFloor(ws, 1, { host: fakeHost(), abandonTasks: true });

  expect(report.tasks.map(({ address, slug }) => ({ address, slug }))).toEqual([
    { address: 'f1t1', slug: 'idle-work' },
    { address: 'f1t2', slug: 'no-worktree' },
  ]);
  expect(subjectsSince(before)).toEqual([
    'Close task f1t1 (abandoned) (ward 0.1.0)',
    'Close task f1t2 (abandoned) (ward 0.1.0)',
    'Close floor 1 (alpha) (ward 0.1.0)',
  ]);
  const tasks = await readTasks(ws);
  expect(tasks.map((task) => [task.record.state, task.record.outcome])).toEqual([
    ['closed', 'abandoned'],
    ['closed', 'abandoned'],
  ]);
  expect(existsSync(join(ws, 'floors/1-alpha'))).toBe(false);
});

// -- refusals -------------------------------------------------------------------------

test.each<
  [
    string,
    () => Promise<{ caller?: string; host?: ReturnType<typeof fakeHost>; probe?: ForgeProbe }>,
    boolean,
    RegExp,
  ]
>([
  [
    'an open task, named with its close command',
    async () => ({}),
    false,
    /task f1t1 \(work\) is open — ward task close f1t1\n {2}- or close them all as abandoned with the floor: --abandon-tasks/,
  ],
  [
    'an open task whose worktree holds uncommitted changes, even when abandoning',
    async () => {
      writeFileSync(join(ws, 'floors/1-alpha/f1t1-work/scratch.txt'), 'unrecorded\n');
      return {};
    },
    true,
    /task f1t1 \(work\) would lose work if abandoned: floors\/1-alpha\/f1t1-work has uncommitted changes/,
  ],
  [
    'an open task whose commits never reached a pull request, even when abandoning',
    async () => {
      const work = join(ws, 'floors/1-alpha/f1t1-work');
      writeFileSync(join(work, 'work.txt'), 'committed\n');
      gitOrThrow(work, 'add', '-A');
      gitOrThrow(work, 'commit', '-qm', 'the work');
      return {};
    },
    true,
    /floors\/1-alpha\/f1t1-work holds commits that never reached a pull request/,
  ],
  [
    'an open task with a pull request still open, even when abandoning',
    async () => {
      const url = 'https://forge.example/demo/pull/7';
      await linkPr('projects/1-alpha/tasks/t1-work', url);
      return { probe: { live: true, states: new Map([[url, { url, state: 'open' as const }]]) } };
    },
    true,
    /its pull request https:\/\/forge\.example\/demo\/pull\/7 is still open/,
  ],
  [
    'an open task whose pull request the forge cannot read, even when abandoning',
    async () => {
      const url = 'https://forge.example/demo/pull/8';
      await linkPr('projects/1-alpha/tasks/t1-work', url);
      return { probe: { live: false, states: new Map() } };
    },
    true,
    /could not read its pull request https:\/\/forge\.example\/demo\/pull\/8 from the forge/,
  ],
  [
    "the caller being the floor's own session",
    async () => {
      const session = await openFloorSession(ws, 1, 'here', {});
      return { caller: session.id };
    },
    true,
    /this is session f1-1@test, one of the floor's own, which the close would end/,
  ],
  [
    "a live hosted run of the floor's session",
    async () => {
      const session = await openFloorSession(ws, 1, 'hosted', { handle: 'claude:f', host: 'tmux' });
      return { host: fakeHost({ windows: [window(session.id, session.events?.at(-1)?.at)] }) };
    },
    true,
    /session f1-1@test is running in ws-\d+-f1-alpha — let it exit, or close it \(ward session close f1-1@test\)/,
  ],
  [
    'an open reflection of the floor',
    async () => {
      const task = await openTask(ws, 'reflect', { floor: GROUND_FLOOR });
      const type = taskRecordType(task.dir);
      const current = await readDocument(ws, type);
      await writeDocument(ws, type, {
        data: { ...current.data, stewardship: 'reflection', reflects: 1 },
        body: current.body,
      });
      gitOrThrow(ws, 'commit', '-qam', 'a reflection in flight');
      return {};
    },
    true,
    /reflection f0t1 of this floor is open and still reading its work/,
  ],
])('a close is refused for %s, and nothing is written', async (_, arrange, abandon, says) => {
  await openTask(ws, 'work', { floor: 1 });
  await createWorktree(ws, 'f1t1', 'demo');
  const options = await arrange();
  const before = commitCount();
  await expect(
    closeFloor(ws, 1, {
      host: options.host ?? fakeHost(),
      abandonTasks: abandon,
      ...(options.caller === undefined ? {} : { caller: options.caller }),
      ...(options.probe === undefined ? {} : { probe: options.probe }),
    }),
  ).rejects.toThrow(says);
  expect(commitCount()).toBe(before);
  const floor = (await readProjects(ws)).find((project) => project.record.floor === 1);
  expect(floor?.record.state).toBe('active');
  expect((await readTasks(ws)).find((task) => task.record.slug === 'work')?.record.state).toBe(
    'active',
  );
  expect(existsSync(join(ws, 'floors/1-alpha/f1t1-work'))).toBe(true);
});

test.each<[string, number, RegExp]>([
  [
    'the ground floor',
    GROUND_FLOOR,
    /floor 0 is the ground floor, the workspace's own project — it never closes/,
  ],
  ['a floor that does not exist', 9, /no project on floor 9/],
])('a close refuses %s', async (_, floor, says) => {
  await expect(closeFloor(ws, floor, { host: fakeHost() })).rejects.toThrow(says);
});

test('every refusal is said at once', async () => {
  await openTask(ws, 'one', { floor: 1 });
  await openTask(ws, 'two', { floor: 1 });
  const session = await openFloorSession(ws, 1, 'here', {});
  const refusal = closeFloor(ws, 1, { host: fakeHost(), caller: session.id });
  await expect(refusal).rejects.toThrow(
    /cannot close floor 1 \(alpha\); nothing was changed:\n {2}- this is session f1-1@test.*\n {2}- task f1t1 \(one\) is open.*\n {2}- task f1t2 \(two\) is open/,
  );
});

// -- the prose ------------------------------------------------------------------------

test.each<[string, string, string[], string]>([
  [
    'claims released',
    'Floor 3: the `x` project.',
    ['a', 'b'],
    'Floor 3: the `x` project.\n\nClosed 2026-12-22 (`ward project close`): it takes no tasks, sessions or notes, and released its claims on a, b.',
  ],
  [
    'no claims, and trailing space',
    'Prose.\n\n',
    [],
    'Prose.\n\nClosed 2026-12-22 (`ward project close`): it takes no tasks, sessions or notes.',
  ],
  [
    'no prose at all',
    '',
    ['a'],
    'Closed 2026-12-22 (`ward project close`): it takes no tasks, sessions or notes, and released its claim on a.',
  ],
])('the closing paragraph: %s', (_, body, released, expected) => {
  expect(closingBody(body, '2026-12-22T10:00:00.000Z', released)).toBe(expected);
});

// -- the verb and the listings ----------------------------------------------------------

test('ward project close reports under --json, and refuses with no document', async () => {
  await openTask(ws, 'open-work', { floor: 1 });
  const refused = await callWardEnv(['project', 'close', 'alpha', '--json'], ws, env());
  expect(refused.stdout).toBe('');
  expect(refused.stderr).toContain('task f1t1 (open-work) is open — ward task close f1t1');
  expect(refused.exitCode).not.toBe(0);

  const result = await callWardEnv(
    ['project', 'close', 'alpha', '--abandon-tasks', '--json'],
    ws,
    env(),
  );
  expect(result.stderr).toBe('');
  expect(result.exitCode).toBe(0);
  const report: ProjectCloseShape = projectCloseShape.parse(JSON.parse(result.stdout));
  expect(report).toMatchObject({
    floor: 1,
    outcome: 'closed',
    tasks: [{ address: 'f1t1', slug: 'open-work', sessions: [] }],
  });

  const human = await callWardEnv(['project', 'close', '1'], ws, env());
  expect(human.stdout).toContain('floor 1 (alpha) was already closed');
});

test('a floor whose tasks have all closed lists as vacant and active, never closed', async () => {
  await seedClosedTask(2, 'done');
  await openProject(ws, 'beta');
  const listed = await callWardEnv(['project', 'list', '--json'], ws, env());
  expect(listed.stderr).toBe('');
  const { projects } = projectListShape.parse(JSON.parse(listed.stdout));
  expect(
    projects.map(({ floor, state, derived, vacant }) => ({ floor, state, derived, vacant })),
  ).toEqual([
    { floor: 0, state: 'active', derived: 'active', vacant: true },
    { floor: 1, state: 'active', derived: 'active', vacant: true },
    { floor: 2, state: 'active', derived: 'active', vacant: true },
  ]);
  const human = await callWardEnv(['project', 'list'], ws, env());
  expect(human.stdout).toContain('alpha [vacant]');
});

// -- scaffolding ----------------------------------------------------------------------
// Each case: a fresh workspace with one registered repository, `demo` (main
// line `trunk`), and floor 1 `alpha` (blue 🌊). Each case is its own machine:
// its own configuration and state directories, and no tmux the verb may reach.

let scratch: string;
let ws: string;
let caseId = 0;

function name(): string {
  return `ws-${caseId}`;
}

function env(): Record<string, string> {
  return {
    NO_COLOR: '1',
    WARD_TMUX_SOCKET: join(scratch, `no-tmux-${caseId}`),
    WARD_REX_SERVER: `unix://${join(scratch, `no-rex-${caseId}`)}`,
  };
}

/** A tmux window of floor 1's host holding `session`'s run, live unless `dead`. */
function window(session: string, epoch: string | undefined, dead = false): FoundWindow {
  return {
    window: '@1',
    groups: [{ name: `${name()}-f1-alpha`, stamp: { workspace: workspaceIdSync, floor: 1 } }],
    tags: { session, epoch: epoch ?? '' },
    dead,
  };
}

let workspaceIdSync = '';

/** The Rex group binding a placement on floor `floor` would have left on this machine. */
function rexBinding(workspace: string, floor: number): string {
  const dir = join(
    process.env.WARD_STATE_DIR ?? '',
    'rex',
    'groups',
    encodeURIComponent(workspace),
  );
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${floor}.json`);
  writeFileSync(
    path,
    JSON.stringify({
      type: 'ward-rex-group',
      workspace,
      floor,
      server: 'host-1',
      rexSession: 'rs-1',
      label: `🌊 ${name()}-f1-alpha`,
    }),
  );
  return path;
}

/** A closed task on floor 1, as a close leaves it. */
async function seedClosedTask(room: number, slug: string): Promise<void> {
  const dir = `projects/1-alpha/tasks/t${room}-${slug}`;
  await writeDocument(ws, taskRecordType(dir), {
    data: {
      type: 'task',
      code: `t${room}`,
      slug,
      floor: 1,
      state: 'closed',
      outcome: 'delivered',
      prs: [],
      openedAt: '2026-11-01T00:00:00.000Z',
      closedAt: '2026-11-02T00:00:00.000Z',
    },
    body: 'done',
  });
  gitOrThrow(ws, 'add', '-A');
  gitOrThrow(ws, 'commit', '-qm', 'a closed task');
}

/** Link a pull request on a task's record, as `ward task pr` would. */
async function linkPr(dir: string, url: string): Promise<void> {
  const type = taskRecordType(dir);
  const current = await readDocument(ws, type);
  await writeDocument(ws, type, { data: { ...current.data, prs: [url] }, body: current.body });
  gitOrThrow(ws, 'commit', '-qam', 'a linked PR');
}

function commitCount(): number {
  return Number.parseInt(gitOrThrow(ws, 'rev-list', '--count', 'HEAD').stdout.trim(), 10);
}

function subjectsSince(count: number): string[] {
  const total = commitCount();
  if (total === count) return [];
  return gitOrThrow(ws, 'log', '--format=%s', '--reverse', `-${total - count}`)
    .stdout.trim()
    .split('\n');
}

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
});

beforeEach(async () => {
  caseId += 1;
  applyGitTestEnv();
  process.env.WARD_CONFIG_DIR = join(scratch, `config-${caseId}`);
  process.env.WARD_STATE_DIR = join(scratch, `state-${caseId}`);
  process.env.WARD_MACHINE = 'test';
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
  const remote = join(scratch, `remote-${caseId}.git`);
  preparedRemote(remote, { branch: 'trunk', files: { 'seed.txt': 'seed\n' } });
  await addRepository(ws, remote, 'demo');
  await openProject(ws, 'alpha');
  workspaceIdSync = await workspaceId(ws);
});

afterAll(() => {
  applyGitTestEnv();
  removeDir(scratch);
});
