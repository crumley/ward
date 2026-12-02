// The pi coding agent adapter (design/0044-pi-harness/): the second
// implementation of the harness seam (src/harness/adapter.ts), and the proof
// that the seam is one — start / handle / resume / locate for `pi`
// (@earendil-works/pi-coding-agent), with everything Ward-specific staying in
// Ward exactly as it does for claude (src/harness/claude.ts).
//
// pi is close enough to claude that the shapes line up, and different in the
// two places the seam exists to absorb: it spells thinking depth `--thinking`
// (claude's `--effort`), and it keeps a run's history under a per-cwd
// directory named on its own scheme, one file per session, rather than a
// single transcript at a computed path. Model, session id, and the extra-args
// tail map straight across, which is why parity is reached without pi-shaped
// concepts leaking upward.
import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homeDir } from '../global/paths.ts';
import {
  type Env,
  flag,
  type HarnessAdapter,
  type LocateResult,
  type StartRequest,
} from './adapter.ts';
import { AT_START_FLAG } from './pi-at-start.ts';

/** The harness name recorded in every handle this adapter mints, and its prefix. */
export const PI_HARNESS = 'pi';

/** What runs when nobody configured a command: the CLI under its own name. */
export const DEFAULT_PI_COMMAND: readonly string[] = ['pi'];

/** The env override that names the program for one invocation (the test seam). */
export const PI_BIN_ENV = 'WARD_PI_BIN';

/** The handle for a pi run: the name, then its native session id. */
export function piHandle(nativeId: string): string {
  return `${PI_HARNESS}:${nativeId}`;
}

/** The native session id inside a `pi:` handle — null for anything else. */
export function piNativeId(handle: string): string | null {
  const prefix = `${PI_HARNESS}:`;
  if (!handle.startsWith(prefix)) return null;
  const id = handle.slice(prefix.length);
  return id === '' ? null : id;
}

/**
 * The pi extension that carries the at-start command (src/harness/pi-at-start.ts,
 * design/0108-pi-start-statement/): a file of this build, passed by its path,
 * so nothing is installed in pi's configuration and nothing is written. Ward
 * runs from its source, so the file stands beside this one wherever the
 * running Ward is; it is looked for at every launch and resume, because the
 * path is the running build's and a resume may be by another build than the
 * launch was.
 */
export const PI_AT_START_EXTENSION = join(import.meta.dir, 'pi-at-start.ts');

/**
 * The extension's path when it is there to pass, else null (not undefined,
 * which a caller's default would read as "look for it"). Measured on
 * pi 1.4.0: an `--extension` path that does not exist stops pi before it
 * starts (exit 1), and so does the extension's flag without the extension —
 * so neither is passed unless the file is there, and a run that cannot be
 * given the statement starts without it, as the guidance alone asks.
 */
export function piAtStartExtension(path: string = PI_AT_START_EXTENSION): string | null {
  return existsSync(path) ? path : null;
}

/**
 * The flags that give a run its at-start command: the extension, and the
 * command in the flag it registers — or nothing, when there is no command
 * (`whoami.atStart: false`) or no extension to carry it.
 */
export function piAtStartFlags(
  atStart: string | undefined,
  extension: string | null = piAtStartExtension(),
): string[] {
  if (atStart === undefined || extension === null) return [];
  return ['--extension', extension, `--${AT_START_FLAG}`, atStart];
}

/**
 * The argv of a fresh pi run, without the command that starts the CLI.
 * `--session-id <id>` is pi's externally-supplied id — "use exact project
 * session ID, creating it if missing" — so Ward assigns the handle and the
 * process is born under it, the same trick claude's adapter rests on. `--model`
 * takes pi's `provider/id[:thinking]` pattern verbatim; thinking depth is a
 * separate flag here, `--thinking`, which is the one place the argv differs
 * from claude's — the vocabulary is pi's (`off … max`), passed through unread.
 * An at-start command rides in an extension (piAtStartFlags).
 *
 * Ward's flags first, the human's `agent.args` LAST, so the tail is theirs.
 * The extension is the one flag a human's cannot take away: pi loads every
 * `--extension` it is given, and `--no-extensions` stops only the ones it
 * would have discovered itself.
 */
