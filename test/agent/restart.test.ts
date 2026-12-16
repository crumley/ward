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
import { sessionRestartAllJson } from '../../src/cli/json.ts';
import { sessionRestartAllShape } from '../../src/cli/schema.ts';
import {
  listRestartNotices,
  readRestartNotice,
  writeRestartNotice,
} from '../../src/global/restart-notice.ts';
import { claudeBusy, claudeInputLine, mungeCwd } from '../../src/harness/claude.ts';
import { piAdapter, piInputLine, piSessionDir } from '../../src/harness/pi.ts';
import {
  type AdoptResult,
  type FindResult,
  type FoundWindow,
  lacks,
  type ProgramState,
  type RecordedRuns,
  type Relaunched,
  type RelaunchRequest,
} from '../../src/host/host.ts';
import type { RexBinding, SessionRecord } from '../../src/store/types.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import { openProject } from '../../src/workspace/projects.ts';
import {
  findSession,
  keepBinding,
  openFloorSession,
  openWorkspaceSession,
} from '../../src/workspace/sessions.ts';
import { applyGitTestEnv, callWard, callWardEnv, makeTempDir, removeDir } from '../helpers.ts';
import { expectPlainText } from '../host/plain-command.ts';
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

test('self: the helper is handed none of the variables its host places a caller by, and only those', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('mid-turn') },
    caller: '@1',
  });
  const host = { ...fake, callerVariables: ['HOST_WHERE'] };

  await scheduleSelfRestart(ws, session.id, {
    host,
    env: { ...process.env, HOST_WHERE: 'here', TMUX: '/tmp/x,1,0' },
  });

  const [job] = fake.detached;
  expect([job?.env.HOST_WHERE, job?.env.TMUX]).toEqual([undefined, '/tmp/x,1,0']);
});

test('restart: a host that cannot hold and relaunch a window is refused by what it lacks, untouched', async () => {
  const session = await hosted({});
  fabricateTranscript(session);
  const { hold: _hold, ...lacking } = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('idle') },
  });
  const before = head();
  await expect(restartSession(ws, session.id, { host: lacking })).rejects.toThrow(
    `cannot restart: ${lacks(lacking, 'relaunching')}`,
  );
  expect(lacking.typed).toEqual([]);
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
  const refusal = await restartAfterTurn(ws, session.id, {
    host: fakeHost(),
    env: { ...process.env },
  }).catch((error: Error) => error.message);
  expect(refusal).toContain(`run it yourself instead: ward session restart ${session.id}`);
  expectPlainText([String(refusal)]);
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
  expect(
    sessionRestartAllShape.safeParse(sessionRestartAllJson(plan, plan.sessions, false)).success,
  ).toBe(true);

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

// -- on the operator's word: --assume-idle (design/0115-restart-assume-idle/) -------

const PI_FIXTURES = new URL('../fixtures/pi-1.8.0/', import.meta.url).pathname;
const piScreen = (name: string) => readFileSync(join(PI_FIXTURES, `${name}.txt`), 'utf8');

interface AssumedCase extends StepCase {
  readonly idle?: 'measured' | 'assumed';
  readonly signal?: 'screen' | 'program-status';
  readonly reports?: 'working' | 'blocked' | 'idle';
}

