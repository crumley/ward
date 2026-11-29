// The restart notice (design/0091-session-restart/): what a restart that was
// handed to a detached helper — a session restarting itself — leaves behind
// when the helper gives up. The helper has no terminal of its own, so a
// withheld restart would otherwise be silent: the agent was told
// `scheduled`, and nothing would say it did not happen, or why.
//
// It lives in this machine's Ward state, beside the pinned machine name and
// the external-checkout bindings, keyed by the workspace's immutable id and
// the session's id — never in the workspace record. A notice is about one run
// on one machine (the only machine that run is on), it changes no record
// shape, and it travels nowhere. `ward session show ID` and `ward doctor`
// read it; the session's next launch, resume or restart, or its close,
// removes it, so it never outlives what it describes.
//
// Losing the file loses nothing that matters (the global-state boundary,
// intent/01-concepts/06-workspace-lifecycle.md): the run is exactly as the
// helper left it, and asking for the restart again is the remedy either way.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { DocumentType } from '../store/document.ts';
import { stateDir } from './paths.ts';
import { readGlobal, writeGlobal } from './store.ts';

export const restartNoticeSchema = z.object({
  type: z.literal('ward-restart-notice'),
  /** The workspace's immutable id (design/0054-workspace-id/). */
  workspace: z.string().min(1),
  session: z.string().min(1),
  /** When the helper gave up. */
  at: z.string().min(1),
  /** The restart step that stopped it: busy, no-prompt, draft, timeout, unknown, … */
  step: z.string().min(1),
  /** One clause, for a human: what the helper found. */
  reason: z.string().min(1),
  /** The command that asks for the restart again. */
  retry: z.string().min(1),
});
export type RestartNotice = z.infer<typeof restartNoticeSchema>;

const DIR = 'restarts';

function noticeType(workspace: string, session: string): DocumentType<RestartNotice> {
  return {
    name: 'ward-restart-notice',
    relPath: join(DIR, encodeURIComponent(workspace), `${encodeURIComponent(session)}.md`),
    schema: restartNoticeSchema,
  };
}

const BODY =
  'A restart of this session was handed to a background helper and did not happen. Written by ' +
  '`ward session restart`; removed when the session is next launched, resumed, restarted or ' +
  'closed. Safe to delete.\n';

/** Leave a notice — best effort is not enough here: a failure to write is reported. */
export async function writeRestartNotice(
  notice: Omit<RestartNotice, 'type'>,
  dir: string = stateDir(),
): Promise<void> {
  await writeGlobal(dir, noticeType(notice.workspace, notice.session), {
    data: { type: 'ward-restart-notice', ...notice },
    body: BODY,
  });
}

/** The session's notice, or undefined — never throws (an unreadable one reads as none). */
export async function readRestartNotice(
  workspace: string,
  session: string,
  dir: string = stateDir(),
): Promise<RestartNotice | undefined> {
  const read = await readGlobal(dir, noticeType(workspace, session));
  return read.state === 'read' ? read.document.data : undefined;
}

/** Every notice standing for one workspace on this machine, oldest first. */
export async function listRestartNotices(
  workspace: string,
  dir: string = stateDir(),
): Promise<RestartNotice[]> {
  const folder = join(dir, DIR, encodeURIComponent(workspace));
  if (!existsSync(folder)) return [];
  const notices: RestartNotice[] = [];
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.md'))) {
    const notice = await readRestartNotice(workspace, decodeURIComponent(file.slice(0, -3)), dir);
    if (notice !== undefined) notices.push(notice);
  }
  return notices.sort((a, b) => a.at.localeCompare(b.at));
}

/** Remove the session's notice, if it has one — never throws. */
export function clearRestartNotice(
  workspace: string,
  session: string,
  dir: string = stateDir(),
): void {
  try {
    rmSync(join(dir, noticeType(workspace, session).relPath), { force: true });
  } catch {
    // A notice that cannot be removed says something stale until it can be:
    // the next restart or close tries again.
  }
}
