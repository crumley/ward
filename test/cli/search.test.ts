// `ward search TERM` (design/0095-record-search/), in-process against a fake
// qmd at the WARD_QMD seam: no test here reaches a real qmd or any index. What
// is proven is Ward's half — degrading without qmd, bringing the index up to
// the record before every search (created, updated, moved), and putting each
// hit back in the record: its real file, its kind, and the address, floor or
// session it belongs to, derived at read time so a task move answers with the
// new address. What qmd's own glob selects is proven against the real tool in
// test/search/qmd-real.test.ts, which skips where qmd is not installed.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { doctorShape, searchShape } from '../../src/cli/schema.ts';
import { indexName, RECORD_MASK } from '../../src/search/qmd.ts';
import { workspaceId } from '../../src/workspace/identity.ts';
import {
  applyGitTestEnv,
  callWard,
  callWardEnv,
  makeTempDir,
  removeDir,
  writeFakeQmd,
} from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

let scratch: string;
let ws: string;
let fake: string;
let stateFile: string;
let logFile: string;

const withQmd = () => ({ WARD_QMD: fake, NO_COLOR: '1' });

async function search(...argv: string[]) {
  return callWardEnv(['search', ...argv], ws, withQmd());
}

function log(): string[] {
  try {
    return readFileSync(logFile, 'utf8').trim().split('\n');
  } catch {
    return [];
  }
}

function clearLog(): void {
  writeFileSync(logFile, '');
}

test('without qmd: unavailable, with the grep to run, exit 0', async () => {
  const result = await callWard(['search', 'zephyrine', '--json'], ws);
  expect(result.exitCode).toBe(0);
  const parsed = searchShape.parse(JSON.parse(result.stdout));
  expect(parsed).toEqual({
    mode: 'unavailable',
    term: 'zephyrine',
    hint: "rg -i --glob '*.md' --glob '!**/worktrees/**' 'zephyrine' projects sessions tasks repositories AGENTS.md",
  });
  const human = await callWard(['search', 'zephyrine'], ws);
  expect(human.exitCode).toBe(0);
  expect(human.stdout).toContain('qmd is not available. Search manually with:');
  expect(human.stdout).toContain('npm install -g @tobilu/qmd');
});

test('doctor names qmd as an optional tool when it is absent, and asks nothing of an index', async () => {
  const report = doctorShape.parse(JSON.parse((await callWard(['doctor', '--json'], ws)).stdout));
  expect(report.machine.find((finding) => finding.check === 'qmd')).toEqual({
    check: 'qmd',
    severity: 'info',
    message:
      'qmd not found — optional; ward search uses it to search the record: npm install -g @tobilu/qmd',
  });
  expect(report.workspace.some((finding) => finding.check === 'record index')).toBe(false);
});

test('before the first search, doctor says the index is not created and creates nothing', async () => {
  clearLog();
  const result = await callWardEnv(['doctor', '--json'], ws, withQmd());
  const report = doctorShape.parse(JSON.parse(result.stdout));
  expect(report.machine.find((finding) => finding.check === 'qmd')?.message).toBe(
    'qmd 2.0.1 (fake)',
  );
  expect(report.workspace.find((finding) => finding.check === 'record index')).toEqual({
    check: 'record index',
    severity: 'info',
    message: `${index} not created yet — the first ward search creates it (keyword only)`,
  });
  expect(log().filter((line) => !line.startsWith('--version'))).toEqual([
    `--index ${index} collection show record`,
  ]);
});

test('the first search creates the index, then searches it; each hit names what it belongs to', async () => {
  clearLog();
  const result = await search('zephyrine', '--json');
  expect(result.exitCode).toBe(0);
  const parsed = searchShape.parse(JSON.parse(result.stdout));
  if (parsed.mode !== 'qmd') throw new Error('expected qmd mode');
  expect(parsed.refresh).toBe('created');
  expect(parsed.index).toBe(index);
  expect(log()).toEqual([
    `--index ${index} collection show record`,
    `--index ${index} collection add ${ws} --name record --mask ${RECORD_MASK}`,
    expect.stringMatching(
      new RegExp(`^--index ${index} context add qmd://record A Ward workspace record`),
    ),
    `--index ${index} search --json -n 20 -c record zephyrine`,
  ]);
  const brief = parsed.hits.find((hit) => hit.kind === 'brief');
  expect(brief).toEqual({
    path: 'projects/1-alpha/tasks/t1-feature/brief.md',
    kind: 'brief',
    title: 'A decision',
    score: 0.9,
    snippet: 'We decided zephyrine wins.',
    floor: 1,
    task: { address: 'f1t1', state: 'active' },
  });
  // qmd folds `@` in a session file's name; the hit still names the real file and its id.
  const session = parsed.hits.find((hit) => hit.kind === 'session');
  expect(session?.path).toBe(`projects/1-alpha/tasks/t1-feature/sessions/${sessionId}.md`);
  expect(session?.session).toBe(sessionId);
  expect(session?.task).toEqual({ address: 'f1t1', state: 'active' });
  const notes = parsed.hits.find((hit) => hit.kind === 'notes');
  expect(notes).toMatchObject({ path: 'projects/1-alpha/notes.md', floor: 1 });
  expect(notes?.task).toBeUndefined();
});

