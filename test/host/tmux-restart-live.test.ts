// `ward session restart` against a REAL tmux (design/0091-session-restart/),
// end to end through the spawned CLI. The run is a stand-in that draws what
// the restart reads — an input line between two rules, a status row that ends
// `· esc to interrupt` while it is "busy" — exits 0 when handed `/exit`, logs
// every start's arguments, and on cue runs `ward session restart` as its own
// child, the way an agent's tool call would. What the real harness does with
// the same keys was measured by hand (design/0091-session-restart/); how the
// host holds, types and relaunches is proved at the host's own level in
// test/host/tmux-scenarios.ts; which steps and refusals the verb decides,
// against a fake host, in test/agent/restart.test.ts.
//
// Every call goes to a PRIVATE server (`tmux -L <unique>`, through
// WARD_TMUX_SOCKET), started with no configuration file and killed after each
// case. When tmux is not installed the suite is skipped, saying so.
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type SessionMutationShape,
  sessionMutationShape,
  sessionRestartAllShape,
  sessionRestartOneShape,
} from '../../src/cli/schema.ts';
import { claudeInputLine, mungeCwd } from '../../src/harness/claude.ts';
import { createWorkspace } from '../../src/workspace/create.ts';
import { openProject } from '../../src/workspace/projects.ts';
import { applyGitTestEnv, type CliResult, makeTempDir, removeDir } from '../helpers.ts';

setDefaultTimeout(60_000);

