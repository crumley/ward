// A task's close closes the floor sessions working it
// (design/0129-task-close-closes-floor-sessions/,
// intent/01-concepts/03-work-lifecycle.md, Completion, step 6). This module is
// the run's half, in three parts the close calls in order:
//
// 1. FINDING — the open floor (project-scope) sessions whose current task is
//    the one closing, never the floor's attending.
// 2. PLANNING — read-only, before anything mutates: how each one's run stands,
//    by restart's own reading (designs 0091, 0102, and 0128 for a Rex-hosted
//    run: its own program status, then its screen; a run Rex brought back
//    after its own restart is read the same way, design 0131). A run mid-turn, at a
//    question, holding background work, or one Ward cannot read (unless the
//    operator said `--assume-idle`) refuses the whole close, naming every one.
// 3. ENDING — under the close's store lock, before its first write: each live,
//    idle run is ended as a restart ends it (the exit line typed through the
//    read-back, which is where a draft on its line is found). The record
//    writes and the window teardown are the close's own (src/workspace/tasks.ts).
import { WardError } from '../errors.ts';
import { readMachine } from '../global/machine.ts';
import { adapterForHandle } from '../harness/index.ts';
import { type HostKind, type PlacementHost, restarting, type SessionHost } from '../host/host.ts';
import { sessionScopeOf } from '../store/types.ts';
import { taskAddress } from '../workspace/address.ts';
import type { FoundTask } from '../workspace/scan.ts';
import { readTasks } from '../workspace/scan.ts';
import {
  type Continuation,
  canPickUp,
  continueClosedSession,
  findSession,
  type OpenSessionListing,
  readAllSessions,
  workingTaskOf,
} from '../workspace/sessions.ts';
import { hostedBy, hostForKind } from './host.ts';
import { isAttending } from './placement.ts';
import { assessOpenSessions, endIdleRun, RestartRefused, type RestartRow } from './restart.ts';
import { resumeRunOf } from './run.ts';

type Env = Record<string, string | undefined>;

/** Who is asking: the declared session and the harness run the command stands in. */
export interface CloseCaller {
  readonly session?: string | undefined;
  readonly handle?: string | undefined;
}

export interface WorkingOptions {
  /** A host to use instead of the real one of its kind (the tests' fake). */
  readonly host?: PlacementHost;
  readonly env?: Env;
  /**
   * The operator's word that every run the close would end sits idle at an
   * empty prompt (`--assume-idle`): it stands in for a reading Ward cannot
   * make — a foreground run, another machine's, a harness whose idle or exit
   * this build cannot read, a Rex run's line — and never against one it made.
   */
  readonly assumeIdle?: boolean;
  readonly caller?: CloseCaller;
}

/**
 * How a closing floor session's run is ended:
 *
 * - `exit` — live and idle: its exit line typed at its prompt, then its window ended;
 * - `window` — live, its window ended without the exit line: the operator's
 *   word where Ward cannot end the harness itself, or a run that has written
 *   no history (there is nothing to resume, and nothing to lose);
 * - `none` — nothing of it runs here to end: it exited or is gone, or it ran in
 *   the foreground or on another machine and the operator said it is idle.
 */
export type Ending = 'exit' | 'window' | 'none';

export interface ClosingSession {
  readonly listing: OpenSessionListing;
  readonly ending: Ending;
  /** One clause: how its run stood. */
  readonly detail: string;
  /** Whether that rests on the operator's word (`--assume-idle`). */
  readonly assumed: boolean;
}

export interface NotIdle {
  readonly id: string;
  readonly reason: string;
  /** Whether `--assume-idle` would pass it — a reading Ward cannot make, not one it made. */
  readonly assumable: boolean;
}

export interface WorkingPlan {
  readonly closing: readonly ClosingSession[];
  readonly refused: readonly NotIdle[];
}

/**
 * The open floor sessions working `task` now — their trail's current task is
 * this one — leaving out the floor's attending, which a task's close never
 * closes (it was opened for the floor, not for any task).
 */
export async function floorSessionsWorking(
  root: string,
  task: FoundTask,
): Promise<OpenSessionListing[]> {
  const all = await readAllSessions(root);
  const tasks = await readTasks(root);
  return all.filter(
    ({ record }) =>
      record.state === 'open' &&
      sessionScopeOf(record) === 'project' &&
      workingTaskOf(record, tasks)?.dir === task.dir &&
      !isAttending(record, all),
  );
}

