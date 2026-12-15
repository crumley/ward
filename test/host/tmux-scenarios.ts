// The conformance scenarios (design/0073-scripted-tmux-runner/): each drives
// the tmux host's own methods — never the CLI, never a workspace — and asserts
// what Ward makes of tmux's answers. Every one runs twice over: against a real
// tmux on a private server in the live tier, which also requires the
// recording to equal the committed transcript, and against that transcript in
// the fast tier. So each assertion here is proved on a real tmux AND kept
// cheap to run on every save.
//
// A scenario reads tmux back through `stage.tmux(...)` to show the effect of
// what the host did (an option set, a window gone); those reads are part of
// the transcript too. Waits go through `stage.waitFor`, which only a real
// tmux needs.
import { expect } from 'bun:test';
import { claudeBusy, claudeExitQuestion, claudeInputLine } from '../../src/harness/claude.ts';
import type { GroupIdentity, PlaceRequest, SessionHost } from '../../src/host/host.ts';
import { eraseArgv, typeArgv } from '../../src/host/tmux.ts';
import type { Scenario, Stage } from './scripted-tmux.ts';

export const WS = 'ws-conformance';
export const OTHER_WS = 'ws-other';
export const SILVER: GroupIdentity = { color: 'silver', emoji: '🔧', label: 'f0 workspace' };
export const BLUE: GroupIdentity = { color: 'blue', emoji: '🌊', label: 'f1 alpha' };
export const F0 = 'main-f0-workspace';
export const F1 = 'main-f1-alpha';
export const F2 = 'main-f2-beta';
const SLUGS = ['workspace', 'alpha', 'beta'];

/** A run that stays until the case ends. */
export const STAYING = ['sleep', '600'];
/** A run that fails at once. */
export const FAILING = ['sh', '-c', 'exit 3'];

/** A placement request as the Ward side builds one: the floor's group, the session's tags. */
export function request(
  stage: Pick<Stage, 'scratch'>,
  session: string,
  options: {
    floor?: number;
    command?: readonly string[];
    name?: string;
    identity?: GroupIdentity;
    env?: Record<string, string>;
  } = {},
): PlaceRequest {
  const floor = options.floor ?? 0;
  return {
    group: { workspace: WS, floor },
    naming: {
      name: options.name ?? `main-f${floor}-${SLUGS[floor] ?? 'x'}`,
      title: `main f${floor}`,
      ...(options.identity === undefined ? {} : { identity: options.identity }),
    },
    tags: { session, epoch: epoch(session) },
    label: session,
    cwd: stage.scratch,
    env: { WARD_AGENT: session, ...options.env },
    command: options.command ?? STAYING,
    version: '0.1.0',
  };
}

/** A run that stays until `stage.touch(cue)`, then exits 0 — a human leaving it the ordinary way. */
export function leaving(stage: Stage, cue: string): string[] {
  return ['sh', '-c', `while [ ! -e '${stage.scratch}/${cue}' ]; do sleep 0.1; done`];
}

export const RULE = '─'.repeat(40);

/**
 * A stand-in for a harness at its prompt: a rule, the prompt mark, a rule, a
 * status row, with the cursor left after the mark so the terminal echoes what
 * is typed there; every line submitted is logged to `typed.log`.
 */
export function asking(stage: Stage): string[] {
  const stub = stage.stub(
    'asking',
    [
      `rule='${RULE}'`,
      `draw() { printf '\\033[2J\\033[H%s\\n❯ \\n%s\\n  stub status\\n\\033[2;3H' "$rule" "$rule"; }`,
      'draw',
      'while IFS= read -r line; do',
      // printf, not echo: a POSIX sh's echo reads backslashes in the line.
      `  printf '%s: %s\\n' "$WARD_AGENT" "$line" >> '${stage.scratch}/typed.log'`,
      '  draw',
      'done',
    ].join('\n'),
  );
  return ['sh', stub];
}

/**
 * A stand-in at its prompt, as {@link asking}, that draws a question over it
 * the moment `cue` appears — a permission prompt arriving between Ward's
 * read-back and its submitting key. Whatever line it is then handed is
 * logged, as an answer would be taken.
 */
export function interrupted(stage: Stage, cue: string): string[] {
  const stub = stage.stub(
    'interrupted',
    [
      `rule='${RULE}'`,
      `printf '\\033[2J\\033[H%s\\n❯ \\n%s\\n  stub status\\n\\033[2;3H' "$rule" "$rule"`,
      `( while [ ! -e '${stage.scratch}/${cue}' ]; do sleep 0.02; done`,
      `  printf '\\033[2J\\033[H%s\\n Bash command\\n Do you want to proceed?\\n ❯ 1. Yes\\n   2. No\\n' "$rule" ) &`,
      'while IFS= read -r line; do',
      `  echo "$WARD_AGENT: $line" >> '${stage.scratch}/typed.log'`,
      'done',
    ].join('\n'),
  );
  return ['sh', stub];
}

/** A stand-in asking a question with options: no input line on its screen. */
export function questioning(stage: Stage): string[] {
  const stub = stage.stub(
    'question',
    [
      `printf '\\033[2J\\033[H${RULE}\\n Bash command\\n Do you want to proceed?\\n ❯ 1. Yes\\n   2. No\\n'`,
      'while IFS= read -r line; do',
      `  echo "$WARD_AGENT: $line" >> '${stage.scratch}/typed.log'`,
      'done',
    ].join('\n'),
  );
  return ['sh', stub];
}

/**
 * A stand-in showing Claude Code's background-work question — the one `/exit`
 * raises while background shells run (design/0102-restart-at-real-prompts/) —
 * reading single keys: Escape cancels it and draws the prompt again, logged as
 * `cancelled`; any other key is logged as what it would have taken.
 */
export function askingToStop(stage: Stage): string[] {
  const stub = stage.stub(
    'asking-to-stop',
    [
      `rule='${RULE}'`,
      "q='  Background work is running\\n  The following will stop when you exit:\\n  shell · sleep 900\\n  ❯ 1. Exit and stop tasks\\n    2. Move to background and exit\\n    3. Stay\\n  Enter to confirm · Esc to cancel\\n'",
      `printf "\\033[2J\\033[H%s\\n$q" "$rule"`,
      'stty -icanon -echo min 1',
      'while :; do',
      '  c=$(dd bs=1 count=1 2>/dev/null | od -An -c | tr -d " ")',
      '  if [ "$c" = "033" ]; then',
      `    echo cancelled >> '${stage.scratch}/typed.log'`,
      `    printf '\\033[2J\\033[H%s\\n❯ \\n%s\\n  stub status\\n\\033[2;3H' "$rule" "$rule"`,
      '  else',
      `    echo "key $c" >> '${stage.scratch}/typed.log'`,
      '  fi',
      'done',
    ].join('\n'),
  );
  return ['sh', stub];
}

