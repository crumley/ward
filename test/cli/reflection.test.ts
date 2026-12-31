// A floor's reflection, through the spawned CLI (design/0069-floor-reflection/).
// The whole loop in a throwaway workspace: tasks close on a floor, the packet
// says what there is to read and where each session history stands, the
// vehicle opens, the agent's part is played by editing the notes in the
// worktree, the record is written on the branch, and the gated merge is what
// advances the cursor. Then the path where the human declines, the refusals,
// the hint at task close, and the format level the new shapes wait for.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  reflectionOpenShape,
  reflectionPacketShape,
  reflectionRecordShape,
  sessionMutationShape,
  statusShape,
  taskCloseShape,
} from '../../src/cli/schema.ts';
import { transcriptPath } from '../../src/harness/claude.ts';
import { readDocument } from '../../src/store/document.ts';
import { FORMAT_LEVEL } from '../../src/store/format.ts';
import { reflectionRecordType } from '../../src/store/types.ts';
import { taskAddress } from '../../src/workspace/address.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import { openProject } from '../../src/workspace/projects.ts';
import {
  REFLECTION_HINT_THRESHOLD,
  REFLECTION_SUMMARY_LIMIT,
} from '../../src/workspace/reflection.ts';
import { readTasks, resolveOpenTask } from '../../src/workspace/scan.ts';
import { keepBinding, recordAdoption, recordResume } from '../../src/workspace/sessions.ts';
import { workspaceMainLine } from '../../src/workspace/steward.ts';
import { closeTask, openTask } from '../../src/workspace/tasks.ts';
import { applyGitTestEnv, callWard, callWardEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

const NOTES = 'projects/1-demo/notes.md';
const RECORD = 'projects/1-demo/reflections/1.md';
const BRANCH = 'steward/reflect-floor-1';
const COPY = 'floors/0-workspace/f0t1-steward-reflect-floor-1';
const REX_BINDING = { block: 'block-1', hostId: 'host-1', instanceId: 'before' };
const TRANSCRIPT = 'a line of harness history that must never reach the record\n';

// -- the loop, end to end -----------------------------------------------------

test('close, packet, open, propose, record, preview, merge: the cursor advances with the merge', async () => {
  await floorWithHistory();

  // The packet before any vehicle: read-only, and it writes nothing.
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  const before = await packet();
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
  expect(before.since).toBeUndefined();
  expect(before.vehicle).toBeUndefined();
  expect(before.notes).toBe(NOTES);
  expect(before.editable).toEqual([NOTES, 'projects/0-workspace/notes.md']);
  expect(before.tasks.map((task) => [task.slug, task.outcome])).toEqual([
    ['read-here', 'delivered'],
    ['ran-elsewhere', 'abandoned'],
  ]);
  expect(before.tasks[0]?.dir).toBe('projects/1-demo/tasks/t1-read-here');
  expect(before.tasks[0]?.brief).toBe('projects/1-demo/tasks/t1-read-here/brief.md');
  expect(before.tasks[0]?.prs).toEqual(['https://example.com/pr/7']);
  // Each session: its trail, and where its history stands on THIS machine.
  expect(sessionsOf(before)).toEqual([
    ['read-here-1@test', 'closed', 'found'],
    ['read-here-2@test', 'closed', 'gone'],
    ['read-here-3@test', 'closed', 'unlocatable'],
    ['ran-elsewhere-1@other', 'closed', 'elsewhere'],
    ['f1-1@test', 'open', 'gone'],
  ]);
  const found = before.tasks[0]?.sessions[0];
  expect(found?.history).toEqual({
    standing: 'found',
    path: transcriptPath('here-1', ws, process.env),
    bytes: TRANSCRIPT.length,
  });
  expect(found?.events.map((event) => event.event)).toEqual(['opened', 'closed']);
  expect(before.unread).toEqual([
    'read-here-2@test',
    'read-here-3@test',
    'ran-elsewhere-1@other',
    'f1-1@test',
  ]);
  expect(before.open).toEqual([
    { address: 'f1t3', slug: 'still-open', state: 'active', openedAt: expect.any(String) },
  ]);

  // The vehicle: a ground-floor task marked as floor 1's reflection, and a
  // worktree of the workspace's own repository.
  const opened = reflectionOpenShape.parse(await json(['reflection', 'open', '1', '--json']));
  expect(opened).toMatchObject({
    floor: 1,
    outcome: 'opened',
    task: 'f0t1',
    branch: BRANCH,
    path: COPY,
    tasks: 2,
  });
  // The acts: read, rewrite the notes, carry repository lessons out as work on
  // the floor, then record.
  expect(opened.remaining.map((act) => act.step)).toEqual(['read', 'propose', 'deliver', 'record']);
  expect(opened.remaining[2]).toEqual({
    step: 'deliver',
    detail:
      'carry what is true of a repository the floor works on into it — its guidance, intent, ' +
      'skills or code — as a task and pull request on the floor that works on it (--repo ' +
      'opens it on the floor claiming the repository), and name each task when recording ' +
      '(--delivers ADDRESS, once for each, on any floor)',
    command: 'ward task open SLUG --repo NAME',
  });
  expect(
    readFileSync(join(ws, 'projects/0-workspace/tasks/t1-reflect-floor-1/task.md'), 'utf8'),
  ).toContain('stewardship: reflection\nreflects: 1\n');
  // Opening again finds the same one.
  expect(
    reflectionOpenShape.parse(await json(['reflection', 'open', '1', '--json'])),
  ).toMatchObject({
    outcome: 'reused',
    task: 'f0t1',
    branch: BRANCH,
  });

  // Work goes on while the reflection is read: a task closes after the
  // vehicle was cut. The copy is the window, so it waits for the next one.
  await closeTask(ws, 'f1t3', 'abandoned');
  expect((await packet()).tasks.map((task) => task.slug)).toEqual(['read-here', 'ran-elsewhere']);
  expect((await packet()).vehicle).toEqual({ task: 'f0t1', branch: BRANCH, path: COPY });

  // The agent's part: rewrite the notes in the copy, and hand over a summary.
  const notes = readFileSync(join(ws, COPY, NOTES), 'utf8');
  writeFileSync(join(ws, COPY, NOTES), `${notes}- 2026-11-16 — Name an owner at open.\n`);
  writeFileSync(join(scratch, 'summary.md'), '# What floor 1 learned\n\nName an owner.\n');
  const recorded = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', join(scratch, 'summary.md'), '--json']),
  );
  expect(recorded).toMatchObject({
    number: 1,
    outcome: 'recorded',
    task: 'f0t1',
    branch: BRANCH,
    path: RECORD,
    tasks: 2,
    sessions: 5,
    changed: [NOTES],
  });
  expect(recorded.unread).toEqual(before.unread);
  expect(recorded.remaining.map((act) => act.step)).toEqual([
    'review',
    'revise',
    'merge',
    'close',
    'decline',
  ]);
  expect(recorded.remaining[1]?.command).toBe('ward reflection record 1');
  expect(recorded.remaining[1]?.detail).toContain(`in ${COPY}`);

  // One commit on the branch carries the notes and the record together; the
  // main line holds neither yet, and the root is clean.
  expect(
    gitOrThrow(ws, 'rev-list', '--count', `${workspaceMainLine(ws)}..${BRANCH}`).stdout.trim(),
  ).toBe('1');
  expect(gitOrThrow(join(ws, COPY), 'status', '--porcelain').stdout).toBe('');
  expect(existsSync(join(ws, RECORD))).toBe(false);
  expect(readFileSync(join(ws, NOTES), 'utf8')).toBe(notes);
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');

  // What the record holds: ids and standings, the summary — no path, no text.
  const text = readFileSync(join(ws, COPY, RECORD), 'utf8');
  const record = (await readDocument(join(ws, COPY), reflectionRecordType('projects/1-demo', 1)))
    .data;
  expect(record).toEqual({
    type: 'reflection',
    floor: 1,
    number: 1,
    task: 'projects/0-workspace/tasks/t1-reflect-floor-1',
    machine: 'test',
    through: expect.any(String),
    tasks: [
      {
        dir: 'projects/1-demo/tasks/t1-read-here',
        outcome: 'delivered',
        closedAt: expect.any(String),
      },
      {
        dir: 'projects/1-demo/tasks/t2-ran-elsewhere',
        outcome: 'abandoned',
        closedAt: expect.any(String),
      },
    ],
    sessions: [
      { id: 'read-here-1@test', state: 'closed', history: 'found' },
      { id: 'read-here-2@test', state: 'closed', history: 'gone' },
      { id: 'read-here-3@test', state: 'closed', history: 'unlocatable' },
      { id: 'ran-elsewhere-1@other', state: 'closed', history: 'elsewhere' },
      { id: 'f1-1@test', state: 'open', history: 'gone' },
    ],
  });
  expect(text).toContain('# What floor 1 learned');
  expect(text).not.toContain(scratch); // no machine path
  expect(text).not.toContain('.jsonl');
  expect(text).not.toContain(TRANSCRIPT.trim());

  // Recording again replaces: same number, same interval, one more commit.
  writeFileSync(join(scratch, 'summary.md'), '# What floor 1 learned\n\nName an owner, early.\n');
  const again = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', join(scratch, 'summary.md'), '--json']),
  );
  expect(again).toMatchObject({ number: 1, outcome: 'replaced', tasks: 2, sessions: 5 });
  expect(again.changed).toEqual([NOTES]);

  // The review asks for a change: the notes are revised in the copy and
  // recorded with no summary (0098). The record stays byte for byte as it
  // was, and the revision is one more commit beside it.
  const written = readFileSync(join(ws, COPY, RECORD), 'utf8');
  const reviewed = readFileSync(join(ws, COPY, NOTES), 'utf8');
  writeFileSync(join(ws, COPY, NOTES), `${reviewed}- 2026-11-16 — Say who reviews, too.\n`);
  const revised = reflectionRecordShape.parse(await json(['reflection', 'record', '1', '--json']));
  expect(revised).toMatchObject({
    number: 1,
    outcome: 'revised',
    path: RECORD,
    tasks: 2,
    sessions: 5,
    changed: [NOTES],
  });
  expect(revised.unread).toEqual(before.unread);
  expect(readFileSync(join(ws, COPY, RECORD), 'utf8')).toBe(written);
  expect(gitOrThrow(join(ws, COPY), 'status', '--porcelain').stdout).toBe('');
  expect(gitOrThrow(join(ws, COPY), 'log', '-1', '--format=%s').stdout).toStartWith(
    'Revise reflection 1 of floor 1 (ward ',
  );
  expect(gitOrThrow(join(ws, COPY), 'show', '--name-only', '--format=', 'HEAD').stdout.trim()).toBe(
    NOTES,
  );
  // Asked again with nothing new: no commit, and it says so.
  const tip = gitOrThrow(join(ws, COPY), 'rev-parse', 'HEAD').stdout;
  const idle = await callWard(['reflection', 'record', '1'], ws);
  expect(idle.exitCode).toBe(0);
  expect(idle.stdout).toContain('nothing to revise');
  expect(gitOrThrow(join(ws, COPY), 'rev-parse', 'HEAD').stdout).toBe(tip);

  // The human's two acts: preview, then the gated merge.
  const preview = await callWard(['workspace', 'merge', BRANCH, '--preview'], ws);
  expect(preview.stdout).toContain(NOTES);
  expect(preview.stdout).toContain(RECORD);
  expect(preview.stdout).toContain('2 files changed');
  // Until the merge the cursor has not moved: status still counts both.
  expect(await unreflectedOnFloor1()).toBe(3);
  expect((await callWard(['workspace', 'merge', BRANCH], ws)).exitCode).toBe(0);
  expect(await unreflectedOnFloor1()).toBe(1);
  expect(readFileSync(join(ws, NOTES), 'utf8')).toContain('Name an owner at open.');
  expect((await callWard(['task', 'close', 'f0t1'], ws)).exitCode).toBe(0);

  // The next reflection starts where this one reached: the task closed
  // meanwhile, and the floor session that was still open when it was read.
  const after = await packet();
  expect(after.since).toEqual({
    number: 1,
    through: expect.any(String),
    path: RECORD,
    deliveries: [],
  });
  expect(after.vehicle).toBeUndefined();
  expect(after.tasks.map((task) => task.slug)).toEqual(['still-open']);
  expect(after.floorSessions.map((session) => session.id)).toEqual(['f1-1@test']);
  // A reflection's own task is never something to reflect on.
  expect((await packetOf(0)).tasks).toEqual([]);
});

