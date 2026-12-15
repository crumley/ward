// A floor's own dream size (design/0120-note-dates-and-floor-dream-size/): the
// size a floor's notes may reach before a dream is due is a workspace default
// that a floor's record may raise or lower, never turn off
// (design/0130-floor-size-and-brief-append/); the clock stays the workspace's. Set with `ward dream cadence --floor`, honoured by the packet
// and by doctor's `dream due`, kept by every other verb that rewrites the
// floor's record, and guarded by its own format level.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { doctorShape, dreamCadenceShape, dreamPacketShape } from '../../src/cli/schema.ts';
import { readDocument, writeDocument } from '../../src/store/document.ts';
import { levelNeededBy } from '../../src/store/format.ts';
import { projectRecordType } from '../../src/store/types.ts';
import { CADENCE_FORMAT_LEVEL } from '../../src/workspace/cadence.ts';
import {
  DREAM_CADENCE,
  FLOOR_DREAM_FORMAT_LEVEL,
  resolveDreamCadence,
} from '../../src/workspace/dream.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import { openProject, readProjects } from '../../src/workspace/projects.ts';
import { applyGitTestEnv, callWard, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

const GARDEN_RECORD = 'projects/1-garden/project.md';
const KITCHEN_RECORD = 'projects/2-kitchen/project.md';

// -- resolution ------------------------------------------------------------------

test.each([
  ['nothing set: Ward default', undefined, undefined, DREAM_CADENCE.bytes, 'default'],
  ['the workspace sets it', { bytes: 9000 }, undefined, 9000, 'workspace'],
  ['the floor overrides the workspace', { bytes: 9000 }, { bytes: 36000 }, 36000, 'floor'],
  ['the floor overrides Ward', undefined, { bytes: 36000 }, 36000, 'floor'],
  // A floor's `off`, written before it was refused, is no size of its own.
  [
    'a floor recorded off is held to the workspace',
    { bytes: 9000 },
    { bytes: 'off' as const },
    9000,
    'workspace',
  ],
  [
    'a floor recorded off is held to Ward',
    undefined,
    { bytes: 'off' as const },
    DREAM_CADENCE.bytes,
    'default',
  ],
  ['the workspace turns it off for every floor', { bytes: 'off' as const }, {}, 'off', 'workspace'],
  ['an empty floor part inherits', { bytes: 9000 }, {}, 9000, 'workspace'],
] as const)('a floor size resolves — %s', (_name, workspace, floor, value, from) => {
  const resolved = resolveDreamCadence(workspace, floor);
  expect(resolved.bytes).toEqual({ value, from });
  // The clock is never a floor's.
  expect(resolved.days.from).not.toBe('floor');
});

test("the format level: a floor's dream part needs its own level; its reflection part does not", () => {
  expect(levelNeededBy('project', { cadence: { dream: { bytes: 36000 } } })).toBe(
    FLOOR_DREAM_FORMAT_LEVEL,
  );
  expect(levelNeededBy('project', { cadence: { reflection: { tasks: 3 } } })).toBe(
    CADENCE_FORMAT_LEVEL,
  );
});

// -- the verb, the packet and the finding -------------------------------------------

test("dream cadence --floor sets a floor's size; the packet and doctor hold that floor to it", async () => {
  const set = dreamCadenceShape.parse(
    await json(['dream', 'cadence', '--floor', '2', '--bytes', '100', '--json']),
  );
  expect(set).toEqual({
    scope: 'floor',
    floor: 2,
    outcome: 'changed',
    recorded: { bytes: 100 },
    effective: {
      bytes: { value: 100, from: 'floor' },
      days: { value: DREAM_CADENCE.days, from: 'default' },
    },
    off: false,
  });
  expect(gitOrThrow(ws, 'log', '-1', '--format=%s').stdout).toStartWith(
    'Set the dream size of floor 2: 100 bytes (ward ',
  );
  expect(readFileSync(join(ws, KITCHEN_RECORD), 'utf8')).toContain(
    'cadence:\n  dream:\n    bytes: 100\n',
  );
  // Asking again changes nothing; showing it reads the same.
  expect(
    dreamCadenceShape.parse(
      await json(['dream', 'cadence', '--floor', 'kitchen', '--bytes', '100', '--json']),
    ).outcome,
  ).toBe('unchanged');
  expect(
    dreamCadenceShape.parse(await json(['dream', 'cadence', '--floor', '2', '--json'])),
  ).toMatchObject({ outcome: 'shown', recorded: { bytes: 100 } });
  // The workspace's own reading is untouched.
  expect(dreamCadenceShape.parse(await json(['dream', 'cadence', '--json'])).recorded).toEqual({});

  const floors = (await packet()).floors;
  expect(floors.map((notes) => [notes.floor, notes.limit, notes.over])).toEqual([
    [0, { value: DREAM_CADENCE.bytes, from: 'default' }, false],
    [1, { value: DREAM_CADENCE.bytes, from: 'default' }, false],
    [2, { value: 100, from: 'floor' }, true],
  ]);
  expect(dueMessages(await doctor())).toEqual([
    expect.stringMatching(
      /^the notes are due a dream: floor 2's notes are \d+ bytes, past its size of 100 \(the floor's own\) — .* then: ward dream open --floor 2$/,
    ),
  ]);
  const shown = await callWard(['dream', 'packet'], ws);
  expect(shown.stdout).toContain("held to 100 bytes, set on the floor's record");

  // Back to the default: the part, then the block, leave the floor's record.
  await json(['dream', 'cadence', '--floor', '2', '--bytes', 'default', '--json']);
  expect(readFileSync(join(ws, KITCHEN_RECORD), 'utf8')).not.toContain('cadence:');
  expect(dueMessages(await doctor())).toEqual([]);
});