export const SCENARIOS: readonly Scenario[] = [
  {
    name: 'place-a-host',
    run(stage) {
      const host = stage.host();
      expect(host.check().usable).toBe(true);
      host.prepare();
      const coord = host.place(request(stage, 'coord', { identity: SILVER }));
      expect(coord).toEqual({
        group: F0,
        window: expect.stringMatching(/^@\d+$/),
        createdGroup: true,
      });
      // The host is stamped, titled, and dressed — session options, its own.
      expect(sessionOption(stage, F0, '@ward_workspace')).toBe(WS);
      expect(sessionOption(stage, F0, '@ward_floor')).toBe('0');
      expect(sessionOption(stage, F0, '@ward_version')).toBe('0.1.0');
      expect(sessionOption(stage, F0, 'detach-on-destroy')).toBe('off');
      expect(sessionOption(stage, F0, 'set-titles')).toBe('on');
      expect(sessionOption(stage, F0, 'status-style')).toBe('bg=colour250,fg=colour16');
      expect(sessionOption(stage, F0, '@ward_emoji')).toBe('🔧');
      expect(stage.tmux('show-options', '-gv', 'set-titles').trim()).toBe('off');
      // The window is tagged, keeps a failed exit only, and keeps its name.
      expect(windowOption(stage, coord.window, '@ward_session')).toBe('coord');
      expect(windowOption(stage, coord.window, '@ward_epoch')).toBe(epoch('coord'));
      expect(windowOption(stage, coord.window, 'remain-on-exit')).toBe('failed');
      expect(windowOption(stage, coord.window, 'automatic-rename')).toBe('off');
      // The placeholder the host was born holding is gone: one window, the run's.
      expect(windowsIn(stage, F0)).toEqual(['coord']);

      // The floor's next run joins the host it finds by stamp, which is not dressed again.
      const helper = host.place(request(stage, 'helper', { identity: SILVER }));
      expect(helper).toMatchObject({ group: F0, createdGroup: false });
      // Placed after the last window, never in the slot the placeholder left:
      // a host's windows stand in the order they were placed.
      expect(windowsIn(stage, F0)).toEqual(['coord', 'helper']);
      expect(windowNames(stage, F0)).toEqual(['coord', 'helper']);

      const found = host.find('helper');
      expect(found).toEqual({
        outcome: 'answered',
        windows: [
          {
            window: helper.window,
            // Placed after the coordinator, standing after it: the index after
            // the host's last window, never the placeholder's freed slot (0).
            groups: [{ name: F0, stamp: { workspace: WS, floor: 0 }, index: 2 }],
            tags: { session: 'helper', epoch: epoch('helper') },
            dead: false,
          },
        ],
      });
      expect(host.find('nobody')).toEqual({ outcome: 'answered', windows: [] });

      // A window that ends leaves a gap; the next placed still goes last, behind
      // every window placed before it, and the gap stays.
      stage.tmux('kill-window', '-t', coord.window);
      host.place(request(stage, 'third'));
      expect(windowsIn(stage, F0)).toEqual(['helper', 'third']);
      expect(windowIndexes(stage, F0)).toEqual(['2', '3']);
    },
  },
  {
    name: 'coordinator-stays-home',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const coord = host.place(request(stage, 'coord', { identity: SILVER }));
      // Every host holds its own floor's windows and nothing else: a host
      // minted with the coordinator standing is born without it.
      const alpha = host.place(request(stage, 'alpha', { floor: 1, identity: BLUE }));
      expect(alpha).toEqual({
        group: F1,
        window: expect.stringMatching(/^@\d+$/),
        createdGroup: true,
      });
      expect(windowsIn(stage, F1)).toEqual(['alpha']);
      expect(sessionOption(stage, F1, 'status-style')).toBe('bg=colour26,fg=colour231');
      const beta = host.place(request(stage, 'beta', { floor: 2 }));
      expect(beta).toMatchObject({ group: F2, createdGroup: true });
      expect(windowsIn(stage, F2)).toEqual(['beta']);

      // A second coordinator opened with floor hosts standing joins floor 0's alone.
      const second = host.place(request(stage, 'coord-2'));
      expect(second).toMatchObject({ group: F0, createdGroup: false });
      expect(windowsIn(stage, F0)).toEqual(['coord', 'coord-2']);
      expect(windowsIn(stage, F1)).toEqual(['alpha']);
      expect(windowsIn(stage, F2)).toEqual(['beta']);
      const found = host.find('coord');
      expect(found.outcome === 'answered' && found.windows[0]?.groups.map((g) => g.name)).toEqual([
        F0,
      ]);

      // An older Ward linked the coordinator into every floor host. Such a
      // link is read as it stands, and the remedy doctor names takes it out
      // of the one host and leaves the run where it lives.
      stage.tmux('link-window', '-d', '-s', coord.window, '-t', `=${F1}:`);
      stage.tmux('link-window', '-d', '-s', coord.window, '-t', `=${F2}:`);
      const linked = host.find('coord');
      expect(
        linked.outcome === 'answered' && linked.windows[0]?.groups.map((g) => g.name).sort(),
      ).toEqual([F0, F1, F2]);
      expect(host.unlinkCommand(coord.window, F1)).toEndWith(
        `unlink-window -t '=${F1}:${coord.window}'`,
      );
      stage.tmux('unlink-window', '-t', `=${F1}:${coord.window}`);
      expect(windowsIn(stage, F1)).toEqual(['alpha']);
      // A host killed by hand only unlinks what it shared: the run goes on in its own.
      stage.tmux('kill-session', '-t', `=${F2}`);
      const after = host.find('coord');
      expect(after.outcome === 'answered' && after.windows[0]?.groups.map((g) => g.name)).toEqual([
        F0,
      ]);
      expect(host.find('beta')).toEqual({ outcome: 'answered', windows: [] });
    },
  },
  {
    // design/0089-floor-attending/: the floor's attending is the first window
    // of its host however it got there — placed first into a host that
    // already holds windows, or moved to the front where an older Ward (or a
    // late open) left it behind — on a server with no options, and on one
    // that numbers from 1 and renumbers, as a human's ~/.tmux.conf may.
    name: 'the-attending-leads',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const firstOf = (group: string) => {
        const inventory = host.inventory();
        return inventory.outcome === 'answered'
          ? inventory.groups.find((g) => g.name === group)?.first
          : undefined;
      };

      // Task windows opened before the attending; the attending placed first.
      host.place(request(stage, 'task-a', { floor: 1 }));
      host.place(request(stage, 'task-b', { floor: 1 }));
      const attending = host.place({ ...request(stage, 'attending', { floor: 1 }), first: true });
      expect(attending).toMatchObject({ group: F1, createdGroup: false });
      expect(windowsIn(stage, F1)).toEqual(['attending', 'task-a', 'task-b']);
      expect(firstOf(F1)).toBe(attending.window);
      // Everything placed after it still goes last.
      host.place(request(stage, 'task-c', { floor: 1 }));
      expect(windowsIn(stage, F1)).toEqual(['attending', 'task-a', 'task-b', 'task-c']);

      // A host minted by its attending: the placeholder goes, the attending stays first.
      const minted = host.place({ ...request(stage, 'beta', { floor: 2 }), first: true });
      expect(minted).toMatchObject({ group: F2, createdGroup: true });
      expect(windowsIn(stage, F2)).toEqual(['beta']);

      // An attending left behind (placed by an older Ward): moved to the front by
      // its id, the same pane and run, the others in their order.
      host.place(request(stage, 'beta-task', { floor: 2 }));
      stage.tmux('swap-window', '-s', `=${F2}:{start}`, '-t', `=${F2}:{end}`);
      expect(windowsIn(stage, F2)).toEqual(['beta-task', 'beta']);
      const pane = stage.tmux('display-message', '-p', '-t', minted.window, '#{pane_id}');
      expect(firstOf(F2)).not.toBe(minted.window);
      expect(host.lead(minted.window, F2)).toEqual({ outcome: 'moved' });
      expect(windowsIn(stage, F2)).toEqual(['beta', 'beta-task']);
      expect(firstOf(F2)).toBe(minted.window);
      expect(stage.tmux('display-message', '-p', '-t', minted.window, '#{pane_id}')).toBe(pane);
      // A window tmux does not hold is nothing to move.
      expect(host.lead('@999', F2)).toEqual({ outcome: 'absent' });

      // A server that numbers from 1 and renumbers: window 1 is still the first.
      stage.tmux('set-option', '-g', 'base-index', '1');
      stage.tmux('set-option', '-g', 'renumber-windows', 'on');
      const helper = host.place(request(stage, 'helper'));
      host.place(request(stage, 'helper-2'));
      const coord = host.place({ ...request(stage, 'coord'), first: true });
      expect(windowsIn(stage, F0)).toEqual(['coord', 'helper', 'helper-2']);
      expect(windowIndexes(stage, F0)).toEqual(['1', '2', '3']);
      expect(firstOf(F0)).toBe(coord.window);
      // Behind another again (a window between them ends, then the order is
      // turned about by hand): moved forward, numbered from 1 as the server says.
      stage.tmux('kill-window', '-t', helper.window);
      stage.tmux('swap-window', '-s', `=${F0}:{start}`, '-t', `=${F0}:{end}`);
      expect(windowsIn(stage, F0)).toEqual(['helper-2', 'coord']);
      expect(host.lead(coord.window, F0)).toEqual({ outcome: 'moved' });
      expect(windowsIn(stage, F0)).toEqual(['coord', 'helper-2']);
      expect(windowIndexes(stage, F0)).toEqual(['1', '2']);
      expect(firstOf(F0)).toBe(coord.window);
    },
  },
  {
    name: 'found-by-stamp',
    run(stage) {
      const host = stage.host();
      host.prepare();
      // Someone else's session wearing the name the floor's host would take: never joined.
      stage.tmux('new-session', '-d', '-s', F2, 'sleep 600');
      let refusal = '';
      try {
        host.place(request(stage, 'beta', { floor: 2 }));
      } catch (error) {
        refusal = (error as Error).message;
      }
      expect(refusal).toContain(
        `a tmux session named '${F2}' already exists and is not this workspace's floor 2 host`,
      );
      // Its remedy ends that session on the server Ward uses, quoted to paste (design/0134).
      expect(refusal).toContain(`kill-session -t '=${F2}') and open again`);
      expect(windowsIn(stage, F2)).toEqual(['']);
      // Another workspace's host of the same floor is not this one's.
      stage.tmux('new-session', '-d', '-s', 'other-f1', 'sleep 600');
      stage.tmux('set-option', '-t', '=other-f1:', '@ward_workspace', OTHER_WS);
      stage.tmux('set-option', '-t', '=other-f1:', '@ward_floor', '1');
      const alpha = host.place(request(stage, 'alpha', { floor: 1 }));
      expect(alpha).toMatchObject({ group: F1, createdGroup: true });
      // A host renamed by hand (or by a workspace that moved) is still found by its stamp.
      stage.tmux('rename-session', '-t', `=${F1}`, 'renamed-by-hand');
      const again = host.place(request(stage, 'alpha-2', { floor: 1 }));
      expect(again).toMatchObject({ group: 'renamed-by-hand', createdGroup: false });
      expect(windowsIn(stage, 'renamed-by-hand').sort()).toEqual(['alpha', 'alpha-2']);
    },
  },
  {
    name: 'restamp-a-host',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const alpha = host.place(request(stage, 'alpha', { floor: 1 }));
      // A renumbered floor's host takes its new number in place
      // (design/0081-floor-renumber/): the same session, the same window.
      expect(host.restamp(F1, 22)).toEqual({ outcome: 'restamped' });
      expect(sessionOption(stage, F1, '@ward_floor')).toBe('22');
      expect(sessionOption(stage, F1, '@ward_workspace')).toBe(WS);
      // Found by the new number: the floor's next run joins it.
      const next = host.place(request(stage, 'alpha-2', { floor: 22, name: 'main-f22-alpha' }));
      expect(next).toMatchObject({ group: F1, createdGroup: false });
      expect(host.find('alpha')).toEqual({
        outcome: 'answered',
        windows: [
          {
            window: alpha.window,
            groups: [{ name: F1, stamp: { workspace: WS, floor: 22 }, index: 1 }],
            tags: { session: 'alpha', epoch: epoch('alpha') },
            dead: false,
          },
        ],
      });
      // A host the server does not hold is not stamped, and nothing is made.
      expect(host.restamp('main-f9-x', 9)).toEqual({
        outcome: 'failed',
        reason: 'no such session: =main-f9-x:',
      });
      expect(groupNames(stage)).toEqual([F1]);
    },
  },
  {
    name: 'close-a-window',
    run(stage) {
      const host = stage.host();
      host.prepare();
      host.place(request(stage, 'coord'));
      const helper = host.place(request(stage, 'helper'));
      expect(host.close(helper.window, 'someone-else')).toEqual({
        outcome: 'refused',
        reason: `window ${helper.window} carries 'helper', not 'someone-else'`,
      });
      expect(windowsIn(stage, F0).sort()).toEqual(['coord', 'helper']);
      expect(host.close(helper.window, 'helper')).toEqual({ outcome: 'closed' });
      expect(windowsIn(stage, F0)).toEqual(['coord']);
      // Closing a window tmux no longer holds is never an error: tmux answers
      // a read of it with an empty line and exit 0 (display-message's target
      // may fail), and the empty window id is what says it has gone.
      expect(host.close(helper.window, 'helper')).toEqual({ outcome: 'absent' });
      // A window that carries no tag is not Ward's to end.
      const human = stage.tmux('new-window', '-d', '-P', '-F', '#{window_id}', '-t', `=${F0}:`);
      expect(host.close(human.trim(), 'coord')).toEqual({
        outcome: 'refused',
        reason: `window ${human.trim()} carries no session tag, not 'coord'`,
      });
      // With no server at all there is nothing to end.
      stage.tmux('kill-server');
      expect(host.close(helper.window, 'helper')).toEqual({ outcome: 'absent' });
    },
  },
  {
    name: 'how-runs-end',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const failed = host.place(request(stage, 'failed', { command: FAILING }));
      const clean = host.place(request(stage, 'clean', { command: leaving(stage, 'leave-clean') }));
      stage.waitFor('the failed run to end', () => paneDead(stage, failed.window));
      // A pane a human splits off beside the run (ahead of it) says nothing about the run.
      stage.tmux('split-window', '-d', '-b', '-t', failed.window, 'sleep 600');
      expect(host.find('failed')).toMatchObject({
        outcome: 'answered',
        windows: [{ window: failed.window, dead: true, exitStatus: 3 }],
      });
      // A clean exit takes its window with it: nothing is found.
      stage.touch('leave-clean');
      stage.waitFor('the clean run to close its window', () => !hasWindow(stage, clean.window));
      expect(host.find('clean')).toEqual({ outcome: 'answered', windows: [] });

      // A window an older Ward made keeps every exit; the refresh brings a
      // running one to today's rule, and leaves a dead one as it stands.
      const older = host.place(request(stage, 'older', { command: leaving(stage, 'leave-older') }));
      const kept = host.place(request(stage, 'kept', { command: leaving(stage, 'leave-kept') }));
      for (const window of [older.window, kept.window]) {
        stage.tmux('set-option', '-w', '-t', window, 'remain-on-exit', 'on');
      }
      stage.touch('leave-kept');
      stage.waitFor('the kept run to end', () => paneDead(stage, kept.window));
      expect(
        host.rename({
          groups: [],
          windows: [
            { window: older.window, label: 'older', running: true },
            { window: kept.window, label: 'kept', running: false },
          ],
        }),
      ).toEqual({ groups: [], views: [], failed: [], themed: [] });
      expect(windowOption(stage, older.window, 'remain-on-exit')).toBe('failed');
      expect(windowOption(stage, kept.window, 'remain-on-exit')).toBe('on');
      stage.touch('leave-older');
      stage.waitFor('the older run to close its window', () => !hasWindow(stage, older.window));
      expect(host.find('older')).toEqual({ outcome: 'answered', windows: [] });
      expect(host.find('kept')).toMatchObject({
        outcome: 'answered',
        windows: [{ window: kept.window, dead: true, exitStatus: 0 }],
      });

      // The inventory holds the host and every tagged window, dead ones included.
      const inventory = host.inventory();
      expect(inventory).toEqual({
        outcome: 'answered',
        groups: [
          {
            name: F0,
            stamp: { workspace: WS, floor: 0 },
            clients: 0,
            windows: 2,
            // The window standing first, which an attending must be (0089).
            first: failed.window,
            created: expect.any(Number),
            version: '0.1.0',
          },
        ],
        windows: [
          {
            window: failed.window,
            tags: { session: 'failed', epoch: epoch('failed') },
            groups: [F0],
            dead: true,
            exitStatus: 3,
          },
          {
            window: kept.window,
            tags: { session: 'kept', epoch: epoch('kept') },
            groups: [F0],
            dead: true,
            exitStatus: 0,
          },
        ],
      });
      // What every new window inherits is read from the server, never changed.
      stage.tmux('set-environment', '-g', 'CLAUDECODE', '1');
      const inherited = host.inheritedEnv();
      expect(inherited.outcome === 'answered' && [...inherited.names].sort()).toEqual([
        'CLAUDECODE',
        'HOME',
        'LANG',
        'PATH',
        'PWD',
        'SHELL',
      ]);
    },
  },
  {
    name: 'a-server-with-no-session',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const only = host.place(request(stage, 'only'));
      stage.tmux('kill-window', '-t', only.window);
      // The server outlives its last host (the hygiene preamble), and holding
      // nothing is an empty answer — never could-not-determine.
      expect(stage.tmuxReply('list-sessions')).toMatchObject({ exitCode: 0, stdout: '' });
      expect(host.find('only')).toEqual({ outcome: 'answered', windows: [] });
      expect(host.inventory()).toEqual({ outcome: 'answered', groups: [], windows: [] });
      expect(host.inheritedEnv().outcome).toBe('answered');
      // And the next placement mints the host again.
      expect(host.place(request(stage, 'again'))).toMatchObject({ group: F0, createdGroup: true });
    },
  },
  {
    name: 'no-server-at-all',
    server: false,
    run(stage) {
      const host = stage.host();
      // No server is an empty answer to every read, and nothing to act on.
      expect(host.find('coord')).toEqual({ outcome: 'answered', windows: [] });
      expect(host.inventory()).toEqual({ outcome: 'answered', groups: [], windows: [] });
      expect(host.inheritedEnv()).toEqual({ outcome: 'answered', names: [] });
      expect(host.close('@999', 'coord')).toEqual({ outcome: 'absent' });
      expect(
        host.typeLine({ window: '@999', session: 'coord', text: 'hi', inputLine: claudeInputLine }),
      ).toEqual({ outcome: 'absent' });
      expect(
        host.rename({
          groups: [{ name: F0, naming: { name: F0, title: 'main f0' } }],
          windows: [],
        }),
      ).toEqual({ groups: [], views: [], failed: [], themed: [] });
      // The preamble starts one, and it holds nothing yet.
      host.prepare();
      expect(host.find('coord')).toEqual({ outcome: 'answered', windows: [] });
    },
  },
  {
    name: 'rename-in-place',
    run(stage) {
      const host = stage.host();
      host.prepare();
      // As an older Ward named them: the host for its number, the window for its session.
      const coord = host.place(request(stage, 'coord', { name: 'ward-main-f0' }));
      const helper = host.place(request(stage, 'helper', { name: 'ward-main-f0' }));
      stage.tmux('rename-window', '-t', coord.window, 'coord-old');
      const watching = host.view({
        group: 'ward-main-f0',
        window: helper.window,
        mode: 'observe',
        workspace: WS,
        title: 'main f0',
      });
      const looking = host.view({
        group: 'ward-main-f0',
        window: coord.window,
        mode: 'attach',
        workspace: WS,
        title: 'main f0',
      });
      expect([looking.name, watching.name]).toEqual(['ward-main-f0-v1', 'ward-main-f0-o1']);
      const pane = stage.tmux('display-message', '-p', '-t', coord.window, '#{pane_id}');

      const renamed = host.rename({
        groups: [
          {
            name: 'ward-main-f0',
            naming: { name: F0, title: 'main f0', identity: SILVER },
            views: [
              { name: looking.name, mode: 'attach' },
              { name: watching.name, mode: 'observe' },
            ],
          },
          // A group the server does not hold is passed over.
          { name: 'ward-main-f9', naming: { name: 'main-f9-x', title: 'main f9' } },
        ],
        windows: [
          { window: coord.window, label: 'coord', running: true },
          { window: '@999', label: 'nothing', running: true },
        ],
      });
      expect(renamed).toEqual({
        groups: [{ from: 'ward-main-f0', to: F0 }],
        views: [
          { from: 'ward-main-f0-v1', to: `${F0}-v1` },
          { from: 'ward-main-f0-o1', to: `${F0}-o1` },
        ],
        failed: [expect.stringMatching(/^@999: can't find window/)],
        themed: [{ group: F0, views: [`${F0}-v1`, `${F0}-o1`] }],
      });
      expect(groupNames(stage)).toEqual([F0, `${F0}-o1`, `${F0}-v1`]);
      expect(windowNames(stage, F0)).toEqual(['coord', 'helper']);
      // In place: the same pane, still the same run.
      expect(stage.tmux('display-message', '-p', '-t', coord.window, '#{pane_id}')).toBe(pane);
      expect(sessionOption(stage, `${F0}-o1`, 'set-titles-string')).toStartWith(
        '🔧 #{window_name} · main f0 (observing)',
      );
      expect(sessionOption(stage, `${F0}-v1`, 'status-style')).toBe('bg=colour250,fg=colour16');

      // A name another session already wears is left to it: the host keeps its own.
      stage.tmux('new-session', '-d', '-s', 'main-f0-taken', 'sleep 600');
      expect(
        host.rename({
          groups: [{ name: F0, naming: { name: 'main-f0-taken', title: 'main f0' } }],
          windows: [],
        }),
      ).toEqual({ groups: [], views: [], failed: [], themed: [] });
      expect(groupNames(stage)).toContain(F0);
    },
  },
  {
    name: 'views',
    async run(stage) {
      const host = stage.host();
      host.prepare();
      host.place(request(stage, 'coord'));
      const helper = host.place(request(stage, 'helper'));
      const attach = (window: string) =>
        host.view({ group: F0, window, mode: 'attach', workspace: WS, title: 'main f0' });
      const observe = (window: string) =>
        host.view({
          group: F0,
          window,
          mode: 'observe',
          workspace: WS,
          title: 'main f0',
          identity: SILVER,
        });

      // An attach view shares the host's windows with its own current one.
      const one = attach(helper.window);
      expect(one).toEqual({ name: `${F0}-v1`, mode: 'attach' });
      expect(sessionOption(stage, one.name, '@ward_view')).toBe(WS);
      expect(
        stage.tmux('display-message', '-p', '-t', `=${one.name}:`, '#{window_id}').trim(),
      ).toBe(helper.window);
      expect(attach(helper.window).name).toBe(`${F0}-v2`);
      // A name some session already wears is skipped.
      stage.tmux('new-session', '-d', '-s', `${F0}-v3`, 'sleep 600');
      expect(attach(helper.window).name).toBe(`${F0}-v4`);
      // An observe view holds the one window, beside a placeholder with no entry.
      const watching = observe(helper.window);
      expect(watching).toEqual({ name: `${F0}-o1`, mode: 'observe' });
      expect(windowsIn(stage, watching.name)).toEqual(['', 'helper']);
      expect(sessionOption(stage, watching.name, 'status-style')).toBe('bg=colour250,fg=colour16');
      // The inventory tells a view from a host by its stamp, and says what an
      // attach view looks at; the stranger wearing a view's name is neither.
      const inventory = host.inventory();
      expect(inventory.outcome).toBe('answered');
      const rows = inventory.outcome === 'answered' ? inventory.groups : [];
      expect(rows.map((row) => [row.name, row.viewOf, row.viewHost])).toEqual([
        [F0, undefined, undefined],
        [`${F0}-o1`, WS, undefined],
        [`${F0}-v1`, WS, F0],
        [`${F0}-v2`, WS, F0],
        [`${F0}-v3`, undefined, undefined],
        [`${F0}-v4`, WS, F0],
      ]);

      // A view of a window that is not there is refused, and the view made
      // for it is ended: tmux makes the session before it fails to find the
      // window, so neither kind is left behind for doctor to call leftover.
      expect(() => observe('@999')).toThrow(
        "tmux could not make a view of @999: can't find window",
      );
      expect(() => attach('@999')).toThrow("tmux could not make a view of @999: can't find window");
      expect(groupNames(stage)).not.toContain(`${F0}-o2`);
      expect(groupNames(stage)).not.toContain(`${F0}-v5`);

      // Entering from no terminal: tmux refuses the client, and Ward ends the view after it.
      expect(await host.enter(one)).toBe(1);
      expect(groupNames(stage)).not.toContain(one.name);
      expect(await host.enter(watching)).toBe(1);
      expect(groupNames(stage)).not.toContain(watching.name);
      // From inside this server an attach SWITCHES the caller's client, and
      // nothing is left for Ward to end — the view ends with its client.
      const inside = stage.host({ TMUX: `${stage.socketPath},1,0` });
      expect(await inside.enter({ name: `${F0}-v2`, mode: 'attach' })).toBe(1);
      expect(groupNames(stage)).toContain(`${F0}-v2`);
      // An observe from inside still attaches a client of its own.
      const watchingInside = observe(helper.window);
      expect(await inside.enter(watchingInside)).toBe(1);
      expect(groupNames(stage)).not.toContain(watchingInside.name);

      // A view its client left by switching to another session runs no hook
      // of its own (design/0076-tmux-remaining-races/): the next view made in
      // the workspace ends it — joined, and nobody in it. A view not yet
      // joined (another Ward's, on its way) and another workspace's are left.
      stage.tmux('set-option', '-t', `=${F0}-v2:`, '@ward_joined', '1');
      stage.tmux('new-session', '-d', '-t', F0, '-s', 'elsewhere-v1');
      stage.tmux('set-option', '-t', '=elsewhere-v1:', '@ward_view', OTHER_WS);
      stage.tmux('set-option', '-t', '=elsewhere-v1:', '@ward_joined', '1');
      // (v1 was ended when its client was refused, above: the new view takes its name.)
      expect(attach(helper.window).name).toBe(`${F0}-v1`);
      expect(groupNames(stage)).toEqual(['elsewhere-v1', F0, `${F0}-v1`, `${F0}-v3`, `${F0}-v4`]);
    },
  },
  {
    name: 'typing-a-line',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const target = host.place(request(stage, 'target', { command: asking(stage) }));
      const pane = windowOption(stage, target.window, '@ward_pane');
      const line = () =>
        claudeInputLine(stage.peek('capture-pane', '-p', '-t', pane))?.text ?? null;
      const type = (text: string, session = 'target', window = target.window) =>
        host.typeLine({ window, session, text, inputLine: claudeInputLine });
      // The stand-in's answers to the host's keys — the echo of a typed line,
      // the redraw once one is submitted, the line after an erase — reach the
      // screen before the host reads it again (see sameCall, below).
      const answers = (
        ...screens: [match: (argv: readonly string[]) => boolean, line: string][]
      ) => {
        for (const [match, wanted] of screens) {
          stage.settleAfter(match, () => line() === wanted);
        }
      };
      const typing = (text: string) => sameCall(typeArgv(pane, text));
      stage.waitFor('the prompt', () => line() === '');

      // Typed, read back alone on the line, submitted once.
      answers([typing('hello there'), 'hello there'], [submitting, '']);
      expect(type('hello there')).toEqual({ outcome: 'typed' });
      stage.waitFor('the line to be read', () => stage.read('typed.log') !== '');
      if (stage.live) expect(stage.read('typed.log')).toBe('target: hello there\n');

      // Every character a regular expression or a tmux format treats
      // specially survives the check tmux makes before it sends the key.
      stage.waitFor('the prompt again', () => line() === '');
      const awkward = '[ward] a,b}{#x (y) $z ^q |r *s +t ?u .v \\\\w #{session_name} ....';
      answers([typing(awkward), awkward], [submitting, '']);
      expect(type(awkward)).toEqual({ outcome: 'typed' });
      stage.waitFor('the awkward line to be read', () => stage.read('typed.log').includes('....'));
      if (stage.live) {
        expect(stage.read('typed.log')).toBe(`target: hello there\ntarget: ${awkward}\n`);
      }

      // Someone's words already on the line are put back as they were.
      stage.waitFor('the prompt again', () => line() === '');
      stage.tmux('send-keys', '-t', pane, '-l', '--', 'half a thought');
      stage.waitFor('the words on the line', () => line() === 'half a thought');
      answers(
        [typing('hello'), 'half a thoughthello'],
        [sameCall(eraseArgv(pane, 'hello'.length)), 'half a thought'],
      );
      expect(type('hello')).toEqual({
        outcome: 'withheld',
        reason: 'its input line already held text — put back as it was',
        why: 'draft',
      });
      expect(claudeInputLine(stage.tmux('capture-pane', '-p', '-t', pane))?.text).toBe(
        'half a thought',
      );

      // A window someone is scrolling is not typed into.
      stage.tmux('copy-mode', '-t', pane);
      expect(type('hello')).toEqual({
        outcome: 'withheld',
        reason: 'someone is scrolling its window (copy mode)',
      });
      stage.tmux('send-keys', '-t', pane, '-X', 'cancel');
      // Nor a window that carries another session's tag.
      expect(type('hello', 'someone-else')).toEqual({
        outcome: 'withheld',
        reason: `window ${target.window} carries 'target', not 'someone-else'`,
      });

      // A question on the screen is never typed into.
      const asked = host.place(request(stage, 'asked', { command: questioning(stage) }));
      stage.waitFor('the question', () =>
        stage.peek('capture-pane', '-p', '-t', asked.window).includes('Do you want to proceed?'),
      );
      expect(type('hello', 'asked', asked.window)).toEqual({
        outcome: 'withheld',
        reason: 'its screen does not show an input line',
        why: 'no-prompt',
      });
      // A run that has ended is not typed into; a window that is gone is absent.
      const ended = host.place(request(stage, 'ended', { command: FAILING }));
      stage.waitFor('the run to end', () => paneDead(stage, ended.window));
      expect(type('hello', 'ended', ended.window)).toEqual({
        outcome: 'withheld',
        reason: 'its run has ended',
      });
      // A window that carries the session's tag but names no pane for its run
      // is not typed into, and the refusal says what is missing.
      stage.tmux('set-option', '-wu', '-t', ended.window, '@ward_pane');
      expect(type('hello', 'ended', ended.window)).toEqual({
        outcome: 'withheld',
        reason: `window ${ended.window} carries 'ended' but names no pane for its run`,
      });
      // A window tmux no longer holds reads back blank (see close-a-window):
      // absent, never typed into.
      stage.tmux('kill-window', '-t', ended.window);
      expect(type('hello', 'ended', ended.window)).toEqual({ outcome: 'absent' });
      if (stage.live) expect(stage.read('typed.log')).toContain('target: hello there\n');
    },
  },
  {
    // design/0076-tmux-remaining-races/: a question that arrives after the
    // line reads back, and before the submitting key, never takes that key.
    // The hold puts the question on the screen at the worst instant — just
    // before the host's submitting call reaches tmux.
    name: 'a-question-before-the-key',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const target = host.place(request(stage, 'target', { command: interrupted(stage, 'ask') }));
      const pane = windowOption(stage, target.window, '@ward_pane');
      const screen = () => stage.peek('capture-pane', '-p', '-t', pane);
      stage.waitFor('the prompt', () => claudeInputLine(screen())?.text === '');
      // The echo is on the screen before the host reads the line back (see sameCall, below).
      stage.settleAfter(
        sameCall(typeArgv(pane, 'hello there')),
        () => claudeInputLine(screen())?.text === 'hello there',
      );
      stage.holdBefore(
        (argv) => argv.some((arg) => arg.includes('Enter')),
        () => {
          stage.touch('ask');
          return screen().includes('Do you want to proceed?');
        },
      );
      expect(
        host.typeLine({
          window: target.window,
          session: 'target',
          text: 'hello there',
          inputLine: claudeInputLine,
        }),
      ).toEqual({
        outcome: 'unknown',
        reason:
          'its screen changed before the line could be submitted — not submitted; ' +
          'the typed text may remain on its input line',
      });
      // The question was never answered: no key reached the run.
      if (stage.live) {
        Bun.sleepSync(300);
        expect(stage.read('typed.log')).toBe('');
      }
    },
  },
  {
    // design/0091-session-restart/: a run ended by its own exit line, kept by
    // a hold, and started again in the very window and pane it had.
    name: 'restarting-in-place',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const target = host.place(request(stage, 'target', { command: exiting(stage) }));
      const pane = windowOption(stage, target.window, '@ward_pane');
      const index = () =>
        stage.tmux('display-message', '-p', '-t', target.window, '#{window_index}').trim();
      stage.waitFor(
        'the prompt',
        () => claudeInputLine(stage.peek('capture-pane', '-p', '-t', pane)) !== null,
      );
      const before = index();

      // Read: the screen shows the stand-in's idle input line.
      const read = host.screen(target.window, 'target');
      expect(read.outcome).toBe('read');
      const screen = read.outcome === 'read' ? read.screen : '';
      expect(claudeInputLine(screen)?.text).toBe('');
      expect(claudeBusy(screen)).toBe(false);
      // Another session's tag is no screen of this one.
      expect(host.screen(target.window, 'someone-else').outcome).toBe('absent');

      // Hold, then end it with its exit line: the pane stays, dead, status 0.
      expect(host.hold(target.window)).toBe(true);
      expect(windowOption(stage, target.window, 'remain-on-exit')).toBe('on');
      stage.settleAfter(sameCall(typeArgv(pane, '/exit')), () => {
        const shown = stage.peek('capture-pane', '-p', '-t', pane);
        return claudeInputLine(shown)?.text === '/exit' || paneDead(stage, target.window);
      });
      stage.settleAfter(submitting, () => paneDead(stage, target.window));
      expect(
        host.typeLine({
          window: target.window,
          session: 'target',
          text: '/exit',
          inputLine: claudeInputLine,
          ready: (s) => !claudeBusy(s),
        }),
      ).toEqual({ outcome: 'typed' });
      stage.waitFor('the run to end', () => paneDead(stage, target.window));
      expect(
        stage.tmux('display-message', '-p', '-t', target.window, '#{pane_dead_status}').trim(),
      ).toBe('0');
      expect(host.screen(target.window, 'target')).toEqual({
        outcome: 'absent',
        reason: 'its run has ended',
      });

      // Started again where it stood: same window, pane and index; new tags; the rule back.
      host.relaunch({
        window: target.window,
        session: 'target',
        tags: { session: 'target', epoch: epoch('target-again') },
        label: 'target again',
        cwd: stage.scratch,
        env: { WARD_AGENT: 'target' },
        command: STAYING,
      });
      expect(windowOption(stage, target.window, '@ward_pane')).toBe(pane);
      expect(windowOption(stage, target.window, '@ward_epoch')).toBe(epoch('target-again'));
      expect(windowOption(stage, target.window, 'remain-on-exit')).toBe('failed');
      expect(index()).toBe(before);
      expect(stage.tmux('display-message', '-p', '-t', target.window, '#{pane_dead}').trim()).toBe(
        '0',
      );
      // A window no longer this session's is not started again.
      expect(() =>
        host.relaunch({
          window: target.window,
          session: 'someone-else',
          tags: { session: 'someone-else', epoch: epoch('x') },
          label: 'x',
          cwd: stage.scratch,
          env: {},
          command: STAYING,
        }),
      ).toThrow("is not session someone-else's run any more");

      // A hold taken back puts the window to the exit rule again.
      expect(host.hold(target.window)).toBe(true);
      expect(host.release(target.window)).toBe(true);
      expect(windowOption(stage, target.window, 'remain-on-exit')).toBe('failed');
    },
  },
  {
    // design/0091-session-restart/: a busy run is never sent its exit line.
    name: 'typing-the-exit-while-busy',
    run(stage) {
      const host = stage.host();
      host.prepare();
      stage.touch('busy');
      const target = host.place(request(stage, 'target', { command: exiting(stage) }));
      const pane = windowOption(stage, target.window, '@ward_pane');
      stage.waitFor('the busy prompt', () =>
        stage.peek('capture-pane', '-p', '-t', pane).includes('esc to interrupt'),
      );
      const read = host.screen(target.window, 'target');
      expect(read.outcome === 'read' && claudeBusy(read.screen)).toBe(true);
      expect(
        host.typeLine({
          window: target.window,
          session: 'target',
          text: '/exit',
          inputLine: claudeInputLine,
          ready: (s) => !claudeBusy(s),
        }),
      ).toEqual({ outcome: 'withheld', reason: 'its run is in the middle of a turn', why: 'busy' });
      // Nothing was typed: the line is as it was, and the run goes on.
      expect(claudeInputLine(stage.tmux('capture-pane', '-p', '-t', pane))?.text).toBe('');
      expect(stage.tmux('display-message', '-p', '-t', target.window, '#{pane_dead}').trim()).toBe(
        '0',
      );
    },
  },
  {
    // design/0102-restart-at-real-prompts/: the background-work question an
    // exit raised is dismissed with Escape alone, guarded as the submitting
    // key is, and seen gone; a screen without it is sent no key.
    name: 'dismissing-a-question',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const target = host.place(request(stage, 'target', { command: askingToStop(stage) }));
      const pane = windowOption(stage, target.window, '@ward_pane');
      const screen = () => stage.peek('capture-pane', '-p', '-t', pane);
      stage.waitFor('the question', () => claudeExitQuestion(screen()) !== null);
      stage.settleAfter(
        (argv) => argv[0] === 'if-shell' && argv.some((word) => word.includes(' Escape')),
        () => claudeInputLine(screen()) !== null,
      );
      const dismiss = () =>
        host.dismiss({
          window: target.window,
          session: 'target',
          key: 'Escape',
          question: claudeExitQuestion,
        });
      expect(dismiss()).toEqual({ outcome: 'dismissed' });
      stage.waitFor('the cancel to be read', () => stage.read('typed.log') !== '');
      if (stage.live) expect(stage.read('typed.log')).toBe('cancelled\n');
      expect(claudeInputLine(stage.tmux('capture-pane', '-p', '-t', pane))?.text).toBe('');
      // Nothing left to dismiss: no key is sent.
      expect(dismiss()).toEqual({ outcome: 'none' });
      // Another session's tag is no question of this one.
      expect(
        host.dismiss({
          window: target.window,
          session: 'someone-else',
          key: 'Escape',
          question: claudeExitQuestion,
        }),
      ).toEqual({ outcome: 'absent' });
      if (stage.live) expect(stage.read('typed.log')).toBe('cancelled\n');
    },
  },
  {
    // design/0091-session-restart/: a background job of the server's own,
    // silent whatever it does, and the window a caller's pane stands in.
    name: 'a-detached-helper',
    run(stage) {
      const host = stage.host();
      host.prepare();
      const target = host.place(request(stage, 'target'));
      const pane = windowOption(stage, target.window, '@ward_pane');
      // The job runs in its directory, under exactly the environment given.
      host.runDetached(['sh', '-c', 'echo "$GREETING #1" > ran'], stage.scratch, {
        GREETING: 'hello',
        PATH: '/usr/bin:/bin',
      });
      stage.waitFor('the job', () => stage.read('ran') !== '');
      if (stage.live) expect(stage.read('ran')).toBe('hello #1\n');
      // One that prints and fails leaves no pane in a mode (measured: tmux
      // would otherwise show its output over a pane in view mode).
      host.runDetached(['sh', '-c', 'echo noisy; echo x > failed; exit 3'], stage.scratch, {
        PATH: '/usr/bin:/bin',
      });
      stage.waitFor('the failing job', () => stage.read('failed') !== '');
      if (stage.live) Bun.sleepSync(400);
      expect(lines(stage.tmux('list-panes', '-a', '-F', '#{pane_in_mode}'))).toEqual(['0']);
      // The caller's pane names its window — on this server only.
      expect(host.callerWindow({ TMUX: `${stage.socketPath},1,0`, TMUX_PANE: pane })).toBe(
        target.window,
      );
      expect(host.callerWindow({ TMUX: '/tmp/elsewhere,1,0', TMUX_PANE: pane })).toBeUndefined();
      expect(host.callerWindow({})).toBeUndefined();
    },
  },
];

