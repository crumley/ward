// The Ward-shaped half of detached hosting (design/0031-detached-session-hosting/),
// against a FAKE host: placement as a pure function of records,
// what a hosted launch asks the host for (and when — inside the store write,
// after the record is on disk), ownership by tag + epoch + workspace stamp,
// resume's gate, and close's teardown, which ends the session's own window
// and never a stranger's. The real tmux is test/host/tmux-live.test.ts's.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  chooseHost,
  classify,
  guardResume,
  type HostChoice,
  type HostFlag,
  type LiveState,
  latestLaunch,
  placeLaunch,
  type Teardown,
  teardownSession,
} from '../../src/agent/host.ts';
import { isCoordinator, placementFloor } from '../../src/agent/placement.ts';
import { locateSession } from '../../src/agent/run.ts';
import type { AgentHost, Resolved } from '../../src/agent/settings.ts';
import { sessionLocateJson } from '../../src/cli/json.ts';
import { claudeAdapter } from '../../src/harness/claude.ts';
import type { FindResult, FoundWindow } from '../../src/host/host.ts';
import type { SessionRecord } from '../../src/store/types.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import { GROUND_FLOOR, openProject } from '../../src/workspace/projects.ts';
import {
  type OpenSessionListing,
  openFloorSession,
  openSession,
  openWorkspaceSession,
  readAllSessions,
  recordResume,
} from '../../src/workspace/sessions.ts';
import { closeTask, openTask } from '../../src/workspace/tasks.ts';
import { applyGitTestEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';
import { fakeHost } from './fake-host.ts';

const EPOCH = '2026-11-08T10:00:00.000Z';
const WS = 'ws-0123456789abcdef';

// -- placement, and which session is the coordinator: pure over records ------

const coordinator = listing('', { id: 'workspace-1@t', scope: 'workspace' });
const floor3 = listing('projects/3-c', { id: 'f3-1@t', scope: 'project', floor: 3 });

test.each<[string, OpenSessionListing, number, boolean]>([
  ['workspace scope, no parent: the coordinator', coordinator, 0, true],
  ['a floor session', floor3, 3, false],
  [
    'a task session, by where its task stands',
    listing('projects/5-e/tasks/t2-x', { id: 'x-1@t', task: 't2' }),
    5,
    false,
  ],
  ['a legacy bare task', listing('tasks/t1-old', { id: 'old-1@t', task: 't1' }), 0, false],
  // A floor's own session stays home whoever started it
  // (design/0090-floor-sessions-stay-home/): its floor's host is where the
  // floor is tended.
  [
    "a floor-5 session the floor-3 one started: its own floor, not its parent's",
    listing('projects/5-e', { id: 'f5-1@t', scope: 'project', floor: 5, parent: 'f3-1@t' }),
    5,
    false,
  ],
  [
    'a floor-5 session working a task, started by the floor-3 one: its own floor',
    listing('projects/5-e', {
      id: 'f5-4@t',
      scope: 'project',
      floor: 5,
      parent: 'f3-1@t',
      events: [{ event: 'task-named', at: EPOCH, task: 'f5t2-x' }],
    }),
    5,
    false,
  ],
  [
    "a task session the floor-3 one started: its task's floor",
    listing('projects/5-e/tasks/t2-x', { id: 'x-2@t', task: 't2', parent: 'f3-1@t' }),
    5,
    false,
  ],
  [
    "a ground-floor session the floor-3 one started: the ground floor's host",
    listing('projects/0-workspace', {
      id: 'f0-2@t',
      scope: 'project',
      floor: 0,
      parent: 'f3-1@t',
    }),
    0,
    false,
  ],
  [
    'a floor-5 session the coordinator started: its own (a floor-0 parent never pulls)',
    listing('projects/5-e', { id: 'f5-2@t', scope: 'project', floor: 5, parent: 'workspace-1@t' }),
    5,
    false,
  ],
  [
    'a workspace-scope child of the coordinator: floor 0, a helper, not the coordinator',
    listing('', { id: 'workspace-2@t', scope: 'workspace', parent: 'workspace-1@t' }),
    0,
    false,
  ],
  [
    "a workspace-scope child of a floor-3 session: floor 3's host, not the coordinator",
    listing('', { id: 'workspace-3@t', scope: 'workspace', parent: 'f3-1@t' }),
    3,
    false,
  ],
  [
    "a helper's helper, the first started by floor 3's session: floor 3's host",
    listing('', { id: 'workspace-5@t', scope: 'workspace', parent: 'workspace-3@t' }),
    3,
    false,
  ],
  [
    'a ground-floor session is not the coordinator',
    listing('projects/0-workspace', { id: 'f0-1@t', scope: 'project', floor: 0 }),
    0,
    false,
  ],
  [
    'a parent with no record here: its own floor',
    listing('projects/5-e', { id: 'f5-3@t', scope: 'project', floor: 5, parent: 'nobody-1@t' }),
    5,
    false,
  ],
])('%s → floor %p, coordinator %p', (_name, session, floor, isIt) => {
  const helper = listing('', { id: 'workspace-3@t', scope: 'workspace', parent: 'f3-1@t' });
  const all = [coordinator, floor3, helper, session];
  expect(placementFloor(session, all)).toBe(floor);
  expect(isCoordinator(session.record)).toBe(isIt);
});

test('a parent chain that loops (only a hand edit makes one) stops at the loop', () => {
  const a = listing('', { id: 'a-1@t', scope: 'workspace', parent: 'b-1@t' });
  const b = listing('', { id: 'b-1@t', scope: 'workspace', parent: 'a-1@t' });
  // a → b → (a again: stop) — b answers its own floor, and a inherits nothing.
  expect(placementFloor(a, [a, b])).toBe(0);
  expect(placementFloor(b, [a, b])).toBe(0);
});

// -- ownership: tag, epoch, and the workspace stamp ----------------------------

test.each<[string, FindResult, LiveState['state'], string[]]>([
  ['our window, running', answered(win('@1')), 'live', []],
  ['our window, its run ended', answered(win('@1', { dead: true, exitStatus: 3 })), 'exited', []],
  ['nothing tagged', answered(), 'gone', []],
  ['tagged, but from another life', answered(win('@2', { epoch: 'earlier' })), 'gone', ['@2']],
  // Another workspace's session of the same id is its business, not a stranger here.
  [
    "tagged, but in another workspace's host",
    answered(win('@3', { workspace: 'other-ws-0123456' })),
    'gone',
    [],
  ],
  [
    'tagged, but moved into a host with no stamps',
    answered({ ...win('@4'), groups: [{ name: 'scratch' }] }),
    'gone',
    ['@4'],
  ],
  ['the host could not answer', { outcome: 'unknown', reason: 'timed out' }, 'unknown', []],
])('%s → %p', (_name, answer, state, strangers) => {
  const { live } = classify(hostedRecord(), answer, WS, 0, 'tmux');
  expect(live.state).toBe(state);
  expect(live.strangers).toEqual(strangers);
});

test('a window an older Ward linked into several hosts reports the one its placement floor names', () => {
  const linked = win('@1', { groups: ['ward-a-f2', 'ward-a-f0'] });
  expect(classify(hostedRecord(), answered(linked), WS, 0, 'tmux').live.group).toBe('ward-a-f0');
});

test("the epoch is the latest launch's `at` — a resume re-dates the live half", () => {
  const record = hostedRecord([{ event: 'resumed', at: 'later', host: 'tmux' }]);
  expect(latestLaunch(record)?.at).toBe('later');
  expect(classify(record, answered(win('@1')), WS, 0, 'tmux').live.state).toBe('gone');
});

// -- a hosted launch, through the store ---------------------------------------

test('placement runs inside the open, after the record is on disk, and asks for exactly this', async () => {
  const host = fakeHost();
  const choice: HostChoice = { kind: 'tmux', host, workspace: await workspaceId(ws) };
  let sawRecord = false;
  const record = await openWorkspaceSession(ws, 'coordinate', {
    handle: 'claude:abc',
    host: 'tmux',
    withinLock: async (opened) => {
      sawRecord = existsSync(join(ws, 'sessions', `${opened.record.id}.md`));
      await placeLaunch(ws, choice, opened, run(['--session-id', 'abc']), {
        WARD_CLAUDE_BIN: '/bin/stub',
      });
    },
  });
  expect(sawRecord).toBe(true);
  expect(record.events).toEqual([{ event: 'opened', at: record.openedAt, host: 'tmux' }]);
  const [request] = host.placed;
  expect(request).toMatchObject({
    group: { workspace: await workspaceId(ws), floor: 0 },
    naming: {
      name: `ws-${caseId}-f0-workspace`,
      title: `ws-${caseId} f0`,
      // The floor's recorded identity, in the record's terms (0060).
      identity: { color: 'silver', emoji: '🔧', label: 'f0 workspace' },
    },
    tags: { session: record.id, epoch: record.openedAt },
    label: 'coord', // what the session is, never its id
    cwd: ws,
    env: { WARD_AGENT: record.id }, // and nothing else of the caller's
    command: ['/bin/stub', '--session-id', 'abc'],
  });
  // The request carries no word of any other host: placement is one host's business.
  expect(Object.keys(request ?? {}).sort()).toEqual(
    // `first`: the coordinator is floor 0's attending (design/0089-floor-attending/),
    // so its window is asked to stand first in the host.
    ['command', 'cwd', 'env', 'first', 'group', 'label', 'naming', 'tags', 'version'].sort(),
  );
  expect(request?.first).toBe(true);
});

test("a floor session's placement asks for its own floor's host, and nothing of the coordinator", async () => {
  const host = fakeHost();
  const choice: HostChoice = { kind: 'tmux', host, workspace: await workspaceId(ws) };
  const place = (opened: OpenSessionListing) =>
    placeLaunch(ws, choice, opened, run([]), {}).then(() => {});
  const coordinatorRecord = await openWorkspaceSession(ws, undefined, {
    handle: 'claude:c',
    host: 'tmux',
    withinLock: place,
  });
  await openProject(ws, 'alpha');
  await openFloorSession(ws, 1, undefined, {
    handle: 'claude:f',
    host: 'tmux',
    startedBy: coordinatorRecord.id,
    withinLock: place,
  });
  const floorRequest = host.placed[1];
  expect(floorRequest?.group.floor).toBe(1); // the coordinator is a floor-0 parent: no pull
  expect(floorRequest?.naming.name).toBe(`ws-${caseId}-f1-alpha`);
  expect(floorRequest?.label).toBe('alpha');
  expect(JSON.stringify(floorRequest)).not.toContain(coordinatorRecord.id);
});

// -- resume's gate -----------------------------------------------------------

test('resume over a live window is refused toward joining it; nothing is ended', async () => {
  const open = await hostedOpen();
  const host = fakeHost({
    windows: [
      win('@1', {
        session: open.record.id,
        epoch: open.record.openedAt,
        workspace: await workspaceId(ws),
      }),
    ],
  });
  await expect(guardResume(ws, open, {}, host)).rejects.toThrow(/still running .* join it instead/);
  expect(host.closed).toEqual([]);
});

test('resume over a dead window carries how it ended, and ends it only when told to', async () => {
  const open = await hostedOpen();
  const host = fakeHost({
    windows: [
      win('@1', {
        session: open.record.id,
        epoch: open.record.openedAt,
        workspace: await workspaceId(ws),
        dead: true,
        exitSignal: 'SIGKILL',
      }),
    ],
  });
  const gate = await guardResume(ws, open, {}, host);
  expect(gate.cause).toBe('previous run killed by SIGKILL');
  // The gate ends nothing: the resume clears the window once its replacement stands.
  expect(host.closed).toEqual([]);
  gate.clearDead();
  expect(host.closed).toEqual(['@1']);
});

test('resume with no window at all has nothing to carry and nothing to clear', async () => {
  const open = await hostedOpen();
  const host = fakeHost();
  const gate = await guardResume(ws, open, {}, host);
  expect(gate.cause).toBeUndefined();
  gate.clearDead();
  expect(host.closed).toEqual([]);
});

test('resume when the host cannot answer is refused — never read as "not running"', async () => {
  const open = await hostedOpen();
  const host = fakeHost({ unknown: 'server not answering' });
  await expect(guardResume(ws, open, {}, host)).rejects.toThrow(
    /cannot tell .*server not answering/,
  );
});

test('a foreground launch asks the host nothing at all', async () => {
  const record = await openWorkspaceSession(ws, 'plain', { handle: 'claude:p' });
  const host = fakeHost({ unknown: 'must not be asked' });
  const listing = { scopeDir: '', record };
  expect((await guardResume(ws, listing, {}, host)).cause).toBeUndefined();
  expect(await teardownSession(ws, listing, {}, host)).toBeUndefined();
  expect(host.finds).toBe(0);
});

// -- close's teardown ----------------------------------------------------------

test.each<
  [string, (id: string, epoch: string, ws: string) => FoundWindow[], Teardown['outcome'], string[]]
>([
  [
    'its own window, running',
    (id, epoch, ws) => [win('@1', { session: id, epoch, workspace: ws })],
    'closed',
    ['@1'],
  ],
  [
    'its own window, dead',
    (id, epoch, ws) => [win('@1', { session: id, epoch, workspace: ws, dead: true })],
    'closed',
    ['@1'],
  ],
  ['no window', () => [], 'absent', []],
  [
    'only a stranger wearing its tag',
    (id, _epoch, ws) => [win('@9', { session: id, epoch: 'other life', workspace: ws })],
    'absent',
    [],
  ],
])('close with %s → %p, ending %p', async (_name, windows, outcome, ended) => {
  const open = await hostedOpen();
  const host = fakeHost({
    windows: windows(open.record.id, open.record.openedAt, await workspaceId(ws)),
  });
  const teardown = await teardownSession(ws, open, {}, host);
  expect(teardown?.outcome).toBe(outcome);
  expect(host.closed).toEqual(ended);
});

test('a window whose tag changed under the close is left standing and reported', async () => {
  const open = await hostedOpen();
  const host = fakeHost({
    windows: [
      win('@1', {
        session: open.record.id,
        epoch: open.record.openedAt,
        workspace: await workspaceId(ws),
      }),
    ],
    refuseClose: 'window @1 carries something else',
  });
  const teardown = await teardownSession(ws, open, {}, host);
  expect(teardown).toMatchObject({ outcome: 'refused', window: '@1' });
  expect(teardown?.detail).toContain('left window @1 standing');
});

test("a task's close sweeps its hosted session and ends that session's own window", async () => {
  await openTask(ws, 'feature', { floor: GROUND_FLOOR });
  const opened = await openSession(ws, 'f0t1', 'work', { handle: 'claude:t' });
  const resumed = await recordResume(ws, opened.id, { host: 'tmux' });
  const at = latestLaunch(resumed)?.at ?? '';
  const host = fakeHost({
    windows: [
      win('@4', { session: opened.id, epoch: at, workspace: await workspaceId(ws) }),
      win('@5', { session: opened.id, epoch: 'an earlier life', workspace: await workspaceId(ws) }),
    ],
  });
  const report = await closeTask(ws, 'f0t1', 'abandoned', { host });
  expect(report.steps).toContainEqual({
    step: 'live windows',
    detail: `${opened.id}: ended window @4; left standing, not this run's: @5`,
  });
  expect(host.closed).toEqual(['@4']);
});

// -- choosing the host (the explicit flag, the configured default) ------------

const unset: Resolved<AgentHost> = { provenance: 'absent' };
const tmuxConfigured: Resolved<AgentHost> = { provenance: 'global', value: 'tmux' };

test.each<[string, HostFlag | undefined, Resolved<AgentHost>, string | undefined, string]>([
  ['--foreground, whatever is configured', 'foreground', tmuxConfigured, undefined, 'foreground'],
  ['nothing asked and nothing configured', undefined, unset, undefined, 'foreground'],
  ['--detach with nothing configured: tmux', 'detach', unset, undefined, 'tmux'],
  ['a configured tmux', undefined, tmuxConfigured, undefined, 'tmux'],
  [
    'a configured tmux that cannot be had: the foreground, saying so',
    undefined,
    tmuxConfigured,
    'tmux missing',
    'foreground: host tmux unavailable (tmux missing) — running in the foreground; ' +
      'this session ends with this terminal',
  ],
])('choosing a host: %s', async (_, flag, configured, unusable, expected) => {
  const host = fakeHost(unusable === undefined ? {} : { unusable });
  const choice = await chooseHost(ws, flag, configured, {}, host);
  const said =
    choice.kind === 'foreground'
      ? ['foreground', ...(choice.notice === undefined ? [] : [choice.notice])].join(': ')
      : choice.kind;
  expect(said).toBe(expected);
  if (choice.kind === 'tmux') expect(choice.workspace).toBe(await workspaceId(ws));
});

test('--detach with no usable host is refused before anything is recorded', async () => {
  const host = fakeHost({ unusable: 'tmux missing' });
  await expect(chooseHost(ws, 'detach', tmuxConfigured, {}, host)).rejects.toThrow(
    'cannot detach: tmux missing. Nothing was recorded; run in the foreground with ' +
      'ward session open --foreground, or see: ward doctor',
  );
  expect(await readAllSessions(ws)).toEqual([]);
});

// -- locate carries the live half ------------------------------------------------

test("locate --json carries the host block: the live half beside the transcript's answer", async () => {
  const open = await hostedOpen();
  const window = win('@3', {
    session: open.record.id,
    epoch: open.record.openedAt,
    workspace: await workspaceId(ws),
    groups: ['ward-a-f0'],
  });
  const live = sessionLocateJson(
    await locateSession(ws, open.record.id, fakeHost({ windows: [window] })),
  );
  expect(live.host).toEqual({
    kind: 'tmux',
    state: 'live',
    floor: 0,
    host: 'ward-a-f0',
    window: '@3',
    strangers: [],
  });
  const gone = sessionLocateJson(await locateSession(ws, open.record.id, fakeHost()));
  expect(gone.host).toEqual({ kind: 'tmux', state: 'gone', floor: 0, strangers: [] });
});

// -- scaffolding ------------------------------------------------------------------

function win(
  window: string,
  over: Partial<{
    session: string;
    epoch: string;
    workspace: string;
    dead: boolean;
    exitStatus: number;
    exitSignal: string;
    groups: string[];
  }> = {},
): FoundWindow {
  const workspace = over.workspace ?? WS;
  return {
    window,
    groups: (over.groups ?? ['ward-a-f0']).map((name) => ({
      name,
      stamp: { workspace, floor: Number.parseInt(name.replace(/.*-f/, ''), 10) },
    })),
    tags: { session: over.session ?? 'workspace-1@t', epoch: over.epoch ?? EPOCH },
    dead: over.dead ?? false,
    ...(over.exitStatus === undefined ? {} : { exitStatus: over.exitStatus }),
    ...(over.exitSignal === undefined ? {} : { exitSignal: over.exitSignal }),
  };
}

function answered(...windows: FoundWindow[]): FindResult {
  return { outcome: 'answered', windows };
}

function hostedRecord(more: NonNullable<SessionRecord['events']> = []): SessionRecord {
  return {
    ...listing('', { id: 'workspace-1@t', scope: 'workspace' }).record,
    events: [{ event: 'opened', at: EPOCH, host: 'tmux' }, ...more],
  };
}

function listing(
  scopeDir: string,
  fields: Partial<SessionRecord> & { id: string },
): OpenSessionListing {
  return {
    scopeDir,
    record: {
      type: 'session',
      purpose: 'p',
      workingDirectory: '.',
      state: 'open',
      openedAt: EPOCH,
      ...fields,
    },
  };
}

function run(argv: string[]) {
  return { harness: claudeAdapter, configuredCommand: undefined, argv };
}

/** A hosted workspace-scope session, opened through the store (the fake places nothing). */
async function hostedOpen(): Promise<OpenSessionListing> {
  const record = await openWorkspaceSession(ws, 'hosted', { handle: 'claude:h', host: 'tmux' });
  const found = (await readAllSessions(ws)).find((entry) => entry.record.id === record.id);
  if (found === undefined) throw new Error('the session did not land');
  return found;
}

let scratch: string;
let ws: string;
let caseId = 0;

beforeEach(async () => {
  applyGitTestEnv();
  caseId += 1;
  scratch ??= makeTempDir();
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
});

afterAll(() => {
  if (scratch !== undefined) removeDir(scratch);
});
