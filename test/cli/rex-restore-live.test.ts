// What a restart of a REAL Rex server leaves, and what Ward does with it
// (design/0131-rex-host-restore-and-reboot/), through the CLI on a private
// server: Rex brings a reporting run back by itself and `ward session resume`
// adopts it, starting nothing; a run that never reported comes back as Rex's
// idle shell, which the resume closes once the run stands again; a program
// someone started in such a shell is reported by doctor and never ended; both
// sweeps plan Rex rows; an adopted run restarts as any run; and after a second
// server restart `resume --all --go` adopts and resumes in one pass. The runs
// are a stand-in compiled into a binary named `claude`
// (test/host/resuming-stand-in.ts), so no harness or credential is involved.
// Skipped where `rex` is not installed (CI); the private server is this file's.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type SessionMutationShape,
  sessionMutationShape,
  sessionRestartAllShape,
  sessionRestartOneShape,
  sessionResumeAllShape,
} from '../../src/cli/schema.ts';
import { mungeCwd } from '../../src/harness/claude.ts';
import { applyGitTestEnv, callWardEnv, makeTempDir, NO_GH, removeDir } from '../helpers.ts';
import { type PrivateRex, REX, startPrivateRex } from '../host/private-rex.ts';
import { preparedWorkspace } from '../prepared.ts';

setDefaultTimeout(120_000);

if (REX === null) console.warn('test/cli/rex-restore-live.test.ts: rex is not installed — skipped');