const TMUX = Bun.which('tmux');
if (TMUX === null) {
  console.warn(
    'test/host/tmux-restart-live.test.ts: tmux is not installed — the real-tmux suite is skipped',
  );
}
const SOCKET = `ward-restart-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

describe.skipIf(TMUX === null)('ward session restart, on a real tmux', () => {
  test("an idle attending is restarted in its own window, which stays first in its floor's host", async () => {
    const attending = await opened(['--floor', '1']);
    const helper = await opened(['--floor', '1', '--new-task', 'side-work']);
    const host = attending.live?.host ?? '';
    const before = windowIds(host);
    expect(before[0]).toBe(attending.live?.window);

    const result = ward(['session', 'restart', attending.id, '--json']);
    expect(result.exitCode).toBe(0);
    const row = sessionRestartOneShape.parse(JSON.parse(result.stdout));
    expect(row).toMatchObject({
      outcome: 'restarted',
      step: 'restart',
      signal: 'screen',
      window: { window: attending.live?.window, inPlace: true },
    });
    await startsSoon(attending.id, 2);
    expect(starts(attending.id)[1]).toContain(`--resume ${nativeId(attending)}`);
    expect(windowIds(host)).toEqual(before);
    const after = show(attending.id);
    expect(after.events?.map((e) => e.event)).toEqual(['opened', 'resumed']);
    expect(after.live).toMatchObject({ state: 'live', window: attending.live?.window });
    expect(windowOption(attending, 'remain-on-exit')).toBe('failed');
    expect(await lineSoon(attending)).toBe('');
    expect(starts(helper.id)).toHaveLength(1);
  });

  test('a busy run is refused, typed nothing, and left exactly as it was', async () => {
    touch('busy-all');
    const busy = await opened(['--floor', '1']);
    await screenSoon(busy, (s) => s.includes('esc to interrupt'));

    const result = ward(['session', 'restart', busy.id, '--json']);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('not restarted (busy)');
    expect(inputLine(busy)).toBe('');
    expect(typed()).toEqual([]);
    expect(show(busy.id).events?.map((e) => e.event)).toEqual(['opened']);
    expect(windowOption(busy, 'remain-on-exit')).toBe('failed');
    expect(starts(busy.id)).toHaveLength(1);
  });

  test('a draft on the line is refused, and the draft is still there', async () => {
    const drafted = await opened(['--floor', '1']);
    tmux('send-keys', '-t', pane(drafted), '-l', '--', 'half a thought');
    expect(await lineSoon(drafted, 'half a thought')).toBe('half a thought');

    const result = ward(['session', 'restart', drafted.id]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('not restarted (draft)');
    expect(await lineSoon(drafted, 'half a thought')).toBe('half a thought');
    expect(windowOption(drafted, 'remain-on-exit')).toBe('failed');
    expect(show(drafted.id).events?.map((e) => e.event)).toEqual(['opened']);
  });

  test('a run holding background work is refused before anything is typed (0102)', async () => {
    touch('shells-all');
    const working = await opened(['--floor', '1']);
    await screenSoon(working, (s) => s.includes('1 shell'));

    const result = ward(['session', 'restart', working.id]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('not restarted (background)');
    expect(result.stderr).toContain('it holds background work (1 shell)');
    expect(typed()).toEqual([]);
    expect(inputLine(working)).toBe('');
    expect(windowOption(working, 'remain-on-exit')).toBe('failed');
    expect(show(working.id).events?.map((e) => e.event)).toEqual(['opened']);
  });

  test('a run that answers its exit with the background-work question: cancelled, left going (0102)', async () => {
    const asking = await opened(['--floor', '1']);
    touch(`ask-${asking.id}`);

    const result = ward(['session', 'restart', asking.id]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('not restarted (background)');
    expect(result.stderr).toContain('(shell · sleep 900)');
    // Escape answered it — the stand-in logs Escape as `cancelled`, anything else as stopping.
    expect(typed()).toEqual([`${asking.id}: cancelled`]);
    expect(await lineSoon(asking, '')).toBe('');
    expect(show(asking.id).live?.state).toBe('live');
    expect(windowOption(asking, 'remain-on-exit')).toBe('failed');
    expect(show(asking.id).events?.map((e) => e.event)).toEqual(['opened']);
    expect(starts(asking.id)).toHaveLength(1);
  });

  test('a run that ignores its exit line times out, is left going, and its rule put back', async () => {
    touch('ignore-exit');
    const stubborn = await opened(['--floor', '1']);

    const result = ward(['session', 'restart', stubborn.id], { WARD_RESTART_EXIT_WAIT_MS: '800' });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('not restarted (timeout)');
    expect(show(stubborn.id).live?.state).toBe('live');
    expect(windowOption(stubborn, 'remain-on-exit')).toBe('failed');
    expect(show(stubborn.id).events?.map((e) => e.event)).toEqual(['opened']);
  });

  test('from inside its own window: scheduled, then restarted in place once the turn ends', async () => {
    const self = await opened(['--floor', '1']);
    touch(`self-${self.id}`);

    await startsSoon(self.id, 2, 20_000);
    expect(readFileSync(join(dir, `self-out-${self.id}`), 'utf8')).toContain('scheduled');
    expect(starts(self.id)[1]).toContain(`--resume ${nativeId(self)}`);
    const after = show(self.id);
    expect(after.events?.map((e) => e.event)).toEqual(['opened', 'resumed']);
    expect(after.live?.window).toBe(self.live?.window);
    expect(after.restartWithheld).toBeUndefined();
    expect(panesInMode()).toEqual([]);
  });

  test('from inside, a turn that does not end within the grace: withheld, and said so until a restart', async () => {
    const self = await opened(['--floor', '1']);
    touch('keep-busy');
    touch(`self-${self.id}`);

    const shown = await withheldSoon(self.id);
    expect(shown.restartWithheld).toMatchObject({
      step: 'busy',
      retry: `ward session restart ${self.id}`,
    });
    expect(shown.events?.map((e) => e.event)).toEqual(['opened']);
    expect(starts(self.id)).toHaveLength(1);
    expect(panesInMode()).toEqual([]);
    const doctor = JSON.parse(ward(['doctor', '--json']).stdout);
    expect(
      doctor.workspace.some(
        (f: { check: string; message: string }) =>
          f.check === 'restarts' && f.message.includes(self.id),
      ),
    ).toBe(true);

    // The turn ends; asked again, the restart happens and the notice goes.
    rmSync(join(dir, 'keep-busy'), { force: true });
    rmSync(join(dir, `busy-${self.id}`), { force: true });
    await screenSoon(self, (s) => !s.includes('esc to interrupt'));
    expect(ward(['session', 'restart', self.id]).exitCode).toBe(0);
    expect(show(self.id).restartWithheld).toBeUndefined();
  });

  test('--all plans in order and restarts nothing; --go restarts the idle ones and is charged for the busy one', async () => {
    const coordinator = await opened([]);
    const busy = await opened(['--floor', '1'], { busy: true });
    const down = await opened(['--floor', '2']);
    tmux('kill-window', '-t', down.live?.window ?? '');

    const plan = sessionRestartAllShape.parse(
      JSON.parse(ward(['session', 'restart', '--all', '--json']).stdout),
    );
    expect(plan.sessions.map((s) => [s.id, s.step])).toEqual([
      [coordinator.id, 'restart'],
      [busy.id, 'busy'],
      [down.id, 'not-running'],
    ]);
    expect(starts(coordinator.id)).toHaveLength(1);

    const go = ward(['session', 'restart', '--all', '--go', '--json']);
    expect(go.exitCode).toBe(1);
    const enacted = sessionRestartAllShape.parse(JSON.parse(go.stdout));
    expect(enacted.sessions.map((s) => s.outcome ?? s.step)).toEqual([
      'restarted',
      'busy',
      'not-running',
    ]);
    await startsSoon(coordinator.id, 2);
    expect(starts(busy.id)).toHaveLength(1);
  });

  test('--assume-idle: a run read busy is refused all the same, typed nothing, and says it was measured busy (0119)', async () => {
    const busy = await opened(['--floor', '1'], { busy: true });

    const result = ward(['session', 'restart', busy.id, '--assume-idle', '--json']);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('not restarted (busy)');
    expect(result.stderr).toContain('measured busy, which --assume-idle does not pass');
    expect(typed()).toEqual([]);
    expect(inputLine(busy)).toBe('');
    expect(show(busy.id).events?.map((e) => e.event)).toEqual(['opened']);
    expect(windowOption(busy, 'remain-on-exit')).toBe('failed');
    expect(starts(busy.id)).toHaveLength(1);
  });

  test('--all --assume-idle: a draft and a busy run are refused, and the sweep goes on past each (0115, 0119)', async () => {
    const coordinator = await opened([]);
    const drafted = await opened(['--floor', '1']);
    const busy = await opened(['--floor', '1'], { busy: true });
    const after = await opened(['--floor', '1']);
    tmux('send-keys', '-t', pane(drafted), '-l', '--', 'half a thought');
    expect(await lineSoon(drafted, 'half a thought')).toBe('half a thought');

    const plan = sessionRestartAllShape.parse(
      JSON.parse(ward(['session', 'restart', '--all', '--assume-idle', '--json']).stdout),
    );
    expect(plan.assumeIdle).toBe(true);
    expect(plan.sessions.map((s) => [s.id, s.step, s.idle, s.signal])).toEqual([
      [coordinator.id, 'restart', 'measured', 'screen'],
      [drafted.id, 'restart', 'measured', 'screen'],
      [busy.id, 'busy', undefined, 'screen'],
      [after.id, 'restart', 'measured', 'screen'],
    ]);
    expect(plan.sessions[2]?.detail).toContain('measured busy');
    const shown = ward(['session', 'restart', '--all', '--assume-idle']).stdout;
    expect(shown).toContain('restart --all --assume-idle --go');
    expect(shown).toContain('measured busy');
    // Every row here was measured: nothing stands on the word, so no footnote.
    expect(shown).not.toContain('restart*');

    const go = ward(['session', 'restart', '--all', '--go', '--assume-idle', '--json']);
    expect(go.exitCode).toBe(1);
    const enacted = sessionRestartAllShape.parse(JSON.parse(go.stdout));
    expect(enacted.sessions.map((s) => [s.outcome ?? s.step, s.refusedAt])).toEqual([
      ['restarted', undefined],
      ['refused', 'draft'],
      ['busy', undefined],
      ['restarted', undefined],
    ]);
    expect(await lineSoon(drafted, 'half a thought')).toBe('half a thought');
    await startsSoon(after.id, 2);
    expect(starts(drafted.id)).toHaveLength(1);
    expect(starts(busy.id)).toHaveLength(1);
    expect(show(busy.id).events?.map((e) => e.event)).toEqual(['opened']);
  });

  test("a floor session standing in another floor's host is restarted into its own", async () => {
    const alpha = await opened(['--floor', '1']);
    const stray = await opened(['--floor', '2']);
    const [home, other] = [stray.live?.host ?? '', alpha.live?.host ?? ''];
    // Moved by hand into floor 1's host: misplaced (design/0090).
    tmux('move-window', '-s', `=${home}:${stray.live?.window}`, '-t', `=${other}:`);

    const result = ward(['session', 'restart', stray.id, '--json']);
    expect(result.exitCode).toBe(0);
    expect(sessionRestartOneShape.parse(JSON.parse(result.stdout)).window?.inPlace).toBe(false);
    const after = show(stray.id);
    expect(after.live?.host).toBe(home);
    expect(windowIds(other)).not.toContain(stray.live?.window);
  });

  test('a human attached through a view is still looking at the window after the restart', async () => {
    const watched = await opened(['--floor', '1']);
    const host = watched.live?.host ?? '';
    const client = attachPty(['session', 'attach', watched.id]);
    await clientOnWindow(watched.live?.window ?? '', client);
    // The host's only window (design/0102: a host that lost its last window
    // mid-restart would end, and move its terminals into another host).
    expect(windowIds(host)).toEqual([watched.live?.window ?? '']);

    expect(ward(['session', 'restart', watched.id]).exitCode).toBe(0);
    await startsSoon(watched.id, 2);
    expect(clientWindows()).toEqual([watched.live?.window ?? '']);
    expect(windowIds(host)).toEqual([watched.live?.window ?? '']);
    expect(tmux('list-clients', '-F', '#{session_group}').trim()).toBe(host);
  });
});

// A task's close ends the run of a floor session working it as a restart ends
// one, by the same reading, and `session resume` picks its conversation up in
// a successor (design/0129-task-close-closes-floor-sessions/). The steps and
// refusals are decided against a fake host in test/agent/close-working.test.ts.
describe.skipIf(TMUX === null)('ward task close, on a real tmux', () => {
  test('a busy working session refuses the close; once idle it is ended at its prompt, and picked up again', async () => {
    const attending = await opened(['--floor', '1']);
    const working = await opened(['--floor', '1', '--new-task', 'side-work'], { busy: true });
    const host = working.live?.host ?? '';

    const refused = ward(['task', 'close', 'f1t1', '--outcome', 'abandoned']);
    expect(refused.stderr).toContain(`${working.id}: in the middle of a turn`);
    expect(refused.exitCode).toBe(1);
    expect(typed()).toEqual([]);
    expect(show(working.id).state).toBe('open');
    expect(show(working.id).live?.state).toBe('live');

    rmSync(join(dir, `busy-${working.id}`), { force: true });
    await screenSoon(working, (s) => !s.includes('esc to interrupt'));
    const closed = ward(['task', 'close', 'f1t1', '--outcome', 'abandoned']);
    expect(closed.stderr).toBe('');
    expect(closed.exitCode).toBe(0);
    expect(closed.stdout).toContain(`${working.id}  ward session resume ${working.id}`);
    // Ended by its exit line, not killed: the stand-in exits only on /exit.
    expect(typed()).toEqual([]);
    expect(windowIds(host)).toEqual([attending.live?.window ?? '']);
    expect(show(working.id).state).toBe('closed');
    expect(show(attending.id).state).toBe('open');

    const resumed = ward(['session', 'resume', working.id, '--detach', '--json']);
    expect(resumed.exitCode).toBe(0);
    const successor = sessionMutationShape.parse(JSON.parse(resumed.stdout));
    expect(successor).toMatchObject({ continues: working.id, handle: working.handle, floor: 1 });
    expect(successor.live).toMatchObject({ state: 'live', host });
    await startsSoon(successor.id, 1);
    expect(starts(successor.id)[0]).toContain(`--resume ${nativeId(working)}`);
    expect(
      show(working.id)
        .events?.map((e) => e.event)
        .slice(-2),
    ).toEqual(['closed', 'continued']);
  });

  test('a draft on a working session’s line refuses the close, and the draft is still there', async () => {
    await opened(['--floor', '1']);
    const drafted = await opened(['--floor', '1', '--new-task', 'side-work']);
    tmux('send-keys', '-t', pane(drafted), '-l', '--', 'half a thought');
    expect(await lineSoon(drafted, 'half a thought')).toBe('half a thought');

    const refused = ward(['task', 'close', 'f1t1', '--outcome', 'abandoned']);
    expect(refused.stderr).toContain(`${drafted.id}: its input line holds a draft`);
    expect(refused.exitCode).toBe(1);
    expect(await lineSoon(drafted, 'half a thought')).toBe('half a thought');
    expect(windowOption(drafted, 'remain-on-exit')).toBe('failed');
    expect(show(drafted.id).state).toBe('open');
    expect(starts(drafted.id)).toHaveLength(1);
  });
});

// -- scaffolding ------------------------------------------------------------------

let scratch: string;
let ws: string;
let dir: string;
let configHome: string;
let claudeHome: string;
let stand: string;
let helperLog: string;
let caseId = 0;
const clients: { proc: ReturnType<typeof Bun.spawn>; output(): string }[] = [];

const cliPath = new URL('../../src/cli/index.ts', import.meta.url).pathname;
const RULE = '─'.repeat(40);

/**
 * The stand-in: draws its line, redraws when its busy state changes, exits 0
 * on `/exit` (unless `ignore-exit` stands) — or, while `ask-<its session>`
 * stands, first asks Claude Code's background-work question and exits only if
 * it is answered with anything but Escape — names a background shell in its
 * status while `shells-all` stands, logs every start and every line,
 * and on the cue `self-<its session>` runs `ward session restart` on itself
 * as a child — busy while it does and for two seconds after (for good, while
 * `keep-busy` stands).
 */
const STAND_IN = `D="$WARD_TEST_DIR"
echo "$WARD_AGENT: $*" >> "$D/starts.log"
rule='${RULE}'
busy() { [ -e "$D/busy-$WARD_AGENT" ] || [ -e "$D/busy-all" ]; }
draw() {
  st='  stub status'
  busy && st='  stub status · esc to interrupt'
  [ -e "$D/shells-all" ] && st="$st · 1 shell · ↓ to manage"
  printf '\\033[2J\\033[H%s\\n❯ \\n%s\\n%s\\n\\033[2;3H' "$rule" "$rule" "$st"
}
ask() {
  printf '\\033[2J\\033[H%s\\n  Background work is running\\n  The following will stop when you exit:\\n  shell · sleep 900\\n  ❯ 1. Exit and stop tasks\\n    2. Move to background and exit\\n    3. Stay\\n  Enter to confirm · Esc to cancel\\n' "$rule"
  stty -icanon -echo min 1
  c=$(dd bs=1 count=1 2>/dev/null | od -An -c | tr -d ' ')
  stty icanon echo
  if [ "$c" = "033" ]; then echo "$WARD_AGENT: cancelled" >> "$D/typed.log"; draw; return 1; fi
  echo "$WARD_AGENT: stopped its work" >> "$D/typed.log"
}
draw
( was=x
  while :; do
    if [ -e "$D/self-$WARD_AGENT" ]; then
      rm -f "$D/self-$WARD_AGENT"
      touch "$D/busy-$WARD_AGENT"
      was=1; draw
      bun "$WARD_TEST_CLI" session restart "$WARD_AGENT" > "$D/self-out-$WARD_AGENT" 2>&1
      sleep 2
      [ -e "$D/keep-busy" ] || rm -f "$D/busy-$WARD_AGENT"
    fi
    now=0; busy && now=1
    if [ "$now" != "$was" ]; then was=$now; draw; fi
    sleep 0.1
  done ) &
