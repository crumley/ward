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
  adoptRestored,
  chooseHost,
  guardResume,
  hostedBy,
  type LiveState,
  latestLaunch,
  liveStateOf,
  placeLaunch,
  REX_FORMAT_LEVEL,
  recordedRuns,
  teardownSession,
} from '../../src/agent/host.ts';
import {
  bothDressed,
  type Dressed,
  dressedBy,
  readNaming,
  relabelHosted,
  withRelabelled,
} from '../../src/agent/naming.ts';
import { REX_NOT_YET, rexFindings } from '../../src/agent/rex-findings.ts';
import {
  type AgentHost,
  agentSettingsSchema,
  machineAgentSettingsSchema,
  type Resolved,
} from '../../src/agent/settings.ts';
import { claudeAdapter } from '../../src/harness/claude.ts';
import {
  type AdoptResult,
  type FindResult,
  fullHost,
  type HostCheck,
  type HostKind,
  type PlacementHost,
  type PlaceRequest,
  type ProgramState,
  type RecordedRuns,
  type Relabelled,
  type RelabelRequest,
  type Restored,
  type SurveyedWindow,
  type SurveyRequest,
} from '../../src/host/host.ts';
import { FORMAT_LEVELS, levelNeededBy } from '../../src/store/format.ts';
import type { RexBinding, SessionRecord } from '../../src/store/types.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import {
  closeSession,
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
const REX_HOST: Resolved<AgentHost> = { provenance: 'global', value: 'rex' };
const TMUX: Resolved<AgentHost> = { provenance: 'absent' };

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

// The floor's emoji in the names Ward gives Rex (design/0137-rex-floor-identity/):
// the Rex host is handed every floor's naming and the runs the open records
// bind there, and brings its names to them before anything is placed.
test('placing in Rex first brings what Rex holds to its names, from the records', async () => {
  const bound = await rexLaunch();
  await openWorkspaceSession(ws, 'second', { handle: 'claude:s', host: 'rex' });
  const second = (await readAllSessions(ws)).find((l) => l.record.id !== bound.record.id);
  if (second === undefined) throw new Error('no second session');
  const stub = rex();
  await placeLaunch(
    ws,
    { kind: 'rex', host: stub.host, workspace: await workspaceId(ws) },
    second,
    { harness: claudeAdapter, configuredCommand: undefined, argv: [] },
    env(),
  );
  const naming = await readNaming(ws);
  expect(stub.relabelled).toEqual([
    {
      workspace: await workspaceId(ws),
      groups: [{ floor: 0, naming: naming.group(0) }],
      retired: new Map(),
      // The launch being placed has no binding yet: only the run already bound.
      windows: [{ binding: BINDING, floor: 0, label: naming.label(bound) }],
    },
  ]);
  // The ground floor's group wears 🔧 in every workspace.
  expect(stub.relabelled[0]?.groups[0]?.naming.identity?.emoji).toBe('🔧');
  expect(stub.placed).toHaveLength(1);
});

test('a host that keeps no names by id is asked nothing, and a closed session’s run is not handed to Rex', async () => {
  expect(await relabelHosted(ws, fakeHost())).toBeUndefined();
  const listing = await rexLaunch();
  await closeSession(ws, listing.record.id);
  const stub = rex();
  await relabelHosted(ws, stub.host);
  expect(stub.relabelled[0]?.windows).toEqual([]);
});

const NOTHING: Relabelled = { renamed: [], failed: [], restamped: [], groups: [] };
test.each<[string, Relabelled | undefined, Dressed]>([
  ['no Rex here', undefined, { outcome: 'absent' }],
  ['no group of the floor', NOTHING, { outcome: 'absent' }],
  [
    'the floor’s group, by the name it wears now',
    {
      ...NOTHING,
      groups: [
        { floor: 3, name: '🐳 main-f3-a' },
        { floor: 4, name: 'x' },
      ],
    },
    { outcome: 'themed', groups: ['🐳 main-f3-a'] },
  ],
  ['Rex could not answer', { ...NOTHING, failed: ['no'] }, { outcome: 'unknown', reason: 'no' }],
])('a floor dressed in Rex: %s', (_, relabelled, dressed) => {
  expect(dressedBy(relabelled, 3)).toEqual(dressed);
});

