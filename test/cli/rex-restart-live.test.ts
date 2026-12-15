// `ward session restart` on a run hosted in a REAL Rex server
// (design/0128-rex-host-restart/), through the CLI: an idle run is ended by
// its exit line and started again — the same conversation, in the same Rex
// window, in a new block the `resumed` event binds; a run that reports itself
// working, and one with a draft on its line, are refused and left exactly as
// they were; the sweep plans Rex-hosted runs beside tmux's. The run is a
// stand-in that draws Claude Code's input line and reports
// its state with OSC 7501, so no harness or credential is involved. Skipped
// where `rex` is not installed (CI); the private server is this file's own.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type SessionMutationShape,
  sessionMutationShape,
  sessionRestartAllShape,
  sessionRestartOneShape,
} from '../../src/cli/schema.ts';
import { claudeInputLine, mungeCwd } from '../../src/harness/claude.ts';
import { screenOf } from '../../src/host/rex.ts';
import { applyGitTestEnv, callWardEnv, makeTempDir, NO_GH, removeDir } from '../helpers.ts';
import { type PrivateRex, REX, startPrivateRex } from '../host/private-rex.ts';
import { preparedWorkspace } from '../prepared.ts';

setDefaultTimeout(60_000);

if (REX === null) console.warn('test/cli/rex-restart-live.test.ts: rex is not installed — skipped');