/**
 * A stand-in for a harness at its prompt, as {@link asking}, that exits 0 when
 * it is handed `/exit` — and draws its status row with Claude Code's busy
 * clause while the file `busy` stands in the scratch directory.
 */
export function exiting(stage: Stage): string[] {
  const stub = stage.stub(
    'exiting',
    [
      `rule='${RULE}'`,
      'draw() {',
      "  st='  stub status'",
      `  [ -e '${stage.scratch}/busy' ] && st='  stub status · esc to interrupt'`,
      `  printf '\\033[2J\\033[H%s\\n❯ \\n%s\\n%s\\n\\033[2;3H' "$rule" "$rule" "$st"`,
      '}',
      'draw',
      'while IFS= read -r line; do',
      '  [ "$line" = "/exit" ] && exit 0',
      `  printf '%s: %s\\n' "$WARD_AGENT" "$line" >> '${stage.scratch}/typed.log'`,
      '  draw',
      'done',
    ].join('\n'),
  );
  return ['sh', stub];
}

// -- a pane's answers, settled ----------------------------------------------------

// A stand-in answers a key a moment after tmux sends it: the terminal echoes
// typed characters, and a submitted line is read and the screen redrawn. The
// host reads the screen back in a poll (typeLine), and the recording keeps
// every read that differs from the one before — so a read that landed before
// the answer, and the poll after it, would be in a slow machine's recording
// and not in a quick one's. `stage.settleAfter` lets each of these calls
// return only once its answer is on the screen: the host's next read is then
// the settled one on every machine. That the host waits out a slow answer is
// shown by fault cases in tmux-scripted.test.ts, where the number of polls is
// the script's to set.

