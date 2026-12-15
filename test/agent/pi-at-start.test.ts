// The pi extension that shows a launched session `ward whoami` at its start
// (design/0108-pi-start-statement/), driven in-process through a fake of the
// few parts of pi's extension API it touches: which events it answers, what
// it posts and when it declines, and how it bounds the command. That the real
// pi loads it and puts the statement in front of the model is
// test/agent/pi-real.test.ts.
import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import wardAtStart, {
  AT_START_FLAG,
  AT_START_TIMEOUT_MS,
  alreadyShown,
  type BranchEntry,
  type PiApi,
  type PiContext,
  runBounded,
  STATEMENT_TYPE,
  statementFor,
} from '../../src/harness/pi-at-start.ts';

const statement = (content: string): BranchEntry => ({
  type: 'custom_message',
  customType: STATEMENT_TYPE,
  content,
});
const user: BranchEntry = { type: 'message' };
const compaction: BranchEntry = { type: 'compaction' };

test('a statement already on the branch is not posted again, unless a compaction stands after it', () => {
  const table: ReadonlyArray<[string, BranchEntry[], boolean]> = [
    ['an empty branch: a fresh session', [], false],
    ['the same statement, last on the branch', [user, statement('A')], true],
    ['the same statement, turns ago', [statement('A'), user, user], true],
    [
      'a changed statement: the latest one is what counts',
      [statement('A'), user, statement('B')],
      false,
    ],
    [
      'an older copy does not count once a newer, different one stands',
      [statement('B'), statement('A')],
      true,
    ],
    ['a compaction after it: the context was rebuilt', [statement('A'), compaction, user], false],
    ['posted again after the compaction', [statement('A'), compaction, statement('A')], true],
    [
      'another extension’s message is not ours',
      [{ type: 'custom_message', customType: 'other', content: 'A' }],
      false,
    ],
  ];
  for (const [name, branch, shown] of table) {
    expect(alreadyShown(branch, 'A'), name).toBe(shown);
  }
});

test('the command is bounded: its output on exit 0, nothing on a failure, nothing past the bound', async () => {
  // What a command that ends says does not depend on the bound, so these run
  // with one that never falls (NO_BOUND): how long a shell takes to start on a
  // loaded machine cannot turn an answer into the bound's ''. They run side by
  // side, so the case waits for the slowest start, not the sum of them.
  const answers = await Promise.all([
    runBounded('printf "one\\ntwo\\n\\n"', scratch, NO_BOUND),
    runBounded('echo partial; exit 3', scratch, NO_BOUND),
    runBounded('no-such-command-for-ward-tests', scratch, NO_BOUND),
    runBounded('echo to-stderr >&2', scratch, NO_BOUND),
    runBounded('pwd', scratch, NO_BOUND),
  ]);
  expect(answers.slice(0, 4)).toEqual(['one\ntwo', '', '', '']);
  expect(answers[4]).toEndWith(scratch.split('/').pop() ?? '');

  // Past the bound the whole command line is ended, not only its shell. The
  // command runs far longer than the bound (a 30 s sleep against 100 ms), so
  // only the bound can answer it: nothing races it. The inner process is what
  // ending the shell alone would leave running, orphaned, so it must be gone
  // as well. When the bound fell before it started, nothing was left to orphan.
  // The pid is written aside and renamed into place, so the file is there only
  // whole: a bound that fell between the redirection's truncate and the echo
  // left an empty file, read as pid 0, which signals this test's own process
  // group and so reads as alive forever.
  const inner = join(scratch, 'inner.pid');
  const waiting = `sh -c 'echo $$ > ${inner}.part && mv ${inner}.part ${inner}; exec sleep 30' & wait`;
  expect(await runBounded(waiting, scratch, 100)).toBe('');
  if (existsSync(inner)) {
    const pid = Number(readFileSync(inner, 'utf8'));
    expect(pid).toBeGreaterThan(1);
    await until(() => !alive(pid));
    expect(alive(pid)).toBe(false);
  }
  // No wall-clock margin decides the outcome; this timeout only ends a case that
  // hangs, and is generous because a loaded machine starts shells slowly.
}, 30_000);

/**
 * A bound that never falls within a test: the largest delay a timer takes
 * (2^31 - 1 ms, about 24.8 days). One past it, a timer fires at once.
 */
const NO_BOUND = 2 ** 31 - 1;

const STANDING = { customType: STATEMENT_TYPE, content: 'standing', display: true };

