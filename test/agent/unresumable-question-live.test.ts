// The question a human at a terminal is asked when the session they resume
// has no history on the machine it ran on
// (design/0123-bare-rooms-and-replacing-unresumable/, ward #177): the refusal
// first, whole, then "close it and open a fresh session in its place?",
// defaulting to no. Whether Ward asks is decided by `unresumableDecision`
// (test/cli/session-exit.test.ts); what this file proves is the asking itself,
// which needs a real pseudo-terminal on both ends: Enter keeps the session and
// the refusal's exit, and `y` replaces it — on a resume in the foreground, and
// on an attach (what `wsa` runs), whose successor is hosted on a private tmux
// server and joined at once.
import { afterAll, afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSessions } from '../../src/workspace/sessions.ts';
import { applyGitTestEnv, GIT_ENV, makeTempDir, removeDir, writeFakeClaude } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

// Declared above the cases, which read them as they are defined.
setDefaultTimeout(30_000);
const TMUX = Bun.which('tmux');
const SOCKET = `ward-unresumable-${process.pid}`;

test('Enter takes the default: the session stays open and the refusal stands', async () => {
  const client = resume('workspace-1@test');
  await promptSoon(client, '[y/N]');
  expect(client.output()).toContain('no harness history on test');
  client.proc.terminal?.write('\r');
  expect(await client.proc.exited).toBe(1);
  expect(client.output()).toContain('session workspace-1@test stays open');
  const sessions = await readSessions(ws, '');
  expect(sessions.map((record) => [record.id, record.state])).toEqual([
    ['workspace-1@test', 'open'],
  ]);
});

test('y closes it and opens a fresh session at its scope, whose run starts here', async () => {
  const client = resume('workspace-1@test');
  await promptSoon(client, '[y/N]');
  client.proc.terminal?.write('y\r');
  // The successor's run is the stub, which exits at once: the exit question
  // follows it, and is answered no, so the successor stays open.
  await promptSoon(client, 'Close session workspace-2@test?');
  client.proc.terminal?.write('n\r');
  expect(await client.proc.exited).toBe(0);
  expect(client.output()).toContain('closed session workspace-1@test');
  expect(client.output()).toContain('opened session workspace-2@test');
  const states = (await readSessions(ws, '')).map((record) => [record.id, record.state]);
  expect(states.sort()).toEqual([
    ['workspace-1@test', 'closed'],
    ['workspace-2@test', 'open'],
  ]);
});

test.skipIf(TMUX === null)(
  'attach: y replaces a floor attending and joins its successor',
  async () => {
    // A floor attending hosted on the private server whose run (a stub that
    // stays a moment, then exits cleanly) left no transcript: its window is
    // gone, so attach would resume it, and finds nothing to resume.
    const hosted = { ...env, WARD_CLAUDE_BIN: staying() };
    expect(cli(['project', 'open', 'alpha'], hosted).exitCode).toBe(0);
    expect(cli(['session', 'open', '--floor', '1', '--detach'], hosted).exitCode).toBe(0);
    await goneSoon('f1-1@test', hosted);

    const client = run(['session', 'attach', 'f1-1@test'], hosted);
    await promptSoon(client, '[y/N]');
    expect(client.output()).toContain("still floor 1's attending");
    client.proc.terminal?.write('y\r');
    // The successor's window is joined, and its run's clean exit closes it,
    // which hands the terminal back.
    expect(await client.proc.exited).toBe(0);
    expect(client.output()).toContain('closed session f1-1@test');
    expect(client.output()).toContain('opened session f1-2@test');
    expect(client.output()).toContain('attaching: session f1-2@test');
    const states = (await readSessions(ws, 'projects/1-alpha')).map((record) => [
      record.id,
      record.state,
    ]);
    expect(states.sort()).toEqual([
      ['f1-1@test', 'closed'],
      ['f1-2@test', 'open'],
    ]);
  },
);

// -- scaffolding ------------------------------------------------------------

interface Client {
  readonly proc: Bun.Subprocess;
  readonly output: () => string;
}

