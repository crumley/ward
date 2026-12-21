// The Rex host's conformance scenarios (design/0118-rex-host-first-slice/):
// short drives of the host's methods with their assertions, run against a
// private Rex server by the live tier (rex-conformance-live.test.ts) and
// played back from their transcripts by the fast tier (rex-scripted.test.ts).
// A scenario may not branch on `stage.live`: both runs must send the same
// calls. Waiting for a run to reach a state is `stage.waitFor`, whose reads
// are not recorded — played back, the answers that follow already show it.
import { expect } from 'bun:test';
import { claudeInputLine } from '../../src/harness/claude.ts';
import type {
  GroupNaming,
  Placement,
  PlacementHost,
  PlaceRequest,
  RecordedRuns,
  RelabelRequest,
} from '../../src/host/host.ts';
import type { RexHost } from '../../src/host/rex.ts';

export interface RexStage {
  /** Whether a real Rex server is behind this run. */
  readonly live: boolean;
  /** The scenario's scratch directory — `<scratch>` when played back. */
  readonly scratch: string;
  /** The Rex host on the stage's server, keeping its floor groups in the stage's state. */
  host(): RexHost;
  /** The same host, pointed at a server that is not running. */
  hostWithoutServer(): PlacementHost;
  /** Tell one stand-in run to do something on its next beat (see STAND_IN). */
  cue(run: string, what: string, content?: string): void;
  /**
   * Make one call of Rex's CLI as a human would — a window made by hand —
   * recorded in the transcript beside the host's own calls. Its answer's
   * stdout, as the host would read it.
   */
  byHand(argv: readonly string[]): string;
  /**
   * Wait, on a real server only, until `done` holds for the run's block —
   * read with unrecorded calls. Played back, it returns at once.
   */
  waitFor(what: string, block: string, done: (read: Peek) => boolean): void;
}

/** Unrecorded reads of one run's block, for a wait. */
export interface Peek {
  readonly program: () => string;
  readonly process: () => string;
  /** The block's screen and scrollback, as `rex capture` prints it. */
  readonly screen: () => string;
}

export interface RexScenario {
  readonly name: string;
  run(stage: RexStage): void;
}

/**
 * The stand-in run: a shell script that reports a state with OSC 7501, then
 * acts on cue files in its own directory — a state to report (the file's
 * content adds pairs, `:kind=question`), an exit status, a kill, or an exec
 * into a program that reports nothing. It stands for a harness, so the
 * transcripts never depend on one.
 */
export const STAND_IN = `#!/bin/sh
dir=$1
echo 'stand-in ready'
printf '\\033]7501;state=idle:app=stand-in\\033\\\\'
while :; do
  for s in working done blocked error idle; do
    if [ -e "$dir/$s" ]; then extra=$(cat "$dir/$s"); rm -f "$dir/$s"; printf '\\033]7501;state=%s:app=stand-in%s\\033\\\\' "$s" "$extra"; fi
  done
  if [ -e "$dir/exit" ]; then code=$(cat "$dir/exit"); rm -f "$dir/exit"; exit "$code"; fi
  if [ -e "$dir/kill" ]; then rm -f "$dir/kill"; kill -9 $$; fi
  if [ -e "$dir/exec" ]; then rm -f "$dir/exec"; exec sleep 600; fi
  sleep 0.05
done
`;

/**
 * The stand-in a restart types into (design/0128-rex-host-restart/): it
 * draws Claude Code's input line between two rules, reports idle with OSC
 * 7501, goes working — reported, and `· esc to interrupt` in its status —
 * while its cue directory holds `working`, back to idle on `idle`, and exits 0
 * when it reads the line `/exit `. Every line it reads otherwise is drawn away.
 */
