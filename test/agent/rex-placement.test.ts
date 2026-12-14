// The Ward side of a Rex-hosted run (design/0118-rex-host-first-slice/, with
// the record naming Rex since design/0124-rex-host-in-the-record/), against
// stand-in hosts: a launch Rex hosts names `rex` on its event and is completed
// with the run's binding in the same store write; the record is what every
// read hands the Rex host, so nothing machine-local is needed to find the run;
// every read of it goes to the Rex host, never to a tmux host a caller happened
// to hold; below format level 10 nothing is placed in Rex, with the upgrade as
// the remedy; the run's own word is asked only while it runs; and a
// placement-only host is never asked to rename, and offers where to watch.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  chooseHost,
  hostedBy,
  latestLaunch,
  liveStateOf,
  placeLaunch,
  REX_FORMAT_LEVEL,
  recordedRuns,
  teardownSession,
} from '../../src/agent/host.ts';
import {
  type AgentHost,
  agentSettingsSchema,
  machineAgentSettingsSchema,
  type Resolved,
} from '../../src/agent/settings.ts';
import { claudeAdapter } from '../../src/harness/claude.ts';
import {
  type FindResult,
  fullHost,
  type HostKind,
  type PlacementHost,
  type PlaceRequest,
  type ProgramState,
  type RecordedRuns,
} from '../../src/host/host.ts';
import { FORMAT_LEVELS, levelNeededBy } from '../../src/store/format.ts';
import type { RexBinding, SessionRecord } from '../../src/store/types.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import {
  keepBinding,
  type OpenSessionListing,
  openWorkspaceSession,
  readAllSessions,
} from '../../src/workspace/sessions.ts';
import { applyGitTestEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';
import { fakeHost } from './fake-host.ts';

const EPOCH = '2026-12-10T12:00:00.000Z';
const LATER = '2026-12-10T13:00:00.000Z';
const BINDING: RexBinding = { block: 'block:B1', hostId: 'host-1', instanceId: 'instance-1' };

test.each<[string, SessionRecord, HostKind | undefined]>([
  ['a tmux launch says so on its event', record({ host: 'tmux' }), 'tmux'],
  ['a Rex launch says so on its event', record({ host: 'rex', binding: BINDING }), 'rex'],
  ['a launch with no host ran in the foreground', record({}), undefined],
  [
    "an earlier Rex launch says nothing of the latest one's",
    record({ host: 'rex', binding: BINDING }, [{ event: 'resumed', at: LATER }]),
    undefined,
  ],
])('where a launch was hosted: %s', (_, session, expected) => {
  expect(hostedBy(session)).toBe(expected);
});

test('a binding the first slice kept in this machine’s state is not read: the record is the one home', () => {
  // Design 0118 named a Rex run only in WARD_STATE_DIR/rex/runs/<session>/<epoch>.json.
  const session = record({});
  const dir = join(state, 'rex', 'runs', encodeURIComponent(session.id));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${encodeURIComponent(EPOCH)}.json`), '{"type":"ward-rex-run"}');
  expect(hostedBy(session)).toBeUndefined();
});

test('the record hands the host every Rex launch it bound, by its epoch', () => {
  const second = { ...BINDING, block: 'block:B2', instanceId: 'instance-2' };
  const session = record({ host: 'rex', binding: BINDING }, [
    { event: 'resumed', at: LATER, host: 'rex', binding: second },
  ]);
  expect(recordedRuns(session, 'ws-x', 3)).toEqual({
    group: { workspace: 'ws-x', floor: 3 },
    runs: [
      { epoch: EPOCH, binding: BINDING },
      { epoch: LATER, binding: second },
    ],
  });
  expect(recordedRuns(record({ host: 'tmux' }), 'ws-x', 0).runs).toEqual([]);
});

test.each<[string, NonNullable<SessionRecord['events']>]>([
  ['a launch that names Rex', [{ event: 'opened', at: EPOCH, host: 'rex' }]],
  ['a launch that keeps a binding', [{ event: 'opened', at: EPOCH, binding: BINDING }]],
  ['a run the host brought back', [{ event: 'resumed', at: LATER, by: 'host' }]],
])('%s needs the Rex format level', (_, events) => {
  expect(levelNeededBy('session', { events })).toBe(REX_FORMAT_LEVEL);
  expect(FORMAT_LEVELS.find((entry) => entry.level === REX_FORMAT_LEVEL)?.entry).toBe(
    '0124-rex-host-in-the-record',
  );
  expect(levelNeededBy('session', { events: [{ event: 'opened', at: EPOCH, host: 'tmux' }] })).toBe(
    0,
  );
});

test('rex is a machine’s choice: its configuration takes it, the workspace record never does', () => {
  expect(machineAgentSettingsSchema.safeParse({ host: 'rex' }).success).toBe(true);
  expect(agentSettingsSchema.safeParse({ host: 'rex' }).success).toBe(false);
  expect(agentSettingsSchema.safeParse({ host: 'tmux' }).success).toBe(true);
});

test('a configured rex host is chosen, and offers placement only', async () => {
  const configured: Resolved<AgentHost> = { provenance: 'global', value: 'rex' };
  const choice = await chooseHost(ws, undefined, configured, env(), rex().host);
  expect(choice.kind).toBe('rex');
  if (choice.kind !== 'foreground') expect(fullHost(choice.host)).toBeUndefined();
});

test.each<[string, 'detach' | undefined]>([
  ['configured: the run starts in the foreground, saying why and the remedy', undefined],
  ['asked for with --detach: refused, with the remedy', 'detach'],
])('below the Rex format level nothing is placed in Rex — %s', async (_, flag) => {
  lowerFormat(REX_FORMAT_LEVEL - 1);
  const configured: Resolved<AgentHost> = { provenance: 'global', value: 'rex' };
  const stub = rex();
  const remedy =
    `needs workspace format ${REX_FORMAT_LEVEL}, and this workspace is at format ` +
    `${REX_FORMAT_LEVEL - 1} — raise it with: ward workspace upgrade`;
  if (flag === 'detach') {
    await expect(chooseHost(ws, flag, configured, env(), stub.host)).rejects.toThrow(remedy);
  } else {
    const choice = await chooseHost(ws, flag, configured, env(), stub.host);
    expect(choice.kind).toBe('foreground');
    if (choice.kind === 'foreground') expect(choice.notice).toContain(remedy);
  }
  expect(stub.placed).toEqual([]);
});

test('a Rex-hosted run is read from Rex, never from a tmux host the caller holds', async () => {
  const listing = await rexLaunch();
  const tmux = fakeHost();
  const live = await liveStateOf(ws, listing, { ...env(), WARD_REX_BIN: '/nonexistent/rex' }, tmux);
  expect(tmux.finds).toBe(0);
  expect(live).toMatchObject({ kind: 'rex', state: 'unknown' });
  expect(live?.reason).toContain('/nonexistent/rex');
});

test.each<[string, boolean, ProgramState | undefined]>([
  ['a live run carries its own word', false, { outcome: 'reported', state: 'working' }],
  ['an ended run is not asked', true, undefined],
])('%s', async (_, dead, expected) => {
  const listing = await rexLaunch();
  const stub = rex({ dead, program: { outcome: 'reported', state: 'working' } });
  const live = await liveStateOf(ws, listing, env(), stub.host);
  expect(live?.state).toBe(dead ? 'exited' : 'live');
  expect(live?.program).toEqual(expected);
  expect(stub.asked).toBe(dead ? 0 : 1);
  // What the host was handed is the record's own binding, nothing machine-local.
  expect(stub.handed[0]).toEqual(recordedRuns(listing.record, await workspaceId(ws), 0));
});

test('placing in Rex completes the launch event with its binding, committed', async () => {
  await openWorkspaceSession(ws, 'rex run', { handle: 'claude:r', host: 'rex' });
  const [listing] = await readAllSessions(ws);
  if (listing === undefined) throw new Error('no session');
  const stub = rex();
  const placed = await placeLaunch(
    ws,
    { kind: 'rex', host: stub.host, workspace: await workspaceId(ws) },
    listing,
    { harness: claudeAdapter, configuredCommand: undefined, argv: ['--x'] },
    env(),
  );
  expect(placed.join).toBeUndefined();
  expect(placed.watch).toBe("in the Rex app, session 'grp'");
  expect(stub.placed[0]?.env).toEqual({ WARD_AGENT: listing.record.id });
  expect(latestLaunch(placed.listing?.record ?? listing.record)).toMatchObject({
    event: 'opened',
    host: 'rex',
    binding: BINDING,
  });
  const [reread] = await readAllSessions(ws);
  expect(latestLaunch(reread?.record ?? listing.record)?.binding).toEqual(BINDING);
  expect(git(['log', '-1', '--format=%s'])).toContain(
    `Record where session ${listing.record.id} runs in rex`,
  );
  expect(git(['status', '--porcelain'])).toBe('');
});

test('closing a Rex-hosted session ends its window through Rex, by the record', async () => {
  const listing = await rexLaunch();
  const stub = rex();
  const teardown = await teardownSession(ws, listing, env(), stub.host);
  expect(teardown).toMatchObject({ kind: 'rex', outcome: 'closed', window: BINDING.block });
  expect(stub.closed).toEqual([BINDING.block]);
});

// -- below the cases --------------------------------------------------------------

let ws: string;
let state: string;
const dirs: string[] = [];

beforeEach(async () => {
  applyGitTestEnv();
  const parent = makeTempDir();
  dirs.push(parent);
  ws = join(parent, 'ws');
  await preparedWorkspace(ws);
  state = join(parent, 'state');
});

afterAll(() => {
  for (const dir of dirs) removeDir(dir);
});

function env(): Record<string, string> {
  return { WARD_STATE_DIR: state };
}

function git(argv: string[]): string {
  return Bun.spawnSync(['git', ...argv], { cwd: ws, env: process.env })
    .stdout.toString()
    .trim();
}

function lowerFormat(level: number): void {
  const file = join(ws, 'workspace.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^format: \d+$/m, `format: ${level}`));
}

function record(
  opened: { host?: HostKind; binding?: RexBinding },
  later: NonNullable<SessionRecord['events']> = [],
): SessionRecord {
  return {
    type: 'session',
    id: 'workspace-1@t',
    scope: 'workspace',
    purpose: 'p',
    workingDirectory: '.',
    state: 'open',
    openedAt: EPOCH,
    events: [{ event: 'opened', at: EPOCH, ...opened }, ...later],
  };
}

/** An open workspace session whose launch event names Rex and keeps its binding. */
async function rexLaunch(): Promise<OpenSessionListing> {
  await openWorkspaceSession(ws, 'rex run', { handle: 'claude:r', host: 'rex' });
  const [listing] = await readAllSessions(ws);
  if (listing === undefined) throw new Error('no session');
  return keepBinding(ws, listing, BINDING);
}

/**
 * A Rex-like placement host: it finds the runs the record hands it, and
 * nothing else; its word, and what it was asked and handed.
 */
function rex(options: { dead?: boolean; program?: ProgramState } = {}) {
  const placed: PlaceRequest[] = [];
  const closed: string[] = [];
  const handed: RecordedRuns[] = [];
  let asked = 0;
  const stub = {
    placed,
    closed,
    handed,
    get asked() {
      return asked;
    },
    host: {
      kind: 'rex',
      check: () => ({ usable: true, version: 'rex test (api 31)' }),
      prepare: () => {},
      place(request: PlaceRequest) {
        placed.push(request);
        return { group: 'grp', window: BINDING.block, createdGroup: true, binding: BINDING };
      },
      find(session: string, recorded?: RecordedRuns): FindResult {
        if (recorded === undefined) return { outcome: 'answered', windows: [] };
        handed.push(recorded);
        return {
          outcome: 'answered',
          windows: recorded.runs.map((run) => ({
            window: run.binding.block,
            groups: [{ name: 'grp', stamp: recorded.group }],
            tags: { session, epoch: run.epoch },
            dead: options.dead === true,
            ...(options.dead === true ? { exitStatus: 3 } : {}),
          })),
        };
      },
      close(window: string, _session: string, recorded?: RecordedRuns) {
        if (!recorded?.runs.some((run) => run.binding.block === window)) {
          return { outcome: 'refused' as const, reason: 'not bound' };
        }
        closed.push(window);
        return { outcome: 'closed' as const };
      },
      programState(): ProgramState {
        asked += 1;
        return options.program ?? { outcome: 'unreported' };
      },
      whereToWatch: (group: string) => `in the Rex app, session '${group}'`,
    } satisfies PlacementHost,
  };
  return stub;
}
