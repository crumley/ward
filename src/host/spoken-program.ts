// How a command Ward prints for a person is spelled
// (design/0127-doctor-and-wording-followups/, design/0134-plain-tmux-suggestions/).
// Ward runs a host's program through a seam (`WARD_REX_BIN`), which may hold a
// long path into an app bundle; a person reads and retypes what Ward prints.
// So a printed command says the plain name whenever typing that name runs the
// binary Ward would run, and the full path only where it does not: the name
// is not on PATH, or PATH finds a different binary under it. And every word
// of it is spelled so that zsh, bash and fish all read it back as that one
// word: a person pastes it into whichever shell they have.
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

type Env = Record<string, string | undefined>;

/**
 * What a printed command calls `program` (the program Ward runs) — `name`
 * when `name` on `env`'s PATH is that same binary, else the program's
 * resolved path, else the program as given when it resolves to nothing.
 */
export function spokenProgram(name: string, program: string, env: Env): string {
  const PATH = env.PATH ?? '';
  const runs = program.includes('/') ? resolve(program) : Bun.which(program, { PATH });
  if (runs === null) return program;
  const typed = Bun.which(name, { PATH });
  return typed !== null && sameFile(typed, runs) ? name : runs;
}

/** A command for a person to paste: each word quoted only where a shell would read it otherwise. */
export function spokenCommand(words: readonly string[]): string {
  return words.map(spokenWord).join(' ');
}

/**
 * One word, spelled so zsh, bash and fish read it back unchanged. Bare when
 * it holds only characters none of them treats specially — and it does not
 * open with `=` (zsh's equals expansion: `=name` runs a PATH lookup for
 * `name`, so tmux's exact-match target `=host` fails before tmux sees it) or
 * `%` (fish's `%self`). Otherwise single-quoted, with each `'` and `\` written
 * outside the quotes as `\'` and `\\`: fish, unlike the POSIX shells, reads a
 * backslash inside single quotes as an escape, so neither may stand there.
 */
export function spokenWord(word: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word) && !/^[=%]/.test(word)) return word;
  if (word === '') return "''";
  return word
    .split(/(['\\])/)
    .map((part) => (part === "'" || part === '\\' ? `\\${part}` : part === '' ? '' : `'${part}'`))
    .join('');
}

function sameFile(a: string, b: string): boolean {
  return realOrSelf(a) === realOrSelf(b);
}

function realOrSelf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