export const PROMPT_STAND_IN = `#!/bin/sh
dir=$1
rule='────────────────────────────────────────'
draw() {
  st='  stub status'
  [ "$2" = working ] && st='  stub status · esc to interrupt'
  printf '\\033]7501;state=%s:app=stand-in\\033\\\\' "$2"
  printf '\\033[2J\\033[H%s\\n❯ \\n%s\\n%s\\n\\033[2;3H' "$rule" "$rule" "$st"
}
draw x idle
( while :; do
    for s in working idle; do
      if [ -e "$dir/$s" ]; then rm -f "$dir/$s"; draw x "$s"; fi
    done
    sleep 0.05
  done ) &
loop=$!
while IFS= read -r line; do
  case "$line" in /exit|"/exit "*) kill $loop; exit 0 ;; esac
  draw x idle
done
`;

/** A placement of one stand-in run, on floor 1 of a scenario's own workspace. */
export function request(stage: RexStage, workspace: string, run: string): PlaceRequest {
  const session = `${run}-1@test`;
  return {
    group: { workspace, floor: 1 },
    naming: { name: `${workspace}-f1-alpha`, title: 'f1 alpha' },
    tags: { session, epoch: '2026-12-10T12:00:00.000Z' },
    label: `f1 ${run}`,
    cwd: stage.scratch,
    env: { WARD_AGENT: session },
    command: ['/bin/sh', `${stage.scratch}/stand-in.sh`, `${stage.scratch}/cue-${run}`],
    version: '0.0.0-test',
  };
}

/** A floor-1 group's naming, wearing an emoji (design/0137-rex-floor-identity/). */
function dressedAs(name: string, emoji: string): GroupNaming {
  return { name, title: 'f1 alpha', identity: { color: 'blue', emoji, label: 'f1 alpha' } };
}

/**
 * What the session's record would say of one placement
 * (design/0124-rex-host-in-the-record/): the binding the host handed back, on
 * the launch that placed it — what every read of the run is given.
 */
export function recorded(placing: PlaceRequest, placed: Placement): RecordedRuns {
  if (placed.binding === undefined) throw new Error('the Rex host handed back no binding');
  return { group: placing.group, runs: [{ epoch: placing.tags.epoch, binding: placed.binding }] };
}

/** The prompt stand-in's placement: as {@link request}, typed into by a restart. */
function promptRequest(stage: RexStage, workspace: string, run: string): PlaceRequest {
  return {
    ...request(stage, workspace, run),
    command: ['/bin/sh', `${stage.scratch}/prompt.sh`, `${stage.scratch}/cue-${run}`],
  };
}

const lineOf = (read: Peek): string | undefined =>
  claudeInputLine(read.screen().replace(/\n$/, ''))?.text;

const rootState = (read: Peek): string | undefined =>
  (JSON.parse(read.program()) as { records: { id?: string; state: string }[] }).records.find(
    (record) => record.id === undefined,
  )?.state;

const foregroundName = (read: Peek): string | undefined =>
  (JSON.parse(read.process()) as { foreground?: { name: string } | null }).foreground?.name;

/** The epoch of a run started again after the one placed at the request's epoch. */
const LATER = '2026-12-10T12:05:00.000Z';

const ended = (read: Peek): boolean =>
  (JSON.parse(read.process()) as { last_exit: unknown }).last_exit !== null;