// -- the ground floor's attending (design/0089-floor-attending/) ------------------

test("floor 0's packet reads the coordinator's sessions, recorded at workspace scope", async () => {
  await openProject(ws, 'demo');
  for (const argv of [
    ['session', 'open', '--purpose', 'coordinate', '--handle', 'claude:coord-1'],
    ['session', 'open', '--floor', '0', '--purpose', 'ground', '--handle', 'claude:ground-1'],
    ['session', 'open', '--floor', '1', '--purpose', 'the floor', '--handle', 'claude:floor-1'],
  ]) {
    expect((await callWard(argv, ws)).exitCode).toBe(0);
  }
  expect((await packetOf(0)).floorSessions.map((session) => session.id).sort()).toEqual([
    'f0-1@test',
    'workspace-1@test',
  ]);
  // Another floor's packet never carries the workspace's sessions.
  expect((await packetOf(1)).floorSessions.map((session) => session.id)).toEqual(['f1-1@test']);
});

// -- declining ----------------------------------------------------------------

test('declined: never merged, the cursor stays and the next reflection covers the same work', async () => {
  await floorWithHistory();
  const before = await packet();
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  appendFileSync(join(ws, COPY, NOTES), '- 2026-11-16 — A lesson the human will not take.\n');
  writeFileSync(join(scratch, 'summary.md'), 'Not persuasive.\n');
  expect(
    (await callWard(['reflection', 'record', '1', join(scratch, 'summary.md')], ws)).exitCode,
  ).toBe(0);

  // Declining is closing the task unmerged. Nothing of the proposal is on
  // the main line; the branch is left, as every stewardship branch is.
  expect((await callWard(['task', 'close', 'f0t1', '--outcome', 'abandoned'], ws)).exitCode).toBe(
    0,
  );
  expect(existsSync(join(ws, RECORD))).toBe(false);
  expect(readFileSync(join(ws, NOTES), 'utf8')).not.toContain('will not take');
  expect(existsSync(join(ws, COPY))).toBe(false);

  const after = await packet();
  expect(after.since).toBeUndefined();
  expect(after.tasks.map((task) => task.dir)).toEqual(before.tasks.map((task) => task.dir));

  // A new reflection of the floor is a new vehicle on a fresh branch, and it
  // is this floor's first reflection again.
  const reopened = reflectionOpenShape.parse(await json(['reflection', 'open', '1', '--json']));
  expect(reopened.outcome).toBe('opened');
  expect(reopened.branch).not.toBe(BRANCH);
  expect(reopened.tasks).toBe(2);
  const recorded = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', join(scratch, 'summary.md'), '--json']),
  );
  expect(recorded).toMatchObject({ number: 1, outcome: 'recorded', changed: [] });
});

