// A task's close closes the floor sessions working it
// (design/0129-task-close-closes-floor-sessions/), against a FAKE host: which
// sessions it closes (never the attending), the refusal before anything
// changes while a run is not idle — every one named, all or nothing — the
// operator's `--assume-idle` for a run Ward cannot read, the exit line typed
// at an idle prompt and the window ended after the record, the `closed` event
// naming the task, and `ward session resume` picking the conversation up in a
// successor. The real tmux is test/host/tmux-close-working-live.test.ts's.
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickUpConversation } from '../../src/agent/close-working.ts';
import { taskCloseJson } from '../../src/cli/json.ts';
import { taskCloseShape } from '../../src/cli/schema.ts';
import { mungeCwd } from '../../src/harness/claude.ts';
import { piSessionDir } from '../../src/harness/pi.ts';
import type { AdoptResult, FoundWindow, PlacementHost, ProgramState } from '../../src/host/host.ts';
import type { RexBinding, SessionRecord } from '../../src/store/types.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import { openProject } from '../../src/workspace/projects.ts';
import {
  closedWithTask,
  closeSession,
  findSession,
  nameSessionTask,
  openFloorSession,
  openSession,
  requireOpenSession,
} from '../../src/workspace/sessions.ts';
import { closeTask, openTask } from '../../src/workspace/tasks.ts';
import { applyGitTestEnv, makeTempDir, removeDir } from '../helpers.ts';
import { expectPlainText } from '../host/plain-command.ts';
import { preparedWorkspace } from '../prepared.ts';
import { type FakeHostOptions, fakeHost } from './fake-host.ts';

const FIXTURES = new URL('../fixtures/claude-2.1.332/', import.meta.url).pathname;
const screenOf = (name: string) => readFileSync(join(FIXTURES, `${name}.txt`), 'utf8');
const mainScreen = (name: string) =>
  readFileSync(join(FIXTURES, `../claude-2.1.332-main-screen/${name}.txt`), 'utf8');

// -- one floor session working the task, by how its run stands -----------------

interface Case {
  readonly name: string;
  readonly host?: (s: SessionRecord) => FakeHostOptions;
  /** How the working session is opened: hosted in tmux (default), in the foreground, elsewhere. */
  readonly run?: 'tmux' | 'foreground' | 'elsewhere' | 'pi';
  readonly assumeIdle?: boolean;
  /** Undefined: the close goes through. A string: the refusal says it. */
  readonly refused?: string;
  /** Lines typed into the run, when the close goes through. */
  readonly typed?: string[];
  /** Windows the close ended. */
  readonly closed?: string[];
  /** The `sessions` step says this of the working session. */
  readonly says?: string;
}

const CASES: Case[] = [
  {
    name: 'live and idle: its exit line typed, then its window ended',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') }, onTyped: 'exit' }),
    typed: ['/exit '],
    closed: ['@1'],
    says: 'idle at its prompt; its run exited at its prompt',
  },
  {
    name: 'in the middle of a turn: refused',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('mid-turn') } }),
    refused: 'in the middle of a turn',
  },
  {
    name: 'in the middle of a turn, on the operator’s word too: refused',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('mid-turn') } }),
    assumeIdle: true,
    refused: 'in the middle of a turn',
  },
  {
    name: 'a question up: refused',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('permission-question') } }),
    refused: 'a question or a dialog waiting on its human',
  },
  {
    name: 'holding a background shell: refused, naming it',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: mainScreen('background-idle') } }),
    refused: 'it holds background work (1 shell) that ending it would stop',
  },
  {
    name: 'not running (no window): closed, nothing to end',
    host: () => ({}),
    typed: [],
    closed: [],
    says: 'not running',
  },
  {
    name: 'a dead window kept from a failed run: closed, the window ended',
    host: (s) => ({ windows: [{ ...own(s), dead: true, exitStatus: 3 }] }),
    typed: [],
    closed: ['@1'],
    says: 'not running',
  },
  {
    name: 'in the foreground: refused, Ward cannot read it',
    run: 'foreground',
    refused: 'its last run was in the foreground',
  },
  {
    name: 'in the foreground, on the operator’s word: the record closed',
    run: 'foreground',
    assumeIdle: true,
    typed: [],
    closed: [],
    says: 'its last run was in the foreground, where Ward cannot read whether it is idle or end it; idle on your word',
  },
  {
    name: 'on another machine: refused',
    run: 'elsewhere',
    refused: 'it ran on laptop',
  },
  {
    name: 'on another machine, on the operator’s word: the record closed',
    run: 'elsewhere',
    assumeIdle: true,
    typed: [],
    closed: [],
    says: 'it ran on laptop, where Ward cannot read it from here; idle on your word',
  },
  {
    name: 'a pi run, whose idle this build cannot read: refused',
    run: 'pi',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') } }),
    refused: 'cannot tell whether a pi run is idle',
  },
  {
    name: 'a pi run, on the operator’s word: its exit line typed',
    run: 'pi',
    assumeIdle: true,
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') }, onTyped: 'exit' }),
    typed: ['/quit '],
    closed: ['@1'],
    says: 'idle on your word',
  },
  {
    name: 'a host that cannot answer: refused, the word does not pass it',
    host: () => ({ unknown: 'server not answering' }),
    assumeIdle: true,
    refused: 'server not answering',
  },
];

