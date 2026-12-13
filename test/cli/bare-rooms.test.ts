// A bare room is a human's shorthand, never a declared agent's
// (design/0123-bare-rooms-and-replacing-unresumable/): every verb that takes a
// task address refuses `t2` to an agent, naming the full address, before it
// reads or writes anything else; a person keeps the shorthand, and a close
// echoes the address the task held rather than the spelling typed. In-process,
// against one workspace for the refusals (they write nothing) and a fresh one
// for each case that writes.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { BareRoom, bareRoomRefusal, resolveTaskArgs, taskArg } from '../../src/cli/task-args.ts';
import { openProject } from '../../src/workspace/projects.ts';
import { openTask } from '../../src/workspace/tasks.ts';
import {
  applyGitTestEnv,
  callWard,
  callWardEnv,
  GIT_ENV,
  makeTempDir,
  removeDir,
} from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

const AGENT = { WARD_AGENT: '1' };
const URL = 'https://example.com/x/pull/9';

test.each([
  ['t2', true],
  ['T2', true],
  ['t2-statement-ingest', true],
  ['f1t2', false],
  ['F1T2', false],
  ['f1t2-statement-ingest', false],
  ['legacy-t2', false],
  ['not-an-address', false],
])('%p is a bare room: %p', (input, bare) => {
  const parsed = taskArg(input);
  expect(parsed instanceof BareRoom).toBe(bare);
  expect(parsed instanceof BareRoom ? parsed.input : parsed).toBe(input);
});

test('the refusal names the one holder, every holder, or none', async () => {
  const lead =
    'is a bare room, and a declared agent names a task by its full address (f<floor>t<room>)';
  expect((await bareRoomRefusal(shared, 'T2')).message).toBe(
    `t2 ${lead} — t2 is f1t2 (statement-ingest) now; pass f1t2`,
  );
  expect((await bareRoomRefusal(shared, 't1')).message).toBe(
    `t1 ${lead} — t1 is held by f1t1 (ledger-setup), f2t1 (intent-setup); pass the one you mean`,
  );
  expect((await bareRoomRefusal(shared, 't9')).message).toBe(
    `t9 ${lead} — no open task holds that room now; see: ward task list --json (address)`,
  );
});

test('a person keeps the shorthand: bare rooms pass through as typed, arrays too', async () => {
  const parsed = { action: 'x', code: taskArg('t2'), codes: [taskArg('t1'), taskArg('f2t1')] };
  const never = () => Promise.reject(new Error('the record is not read for a person'));
  expect(await resolveTaskArgs(parsed, false, never)).toEqual({
    action: 'x',
    code: 't2',
    codes: ['t1', 'f2t1'],
  });
  // Nothing bare: an agent's full addresses pass without reading the record either.
  const full = { code: taskArg('f1t2'), codes: [taskArg('legacy-t2')] };
  expect(await resolveTaskArgs(full, true, never)).toEqual({ code: 'f1t2', codes: ['legacy-t2'] });
});

test('every task-addressed verb refuses an agent its bare room, and writes nothing', async () => {
  const refusal = (await bareRoomRefusal(shared, 't2')).message;
  const before = head(shared);
  for (const argv of [
    ['task', 'show', 't2'],
    ['task', 'show', 't2', '--json'],
    ['task', 'pause', 't2'],
    ['task', 'resume', 't2'],
    ['task', 'close', 't2', '--outcome', 'abandoned'],
    ['task', 'pr', 't2', URL],
    ['task', 'move', 't2', '--to', '2'],
    ['session', 'open', 't2', '--purpose', 'work', '--handle', 'claude:x'],
    ['session', 'open', '--task', 't2', '--purpose', 'work', '--handle', 'claude:x'],
    ['worktree', 'rebase', 't2'],
    ['worktree', 'create', 't2', '--repo', 'ward'],
  ]) {
    const result = await callWardEnv(argv, shared, AGENT);
    expect({ argv, exitCode: result.exitCode, stdout: result.stdout }).toEqual({
      argv,
      exitCode: 1,
      stdout: '',
    });
    expect(result.stderr).toContain(refusal);
  }
  expect(head(shared)).toBe(before);
});

test('an agent passing the full address is served as before', async () => {
  const shown = await callWardEnv(['task', 'show', 'f1t2'], shared, AGENT);
  expect(shown.exitCode).toBe(0);
  expect(shown.stdout).toContain('f1t2 statement-ingest');
});

test('a person at a bare room is served, and the close echoes the full address', async () => {
  const ws = await fresh();
  const shown = await callWard(['task', 'show', 't2'], ws);
  expect(shown.exitCode).toBe(0);
  expect(shown.stdout).toContain('f1t2 statement-ingest');

  const closed = await callWard(['task', 'close', 't2', '--outcome', 'abandoned'], ws);
  expect(closed.exitCode).toBe(0);
  expect(closed.stdout).toContain('Closing task f1t2 — statement-ingest');
  expect(closed.stdout).toContain('Task f1t2 closed — abandoned.');
  expect(closed.stdout).not.toContain('task t2');
});

// -- setup ------------------------------------------------------------------
// Floor 1 holds rooms 1 and 2, floor 2 room 1: `t2` names one task, `t1` two,
// and `t9` none.

let scratch: string;
let shared: string;
let counter = 0;

beforeAll(async () => {
  applyGitTestEnv();
  scratch = makeTempDir();
  shared = await fresh();
});

afterAll(() => removeDir(scratch));

async function fresh(): Promise<string> {
  counter += 1;
  const ws = join(scratch, `case-${counter}`);
  await preparedWorkspace(ws);
  await openProject(ws, 'ledger'); // floor 1
  await openProject(ws, 'intent'); // floor 2
  for (const [floor, slug] of [
    [1, 'ledger-setup'],
    [1, 'statement-ingest'],
    [2, 'intent-setup'],
  ] as const) {
    await openTask(ws, slug, { floor });
  }
  return ws;
}

function head(ws: string): string {
  return Bun.spawnSync(['git', '-C', ws, 'rev-parse', 'HEAD'], {
    env: { ...process.env, ...GIT_ENV },
  })
    .stdout.toString()
    .trim();
}
