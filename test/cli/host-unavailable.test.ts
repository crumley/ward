// The CLI when no tmux can be had, or the one there misbehaves
// (design/0031-detached-session-hosting/; moved here from the real-tmux suite
// by design/0073-scripted-tmux-runner/, since none of it needs a tmux server):
// `--detach` is refused before anything is recorded, a configured tmux
// degrades to the foreground saying so, and a tmux that answers with errors
// is could-not-determine in doctor, never a clean bill. The program Ward runs
// is named by WARD_TMUX_BIN — a path that does not exist, or a script that
// answers `-V` and fails everything else.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { REX_FORMAT_LEVEL } from '../../src/agent/host.ts';
import { doctorShape } from '../../src/cli/schema.ts';
import { rexInstallPath } from '../../src/host/rex.ts';
import { createWorkspace } from '../../src/workspace/create.ts';
import { readAllSessions } from '../../src/workspace/sessions.ts';
import {
  applyGitTestEnv,
  makeTempDir,
  NO_GH,
  removeDir,
  runWardEnv,
  writeFakeClaude,
} from '../helpers.ts';

test('--detach with no usable tmux refuses before recording; a configured tmux degrades, saying so', async () => {
  const refused = ward(['session', 'open', '--detach']);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain('cannot detach');
  expect(await readAllSessions(ws)).toEqual([]);

  writeGlobalConfig('host: tmux');
  const degraded = ward(['session', 'open', '--purpose', 'degrade', '--on-exit', 'keep']);
  expect(degraded.exitCode).toBe(0);
  expect(degraded.stderr).toContain('host tmux unavailable');
  expect(degraded.stderr).toContain('this session ends with this terminal');
  const [record] = (await readAllSessions(ws)).map((listing) => listing.record);
  expect(record?.events?.[0]?.host).toBeUndefined(); // it ran in the foreground
});

test('a configured Rex that cannot be had refuses --detach before recording, and degrades a plain open', async () => {
  // design/0118-rex-host-first-slice/: Rex is checked, never started.
  writeGlobalConfig('host: rex');
  const rex = { WARD_REX_BIN: '/nonexistent/rex' };
  const refused = ward(['session', 'open', '--detach'], rex);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain('cannot detach');
  expect(refused.stderr).toContain('/nonexistent/rex');
  expect(await readAllSessions(ws)).toEqual([]);

  const degraded = ward(['session', 'open', '--purpose', 'degrade', '--on-exit', 'keep'], rex);
  expect(degraded.exitCode).toBe(0);
  expect(degraded.stderr).toContain('host rex unavailable');
});

test('a rex found nowhere is said plainly, with what to do: never a spawn error', async () => {
  // design/0136-rex-program-off-path/: off PATH, with nothing at the install location.
  writeGlobalConfig('host: rex');
  const env = { PATH: pathWithoutRex(), HOME: join(scratch, `home-${counter}`) };
  mkdirSync(env.HOME, { recursive: true });
  const refused = ward(['session', 'open', '--detach'], env);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain('cannot detach: rex is not on PATH');
  expect(refused.stderr).toContain('or set WARD_REX_BIN to the rex program');
  expect(refused.stderr).not.toContain('Executable not found');
  expect(await readAllSessions(ws)).toEqual([]);
  const findings = doctorShape.parse(JSON.parse(ward(['doctor', '--json'], env).stdout)).workspace;
  expect(findings).toContainEqual(
    expect.objectContaining({
      check: 'session host',
      severity: 'warn',
      message: expect.stringMatching(
        /Ward cannot ask the server at .* anything: rex is not on PATH/,
      ),
    }),
  );
});

test.skipIf(process.platform !== 'darwin')(
  'off PATH on macOS, the rex at its install location is the one Ward runs',
  async () => {
    writeGlobalConfig('host: rex');
    const home = join(scratch, `home-${counter}`);
    const installed = rexInstallPath(home, 'darwin') ?? '';
    mkdirSync(dirname(installed), { recursive: true });
    writeFileSync(installed, '#!/bin/sh\necho "Error: the installed rex answered" >&2\nexit 4\n');
    chmodSync(installed, 0o755);
    const refused = ward(['session', 'open', '--detach'], { PATH: pathWithoutRex(), HOME: home });
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('cannot detach: the installed rex answered');
    expect(refused.stderr).toContain('Ward never starts a Rex server');
  },
);

