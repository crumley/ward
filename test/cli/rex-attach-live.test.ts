// Attach and observe on a REAL Rex server (design/0132-rex-host-attach-and-observe/),
// through the CLI on a private server, which no Rex app is connected to: attach
// makes the run's tab its group's current one and says where it is, with no app
// to ask, under `--json` too, and records no `attached`; asked from inside a Rex
// terminal it does the same; observe prints the run's screen once and records
// nothing; after the server restarts, attach adopts the run Rex brought back,
// starting nothing; and once that run has exited, attach starts it again from
// the record, closing the shell Rex left. The runs are the stand-in compiled
// into a binary named `claude` (test/host/resuming-stand-in.ts), so no harness
// or credential is involved. Skipped where `rex` is not installed (CI); the
// private server is this file's own.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type SessionMutationShape,
  sessionAttachShape,
  sessionMutationShape,
} from '../../src/cli/schema.ts';
import { mungeCwd } from '../../src/harness/claude.ts';
import { applyGitTestEnv, callWardEnv, makeTempDir, NO_GH, removeDir } from '../helpers.ts';
import { type PrivateRex, REX, startPrivateRex } from '../host/private-rex.ts';
import { preparedWorkspace } from '../prepared.ts';

setDefaultTimeout(120_000);

if (REX === null) console.warn('test/cli/rex-attach-live.test.ts: rex is not installed — skipped');

describe.skipIf(REX === null)('attach and observe a session hosted in Rex', () => {
  test('bring forward, read, adopt after a restart, re-create after an exit', async () => {
    const kept = await opened('kept');
    const other = await opened('other');
    const group = groupOf(kept.block);
    // The second run was placed without focus: the first tab is still current.
    expect(current(group)).toBe(tabOf(kept.block));

    const attached = await ward(['session', 'attach', other.id, '--json']);
    expect(attached.stderr).toBe('');
    expect(attached.exitCode).toBe(0);
    const doc = sessionAttachShape.parse(JSON.parse(attached.stdout));
    expect(doc).toEqual({
      id: other.id,
      host: 'rex',
      recreated: false,
      adopted: false,
      shown: false,
      notShown: 'no-app',
      reason: 'no Rex app is connected to the server',
      where: {
        server: server?.address,
        group: '🔧 ws-f0-workspace',
        groupId: group,
        tab: expect.any(String),
        tabId: tabOf(other.block),
        window: other.block,
      },
      live: expect.objectContaining({ kind: 'rex', state: 'live', window: other.block }),
    });
    // The tab is its group's current one now, and nothing claims a human joined.
    expect(current(group)).toBe(tabOf(other.block));
    expect(events(await show(other.id))).toEqual(['opened']);

    // From inside a Rex terminal of this server (its block in REX_BLOCK), the
    // same: no app shows that terminal either.
    const inside = await ward(['session', 'attach', kept.id], { REX_BLOCK: other.block });
    expect(inside.stderr).toBe('');
    expect(inside.exitCode).toBe(0);
    expect(inside.stdout).toContain(`session ${kept.id} runs in Rex: session '🔧 ws-f0-workspace'`);
    expect(inside.stdout).toContain('nothing was brought to the front: no Rex app is connected');
    expect(current(group)).toBe(tabOf(kept.block));

    const observed = await ward(['session', 'observe', kept.id]);
    expect(observed.exitCode).toBe(0);
    expect(observed.stderr).toContain(`session ${kept.id}'s screen now, in Rex session`);
    expect(observed.stderr).toContain('Rex has no read-only view');
    expect(observed.stdout).toContain('stub status');
    expect(events(await show(kept.id))).toEqual(['opened']);

    // --json reports only an attach that brings a run forward in an app.
    const foreground = await ward([
      'session',
      'open',
      '--purpose',
      'here',
      '--handle',
      'claude:00000000-0000-4000-8000-000000000001',
      '--json',
    ]);
    expect(foreground.exitCode).toBe(0);
    const fid = sessionMutationShape.parse(JSON.parse(foreground.stdout)).id;
    const refused = await ward(['session', 'attach', fid, '--json']);
    expect(refused.stdout).toBe('');
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('--json reports an attach that brings a run forward');

    // Rex brings the reporting run back after its restart; attach adopts it,
    // starting nothing of its own.
    await server?.restart();
    await liveSoon(kept.id, (l) => l?.restored === 'run');
    expect(await startsSoon(kept.id, 2)).toHaveLength(2);
    const adopted = await ward(['session', 'attach', kept.id, '--json']);
    expect(adopted.stderr).toBe('');
    expect(adopted.exitCode).toBe(0);
    expect(sessionAttachShape.parse(JSON.parse(adopted.stdout))).toMatchObject({
      adopted: true,
      recreated: false,
      shown: false,
      where: { window: kept.block },
    });
    expect(events(await show(kept.id))).toEqual(['opened', 'resumed']);
    await Bun.sleep(500);
    expect(await startsSoon(kept.id, 3, 0)).toHaveLength(2);

    // The adopted run exits: Rex's shell stands in its block again, and attach
    // starts the conversation again from the record, closing that shell.
    rex(['send', '-b', kept.block, '--', '/exit']);
    rex(['send-key', '-b', kept.block, 'enter']);
    await liveSoon(kept.id, (l) => l?.state !== 'live');
    const again = await ward(['session', 'attach', kept.id]);
    expect(again.exitCode).toBe(0);
    expect(again.stdout).toContain(`re-created session ${kept.id} from its record`);
    expect(again.stdout).toContain('nothing was brought to the front');
    const starts = await startsSoon(kept.id, 3);
    expect(starts.at(-1)).toContain(`--resume ${kept.conversation}`);
    const now = await show(kept.id);
    expect(now.live).toMatchObject({ state: 'live' });
    expect(now.live?.window).not.toBe(kept.block);
    expect(blockStands(kept.block)).toBe(false);

    for (const id of [kept.id, other.id, fid]) {
      expect((await ward(['session', 'close', id])).exitCode).toBe(0);
    }
  });
});