test.each(CASES)('$name', async (c) => {
  const { task, working } = await floorWorking(c.run ?? 'tmux');
  const fake = fakeHost(c.host?.(working) ?? {});
  const before = head();

  const closing = closeTask(ws, task, 'abandoned', {
    host: fake,
    ...(c.assumeIdle === undefined ? {} : { assumeIdle: c.assumeIdle }),
  });

  if (c.refused !== undefined) {
    await expect(closing).rejects.toThrow(c.refused);
    await expect(closing).rejects.toThrow(`cannot close task ${task}`);
    // Refused before anything changed: the record, the run and its window as found.
    expect(head()).toBe(before);
    expect((await findSession(ws, working.id)).record.state).toBe('open');
    expect(fake.typed).toEqual([]);
    expect(fake.closed).toEqual([]);
    return;
  }
  const report = await closing;
  expect(fake.typed.map((t) => t.text)).toEqual(c.typed ?? []);
  expect(fake.closed).toEqual(c.closed ?? []);
  const closed = (await findSession(ws, working.id)).record;
  expect(closed.state).toBe('closed');
  expect(closedWithTask(closed)).toBe(`${task}-thing`);
  expect(report.steps.find((s) => s.step === 'sessions')?.detail).toContain(
    `closed the floor session working it: ${working.id} (${c.says}`,
  );
  expect(report.sessions).toContainEqual({
    id: working.id,
    scope: 'project',
    resume: `ward session resume ${working.id}`,
  });
  // One commit for the task and every record it closed.
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');
  expect(gitOrThrow(ws, 'log', '-1', '--format=%s').stdout).toContain(`Close task ${task}`);
});

// -- which sessions, and all or nothing -------------------------------------------

test('the attending is never closed, even working the task; it reads as its floor’s again', async () => {
  // A general session names the task while another is the attending, then
  // becomes the attending when that one closes (design/0089-floor-attending/).
  await openProject(ws, 'alpha');
  await openTask(ws, 'thing', { floor: 1 });
  const first = await openFloorSession(ws, 1, undefined, launch());
  const attending = await openFloorSession(ws, 1, undefined, launch());
  await nameSessionTask(ws, attending.id, 'f1t1');
  await closeSession(ws, first.id);
  const fake = fakeHost({
    windows: [own(attending, 1)],
    screens: { [attending.id]: screenOf('mid-turn') },
  });

  const report = await closeTask(ws, 'f1t1', 'abandoned', { host: fake });

  expect((await findSession(ws, attending.id)).record.state).toBe('open');
  expect(fake.typed).toEqual([]);
  expect(report.sessions).toEqual([]);
  expect(report.steps.find((s) => s.step === 'sessions')?.detail).toBe('none open');
});

test('several working it, one busy: refused naming every busy one, nothing typed into the idle one', async () => {
  await openProject(ws, 'alpha');
  await openTask(ws, 'thing', { floor: 1 });
  await openFloorSession(ws, 1, undefined, launch()); // the attending
  const idle = await working1();
  const busy = await working1();
  const asking = await working1();
  const fake = fakeHost({
    windows: [own(idle, 1, '@1'), own(busy, 1, '@2'), own(asking, 1, '@3')],
    screens: {
      [idle.id]: screenOf('idle'),
      [busy.id]: screenOf('mid-turn'),
      [asking.id]: screenOf('permission-question'),
    },
  });
  const before = head();

  const closing = closeTask(ws, 'f1t1', 'abandoned', { host: fake });

  await expect(closing).rejects.toThrow(`${busy.id}: in the middle of a turn`);
  await expect(closing).rejects.toThrow(`${asking.id}: its screen shows a question`);
  await expect(closing).rejects.not.toThrow(`${idle.id}:`);
  // Not idle is not something the operator's word passes, so the override is not offered.
  await expect(closing).rejects.not.toThrow('--assume-idle');
  // Each refused session's own commands, its id filled in (design/0134).
  const refusal = await closing.catch((error: Error) => error.message);
  for (const one of [busy, asking]) {
    expect(refusal).toContain(
      `join it: ward session attach ${one.id}; or close it: ward session close ${one.id}`,
    );
  }
  expectPlainText([String(refusal)]);
  expect(fake.typed).toEqual([]);
  expect(head()).toBe(before);
});