describe.skipIf(REX === null)('ward session restart, on a run hosted in Rex', () => {
  test('an idle run is started again: the same conversation, the same window, a new block', async () => {
    const run = await opened('idle one');
    const before = windowOf(run.block);

    const result = await ward(['session', 'restart', run.id, '--json']);
    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    const row = sessionRestartOneShape.parse(JSON.parse(result.stdout));
    expect(row).toMatchObject({
      step: 'restart',
      outcome: 'restarted',
      signal: 'program-status',
      idle: 'measured',
      window: { inPlace: true },
    });
    const block = row.window?.window ?? '';
    expect(block).not.toBe(run.block);
    // The same Rex window holds the new block, and only it.
    expect(windowOf(block)).toBe(before);
    expect(blocksBeside(block)).toEqual([block]);
    // The same conversation, resumed.
    expect(await startsSoon(run.id, 2)).toEqual([
      expect.stringContaining(`--session-id ${run.conversation}`),
      expect.stringContaining(`--resume ${run.conversation}`),
    ]);
    // The `resumed` event names Rex and binds the new block; the run reads live there.
    const shown = await show(run.id);
    expect(shown.events?.map((e) => [e.event, e.host, e.binding?.block])).toEqual([
      ['opened', 'rex', run.block],
      ['resumed', 'rex', block],
    ]);
    expect(shown.live).toMatchObject({ kind: 'rex', state: 'live', window: block });
    expect(typed()).toEqual([]);
  });

  test('a run that reports itself working is refused, typed nothing, and left as it was', async () => {
    const run = await opened('busy one');
    cue(`busy-${run.id}`);
    await screenSoon(run.block, (s) => s.includes('esc to interrupt'));
    await reportsSoon(run.id, 'working');

    const result = await ward(['session', 'restart', run.id]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('not restarted (busy): it reports itself working');
    expect(lineOf(run.block)).toBe('');
    expect(typed()).toEqual([]);
    expect((await show(run.id)).events?.map((e) => e.event)).toEqual(['opened']);
    expect(await startsSoon(run.id, 1)).toHaveLength(1);
  });

  test('a run with a draft on its line is refused, and the draft is still there', async () => {
    const run = await opened('draft one');
    rex(['send', '-b', run.block, '--', 'half a thought']);
    expect(await lineSoon(run.block, 'half a thought')).toBe('half a thought');

    const result = await ward(['session', 'restart', run.id]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('not restarted (draft)');
    expect(await lineSoon(run.block, 'half a thought')).toBe('half a thought');
    expect((await show(run.id)).events?.map((e) => e.event)).toEqual(['opened']);
    expect(await startsSoon(run.id, 1)).toHaveLength(1);
  });

  // design/0131-rex-host-restore-and-reboot/: the sweep covers Rex.
  test('the sweep plans Rex-hosted runs, each row naming its host', async () => {
    const run = await opened('swept');
    const result = await ward(['session', 'restart', '--all', '--json']);
    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    const plan = sessionRestartAllShape.parse(JSON.parse(result.stdout));
    expect(plan.sessions.find((s) => s.id === run.id)).toMatchObject({
      host: 'rex',
      step: 'restart',
      signal: 'program-status',
    });
    const text = await ward(['session', 'restart', '--all']);
    const line = text.stdout.split('\n').find((l) => l.includes(run.id));
    expect(line).toContain('restart');
    expect(line).toContain('rex: idle');
  });
});

// A task's close ends a Rex-hosted floor session working it by the same
// reading (design/0129-task-close-closes-floor-sessions/), and its printed
// `ward session resume ID` picks the conversation up in a successor.
describe.skipIf(REX === null)('ward task close, on a floor session hosted in Rex', () => {
  test('a working run refuses the close; once idle it is ended at its prompt, and picked up again', async () => {
    expect((await ward(['project', 'open', 'alpha'])).exitCode).toBe(0);
    await opened('the attending', ['--floor', '1']);
    const run = await opened('the work', ['--floor', '1', '--new-task', 'side-work']);
    cue(`busy-${run.id}`);
    await reportsSoon(run.id, 'working');

    const refused = await ward(['task', 'close', 'f1t1', '--outcome', 'abandoned']);
    expect(refused.stderr).toContain(`${run.id}: it reports itself working`);
    expect(refused.exitCode).toBe(1);
    expect((await show(run.id)).state).toBe('open');

    rmSync(join(dir, `busy-${run.id}`));
    await reportsSoon(run.id, 'idle');
    const closed = await ward(['task', 'close', 'f1t1', '--outcome', 'abandoned']);
    expect(closed.stderr).toBe('');
    expect(closed.exitCode).toBe(0);
    expect(closed.stdout).toContain(`${run.id}  ward session resume ${run.id}`);
    expect(typed().filter((line) => line.startsWith(`${run.id}: `))).toEqual([]);
    expect((await show(run.id)).state).toBe('closed');

    const resumed = await ward(['session', 'resume', run.id, '--detach', '--json']);
    expect(resumed.exitCode).toBe(0);
    const successor = sessionMutationShape.parse(JSON.parse(resumed.stdout));
    expect(successor).toMatchObject({ continues: run.id, floor: 1 });
    expect(successor.live).toMatchObject({ kind: 'rex', state: 'live' });
    expect(await startsSoon(successor.id, 1)).toEqual([
      expect.stringContaining(`--resume ${run.conversation}`),
    ]);
  });

  test('a draft on its line refuses the close, and the draft is still there', async () => {
    const run = await opened('drafted', ['--floor', '1', '--new-task', 'more-work']);
    rex(['send', '-b', run.block, '--', 'half a thought']);
    expect(await lineSoon(run.block, 'half a thought')).toBe('half a thought');

    const refused = await ward(['task', 'close', 'f1t2', '--outcome', 'abandoned']);
    expect(refused.stderr).toContain(`${run.id}: its input line holds a draft`);
    expect(refused.exitCode).toBe(1);
    expect(await lineSoon(run.block, 'half a thought')).toBe('half a thought');
    expect((await show(run.id)).state).toBe('open');
  });
});

// -- below the cases --------------------------------------------------------------

let server: PrivateRex | undefined;
let scratch: string;
let ws: string;
let dir: string;

const RULE = '─'.repeat(40);

/**
 * The stand-in: logs each start and each line it reads, draws Claude Code's
 * input line between two rules, reports idle with OSC 7501 — working, with
 * `· esc to interrupt` in its status, while `busy-<its session>` stands — and
 * exits 0 on `/exit`.
 */
const STAND_IN = `#!/bin/sh
D="$1"; shift
echo "$WARD_AGENT: $*" >> "$D/starts.log"
rule='${RULE}'
busy() { [ -e "$D/busy-$WARD_AGENT" ]; }
draw() {
  st='  stub status'
  if busy; then st='  stub status · esc to interrupt'; s=working; else s=idle; fi
  printf '\\033]7501;state=%s:app=stand-in\\033\\\\' "$s"
  printf '\\033[2J\\033[H%s\\n❯ \\n%s\\n%s\\n\\033[2;3H' "$rule" "$rule" "$st"
}
draw
( was=0; while :; do now=0; busy && now=1; [ "$now" != "$was" ] && { was=$now; draw; }; sleep 0.05; done ) &
loop=$!
while IFS= read -r line; do
  case "$line" in /exit|"/exit "*) kill $loop; exit 0 ;; esac
  echo "$WARD_AGENT: $line" >> "$D/typed.log"
  draw
done
`;

beforeAll(async () => {
  if (REX === null) return;
  applyGitTestEnv();
  server = await startPrivateRex();
  scratch = makeTempDir();
  ws = await preparedWorkspace(join(scratch, 'ws'));
  dir = join(scratch, 'run');
  mkdirSync(dir);
  writeFileSync(join(scratch, 'stand-in.sh'), STAND_IN);
  chmodSync(join(scratch, 'stand-in.sh'), 0o755);
  mkdirSync(join(scratch, 'config'));
  writeFileSync(
    join(scratch, 'config', 'config.md'),
    '---\ntype: ward-config\nagent:\n  host: rex\n' +
      `  command: [/bin/sh, ${join(scratch, 'stand-in.sh')}, ${dir}]\n` +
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

/** One call of Rex's CLI on the private server, as a human would make it. */
function rex(argv: string[]): string {
  const reply = server?.runner().run(argv);
  if (reply?.exitCode !== 0) throw new Error(`rex ${argv.join(' ')}: ${reply?.stderr}`);
  return reply.stdout;
}

interface Opened {
  readonly id: string;
  readonly block: string;
  readonly conversation: string;
}

/** A session opened detached in Rex (floor 0 unless `scope` says), with a history to resume from, at its prompt. */
async function opened(purpose: string, scope: string[] = []): Promise<Opened> {
  const result = await ward([
    'session',
    'open',
    ...scope,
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
  const block = doc.live?.window ?? '';
  await lineSoon(block, '');
  await reportsSoon(doc.id, 'idle');
  return { id: doc.id, block, conversation };
}

async function show(id: string): Promise<SessionMutationShape> {
  return sessionMutationShape.parse(
    JSON.parse((await ward(['session', 'show', id, '--json'])).stdout),
  );
}

async function reportsSoon(id: string, state: string): Promise<void> {
  for (let tries = 0; tries < 100; tries++) {
    if ((await show(id)).live?.program?.state === state) return;
    await Bun.sleep(50);
  }
  throw new Error(`session ${id} never reported ${state}`);
}

function screen(block: string): string {
  const rows = (JSON.parse(rex(['block', 'call', '-b', block, 'size'])) as { rows: number }).rows;
  return screenOf(rex(['capture', '-b', block]), rows);
}

function lineOf(block: string): string | null {
  return claudeInputLine(screen(block))?.text ?? null;
}

async function screenSoon(block: string, done: (screen: string) => boolean): Promise<void> {
  for (let i = 0; i < 100 && !done(screen(block)); i++) await Bun.sleep(50);
}

async function lineSoon(block: string, wanted: string): Promise<string | null> {
  for (let i = 0; i < 100 && lineOf(block) !== wanted; i++) await Bun.sleep(50);
  return lineOf(block);
}

/** The Rex window that holds a block. */
function windowOf(block: string): string {
  return (
    JSON.parse(rex(['block', 'inspect', block, '--json'])) as { block: { window_id: string } }
  ).block.window_id;
}

/** The blocks of the Rex window that holds `block`. */
function blocksBeside(block: string): string[] {
  const inspected = JSON.parse(rex(['block', 'inspect', block, '--json'])) as {
    session_id: string;
    block: { window_id: string };
  };
  const window = inspected.block.window_id;
  const listed = JSON.parse(rex(['window', 'ls', '--session', inspected.session_id, '--json'])) as {
    windows: { window_id: string; layers: { blocks: { block_id: string }[] }[] }[];
  };
  return (
    listed.windows
      .find((w) => w.window_id === window)
      ?.layers.flatMap((layer) => layer.blocks.map((b) => b.block_id)) ?? []
  );
}

function logLines(file: string): string[] {
  try {
    return readFileSync(join(dir, file), 'utf8')
      .split('\n')
      .filter((line) => line !== '');
  } catch {
    return [];
  }
}

const typed = () => logLines('typed.log');

async function startsSoon(id: string, count: number, ms = 10_000): Promise<string[]> {
  const starts = () => logLines('starts.log').filter((line) => line.startsWith(`${id}: `));
  for (let waited = 0; waited < ms && starts().length < count; waited += 100) {
    await Bun.sleep(100);
  }
  return starts();
}

function cue(name: string): void {
  writeFileSync(join(dir, name), '');
}
