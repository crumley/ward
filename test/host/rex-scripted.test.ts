// The Rex host over a SCRIPTED Rex (design/0118-rex-host-first-slice/): no
// server, no process, milliseconds a case.
//
// - every conformance scenario, played back from its committed transcript —
//   the same assertions the live tier proves on a real Rex server;
// - fault cases, for what no real Rex can be made to do on cue (a server
//   below the API revision, a timeout, a binding made on another server, a
//   login shell Rex restored into the run's block): each answers calls the
//   host makes with the exported argv builders, and only the answer is made
//   up;
// - the pure readings the host decides on: whose report is believed, and how
//   an ended run is told.
import { afterEach, describe, expect, test } from 'bun:test';
import {
  believedState,
  closeWindowArgv,
  exitOf,
  MINIMUM_API_REVISION,
  parseProcess,
  processArgv,
  type RexReply,
  type RexRunner,
  type RunBinding,
  rexBound,
  rexHost,
  whoamiArgv,
} from '../../src/host/rex.ts';
import { makeTempDir, removeDir } from '../helpers.ts';
import { type RexStage, SCENARIOS } from './rex-scenarios.ts';
import {
  playbackRunner,
  project,
  readTranscript,
  SCRATCH,
  transcriptNames,
  writeRunBinding,
} from './scripted-rex.ts';

describe('every scenario, played back from its transcript', () => {
  test.each(SCENARIOS.map((scenario) => [scenario.name, scenario] as const))(
    '%s',
    (name, scenario) => {
      const transcript = readTranscript(name);
      const runner = playbackRunner(transcript);
      const state = temp();
      const stage: RexStage = {
        live: false,
        scratch: SCRATCH,
        host: () => rexHost({}, { runner, stateDir: state }),
        hostWithoutServer: () => rexHost({}, { runner, stateDir: state }),
        cue: () => {},
        waitFor: () => {},
      };
      scenario.run(stage);
      expect(runner.left()).toBe(0);
    },
  );

  test('every transcript has its scenario, and says which Rex it was recorded on', () => {
    expect(transcriptNames()).toEqual(SCENARIOS.map((scenario) => scenario.name).sort());
    for (const name of transcriptNames()) {
      expect(readTranscript(name).recordedWith).toMatch(/^rex \S+ \(api \d+\)$/);
    }
  });

  test('a host that strays from its transcript fails, naming the step', () => {
    const runner = playbackRunner(readTranscript('no-server'));
    expect(() => runner.run(['ls', '--json'])).toThrow(/step 1 expected \["whoami","--json"\]/);
  });
});

// -- faults no real Rex shows on cue ----------------------------------------------

const SESSION = 'f1-1@test';
const EPOCH = '2026-12-10T12:00:00.000Z';
const HOST_ID = 'host-here';
const BLOCK = 'block:B1';
const WINDOW = 'window:W1';
const WHO = { host_id: HOST_ID, rex_version: '1.0.1', api_revision: MINIMUM_API_REVISION };