test("a floor's size off is refused in every spelling, and the workspace-wide off is unchanged", async () => {
  await json(['dream', 'cadence', '--floor', '1', '--bytes', '100', '--json']);
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  for (const argv of [
    ['dream', 'cadence', '--floor', '1', '--bytes', 'off'],
    ['dream', 'cadence', '--floor', 'garden', '--bytes', 'off', '--json'],
    ['dream', 'cadence', '--floor', '1', '--off'],
    ['dream', 'cadence', '--floor', '1', '--off', '--bytes', '9'],
  ]) {
    const refused = await callWard(argv, ws);
    expect([argv.join(' '), refused.exitCode, refused.stdout]).toEqual([argv.join(' '), 1, '']);
    expect(refused.stderr).toContain(
      'dream size off, and a floor may raise or lower the size its notes may reach but never turn it off',
    );
    expect(refused.stderr).toContain(
      argv.includes('--off') ? '--off with --floor' : '--bytes off with --floor',
    );
    // It names what a floor may do, and the form that turns the size off everywhere.
    expect(refused.stderr).toContain('ward dream cadence --floor 1 --bytes default');
    expect(refused.stderr).toContain('every floor: ward dream cadence --bytes off');
  }
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
  expect(
    dreamCadenceShape.parse(await json(['dream', 'cadence', '--floor', '1', '--json'])).recorded,
  ).toEqual({ bytes: 100 });

  // The workspace may still turn the size off, for every floor, and --off still turns both off.
  const everywhere = dreamCadenceShape.parse(
    await json(['dream', 'cadence', '--bytes', 'off', '--json']),
  );
  expect(everywhere.effective.bytes).toEqual({ value: 'off', from: 'workspace' });
  const both = dreamCadenceShape.parse(await json(['dream', 'cadence', '--off', '--json']));
  expect(both).toMatchObject({ recorded: { bytes: 'off', days: 'off' }, off: true });
});

test('a floor recorded off before the refusal is held to the workspace, and doctor says so once', async () => {
  await json(['dream', 'cadence', '--bytes', '100', '--json']);
  for (const record of [GARDEN_RECORD, KITCHEN_RECORD]) recordFloorOff(record);
  gitOrThrow(ws, 'commit', '-am', 'Floors an older Ward turned off');

  const floors = (await packet()).floors;
  expect(floors.map((notes) => [notes.floor, notes.limit, notes.over])).toEqual([
    [0, { value: 100, from: 'workspace' }, true],
    [1, { value: 100, from: 'workspace' }, true],
    [2, { value: 100, from: 'workspace' }, true],
  ]);
  const report = await doctor();
  expect(sizeMessages(report)).toEqual([
    "floor 1, floor 2 have their dream size recorded as off, which a floor may no longer do — held to the workspace's size instead; clear it: ward dream cadence --floor 1 --bytes default; ward dream cadence --floor 2 --bytes default",
  ]);
  const [due] = dueMessages(report);
  expect(due).toContain("floor 1's notes are");
  expect(due).toContain("floor 2's notes are");

  // Shown, the floor reads as the workspace's, and the record's off is named with its remedy.
  const shown = dreamCadenceShape.parse(await json(['dream', 'cadence', '--floor', '1', '--json']));
  expect(shown).toMatchObject({
    recorded: { bytes: 'off' },
    effective: { bytes: { value: 100, from: 'workspace' } },
  });
  const said = await callWard(['dream', 'cadence', '--floor', '1'], ws);
  expect(said.stdout).toContain(
    "floor 1's record turns its size off, which a floor may not do: it is held to the workspace's size — clear it: ward dream cadence --floor 1 --bytes default",
  );

  // Clearing it, or setting a size, is how the finding goes.
  await json(['dream', 'cadence', '--floor', '1', '--bytes', 'default', '--json']);
  await json(['dream', 'cadence', '--floor', '2', '--bytes', '36000', '--json']);
  expect(readFileSync(join(ws, GARDEN_RECORD), 'utf8')).not.toContain('cadence:');
  expect(sizeMessages(await doctor())).toEqual([]);
});