const ASSUMED: AssumedCase[] = [
  // What the word passes: no idle reader, and only that (design/0119).
  {
    name: 'a pi run at its idle prompt',
    handle: 'pi:',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: piScreen('idle') } }),
    step: 'restart',
    idle: 'assumed',
    says: 'cannot tell whether a pi run is idle',
  },
  {
    // The risk the operator takes on: Ward cannot see this turn, and would type into it.
    name: 'a pi run that is in fact mid-turn',
    handle: 'pi:',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: piScreen('mid-turn') } }),
    step: 'restart',
    idle: 'assumed',
    says: "idle assumed on the operator's word",
  },
  // A run Ward reads idle needs no word: its idle stays measured.
  {
    name: 'a Claude Code run it reads idle',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') } }),
    step: 'restart',
    idle: 'measured',
    signal: 'screen',
    says: 'idle in host-0, window @1',
  },
  {
    name: 'a run that reports itself idle',
    reports: 'idle',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('mid-turn') } }),
    step: 'restart',
    idle: 'measured',
    signal: 'program-status',
    says: 'it reports itself idle',
  },
  // What the word does not pass: a measured busy (design/0119), by either technique…
  {
    name: 'a Claude Code run its screen reads mid-turn',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('mid-turn') } }),
    step: 'busy',
    signal: 'screen',
    says: 'measured busy, which --assume-idle does not pass',
  },
  {
    name: 'a run that reports itself working',
    reports: 'working',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') } }),
    step: 'busy',
    signal: 'program-status',
    says: 'it reports itself working — measured busy',
  },
  {
    name: 'a pi run that reports itself working',
    handle: 'pi:',
    reports: 'working',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: piScreen('idle') } }),
    step: 'busy',
    signal: 'program-status',
    says: 'measured busy, which --assume-idle does not pass',
  },
  {
    name: 'a run reporting itself blocked on a question',
    reports: 'blocked',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('permission-question') } }),
    signal: 'program-status',
    step: 'busy',
    says: 'it reports itself blocked — measured busy',
  },
  // …and everything that is not the idle check.
  {
    name: 'a pi selector open (an unrecognized screen)',
    handle: 'pi:',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: piScreen('settings-dialog') } }),
    signal: 'screen',
    step: 'no-prompt',
    says: 'shows no input line',
  },
  {
    name: 'a Claude Code permission question',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('permission-question') } }),
    signal: 'screen',
    step: 'no-prompt',
    says: 'shows no input line',
  },
  {
    name: 'background work',
    host: (s) => ({
      windows: [own(s)],
      screens: { [s.id]: mainScreen('332', 'background-idle') },
    }),
    signal: 'screen',
    step: 'background',
    says: 'it holds background work (1 shell)',
  },
  {
    name: 'a pi run with no history to resume from',
    handle: 'pi:',
    history: false,
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: piScreen('idle') } }),
    step: 'no-history',
    says: 'no history to resume from yet',
  },
  {
    name: 'a harness Ward cannot end at all',
    handle: 'codex:run-9',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('idle') } }),
    step: 'unsupported',
    says: 'cannot end a',
  },
  {
    name: "another machine's pi session",
    handle: 'pi:',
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
  // From inside: the helper waits on the caller's own turn, which needs a reader.
  {
    name: 'the caller stands in a Claude Code window',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: screenOf('mid-turn') }, caller: '@1' }),
    step: 'self',
    says: 'a helper restarts it when this turn ends',
  },
  {
    name: 'the caller stands in a pi window',
    handle: 'pi:',
    host: (s) => ({ windows: [own(s)], screens: { [s.id]: piScreen('idle') }, caller: '@1' }),
    step: 'unsupported',
    says: "cannot see a pi run's turn end",
  },
];

test.each(ASSUMED)(
  'assess --assume-idle: $name → $step',
  async ({ history, handle, ranOn, host, step, says, idle, signal, reports }) => {
    const session = await hosted({ handle: handle === 'pi:' ? piHandleNext() : handle, ranOn });
    if (history !== false) fabricateHistory(session);
    const before = head();
    const fake = fakeHost(host(session));
    if (reports !== undefined) fake.programState = () => ({ outcome: 'reported', state: reports });

    const row = await assessSession(ws, session.id, { host: fake, assumeIdle: true });

    expect(row.step).toBe(step);
    expect(row.detail).toContain(says);
    expect(row.idle).toBe(idle);
    expect(row.signal).toBe(signal);
    expect(await events(session.id)).toEqual(['opened']);
    expect(head()).toBe(before);
    expect([fake.holds, fake.typed, fake.relaunched, fake.detached]).toEqual([[], [], [], []]);
  },
);

test.each<[string, (s: SessionRecord) => FakeHostOptions, RestartStep, string]>([
  [
    'a pi run, which names the flag for a human who has looked',
    (s) => ({ windows: [own(s)], screens: { [s.id]: piScreen('idle') } }),
    'unsupported',
    `ward session restart SESSION --assume-idle`,
  ],
])('assess without the flag: %s', async (_, host, step, says) => {
  const session = await hosted({ handle: piHandleNext() });
  fabricateHistory(session);
  const row = await assessSession(ws, session.id, { host: fakeHost(host(session)) });
  expect(row.step).toBe(step);
  expect(row.detail).toContain(says.replace('SESSION', session.id));
  expect(row.idle).toBeUndefined();
});