export function piStartArgv(
  request: StartRequest,
  extension: string | null = piAtStartExtension(),
): string[] {
  return [
    '--session-id',
    request.nativeId,
    ...flag('--name', request.name),
    ...piAtStartFlags(request.atStart, extension),
    ...flag('--model', request.model),
    ...flag('--thinking', request.effort),
    ...request.args,
  ];
}

/**
 * The argv of a resumed pi run. `--session` selects the existing session and
 * errors if it is gone — the honest resume, where `--session-id` would
 * silently mint a fresh session under the id when the history has been
 * removed. Given the file `locate` found (`history`), it is passed BY PATH,
 * so pi opens exactly the file Ward found wherever it is filed — a history
 * pi's own id lookup would not reach from the recorded working directory (a
 * teammate launcher's separate tree, design/0109-pi-histories-elsewhere/) is
 * resumed as surely as an ordinary one, and lookup and resume can never
 * disagree. Without one, the id. No model or thinking: a resumed run
 * restores what it was saved with, as for claude. `args` rides along —
 * per-invocation flags a resumed process needs as much as a fresh one — and
 * so does the at-start command, since an extension lasts only as long as its
 * process.
 */
export function piResumeArgv(
  nativeId: string,
  args: readonly string[],
  name?: string,
  atStart?: string,
  history?: string,
  extension: string | null = piAtStartExtension(),
): string[] {
  return [
    '--session',
    history ?? nativeId,
    ...flag('--name', name),
    ...piAtStartFlags(atStart, extension),
    ...args,
  ];
}

/**
 * The directory pi keeps a run's history in. Its default is per-cwd, under the
 * agent dir: `<agentDir>/sessions/--<cwd>--`, where the cwd is absolute with
 * its leading separator stripped and every `/`, `\`, or `:` turned to `-`.
 * `PI_CODING_AGENT_DIR` moves the agent dir (default `~/.pi/agent`);
 * `PI_CODING_AGENT_SESSION_DIR` replaces the WHOLE session directory with one
 * flat dir, in which case the cwd no longer shapes the path — Ward honors both,
 * so a human who moved pi's storage is not reported as having lost every run.
 */
export function piSessionDir(cwd: string, env: Env = process.env): string {
  const flat = env.PI_CODING_AGENT_SESSION_DIR;
  if (flat !== undefined && flat !== '') return resolve(flat);
  return join(piAgentDir(env), 'sessions', piSessionDirName(cwd));
}

/** pi's agent dir: `PI_CODING_AGENT_DIR`, else `~/.pi/agent`. */
export function piAgentDir(env: Env = process.env): string {
  return resolve(env.PI_CODING_AGENT_DIR ?? join(homeDir(env), '.pi', 'agent'));
}

/** The per-cwd directory name pi computes: `--<cwd, separators dashed>--`. */
export function piSessionDirName(cwd: string): string {
  return `--${resolve(cwd)
    .replace(/^[/\\]/, '')
    .replace(/[/\\:]/g, '-')}--`;
}

/**
 * Resolve a session id to its history on THIS machine — found, or gone. pi
 * names each file `<timestamp>_<session-id>.jsonl`, so the run is the file
 * whose name ends `_<id>.jsonl`. It is looked for first where pi itself files
 * a run started in the recorded directory ({@link piSessionDir}), and then
 * across the agent dir's own trees ({@link piHistoryElsewhere}), because a
 * run started with its own `--session-dir` — a teammate launcher's histories
 * under `<agentDir>/team-sessions/<key>/` — is filed there, and its id still
 * names it (design/0109-pi-histories-elsewhere/). Gone reports the pattern
 * Ward looked for first, because "we looked HERE" is what makes a gone answer
 * actionable — and gone is ordinary, since a missing directory (pi never ran
 * here, or its storage moved) is a fact reflection must be able to read,
 * never an error.
 */
export function locatePiRun(nativeId: string, cwd: string, env: Env = process.env): LocateResult {
  const dir = piSessionDir(cwd, env);
  const suffix = `_${nativeId}.jsonl`;
  for (const name of entries(dir)) {
    if (name.endsWith(suffix)) return { path: join(dir, name), outcome: 'found' };
  }
  const elsewhere = piHistoryElsewhere(nativeId, cwd, piAgentDir(env), dir);
  if (elsewhere !== null) return { path: elsewhere, outcome: 'found' };
  return { path: join(dir, `*${suffix}`), outcome: 'gone' };
}

