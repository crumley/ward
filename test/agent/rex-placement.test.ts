// The Ward side of a Rex-hosted run (design/0118-rex-host-first-slice/),
// against stand-in hosts: a launch Rex hosts records no `host` on its event
// and is known by the binding this machine keeps; every read of it goes to the
// Rex host, never to a tmux host a caller happened to hold; the run's own word
// is asked only while it runs; and a placement-only host is never asked to
// rename, and offers where to watch rather than a command to join.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  chooseHost,
  hostedBy,
  latestLaunch,
  liveStateOf,
  placeLaunch,
  recordedHost,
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
} from '../../src/host/host.ts';
import type { SessionRecord } from '../../src/store/types.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import {
  type OpenSessionListing,
  openWorkspaceSession,
  readAllSessions,
} from '../../src/workspace/sessions.ts';
import { applyGitTestEnv, makeTempDir, removeDir } from '../helpers.ts';
import { writeRunBinding } from '../host/scripted-rex.ts';
import { preparedWorkspace } from '../prepared.ts';
import { fakeHost } from './fake-host.ts';

const EPOCH = '2026-12-10T12:00:00.000Z';

test.each<[string, SessionRecord, boolean, HostKind | undefined]>([
  ['a tmux launch says so on its event', record({ host: 'tmux' }), false, 'tmux'],
  ['a launch with no host and no binding ran in the foreground', record({}), false, undefined],
  ['a launch this machine bound in Rex is Rex-hosted', record({}), true, 'rex'],
  [
    "a binding for an earlier launch says nothing of the latest one's",
    record({}, [{ event: 'resumed', at: '2026-12-10T13:00:00.000Z' }]),
    true,
    undefined,
  ],
])('where a launch was hosted: %s', (_, session, bound, expected) => {
  if (bound) bind(session.id, EPOCH);
  expect(hostedBy(session, env())).toBe(expected);
});

test('only tmux is written on a launch event: Rex never reaches the record', () => {
  expect(recordedHost('tmux')).toBe('tmux');
  expect(recordedHost('rex')).toBeUndefined();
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
  const stub = rex({
    listing,
    workspace: await workspaceId(ws),
    dead,
    program: { outcome: 'reported', state: 'working' },
  });
  const live = await liveStateOf(ws, listing, env(), stub.host);
  expect(live?.state).toBe(dead ? 'exited' : 'live');
  expect(live?.program).toEqual(expected);
  expect(stub.asked).toBe(dead ? 0 : 1);
});

test('placing in a placement-only host asks no rename, and says where to watch', async () => {
  const listing = await rexLaunch();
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
});

test('closing a Rex-hosted session ends its window through Rex', async () => {
  const listing = await rexLaunch();
  const stub = rex({ listing, workspace: await workspaceId(ws) });
  const teardown = await teardownSession(ws, listing, env(), stub.host);
  expect(teardown).toMatchObject({ kind: 'rex', outcome: 'closed', window: 'window:W1' });
  expect(stub.closed).toEqual(['window:W1']);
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

function bind(session: string, epoch: string, workspace = 'ws-x'): void {
  writeRunBinding(state, {
    type: 'ward-rex-run',
    workspace,
    floor: 0,
    session,
    epoch,
    server: 'host-1',
    rexSession: 'session:S1',
    group: 'grp',
    window: 'window:W1',
    block: 'block:B1',
    pid: 42,
  });
}

function record(
  opened: { host?: 'tmux' },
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

/** An open workspace session, launched with no host on its event and bound in Rex here. */
async function rexLaunch(): Promise<OpenSessionListing> {
  await openWorkspaceSession(ws, 'rex run', { handle: 'claude:r' });
  const [listing] = await readAllSessions(ws);
  if (listing === undefined) throw new Error('no session');
  const at = latestLaunch(listing.record)?.at ?? '';
  bind(listing.record.id, at, await workspaceId(ws));
  return listing;
}

/** A Rex-like placement host: one window for the bound run, its word, and what it was asked. */
function rex(
  options: {
    listing?: OpenSessionListing;
    workspace?: string;
    dead?: boolean;
    program?: ProgramState;
  } = {},
) {
  const epoch =
    options.listing === undefined ? '' : (latestLaunch(options.listing.record)?.at ?? '');
  const placed: PlaceRequest[] = [];
  const closed: string[] = [];
  let asked = 0;
  const stub = {
    placed,
    closed,
    get asked() {
      return asked;
    },
    host: {
      kind: 'rex',
      check: () => ({ usable: true, version: 'rex test (api 31)' }),
      prepare: () => {},
      place(request: PlaceRequest) {
        placed.push(request);
        return { group: 'grp', window: 'window:W1', createdGroup: true };
      },
      find(session: string): FindResult {
        return {
          outcome: 'answered',
          windows: [
            {
              window: 'window:W1',
              groups: [{ name: 'grp', stamp: { workspace: options.workspace ?? '', floor: 0 } }],
              tags: { session, epoch },
              dead: options.dead === true,
              ...(options.dead === true ? { exitStatus: 3 } : {}),
            },
          ],
        };
      },
      close(window: string) {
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