describe('faults', () => {
  test.each<[string, number, boolean]>([
    ['at the minimum revision: usable', MINIMUM_API_REVISION, true],
    ['one below it: refused, naming what it needs', MINIMUM_API_REVISION - 1, false],
  ])('check, %s', (_, revision, usable) => {
    const host = rexHost(
      {},
      { runner: scripted([[whoamiArgv(), ok({ ...WHO, api_revision: revision })]]) },
    );
    const check = host.check();
    expect(check.usable).toBe(usable);
    if (!check.usable) {
      expect(check.reason).toContain(`needs ${MINIMUM_API_REVISION} or later`);
    }
  });

  test('prepare asks nothing of Rex: the server is the human to start', () => {
    rexHost({}, { runner: scripted([]) }).prepare();
  });

  test('a call that times out is could-not-determine, never absence', () => {
    const state = withBinding({ pid: 42 });
    const host = rexHost({}, { runner: scripted([[whoamiArgv(), timedOut()]]), stateDir: state });
    expect(host.find(SESSION)).toEqual({
      outcome: 'unknown',
      reason: 'rex did not answer in 5000ms',
    });
  });

  test('a run placed on another server is not looked for here', () => {
    const state = withBinding({ pid: 42, server: 'host-elsewhere' });
    const host = rexHost({}, { runner: scripted([[whoamiArgv(), ok(WHO)]]), stateDir: state });
    const found = host.find(SESSION);
    expect(found.outcome).toBe('unknown');
    if (found.outcome === 'unknown') expect(found.reason).toContain('another Rex server');
  });

  test('a login shell Rex restored into the run’s block is not the run: no window, and never ended', () => {
    const shell = ok({
      last_exit: null,
      child: { pid: 77, name: 'zsh' },
      foreground: { pid: 77, name: 'zsh' },
    });
    const state = withBinding({ pid: 42 });
    const host = rexHost(
      {},
      {
        runner: scripted([
          [whoamiArgv(), ok(WHO)],
          [processArgv(BLOCK), shell],
          [processArgv(BLOCK), shell],
        ]),
        stateDir: state,
      },
    );
    expect(host.find(SESSION)).toEqual({ outcome: 'answered', windows: [] });
    const closed = host.close(WINDOW, SESSION);
    expect(closed.outcome).toBe('refused');
    if (closed.outcome === 'refused')
      expect(closed.reason).toContain('now holds another process (zsh, pid 77)');
  });

  test('a block Rex no longer holds is closed already, and its binding is forgotten', () => {
    const state = withBinding({ pid: 42 });
    const gone = {
      exitCode: 3,
      stdout: '',
      stderr: `Error: block target "${BLOCK}" not found`,
      timedOut: false,
    };
    const host = rexHost({}, { runner: scripted([[processArgv(BLOCK), gone]]), stateDir: state });
    expect(host.close(WINDOW, SESSION)).toEqual({ outcome: 'absent' });
    expect(rexBound(SESSION, EPOCH, { WARD_STATE_DIR: state })).toBe(false);
  });

  test('a close Rex could not carry out leaves the binding, and says why', () => {
    const state = withBinding({ pid: 42 });
    const live = ok({
      last_exit: null,
      child: { pid: 42, name: 'claude' },
      foreground: { pid: 42, name: 'claude' },
    });
    const failed = { exitCode: 1, stdout: '', stderr: 'Error: permission denied', timedOut: false };
    const host = rexHost(
      {},
      {
        runner: scripted([
          [processArgv(BLOCK), live],
          [closeWindowArgv('session:S1', WINDOW), failed],
        ]),
        stateDir: state,
      },
    );
    expect(host.close(WINDOW, SESSION)).toEqual({
      outcome: 'unknown',
      reason: 'permission denied',
    });
    expect(rexBound(SESSION, EPOCH, { WARD_STATE_DIR: state })).toBe(true);
  });
});

// -- the pure readings ------------------------------------------------------------

const RUN = { pid: 42 } as const;
const proc = (child: number, foreground: [number, string] = [child, 'claude'], exited?: number) =>
  parseProcess(
    JSON.stringify({
      last_exit: exited === undefined ? null : { exit_code: exited },
      child: { pid: child, name: 'claude' },
      foreground: { pid: foreground[0], name: foreground[1] },
    }),
  );
const records = (...list: object[]) => JSON.stringify({ records: list });
const root = (state: string, owner: [number, string] = [42, 'claude'], extra: object = {}) => ({
  state,
  updated_at: 'T',
  owner: { pid: owner[0], name: owner[1] },
  ...extra,
});