/** A host call equal to `argv`. */
function sameCall(argv: readonly string[]): (call: readonly string[]) => boolean {
  return (call) => call.length === argv.length && call.every((word, i) => word === argv[i]);
}

/** The host's submitting call (submitArgv): the guarded Enter. */
function submitting(call: readonly string[]): boolean {
  return call[0] === 'if-shell' && call.some((word) => word.includes(' Enter'));
}

// -- reads of tmux, as the scenario's own ----------------------------------------

export function epoch(session: string): string {
  const n = [...session].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 60;
  return `2026-11-18T00:00:${String(n).padStart(2, '0')}.000Z`;
}

function sessionOption(stage: Stage, group: string, option: string): string {
  return stage.tmux('show-options', '-v', '-t', `=${group}:`, option).trim();
}

function windowOption(stage: Stage, window: string, option: string): string {
  return stage.tmux('show-options', '-wv', '-t', window, option).trim();
}

function windowsIn(stage: Stage, group: string): string[] {
  return lines(stage.tmux('list-windows', '-t', `=${group}:`, '-F', '#{@ward_session}'), true);
}

function windowIndexes(stage: Stage, group: string): string[] {
  return lines(stage.tmux('list-windows', '-t', `=${group}:`, '-F', '#{window_index}'));
}

function windowNames(stage: Stage, group: string): string[] {
  return lines(stage.tmux('list-windows', '-t', `=${group}:`, '-F', '#{window_name}'));
}

function groupNames(stage: Stage): string[] {
  return lines(stage.tmux('list-sessions', '-F', '#{session_name}')).sort();
}

function paneDead(stage: Stage, window: string): boolean {
  return stage.peek('display-message', '-p', '-t', window, '#{pane_dead}').trim() === '1';
}

function hasWindow(stage: Stage, window: string): boolean {
  return lines(stage.peek('list-windows', '-a', '-F', '#{window_id}')).includes(window);
}

function lines(text: string, keepEmpty = false): string[] {
  const all = text.split('\n');
  if (all.at(-1) === '') all.pop();
  return keepEmpty ? all : all.filter((line) => line !== '');
}

/** The scenario a name names — for a fault case built on its transcript. */
export function scenario(name: string): Scenario {
  const found = SCENARIOS.find((each) => each.name === name);
  if (found === undefined) throw new Error(`no scenario ${name}`);
  return found;
}

export type { SessionHost };
