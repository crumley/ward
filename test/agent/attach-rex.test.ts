// Attach and observe on a host no terminal can join
// (design/0132-rex-host-attach-and-observe/), against a Rex-like stand-in host:
// attach asks the host to bring the run's tab to the front, from the caller's
// own Rex terminal when it runs in one, and records `attached` only when an app
// showed it; it says where the run is either way, needs no terminal, and
// refuses — asking nothing — a host that is not usable or cannot answer.
// Observe reads the run's screen once and records nothing. The re-create and
// adoption paths run through `ward session resume`, and are
// test/cli/rex-attach-live.test.ts's, on a real Rex server.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { attachSession, joinsFromApp, observeSession } from '../../src/agent/attach.ts';
import type {
  FindResult,
  PlacementHost,
  RecordedRuns,
  ScreenResult,
  ShowRequest,
  ShowResult,
  Whereabouts,
  WhereResult,
} from '../../src/host/host.ts';
import type { RexBinding } from '../../src/store/types.ts';
import {
  findSession,
  keepBinding,
  openWorkspaceSession,
  readAllSessions,
} from '../../src/workspace/sessions.ts';
import { applyGitTestEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

const BINDING: RexBinding = { block: 'block:B1', hostId: 'host-1', instanceId: 'instance-1' };
const WHERE: Whereabouts = {
  group: 'ws-f0-workspace',
  groupId: 'session:S1',
  tab: 'coord',
  tabId: 'window:W1',
  window: BINDING.block,
};

test('attach with no app to ask says where the run is, records nothing, and needs no terminal', async () => {
  const id = await rexLaunch();
  const stub = rex({ show: { outcome: 'not-shown', where: WHERE, why: 'no-app', reason: 'none' } });
  const located = await attachSession(ws, id, { terminal: false, host: stub.host, env: {} });
  expect(located).toMatchObject({
    recreated: false,
    adopted: false,
    live: { kind: 'rex', state: 'live', window: BINDING.block },
    shown: { outcome: 'not-shown', why: 'no-app', where: WHERE },
  });
  expect(stub.shown).toEqual([
    {
      window: BINDING.block,
      session: id,
      recorded: expect.objectContaining({
        runs: [{ epoch: expect.any(String), binding: BINDING }],
      }),
    },
  ]);
  expect(await events(id)).toEqual(['opened']);
});

test('attach from inside a Rex terminal asks from there; an app that showed it is recorded', async () => {
  const id = await rexLaunch();
  const stub = rex({ show: { outcome: 'shown', where: WHERE, client: 'laptop' } });
  const located = await attachSession(ws, id, {
    terminal: false,
    host: stub.host,
    env: { REX_BLOCK: 'block:CALLER' },
  });
  expect(located).toMatchObject({ shown: { outcome: 'shown', client: 'laptop' } });
  expect(stub.shown[0]?.from).toBe('block:CALLER');
  expect(await events(id)).toEqual(['opened', 'attached']);
});

test.each<[string, Parameters<typeof rex>[0], string]>([
  ['an unusable host', { usable: false }, 'cannot attach: rex is not usable here'],
  ['a host that cannot answer', { unknown: 'server not answering' }, 'cannot tell whether session'],
  [
    'a run the host no longer shows',
    { show: { outcome: 'absent', reason: 'the window is gone' } },
    'cannot bring session',
  ],
])('attach refuses %s, recording nothing', async (_, options, says) => {
  const id = await rexLaunch();
  const stub = rex(options);
  await expect(
    attachSession(ws, id, { terminal: false, host: stub.host, env: {} }),
  ).rejects.toThrow(says);
  if (options?.show === undefined) expect(stub.shown).toEqual([]);
  expect(await events(id)).toEqual(['opened']);
});

test('observe prints the run’s screen once, with where it is, and records nothing', async () => {
  const id = await rexLaunch();
  const stub = rex({ screen: { outcome: 'read', screen: '❯ hello' } });
  const printed = await observeSession(ws, id, { terminal: false, host: stub.host, env: {} });
  expect(printed).toMatchObject({ screen: '❯ hello', where: WHERE, live: { state: 'live' } });
  expect(stub.shown).toEqual([]);
  expect(await events(id)).toEqual(['opened']);
});

test.each<[string, Parameters<typeof rex>[0], string]>([
  [
    'a run that has ended',
    { dead: true },
    'observe reads a live run. Re-create it with ward session attach',
  ],
  ['a run with no window', { gone: true }, 'is not running (it has no window)'],
  ['a host that cannot answer', { unknown: 'no answer' }, 'cannot tell whether session'],
  [
    'a screen the host cannot read',
    { screen: { outcome: 'unknown', reason: 'rex timed out' } },
    'cannot read session',
  ],
])('observe refuses %s, starting and recording nothing', async (_, options, says) => {
  const id = await rexLaunch();
  const stub = rex(options);
  await expect(
    observeSession(ws, id, { terminal: false, host: stub.host, env: {} }),
  ).rejects.toThrow(says);
  expect(stub.placed).toBe(0);
  expect(await events(id)).toEqual(['opened']);
});

test('only a session whose host is joined from an app has an attach that --json reports', async () => {
  const id = await rexLaunch();
  expect(await joinsFromApp(ws, id, {})).toBe(true);
  const tmux = await openWorkspaceSession(ws, 'tmux run', { handle: 'claude:t', host: 'tmux' });
  expect(await joinsFromApp(ws, tmux.id, {})).toBe(false);
});

// -- below the cases --------------------------------------------------------------

let ws: string;
const dirs: string[] = [];

beforeEach(async () => {
  applyGitTestEnv();
  const parent = makeTempDir();
  dirs.push(parent);
  ws = join(parent, 'ws');
  await preparedWorkspace(ws);
});

afterAll(() => {
  for (const dir of dirs) removeDir(dir);
});

/** An open workspace session whose launch event names Rex and keeps its binding. */
async function rexLaunch(): Promise<string> {
  await openWorkspaceSession(ws, 'rex run', { handle: 'claude:r', host: 'rex' });
  const [listing] = await readAllSessions(ws);
  if (listing === undefined) throw new Error('no session');
  return (await keepBinding(ws, listing, BINDING)).record.id;
}

async function events(id: string): Promise<string[]> {
  return ((await findSession(ws, id))?.record.events ?? []).map((event) => event.event);
}

/** A Rex-like host: it finds the runs the record binds, and answers show, whereIs and screen as told. */
function rex(
  options: {
    usable?: boolean;
    unknown?: string;
    dead?: boolean;
    gone?: boolean;
    show?: ShowResult;
    screen?: ScreenResult;
  } = {},
) {
  const shown: ShowRequest[] = [];
  let placed = 0;
  const host = {
    kind: 'rex',
    check: () =>
      options.usable === false
        ? { usable: false as const, reason: 'no Rex server is running' }
        : { usable: true as const, version: 'rex test (api 31)' },
    prepare: () => {},
    place() {
      placed += 1;
      throw new Error('placed');
    },
    find(session: string, recorded?: RecordedRuns): FindResult {
      if (options.unknown !== undefined) return { outcome: 'unknown', reason: options.unknown };
      if (recorded === undefined || options.gone === true)
        return { outcome: 'answered', windows: [] };
      return {
        outcome: 'answered',
        windows: recorded.runs.map((run) => ({
          window: run.binding.block,
          groups: [{ name: WHERE.group, stamp: recorded.group }],
          tags: { session, epoch: run.epoch },
          dead: options.dead === true,
          ...(options.dead === true ? { exitStatus: 3 } : {}),
        })),
      };
    },
    close: () => ({ outcome: 'closed' as const }),
    whereToWatch: (group: string) => `in the Rex app, session '${group}'`,
    whereIs: (): WhereResult => ({ outcome: 'read', where: WHERE }),
    show(request: ShowRequest): ShowResult {
      shown.push(request);
      return options.show ?? { outcome: 'not-shown', where: WHERE, why: 'no-app', reason: 'none' };
    },
    screen: (): ScreenResult => options.screen ?? { outcome: 'read', screen: '' },
  } satisfies PlacementHost;
  return {
    host,
    shown,
    get placed() {
      return placed;
    },
  };
}