// -- deliveries to the repositories (0101) -----------------------------------

test('deliveries: named and checked at record, added on revision, kept on re-record, read by the next packet, moved with the task', async () => {
  await floorWithHistory();
  await openProject(ws, 'other');
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  // The work the reflection carries out to the repositories: two tasks on
  // the floor, opened after the copy was cut.
  await openTask(ws, 'gate-rule', { floor: 1 });
  await openTask(ws, 'test-isolation', { floor: 1 });
  writeFileSync(join(scratch, 'summary.md'), 'Carry the gate rule out.\n');
  const summary = join(scratch, 'summary.md');
  const head = gitOrThrow(join(ws, COPY), 'rev-parse', 'HEAD').stdout;

  const refused = await callWard(
    ['reflection', 'record', '1', summary, '--delivers', 'f1t9', '--json'],
    ws,
  );
  expect([refused.exitCode, refused.stdout]).toEqual([1, '']);
  expect(refused.stderr).toContain('--delivers f1t9: no task at f1t9');
  expect(refused.stderr).toContain('nothing was recorded');
  expect(existsSync(join(ws, COPY, RECORD))).toBe(false);
  expect(gitOrThrow(join(ws, COPY), 'rev-parse', 'HEAD').stdout).toBe(head);

  const recorded = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', summary, '--delivers', 'f1t4', '--json']),
  );
  expect(recorded.deliveries).toEqual([
    {
      task: 'projects/1-demo/tasks/t4-gate-rule',
      address: 'f1t4',
      slug: 'gate-rule',
      state: 'active',
      prs: [],
    },
  ]);
  const doc = async () =>
    (await readDocument(join(ws, COPY), reflectionRecordType('projects/1-demo', 1))).data;
  expect((await doc()).deliveries).toEqual([{ task: 'projects/1-demo/tasks/t4-gate-rule' }]);
  const first = await doc();

  // After review, a revision may add a delivery: the record changes in that
  // field alone, and naming one already there adds nothing.
  const revised = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', '--delivers', 'f1t5', '--delivers', 'f1t4', '--json']),
  );
  expect(revised.outcome).toBe('revised');
  expect(revised.deliveries.map((delivery) => delivery.address)).toEqual(['f1t4', 'f1t5']);
  expect(await doc()).toEqual({
    ...first,
    deliveries: [
      { task: 'projects/1-demo/tasks/t4-gate-rule' },
      { task: 'projects/1-demo/tasks/t5-test-isolation' },
    ],
  });
  expect(gitOrThrow(join(ws, COPY), 'log', '-1', '--format=%s').stdout).toStartWith(
    'Revise reflection 1 of floor 1 (ward ',
  );
  const idle = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', '--delivers', 'f1t5', '--json']),
  );
  expect(idle.outcome).toBe('unchanged');

  // Recording again with a summary reads the window afresh and keeps them.
  const again = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', summary, '--json']),
  );
  expect(again.outcome).toBe('replaced');
  expect((await doc()).deliveries?.map((delivery) => delivery.task)).toEqual([
    'projects/1-demo/tasks/t4-gate-rule',
    'projects/1-demo/tasks/t5-test-isolation',
  ]);
  const plain = await callWard(['reflection', 'record', '1'], ws);
  expect(plain.stdout).toContain('delivers f1t4 gate-rule [active]');

  // Landed; the next packet starts by reading what the last one sent out.
  expect((await callWard(['workspace', 'merge', BRANCH], ws)).exitCode).toBe(0);
  expect((await callWard(['task', 'close', 'f0t1'], ws)).exitCode).toBe(0);
  await closeTask(ws, 'f1t4', 'delivered');
  const next = await packet();
  expect(
    next.since?.deliveries.map((delivery) => [delivery.address, delivery.state, delivery.outcome]),
  ).toEqual([
    ['f1t4', 'closed', 'delivered'],
    ['f1t5', 'active', undefined],
  ]);
  expect((await callWard(['reflection', 'packet', '1'], ws)).stdout).toContain(
    'reflection 1 delivered f1t5 test-isolation [active]',
  );

  // A delivery's task moved to another floor: the record follows it.
  const moved = await callWard(['task', 'move', 'f1t5', '--to', '2'], ws);
  expect([moved.stderr, moved.exitCode]).toEqual(['', 0]);
  const movedTo = await taskBySlug('test-isolation');
  expect(movedTo.dir).toStartWith('projects/2-other/tasks/');
  const landed = (await readDocument(ws, reflectionRecordType('projects/1-demo', 1))).data;
  expect(landed.deliveries).toEqual([
    { task: 'projects/1-demo/tasks/t4-gate-rule' },
    { task: movedTo.dir },
  ]);
  expect((await packet()).since?.deliveries[1]).toMatchObject({
    address: taskAddress(movedTo),
    slug: 'test-isolation',
    state: 'active',
  });
});

