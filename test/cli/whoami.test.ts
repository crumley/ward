// `ward whoami` (design/0104-whoami/): one read that says which session the
// caller's declaration names, whether the record, the machine and the harness
// run bear it out, the floor and task that session answers for, the hand-offs
// waiting on it and the ones it sent that nobody took up, what to read before
// it works, and how the installed guidance stands. Through the CLI in-process;
// no session here is launched, so each is recorded with a handle of its own.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pkg from '../../package.json' with { type: 'json' };
import { sessionMutationShape, whoamiShape } from '../../src/cli/schema.ts';
import { FORMAT_LEVEL } from '../../src/store/format.ts';
import { addRepository } from '../../src/workspace/repos.ts';
import { LEGACY_AGENTS_MD } from '../fixtures/legacy.ts';
import {
  applyGitTestEnv,
  type CliResult,
  callWard,
  callWardEnv,
  makeTempDir,
  NO_GH,
  removeDir,
} from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

const RUN = '0f8fad5b-d9cb-469f-a165-70867728950e';
const OTHER_RUN = '7afd289d-7762-480b-9f0a-8b1c4fccc3ca';

// -- who is asking --------------------------------------------------------------

test('a human who declared nothing is told so, and nothing is refused', async () => {
  const result = await callWardEnv(['whoami'], ws, { NO_COLOR: '1' });
  expect(result.exitCode).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout.split('\n').slice(0, 2)).toEqual([
    'no session declared — a human caller, on test',
    `  workspace   ${ws}`,
  ]);
  const document = await whoami({});
  expect(document).toMatchObject({ standing: 'human', attending: false, checks: [] });
  expect(document.declared).toBeUndefined();
  expect(document.session).toBeUndefined();
});

test('a declaration that names no session says how to record one', async () => {
  const result = await as('1', ['whoami']);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('WARD_AGENT=1 names no session in this workspace');
  expect(result.stdout).toContain('record yourself before you work: ward session open ADDRESS');
  expect(await whoami({ WARD_AGENT: '1' })).toMatchObject({
    standing: 'unrecorded',
    declared: '1',
    candidates: [],
    checks: [{ check: 'record', outcome: 'mismatch', detail: "no session here has id '1'" }],
  });
});

test('an unrecorded declaration inside a recorded run is offered the sessions that run holds', async () => {
  const id = await taskSession('f1t1', RUN);
  const result = await callWardEnv(['whoami'], ws, {
    WARD_AGENT: '1',
    NO_COLOR: '1',
    CLAUDE_CODE_SESSION_ID: RUN,
  });
  expect(result.stdout).toContain(`  run         claude:${RUN}`);
  expect(result.stdout).toContain(
    `  recorded    this run is the handle of ${id} — set WARD_AGENT to yours`,
  );
  expect((await whoami({ WARD_AGENT: '1', CLAUDE_CODE_SESSION_ID: RUN })).candidates).toEqual([id]);
});

// -- a floor's session ------------------------------------------------------------

