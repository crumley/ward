// `ward search` against the real qmd (design/0095-record-search/), where one is
// installed — skipped cleanly where it is not, CI included. It proves what the
// fake in test/cli/search.test.ts cannot: that the record mask Ward hands qmd's
// glob selects the record's prose and leaves out worktree records and floor
// manifests, and that keyword search needs no model at all.
//
// Every qmd call here is aimed at scratch storage: INDEX_PATH (the SQLite
// file) and QMD_CONFIG_DIR (its collection configuration) point into this
// case's temporary directory, so qmd's default index, its configuration, and
// any collection another tool keeps there are never read or written. Keyword
// mode loads no model, so nothing is downloaded either.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { searchShape } from '../../src/cli/schema.ts';
import { gitOrThrow } from '../../src/workspace/git.ts';
import { applyGitTestEnv, callWard, callWardEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

const QMD = Bun.which('qmd', { PATH: process.env.PATH ?? '' });

// Each search refreshes the index first, and each case runs several real qmd
// and git processes: under a loaded machine (a full gate beside other work)
// that outruns Bun's default 5 s, so every case and the setup get a minute.
const TIMEOUT_MS = 60_000;

describe.skipIf(QMD === null)('ward search, on a real qmd with a scratch index', () => {
  let scratch: string;
  let ws: string;
  let env: Record<string, string>;

  beforeAll(async () => {
    applyGitTestEnv();
    scratch = makeTempDir();
    ws = await preparedWorkspace(join(scratch, 'ws'));
    mkdirSync(join(scratch, 'qmd-config'));
    env = {
      WARD_QMD: QMD ?? '',
      INDEX_PATH: join(scratch, 'qmd-index.sqlite'),
      QMD_CONFIG_DIR: join(scratch, 'qmd-config'),
      NO_COLOR: '1',
    };
    const brief = join(scratch, 'brief.md');
    writeFileSync(brief, '# A decision\n\nWe settled on quillwort for the index.\n');
    for (const argv of [
      ['project', 'open', 'alpha', '--emoji', '🦊'],
      ['task', 'open', 'feature', '--project', '1'],
      ['task', 'brief', 'f1t1', brief],
    ]) {
      const result = await callWard(argv, ws);
      if (result.exitCode !== 0) throw new Error(`${argv.join(' ')}: ${result.stderr}`);
    }
    // Bookkeeping the mask must leave out, written straight into this test
    // workspace's tree: a worktree record, and a floor manifest.
    const worktrees = join(ws, 'projects/1-alpha/tasks/t1-feature/worktrees');
    mkdirSync(worktrees, { recursive: true });
    writeFileSync(join(worktrees, 'demo-feature.md'), '---\nbranch: quillwort\n---\n');
    writeFileSync(join(ws, 'projects/1-alpha/AGENTS.md'), '# Ward Floor\n\nquillwort\n');
  }, TIMEOUT_MS);

  afterAll(() => removeDir(scratch));

  test(
    'the first search creates the scratch index and finds the brief, by address',
    async () => {
      const result = await callWardEnv(['search', 'quillwort', '--json'], ws, env);
      expect(result.exitCode).toBe(0);
      const parsed = searchShape.parse(JSON.parse(result.stdout));
      if (parsed.mode !== 'qmd') throw new Error(`expected qmd mode: ${result.stderr}`);
      expect(parsed.refresh).toBe('created');
      expect(existsSync(env.INDEX_PATH ?? '')).toBe(true);
      expect(parsed.hits.map((hit) => hit.path)).toEqual([
        'projects/1-alpha/tasks/t1-feature/brief.md',
      ]);
      expect(parsed.hits[0]?.task).toEqual({ address: 'f1t1', state: 'active' });
    },
    TIMEOUT_MS,
  );

  test(
    'a record written after the first search is found by the next one',
    async () => {
      const note = await callWard(
        ['project', 'note', '1', 'quillwort also lives in the notes'],
        ws,
      );
      expect(note.exitCode).toBe(0);
      const parsed = searchShape.parse(
        JSON.parse((await callWardEnv(['search', 'quillwort', '--json'], ws, env)).stdout),
      );
      if (parsed.mode !== 'qmd') throw new Error('expected qmd mode');
      expect(parsed.refresh).toBe('updated');
      expect(parsed.hits.map((hit) => hit.path).sort()).toEqual([
        'projects/1-alpha/notes.md',
        'projects/1-alpha/tasks/t1-feature/brief.md',
      ]);
    },
    TIMEOUT_MS,
  );

  // design/0114-dream/: a dream's tidying reaches search through the merge
  // alone — the refresh before every search reads the record as it stands.
  test(
    "after a dream's merge, the rewritten note is found and the retired one is not",
    async () => {
      const ok = async (argv: string[]) => {
        const result = await callWard(argv, ws);
        if (result.exitCode !== 0) throw new Error(`${argv.join(' ')}: ${result.stderr}`);
        return result;
      };
      // The mask fixtures above were written straight into the tree; the merge
      // lands on a clean root only, so they are put aside first.
      gitOrThrow(ws, 'stash', '--include-untracked');
      await ok(['project', 'note', '1', 'the trellis is cedar']);
      const hits = async (term: string) => {
        const parsed = searchShape.parse(
          JSON.parse((await callWardEnv(['search', term, '--json'], ws, env)).stdout),
        );
        if (parsed.mode !== 'qmd') throw new Error('expected qmd mode');
        return parsed.hits.map((hit) => [hit.kind, hit.path]);
      };
      expect(await hits('cedar')).toEqual([['notes', 'projects/1-alpha/notes.md']]);

      // The dream: retire the quillwort note, rewrite the trellis note.
      await ok(['dream', 'open']);
      const notes = join(ws, 'floors/0-workspace/f0t1-steward-dream/projects/1-alpha/notes.md');
      const text = readFileSync(notes, 'utf8')
        .split('\n')
        .filter((line) => !line.includes('quillwort'))
        .join('\n')
        .replace('the trellis is cedar', 'the trellis was rebuilt in larch');
      writeFileSync(notes, text);
      writeFileSync(
        join(scratch, 'dream.md'),
        'Retired one note that no longer held (snapdragon).\n',
      );
      await ok(['dream', 'record', join(scratch, 'dream.md')]);
      // Unmerged, nothing has changed: search still reads the main line.
      expect(await hits('larch')).toEqual([]);
      expect(await hits('cedar')).toEqual([['notes', 'projects/1-alpha/notes.md']]);

      await ok(['workspace', 'merge', 'steward/dream']);
      // No step between the merge and the search.
      expect(await hits('larch')).toEqual([['notes', 'projects/1-alpha/notes.md']]);
      expect(await hits('cedar')).toEqual([]);
      expect(await hits('quillwort')).toEqual([
        ['brief', 'projects/1-alpha/tasks/t1-feature/brief.md'],
      ]);
      expect(await hits('snapdragon')).toEqual([['dream', 'projects/0-workspace/dreams/1.md']]);
    },
    TIMEOUT_MS,
  );
});
