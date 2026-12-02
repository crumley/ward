// The qmd adapter (design/0095-record-search/): the one module that speaks
// qmd's command line. qmd is an optional local markdown index; Ward uses it to
// search the workspace record and degrades honestly without it (§20).
//
// Ward keeps one dedicated qmd index per workspace, `ward-<workspace id>`,
// reached with `qmd --index NAME`. qmd gives that name its own SQLite file and
// its own configuration file, so nothing run against another index (qmd's
// default one included) ever touches it, and nothing here ever touches theirs.
// Inside it there is one collection, `record`, rooted at the workspace root.
//
// The seam is WARD_QMD: it names the executable (tests point it at a fake;
// the test helpers pin it to an impossible path so no test reaches the
// machine's qmd). qmd's own INDEX_PATH and QMD_CONFIG_DIR pass through
// untouched, which is how live tests aim the real qmd at scratch storage.

import { existsSync } from 'node:fs';
import { WardError } from '../errors.ts';

/** The one collection inside a workspace's index. */
export const COLLECTION = 'record';

/**
 * The record kinds the index holds, named positively: qmd's command line takes
 * one include glob and no exclusions (design/0095-record-search/, Mechanisms).
 * Left out on purpose: worktree records (`tasks/*\/worktrees/`), the floor
 * manifests (`projects/*\/AGENTS.md`, copies of Ward's template), the
 * `CLAUDE.md` links (qmd follows no links), `workspace.md` and `catalog.md`,
 * and everything outside the record trees. A change to the record layout
 * changes this constant in the same diff, and the next search re-registers.
 */
export const RECORD_MASK =
  '{AGENTS.md,projects/*/!(AGENTS).md,projects/*/{dreams,reflections,sessions}/*.md,' +
  'projects/*/tasks/*/*.md,projects/*/tasks/*/sessions/*.md,sessions/*.md,' +
  'tasks/*/*.md,tasks/*/sessions/*.md,repositories/*.md}';

/** What qmd is told the collection is: it hands this to its reranker. */
export const RECORD_CONTEXT =
  'A Ward workspace record: task records, briefs and hand-offs, floor notes and project ' +
  'records, reflection and dream records, session records, and repository records.';

/** How to install qmd, as every degraded surface says it. */
export const QMD_INSTALL = 'npm install -g @tobilu/qmd';

/** The index a workspace's record lives in: named by its immutable id (design/0054). */
export function indexName(workspaceId: string): string {
  return `ward-${workspaceId}`;
}

/**
 * The executable every qmd call spawns: WARD_QMD names it, otherwise `qmd` on
 * PATH. Null when nothing spawnable exists. The override is verified as gh's
 * is (src/forge/gh.ts), so doctor's finding and the search describe the same
 * binary, and the hermetic test pin (`/dev/null/qmd`) reads as absent.
 */
export function qmdExecutable(): string | null {
  const override = process.env.WARD_QMD;
  if (override !== undefined && override !== '') {
    if (!override.includes('/')) return Bun.which(override, { PATH: process.env.PATH ?? '' });
    return existsSync(override) ? override : null;
  }
  return Bun.which('qmd', { PATH: process.env.PATH ?? '' });
}