describe.skipIf(REX === null)('after the Rex server restarts', () => {
  test('adopt, clear, report — then the sweeps, a restart of an adopted run, and --go', async () => {
    // Three runs: one that reports how to resume it, two that never do.
    const kept = await opened('kept');
    quiet(true);
    const shell = await opened('left a shell');
    const used = await opened('used shell');
    quiet(false);
    expect(trusted(kept.block)).toBe(true);
    expect(trusted(shell.block)).toBe(false);

    await server?.restart();
    // Rex brought the reporting run back as a job of its login shell, with
    // its conversation on its command line: read live, not yet adopted.
    expect((await liveSoon(kept.id, (l) => l?.restored === 'run')).live).toMatchObject({
      kind: 'rex',
      state: 'live',
      restored: 'run',
      window: kept.block,
    });
    expect(await startsSoon(kept.id, 2)).toEqual([
      expect.stringContaining(`--session-id ${kept.conversation}`),
      expect.stringContaining(`--resume ${kept.conversation}`),
    ]);
    await liveSoon(shell.id, (l) => l?.restored === 'shell');
    // Someone starts a program in the other shell: not Ward's.
    await liveSoon(used.id, (l) => l?.restored === 'shell');
    rex(['send', '-b', used.block, '--', 'sleep 600']);
    rex(['send-key', '-b', used.block, 'enter']);
    await liveSoon(used.id, (l) => l?.restored === 'foreign');

    // The plans: one row per Rex run, with its host; nothing written.
    const head = git(['rev-parse', 'HEAD']);
    const plan = sessionResumeAllShape.parse(
      json(await ward(['session', 'resume', '--all', '--json'])),
    );
    expect(rows(plan.sessions)).toEqual([
      [kept.id, 'rex', 'adopt'],
      [shell.id, 'rex', 'resume'],
      [used.id, 'rex', 'resume'],
    ]);
    expect(plan.summary).toMatchObject({ adopt: 1, resume: 2 });
    const sweep = sessionRestartAllShape.parse(
      json(await ward(['session', 'restart', '--all', '--json'])),
    );
    expect(sweep.sessions.map((s) => [s.id, s.host, s.step])).toEqual([
      [kept.id, 'rex', 'restart'],
      [shell.id, 'rex', 'not-running'],
      [used.id, 'rex', 'not-running'],
    ]);
    expect(sweep.sessions[0]?.detail).toContain('the restart adopts it first');

    // Doctor: the run not yet adopted, the shell, and the stranger, each with
    // the plain command that settles it; it ends nothing.
    const findings = (json(await ward(['doctor', '--json'])) as { workspace: Finding[] }).workspace;
    const about = (id: string) =>
      findings.filter((f) => f.check === 'rex windows' && f.message.includes(id));
    expect(about(kept.id).map((f) => f.severity)).toContain('info');
    expect(
      about(kept.id)
        .map((f) => f.message)
        .join('\n'),
    ).toContain(`starting nothing: ward session resume ${kept.id}`);
    expect(
      about(shell.id)
        .map((f) => f.message)
        .join('\n'),
    ).toContain(
      `left an idle shell where the run was — start it again (which closes that shell): ward session resume ${shell.id} --detach`,
    );
    const stranger = about(used.id).find((f) => f.severity === 'warn');
    expect(stranger?.message).toContain(`is not session ${used.id}'s run`);
    expect(stranger?.message).toMatch(
      /end it: .+ -S unix:\S+ window close --session session:\S+ window:\S+;/,
    );
    expect(git(['rev-parse', 'HEAD'])).toBe(head);

    // Resume adopts the run Rex brought back: one event, nothing started.
    const adopted = await ward(['session', 'resume', kept.id]);
    expect(adopted.stderr).toBe('');
    expect(adopted.stdout).toContain(`adopted session ${kept.id}`);
    expect(adopted.stdout).toContain('nothing was started');
    const shown = await show(kept.id);
    const who = JSON.parse(rex(['whoami', '--json'])) as { host_id: string; instance_id: string };
    expect(shown.events?.map((e) => [e.event, e.by, e.binding?.instanceId])).toEqual([
      ['opened', undefined, kept.instance],
      ['resumed', 'host', who.instance_id],
    ]);
    expect(shown.live).toMatchObject({ kind: 'rex', state: 'live', window: kept.block });
    expect(shown.live?.restored).toBeUndefined();
    expect(shown.live?.program).toMatchObject({ state: 'idle' });
    expect(await startsSoon(kept.id, 2)).toHaveLength(2);
    // A second resume finds it running: never a second run.
    const again = await ward(['session', 'resume', kept.id]);
    expect(again.exitCode).toBe(1);
    expect(again.stderr).toContain('is still running in rex');

    // Resume over Rex's idle shell places the run again, then closes the shell.
    const replaced = await ward(['session', 'resume', shell.id, '--detach', '--json']);
    expect(replaced.stderr).toBe('');
    expect(replaced.exitCode).toBe(0);
    const placed = sessionMutationShape.parse(json(replaced));
    expect(placed.live?.window).not.toBe(shell.block);
    expect(blockStands(shell.block)).toBe(false);
    // Over the program someone started, the run is placed afresh and the
    // stranger left standing.
    const beside = await ward(['session', 'resume', used.id, '--detach', '--json']);
    expect(beside.exitCode).toBe(0);
    const usedNow = sessionMutationShape.parse(json(beside)).live?.window ?? '';
    expect(blockStands(used.block)).toBe(true);

    // The adopted run restarts as any run: same conversation, a new block.
    const restarted = await ward(['session', 'restart', kept.id, '--json']);
    expect(restarted.stderr).toBe('');
    const row = sessionRestartOneShape.parse(json(restarted));
    expect(row).toMatchObject({ host: 'rex', outcome: 'restarted', window: { inPlace: true } });
    expect(row.window?.window).not.toBe(kept.block);
    expect((await startsSoon(kept.id, 3)).at(-1)).toContain(`--resume ${kept.conversation}`);

    // A second restart of the server, every run now reporting: the sweep
    // adopts each run Rex brought back, starting none.
    const now = [
      [kept.id, row.window?.window ?? ''],
      [shell.id, placed.live?.window ?? ''],
      [used.id, usedNow],
    ] as const;
    for (const [id, block] of now) {
      await reportsSoon(id);
      expect(await trustedSoon(block)).toBe(true);
    }
    const startsBefore = await Promise.all(now.map(([id]) => startsSoon(id, 0)));
    await server?.restart();
    for (const [id] of now) await liveSoon(id, (l) => l?.restored === 'run');
    const go = sessionResumeAllShape.parse(
      json(await ward(['session', 'resume', '--all', '--go', '--json'])),
    );
    expect(go.sessions.map((s) => [s.id, s.host, s.step, s.outcome])).toEqual(
      now.map(([id]) => [id, 'rex', 'adopt', 'adopted']),
    );
    expect(go.summary).toMatchObject({ adopt: 3, adopted: 3, resumed: 0 });
    // Rex started each once more; Ward started none.
    const startsAfter = await Promise.all(
      now.map(([id], i) => startsSoon(id, (startsBefore[i]?.length ?? 0) + 1)),
    );
    expect(startsAfter.map((s, i) => s.length - (startsBefore[i]?.length ?? 0))).toEqual([1, 1, 1]);
    expect((await show(kept.id)).events?.at(-1)).toMatchObject({ event: 'resumed', by: 'host' });

    for (const id of [kept.id, shell.id, used.id]) {
      expect((await ward(['session', 'close', id])).exitCode).toBe(0);
    }
  });

  // A task's close (design 0129) ends a floor session working it that Rex
  // brought back, as any idle run: its exit line typed, its window ended,
  // and no adoption recorded, since the close is the record.
  test("a task's close ends the run Rex brought back of a session working it", async () => {
    expect((await ward(['project', 'open', 'alpha'])).exitCode).toBe(0);
    const working = await opened('the work', ['--floor', '1', '--new-task', 'side-work']);
    expect(await trustedSoon(working.block)).toBe(true);
    await server?.restart();
    await liveSoon(working.id, (l) => l?.restored === 'run');
    await reportsSoon(working.id);

    const closed = await ward(['task', 'close', 'f1t1', '--outcome', 'abandoned']);
    expect(closed.stderr).toBe('');
    expect(closed.exitCode).toBe(0);
    expect(blockStands(working.block)).toBe(false);
    const shown = await show(working.id);
    expect(shown.state).toBe('closed');
    expect(shown.events?.some((e) => e.by === 'host')).toBe(false);
    // Started by Ward once and by Rex once; the close started nothing.
    expect(await startsSoon(working.id, 2)).toHaveLength(2);
  });
});

