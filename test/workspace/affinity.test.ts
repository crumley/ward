// Repository → floor affinity (design/0037-repo-floor-affinity/): the claim as
// a routing default — recorded at a floor, honoured when a task names a
// repository and no floor, overridden by an explicit floor, moved rather than
// split, and never moving work that is already placed.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  claimRepository,
  claimsOf,
  doubledClaims,
  placeByAffinity,
  recordedRepository,
  releaseRepository,
  requireRegistered,
} from '../../src/workspace/affinity.ts';
import { runDoctor } from '../../src/workspace/doctor.ts';
import {
  openProject,
  openProjectReport,
  readProjects,
  resolveProject,
} from '../../src/workspace/projects.ts';
import { addRepository } from '../../src/workspace/repos.ts';
import { closeTask, openTask } from '../../src/workspace/tasks.ts';
import { applyGitTestEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

// -- the claim ------------------------------------------------------------

test('a claim is recorded on the floor and read back from the record', async () => {
  await openProject(ws, 'toolchain'); // floor 1
  const report = await claimRepository(ws, 1, 'demo');
  expect(report.outcome).toBe('claimed');
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual(['demo']);
  expect(report.staying).toEqual([]);
});

test('claiming at open records the claim with the floor', async () => {
  const record = await openProject(ws, 'toolchain', { repositories: ['other', 'demo'] });
  expect(record.repositories).toEqual(['demo', 'other']); // sorted: one spelling per set
});

test('a repository is claimed by at most one open floor: the second claim MOVES it', async () => {
  await openProject(ws, 'first'); // floor 1
  await openProject(ws, 'second'); // floor 2
  await claimRepository(ws, 1, 'demo');
  const moved = await claimRepository(ws, 2, 'demo');

  expect(moved.outcome).toBe('moved');
  expect(moved.from).toBe(1);
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual([]);
  expect(claimsOf((await resolveProject(ws, 2)).record)).toEqual(['demo']);
});

test('a moved claim names the open tasks that stay where they were opened', async () => {
  await openProject(ws, 'first'); // floor 1
  await openProject(ws, 'second'); // floor 2
  await claimRepository(ws, 1, 'demo');
  await openTask(ws, 'in-flight', { floor: 1, repositories: ['demo'] });
  await openTask(ws, 'also-here', { floor: 1, repositories: ['demo'] });
  await closeTask(ws, 'f1t1', 'abandoned'); // a closed task is not still in flight

  const moved = await claimRepository(ws, 2, 'demo');
  expect(moved.staying.map((task) => task.address)).toEqual(['f1t2']);
  expect(moved.staying[0]).toMatchObject({ slug: 'also-here', floor: 1 });
});

// -- one claimant, held at open and settled when doubled (0139) -------------

test('project open --repo takes a held claim, by the rule project claim follows', async () => {
  await openProject(ws, 'first', { repositories: ['demo'] }); // floor 1
  await openTask(ws, 'in-flight', { floor: 1, repositories: ['demo'] });
  const { record, moved } = await openProjectReport(ws, 'second', {
    repositories: ['demo', 'other'],
  });

  expect(record.repositories).toEqual(['demo', 'other']);
  expect(moved).toHaveLength(1); // `other` was free: claimed, not moved
  expect(moved[0]).toMatchObject({ repository: 'demo', outcome: 'moved', from: 1 });
  expect(moved[0]?.alsoFrom).toBeUndefined();
  expect(moved[0]?.staying).toEqual([{ address: 'f1t1', slug: 'in-flight', floor: 1 }]);
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual([]);
  expect(await doubled()).toEqual([]);
  // One commit holds the new floor and the floor it took the claim from.
  expect(lastCommitPaths(ws)).toEqual(
    expect.arrayContaining(['projects/1-first/project.md', 'projects/2-second/project.md']),
  );
  expect(await placeByAffinity(ws, ['demo'])).toMatchObject({ floor: 2 });
});

test('project open with a free claim reports nothing moved', async () => {
  const { moved } = await openProjectReport(ws, 'first', { repositories: ['demo'] });
  expect(moved).toEqual([]);
});

test('a doubled claim routes to the lowest open floor until it is settled', async () => {
  await doubleClaim('demo');
  expect(await doubled()).toEqual([['demo', [1, 2]]]);
  expect(await placeByAffinity(ws, ['demo'])).toEqual({
    floor: 1,
    note: 'floor 1 by affinity: demo',
  });
});

test('claiming a doubled claim for a third floor takes it from every holder', async () => {
  await doubleClaim('demo');
  await openProject(ws, 'third'); // floor 3
  const report = await claimRepository(ws, 3, 'demo');

  expect(report).toMatchObject({ outcome: 'moved', from: 1, alsoFrom: [2] });
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual([]);
  expect(claimsOf((await resolveProject(ws, 2)).record)).toEqual([]);
  expect(claimsOf((await resolveProject(ws, 3)).record)).toEqual(['demo']);
  expect(await doubled()).toEqual([]);
});

test('claiming a doubled claim for a floor already holding it releases the others', async () => {
  await doubleClaim('demo');
  // Floor 2 holds it already, so this is no longer "satisfied": floor 1 is
  // released, and routing moves from 1 to 2.
  const report = await claimRepository(ws, 2, 'demo');
  expect(report).toMatchObject({ outcome: 'moved', from: 1, repository: 'demo' });
  expect(report.alsoFrom).toBeUndefined();
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual([]);
  expect(claimsOf((await resolveProject(ws, 2)).record)).toEqual(['demo']);
  expect((await claimRepository(ws, 2, 'demo')).outcome).toBe('satisfied');
});

test("a closed floor's claim is neither doubled nor taken", async () => {
  await doubleClaim('demo');
  await closeProject(ws, 1);
  expect(await doubled()).toEqual([]);
  expect((await claimRepository(ws, 2, 'demo')).outcome).toBe('satisfied');
  // The inert claim stays on the closed record: closing is not this verb's.
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual(['demo']);
});

test('re-claiming where it already is converges and says so', async () => {
  await openProject(ws, 'first'); // floor 1
  await claimRepository(ws, 1, 'demo');
  expect((await claimRepository(ws, 1, 'demo')).outcome).toBe('satisfied');
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual(['demo']);
});

test('an unregistered name is refused before anything is written', async () => {
  await openProject(ws, 'first'); // floor 1
  expect(claimRepository(ws, 1, 'nonesuch')).rejects.toThrow(
    /no repository named 'nonesuch' is registered — see: ward repo list/,
  );
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual([]);
  expect(() => requireRegistered(ws, 'demo')).not.toThrow();
});

test('release drops the claim; releasing what was never held converges', async () => {
  await openProject(ws, 'first'); // floor 1
  await claimRepository(ws, 1, 'demo');
  expect((await releaseRepository(ws, 1, 'demo')).outcome).toBe('released');
  expect(claimsOf((await resolveProject(ws, 1)).record)).toEqual([]);
  expect((await releaseRepository(ws, 1, 'demo')).outcome).toBe('absent');
});

// -- placement ------------------------------------------------------------

test('one claimant routes, and the note says why', async () => {
  await openProject(ws, 'first'); // floor 1
  await claimRepository(ws, 1, 'demo');
  expect(await placeByAffinity(ws, ['demo'])).toEqual({
    floor: 1,
    note: 'floor 1 by affinity: demo',
  });
});

test('no claimant leaves the task bare, with the hint that would fix it', async () => {
  expect(await placeByAffinity(ws, ['demo'])).toEqual({
    note: 'no floor claims demo — ward project claim FLOOR demo',
  });
  expect(await placeByAffinity(ws, [])).toEqual({}); // nothing named, nothing to say
});

test('two claimants refuse and name both floors — --project resolves it', async () => {
  await openProject(ws, 'first'); // floor 1
  await openProject(ws, 'second'); // floor 2
  await claimRepository(ws, 1, 'demo');
  await claimRepository(ws, 2, 'other');
  expect(placeByAffinity(ws, ['demo', 'other'])).rejects.toThrow(
    /claimed by different floors — floor 1 claims demo \(first\); floor 2 claims other \(second\)/,
  );
});

test("a closed floor's claims are inert — they route nothing", async () => {
  await openProject(ws, 'first'); // floor 1
  await claimRepository(ws, 1, 'demo');
  await closeProject(ws, 1);
  expect(await placeByAffinity(ws, ['demo'])).toEqual({
    note: 'no floor claims demo — ward project claim FLOOR demo',
  });
  expect(claimRepository(ws, 1, 'demo')).rejects.toThrow(/floor 1 is closed/);
});

test('a task records what it touches, and a single record answers for worktree create', async () => {
  await openProject(ws, 'first'); // floor 1
  await claimRepository(ws, 1, 'demo');
  const one = await openTask(ws, 'single', { floor: 1, repositories: ['demo'] });
  expect(one.record.repositories).toEqual(['demo']);
  expect(recordedRepository(one)).toBe('demo');

  const several = await openTask(ws, 'several', { floor: 1, repositories: ['demo', 'other'] });
  expect(recordedRepository(several)).toBeUndefined(); // the caller names it
  const none = await openTask(ws, 'none', { floor: 1 });
  expect(recordedRepository(none)).toBeUndefined();
});

// -- doctor ---------------------------------------------------------------

test('doctor names a claim on an unregistered repository, with both remedies', async () => {
  await openProject(ws, 'first'); // floor 1
  await claimRepository(ws, 1, 'demo');
  // The repository leaves the set; the claim survives, pointing at nothing.
  const project = (await readProjects(ws))[0];
  expect(project).toBeDefined();
  await removeRepositoryRecord(ws, 'demo');

  const report = await runDoctor(ws);
  const finding = report.workspace.find((item) => item.check === 'floor claims');
  expect(finding?.severity).toBe('warn');
  expect(finding?.message).toContain("floor 1 (first) claims 'demo', which is not registered");
  expect(finding?.message).toContain('ward project release 1 demo');
  expect(report.healthy).toBe(true); // a dangling claim routes nothing; it breaks nothing
});

test('doctor names a doubled claim: the floors, the routing meanwhile, the settling command', async () => {
  await doubleClaim('demo');
  const report = await runDoctor(ws);
  const findings = report.workspace.filter((item) => item.check === 'floor claims');
  expect(findings).toHaveLength(1);
  expect(findings[0]).toEqual({
    check: 'floor claims',
    severity: 'warn',
    message:
      "'demo' is claimed by open floors 1 (first) and 2 (second) — a claim routes to one " +
      'floor, and until this is settled a task opened with --repo demo goes to floor 1, the ' +
      'lowest. Keep the claim on one floor: ward project claim FLOOR demo takes it from the ' +
      "others (ward project claim 1 demo keeps today's routing)",
  });
  expect(report.healthy).toBe(true); // routing still answers; doctor settles nothing
  expect(claimsOf((await resolveProject(ws, 2)).record)).toEqual(['demo']);

  await claimRepository(ws, 1, 'demo');
  const after = await runDoctor(ws);
  expect(after.workspace.filter((item) => item.check === 'floor claims')).toEqual([]);
});

// -- setup ----------------------------------------------------------------
// A fresh workspace per case with two registered repositories, `demo` and
// `other`, whose remotes are local bare repositories: a claim is about the
// registered set, so every case needs one it can point at.

let scratch: string;
let ws: string;

beforeAll(() => {
  applyGitTestEnv();
  scratch = makeTempDir();
});

afterAll(() => removeDir(scratch));

let counter = 0;
beforeEach(async () => {
  counter += 1;
  ws = join(scratch, `case-${counter}`);
  await preparedWorkspace(ws);
  for (const name of ['demo', 'other']) {
    await addRepository(ws, makeRemote(join(scratch, `remote-${counter}-${name}`)), name);
  }
});

/** A bare repository with one commit — the source `repo add` clones from. */
function makeRemote(path: string): string {
  preparedRemote(path, { branch: 'main', files: { 'README.md': '# seed\n' } });
  return path;
}

/** Close a floor by writing its record — `project close` is not a verb yet. */
async function closeProject(root: string, floor: number): Promise<void> {
  const { writeDocument, readDocument } = await import('../../src/store/document.ts');
  const { projectRecordType } = await import('../../src/store/types.ts');
  const found = await resolveProject(root, floor);
  const existing = await readDocument(root, projectRecordType(found.dir));
  await writeDocument(root, projectRecordType(found.dir), {
    data: { ...found.record, state: 'closed', closedAt: new Date().toISOString() },
    body: existing.body,
  });
}

/**
 * Leave a repository claimed by two open floors, 1 (`first`) and 2
 * (`second`), by writing floor 2's record — what an older Ward's
 * `project open --repo` did, and what two machines claiming before a sync do.
 */
async function doubleClaim(name: string): Promise<void> {
  await openProject(ws, 'first', { repositories: [name] }); // floor 1
  await openProject(ws, 'second'); // floor 2
  const { writeDocument, readDocument } = await import('../../src/store/document.ts');
  const { projectRecordType } = await import('../../src/store/types.ts');
  const found = await resolveProject(ws, 2);
  const existing = await readDocument(ws, projectRecordType(found.dir));
  await writeDocument(ws, projectRecordType(found.dir), {
    data: { ...found.record, repositories: [name] },
    body: existing.body,
  });
  const { commitRecords } = await import('../../src/workspace/scan.ts');
  commitRecords(ws, 'Double a claim', found.dir);
}

/** Each doubled claim with its holders' floor numbers, as doctor reads them. */
async function doubled(): Promise<[string, number[]][]> {
  return [...doubledClaims(await readProjects(ws))].map(([name, holders]) => [
    name,
    holders.map((holder) => holder.record.floor),
  ]);
}

/** The paths the workspace's latest journal commit touched. */
function lastCommitPaths(root: string): string[] {
  const shown = Bun.spawnSync(['git', '-C', root, 'show', '--name-only', '--format=', 'HEAD']);
  return shown.stdout.toString().trim().split('\n');
}

/** Unregister a repository by removing its record, leaving the claim dangling. */
async function removeRepositoryRecord(root: string, name: string): Promise<void> {
  const { rmSync } = await import('node:fs');
  rmSync(join(root, 'repositories', `${name}.md`));
}