// -- deliveries after the merge (0133) ----------------------------------------

test('after the merge: a delivery is added to the landed reflection on the main line, add-only, and refused where it has no place', async () => {
  await floorWithHistory();
  writeFileSync(join(scratch, 'summary.md'), 'Carry the gate rule out.\n');
  const summary = join(scratch, 'summary.md');
  const refusedHere = async (argv: string[], says: string): Promise<void> => {
    const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
    const refused = await callWard([...argv, '--json'], ws);
    expect([argv.join(' '), refused.stdout, refused.exitCode]).toEqual([argv.join(' '), '', 1]);
    expect(refused.stderr).toContain(says);
    expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
    expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');
  };

  // No reflection has landed on the floor: there is nothing to add to.
  await refusedHere(
    ['reflection', 'record', '1', '--delivers', 'f1t3'],
    'floor 1 has no merged reflection to add a delivery to',
  );
  // Open and not merged: the deliveries belong on its branch, with the
  // first recording, which the existing form makes.
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  await refusedHere(
    ['reflection', 'record', '1', '--delivers', 'f1t3'],
    "floor 1's reflection is open and not yet merged, so its deliveries are named on its branch",
  );
  expect(existsSync(join(ws, COPY, RECORD))).toBe(false);
  expect(
    (await callWard(['reflection', 'record', '1', summary, '--delivers', 'f1t3'], ws)).exitCode,
  ).toBe(0);
  expect((await callWard(['workspace', 'merge', BRANCH], ws)).exitCode).toBe(0);

  // Merged, its task not yet closed: a lesson became a task afterwards.
  await openTask(ws, 'gate-rule', { floor: 1 });
  const landed = async () => await readDocument(ws, reflectionRecordType('projects/1-demo', 1));
  const before = await landed();
  const copyHead = gitOrThrow(join(ws, COPY), 'rev-parse', 'HEAD').stdout;
  const mainHead = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout.trim();
  const added = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', '--delivers', 'f1t4', '--json']),
  );
  expect(added).toMatchObject({
    outcome: 'delivered',
    landed: true,
    number: 1,
    task: 'f0t1',
    branch: workspaceMainLine(ws),
    path: RECORD,
    changed: [],
    remaining: [],
  });
  expect(added.alreadyNamed).toBeUndefined();
  expect(added.deliveries.map((delivery) => [delivery.address, delivery.state])).toEqual([
    ['f1t3', 'active'],
    ['f1t4', 'active'],
  ]);
  // One journal commit on the main line, changing the deliveries alone.
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD~1').stdout.trim()).toBe(mainHead);
  expect(added.commit).toBe(gitOrThrow(ws, 'rev-parse', '--short', 'HEAD').stdout.trim());
  expect(gitOrThrow(ws, 'log', '-1', '--format=%s').stdout).toStartWith(
    'Name a delivery of reflection 1 of floor 1 (ward ',
  );
  expect(gitOrThrow(ws, 'diff', '--name-only', 'HEAD~1', 'HEAD').stdout.trim()).toBe(RECORD);
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');
  expect(await landed()).toEqual({
    ...before,
    data: {
      ...before.data,
      deliveries: [
        { task: 'projects/1-demo/tasks/t3-still-open' },
        { task: 'projects/1-demo/tasks/t4-gate-rule' },
      ],
    },
  });
  // The branch is left as it was, and the task still closes on it.
  expect(gitOrThrow(join(ws, COPY), 'rev-parse', 'HEAD').stdout).toBe(copyHead);
  expect((await callWard(['task', 'close', 'f0t1'], ws)).exitCode).toBe(0);

  // Closed too: naming only tasks already listed adds nothing, and says so.
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  const idle = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', '--delivers', 'f1t4', '--delivers', 'f1t3', '--json']),
  );
  expect([idle.outcome, idle.alreadyNamed]).toEqual(['unchanged', ['f1t4', 'f1t3']]);
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
  const plain = await callWard(['reflection', 'record', '1', '--delivers', 'f1t3'], ws);
  expect([plain.stderr, plain.exitCode]).toEqual(['', 0]);
  expect(plain.stdout).toContain('unchanged reflection 1 of floor 1');
  expect(plain.stdout).toContain('already named, nothing added for: f1t3');

  // A repeat beside a new task: the new one goes on the end, nothing moves.
  await openTask(ws, 'test-isolation', { floor: 1 });
  const mixed = await callWard(
    ['reflection', 'record', '1', '--delivers', 'f1t3', '--delivers', 'f1t5'],
    ws,
  );
  expect([mixed.stderr, mixed.exitCode]).toEqual(['', 0]);
  expect(mixed.stdout).toContain('delivered — added to landed reflection 1 of floor 1');
  expect(mixed.stdout).toContain('already named, nothing added for: f1t3');
  expect((await landed()).data.deliveries?.map((delivery) => delivery.task)).toEqual([
    'projects/1-demo/tasks/t3-still-open',
    'projects/1-demo/tasks/t4-gate-rule',
    'projects/1-demo/tasks/t5-test-isolation',
  ]);
  await refusedHere(['reflection', 'record', '1', '--delivers', 'f1t9'], 'no task at f1t9');
  expect((await packet()).since?.deliveries.map((delivery) => delivery.address)).toEqual([
    'f1t3',
    'f1t4',
    'f1t5',
  ]);

  // The next reflection open and recorded on its branch: the existing form
  // applies there, and the landed record is left alone.
  await closeTask(ws, 'f1t4', 'delivered');
  const second = reflectionOpenShape.parse(await json(['reflection', 'open', '1', '--json']));
  expect((await callWard(['reflection', 'record', '1', summary], ws)).exitCode).toBe(0);
  const settled = await landed();
  const revised = reflectionRecordShape.parse(
    await json(['reflection', 'record', '1', '--delivers', 'f1t5', '--json']),
  );
  expect([revised.outcome, revised.number, revised.landed]).toEqual(['revised', 2, undefined]);
  expect(await landed()).toEqual(settled);
  expect(
    (
      await readDocument(join(ws, second.path), reflectionRecordType('projects/1-demo', 2))
    ).data.deliveries?.map((delivery) => delivery.task),
  ).toEqual(['projects/1-demo/tasks/t5-test-isolation']);
});

