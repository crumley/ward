// `ward guide` (design/0105-guide/): the guidance this build ships, read from
// the build — the workspace guidance and the floor manifest byte for byte as
// creation installs them, and the terms table. It needs no workspace; inside
// one it says how the installed copy stands. The terms table is held against
// the command tree, so a row cannot name a verb this build does not have. And
// the top-level help lists the commands by purpose.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pkg from '../../package.json' with { type: 'json' };
import { guideShape } from '../../src/cli/schema.ts';
import { FISH_SHORTHAND_NAMES } from '../../src/shell/shorthands.ts';
import { GUIDE_TOPICS, TERMS, termsText } from '../../src/workspace/guide.ts';
import { AGENTS_MD, FLOOR_AGENTS_MD } from '../../src/workspace/templates.ts';
import { LEGACY_AGENTS_MD } from '../fixtures/legacy.ts';
import { applyGitTestEnv, callWard, callWardEnv, makeTempDir, removeDir } from '../helpers.ts';
import { preparedWorkspace } from '../prepared.ts';

// -- the index --------------------------------------------------------------------

test('with no topic: every topic in a line, and how the installed guidance stands here', async () => {
  const result = await callWard(['guide'], ws);
  expect(result.exitCode).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout.trimEnd().split('\n')).toEqual([
    `ward ${pkg.version} — the guidance this build ships, read from the build and so matched to its verbs`,
    '  ward guide workspace  the workspace guidance, installed as AGENTS.md at a workspace root',
    "  ward guide floor      a floor's manifest, installed as AGENTS.md beside each floor's record",
    "  ward guide terms      what people say, in Ward's terms and the verbs that act on them",
    "AGENTS.md here is this build's text",
  ]);
  const document = guideShape.parse(JSON.parse((await callWard(['guide', '--json'], ws)).stdout));
  expect(document).toMatchObject({
    version: pkg.version,
    topics: GUIDE_TOPICS.map((topic) => ({ topic })),
    installed: { path: 'AGENTS.md', standing: 'current' },
  });
});

test('outside any workspace it answers a declared agent too, and says nothing of an installed copy', async () => {
  const result = await callWardEnv(['guide'], outside, { WARD_AGENT: '1', NO_COLOR: '1' });
  expect(result.exitCode).toBe(0);
  expect(result.stdout.trimEnd().split('\n')).toHaveLength(4);
  const document = JSON.parse((await callWard(['guide', '--json'], outside)).stdout);
  expect(guideShape.parse(document)).not.toHaveProperty('installed');
});

// -- the texts ---------------------------------------------------------------------

test('guide workspace is the workspace guidance creation installs, byte for byte', async () => {
  const result = await callWard(['guide', 'workspace'], ws);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toBe(AGENTS_MD);
  expect(result.stderr).toBe(''); // the installed copy is this text: nothing to remark on
  expect(result.stdout).toBe(await Bun.file(join(ws, 'AGENTS.md')).text());
});

test('guide floor is the floor manifest creation installs, byte for byte', async () => {
  const result = await callWard(['guide', 'floor'], ws);
  expect(result.stdout).toBe(FLOOR_AGENTS_MD);
  expect(result.stdout).toBe(await Bun.file(join(ws, 'projects/0-workspace/AGENTS.md')).text());
});

test("over an older installed default it still prints this build's text, and says so on stderr", async () => {
  writeFileSync(join(stale, 'AGENTS.md'), LEGACY_AGENTS_MD);
  const result = await callWard(['guide', 'workspace'], stale);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toBe(AGENTS_MD);
  expect(result.stderr).toMatch(
    new RegExp(
      `^ward ${pkg.version.replaceAll('.', '\\.')} — AGENTS\\.md here is an older Ward's default ` +
        '\\(.+\\) — ward workspace upgrade brings it forward\\n$',
    ),
  );
  const document = guideShape.parse(
    JSON.parse((await callWard(['guide', 'workspace', '--json'], stale)).stdout),
  );
  expect(document).toMatchObject({ topic: 'workspace', text: AGENTS_MD });
  expect(document.installed?.standing).toBe('stale');
  expect(document.installed?.era).toBeString();

  writeFileSync(join(stale, 'AGENTS.md'), '# Ours\n');
  expect((await callWard(['guide'], stale)).stdout).toContain(
    "AGENTS.md here is this workspace's own text, which an upgrade leaves alone",
  );
});

