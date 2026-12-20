// Shared test scaffolding: hermetic git + forge environment, temp workspaces,
// and the fake `gh` the forge-probe tests point WARD_GH at.
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Pin git to an identity from the environment alone, blind to the machine's
// config files, so tests behave identically on any machine and in CI.
export const GIT_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Ward Test',
  GIT_AUTHOR_EMAIL: 'ward-test@example.com',
  GIT_COMMITTER_NAME: 'Ward Test',
  GIT_COMMITTER_EMAIL: 'ward-test@example.com',
} as const;

// Pin the forge probe to an impossible executable, the same hermetic move as
// the git config pins: no test reaches the machine's real gh unless it
// explicitly points WARD_GH at a fake (design/0009-live-forge-state/).
export const NO_GH = '/dev/null/gh';

// The same pin for qmd (design/0095-record-search/): no test reaches the
// machine's qmd, or its default index, unless it points WARD_QMD at a fake or
// at a real qmd aimed at scratch storage.
export const NO_QMD = '/dev/null/qmd';

/**
 * Pin the global configuration and state directories into a throwaway tree,
 * the same hermetic move as the git and gh pins (design/0024-global-config-registry/):
 * no test ever reads or writes the machine's real `$XDG_CONFIG_HOME` /
 * `$XDG_STATE_HOME` — or the developer's own workspace registry — unless it
 * points these at a directory of its own. Created once per test process and
 * removed at exit.
 *
 * `XDG_CONFIG_HOME` is pinned alongside them because doctor reads OTHER tools'
 * directories under it now — `fish/conf.d/ward.fish` and
 * `fish/completions/ward.fish` (design/0026-shell-staleness-doctor/) — and no
 * test may read the developer's real fish configuration. It changes nothing
 * about Ward's own directories: `WARD_CONFIG_DIR` overrides it.
 */
export const WARD_GLOBAL_ENV = ((): Readonly<Record<string, string>> => {
  const dir = mkdtempSync(join(tmpdir(), 'ward-test-global-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  return {
    WARD_CONFIG_DIR: join(dir, 'config'),
    WARD_STATE_DIR: join(dir, 'state'),
    XDG_CONFIG_HOME: join(dir, 'xdg-config'),
    // The machine a test's session ids are allocated on
    // (design/0038-machine-bound-sessions/). Pinned for the same reason the
    // git identity is: without it every id would carry the developer's
    // hostname and no assertion about one could be written down. `test` is
    // deliberately not a plausible hostname, so a real machine's name showing
    // up in an expectation is visible as the mistake it is.
    WARD_MACHINE: 'test',
    // The run a caller stands in (design/0045-agent-record-reads/): blanked,
    // so a suite run from inside Claude Code does not stamp the developer's
    // own session handle onto every record-only session it opens.
    CLAUDE_CODE_SESSION_ID: '',
    // The detached host (design/0031-detached-session-hosting/): a private
    // tmux server nothing ever starts, so doctor's read of the host — and any
    // test that reaches tmux without choosing a server of its own — sees an
    // empty server, never the developer's real tmux sessions.
    WARD_TMUX_SOCKET: `ward-test-unstarted-${process.pid}`,
    // Rex likewise (design/0136-rex-program-off-path/): a server nothing ever
    // starts, so a test that reaches Rex without choosing a server of its own
    // — and Ward now finds rex at its install location off PATH — never
    // reaches the developer's own Rex.
    WARD_REX_SERVER: `unix://${join(dir, 'rex-unstarted', 'rex.sock')}`,
  };
})();

export function applyGitTestEnv(): void {
  Object.assign(process.env, GIT_ENV, WARD_GLOBAL_ENV, { WARD_GH: NO_GH, WARD_QMD: NO_QMD });
}

/**
 * A throwaway directory, resolved to its real path. The realpath matters: on
 * macOS `tmpdir()` is `/var/folders/…`, a symlink to `/private/var/folders/…`,
 * and Ward resolves the paths it records and prints. Without this every
 * assertion comparing a fixture path to Ward's own output fails on macOS and
 * passes on Linux — a whole class of false reds the two-OS gate would report
 * forever.
 */
export function makeTempDir(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'ward-test-')));
}