// -- deliveries on another floor (0116) ---------------------------------------

test("a ground-floor reflection delivers to another floor's tasks, and its record follows them through rename, renumber and move", async () => {
  await openProject(ws, 'demo');
  await openTask(ws, 'tidy-hosts', { floor: 0 });
  await closeTask(ws, 'f0t1', 'abandoned');
  const opened = reflectionOpenShape.parse(await json(['reflection', 'open', '0', '--json']));
  // The ground floor claims no repository, so the act's command routes by
  // the repository's claim rather than naming a floor.
  expect(opened.remaining.find((act) => act.step === 'deliver')?.command).toBe(
    'ward task open SLUG --repo NAME',
  );
  // The lessons belong in floor 1's repository: the tasks open there.
  await openTask(ws, 'gate-rule', { floor: 1 });
  await openTask(ws, 'test-isolation', { floor: 1 });
  const dirOf = async (address: string) => (await resolveOpenTask(ws, address)).dir;
  const gateRule = await dirOf('f1t1');
  writeFileSync(join(scratch, 'summary.md'), 'Carry the lessons to floor 1.\n');

  const recorded = reflectionRecordShape.parse(
    await json([
      'reflection',
      'record',
      '0',
      join(scratch, 'summary.md'),
      '--delivers',
      'f1t1',
      '--json',
    ]),
  );
  expect(recorded.deliveries).toEqual([
    { task: gateRule, address: 'f1t1', slug: 'gate-rule', state: 'active', prs: [] },
  ]);
  // A revision adds another floor's task the same way.
  const revised = reflectionRecordShape.parse(
    await json(['reflection', 'record', '0', '--delivers', 'f1t2', '--json']),
  );
  expect(revised.deliveries.map((delivery) => delivery.address)).toEqual(['f1t1', 'f1t2']);
  const branch = opened.branch;
  expect((await callWard(['workspace', 'merge', branch], ws)).exitCode).toBe(0);
  expect((await callWard(['task', 'close', opened.task], ws)).exitCode).toBe(0);

  // The landed record keeps each task's directory, which names its floor,
  // and every move of that floor or task rewrites it.
  const landed = async () =>
    (
      await readDocument(ws, reflectionRecordType('projects/0-workspace', recorded.number))
    ).data.deliveries?.map((delivery) => delivery.task);
  expect(await landed()).toEqual([gateRule, await dirOf('f1t2')]);
  const ok = async (argv: string[]): Promise<void> => {
    const result = await callWard(argv, ws);
    expect([argv.join(' '), result.stderr, result.exitCode]).toEqual([argv.join(' '), '', 0]);
  };
  await ok(['project', 'rename', '1', 'beta']);
  expect(await landed()).toEqual([await dirOf('f1t1'), await dirOf('f1t2')]);
  await ok(['project', 'renumber', '1', '22']);
  expect(await landed()).toEqual([await dirOf('f22t1'), await dirOf('f22t2')]);
  await ok(['task', 'move', 'f22t2', '--to', '0']);
  const movedTo = await taskBySlug('test-isolation');
  expect(await landed()).toEqual([await dirOf('f22t1'), movedTo.dir]);
  // The next packet of the ground floor reads them where they stand now.
  await closeTask(ws, 'f22t1', 'abandoned');
  expect(
    (await packetOf(0)).since?.deliveries.map((delivery) => [delivery.address, delivery.state]),
  ).toEqual([
    ['f22t1', 'closed'],
    [taskAddress(movedTo), 'active'],
  ]);
});

