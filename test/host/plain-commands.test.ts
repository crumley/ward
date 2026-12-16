// Commands a person pastes (design/0134-plain-tmux-suggestions/): how a word
// is spelled so zsh, bash and fish all read it back unchanged, and every
// command the tmux host builds for a finding or a refusal, run through each
// shell installed here. The findings themselves are held to the same rule
// row by row in test/agent/host-findings.test.ts, and the Rex host's remedy
// in test/host/spoken-program.test.ts.
import { expect, test } from 'bun:test';
import { spokenCommand, spokenWord } from '../../src/host/spoken-program.ts';
import { tmuxHost } from '../../src/host/tmux.ts';
import { commandsIn, expectPlain, readCommand, SHELLS } from './plain-command.ts';

// Each row: a word, and how a printed command spells it.
test.each<[string, string, string]>([
  ['a plain word stays bare', 'kill-window', 'kill-window'],
  ['a window id stays bare', '@4', '@4'],
  ['a word with = inside stays bare', 'a=b', 'a=b'],
  ['an exact-match target: zsh would look =host up on PATH', '=ward-a-f2', "'=ward-a-f2'"],
  ['a window in an exact-match host', '=ward-a-f2:@4', "'=ward-a-f2:@4'"],
  ["fish's %self", '%self', "'%self'"],
  ['a session id, never a variable', '$7', "'$7'"],
  ['a single quote, outside the quotes', "it's", "'it'\\''s'"],
  ['a backslash, outside the quotes: fish reads one inside them', 'a\\b', "'a'\\\\'b'"],
  ['a space', 'a b', "'a b'"],
  ['a home directory, never expanded', '~x', "'~x'"],
  ['braces, never expanded', '{a,b}', "'{a,b}'"],
  ['a glob, never expanded', 'a*', "'a*'"],
  ['a comment sign', '#x', "'#x'"],
  ['the empty word', '', "''"],
])('%s', (_, word, spelled) => {
  expect(spokenWord(word)).toBe(spelled);
});

test('every spelling reads back as its word in each shell installed here', () => {
  const words = ['=ward-a-f2', '=a:@4', '%self', '$7', "it's", 'a\\b', "x'\\'y", 'a b', '~x', '!x'];
  expectPlain([spokenCommand(['tmux', ...words])], [['tmux', ...words]]);
  // The gate runs where at least one of them is: a rule no shell checked is no rule.
  expect(SHELLS.length).toBeGreaterThan(0);
});

test("the tmux host's every remedy and join command is plain, and runs the words it was built from", () => {
  for (const [env, prefix] of [
    [{}, ['tmux']],
    [{ WARD_TMUX_SOCKET: 'try' }, ['tmux', '-L', 'try']],
  ] as const) {
    const host = tmuxHost(env);
    expectPlain(
      [
        host.joinCommand('main-f7-ward-development'),
        host.closeCommand('@4'),
        host.endGroupCommand('main-f7-ward-development'),
        host.unlinkCommand('@4', 'main-f1-alpha'),
        host.moveCommand('@4', 'main-f1-alpha', 'main-f2-beta'),
        host.forgetEnvCommand('CLAUDECODE'),
      ],
      [
        [...prefix, 'attach', '-t', '=main-f7-ward-development'],
        [...prefix, 'kill-window', '-t', '@4'],
        [...prefix, 'kill-session', '-t', '=main-f7-ward-development'],
        [...prefix, 'unlink-window', '-t', '=main-f1-alpha:@4'],
        [...prefix, 'move-window', '-s', '=main-f1-alpha:@4', '-t', '=main-f2-beta:'],
        [...prefix, 'set-environment', '-gu', 'CLAUDECODE'],
      ],
    );
  }
});

test('the rule itself: what it refuses, and where a message quotes a command', () => {
  expect(readCommand('tmux kill-session -t =h').problems).toEqual([
    'a word opening with an unquoted = (zsh or fish expands it)',
  ]);
  expect(readCommand('tmux kill-session -t $7').problems).toEqual(['an unquoted "$"']);
  expect(readCommand('ward session resume ID').problems).toEqual(['a placeholder, ID']);
  expect(readCommand('ward session open --purpose <text>').problems).toContain(
    'a placeholder, <text>',
  );
  expect(readCommand('kill $(pgrep tmux)').problems).toContain('an unquoted "$"');
  expect(
    commandsIn(
      "session s's run is gone — attach re-creates it: ward session attach s; if it is done, " +
        'close it: ward session close s. Or open one: wsa 1 (ward session open --floor 1 --detach)',
    ),
  ).toEqual([
    'ward session attach s',
    'ward session close s',
    'wsa 1',
    'ward session open --floor 1 --detach',
  ]);
  expect(commandsIn("end it: tmux kill-session -t '=a; b'")).toEqual([
    "tmux kill-session -t '=a; b'",
  ]);
});