export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export const cliPath = new URL('../src/cli/index.ts', import.meta.url).pathname;

export interface CliResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Spawn the CLI as a subprocess. NO_COLOR pins the output to plain text:
 * picocolors would otherwise enable ANSI wherever CI=true is set, making the
 * same assertion pass locally and fail in CI (design/0001-dev-foundation/).
 *
 * Spawning is for tests whose subject is the process boundary
 * (design/0074-in-process-cli-tests/); a test of the CLI's behaviour calls it
 * in-process with {@link callWard}, which answers the same.
 */
export function runWard(argv: string[], cwd: string, options: SpawnOptions = {}): CliResult {
  return spawnCli(argv, cwd, wardEnv(), options);
}

/**
 * Like runWard, but the caller controls the color/caller/forge environment:
 * the inherited NO_COLOR / FORCE_COLOR / CI / WARD_AGENT / WARD_GH are
 * cleared first, so only the row's own env decides what the CLI sees — the
 * agent-caller tests need color to be genuinely negotiable
 * (design/0005-agent-audience/) and the forge tests need gh to be genuinely
 * absent or faked (design/0009-live-forge-state/).
 */
export function runWardEnv(
  argv: string[],
  cwd: string,
  env: Record<string, string>,
  options: SpawnOptions = {},
): CliResult {
  return spawnCli(argv, cwd, wardEnvWith(env), options);
}

/** What a spawned run may add: stdin's text, piped in (a `-` argument reads it). */
export interface SpawnOptions {
  readonly stdin?: string;
}

/** What a call in-process may add to an invocation (design/0074-in-process-cli-tests/). */
export interface CallOptions extends SpawnOptions {
  /** Answer as if stdout were a terminal (no spawned run can: it has no terminal). */
  readonly tty?: boolean;
}

/**
 * runWard, in-process (design/0074-in-process-cli-tests/): the same
 * environment, the same directory, the same result — the parity suite holds
 * the two to byte-identical output — without spawning a runtime per call.
 * Calls in one process take turns, so it is safe from concurrent tests.
 */
export function callWard(
  argv: string[],
  cwd: string,
  options: CallOptions = {},
): Promise<CliResult> {
  return callCli(argv, cwd, wardEnv(), options);
}

/** runWardEnv, in-process: the caller's env decides color, caller and forge. */
export function callWardEnv(
  argv: string[],
  cwd: string,
  env: Record<string, string>,
  options: CallOptions = {},
): Promise<CliResult> {
  return callCli(argv, cwd, wardEnvWith(env), options);
}

type CliEnv = Record<string, string | undefined>;

/** runWard's environment: the test process's, made hermetic and colorless. */
function wardEnv(): CliEnv {
  return {
    ...process.env,
    NO_COLOR: '1',
    WARD_GH: NO_GH,
    WARD_QMD: NO_QMD,
    ...GIT_ENV,
    ...WARD_GLOBAL_ENV,
  };
}

/** runWardEnv's: hermetic, with the caller's own row deciding the rest. */
function wardEnvWith(env: Record<string, string>): CliEnv {
  const merged: CliEnv = {
    ...process.env,
    ...GIT_ENV,
    ...WARD_GLOBAL_ENV,
  };
  delete merged.NO_COLOR;
  delete merged.FORCE_COLOR;
  delete merged.CI;
  delete merged.WARD_AGENT;
  delete merged.WARD_GH;
  delete merged.WARD_GH_TIMEOUT_MS;
  merged.WARD_QMD = NO_QMD;
  Object.assign(merged, env);
  return merged;
}

