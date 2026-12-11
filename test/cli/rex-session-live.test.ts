// The slice whole, through the CLI, against a REAL Rex server
// (design/0118-rex-host-first-slice/): with `agent.host: rex` in this
// machine's configuration, `ward session open --detach` places the run in a
// Rex window and records no host on its event; `session show` and `status`
// carry the run's own word as it changes; attach is refused, saying where to
// watch it; and `session close` ends the window. The run is a stand-in that
// reports through OSC 7501, so no harness or credential is involved. Skipped
// where `rex` is not installed (CI); the private server is this file's own.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionMutationShape, statusShape } from '../../src/cli/schema.ts';
import { applyGitTestEnv, callWardEnv, makeTempDir, NO_GH, removeDir } from '../helpers.ts';
import { type PrivateRex, REX, startPrivateRex } from '../host/private-rex.ts';
import { STAND_IN } from '../host/rex-scenarios.ts';
import { preparedWorkspace } from '../prepared.ts';

setDefaultTimeout(60_000);

if (REX === null) console.warn('test/cli/rex-session-live.test.ts: rex is not installed — skipped');

describe.skipIf(REX === null)('a session hosted in Rex, through the CLI', () => {
  test('open, show, status, attach refused, close', async () => {
    const opened = await ward(['session', 'open', '--detach', '--purpose', 'in rex', '--json']);
    expect(opened.stderr).toBe('');
    expect(opened.exitCode).toBe(0);
    const doc = sessionMutationShape.parse(JSON.parse(opened.stdout));
    expect(doc.events?.[0]).toEqual({ event: 'opened', at: doc.openedAt });
    expect(doc.live).toMatchObject({ kind: 'rex', state: 'live', host: `ws-f0-workspace` });
    expect(doc.live?.join).toBeUndefined();
    const id = doc.id;

    expect((await programOf(id, 'idle')).live?.program).toMatchObject({ state: 'idle' });
    expect(await statusRun()).toMatchObject({
      kind: 'rex',
      state: 'live',
      program: { state: 'idle' },
    });

    cue('working');
    await programOf(id, 'working');
    expect(await statusRun()).toMatchObject({ program: { state: 'working' } });
    const glance = await ward(['status']);
    expect(glance.stdout).toContain('[rex: working]');
    const shown = await ward(['session', 'show', id]);
    expect(shown.stdout).toContain('running in rex host ws-f0-workspace');
    expect(shown.stdout).toContain('it reports itself working');

    const attach = await ward(['session', 'attach', id]);
    expect(attach.exitCode).toBe(1);
    expect(attach.stderr).toContain('runs in rex, which Ward cannot attach from a terminal');

    const restart = await ward(['session', 'restart', id]);
    expect(restart.exitCode).toBe(1);
    expect(restart.stderr).toContain('restart is not built for runs hosted there yet');

    const closed = await ward(['session', 'close', id, '--json']);
    expect(closed.exitCode).toBe(0);
    expect(sessionMutationShape.parse(JSON.parse(closed.stdout)).teardown).toMatchObject({
      kind: 'rex',
      outcome: 'closed',
    });
    const windows = server?.runner().run(['ls', '--json']);
    const sessions = JSON.parse(windows?.stdout ?? '{}') as { sessions: { session_id: string }[] };
    for (const session of sessions.sessions) {
      const listed = server
        ?.runner()
        .run(['window', 'ls', '--session', session.session_id, '--json']);
      expect(JSON.parse(listed?.stdout ?? '{}').windows).toEqual([]);
    }
  });
});

// -- below the case ---------------------------------------------------------------

let server: PrivateRex | undefined;
let scratch: string;
let ws: string;

beforeAll(async () => {
  if (REX === null) return;
  applyGitTestEnv();
  server = await startPrivateRex();
  scratch = makeTempDir();
  ws = await preparedWorkspace(join(scratch, 'ws'));
  writeFileSync(join(scratch, 'stand-in.sh'), STAND_IN);
  chmodSync(join(scratch, 'stand-in.sh'), 0o755);
  mkdirSync(join(scratch, 'config'));
  writeFileSync(
    join(scratch, 'config', 'config.md'),
    '---\ntype: ward-config\nagent:\n  host: rex\n' +
      `  command: [/bin/sh, ${join(scratch, 'stand-in.sh')}, ${join(scratch, 'cue')}]\n` +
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
    WARD_REX_BIN: REX ?? 'rex',
    WARD_REX_SERVER: server?.address ?? '',
  });
}

function cue(what: string): void {
  mkdirSync(join(scratch, 'cue'), { recursive: true });
  writeFileSync(join(scratch, 'cue', what), '');
}

/** `session show --json`, once the run says `state` — waited for, never assumed. */
async function programOf(id: string, state: string) {
  for (let tries = 0; tries < 100; tries++) {
    const shown = sessionMutationShape.parse(
      JSON.parse((await ward(['session', 'show', id, '--json'])).stdout),
    );
    if (shown.live?.program?.state === state) return shown;
    await Bun.sleep(50);
  }
  throw new Error(`session ${id} never reported ${state}`);
}

async function statusRun() {
  const status = statusShape.parse(JSON.parse((await ward(['status', '--json'])).stdout));
  return status.sessions[0]?.run;
}