loop=$!
while IFS= read -r line; do
  case "$line" in
    /exit|"/exit "*)
      if [ ! -e "$D/ignore-exit" ]; then
        if [ ! -e "$D/ask-$WARD_AGENT" ] || ask; then kill $loop 2>/dev/null; exit 0; fi
        continue
      fi ;;
  esac
  echo "$WARD_AGENT: $line" >> "$D/typed.log"
  draw
done`;

function wardEnv(extra: Record<string, string> = {}): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...process.env,
    NO_COLOR: '1',
    WARD_CLAUDE_BIN: stand,
    WARD_TMUX_SOCKET: SOCKET,
    CLAUDE_CONFIG_DIR: claudeHome,
    WARD_CONFIG_DIR: configHome,
    WARD_STATE_DIR: configHome,
    ...extra,
  };
  delete env.WARD_AGENT;
  delete env.TMUX;
  delete env.TMUX_PANE;
  return env;
}

function ward(argv: string[], extra: Record<string, string> = {}): CliResult {
  const result = Bun.spawnSync(['bun', cliPath, ...argv], { cwd: ws, env: wardEnv(extra) });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

/** Open a session detached, give it a history to resume from, and wait for its prompt. */
async function opened(
  argv: string[],
  options: { busy?: boolean } = {},
): Promise<SessionMutationShape> {
  const result = ward(['session', 'open', ...argv, '--detach', '--json']);
  if (result.exitCode !== 0) throw new Error(`ward failed (${result.exitCode}): ${result.stderr}`);
  const session = sessionMutationShape.parse(JSON.parse(result.stdout));
  if (options.busy === true) touch(`busy-${session.id}`);
  const history = join(claudeHome, 'projects', mungeCwd(ws));
  mkdirSync(history, { recursive: true });
  writeFileSync(join(history, `${nativeId(session)}.jsonl`), '{"type":"user"}\n');
  await screenSoon(session, (s) => claudeInputLine(s) !== null);
  if (options.busy === true) await screenSoon(session, (s) => s.includes('esc to interrupt'));
  return session;
}

function nativeId(session: SessionMutationShape): string {
  return (session.handle ?? '').replace(/^claude:/, '');
}

function show(id: string): SessionMutationShape {
  return sessionMutationShape.parse(JSON.parse(ward(['session', 'show', id, '--json']).stdout));
}

async function withheldSoon(id: string): Promise<SessionMutationShape> {
  for (let i = 0; i < 200; i++) {
    const shown = show(id);
    if (shown.restartWithheld !== undefined) return shown;
    await Bun.sleep(100);
  }
  let out = '';
  try {
    out = readFileSync(join(dir, `self-out-${id}`), 'utf8');
    out += ` | helper: ${readFileSync(join(dir, 'helper.log'), 'utf8')}`;
  } catch {}
  throw new Error(`session ${id} never read as withheld; its own call said: ${out}`);
}

function tmux(...args: string[]): string {
  const result = Bun.spawnSync([TMUX ?? 'tmux', '-L', SOCKET, ...args]);
  if (result.exitCode !== 0) throw new Error(`tmux ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.toString();
}