let scratch: string | undefined;
let ws: string;
let env: Record<string, string>;
let caseId = 0;
const clients: Client[] = [];
const cliPath = new URL('../../src/cli/index.ts', import.meta.url).pathname;

/** `ward session resume ID` at a real pseudo-terminal, as a human types it. */
function resume(id: string): Client {
  return run(['session', 'resume', id], env);
}

/** Any ward verb at a real pseudo-terminal. */
function run(argv: string[], withEnv: Record<string, string>): Client {
  let out = '';
  const decoder = new TextDecoder();
  const proc = Bun.spawn(['bun', cliPath, ...argv], {
    cwd: ws,
    env: withEnv,
    terminal: {
      cols: 200,
      rows: 50,
      data(_terminal, bytes) {
        out += decoder.decode(bytes);
      },
    },
  });
  const client = { proc, output: () => out };
  clients.push(client);
  return client;
}

/** Wait until the client has been shown `text`, or fail naming what it was shown. */
async function promptSoon(client: Client, text: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!client.output().includes(text)) {
    if (Date.now() > deadline || client.proc.exitCode !== null) {
      throw new Error(`never shown ${JSON.stringify(text)}; shown:\n${client.output()}`);
    }
    await Bun.sleep(50);
  }
}

/** A ward verb with no terminal. */
function cli(argv: string[], withEnv: Record<string, string>): { exitCode: number } {
  return Bun.spawnSync(['bun', cliPath, ...argv], { cwd: ws, env: withEnv });
}

/** A stub harness that stays a moment, so its window is seen, then exits cleanly. */
function staying(): string {
  const path = join(scratch ?? '', `staying-${caseId}`);
  writeFileSync(path, '#!/bin/sh\nsleep 1\n');
  chmodSync(path, 0o755);
  return path;
}

/** Wait until the session's hosted run has gone (its clean exit closed its window). */
async function goneSoon(id: string, withEnv: Record<string, string>): Promise<void> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const shown = Bun.spawnSync(['bun', cliPath, 'session', 'show', id], { cwd: ws, env: withEnv });
    if (shown.stdout.toString().includes('not running')) return;
    if (Date.now() > deadline) throw new Error(`${id} never went:\n${shown.stdout}`);
    await Bun.sleep(200);
  }
}

beforeEach(async () => {
  applyGitTestEnv();
  caseId += 1;
  scratch ??= makeTempDir();
  ws = join(scratch, `ws-${caseId}`);
  await preparedWorkspace(ws);
  const stub = writeFakeClaude(scratch, `claude-${caseId}`, {
    logFile: join(scratch, `runs-${caseId}.jsonl`),
  });
  env = {
    ...(process.env as Record<string, string>),
    ...GIT_ENV,
    NO_COLOR: '1',
    TERM: 'xterm-256color',
    WARD_CLAUDE_BIN: stub,
    WARD_MACHINE: 'test',
    CLAUDE_CONFIG_DIR: join(scratch, `claude-home-${caseId}`),
    WARD_CONFIG_DIR: join(scratch, `config-${caseId}`),
    // A private server, reading no human's tmux configuration.
    WARD_TMUX_SOCKET: SOCKET,
    HOME: scratch,
    XDG_CONFIG_HOME: join(scratch, '.config'),
  };
  delete env.WARD_AGENT;
  delete env.TMUX;
  // A coordinator whose stub run wrote no transcript: nothing to resume.
  const opened = Bun.spawnSync(
    ['bun', cliPath, 'session', 'open', '--purpose', 'coordinator', '--on-exit', 'keep'],
    { cwd: ws, env },
  );
  expect(opened.exitCode).toBe(0);
});

afterEach(() => {
  for (const client of clients.splice(0)) {
    if (client.proc.exitCode === null) client.proc.kill();
    client.proc.terminal?.close();
  }
  if (TMUX !== null) Bun.spawnSync([TMUX, '-L', SOCKET, 'kill-server']);
});

afterAll(() => {
  if (scratch !== undefined) removeDir(scratch);
});
