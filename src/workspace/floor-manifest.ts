// Floor manifests (design/0055-floor-manifests/): every floor that is not
// closed carries, beside its `project.md`, the manifest for its level
// (intent/01-concepts/05-context-loading.md) — composed from two parts in a
// fixed order, Ward's first and the floor's after
// (intent/01-concepts/06-workspace-lifecycle.md, Compose first):
//
// - `AGENTS.md` — Ward's part. One default, byte-identical on every floor, so
//   one lineage fingerprints every instance and `ward workspace upgrade`
//   brings an untouched one forward; a hand-edited one is kept and named.
// - `CLAUDE.md` — a relative link onto it, the 0017 adapter at floor level.
// - `notes.md` — the floor's part. Seeded once, then written only by appending
//   through `ward project note`; never lineage-tracked, never reconciled.
//
// This module is the one home for where those files are and how they are
// established, so every caller — project open, converge, upgrade, doctor, and
// the views design 0057 links onto these files — asks the same accessor rather
// than spelling the paths. A session reaches the manifest by reading downward
// from the workspace root (design/0057-context-from-root/), never through a
// variable.
import { existsSync } from 'node:fs';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { ProjectRecord } from '../store/types.ts';
import { inspectClaudeGuidance } from './layout.ts';
import type { ArtifactLineage, DefaultVersion } from './lineage.ts';
import type { FoundProject } from './projects.ts';
import { FLOOR_AGENTS_MD } from './templates.ts';

/** The three files of a floor's manifest, workspace-relative. */
export interface FloorManifestPaths {
  /** The floor's directory, `projects/<floor>-<slug>`. */
  readonly dir: string;
  /** Ward's part: `<dir>/AGENTS.md`. */
  readonly agents: string;
  /** The harness adapter: `<dir>/CLAUDE.md`, a link onto `agents`. */
  readonly claude: string;
  /** The floor's part: `<dir>/notes.md`. */
  readonly notes: string;
}

/** Where a floor's manifest lives, given its project directory. */
export function floorManifestPaths(projectDir: string): FloorManifestPaths {
  return {
    dir: projectDir,
    agents: `${projectDir}/AGENTS.md`,
    claude: `${projectDir}/CLAUDE.md`,
    notes: `${projectDir}/notes.md`,
  };
}

/**
 * Whether a floor carries a manifest. A closed floor takes no tasks and no
 * sessions, so nothing would ever load one there; it is skipped everywhere —
 * converge, upgrade, doctor — and whatever it already carries is left alone.
 */
export function carriesManifest(record: ProjectRecord): boolean {
  return record.state !== 'closed';
}

// -- the lineage ------------------------------------------------------------

/**
 * Every superseded floor `AGENTS.md` default, oldest first — the floor
 * manifest's counterpart of the root lineage's history
 * (design/0020-deterministic-upgrade/). Maintained by hand, guarded by test:
 * when `FLOOR_AGENTS_MD` changes, the outgoing default's hash MUST be
 * appended here, or every floor still carrying it would read as customized.
 */
