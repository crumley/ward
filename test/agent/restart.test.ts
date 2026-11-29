// `ward session restart` (design/0091-session-restart/), against a FAKE host:
// the step each session takes and why, that assessing writes nothing, what a
// restart asks of the host and in what order (hold, the exit line typed with
// the busy check, the pane seen dead, the run started again in the same
// window), what a refusal leaves, the inside case handed to a helper, the
// helper's give-up notice, the sweep, and the verb's refusals. The real tmux
// is test/host/tmux-restart-live.test.ts's.
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assessSession,
  enactRestartAll,
  leftUndone,
  planRestartAll,
  RESTART_OF_ENV,
  type RestartStep,
  restartAfterTurn,
  restartSession,
  scheduleSelfRestart,
} from '../../src/agent/restart.ts';
import { sessionRestartAllShape } from '../../src/cli/schema.ts';
import {
  listRestartNotices,
  readRestartNotice,
  writeRestartNotice,
} from '../../src/global/restart-notice.ts';
import { claudeBusy, claudeInputLine, mungeCwd } from '../../src/harness/claude.ts';
import type { FoundWindow } from '../../src/host/host.ts';
import type { SessionRecord } from '../../src/store/types.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import { openProject } from '../../src/workspace/projects.ts';
import {
  findSession,
  openFloorSession,
  openWorkspaceSession,
} from '../../src/workspace/sessions.ts';
import { applyGitTestEnv, callWard, callWardEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';
import { type FakeHostOptions, fakeHost } from './fake-host.ts';

const FIXTURES = new URL('../fixtures/claude-2.1.332/', import.meta.url).pathname;
const screenOf = (name: string) => readFileSync(join(FIXTURES, `${name}.txt`), 'utf8');
/** A screen of Claude Code's main-screen renderer, as this machine's real runs draw it (0102). */
const mainScreen = (version: '325' | '332', name: string) =>
  readFileSync(join(FIXTURES, `../claude-2.1.${version}-main-screen/${name}.txt`), 'utf8');

// -- the busy reader, on Claude Code 2.1.332's own screens ---------------------

test.each<[string, boolean, boolean]>([
  // [screen, reads an input line, busy]
  ['idle', true, false],
  // A named run (every hosted run since 0078) draws its name into the upper rule.
  ['named-idle', true, false],
  ['after-turn', true, false],
  ['mid-turn', true, true],
  // Typing hides the clause: the busy check is made before anything is typed.
  ['mid-turn-exit-typed', true, false],
  ['idle-exit-typed', true, false],
  ['permission-question', false, false],
])('claude screen %s: input line %p, busy %p', (name, line, busy) => {
  const screen = screenOf(name);
  expect(claudeInputLine(screen) !== null).toBe(line);
  expect(claudeBusy(screen)).toBe(busy);
});

// -- assessing: one step per live hosted session ------------------------------

interface StepCase {
  readonly name: string;
  readonly history?: boolean;
  readonly handle?: string;
  readonly ranOn?: string;
  readonly host: (s: SessionRecord) => FakeHostOptions;
  readonly step: RestartStep;
  readonly says: string;
}

const STEPS: StepCase[] = [
  {
    name: 'live and idle',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') } }),
    step: 'restart',
    says: 'idle in host-0, window @1',
  },
  {
    name: 'live, in the middle of a turn',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('mid-turn') } }),
    step: 'busy',
    says: 'in the middle of a turn',
  },
  {
    name: 'live, mid-turn on 2.1.325, whose status rows draw no busy clause (0102)',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: mainScreen('325', 'mid-turn') } }),
    step: 'busy',
    says: 'in the middle of a turn',
  },
  {
    name: 'live and idle, holding a background shell (0102)',
    host: (s) => ({
      windows: [own(s)],
      screens: { [s.id]: mainScreen('332', 'background-idle') },
    }),
    step: 'background',
    says: 'it holds background work (1 shell) that exiting would stop',
  },
  {
    name: 'live and idle, left with /exit typed and the menu open by an earlier sweep (0102)',
    host: (s) => ({
      windows: [own(s)],
      screens: { [s.id]: mainScreen('325', 'real-sweep-exit-typed') },
    }),
    step: 'restart',
    says: 'idle in host-0',
  },
  {
    name: 'live, a permission question up',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('permission-question') } }),
    step: 'no-prompt',
    says: 'shows no input line',
  },
  {
    name: 'the caller stands in its window',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') }, caller: '@1' }),
    step: 'self',
    says: 'a helper restarts it when this turn ends',
  },
  {
    name: 'live, but no history to resume from',
    history: false,
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') } }),
    step: 'no-history',
    says: 'no history to resume from yet',
  },
  {
    name: 'a pi run, whose screen this build cannot read',
    handle: 'pi:run-1',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') } }),
    step: 'unsupported',
    says: 'cannot tell whether a pi run is idle',
  },
  {
    name: 'no window',
    host: () => ({}),
    step: 'not-running',
    says: 'ward session resume',
  },
  {
    name: 'a dead window kept from a failed run',
    host: (s) => ({ windows: [{ ...own(s), dead: true, exitStatus: 3 }] }),
    step: 'not-running',
    says: 'its last run exited 3',
  },
  {
    name: "another machine's session",
    ranOn: 'laptop',
    host: () => ({}),
    step: 'elsewhere',
    says: 'ran on laptop',
  },
  {
    name: 'a host that cannot answer',
    host: () => ({ unknown: 'server not answering' }),
    step: 'unknown',
    says: 'server not answering',
  },
];