test("a floor's attending: its floor, what waits there, and what the floor sent", async () => {
  const attending = await floorSession(1);
  const coordinator = await coordinatorSession();
  // One hand-off arrives on floor 1, and floor 1 hands one to floor 2.
  expect((await as(coordinator, dispatch('from-above', 1))).exitCode).toBe(0);
  expect((await as(attending, dispatch('look-into-it', 2))).exitCode).toBe(0);

  const result = await callWardEnv(['whoami'], ws, {
    WARD_AGENT: attending,
    NO_COLOR: '1',
    CLAUDE_CODE_SESSION_ID: 'floor-1',
  });
  expect(result.exitCode).toBe(0);
  expect(result.stdout.trimEnd().split('\n')).toEqual([
    `${attending} — floor 1 alpha, its attending`,
    '  purpose     Coordinating floor 1 · opened <at>'.replace('<at>', openedText(result.stdout)),
    `  waiting     1 hand-off not picked up on floor 1: f1t2 from-above from session ${coordinator} — read one: ward task show ADDRESS`,
    '  sent        1 hand-off not picked up yet: f2t1 look-into-it to floor 2',
    '  read        AGENTS.md, floors/1-alpha/AGENTS.md, floors/1-alpha/notes.md',
    '  verified    record, machine, run',
  ]);

  const document = await whoami({ WARD_AGENT: attending });
  expect(document).toMatchObject({
    standing: 'open',
    declared: attending,
    session: { id: attending, scope: 'project', state: 'open', handle: 'claude:floor-1' },
    floor: { floor: 1, slug: 'alpha', color: 'blue', emoji: '🌊' },
    attending: true,
    read: ['AGENTS.md', 'floors/1-alpha/AGENTS.md', 'floors/1-alpha/notes.md'],
    guidance: { path: 'AGENTS.md', standing: 'current' },
  });
  expect(document.waiting.map((handOff) => [handOff.address, handOff.state])).toEqual([
    ['f1t2', 'pending'],
  ]);
  expect(document.sent.map((handOff) => [handOff.address, handOff.to])).toEqual([['f2t1', 2]]);
  expect(document.floorAttending).toBeUndefined();
  expect(document.task).toBeUndefined();
});

test('a picked-up hand-off stops waiting, on both floors', async () => {
  const sender = await floorSession(1);
  await floorSession(2);
  expect((await as(sender, dispatch('look-into-it', 2))).exitCode).toBe(0);
  expect((await whoami({ WARD_AGENT: 'f2-1@test' })).waiting).toHaveLength(1);
  await taskSession('f2t1', 'picker');
  expect((await whoami({ WARD_AGENT: 'f2-1@test' })).waiting).toEqual([]);
  expect((await whoami({ WARD_AGENT: sender })).sent).toEqual([]);
});

test("a floor's second general session is told who the attending is", async () => {
  const attending = await floorSession(1);
  const second = session(
    await callWard(
      ['session', 'open', '--floor', '1', '--purpose', 'second', '--handle', 'claude:b', '--json'],
      ws,
    ),
  );
  const result = await as(second, ['whoami']);
  expect(result.stdout.split('\n')[0]).toBe(
    `${second} — floor 1 alpha (its attending is ${attending})`,
  );
  expect(await whoami({ WARD_AGENT: second })).toMatchObject({
    attending: false,
    floorAttending: attending,
  });
});

test('a floor session working a task names the task, its brief and its worktree', async () => {
  await floorSession(1);
  const working = session(
    await callWard(
      ['session', 'open', '--task', 'f1t1', '--purpose', 'w', '--handle', 'claude:w', '--json'],
      ws,
    ),
  );
  const document = await whoami({ WARD_AGENT: working });
  expect(document.session?.scope).toBe('project');
  expect(document.attending).toBe(false);
  expect(document.task).toEqual({
    address: 'f1t1',
    slug: 'feature',
    state: 'active',
    brief: { path: 'projects/1-alpha/tasks/t1-feature/brief.md', standing: 'absent' },
    worktrees: [],
  });
});

// -- the coordinator ---------------------------------------------------------------

test("the coordinator is the ground floor's attending, and answers for floor 0's hand-offs", async () => {
  const coordinator = await coordinatorSession();
  const sender = await floorSession(1);
  expect((await as(sender, dispatch('upgrade-please', 0))).exitCode).toBe(0);
  const result = await as(coordinator, ['whoami']);
  expect(result.stdout.split('\n')[0]).toBe(
    `${coordinator} — workspace scope, the coordinator: the ground floor's attending`,
  );
  const document = await whoami({ WARD_AGENT: coordinator });
  expect(document).toMatchObject({
    session: { scope: 'workspace' },
    floor: { floor: 0, slug: 'workspace' },
    attending: true,
  });
  expect(document.waiting.map((handOff) => handOff.address)).toEqual(['f0t1']);
});

// -- a task's session ---------------------------------------------------------------