test('a run Ward cannot read is refused with the override offered', async () => {
  const { task } = await floorWorking('foreground');
  await expect(closeTask(ws, task, 'abandoned', { host: fakeHost() })).rejects.toThrow(
    `ward task close ${task} --assume-idle`,
  );
});

test('a draft found as the exit line is typed refuses, naming any run already ended', async () => {
  await openProject(ws, 'alpha');
  await openTask(ws, 'thing', { floor: 1 });
  await openFloorSession(ws, 1, undefined, launch());
  const first = await working1();
  const second = await working1();
  const fake = fakeHost({
    windows: [own(first, 1, '@1'), own(second, 1, '@2')],
    screens: { [first.id]: screenOf('idle'), [second.id]: screenOf('idle') },
  });
  const typing = fake.typeLine.bind(fake);
  fake.typeLine = (request) => {
    if (request.session === second.id) {
      fake.typed.push(request);
      return { outcome: 'withheld', reason: 'held text', why: 'draft' };
    }
    const result = typing(request);
    fake.end(request.window);
    return result;
  };
  const before = head();

  const closing = closeTask(ws, 'f1t1', 'abandoned', { host: fake });

  await expect(closing).rejects.toThrow(`${second.id}: its input line holds a draft`);
  await expect(closing).rejects.toThrow(`The run of ${first.id} was already ended`);
  await expect(closing).rejects.toThrow(`conversation intact: ward session resume ${first.id}`);
  expectPlainText([String(await closing.catch((error: Error) => error.message))]);
  // The record is as it was: both still open, the task too.
  expect(head()).toBe(before);
  expect((await findSession(ws, first.id)).record.state).toBe('open');
  expect((await findSession(ws, second.id)).record.state).toBe('open');
});

test('the close run from inside a working session is refused, whatever the operator says', async () => {
  const { task, working } = await floorWorking('tmux');
  const fake = fakeHost({
    windows: [own(working, 1)],
    screens: { [working.id]: screenOf('idle') },
  });
  for (const caller of [{ session: working.id }, { handle: working.handle }]) {
    await expect(
      closeTask(ws, task, 'abandoned', { host: fake, caller, assumeIdle: true }),
    ).rejects.toThrow('this close is running inside it');
  }
  expect(fake.typed).toEqual([]);
});

test('a task’s own sessions close as before, with no busy check; only floor ones get a resume', async () => {
  await openProject(ws, 'alpha');
  await openTask(ws, 'thing', { floor: 1 });
  const own = await openSession(ws, 'f1t1', 'building', { handle: 'claude:task-run' });

  const report = await closeTask(ws, 'f1t1', 'abandoned', { host: fakeHost() });

  expect(report.sessions).toEqual([{ id: own.id, scope: 'task' }]);
  expect(closedWithTask((await findSession(ws, own.id)).record)).toBeUndefined();
});

// -- Rex: restart's Rex reading (design/0128-rex-host-restart/) ---------------------

const ADOPTED: RexBinding = { block: '@1', hostId: 'host-a', instanceId: 'life-2' };

test.each<
  [string, ProgramState, Partial<FoundWindow>, AdoptResult | undefined, boolean, string | undefined]