test('a start is answered at once, and the statement posted when the command answers', async () => {
  const pi = fakePi('printf "standing\\n"');
  expect(pi.flags).toEqual([AT_START_FLAG]);
  expect([...pi.handlers.keys()].sort()).toEqual([
    'before_agent_start',
    'session_compact',
    'session_start',
  ]);
  // The handler returns before the command has answered: pi awaits a
  // handler, so one that waited would hold the run's start.
  expect(pi.fire('session_start')).toBeUndefined();
  expect(pi.sent).toEqual([]);
  await until(() => pi.sent.length > 0);
  // Posted without starting a turn: nothing is spent until someone speaks.
  expect(pi.sent).toEqual([{ message: STANDING, options: { triggerTurn: false } }]);
  // The run that follows has nothing more to carry.
  expect(await pi.fire('before_agent_start')).toBeUndefined();
});

test('a prompt that comes before the answer waits for it and carries it, and nothing is posted twice', async () => {
  const pi = fakePi('sleep 0.2; printf standing');
  pi.fire('session_start');
  expect(await pi.fire('before_agent_start')).toEqual({ message: STANDING });
  await Bun.sleep(100);
  expect(pi.sent).toEqual([]);
  expect(await pi.fire('before_agent_start')).toBeUndefined();
});

test('a statement is shown once per context: again after a change or a compaction, never twice', async () => {
  const pi = fakePi('printf standing');
  pi.branch.push(statement('standing')); // a resume with nothing changed
  pi.fire('session_start');
  expect(await pi.fire('before_agent_start')).toBeUndefined();
  pi.branch.push(compaction); // the context was rebuilt from a summary
  pi.fire('session_compact');
  expect(await pi.fire('before_agent_start')).toEqual({ message: STANDING });

  expect(statementFor([], '')).toBeUndefined();
  expect(statementFor([statement('old')], 'standing')).toEqual(STANDING);
});

test('nothing is shown without a command, for a command that fails, or to a replaced runtime', async () => {
  for (const command of [undefined, '', 'exit 1', 'true']) {
    const pi = fakePi(command);
    pi.fire('session_start');
    expect(await pi.fire('before_agent_start'), String(command)).toBeUndefined();
    expect(pi.sent, String(command)).toEqual([]);
  }
  // The runtime was replaced while the command ran: pi throws, nothing escapes.
  const stale = fakePi('printf late');
  stale.stale = true;
  stale.fire('session_start');
  await Bun.sleep(150);
  expect(stale.sent).toEqual([]);
});

test('the bound is Claude Code’s hook timeout, in pi’s unit', () => {
  expect(AT_START_TIMEOUT_MS).toBe(5000);
});

// -- the fake pi, and scratch -------------------------------------------------

const scratch = join(tmpdir(), `ward-pi-at-start-${process.pid}`);
mkdirSync(scratch, { recursive: true });
writeFileSync(join(scratch, '.keep'), '');
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

type Handler = (event: unknown, ctx: PiContext) => unknown;

interface FakePi {
  readonly api: PiApi;
  readonly flags: string[];
  readonly handlers: Map<string, Handler>;
  readonly sent: { message: unknown; options: unknown }[];
  readonly branch: BranchEntry[];
  stale: boolean;
  /** Fire one event at the extension's handler, as pi would, and return what it returned. */
  fire(event: string): unknown;
}

/**
 * Wait for `done`, with no deadline of its own: what may take long on a loaded
 * machine is left to the case's timeout, so a slow start fails as a timeout
 * rather than as a wrong answer, and a fast one never waits for a margin.
 */
async function until(done: () => boolean): Promise<void> {
  while (!done()) await Bun.sleep(10);
}

/** Whether a process is there to signal: reaped and gone is false. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A fake pi with the extension loaded, its at-start flag set to `command`. */
function fakePi(command: string | undefined): FakePi {
  const ctx: PiContext = { cwd: scratch, sessionManager: { getBranch: () => [...fake.branch] } };
  const fake: FakePi = {
    flags: [],
    handlers: new Map(),
    sent: [],
    branch: [],
    stale: false,
    api: {
      registerFlag: (name) => {
        fake.flags.push(name);
      },
      getFlag: (name) => (name === AT_START_FLAG ? command : undefined),
      on: (event: string, handler: Handler) => {
        fake.handlers.set(event, handler);
      },
      sendMessage: (message, options) => {
        if (fake.stale) throw new Error('This extension instance is stale');
        fake.sent.push({ message, options });
      },
    } as PiApi,
    fire: (event) => fake.handlers.get(event)?.({ type: event }, ctx),
  };
  wardAtStart(fake.api);
  return fake;
}