function pane(session: SessionMutationShape): string {
  return windowOption(session, '@ward_pane');
}

function windowOption(session: SessionMutationShape, option: string): string {
  return tmux('show-options', '-wv', '-t', session.live?.window ?? '', option).trim();
}

function screen(session: SessionMutationShape): string {
  return tmux('capture-pane', '-p', '-t', pane(session));
}

function inputLine(session: SessionMutationShape): string | null {
  return claudeInputLine(screen(session))?.text ?? null;
}

async function screenSoon(
  session: SessionMutationShape,
  done: (screen: string) => boolean,
): Promise<string> {
  for (let i = 0; i < 100 && !done(screen(session)); i++) await Bun.sleep(50);
  return screen(session);
}

async function lineSoon(session: SessionMutationShape, wanted = ''): Promise<string | null> {
  for (let i = 0; i < 100 && inputLine(session) !== wanted; i++) await Bun.sleep(50);
  return inputLine(session);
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

function starts(id: string): string[] {
  return logLines('starts.log').filter((line) => line.startsWith(`${id}: `));
}

async function startsSoon(id: string, count: number, ms = 10_000): Promise<string[]> {
  for (let waited = 0; waited < ms && starts(id).length < count; waited += 100) {
    await Bun.sleep(100);
  }
  return starts(id);
}

function touch(name: string): void {
  writeFileSync(join(dir, name), '');
}

function windowIds(host: string): string[] {
  return tmux('list-windows', '-t', `=${host}:`, '-F', '#{window_id}')
    .split('\n')
    .filter((line) => line !== '');
}

function panesInMode(): string[] {
  return tmux('list-panes', '-a', '-F', '#{pane_id} #{pane_in_mode}')
    .split('\n')
    .filter((line) => line.endsWith(' 1'));
}

function clientWindows(): string[] {
  return tmux('list-clients', '-F', '#{window_id}')
    .split('\n')
    .filter((line) => line !== '');
}

/** A ward verb on a real pseudo-terminal, as a human at a terminal would run it. */
function attachPty(argv: string[]) {
  let out = '';
  const decoder = new TextDecoder();
  const proc = Bun.spawn(['bun', cliPath, ...argv], {
    cwd: ws,
    env: { ...wardEnv(), TERM: 'xterm-256color' },
    terminal: {
      cols: 100,
      rows: 30,
      data(_terminal, bytes) {
        out += decoder.decode(bytes);
      },
    },
  });
  const client = { proc, output: () => out };
  clients.push(client);
  return client;
}

async function clientOnWindow(window: string, client: { output(): string }): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (clientWindows().includes(window)) return;
    await Bun.sleep(100);
  }
  throw new Error(`no client reached ${window}: ${client.output()}`);
}

