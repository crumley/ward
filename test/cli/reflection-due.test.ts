// When a floor is due a reflection (design/0113-reflection-due/), on every
// surface that says it: the doctor finding, the floor's status row, and the
// line a task close adds. The three are asked at one fixed moment in each case
// and must name the same floors for the same reasons — then the verb that sets
// the cadence at each level, what it writes, and a workspace below format 7,
// which keeps the rule it always had until it is upgraded.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  doctorShape,
  mutationVerbShapes,
  reflectionCadenceReportShape,
  statusShape,
  taskCloseShape,
} from '../../src/cli/schema.ts';
import { WardError } from '../../src/errors.ts';
import { readDocument, writeDocument } from '../../src/store/document.ts';
import { FORMAT_LEVEL, readFormat } from '../../src/store/format.ts';
import { projectRecordType, taskRecordType } from '../../src/store/types.ts';
import {
  CADENCE_FORMAT_LEVEL,
  type CadenceRequest,
  reflectionCadence,
} from '../../src/workspace/cadence.ts';
import { runDoctor } from '../../src/workspace/doctor.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import { openProject } from '../../src/workspace/projects.ts';
import { reflectionHint } from '../../src/workspace/reflection.ts';
import { readTasks } from '../../src/workspace/scan.ts';
import { statusReport } from '../../src/workspace/status.ts';
import { closeTask, openTask } from '../../src/workspace/tasks.ts';
import { applyGitTestEnv, callWard, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

const NOW = new Date('2026-06-30T12:00:00.000Z');
const DAY = 86_400_000;

type Said = Record<number, readonly string[]>;

// -- the three surfaces, one answer ---------------------------------------------
// Each row: the cadence set at each level, the closed tasks on floors 1 and 2
// (each by its age in days at NOW), and the floors due with their reasons.

test.each<[string, readonly CadenceRequest[], readonly number[], readonly number[], Said]>([
  ['neither rule: two recent tasks', [], [3, 2], [], {}],
  ['the count alone: five recent tasks', [], [3, 3, 2, 1, 1], [], { 1: ['tasks'] }],
  ['the age alone: one task three weeks old', [], [21], [], { 1: ['days'] }],
  [
    'both: five tasks, the oldest three weeks old',
    [],
    [21, 3, 2, 1, 1],
    [],
    { 1: ['tasks', 'days'] },
  ],
  ['exactly fourteen days is not past them', [], [14], [], {}],
  [
    'the floor override beats the workspace default',
    [{ tasks: 10 }, { floor: 1, tasks: 2 }],
    [1, 1, 1],
    [1, 1, 1],
    { 1: ['tasks'] },
  ],
  [
    'a workspace default reaches every floor without an override',
    [{ days: 2 }],
    [3],
    [3],
    { 1: ['days'], 2: ['days'] },
  ],
  [
    'off at the workspace: nothing is due',
    [{ tasks: 'off', days: 'off' }],
    [30, 1, 1, 1, 1],
    [30],
    {},
  ],
  [
    'off at the workspace, back on for one floor, per rule',
    [
      { tasks: 'off', days: 'off' },
      { floor: 2, tasks: 1 },
    ],
    [30, 1, 1, 1, 1],
    [30],
    { 2: ['tasks'] },
  ],
  [
    'off on one floor: the other still says it',
    [{ floor: 1, tasks: 'off', days: 'off' }],
    [30],
    [30],
    { 2: ['days'] },
  ],
  [
    'one rule off on a floor: the other rule still fires',
    [{ floor: 1, days: 'off' }],
    [30, 1, 1, 1, 1],
    [30],
    { 1: ['tasks'], 2: ['days'] },
  ],
])('surfaces agree — %s', async (_name, settings, floor1, floor2, expected) => {
  for (const setting of settings) await reflectionCadence(ws, setting);
  await closeAged(1, floor1);
  await closeAged(2, floor2);
  expect(await surfaces()).toEqual({ doctor: expected, status: expected, close: expected });
});

test('a closed floor says nothing, whatever waits on it', async () => {
  await closeAged(1, [30, 1, 1, 1, 1]);
  await closeAged(2, [30]);
  const type = projectRecordType('projects/2-other');
  const record = await readDocument(ws, type);
  await writeDocument(ws, type, {
    data: { ...record.data, state: 'closed', closedAt: NOW.toISOString() },
    body: record.body,
  });
  expect(await surfaces()).toEqual({
    doctor: { 1: ['tasks', 'days'] },
    status: { 1: ['tasks', 'days'] },
    close: { 1: ['tasks', 'days'] },
  });
});

test('an open reflection quiets the floor on all three', async () => {
  await closeAged(1, [30]);
  await closeAged(2, [30]);
  gitOrThrow(ws, 'commit', '-qam', 'aged');
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  expect(await surfaces()).toEqual({
    doctor: { 2: ['days'] },
    status: { 2: ['days'] },
    close: { 2: ['days'] },
  });
});

test('the finding warns and never makes the workspace unhealthy', async () => {
  const before = await runDoctor(ws, NOW);
  await closeAged(1, [30, 1, 1, 1, 1]);
  const after = await runDoctor(ws, NOW);
  expect(after.healthy).toBe(before.healthy);
  expect(after.workspace.filter((finding) => finding.check === 'reflection due')).toEqual([
    {
      check: 'reflection due',
      severity: 'warn',
      message:
        'floor 1 is due a reflection: 5 closed tasks no reflection has covered, the oldest ' +
        'closed 30 days ago (cadence: 5 tasks or 14 days) — read what it would cover: ward ' +
        'reflection packet 1',
    },
  ]);
});

// -- through the CLI ---------------------------------------------------------------
// The CLI reads the clock, so its cases use a close far enough in the past
// that the time rule fires on any date after it.

test('task close and status word the time rule; --json carries the answer', async () => {
  await closeAged(1, [], ['2020-01-01T00:00:00.000Z']);
  await openTask(ws, 'last', { floor: 1 });
  const closed = await callWard(['task', 'close', 'f1t2', '--outcome', 'delivered'], ws);
  expect(closed.exitCode).toBe(0);
  expect(closed.stdout).toMatch(
    /\nfloor 1 has 2 closed tasks no reflection has covered, the oldest closed \d{4,} days ago — see: ward reflection packet 1\n/,
  );
  const status = await callWard(['status'], ws);
  expect(status.stdout).toMatch(/· 2 closed tasks unreflected, oldest \d{4,} days\n/);

  const doc = statusShape.parse(JSON.parse((await callWard(['status', '--json'], ws)).stdout));
  const due = doc.projects.find((project) => project.floor === 1)?.reflectionDue;
  expect(due).toMatchObject({
    floor: 1,
    unreflected: 2,
    reasons: ['days'],
    oldestClosedAt: '2020-01-01T00:00:00.000Z',
    cadence: { tasks: { value: 5, from: 'default' }, days: { value: 14, from: 'default' } },
    command: 'ward reflection packet 1',
  });
  expect(doc.projects.find((project) => project.floor === 2)?.reflectionDue).toBeUndefined();

  await openTask(ws, 'more', { floor: 1 });
  const close = taskCloseShape.parse(
    JSON.parse(
      (await callWard(['task', 'close', 'f1t3', '--outcome', 'delivered', '--json'], ws)).stdout,
    ),
  );
  expect(close.reflection).toEqual({ ...due, unreflected: 3 } as typeof close.reflection);

  const doctor = doctorShape.parse(JSON.parse((await callWard(['doctor', '--json'], ws)).stdout));
  expect(doctor.workspace.filter((finding) => finding.check === 'reflection due')).toEqual([
    expect.objectContaining({ severity: 'warn' }),
  ]);
});

test('reflection cadence shows and sets each level, and commits what it writes', async () => {
  const shown = await cadence(['reflection', 'cadence', '--json']);
  expect(shown).toEqual({
    scope: 'workspace',
    outcome: 'shown',
    recorded: {},
    effective: { tasks: { value: 5, from: 'default' }, days: { value: 14, from: 'default' } },
    off: false,
  });

  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  expect(await cadence(['reflection', 'cadence', '--days', '7', '--json'])).toMatchObject({
    outcome: 'changed',
    recorded: { days: 7 },
    effective: { days: { value: 7, from: 'workspace' } },
  });
  expect(gitOrThrow(ws, 'log', '-1', '--format=%s').stdout).toStartWith(
    "Set the workspace's reflection cadence: 7 days",
  );
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD~1').stdout).toBe(head);
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');

  // The floor's override, by number or slug; per key over the workspace's.
  expect(
    await cadence(['reflection', 'cadence', '--floor', 'demo', '--tasks', '2', '--json']),
  ).toEqual({
    scope: 'floor',
    floor: 1,
    outcome: 'changed',
    recorded: { tasks: 2 },
    effective: { tasks: { value: 2, from: 'floor' }, days: { value: 7, from: 'workspace' } },
    off: false,
  });
  expect(
    await cadence(['reflection', 'cadence', '--floor', '1', '--tasks', '2', '--json']),
  ).toMatchObject({
    outcome: 'unchanged',
  });

  // Off, spelled per rule or whole; the record says "off" in so many words.
  expect(await cadence(['reflection', 'cadence', '--floor', '1', '--off', '--json'])).toMatchObject(
    {
      recorded: { tasks: 'off', days: 'off' },
      off: true,
    },
  );
  expect(readFileSync(join(ws, 'projects/1-demo/project.md'), 'utf8')).toContain(
    'cadence:\n  reflection:\n    tasks: "off"\n    days: "off"\n',
  );

  // `default` drops a key; a level with nothing left drops its block.
  await cadence([
    'reflection',
    'cadence',
    '--floor',
    '1',
    '--tasks',
    'default',
    '--days',
    'default',
    '--json',
  ]);
  await cadence(['reflection', 'cadence', '--days', 'default', '--json']);
  expect(readFileSync(join(ws, 'projects/1-demo/project.md'), 'utf8')).not.toContain('cadence');
  expect(readFileSync(join(ws, 'workspace.md'), 'utf8')).not.toContain('cadence');

  // The human rendering names where each rule came from.
  const text = await callWard(['reflection', 'cadence', '--floor', '1'], ws);
  expect(text.stdout).toBe(
    'Reflection cadence of floor 1\n' +
      "  tasks 5    Ward's default\n" +
      "  days  14   Ward's default\n",
  );
});

test.each([
  [
    ['--tasks', 'soon'],
    "--tasks takes a whole number from 1, off (that rule never fires), or default (inherit it) — not 'soon'",
  ],
  [
    ['--off', '--days', '3'],
    '--off sets both rules off — name it alone, or set --tasks and --days',
  ],
  [['--floor', '9', '--tasks', '3'], 'no project on floor 9'],
])('reflection cadence refuses %p, writing nothing', async (argv, said) => {
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  const result = await callWard(['reflection', 'cadence', ...argv], ws);
  expect([result.exitCode, result.stdout]).toEqual([1, '']);
  expect(result.stderr).toContain(said);
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
});

test('a closed floor has no cadence to set', async () => {
  const type = projectRecordType('projects/2-other');
  const record = await readDocument(ws, type);
  await writeDocument(ws, type, { data: { ...record.data, state: 'closed' }, body: record.body });
  await expect(reflectionCadence(ws, { floor: 2, tasks: 3 })).rejects.toThrow(
    'floor 2 is closed — a closed floor is never due a reflection',
  );
});

// -- a workspace below the cadence's format level --------------------------------

test('below the cadence level the rule is what it always was, until the upgrade', async () => {
  lowerTo(CADENCE_FORMAT_LEVEL - 1);
  // Nothing new can be written there: the cadence waits for the level.
  const refused = reflectionCadence(ws, { tasks: 3 });
  await expect(refused).rejects.toBeInstanceOf(WardError);
  await expect(refused).rejects.toThrow(
    new RegExp(`needs workspace format ${CADENCE_FORMAT_LEVEL} .* ward workspace upgrade`),
  );
  await expect(reflectionCadence(ws, { floor: 1, days: 'off' })).rejects.toThrow(
    `needs workspace format ${CADENCE_FORMAT_LEVEL}`,
  );
  // Reading it says why the rule is the old one.
  expect(await cadence(['reflection', 'cadence', '--json'])).toMatchObject({
    effective: { tasks: { value: 5, from: 'format' }, days: { value: 'off', from: 'format' } },
  });

  // Old work alone is not due; five tasks are, by count, and doctor stays
  // silent as it always was — on every surface the same.
  await closeAged(1, [400]);
  await closeAged(2, [400, 1, 1, 1, 1]);
  const legacy = { 2: ['tasks'] };
  expect(await surfaces()).toEqual({ doctor: {}, status: legacy, close: legacy });
  gitOrThrow(ws, 'commit', '-qam', 'aged');

  const upgraded = await callWard(['workspace', 'upgrade'], ws);
  expect([upgraded.exitCode, upgraded.stderr]).toEqual([0, '']);
  expect(readFormat(ws)).toEqual({ state: 'level', level: FORMAT_LEVEL });
  const now = { 1: ['days'], 2: ['tasks', 'days'] };
  expect(await surfaces()).toEqual({ doctor: now, status: now, close: now });
});

test('the verb is registered under its CLI words', () => {
  expect(mutationVerbShapes['reflection cadence']).toBe(reflectionCadenceReportShape);
});

// -- setup -------------------------------------------------------------------------

let scratch: string;
let ws: string;
let caseId = 0;

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
});