export const FLOOR_AGENTS_MD_HISTORY: readonly DefaultVersion[] = [
  // design 0055 — the first floor manifest; it did not yet name a task's
  // brief.
  {
    sha256: '79cbe2e51bfc211f3bb465eb3885c02e5b83c5645fb8bef15d5aa8119c4dacbc',
    era: 'design 0055 (floor manifests)',
  },
  // design 0056 — a task's brief is `brief.md` beside its `task.md`, which
  // `ward task show` reports; the floor's worktrees were said to stand under
  // `floors/` only "in a workspace laid out that way".
  {
    sha256: 'b86cab9ade1cfa0528d144fe03f5a02a79ba1fdb2fd10b5c4d0f6bfb792b4e59',
    era: 'design 0056 (typed brief)',
  },
  // design 0057 — the floor's view, `floors/<N>-<slug>/`, holds its task
  // worktrees and links onto this directory's files. The notes had one write
  // path, the append.
  {
    sha256: '13957e84d33b1b1d328d53a84d99a47f948e568660872dc947ab7fbe17dbcae7',
    era: 'design 0057 (context from the root)',
  },
  // design 0069 — a reflection's worktree is where the notes are rewritten.
  {
    sha256: '414567edb7eb172df1f5e64dc12e227b7f1e5033d66a4c5733f4845231385941',
    era: 'design 0069 (floor reflection)',
  },
  // design 0092 — a reflection's repository lessons go into the repository
  // as a task and pull request.
  {
    sha256: '5e9c77f59713b53255455156183ef9319de91932a2c9bed9a970c7708c7c2e52',
    era: 'design 0092 (reflection repository lessons)',
  },
  // design 0114 — a dream tidies the notes of every floor.
  {
    sha256: 'ac0080c420c128fbe3d0c71bfc6c4c5002790a8a8d6d3d9cf1c29d061b17c34c',
    era: 'design 0114 (dream)',
  },
  // design 0116 — a repository lesson's task opens on the floor that works on
  // that repository, this one or the one claiming it.
  {
    sha256: '3cc4f0f4cbe475c41cc54b430a2e6be20cdc2d7d995f2926f0c30ca8860ca703',
    era: 'design 0116 (cross-floor deliveries)',
  },
  // The merge rule relaxed: a reflection or dream lands when it is merged, by
  // the human or on their explicit direction.
  {
    sha256: '70b81b1257e39be285857a979ff134a10eb174930aba93f7cd3dc6dd8df572a3',
    era: 'merge on explicit direction',
  },
  // Current since design 0120: a bullet's date is when its words were last
  // written.
];

/**
 * The floor manifest's lineage, enumerated against a tree's floors: one
 * default with many instances, expanded to one entry per floor that carries a
 * manifest, each at its exact path. The root lineage keeps its exact-path
 * entries; the upgrade reads both lists the same way.
 */
export function floorManifestLineages(projects: readonly FoundProject[]): ArtifactLineage[] {
  return projects
    .filter((project) => carriesManifest(project.record))
    .map((project) => ({
      path: floorManifestPaths(project.dir).agents,
      current: () => FLOOR_AGENTS_MD,
      history: FLOOR_AGENTS_MD_HISTORY,
    }));
}

// -- establishing -----------------------------------------------------------

/** The first line of every floor's seeded notes. */
export const NOTES_HEADING = '# Floor notes';

/**
 * The notes a floor starts with: a header, the rule, and the first dated
 * bullet. The header names no slug (design/0096-notes-heading-without-slug/):
 * a floor's slug can change (design/0080-floor-rename/) and Ward never
 * rewrites the notes, so a slug written here would go stale at the first
 * rename and stay so.
 */
export function seedNotes(date: string): string {
  return (
    `${NOTES_HEADING}\n\n` +
    'What this floor has learned about how to work here: durable knowledge, one dated fact per\n' +
    'bullet, appended with `ward project note FLOOR TEXT`. Written by the floor; Ward never\n' +
    'rewrites it.\n\n' +
    `- ${date} — The floor's notes began.\n`
  );
}

/**
 * Check-then-do, per file: write what is missing, leave what is there. A
 * `CLAUDE.md` that is a regular file or a link aimed elsewhere is the floor's
 * own arrangement and is never replaced, exactly as at the root (0017).
 * Returns the workspace-relative paths written; the caller holds the store
 * lock and commits them.
 */
export async function establishFloorManifest(
  root: string,
  project: FoundProject,
  now: Date = new Date(),
): Promise<string[]> {
  const paths = floorManifestPaths(project.dir);
  const written: string[] = [];
  if (!existsSync(join(root, paths.agents))) {
    await Bun.write(join(root, paths.agents), FLOOR_AGENTS_MD);
    written.push(paths.agents);
  }
  if (inspectClaudeGuidance(join(root, paths.dir)) === 'absent') {
    await symlink('AGENTS.md', join(root, paths.claude));
    written.push(paths.claude);
  }
  if (!existsSync(join(root, paths.notes))) {
    await Bun.write(join(root, paths.notes), seedNotes(isoDate(now)));
    written.push(paths.notes);
  }
  return written;
}

/** The UTC calendar date a seeded note or an appended bullet carries. */
export function isoDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}
