// A private Rex server for the tests that need a real one
// (design/0118-rex-host-first-slice/): started from an environment of four
// fixed variables, listening on a socket of its own under /tmp (a Unix socket
// path must be short), with an empty configuration and its own state, and
// stopped with SIGTERM and removed after. Never the machine's own server: every
// call names this one with `-S` and `--autostart=false`.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type RexRunner, serverPrefix, spawnRexRunner } from '../../src/host/rex.ts';
import { removeDir } from '../helpers.ts';

/** The `rex` this machine has, or null — the real-Rex tests skip themselves without it. */
export const REX = Bun.which('rex');

export interface PrivateRex {
  /** The directory holding the server's socket, state and home. */
  readonly dir: string;
  /** The server's address, for `WARD_REX_SERVER` or `-S`. */
  readonly address: string;
  /** `rex 1.0.1 (api 31)` — what a transcript says it was recorded on. */
  readonly version: string;
  /** The environment the server and every call run from. */
  readonly env: Record<string, string>;
  /** A runner on this server, unrecorded. */
  runner(address?: string): RexRunner;
  stop(): Promise<void>;
}

export async function startPrivateRex(): Promise<PrivateRex> {
  if (REX === null) throw new Error('rex is not installed');
  const rex = REX;
  const dir = realpathSync(mkdtempSync('/tmp/wrx-'));
  mkdirSync(join(dir, 'home'));
  writeFileSync(join(dir, 'empty.lua'), '');
  const env = {
    PATH: '/usr/bin:/bin',
    HOME: join(dir, 'home'),
    SHELL: '/bin/sh',
    LANG: 'en_US.UTF-8',
  };
  const address = `unix://${dir}/rex.sock`;
  const server = Bun.spawn(
    [
      rex,
      'server',
      'run',
      '--listen',
      address,
      '--state-dir',
      join(dir, 'state'),
      '--config',
      join(dir, 'empty.lua'),
    ],
    { env, stdio: ['ignore', 'ignore', 'ignore'] },
  );
  const runner = (at = address) => spawnRexRunner(rex, serverPrefix(at), env);
  const stop = async () => {
    server.kill('SIGTERM');
    await server.exited;
    removeDir(dir);
  };
  for (let tries = 0; tries < 100; tries++) {
    const who = runner().run(['whoami', '--json']);
    if (who.exitCode === 0) {
      const raw = JSON.parse(who.stdout) as { rex_version: string; api_revision: number };
      const version = `rex ${raw.rex_version} (api ${raw.api_revision})`;
      return { dir, address, version, env, runner, stop };
    }
    await Bun.sleep(100);
  }
  await stop();
  throw new Error('the private Rex server did not start');
}
