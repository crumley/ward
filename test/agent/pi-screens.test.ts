// pi's input line, read off the screens pi 1.8.0 drew on a private tmux
// server (design/0115-restart-assume-idle/): where the line is, what it holds,
// whether a menu stands open against it, and every screen that is no line at
// all. Whether pi is busy is not read here (issue #208): a screen mid-turn
// still shows its line, which is exactly the risk `--assume-idle` names.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { piAdapter, piInputLine } from '../../src/harness/pi.ts';
import { squash } from '../../src/host/tmux.ts';

const FIXTURES = new URL('../fixtures/pi-1.8.0/', import.meta.url).pathname;
const screenOf = (name: string) => readFileSync(join(FIXTURES, `${name}.txt`), 'utf8');

const WRAPPED =
  'a long draft that the human left on the line, which wraps past the width of the window and ' +
  'onto a second row of the editor';

test.each<[string, string | null, boolean]>([
  // [screen, the line it reads (null: none), a menu open against it]
  ['idle', '', false],
  // `/quit` opens the autocomplete menu beneath the line: Enter would take its entry.
  ['quit-menu', '/quit', true],
  // The exit line's trailing space closes it: the line alone, ready to submit.
  ['quit-typed', '/quit', false],
  ['slash-menu', '/', true],
  ['draft-wrapped', WRAPPED, false],
  // Typed onto a draft, the exit line joins it: read back, it is not the line alone.
  ['draft-quit-typed', `${WRAPPED}/quit`, false],
  // A selector between the same two rules: a search row, a blank row, options led by →.
  ['settings-dialog', null, false],
  // Mid-turn the upper rule carries `⠧ Working`, and the line is still there.
  ['mid-turn', '', false],
  ['mid-turn-quit-typed', '/quit', false],
  // A running `!` command is drawn between rules of its own, above the editor's.
  ['bang-running', '', false],
])('pi 1.8.0 screen %s: line %p, completing %p', (name, line, completing) => {
  const read = piInputLine(screenOf(name));
  expect(read?.text ?? null).toBe(line);
  expect(read?.completing === true).toBe(completing);
});

test('the rows a reading rests on run from the upper rule to the footer, menu included', () => {
  const screen = screenOf('quit-menu');
  const rows = screen.split('\n');
  const read = piInputLine(screen);
  expect(rows[read?.rows.first ?? -1]).toMatch(/^─+$/u);
  expect(rows[read?.rows.last ?? -1]).toContain('stub-model');
  expect(rows.slice(read?.rows.first, (read?.rows.last ?? 0) + 1).join('\n')).toContain('→ quit');
});

test('the adapter: exit line, input line, no busy reader, no notices', () => {
  expect(piAdapter.exitLine).toBe('/quit ');
  // What the host compares as it reads the exit back is the line with its space squashed.
  expect(squash(piAdapter.exitLine ?? '')).toBe(piInputLine(screenOf('quit-typed'))?.text ?? '');
  expect(piAdapter.inputLine).toBe(piInputLine);
  expect(piAdapter.busy).toBeUndefined();
  expect(piAdapter.takesNotices).toBe(false);
});