test.each<[string, Dressed, Dressed, Dressed]>([
  ['neither stands', { outcome: 'absent' }, { outcome: 'absent' }, { outcome: 'absent' }],
  [
    'both dressed',
    { outcome: 'themed', groups: ['main-f3-a'] },
    { outcome: 'themed', groups: ['🐳 main-f3-a'] },
    { outcome: 'themed', groups: ['main-f3-a', '🐳 main-f3-a'] },
  ],
  [
    'a failure is said',
    { outcome: 'themed', groups: ['main-f3-a'] },
    { outcome: 'unknown', reason: 'rex: no' },
    { outcome: 'unknown', reason: 'rex: no' },
  ],
])('a floor dressed in two hosts: %s', (_, tmux, rexDressed, both) => {
  expect(bothDressed(tmux, rexDressed)).toEqual(both);
});

test('a refresh of two hosts says what each renamed, restamped and could not', () => {
  const tmux = { renamed: ['a is now b'], failed: [], themed: [], restamped: ['t 1 → 2'] };
  expect(withRelabelled(undefined, undefined)).toBeUndefined();
  expect(withRelabelled(tmux, undefined)).toBe(tmux);
  // A Rex holding nothing of the workspace adds nothing: no tmux, no report.
  expect(withRelabelled(undefined, NOTHING)).toBeUndefined();
  expect(withRelabelled(tmux, { ...NOTHING, groups: [{ floor: 1, name: 'g' }] })).toBe(tmux);
  expect(
    withRelabelled(tmux, {
      renamed: ['c is now 🐳 c'],
      failed: ['f'],
      restamped: ['r'],
      groups: [],
    }),
  ).toEqual({
    renamed: ['a is now b', 'c is now 🐳 c'],
    failed: ['f'],
    themed: [],
    restamped: ['t 1 → 2', 'r'],
  });
});

test('closing a Rex-hosted session ends its window through Rex, by the record', async () => {
  const listing = await rexLaunch();
  const stub = rex();
  const teardown = await teardownSession(ws, listing, env(), stub.host);
  expect(teardown).toMatchObject({ kind: 'rex', outcome: 'closed', window: BINDING.block });
  expect(stub.closed).toEqual([BINDING.block]);
});

test('a close where Rex could not be asked at all leaves the window unknown, never "nothing to end"', async () => {
  // design/0136-rex-program-off-path/: a rex Ward cannot find says nothing of
  // whether the run still stands; a server that is not running holds nothing.
  const listing = await rexLaunch();
  const missing = 'rex is not on PATH and not at its usual location (X)';
  const unasked = rex({ check: { usable: false, reason: missing, runsUnknown: true } });
  const teardown = await teardownSession(ws, listing, env(), unasked.host);
  expect(teardown?.outcome).toBe('unknown');
  expect(teardown?.detail).toBe(
    `could not determine whether its window still runs (${missing}) — if it does, it is left ` +
      'standing; ward doctor names it once it can ask',
  );
  expect(unasked.closed).toEqual([]);
  const noServer = rex({ usable: false });
  expect(await teardownSession(ws, listing, env(), noServer.host)).toMatchObject({
    outcome: 'absent',
    detail: expect.stringContaining('— nothing to end'),
  });
});

test('the record hands the host the conversation a restored run is known by', () => {
  const session = { ...record({ host: 'rex', binding: BINDING }), handle: 'claude:conv-1' };
  expect(recordedRuns(session, 'ws-x', 0).conversation).toBe('conv-1');
  expect(recordedRuns(record({ host: 'rex', binding: BINDING }), 'ws-x', 0)).not.toHaveProperty(
    'conversation',
  );
});