// -- below the case ---------------------------------------------------------------

interface Opened {
  readonly id: string;
  readonly block: string;
  readonly conversation: string;
}

let server: PrivateRex | undefined;
let scratch: string;
let ws: string;
let logs: string;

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

function ward(argv: string[], extra: Record<string, string> = {}) {
  return callWardEnv(argv, ws, {
    NO_COLOR: '1',
    WARD_GH: NO_GH,
    WARD_CONFIG_DIR: join(scratch, 'config'),
    WARD_STATE_DIR: join(scratch, 'state'),
    CLAUDE_CONFIG_DIR: join(scratch, 'claude'),
    WARD_REX_BIN: REX ?? 'rex',
    WARD_REX_SERVER: server?.address ?? '',
    ...extra,
  });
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

function groupOf(block: string): string {
  return (JSON.parse(rex(['block', 'inspect', block, '--json'])) as { session_id: string })
    .session_id;
}

function tabOf(block: string): string {
  return (
    JSON.parse(rex(['block', 'inspect', block, '--json'])) as { block: { window_id: string } }
  ).block.window_id;
}

/** The tab a Rex session shows first — what every app showing it follows. */
function current(group: string): string {
  return (JSON.parse(rex(['session', 'inspect', group, '--json'])) as { active_window_id: string })
    .active_window_id;
}

function events(shown: SessionMutationShape): string[] {
  return (shown.events ?? []).map((event) => event.event);
}

/** A floor-0 session opened detached in Rex, with a history to resume, at its prompt, reporting. */
async function opened(purpose: string): Promise<Opened> {
  const result = await ward(['session', 'open', '--detach', '--purpose', purpose, '--json']);
  expect(result.stderr).toBe('');
  expect(result.exitCode).toBe(0);
  const doc = sessionMutationShape.parse(JSON.parse(result.stdout));
  const conversation = (doc.handle ?? '').replace(/^claude:/, '');
  const history = join(scratch, 'claude', 'projects', mungeCwd(ws));
  mkdirSync(history, { recursive: true });
  writeFileSync(join(history, `${conversation}.jsonl`), '{"type":"user"}\n');
  await startsSoon(doc.id, 1);
  await liveSoon(doc.id, (l) => l?.program?.state === 'idle');
  // Its resume record, when it reports one, lands with its first screen.
  await Bun.sleep(500);
  return { id: doc.id, block: doc.live?.window ?? '', conversation };
}

async function show(id: string): Promise<SessionMutationShape> {
  const result = await ward(['session', 'show', id, '--json']);
  if (result.stdout === '') throw new Error(`no document: ${result.stderr}`);
  return sessionMutationShape.parse(JSON.parse(result.stdout));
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