test.each(STEPS)('assess: $name → $step', async ({ history, handle, ranOn, host, step, says }) => {
  const session = await hosted({ handle, ranOn });
  if (history !== false) fabricateTranscript(session);
  const before = head();
  const fake = fakeHost(host(session));

  const row = await assessSession(ws, session.id, { host: fake });

  expect(row.step).toBe(step);
  expect(row.detail).toContain(says);
  // Assessing is a read: no event, no commit, nothing held, typed or started.
  expect(await events(session.id)).toEqual(['opened']);
  expect(head()).toBe(before);
  expect([fake.holds, fake.typed, fake.relaunched, fake.placed, fake.detached]).toEqual([
    [],
    [],
    [],
    [],
    [],
  ]);
});

// -- restarting one --------------------------------------------------------------

test('restart: holds the window, types /exit with the busy check, and starts the run again in place', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('idle') },
    onTyped: 'exit',
  });

  const row = await restartSession(ws, session.id, { host: fake });

  expect(row).toMatchObject({
    outcome: 'restarted',
    placed: { group: 'host-0', window: '@1', inPlace: true },
  });
  expect(fake.holds).toEqual(['hold @1']);
  // `/exit ` with its trailing space: the slash menu never stands open as Enter goes (0102).
  expect(fake.typed.map((t) => t.text)).toEqual(['/exit ']);
  // The busy check rides on the typing's own first screen read.
  expect(fake.typed[0]?.ready?.(screenOf('mid-turn'))).toBe(false);
  expect(fake.typed[0]?.ready?.(screenOf('idle'))).toBe(true);
  const after = (await findSession(ws, session.id)).record;
  expect(after.events?.map((e) => [e.event, e.host, e.cause])).toEqual([
    ['opened', 'tmux', undefined],
    ['resumed', 'tmux', undefined],
  ]);
  const [relaunched] = fake.relaunched;
  expect(relaunched).toMatchObject({
    window: '@1',
    session: session.id,
    tags: { session: session.id, epoch: after.events?.at(-1)?.at },
    env: { WARD_AGENT: session.id },
  });
  expect(relaunched?.command).toContain('--resume');
  expect(relaunched?.command).toContain(nativeIdOf(session));
  expect(fake.placed).toEqual([]);
});

