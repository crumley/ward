// The processes standing in a worktree a close would remove
// (design/0126-close-refuses-running-process/). A worktree removed under a
// running process — a gate, a build, an editor — pulls the files out from
// under it mid-run, and what it reports afterwards is noise. So before the
// close tears a worktree down it asks the machine which processes stand in it,
// and refuses while any does.
//
// One table of processes is read per close, without elevated rights: on Linux
// from /proc, on every other platform from `ps` and `lsof`. A process counts
// when its working directory is inside the worktree, or when its command line
// names a path inside it. What the caller cannot see (another user's
// processes) is not counted: a close removes files the caller owns, and a
// process the caller cannot list is not one the caller can stop either.
import { existsSync, readdirSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

/** One process as the table reads it. `cwd` is absent where it cannot be read. */
export interface ProcessRow {
  readonly pid: number;
  readonly ppid: number;
  readonly command: string;
  readonly cwd?: string;
}

/** The machine's processes, or the one-line reason they could not be read. */
export type ProcessTable =
  | { readonly rows: readonly ProcessRow[]; readonly helpers: readonly number[] }
  | { readonly unavailable: string };

/** A worktree to check: how messages name it, and the absolute path it stands at. */
export interface OccupiedPlace {
  readonly label: string;
  readonly path: string;
}

/** A process standing in a worktree, and how it was found to stand there. */
export interface Occupant {
  readonly pid: number;
  readonly command: string;
  readonly place: string;
  readonly by: 'working directory' | 'command line';
}

export interface Occupancy {
  /** The processes a close must wait for. */
  readonly running: readonly Occupant[];
  /**
   * The caller's own ancestry standing there — the shell the close was typed
   * in, the harness that ran it. They are left standing in a removed
   * directory rather than counted, or nobody could close from inside.
   */
  readonly own: readonly Occupant[];
}

/**
 * Which processes stand in any of `places`. `self` is the asking process: it
 * and its ancestors are the caller (`own`), and the table's helpers (the `ps`
 * and `lsof` it spawned to read the table) are not counted at all.
 */
export function occupantsOf(
  table: { readonly rows: readonly ProcessRow[]; readonly helpers: readonly number[] },
  places: readonly OccupiedPlace[],
  self: number,
): Occupancy {
  const byPid = new Map(table.rows.map((row) => [row.pid, row]));
  const ancestry = new Set<number>();
  for (let pid: number | undefined = self; pid !== undefined && !ancestry.has(pid); ) {
    ancestry.add(pid);
    const parent: number | undefined = byPid.get(pid)?.ppid;
    pid = parent === undefined || parent <= 0 ? undefined : parent;
  }
  const helpers = new Set(table.helpers);
  const candidates = places.map((place) => ({ place, paths: spellings(place.path) }));
  const running: Occupant[] = [];
  const own: Occupant[] = [];
  for (const row of table.rows) {
    if (helpers.has(row.pid)) continue;
    const found = standsIn(row, candidates);
    if (found === undefined) continue;
    (ancestry.has(row.pid) ? own : running).push(found);
  }
  return { running, own };
}

function standsIn(
  row: ProcessRow,
  candidates: readonly { place: OccupiedPlace; paths: readonly string[] }[],
): Occupant | undefined {
  const at = (place: OccupiedPlace, by: Occupant['by']): Occupant => ({
    pid: row.pid,
    command: row.command,
    place: place.label,
    by,
  });
  for (const { place, paths } of candidates) {
    if (row.cwd !== undefined && paths.some((path) => within(row.cwd as string, path))) {
      return at(place, 'working directory');
    }
  }
  for (const { place, paths } of candidates) {
    if (paths.some((path) => names(row.command, path))) return at(place, 'command line');
  }
  return undefined;
}

/** The path as given and as the kernel reports it (macOS's /tmp is /private/tmp). */
function spellings(path: string): string[] {
  const out = [path];
  try {
    const real = realpathSync(path);
    if (real !== path) out.push(real);
  } catch {
    // Gone already: the spelling given is all there is to match.
  }
  return out;
}

function within(dir: string, path: string): boolean {
  return dir === path || dir.startsWith(`${path}/`);
}

/** Whether a command line names `path` or a path beneath it, as a whole word. */
function names(command: string, path: string): boolean {
  for (let at = command.indexOf(path); at !== -1; at = command.indexOf(path, at + 1)) {
    const next = command[at + path.length];
    if (next === undefined || next === '/' || next === ' ' || next === '"' || next === "'") {
      return true;
    }
  }
  return false;
}

/** A command line short enough for one line of a refusal. */
export function shortCommand(command: string, max = 72): string {
  const flat = command.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

// -- reading the table ----------------------------------------------------

/**
 * Read this machine's processes. Linux answers from /proc (`WARD_PROC_ROOT`
 * moves it, for tests); every other platform from `ps` and `lsof`
 * (`WARD_LSOF` names the lsof to run, for tests).
 */
export function readProcessTable(env: NodeJS.ProcessEnv = process.env): ProcessTable {
  if (process.platform === 'linux') return readProcTable(env.WARD_PROC_ROOT ?? '/proc');
  return readPsLsofTable(env);
}

/**
 * Whether this machine can list its processes, asked as cheaply as the
 * platform allows (design/0127-doctor-and-wording-followups/): /proc is read
 * whole, since that spawns nothing; elsewhere `ps` and `lsof` run the same
 * flags as a close's read, narrowed to the asking process, so a doctor run
 * pays two short spawns rather than a full table. `read` names how a close
 * reads the table; `unavailable` is the reason a close would print.
 */
export function probeProcessTable(
  env: NodeJS.ProcessEnv = process.env,
): { readonly read: string } | { readonly unavailable: string } {
  if (process.platform === 'linux') {
    const root = env.WARD_PROC_ROOT ?? '/proc';
    const table = readProcTable(root);
    return 'unavailable' in table ? table : { read: `from ${root}` };
  }
  const table = readPsLsofTable(env, process.pid);
  return 'unavailable' in table ? table : { read: 'with ps and lsof' };
}

/** The table from a /proc tree: one directory per pid, with `stat`, `cmdline` and `cwd`. */
export function readProcTable(procRoot: string): ProcessTable {
  let entries: string[];
  try {
    entries = readdirSync(procRoot).filter((name) => /^\d+$/.test(name));
  } catch (error) {
    return { unavailable: `cannot read ${procRoot} (${(error as Error).message})` };
  }
  if (entries.length === 0) return { unavailable: `${procRoot} lists no processes` };
  const rows: ProcessRow[] = [];
  for (const name of entries) {
    const dir = join(procRoot, name);
    const ppid = procParent(dir);
    if (ppid === undefined) continue; // it ended while being read
    const command = procCommand(dir);
    let cwd: string | undefined;
    try {
      cwd = readlinkSync(join(dir, 'cwd'));
    } catch {
      cwd = undefined; // another user's process, or a kernel thread
    }
    rows.push({ pid: Number(name), ppid, command, ...(cwd === undefined ? {} : { cwd }) });
  }
  return { rows, helpers: [] };
}

function procParent(dir: string): number | undefined {
  try {
    // `pid (comm) state ppid …` — comm may hold spaces and parentheses, so
    // the fields are read after its last closing parenthesis.
    const stat = readFileSync(join(dir, 'stat'), 'utf8');
    const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
    return Number.isInteger(ppid) ? ppid : undefined;
  } catch {
    return undefined;
  }
}

function procCommand(dir: string): string {
  try {
    const argv = readFileSync(join(dir, 'cmdline'), 'utf8')
      .split('\0')
      .filter((arg) => arg !== '');
    if (argv.length > 0) return argv.join(' ');
  } catch {
    // fall through to the short name
  }
  try {
    return `[${readFileSync(join(dir, 'comm'), 'utf8').trim()}]`;
  } catch {
    return '?';
  }
}

/** The table from `ps` and `lsof` — every process, or only `only` (doctor's probe). */
function readPsLsofTable(env: NodeJS.ProcessEnv, only?: number): ProcessTable {
  const lsof = lsofPath(env);
  if (lsof === undefined) return { unavailable: 'lsof was not found on PATH or at /usr/sbin/lsof' };
  const ps =
    Bun.which('ps', { PATH: env.PATH ?? '' }) ?? (existsSync('/bin/ps') ? '/bin/ps' : undefined);
  if (ps === undefined) return { unavailable: 'ps was not found on PATH or at /bin/ps' };
  const which = only === undefined ? ['-axww'] : ['-ww', '-p', String(only)];
  const listed = spawn([ps, ...which, '-o', 'pid=,ppid=,command='], env);
  if (listed.error !== undefined) return { unavailable: `ps failed: ${listed.error}` };
  // `-d cwd` lists every visible process's working directory in one pass;
  // `+D DIR` would walk the tree instead, which is slow on a worktree with
  // installed dependencies. lsof exits 1 when some process could not be read,
  // so its output, not its status, decides.
  const narrowed = only === undefined ? [] : ['-a', '-p', String(only)];
  const cwds = spawn([lsof, '-n', '-P', '-w', ...narrowed, '-d', 'cwd', '-F', 'pn'], env);
  if (cwds.error !== undefined && cwds.stdout === '') {
    return { unavailable: `lsof failed: ${cwds.error}` };
  }
  const where = parseLsofCwds(cwds.stdout);
  const rows = parsePs(listed.stdout).map((row) => {
    const cwd = where.get(row.pid);
    return cwd === undefined ? row : { ...row, cwd };
  });
  return { rows, helpers: [listed.pid, cwds.pid] };
}

function lsofPath(env: NodeJS.ProcessEnv): string | undefined {
  const named = env.WARD_LSOF;
  if (named !== undefined) return existsSync(named) ? named : undefined;
  return (
    Bun.which('lsof', { PATH: env.PATH ?? '' }) ??
    (existsSync('/usr/sbin/lsof') ? '/usr/sbin/lsof' : undefined)
  );
}

interface Spawned {
  readonly pid: number;
  readonly stdout: string;
  readonly error?: string;
}

function spawn(argv: string[], env: NodeJS.ProcessEnv): Spawned {
  try {
    const run = Bun.spawnSync(argv, { env, stdout: 'pipe', stderr: 'pipe' });
    const stdout = run.stdout.toString();
    if (run.exitCode === 0) return { pid: run.pid, stdout };
    const said = run.stderr.toString().trim().split('\n')[0] ?? '';
    return { pid: run.pid, stdout, error: said === '' ? `exit ${run.exitCode}` : said };
  } catch (error) {
    return { pid: -1, stdout: '', error: (error as Error).message };
  }
}

/** `ps -o pid=,ppid=,command=` rows. */
export function parsePs(stdout: string): ProcessRow[] {
  const rows: ProcessRow[] = [];
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(line);
    if (match === null) continue;
    rows.push({ pid: Number(match[1]), ppid: Number(match[2]), command: (match[3] ?? '').trim() });
  }
  return rows;
}

/** `lsof -d cwd -F pn` output: a `p<pid>` line, then the `n<path>` of its cwd. */
export function parseLsofCwds(stdout: string): Map<number, string> {
  const cwds = new Map<number, string>();
  let pid: number | undefined;
  for (const line of stdout.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid !== undefined && !cwds.has(pid)) {
      cwds.set(pid, line.slice(1));
    }
  }
  return cwds;
}
