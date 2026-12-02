// `ward search` (design/0095-record-search/): the record searched by content,
// each hit named by what it belongs to. The qmd conversation is
// src/search/qmd.ts; what lives here is the part that is a fact about Ward's
// layout, not about qmd: turning a hit back into a record file, and that file
// into an address, a floor, or a session.
//
// Addresses are derived here, at read time, against the record as it stands —
// never stored in the index — so a rename, a renumber or a task move can
// never be answered with the address the task used to have.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  COLLECTION,
  indexName,
  type QmdHit,
  qmdExecutable,
  type Refresh,
  refreshIndex,
  searchIndex,
} from '../search/qmd.ts';
import { distinctAddress } from './address.ts';
import { workspaceId } from './identity.ts';
import { type FoundTask, readTasks } from './scan.ts';

/** What a hit is, read from where it sits in the record. */
export type HitKind =
  | 'manifest'
  | 'project'
  | 'notes'
  | 'reflection'
  | 'dream'
  | 'task'
  | 'brief'
  | 'hand-off'
  | 'session'
  | 'repository'
  | 'record';

export interface SearchHit {
  /** The record file, workspace-relative — the real path, not qmd's normalized one. */
  readonly path: string;
  readonly kind: HitKind;
  readonly title: string;
  /** qmd's relevance, 0–1. */
  readonly score: number;
  readonly snippet: string;
  /** The floor the file sits on, when it sits on one. */
  readonly floor?: number;
  /** The task it belongs to, by the address Ward speaks, and that task's state. */
  readonly task?: { readonly address: string; readonly state: string };
  /** The session it is the record of. */
  readonly session?: string;
  /** The repository it is the record of. */
  readonly repository?: string;
}

export type SearchResult =
  | {
      readonly mode: 'qmd';
      readonly term: string;
      readonly index: string;
      readonly refresh: Refresh;
      readonly hits: readonly SearchHit[];
    }
  | { readonly mode: 'unavailable'; readonly term: string; readonly hint: string };

/** The trees the record lives in, for the grep a degraded search hands back. */
const RECORD_TREES = ['projects', 'sessions', 'tasks', 'repositories', 'AGENTS.md'] as const;

/** The grep that answers the same question without qmd: plain words, over the record. */
export function grepHint(term: string): string {
  return `rg -i --glob '*.md' --glob '!**/worktrees/**' ${shellQuote(term)} ${RECORD_TREES.join(' ')}`;
}

function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * Search the record at `root`. Without qmd the answer is honest and useful:
 * unavailable, with the grep to run. With it, the index is brought exactly up
 * to the record first (created on the first search, moved after the root
 * moved, updated otherwise), then searched by keyword.
 */
export async function searchRecord(root: string, term: string, max: number): Promise<SearchResult> {
  const exe = qmdExecutable();
  if (exe === null) return { mode: 'unavailable', term, hint: grepHint(term) };
  const index = indexName(await workspaceId(root));
  const refresh = await refreshIndex(exe, index, root);
  const raw = await searchIndex(exe, index, root, term, max);
  const tasks = await readTasks(root);
  return { mode: 'qmd', term, index, refresh, hits: raw.map((hit) => placeHit(root, hit, tasks)) };
}

const TASK_DIR = /^((?:projects\/[^/]+\/)?tasks\/t\d+-[^/]+)\//;
const FLOOR_DIR = /^projects\/(\d+)-[^/]+\//;

/** A hit, put back in the record: its real file, its kind, and what it belongs to. */
export function placeHit(root: string, hit: QmdHit, tasks: readonly FoundTask[]): SearchHit {
  const prefix = `qmd://${COLLECTION}/`;
  const normalized = hit.file.startsWith(prefix) ? hit.file.slice(prefix.length) : hit.file;
  const path = realPath(root, normalized);
  const kind = kindOf(path);
  const base = {
    path,
    kind,
    title: hit.title,
    score: hit.score,
    snippet: cleanSnippet(hit.snippet),
  };
  const floorMatch = FLOOR_DIR.exec(path);
  const floor = floorMatch?.[1] === undefined ? undefined : Number.parseInt(floorMatch[1], 10);
  const taskDir = TASK_DIR.exec(path)?.[1];
  const task = taskDir === undefined ? undefined : tasks.find((found) => found.dir === taskDir);
  const name = path.split('/').pop()?.replace(/\.md$/, '') ?? '';
  return {
    ...base,
    ...(floor === undefined ? {} : { floor }),
    ...(task === undefined
      ? {}
      : { task: { address: distinctAddress(task, tasks), state: task.record.state } }),
    ...(kind === 'session' ? { session: name } : {}),
    ...(kind === 'repository' ? { repository: name } : {}),
  };
}

/**
 * The real file behind qmd's virtual path. qmd lowercases a path and turns
 * other punctuation into `-` (a session file `…-1@mac.md` comes back as
 * `…-1-mac.md`), so its string is never used as a path. Directory names in the
 * record are slugs and numbers, which that normalization leaves alone; the
 * file is matched in its directory with punctuation folded on both sides.
 * When nothing matches (the record moved since the index last looked), the
 * normalized path is reported as qmd gave it.
 */
function realPath(root: string, normalized: string): string {
  const slash = normalized.lastIndexOf('/');
  const dir = slash === -1 ? '' : normalized.slice(0, slash);
  const file = normalized.slice(slash + 1);
  let names: string[];
  try {
    names = readdirSync(join(root, dir));
  } catch {
    return normalized;
  }
  const wanted = fold(file);
  const match = names.find((name) => name === file) ?? names.find((name) => fold(name) === wanted);
  return match === undefined ? normalized : dir === '' ? match : `${dir}/${match}`;
}

function fold(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.md$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

function kindOf(path: string): HitKind {
  const file = path.split('/').pop() ?? '';
  if (path === 'AGENTS.md') return 'manifest';
  if (path.startsWith('repositories/')) return 'repository';
  if (/(^|\/)sessions\/[^/]+$/.test(path)) return 'session';
  if (/\/reflections\/[^/]+$/.test(path)) return 'reflection';
  if (/\/dreams\/[^/]+$/.test(path)) return 'dream';
  if (TASK_DIR.test(path)) {
    if (file === 'task.md') return 'task';
    if (file === 'brief.md') return 'brief';
    if (file === 'dispatch.md') return 'hand-off';
    return 'record';
  }
  if (FLOOR_DIR.test(path)) {
    if (file === 'project.md') return 'project';
    if (file === 'notes.md') return 'notes';
  }
  return 'record';
}

/** qmd opens a snippet with a diff-style `@@ … @@` locator line; the text follows it. */
function cleanSnippet(snippet: string): string {
  return snippet.replace(/^@@[^\n]*\n/, '').trim();
}
