// Dynamic completion suggestions (design/0022-shell-completion/): the value
// parsers that let the shell autocomplete "partially-typed nouns, verbs, and
// identities" (intent/02-subsystems/07-human-shell.md — interactive
// resolution). Optique's completion machinery asks a value parser for
// candidates through `suggest(prefix)`; these parsers answer from the SAME
// workspace modules the verbs themselves call, so a suggested code is a code
// a verb will accept — a parallel reader could drift, and a completion menu
// that offers what the verb then refuses is worse than no menu at all.
//
// Three contracts every suggester here honors, because a completion callback
// runs inside the human's shell on every TAB:
//   1. **Never throw.** An exception escaping here would surface as shell
//      noise mid-keystroke; every generator body is wrapped, and a failure
//      degrades to "no suggestions" (§20 — degrade to a named lesser answer).
//   2. **Only what starts with the prefix.** Optique passes the word being
//      completed and expects the filtering done here.
//   3. **Outside a workspace, nothing.** There is no record to read, and
//      guessing would be the fabrication §17 forbids.
//
// These are `async` value parsers: the record lives in markdown documents
// read asynchronously, and optique's async mode is exactly the seam for
// suggestions that need I/O. Their mode propagates through the parser tree,
// which is why `src/cli/index.ts` awaits `run()`.
import { message, text } from '@optique/core/message';
import type { NonEmptyString } from '@optique/core/nonempty';
import type { Suggestion } from '@optique/core/parser';
import { string, type ValueParser } from '@optique/core/valueparser';
import { listWorkspaces } from '../global/registry.ts';
import { repoCandidates } from '../shell/candidates.ts';
import { formatReadable } from '../store/format.ts';
import { distinctAddress } from '../workspace/address.ts';
import { type FloorArg, parseFloorArg } from '../workspace/floor-ref.ts';
import { git } from '../workspace/git.ts';
import { discoverWorkspace } from '../workspace/layout.ts';
import { readProjects } from '../workspace/projects.ts';
import { listRepositories } from '../workspace/repos.ts';
import { readTasks } from '../workspace/scan.ts';
import { describeScope, readAllSessions, readOpenSessions } from '../workspace/sessions.ts';
import { resolveWorkspaceMainLine } from '../workspace/steward.ts';
import { invocation } from './invocation.ts';
import { jsonVerbShapes } from './schema.ts';
import { type TaskArg, taskArg, taskArgText } from './task-args.ts';

/** One completion candidate: the word the shell inserts, plus the cue beside it. */
interface Candidate {
  readonly text: string;
  /** Shown by the shell next to the candidate — fish and zsh render it inline. */
  readonly description?: string;
}

type Candidates = (root: string | null) => readonly Candidate[] | Promise<readonly Candidate[]>;

/**
 * A `string()` argument that suggests. The wrapper is deliberately thin:
 * parsing, formatting, and the metavar stay optique's (a suggester must never
 * change what a verb ACCEPTS — it only changes what the shell offers), and
 * only `suggest` is added, under the three contracts above.
 */
function suggesting(metavar: NonEmptyString, candidates: Candidates): ValueParser<'async', string> {
  const base = string({ metavar });
  return {
    ...base,
    mode: 'async',
    parse: (input) => Promise.resolve(base.parse(input)),
    async *suggest(prefix: string): AsyncIterable<Suggestion> {
      let found: readonly Candidate[];
      try {
        found = await candidates(readableWorkspace());
      } catch {
        return; // contract 1: a throwing suggester would break the caller's shell
      }
      for (const candidate of found) {
        if (!candidate.text.startsWith(prefix)) continue; // contract 2
        yield {
          kind: 'literal',
          text: candidate.text,
          // text(), not a bare interpolation: optique quotes interpolated
          // values, and a description is a cue, not a value to be typed.
          ...(candidate.description === undefined
            ? {}
            : { description: message`${text(candidate.description)}` }),
        };
      }
    },
  };
}