test('restart: a run whose pane died non-zero after /exit is relaunched with its cause recorded', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({ windows: [own(session)], screens: { [session.id]: screenOf('idle') } });
  const typing = fake.typeLine.bind(fake);
  fake.typeLine = (request) => {
    const result = typing(request);
    fake.end(request.window, 1);
    return result;
  };

  await restartSession(ws, session.id, { host: fake });

  const after = (await findSession(ws, session.id)).record;
  expect(after.events?.at(-1)).toMatchObject({ event: 'resumed', cause: 'previous run exited 1' });
});

test.each<[string, FakeHostOptions['typing'], RestartStep]>([
  [
    'a draft on the line',
    { outcome: 'withheld', reason: 'already held text', why: 'draft' },
    'draft',
  ],
  ['a turn that began', { outcome: 'withheld', reason: 'mid-turn', why: 'busy' }, 'busy'],
  ['a screen the host could not read', { outcome: 'unknown', reason: 'no answer' }, 'unknown'],
])(
  'restart: the exit line withheld (%s) refuses, puts the exit rule back, records nothing',
  async (_, typing, step) => {
    const session = await hosted({});
    fabricateTranscript(session);
    const fake = fakeHost({
      windows: [own(session)],
      screens: { [session.id]: screenOf('idle') },
      ...(typing === undefined ? {} : { typing }),
    });
    const before = head();

    await expect(restartSession(ws, session.id, { host: fake })).rejects.toMatchObject({ step });

    expect(fake.holds).toEqual(['hold @1', 'release @1']);
    expect(fake.relaunched).toEqual([]);
    expect(await events(session.id)).toEqual(['opened']);
    expect(head()).toBe(before);
  },
);

test('restart: a run that answers its exit with the background-work question is left going, the question cancelled (0102)', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('idle') },
    onTyped: 'ask',
    asked: mainScreen('332', 'background-dialog'),
  });
  const before = head();

  const refused = restartSession(ws, session.id, { host: fake });

  await expect(refused).rejects.toMatchObject({ step: 'background' });
  await expect(refused).rejects.toThrow(
    'its run holds background work its exit would stop (shell · background sleep) — the ' +
      'question it asked was cancelled, and nothing was stopped',
  );
  // Dismissed with the cancel key alone — never Enter, which would stop the work.
  expect(fake.dismissed.map((d) => [d.window, d.session, d.key])).toEqual([
    ['@1', session.id, 'Escape'],
  ]);
  expect(fake.dismissed[0]?.question(mainScreen('332', 'background-dialog'))?.stopping).toEqual([
    'shell · background sleep',
  ]);
  expect(fake.holds).toEqual(['hold @1', 'release @1']);
  expect(fake.relaunched).toEqual([]);
  expect(await events(session.id)).toEqual(['opened']);
  expect(head()).toBe(before);
});

test('restart: a background-work question that cannot be cancelled refuses unknown and says to answer it', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('idle') },
    onTyped: 'ask',
    asked: mainScreen('325', 'background-dialog'),
    dismissing: { outcome: 'unknown', reason: 'its screen changed before the key could go' },
  });

  const refused = restartSession(ws, session.id, { host: fake });

  await expect(refused).rejects.toMatchObject({ step: 'unknown' });
  await expect(refused).rejects.toThrow(
    'its run asked before stopping background work (shell · sleep 900) and the question could ' +
      'not be cancelled (its screen changed before the key could go) — answer it in its window',
  );
  expect(fake.holds).toEqual(['hold @1', 'release @1']);
  expect(fake.relaunched).toEqual([]);
});

test('restart: refused busy before anything is held or typed', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('mid-turn') },
  });

  await expect(restartSession(ws, session.id, { host: fake })).rejects.toMatchObject({
    step: 'busy',
  });
  expect([fake.holds, fake.typed]).toEqual([[], []]);
});

test('restart: a run that does not end after /exit times out, is left going, and its rule put back', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('idle') },
    onTyped: 'stay',
  });

  await expect(
    restartSession(ws, session.id, {
      host: fake,
      env: { ...process.env, WARD_RESTART_EXIT_WAIT_MS: '200' },
    }),
  ).rejects.toMatchObject({ step: 'timeout' });
  expect(fake.holds).toEqual(['hold @1', 'release @1']);
  expect(await events(session.id)).toEqual(['opened']);
});

