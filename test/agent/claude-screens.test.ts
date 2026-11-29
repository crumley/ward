// Claude Code's own screens, read by the claude adapter's readers
// (design/0102-restart-at-real-prompts/). Each fixture is `tmux capture-pane
// -p` of a real Claude Code run — 2.1.325 and 2.1.332, each in both of its
// renderers — under a scratch config, a dummy key and a local stand-in API,
// with only its scratch paths rewritten. The main-screen renderer is the one
// this machine's real, long-lived runs draw (`#{alternate_on}` 0); a fresh
// config draws the fullscreen one, and the first build of restart was
// measured on that alone, where the slash menu stands above the input line —
// the main-screen renderer draws it beneath, in place of the status rows, and
// every real run read as no input line once `/exit` was typed.
// `real-sweep-exit-typed` is the screen the 2026-11-29 sweep left on a real
// run, its transcript replaced.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  claudeAdapter,
  claudeBackgroundWork,
  claudeBusy,
  claudeExitQuestion,
  claudeInputLine,
} from '../../src/harness/claude.ts';

const FIXTURES = new URL('../fixtures/', import.meta.url).pathname;
const screenOf = (name: string) => readFileSync(join(FIXTURES, `${name}.txt`), 'utf8');

interface Reading {
  /** What the input line reads — null for no input line. */
  readonly line: string | null;
  /** A slash-command menu open against the line. */
  readonly completing?: true;
  readonly busy?: true;
  readonly background?: string;
  /** What the background-work question says would stop, when it is up. */
  readonly stopping?: readonly string[];
}

const MAIN = (version: string, cases: Record<string, Reading>) =>
  Object.entries(cases).map(
    ([name, reading]) => [`claude-2.1.${version}-main-screen/${name}`, reading] as const,
  );

test.each<readonly [string, Reading]>([
  ...MAIN('325', {
    idle: { line: '' },
    'after-turn': { line: '' },
    // 2.1.325 draws no `esc to interrupt` clause here: the spinner row is its only mark.
    'mid-turn': { line: '', busy: true },
    'slash-typed': { line: '/', completing: true },
    // The failing screen: `/exit` alone raises the menu beneath the line.
    'exit-typed-menu': { line: '/exit', completing: true },
    'real-sweep-exit-typed': { line: '/exit', completing: true },
    // Its trailing space closes the menu: the line alone, ready to submit.
    'exit-space': { line: '/exit' },
    'draft-exit': { line: 'half a thought/exit' },
    'draft-exit-space': { line: 'half a thought/exit' },
    'background-idle': { line: '', background: '1 shell' },
    'background-dialog': { line: null, stopping: ['shell · sleep 900'] },
    'background-cancelled': { line: '', background: '1 shell' },
  }),
  ...MAIN('332', {
    idle: { line: '' },
    'after-turn': { line: '' },
    'mid-turn': { line: '', busy: true },
    'slash-typed': { line: '/', completing: true },
    'exit-typed-menu': { line: '/exit', completing: true },
    'exit-space': { line: '/exit' },
    'draft-exit': { line: 'half a thought/exit' },
    'draft-exit-space': { line: 'half a thought/exit' },
    'background-idle': { line: '', background: '1 shell' },
    'background-dialog': { line: null, stopping: ['shell · background sleep'] },
    'background-cancelled': { line: '', background: '1 shell' },
  }),
  // The fullscreen renderer: the menu above the upper rule.
  ['claude-2.1.325-fullscreen/exit-typed-menu', { line: '/exit', completing: true }],
  ['claude-2.1.325-fullscreen/exit-space-typed', { line: '/exit' }],
  [
    'claude-2.1.325-fullscreen/background-exit-typed',
    { line: '/exit', completing: true, background: '1 shell' },
  ],
  ['claude-2.1.325-fullscreen/background-dialog', { line: null, stopping: ['shell · sleep 900'] }],
  ['claude-2.1.325-fullscreen/background-cancelled', { line: '', background: '1 shell' }],
  ['claude-2.1.332/idle', { line: '' }],
  ['claude-2.1.332/idle-exit-typed', { line: '/exit', completing: true }],
  ['claude-2.1.332/exit-space-typed', { line: '/exit' }],
  ['claude-2.1.332/mid-turn', { line: '', busy: true }],
  ['claude-2.1.332/permission-question', { line: null }],
])('%s', (name, want) => {
  const screen = screenOf(name);
  const read = claudeInputLine(screen);
  expect(read?.text ?? null).toBe(want.line);
  expect(read?.completing).toBe(want.completing);
  expect(claudeBusy(screen)).toBe(want.busy === true);
  expect(claudeBackgroundWork(screen)).toBe(want.background ?? null);
  expect(claudeExitQuestion(screen)?.stopping ?? null).toEqual(want.stopping ?? null);
});

test('the exit question stands on the rows from its heading to its cancel hint', () => {
  const screen = screenOf('claude-2.1.332-main-screen/background-dialog');
  const asked = claudeExitQuestion(screen);
  const rows = screen.split('\n');
  expect(rows[asked?.rows.first ?? -1]?.trim()).toBe('Background work is running');
  expect(rows[asked?.rows.last ?? -1]?.trim()).toBe('Enter to confirm · Esc to cancel');
});

test('the menu reads only as itself: one highlighted entry, rows of commands', () => {
  const RULE = '─'.repeat(80);
  const box = [RULE, '❯ /exit', RULE];
  // Two highlighted entries, or a question's numbered options, are no menu.
  expect(claudeInputLine([...box, '  ❯ /exit   Exit', '  ❯ /help   Help', ''].join('\n'))).toBe(
    null,
  );
  expect(claudeInputLine([...box, '  ❯ 1. Yes', '    2. No', ''].join('\n'))).toBe(null);
  expect(
    claudeInputLine([...box, '  ❯ /exit   Exit', '    /context   Ctx', ''].join('\n')),
  ).toEqual({ text: '/exit', rows: { first: 0, last: 4 }, completing: true });
});

test('the claude adapter ends a run with `/exit ` and answers its exit question only with Escape', () => {
  expect(claudeAdapter.exitLine).toBe('/exit ');
  expect(claudeAdapter.cancelKey).toBe('Escape');
  expect(claudeAdapter.backgroundWork).toBe(claudeBackgroundWork);
  expect(claudeAdapter.exitQuestion).toBe(claudeExitQuestion);
});