test('a later search updates the index rather than creating it', async () => {
  clearLog();
  const parsed = searchShape.parse(JSON.parse((await search('zephyrine', '--json')).stdout));
  expect(parsed.mode === 'qmd' && parsed.refresh).toBe('updated');
  expect(log()).toEqual([
    `--index ${index} collection show record`,
    `--index ${index} update`,
    `--index ${index} search --json -n 20 -c record zephyrine`,
  ]);
});

test('a hyphen joining two words is a space for qmd, and --max is its -n', async () => {
  clearLog();
  await search('zephyrine-wins', '-n', '3', '--json');
  expect(log().at(-1)).toBe(`--index ${index} search --json -n 3 -c record zephyrine wins`);
});

test('human output leads each hit with its address, kind, and path', async () => {
  const result = await search('zephyrine');
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain(
    'f1t1  brief  A decision  90%\n  projects/1-alpha/tasks/t1-feature/brief.md\n  We decided zephyrine wins.\n',
  );
  expect(result.stdout).toContain('floor 1  notes');
});

test('after doctor sees the index standing here, it says so', async () => {
  const report = doctorShape.parse(
    JSON.parse((await callWardEnv(['doctor', '--json'], ws, withQmd())).stdout),
  );
  expect(report.workspace.find((finding) => finding.check === 'record index')).toEqual({
    check: 'record index',
    severity: 'ok',
    message: `${index} indexes this workspace's record`,
  });
});

test('an index registered at another root is moved here before the search, never merely updated', async () => {
  const state = JSON.parse(readFileSync(stateFile, 'utf8'));
  writeFileSync(
    stateFile,
    JSON.stringify({ collection: { ...state.collection, path: '/moved/away' } }),
  );
  const doctor = doctorShape.parse(
    JSON.parse((await callWardEnv(['doctor', '--json'], ws, withQmd())).stdout),
  );
  expect(doctor.workspace.find((finding) => finding.check === 'record index')?.message).toBe(
    `${index} stands at /moved/away — the next ward search moves it here ` +
      '(a moved workspace, or a second clone of it)',
  );
  clearLog();
  const parsed = searchShape.parse(JSON.parse((await search('zephyrine', '--json')).stdout));
  expect(parsed.mode === 'qmd' && parsed.refresh).toBe('moved');
  expect(log().slice(0, 3)).toEqual([
    `--index ${index} collection show record`,
    `--index ${index} collection remove record`,
    `--index ${index} collection add ${ws} --name record --mask ${RECORD_MASK}`,
  ]);
});

test('after a task moves floors, the next search names it by its new address', async () => {
  const moved = await callWard(['task', 'move', 'f1t1', '--to', '0'], ws);
  if (moved.exitCode !== 0) throw new Error(moved.stderr);
  const parsed = searchShape.parse(JSON.parse((await search('zephyrine', '--json')).stdout));
  if (parsed.mode !== 'qmd') throw new Error('expected qmd mode');
  const brief = parsed.hits.find((hit) => hit.kind === 'brief');
  expect(brief?.path).toMatch(/^projects\/0-workspace\/tasks\/t\d+-feature\/brief\.md$/);
  expect(brief?.task?.address).toMatch(/^f0t\d+$/);
  expect(parsed.hits.some((hit) => hit.task?.address === 'f1t1')).toBe(false);
});

// -- scaffolding ----------------------------------------------------------------
// One workspace, one floor whose notes and one task's brief and session record
// all mention a word nothing else does.

let index: string;
let sessionId: string;

beforeAll(async () => {
  applyGitTestEnv();
  scratch = makeTempDir();
  ws = await preparedWorkspace(join(scratch, 'ws'));
  stateFile = join(scratch, 'qmd-state.json');
  logFile = join(scratch, 'qmd.log');
  fake = writeFakeQmd(scratch, 'qmd', { stateFile, logFile });
  index = indexName(await workspaceId(ws));
  const briefFile = join(scratch, 'brief.md');
  writeFileSync(briefFile, '# A decision\n\nWe decided zephyrine wins.\n');
  for (const argv of [
    ['project', 'open', 'alpha', '--emoji', '🦊'],
    ['task', 'open', 'feature', '--project', '1'],
    ['task', 'brief', 'f1t1', briefFile],
    ['project', 'note', '1', 'zephyrine belongs on this floor'],
    ['session', 'open', 'f1t1', '--purpose', 'zephyrine work', '--handle', 'claude:zz'],
  ]) {
    const result = await callWard(argv, ws);
    if (result.exitCode !== 0) throw new Error(`${argv.join(' ')}: ${result.stderr}`);
    if (argv[0] === 'session') sessionId = /session (\S+)/.exec(result.stdout)?.[1] ?? '';
  }
});

afterAll(() => removeDir(scratch));
