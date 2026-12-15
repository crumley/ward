// How a command Ward prints for a person names the program it calls
// (design/0127-doctor-and-wording-followups/). Ward runs a host's program
// through a seam (`WARD_REX_BIN`), which may hold a long path into an app
// bundle; a person reads and retypes what Ward prints. So a printed command
// says the plain name whenever typing that name runs the binary Ward would
// run, and the full path only where it does not: the name is not on PATH, or
// PATH finds a different binary under it.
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