function spawnCli(argv: string[], cwd: string, env: CliEnv, options: SpawnOptions): CliResult {
  const result = Bun.spawnSync(['bun', cliPath, ...argv], {
    cwd,
    env,
    ...(options.stdin === undefined ? {} : { stdin: Buffer.from(options.stdin) }),
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

async function callCli(
  argv: string[],
  cwd: string,
  env: CliEnv,
  options: CallOptions,
): Promise<CliResult> {
  // Imported on first use, so a file that only spawns never loads the CLI.
  const { runCli } = await import('../src/cli/in-process.ts');
  return runCli({
    argv,
    cwd,
    env,
    ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
    ...(options.tty === undefined ? {} : { stdoutIsTTY: options.tty }),
  });
}

export interface FakeClaudeBehavior {
  /** Append one JSON line per invocation here: argv, cwd, and the env Ward set. */
  readonly logFile?: string;
  /** What the stub exits with — the run's own verdict, which ward propagates. */
  readonly exitCode?: number;
}

/**
 * Write an executable stub for `WARD_CLAUDE_BIN` to point at
 * (design/0029-launched-sessions/): the same hermetic move as the fake `gh`,
 * for the same reason — no test may spawn the real Claude Code, and what the
 * suite actually needs to observe is the argv Ward built, the directory it
 * launched in, and the environment it declared. The stub records exactly that
 * and exits, so a "record then launch" assertion can read the session document
 * from inside the launched process's own run.
 */
export function writeFakeClaude(
  dir: string,
  name: string,
  behavior: FakeClaudeBehavior = {},
): string {
  const path = join(dir, name);
  const script = `#!/usr/bin/env bun
// Fake claude (test scaffolding) — see test/helpers.ts writeFakeClaude.
import { existsSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
const behavior = ${JSON.stringify(behavior)};

/** The workspace root above wherever ward launched us. */
function findRoot(from) {
  let dir = resolve(from);
  while (true) {
    if (existsSync(join(dir, '.ward'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Whether OUR session's record is already on disk — record-then-launch, observed. */
function recordSeen(id) {
  const root = findRoot(process.cwd());
  if (root === null || !id) return false;
  const containers = ['', 'tasks/*', 'projects/*', 'projects/*/tasks/*'];
  return containers.some((container) =>
    [...new Bun.Glob(join(container, 'sessions', id + '.md')).scanSync({ cwd: root })].length > 0,
  );
}

const id = process.env.WARD_AGENT ?? null;
if (behavior.logFile) {
  appendFileSync(behavior.logFile, JSON.stringify({
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    wardAgent: id,
    wardEnv: Object.keys(process.env).filter((key) => key.startsWith('WARD_')).sort(),
    recordSeen: recordSeen(id),
  }) + '\\n');
}
process.exit(behavior.exitCode ?? 0);
`;
  writeFileSync(path, script);
  chmodSync(path, 0o755);
  return path;
}

export interface FakeGhBehavior {
  /** Canned `pr view` answer per URL; 'error' exits 1. `mergeCommit` is the oid. */
  readonly responses: Record<
    string,
    | {
        state: string;
        reviewDecision?: string;
        mergeCommit?: string;
        baseRefName?: string;
        /**
         * The check rollup, in gh's own vocabulary (design/0043-task-next-surface/):
         * check runs as `{status, conclusion}` and status contexts as
         * `{state}`, exactly as gh emits them, so the probe's collapse is what
         * gets exercised. Omitted means gh reported no rollup at all (`null`) —
         * which is what keeps every pre-0043 case answering exactly as it did.
         */
        statusCheckRollup?: ReadonlyArray<Record<string, string | null>>;
      }
    | 'error'
  >;
  /** `gh auth status` verdict — 'ok' exits 0, 'error' exits 1 (unset: 1). */
  readonly auth?: 'ok' | 'error';
  /**
   * `gh pr view <BRANCH> --json url` answers, keyed by head branch — the
   * "a pull request is already open for this branch" case
   * (design/0030-upgrade-self-service/). A branch not listed here answers the
   * way gh does when there is none: exit 1.
   */
  readonly prs?: Record<string, string>;
  /**
   * What `gh pr create` does: a URL to print (gh prints the new PR's URL and
   * nothing else), or 'error' to exit 1 — the forge-failure degradation case.
   * Unset means 'error'.
   */
  readonly create?: string | 'error';
  /**
   * Model a token that may read a pull request but not its checks
   * (design/0043-task-next-surface/): any `pr view` asking for
   * `statusCheckRollup` fails outright, the way a fine-grained PAT without
   * the commit-statuses permission makes the whole GraphQL query fail.
   */
  readonly checksForbidden?: boolean;
  /** Sleep before answering — the timeout tests hang the forge with this. */
  readonly delayMs?: number;
  /** Append each asked URL here, one per line — for call-count assertions. */
  readonly logFile?: string;
}

/**
 * Write an executable fake `gh` for WARD_GH to point at: answers
 * `gh pr view URL --json state,reviewDecision,mergeCommit,baseRefName,statusCheckRollup` from
 * the canned table, in gh's own vocabulary (OPEN/MERGED/CLOSED,
 * APPROVED/CHANGES_REQUESTED/…, mergeCommit as `{oid}` or null and
 * baseRefName as a string exactly as gh emits them), and `gh auth status` by
 * exit code alone (design/0010-doctor-forge-auth/) — so the probes'
 * translation is what gets exercised, never the network.
 */
export function writeFakeGh(dir: string, name: string, behavior: FakeGhBehavior): string {
  const path = join(dir, name);
  const script = `#!/usr/bin/env bun
// Fake gh (test scaffolding) — see test/helpers.ts writeFakeGh.
import { appendFileSync } from 'node:fs';
const behavior = ${JSON.stringify(behavior)};
if (process.argv[2] === 'auth') {
  if (behavior.delayMs) await Bun.sleep(behavior.delayMs);
  process.exit(behavior.auth === 'ok' ? 0 : 1);
}
if (process.argv[3] === 'create') {
  if (behavior.logFile) appendFileSync(behavior.logFile, process.argv.slice(2).join(' ') + '\\n');
  if (!behavior.create || behavior.create === 'error') {
    console.error('pull request create failed: the forge said no');
    process.exit(1);
  }
  console.log(behavior.create);
  process.exit(0);
}
const known = (behavior.prs ?? {})[process.argv[4] ?? ''];
if (known !== undefined) {
  console.log(JSON.stringify({ url: known }));
  process.exit(0);
}
if (!(process.argv[4] ?? '').startsWith('http')) {
  console.error('no pull requests found for branch');
  process.exit(1);
}
const url = process.argv[4] ?? '';
const fields = process.argv[6] ?? '';
if (behavior.logFile) appendFileSync(behavior.logFile, url + ' ' + fields + '\\n');
if (behavior.checksForbidden && fields.includes('statusCheckRollup')) {
  console.error('GraphQL: Resource not accessible by personal access token');
  process.exit(1);
}
if (behavior.delayMs) await Bun.sleep(behavior.delayMs);
const answer = behavior.responses[url];
if (answer === undefined || answer === 'error') {
  console.error('GraphQL: Could not resolve to a PullRequest');
  process.exit(1);
}
console.log(JSON.stringify({
  baseRefName: answer.baseRefName ?? '',
  mergeCommit: answer.mergeCommit ? { oid: answer.mergeCommit } : null,
  reviewDecision: answer.reviewDecision ?? '',
  state: answer.state,
  statusCheckRollup: answer.statusCheckRollup ?? null,
}));
`;
  writeFileSync(path, script);
  chmodSync(path, 0o755);
  return path;
}

export interface FakeQmdBehavior {
  /** Where the fake keeps the one collection it holds, as JSON. */
  readonly stateFile: string;
  /** Append each invocation's arguments here, one line each. */
  readonly logFile: string;
}

/**
 * Write an executable fake `qmd` for WARD_QMD to point at
 * (design/0095-record-search/): the subset of qmd 2.x's command line Ward
 * speaks — `--version`, `collection show|add|remove`, `context add`,
 * `update`, and `search --json` — answering in qmd's own forms: `collection
 * show` as text with `Path:` and `Pattern:` lines, search hits as JSON with a
 * `qmd://record/` path that is lowercased and punctuation-folded the way qmd
 * normalizes. Its search is a plain word match over the record trees, leaving
 * out worktree records and floor manifests as the real mask does; what the
 * real glob selects is proven against real qmd in test/search/qmd-real.test.ts.
 */
export function writeFakeQmd(dir: string, name: string, behavior: FakeQmdBehavior): string {
  const path = join(dir, name);
  const script = `#!/usr/bin/env bun
// Fake qmd (test scaffolding) — see test/helpers.ts writeFakeQmd.
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
const behavior = ${JSON.stringify(behavior)};
let args = process.argv.slice(2);
appendFileSync(behavior.logFile, args.join(' ') + '\\n');
if (args[0] === '--version') { console.log('qmd 2.0.1 (fake)'); process.exit(0); }
if (args[0] === '--index') args = args.slice(2);
const state = existsSync(behavior.stateFile) ? JSON.parse(readFileSync(behavior.stateFile, 'utf8')) : {};
const save = () => writeFileSync(behavior.stateFile, JSON.stringify(state));
const [verb, sub] = args;
if (verb === 'collection' && sub === 'show') {
  if (!state.collection) { console.log('Collection not found: ' + args[2]); process.exit(1); }
  console.log('Collection: record\\n  Path:     ' + state.collection.path + '\\n  Pattern:  ' + state.collection.pattern);
  process.exit(0);
}
if (verb === 'collection' && sub === 'add') {
  if (state.collection) { console.log("Collection 'record' already exists."); process.exit(1); }
  state.collection = { path: args[2], pattern: args[args.indexOf('--mask') + 1] };
  save();
  process.exit(0);
}
if (verb === 'collection' && sub === 'remove') { delete state.collection; save(); process.exit(0); }
if (verb === 'context' || verb === 'update') process.exit(0);
if (verb === 'search') {
  const term = args[args.length - 1];
  const max = Number(args[args.indexOf('-n') + 1]);
  const words = term.toLowerCase().split(/\\s+/).filter(Boolean);
  const root = state.collection.path;
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith('.md')) files.push(relative(root, full));
    }
  };
  for (const tree of ['projects', 'sessions', 'tasks', 'repositories']) {
    if (existsSync(join(root, tree))) walk(join(root, tree));
  }
  if (existsSync(join(root, 'AGENTS.md'))) files.push('AGENTS.md');
  const kept = files.filter((file) => !file.includes('/worktrees/') && !/^projects\\/[^/]+\\/AGENTS\\.md$/.test(file));
  const hits = [];
  for (const file of kept.sort()) {
    const text = readFileSync(join(root, file), 'utf8');
    if (!words.every((word) => text.toLowerCase().includes(word))) continue;
    const parts = file.toLowerCase().split('/');
    const last = parts.pop().replace(/\\.md$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const heading = /^# (.*)$/m.exec(text);
    hits.push({
      docid: '#000000',
      score: 0.9,
      file: 'qmd://record/' + [...parts, last + '.md'].join('/'),
      title: heading ? heading[1] : last,
      snippet: '@@ -1,2 @@ (0 before, 1 after)\\n' + text.split('\\n').find((line) => words.some((word) => line.toLowerCase().includes(word))),
    });
  }
  console.log(JSON.stringify(hits.slice(0, max)));
  process.exit(0);
}
console.error('fake qmd: unknown command ' + args.join(' '));
process.exit(2);
`;
  writeFileSync(path, script);
  chmodSync(path, 0o755);
  return path;
}
