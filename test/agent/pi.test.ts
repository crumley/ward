// The pi adapter (design/0044-pi-harness/): argv construction, the handle, and
// history resolution — the whole seam surface, proven without ever spawning
// the real CLI. The argv table is parity with claude made checkable: an absent
// key omits its flag ENTIRELY (0028's "omitted means omitted"), `agent.args`
// rides last so a human's flags get the final word, and the one deliberate
// difference — thinking depth is `--thinking`, not `--effort` — is pinned.
// History lives in a per-cwd directory pi names on its own scheme, one file
// per session, which is the other thing the seam absorbs.
import { expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { harnessCommand } from '../../src/harness/adapter.ts';
import {
  DEFAULT_PI_COMMAND,
  locatePiRun,
  PI_AT_START_EXTENSION,
  piAdapter,
  piAtStartExtension,
  piAtStartFlags,
  piHandle,
  piNativeId,
  piResumeArgv,
  piSessionDir,
  piSessionDirName,
  piStartArgv,
} from '../../src/harness/pi.ts';

const ID = '019218c4-7e4d-7a1f-9f4c-1d2e3f4a5b6c';

test('start argv: every key that resolved, in order — thinking, not effort', () => {
  const table: ReadonlyArray<[string, Parameters<typeof piStartArgv>[0], string[]]> = [
    ['nothing configured', { nativeId: ID, args: [] }, ['--session-id', ID]],
    [
      'model alone — no --thinking anywhere in the line',
      { nativeId: ID, model: 'anthropic/claude-sonnet', args: [] },
      ['--session-id', ID, '--model', 'anthropic/claude-sonnet'],
    ],
    [
      'effort maps to --thinking, pi’s own word',
      { nativeId: ID, effort: 'high', args: [] },
      ['--session-id', ID, '--thinking', 'high'],
    ],
    [
      'both, plus args last — the human gets the final word',
      { nativeId: ID, model: 'openai/gpt-5', effort: 'low', args: ['--no-approve', '--verbose'] },
      [
        '--session-id',
        ID,
        '--model',
        'openai/gpt-5',
        '--thinking',
        'low',
        '--no-approve',
        '--verbose',
      ],
    ],
    [
      'args alone, with nothing of Ward’s but the id',
      { nativeId: ID, args: ['--offline'] },
      ['--session-id', ID, '--offline'],
    ],
  ];
  for (const [name, request, expected] of table) {
    expect(piStartArgv(request), name).toEqual(expected);
  }
});

test('a resume handed the history locate found opens that file, wherever it is filed', () => {
  // design/0109-pi-histories-elsewhere/: `--session` takes a path as well as
  // an id, and a path opens exactly that file — so a history pi's own id
  // lookup would not reach from the recorded directory resumes all the same.
  const file = '/pi/agent/team-sessions/k1/2026-11-23T10-00-00-000Z_' + ID + '.jsonl';
  expect(piResumeArgv(ID, ['--offline'], 'f7t5 x', undefined, file, null)).toEqual([
    '--session',
    file,
    '--name',
    'f7t5 x',
    '--offline',
  ]);
  // Through the seam's surface too, with the extension still carried.
  expect(piAdapter.resumeArgv(ID, [], undefined, CMD, file).slice(0, 4)).toEqual([
    '--session',
    file,
    '--extension',
    PI_AT_START_EXTENSION,
  ]);
});

test('resume argv: --session, the args, and never a model or a thinking level', () => {
  expect(piResumeArgv(ID, [])).toEqual(['--session', ID]);
  // The name again, before the args (design/0078-task-named-windows/).
  expect(piResumeArgv(ID, ['--offline'], 'f7t5 x')).toEqual([
    '--session',
    ID,
    '--name',
    'f7t5 x',
    '--offline',
  ]);
  expect(piStartArgv({ nativeId: ID, name: 'f7t5 x', args: ['--offline'] })).toEqual([
    '--session-id',
    ID,
    '--name',
    'f7t5 x',
    '--offline',
  ]);
  expect(piResumeArgv(ID, ['--no-approve'])).toEqual(['--session', ID, '--no-approve']);
  // A resumed run restores what it was saved with; passing today's
  // configuration would silently re-model an old conversation mid-thread.
  expect(piResumeArgv(ID, ['--model', 'openai/gpt-5']).indexOf('--model')).toBe(2); // only a human's own arg
});

// -- the at-start command, carried by an extension (design/0108-pi-start-statement/) --

const EXT = '/ward/src/harness/pi-at-start.ts';
const CMD = 'ward whoami --at-start 2>/dev/null || true';

test('an at-start command rides as the extension and its flag, after the name and before the args', () => {
  const flags = ['--extension', EXT, '--ward-at-start', CMD];
  const table: ReadonlyArray<[string, string[], string[]]> = [
    [
      'a fresh run: name, then the extension, then model and the human’s args',
      piStartArgv(
        { nativeId: ID, name: 'f7t5 x', atStart: CMD, model: 'openai/gpt-5', args: ['--offline'] },
        EXT,
      ),
      ['--session-id', ID, '--name', 'f7t5 x', ...flags, '--model', 'openai/gpt-5', '--offline'],
    ],
    [
      'a resume is passed it again — an extension lasts only as long as its process',
      piResumeArgv(ID, ['--offline'], 'f7t5 x', CMD, undefined, EXT),
      ['--session', ID, '--name', 'f7t5 x', ...flags, '--offline'],
    ],
    [
      'no command (whoami.atStart: false): the argv is what it was',
      piStartArgv({ nativeId: ID, args: [] }, EXT),
      ['--session-id', ID],
    ],
    [
      'no extension to carry it: neither flag, since pi refuses to start with either alone',
      piStartArgv({ nativeId: ID, atStart: CMD, args: [] }, null),
      ['--session-id', ID],
    ],
    [
      'the resume without an extension',
      piResumeArgv(ID, [], undefined, CMD, undefined, null),
      ['--session', ID],
    ],
  ];
  for (const [name, argv, expected] of table) {
    expect(argv, name).toEqual(expected);
  }
  expect(piAtStartFlags(CMD, EXT)).toEqual(flags);
  expect(piAtStartFlags(undefined, EXT)).toEqual([]);
});

test('the extension is a file of this build, passed only while it is there', () => {
  expect(PI_AT_START_EXTENSION).toEndWith(join('src', 'harness', 'pi-at-start.ts'));
  expect(piAtStartExtension()).toBe(PI_AT_START_EXTENSION);
  expect(piAtStartExtension(join(tmpdir(), 'no-such-ward-extension.ts'))).toBeNull();
  // The adapter itself reaches for the real file: the seam's surface carries it.
  expect(piAdapter.startArgv({ nativeId: ID, atStart: CMD, args: [] })).toEqual([
    '--session-id',
    ID,
    '--extension',
    PI_AT_START_EXTENSION,
    '--ward-at-start',
    CMD,
  ]);
  expect(piAdapter.resumeArgv(ID, [], undefined, CMD)).toContain(PI_AT_START_EXTENSION);
});

test('the handle is the harness plus its native id, and reads back', () => {
  expect(piHandle(ID)).toBe(`pi:${ID}`);
  const table: ReadonlyArray<[string, string | null]> = [
    [`pi:${ID}`, ID],
    ['pi:run', 'run'],
    ['pi:', null], // a prefix with nothing after it names no run
    ['claude:abc', null], // another harness's handle is not this adapter's to read
    [ID, null], // a bare id says nothing about which harness minted it
  ];
  for (const [handle, expected] of table) {
    expect(piNativeId(handle), handle).toBe(expected);
  }
});

test('the session directory: per-cwd under the agent dir, its own name scheme', () => {
  // Every `/`, `\`, or `:` becomes a dash, wrapped in `--…--`; other
  // characters (dots, underscores) survive, unlike claude's munge.
  const table: ReadonlyArray<[string, string]> = [
    ['/home/ryan/w/ws', '--home-ryan-w-ws--'],
    ['/tmp/ward_test-1', '--tmp-ward_test-1--'],
    ['/a/b.c', '--a-b.c--'],
  ];
  for (const [cwd, name] of table) {
    expect(piSessionDirName(cwd), cwd).toBe(name);
  }
  // A relative cwd is resolved first: the address is the ABSOLUTE directory.
  expect(piSessionDirName('.')).toBe(piSessionDirName(process.cwd()));

  // PI_CODING_AGENT_DIR moves the agent dir; the per-cwd dir hangs under it.
  expect(piSessionDir('/w', { PI_CODING_AGENT_DIR: '/cfg/pi' })).toBe(
    join('/cfg/pi', 'sessions', piSessionDirName('/w')),
  );
  // PI_CODING_AGENT_SESSION_DIR replaces the WHOLE session dir — cwd drops out.
  expect(piSessionDir('/w', { PI_CODING_AGENT_SESSION_DIR: '/flat/sessions' })).toBe(
    '/flat/sessions',
  );
});

test('locate reports found and gone as distinct outcomes, with the path either way', () => {
  const dir = join(tmpdir(), `ward-pi-${process.pid}`);
  const cwd = join(dir, 'ws');
  const sessions = join(dir, 'cfg', 'sessions', piSessionDirName(cwd));
  mkdirSync(sessions, { recursive: true });
  const env = { PI_CODING_AGENT_DIR: join(dir, 'cfg') };

  const missing = locatePiRun(ID, cwd, env);
  expect(missing.outcome).toBe('gone');
  expect(missing.path).toBe(join(sessions, `*_${ID}.jsonl`));

  // pi names the file `<timestamp>_<id>.jsonl`; locate finds it by that suffix.
  const file = join(sessions, `2026-09-09T22-15-00-000Z_${ID}.jsonl`);
  writeFileSync(file, '{"type":"session"}\n');
  const found = locatePiRun(ID, cwd, env);
  expect(found).toEqual({ outcome: 'found', path: file });
  rmSync(dir, { recursive: true, force: true });
});

test('a history filed elsewhere in the agent dir is found when its header names the run', () => {
  // design/0109-pi-histories-elsewhere/: a run started with its own
  // --session-dir (a teammate launcher's `team-sessions/<key>/`, another
  // working directory's folder) is still the agent dir's, and its id names it.
  // Each row: where the files stand (path under the agent dir → header), and
  // what locate answers.
  const OTHER = '0192aaaa-0000-7000-8000-000000000000';
  const header = (id: string, cwd?: string) =>
    `${JSON.stringify({ type: 'session', version: 3, id, ...(cwd ? { cwd } : {}) })}\n`;
  const name = (id: string) => `2026-11-23T10-00-00-000Z_${id}.jsonl`;
  const table: ReadonlyArray<[string, Record<string, string>, string | null]> = [
    [
      'a teammate tree, two levels down',
      { [`team-sessions/k1/${name(ID)}`]: header(ID) },
      `team-sessions/k1/${name(ID)}`,
    ],
    ['a tree one level down', { [`helpers/${name(ID)}`]: header(ID) }, `helpers/${name(ID)}`],
    [
      'another working directory’s per-cwd folder',
      { [`sessions/--elsewhere--/${name(ID)}`]: header(ID) },
      `sessions/--elsewhere--/${name(ID)}`,
    ],
    [
      'a file named for the id whose header is another session: not the run',
      { [`team-sessions/k1/${name(ID)}`]: header(OTHER) },
      null,
    ],
    [
      'a file named for the id with no header: not the run',
      { [`team-sessions/k1/${name(ID)}`]: 'not json\n' },
      null,
    ],
    [
      'deeper than two levels: not looked for',
      { [`team-sessions/a/b/${name(ID)}`]: header(ID) },
      null,
    ],
    [
      'two copies: the one whose header names the recorded directory',
      {
        [`team-sessions/k1/${name(ID)}`]: header(ID, '/somewhere/else'),
        [`team-sessions/k2/${name(ID)}`]: header(ID, 'WS'),
      },
      `team-sessions/k2/${name(ID)}`,
    ],
    [
      'two copies neither of which names it: none — never a guess between copies',
      {
        [`team-sessions/k1/${name(ID)}`]: header(ID),
        [`team-sessions/k2/${name(ID)}`]: header(ID),
      },
      null,
    ],
  ];
  for (const [label, files, expected] of table) {
    const dir = join(tmpdir(), `ward-pi-elsewhere-${process.pid}`);
    const agentDir = join(dir, 'agent');
    const cwd = join(dir, 'ws');
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(agentDir, path, '..'), { recursive: true });
      writeFileSync(join(agentDir, path), content.replace('"WS"', JSON.stringify(cwd)));
    }
    const located = locatePiRun(ID, cwd, { PI_CODING_AGENT_DIR: agentDir });
    if (expected === null) {
      // Gone still names where pi itself would have filed it.
      expect(located, label).toEqual({
        outcome: 'gone',
        path: join(agentDir, 'sessions', piSessionDirName(cwd), `*_${ID}.jsonl`),
      });
    } else {
      expect(located, label).toEqual({ outcome: 'found', path: join(agentDir, expected) });
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the run’s own folder wins over a copy elsewhere, and a flat session dir falls back too', () => {
  const dir = join(tmpdir(), `ward-pi-order-${process.pid}`);
  const agentDir = join(dir, 'agent');
  const cwd = join(dir, 'ws');
  const file = `2026-11-23T10-00-00-000Z_${ID}.jsonl`;
  const head = `${JSON.stringify({ type: 'session', id: ID })}\n`;
  const own = join(agentDir, 'sessions', piSessionDirName(cwd));
  const team = join(agentDir, 'team-sessions', 'k1');
  for (const at of [own, team]) {
    mkdirSync(at, { recursive: true });
    writeFileSync(join(at, file), head);
  }
  expect(locatePiRun(ID, cwd, { PI_CODING_AGENT_DIR: agentDir }).path).toBe(join(own, file));
  // PI_CODING_AGENT_SESSION_DIR names a flat dir with nothing in it: the agent
  // dir's trees are still searched, and gone names the flat dir.
  const flat = join(dir, 'flat');
  const env = { PI_CODING_AGENT_DIR: agentDir, PI_CODING_AGENT_SESSION_DIR: flat };
  rmSync(own, { recursive: true, force: true });
  expect(locatePiRun(ID, cwd, env)).toEqual({ outcome: 'found', path: join(team, file) });
  rmSync(team, { recursive: true, force: true });
  expect(locatePiRun(ID, cwd, env)).toEqual({ outcome: 'gone', path: join(flat, `*_${ID}.jsonl`) });
  rmSync(dir, { recursive: true, force: true });
});

test('the command: WARD_PI_BIN, else agent.command, else `pi`', () => {
  expect(harnessCommand(piAdapter, undefined, {})).toEqual({ command: ['pi'], source: 'default' });
  expect(harnessCommand(piAdapter, ['npx', 'pi'], {})).toEqual({
    command: ['npx', 'pi'],
    source: 'configured',
  });
  // The override is the whole command, one program, and it wins over config.
  expect(harnessCommand(piAdapter, ['npx', 'pi'], { WARD_PI_BIN: '/opt/fake/pi' })).toEqual({
    command: ['/opt/fake/pi'],
    source: 'override',
  });
  // A claude override does not touch pi — each adapter has its own env seam.
  expect(harnessCommand(piAdapter, undefined, { WARD_CLAUDE_BIN: '/x' })).toEqual({
    command: ['pi'],
    source: 'default',
  });
  expect(DEFAULT_PI_COMMAND).toEqual(['pi']);
});