test('a task session: its task, the brief, the worktree, and the chain down to it', async () => {
  await Bun.write(brief, '# Build the feature\n\nAll of it.\n');
  expect((await callWard(['task', 'brief', 'f1t1', brief], ws)).exitCode).toBe(0);
  expect((await callWard(['worktree', 'create', 'f1t1'], ws)).exitCode).toBe(0);
  const parent = await floorSession(1);
  const id = session(
    await callWardEnv(['session', 'open', 'f1t1', '--purpose', 'build it', '--json'], ws, {
      WARD_AGENT: parent,
      CLAUDE_CODE_SESSION_ID: RUN,
    }),
  );
  // The floor has sent a hand-off: it is the floor's to chase, not this task session's.
  expect((await as(parent, dispatch('look-into-it', 2))).exitCode).toBe(0);

  const result = await callWardEnv(['whoami'], ws, {
    WARD_AGENT: id,
    NO_COLOR: '1',
    CLAUDE_CODE_SESSION_ID: RUN,
  });
  expect(result.stdout.trimEnd().split('\n')).toEqual([
    `${id} — task f1t1 on floor 1 alpha`,
    '  purpose     build it',
    `  parent      ${parent}`,
    '  task        f1t1 feature [active] — brief projects/1-alpha/tasks/t1-feature/brief.md',
    '  worktree    floors/1-alpha/f1t1-feature',
    '  read        AGENTS.md, floors/1-alpha/AGENTS.md, floors/1-alpha/notes.md, floors/1-alpha/f1t1-feature/AGENTS.md',
    '  verified    record, machine, run',
  ]);
  const document = await whoami({ WARD_AGENT: id, CLAUDE_CODE_SESSION_ID: RUN });
  expect(document).toMatchObject({
    session: { scope: 'task', parent },
    floor: { floor: 1 },
    attending: false,
    task: {
      address: 'f1t1',
      brief: { standing: 'typed' },
      worktrees: [{ path: 'floors/1-alpha/f1t1-feature', branch: 'feature' }],
    },
    waiting: [],
    sent: [],
  });
});

// -- what the declaration was held against ---------------------------------------------

test('a run that is not the recorded one is a mismatch, said with both handles', async () => {
  const id = await taskSession('f1t1', RUN);
  const result = await callWardEnv(['whoami'], ws, {
    WARD_AGENT: id,
    NO_COLOR: '1',
    CLAUDE_CODE_SESSION_ID: OTHER_RUN,
  });
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('  verified    record, machine\n');
  expect(result.stdout).toContain(
    `  mismatch    run: this run is claude:${OTHER_RUN}; the record's handle is claude:${RUN} — ` +
      'the conversation was cleared since it was recorded, or the declaration was inherited ' +
      'from another run',
  );
});

test('with no harness run to hold it against, the handle is unverified and says why', async () => {
  const id = await taskSession('f1t1', RUN);
  const checks = (await whoami({ WARD_AGENT: id })).checks;
  expect(checks.map((check) => [check.check, check.outcome])).toEqual([
    ['record', 'verified'],
    ['machine', 'verified'],
    ['run', 'unverified'],
  ]);
  expect((await as(id, ['whoami'])).stdout).toContain(
    '  unverified  run: this environment names no harness run to hold the handle against',
  );
});

test('a session recorded on another machine is a mismatch here', async () => {
  const id = await taskSession('f1t1', RUN);
  const checks = (await whoami({ WARD_AGENT: id, WARD_MACHINE: 'elsewhere' })).checks;
  expect(checks.find((check) => check.check === 'machine')).toEqual({
    check: 'machine',
    outcome: 'mismatch',
    detail: 'recorded on test; this machine is elsewhere',
  });
});

