// How a printed command names the program Ward runs
// (design/0127-doctor-and-wording-followups/): the plain name when typing it
// runs the same binary, the full path only when it would not — and the Rex
// host's stray-window remedy spelled that way.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  closeWindowArgv,
  groupWindowsArgv,
  type RexReply,
  type RexRunner,
  rexHost,
  sessionsArgv,
  whoamiArgv,
} from '../../src/host/rex.ts';
import { spokenProgram } from '../../src/host/spoken-program.ts';
import { makeTempDir, removeDir } from '../helpers.ts';
import { expectPlain, readCommand } from './plain-command.ts';

// Each row: what Ward runs, the PATH a person's shell searches, and what the
// printed command calls it. `@A` is a rex in directory a, `@B` a different
// rex in b, `@L` a link onto `@A`.
test.each<[string, string, string, string]>([
  ['the plain name, found on PATH', 'rex', '@a', 'rex'],
  ['a path that PATH also finds under the name', '@A', '@a', 'rex'],
  ['a link onto the binary PATH finds', '@L', '@a', 'rex'],
  ['a path that PATH finds first, among others', '@A', '@a:@b', 'rex'],
  ['a path while PATH finds a different rex', '@B', '@a:@b', '@B'],
  ['a path while the name is not on PATH', '@A', '', '@A'],
  ['a link while the name is not on PATH: the link, as Ward runs it', '@L', '', '@L'],
  ['the plain name, found nowhere', 'rex', '', 'rex'],
])('%s', (_, program, path, said) => {
  expect(spokenProgram('rex', at(program), { PATH: at(path) })).toBe(at(said));
});

test("the Rex host's stray-window remedy names the program as a person would type it", () => {
  for (const [program, path, said] of [
    ['@B', '@a', '@B'],
    ['@A', '@a', 'rex'],
  ] as const) {
    const host = rexHost(
      { WARD_REX_BIN: at(program), PATH: at(path) },
      { runner: surveyRunner(), stateDir: join(scratch, 'state') },
    );
    const survey = host.survey?.({ workspace: 'ws-id', blocks: [], names: ['ws-f0-workspace'] });
    expect(survey).toMatchObject({ outcome: 'answered', groups: ['session:S1'] });
    if (survey?.outcome !== 'answered') return;
    expect(survey.windows.map((window) => window.closeCommand)).toEqual([
      [at(said), ...closeWindowArgv('session:S1', 'window:W1')].join(' '),
    ]);
    // The rule the tmux host's remedies are held to (design/0134): plain, and
    // read back by every shell here as the words Ward runs. A path is run as
    // itself, so only the plain name goes through the shells' stand-ins.
    for (const window of survey.windows) {
      if (said === 'rex') {
        expectPlain(
          [window.closeCommand],
          [['rex', ...closeWindowArgv('session:S1', 'window:W1')]],
        );
      } else {
        expect(readCommand(window.closeCommand).problems).toEqual([]);
      }
    }
  }
});

// -- below the cases ------------------------------------------------------------------

let scratch: string;

beforeAll(() => {
  scratch = makeTempDir();
  for (const dir of ['a', 'b']) {
    mkdirSync(join(scratch, dir));
    writeFileSync(join(scratch, dir, 'rex'), `#!/bin/sh\necho ${dir}\n`);
    chmodSync(join(scratch, dir, 'rex'), 0o755);
  }
  symlinkSync(join(scratch, 'a', 'rex'), join(scratch, 'link-to-rex'));
});

afterAll(() => removeDir(scratch));

/** A row's shorthand, spelled out under the scratch directory. */
function at(spelled: string): string {
  return spelled
    .replaceAll('@A', join(scratch, 'a', 'rex'))
    .replaceAll('@B', join(scratch, 'b', 'rex'))
    .replaceAll('@L', join(scratch, 'link-to-rex'))
    .replaceAll('@a', join(scratch, 'a'))
    .replaceAll('@b', join(scratch, 'b'));
}

/** A Rex holding one group with one window that nothing records: a stray. */
function surveyRunner(): RexRunner {
  const answers: [readonly string[], object][] = [
    [whoamiArgv(), { host_id: 'h', instance_id: 'i', rex_version: '1.0.1', api_revision: 31 }],
    [sessionsArgv(), { sessions: [{ session_id: 'session:S1', label: 'ws-f0-workspace' }] }],
    [
      groupWindowsArgv('session:S1'),
      { windows: [{ window_id: 'window:W1', label: 'stray', layers: [] }] },
    ],
  ];
  let next = 0;
  return {
    run(argv): RexReply {
      const answer = answers[next];
      if (answer === undefined) throw new Error(`unscripted call: ${JSON.stringify(argv)}`);
      expect(argv).toEqual([...answer[0]]);
      next += 1;
      return { exitCode: 0, stdout: `${JSON.stringify(answer[1])}\n`, stderr: '', timedOut: false };
    },
  };
}