// What a window holds after Rex restarted under the run
// (design/0125-rex-host-real-workspace/): read, reported, never acted on.
test.each<[string, Restored, LiveState['state']]>([
  ['the conversation Rex brought back reads live, so a resume never forks it', 'run', 'live'],
  ['a shell Rex put where the run was reads gone', 'shell', 'gone'],
  ['something else in the window reads gone', 'foreign', 'gone'],
])('after a restart, %s', async (_, restored, state) => {
  const listing = await rexLaunch();
  const stub = rex({ restored });
  const live = await liveStateOf(ws, listing, env(), stub.host);
  expect(live).toMatchObject({ kind: 'rex', state, restored, window: BINDING.block });
  if (state === 'live') {
    await expect(guardResume(ws, listing, env(), stub.host)).rejects.toThrow(
      `session ${listing.record.id} is still running in rex`,
    );
  } else {
    expect((await guardResume(ws, listing, env(), stub.host)).cause).toBeUndefined();
  }
});

test('doctor on a machine that neither places in Rex nor holds a Rex run says nothing of Rex', async () => {
  const stub = rex();
  expect(await rexFindings(ws, await workspaceId(ws), TMUX, env(), stub.host)).toEqual([]);
});

test('doctor where Rex cannot be reached: which host, why, and that launches run in the foreground', async () => {
  const stub = rex({ usable: false });
  const findings = await rexFindings(ws, await workspaceId(ws), REX_HOST, env(), stub.host);
  expect(findings.map((f) => [f.check, f.severity])).toEqual([
    ['session host', 'warn'],
    ['rex hosting', 'info'],
  ]);
  expect(findings[0]?.message).toContain(
    'this machine places detached runs in rex (agent.host, global)',
  );
  expect(findings[0]?.message).toContain('no Rex server is running');
  expect(findings[0]?.message).toContain('runs in the foreground instead');
  expect(findings[1]?.message).toContain(REX_NOT_YET);
});

test('doctor where rex cannot be run says what Ward could not do and why, not that the server is unusable', async () => {
  const missing = 'rex is not on PATH and not at its usual location (X)';
  const stub = rex({ check: { usable: false, reason: missing, runsUnknown: true } });
  const [host] = await rexFindings(ws, await workspaceId(ws), REX_HOST, env(), stub.host);
  expect(host?.severity).toBe('warn');
  expect(host?.message).toBe(
    `this machine places detached runs in rex (agent.host, global), and Ward cannot ask Rex's ` +
      `default server anything: ${missing}. Every launch runs in the foreground instead and ends ` +
      'with its terminal',
  );
});

test('doctor names the rex it runs when the host says which', async () => {
  const program = 'rex from its install location (/x/rex), not on PATH here';
  const stub = rex({ check: { usable: true, version: 'rex test (api 31)', program } });
  const [host] = await rexFindings(ws, await workspaceId(ws), REX_HOST, env(), stub.host);
  expect(host?.severity).toBe('ok');
  expect(host?.message).toContain(`, run as ${program}; Ward never starts a Rex server`);
});

test('doctor joins the record against what Rex holds: each run, each stray, each with its command', async () => {
  const listing = await rexLaunch();
  const id = listing.record.id;
  const stub = rex({
    program: { outcome: 'reported', state: 'working' },
    survey: [
      surveyed('W1', 'f0 coord', [BINDING.block]),
      surveyed('W2', 'by hand', ['block:B9']),
      surveyed('W3', 'old', ['block:B0']),
    ],
  });
  // A closed session whose window was left standing.
  const closedRecord = await openWorkspaceSession(ws, 'old run', {
    handle: 'claude:o',
    host: 'rex',
  });
  const [old] = (await readAllSessions(ws)).filter((l) => l.record.id === closedRecord.id);
  if (old === undefined) throw new Error('no session');
  await keepBinding(ws, old, { ...BINDING, block: 'block:B0' });
  await closeSession(ws, closedRecord.id);
  const findings = await rexFindings(ws, await workspaceId(ws), REX_HOST, env(), stub.host);
  expect(findings.map((f) => [f.check, f.severity])).toEqual([
    ['session host', 'ok'],
    ['rex hosting', 'info'],
    ['rex windows', 'warn'],
    ['rex windows', 'warn'],
    ['rex windows', 'ok'],
  ]);
  expect(findings[0]?.message).toContain('rex test (api 31)');
  expect(findings[2]?.message).toContain("stray window W2 ('by hand') in grp");
  expect(findings[2]?.message).toContain('no record binds it');
  expect(findings[2]?.message).toContain('end it: rex window close --session S W2');
  expect(findings[3]?.message).toContain(`it held session ${closedRecord.id}, which is closed`);
  expect(findings[4]?.message).toBe(`1 open session in rex: ${id} (working)`);
  // The survey was asked about the open run's block only.
  expect(stub.surveyed).toEqual([
    { workspace: await workspaceId(ws), blocks: [BINDING], names: [expect.stringMatching(/-f0-/)] },
  ]);
});