test('restart --assume-idle: a pi run is held, sent /quit with no busy check, and resumed in place', async () => {
  const session = await hosted({ handle: piHandleNext() });
  const history = fabricateHistory(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: piScreen('idle') },
    onTyped: 'exit',
  });

  const row = await restartSession(ws, session.id, { host: fake, assumeIdle: true });

  expect(row).toMatchObject({
    outcome: 'restarted',
    step: 'restart',
    idle: 'assumed',
    placed: { group: 'host-0', window: '@1', inPlace: true },
  });
  expect(fake.holds).toEqual(['hold @1']);
  const [typed] = fake.typed;
  expect(typed?.text).toBe(piAdapter.exitLine);
  // The read-back stays: the line is typed only where pi's editor reads, and
  // submitted only once it reads back alone.
  expect(typed?.inputLine).toBe(piInputLine);
  // The busy check is what the word stands in for: none is made as it is typed.
  expect(typed?.ready).toBeUndefined();
  expect(await events(session.id)).toEqual(['opened', 'resumed']);
  expect(fake.relaunched[0]?.command).toContain(history);
});

test('restart --assume-idle: a Claude Code run read busy is refused, untouched, recording nothing', async () => {
  const session = await hosted({});
  fabricateHistory(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('mid-turn') },
    onTyped: 'exit',
  });
  const before = head();

  await expect(
    restartSession(ws, session.id, { host: fake, assumeIdle: true }),
  ).rejects.toMatchObject({ step: 'busy' });

  expect([fake.holds, fake.typed, fake.relaunched]).toEqual([[], [], []]);
  expect(await events(session.id)).toEqual(['opened']);
  expect(head()).toBe(before);
});

test('restart --assume-idle: a run Ward reads idle is typed to with its busy check, as without the word', async () => {
  const session = await hosted({});
  fabricateHistory(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('idle') },
    onTyped: 'exit',
  });

  const row = await restartSession(ws, session.id, { host: fake, assumeIdle: true });

  expect(row).toMatchObject({ outcome: 'restarted', idle: 'measured', signal: 'screen' });
  expect(fake.typed[0]?.ready).toBeDefined();
});

test.each<[string, FakeHostOptions['typing'], RestartStep]>([
  // pi draws no placeholder, so a draft is what the read-back finds, and it is put back.
  [
    'a draft on the line',
    { outcome: 'withheld', reason: 'already held text', why: 'draft' },
    'draft',
  ],
  // The screen turned into a selector or question as the line went: never submitted.
  [
    'no input line by the time it is typed',
    { outcome: 'withheld', reason: 'gone', why: 'no-prompt' },
    'no-prompt',
  ],
  ['a screen the host could not read', { outcome: 'unknown', reason: 'no answer' }, 'unknown'],
])(
  'restart --assume-idle: the exit line withheld (%s) still refuses and records nothing',
  async (_, typing, step) => {
    const session = await hosted({ handle: piHandleNext() });
    fabricateHistory(session);
    const fake = fakeHost({
      windows: [own(session)],
      screens: { [session.id]: piScreen('idle') },
      ...(typing === undefined ? {} : { typing }),
    });
    const before = head();

    await expect(
      restartSession(ws, session.id, { host: fake, assumeIdle: true }),
    ).rejects.toMatchObject({ step });

    expect(fake.holds).toEqual(['hold @1', 'release @1']);
    expect(fake.relaunched).toEqual([]);
    expect(await events(session.id)).toEqual(['opened']);
    expect(head()).toBe(before);
  },
);

test('restart --assume-idle: a run that does not end in time is left going — no signal, no kill', async () => {
  const session = await hosted({ handle: piHandleNext() });
  fabricateHistory(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: piScreen('idle') },
    onTyped: 'stay',
  });

  await expect(
    restartSession(ws, session.id, {
      host: fake,
      assumeIdle: true,
      env: { ...process.env, WARD_RESTART_EXIT_WAIT_MS: '200' },
    }),
  ).rejects.toMatchObject({ step: 'timeout' });
  expect(fake.holds).toEqual(['hold @1', 'release @1']);
  // One line typed, and nothing after it: no second exit, no close of its window.
  expect(fake.typed).toHaveLength(1);
  expect(fake.closed).toEqual([]);
  expect(fake.relaunched).toEqual([]);
  expect(await events(session.id)).toEqual(['opened']);
});

