// Which Rex app attach asks to show a run (design/0132-rex-host-attach-and-observe/),
// against a hand-written Rex: a private server has no app connected, so these
// answers are not recordings (the no-app path is the where-and-show
// transcript's). What an app's `kind` reads and what it answers to
// `session.select` are not measured: anything but Rex's CLI counts as an app,
// as Rex's own default target does, and an app's refusal is passed on whole.
import { expect, test } from 'bun:test';
import type { RecordedRuns, ShowResult } from '../../src/host/host.ts';
import { appsOf, type RexReply, rexHost, theRexApp } from '../../src/host/rex.ts';

const BLOCK = 'block:B1';
const RECORDED: RecordedRuns = {
  group: { workspace: 'ws', floor: 1 },
  runs: [
    {
      epoch: '2026-12-15T12:00:00.000Z',
      binding: { block: BLOCK, hostId: 'H', instanceId: 'I' },
    },
  ],
};
const WHERE = {
  group: 'ws-f1-alpha',
  groupId: 'session:S',
  tab: 'f1t2 fix',
  tabId: 'window:W',
  window: BLOCK,
};
// What Rex.app answers with Remote Control off (the owner's trial, Rex 1.0.1).
const REMOTE_CONTROL_OFF =
  'Rex.app is not accepting actions. Turn on Remote Control in its Settings under General.';
const CLI = { client_id: 'client:C0', info: { kind: 'cli', name: 'rex' } };
const app = (id: string, label?: string) => ({
  client_id: id,
  ...(label === undefined ? {} : { label }),
  info: { kind: 'app', name: 'Rex' },
});

test.each<[string, Scripted, string | undefined, ShowResult, readonly string[][]]>([
  [
    'the one app connected is asked, for the run’s session and tab',
    { all: [CLI, app('client:A', 'laptop')] },
    undefined,
    { outcome: 'shown', where: WHERE, client: 'laptop' },
    [['-C', 'client:A', 'do', 'session.select', 'session_id=session:S', 'window_id=window:W']],
  ],
  [
    'from a Rex terminal, the one app showing it is asked, whatever else is connected',
    { mine: [app('client:B', 'desk')], all: [CLI, app('client:A'), app('client:B', 'desk')] },
    'block:MINE',
    { outcome: 'shown', where: WHERE, client: 'desk' },
    [['-C', 'client:B', 'do', 'session.select', 'session_id=session:S', 'window_id=window:W']],
  ],
  [
    'several apps, none showing the caller, are not chosen between',
    { all: [CLI, app('client:A', 'laptop'), app('client:B', 'desk')] },
    undefined,
    {
      outcome: 'not-shown',
      where: WHERE,
      why: 'several-apps',
      reason:
        '2 Rex apps are connected (laptop, desk) and none shows the terminal this was asked from',
    },
    [],
  ],
  [
    'an app that refuses (Remote Control off) is said to have refused, in its own words',
    { all: [CLI, app('client:A')], refuse: REMOTE_CONTROL_OFF },
    undefined,
    {
      outcome: 'not-shown',
      where: WHERE,
      why: 'refused',
      reason: `the Rex app did not show it, saying: ${REMOTE_CONTROL_OFF}`,
    },
    [['-C', 'client:A', 'do', 'session.select', 'session_id=session:S', 'window_id=window:W']],
  ],
  [
    'a labelled app that refuses is named by its label',
    { all: [CLI, app('client:A', 'laptop')], refuse: REMOTE_CONTROL_OFF },
    undefined,
    {
      outcome: 'not-shown',
      where: WHERE,
      why: 'refused',
      reason: `the Rex app 'laptop' did not show it, saying: ${REMOTE_CONTROL_OFF}`,
    },
    [['-C', 'client:A', 'do', 'session.select', 'session_id=session:S', 'window_id=window:W']],
  ],
])('%s', (_, scripted, from, expected, selects) => {
  const rex = scriptedRex(scripted);
  const host = rexHost({}, { runner: rex.runner, stateDir: '/dev/null/state' });
  expect(
    host.show?.({ window: BLOCK, session: 's-1@t', recorded: RECORDED, ...(from ? { from } : {}) }),
  ).toEqual(expected);
  // The tab is made current before any app is asked, and only the app chosen is asked.
  const focused: string[][] = rex.calls.filter((argv) => argv[0] === 'focus');
  expect(focused).toEqual([['focus', BLOCK, '-s', 'session:S']]);
  const asked: string[][] = rex.calls.filter((argv) => argv[0] === '-C');
  expect(asked).toEqual(selects.map((argv) => [...argv]));
});

test.each([
  ['Rex', 'the Rex app'],
  ['rex.app', 'the Rex app'],
  ['laptop', "the Rex app 'laptop'"],
])('an app named %p reads as %p', (name, said) => {
  expect(theRexApp(name)).toBe(said);
});

test('the apps among a client listing are everything but Rex’s own CLI', () => {
  const listing = JSON.stringify({ clients: [CLI, app('client:A'), app('client:B', 'desk')] });
  expect(appsOf(listing)).toEqual([
    { id: 'client:A', name: 'Rex' },
    { id: 'client:B', name: 'desk' },
  ]);
  expect(appsOf('{"clients":[]}')).toEqual([]);
});

// -- below the cases --------------------------------------------------------------

interface Scripted {
  /** Clients attached to the caller's own session (`client ls -s`). */
  readonly mine?: readonly unknown[];
  /** Every client connected. */
  readonly all: readonly unknown[];
  /** The app's refusal of `session.select`, when it refuses. */
  readonly refuse?: string;
}

function scriptedRex(scripted: Scripted) {
  const calls: string[][] = [];
  const ok = (stdout: unknown): RexReply => ({
    exitCode: 0,
    stdout: typeof stdout === 'string' ? stdout : `${JSON.stringify(stdout)}\n`,
    stderr: '',
    timedOut: false,
  });
  const runner = {
    run(argv: readonly string[]): RexReply {
      calls.push([...argv]);
      const [verb, sub] = argv;
      if (verb === 'whoami') {
        return ok({ host_id: 'H', instance_id: 'I', rex_version: '1.0.1', api_revision: 31 });
      }
      if (verb === 'block' && sub === 'inspect') {
        return ok({ session_id: 'session:S', block: { window_id: 'window:W' } });
      }
      if (verb === 'window' && sub === 'ls') {
        return ok({
          label: 'ws-f1-alpha',
          windows: [{ window_id: 'window:W', label: 'f1t2 fix' }],
        });
      }
      if (verb === 'focus') return ok('');
      if (verb === 'client' && sub === 'ls') {
        return ok({ clients: argv.includes('-s') ? (scripted.mine ?? []) : scripted.all });
      }
      if (verb === '-C') {
        return scripted.refuse === undefined
          ? ok('')
          : { exitCode: 1, stdout: '', stderr: `Error: ${scripted.refuse}\n`, timedOut: false };
      }
      throw new Error(`unscripted: rex ${argv.join(' ')}`);
    },
  };
  return { runner, calls };
}