test.each<[string, Parameters<typeof rex>[0], 'info' | 'warn', string]>([
  [
    'a run closed behind Ward’s back',
    { gone: true },
    'info',
    'is not running (no rex run) — start it again: ward session resume ID --detach; if it is done, close it: ward session close ID',
  ],
  [
    'a failed run',
    { dead: true },
    'info',
    "'s run exited 3, its window kept to show how — start it again (which clears the window): ward session resume ID --detach",
  ],
  // design/0131-rex-host-restore-and-reboot/: what a restart left, each with
  // the plain command that settles it.
  [
    'a shell Rex left after a restart',
    { restored: 'shell' },
    'info',
    'rex restarted and left an idle shell where the run was — start it again (which closes that shell): ward session resume ID --detach; if it is done, close it (which closes the shell too): ward session close ID',
  ],
  [
    'the conversation Rex brought back, not yet adopted',
    { restored: 'run' },
    'info',
    "brought its conversation back in the same window by itself; the record does not say so yet — record it as the session's run, starting nothing: ward session resume ID",
  ],
  [
    'another program in Ward’s window',
    { restored: 'foreign' },
    'warn',
    "a program that is not session ID's run is running in its rex window W1 (rex restarted, and something was started in the shell it left there) — Ward ends nothing in it. Look at it in the Rex app; if nothing in it matters, end it: rex window close --session S W1; start the session again: ward session resume ID --detach",
  ],
])('doctor on a Rex-hosted session: %s', async (_, options, severity, expected) => {
  const listing = await rexLaunch();
  const stub = rex({ ...options, survey: [surveyed('W1', 'f0 coord', [BINDING.block])] });
  const findings = await rexFindings(ws, await workspaceId(ws), REX_HOST, env(), stub.host);
  const said = findings.filter(
    (f) => f.check === 'rex windows' && f.severity !== 'ok' && !f.message.startsWith('stray'),
  );
  expect(said.map((f) => [f.severity, f.message])).toEqual([
    [severity, expect.stringContaining(expected.replaceAll('ID', listing.record.id))],
  ]);
});

// design/0131-rex-host-restore-and-reboot/: a verb acting on the session takes
// what the restart left — the conversation adopted, the idle shell cleared.
test('a restored run is adopted: one resumed event by the host, the new binding, nothing placed', async () => {
  const listing = await rexLaunch();
  const id = listing.record.id;
  const now = { ...BINDING, instanceId: 'instance-after' };
  const stub = rex({ restored: 'run', adopt: now });
  const adopted = await adoptRestored(ws, id, env(), stub.host);
  expect(adopted).toMatchObject({ kind: 'rex', floor: 0, group: 'grp', window: BINDING.block });
  const events = adopted?.record.events ?? [];
  expect(events.at(-1)).toEqual({
    event: 'resumed',
    at: expect.any(String),
    host: 'rex',
    binding: now,
    by: 'host',
  });
  expect(git(['log', '-1', '--format=%s'])).toStartWith(
    `Record that rex brought session ${id} back`,
  );
  expect(git(['status', '--porcelain'])).toBe('');
  expect(stub.placed).toEqual([]);
  // The record now names the adoption, and hands it to the host as such.
  const [after] = (await readAllSessions(ws)).filter((l) => l.record.id === id);
  expect(recordedRuns(after?.record ?? listing.record, 'ws-x', 0).runs).toEqual([
    { epoch: listing.record.openedAt, binding: BINDING },
    { epoch: events.at(-1)?.at ?? '', binding: now, adopted: true },
  ]);
});

