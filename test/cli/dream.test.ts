// A dream, through the CLI (design/0114-dream/): the notes of every floor
// tidied in one pass on a stewardship branch. The loop end to end in a
// throwaway workspace — packet, open, the agent's part played by editing the
// notes in the worktree (a retirement, a merge, a move between floors),
// record, revise, preview, merge — then that a dream never reads or moves a
// floor's reflection cursor, the focused dream, the refusals, the `dream due`
// finding, the renumber that carries an open dream's focus, and the format
// level the new shapes wait for.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  doctorShape,
  dreamCadenceShape,
  dreamOpenShape,
  dreamPacketShape,
  dreamRecordShape,
  reflectionPacketShape,
  statusShape,
} from '../../src/cli/schema.ts';
import { readDocument } from '../../src/store/document.ts';
import { levelNeededBy } from '../../src/store/format.ts';
import { dreamRecordType } from '../../src/store/types.ts';
import { DREAM_CADENCE, dreamDue } from '../../src/workspace/dream.ts';

const DAYS = DREAM_CADENCE.days as number;

import { gitOrThrow } from '../../src/workspace/git.ts';
import { openProject } from '../../src/workspace/projects.ts';
import { placeHit } from '../../src/workspace/search.ts';
import { workspaceMainLine } from '../../src/workspace/steward.ts';
import { closeTask, openTask } from '../../src/workspace/tasks.ts';
import { applyGitTestEnv, callWard, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

const GROUND = 'projects/0-workspace/notes.md';
const GARDEN = 'projects/1-garden/notes.md';
const KITCHEN = 'projects/2-kitchen/notes.md';
const RECORD = 'projects/0-workspace/dreams/1.md';
const BRANCH = 'steward/dream';
const COPY = 'floors/0-workspace/f0t1-steward-dream';

// -- the loop, end to end -----------------------------------------------------

test('packet, open, tidy, record, revise, preview, merge: the notes change with the merge', async () => {
  await floorsWithNotes();

  // The packet before any vehicle: every floor's notes, measured; read-only.
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  const before = await packet();
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
  expect(before.focus).toBeUndefined();
  expect(before.since).toBeUndefined();
  expect(before.vehicle).toBeUndefined();
  expect(before.editable).toEqual([GROUND, GARDEN, KITCHEN]);
  expect(before.cadence).toEqual(DREAM_CADENCE);
  expect(
    before.floors.map((notes) => [notes.floor, notes.slug, notes.notes, notes.dated, notes.over]),
  ).toEqual([
    [0, 'workspace', 1, 1, false], // each floor's notes open with a seeded line
    [1, 'garden', 4, 4, false],
    [2, 'kitchen', 4, 4, false],
  ]);
  const garden = before.floors[1];
  expect(garden).toMatchObject({
    path: GARDEN,
    bytes: readFileSync(join(ws, GARDEN)).length,
    lines: readFileSync(join(ws, GARDEN), 'utf8').trimEnd().split('\n').length,
    oldest: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    repositories: [],
  });
  expect(before.floors[0]?.ground).toBe(true);
  expect(before.floors[1]?.ground).toBeUndefined();
  expect(before.total).toEqual({
    files: 3,
    notes: 9,
    bytes: before.floors.reduce((sum, notes) => sum + notes.bytes, 0),
  });

  // The vehicle: a ground-floor task marked as a dream, and a worktree.
  const opened = dreamOpenShape.parse(await json(['dream', 'open', '--json']));
  expect(opened).toEqual({
    outcome: 'opened',
    task: 'f0t1',
    branch: BRANCH,
    path: COPY,
    editable: [GROUND, GARDEN, KITCHEN],
    remaining: expect.any(Array),
  });
  expect(opened.remaining.map((act) => [act.step, act.command])).toEqual([
    ['read', 'ward dream packet'],
    ['tidy', undefined],
    ['record', 'ward dream record FILE'],
  ]);
  expect(readFileSync(join(ws, 'projects/0-workspace/tasks/t1-dream/task.md'), 'utf8')).toContain(
    'stewardship: dream\n',
  );
  expect(dreamOpenShape.parse(await json(['dream', 'open', '--json']))).toMatchObject({
    outcome: 'reused',
    task: 'f0t1',
  });
  expect((await packet()).vehicle).toEqual({ task: 'f0t1', branch: BRANCH, path: COPY });

  // The agent's part: retire one, merge two, move one to the floor it belongs on.
  const kitchen = readFileSync(join(ws, COPY, KITCHEN), 'utf8');
  writeFileSync(
    join(ws, COPY, KITCHEN),
    kitchen
      .split('\n')
      .filter((line) => !line.includes('marmalade') && !line.includes('hose'))
      .join('\n'),
  );
  const tidied = readFileSync(join(ws, COPY, GARDEN), 'utf8')
    .split('\n')
    .filter((line) => !line.includes('tomatoes'))
    .join('\n');
  writeFileSync(
    join(ws, COPY, GARDEN),
    `${tidied.trimEnd()}\n- 2026-12-01 — Water the tomatoes at dawn. The hose at the north tap ` +
      'needs a new washer.\n',
  );
  // While the dream is open, the packet measures the copy: its progress.
  expect((await packet()).total.notes).toBe(6);
  writeFileSync(
    join(scratch, 'summary.md'),
    '# Dream 1\n\nRetired the marmalade note: the crock is gone.\n',
  );
  const recorded = dreamRecordShape.parse(
    await json(['dream', 'record', join(scratch, 'summary.md'), '--json']),
  );
  expect(recorded).toMatchObject({
    number: 1,
    outcome: 'recorded',
    task: 'f0t1',
    branch: BRANCH,
    path: RECORD,
    changed: [GARDEN, KITCHEN],
    notes: { before: { notes: 9, bytes: before.total.bytes }, after: { notes: 6 } },
  });
  expect(recorded.remaining.map((act) => [act.step, act.command])).toEqual([
    ['review', `ward workspace merge ${BRANCH} --preview`],
    ['revise', 'ward dream record'],
    ['merge', `ward workspace merge ${BRANCH}`],
    ['close', 'ward task close f0t1'],
    ['decline', 'ward task close f0t1 --outcome abandoned'],
  ]);
  expect(recorded.remaining[1]?.detail).toContain(`edit ${GROUND}, ${GARDEN} and ${KITCHEN} in`);

  // One commit on the branch carries the record and the notes; the main line
  // holds neither, and the root is clean.
  expect(
    gitOrThrow(ws, 'rev-list', '--count', `${workspaceMainLine(ws)}..${BRANCH}`).stdout.trim(),
  ).toBe('1');
  expect(gitOrThrow(join(ws, COPY), 'status', '--porcelain').stdout).toBe('');
  expect(existsSync(join(ws, RECORD))).toBe(false);
  expect(readFileSync(join(ws, KITCHEN), 'utf8')).toContain('marmalade');
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');
  const record = (await readDocument(join(ws, COPY), dreamRecordType('projects/0-workspace', 1)))
    .data;
  expect(record).toEqual({
    type: 'dream',
    number: 1,
    task: 'projects/0-workspace/tasks/t1-dream',
    through: expect.any(String),
  });
  expect(readFileSync(join(ws, COPY, RECORD), 'utf8')).toContain('crock is gone');

  // The review asks for more: revised on the branch with no summary. The
  // record stays byte for byte; the revision is one more commit beside it.
  const written = readFileSync(join(ws, COPY, RECORD), 'utf8');
  writeFileSync(
    join(ws, COPY, GROUND),
    `${readFileSync(join(ws, COPY, GROUND), 'utf8')}- 2026-12-01 — Dreams tidy the notes.\n`,
  );
  const revised = dreamRecordShape.parse(await json(['dream', 'record', '--json']));
  expect(revised).toMatchObject({ number: 1, outcome: 'revised' });
  expect(revised.changed).toEqual([GROUND, GARDEN, KITCHEN]);
  expect(readFileSync(join(ws, COPY, RECORD), 'utf8')).toBe(written);
  expect(gitOrThrow(join(ws, COPY), 'log', '-1', '--format=%s').stdout).toStartWith(
    'Revise dream 1 (ward ',
  );
  expect(dreamRecordShape.parse(await json(['dream', 'record', '--json'])).outcome).toBe(
    'unchanged',
  );
  // Recording again with a summary replaces, under the same number.
  writeFileSync(join(scratch, 'summary.md'), '# Dream 1\n\nRetired the marmalade note.\n');
  expect(
    dreamRecordShape.parse(await json(['dream', 'record', join(scratch, 'summary.md'), '--json'])),
  ).toMatchObject({ number: 1, outcome: 'replaced', path: RECORD });

  // The human's acts: preview, the gated merge, the close.
  const preview = await callWard(['workspace', 'merge', BRANCH, '--preview'], ws);
  expect(preview.exitCode).toBe(0);
  expect(preview.stdout).toContain(RECORD);
  expect(preview.stdout).toContain(KITCHEN);
  expect((await callWard(['workspace', 'merge', BRANCH], ws)).exitCode).toBe(0);
  expect(readFileSync(join(ws, KITCHEN), 'utf8')).not.toContain('marmalade');
  expect(readFileSync(join(ws, GARDEN), 'utf8')).toContain('new washer');
  expect(existsSync(join(ws, RECORD))).toBe(true);
  expect((await callWard(['task', 'close', 'f0t1'], ws)).exitCode).toBe(0);

  // The next packet starts from this dream.
  const after = await packet();
  expect(after.since).toEqual({ number: 1, through: expect.any(String), path: RECORD });
  expect(after.vehicle).toBeUndefined();
  expect(after.total.notes).toBe(7);
});

// -- the reflection cursor ------------------------------------------------------

test('a dream never reads or moves a floor reflection cursor, landed or not', async () => {
  await floorsWithNotes();
  // Finished work on floor 1 that no reflection has covered.
  for (const [room, slug] of ['dig', 'plant', 'weed'].entries()) {
    await openTask(ws, slug, { floor: 1 });
    await closeTask(ws, `f1t${room + 1}`, 'delivered');
  }
  const cursor = async () => ({
    packets: await Promise.all(
      [0, 1, 2].map(async (floor) =>
        reflectionPacketShape
          .parse(await json(['reflection', 'packet', String(floor), '--json']))
          .tasks.map((task) => task.dir),
      ),
    ),
    unreflected: statusShape
      .parse(await json(['status', '--all', '--json']))
      .projects.map((project) => [project.floor, project.unreflected]),
  });
  const before = await cursor();
  expect(before.packets[1]).toHaveLength(3);

  await json(['dream', 'open', '--json']);
  expect(await cursor()).toEqual(before);
  tidyKitchen();
  writeFileSync(join(scratch, 'summary.md'), 'Retired the marmalade note.\n');
  await json(['dream', 'record', join(scratch, 'summary.md'), '--json']);
  expect(await cursor()).toEqual(before);
  expect((await callWard(['workspace', 'merge', BRANCH], ws)).exitCode).toBe(0);
  expect((await callWard(['task', 'close', 'f0t1'], ws)).exitCode).toBe(0);

  // Landed and closed: every floor's uncovered set is what it was. The dream's
  // own task is not finished work for the ground floor's reflection, as a
  // reflection's own task is not.
  expect(await cursor()).toEqual(before);
  expect(gitOrThrow(ws, 'ls-files', '--', '*/reflections/*').stdout).toBe('');
});

// -- a focused dream -------------------------------------------------------------

test('a dream focused on one floor may change that floor and the ground floor alone', async () => {
  await floorsWithNotes();
  const focused = dreamPacketShape.parse(await json(['dream', 'packet', '--floor', '2', '--json']));
  expect(focused.focus).toBe(2);
  expect(focused.floors.map((notes) => notes.floor)).toEqual([0, 2]);
  expect(focused.editable).toEqual([GROUND, KITCHEN]);

  const opened = dreamOpenShape.parse(
    await json(['dream', 'open', '--floor', 'kitchen', '--json']),
  );
  expect(opened).toMatchObject({
    focus: 2,
    task: 'f0t1',
    branch: 'steward/dream-floor-2',
    editable: [GROUND, KITCHEN],
  });
  expect(opened.remaining[0]?.command).toBe('ward dream packet --floor 2');
  // With the dream open, a packet asked for nothing more takes its focus.
  expect((await packet()).focus).toBe(2);

  // Another dream while this one is open is refused, naming it.
  const second = await callWard(['dream', 'open'], ws);
  expect(second.exitCode).toBe(1);
  expect(second.stderr).toContain('a dream is already open (task f0t1, focused on floor 2)');

  // A change to a floor outside the focus refuses the record, writing nothing.
  const copy = join(ws, 'floors/0-workspace/f0t1-steward-dream-floor-2');
  writeFileSync(join(copy, GARDEN), '# moved away\n');
  writeFileSync(join(scratch, 'summary.md'), 'Tidied the kitchen.\n');
  const refused = await callWard(['dream', 'record', join(scratch, 'summary.md')], ws);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain(
    `the dream branch changes ${GARDEN} — a dream may change only ${GROUND} and ${KITCHEN}; ` +
      'nothing was recorded',
  );
  expect(gitOrThrow(copy, 'log', '-1', '--format=%s').stdout).toStartWith('Create');
  gitOrThrow(copy, 'checkout', '--', GARDEN);
  const recorded = dreamRecordShape.parse(
    await json(['dream', 'record', join(scratch, 'summary.md'), '--json']),
  );
  expect(recorded).toMatchObject({ number: 1, focus: 2, changed: [] });
  expect((await readDocument(copy, dreamRecordType('projects/0-workspace', 1))).data.focus).toBe(2);
});

// -- refusals --------------------------------------------------------------------

test.each([
  ['record with no dream open', [] as string[][], ['dream', 'record', 'S'], 'no dream is open'],
  [
    'a revision before the first recording',
    [['dream', 'open']],
    ['dream', 'record'],
    'the dream has not been recorded yet — the first recording needs the summary',
  ],
  [
    'an empty summary',
    [['dream', 'open']],
    ['dream', 'record', 'EMPTY'],
    'a dream needs a summary — the file is empty',
  ],
  [
    'a focus on a floor that does not exist',
    [],
    ['dream', 'packet', '--floor', '9'],
    'no project on floor 9',
  ],
])('refused: %s', async (_name, setup, argv, expected) => {
  await floorsWithNotes();
  writeFileSync(join(scratch, 'summary.md'), 'Tidied.\n');
  writeFileSync(join(scratch, 'empty.md'), '\n');
  for (const step of setup) await json([...step, '--json']);
  const result = await callWard(
    argv.map((word) =>
      word === 'S'
        ? join(scratch, 'summary.md')
        : word === 'EMPTY'
          ? join(scratch, 'empty.md')
          : word,
    ),
    ws,
  );
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(expected);
});

// -- dream due -------------------------------------------------------------------

test('dream due: notes past the size warn in doctor, and the workspace stays healthy', async () => {
  await floorsWithNotes();
  expect(dueFindings(await doctor())).toEqual([]);
  // Grow the kitchen past the size, one note at a time, as a floor does.
  const line = 'The pantry shelf by the window holds the jars of dried beans and lentils. ';
  const notes = Math.ceil((DREAM_CADENCE.bytes as number) / (line.length * 3)) + 1;
  for (let i = 0; i < notes; i += 1) {
    await json(['project', 'note', '2', `${line.repeat(3)}${i}`, '--json']);
  }
  const report = await doctor();
  expect(report.healthy).toBe(true);
  const [finding] = dueFindings(report);
  expect(finding?.severity).toBe('warn');
  expect(finding?.message).toMatch(
    new RegExp(
      `^the notes are due a dream: floor 2's notes are \\d+ bytes, past its size of ${DREAM_CADENCE.bytes} \\(Ward's default\\) — read what there is with ward dream packet, then: ward dream open --floor 2$`,
    ),
  );
  expect((await packet()).floors.find((found) => found.floor === 2)?.over).toBe(true);
  // Silent while a dream is open: the branch is the reminder.
  await json(['dream', 'open', '--floor', '2', '--json']);
  expect(dueFindings(await doctor())).toEqual([]);
});

test('dream due: the days since the last dream of every floor, while the notes have changed', async () => {
  await floorsWithNotes();
  const later = (days: number) => new Date(Date.now() + days * 86_400_000);
  // Never dreamt: the clock runs from the workspace's start.
  expect(await dreamDue(ws, later(DAYS - 1))).toBeUndefined();
  expect(await dreamDue(ws, later(DAYS + 1))).toMatchObject({
    over: [],
    days: DAYS + 1,
    command: 'ward dream open',
  });

  // A focused dream lands: it tidied one floor, and the clock does not reset.
  await landDream(['--floor', '2']);
  expect((await dreamDue(ws, later(DAYS + 1)))?.days).toBe(DAYS + 1);

  // A dream of every floor lands: the clock starts from it, and with no note
  // changed since, no number of days makes one due.
  await landDream([]);
  const through = (await packet()).since?.through ?? '';
  expect(await dreamDue(ws, later(DAYS + 60))).toBeUndefined();
  // A note added since: due once the days have passed, and the finding says
  // since when.
  await json(['project', 'note', '1', 'The rhubarb is ready in May.', '--json']);
  expect(await dreamDue(ws, later(DAYS + 1))).toMatchObject({
    days: expect.any(Number),
    since: through,
    command: 'ward dream open',
  });
});

test('dream cadence: set on the workspace record, read by the packet and the finding', async () => {
  await floorsWithNotes();
  const shown = dreamCadenceShape.parse(await json(['dream', 'cadence', '--json']));
  expect(shown).toEqual({
    scope: 'workspace',
    outcome: 'shown',
    recorded: {},
    effective: {
      bytes: { value: DREAM_CADENCE.bytes, from: 'default' },
      days: { value: DREAM_CADENCE.days, from: 'default' },
    },
    off: false,
  });
  // A size every floor's notes already pass: due at once, floor by floor.
  const set = dreamCadenceShape.parse(await json(['dream', 'cadence', '--bytes', '300', '--json']));
  expect(set).toMatchObject({ outcome: 'changed', recorded: { bytes: 300 } });
  expect(gitOrThrow(ws, 'log', '-1', '--format=%s').stdout).toStartWith(
    "Set the workspace's dream cadence: 300 bytes (ward ",
  );
  expect(readFileSync(join(ws, 'workspace.md'), 'utf8')).toContain(
    'cadence:\n  dream:\n    bytes: 300\n',
  );
  expect((await packet()).cadence).toEqual({ bytes: 300, days: DAYS });
  expect(dueFindings(await doctor())[0]?.message).toContain("floor 1's notes are");
  expect(
    dreamCadenceShape.parse(await json(['dream', 'cadence', '--bytes', '300', '--json'])).outcome,
  ).toBe('unchanged');
  // Off: nothing says the notes are due, and the record says so.
  expect(
    dreamCadenceShape.parse(await json(['dream', 'cadence', '--off', '--json'])),
  ).toMatchObject({
    recorded: { bytes: 'off', days: 'off' },
    off: true,
  });
  expect(dueFindings(await doctor())).toEqual([]);
  // Back to the defaults: the part, then the block, leave the record.
  await json(['dream', 'cadence', '--bytes', 'default', '--days', 'default', '--json']);
  expect(readFileSync(join(ws, 'workspace.md'), 'utf8')).not.toContain('cadence:');
  const bad = await callWard(['dream', 'cadence', '--bytes', 'lots'], ws);
  expect([bad.exitCode, bad.stderr]).toEqual([
    1,
    expect.stringContaining('--bytes takes a whole number from 1'),
  ]);
});

// -- the floor's number moves --------------------------------------------------

test('a renumber carries an open dream focused on the floor to its new number', async () => {
  await floorsWithNotes();
  await json(['dream', 'open', '--floor', '2', '--json']);
  const result = await callWard(['project', 'renumber', '2', '20'], ws);
  expect([result.stderr, result.exitCode]).toEqual(['', 0]);
  expect(
    readFileSync(join(ws, 'projects/0-workspace/tasks/t1-dream-floor-2/task.md'), 'utf8'),
  ).toContain('focus: 20\n');
  expect((await packet()).editable).toEqual([GROUND, 'projects/20-kitchen/notes.md']);
});

// -- search, and the format level ---------------------------------------------

test('a dream record found by search is named a dream, on the ground floor', () => {
  expect(
    placeHit(
      ws,
      { file: `qmd://record/${RECORD}`, title: 'Dream 1', score: 0.7, snippet: 'x' },
      [],
    ),
  ).toEqual({ path: RECORD, kind: 'dream', title: 'Dream 1', score: 0.7, snippet: 'x', floor: 0 });
});

test('a workspace below the dream level is told to upgrade before one opens', async () => {
  await floorsWithNotes();
  const file = join(ws, 'workspace.md');
  // The level a dream needs, asked of the code that decides it.
  const dreamLevel = levelNeededBy('task', { stewardship: 'dream' });
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(/^format: \d+$/m, `format: ${dreamLevel - 1}`),
  );
  gitOrThrow(ws, 'commit', '-am', 'A workspace no upgrade has raised yet');
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  // The packet needs no new shape and answers.
  expect((await callWard(['dream', 'packet'], ws)).exitCode).toBe(0);
  const refused = await callWard(['dream', 'open'], ws);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain(`this task record needs workspace format ${dreamLevel}`);
  const cadence = await callWard(['dream', 'cadence', '--days', '7'], ws);
  expect(cadence.exitCode).toBe(1);
  expect(cadence.stderr).toContain(`this workspace record needs workspace format ${dreamLevel}`);
  expect(refused.stderr).toContain('raise it first, with: ward workspace upgrade');
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
});