/**
 * The workspace a suggester reads: the one underfoot, unless it needs a newer
 * Ward than this one (design/0066-workspace-format-guard/) — then none. A TAB
 * is no place for the refusal, and offering names read from records this Ward
 * may misread would be offering what the verb then refuses; so the menu is
 * empty, and the verb itself says why when it is run.
 */
function readableWorkspace(): string | null {
  const root = discoverWorkspace(process.cwd());
  return root !== null && formatReadable(root) ? root : null;
}

/** Contract 3, in one place: outside a workspace there is nothing to read. */
function inWorkspace(
  read: (root: string) => Promise<readonly Candidate[]> | readonly Candidate[],
): Candidates {
  return (root) => (root === null ? [] : read(root));
}

/**
 * Task addresses — the identity a task-addressed verb takes
 * (`task pause ADDRESS`, `worktree rebase TASK`, `session open TASK`,
 * `workspace upgrade TASK`). Only NON-CLOSED tasks are offered: a closed
 * task's room either addresses nothing or addresses somebody else's task —
 * the one case where completing a real-looking identity would mislead.
 *
 * The FULL address is what is offered, never the bare room
 * (design/0036-floor-addressed-tasks/): the bare form is a shorthand that
 * resolves only while it is unique, so completing it would sometimes fill in
 * a word the verb then refuses as ambiguous — the exact failure the opening
 * comment's first contract exists to prevent. The slug rides along as the
 * description: the human recognizes `f3t6` by what it is for, which is the
 * whole point of the cue (§8, human audience).
 */
export function taskIdentity(metavar: 'ADDRESS' | 'TASK'): ValueParser<'async', TaskArg> {
  const suggester = suggesting(
    metavar,
    inWorkspace(async (root) => {
      const everyone = await readTasks(root);
      // A room two tasks hold is offered as each one's slug-qualified address
      // (design/0058-room-collisions/), never as the room both answer to.
      return everyone
        .filter((task) => task.record.state !== 'closed')
        .map((task) => ({
          text: distinctAddress(task, everyone),
          description: task.record.slug,
        }));
    }),
  );
  // What it accepts is the string's, unchanged; a bare room is only MARKED
  // (design/0123-bare-rooms-and-replacing-unresumable/), for the check after parsing
  // that refuses it to a declared agent (src/cli/task-args.ts).
  return {
    mode: 'async',
    metavar: suggester.metavar,
    placeholder: suggester.placeholder,
    parse: async (input) => {
      const parsed = await suggester.parse(input);
      return parsed.success ? { success: true, value: taskArg(parsed.value) } : parsed;
    },
    format: (value) => taskArgText(value),
    ...(suggester.suggest === undefined ? {} : { suggest: suggester.suggest }),
  };
}

/**
 * A FLOOR — the floor a verb acts on, named by its number or by its exact
 * slug (design/0088-floor-by-slug/). The value is a `FloorArg`: digits parse
 * to the number, anything slug-shaped to a `FloorSlug` the CLI resolves
 * against the record once, after parsing and before any verb runs, so every
 * verb still receives a number. Resolution waits until then because it needs
 * the workspace, and finding the workspace may itself refuse — a refusal that
 * belongs to the verb, worded as Ward's, not a usage error at parse time.
 *
 * The menu offers both spellings of each floor: the number with the slug as
 * its cue (design/0037-repo-floor-affinity/: the human picks by what the
 * floor is for), and the slug with the number as its cue. Closed floors are
 * not offered by default: they take no tasks, so a claim on one routes
 * nothing. `'any'` offers every floor, for the verbs that read history
 * (`task list --floor`, design/0049-task-list-filters/; reflection) — what a
 * verb ACCEPTS is the same either way.
 */