// -- reading what is there (0099) -------------------------------------------

test('the packet finds a history filed under another directory, sub-agents beside it, and a shared one once', async () => {
  await openProject(ws, 'demo');
  await openTask(ws, 'wide', { floor: 1 });
  const away = `away-${caseId}`;
  const shared = `shared-${caseId}`;
  for (const [purpose, handle] of [
    ['run in a checkout', away],
    ['the parent', shared],
    ['a sub-agent of it', shared],
  ] as const) {
    const opened = await callWard(
      ['session', 'open', 'f1t1', '--purpose', purpose, '--handle', `claude:${handle}`],
      ws,
    );
    expect([opened.stderr, opened.exitCode]).toEqual(['', 0]);
  }
  // A run started inside a repository's checkout is filed under that
  // directory, whatever directory its session recorded.
  const awayPath = transcriptPath(away, join(ws, 'repos', 'demo'), process.env);
  mkdirSync(dirname(awayPath), { recursive: true });
  writeFileSync(awayPath, 'a\n');
  expect(awayPath).not.toBe(transcriptPath(away, ws, process.env));
  // One run, recorded by two sessions, with two sub-agents beside it.
  const sharedPath = transcriptPath(shared, ws, process.env);
  const subagents = join(dirname(sharedPath), shared, 'subagents');
  mkdirSync(subagents, { recursive: true });
  writeFileSync(sharedPath, 'bb\n');
  writeFileSync(join(subagents, 'agent-b.jsonl'), 'dddd\n');
  writeFileSync(join(subagents, 'agent-a.jsonl'), 'ccc\n');
  writeFileSync(join(subagents, 'agent-a.meta.json'), '{}\n');
  await closeTask(ws, 'f1t1', 'delivered');

  const doc = await packet();
  const [first, parent, child] = doc.tasks[0]?.sessions ?? [];
  expect(first?.history).toEqual({ standing: 'found', path: awayPath, bytes: 2 });
  const sharedHistory = {
    standing: 'found' as const,
    path: sharedPath,
    bytes: 3,
    subagents: [
      { path: join(subagents, 'agent-a.jsonl'), bytes: 4 },
      { path: join(subagents, 'agent-b.jsonl'), bytes: 5 },
    ],
  };
  expect(parent?.history).toEqual({ ...sharedHistory, sharedWith: [child?.id ?? ''] });
  expect(child?.history).toEqual({ ...sharedHistory, sharedWith: [parent?.id ?? ''] });
  expect(doc.unread).toEqual([]);
  // Each file once: the shared run is not counted twice, its sub-agents are counted.
  expect(doc.readable).toEqual({ files: 4, bytes: 2 + 3 + 4 + 5 });

  const plain = await callWard(['reflection', 'packet', '1'], ws);
  expect(plain.stdout).toContain('readable here: 4 history files, 14 bytes');
  expect(plain.stdout).toContain(`+ 2 sub-agent transcripts (9 bytes) in ${subagents}`);
  expect(plain.stdout).toContain(`the same history as ${child?.id}`);
  // A record keeps standings only, never a path.
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  writeFileSync(join(scratch, 'summary.md'), 'Read it all.\n');
  expect(
    (await callWard(['reflection', 'record', '1', join(scratch, 'summary.md')], ws)).exitCode,
  ).toBe(0);
  const text = readFileSync(join(ws, COPY, RECORD), 'utf8');
  expect(text).not.toContain('subagents');
  expect(text).not.toContain('.jsonl');
});

// -- refusals -----------------------------------------------------------------

test('nothing closed, nothing to open: no vehicle is built for no work', async () => {
  await openProject(ws, 'demo');
  await openTask(ws, 'in-flight', { floor: 1 });
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;
  const refused = await callWard(['reflection', 'open', '1', '--json'], ws);
  expect(refused.exitCode).toBe(1);
  expect(refused.stdout).toBe('');
  expect(refused.stderr).toContain('nothing to reflect on yet');
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);

  writeFileSync(join(scratch, 'summary.md'), 'A summary.\n');
  const unopened = await callWard(['reflection', 'record', '1', join(scratch, 'summary.md')], ws);
  expect(unopened.exitCode).toBe(1);
  expect(unopened.stderr).toContain('no open reflection — open one first: ward reflection open 1');
  expect((await callWard(['reflection', 'packet', '9'], ws)).stderr).toContain(
    'no project on floor 9',
  );
});

test.each([
  ['an empty summary', '  \n', 'needs a summary'],
  ['a summary past the limit', 'x'.repeat(REFLECTION_SUMMARY_LIMIT + 1), 'holds at most'],
  ['front matter of its own', '---\ntype: reflection\n---\nbody\n', 'Ward writes the front matter'],
])('record refuses %s, writing nothing', async (_name, summary, says) => {
  await floorWithHistory();
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  writeFileSync(join(scratch, 'bad.md'), summary);
  const refused = await callWard(
    ['reflection', 'record', '1', join(scratch, 'bad.md'), '--json'],
    ws,
  );
  expect(refused.exitCode).toBe(1);
  expect(refused.stdout).toBe('');
  expect(refused.stderr).toContain(says);
  expect(existsSync(join(ws, COPY, RECORD))).toBe(false);
});