test('self --assume-idle: the helper is handed the flag beside --after-turn', async () => {
  const session = await hosted({});
  fabricateHistory(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('mid-turn') },
    caller: '@1',
  });

  const row = await scheduleSelfRestart(ws, session.id, {
    host: fake,
    assumeIdle: true,
    env: { ...process.env, TMUX: '/tmp/x,1,0', TMUX_PANE: '%1' },
  });

  expect(row.outcome).toBe('scheduled');
  expect(fake.detached[0]?.command.slice(-5)).toEqual([
    'session',
    'restart',
    session.id,
    '--after-turn',
    '--assume-idle',
  ]);
});

test('self --assume-idle: refused for a pi run, whose turn end the helper could not see', async () => {
  const session = await hosted({ handle: piHandleNext() });
  fabricateHistory(session);
  const fake = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: piScreen('idle') },
    caller: '@1',
  });

  await expect(
    scheduleSelfRestart(ws, session.id, { host: fake, assumeIdle: true }),
  ).rejects.toMatchObject({ step: 'unsupported' });
  expect(fake.detached).toEqual([]);
});

test('helper --assume-idle: the caller’s own turn is still waited out, and a withheld retry keeps the flag', async () => {
  const session = await hosted({});
  fabricateHistory(session);
  const busy = fakeHost({
    windows: [own(session)],
    screens: { [session.id]: screenOf('mid-turn') },
    onTyped: 'exit',
  });
  const env = { ...process.env, [RESTART_OF_ENV]: session.id, WARD_RESTART_GRACE_MS: '600' };

  // The word is about the run at rest, never about this turn: busy past the grace is withheld.
  await expect(
    restartAfterTurn(ws, session.id, { host: busy, env, assumeIdle: true }),
  ).rejects.toMatchObject({ step: 'busy' });
  expect(busy.typed).toEqual([]);
  expect((await readRestartNotice(id, session.id))?.retry).toBe(
    `ward session restart ${session.id} --assume-idle`,
  );
});

test('helper --assume-idle: once the turn ends, the restart is measured, with its busy check', async () => {
  const session = await hosted({});
  fabricateHistory(session);
  const screens: Record<string, string> = { [session.id]: screenOf('mid-turn') };
  const fake = fakeHost({ windows: [own(session)], screens, onTyped: 'exit' });
  setTimeout(() => {
    screens[session.id] = screenOf('after-turn');
  }, 700);
  const env = { ...process.env, [RESTART_OF_ENV]: session.id, WARD_RESTART_GRACE_MS: '5000' };

  const row = await restartAfterTurn(ws, session.id, { host: fake, env, assumeIdle: true });

  expect(row).toMatchObject({ outcome: 'restarted', idle: 'measured' });
  expect(fake.typed[0]?.ready).toBeDefined();
});

