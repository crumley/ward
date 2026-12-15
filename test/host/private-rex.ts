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
  /**
   * Stop the server cleanly and start it again on the same socket and state:
   * what a reboot or a Rex update does to it (design/0121-rex-host-replanned/).
   */
  restart(): Promise<void>;
  stop(): Promise<void>;
}

export interface PrivateRexOptions {
  /**
   * Directories put ahead of the server's PATH, which every terminal and every
   * program Rex brings back after a restart inherits: Rex starts a restored
   * program by its bare name through the login shell
   * (design/0131-rex-host-restore-and-reboot/, measured), so a stand-in must be
   * found there.
   */
  readonly path?: readonly string[];
}

export async function startPrivateRex(options: PrivateRexOptions = {}): Promise<PrivateRex> {
  if (REX === null) throw new Error('rex is not installed');
  const rex = REX;
  const dir = realpathSync(mkdtempSync('/tmp/wrx-'));
  mkdirSync(join(dir, 'home'));
  writeFileSync(join(dir, 'empty.lua'), '');
  const env = {
    PATH: [...(options.path ?? []), '/usr/bin', '/bin'].join(':'),
    HOME: join(dir, 'home'),
    SHELL: '/bin/sh',
    LANG: 'en_US.UTF-8',
  };
  const address = `unix://${dir}/rex.sock`;
  const serve = () =>
    Bun.spawn(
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
  let server = serve();
  const runner = (at = address) => spawnRexRunner(rex, serverPrefix(at), env);
  const answering = async (): Promise<string | undefined> => {
    for (let tries = 0; tries < 100; tries++) {
      const who = runner().run(['whoami', '--json']);
      if (who.exitCode === 0) {
        const raw = JSON.parse(who.stdout) as { rex_version: string; api_revision: number };
        return `rex ${raw.rex_version} (api ${raw.api_revision})`;
      }
      await Bun.sleep(100);
    }
    return undefined;
  };
  const stop = async () => {
    server.kill('SIGTERM');
    await server.exited;
    removeDir(dir);
  };
  const restart = async () => {
    server.kill('SIGTERM');
    await server.exited;
    server = serve();
    if ((await answering()) === undefined)
      throw new Error('the private Rex server did not restart');
  };
  const version = await answering();
  if (version !== undefined) return { dir, address, version, env, runner, restart, stop };
  await stop();
  throw new Error('the private Rex server did not start');
}