/**
 * A run's history filed elsewhere in pi's agent dir: a file named for the id
 * one or two directories down (`<agentDir>/<tree>/<file>` or
 * `<agentDir>/<tree>/<key>/<file>`, which covers every per-cwd directory under
 * `sessions/` and a teammate launcher's `team-sessions/<key>/`), whose header
 * says it IS that session — the file's name is a claim, the header the fact
 * pi's own lookup reads. One such file is the run. Of several (copies of one
 * conversation), the one whose header names the recorded working directory;
 * when that still leaves more than one, none — Ward never chooses between two
 * copies of a conversation on a guess. Null when nothing matches. `skip` is
 * the directory already searched.
 */
export function piHistoryElsewhere(
  nativeId: string,
  cwd: string,
  agentDir: string,
  skip: string,
): string | null {
  const suffix = `_${nativeId}.jsonl`;
  const candidates: { path: string; cwd: string | undefined }[] = [];
  const look = (dir: string) => {
    if (dir === skip) return;
    for (const name of entries(dir)) {
      if (!name.endsWith(suffix)) continue;
      const header = piSessionHeader(join(dir, name));
      if (header?.id === nativeId) candidates.push({ path: join(dir, name), cwd: header.cwd });
    }
  };
  for (const tree of entries(agentDir)) {
    const top = join(agentDir, tree);
    look(top);
    for (const key of entries(top)) look(join(top, key));
  }
  if (candidates.length === 1) return candidates[0]?.path ?? null;
  const here = candidates.filter((candidate) => candidate.cwd === resolve(cwd));
  return here.length === 1 ? (here[0]?.path ?? null) : null;
}

/** The longest first line read as a session header — pi's own discovery bound. */
const HEADER_BYTES = 1024 * 1024;

/**
 * A pi history file's header — its first line, `{"type":"session","id":…,
 * "cwd":…}` — or null when the file cannot be read or does not begin with
 * one.
 */
export function piSessionHeader(path: string): { id: string; cwd: string | undefined } | null {
  let fd: number | undefined;
  try {
    fd = openSync(path, 'r');
    const buffer = Buffer.alloc(HEADER_BYTES);
    const read = readSync(fd, buffer, 0, HEADER_BYTES, 0);
    const text = buffer.subarray(0, read).toString('utf8');
    const end = text.indexOf('\n');
    const header: unknown = JSON.parse(end === -1 ? text : text.slice(0, end));
    if (typeof header !== 'object' || header === null) return null;
    const { type, id, cwd } = header as Record<string, unknown>;
    if (type !== 'session' || typeof id !== 'string') return null;
    return { id, cwd: typeof cwd === 'string' ? resolve(cwd) : undefined };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** A directory's entry names, or none when it is not one that can be read. */
function entries(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** The pi coding agent as a harness adapter — the seam's surface. */
export const piAdapter: HarnessAdapter = {
  name: PI_HARNESS,
  defaultCommand: DEFAULT_PI_COMMAND,
  binEnvVar: PI_BIN_ENV,
  // Measured on pi 1.4.0 (design/0110-unresumable-says-how-to-end/): a run
  // ended before its first message writes no session file at all.
  retentionNote:
    'pi writes no session file until a conversation has its first message, and keeps one until ' +
    'a human deletes it, so a missing one was never written (the run ended before anything was ' +
    "said), was removed, or is filed where Ward does not look — the session's own record is " +
    'what survives either way',
  handle: piHandle,
  nativeId: piNativeId,
  startArgv: piStartArgv,
  resumeArgv: (nativeId, args, name, atStart, history) =>
    piResumeArgv(nativeId, args, name, atStart, history),
  locate: locatePiRun,
  // Measured on pi 1.4.0 (design/0091-session-restart/): `/quit` at an idle
  // prompt exits 0. Without a screen reader (inputLine, busy) a pi run is
  // never typed to, so a restart refuses it as unsupported all the same.
  exitLine: '/quit',
};