test('sweep --assume-idle: pi runs are restarted on the word, a busy run is refused, one refusal never stops the rest', async () => {
  await openProject(ws, 'alpha');
  const coordinator = await openWorkspaceSession(ws, 'coordinate', launch('c'));
  const piIdle = await openFloorSession(ws, 1, 'pi idle', { handle: piHandleNext(), host: 'tmux' });
  const piDialog = await openFloorSession(ws, 1, 'pi dialog', {
    handle: piHandleNext(),
    host: 'tmux',
  });
  const piDraft = await openFloorSession(ws, 1, 'pi draft', {
    handle: piHandleNext(),
    host: 'tmux',
  });
  const piLast = await openFloorSession(ws, 1, 'pi last', { handle: piHandleNext(), host: 'tmux' });
  const claudeBusy = await openFloorSession(ws, 1, 'claude busy', launch('b'));
  for (const s of [coordinator, piIdle, piDialog, piDraft, piLast, claudeBusy]) fabricateHistory(s);
  const fake = fakeHost({
    windows: [
      own(coordinator, 0, '@1'),
      own(piIdle, 1, '@2'),
      own(piDialog, 1, '@3'),
      own(piDraft, 1, '@4'),
      own(piLast, 1, '@5'),
      own(claudeBusy, 1, '@6'),
    ],
    screens: {
      [coordinator.id]: screenOf('idle'),
      [piIdle.id]: piScreen('idle'),
      [piDialog.id]: piScreen('settings-dialog'),
      [piDraft.id]: piScreen('idle'),
      [piLast.id]: piScreen('idle'),
      [claudeBusy.id]: screenOf('mid-turn'),
    },
    onTyped: 'exit',
  });
  // The draft is found only as the exit line is read back, under the lock.
  const typing = fake.typeLine.bind(fake);
  fake.typeLine = (request) =>
    request.session === piDraft.id
      ? { outcome: 'withheld', reason: 'its input line already held text', why: 'draft' }
      : typing(request);

  const plain = await planRestartAll(ws, { host: fake });
  expect(plain.sessions.map((s) => s.step)).toEqual([
    'restart',
    'unsupported',
    'unsupported',
    'unsupported',
    'unsupported',
    'busy',
  ]);

  const plan = await planRestartAll(ws, { host: fake, assumeIdle: true });
  expect(plan.assumeIdle).toBe(true);
  expect(plan.sessions.map((s) => [s.record.id, s.step, s.idle])).toEqual([
    [coordinator.id, 'restart', 'measured'],
    [piIdle.id, 'restart', 'assumed'],
    [piDialog.id, 'no-prompt', undefined],
    [piDraft.id, 'restart', 'assumed'],
    [piLast.id, 'restart', 'assumed'],
    [claudeBusy.id, 'busy', undefined],
  ]);
  const json = sessionRestartAllJson(plan, plan.sessions, false);
  expect(sessionRestartAllShape.parse(json)).toMatchObject({ assumeIdle: true });
  expect(json.sessions.map((s) => s.idle)).toEqual(plan.sessions.map((s) => s.idle));

  // The enactment follows the plan's word, whatever its caller passes.
  const rows = await enactRestartAll(ws, plan, { host: fake });
  expect(rows.map((r) => [r.outcome ?? r.step, r.refusedAt])).toEqual([
    ['restarted', undefined],
    ['restarted', undefined],
    ['no-prompt', undefined],
    ['refused', 'draft'],
    ['restarted', undefined],
    ['busy', undefined],
  ]);
  expect(fake.relaunched.map((r) => r.window)).toEqual(['@1', '@2', '@5']);
  expect(fake.typed.map((t) => t.window)).not.toContain('@6');
  expect(leftUndone(rows)).toBe(true);
});

// -- the run's own word first, and Rex (design/0128-rex-host-restart/) ------------------

test.each<[string, 'idle' | 'working' | 'blocked', RestartStep, string]>([
  // The reordered gate (0121): a host's report stands in for an adapter with no idle reader.
  ['reports idle', 'idle', 'restart', 'idle (it reports itself idle)'],
  ['reports working', 'working', 'busy', 'it reports itself working'],
  ['reports blocked on a question', 'blocked', 'busy', 'it reports itself blocked'],
])('assess, no --assume-idle: a pi run whose host %s → %s', async (_, state, step, says) => {
  const session = await hosted({ handle: piHandleNext() });
  fabricateHistory(session);
  const fake = fakeHost({ windows: [own(session)], screens: { [session.id]: piScreen('idle') } });
  fake.programState = () => ({ outcome: 'reported', state });

  const row = await assessSession(ws, session.id, { host: fake });

  expect([row.step, row.signal]).toEqual([step, 'program-status']);
  expect(row.detail).toContain(says);
  expect(row.idle).toBe(step === 'restart' ? 'measured' : undefined);
});

test('rex: an idle run is typed its exit with the record’s binding, and started again in a new block of its window', async () => {
  const session = await rexHosted();
  fabricateTranscript(session);
  const fake = rexFake(session, { screens: { [session.id]: screenOf('idle') }, onTyped: 'exit' });

  const row = await restartSession(ws, session.id, { host: fake });

  expect(row).toMatchObject({
    outcome: 'restarted',
    signal: 'program-status',
    placed: { group: 'host-0', window: NEW_BLOCK.block, inPlace: true },
  });
  // The line goes only into a block the record binds, so Rex is handed the binding.
  expect(fake.typed.map((t) => [t.text, t.recorded?.runs.map((r) => r.binding)])).toEqual([
    ['/exit ', [BINDING]],
  ]);
  expect(fake.relaunched[0]?.recorded?.runs.map((r) => r.binding)).toEqual([BINDING]);
  // The `resumed` event names Rex and keeps the new block's binding, committed.
  const after = (await findSession(ws, session.id)).record;
  expect(after.events?.map((e) => [e.event, e.host, e.binding])).toEqual([
    ['opened', 'rex', BINDING],
    ['resumed', 'rex', NEW_BLOCK],
  ]);
  expect(gitOrThrow(ws, 'status', '--porcelain').stdout).toBe('');
});

