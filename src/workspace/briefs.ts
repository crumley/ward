// A task's brief as a typed artifact (design/0056-worktree-context-bridge/):
// the seeded `brief` type gets its runtime schema (`briefSchema`), one write
// verb (`ward task brief`), and a lenient read, which `ward task show` reports
// as the task's `brief` — the one place an agent finds it (design 0057). A brief that predates the type
// is a hand-written `brief.md` with no front matter; it still counts as the
// task's brief everywhere a brief is looked for, and doctor names it with the
// verb that re-records it in place. Nothing migrates it behind the human's
// back: the body is the human's handoff, and only a verb they run rewrites it.
import { existsSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { WardError } from '../errors.ts';
import { readDocument, writeDocument } from '../store/document.ts';
import { requireReadableFormat } from '../store/format.ts';
import { splitFrontMatter } from '../store/frontmatter.ts';
import { withStoreLock } from '../store/lock.ts';
import { type BriefRecord, briefRecordType, briefSchema } from '../store/types.ts';
import { taskAddress } from './address.ts';
import { commitRecords, type FoundTask, resolveOpenTask } from './scan.ts';
import { findSession } from './sessions.ts';

/**
 * How a task's `brief.md` reads: `absent`; `typed` (valid front matter);
 * `untyped` (no front matter at all — a brief from before the type, read
 * leniently); or `invalid` (front matter that is not a valid brief).
 */
export type BriefStanding =
  | { readonly standing: 'absent' }
  | { readonly standing: 'typed'; readonly record: BriefRecord }
  | { readonly standing: 'untyped' }
  | { readonly standing: 'invalid'; readonly reason: string };

/** Where a task's brief lives, whether or not it is there. */
export function briefPath(taskDir: string): string {
  return briefRecordType(taskDir).relPath;
}

/** Read a task's brief leniently. A read: mutates nothing. */
export async function readBrief(root: string, taskDir: string): Promise<BriefStanding> {
  const type = briefRecordType(taskDir);
  const file = join(root, type.relPath);
  if (!existsSync(file)) return { standing: 'absent' };
  const text = await Bun.file(file).text();
  if (!text.startsWith('---\n')) return { standing: 'untyped' };
  try {
    return { standing: 'typed', record: (await readDocument(root, type)).data };
  } catch (error) {
    if (error instanceof WardError) return { standing: 'invalid', reason: error.message };
    throw error;
  }
}

export interface BriefReport {
  readonly task: FoundTask;
  readonly address: string;
  /** Workspace-relative path of the brief written. */
  readonly path: string;
  readonly record: BriefRecord;
  /** Whether a brief stood there before — typed or not — and was replaced. */
  readonly replaced: boolean;
  /** The section added at the end, when the text was appended rather than replacing the brief. */
  readonly appended?: AppendedSection;
}

/** A section `ward task brief --append` added: its heading, its day, and who added it. */
export interface AppendedSection {
  /** The heading Ward wrote above the added text, without its `## `. */
  readonly heading: string;
  /** The UTC day it was added, `YYYY-MM-DD`. */
  readonly on: string;
  /** The recorded session that added it — present exactly when the caller declared one. */
  readonly session?: string;
}

/**
 * Record a task's brief: replace `brief.md` with the given text under typed
 * front matter, and commit it alone.
 *
 * The text is the body. Text that already carries brief front matter — a
 * typed brief handed back to be re-recorded — contributes its body only, so
 * the verb converges on its own output; front matter of any other kind is
 * refused, since it would be stored as prose. `session` is recorded only when
 * the declared caller names a recorded session (provenance conditioned on a
 * source existing).
 */
export async function recordBrief(
  root: string,
  taskCode: string,
  text: string,
  declared: string | undefined,
  now: Date = new Date(),
): Promise<BriefReport> {
  const body = briefBody(text);
  const session = declared === undefined ? undefined : await recordedSession(root, declared);
  const { task, path, record, replaced } = await withStoreLock(
    root,
    `task brief ${taskCode}`,
    async () => {
      const found = await resolveOpenTask(root, taskCode);
      const written = await writeBrief(root, found, body, session, now);
      commitRecords(root, `Record brief for task ${taskAddress(found)}`, written.path);
      return { task: found, ...written };
    },
  );
  return { task, address: taskAddress(task), path, record, replaced };
}

/**
 * Add to a task's brief (design/0130-floor-size-and-brief-append/): the text's
 * body goes at the end, as a new section under a heading Ward writes with the
 * UTC day and the session adding it, and the brief as it stood — its front
 * matter, its author and its text — is kept byte for byte, so what was handed
 * over first and what was added later stay apart. Committed alone.
 *
 * Only a typed brief takes an addition: with no brief the plain form records
 * one, and a brief from before the type (or with front matter that is not a
 * brief's) is re-recorded whole first, so the addition never lands in a file
 * Ward cannot read as a brief.
 */
export async function appendBrief(
  root: string,
  taskCode: string,
  text: string,
  declared: string | undefined,
  now: Date = new Date(),
): Promise<BriefReport> {
  const body = briefBody(text);
  const session = declared === undefined ? undefined : await recordedSession(root, declared);
  const on = now.toISOString().slice(0, 10);
  const heading = `Added ${on}${session === undefined ? '' : ` by session ${session}`}`;
  return withStoreLock(root, `task brief ${taskCode}`, async () => {
    const task = await resolveOpenTask(root, taskCode);
    const address = taskAddress(task);
    const standing = await readBrief(root, task.dir);
    if (standing.standing !== 'typed') {
      throw new WardError(
        standing.standing === 'absent'
          ? `task ${address} has no brief to add to — record one: ward task brief ${address} FILE`
          : `task ${address}'s brief is not a typed brief, so nothing is added to it — ` +
              `re-record it whole first: ward task brief ${address} FILE`,
      );
    }
    requireReadableFormat(root);
    const type = briefRecordType(task.dir);
    const file = join(root, type.relPath);
    const before = await Bun.file(file).text();
    const after = `${before}${before.endsWith('\n') ? '' : '\n'}\n## ${heading}\n\n${body}\n`;
    const tmpDir = join(root, '.ward', 'tmp');
    await mkdir(tmpDir, { recursive: true });
    const tmp = join(tmpDir, `${basename(file)}.${process.pid}.append`);
    await Bun.write(tmp, after);
    await rename(tmp, file);
    commitRecords(root, `Add to the brief for task ${address}`, type.relPath);
    return {
      task,
      address,
      path: type.relPath,
      record: standing.record,
      replaced: false,
      appended: { heading, on, ...(session === undefined ? {} : { session }) },
    };
  });
}

/**
 * Write a task's brief, without the commit: the caller holds the store lock
 * and commits what it wrote. `body` is a brief's body as `briefBody` returns
 * it. A hand-off (design/0067-floor-dispatch/) writes the brief this way, in
 * the commit that opens the task.
 */
export async function writeBrief(
  root: string,
  task: FoundTask,
  body: string,
  session: string | undefined,
  now: Date = new Date(),
): Promise<{ path: string; record: BriefRecord; replaced: boolean }> {
  const type = briefRecordType(task.dir);
  const record: BriefRecord = {
    type: 'brief',
    for: taskAddress(task),
    createdAt: now.toISOString(),
    ...(session === undefined ? {} : { session }),
  };
  const replaced = existsSync(join(root, type.relPath));
  await writeDocument(root, type, { data: record, body });
  return { path: type.relPath, record, replaced };
}

/**
 * The body a brief file contributes, with any brief front matter set aside.
 * An empty one is refused: a brief with no body hands nothing over.
 */
export function briefBody(text: string): string {
  const body = bodyOf(text);
  if (body === '') throw new WardError('a brief needs a body — the file is empty');
  return body;
}

function bodyOf(text: string): string {
  if (!text.startsWith('---\n')) return text.trim();
  const raw = splitFrontMatter(text, 'the brief');
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(raw.frontMatter);
  } catch {
    parsed = undefined;
  }
  if (!briefSchema.safeParse(parsed).success) {
    throw new WardError(
      'the file opens with front matter that is not a brief — pass the handoff text alone; ' +
        'Ward writes the front matter',
    );
  }
  return raw.body.trim();
}

export async function recordedSession(root: string, id: string): Promise<string | undefined> {
  try {
    return (await findSession(root, id)).record.id;
  } catch (error) {
    if (error instanceof WardError) return undefined; // declared, but no session: no provenance
    throw error;
  }
}
