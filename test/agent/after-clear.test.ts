// The run a clear begins, recorded (design/0107-record-run-after-clear/).
//
// A launched run is passed `ward whoami --at-start --launched-as HANDLE`, and
// Claude Code runs it after `/clear` with `{"source":"clear","session_id":NEW}`
// on stdin. That moves the record to the new run — same session, new handle —
// and keeps the old handle in a `cleared` event, so resume and restart bring
// back the conversation the human is in, and locate and the reflection packet
// still reach the one before. Everything that is not a clear of the session's
// own launched run is told nothing and changes nothing.
//
// The decision is a pure table first; then the whole path through the CLI,
// in-process, with a stub harness standing in for Claude Code.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BoundaryInput, clearVerdict } from '../../src/agent/after-clear.ts';
import { atStartCommandFor } from '../../src/agent/at-start.ts';
import {
  reflectionPacketShape,
  sessionLocateShape,
  sessionMutationShape,
  whoamiShape,
} from '../../src/cli/schema.ts';
import { claudeBoundaryInput, claudeSettings, mungeCwd } from '../../src/harness/claude.ts';
import { FORMAT_LEVEL, levelNeededBy } from '../../src/store/format.ts';
import type { SessionEvent, SessionRecord } from '../../src/store/types.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import {
  heldHandles,
  type OpenSessionListing,
  readSessions,
} from '../../src/workspace/sessions.ts';
import {
  applyGitTestEnv,
  type CliResult,
  callWardEnv,
  makeTempDir,
  removeDir,
  writeFakeClaude,
} from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

const A = 'claude:aaaaaaaa-0000-4000-8000-000000000001';
const B = 'claude:bbbbbbbb-0000-4000-8000-000000000002';
const C = 'claude:cccccccc-0000-4000-8000-000000000003';
const T0 = '2026-11-29T10:00:00.000Z';
const T1 = '2026-11-29T11:00:00.000Z';
const T2 = '2026-11-29T12:00:00.000Z';

// -- the decision -----------------------------------------------------------------

const opened: SessionEvent = { event: 'opened', at: T0 };
const resumed: SessionEvent = { event: 'resumed', at: T2 };
const clearedFromA: SessionEvent = { event: 'cleared', at: T1, handle: A };

test.each<[string, Partial<SessionRecord>, string, BoundaryInput, string]>([
  // A clear in the run Ward launched under the handle the record holds.
  ['the launched run, cleared', {}, A, clear(B), `recorded ${A} -> ${B}`],
  // The same run cleared again: the record followed it there by a clear alone.
  [
    'the launched run, cleared twice',
    { handle: B, events: [opened, clearedFromA] },
    A,
    clear(C),
    `recorded ${B} -> ${C}`,
  ],
  // Already recorded: the hook fired twice, or the record caught up some other way.
  ['nothing to move', { handle: B, events: [opened, clearedFromA] }, A, clear(B), 'current'],
  // Not a clear: a start, a resume and a compaction keep their run.
  ['a startup', {}, A, at('startup', B), 'declined'],
  ['a resume', {}, A, at('resume', B), 'declined'],
  ['a compaction', {}, A, at('compact', B), 'declined'],
  // A run that inherited the declaration was launched under no handle of this record's.
  ['an inherited declaration', {}, C, clear(B), 'declined'],
  // A launch since the clear that left A: that later process is the one the record follows.
  [
    'a stale process after a later launch',
    { handle: B, events: [opened, clearedFromA, resumed] },
    A,
    clear(C),
    'declined',
  ],
  // A clear never returns to a run the session held before.
  [
    'back to an earlier run',
    { handle: B, events: [opened, clearedFromA] },
    B,
    clear(A),
    'declined',
  ],
  ['a closed session', { state: 'closed' }, A, clear(B), 'declined'],
  ["another machine's session", { machine: 'elsewhere' }, A, clear(B), 'declined'],
  ['a record with no machine', { machine: undefined }, A, clear(B), 'declined'],
  ['a record with no handle', { handle: undefined }, A, clear(B), 'declined'],
  ['a handle of another harness', {}, 'pi:aaaa', clear(B), 'declined'],
])('%s', (_, overrides, launchedAs, input, expected) => {
  const verdict = clearVerdict(record(overrides), launchedAs, input, 'test', []);
  expect(
    verdict.outcome === 'recorded' ? `recorded ${verdict.from} -> ${verdict.to}` : verdict.outcome,
  ).toBe(expected);
});

