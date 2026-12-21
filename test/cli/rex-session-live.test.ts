// The slice whole, through the CLI, against a REAL Rex server
// (design/0118-rex-host-first-slice/, with the record naming Rex since
// design/0124-rex-host-in-the-record/): with `agent.host: rex` in this
// machine's configuration, `ward session open --detach` places the run in a
// Rex window and records `host: rex` and the run's binding on its event, in
// the same store write; `session show` and `status` carry the run's own word
// as it changes, and still find the run from the record once this machine's
// Ward state is cleared; attach says where the run is; and
// `session close` ends the window. The run is a stand-in that
// reports through OSC 7501, so no harness or credential is involved. Skipped
// where `rex` is not installed (CI); the private server is this file's own.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  projectIdentityShape,
  projectOpenShape,
  projectRenameShape,
  projectRenumberShape,
  sessionMutationShape,
  statusShape,
} from '../../src/cli/schema.ts';
import { spokenProgram } from '../../src/host/spoken-program.ts';
import { applyGitTestEnv, callWardEnv, makeTempDir, NO_GH, removeDir } from '../helpers.ts';
import { type PrivateRex, REX, startPrivateRex } from '../host/private-rex.ts';
import { STAND_IN } from '../host/rex-scenarios.ts';
import { preparedWorkspace } from '../prepared.ts';

setDefaultTimeout(60_000);

if (REX === null) console.warn('test/cli/rex-session-live.test.ts: rex is not installed — skipped');