test.each<[string, (s: SessionRecord) => Partial<FakeHostOptions>, RestartStep, string]>([
  // design/0131-rex-host-restore-and-reboot/: assessed as any run; the
  // restart adopts it first (below).
  [
    'a run Rex brought back by itself after its server restarted',
    (s) => ({ windows: [{ ...own(s), restored: 'run' }] }),
    'restart',
    'rex brought it back after its server restarted, and the restart adopts it first',
  ],
  [
    'the caller stands in its block: Rex has no helper to hand it to',
    () => ({ caller: '@1' }),
    'unsupported',
    'rex has no helper Ward can hand a restart from inside to',
  ],
])('rex: %s → %s, nothing typed', async (_, extra, step, says) => {
  const session = await rexHosted();
  fabricateTranscript(session);
  const fake = rexFake(session, { screens: { [session.id]: screenOf('idle') }, ...extra(session) });
  const row = await assessSession(ws, session.id, { host: fake });
  expect(row.step).toBe(step);
  expect(row.detail).toContain(says);
  expect([fake.typed, fake.relaunched]).toEqual([[], []]);
});

test('rex: a run Rex brought back is adopted first, then restarted as any run', async () => {
  const session = await rexHosted();
  fabricateTranscript(session);
  const adoptedAs: RexBinding = { ...BINDING, instanceId: 'life-2' };
  const fake = rexFake(session, { screens: { [session.id]: screenOf('idle') }, onTyped: 'exit' });
  // As Rex reads it: the record's latest run; the block placed before the
  // server restarted holds the conversation Rex brought back until adopted.
  const host = {
    ...fake,
    find(sid: string, recorded?: RecordedRuns): FindResult {
      const run = recorded?.runs.at(-1);
      const found = fake.find(sid);
      if (run === undefined || found.outcome !== 'answered') return found;
      return {
        outcome: 'answered',
        windows: found.windows.map((w) => ({
          ...w,
          window: run.binding.block,
          tags: { session: sid, epoch: run.epoch },
          ...(run.binding.block === BINDING.block && run.adopted !== true
            ? { restored: 'run' as const }
            : {}),
        })),
      };
    },
    adopt: (): AdoptResult => ({ outcome: 'adopt', binding: adoptedAs }),
  };

  const row = await restartSession(ws, session.id, { host });

  expect(row).toMatchObject({ outcome: 'restarted', host: 'rex', step: 'restart' });
  const after = (await findSession(ws, session.id)).record;
  expect(after.events?.map((e) => [e.event, e.binding, e.by])).toEqual([
    ['opened', BINDING, undefined],
    ['resumed', adoptedAs, 'host'],
    ['resumed', NEW_BLOCK, undefined],
  ]);
  // The exit was typed into the adopted run, the record handing over the adoption.
  expect(fake.typed.map((t) => t.recorded?.runs.at(-1))).toEqual([
    { epoch: after.events?.[1]?.at ?? '', binding: adoptedAs, adopted: true },
  ]);
  expect(gitOrThrow(ws, 'log', '-3', '--format=%s').stdout).toContain(
    `Record that rex brought session ${session.id} back`,
  );
});

test('sweep: a Rex-hosted session is a row of its own, assessed and restarted in Rex', async () => {
  const tmuxRun = await hosted({});
  const session = await rexHosted();
  fabricateTranscript(tmuxRun);
  fabricateTranscript(session);
  const rex = rexFake(session, { screens: { [session.id]: screenOf('idle') }, onTyped: 'exit' });
  const tmux = fakeHost({
    windows: [own(tmuxRun, 0, '@2')],
    screens: { [tmuxRun.id]: screenOf('idle') },
    onTyped: 'exit',
  });
  const plan = await planRestartAll(ws, { host: tmux, hosts: [rex] });
  expect(plan.kind).toBe('tmux');
  expect(plan.notHosted).toBe(0);
  expect(plan.sessions.map((s) => [s.record.id, s.host, s.step, s.signal])).toEqual([
    [tmuxRun.id, 'tmux', 'restart', 'screen'],
    [session.id, 'rex', 'restart', 'program-status'],
  ]);
  const json = sessionRestartAllShape.parse(sessionRestartAllJson(plan, plan.sessions, false));
  expect(json.sessions.map((s) => s.host)).toEqual(['tmux', 'rex']);
  // Enacted, each row is restarted in its own host.
  const rows = await enactRestartAll(ws, plan, { host: tmux, hosts: [rex] });
  expect(rows.map((r) => [r.host, r.outcome])).toEqual([
    ['tmux', 'restarted'],
    ['rex', 'restarted'],
  ]);
  expect(rex.relaunched.map((r) => r.window)).toEqual(['@1']);
  expect(tmux.relaunched.map((r) => r.window)).toEqual(['@2']);
});

