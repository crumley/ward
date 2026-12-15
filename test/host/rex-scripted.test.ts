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
import type { RecordedRuns, Restored } from '../../src/host/host.ts';
import {
  believedState,
  blockInspectArgv,
  closeBlockArgv,
  closeWindowArgv,
  exitOf,
  MINIMUM_API_REVISION,
  parseProcess,
  processArgv,
  programStatusArgv,
  type RexReply,
  type RexRunner,
  restoredHolding,
  rexHost,
  screenOf,
  sessionsArgv,
  splitArgv,
  whoamiArgv,
} from '../../src/host/rex.ts';
import type { RexBinding } from '../../src/store/types.ts';
import { makeTempDir, removeDir } from '../helpers.ts';
import { type RexStage, SCENARIOS } from './rex-scenarios.ts';
import {
  playbackRunner,
  project,
  readTranscript,
  SCRATCH,
  transcriptNames,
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
        // A scripted Rex answers at once: the host's waits while it types need not wait.
        host: () => rexHost({}, { runner, stateDir: state, pause: () => {} }),
        hostWithoutServer: () => rexHost({}, { runner, stateDir: state, pause: () => {} }),
        cue: () => {},
        byHand: (argv) => runner.run(argv).stdout,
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
const INSTANCE = 'instance-now';
const BLOCK = 'block:B1';
const CONVERSATION = '0b4a1c9e-1111-4222-8333-444455556666';
const WINDOW = 'window:W1';
const WHO = {
  host_id: HOST_ID,
  instance_id: INSTANCE,
  rex_version: '1.0.1',
  api_revision: MINIMUM_API_REVISION,
};

/** What the record would hand the host for one launch, with its binding as given. */
function recordOf(over: Partial<RexBinding> = {}): RecordedRuns {
  return {
    group: { workspace: 'ws-1', floor: 1 },
    runs: [
      { epoch: EPOCH, binding: { block: BLOCK, hostId: HOST_ID, instanceId: INSTANCE, ...over } },
    ],
  };
}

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

  test('a session the record binds no Rex run for asks Rex nothing', () => {
    const host = rexHost({}, { runner: scripted([]) });
    expect(host.find(SESSION)).toEqual({ outcome: 'answered', windows: [] });
    expect(host.find(SESSION, { ...recordOf(), runs: [] })).toEqual({
      outcome: 'answered',
      windows: [],
    });
    expect(host.close(BLOCK, SESSION).outcome).toBe('refused');
    expect(host.programState?.(BLOCK, SESSION)?.outcome).toBe('unreported');
  });

  test('a call that times out is could-not-determine, never absence', () => {
    const host = rexHost({}, { runner: scripted([[whoamiArgv(), timedOut()]]) });
    expect(host.find(SESSION, recordOf())).toEqual({
      outcome: 'unknown',
      reason: 'rex did not answer in 5000ms',
    });
  });

  test('a run placed on another server is not looked for here', () => {
    const host = rexHost({}, { runner: scripted([[whoamiArgv(), ok(WHO)]]) });
    const found = host.find(SESSION, recordOf({ hostId: 'host-elsewhere' }));
    expect(found.outcome).toBe('unknown');
    if (found.outcome === 'unknown') expect(found.reason).toContain('another Rex server');
  });

  // After a restart of the server the block holds what Rex brought back
  // (measured on Rex 1.0.1, design/0125-rex-host-real-workspace/). Since
  // design/0131-rex-host-restore-and-reboot/: the conversation is adopted by a
  // verb acting on the session, and the session's close ends its window; Rex's
  // idle shell is cleared by a verb about to place the run again, and closed by
  // the session's close; another program is never ended. Nothing is typed into
  // any of them before adoption.
  test.each<[string, object, string | undefined, Restored]>([
    [
      'an idle login shell: Rex put it where the run was',
      restoredProc(500, 500),
      undefined,
      'shell',
    ],
    [
      'the conversation, started again by Rex as a job of the shell',
      restoredProc(500, 501, 'claude'),
      `claude --resume ${CONVERSATION} --name n`,
      'run',
    ],
    ['another program in the shell', restoredProc(500, 501, 'vim'), 'vim notes.md', 'foreign'],
  ])('after a restart, %s', (_, proc, line, restored) => {
    const before = { ...recordOf({ instanceId: 'instance-before' }), conversation: CONVERSATION };
    const place = ok({ session_id: 'session:S1', block: { window_id: WINDOW } });
    const gone = { exitCode: 3, stdout: '', stderr: 'Error: not found', timedOut: false };
    const host = rexHost(
      {},
      {
        runner: scripted([
          // find
          [whoamiArgv(), ok(WHO)],
          [blockInspectArgv(BLOCK), place],
          [processArgv(BLOCK), ok(proc)],
          [sessionsArgv(), ok({ sessions: [{ session_id: 'session:S1', label: 'ws-f1-alpha' }] })],
          // programState
          [processArgv(BLOCK), ok(proc)],
          ...(restored === 'run'
            ? [
                [
                  programStatusArgv(BLOCK),
                  ok({ records: [{ state: 'working', owner: { pid: 501, name: 'claude' } }] }),
                ] as const,
              ]
            : []),
          // typeLine: refused, reading what it holds
          [processArgv(BLOCK), ok(proc)],
          // adopt
          [processArgv(BLOCK), ok(proc)],
          // clearRestored
          [processArgv(BLOCK), ok(proc)],
          ...(restored === 'shell'
            ? [
                [blockInspectArgv(BLOCK), place] as const,
                [closeWindowArgv('session:S1', WINDOW), ok({})] as const,
              ]
            : restored === 'foreign'
              ? // read again for the refusal's words
                [[processArgv(BLOCK), ok(proc)] as const]
              : []),
          // close
          ...(restored === 'shell'
            ? [[processArgv(BLOCK), gone] as const]
            : restored === 'run'
              ? [
                  [processArgv(BLOCK), ok(proc)] as const,
                  [blockInspectArgv(BLOCK), place] as const,
                  [closeWindowArgv('session:S1', WINDOW), ok({})] as const,
                ]
              : [[processArgv(BLOCK), ok(proc)] as const, [processArgv(BLOCK), ok(proc)] as const]),
        ]),
        commandLine: () => line,
      },
    );
    expect(host.find(SESSION, before)).toEqual({
      outcome: 'answered',
      windows: [
        {
          window: BLOCK,
          groups: [{ name: 'ws-f1-alpha', stamp: before.group }],
          tags: { session: SESSION, epoch: EPOCH },
          dead: false,
          restored,
        },
      ],
    });
    // Only the run Rex brought back speaks for the session.
    expect(host.programState?.(BLOCK, SESSION, before)).toEqual(
      restored === 'run'
        ? { outcome: 'reported', state: 'working' }
        : { outcome: 'unreported', reason: 'the window no longer holds the run' },
    );
    // Nothing is typed into it before adoption, and the refusal says what it holds.
    const typed = host.typeLine?.({
      window: BLOCK,
      session: SESSION,
      text: '/exit ',
      inputLine: () => null,
      recorded: before,
    });
    expect(typed).toEqual({
      outcome: 'withheld',
      reason: expect.stringContaining(REFUSAL_SAYS[restored]),
    });
    if (typed?.outcome === 'withheld') expect(typed.reason).toEndWith('Ward types nothing into it');
    // Adopted only when it holds the conversation: the same block, this server's life.
    expect(host.adopt?.(BLOCK, SESSION, before)).toEqual(
      restored === 'run'
        ? { outcome: 'adopt', binding: { block: BLOCK, hostId: HOST_ID, instanceId: INSTANCE } }
        : { outcome: 'refused', reason: expect.stringContaining(ADOPT_REFUSAL_SAYS[restored]) },
    );
    // Cleared only when it is Rex's idle shell.
    const cleared = host.clearRestored?.(BLOCK, SESSION, before);
    if (restored === 'shell') expect(cleared).toEqual({ outcome: 'closed' });
    else {
      expect(cleared).toEqual({
        outcome: 'refused',
        reason: expect.stringContaining(
          restored === 'run'
            ? "holds this session's conversation again, not an idle shell"
            : REFUSAL_SAYS[restored],
        ),
      });
    }
    // The session's close ends the conversation's window, finds the shell's
    // already gone, and leaves another program standing, saying so.
    const closed = host.close(BLOCK, SESSION, before);
    if (restored === 'run') expect(closed).toEqual({ outcome: 'closed' });
    else if (restored === 'shell') expect(closed).toEqual({ outcome: 'absent' });
    else {
      expect(closed.outcome).toBe('refused');
      if (closed.outcome === 'refused') {
        expect(closed.reason).toContain('has been through a restart of the Rex server');
        expect(closed.reason).toContain(REFUSAL_SAYS.foreign);
        expect(closed.reason).not.toContain(REFUSAL_SAYS.run);
        expect(closed.reason).not.toContain(REFUSAL_SAYS.shell);
      }
    }
  });

  // An adopted run (design/0131-rex-host-restore-and-reboot/) is a job of
  // Rex's shell under the server's present life: live while that job is the
  // conversation, ended (how unknown) once Rex's shell is idle again, typed
  // into only while it is the run, and started again beside that shell.
  test.each<[string, object, string | undefined, object]>([
    [
      'the conversation still runs: a live run, as any',
      restoredProc(500, 501, 'claude'),
      `claude --resume ${CONVERSATION}`,
      { dead: false },
    ],
    [
      'it ended and Rex’s shell is idle again: ended, its status not kept',
      restoredProc(500, 500),
      undefined,
      { dead: true, restored: 'shell' },
    ],
    [
      'someone runs something in that shell: another program',
      restoredProc(500, 502, 'vim'),
      'vim x',
      { dead: false, restored: 'foreign' },
    ],
  ])('an adopted run: %s', (_, proc, line, expected) => {
    const adopted: RecordedRuns = {
      group: { workspace: 'ws-1', floor: 1 },
      runs: [
        {
          epoch: '2026-12-09T00:00:00.000Z',
          binding: { block: BLOCK, hostId: HOST_ID, instanceId: 'instance-before' },
        },
        {
          epoch: EPOCH,
          binding: { block: BLOCK, hostId: HOST_ID, instanceId: INSTANCE },
          adopted: true,
        },
      ],
      conversation: CONVERSATION,
    };
    const host = rexHost(
      {},
      {
        runner: scripted([
          [whoamiArgv(), ok(WHO)],
          [blockInspectArgv(BLOCK), ok({ session_id: 'session:S1', block: { window_id: WINDOW } })],
          [processArgv(BLOCK), ok(proc)],
          [sessionsArgv(), ok({ sessions: [{ session_id: 'session:S1', label: 'ws-f1-alpha' }] })],
        ]),
        commandLine: () => line,
      },
    );
    // One window for the block, under the adoption's epoch.
    expect(host.find(SESSION, adopted) as unknown).toEqual({
      outcome: 'answered',
      windows: [
        {
          window: BLOCK,
          groups: [{ name: 'ws-f1-alpha', stamp: adopted.group }],
          tags: { session: SESSION, epoch: EPOCH },
          ...expected,
        },
      ],
    });
  });

  test('an adopted run is typed into only while it is the conversation, and started again beside Rex’s idle shell once it ends', () => {
    const adopted: RecordedRuns = {
      group: { workspace: 'ws-1', floor: 1 },
      runs: [
        {
          epoch: EPOCH,
          binding: { block: BLOCK, hostId: HOST_ID, instanceId: INSTANCE },
          adopted: true,
        },
      ],
      conversation: CONVERSATION,
    };
    const someoneElse = restoredProc(500, 502, 'vim');
    const idleShell = restoredProc(500, 500);
    const command = ['claude', '--resume', CONVERSATION];
    const run = { cwd: '/w', env: { WARD_AGENT: SESSION } };
    const host = rexHost(
      {},
      {
        runner: scripted([
          [whoamiArgv(), ok(WHO)],
          [processArgv(BLOCK), ok(someoneElse)],
          [processArgv(BLOCK), ok(idleShell)],
          [splitArgv(BLOCK, run, command), ok({ block_ids: ['block:B2'] })],
          [closeBlockArgv(BLOCK), ok({})],
        ]),
        commandLine: () => 'vim x',
      },
    );
    expect(
      host.typeLine({
        window: BLOCK,
        session: SESSION,
        text: '/exit ',
        inputLine: () => null,
        recorded: adopted,
      }),
    ).toEqual({
      outcome: 'withheld',
      reason:
        "its terminal's foreground is vim (pid 502), not the run Rex brought back and Ward adopted",
    });
    // Ended: Rex's shell is idle again, with no exit to read; the run starts
    // again in a new block of the window, as any restart's does.
    expect(
      host.relaunch({
        window: BLOCK,
        session: SESSION,
        tags: { session: SESSION, epoch: EPOCH },
        label: 'f1 x',
        ...run,
        command,
        recorded: adopted,
      }),
    ).toEqual({
      window: 'block:B2',
      binding: { block: 'block:B2', hostId: HOST_ID, instanceId: INSTANCE },
    });
  });

  test('after a restart, a block whose process cannot be read is left standing, saying why', () => {
    const before = { ...recordOf({ instanceId: 'instance-before' }), conversation: CONVERSATION };
    const host = rexHost(
      {},
      {
        runner: scripted([
          [whoamiArgv(), ok(WHO)],
          // Read to decide, then again for the refusal's words.
          [processArgv(BLOCK), { exitCode: 1, stdout: '', stderr: 'Error: boom', timedOut: false }],
          [processArgv(BLOCK), { exitCode: 1, stdout: '', stderr: 'Error: boom', timedOut: false }],
        ]),
      },
    );
    expect(host.close(BLOCK, SESSION, before)).toEqual({
      outcome: 'refused',
      reason: expect.stringContaining('what it holds now could not be read (boom)'),
    });
  });

  test('a block Rex no longer holds is closed already', () => {
    const gone = {
      exitCode: 3,
      stdout: '',
      stderr: `Error: block target "${BLOCK}" not found`,
      timedOut: false,
    };
    const host = rexHost(
      {},
      {
        runner: scripted([
          [whoamiArgv(), ok(WHO)],
          [blockInspectArgv(BLOCK), gone],
        ]),
      },
    );
    expect(host.close(BLOCK, SESSION, recordOf())).toEqual({ outcome: 'absent' });
  });

  test('a close Rex could not carry out says why', () => {
    const failed = { exitCode: 1, stdout: '', stderr: 'Error: permission denied', timedOut: false };
    const host = rexHost(
      {},
      {
        runner: scripted([
          [whoamiArgv(), ok(WHO)],
          [blockInspectArgv(BLOCK), ok({ session_id: 'session:S1', block: { window_id: WINDOW } })],
          [closeWindowArgv('session:S1', WINDOW), failed],
        ]),
      },
    );
    expect(host.close(BLOCK, SESSION, recordOf())).toEqual({
      outcome: 'unknown',
      reason: 'permission denied',
    });
  });
});