beforeEach(async () => {
  applyGitTestEnv();
  caseId += 1;
  scratch ??= makeTempDir();
  ws = join(scratch, `ws-${caseId}`);
  dir = join(scratch, `run-${caseId}`);
  mkdirSync(dir, { recursive: true });
  claudeHome = join(scratch, `claude-home-${caseId}`);
  configHome = join(scratch, `config-${caseId}`);
  stand = join(scratch, `stand-in-${caseId}.sh`);
  // The helper as Ward starts it, with its output kept where a failing case can show it.
  helperLog = join(scratch, `helper-${caseId}.sh`);
  writeFileSync(helperLog, `#!/bin/sh\nbun '${cliPath}' "$@" > '${dir}/helper.log' 2>&1\n`);
  chmodSync(helperLog, 0o755);
  writeFileSync(stand, `#!/bin/sh\n${STAND_IN}\n`);
  chmodSync(stand, 0o755);
  if (TMUX !== null) {
    const env = wardEnv();
    Bun.spawnSync(
      [
        TMUX,
        '-L',
        SOCKET,
        '-f',
        '/dev/null',
        'start-server',
        ';',
        'set',
        '-s',
        'exit-empty',
        'off',
      ],
      { env },
    );
    // What every pane inherits: the stand-in's directory and the Ward a run's
    // own tool call would use — on this private server, with this case's state.
    const inherited: Record<string, string> = {
      WARD_TEST_DIR: dir,
      WARD_TEST_CLI: cliPath,
      WARD_TMUX_SOCKET: SOCKET,
      WARD_CLAUDE_BIN: stand,
      CLAUDE_CONFIG_DIR: claudeHome,
      WARD_CONFIG_DIR: configHome,
      WARD_STATE_DIR: configHome,
      WARD_RESTART_GRACE_MS: '3000',
      WARD_RESTART_HELPER: helperLog,
      NO_COLOR: '1',
    };
    for (const [key, value] of Object.entries(inherited)) {
      tmux('set-environment', '-g', key, value);
    }
  }
  await createWorkspace(ws);
  await openProject(ws, 'alpha');
  await openProject(ws, 'beta');
});

afterEach(() => {
  for (const client of clients.splice(0)) {
    if (client.proc.exitCode === null) client.proc.kill();
    client.proc.terminal?.close();
  }
  if (TMUX !== null) killServer();
});

afterAll(() => {
  if (TMUX !== null) killServer();
  if (scratch !== undefined) removeDir(scratch);
});

function killServer(): void {
  const args = [TMUX ?? 'tmux', '-L', SOCKET];
  const path = Bun.spawnSync([...args, 'display-message', '-p', '#{socket_path}'])
    .stdout.toString()
    .trim();
  Bun.spawnSync([...args, 'kill-server']);
  if (path !== '' && existsSync(path)) rmSync(path, { force: true });
}