test('restart: a run ended and not started again is recorded resume-failed, and named for resume', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('idle') },
    onTyped: 'exit',
  });
  fake.relaunch = () => {
    throw new Error('tmux could not start the run in @1: no room');
  };

  await expect(restartSession(ws, session.id, { host: fake })).rejects.toMatchObject({
    retry: `ward session resume ${session.id}`,
  });
  const after = (await findSession(ws, session.id)).record;
  expect(after.events?.map((e) => e.event)).toEqual(['opened', 'resumed', 'resume-failed']);
  expect(after.events?.at(-1)?.cause).toContain('restart: tmux could not start the run');
});

test('restart: a window standing in another floor’s host is placed fresh in its own, the old one closed', async () => {
  await openProject(ws, 'alpha');
  const session = await openFloorSession(ws, 1, 'alpha', launch('a'));
  fabricateTranscript(session);
  // Its window stands in floor 0's host: misplaced (design/0090).
  const fake = fakeHost({
    windows: [
      { ...own(session), groups: [{ name: 'host-0', stamp: { workspace: id, floor: 0 } }] },
    ],
    screens: { [session.id]: screenOf('idle') },
    onTyped: 'exit',
  });

  const row = await restartSession(ws, session.id, { host: fake });

  expect(row.placed?.inPlace).toBe(false);
  expect(fake.relaunched).toEqual([]);
  expect(fake.placed.map((p) => [p.group.floor, p.first])).toEqual([[1, true]]);
  expect(fake.closed).toEqual(['@1']);
});

// -- from inside ------------------------------------------------------------------

test('self: handed to a host-owned helper with the caller’s Ward environment, never its tmux client', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('mid-turn') },
    caller: '@1',
  });
  const before = head();

  const row = await scheduleSelfRestart(ws, session.id, {
    host: fake,
    env: { ...process.env, TMUX: '/tmp/x,1,0', TMUX_PANE: '%1', CLAUDECODE: '1' },
  });

  expect(row.outcome).toBe('scheduled');
  const [job] = fake.detached;
  expect(job?.command.slice(-4)).toEqual(['session', 'restart', session.id, '--after-turn']);
  expect(job?.cwd).toBe(ws);
  expect(job?.env[RESTART_OF_ENV]).toBe(session.id);
  expect([job?.env.TMUX, job?.env.TMUX_PANE, job?.env.CLAUDECODE]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  // Nothing is held, typed or written by the scheduling verb.
  expect([fake.holds, fake.typed]).toEqual([[], []]);
  expect(head()).toBe(before);
});

test('self: refused when the caller does not stand in the window', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({ windows: [own(session)], screens: { [session.id]: screenOf('idle') } });
  await expect(scheduleSelfRestart(ws, session.id, { host: fake })).rejects.toMatchObject({
    step: 'restart',
  });
  expect(fake.detached).toEqual([]);
});

test('helper: refused unless the scheduling verb named the session', async () => {
  const session = await hosted({});
  await expect(
    restartAfterTurn(ws, session.id, { host: fakeHost(), env: { ...process.env } }),
  ).rejects.toThrow("--after-turn is the restart helper's own form");
});

test('helper: a turn that does not end within the grace is withheld — and the notice says so until a restart', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const busy = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('mid-turn') },
  });
  const env = { ...process.env, [RESTART_OF_ENV]: session.id, WARD_RESTART_GRACE_MS: '600' };

  await expect(restartAfterTurn(ws, session.id, { host: busy, env })).rejects.toMatchObject({
    step: 'busy',
  });

  const notice = await readRestartNotice(id, session.id);
  expect(notice).toMatchObject({
    session: session.id,
    step: 'busy',
    reason: 'the turn had not ended after 1 s',
    retry: `ward session restart ${session.id}`,
  });
  expect(busy.typed).toEqual([]);
  expect(await events(session.id)).toEqual(['opened']);

  // The next restart that succeeds clears it.
  const idle = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('idle') },
    onTyped: 'exit',
  });
  await restartAfterTurn(ws, session.id, { host: idle, env });
  expect(await readRestartNotice(id, session.id)).toBeUndefined();
});

