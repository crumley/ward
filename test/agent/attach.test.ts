// Joining a hosted run (design/0031-detached-session-hosting/), against a FAKE
// host: attach takes part through a view of the floor host and records
// `attached`; observe watches one window read-only and records `observed`;
// both verify the window is the record's own, and refuse — naming the way
// forward — everything they must not join. Neither links a window anywhere
// (design/0086-coordinator-stays-home/); observe never changes anything. The re-create path
// and the real views are test/host/tmux-live.test.ts's.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { attachSession, type Joined, observeSession } from '../../src/agent/attach.ts';
import type { FoundWindow } from '../../src/host/host.ts';
import type { SessionRecord } from '../../src/store/types.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import { openProject } from '../../src/workspace/projects.ts';
import {
  findSession,
  openFloorSession,
  openWorkspaceSession,
} from '../../src/workspace/sessions.ts';
import { applyGitTestEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';
import { type FakeHostOptions, fakeHost } from './fake-host.ts';

test('attach: a live window of its own is joined through an attach view, and recorded', async () => {
  const session = await hosted();
  const host = fakeHost({ windows: [own(session, ['f0'])], exitCode: 7 });
  const joined = viewed(await attachSession(ws, session.id, { terminal: true, host }));
  expect(host.views).toEqual([
    { group: group('f0'), window: '@1', mode: 'attach', workspace: id, ...GROUND() },
  ]);
  expect(joined.renamed).toEqual([]); // a host already wearing its name is left alone
  expect(host.entered).toEqual([{ name: `${group('f0')}-v1`, mode: 'attach' }]);
  expect(joined).toMatchObject({ exitCode: 7, recreated: false });
  expect(await events(session.id)).toEqual(['opened', 'attached']);
});

test.each<[string, (s: SessionRecord) => FakeHostOptions, boolean, string]>([
  ['no terminal to hand over', (s) => ({ windows: [own(s, ['f0'])] }), false, 'no terminal here'],
  ['an unusable host', () => ({ unusable: 'tmux missing' }), true, 'cannot attach: tmux'],
  [
    'a host that cannot answer — never read as gone, never re-created',
    () => ({ unknown: 'server not answering' }),
    true,
    'cannot tell whether session',
  ],
  [
    'only a stranger wearing its tag (an earlier run)',
    (s) => ({ windows: [{ ...own(s, ['f0']), tags: { session: s.id, epoch: 'older' } }] }),
    true,
    'fake kill @1',
  ],
])('attach refuses %s, joining and recording nothing', async (_, options, terminal, says) => {
  const session = await hosted();
  const host = fakeHost(options(session));
  await expect(attachSession(ws, session.id, { terminal, host })).rejects.toThrow(says);
  expect(host.views).toEqual([]);
  expect(host.placed).toEqual([]);
  expect(await events(session.id)).toEqual(['opened']);
});

test.each(['attach', 'observe'] as const)(
  '%s refuses a run whose host cannot join a terminal, by what it lacks, asking it nothing',
  async (verb) => {
    const session = await hosted();
    const { view: _view, ...lacking } = fakeHost({ windows: [own(session, ['f0'])] });
    const join = verb === 'attach' ? attachSession : observeSession;
    await expect(join(ws, session.id, { terminal: true, host: lacking })).rejects.toThrow(
      `runs in tmux, which Ward cannot ${verb} from a terminal`,
    );
    expect([lacking.views, lacking.entered, lacking.placed]).toEqual([[], [], []]);
    expect(await events(session.id)).toEqual(['opened']);
  },
);

test('attach refuses a session last run in the foreground: Ward cannot see that run', async () => {
  const foreground = await openWorkspaceSession(ws, 'here', { handle: 'claude:h' });
  const host = fakeHost();
  await expect(attachSession(ws, foreground.id, { terminal: true, host })).rejects.toThrow(
    `host it detached with: ward session resume ${foreground.id} --detach`,
  );
  expect(host.finds).toBe(0);
});

test("attaching a floor's session leaves the coordinator in the ground floor's host", async () => {
  const coordinator = await hosted();
  await openProject(ws, 'alpha');
  const floor = await hostedFloor(1);
  const host = fakeHost({
    windows: [own(coordinator, ['f0'], '@1'), own(floor, ['f1'], '@2')],
  });
  const joined = await attachSession(ws, floor.id, { terminal: true, host });
  expect(host.views.map((view) => [view.group, view.window])).toEqual([[group('f1'), '@2']]);
  expect(host.placed).toEqual([]);
  expect(host.closed).toEqual([]);
  expect(joined).not.toHaveProperty('repaired');
});

test("the coordinator is joined in the ground floor's host, whatever other hosts stand", async () => {
  const coordinator = await hosted();
  const host = fakeHost({
    windows: [own(coordinator, ['f0'], '@1')],
    groups: [
      { name: group('f2'), stamp: { workspace: id, floor: 2 }, clients: 0, windows: 1, created: 0 },
    ],
  });
  await attachSession(ws, coordinator.id, { terminal: true, host });
  expect(host.views.map((view) => [view.group, view.window])).toEqual([[group('f0'), '@1']]);
  expect(host.placed).toEqual([]);
});

test('a coordinator an older Ward linked into every host is joined in its own, and left linked', async () => {
  const coordinator = await hosted();
  await openProject(ws, 'alpha');
  // Linked first into floor 1's host, as `list-panes` may well name it.
  const host = fakeHost({ windows: [own(coordinator, ['f1', 'f0'], '@1')] });
  const joined = await attachSession(ws, coordinator.id, { terminal: true, host });
  expect(host.views).toEqual([
    { group: group('f0'), window: '@1', mode: 'attach', workspace: id, ...GROUND() },
  ]);
  expect(joined.recreated).toBe(false);
  expect(host.closed).toEqual([]);
});

// -- names, brought up to date in place (design/0061-host-names-and-titles/) ----

test('attach renames a host and its windows in place, then joins through the new name', async () => {
  const coordinator = await hosted();
  await openProject(ws, 'alpha');
  const floor = await hostedFloor(1);
  const old = { f0: `ward-${name()}-f0`, f1: `ward-${name()}-f1` };
  const at = (record: SessionRecord, names: string[], window: string): FoundWindow => ({
    ...own(record, [], window),
    groups: names.map((n) => ({
      name: n,
      stamp: { workspace: id, floor: n === old.f0 ? 0 : 1 },
    })),
  });
  const host = fakeHost({
    windows: [at(coordinator, [old.f0, old.f1], '@1'), at(floor, [old.f1], '@2')],
    groups: [{ name: 'someone-else', clients: 0, windows: 1, created: 0 }],
  });
  const joined = viewed(await attachSession(ws, floor.id, { terminal: true, host }));
  expect(joined.renamed).toEqual([
    `${old.f0} is now ${group('f0')}`,
    `${old.f1} is now ${group('f1')}`,
  ]);
  // Only this workspace's hosts, and only windows that verify as its own.
  expect(host.renames).toEqual([
    {
      groups: [
        // Each with the identity it wears: the same pass dresses a host from
        // before floors had one (design/0060-floor-identity/).
        { name: old.f0, naming: { name: group('f0'), ...GROUND() } },
        {
          name: old.f1,
          naming: {
            name: group('f1'),
            title: `${name()} f1`,
            identity: { color: 'blue', emoji: '🌊', label: 'f1 alpha' },
          },
        },
      ],
      windows: [
        { window: '@1', label: 'coord', running: true },
        { window: '@2', label: 'alpha', running: true },
      ],
    },
  ]);
  expect(host.views.map((view) => [view.group, view.title])).toEqual([
    [group('f1'), `${name()} f1`],
  ]);
  expect(host.placed).toEqual([]); // renamed, never re-created
  expect(host.closed).toEqual([]);
});

test('observe: a live window is watched through a one-window view, and recorded', async () => {
  const session = await hosted();
  const host = fakeHost({ windows: [own(session, ['f0'])] });
  await observeSession(ws, session.id, { terminal: true, host });
  expect(host.views).toEqual([
    // The view wears the floor it watches (0060); the host is not touched.
    { group: group('f0'), window: '@1', mode: 'observe', workspace: id, ...GROUND() },
  ]);
  expect(host.renames).toEqual([]); // watching changes nothing, names included
  expect(host.entered.map((view) => view.mode)).toEqual(['observe']);
  expect(host.placed).toEqual([]); // watching changes nothing
  expect(await events(session.id)).toEqual(['opened', 'observed']);
});

test.each<[string, (s: SessionRecord) => FakeHostOptions, string]>([
  [
    'an ended run',
    (s) => ({ windows: [{ ...own(s, ['f0']), dead: true, exitStatus: 3 }] }),
    'exited 3',
  ],
  ['a gone one', () => ({}), 'has no window'],
])('observe refuses %s, pointing at attach and locate', async (_, options, says) => {
  const session = await hosted();
  const host = fakeHost(options(session));
  const refusal = observeSession(ws, session.id, { terminal: true, host });
  await expect(refusal).rejects.toThrow(says);
  await expect(observeSession(ws, session.id, { terminal: true, host })).rejects.toThrow(
    `ward session attach ${session.id}, or read its history with ward session locate`,
  );
  expect(host.views).toEqual([]);
  expect(host.placed).toEqual([]); // observe never re-creates
  expect(await events(session.id)).toEqual(['opened']);
});

test('observe refuses a caller with no terminal, watching and recording nothing', async () => {
  const session = await hosted();
  const host = fakeHost({ windows: [own(session, ['f0'])] });
  await expect(observeSession(ws, session.id, { terminal: false, host })).rejects.toThrow(
    'observe joins this terminal to session',
  );
  await expect(observeSession(ws, session.id, { terminal: false, host })).rejects.toThrow(
    'there is no terminal here',
  );
  expect(host.views).toEqual([]);
  expect(await events(session.id)).toEqual(['opened']);
});

// -- scaffolding ------------------------------------------------------------------

let scratch: string;
let ws: string;
let id: string;
let caseId = 0;

/** The title and identity of a fresh workspace's ground floor (design/0060-floor-identity/). */
function GROUND() {
  return {
    title: `${name()} f0`,
    identity: { color: 'silver', emoji: '🔧', label: 'f0 workspace' },
  } as const;
}

function name(): string {
  return `ws-${caseId}`;
}

/** The host of a floor, as it is named now: floor 1 is `alpha` where a case opens it. */
function group(floor: string): string {
  const slug = { f0: '-workspace', f1: '-alpha' }[floor] ?? '';
  return `${name()}-${floor}${slug}`;
}

/** The session's own window: its tag, its latest launch as epoch, in this workspace's hosts. */
function own(record: SessionRecord, floors: string[], window = '@1'): FoundWindow {
  return {
    window,
    groups: floors.map((floor) => ({
      name: group(floor),
      stamp: { workspace: id, floor: Number.parseInt(floor.slice(1), 10) },
    })),
    tags: { session: record.id, epoch: record.events?.at(-1)?.at ?? '' },
    dead: false,
  };
}

function hosted(): Promise<SessionRecord> {
  return openWorkspaceSession(ws, 'hosted', { handle: 'claude:h', host: 'tmux' });
}

function hostedFloor(floor: number): Promise<SessionRecord> {
  return openFloorSession(ws, floor, 'hosted', { handle: 'claude:f', host: 'tmux' });
}

async function events(session: string): Promise<string[]> {
  return ((await findSession(ws, session)).record.events ?? []).map((event) => event.event);
}

beforeEach(async () => {
  applyGitTestEnv();
  caseId += 1;
  scratch ??= makeTempDir();
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
  id = await workspaceId(ws);
});

afterAll(() => {
  if (scratch !== undefined) removeDir(scratch);
});

/** A join through a view — what every attach on a host a terminal joins is. */
function viewed(result: Awaited<ReturnType<typeof attachSession>>): Joined {
  if (!('view' in result)) throw new Error('attach joined no view');
  return result;
}