describe.skipIf(REX === null)('a session hosted in Rex, through the CLI', () => {
  test('open, show, status, attach, close', async () => {
    const opened = await ward(['session', 'open', '--detach', '--purpose', 'in rex', '--json']);
    expect(opened.stderr).toBe('');
    expect(opened.exitCode).toBe(0);
    const doc = sessionMutationShape.parse(JSON.parse(opened.stdout));
    expect(doc.live).toMatchObject({ kind: 'rex', state: 'live', host: '🔧 ws-f0-workspace' });
    expect(doc.live?.join).toBeUndefined();
    const id = doc.id;
    // The record names Rex, and keeps where the run stands: the block the run
    // is known by, and the server it was placed on, in this server's life.
    const who = JSON.parse(server?.runner().run(['whoami', '--json']).stdout ?? '{}') as {
      host_id: string;
      instance_id: string;
    };
    expect(doc.events?.[0]).toEqual({
      event: 'opened',
      at: doc.openedAt,
      host: 'rex',
      binding: { block: doc.live?.window ?? '', hostId: who.host_id, instanceId: who.instance_id },
    });
    expect(record(id)).toContain('host: rex');
    expect(git(['status', '--porcelain'])).toBe('');
    expect(git(['log', '-2', '--format=%s'])).toContain(`Record where session ${id} runs in rex`);

    expect((await programOf(id, 'idle')).live?.program).toMatchObject({ state: 'idle' });

    // Nothing of the run is machine-local any more: with this machine's Ward
    // state gone, the record alone finds it.
    removeDir(join(scratch, 'state'));
    expect((await programOf(id, 'idle')).live).toMatchObject({ kind: 'rex', state: 'live' });
    expect(await statusRun()).toMatchObject({ kind: 'rex', state: 'live' });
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
    expect(shown.stdout).toContain('running in rex host 🔧 ws-f0-workspace');
    expect(shown.stdout).toContain('it reports itself working');

    // Attach brings the tab forward where an app is looking; no app is
    // connected to a private server, so it says where the run is
    // (design/0132-rex-host-attach-and-observe/; test/cli/rex-attach-live.test.ts).
    const attach = await ward(['session', 'attach', id]);
    expect(attach.stderr).toBe('');
    expect(attach.exitCode).toBe(0);
    expect(attach.stdout).toContain(`session ${id} runs in Rex: session '🔧 ws-f0-workspace', tab`);
    expect(attach.stdout).toContain('nothing was brought to the front: no Rex app is connected');

    // Restart reaches a Rex run now (design/0128-rex-host-restart/; the whole
    // restart is test/cli/rex-restart-live.test.ts's): this one has no history.
    const restart = await ward(['session', 'restart', id]);
    expect(restart.exitCode).toBe(1);
    expect(restart.stderr).toContain('not restarted (no-history)');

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

  // design/0125-rex-host-real-workspace/: two floors in Rex, a window made by
  // hand in one floor's group, a run whose window was closed behind Ward's
  // back; doctor names each with the command that would end it, ending none;
  // then a restart of the server, and what the run's window holds after it.
  test('doctor over two floors, a stray and a closed window; after a server restart, a close ends the shell', async () => {
    expect((await ward(['project', 'open', 'alpha'])).exitCode).toBe(0);
    const first = await openDetached(['session', 'open', '--detach']);
    const second = await openDetached(['session', 'open', '--floor', '1', '--detach']);
    expect(first.live?.host).toBe('🔧 ws-f0-workspace');
    expect(second.live?.host).not.toBe(first.live?.host);
    await programOf(first.id, 'idle');

    // A window made by hand in floor 0's group, and floor 1's closed behind Ward's back.
    const rex = server?.runner();
    // Two Rex sessions wear floor 0's name now (the first case cleared the
    // state that named its group), so the group is addressed by id.
    const group = (
      JSON.parse(
        rex?.run(['block', 'inspect', first.live?.window ?? '', '--json']).stdout ?? '{}',
      ) as {
        session_id: string;
      }
    ).session_id;
    const madeByHand = rex?.run([
      'window',
      'new',
      '--session',
      group,
      'by hand',
      '--focus=false',
      '--keep-open',
      '--shell',
      'none',
      '--json',
      '--',
      '/bin/sh',
      '-c',
      'sleep 600',
    ]);
    expect(madeByHand?.exitCode).toBe(0);
    const inspected = JSON.parse(
      rex?.run(['block', 'inspect', second.live?.window ?? '', '--json']).stdout ?? '{}',
    ) as { block: { window_id: string } };
    expect(rex?.run(['window', 'close', inspected.block.window_id]).exitCode).toBe(0);

    const before = JSON.stringify(rex?.run(['ls', '--json']).stdout);
    const doctor = await ward(['doctor', '--json']);
    const findings = (JSON.parse(doctor.stdout) as { workspace: Finding[] }).workspace;
    const rexSaid = findings.filter((f) => f.check.startsWith('rex') || f.message.includes('rex'));
    expect(
      rexSaid.find((f) => f.check === 'session host' && f.message.startsWith('this machine'))
        ?.message,
    ).toContain('this machine places detached runs in rex (agent.host, global)');
    expect(rexSaid.find((f) => f.check === 'rex hosting')?.message).toContain('session move');
    const stray = rexSaid.find((f) => f.message.startsWith('stray window'));
    expect(stray?.severity).toBe('warn');
    expect(stray?.message).toContain("('by hand') in 🔧 ws-f0-workspace");
    expect(stray?.message).toMatch(
      /end it: .+ -S unix:\S+ window close --session session:\S+ window:\S+$/,
    );
    // Named as a person would type it: plain `rex` when PATH runs the same binary.
    expect(stray?.message).toContain(
      `end it: ${spokenProgram('rex', REX ?? 'rex', process.env)} -S unix:`,
    );
    expect(
      rexSaid.find((f) => f.message.startsWith(`session ${second.id} is not running`))?.message,
    ).toContain(`ward session resume ${second.id} --detach`);
    expect(rexSaid.find((f) => f.message.startsWith('2 open sessions in rex'))?.message).toContain(
      `${first.id} (idle)`,
    );
    // Doctor ended nothing.
    expect(JSON.stringify(rex?.run(['ls', '--json']).stdout)).toBe(before);

    const closedGone = await ward(['session', 'close', second.id, '--json']);
    expect(sessionMutationShape.parse(JSON.parse(closedGone.stdout)).teardown).toMatchObject({
      outcome: 'absent',
    });

    // The server restarts: Rex puts a login shell where the stand-in ran,
    // which is not the run — read as not running; the session's close ends
    // that idle shell's window with it (design/0131-rex-host-restore-and-reboot/).
    await server?.restart();
    const shown = await ward(['session', 'show', first.id, '--json']);
    expect(sessionMutationShape.parse(JSON.parse(shown.stdout)).live).toMatchObject({
      kind: 'rex',
      state: 'gone',
      restored: 'shell',
    });
    expect((await ward(['session', 'show', first.id])).stdout).toContain(
      'a shell stands where the run was',
    );
    expect(await statusRun(first.id)).toMatchObject({ state: 'gone', restored: 'shell' });
    const closed = await ward(['session', 'close', first.id, '--json']);
    expect(sessionMutationShape.parse(JSON.parse(closed.stdout)).teardown).toMatchObject({
      outcome: 'closed',
      window: first.live?.window,
    });
    // Its window is gone, so doctor names no stray of it.
    expect(rex?.run(['block', 'inspect', first.live?.window ?? '', '--json']).exitCode).toBe(3);
    const after = (
      JSON.parse((await ward(['doctor', '--json'])).stdout) as { workspace: Finding[] }
    ).workspace;
    expect(after.map((f) => f.message).join('\n')).not.toContain(
      `it held session ${first.id}, which is closed`,
    );
  });

  // design/0137-rex-floor-identity/: the floor's emoji heads its Rex session's
  // name and its run's tab, found by id whatever they are called; names an
  // older Ward left plain are named forward by an attach; and the names follow
  // the floor's identity, its slug and its number, the group kept where it is.
  test("a floor's emoji in its Rex names, carried through identity, rename and renumber", async () => {
    const floor = projectOpenShape.parse(
      JSON.parse((await ward(['project', 'open', 'gamma', '--json'])).stdout),
    );
    const f = floor.floor;
    const e = floor.emoji ?? '';
    expect(e).not.toBe('');
    const run = await openDetached(['session', 'open', '--floor', String(f), '--detach']);
    const name = `ws-f${f}-gamma`;
    expect(run.live?.host).toBe(`${e} ${name}`);
    const rex = server?.runner();
    const where = JSON.parse(
      rex?.run(['block', 'inspect', run.live?.window ?? '', '--json']).stdout ?? '{}',
    ) as { session_id: string; block: { window_id: string } };
    const group = where.session_id;
    const names = () => {
      const listed = JSON.parse(
        rex?.run(['window', 'ls', '--session', group, '--json']).stdout ?? '{}',
      ) as { label: string; windows: { label: string }[] };
      return { group: listed.label, tabs: listed.windows.map((w) => w.label) };
    };
    expect(names()).toEqual({ group: `${e} ${name}`, tabs: [`${e} gamma`] });

    // As a Ward before this one left them: plain, its state naming the group plain.
    rex?.run(['session', 'rename', group, name]);
    rex?.run(['window', 'rename', '--session', group, where.block.window_id, 'gamma']);
    const groups = join(scratch, 'state', 'rex', 'groups');
    const binding = join(groups, readdirSync(groups)[0] ?? '', `${f}.json`);
    writeFileSync(
      binding,
      JSON.stringify({ ...JSON.parse(readFileSync(binding, 'utf8')), label: name }),
    );
    // Found by its block all the same, and doctor sees no stray in its group.
    const shown = sessionMutationShape.parse(
      JSON.parse((await ward(['session', 'show', run.id, '--json'])).stdout),
    );
    expect(shown.live).toMatchObject({ kind: 'rex', state: 'live', host: name });
    const doctor = (
      JSON.parse((await ward(['doctor', '--json'])).stdout) as { workspace: Finding[] }
    ).workspace;
    expect(doctor.filter((finding) => finding.message.includes(name))).toEqual([]);
    // An attach names them forward, in place, before it says where the run is.
    const attach = await ward(['session', 'attach', run.id]);
    expect(attach.exitCode).toBe(0);
    expect(attach.stderr).toContain(`renamed: ${name} is now ${e} ${name}`);
    expect(attach.stdout).toContain(`runs in Rex: session '${e} ${name}', tab '${e} gamma'`);
    expect(names()).toEqual({ group: `${e} ${name}`, tabs: [`${e} gamma`] });
    expect(JSON.parse(readFileSync(binding, 'utf8')).label).toBe(`${e} ${name}`);

    // The floor's identity changes: its Rex session and the run's tab follow.
    const identity = projectIdentityShape.parse(
      JSON.parse(
        (await ward(['project', 'identity', String(f), '--emoji', '🐙', '--json'])).stdout,
      ),
    );
    expect(identity.host).toEqual({ outcome: 'themed', groups: [`🐙 ${name}`] });
    expect(names()).toEqual({ group: `🐙 ${name}`, tabs: ['🐙 gamma'] });

    // A rename and a renumber wait for the run to end (its window kept,
    // failed), then carry the group's names; the renumber moves the group to
    // the floor's new number, where the next run is placed in it.
    mkdirSync(join(scratch, 'cue'), { recursive: true });
    writeFileSync(join(scratch, 'cue', 'exit'), '3');
    await liveOf(run.id, 'exited');
    const renamed = projectRenameShape.parse(
      JSON.parse((await ward(['project', 'rename', String(f), 'delta', '--json'])).stdout),
    );
    expect(renamed.hosts?.renamed).toContain(`🐙 ${name} is now 🐙 ws-f${f}-delta`);
    expect(names()).toEqual({ group: `🐙 ws-f${f}-delta`, tabs: ['🐙 delta'] });
    const renumbered = projectRenumberShape.parse(
      JSON.parse((await ward(['project', 'renumber', String(f), '60', '--json'])).stdout),
    );
    expect(renumbered.hosts?.restamped).toEqual([`🐙 ws-f${f}-delta restamped floor ${f} → 60`]);
    expect(renumbered.hosts?.renamed).toContain(`🐙 ws-f${f}-delta is now 🐙 ws-f60-delta`);
    expect(names()).toEqual({ group: '🐙 ws-f60-delta', tabs: ['🐙 delta'] });
    // A stand-in leaves no history to resume, so the next run is a new session.
    const next = await openDetached(['session', 'open', '--floor', '60', '--detach']);
    expect(next.live?.host).toBe('🐙 ws-f60-delta');
    expect(
      (
        JSON.parse(
          rex?.run(['block', 'inspect', next.live?.window ?? '', '--json']).stdout ?? '{}',
        ) as { session_id: string }
      ).session_id,
    ).toBe(group);
    // Two floor sessions now, each tab told apart by its session's ordinal.
    const tabs = names().tabs;
    expect(tabs).toHaveLength(2);
    for (const tab of tabs) expect(tab).toMatch(/^🐙 delta \d+$/);
    expect((await ward(['session', 'close', next.id])).exitCode).toBe(0);
    expect((await ward(['session', 'close', run.id])).exitCode).toBe(0);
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
    CLAUDE_CONFIG_DIR: join(scratch, 'claude'),
    WARD_REX_BIN: REX ?? 'rex',
    WARD_REX_SERVER: server?.address ?? '',
  });
}

function git(argv: string[]): string {
  return Bun.spawnSync(['git', ...argv], { cwd: ws, env: process.env })
    .stdout.toString()
    .trim();
}

/** The session's record, read as a file. */
function record(id: string): string {
  const path = Bun.spawnSync(['git', 'ls-files', `sessions/${id}.md`], { cwd: ws })
    .stdout.toString()
    .trim();
  return readFileSync(join(ws, path), 'utf8');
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

/** `session show --json`'s run, once it reads `state` — waited for, never assumed. */
async function liveOf(id: string, state: string) {
  for (let tries = 0; tries < 100; tries++) {
    const shown = sessionMutationShape.parse(
      JSON.parse((await ward(['session', 'show', id, '--json'])).stdout),
    );
    if (shown.live?.state === state) return shown;
    await Bun.sleep(50);
  }
  throw new Error(`session ${id} never read ${state}`);
}

async function statusRun(id?: string) {
  const status = statusShape.parse(JSON.parse((await ward(['status', '--json'])).stdout));
  const sessions = status.sessions;
  return (id === undefined ? sessions[0] : sessions.find((s) => s.id === id))?.run;
}

interface Finding {
  readonly check: string;
  readonly severity: string;
  readonly message: string;
}

/** `ward session open … --json` with --detach, its document parsed. */
async function openDetached(argv: string[]) {
  const opened = await ward([...argv, '--purpose', 'in rex', '--json']);
  expect(opened.stderr).toBe('');
  expect(opened.exitCode).toBe(0);
  return sessionMutationShape.parse(JSON.parse(opened.stdout));
}
