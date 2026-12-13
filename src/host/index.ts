// The host registry (design/0031-detached-session-hosting/): the one place
// that knows which detached hosts exist. A launch selects one by the resolved
// `agent.host` (or `--detach`); everything after it — resume's gate, close's
// teardown, show's live block — selects by the host the latest launch RECORDS,
// so a run is always looked for where it was put. tmux is recorded on the
// launch event; Rex, which the record does not name
// (design/0118-rex-host-first-slice/), is recorded by the binding its host
// keeps in this machine's Ward state, and `boundKind` reads it.
import type { HostedKind } from '../store/types.ts';
import type { HostKind, PlacementHost, SessionHost } from './host.ts';
import { rexBound, rexHost } from './rex.ts';
import { tmuxHost } from './tmux.ts';

type Env = Record<string, string | undefined>;

/**
 * The detached host a launch gets when `--detach` is asked and no host is
 * configured, and the one host the whole-workspace passes look in — the
 * restart and resume sweeps, doctor's inventory, and the refresh of floor
 * hosts' names after a rename, renumber or move. It is tmux because tmux is
 * the one host that answers the full seam ({@link SessionHost}) in this build;
 * each of those passes names one host in its report, so it widens to every
 * host an open record names when a second host answers the capabilities it
 * uses (design/0121-rex-host-replanned/, steps 6 to 8). Every verb about one
 * session asks the host that session's record names instead, and refuses by
 * capability, never by the host's name (design/0122-rex-host-seam-narrowed/).
 */
export const DEFAULT_DETACHED_KIND: HostedKind = 'tmux';

/** The host a kind names, over this environment. */
export function hostFor(kind: HostedKind, env?: Env): SessionHost;
export function hostFor(kind: HostKind, env?: Env): PlacementHost;
export function hostFor(kind: HostKind, env: Env = process.env): PlacementHost {
  switch (kind) {
    case 'tmux':
      return tmuxHost(env);
    case 'rex':
      return rexHost(env);
  }
}

/**
 * The host that holds one launch by a binding of its own, when the launch
 * event names none: Rex, when this machine placed that launch there. Reads
 * files only — no host is asked.
 */
export function boundKind(
  session: string,
  epoch: string,
  env: Env = process.env,
): HostKind | undefined {
  return rexBound(session, epoch, env) ? 'rex' : undefined;
}