test('the new run already held by another open session is not taken from it', () => {
  const other: OpenSessionListing = {
    scopeDir: 'projects/2-beta',
    record: record({ id: 'f2-1@test', floor: 2, handle: B }),
  };
  expect(clearVerdict(record({}), A, clear(B), 'test', [other])).toEqual({
    outcome: 'declined',
    reason: `${B} is already the handle of f2-1@test`,
  });
});

test('the handles a session has held, oldest first, end at the one it holds now', () => {
  expect(heldHandles(record({ handle: C, events: [opened, clearedFromA, cleared(B)] }))).toEqual([
    A,
    B,
    C,
  ]);
  expect(heldHandles(record({ handle: undefined }))).toEqual([]);
});

test("Claude Code's hook input: the boundary and the run it fires in, or nothing", () => {
  const read = (input: string) => claudeBoundaryInput(input);
  expect(read(JSON.stringify({ source: 'clear', session_id: 'bbbbbbbb-1', cwd: '/x' }))).toEqual({
    source: 'clear',
    run: 'claude:bbbbbbbb-1',
  });
  expect(read('')).toBeNull();
  expect(read('not json')).toBeNull();
  expect(read(JSON.stringify({ source: 'clear' }))).toBeNull();
  expect(read(JSON.stringify({ session_id: 'bbbbbbbb-1' }))).toBeNull();
  expect(read(JSON.stringify({ source: 'clear', session_id: '../../etc' }))).toBeNull();
});

test('a cleared event needs format 6: a workspace below it is refused the write', () => {
  expect(FORMAT_LEVEL).toBeGreaterThanOrEqual(6);
  expect(levelNeededBy('session', record({ events: [opened, clearedFromA] }))).toBe(6);
  expect(levelNeededBy('session', record({ events: [opened, resumed] }))).toBe(0);
});

// -- through the CLI --------------------------------------------------------------

test('a clear in a launched run: same session, new handle, the old one kept in the trail', async () => {
  const launched = await launchFloorSession();
  // The command Ward passed the run names the handle the run was started under.
  const run = runs()[0];
  expect(run?.argv.slice(2)).toEqual([
    '--name',
    'f1 alpha',
    '--settings',
    claudeSettings('f1 alpha', atStartCommandFor(launched.handle)) ?? '',
  ]);

  // The harness clears the conversation and runs the command in the new run.
  const shown = await atStart(launched.handle, clearInput(NEW_RUN), NEW_RUN);
  expect(shown.exitCode).toBe(0);
  expect(shown.stderr).toBe('');
  expect(shown.stdout).toContain('f1-1@test — floor 1 alpha, its attending');
  expect(shown.stdout).toContain('verified    record, machine, run');
  expect(shown.stdout).not.toContain('mismatch');

  const [record] = await readSessions(ws, FLOOR);
  expect(record?.id).toBe('f1-1@test');
  expect(record?.handle).toBe(`claude:${NEW_RUN}`);
  expect(record?.events?.map((event) => event.event)).toEqual(['opened', 'cleared']);
  expect(record?.events?.at(-1)).toEqual({
    event: 'cleared',
    at: expect.any(String),
    handle: launched.handle,
  });
  expect(gitOrThrow(ws, 'log', '-1', '--format=%s').stdout.trim()).toBe(
    'Record cleared on session f1-1@test (ward 0.1.0)',
  );

  // The hook fires again in the same run: nothing more to write.
  await atStart(launched.handle, clearInput(NEW_RUN), NEW_RUN);
  expect((await readSessions(ws, FLOOR))[0]?.events).toHaveLength(2);

  // `ward whoami` in the cleared run now reads verified.
  const report = await whoami(NEW_RUN);
  expect(report.checks.find((check) => check.check === 'run')?.outcome).toBe('verified');

  // A resume continues the conversation the human is in, under the new handle.
  fabricateTranscript(NEW_RUN);
  expect((await ward(['session', 'resume', 'f1-1@test'])).exitCode).toBe(0);
  expect(runs()[1]?.argv).toEqual([
    '--resume',
    NEW_RUN,
    '--name',
    'f1 alpha',
    '--settings',
    claudeSettings('f1 alpha', atStartCommandFor(`claude:${NEW_RUN}`)) ?? '',
  ]);

  // Cleared again in that resumed run: the chain goes on from the handle it was resumed under.
  await atStart(`claude:${NEW_RUN}`, clearInput(THIRD_RUN), THIRD_RUN);
  // And a stale run launched before the resume cannot move it further.
  await atStart(launched.handle, clearInput(STRAY_RUN), STRAY_RUN);
  const [after] = await readSessions(ws, FLOOR);
  expect(heldHandles(after as SessionRecord)).toEqual([
    launched.handle,
    `claude:${NEW_RUN}`,
    `claude:${THIRD_RUN}`,
  ]);
});