test('below the Rex format level, Rex is refused with the upgrade as the remedy, before Rex is asked', async () => {
  // design/0124-rex-host-in-the-record/: the record names Rex at format 10.
  writeGlobalConfig('host: rex');
  const record = join(ws, 'workspace.md');
  const text = await Bun.file(record).text();
  await Bun.write(record, text.replace(/^format: \d+$/m, `format: ${REX_FORMAT_LEVEL - 1}`));
  // A Rex that cannot be had at all: the level is what is said, not the missing program.
  const rex = { WARD_REX_BIN: '/nonexistent/rex' };
  const remedy = `raise it with: ward workspace upgrade`;
  const refused = ward(['session', 'open', '--detach'], rex);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain(`needs workspace format ${REX_FORMAT_LEVEL}`);
  expect(refused.stderr).toContain(remedy);
  expect(refused.stderr).not.toContain('/nonexistent/rex');
  expect(await readAllSessions(ws)).toEqual([]);

  const degraded = ward(['session', 'open', '--purpose', 'degrade', '--on-exit', 'keep'], rex);
  expect(degraded.exitCode).toBe(0);
  expect(degraded.stderr).toContain('host rex unavailable');
  expect(degraded.stderr).toContain(remedy);
  const [opened] = (await readAllSessions(ws)).map((listing) => listing.record);
  expect(opened?.events?.[0]?.host).toBeUndefined();
});

test('rex belongs to a machine’s configuration: a workspace record naming it is not read', async () => {
  const record = join(ws, 'workspace.md');
  const text = await Bun.file(record).text();
  await Bun.write(record, text.replace(/^---\n/, '---\nagent:\n  host: rex\n'));
  const findings = doctorShape.parse(JSON.parse(ward(['doctor', '--json']).stdout)).workspace;
  expect(findings).toContainEqual(
    expect.objectContaining({
      check: 'workspace record',
      message: expect.stringContaining('agent.host: Invalid option'),
    }),
  );
});

test('a tmux that errors is could-not-determine in doctor, never a clean bill', () => {
  const broken = join(scratch, `broken-tmux-${counter}.sh`);
  writeFileSync(
    broken,
    '#!/bin/sh\ncase " $* " in *" -V "*) echo "tmux 3.7"; exit 0 ;; esac\necho "server exploded" >&2\nexit 1\n',
  );
  chmodSync(broken, 0o755);
  const result = ward(['doctor', '--json'], { WARD_TMUX_BIN: broken });
  const findings = doctorShape.parse(JSON.parse(result.stdout)).workspace;
  expect(findings).toContainEqual(
    expect.objectContaining({
      check: 'host windows',
      severity: 'warn',
      message: expect.stringContaining('could not determine what the host holds (server exploded)'),
    }),
  );
  expect(findings.some((f) => f.check === 'host windows' && f.severity === 'ok')).toBe(false);
});

// -- setup ----------------------------------------------------------------

let scratch: string;
let ws: string;
let configHome: string;
let claude: string;
let counter = 0;

function ward(argv: string[], env: Record<string, string> = {}) {
  return runWardEnv(argv, ws, {
    NO_COLOR: '1',
    WARD_GH: NO_GH,
    WARD_TMUX_BIN: '/nonexistent/tmux',
    WARD_CLAUDE_BIN: claude,
    WARD_CONFIG_DIR: configHome,
    ...env,
  });
}

/** This process's PATH without any directory that holds a rex. */
function pathWithoutRex(): string {
  return (process.env.PATH ?? '')
    .split(':')
    .filter((dir) => dir !== '' && Bun.which('rex', { PATH: dir }) === null)
    .join(':');
}

function writeGlobalConfig(agentLines: string): void {
  mkdirSync(configHome, { recursive: true });
  writeFileSync(
    join(configHome, 'config.md'),
    `---\ntype: ward-config\nagent:\n  ${agentLines}\n---\n`,
  );
}

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
  claude = writeFakeClaude(scratch, 'claude');
});

afterAll(() => removeDir(scratch));

beforeEach(async () => {
  counter += 1;
  ws = join(scratch, `case-${counter}`);
  configHome = join(scratch, `config-${counter}`);
  await createWorkspace(ws);
});
