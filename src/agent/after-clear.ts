// The run a clear begins, recorded (design/0107-record-run-after-clear/).
//
// A harness that clears a conversation can begin a new run for what follows
// — Claude Code does: `/clear` mints a new session id inside the same
// process. The session record still names the run from before, so a later
// resume, restart or `resume --all` would bring back the conversation the
// human cleared away. The command Ward passes a launched run to run at its
// boundaries (design/0106-whoami-at-start/) is the one thing that runs inside
// the new run at the moment it begins, so that is where the record is brought
// forward: same session, new handle, and a `cleared` event that keeps the
// handle it held before.
//
// It is a record write made from a harness hook, so it is narrow by
// construction. It writes only on a clear the harness itself reports; only
// from the command Ward composed for a run it launched, which names the handle
// that run was started under; only when that handle is the run the record
// has followed since (directly, or through clears this same run made); and
// only for an open session of this machine. Anything else is told nothing and
// changes nothing — a run that merely inherited the declaration is the case
// this is built to leave alone.
import { readMachine } from '../global/machine.ts';
import { adapterForHandle } from '../harness/index.ts';
import { storeLockSite, withLock } from '../store/lock.ts';
import { type SessionRecord, sessionRecordType } from '../store/types.ts';
import { commitRecords } from '../workspace/scan.ts';
import {
  heldHandles,
  type OpenSessionListing,
  readAllSessions,
  requireOpenSession,
  withEvent,
  writeSession,
} from '../workspace/sessions.ts';

/**
 * What the harness said about the boundary it ran the command at, read from
 * what it handed the command (Claude Code's hook input on stdin): which kind
 * of boundary it was, and the run it now stands in.
 */
export interface BoundaryInput {
  /** `startup`, `resume`, `clear`, `compact`, or whatever the harness names. */
  readonly source: string;
  /** The run the command runs in, as a handle. */
  readonly run: string;
}

/** What a clear did to the record — or, for every other answer, why it did nothing. */
export type ClearOutcome =
  | { readonly outcome: 'recorded'; readonly from: string; readonly to: string }
  | { readonly outcome: 'current' }
  | { readonly outcome: 'declined'; readonly reason: string };

/** How long a hook's write may wait for the store lock: well inside the harness's own bound. */
const CLEAR_LOCK_WAIT_MS = 2_000;

/**
 * Whether a clear reported in a run may move the record, and to what. Pure:
 * the record, the handle the run was launched under (named in the command
 * Ward composed for it), what the harness said, this machine, and the other
 * open sessions.
 *
 * The launched handle is what tells a clear apart from an inherited
 * declaration. `WARD_AGENT` travels to everything a run starts, so a second
 * run can carry the same id; but the command is passed on the launched
 * process's own command line, and names the handle Ward started THAT process
 * under. A clear in it is a clear of the session's conversation when the
 * record has followed that process since: its handle is the launched one, or
 * was reached from it by clears and by nothing else — no launch since.
 */
export function clearVerdict(
  record: SessionRecord,
  launchedAs: string,
  input: BoundaryInput,
  machine: string,
  others: readonly OpenSessionListing[],
): ClearOutcome {
  const declined = (reason: string): ClearOutcome => ({ outcome: 'declined', reason });
  if (input.source !== 'clear') return declined(`the boundary is a ${input.source}, not a clear`);
  if (record.state !== 'open') return declined('the session is closed');
  if (record.machine === undefined || record.machine !== machine) {
    return declined(`the session is not recorded on ${machine}`);
  }
  if (record.handle === undefined) return declined('the record carries no handle');
  if (record.handle === input.run) return { outcome: 'current' };
  const adapter = adapterForHandle(record.handle);
  if (
    adapter === null ||
    adapter.nativeId(launchedAs) === null ||
    adapter.nativeId(input.run) === null
  ) {
    return declined('the handles are not one harness');
  }
  const held = heldHandles(record);
  if (held.includes(input.run)) return declined(`${input.run} is a run this session held before`);
  if (!followsLaunch(record, launchedAs)) {
    return declined(`the record has not followed the run launched as ${launchedAs}`);
  }
  const holder = others.find(
    ({ record: other }) =>
      other.id !== record.id && other.state === 'open' && other.handle === input.run,
  );
  if (holder !== undefined) {
    return declined(`${input.run} is already the handle of ${holder.record.id}`);
  }
  return { outcome: 'recorded', from: record.handle, to: input.run };
}

/**
 * Whether the record's handle is the launched one or was reached from it by
 * clears alone. Once a clear moved the record off the launched handle, a
 * later launch (an `opened` or `resumed` event after that clear) means some
 * other process was started under a later handle, and this one's clears are
 * no longer the record's to follow.
 */
function followsLaunch(record: SessionRecord, launchedAs: string): boolean {
  if (record.handle === launchedAs) return true;
  const events = record.events ?? [];
  const leftAt = events.findIndex(
    (event) => event.event === 'cleared' && event.handle === launchedAs,
  );
  if (leftAt === -1) return false;
  return !events
    .slice(leftAt + 1)
    .some((event) => event.event === 'opened' || event.event === 'resumed');
}

/**
 * Bring the record forward after a clear, under the store lock: the verdict
 * is taken again on the record as it stands under the lock, and the write is
 * the session's new handle and a `cleared` event keeping the old one, in one
 * commit. The lock is waited on briefly — the harness is holding the run's
 * first message until this returns — and a refusal of any kind is the
 * caller's to swallow: the run starts the same either way.
 */
export async function recordRunAfterClear(
  root: string,
  id: string,
  launchedAs: string,
  input: BoundaryInput,
): Promise<ClearOutcome> {
  const machine = (await readMachine()).name;
  const site = { ...storeLockSite(root), timeoutMs: CLEAR_LOCK_WAIT_MS };
  return withLock(site, `session cleared ${id}`, async () => {
    const open = await requireOpenSession(root, id);
    const verdict = clearVerdict(
      open.record,
      launchedAs,
      input,
      machine,
      await readAllSessions(root),
    );
    if (verdict.outcome !== 'recorded') return verdict;
    const record = withEvent(
      { ...open.record, handle: verdict.to },
      { event: 'cleared', at: new Date().toISOString(), handle: verdict.from },
    );
    await writeSession(root, open.scopeDir, record);
    commitRecords(
      root,
      `Record cleared on session ${id}`,
      sessionRecordType(open.scopeDir, id).relPath,
    );
    return verdict;
  });
}