test("other verbs that rewrite a floor's record keep its dream size", async () => {
  await json(['dream', 'cadence', '--floor', '2', '--bytes', '36000', '--json']);
  await json(['reflection', 'cadence', '--floor', '2', '--tasks', '3', '--json']);
  expect(readFileSync(join(ws, KITCHEN_RECORD), 'utf8')).toContain(
    'cadence:\n  reflection:\n    tasks: 3\n  dream:\n    bytes: 36000\n',
  );
  await json(['reflection', 'cadence', '--floor', '2', '--tasks', 'default', '--json']);
  const renumbered = await callWard(['project', 'renumber', '2', '20'], ws);
  expect([renumbered.stderr, renumbered.exitCode]).toEqual(['', 0]);
  expect(
    dreamCadenceShape.parse(await json(['dream', 'cadence', '--floor', '20', '--json'])).recorded,
  ).toEqual({ bytes: 36000 });
});

const refusals: ReadonlyArray<readonly [string, string[], string]> = [
  [
    'the clock with a floor',
    ['dream', 'cadence', '--floor', '2', '--days', '7'],
    'one clock for the whole workspace',
  ],
  [
    'a bad size',
    ['dream', 'cadence', '--floor', '2', '--bytes', 'lots'],
    '--bytes takes a whole number from 1',
  ],
  ['a closed floor', ['dream', 'cadence', '--floor', '3', '--bytes', '9'], 'floor 3 is closed'],
];

for (const [name, argv, refusal] of refusals) {
  test(`dream cadence --floor refuses ${name}, writing nothing`, async () => {
    await openProject(ws, 'cellar');
    await closeFloor(3);
    const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
    const result = await callWard(argv, ws);
    expect([result.exitCode, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain(refusal);
    expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
  });
}

test("a workspace below the floor size's level is told to upgrade, and every floor keeps the workspace's size", async () => {
  lowerFormat(FLOOR_DREAM_FORMAT_LEVEL - 1);
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  const refused = await callWard(['dream', 'cadence', '--floor', '2', '--bytes', '100'], ws);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain(
    `this project record needs workspace format ${FLOOR_DREAM_FORMAT_LEVEL}`,
  );
  expect(refused.stderr).toContain('raise it first, with: ward workspace upgrade');
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
  // A floor part written by a newer Ward elsewhere is not read below the
  // level: the floor is held to the workspace's size, as an older Ward holds it.
  const record = join(ws, KITCHEN_RECORD);
  writeFileSync(
    record,
    readFileSync(record, 'utf8').replace(/^---\n/, '---\ncadence:\n  dream:\n    bytes: 100\n'),
  );
  const kitchen = (await packet()).floors.find((notes) => notes.floor === 2);
  expect(kitchen?.limit).toEqual({ value: DREAM_CADENCE.bytes, from: 'default' });
  expect(dueMessages(await doctor())).toEqual([]);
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
  await openProject(ws, 'garden');
  await openProject(ws, 'kitchen');
  for (const [floor, text] of [
    ['1', 'Water the tomatoes at dawn.'],
    ['2', 'The oven runs 15 degrees hot.'],
  ] as const) {
    await json(['project', 'note', floor, text, '--json']);
  }
});

afterAll(() => removeDir(scratch));

/** Close a floor in the record: no verb closes a project. */
async function closeFloor(floor: number): Promise<void> {
  const project = (await readProjects(ws)).find((found) => found.record.floor === floor);
  if (project === undefined) throw new Error(`no floor ${floor}`);
  const type = projectRecordType(project.dir);
  const document = await readDocument(ws, type);
  await writeDocument(ws, type, {
    data: { ...document.data, state: 'closed' },
    body: document.body,
  });
  gitOrThrow(ws, 'commit', '-am', `close floor ${floor}`);
}

function lowerFormat(level: number): void {
  const file = join(ws, 'workspace.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^format: \d+$/m, `format: ${level}`));
  gitOrThrow(ws, 'commit', '-am', 'A workspace no upgrade has raised yet');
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

function sizeMessages(report: Awaited<ReturnType<typeof doctor>>): string[] {
  return report.workspace
    .filter((finding) => finding.check === 'dream size')
    .map((finding) => finding.message);
}

/** Write a floor's size as off, as a Ward before the refusal could: no verb writes it now. */
function recordFloorOff(relPath: string): void {
  const record = join(ws, relPath);
  writeFileSync(
    record,
    readFileSync(record, 'utf8').replace(/^---\n/, '---\ncadence:\n  dream:\n    bytes: off\n'),
  );
}

function dueMessages(report: Awaited<ReturnType<typeof doctor>>): string[] {
  return report.workspace
    .filter((finding) => finding.check === 'dream due')
    .map((finding) => finding.message);
}
