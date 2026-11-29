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
 * The command to hand the adapter, or nothing when the human turned it off
 * (`whoami.atStart: false` in the global configuration).
 */
export async function atStartCommand(): Promise<string | undefined> {
  return (await readConfig()).whoami.atStart ? AT_START_COMMAND : undefined;
}