test('record with no summary refuses until the reflection has been recorded once (0098)', async () => {
  await floorWithHistory();
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  const head = gitOrThrow(join(ws, COPY), 'rev-parse', 'HEAD').stdout;
  const refused = await callWard(['reflection', 'record', '1', '--json'], ws);
  expect(refused.exitCode).toBe(1);
  expect(refused.stdout).toBe('');
  expect(refused.stderr).toContain(
    "floor 1's reflection has not been recorded yet — the first recording needs the summary: " +
      'ward reflection record 1 FILE',
  );
  expect(existsSync(join(ws, COPY, RECORD))).toBe(false);
  expect(gitOrThrow(join(ws, COPY), 'rev-parse', 'HEAD').stdout).toBe(head);
});

test('record refuses a branch that changes anything but the notes, committed or not', async () => {
  await floorWithHistory();
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  const copy = join(ws, COPY);
  writeFileSync(join(scratch, 'summary.md'), 'A summary.\n');
  const record = async () =>
    await callWard(['reflection', 'record', '1', join(scratch, 'summary.md')], ws);

  appendFileSync(join(copy, 'AGENTS.md'), 'an edit outside the set\n');
  writeFileSync(join(copy, 'projects/1-demo/extra.md'), 'a new file\n');
  const uncommitted = await record();
  expect(uncommitted.exitCode).toBe(1);
  expect(uncommitted.stderr).toContain(
    `the reflection branch changes AGENTS.md, projects/1-demo/extra.md — a reflection may ` +
      `change only ${NOTES} and projects/0-workspace/notes.md; nothing was recorded`,
  );
  expect(existsSync(join(copy, RECORD))).toBe(false);

  // Committing the stray change does not launder it.
  gitOrThrow(copy, 'add', '-A');
  gitOrThrow(copy, 'commit', '-m', 'stray');
  expect((await record()).stderr).toContain('the reflection branch changes AGENTS.md');

  // Inside the copy itself the verb refuses like every mutation: it is the
  // enclosing workspace's act.
  const inside = await callWard(['reflection', 'record', '1', join(scratch, 'summary.md')], copy);
  expect(inside.exitCode).toBe(1);
  expect(inside.stderr).toContain('stewardship copy');
});

// -- sessions hosted in Rex ---------------------------------------------------

test('a Rex-hosted trail, its binding and its adoption, is in the packet as session show gives it', async () => {
  const rex = { host: 'rex', binding: REX_BINDING };
  const trail = [
    { event: 'opened' },
    { event: 'resumed', ...rex },
    { event: 'resumed', ...rex, binding: { ...REX_BINDING, instanceId: 'after' }, by: 'host' },
  ];
  const [ofTask, ofFloor] = await rexHostedSessions();
  await closeTask(ws, 'f1t1', 'delivered');

  const doc = await packet();
  expect(doc.floorSessions.map((session) => session.id)).toEqual([ofFloor]);
  expect(doc.floorSessions[0]?.events).toMatchObject(trail);
  expect(doc.tasks[0]?.sessions[0]?.events).toMatchObject([...trail, { event: 'closed' }]);
  for (const [id, session] of [
    [ofTask, doc.tasks[0]?.sessions[0]],
    [ofFloor, doc.floorSessions[0]],
  ] as const) {
    const shown = sessionMutationShape.parse(await json(['session', 'show', id, '--json']));
    expect(session?.events).toEqual(shown.events ?? []);
  }
});

// -- the hint at task close ---------------------------------------------------

test('task close says when a floor has enough unreflected work, and never before', async () => {
  await openProject(ws, 'demo');
  const hints: string[] = [];
  for (let n = 1; n <= REFLECTION_HINT_THRESHOLD; n++) {
    await openTask(ws, `job-${n}`, { floor: 1 });
    const closed = await callWard(['task', 'close', `f1t${n}`, '--outcome', 'abandoned'], ws);
    expect(closed.exitCode).toBe(0);
    hints.push(closed.stdout.split('\n').find((line) => line.includes('reflection')) ?? '');
  }
  expect(hints).toEqual([
    ...Array.from({ length: REFLECTION_HINT_THRESHOLD - 1 }, () => ''),
    `floor 1 has ${REFLECTION_HINT_THRESHOLD} closed tasks no reflection has covered — ` +
      'see: ward reflection packet 1',
  ]);
  expect((await callWard(['status'], ws)).stdout).toContain(
    `· ${REFLECTION_HINT_THRESHOLD} closed tasks unreflected`,
  );

  // Under --json the hint is a field of the one document.
  const next = REFLECTION_HINT_THRESHOLD + 1;
  await openTask(ws, 'one-more', { floor: 1 });
  const doc = taskCloseShape.parse(
    await json(['task', 'close', `f1t${next}`, '--outcome', 'abandoned', '--json']),
  );
  expect(doc.reflection).toMatchObject({
    floor: 1,
    unreflected: REFLECTION_HINT_THRESHOLD + 1,
    reasons: ['tasks'],
    oldestDays: 0,
    cadence: { tasks: { value: 5, from: 'default' }, days: { value: 14, from: 'default' } },
    command: 'ward reflection packet 1',
  });

  // With the floor's reflection open the human has been told: no hint. And a
  // reflection's own close carries none.
  expect((await callWard(['reflection', 'open', '1'], ws)).exitCode).toBe(0);
  await openTask(ws, 'during', { floor: 1 });
  const during = taskCloseShape.parse(
    await json(['task', 'close', `f1t${next + 1}`, '--outcome', 'abandoned', '--json']),
  );
  expect(during.reflection).toBeUndefined();
  const own = taskCloseShape.parse(
    await json(['task', 'close', 'f0t1', '--outcome', 'abandoned', '--json']),
  );
  expect(own.reflection).toBeUndefined();
});