// -- below the case ---------------------------------------------------------------

let server: PrivateRex | undefined;
let scratch: string;
let ws: string;
/** Where the stand-in logs and looks for `quiet`: beside its own binary. */
let logs: string;

interface Finding {
  readonly check: string;
  readonly severity: string;
  readonly message: string;
}

interface Opened {
  readonly id: string;
  readonly block: string;
  readonly conversation: string;
  readonly instance: string;
}

beforeAll(async () => {
  if (REX === null) return;
  applyGitTestEnv();
  scratch = makeTempDir();
  // The stand-in, as a binary named claude on the server's PATH: Rex starts
  // a restored program by its bare name through the login shell.
  const bin = join(scratch, 'bin');
  mkdirSync(bin);
  logs = bin;
  const built = Bun.spawnSync(
    [
      process.execPath,
      'build',
      '--compile',
      join(import.meta.dir, '..', 'host', 'resuming-stand-in.ts'),
      '--outfile',
      join(bin, 'claude'),
    ],
    { stdout: 'ignore', stderr: 'pipe' },
  );
  if (built.exitCode !== 0) throw new Error(`stand-in did not build: ${built.stderr.toString()}`);
  server = await startPrivateRex({ path: [bin] });
  ws = await preparedWorkspace(join(scratch, 'ws'));
  mkdirSync(join(scratch, 'config'));
  writeFileSync(
    join(scratch, 'config', 'config.md'),
    '---\ntype: ward-config\nagent:\n  host: rex\n' +
      `  command: [${join(bin, 'claude')}]\n` +
      'whoami:\n  atStart: false\n---\n',
  );
});

afterAll(async () => {
  await server?.stop();
  if (scratch !== undefined) removeDir(scratch);
});

function ward(argv: string[]) {
  return callWardEnv(argv, ws, {
    NO_COLOR: '1',
    WARD_GH: NO_GH,
    WARD_CONFIG_DIR: join(scratch, 'config'),
    WARD_STATE_DIR: join(scratch, 'state'),
    CLAUDE_CONFIG_DIR: join(scratch, 'claude'),
    WARD_REX_BIN: REX ?? 'rex',
    WARD_REX_SERVER: server?.address ?? '',
  });
}