export const SCENARIOS: readonly RexScenario[] = [
  {
    // The slice whole: check, place into a new floor group and into the same
    // group again, find each run by its binding, read its own word as it
    // changes, close it, and find nothing after.
    name: 'place-read-close',
    run(stage) {
      const host = stage.host();
      const check = host.check();
      expect(check.usable).toBe(true);
      if (check.usable) expect(check.version).toMatch(/^rex \S+ \(api \d+\)$/);

      const first = request(stage, 'ws-place', 'one');
      const placed = host.place(first);
      expect(placed).toMatchObject({ group: 'ws-place-f1-alpha', createdGroup: true });
      // The run is named by its block, and the binding is what the record keeps.
      expect(placed.binding).toEqual({
        block: placed.window,
        hostId: expect.any(String),
        instanceId: expect.any(String),
      });
      expect(placed.binding?.hostId).not.toBe(placed.binding?.instanceId);
      const one = recorded(first, placed);
      stage.waitFor('the run reports idle', placed.window, (r) => rootState(r) === 'idle');
      expect(host.programState?.(placed.window, first.tags.session, one)).toMatchObject({
        outcome: 'reported',
        state: 'idle',
      });
      const found = host.find(first.tags.session, one);
      expect(found).toEqual({
        outcome: 'answered',
        windows: [
          {
            window: placed.window,
            groups: [{ name: 'ws-place-f1-alpha', stamp: { workspace: 'ws-place', floor: 1 } }],
            tags: first.tags,
            dead: false,
          },
        ],
      });

      stage.cue('one', 'working');
      stage.waitFor('working', placed.window, (r) => rootState(r) === 'working');
      expect(host.programState?.(placed.window, first.tags.session, one)).toMatchObject({
        state: 'working',
      });
      stage.cue('one', 'blocked', ':kind=question');
      stage.waitFor('blocked', placed.window, (r) => rootState(r) === 'blocked');
      expect(host.programState?.(placed.window, first.tags.session, one)).toMatchObject({
        outcome: 'reported',
        state: 'blocked',
        blockedOn: 'question',
      });

      // A second run on the floor stands in the group the first made.
      const second = request(stage, 'ws-place', 'two');
      const again = host.place(second);
      expect(again.group).toBe(placed.group);
      expect(again.createdGroup).toBe(false);
      expect(again.window).not.toBe(placed.window);
      const two = recorded(second, again);

      // A block the record does not bind to the session is never closed.
      expect(host.close(again.window, first.tags.session, one).outcome).toBe('refused');
      expect(host.close(placed.window, first.tags.session).outcome).toBe('refused');
      expect(host.close(placed.window, first.tags.session, one)).toEqual({ outcome: 'closed' });
      expect(host.find(first.tags.session, one)).toEqual({ outcome: 'answered', windows: [] });
      // Closed again, it is already gone: never an error.
      expect(host.close(placed.window, first.tags.session, one)).toEqual({ outcome: 'absent' });
      expect(host.close(again.window, second.tags.session, two)).toEqual({ outcome: 'closed' });
    },
  },
  {
    // Every window is kept open when its run ends, so how it ended is read
    // back — an exit status, a clean exit included, or the signal — and the
    // run's own last report is no longer its word.
    name: 'how-runs-end',
    run(stage) {
      const host = stage.host();
      const runs = [
        { run: 'failed', cue: ['exit', '3'], end: { exitStatus: 3 } },
        { run: 'killed', cue: ['kill', ''], end: { exitSignal: 'SIGKILL' } },
      ] as const;
      // A clean exit's window is closed on the next read
      // (design/0125-rex-host-real-workspace/), as tmux closes it itself: the
      // run is gone, and there is nothing left to close.
      const clean = request(stage, 'ws-ends', 'clean');
      const cleanPlaced = host.place(clean);
      const cleanRuns = recorded(clean, cleanPlaced);
      stage.waitFor('the run reports', cleanPlaced.window, (r) => rootState(r) === 'idle');
      stage.cue('clean', 'exit', '0');
      stage.waitFor('the run ends', cleanPlaced.window, ended);
      expect(host.find(clean.tags.session, cleanRuns)).toEqual({
        outcome: 'answered',
        windows: [],
      });
      expect(host.close(cleanPlaced.window, clean.tags.session, cleanRuns)).toEqual({
        outcome: 'absent',
      });
      for (const { run, cue, end } of runs) {
        const placing = request(stage, 'ws-ends', run);
        const placed = host.place(placing);
        const runs = recorded(placing, placed);
        stage.waitFor('the run reports', placed.window, (r) => rootState(r) === 'idle');
        stage.cue(run, cue[0], cue[1]);
        stage.waitFor('the run ends', placed.window, ended);
        const found = host.find(placing.tags.session, runs);
        expect(found).toMatchObject({
          outcome: 'answered',
          windows: [{ window: placed.window, dead: true, ...end }],
        });
        expect(host.programState?.(placed.window, placing.tags.session, runs)).toEqual({
          outcome: 'unreported',
          reason: 'the run has ended',
        });
        expect(host.close(placed.window, placing.tags.session, runs)).toEqual({
          outcome: 'closed',
        });
      }
    },
  },
  {
    // A report outlives the process that made it: once the run has become
    // another program, what Rex kept is not the run's word.
    name: 'a-report-not-believed',
    run(stage) {
      const host = stage.host();
      const placing = request(stage, 'ws-word', 'execs');
      const placed = host.place(placing);
      const runs = recorded(placing, placed);
      stage.waitFor('the run reports', placed.window, (r) => rootState(r) === 'idle');
      stage.cue('execs', 'exec');
      stage.waitFor('the run is sleep', placed.window, (r) => foregroundName(r) === 'sleep');
      const said = host.programState?.(placed.window, placing.tags.session, runs);
      expect(said?.outcome).toBe('unreported');
      if (said?.outcome === 'unreported') {
        expect(said.reason).toMatch(/^the report kept \(idle\) was made by .+, and sleep \(pid/);
      }
      expect(host.close(placed.window, placing.tags.session, runs)).toEqual({ outcome: 'closed' });
    },
  },
  {
    // Where a run is, by its group's and tab's labels and ids, and bringing
    // its tab to the front (design/0132-rex-host-attach-and-observe/) on a
    // server no app is connected to: the tab becomes the group's current one,
    // from the caller's own Rex terminal too, and no app is asked — said so.
    // A block the record does not bind is neither read nor focused.
    name: 'where-and-show',
    run(stage) {
      const host = stage.host();
      const first = request(stage, 'ws-show', 'one');
      const one = host.place(first);
      const second = request(stage, 'ws-show', 'two');
      const two = host.place(second);
      const runs = recorded(second, two);
      const session = second.tags.session;
      const where = host.whereIs?.(two.window, session, runs);
      if (where?.outcome !== 'read') throw new Error(`not read: ${JSON.stringify(where)}`);
      expect(where.where).toEqual({
        group: one.group,
        groupId: expect.stringMatching(/^session:/),
        tab: 'f1 two',
        tabId: expect.stringMatching(/^window:/),
        window: two.window,
      });
      const current = () =>
        (
          JSON.parse(stage.byHand(['session', 'inspect', where.where.groupId, '--json'])) as {
            active_window_id: string;
          }
        ).active_window_id;
      // Placed without focus: the group's first tab is still its current one.
      expect(current()).not.toBe(where.where.tabId);
      expect(
        host.show?.({ window: two.window, session, recorded: runs, from: one.window }),
      ).toEqual({
        outcome: 'not-shown',
        where: where.where,
        why: 'no-app',
        reason: 'no Rex app is connected to the server',
      });
      expect(current()).toBe(where.where.tabId);
      expect(host.show?.({ window: one.window, session, recorded: runs })).toMatchObject({
        outcome: 'absent',
      });
      expect(host.whereIs?.(one.window, session, runs)?.outcome).toBe('absent');
      expect(host.close(two.window, session, runs)).toEqual({ outcome: 'closed' });
      expect(host.whereIs?.(two.window, session, runs)).toEqual({
        outcome: 'absent',
        reason: 'the window is gone',
      });
      expect(host.close(one.window, first.tags.session, recorded(first, one))).toEqual({
        outcome: 'closed',
      });
    },
  },
  {
    // A run's screen, read as text, and a survey of the workspace's groups:
    // every window, the blocks it holds and the command that ends it — a
    // window made there by hand included, which no record binds.
    name: 'screen-and-survey',
    run(stage) {
      const host = stage.host();
      const first = request(stage, 'ws-survey', 'one');
      const one = host.place(first);
      const oneRuns = recorded(first, one);
      const second = request(stage, 'ws-survey', 'two');
      const two = host.place(second);
      stage.waitFor('the run reports', one.window, (r) => rootState(r) === 'idle');
      const screen = host.screen?.(one.window, first.tags.session, oneRuns);
      expect(screen?.outcome).toBe('read');
      if (screen?.outcome === 'read') expect(screen.screen).toContain('stand-in ready');
      // Only a block the record binds to the session is read.
      expect(host.screen?.(two.window, first.tags.session, oneRuns)?.outcome).toBe('absent');

      const made = JSON.parse(
        stage.byHand([
          'window',
          'new',
          '--session',
          one.group,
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
        ]),
      ) as { window_id: string; block_ids: string[] };
      const survey = host.survey?.({
        workspace: 'ws-survey',
        blocks: one.binding === undefined ? [] : [one.binding],
        names: [one.group],
      });
      expect(survey?.outcome).toBe('answered');
      if (survey?.outcome === 'answered') {
        expect(survey.groups).toEqual([one.group]);
        expect(survey.windows.map((w) => [w.label, w.blocks])).toEqual([
          ['f1 one', [one.window]],
          ['f1 two', [two.window]],
          ['by hand', made.block_ids],
        ]);
        const stray = survey.windows[2];
        expect(stray?.closeCommand).toMatch(/^rex window close --session session:\S+ /);
        expect(stray?.closeCommand.endsWith(` ${made.window_id}`)).toBe(true);
      }
      // Another workspace's survey holds none of these.
      expect(host.survey?.({ workspace: 'ws-other', blocks: [], names: [] })).toEqual({
        outcome: 'answered',
        groups: [],
        windows: [],
      });
      stage.byHand(['window', 'close', made.window_id]);
      expect(host.close(one.window, first.tags.session, oneRuns)).toEqual({ outcome: 'closed' });
      expect(host.close(two.window, second.tags.session, recorded(second, two))).toEqual({
        outcome: 'closed',
      });
    },
  },
  {
    // A restart's typing and relaunch (design/0128-rex-host-restart/): a line
    // that already held a draft is put back, a run that reports itself
    // working is typed nothing, the exit line is typed, read back and
    // submitted into an idle run whose block is held through its clean exit,
    // and the run is started again in a new block of the same window, the
    // ended block closed.
    name: 'typing-and-relaunch',
    run(stage) {
      const host = stage.host();
      const placing = promptRequest(stage, 'ws-restart', 'typed');
      const session = placing.tags.session;
      const placed = host.place(placing);
      const runs = recorded(placing, placed);
      const block = placed.window;
      stage.waitFor('the prompt', block, (r) => rootState(r) === 'idle' && lineOf(r) === '');
      const exit = { window: block, session, text: '/exit ', inputLine: claudeInputLine };

      stage.byHand(['send', '-b', block, '--', 'half']);
      stage.waitFor('the draft', block, (r) => lineOf(r) === 'half');
      expect(host.typeLine({ ...exit, recorded: runs })).toMatchObject({
        outcome: 'withheld',
        why: 'draft',
      });
      // Only a block the record binds is typed into.
      expect(host.typeLine(exit)).toMatchObject({ outcome: 'withheld' });
      stage.byHand(['send-key', '-b', block, 'backspace', 'backspace', 'backspace', 'backspace']);
      stage.waitFor('the line cleared', block, (r) => lineOf(r) === '');

      stage.cue('typed', 'working');
      stage.waitFor('working', block, (r) => rootState(r) === 'working');
      expect(host.typeLine({ ...exit, recorded: runs })).toEqual({
        outcome: 'withheld',
        reason: 'it reports itself working',
        why: 'busy',
      });
      stage.cue('typed', 'idle');
      stage.waitFor('idle', block, (r) => rootState(r) === 'idle');

      expect(host.hold(block)).toBe(true);
      expect(host.typeLine({ ...exit, recorded: runs })).toEqual({ outcome: 'typed' });
      stage.waitFor('the run ends', block, ended);
      // Held, the clean exit's window is kept for the run to come.
      expect(host.find(session, runs)).toMatchObject({
        windows: [{ window: block, dead: true, exitStatus: 0 }],
      });
      const window = (id: string) =>
        (
          JSON.parse(stage.byHand(['block', 'inspect', id, '--json'])) as {
            block: { window_id: string };
          }
        ).block.window_id;
      const before = window(block);

      const again = host.relaunch({
        window: block,
        session,
        tags: { session, epoch: LATER },
        label: placing.label,
        cwd: placing.cwd,
        env: placing.env,
        command: placing.command,
        recorded: runs,
      });
      expect(again.window).not.toBe(block);
      // The same server, in the same life: only the block is new.
      expect(again.binding).toEqual({
        block: again.window,
        hostId: placed.binding?.hostId ?? '',
        instanceId: placed.binding?.instanceId ?? '',
      });
      expect(window(again.window)).toBe(before);
      const both: RecordedRuns = {
        ...runs,
        runs: [...runs.runs, { epoch: LATER, binding: again.binding }],
      };
      stage.waitFor('the new run', again.window, (r) => rootState(r) === 'idle');
      expect(host.find(session, both)).toEqual({
        outcome: 'answered',
        windows: [
          {
            window: again.window,
            groups: [{ name: placed.group, stamp: placing.group }],
            tags: { session, epoch: LATER },
            dead: false,
          },
        ],
      });
      expect(host.close(again.window, session, both)).toEqual({ outcome: 'closed' });
    },
  },
  {
    // A floor's emoji in the names Ward gives Rex (design/0137-rex-floor-identity/):
    // a group and tab an older Ward named plain are found by id whatever they
    // are called, and brought to the floor's name in place — the group
    // `🌊 <name>`, each run's tab `🌊 <label>` — while a window no record binds
    // keeps its own. A group that wears the name after any emoji is still
    // surveyed by it, a placement in it wears the emoji from the start, an
    // identity change renames it again, and a renumber moves it to the floor's
    // new number, where the next placement finds it.
    name: 'relabel',
    run(stage) {
      const host = stage.host();
      const plain = request(stage, 'ws-relabel', 'one');
      const one = host.place(plain);
      expect(one).toMatchObject({ group: 'ws-relabel-f1-alpha', createdGroup: true });
      const oneRuns = recorded(plain, one);
      const runs: RelabelRequest['windows'][number][] = [];
      if (one.binding !== undefined) runs.push({ binding: one.binding, floor: 1, label: 'f1 one' });
      const ask = (floor: number, naming: GroupNaming, retired: [number, number][] = []) =>
        host.relabel?.({
          workspace: 'ws-relabel',
          groups: [{ floor, naming }],
          retired: new Map(retired),
          windows: runs.map((run) => ({ ...run, floor })),
        });
      const where = (run: Placement, runsOf: RecordedRuns) => {
        const read = host.whereIs?.(run.window, 'one-1@test', runsOf);
        if (read?.outcome !== 'read') throw new Error(`not read: ${JSON.stringify(read)}`);
        return read.where;
      };

      expect(ask(1, dressedAs('ws-relabel-f1-alpha', '🌊'))).toEqual({
        renamed: ['ws-relabel-f1-alpha is now 🌊 ws-relabel-f1-alpha'],
        failed: [],
        restamped: [],
        groups: [{ floor: 1, name: '🌊 ws-relabel-f1-alpha' }],
      });
      const group = where(one, oneRuns);
      expect(group).toMatchObject({ group: '🌊 ws-relabel-f1-alpha', tab: '🌊 f1 one' });
      // Asked again, nothing is renamed.
      expect(ask(1, dressedAs('ws-relabel-f1-alpha', '🌊'))?.renamed).toEqual([]);
      // A group wearing the name after an emoji is surveyed by the plain name,
      // by a machine whose state never named it.
      const survey = host.survey?.({
        workspace: 'ws-relabel-elsewhere',
        blocks: [],
        names: ['ws-relabel-f1-alpha'],
      });
      expect(survey?.outcome === 'answered' ? survey.groups : survey).toEqual([
        '🌊 ws-relabel-f1-alpha',
      ]);

      // Placed now, a run lands in the same group, its tab wearing the emoji.
      const second = {
        ...request(stage, 'ws-relabel', 'two'),
        naming: dressedAs('ws-relabel-f1-alpha', '🌊'),
      };
      const two = host.place(second);
      expect(two).toMatchObject({ group: '🌊 ws-relabel-f1-alpha', createdGroup: false });
      if (two.binding !== undefined) runs.push({ binding: two.binding, floor: 1, label: 'f1 two' });
      const madeByHand = JSON.parse(
        stage.byHand([
          'window',
          'new',
          '--session',
          group.groupId,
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
        ]),
      ) as { window_id: string };

      // The floor's identity changes: the group and every run's tab follow.
      expect(ask(1, dressedAs('ws-relabel-f1-alpha', '🐳'))?.renamed).toEqual([
        '🌊 ws-relabel-f1-alpha is now 🐳 ws-relabel-f1-alpha',
      ]);
      // The floor is renumbered 1 → 22: its group moves with it, renamed.
      expect(ask(22, dressedAs('ws-relabel-f22-alpha', '🐳'), [[1, 22]])).toEqual({
        renamed: ['🐳 ws-relabel-f1-alpha is now 🐳 ws-relabel-f22-alpha'],
        failed: [],
        restamped: ['🐳 ws-relabel-f1-alpha restamped floor 1 → 22'],
        groups: [{ floor: 22, name: '🐳 ws-relabel-f22-alpha' }],
      });
      const tabs = (
        JSON.parse(stage.byHand(['window', 'ls', '--session', group.groupId, '--json'])) as {
          label: string;
          windows: { label: string }[];
        }
      ).windows.map((window) => window.label);
      expect(tabs).toEqual(['🐳 f1 one', '🐳 f1 two', 'by hand']);
      // The next placement on floor 22 finds the group under its new number.
      const third = {
        ...request(stage, 'ws-relabel', 'three'),
        group: { workspace: 'ws-relabel', floor: 22 },
        naming: dressedAs('ws-relabel-f22-alpha', '🐳'),
      };
      const three = host.place(third);
      expect(three).toMatchObject({ group: '🐳 ws-relabel-f22-alpha', createdGroup: false });

      stage.byHand(['window', 'close', madeByHand.window_id]);
      expect(host.close(one.window, plain.tags.session, oneRuns)).toEqual({ outcome: 'closed' });
      expect(host.close(two.window, second.tags.session, recorded(second, two))).toEqual({
        outcome: 'closed',
      });
      expect(host.close(three.window, third.tags.session, recorded(third, three))).toEqual({
        outcome: 'closed',
      });
    },
  },
  {
    // No server is no host: unusable, with why and that Ward never starts one,
    // and a run placed there reads as no window — absence, not doubt.
    name: 'no-server',
    run(stage) {
      const host = stage.host();
      const placing = request(stage, 'ws-none', 'there');
      const placed = host.place(placing);
      const runs = recorded(placing, placed);
      const without = stage.hostWithoutServer();
      const check = without.check();
      expect(check.usable).toBe(false);
      if (!check.usable) {
        expect(check.reason).toContain('no Rex server is running');
        expect(check.reason).toContain('Ward never starts a Rex server');
      }
      expect(without.find(placing.tags.session, runs)).toEqual({
        outcome: 'answered',
        windows: [],
      });
      expect(host.close(placed.window, placing.tags.session, runs)).toEqual({ outcome: 'closed' });
    },
  },
];
