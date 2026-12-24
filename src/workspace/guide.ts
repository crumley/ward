// `ward guide` (design/0105-guide/): the guidance this build ships, read from
// the build. A workspace's installed `AGENTS.md` is brought forward only by
// `ward workspace upgrade`, and a running session keeps the copy it loaded
// when it started; the binary an agent calls is always the current one, so
// the binary is where a session can read the guidance that matches the verbs
// it is about to run.
//
// Nothing here is a second copy. The workspace and floor topics print the
// very constants creation and upgrade install (src/workspace/templates.ts),
// and the terms table below is the one home of that table: the installed
// guidance explains each word where it is used, and this maps what a human
// says onto those words and the verbs behind them.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  type ArtifactClassification,
  classifyArtifact,
  INSTALLED_ARTIFACT_LINEAGE,
} from './lineage.ts';
import { AGENTS_MD, FLOOR_AGENTS_MD } from './templates.ts';

/** The topics, in the order the index lists them. */
export const GUIDE_TOPICS = ['workspace', 'floor', 'terms'] as const;
export type GuideTopic = (typeof GUIDE_TOPICS)[number];

/** What each topic is, in the line the index gives it. */
export const GUIDE_SUMMARIES: Readonly<Record<GuideTopic, string>> = {
  workspace: 'the workspace guidance, installed as AGENTS.md at a workspace root',
  floor: "a floor's manifest, installed as AGENTS.md beside each floor's record",
  terms: "what people say, in Ward's terms and the verbs that act on them",
};

/** One row of the terms table: what is said, what it is in Ward, and the verbs that act on it. */
export interface Term {
  /** The words a human, or an agent new to the workspace, reaches for. */
  readonly said: string;
  /** What that is in Ward, in one sentence. */
  readonly means: string;
  /** The verbs, each as it is typed. */
  readonly verbs: readonly string[];
}

/**
 * What people say, in Ward's terms. A row earns its place when the everyday
 * word and Ward's word differ, or when one everyday word could mean two of
 * Ward's — "project" and "floor" are one thing, "room" is a task's number
 * and not a place, a "hand-off" is `task dispatch`. Every verb named here is
 * held against the command tree by test, so a row cannot outlive its verb.
 */