test('the earlier history is still reachable: show, locate and the reflection packet', async () => {
  const launched = await launchFloorSession();
  fabricateTranscript(launched.nativeId);
  await atStart(launched.handle, clearInput(NEW_RUN), NEW_RUN);

  const show = await ward(['session', 'show', 'f1-1@test']);
  expect(show.stdout).toMatch(new RegExp(`cleared \\(was ${launched.handle}\\)`));
  const shown = sessionMutationShape.parse(
    JSON.parse((await ward(['session', 'show', 'f1-1@test', '--json'])).stdout),
  );
  expect(shown.events?.at(-1)).toMatchObject({ event: 'cleared', handle: launched.handle });

  // The current run's transcript is not written yet (gone); the earlier one is found.
  const located = sessionLocateShape.parse(
    JSON.parse((await ward(['session', 'locate', 'f1-1@test', '--json'])).stdout),
  );
  expect(located).toMatchObject({
    handle: `claude:${NEW_RUN}`,
    outcome: 'gone',
    earlier: [
      {
        handle: launched.handle,
        nativeId: launched.nativeId,
        outcome: 'found',
        path: transcript(launched.nativeId),
      },
    ],
  });
  const text = (await ward(['session', 'locate', 'f1-1@test'])).stdout;
  expect(text).toContain(`found ${transcript(launched.nativeId)} (${launched.handle})`);
  expect(text).toContain('before the clear at');

  fabricateTranscript(NEW_RUN);
  const packet = reflectionPacketShape.parse(
    JSON.parse((await ward(['reflection', 'packet', '1', '--json'])).stdout),
  );
  const session = packet.floorSessions.find((found) => found.id === 'f1-1@test');
  expect(session?.history).toMatchObject({ standing: 'found', path: transcript(NEW_RUN) });
  expect(session?.earlier).toEqual([
    {
      handle: launched.handle,
      clearedAt: expect.any(String),
      history: { standing: 'found', path: transcript(launched.nativeId), bytes: 16 },
    },
  ]);
  expect(packet.readable.files).toBe(2); // both conversations count toward what there is to read
});

test('every other caller is told nothing new and the record does not move', async () => {
  const launched = await launchFloorSession();
  const unchanged = async () => {
    const [record] = await readSessions(ws, FLOOR);
    expect([record?.handle, record?.events?.length]).toEqual([launched.handle, 1]);
  };
  // A start, a resume and a compaction of the launched run.
  for (const source of ['startup', 'resume', 'compact']) {
    const input = JSON.stringify({ source, session_id: launched.nativeId });
    expect((await atStart(launched.handle, input, launched.nativeId)).exitCode).toBe(0);
  }
  await unchanged();
  // A run that inherited WARD_AGENT and was cleared: it was launched under no handle of this record's.
  await atStart(`claude:${STRAY_RUN}`, clearInput(NEW_RUN), NEW_RUN);
  await unchanged();
  // The command from before this entry names no handle, and reads no input.
  const old = await callWardEnv(
    ['whoami', '--at-start'],
    ws,
    env({ WARD_AGENT: 'f1-1@test', CLAUDE_CODE_SESSION_ID: NEW_RUN }),
    { stdin: clearInput(NEW_RUN) },
  );
  expect(old.stdout).toContain('mismatch    run:'); // reported, as before, and not mended
  await unchanged();
  // Input the adapter cannot read, and none at all.
  for (const input of ['', '{"source":"clear"}', 'garbage']) {
    expect((await atStart(launched.handle, input, NEW_RUN)).exitCode).toBe(0);
  }
  await unchanged();
  // An unrecorded declaration is silent, as at any start.
  const silent = await callWardEnv(
    ['whoami', '--at-start', '--launched-as', launched.handle],
    ws,
    env({ WARD_AGENT: 'f9-9@elsewhere' }),
    { stdin: clearInput(NEW_RUN) },
  );
  expect([silent.exitCode, silent.stdout, silent.stderr]).toEqual([0, '', '']);
  await unchanged();
});

