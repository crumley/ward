// The self-describing contract (design/0008-json-shape-home/): `ward schema`
// emits the JSON Schema of every --json verb's output, and the schema is
// proven against the tool's own live output — each read verb is run against a
// real workspace and its document validated, strictly, under the shape the
// schema is emitted from. The table derives each read verb's argv from its
// registry key, so a future --json read verb is covered by adding its
// registry row, not by editing this file. The mutation verbs (0015) need
// arguments and sequencing, so their live proof is the sequenced suite in
// mutation-json.test.ts; the whole-contract and slice cases below still
// cover their schema documents.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { z } from 'zod';
import { jsonVerbShapes, readVerbShapes, sessionEventShape } from '../../src/cli/schema.ts';
import { sessionEventSchema } from '../../src/store/types.ts';
import { applyGitTestEnv, callWard, makeTempDir, removeDir } from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

const PR_URL = 'https://example.com/pr/1';

// -- the table: every --json read verb, validated live against its own schema

for (const [verb, shape] of Object.entries(readVerbShapes)) {
  const argv = [...verb.split(' '), '--json'];

  test(`${verb} --json: the live document validates against the verb's schema`, async () => {
    const result = await callWard(argv, ws);
    expect(result.exitCode).toBe(0);
    expect(() => shape.parse(JSON.parse(result.stdout))).not.toThrow();
  });

  test(`ward schema ${verb}: emits exactly the JSON Schema of the verb's shape`, async () => {
    const result = await callWard(['schema', ...verb.split(' ')], ws);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(JSON.parse(JSON.stringify(z.toJSONSchema(shape))));
  });
}

// -- the whole-contract document -------------------------------------------

// Spawn-bound, and deliberately so: proving the slice invariant means asking
// the real CLI once per registered verb, so this case's wall time tracks the
// contract's size and the machine's process startup — neither of which is what
// it asserts. It crossed bun's 5s default the moment the registry did, on a
// machine no slower than CI's (it lost the coin flip on one, at 30 spawns), and
// a timeout here would report a shape mismatch that never happened — so the
// deadline is pinned generously and named, because the growth is expected:
// every --json verb added adds a spawn.
const CONTRACT_CASE_TIMEOUT_MS = 30_000;

test(
  'ward schema: one document covering every --json verb, keyed by its CLI words',
  async () => {
    const result = await callWard(['schema'], ws);
    expect(result.exitCode).toBe(0);
    const contract = JSON.parse(result.stdout);
    expect(Object.keys(contract)).toEqual(Object.keys(jsonVerbShapes));
    for (const verb of Object.keys(jsonVerbShapes)) {
      // The slice invariant: the whole-contract entry is the one-verb document.
      const single = JSON.parse((await callWard(['schema', ...verb.split(' ')], ws)).stdout);
      expect(contract[verb]).toEqual(single);
    }
  },
  CONTRACT_CASE_TIMEOUT_MS,
);

test('ward schema is byte-identical across runs', async () => {
  const first = await callWard(['schema'], ws);
  const second = await callWard(['schema'], ws);
  expect(first.stdout).toBe(second.stdout);
});

test('ward schema needs no workspace — the contract is the build, not the record', async () => {
  const result = await callWard(['schema'], scratch);
  expect(result.exitCode).toBe(0);
  expect(Object.keys(JSON.parse(result.stdout))).toEqual(Object.keys(jsonVerbShapes));
});

test('an unknown verb is refused legibly, with nothing on stdout', async () => {
  const result = await callWard(['schema', 'flimflam'], ws);
  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain("no --json verb named 'flimflam'");
  expect(result.stderr).toContain('task list'); // the known verbs are named
});

test('the emitted schemas carry the 0005 stability policy', async () => {
  // Exact per build (`additionalProperties: false`) — the schema travels with
  // the binary that emits it — and optional fields are simply not required.
  const taskList = JSON.parse((await callWard(['schema', 'task', 'list'], ws)).stdout);
  // The listing is an object since 0036 — a windowed array could not say what
  // it left out — so the task shape is one level in, under `tasks`.
  expect(taskList.required).toEqual(['tasks', 'hidden']);
  const task = taskList.properties.tasks.items;
  expect(task.additionalProperties).toBe(false);
  expect(task.required).toEqual([
    'code',
    'address',
    'slug',
    'state',
    'prs',
    'inReview',
    'openedAt',
  ]);
  // `forge` is 0009's live-forge-state field: optional because it vanishes
  // whenever the forge cannot answer, like every forge-state field.
  for (const optional of ['floor', 'purpose', 'outcome', 'closedAt', 'forge']) {
    expect(Object.keys(task.properties)).toContain(optional);
    expect(task.required).not.toContain(optional);
  }
});

test('a session event is documented with exactly the fields and values it is recorded with', () => {
  // The recorded schema strips an unknown field and the --json one refuses it,
  // so a field known to the record alone makes every document with a trail fail.
  expect(Object.keys(sessionEventShape.shape).sort()).toEqual(
    Object.keys(sessionEventSchema.shape).sort(),
  );
  expect(sessionEventShape.shape.event.options).toEqual(sessionEventSchema.shape.event.options);
});

// -- setup ----------------------------------------------------------------
// One workspace with the full spine in flight — repo, project, task,
// worktree, session, linked PR — so every verb's live document has substance
// to validate, plus a bare scratch directory for the no-workspace case.

let scratch: string;
let ws: string;

beforeAll(async () => {
  applyGitTestEnv();
  scratch = makeTempDir();
  ws = join(scratch, 'ws');
  await preparedWorkspace(ws);

  const remote = join(scratch, 'remote.git');
  preparedRemote(remote, { branch: 'main', files: { 'README.md': 'demo\n' } });

  await callWard(['repo', 'add', remote, '--name', 'demo'], ws);
  await callWard(['project', 'open', 'agent-output'], ws); // floor 2 — the standing project holds 1
  await callWard(
    ['task', 'open', 'json-output', '--project', '2', '--purpose', 'machine-readable output'],
    ws,
  );
  await callWard(['worktree', 'create', 't1', '--repo', 'demo'], ws);
  await callWard(
    ['session', 'open', 't1', '--purpose', 'drive the feature', '--handle', 'claude:run'],
    ws,
  );
  await callWard(['task', 'pr', 't1', PR_URL], ws);
});

afterAll(() => {
  removeDir(scratch);
});
