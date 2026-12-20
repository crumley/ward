// Which rex Ward runs (design/0135-rex-program-off-path/): the one
// WARD_REX_BIN names, else `rex` on PATH, else the one at Rex's install
// location on macOS, under the environment's HOME — and, found nowhere, a
// sentence that names the cause and what to do, never a spawn's error. The
// host built over such an environment answers every call with that sentence,
// and doctor's check says which program answered.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  programSource,
  type RexProgram,
  rexHost,
  rexInstallPath,
  rexProgram,
} from '../../src/host/rex.ts';
import { makeTempDir, removeDir } from '../helpers.ts';

type Row = [string, () => Record<string, string>, string, () => RexProgram];

test.each<Row>([
  [
    'WARD_REX_BIN wins over PATH and the install location',
    () => ({ WARD_REX_BIN: named, PATH: onPath, HOME: installed }),
    'darwin',
    () => ({ found: true, program: named, from: 'WARD_REX_BIN' }),
  ],
  [
    'WARD_REX_BIN may be a bare name, looked up on PATH',
    () => ({ WARD_REX_BIN: 'rex', PATH: onPath }),
    'linux',
    () => ({ found: true, program: join(onPath, 'rex'), from: 'WARD_REX_BIN' }),
  ],
  [
    'rex on PATH comes before the install location',
    () => ({ PATH: onPath, HOME: installed }),
    'darwin',
    () => ({ found: true, program: join(onPath, 'rex'), from: 'PATH' }),
  ],
  [
    'off PATH on macOS, the install location under HOME',
    () => ({ PATH: empty, HOME: installed }),
    'darwin',
    () => ({
      found: true,
      program: rexInstallPath(installed, 'darwin') ?? '',
      from: 'install location',
    }),
  ],
])('%s', (_, env, platform, expected) => {
  expect(rexProgram(env(), { platform })).toEqual(expected());
});

test.each<[string, () => Record<string, string>, string, () => string]>([
  [
    'WARD_REX_BIN naming nothing runnable is said as that',
    () => ({ WARD_REX_BIN: '/nonexistent/rex', PATH: onPath }),
    'darwin',
    () =>
      'WARD_REX_BIN names /nonexistent/rex, which is not a program Ward can run — correct it, or unset it',
  ],
  [
    'on macOS, off PATH and not installed',
    () => ({ PATH: empty, HOME: bare }),
    'darwin',
    () =>
      `rex is not on PATH and not at its usual location (${rexInstallPath(bare, 'darwin')}) — Rex ` +
      'puts it on PATH only in its own terminals; install Rex, or set WARD_REX_BIN to the rex program',
  ],
  [
    'an install location is not looked at without a HOME in the environment',
    () => ({ PATH: empty }),
    'darwin',
    () =>
      `rex is not on PATH and not at its usual location (${rexInstallPath('~', 'darwin')}) — Rex ` +
      'puts it on PATH only in its own terminals; install Rex, or set WARD_REX_BIN to the rex program',
  ],
  [
    'elsewhere no install location is guessed',
    () => ({ PATH: empty, HOME: installed }),
    'linux',
    () =>
      'rex is not on PATH, and Ward knows no usual location for it on linux — put it on PATH, or ' +
      'set WARD_REX_BIN to the rex program',
  ],
])('%s', (_, env, platform, reason) => {
  expect(rexProgram(env(), { platform })).toEqual({ found: false, reason: reason() });
});

test('the install location is under the version Rex keeps current, never a numbered one', () => {
  expect(rexInstallPath('/h', 'darwin')).toBe(
    '/h/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex',
  );
  expect(rexInstallPath('/h', 'linux')).toBeUndefined();
});

test.each<[Extract<RexProgram, { found: true }>, string]>([
  [{ found: true, program: '/p/rex', from: 'PATH' }, 'rex from PATH (/p/rex)'],
  [
    { found: true, program: '/i/rex', from: 'install location' },
    'rex from its install location (/i/rex), not on PATH here',
  ],
  [{ found: true, program: '/b/rex', from: 'WARD_REX_BIN' }, 'rex named by WARD_REX_BIN (/b/rex)'],
])('doctor names %o as %s', (found, said) => {
  expect(programSource(found)).toBe(said);
});

test('a host whose rex is found nowhere answers with that sentence, asking nothing', () => {
  const host = rexHost({ PATH: empty, HOME: bare, WARD_STATE_DIR: join(scratch, 'state') });
  const check = host.check();
  expect(check).toEqual({
    usable: false,
    reason: expect.stringMatching(/^rex is not on PATH/),
    runsUnknown: true,
  });
  expect(host.find('s1', { group: 'g', runs: [run] } as never)).toEqual({
    outcome: 'unknown',
    reason: (check as { reason: string }).reason,
  });
});

test('a host whose rex is found says which, in its check', () => {
  const host = rexHost({ PATH: answering, WARD_STATE_DIR: join(scratch, 'state') });
  expect(host.check()).toEqual({
    usable: true,
    version: 'rex 9.9.9 (api 99)',
    program: `rex from PATH (${join(answering, 'rex')})`,
  });
});

// -- setup ----------------------------------------------------------------

let scratch: string;
/** A PATH directory holding an executable named rex. */
let onPath: string;
/** A PATH directory holding a rex that answers whoami. */
let answering: string;
/** A PATH directory holding nothing. */
let empty: string;
/** A HOME with rex at its macOS install location. */
let installed: string;
/** A HOME with nothing in it. */
let bare: string;
/** An executable WARD_REX_BIN names by its path. */
let named: string;

const run = { binding: { block: 'block:1', hostId: 'h', instanceId: 'i' }, epoch: 1 };

function executable(path: string, body = '#!/bin/sh\nexit 4\n'): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

beforeAll(() => {
  scratch = makeTempDir();
  onPath = join(scratch, 'path');
  answering = join(scratch, 'answering');
  empty = join(scratch, 'empty');
  installed = join(scratch, 'installed');
  bare = join(scratch, 'bare');
  named = join(scratch, 'named', 'rex');
  executable(join(onPath, 'rex'));
  executable(
    join(answering, 'rex'),
    '#!/bin/sh\necho \'{"host_id":"h","instance_id":"i","rex_version":"9.9.9","api_revision":99}\'\n',
  );
  mkdirSync(empty);
  mkdirSync(bare);
  executable(rexInstallPath(installed, 'darwin') ?? '');
  executable(named);
});

afterAll(() => removeDir(scratch));