/** Read how each run stands, and write nothing. */
export async function planWorking(
  root: string,
  listings: readonly OpenSessionListing[],
  options: WorkingOptions = {},
): Promise<WorkingPlan> {
  const env = options.env ?? process.env;
  const assumeIdle = options.assumeIdle === true;
  const machine = (await readMachine()).name;
  const closing: ClosingSession[] = [];
  const refused: NotIdle[] = [];
  const close = (listing: OpenSessionListing, ending: Ending, detail: string, assumed = false) =>
    closing.push({ listing, ending, detail, assumed });
  const refuse = (listing: OpenSessionListing, reason: string, assumable: boolean) =>
    refused.push({ id: listing.record.id, reason, assumable });
  // Unreadable: refused, or closed as said on the operator's word.
  const unreadable = (listing: OpenSessionListing, ending: Ending, why: string) => {
    if (assumeIdle) close(listing, ending, `${why}; idle on your word`, true);
    else refuse(listing, why, true);
  };
  const hostedRuns: OpenSessionListing[] = [];
  for (const listing of listings) {
    const { record } = listing;
    const mine =
      (options.caller?.session !== undefined && options.caller.session === record.id) ||
      (options.caller?.handle !== undefined && options.caller.handle === record.handle);
    if (mine) {
      // The close was asked from inside this run, so the run is mid-turn by
      // definition: ending it would end the close with it.
      refuse(
        listing,
        'this close is running inside it, so its run is in the middle of a turn — close the ' +
          'task from another window',
        false,
      );
      continue;
    }
    const kind = hostedBy(record);
    if (record.machine !== undefined && record.machine !== machine) {
      unreadable(
        listing,
        'none',
        `it ran on ${record.machine}, where Ward cannot read it from here`,
      );
      continue;
    }
    if (kind === undefined) {
      unreadable(
        listing,
        'none',
        'its last run was in the foreground, where Ward cannot read whether it is idle or end it',
      );
      continue;
    }
    hostedRuns.push(listing);
  }
  // Every hosted run by restart's own reading, in the host its record names
  // (design/0128-rex-host-restart/): its own report where the host keeps one,
  // its screen, and — as its exit line is typed — a draft.
  const usable = new Map<string, boolean>();
  const readable: OpenSessionListing[] = [];
  for (const listing of hostedRuns) {
    const kind = hostedBy(listing.record) as HostKind;
    if (!usable.has(kind)) usable.set(kind, hostForKind(kind, options.host, env).check().usable);
    // No server here: nothing Ward placed there can be running on this machine.
    if (usable.get(kind) === true) readable.push(listing);
    else close(listing, 'none', `no ${kind} here, so not running`);
  }
  if (readable.length > 0) {
    const rows = await assessOpenSessions(root, readable, {
      ...(options.host === undefined ? {} : { host: options.host as SessionHost }),
      env,
      assumeIdle,
    });
    for (const [index, row] of rows.entries()) {
      settle(readable[index] as OpenSessionListing, row);
    }
  }
  return { closing, refused };

  function callerWindow(kind: HostKind): string | undefined {
    return restarting(hostForKind(kind, options.host, env))?.callerWindow(env);
  }

  function settle(listing: OpenSessionListing, row: RestartRow): void {
    switch (row.step) {
      case 'restart':
        close(
          listing,
          'exit',
          row.idle === 'assumed' ? 'idle on your word' : 'idle at its prompt',
          row.idle === 'assumed',
        );
        return;
      case 'not-running':
        close(listing, 'none', 'not running');
        return;
      case 'no-history':
        close(listing, 'window', 'its harness wrote no history, so there is nothing to resume');
        return;
      case 'elsewhere':
        unreadable(listing, 'none', row.detail);
        return;
      case 'unsupported': {
        // A run the host brought back by itself after its own restart is the
        // session's live run by its evidence (design/0131-rex-host-restore-and-reboot/):
        // assessed, and ended by its exit line, as any run. Restart's reading
        // never sets it apart, so nothing here does either.
        // The caller stands in its window (a host with no helper says so here).
        if (
          callerWindow(row.live.kind) !== undefined &&
          callerWindow(row.live.kind) === row.live.window
        ) {
          refuse(
            listing,
            'this close is running in its window, so its run is in the middle of a turn — close the task from another window',
            false,
          );
          return;
        }
        const adapter = adapterForHandle(listing.record.handle);
        const name = adapter?.name ?? `handle '${listing.record.handle ?? ''}'`;
        if (adapter?.exitLine === undefined || adapter.inputLine === undefined) {
          unreadable(listing, 'window', `this build cannot end a ${name} run at its prompt`);
        } else {
          unreadable(listing, 'exit', `this build cannot tell whether a ${name} run is idle`);
        }
        return;
      }
      case 'self':
        refuse(
          listing,
          'this close is running in its window, so its run is in the middle of a turn — close ' +
            'the task from another window',
          false,
        );
        return;
      case 'busy':
        // Restart's own clause ("in the middle of a turn", "it reports itself
        // working"), without the advice it adds for a restart.
        refuse(listing, row.detail.split(' — ')[0] ?? 'in the middle of a turn', false);
        return;
      case 'no-prompt':
        refuse(listing, 'its screen shows a question or a dialog waiting on its human', false);
        return;
      case 'background':
        refuse(
          listing,
          `it holds background work (${row.work ?? 'shown on its screen'}) that ending it would stop`,
          false,
        );
        return;
      case 'draft':
        refuse(listing, 'its input line holds a draft', false);
        return;
      case 'unknown':
        refuse(listing, row.detail, false);
        return;
    }
  }
}