interface Ran {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const DEADLINE_MS = 120_000;

/**
 * One qmd call against the workspace's index. The environment is passed
 * explicitly (Bun ignores runtime `process.env` changes for a spawn without
 * one), with NO_COLOR so qmd's text output carries no escapes to parse around.
 */
async function qmd(exe: string, index: string, args: readonly string[], cwd: string): Promise<Ran> {
  const proc = Bun.spawn([exe, '--index', index, ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
    env: { ...process.env, NO_COLOR: '1' },
  });
  const deadline = setTimeout(() => proc.kill(), DEADLINE_MS);
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(deadline);
  return { exitCode: proc.exitCode ?? 1, stdout, stderr };
}

function failure(what: string, ran: Ran): WardError {
  const said = (ran.stderr.trim() || ran.stdout.trim()).split('\n')[0] ?? '';
  return new WardError(`qmd ${what} failed (exit ${ran.exitCode})${said ? `: ${said}` : ''}`);
}

/** Where the collection stands in the index, as `collection show` says it. */
export interface Registration {
  readonly path: string;
  readonly pattern: string;
}

/**
 * The collection's registered root and mask, or null when the index holds no
 * such collection. `collection show` reads qmd's configuration only: it never
 * creates the index, which is why doctor can ask it. Its output is text
 * (qmd 2.x has no machine-readable form), read by its `Path:` and `Pattern:`
 * lines; output without them is an answer this Ward cannot read, and says so.
 */
export async function readRegistration(
  exe: string,
  index: string,
  cwd: string,
): Promise<Registration | null> {
  const ran = await qmd(exe, index, ['collection', 'show', COLLECTION], cwd);
  if (ran.exitCode !== 0) {
    if (/not found/i.test(ran.stdout + ran.stderr)) return null;
    throw failure('collection show', ran);
  }
  const field = (name: string): string | undefined =>
    new RegExp(`^\\s*${name}:\\s*(.*?)\\s*$`, 'm').exec(ran.stdout)?.[1];
  const path = field('Path');
  const pattern = field('Pattern');
  if (path === undefined || pattern === undefined) {
    throw new WardError(
      'qmd collection show answered in a form this ward cannot read — ward search expects qmd 2.x',
    );
  }
  return { path, pattern };
}

/** What bringing the index up to the record took. */
export type Refresh = 'created' | 'moved' | 'updated';

/**
 * Bring the workspace's index exactly up to the record (design/0095,
 * Mechanisms): check-then-do. A missing collection is created, which indexes
 * it. One standing at another root or with another mask is removed and
 * re-added, qmd's only way to move a collection; its vectors survive, keyed by
 * content. Otherwise an incremental update. A root that moved must never be
 * merely updated: qmd would find nothing there and report every file removed,
 * with exit 0.
 */
export async function refreshIndex(exe: string, index: string, root: string): Promise<Refresh> {
  const registered = await readRegistration(exe, index, root);
  if (registered !== null && registered.path === root && registered.pattern === RECORD_MASK) {
    const ran = await qmd(exe, index, ['update'], root);
    if (ran.exitCode !== 0) throw failure('update', ran);
    return 'updated';
  }
  if (registered !== null) {
    const removed = await qmd(exe, index, ['collection', 'remove', COLLECTION], root);
    if (removed.exitCode !== 0) throw failure('collection remove', removed);
  }
  const added = await qmd(
    exe,
    index,
    ['collection', 'add', root, '--name', COLLECTION, '--mask', RECORD_MASK],
    root,
  );
  if (added.exitCode !== 0) throw failure('collection add', added);
  const context = await qmd(
    exe,
    index,
    ['context', 'add', `qmd://${COLLECTION}`, RECORD_CONTEXT],
    root,
  );
  if (context.exitCode !== 0) throw failure('context add', context);
  return registered === null ? 'created' : 'moved';
}

/** One hit as qmd reports it: its virtual path, never a filesystem path. */
export interface QmdHit {
  readonly file: string;
  readonly title: string;
  readonly score: number;
  readonly snippet: string;
}

/**
 * qmd's keyword syntax reads `-word` as an exclusion, so a hyphenated term
 * such as a slug (`session-restart`) excludes its own second half and finds
 * nothing. A hyphen joining two words is a space here; a leading `-` that
 * starts a token stays qmd's exclusion.
 */
export function keywordQuery(term: string): string {
  return term.replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, ' ');
}

/** A BM25 keyword search of the record collection: no models, no network. */
export async function searchIndex(
  exe: string,
  index: string,
  root: string,
  term: string,
  max: number,
): Promise<QmdHit[]> {
  const ran = await qmd(
    exe,
    index,
    ['search', '--json', '-n', String(max), '-c', COLLECTION, keywordQuery(term)],
    root,
  );
  if (ran.exitCode !== 0) throw failure('search', ran);
  let parsed: unknown;
  try {
    parsed = JSON.parse(ran.stdout);
  } catch {
    throw new WardError('qmd search answered with something other than JSON');
  }
  if (!Array.isArray(parsed))
    throw new WardError('qmd search answered with something other than a list');
  return parsed.flatMap((entry: unknown): QmdHit[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { file, title, score, snippet } = entry as Record<string, unknown>;
    if (typeof file !== 'string') return [];
    return [
      {
        file,
        title: typeof title === 'string' ? title : '',
        score: typeof score === 'number' ? score : 0,
        snippet: typeof snippet === 'string' ? snippet : '',
      },
    ];
  });
}

/** qmd's version line (`qmd 2.0.1 (…)`), or null when it gives none. */
export async function qmdVersion(exe: string): Promise<string | null> {
  try {
    const proc = Bun.spawn([exe, '--version'], {
      stdout: 'pipe',
      stderr: 'ignore',
      stdin: 'ignore',
      env: { ...process.env, NO_COLOR: '1' },
    });
    const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    if (proc.exitCode !== 0) return null;
    return out.trim().split('\n')[0] || null;
  } catch {
    return null;
  }
}
