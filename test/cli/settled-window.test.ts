// The settled-work window (design/0036-floor-addressed-tasks/): the glanceable
// surfaces carry what is in flight plus what closed recently, say what they
// left out, and hand back everything under `--all`. Plus the rendering the
// window pairs with — an open task named by its address, a closed one by its
// slug and the day it closed, open before closed within a container.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { writeDocument } from '../../src/store/document.ts';
import {
  type ProjectRecord,
  projectRecordType,
  type TaskRecord,
  taskRecordType,
} from '../../src/store/types.ts';
import { applyGitTestEnv, callWard, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

test('status: the open task by address, the recent close by slug, the old close gone', async () => {
  const result = await callWard(['status'], ws);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('f2t3 in-flight [active]'); // open: named by its address
  expect(result.stdout).toContain(`· just-landed [closed · delivered · ${recently.slice(0, 10)}]`);
  expect(result.stdout).not.toContain('long-settled'); // closed 30 days ago
  expect(result.stdout).not.toContain('floor 3'); // a floor closed long ago
  // A floor whose only task closed long ago is vacant, not settled: it stays
  // (design/0138-floor-close/), its old task hidden like any other.
  expect(result.stdout).toContain('floor 4 — between-tasks [vacant]');
  expect(result.stdout).not.toContain('old-errand');
  // The room of a closed task is never printed: it names whoever holds it next.
  expect(result.stdout).not.toContain('t2 just-landed');
});

test('status: open work sorts above closed work within a floor', async () => {
  const lines = (await callWard(['status'], ws)).stdout.split('\n');
  const open = lines.findIndex((line) => line.includes('in-flight'));
  const closed = lines.findIndex((line) => line.includes('just-landed'));
  expect(open).toBeGreaterThan(-1);
  expect(closed).toBeGreaterThan(open);
});

test('status: the footer says what was hidden, why, and the one flag that shows it', async () => {
  const result = await callWard(['status'], ws);
  expect(result.stdout).toContain(
    '3 settled tasks and 1 settled floor hidden (closed more than 7 days ago) — ward status --all',
  );
});

test('status --all: the window lifted, nothing hidden, no footer', async () => {
  const result = await callWard(['status', '--all'], ws);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('long-settled');
  expect(result.stdout).toContain('floor 3');
  expect(result.stdout).not.toContain('hidden (closed more than');
});

test('status --json: the same filter, and a hidden summary that is never absent', async () => {
  const windowed = JSON.parse((await callWard(['status', '--json'], ws)).stdout);
  expect(windowed.hidden).toEqual({ tasks: 3, projects: 1, settledAfterDays: 7 });
  const floor2 = windowed.projects.find((p: { floor: number }) => p.floor === 2);
  expect(floor2.tasks.map((t: { address: string }) => t.address)).toEqual(['f2t3', 'f2t2']);
  // The record is the record: a closed task still carries code and address.
  expect(floor2.tasks[1]).toMatchObject({ code: 't2', address: 'f2t2', state: 'closed' });

  const all = JSON.parse((await callWard(['status', '--all', '--json'], ws)).stdout);
  expect(all.hidden).toEqual({ tasks: 0, projects: 0, settledAfterDays: 7 });
  expect(all.projects.length).toBe(4);
});

test('task list and project list carry the same window and the same flag', async () => {
  const listing = JSON.parse((await callWard(['task', 'list', '--json'], ws)).stdout);
  expect(listing.hidden).toEqual({ tasks: 3, projects: 0, settledAfterDays: 7 });
  expect(listing.tasks.map((t: { address: string }) => t.address)).toEqual(['f2t3', 'f2t2']);

  const projects = JSON.parse((await callWard(['project', 'list', '--json'], ws)).stdout);
  expect(projects.hidden).toEqual({ tasks: 1, projects: 1, settledAfterDays: 7 });
  expect(projects.projects.map((p: { floor: number }) => p.floor)).toEqual([0, 2, 4]);

  const human = await callWard(['project', 'list'], ws);
  expect(human.stdout).toContain(
    '1 settled task and 1 settled floor hidden (closed more than 7 days ago) — ' +
      'ward project list --all',
  );
  expect((await callWard(['project', 'list', '--all'], ws)).stdout).toContain(
    'floor 3 — done-with',
  );
});

test('a settled task is still addressable in the record, just not on the glance', async () => {
  const all = JSON.parse((await callWard(['task', 'list', '--all', '--json'], ws)).stdout);
  expect(all.hidden).toEqual({ tasks: 0, projects: 0, settledAfterDays: 7 });
  expect(all.tasks.map((t: { address: string }) => t.address).sort()).toEqual([
    'f2t1',
    'f2t2',
    'f2t3',
    'f3t1',
    'f4t1',
  ]);
});

// -- setup ----------------------------------------------------------------
// One workspace, written directly as records so the closes can be dated: a
// floor with an open task, a fresh close, and an old one; a second floor closed
// long ago; a third, vacant, whose only task closed long ago; and the standing
// project, which never settles.

let scratch: string;
let ws: string;

const now = Date.now();
const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
/** Inside the window: a close the human still wants on the glance. */
const recently = daysAgo(2);

beforeAll(async () => {
  applyGitTestEnv();
  scratch = makeTempDir();
  ws = join(scratch, 'ws');
  await preparedWorkspace(ws);

  await seedProject(ws, 2, 'in-progress');
  await seedTask(ws, 2, 1, 'long-settled', { closedAt: daysAgo(30) });
  await seedTask(ws, 2, 2, 'just-landed', { closedAt: recently });
  await seedTask(ws, 2, 3, 'in-flight', {});

  await seedProject(ws, 3, 'done-with', daysAgo(20));
  await seedTask(ws, 3, 1, 'wrapped-up', { closedAt: daysAgo(21) });

  await seedProject(ws, 4, 'between-tasks');
  await seedTask(ws, 4, 1, 'old-errand', { closedAt: daysAgo(40) });
});

afterAll(() => removeDir(scratch));

/** A floor, closed at `closedAt` when one is given (as `ward project close` leaves it). */
async function seedProject(
  root: string,
  floor: number,
  slug: string,
  closedAt?: string,
): Promise<void> {
  const dir = `projects/${floor}-${slug}`;
  mkdirSync(join(root, dir), { recursive: true });
  const record: ProjectRecord = {
    type: 'project',
    floor,
    slug,
    state: closedAt === undefined ? 'active' : 'closed',
    openedAt: daysAgo(60),
    ...(closedAt === undefined ? {} : { closedAt }),
  };
  await writeDocument(root, projectRecordType(dir), { data: record, body: 'seeded' });
}

/** A task written straight into its floor, with its close dated by the case. */
async function seedTask(
  root: string,
  floor: number,
  room: number,
  slug: string,
  { closedAt }: { closedAt?: string },
): Promise<void> {
  const floorSlug = { 2: 'in-progress', 3: 'done-with', 4: 'between-tasks' }[floor];
  const dir = `projects/${floor}-${floorSlug}/tasks/t${room}-${slug}`;
  mkdirSync(join(root, dir), { recursive: true });
  const record: TaskRecord = {
    type: 'task',
    code: `t${room}`,
    slug,
    state: closedAt === undefined ? 'active' : 'closed',
    floor,
    prs: [],
    openedAt: daysAgo(45),
    ...(closedAt === undefined ? {} : { outcome: 'delivered' as const, closedAt }),
  };
  await writeDocument(root, taskRecordType(dir), { data: record, body: 'seeded' });
}