// -- setup ------------------------------------------------------------------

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
});

afterAll(() => removeDir(scratch));

/**
 * Two floors with notes a dream has work in: the garden says the same thing
 * twice, and the kitchen holds a note that stopped being true and one that
 * belongs in the garden.
 */
async function floorsWithNotes(): Promise<void> {
  await openProject(ws, 'garden');
  await openProject(ws, 'kitchen');
  for (const [floor, text] of [
    ['1', 'Water the tomatoes at dawn.'],
    ['1', 'The compost bin wants turning weekly.'],
    ['1', 'Water tomatoes early, before the heat.'],
    ['2', 'The oven runs 15 degrees hot.'],
    ['2', 'Use the marmalade crock for preserves.'],
    ['2', 'The garden hose at the north tap leaks.'],
  ] as const) {
    await json(['project', 'note', floor, text, '--json']);
  }
}

function tidyKitchen(): void {
  const file = join(ws, COPY, KITCHEN);
  writeFileSync(
    file,
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !line.includes('marmalade'))
      .join('\n'),
  );
}

/** Open a dream, change one note, record it, merge it, close it. */
async function landDream(focus: string[]): Promise<void> {
  const opened = dreamOpenShape.parse(await json(['dream', 'open', ...focus, '--json']));
  const file = join(ws, opened.path, opened.editable.at(-1) ?? '');
  writeFileSync(file, `${readFileSync(file, 'utf8')}- 2026-12-01 — Tidied.\n`);
  writeFileSync(join(scratch, 'summary.md'), 'Tidied.\n');
  await json(['dream', 'record', join(scratch, 'summary.md'), '--json']);
  expect((await callWard(['workspace', 'merge', opened.branch], ws)).exitCode).toBe(0);
  expect((await callWard(['task', 'close', opened.task], ws)).exitCode).toBe(0);
}

async function json(argv: string[]): Promise<unknown> {
  const result = await callWard(argv, ws);
  expect([argv.join(' '), result.stderr, result.exitCode]).toEqual([argv.join(' '), '', 0]);
  return JSON.parse(result.stdout);
}

async function packet() {
  return dreamPacketShape.parse(await json(['dream', 'packet', '--json']));
}

async function doctor() {
  const result = await callWard(['doctor', '--json'], ws);
  return doctorShape.parse(JSON.parse(result.stdout));
}

function dueFindings(report: Awaited<ReturnType<typeof doctor>>) {
  return report.workspace.filter((finding) => finding.check === 'dream due');
}