test('sweep: rex not usable here makes its rows unknown, and tmux is planned as before', async () => {
  const tmuxRun = await hosted({});
  const session = await rexHosted();
  fabricateTranscript(tmuxRun);
  const rex = rexFake(session, { unusable: 'no Rex server is running' });
  const tmux = fakeHost({
    windows: [own(tmuxRun, 0, '@2')],
    screens: { [tmuxRun.id]: screenOf('idle') },
  });
  const plan = await planRestartAll(ws, { host: tmux, hosts: [rex] });
  expect(plan.sessions.map((s) => [s.host, s.step])).toEqual([
    ['tmux', 'restart'],
    ['rex', 'unknown'],
  ]);
  expect(plan.sessions[1]?.detail).toContain('no Rex server is running');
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
  expectPlainText([result.stderr]); // nothing to fill in: a command it names is whole
  expect(head()).toBe(before);
});

test('ward session restart --help: what --assume-idle asserts, what a wrong word costs, and who may give it', async () => {
  const help = (await callWard(['session', 'restart', '--help'], ws)).stdout.replace(/\s+/gu, ' ');
  for (const says of [
    '--assume-idle',
    'sits idle at an empty, ordinary prompt',
    'if a run is in fact mid-turn it ends at once and that turn is cut off',
    'a draft on the line, background work Ward can see, and a run that does not end in time are still refused',
    'An agent passes it only when its human asks.',
  ]) {
    expect(help).toContain(says);
  }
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
let piHome: string;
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

const BINDING: RexBinding = { block: '@1', hostId: 'host-a', instanceId: 'life-1' };
const NEW_BLOCK: RexBinding = { block: 'block:new', hostId: 'host-a', instanceId: 'life-1' };

/** A session whose run was placed in Rex: the launch names Rex and keeps its binding (0124). */
async function rexHosted(): Promise<SessionRecord> {
  handles += 1;
  const opened = await openWorkspaceSession(ws, 'in rex', {
    handle: `claude:rex-${handles}`,
    host: 'rex',
  });
  const listing = await findSession(ws, opened.id);
  return (await keepBinding(ws, listing, BINDING)).record;
}

/**
 * The fake as Rex: its own kind, a report of idle, no helper for a restart
 * from inside, and a relaunch that hands back the new block's binding.
 */
function rexFake(session: SessionRecord, options: FakeHostOptions) {
  const { runDetached: _helper, ...fake } = fakeHost({ windows: [own(session)], ...options });
  return {
    ...fake,
    kind: 'rex' as const,
    programState: (): ProgramState => ({ outcome: 'reported', state: 'idle' }),
    relaunch(request: RelaunchRequest): Relaunched {
      fake.relaunch(request);
      return { window: NEW_BLOCK.block, binding: NEW_BLOCK };
    },
  };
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

let piRuns = 0;

/** A fresh pi handle: its native id is what its history file is named for. */
function piHandleNext(): string {
  piRuns += 1;
  return `pi:0000000${piRuns}-pi-run`;
}

/** The run's history, where its harness keeps it — returned as the path. */
function fabricateHistory(record: SessionRecord): string {
  if (!(record.handle ?? '').startsWith('pi:')) {
    fabricateTranscript(record);
    return join(claudeHome, 'projects', mungeCwd(ws), `${nativeIdOf(record)}.jsonl`);
  }
  const dir = piSessionDir(ws, { PI_CODING_AGENT_DIR: piHome });
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `2026-12-04T00-00-00-000Z_${nativeIdOf(record)}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: 'session', id: nativeIdOf(record), cwd: ws })}\n`);
  return path;
}

function fabricateTranscript(record: SessionRecord): void {
  const dir = join(claudeHome, 'projects', mungeCwd(ws));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${nativeIdOf(record)}.jsonl`), '{"type":"user"}\n');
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
  piHome = join(scratch, `pi-home-${caseId}`);
  process.env.PI_CODING_AGENT_DIR = piHome;
  process.env.WARD_STATE_DIR = join(scratch, `state-${caseId}`);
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
