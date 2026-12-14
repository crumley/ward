// Which processes stand in a worktree a close would remove
// (design/0126-close-refuses-running-process/): the decision over a process
// table, and the two ways the table is read — /proc on Linux, ps and lsof
// elsewhere — each parsed from what the platform prints.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  occupantsOf,
  type ProcessRow,
  parseLsofCwds,
  parsePs,
  readProcTable,
  shortCommand,
} from '../../src/workspace/occupants.ts';
import { makeTempDir, removeDir } from '../helpers.ts';

const WT = '/ws/floors/1-p/f1t1-feature';
// Above the tables that call it: a module-level binding below a test.each
// table is in its temporal dead zone when the table is built.
let nextPid = 500;
function row(cwd: string, command: string): ProcessRow {
  nextPid += 1;
  return { pid: nextPid, ppid: 1, command, cwd };
}
const PLACE = { label: 'floors/1-p/f1t1-feature', path: WT };

// self 100 ← shell 90 ← terminal 80 ← init 1; the rest are strangers to it.
const CALLER: ProcessRow[] = [
  { pid: 1, ppid: 0, command: '/sbin/launchd', cwd: '/' },
  { pid: 80, ppid: 1, command: 'tmux', cwd: '/ws' },
  { pid: 90, ppid: 80, command: '-zsh', cwd: WT },
  { pid: 100, ppid: 90, command: 'bun ward task close f1t1', cwd: `${WT}/src` },
];

test.each<[string, ProcessRow, 'working directory' | 'command line' | undefined]>([
  ['its working directory is the worktree', row(`${WT}`, 'mise run check'), 'working directory'],
  ['its working directory is beneath it', row(`${WT}/test`, 'bun test'), 'working directory'],
  ['a sibling worktree sharing the prefix', row(`${WT}-two`, 'bun test'), undefined],
  [
    'its command line names a file inside',
    row('/ws', `bun ${WT}/src/cli/index.ts`),
    'command line',
  ],
  ['its command line names the worktree itself', row('/ws', `mise --cd ${WT}`), 'command line'],
  ['quoted on its command line', row('/ws', `sh -c "cd '${WT}' && x"`), 'command line'],
  ['a longer path that only starts the same', row('/ws', `ls ${WT}-two/x`), undefined],
  ['neither', row('/elsewhere', 'vim notes.md'), undefined],
  ['no readable working directory', { pid: 7, ppid: 1, command: 'launchd' }, undefined],
])('a process counts when %s', (_, process, by) => {
  const { running, own } = occupantsOf({ rows: [...CALLER, process], helpers: [] }, [PLACE], 100);
  expect(running).toEqual(
    by === undefined
      ? []
      : [{ pid: process.pid, command: process.command, place: PLACE.label, by }],
  );
  // The caller and its ancestry are never what a close waits for.
  expect(own.map((o) => o.pid)).toEqual([90, 100]);
});

test('the helpers that read the table are not counted, nor are ancestors once a loop', () => {
  const helper = { pid: 200, ppid: 100, command: 'lsof -d cwd', cwd: WT };
  const child = { pid: 201, ppid: 100, command: 'sleep 30', cwd: WT };
  const looped = [
    { pid: 100, ppid: 101, command: 'a', cwd: WT },
    { pid: 101, ppid: 100, command: 'b', cwd: WT },
  ];
  const table = { rows: [...CALLER, helper, child], helpers: [200] };
  // A child of the caller is not the caller: a gate started from the same
  // harness is exactly what the close must wait for.
  expect(occupantsOf(table, [PLACE], 100).running.map((o) => o.pid)).toEqual([201]);
  expect(occupantsOf({ rows: looped, helpers: [] }, [PLACE], 100).own.length).toBe(2);
});

test('every place is checked, and an occupant names the one it stands in', () => {
  const other = { label: 'floors/1-p/f1t1-docs', path: '/ws/floors/1-p/f1t1-docs' };
  const rows = [row(`${other.path}/x`, 'bun test')];
  const [found] = occupantsOf({ rows, helpers: [] }, [PLACE, other], 100).running;
  expect(found?.place).toBe(other.label);
});

test('ps rows: pid, ppid, then the whole command line', () => {
  expect(parsePs('  PID\n    1     0 /sbin/launchd\n  412   1 bun test  a b\n\nnoise\n')).toEqual([
    { pid: 1, ppid: 0, command: '/sbin/launchd' },
    { pid: 412, ppid: 1, command: 'bun test  a b' },
  ]);
});

test("lsof -F pn: each pid's first name line is its working directory", () => {
  const out = 'p518\nfcwd\nn/\np521\nfcwd\nn/Users/x/w t\np9\nfcwd\n';
  expect([...parseLsofCwds(out)]).toEqual([
    [518, '/'],
    [521, '/Users/x/w t'],
  ]);
});

test('a refusal shortens a long command to one line', () => {
  expect(shortCommand('a\n  b')).toBe('a b');
  const long = shortCommand('x'.repeat(100), 10);
  expect(long).toBe(`${'x'.repeat(9)}…`);
});

test('/proc: stat after the last parenthesis, cmdline split on NUL, cwd as a link', () => {
  const proc = join(scratch, 'proc');
  fakeProc(proc, 1, '1 (systemd) S 0 1', '/sbin/init\0', '/');
  fakeProc(proc, 42, '42 (my (odd) name) R 7 42', 'bun\0test\0', WT);
  fakeProc(proc, 43, '43 (kworker/0:1) I 2 0', '', undefined, 'kworker/0:1\n');
  mkdirSync(join(proc, 'self'), { recursive: true }); // not a pid: skipped
  const table = readProcTable(proc);
  expect('rows' in table && [...table.rows].sort((a, b) => a.pid - b.pid)).toEqual([
    { pid: 1, ppid: 0, command: '/sbin/init', cwd: '/' },
    { pid: 42, ppid: 7, command: 'bun test', cwd: WT },
    { pid: 43, ppid: 2, command: '[kworker/0:1]' },
  ]);
});

test('/proc that cannot be read is an honest gap, never an empty table', () => {
  const missing = readProcTable(join(scratch, 'no-proc'));
  expect('unavailable' in missing && missing.unavailable).toContain('cannot read');
  mkdirSync(join(scratch, 'empty-proc'));
  const empty = readProcTable(join(scratch, 'empty-proc'));
  expect('unavailable' in empty && empty.unavailable).toContain('lists no processes');
});

// -- setup ----------------------------------------------------------------

let scratch: string;

function fakeProc(
  root: string,
  pid: number,
  stat: string,
  cmdline: string,
  cwd: string | undefined,
  comm?: string,
): void {
  const dir = join(root, String(pid));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'stat'), stat);
  writeFileSync(join(dir, 'cmdline'), cmdline);
  if (comm !== undefined) writeFileSync(join(dir, 'comm'), comm);
  if (cwd !== undefined) symlinkSync(cwd, join(dir, 'cwd'));
}

beforeAll(() => {
  scratch = makeTempDir();
});

afterAll(() => {
  removeDir(scratch);
});