test('a closed session is still answered for, and reads as closed', async () => {
  const id = await taskSession('f1t1', RUN);
  expect((await callWard(['session', 'close', id], ws)).exitCode).toBe(0);
  const result = await as(id, ['whoami']);
  expect(result.exitCode).toBe(0);
  expect(result.stdout.split('\n')[0]).toBe(`${id} (closed) — task f1t1 on floor 1 alpha`);
  expect(result.stdout).toMatch(/ {2}mismatch {4}record: the session was closed at \S+Z\n/);
  const document = await whoami({ WARD_AGENT: id });
  expect(document).toMatchObject({ standing: 'closed', waiting: [], sent: [] });
});

// -- the installed guidance ------------------------------------------------------------

test('an untouched older default is named, with where the current text is and what brings it forward', async () => {
  writeFileSync(join(ws, 'AGENTS.md'), LEGACY_AGENTS_MD);
  const id = await taskSession('f1t1', RUN);
  const document = await whoami({ WARD_AGENT: id });
  expect(document.guidance.standing).toBe('stale');
  expect(document.guidance.era).toBeString();
  expect((await as(id, ['whoami'])).stdout).toMatch(
    / {2}guidance {4}AGENTS\.md is an older Ward's default \(.+\) — this build's text: ward guide workspace; ward workspace upgrade brings the file forward\n/,
  );
});

test("a workspace's own guidance is not Ward's to remark on", async () => {
  writeFileSync(join(ws, 'AGENTS.md'), '# Ours\n');
  const id = await taskSession('f1t1', RUN);
  expect((await whoami({ WARD_AGENT: id })).guidance).toEqual({
    path: 'AGENTS.md',
    standing: 'customized',
  });
  expect((await as(id, ['whoami'])).stdout).not.toContain('guidance');
});

// -- as a harness runs it at a session's start (design/0106-whoami-at-start/) -----------

test('--at-start: the same answer under one line that says what it is', async () => {
  const attending = await floorSession(1);
  const plain = await as(attending, ['whoami']);
  const result = await as(attending, ['whoami', '--at-start']);
  expect(result.exitCode).toBe(0);
  expect(result.stderr).toBe('');
  const [lead, ...rest] = result.stdout.split('\n');
  expect(lead).toBe(
    `[ward ${pkg.version}] where this session stands — \`ward whoami\` says it again, ` +
      "`ward guide` has this build's guidance",
  );
  expect(rest.join('\n')).toBe(plain.stdout);
  // Short enough to sit at the top of a session: a handful of lines, well under a kilobyte.
  expect(result.stdout.length).toBeLessThan(700);
});

test('a long queue is named by its oldest four and a count, so the answer stays short', async () => {
  const attending = await floorSession(2);
  const sender = await floorSession(1);
  for (const slug of ['one', 'two', 'three', 'four', 'five', 'six']) {
    expect((await as(sender, dispatch(slug, 2))).exitCode).toBe(0);
  }
  const result = await as(attending, ['whoami', '--at-start']);
  expect(result.stdout).toContain(
    '6 hand-offs not picked up on floor 2: f2t1 one from floor 1 (session f1-1@test), ' +
      'f2t2 two from floor 1 (session f1-1@test), f2t3 three from floor 1 (session f1-1@test), ' +
      'f2t4 four from floor 1 (session f1-1@test), and 2 more — read one: ward task show ADDRESS',
  );
  expect(result.stdout.length).toBeLessThan(900);
  expect((await whoami({ WARD_AGENT: attending })).waiting).toHaveLength(6); // the document has them all
});

test('--at-start says nothing to a caller the record cannot vouch for, and never fails', async () => {
  const silent = async (env: Record<string, string>, cwd: string) => {
    const result = await callWardEnv(['whoami', '--at-start'], cwd, { NO_COLOR: '1', ...env });
    expect([env, result.exitCode, result.stdout, result.stderr]).toEqual([env, 0, '', '']);
  };
  await silent({}, ws); // nothing declared: a harness run that is not a session
  await silent({ WARD_AGENT: '1' }, ws); // declared, unrecorded
  await silent({ WARD_AGENT: 'f9-9@elsewhere' }, ws); // an id inherited from another workspace
  await silent({ WARD_AGENT: 'f1-1@test' }, scratch); // outside any workspace: a refusal, swallowed
  // A workspace this build is too old to read is a refusal for every other verb.
  const record = join(ws, 'workspace.md');
  const text = await Bun.file(record).text();
  writeFileSync(record, text.replace(/^format: \d+$/m, `format: ${FORMAT_LEVEL + 1}`));
  expect((await as('1', ['whoami'])).exitCode).toBe(1);
  await silent({ WARD_AGENT: '1' }, ws);
});