export const TERMS: readonly Term[] = [
  {
    said: 'project, floor, "the blue one", a floor\'s emoji or name',
    means:
      'A floor: one project and its tasks, addressed by its number. Its slug works wherever a ' +
      'number does; its color and emoji are how it is recognized.',
    verbs: ['ward project list', 'ward status'],
  },
  {
    said: 'the ground floor, floor 0, the workspace project',
    means:
      'The standing project: work on the workspace itself. It never closes, and a task with no ' +
      'floor of its own opens there.',
    verbs: ['ward task open SLUG --project 0'],
  },
  {
    said: 'task, room, "t3", "f7t3"',
    means:
      'A task: one unit of deliverable work. `f7t3` is its address — room 3 on floor 7. A room ' +
      'is the number, not a place, and passes to the next task once this one closes.',
    verbs: ['ward task show ADDRESS', 'ward task list --floor N'],
  },
  {
    said: 'open it in VS Code, my editor, "a window on floor 7"',
    means:
      "An editor window at a scope: a floor's repositories, read-only at their main line, and " +
      "its work in progress; or one task's worktrees. It wears the floor's color, and an agent " +
      'is given the file and no window.',
    verbs: ['ward edit FLOOR', 'ward edit ADDRESS', 'we N'],
  },
  {
    said: 'session, agent, window, conversation, "the one working on X"',
    means:
      'A session: one recorded episode of an agent at a scope — the workspace, a floor, or a ' +
      'task. Open is the record; running is a process. An exit does not close it.',
    verbs: ['ward whoami', 'ward session show ID', 'ward status'],
  },
  {
    said: 'the coordinator, coord',
    means:
      "The workspace-scope session no other session started. It is the ground floor's " +
      'attending and holds where every floor stands.',
    verbs: ['ward session open', 'wsa 0'],
  },
  {
    said: 'the attending, the floor\'s session, "jump into floor N"',
    means:
      "A floor's one general session: the earliest-opened open session of the floor that was " +
      "not opened working a task. It is window 1 of the floor's host.",
    verbs: ['wsa N', 'ward session open --floor N', 'ward session attach ID'],
  },
  {
    said: 'hand off, dispatch, "send this to floor 5", "give it to them"',
    means:
      'A hand-off: a task opened on another floor with its brief and who sent it. The record ' +
      'is the hand-off; the line typed to the attending only points at it.',
    verbs: [
      'ward task dispatch SLUG --to FLOOR --brief FILE',
      'ward task dispatches --mine',
      'ward task dispatches --to FLOOR --state pending',
    ],
  },
  {
    said: 'pick it up, take it',
    means:
      'Opening a session on a handed-over task. That open is what marks the hand-off picked up.',
    verbs: ['ward session open --task ADDRESS'],
  },
  {
    said: 'the brief, the ask, the spec for this task, "add this to the brief"',
    means:
      "A task's brief: its hand-off document, a record beside the task. --append adds a " +
      'section at its end, dated and signed by the session adding it, and keeps what was there ' +
      'and who wrote it.',
    verbs: [
      'ward task brief ADDRESS FILE',
      'ward task brief ADDRESS FILE --append',
      'ward task show ADDRESS',
    ],
  },
  {
    said: 'worktree, checkout, branch, "where do I make the change"',
    means:
      "A task's worktree, under its floor at `floors/<N>-<slug>/`. `repos/` holds reference " +
      'copies of each main line and is never worked in. `--track` puts it on a branch origin ' +
      "already holds (a contributor's, a bot's), at its tip and tracking it.",
    verbs: [
      'ward worktree create ADDRESS',
      'ward worktree create ADDRESS --branch NAME --track',
      'ward worktree rebase ADDRESS',
      'ward context PATH',
    ],
  },
  {
    said: 'the PR, "link it", "is it merged"',
    means:
      "The task's pull-request set. Review and check state are read live from the forge, " +
      'never stored.',
    verbs: ['ward task pr ADDRESS URL', 'ward task show ADDRESS'],
  },
  {
    said: 'done, close it, "close em"',
    means:
      "Closing a task: gated on its pull requests, and the human's act unless delegated; it " +
      'closes the floor sessions working the task too, and says how to pick each up. ' +
      'Closing a session ends its window and nothing else.',
    verbs: ['ward task close ADDRESS', 'ward session close ID'],
  },
  {
    said: 'join, watch, bring it back, restart it',
    means:
      'Attach takes part in a hosted run; observe watches it read-only; resume runs an open ' +
      'session again; restart moves a live run onto a newer harness build. A run hosted in ' +
      'Rex is joined from the Rex app: attach brings its tab to the front there, and observe ' +
      'prints its screen once.',
    verbs: [
      'ward session attach ID',
      'ward session observe ID',
      'ward session resume ID',
      'ward session restart ID',
    ],
  },
  {
    said: 'remember this for the floor, a lesson, a retro, tidy the notes',
    means:
      'A floor note is one dated fact the next session on that floor reads. A reflection ' +
      "rewrites the notes from finished work, and a dream tidies every floor's notes, each " +
      'landed by a merge the human makes or explicitly directs.',
    verbs: ['ward project note FLOOR TEXT', 'ward reflection packet FLOOR', 'ward dream packet'],
  },
  {
    said: 'reflection due, remind me less often, turn the reflection reminder off',
    means:
      'A floor is due a reflection once enough closed tasks wait on one, or the oldest has ' +
      'waited long enough. Doctor, status and task close say so; the cadence is set for the ' +
      'workspace and overridden per floor.',
    verbs: ['ward reflection cadence --floor FLOOR --tasks N --days N'],
  },
  {
    said: 'move it to another floor, rename the floor',
    means:
      'A task or a session moves between floors and its address follows; a floor keeps its ' +
      'number when its slug changes.',
    verbs: [
      'ward task move ADDRESS --to FLOOR',
      'ward session move ID --floor N',
      'ward project rename FLOOR SLUG',
    ],
  },
  {
    said: 'get rid of the floor, archive it, clear it, the floor is done',
    means:
      'A floor closes only when someone closes it: its sessions close, its claims are ' +
      'released, and its view and host grouping go. A floor with no open task is vacant, not ' +
      'closed. Its record and number stay.',
    verbs: ['ward project close FLOOR', 'ward project close FLOOR --abandon-tasks'],
  },
  {
    said: 'where is it, find the task about X, what needs me',
    means:
      'The record answers: status for what is in flight, search for what was written, doctor ' +
      'for what is wrong.',
    verbs: ['ward status', 'ward search TEXT', 'ward doctor'],
  },
  {
    said: "update Ward's guidance, the workspace is behind",
    means:
      'An upgrade converges the record and brings installed defaults forward on a ' +
      'stewardship branch; a running session keeps the guidance it started with.',
    verbs: ['ward workspace upgrade', 'ward guide workspace'],
  },
];