>([
  [
    'reports itself working: refused, the word does not pass it',
    { outcome: 'reported', state: 'working' },
    {},
    undefined,
    true,
    'it reports itself working',
  ],
  [
    'reports itself idle: its exit line typed, its window ended, no word needed',
    { outcome: 'reported', state: 'idle' },
    {},
    undefined,
    false,
    undefined,
  ],
  // design/0131-rex-host-restore-and-reboot/: a run Rex brought back is the
  // session's live run by its evidence, ended by its exit line as any run.
  [
    'was brought back by Rex after its server restarted, and is idle: ended as any run',
    { outcome: 'reported', state: 'idle' },
    { restored: 'run' },
    { outcome: 'adopt', binding: ADOPTED },
    false,
    undefined,
  ],
  [
    'was brought back by Rex, and reports itself working: refused as any run',
    { outcome: 'reported', state: 'working' },
    { restored: 'run' },
    { outcome: 'adopt', binding: ADOPTED },
    true,
    'it reports itself working',
  ],
  [
    'was brought back by Rex, but Rex no longer reads it as the conversation: refused, nothing typed',
    { outcome: 'reported', state: 'idle' },
    { restored: 'run' },
    { outcome: 'refused', reason: 'another program runs in block @1' },
    true,
    "could not be confirmed as this session's (another program runs in block @1)",
  ],
])('a Rex-hosted run that %s', async (_, program, window, adopt, assumeIdle, refused) => {
  const { task, working } = await floorWorking('rex');
  const base = fakeHost({
    windows: [{ ...own(working), ...window }],
    screens: { [working.id]: screenOf('idle') },
    onTyped: 'exit',
  });
  const rex = {
    ...base,
    kind: 'rex',
    programState: () => program,
    ...(adopt === undefined ? {} : { adopt: () => adopt }),
  } as unknown as PlacementHost;

  const closing = closeTask(ws, task, 'abandoned', { host: rex, assumeIdle });

  if (refused !== undefined) {
    await expect(closing).rejects.toThrow(refused);
    await expect(closing).rejects.not.toThrow('--assume-idle');
    expect(base.typed).toEqual([]);
    expect(base.closed).toEqual([]);
    return;
  }
  await closing;
  expect(base.typed.map((t) => t.text)).toEqual(['/exit ']);
  // Typed into the run Rex brought back as its adopted run, for this ending
  // alone: the record keeps no adoption, since the close is the record.
  expect(base.typed[0]?.recorded?.runs.at(-1)).toEqual(
    adopt === undefined
      ? undefined
      : { epoch: own(working).tags.epoch, binding: ADOPTED, adopted: true },
  );
  expect((await findSession(ws, working.id)).record.events?.some((e) => e.by === 'host')).toBe(
    false,
  );
  expect(base.closed).toEqual(['@1']);
  expect((await findSession(ws, working.id)).record.state).toBe('closed');
});

// -- picking the conversation up ----------------------------------------------------

test('resume on a floor session its task’s close closed opens a successor naming it, one commit', async () => {
  const { task, working } = await floorWorking('tmux');
  fabricateTranscript(working);
  await closeTask(ws, task, 'abandoned', { host: fakeHost() });

  const picked = await pickUpConversation(ws, working.id);

  const successor = picked?.to.record as SessionRecord;
  expect(successor).toMatchObject({
    scope: 'project',
    floor: 1,
    state: 'open',
    handle: working.handle,
    continues: working.id,
    workingDirectory: working.workingDirectory,
  });
  const closed = (await findSession(ws, working.id)).record;
  expect(closed.state).toBe('closed');
  expect(closed.events?.map((e) => e.event).slice(-2)).toEqual(['closed', 'continued']);
  expect(closed.events?.at(-1)?.session).toBe(successor.id);
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');
  expect(gitOrThrow(ws, 'log', '-1', '--format=%s').stdout).toContain(
    `Pick up session ${working.id}'s conversation as ${successor.id}`,
  );
  // Once picked up, it is not picked up again: the ordinary refusal names the successor.
  expect(await pickUpConversation(ws, working.id)).toBeUndefined();
  await expect(requireOpenSession(ws, working.id)).rejects.toThrow(
    `its conversation continues as ${successor.id}`,
  );
});

test('a closed floor session says how to pick its conversation up until it is', async () => {
  const { task, working } = await floorWorking('tmux');
  await closeTask(ws, task, 'abandoned', { host: fakeHost() });
  await expect(requireOpenSession(ws, working.id)).rejects.toThrow(
    `pick its conversation up in a new session: ward session resume ${working.id}`,
  );
});

test('only a session a task’s close closed is picked up; history not here writes nothing', async () => {
  const { task, working } = await floorWorking('tmux');
  // Closed by hand: not a task's close, so resume refuses as it always has.
  await closeSession(ws, working.id);
  expect(await pickUpConversation(ws, working.id)).toBeUndefined();

  const other = await working1();
  await closeTask(ws, task, 'abandoned', { host: fakeHost() });
  rmSync(join(claudeHome, 'projects'), { recursive: true, force: true });
  const before = head();
  await expect(pickUpConversation(ws, other.id)).rejects.toThrow(
    'harness history is not on this machine',
  );
  expect(head()).toBe(before);
});