beforeEach(async () => {
  caseId += 1;
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
  await openProject(ws, 'demo');
  await openProject(ws, 'other');
});

afterAll(() => removeDir(scratch));

/**
 * Open and close one task on `floor` per age, then record each close as that
 * many days before NOW — or at the times given — the way an older close would
 * have been recorded.
 */
async function closeAged(
  floor: number,
  ages: readonly number[],
  at: readonly string[] = [],
): Promise<void> {
  const times = [...ages.map((age) => new Date(NOW.getTime() - age * DAY).toISOString()), ...at];
  for (const time of times) {
    const slug = `job-${floor}-${Math.random().toString(36).slice(2, 8)}`;
    await openTask(ws, slug, { floor });
    const task = (await readTasks(ws)).find((found) => found.record.slug === slug);
    if (task === undefined) throw new Error(`no task ${slug}`);
    await closeTask(ws, task.record.code, 'abandoned');
    const type = taskRecordType(task.dir);
    const record = await readDocument(ws, type);
    await writeDocument(ws, type, { data: { ...record.data, closedAt: time }, body: record.body });
  }
}

/**
 * What each surface says, at NOW: the floors due, with their reasons where
 * the surface carries them as data (status and the close line); doctor's are
 * words, so it is held to the same floors and its message to the same age.
 */