/** How the workspace's installed copy of a topic stands against this build's. */
export interface InstalledCopy extends ArtifactClassification {
  /** Workspace-relative path of the installed copy. */
  readonly path: string;
}

export interface Guide {
  readonly topic: GuideTopic;
  /** The text this build ships for the topic. */
  readonly text: string;
  /** The installed copy, when the caller stands in a workspace and the topic has one file there. */
  readonly installed?: InstalledCopy;
}

/** The terms table as Markdown — the form both audiences read. */
export function termsText(): string {
  const rows = TERMS.map(
    (term) =>
      `| ${term.said} | ${term.means} | ${term.verbs.map((verb) => `\`${verb}\``).join('<br>')} |`,
  );
  return [
    '# Ward, in your words',
    '',
    'What people say, what it is in Ward, and the verbs that act on it. The installed guidance',
    '(`AGENTS.md`, or `ward guide workspace`) explains each term where it is used.',
    '',
    '| What is said | In Ward | Verbs |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

/**
 * One topic's text, and how the workspace's installed copy of it stands when
 * `root` is given. The floor manifest is installed once per floor, so it has
 * no single copy to answer for here; `ward doctor` reports each floor's.
 */
export async function readGuide(topic: GuideTopic, root: string | null): Promise<Guide> {
  switch (topic) {
    case 'workspace': {
      const installed = root === null ? undefined : await installedWorkspaceGuidance(root);
      return { topic, text: AGENTS_MD, ...(installed === undefined ? {} : { installed }) };
    }
    case 'floor':
      return { topic, text: FLOOR_AGENTS_MD };
    case 'terms':
      return { topic, text: termsText() };
  }
}

/** The root `AGENTS.md` held against the lineage of defaults (design/0020-deterministic-upgrade/). */
export async function installedWorkspaceGuidance(root: string): Promise<InstalledCopy | undefined> {
  const path = 'AGENTS.md';
  const lineage = INSTALLED_ARTIFACT_LINEAGE.find((artifact) => artifact.path === path);
  if (lineage === undefined) return undefined;
  if (!existsSync(join(root, path))) return { path, standing: 'missing' };
  return { path, ...(await classifyArtifact(root, lineage)) };
}

/** One line on how an installed copy stands, for the index and the note above a topic. */
export function describeInstalled(installed: InstalledCopy): string {
  switch (installed.standing) {
    case 'current':
      return `${installed.path} here is this build's text`;
    case 'stale':
      return (
        `${installed.path} here is an older Ward's default (${installed.era ?? 'an earlier build'}) ` +
        '— ward workspace upgrade brings it forward'
      );
    case 'customized':
      return `${installed.path} here is this workspace's own text, which an upgrade leaves alone`;
    case 'missing':
      return `no ${installed.path} here — ward workspace upgrade installs it`;
  }
}