test('--at-start is the harness asking, not the agent: it leaves no usage row', async () => {
  const attending = await floorSession(1);
  const rows = () => {
    const dir = join(ws, '.ward', 'telemetry');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => name.endsWith('.jsonl'))
      .flatMap((name) => readFileSync(join(dir, name), 'utf8').trim().split('\n'))
      .filter((line) => line.includes('whoami'));
  };
  await as(attending, ['whoami', '--at-start']);
  expect(rows()).toEqual([]);
  await as(attending, ['whoami']);
  expect(rows()).toHaveLength(1);
});

// -- scaffolding ------------------------------------------------------------------------

let scratch: string;
let ws: string;
let brief: string;
let counter = 0;

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
  brief = join(scratch, 'brief.md');
});

afterAll(() => removeDir(scratch));

beforeEach(async () => {
  counter += 1;
  ws = join(scratch, `case-${counter}`);
  await preparedWorkspace(ws);
  await Bun.write(brief, '# Handed over\n\nPlease.\n');
  const remote = join(scratch, `remote-${counter}`);
  preparedRemote(remote, { branch: 'main', files: { 'AGENTS.md': '# demo\n' } });
  await addRepository(ws, remote, 'demo');
  for (const argv of [
    ['project', 'open', 'alpha'],
    ['project', 'open', 'beta'],
    ['task', 'open', 'feature', '--project', '1', '--repo', 'demo'],
  ]) {
    const result = await callWard(argv, ws);
    if (result.exitCode !== 0) throw new Error(`${argv.join(' ')}: ${result.stderr}`);
  }
});

/** `ward whoami --json` under an environment, parsed strictly. */
async function whoami(env: Record<string, string>) {
  const result = await callWardEnv(['whoami', '--json'], ws, { NO_COLOR: '1', ...env });
  if (result.exitCode !== 0) throw new Error(`ward whoami failed: ${result.stderr}`);
  return whoamiShape.parse(JSON.parse(result.stdout));
}

/** Run a verb as a declared session. */
function as(agent: string, argv: string[]): Promise<CliResult> {
  return callWardEnv(argv, ws, { WARD_AGENT: agent, NO_COLOR: '1', WARD_GH: NO_GH });
}

function dispatch(slug: string, to: number): string[] {
  return ['task', 'dispatch', slug, '--to', String(to), '--brief', brief];
}

async function floorSession(floor: number): Promise<string> {
  return session(
    await callWard(
      ['session', 'open', '--floor', String(floor), '--handle', `claude:floor-${floor}`, '--json'],
      ws,
    ),
  );
}

async function coordinatorSession(): Promise<string> {
  return session(await callWard(['session', 'open', '--handle', 'claude:coord', '--json'], ws));
}

async function taskSession(address: string, run: string): Promise<string> {
  return session(
    await callWard(
      ['session', 'open', address, '--purpose', 'p', '--handle', `claude:${run}`, '--json'],
      ws,
    ),
  );
}

function session(result: CliResult): string {
  if (result.exitCode !== 0) throw new Error(`ward failed (${result.exitCode}): ${result.stderr}`);
  return sessionMutationShape.parse(JSON.parse(result.stdout)).id;
}

/** The instant a default purpose carries, read back so the row can be compared whole. */
function openedText(stdout: string): string {
  return /opened (.+)$/m.exec(stdout)?.[1] ?? '';
}