function json(result: { stdout: string; stderr: string; exitCode: number | null }): unknown {
  if (result.stdout === '')
    throw new Error(`no document (exit ${result.exitCode}): ${result.stderr}`);
  return JSON.parse(result.stdout);
}

function git(argv: string[]): string {
  return Bun.spawnSync(['git', ...argv], { cwd: ws, env: process.env })
    .stdout.toString()
    .trim();
}

/** One call of Rex's CLI on the private server, as a human would make it. */
function rex(argv: string[]): string {
  const reply = server?.runner().run(argv);
  if (reply?.exitCode !== 0) throw new Error(`rex ${argv.join(' ')}: ${reply?.stderr}`);
  return reply.stdout;
}

function blockStands(block: string): boolean {
  return server?.runner().run(['block', 'inspect', block, '--json']).exitCode === 0;
}

async function trustedSoon(block: string): Promise<boolean> {
  for (let tries = 0; tries < 50 && !trusted(block); tries++) await Bun.sleep(100);
  return trusted(block);
}

/** Whether Rex holds a trusted resume record for the block's program. */
function trusted(block: string): boolean {
  const records = (
    JSON.parse(rex(['block', 'call', '-b', block, 'program_resume_records'])) as {
      records: { trusted?: boolean; chosen?: boolean }[];
    }
  ).records;
  return records.some((r) => r.trusted === true && r.chosen === true);
}

/** Whether the next runs started report how to resume them. */
function quiet(on: boolean): void {
  if (on) writeFileSync(join(logs, 'quiet'), '');
  else rmSync(join(logs, 'quiet'), { force: true });
}

/** A floor-0 session opened detached in Rex, with a history to resume, at its prompt, reporting. */
async function opened(purpose: string, extra: string[] = []): Promise<Opened> {
  const result = await ward([
    'session',
    'open',
    ...extra,
    '--detach',
    '--purpose',
    purpose,
    '--json',
  ]);
  expect(result.stderr).toBe('');
  expect(result.exitCode).toBe(0);
  const doc = sessionMutationShape.parse(JSON.parse(result.stdout));
  const conversation = (doc.handle ?? '').replace(/^claude:/, '');
  const history = join(scratch, 'claude', 'projects', mungeCwd(ws));
  mkdirSync(history, { recursive: true });
  writeFileSync(join(history, `${conversation}.jsonl`), '{"type":"user"}\n');
  await startsSoon(doc.id, 1);
  await reportsSoon(doc.id);
  // Its resume record, when it reports one, lands with its first screen.
  await Bun.sleep(500);
  return {
    id: doc.id,
    block: doc.live?.window ?? '',
    conversation,
    instance: doc.events?.[0]?.binding?.instanceId ?? '',
  };
}

async function show(id: string): Promise<SessionMutationShape> {
  return sessionMutationShape.parse(json(await ward(['session', 'show', id, '--json'])));
}

async function reportsSoon(id: string): Promise<void> {
  for (let tries = 0; tries < 200; tries++) {
    if ((await show(id)).live?.program?.state === 'idle') return;
    await Bun.sleep(100);
  }
  throw new Error(`session ${id} never reported idle`);
}

async function liveSoon(
  id: string,
  done: (live: SessionMutationShape['live']) => boolean,
): Promise<SessionMutationShape> {
  for (let tries = 0; tries < 200; tries++) {
    const shown = await show(id);
    if (done(shown.live)) return shown;
    await Bun.sleep(100);
  }
  throw new Error(`session ${id} never read as wanted: ${JSON.stringify((await show(id)).live)}`);
}

function rows(sessions: readonly { id: string; host?: string | undefined; step: string }[]) {
  return sessions.map((s) => [s.id, s.host, s.step]);
}

async function startsSoon(id: string, count: number, ms = 15_000): Promise<string[]> {
  const starts = () => {
    try {
      return readFileSync(join(logs, 'starts.log'), 'utf8')
        .split('\n')
        .filter((line) => line.includes(` ${id}: `));
    } catch {
      return [];
    }
  };
  for (let waited = 0; waited < ms && starts().length < count; waited += 100) {
    await Bun.sleep(100);
  }
  return starts();
}