test.each<[string, ReturnType<typeof parseProcess>, string, object]>([
  [
    'the run says idle',
    proc(42),
    records(root('idle')),
    { outcome: 'reported', state: 'idle', at: 'T' },
  ],
  [
    'blocked, with what on',
    proc(42),
    records(root('blocked', [42, 'claude'], { kind: 'permission' })),
    { outcome: 'reported', state: 'blocked', blockedOn: 'permission', at: 'T' },
  ],
  ['a state it does not know reads idle', proc(42), records(root('pondering')), { state: 'idle' }],
  [
    'a child record is not the run’s own word',
    proc(42),
    records({ ...root('working'), id: 'build' }),
    {
      outcome: 'unreported',
      reason: 'the run has reported nothing',
    },
  ],
  [
    'a report kept after the run ended',
    proc(42, [42, 'claude'], 0),
    records(root('idle')),
    {
      outcome: 'unreported',
      reason: 'the run has ended',
    },
  ],
  [
    'a report from a process that is not the foreground now',
    proc(42, [43, 'sleep']),
    records(root('idle')),
    {
      outcome: 'unreported',
      reason:
        'the report kept (idle) was made by claude (pid 42), and sleep (pid 43) runs there now',
    },
  ],
  [
    'the block holds another process',
    proc(77),
    records(root('idle', [77, 'claude'])),
    {
      outcome: 'unreported',
      reason: 'the window no longer holds the run',
    },
  ],
])('whose report is believed: %s', (_, process, status, expected) => {
  expect(believedState(RUN, process, status)).toMatchObject(expected);
});

test.each<[string, { code: number; error?: string }, object]>([
  ['an exit status', { code: 3, error: 'exit status 3' }, { exitStatus: 3 }],
  ['a clean exit, kept open', { code: 0 }, { exitStatus: 0 }],
  ['killed', { code: -1, error: 'signal: killed' }, { exitSignal: 'SIGKILL' }],
  ['terminated', { code: -1, error: 'signal: terminated' }, { exitSignal: 'SIGTERM' }],
  [
    'a signal Rex names otherwise',
    { code: -1, error: 'signal: user defined signal 1' },
    { exitSignal: 'user defined signal 1' },
  ],
  ['no reason given', { code: -1 }, { exitSignal: 'a signal' }],
])('how an ended run is told: %s', (_, lastExit, expected) => {
  expect(exitOf(lastExit)).toEqual(expected);
});

test('a transcript keeps only what the host reads: no account, no home, no layout', () => {
  const raw = JSON.stringify({
    last_exit: null,
    child: { pid: 1, name: 'claude', user: 'someone', cwd: '/home/someone' },
    foreground: { pid: 1, name: 'claude' },
    home: '/home/someone',
  });
  expect(project(processArgv('block:x'), raw)).toBe(
    '{"last_exit":null,"child":{"pid":1,"name":"claude"},"foreground":{"pid":1,"name":"claude"}}\n',
  );
});

// -- below the cases ------------------------------------------------------------------

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) removeDir(dir);
});

function temp(): string {
  const dir = makeTempDir();
  temps.push(dir);
  return dir;
}

/** A state directory holding one run's binding, as `place` would have written it. */
function withBinding(over: Partial<RunBinding>): string {
  const state = temp();
  writeRunBinding(state, {
    type: 'ward-rex-run',
    workspace: 'ws-1',
    floor: 1,
    session: SESSION,
    epoch: EPOCH,
    server: HOST_ID,
    rexSession: 'session:S1',
    group: 'ws-f1-alpha',
    window: WINDOW,
    block: BLOCK,
    ...over,
  });
  expect(rexBound(SESSION, EPOCH, { WARD_STATE_DIR: state })).toBe(true);
  return state;
}

function ok(body: object): RexReply {
  return { exitCode: 0, stdout: `${JSON.stringify(body)}\n`, stderr: '', timedOut: false };
}

function timedOut(): RexReply {
  return { exitCode: null, stdout: '', stderr: '', timedOut: true };
}

/** Answers exactly these calls, in order; anything else fails the case. */
function scripted(calls: readonly (readonly [readonly string[], RexReply])[]): RexRunner {
  let at = 0;
  return {
    run(argv) {
      const next = calls[at];
      if (next === undefined) throw new Error(`unscripted call: ${JSON.stringify(argv)}`);
      expect(argv).toEqual([...next[0]]);
      at += 1;
      return next[1];
    },
  };
}