export function floorNumber(include: 'open' | 'any' = 'open'): ValueParser<'async', FloorArg> {
  return {
    mode: 'async',
    metavar: 'FLOOR' as NonEmptyString,
    placeholder: 0,
    parse: (input) => {
      const parsed = parseFloorArg(input);
      return Promise.resolve(
        typeof parsed === 'object' && 'error' in parsed
          ? { success: false, error: message`${text(parsed.error)}.` }
          : { success: true, value: parsed },
      );
    },
    format: (value) => (typeof value === 'number' ? String(value) : value.slug),
    async *suggest(prefix: string): AsyncIterable<Suggestion> {
      let found: readonly Candidate[];
      try {
        const root = readableWorkspace();
        found =
          root === null
            ? []
            : (await readProjects(root))
                .filter((project) => include === 'any' || project.record.state !== 'closed')
                .flatMap((project) => [
                  { text: String(project.record.floor), description: project.record.slug },
                  { text: project.record.slug, description: `floor ${project.record.floor}` },
                ]);
      } catch {
        return;
      }
      for (const candidate of found) {
        if (!candidate.text.startsWith(prefix)) continue;
        yield {
          kind: 'literal',
          text: candidate.text,
          ...(candidate.description === undefined
            ? {}
            : { description: message`${text(candidate.description)}` }),
        };
      }
    },
  };
}

/**
 * `ward edit`'s scope — a FLOOR or a task ADDRESS (design/0141-edit-at-a-scope/),
 * completed to both (design/0142-edit-shorthand/): the open floors, by number
 * and slug as `floorNumber` offers them, then the open tasks' full addresses as
 * `taskIdentity` does. Composed from those two rather than read a third way, so
 * what `ward edit` (and `we`, which wraps it) offers is what the floor and task
 * verbs offer. What it ACCEPTS is the plain string `cmdEdit` already reads.
 */
export function editScope(): ValueParser<'async', string> {
  const base = string({ metavar: 'FLOOR|ADDRESS' });
  const sources = [floorNumber('open'), taskIdentity('ADDRESS')];
  return {
    ...base,
    mode: 'async',
    parse: (input) => Promise.resolve(base.parse(input)),
    async *suggest(prefix: string): AsyncIterable<Suggestion> {
      // Each source already never throws and filters by the prefix.
      for (const source of sources) {
        if (source.suggest !== undefined) yield* source.suggest(prefix);
      }
    },
  };
}

/** Registered repository names — `--repo NAME` and `repo refresh NAME`, with the main line as cue. */
export function repoName(): ValueParser<'async', string> {
  return suggesting(
    'NAME',
    inWorkspace(async (root) =>
      (await listRepositories(root)).map((record) => ({
        text: record.name,
        description: record.mainLine,
      })),
    ),
  );
}

/**
 * Session ids, with the scope each works at as the cue
 * (design/0029-launched-sessions/). `session close` and `session resume` are
 * offered only OPEN ids — closed stays closed, and a closed session has no run
 * to re-attach to — while `session locate` takes `'any'`, because reading a
 * finished session's history is exactly what reflection does.
 */
export function sessionId(include: 'open' | 'any' = 'open'): ValueParser<'async', string> {
  return suggesting(
    'ID',
    inWorkspace(async (root) =>
      (include === 'any' ? await readAllSessions(root) : await readOpenSessions(root)).map(
        (session) => ({ text: session.record.id, description: describeScope(session.record) }),
      ),
    ),
  );
}

/**
 * Candidate stewardship branches for the gated merge
 * (design/0019-stewardship-worktrees/): local branches of the workspace's own
 * repository that the main line does not already contain — which is exactly
 * the set `workspace merge` can act on (a merged branch converges to
 * `already-merged`). Asked of git in one call against the RESOLVED main line
 * (0020's recorded name where there is one), and any answer git cannot give —
 * detached root, main line absent locally — yields nothing rather than a
 * guess: suggesting a branch the verb would refuse is the lie this avoids.
 */
export function workspaceBranch(): ValueParser<'async', string> {
  return suggesting(
    'BRANCH',
    inWorkspace((root) => {
      const mainLine = resolveWorkspaceMainLine(root);
      const listed = git(
        root,
        'branch',
        '--list',
        '--format=%(refname:short)',
        '--no-merged',
        mainLine,
      );
      if (listed.exitCode !== 0) return [];
      return listed.stdout
        .split('\n')
        .map((line) => line.trim())
        .filter((name) => name !== '' && name !== mainLine)
        .map((name) => ({ text: name }));
    }),
  );
}

