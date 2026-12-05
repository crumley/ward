// The at-start extension in the REAL pi (design/0108-pi-start-statement/):
// that pi loads it from the path Ward passes, that the statement reaches the
// model, that a resume with nothing changed adds no second copy, and that a
// path that is not there stops pi — the reason Ward passes the path only
// while the file is there. pi runs in print mode against a scratch agent
// directory whose one provider is a local stand-in for the API, so no
// credential is read and no request leaves the machine. Skipped where pi is
// not installed (CI installs none); src/harness/pi-at-start.ts's own logic is
// covered without it by test/agent/pi-at-start.test.ts.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { atStartCommandFor } from '../../src/agent/at-start.ts';
import { PI_AT_START_EXTENSION } from '../../src/harness/pi.ts';

const pi = Bun.which('pi');
const node = Bun.which('node');
const real = pi !== null && node !== null;
const ID = '0a7b5c3e-1d2f-4e6a-8b9c-0d1e2f3a4b5c';

test.skipIf(!real)(
  'pi loads the extension and the statement reaches the model, once per context',
  async () => {
    const first = await runPi(['--session-id', ID, ...flags('printf "standing A"'), '-p', 'hello']);
    expect(first.exitCode).toBe(0);
    // Print mode prompts at once, before the command can answer: the first run
    // waits for it and carries it, after the prompt.
    expect(lastRequest()).toEqual(['hello', 'standing A']);

    // Resumed with nothing changed: no second copy.
    const same = await runPi(['--session', ID, ...flags('printf "standing A"'), '-p', 'again']);
    expect(same.exitCode).toBe(0);
    expect(lastRequest()).toEqual(['hello', 'standing A', 'ok', 'again']);

    // Resumed after something changed: the new statement.
    await runPi(['--session', ID, ...flags('printf "standing B"'), '-p', 'third']);
    expect(lastRequest().slice(-2)).toEqual(['third', 'standing B']);
  },
);

test.skipIf(!real)(
  'the command as Ward composes it reaches ward intact, with its stdin closed',
  async () => {
    // A stand-in `ward` first on the run's PATH says what it was given.
    const command = atStartCommandFor(`pi:${ID}`);
    const ran = await runPi(['--no-session', ...flags(command), '-p', 'hi']);
    expect(ran.exitCode).toBe(0);
    // The stand-in echoes the words it was run with: the command up to its
    // redirection, taken from the command itself rather than spelled again.
    const words = command.slice(0, command.indexOf(' 2>/dev/null'));
    expect(words).toContain(`--launched-as pi:${ID}`);
    expect(lastRequest()).toEqual(['hi', `${words} stdin=closed`]);
  },
);

test.skipIf(!real)('a failing command adds nothing and costs the run nothing', async () => {
  const failed = await runPi(['--no-session', ...flags('exit 7'), '-p', 'hi']);
  expect(failed.exitCode).toBe(0);
  expect(lastRequest()).toEqual(['hi']);
});

test.skipIf(!real)('an extension path that is not there stops pi before it starts', async () => {
  const missing = await runPi([
    '--no-session',
    '--extension',
    join(scratch, 'not-there.ts'),
    '--ward-at-start',
    'true',
    '-p',
    'hi',
  ]);
  expect(missing.exitCode).toBe(1);
  expect(missing.stderr).toContain('Failed to load extension');
});

// -- the scratch pi, and the stand-in API --------------------------------------

const scratch = join(tmpdir(), `ward-pi-real-${process.pid}`);
let server: ReturnType<typeof Bun.serve> | undefined;
let requests: { role: string; text: string }[][] = [];

function flags(command: string): string[] {
  return ['--extension', PI_AT_START_EXTENSION, '--ward-at-start', command];
}

/** The last chat request's messages after the system prompt, as text. */
function lastRequest(): string[] {
  return (requests.at(-1) ?? []).map((message) => message.text);
}

async function runPi(argv: string[]): Promise<{ exitCode: number; stderr: string }> {
  const proc = Bun.spawn([pi ?? 'pi', '--model', 'stub/stub-model', ...argv], {
    cwd: join(scratch, 'cwd'),
    env: {
      HOME: join(scratch, 'home'),
      PATH: `${join(scratch, 'bin')}:${dirname(node ?? '/usr/bin/node')}:/usr/bin:/bin`,
      LANG: 'en_US.UTF-8',
      PI_CODING_AGENT_DIR: join(scratch, 'agent'),
      PI_OFFLINE: '1',
      PI_SKIP_VERSION_CHECK: '1',
      PI_TELEMETRY: '0',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [exitCode, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
  return { exitCode, stderr };
}

beforeAll(() => {
  if (!real) return;
  for (const dir of ['cwd', 'home', 'agent', 'bin'])
    mkdirSync(join(scratch, dir), { recursive: true });
  // Prints its own argv, and whether its stdin is at end of file at once (a
  // hook's input would be there to read; the extension passes none).
  writeFileSync(
    join(scratch, 'bin', 'ward'),
    '#!/bin/sh\nif read -r line; then s=open; else s=closed; fi\necho "ward $* stdin=$s"\n',
  );
  chmodSync(join(scratch, 'bin', 'ward'), 0o755);
  server = Bun.serve({ port: 0, fetch: answer });
  writeFileSync(
    join(scratch, 'agent', 'models.json'),
    JSON.stringify({
      providers: {
        stub: {
          baseUrl: `http://127.0.0.1:${server.port}/v1`,
          api: 'openai-completions',
          apiKey: 'dummy',
          models: [{ id: 'stub-model' }],
        },
      },
    }),
  );
});

afterAll(() => {
  void server?.stop(true);
  rmSync(scratch, { recursive: true, force: true });
});

/** An OpenAI-compatible chat endpoint that keeps each request and answers "ok". */
async function answer(request: Request): Promise<Response> {
  if (!new URL(request.url).pathname.endsWith('/chat/completions')) return Response.json({});
  const body = (await request.json()) as {
    messages: { role: string; content: string | { type: string; text?: string }[] }[];
  };
  requests.push(
    body.messages.slice(1).map((message) => ({
      role: message.role,
      text:
        typeof message.content === 'string'
          ? message.content
          : message.content.map((part) => part.text ?? '').join(''),
    })),
  );
  const chunk = (delta: object, finish: string | null) =>
    `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'stub-model', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return new Response(
    `${chunk({ role: 'assistant', content: 'ok' }, null)}${chunk({}, 'stop')}data: [DONE]\n\n`,
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

requests = [];