test('an unknown topic is a usage error that names the topics', async () => {
  const result = await callWard(['guide', 'everything'], ws);
  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe('');
  for (const topic of GUIDE_TOPICS) expect(result.stderr).toContain(topic);
});

// -- the terms ----------------------------------------------------------------------

test('guide terms prints the table, and --json carries its rows', async () => {
  const result = await callWard(['guide', 'terms'], outside);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toBe(termsText());
  expect(result.stdout.split('\n').filter((line) => line.startsWith('| '))).toHaveLength(
    TERMS.length + 2, // the header and its rule
  );
  const document = guideShape.parse(
    JSON.parse((await callWard(['guide', 'terms', '--json'], outside)).stdout),
  );
  expect(document).toMatchObject({ topic: 'terms', terms: TERMS.map((term) => ({ ...term })) });
});

test('every verb the terms name is one this build has, with the flags the row spells', async () => {
  const verbs = TERMS.flatMap((term) => term.verbs);
  expect(verbs.length).toBeGreaterThan(TERMS.length);
  for (const verb of verbs) {
    const [program, ...words] = verb.split(' ');
    if (program !== 'ward') {
      // A shell shorthand: one of the names the shell layer emits.
      expect([verb, FISH_SHORTHAND_NAMES.includes(program as never)]).toEqual([verb, true]);
      continue;
    }
    // The command path is the leading lower-case words — less a trailing one
    // that is a value the verb takes (`ward guide workspace`), which the
    // verb's own usage line settles.
    const firstArgument = words.findIndex((word) => !/^[a-z]+$/.test(word));
    let path = firstArgument === -1 ? words : words.slice(0, firstArgument);
    let help = await callWard([...path, '--help'], outside);
    if (!help.stdout.includes(`ward ${path.join(' ')}`)) {
      path = path.slice(0, -1);
      help = await callWard([...path, '--help'], outside);
    }
    expect([verb, help.exitCode]).toEqual([verb, 0]);
    expect([verb, path.length > 0 && help.stdout.includes(`ward ${path.join(' ')}`)]).toEqual([
      verb,
      true,
    ]);
    for (const flag of words.filter((word) => word.startsWith('--'))) {
      expect([verb, flag, help.stdout.includes(flag)]).toEqual([verb, flag, true]);
    }
  }
});

// -- help, by purpose -------------------------------------------------------------------

test('the top-level help lists every command once, under the purpose it serves', async () => {
  const help = (await callWard(['--help'], outside)).stdout;
  const menu = help.slice(help.indexOf('\nWhere things stand:'));
  const sections = [...menu.matchAll(/^(\S[^\n]*):\n((?: {2}\S[^\n]*\n)+)/gm)].map((match) => [
    match[1],
    [...(match[2] ?? '').matchAll(/^ {2}(\S+)/gm)].map((line) => line[1]),
  ]);
  expect(sections).toEqual([
    ['Where things stand', ['status', 'whoami', 'doctor', 'search', 'context']],
    ['Work', ['project', 'task', 'worktree', 'edit', 'reflection', 'dream']],
    ['Sessions', ['session']],
    ['The workspace', ['workspace', 'repo', 'shell']],
    ['Reference', ['guide', 'schema']],
  ]);
});

// -- scaffolding ----------------------------------------------------------------------

let scratch: string;
let ws: string;
let stale: string;
let outside: string;

beforeAll(async () => {
  applyGitTestEnv();
  scratch = makeTempDir();
  ws = join(scratch, 'ws');
  stale = join(scratch, 'stale');
  outside = join(scratch, 'outside');
  await preparedWorkspace(ws);
  await preparedWorkspace(stale);
  await Bun.write(join(outside, '.keep'), '');
});

afterAll(() => removeDir(scratch));