// -- the format level ---------------------------------------------------------

test('a workspace below the reflection level is told to upgrade before one opens', async () => {
  await floorWithHistory();
  expect(FORMAT_LEVEL).toBeGreaterThanOrEqual(2);
  const file = join(ws, 'workspace.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^format: \d+$/m, 'format: 1'));
  gitOrThrow(ws, 'commit', '-am', 'A workspace no upgrade has raised yet');
  const head = gitOrThrow(ws, 'rev-parse', 'HEAD').stdout;

  // Reading is not a new shape: the packet answers.
  expect((await packet()).tasks).toHaveLength(2);
  const refused = await callWard(['reflection', 'open', '1'], ws);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain('this task record needs workspace format 2');
  expect(refused.stderr).toContain('raise it first, with: ward workspace upgrade');
  expect(gitOrThrow(ws, 'rev-parse', 'HEAD').stdout).toBe(head);
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');
});

// -- setup ------------------------------------------------------------------

let scratch: string;
let ws: string;
let caseId = 0;
let claudeHome: string | undefined;

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
  // Session histories are looked for under the harness's own home: a
  // throwaway one, so `found` is a file this suite wrote.
  claudeHome = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(scratch, 'claude-home');
});

beforeEach(async () => {
  caseId += 1;
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
});

afterAll(() => {
  if (claudeHome === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = claudeHome;
  removeDir(scratch);
});

/**
 * Floor 1 with finished work to reflect on: `read-here` closed delivered with
 * a brief, a PR and three sessions (history found, gone, and no handle);
 * `ran-elsewhere` closed abandoned, its one session on another machine;
 * `still-open` in flight; and the floor's own session, still open.
 */
async function floorWithHistory(): Promise<void> {
  await openProject(ws, 'demo');
  await openTask(ws, 'read-here', { floor: 1 });
  await openTask(ws, 'ran-elsewhere', { floor: 1 });
  await openTask(ws, 'still-open', { floor: 1 });
  const ok = async (argv: string[], env?: Record<string, string>): Promise<void> => {
    const result = env === undefined ? await callWard(argv, ws) : await callWardEnv(argv, ws, env);
    expect([argv.join(' '), result.stderr, result.exitCode]).toEqual([argv.join(' '), '', 0]);
  };
  await ok(['session', 'open', 'f1t1', '--purpose', 'build it', '--handle', 'claude:here-1']);
  await ok(['session', 'open', 'f1t1', '--purpose', 'fix it', '--handle', 'claude:here-2']);
  await ok(['session', 'open', 'f1t1', '--purpose', 'no handle']);
  await ok(['session', 'open', 'f1t2', '--purpose', 'far away', '--handle', 'claude:there-1'], {
    WARD_MACHINE: 'other',
    WARD_GH: '/dev/null/gh',
    NO_COLOR: '1',
  });
  await ok([
    'session',
    'open',
    '--floor',
    '1',
    '--purpose',
    'the floor',
    '--handle',
    'claude:floor-1',
  ]);
  const history = transcriptPath('here-1', ws, process.env);
  mkdirSync(dirname(history), { recursive: true });
  writeFileSync(history, TRANSCRIPT);
  writeFileSync(join(scratch, 'brief.md'), 'Build the thing.\n');
  await ok(['task', 'brief', 'f1t1', join(scratch, 'brief.md')]);
  await ok(['task', 'pr', 'f1t1', 'https://example.com/pr/7']);
  await closeTask(ws, 'f1t1', 'delivered');
  await closeTask(ws, 'f1t2', 'abandoned');
}

/**
 * A session of task f1t1 and one of floor 1, each resumed in Rex and then
 * brought back by Rex itself after a restart: the events Ward's own writers
 * leave, with no Rex behind them. Answers their ids, the task's first.
 */
async function rexHostedSessions(): Promise<[string, string]> {
  await openProject(ws, 'demo');
  await openTask(ws, 'hosted', { floor: 1 });
  const hosted = async (scope: string[], handle: string): Promise<string> => {
    const argv = ['session', 'open', ...scope, '--purpose', 'in Rex', '--handle', handle, '--json'];
    const { id } = sessionMutationShape.parse(await json(argv));
    await recordResume(ws, id, {
      host: 'rex',
      withinLock: async (resumed) => {
        await keepBinding(ws, resumed, REX_BINDING);
      },
    });
    await recordAdoption(ws, id, 'rex', async () => ({ ...REX_BINDING, instanceId: 'after' }));
    return id;
  };
  return [await hosted(['f1t1'], 'claude:rex-1'), await hosted(['--floor', '1'], 'claude:rex-2')];
}

async function json(argv: string[]): Promise<unknown> {
  const result = await callWard(argv, ws);
  expect([argv.join(' '), result.stderr, result.exitCode]).toEqual([argv.join(' '), '', 0]);
  return JSON.parse(result.stdout);
}

async function packetOf(floor: number) {
  return reflectionPacketShape.parse(await json(['reflection', 'packet', String(floor), '--json']));
}

async function taskBySlug(slug: string) {
  const found = (await readTasks(ws)).find((task) => task.record.slug === slug);
  if (found === undefined) throw new Error(`no task ${slug}`);
  return found;
}

async function packet() {
  return await packetOf(1);
}

function sessionsOf(doc: Awaited<ReturnType<typeof packet>>): [string, string, string][] {
  return [...doc.tasks.flatMap((task) => task.sessions), ...doc.floorSessions].map((session) => [
    session.id,
    session.state,
    session.history.standing,
  ]);
}

async function unreflectedOnFloor1(): Promise<number | undefined> {
  const doc = statusShape.parse(await json(['status', '--all', '--json']));
  return doc.projects.find((project) => project.floor === 1)?.unreflected;
}
