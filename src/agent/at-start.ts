// What a launched run is shown at its start (design/0106-whoami-at-start/):
// `ward whoami`, run by the harness itself when the run starts, when it is
// resumed, and when it loses its earlier turns to a clear or a compaction.
// The guidance asks every session to find out where it stands before it
// works; this makes the asking happen where the harness can do it, so the
// answer is in front of the agent at the moments it has nothing else to go
// on. It is one technique behind a baseline that needs no harness support at
// all — the verb, named in the installed guidance — and it is passed with
// the launch, per run: nothing is written to a harness's own configuration.
import { readConfig } from '../global/config.ts';

/**
 * The command a harness runs. `ward` is found on the run's own PATH, so it is
 * the build the agent's own calls reach. A `ward` that is missing, slow or
 * failing must cost the run nothing: errors are discarded, the exit is always
 * clean, and the adapter bounds how long it may take.
 */
export const AT_START_COMMAND = 'ward whoami --at-start 2>/dev/null || true';

/**
 * A handle as it may stand bare on a shell command line: a harness name, a
 * colon, and a run id. Anything else is not put on the line at all.
 */
const PLAIN_HANDLE = /^[a-z][a-z0-9-]*:[A-Za-z0-9._-]+$/u;

/**
 * The command for one launch: the plain command, naming the handle the run
 * is started under (design/0107-record-run-after-clear/). The command rides on
 * that process's own command line, so the handle in it says which run Ward
 * started there — what lets a clear inside it move the record, and what a
 * run that merely inherited the declaration does not carry.
 */
export function atStartCommandFor(handle: string | undefined): string {
  if (handle === undefined || !PLAIN_HANDLE.test(handle)) return AT_START_COMMAND;
  return `ward whoami --at-start --launched-as ${handle} 2>/dev/null || true`;
}

/**
 * The command to hand the adapter for a run started under `handle`, or
 * nothing when the human turned it off (`whoami.atStart: false` in the
 * global configuration).
 */
export async function atStartCommand(handle?: string): Promise<string | undefined> {
  return (await readConfig()).whoami.atStart ? atStartCommandFor(handle) : undefined;
}