test('the close’s --json carries the sessions it closed, in the schema', async () => {
  const { task, working } = await floorWorking('tmux');
  const report = await closeTask(ws, task, 'abandoned', { host: fakeHost() });
  const json = taskCloseJson(report);
  expect(taskCloseShape.parse(json).sessions).toEqual([
    { id: working.id, scope: 'project', resume: `ward session resume ${working.id}` },
  ]);
});

// -- setup ------------------------------------------------------------------------------

let scratch: string;
let ws: string;
let id: string;
let claudeHome: string;
let caseId = 0;
let handles = 0;

function launch(): { handle: string; host: 'tmux' } {
  handles += 1;
  return { handle: `claude:run-${handles}`, host: 'tmux' };
}

/** A floor-1 session opened working f1t1 (not the attending: it opened with a task). */
async function working1(): Promise<SessionRecord> {
  const session = await openFloorSession(ws, 1, undefined, { ...launch(), task: 'f1t1' });
  fabricateTranscript(session);
  return session;
}

/** Floor 1 with an attending, task f1t1, and one session working it, run as said. */
async function floorWorking(
  run: 'tmux' | 'foreground' | 'elsewhere' | 'pi' | 'rex',
): Promise<{ task: string; working: SessionRecord }> {
  await openProject(ws, 'alpha');
  await openTask(ws, 'thing', { floor: 1 });
  await openFloorSession(ws, 1, undefined, launch());
  if (run === 'elsewhere') process.env.WARD_MACHINE = 'laptop';
  try {
    const { handle } = launch();
    const opened = await openFloorSession(ws, 1, undefined, {
      handle: run === 'pi' ? 'pi:00000001-pi-run' : handle,
      ...(run === 'foreground'
        ? {}
        : { host: run === 'rex' ? ('rex' as const) : ('tmux' as const) }),
      task: 'f1t1',
    });
    if (run === 'pi') fabricatePiHistory(opened);
    else if (run !== 'foreground') fabricateTranscript(opened);
    return { task: 'f1t1', working: opened };
  } finally {
    process.env.WARD_MACHINE = 'test';
  }
}

function own(record: SessionRecord, floor = 1, window = '@1'): FoundWindow {
  return {
    window,
    groups: [{ name: `host-${floor}`, stamp: { workspace: id, floor } }],
    tags: { session: record.id, epoch: record.events?.find((e) => e.event === 'opened')?.at ?? '' },
    dead: false,
  };
}

function fabricateTranscript(record: SessionRecord): void {
  const dir = join(claudeHome, 'projects', mungeCwd(ws));
  mkdirSync(dir, { recursive: true });
  const native = (record.handle ?? '').replace(/^[a-z]+:/, '');
  writeFileSync(join(dir, `${native}.jsonl`), '{"type":"user"}\n');
}

function fabricatePiHistory(record: SessionRecord): void {
  const native = (record.handle ?? '').replace(/^pi:/, '');
  const dir = piSessionDir(ws, { PI_CODING_AGENT_DIR: join(scratch, `pi-home-${caseId}`) });
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `2026-12-04T00-00-00-000Z_${native}.jsonl`),
    `${JSON.stringify({ type: 'session', id: native, cwd: ws })}\n`,
  );
}

function head(): string {
  return gitOrThrow(ws, 'rev-parse', 'HEAD').stdout.trim();
}

beforeEach(async () => {
  applyGitTestEnv();
  caseId += 1;
  scratch ??= makeTempDir();
  ws = join(scratch, `ws-${caseId}`);
  claudeHome = join(scratch, `claude-home-${caseId}`);
  process.env.CLAUDE_CONFIG_DIR = claudeHome;
  process.env.PI_CODING_AGENT_DIR = join(scratch, `pi-home-${caseId}`);
  process.env.WARD_STATE_DIR = join(scratch, `state-${caseId}`);
  process.env.WARD_MACHINE = 'test';
  await preparedWorkspace(ws);
  id = await workspaceId(ws);
});

afterEach(() => {
  delete process.env.CLAUDE_CONFIG_DIR;
  delete process.env.PI_CODING_AGENT_DIR;
});

afterAll(() => {
  if (scratch !== undefined) removeDir(scratch);
});