/**
 * Registered workspace names (design/0024-global-config-registry/) — bound to
 * `workspace unregister|default|path` and `repo path --workspace`. The one
 * suggester family that ignores contract 3: the registry is machine-level, so
 * these verbs answer from anywhere and the candidates must too. Stale entries
 * are still offered, with the reason as their cue: `unregister` is exactly
 * the verb a human reaches for when an entry has gone stale, so hiding them
 * would hide the candidates the menu is most needed for.
 */
export function workspaceIdentity(): ValueParser<'async', string> {
  return suggesting('NAME', async () =>
    (await listWorkspaces()).map((entry) => ({
      text: entry.name,
      description: entry.stale ? `${entry.path} (stale)` : entry.path,
    })),
  );
}

/**
 * Repository names for `repo path` — the union across every workspace the
 * verb would search (current, default, most recently used), deduplicated in
 * search order, with the workspace that would answer as the cue. Suggesting
 * only the current workspace's names would hide exactly the cross-workspace
 * lookups this verb exists for, and suggesting names from a workspace the
 * search never reaches would offer what the verb then refuses.
 *
 * The set is `repoCandidates` — the same reader the emitted shell layer's
 * picker asks (design/0025-fish-shell-layer/). Two surfaces answering "which
 * repository did you mean?" from two readers is exactly the drift this file's
 * opening comment refuses.
 */
export function anyRepoName(): ValueParser<'async', string> {
  return suggesting('NAME', async () =>
    (await repoCandidates(process.cwd())).map((candidate) => ({
      text: candidate.name,
      description: candidate.cue,
    })),
  );
}

/**
 * The verb phrases of `ward schema VERB…` (design/0008-json-shape-home/),
 * completed one word at a time — the registry is the source, so a new
 * `--json` verb becomes completable by its registry row alone.
 *
 * The phrase is multiple arguments (`ward schema task list`), and optique
 * hands a value parser only the prefix — not the words already typed. Those
 * come from the callback's own argv, which carries the whole command line
 * being completed (see `completionWords`): with `task` typed, only `list`
 * is offered, never the first words again. Needs no workspace — the contract
 * is the build's, not the record's.
 */
export function schemaVerb(): ValueParser<'async', string> {
  return suggesting('VERB', () => {
    const words = completionWords();
    const typed = words[0] === 'schema' ? words.slice(1) : [];
    const next = new Set<string>();
    for (const verb of Object.keys(jsonVerbShapes)) {
      const parts = verb.split(' ');
      if (parts.length <= typed.length) continue;
      if (typed.some((word, index) => parts[index] !== word)) continue;
      const word = parts[typed.length];
      if (word !== undefined) next.add(word);
    }
    return [...next].map((word) => ({ text: word }));
  });
}

/**
 * The command-line words a completion callback is completing, minus the word
 * being completed itself. The generated shell script invokes
 * `ward completion <shell> <typed words…> <prefix>` — one process per TAB —
 * so argv IS the line under the cursor. Empty for a normal invocation: the
 * suggesters that consult it are only ever consulted during completion, and
 * an empty answer degrades them to prefix-only, never to a wrong one.
 */
function completionWords(): readonly string[] {
  const argv = invocation().argv;
  if (!isCompletionCallback(argv)) return [];
  return argv.slice(2, -1);
}

/**
 * Whether an argv is a completion CALLBACK — the shell asking for candidates
 * — rather than `ward completion <shell>`, which emits the script. Optique's
 * generated scripts append the typed words and the prefix (the prefix is
 * empty but always present, so a callback always carries at least one word
 * beyond the shell name), and its facade splits the two cases on exactly this
 * boundary. Telemetry leans on it too: a callback fires on every keystroke
 * and is not an invocation anyone asked for (design/0022-shell-completion/).
 */
export function isCompletionCallback(argv: readonly string[]): boolean {
  return argv[0] === 'completion' && argv.length > 2;
}