test('helper: the turn ending within the grace is restarted, no notice left', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const screens: Record<string, string> = { [session.id]: screenOf('mid-turn') };
  const fake = fakeHost({ windows: [own(session)], screens, onTyped: 'exit' });
  setTimeout(() => {
    screens[session.id] = screenOf('after-turn');
  }, 700);
  const env = { ...process.env, [RESTART_OF_ENV]: session.id, WARD_RESTART_GRACE_MS: '5000' };

  const row = await restartAfterTurn(ws, session.id, { host: fake, env });

  expect(row.outcome).toBe('restarted');
  expect(await listRestartNotices(id)).toEqual([]);
});

test('notice: shown by ward session show, as text and as restartWithheld, until a close clears it', async () => {
  const session = await openWorkspaceSession(ws, 'in a terminal', { handle: 'claude:fg' });
  await writeRestartNotice({
    workspace: id,
    session: session.id,
    at: '2026-11-28T00:00:00.000Z',
    step: 'busy',
    reason: 'the turn had not ended after 30 s',
    retry: `ward session restart ${session.id}`,
  });

  const state = { WARD_STATE_DIR: process.env.WARD_STATE_DIR ?? '' };
  const shown = JSON.parse(
    (await callWardEnv(['session', 'show', session.id, '--json'], ws, state)).stdout,
  );
  expect(shown.restartWithheld).toEqual({
    at: '2026-11-28T00:00:00.000Z',
    step: 'busy',
    reason: 'the turn had not ended after 30 s',
    retry: `ward session restart ${session.id}`,
  });
  const text = (await callWardEnv(['session', 'show', session.id], ws, state)).stdout;
  expect(text).toContain('withheld at 2026-11-28T00:00:00.000Z (busy)');

  const doctor = JSON.parse((await callWardEnv(['doctor', '--json'], ws, state)).stdout);
  const finding = doctor.workspace.find((f: { check: string }) => f.check === 'restarts');
  expect(finding).toMatchObject({ severity: 'warn' });
  expect(finding.message).toContain(`ask again: ward session restart ${session.id}`);

  await callWardEnv(['session', 'close', session.id], ws, state);
  expect(await readRestartNotice(id, session.id)).toBeUndefined();
});

// -- the sweep ---------------------------------------------------------------------

test('sweep: restarts the idle rows in order, leaves the rest, and is charged only for what a rerun may change', async () => {
  await openProject(ws, 'alpha');
  const coordinator = await openWorkspaceSession(ws, 'coordinate', launch('c'));
  const alpha = await openFloorSession(ws, 1, 'alpha', launch('a'));
  const busyOne = await openFloorSession(ws, 1, 'alpha two', launch('b'));
  const down = await openFloorSession(ws, 1, 'alpha three', launch('d'));
  for (const s of [coordinator, alpha, busyOne, down]) fabricateTranscript(s);
  const fake = fakeHost({
    windows: [own(coordinator, 0, '@1'), own(alpha, 1, '@2'), own(busyOne, 1, '@3')],
    screens: {
      [coordinator.id]: screenOf('idle'),
      [alpha.id]: screenOf('after-turn'),
      [busyOne.id]: screenOf('mid-turn'),
    },
    onTyped: 'exit',
  });
  const before = head();

  const plan = await planRestartAll(ws, { host: fake });
  expect(plan.sessions.map((s) => [s.record.id, s.step])).toEqual([
    [coordinator.id, 'restart'],
    [alpha.id, 'restart'],
    [busyOne.id, 'busy'],
    [down.id, 'not-running'],
  ]);
  expect(head()).toBe(before);
  expect(sessionRestartAllShape.safeParse({ ...planJsonOf(plan), enacted: false }).success).toBe(
    true,
  );

  const rows = await enactRestartAll(ws, plan, { host: fake });
  expect(rows.map((r) => r.outcome ?? r.step)).toEqual([
    'restarted',
    'restarted',
    'busy',
    'not-running',
  ]);
  expect(fake.typed.map((t) => t.window)).toEqual(['@1', '@2']);
  expect(leftUndone(rows)).toBe(true);
  expect(leftUndone(rows.filter((r) => r.step !== 'busy'))).toBe(false);
});