test.each<[string, Parameters<typeof rex>[0]]>([
  ['a run Ward placed in this life of the host', {}],
  ['a shell Rex left', { restored: 'shell' }],
  ['another program', { restored: 'foreign' }],
  ['a host that refuses on its second read', { restored: 'run', adopt: 'refused' }],
])('nothing is adopted from %s, and nothing is written', async (_, options) => {
  const listing = await rexLaunch();
  const head = git(['rev-parse', 'HEAD']);
  const stub = rex({ adopt: { ...BINDING, instanceId: 'x' }, ...options });
  expect(await adoptRestored(ws, listing.record.id, env(), stub.host)).toBeUndefined();
  expect(git(['rev-parse', 'HEAD'])).toBe(head);
});

test("a resume clears Rex's idle shell once its new run stands, and nothing else", async () => {
  const listing = await rexLaunch();
  const shell = rex({ restored: 'shell' });
  const gate = await guardResume(ws, listing, env(), shell.host);
  expect(gate.cause).toBeUndefined();
  expect(shell.cleared).toEqual([]);
  gate.clearDead();
  expect(shell.cleared).toEqual([BINDING.block]);
  const foreign = rex({ restored: 'foreign' });
  (await guardResume(ws, listing, env(), foreign.host)).clearDead();
  expect(foreign.cleared).toEqual([]);
  expect(foreign.closed).toEqual([]);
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
function rex(
  options: {
    dead?: boolean;
    gone?: boolean;
    program?: ProgramState;
    restored?: Restored;
    usable?: boolean;
    /** What `check` answers, in place of what `usable` chooses. */
    check?: HostCheck;
    survey?: SurveyedWindow[];
    /** What `adopt` answers: the binding to keep, or a refusal. */
    adopt?: RexBinding | 'refused';
  } = {},
) {
  const placed: PlaceRequest[] = [];
  const closed: string[] = [];
  const cleared: string[] = [];
  const handed: RecordedRuns[] = [];
  const surveyed: SurveyRequest[] = [];
  const relabelled: RelabelRequest[] = [];
  let asked = 0;
  const stub = {
    placed,
    relabelled,
    closed,
    cleared,
    handed,
    surveyed,
    get asked() {
      return asked;
    },
    host: {
      kind: 'rex',
      check: (): HostCheck =>
        options.check !== undefined
          ? options.check
          : options.usable === false
            ? {
                usable: false as const,
                reason:
                  'no Rex server is running — Ward never starts a Rex server; start Rex, then try again',
              }
            : { usable: true as const, version: 'rex test (api 31)' },
      prepare: () => {},
      place(request: PlaceRequest) {
        placed.push(request);
        return { group: 'grp', window: BINDING.block, createdGroup: true, binding: BINDING };
      },
      find(session: string, recorded?: RecordedRuns): FindResult {
        if (recorded === undefined) return { outcome: 'answered', windows: [] };
        handed.push(recorded);
        if (options.gone === true) return { outcome: 'answered', windows: [] };
        return {
          outcome: 'answered',
          windows: recorded.runs.map((run) => ({
            window: run.binding.block,
            groups: [{ name: 'grp', stamp: recorded.group }],
            tags: { session, epoch: run.epoch },
            dead: options.dead === true,
            ...(options.dead === true ? { exitStatus: 3 } : {}),
            ...(options.restored === undefined ? {} : { restored: options.restored }),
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
      adopt(): AdoptResult {
        const answer = options.adopt;
        if (answer === undefined || answer === 'refused') {
          return { outcome: 'refused', reason: 'not the conversation' };
        }
        return { outcome: 'adopt', binding: answer };
      },
      clearRestored(window: string) {
        cleared.push(window);
        return { outcome: 'closed' as const };
      },
      relabel(request: RelabelRequest): Relabelled {
        relabelled.push(request);
        return { renamed: [], failed: [], restamped: [], groups: [] };
      },
      survey(request: SurveyRequest) {
        surveyed.push(request);
        return { outcome: 'answered' as const, groups: ['grp'], windows: options.survey ?? [] };
      },
    } satisfies PlacementHost,
  };
  return stub;
}

function surveyed(window: string, label: string, blocks: string[]): SurveyedWindow {
  return {
    group: 'grp',
    window,
    label,
    blocks,
    closeCommand: `rex window close --session S ${window}`,
  };
}