async function surfaces(): Promise<{ doctor: Said; status: Said; close: Said }> {
  const status: Record<number, readonly string[]> = {};
  for (const project of (await statusReport(ws, { all: true, now: NOW })).projects) {
    const due = project.reflectionDue;
    if (due !== undefined) status[project.project.floor] = due.reasons;
  }
  const close: Record<number, readonly string[]> = {};
  for (const floor of [0, 1, 2]) {
    const hint = await reflectionHint(ws, floor, NOW);
    if (hint !== undefined) close[floor] = hint.reasons;
  }
  const doctor: Record<number, readonly string[]> = {};
  for (const finding of (await runDoctor(ws, NOW)).workspace) {
    if (finding.check !== 'reflection due') continue;
    expect(finding.severity).toBe('warn');
    const floor = Number(/^floor (\d+) is due a reflection: /.exec(finding.message)?.[1]);
    const reasons = close[floor] ?? [];
    // The age is worded exactly when the time rule fired.
    expect(finding.message.includes(', the oldest closed ')).toBe(reasons.includes('days'));
    doctor[floor] = reasons;
  }
  return { doctor, status, close };
}

async function cadence(argv: string[]): Promise<unknown> {
  const result = await callWard(argv, ws);
  expect([argv.join(' '), result.stderr, result.exitCode]).toEqual([argv.join(' '), '', 0]);
  return reflectionCadenceReportShape.parse(JSON.parse(result.stdout));
}

/** Lower the workspace's marker, as a workspace no upgrade has raised yet. */
function lowerTo(level: number): void {
  const file = join(ws, 'workspace.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^format: \d+$/m, `format: ${level}`));
  gitOrThrow(ws, 'commit', '-qam', 'A workspace no upgrade has raised yet');
}
