// The rule every command Ward prints for a person is held to
// (design/0127-doctor-and-wording-followups/, design/0134-plain-tmux-suggestions/):
// a plain command a person can paste — no shell variable, no command
// substitution, no placeholder to fill in — that zsh, bash and fish each read
// back as the very words Ward meant. Shared by every host's tests: a new
// finding or refusal whose message passes through `expectPlainText` cannot
// carry a command that breaks the rule.
import { expect } from 'bun:test';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, removeDir } from '../helpers.ts';

/** The programs a printed command starts with. */
const PROGRAMS = ['tmux', 'ward', 'wsa', 'rex'] as const;

/** Words that stand for something a person would have to fill in. */
const PLACEHOLDERS = new Set([
  'ID',
  'N',
  'TEXT',
  'HANDLE',
  'ADDRESS',
  'FLOOR',
  'NAME',
  'SLUG',
  'URL',
  'FILE',
  'BRANCH',
  'PATH',
  'COMMAND',
  'WINDOW',
  'HOST',
  'SESSION',
]);

/**
 * Every command quoted in a message: from a program word standing where a
 * command is given (the message's start, after `: `, `(`, `; ` or `then `),
 * to the end of its clause (`; `, `)`, `, `, ` — `, ` (`, a line's end, or a
 * closing full stop). A clause separator inside single quotes is a word's.
 */
export function commandsIn(message: string): string[] {
  const found: string[] = [];
  const opener = new RegExp(`(?:^|: |\\(|; |\\bthen |\\n)(?=(?:${PROGRAMS.join('|')}) )`, 'g');
  for (const match of message.matchAll(opener)) {
    const start = (match.index ?? 0) + match[0].length;
    let end = start;
    let quoted = false;
    for (; end < message.length; end += 1) {
      const ch = message[end];
      if (ch === "'") quoted = !quoted;
      if (quoted) continue;
      if (ch === '\\') {
        end += 1;
        continue;
      }
      const rest = message.slice(end);
      if (/^(?:; |;$|\)|, | — | \(|\n)/.test(rest) || /^\.(?:\s|$)/.test(rest)) break;
    }
    found.push(message.slice(start, end));
  }
  return found;
}

/**
 * A command line read as a POSIX shell reads single quotes and backslashes,
 * split into its simple commands at each unquoted `;` — the reference the
 * shells are compared against — with every reason it is not plain.
 */
export function readCommand(command: string): { argvs: string[][]; problems: string[] } {
  const problems: string[] = [];
  const argvs: string[][] = [];
  let argv: string[] = [];
  let word: string | undefined;
  let wordStart = true;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i] ?? '';
    if (ch === "'") {
      const close = command.indexOf("'", i + 1);
      if (close < 0) {
        problems.push('an unclosed single quote');
        break;
      }
      const inside = command.slice(i + 1, close);
      if (inside.includes('\\')) problems.push('a backslash inside single quotes (fish reads it)');
      word = (word ?? '') + inside;
      i = close;
      wordStart = false;
      continue;
    }
    if (ch === '\\') {
      word = (word ?? '') + (command[i + 1] ?? '');
      i += 1;
      wordStart = false;
      continue;
    }
    if (ch === ' ' || ch === ';') {
      if (word !== undefined) argv.push(word);
      word = undefined;
      wordStart = true;
      if (ch === ';') {
        argvs.push(argv);
        argv = [];
      }
      continue;
    }
    if (/[$`"<>|&*?[\]{}~#!^()\t\n]/.test(ch)) problems.push(`an unquoted ${JSON.stringify(ch)}`);
    if (wordStart && (ch === '=' || ch === '%')) {
      problems.push(`a word opening with an unquoted ${ch} (zsh or fish expands it)`);
    }
    word = (word ?? '') + ch;
    wordStart = false;
  }
  if (word !== undefined) argv.push(word);
  argvs.push(argv);
  for (const words of argvs) {
    if (words.length === 0) problems.push('an empty command');
    for (const one of words) {
      if (PLACEHOLDERS.has(one) || /^<.*>$/.test(one)) problems.push(`a placeholder, ${one}`);
    }
  }
  return { argvs: argvs.filter((words) => words.length > 0), problems };
}

/** The shells a person may paste into, as installed here: each skipped where absent. */
export const SHELLS: readonly { name: string; argv: (script: string) => string[] }[] = (
  [
    ['zsh', ['-f']],
    ['bash', ['--noprofile', '--norc']],
    ['fish', ['--no-config']],
  ] as const
).flatMap(([name, flags]) => {
  // Found on the test's own PATH; run by that path, since the shell is
  // started with only the stand-ins and the system directories on its PATH.
  const path = Bun.which(name);
  return path === null ? [] : [{ name, argv: (script: string) => [path, ...flags, '-c', script] }];
});

const UNIT = '\x1f';
const RECORD = '\x1e';

/**
 * What one shell runs for each command line: the argv of every program it
 * starts, in order, read from stand-ins on its PATH that write theirs down.
 */
export function shellReads(
  shell: (typeof SHELLS)[number],
  commands: readonly string[],
): string[][] {
  const dir = makeTempDir();
  try {
    const bin = join(dir, 'bin');
    const out = join(dir, 'out');
    mkdirSync(bin);
    writeFileSync(out, '');
    for (const program of PROGRAMS) {
      const stub = join(bin, program);
      writeFileSync(
        stub,
        `#!/bin/sh\n{ printf '%s${UNIT}' "${program}" "$@"; printf '${RECORD}'; } >> "${out}"\n`,
      );
      chmodSync(stub, 0o755);
    }
    const ran = Bun.spawnSync(shell.argv(commands.join('\n')), {
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, LANG: 'C.UTF-8' },
      cwd: dir,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect({ shell: shell.name, stderr: ran.stderr.toString() }).toEqual({
      shell: shell.name,
      stderr: '',
    });
    return readFileSync(out, 'utf8')
      .split(RECORD)
      .filter((record) => record !== '')
      .map((record) => record.split(UNIT).slice(0, -1));
  } finally {
    removeDir(dir);
  }
}

/**
 * Each command is plain, and every shell installed here runs exactly the
 * words it spells — the argv each simple command was built from, when given.
 */
export function expectPlain(commands: readonly string[], meant?: readonly string[][]): void {
  const reference: string[][] = [];
  for (const command of commands) {
    const { argvs, problems } = readCommand(command);
    expect({ command, problems }).toEqual({ command, problems: [] });
    reference.push(...argvs);
  }
  if (meant !== undefined) expect(reference).toEqual(meant.map((words) => [...words]));
  for (const shell of SHELLS) {
    expect({ shell: shell.name, read: shellReads(shell, commands) }).toEqual({
      shell: shell.name,
      read: reference,
    });
  }
}

/** Every command a set of messages quotes is plain; returns them, for a count. */
export function expectPlainText(messages: readonly string[]): string[] {
  const commands = messages.flatMap(commandsIn);
  expectPlain(commands);
  return commands;
}