// -- the pure readings ------------------------------------------------------------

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
])('whose report is believed: %s', (_, process, status, expected) => {
  expect(believedState(process, status)).toMatchObject(expected);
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

test.each<[string, string | undefined, string | undefined, Restored]>([
  ['a shell at its prompt', undefined, CONVERSATION, 'shell'],
  ['the recorded conversation resumed', `claude --resume ${CONVERSATION}`, CONVERSATION, 'run'],
  [
    'pi resumed from its located file',
    `pi --session /h/s/2026_${CONVERSATION}.jsonl`,
    CONVERSATION,
    'run',
  ],
  [
    'another conversation',
    'claude --resume 99999999-0000-0000-0000-000000000000',
    CONVERSATION,
    'foreign',
  ],
  ['a command line that cannot be read', undefined, CONVERSATION, 'foreign'],
  [
    'a record with no conversation to look for',
    `claude --resume ${CONVERSATION}`,
    undefined,
    'foreign',
  ],
])('what a restored block holds: %s', (name, line, conversation, expected) => {
  const job = name === 'a shell at its prompt' ? restoredProc(7, 7) : restoredProc(7, 8, 'node');
  expect(restoredHolding(parseProcess(JSON.stringify(job)), line, conversation)).toBe(expected);
});

test.each<[string, string, number, string]>([
  ['a screen with scrollback above it', 'old\nolder\na\nb\nc\n', 3, 'a\nb\nc'],
  ['fewer lines written than rows', 'a\nb\n', 24, 'a\nb'],
  ['nothing written', '\n', 24, ''],
])('the screen out of a capture: %s', (_, capture, rows, screen) => {
  expect(screenOf(capture, rows)).toBe(screen);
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

function ok(body: object): RexReply {
  return { exitCode: 0, stdout: `${JSON.stringify(body)}\n`, stderr: '', timedOut: false };
}

/** What the close refusal says a restored block holds, one phrase per reading. */
const REFUSAL_SAYS: Record<Restored, string> = {
  run: "Rex brought this session's conversation back in it",
  shell: 'holds a shell Rex started where the run was, not the run',
  foreign: 'another program runs in it now, not the run',
};

/** What an adoption refusal says a restored block holds. */
const ADOPT_REFUSAL_SAYS: Record<Exclude<Restored, 'run'>, string> = {
  shell: 'holds a shell Rex started where the run was, not the run',
  foreign: "another program runs in block block:B1, not this session's conversation",
};

/** A block after a restart: a login shell as its child, and what is in front. */
function restoredProc(child: number, foreground: number, name = 'zsh'): object {
  return {
    last_exit: null,
    child: { pid: child, name: 'zsh' },
    foreground: { pid: foreground, name: foreground === child ? 'zsh' : name },
  };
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