/**
 * The refusal of a close a working session's run stops: every one named, how
 * to make each idle, and — when Ward only could not read them — the override.
 */
export function notIdleRefusal(
  task: FoundTask,
  refused: readonly NotIdle[],
  ended: readonly string[] = [],
): WardError {
  const address = taskAddress(task);
  // Each line names its own session's commands, filled in, so every one
  // pastes as it stands (design/0134-plain-tmux-suggestions/).
  const lines = refused.map(
    (one) =>
      `  ${one.id}: ${one.reason} — join it: ward session attach ${one.id}; ` +
      `or close it: ward session close ${one.id}`,
  );
  const assumable = refused.every((one) => one.assumable);
  const after =
    ended.length === 0
      ? ''
      : `\nThe run${ended.length === 1 ? '' : 's'} of ${ended.join(', ')} ` +
        `${ended.length === 1 ? 'was' : 'were'} already ended at ${ended.length === 1 ? 'its' : 'their'} ` +
        'prompt before this was found; each session is still open and its conversation intact: ' +
        ended.map((id) => `ward session resume ${id}`).join('; ');
  return new WardError(
    `cannot close task ${address} — a floor session working it is not idle, and nothing was ` +
      `closed:\n${lines.join('\n')}\n` +
      'Let each come to rest at an empty prompt, or close it yourself, then close the task again' +
      (assumable
        ? `; or, when you have looked and each sits idle at an empty prompt: ward task close ${address} --assume-idle`
        : '') +
      after,
  );
}

/**
 * End each `exit` run as a restart ends it, one after another. A run that
 * turns out not to be idle as its exit line is typed — a draft on its line,
 * a background-work question, a turn that began — refuses the close with the
 * runs already ended named: their sessions are still open and resumable.
 */
export async function endWorkingRuns(
  root: string,
  task: FoundTask,
  closing: readonly ClosingSession[],
  options: WorkingOptions = {},
): Promise<void> {
  const ended: string[] = [];
  for (const one of closing) {
    if (one.ending !== 'exit') continue;
    const id = one.listing.record.id;
    try {
      await endIdleRun(root, id, {
        ...(options.host === undefined ? {} : { host: options.host as SessionHost }),
        ...(options.env === undefined ? {} : { env: options.env }),
        assumeIdle: options.assumeIdle === true,
      });
    } catch (error) {
      if (!(error instanceof RestartRefused)) throw error;
      const reason =
        error.step === 'draft' ? 'its input line holds a draft — put back as it was' : error.reason;
      throw notIdleRefusal(task, [{ id, reason, assumable: false }], ended);
    }
    ended.push(id);
  }
}

/**
 * `ward session resume ID` on a floor session a task's close closed
 * (design/0129-task-close-closes-floor-sessions/): open its successor on the
 * same floor, continuing the same harness run, for the caller to resume.
 * Undefined when ID names a session that is not such a one — open, closed any
 * other way, or already picked up — so the ordinary resume answers it in its
 * own words. Refused, with nothing written, when its history is on another
 * machine or not here at all: a successor that cannot be resumed would be a
 * record of nothing.
 */
export async function pickUpConversation(
  root: string,
  id: string,
): Promise<Continuation | undefined> {
  let found: OpenSessionListing;
  try {
    found = await findSession(root, id);
  } catch (error) {
    if (error instanceof WardError) return undefined;
    throw error;
  }
  if (found.record.state === 'open' || !canPickUp(found.record)) return undefined;
  const machine = (await readMachine()).name;
  const ranOn = found.record.machine;
  if (ranOn !== undefined && ranOn !== machine) {
    throw new WardError(
      `session ${id} ran on ${ranOn}, and this is ${machine} — its history is there: pick its ` +
        `conversation up on ${ranOn} with ward session resume ${id}`,
    );
  }
  const run = await resumeRunOf(root, found);
  if (run.history.outcome === 'gone') {
    throw new WardError(
      `session ${id}'s harness history is not on this machine (${run.history.path}) — there is ` +
        `no conversation to pick up, and nothing was opened; its record: ward session show ${id}`,
    );
  }
  return continueClosedSession(root, id);
}