test('a workspace below format 6 keeps its record as it was, and the run starts the same', async () => {
  const launched = await launchFloorSession();
  const record = join(ws, 'workspace.md');
  const text = await Bun.file(record).text();
  writeFileSync(record, text.replace(/^format: \d+$/m, 'format: 5'));
  const shown = await atStart(launched.handle, clearInput(NEW_RUN), NEW_RUN);
  expect(shown.exitCode).toBe(0);
  expect(shown.stderr).toBe('');
  expect(shown.stdout).toContain('mismatch    run:'); // what whoami has always said
  expect((await readSessions(ws, FLOOR))[0]?.handle).toBe(launched.handle);
});

// -- scaffolding ------------------------------------------------------------------

const FLOOR = 'projects/1-alpha';
const NEW_RUN = 'bbbbbbbb-1111-4000-8000-000000000001';
const THIRD_RUN = 'cccccccc-2222-4000-8000-000000000002';
const STRAY_RUN = 'dddddddd-3333-4000-8000-000000000003';

let scratch: string | undefined;
let ws: string;
let claudeHome: string;
let logFile: string;
let stub: string;
let caseId = 0;

beforeEach(async () => {
  applyGitTestEnv();
  caseId += 1;
  scratch ??= makeTempDir();
  ws = join(scratch, `ws-${caseId}`);
  claudeHome = join(scratch, `claude-home-${caseId}`);
  logFile = join(scratch, `runs-${caseId}.jsonl`);
  stub = writeFakeClaude(scratch, `claude-${caseId}`, { logFile });
  await preparedWorkspace(ws);
  const opened = await ward(['project', 'open', 'alpha']);
  if (opened.exitCode !== 0) throw new Error(opened.stderr);
});

afterAll(() => {
  if (scratch !== undefined) removeDir(scratch);
});

function clear(run: string): BoundaryInput {
  return { source: 'clear', run };
}

function at(source: string, run: string): BoundaryInput {
  return { source, run };
}

function cleared(handle: string): SessionEvent {
  return { event: 'cleared', at: T2, handle };
}

function record(overrides: Partial<SessionRecord>): SessionRecord {
  return {
    type: 'session',
    id: 'f1-1@test',
    scope: 'project',
    floor: 1,
    purpose: 'p',
    workingDirectory: '.',
    handle: A,
    machine: 'test',
    state: 'open',
    events: [opened],
    openedAt: T0,
    ...overrides,
  };
}

function env(extra: Record<string, string>): Record<string, string> {
  return { NO_COLOR: '1', WARD_CLAUDE_BIN: stub, CLAUDE_CONFIG_DIR: claudeHome, ...extra };
}

function ward(argv: string[]): Promise<CliResult> {
  return callWardEnv(argv, ws, env({}));
}

/** The command the harness runs, as it runs it: in the run's environment, with its input. */
function atStart(launchedAs: string, input: string, run: string): Promise<CliResult> {
  return callWardEnv(
    ['whoami', '--at-start', '--launched-as', launchedAs],
    ws,
    env({ WARD_AGENT: 'f1-1@test', CLAUDE_CODE_SESSION_ID: run }),
    { stdin: input },
  );
}

function clearInput(run: string): string {
  return JSON.stringify({
    session_id: run,
    transcript_path: transcript(run),
    cwd: ws,
    hook_event_name: 'SessionStart',
    source: 'clear',
  });
}

async function whoami(run: string) {
  const result = await callWardEnv(
    ['whoami', '--json'],
    ws,
    env({ WARD_AGENT: 'f1-1@test', CLAUDE_CODE_SESSION_ID: run }),
  );
  return whoamiShape.parse(JSON.parse(result.stdout));
}

/** A floor session launched through the stub, with the handle it was started under. */
async function launchFloorSession(): Promise<{ handle: string; nativeId: string }> {
  const result = await ward(['session', 'open', '--floor', '1', '--json']);
  if (result.exitCode !== 0) throw new Error(result.stderr);
  const handle = sessionMutationShape.parse(JSON.parse(result.stdout)).handle ?? '';
  return { handle, nativeId: handle.replace(/^claude:/, '') };
}

interface Run {
  readonly argv: string[];
}

function runs(): Run[] {
  if (!existsSync(logFile)) return [];
  return readFileSync(logFile, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Run);
}

function transcript(nativeId: string): string {
  return join(claudeHome, 'projects', mungeCwd(ws), `${nativeId}.jsonl`);
}

function fabricateTranscript(nativeId: string): void {
  const dir = join(claudeHome, 'projects', mungeCwd(ws));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${nativeId}.jsonl`), '{"type":"user"}\n');
}