// -- the verb's refusals --------------------------------------------------------------

test.each<[string, string[], string]>([
  ['an ID beside --all', ['workspace-1@test', '--all'], 'pass one or the other'],
  ['--go without --all', ['workspace-1@test', '--go'], '--go belongs to the sweep'],
  ['--floor without --all', ['workspace-1@test', '--floor', '0'], '--floor belongs to the sweep'],
  ['neither an ID nor --all', [], 'name the session to restart'],
  ['--after-turn beside --all', ['--all', '--after-turn'], "restart helper's own form"],
])('ward session restart refuses %s, legibly, writing nothing', async (_, argv, says) => {
  await hosted({});
  const before = head();
  const result = await callWard(['session', 'restart', ...argv, '--json'], ws);
  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain(says);
  expect(head()).toBe(before);
});

test('ward schema session restart: one session, or the sweep', async () => {
  const schema = JSON.parse((await callWard(['schema', 'session', 'restart'], ws)).stdout);
  expect(schema.anyOf).toHaveLength(2);
  expect(Object.keys(schema.anyOf[1].properties)).toEqual(
    Object.keys(sessionRestartAllShape.shape),
  );
});

// -- setup ------------------------------------------------------------------------------

let scratch: string;
let ws: string;
let id: string;
let claudeHome: string;
let caseId = 0;
let handles = 0;

function launch(tag: string): { handle: string; host: 'tmux' } {
  handles += 1;
  return { handle: `claude:${tag}-${handles}`, host: 'tmux' };
}

async function hosted(options: { handle?: string | undefined; ranOn?: string | undefined }) {
  if (options.ranOn !== undefined) process.env.WARD_MACHINE = options.ranOn;
  try {
    return await openWorkspaceSession(ws, 'hosted', {
      ...launch('h'),
      ...(options.handle === undefined ? {} : { handle: options.handle }),
    });
  } finally {
    process.env.WARD_MACHINE = 'test';
  }
}

function own(record: SessionRecord, floor = 0, window = '@1'): FoundWindow {
  return {
    window,
    groups: [{ name: `host-${floor}`, stamp: { workspace: id, floor } }],
    tags: { session: record.id, epoch: record.events?.at(-1)?.at ?? '' },
    dead: false,
  };
}

function nativeIdOf(record: SessionRecord): string {
  return (record.handle ?? '').replace(/^[a-z]+:/, '');
}

function fabricateTranscript(record: SessionRecord): void {
  const dir = join(claudeHome, 'projects', mungeCwd(ws));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${nativeIdOf(record)}.jsonl`), '{"type":"user"}\n');
}

function planJsonOf(plan: Awaited<ReturnType<typeof planRestartAll>>) {
  return {
    machine: plan.machine,
    kind: plan.kind,
    sessions: plan.sessions.map((s) => ({
      id: s.record.id,
      scope: s.record.scope ?? 'task',
      purpose: s.record.purpose,
      floor: s.floor,
      coordinator: s.coordinator,
      attending: s.attending,
      step: s.step,
      detail: s.detail,
      ...(s.signal === undefined ? {} : { signal: s.signal }),
    })),
    notHosted: plan.notHosted,
    outside: plan.outside,
  };
}

async function events(session: string): Promise<string[]> {
  return ((await findSession(ws, session)).record.events ?? []).map((event) => event.event);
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
  process.env.WARD_STATE_DIR = join(scratch, `state-${caseId}`);
  await preparedWorkspace(ws);
  id = await workspaceId(ws);
});

afterEach(() => {
  delete process.env.CLAUDE_CONFIG_DIR;
});

afterAll(() => {
  if (scratch !== undefined) removeDir(scratch);
});
