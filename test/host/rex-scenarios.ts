// The Rex host's conformance scenarios (design/0118-rex-host-first-slice/):
// short drives of the host's methods with their assertions, run against a
// private Rex server by the live tier (rex-conformance-live.test.ts) and
// played back from their transcripts by the fast tier (rex-scripted.test.ts).
// A scenario may not branch on `stage.live`: both runs must send the same
// calls. Waiting for a run to reach a state is `stage.waitFor`, whose reads
// are not recorded — played back, the answers that follow already show it.
import { expect } from 'bun:test';
import type { Placement, PlacementHost, PlaceRequest, RecordedRuns } from '../../src/host/host.ts';

export interface RexStage {
  /** Whether a real Rex server is behind this run. */
  readonly live: boolean;
  /** The scenario's scratch directory — `<scratch>` when played back. */
  readonly scratch: string;
  /** The Rex host on the stage's server, keeping its floor groups in the stage's state. */
  host(): PlacementHost;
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

/**
 * What the session's record would say of one placement
 * (design/0124-rex-host-in-the-record/): the binding the host handed back, on
 * the launch that placed it — what every read of the run is given.
 */
export function recorded(placing: PlaceRequest, placed: Placement): RecordedRuns {
  if (placed.binding === undefined) throw new Error('the Rex host handed back no binding');
  return { group: placing.group, runs: [{ epoch: placing.tags.epoch, binding: placed.binding }] };
}

const rootState = (read: Peek): string | undefined =>
  (JSON.parse(read.program()) as { records: { id?: string; state: string }[] }).records.find(
    (record) => record.id === undefined,
  )?.state;

const foregroundName = (read: Peek): string | undefined =>
  (JSON.parse(read.process()) as { foreground?: { name: string } | null }).foreground?.name;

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
