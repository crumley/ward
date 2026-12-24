// The derivation rules (intent/01-concepts/00-domain-model.md, Status;
// intent/01-concepts/03-work-lifecycle.md, Task states): precedence
// active ▸ paused, a closed child history rather than input, an empty
// container active, and a floor vacant between tasks; in-review as an
// overlay — the linked-PRs approximation without forge state, intent's exact
// ≥1-open-PR rule with it; and the derived needs-you items — nothing stored
// anywhere (design/0009-live-forge-state/).
import { expect, test } from 'bun:test';
import type { PrForgeState } from '../../src/forge/gh.ts';
import type {
  ProjectRecord,
  RepositoryRecord,
  TaskRecord,
  WorkState,
} from '../../src/store/types.ts';
import {
  deriveNeedsYou,
  deriveStatus,
  inReview,
  type NeedsYouEntry,
  projectState,
  settledProject,
  type TaskStatus,
  vacantProject,
} from '../../src/workspace/status.ts';

const derivations: ReadonlyArray<{ children: WorkState[]; expected: WorkState; why: string }> = [
  { children: [], expected: 'active', why: 'empty container is active, not idle' },
  { children: ['active'], expected: 'active', why: 'single active child' },
  { children: ['closed', 'active'], expected: 'active', why: 'any active child wins' },
  { children: ['paused', 'active', 'closed'], expected: 'active', why: 'active outranks all' },
  { children: ['paused'], expected: 'paused', why: 'single paused child' },
  { children: ['closed', 'paused'], expected: 'paused', why: 'paused outranks closed' },
  { children: ['closed'], expected: 'active', why: 'a closed child is history, not input' },
  { children: ['closed', 'closed'], expected: 'active', why: 'all closed rolls up as empty' },
];

for (const { children, expected, why } of derivations) {
  test(`[${children.join(', ')}] derives ${expected} — ${why}`, () => {
    expect(deriveStatus(children)).toBe(expected);
  });
}

// A floor is closed only by its own recorded close (design/0138-floor-close/):
// its tasks all closing leaves it active, and vacant — the standing floor and
// an ordinary one alike.
const floor = (over: Partial<ProjectRecord>): ProjectRecord =>
  ({ type: 'project', floor: 1, slug: 'x', state: 'active', ...over }) as ProjectRecord;
test.each([
  ['an ordinary floor with every task closed', {}, ['closed', 'closed'], 'active', true],
  ['the standing floor with every task closed', { standing: true }, ['closed'], 'active', true],
  ['a floor with a paused task', { standing: true }, ['closed', 'paused'], 'paused', false],
  ['a floor with an active task', {}, ['closed', 'active'], 'active', false],
  ['a floor with no tasks', {}, [], 'active', true],
  ['a paused record, which speaks for itself', { state: 'paused' }, ['active'], 'paused', false],
  ['a closed record, which speaks for itself', { state: 'closed' }, ['closed'], 'closed', false],
  ['a closed record with a task left open', { state: 'closed' }, ['active'], 'closed', false],
] as [string, Partial<ProjectRecord>, WorkState[], WorkState, boolean][])(
  '%s',
  (_name, over, states, expected, vacant) => {
    expect(projectState(floor(over), states)).toBe(expected);
    expect(vacantProject(floor(over), states)).toBe(vacant);
  },
);

// Only a closed floor settles: a vacant one stays on the glance however long
// ago its last task closed.
test.each([
  ['a floor closed long ago', { state: 'closed', closedAt: '2026-01-01T00:00:00.000Z' }, true],
  ['a floor closed today', { state: 'closed', closedAt: '2026-12-22T00:00:00.000Z' }, false],
  ['a vacant floor whose last task closed long ago', {}, false],
] as [string, Partial<ProjectRecord>, boolean][])('settled: %s', (_name, over, expected) => {
  const done = { state: 'closed', closedAt: '2026-01-02T00:00:00.000Z' } as TaskRecord;
  expect(settledProject(floor(over), [done], Date.parse('2026-12-22T12:00:00.000Z'))).toBe(
    expected,
  );
});

test('in-review without forge state: linked PRs on a non-closed task; never on a closed one', () => {
  expect(inReview(task({ prs: ['https://x/pr/1'], state: 'active' }))).toBe(true);
  expect(inReview(task({ prs: ['https://x/pr/1'], state: 'paused' }))).toBe(true);
  expect(inReview(task({ prs: ['https://x/pr/1'], state: 'closed' }))).toBe(false);
  expect(inReview(task({ prs: [], state: 'active' }))).toBe(false);
});

// With live forge state, in-review is intent's exact rule: ≥1 open PR. It
// clears only when every linked PR is known resolved — an unreadable PR
// degrades toward the approximation, never toward false certainty.
const liveOverlays: ReadonlyArray<{ forge: PrForgeState[]; expected: boolean; why: string }> = [
  { forge: [pr('open')], expected: true, why: 'an open PR is in review' },
  { forge: [pr('merged')], expected: false, why: 'fully merged is no longer in review' },
  { forge: [pr('merged'), pr('open')], expected: true, why: 'one open PR keeps the overlay' },
  { forge: [pr('closed')], expected: false, why: 'closed unmerged is not in review' },
  { forge: [pr('unknown')], expected: true, why: 'unreadable falls back to linked-PRs' },
  { forge: [pr('merged'), pr('unknown')], expected: true, why: 'unknown never clears the overlay' },
];

for (const { forge, expected, why } of liveOverlays) {
  test(`live in-review [${forge.map((s) => s.state).join(', ')}] → ${expected} — ${why}`, () => {
    expect(inReview(task({ prs: forge.map((s) => s.url), state: 'active' }), forge)).toBe(expected);
  });
}

// The needs-you derivations: the unambiguous, purely derivable conditions —
// 0009's two springs, plus 0014's stale base (an OPEN PR whose base is not
// the repository's main line, mapped through the recorded remote).

/** A PR living in the demo repository — the URL the mapping resolves. */
const DEMO_PR = 'https://forge.example/demo/pull/24';

const needs: ReadonlyArray<{
  name: string;
  statuses: TaskStatus[];
  repos?: RepositoryRecord[];
  expected: NeedsYouEntry[];
}> = [
  {
    name: 'a fully merged PR set awaits the gated close',
    statuses: [status('t1', [pr('merged'), pr('merged')])],
    expected: [{ task: 't1', address: 't1', reason: 'awaiting-close' }],
  },
  {
    name: 'changes requested on an open PR awaits the human',
    statuses: [status('t1', [pr('merged'), pr('open', 'changes-requested', 'https://x/pr/2')])],
    expected: [{ task: 't1', address: 't1', reason: 'changes-requested', pr: 'https://x/pr/2' }],
  },
  {
    name: 'an approved open PR needs nobody yet',
    statuses: [status('t1', [pr('open', 'approved')])],
    expected: [],
  },
  {
    name: 'an unreadable PR blocks the awaiting-close claim — all-merged must be known',
    statuses: [status('t1', [pr('merged'), pr('unknown')])],
    expected: [],
  },
  {
    name: 'no forge state derives nothing — never guessed from the record alone',
    statuses: [status('t1', undefined)],
    expected: [],
  },
  {
    name: 'a closed-unmerged set claims nothing — abandoning is a judgment, not a derivation',
    statuses: [status('t1', [pr('closed')])],
    expected: [],
  },
  {
    name: 'every changes-requested PR is named, across tasks, in report order',
    statuses: [
      status('t1', [pr('open', 'changes-requested', 'https://x/pr/1')]),
      status('t2', [pr('merged')]),
    ],
    expected: [
      { task: 't1', address: 't1', reason: 'changes-requested', pr: 'https://x/pr/1' },
      { task: 't2', address: 't2', reason: 'awaiting-close' },
    ],
  },
  // 0014: the stale base — warned only when every link in the chain answers
  // honestly (open + reported base + mappable repository + base ≠ main line).
  {
    name: 'an open PR based on another branch of a registered repository is a stale base',
    statuses: [status('t1', [stackedPr('open', 'design/0009-live-forge-state')])],
    repos: [repo()],
    expected: [
      {
        task: 't1',
        address: 't1',
        reason: 'stale-base',
        pr: DEMO_PR,
        base: 'design/0009-live-forge-state',
        mainLine: 'main',
      },
    ],
  },
  {
    name: 'an open PR based on the main line warns nothing',
    statuses: [status('t1', [stackedPr('open', 'main')])],
    repos: [repo()],
    expected: [],
  },
  {
    name: "a merged PR's base is history — the close gate owns that end",
    statuses: [status('t1', [stackedPr('merged', 'design/0009-live-forge-state')])],
    repos: [repo()],
    expected: [{ task: 't1', address: 't1', reason: 'awaiting-close' }],
  },
  {
    name: 'no reported base warns nothing — absence is never guessed at',
    statuses: [status('t1', [stackedPr('open', undefined)])],
    repos: [repo()],
    expected: [],
  },
  {
    name: 'a PR no repository record can answer for warns nothing — honest silence',
    statuses: [status('t1', [stackedPr('open', 'feature-x')])],
    repos: [repo('https://elsewhere.example/other.git')],
    expected: [],
  },
  {
    name: 'one open PR can both await changes and sit on a stale base',
    statuses: [
      status('t1', [
        {
          ...stackedPr('open', 'design/0009-live-forge-state'),
          reviewDecision: 'changes-requested',
        },
      ]),
    ],
    repos: [repo()],
    expected: [
      { task: 't1', address: 't1', reason: 'changes-requested', pr: DEMO_PR },
      {
        task: 't1',
        address: 't1',
        reason: 'stale-base',
        pr: DEMO_PR,
        base: 'design/0009-live-forge-state',
        mainLine: 'main',
      },
    ],
  },
];

for (const { name, statuses, repos, expected } of needs) {
  test(`needs you: ${name}`, () => {
    expect(deriveNeedsYou(statuses, repos ?? [])).toEqual(expected);
  });
}

// -- setup ----------------------------------------------------------------

function stackedPr(state: PrForgeState['state'], baseRefName: string | undefined): PrForgeState {
  return {
    url: DEMO_PR,
    state,
    ...(baseRefName === undefined ? {} : { baseRefName }),
  };
}

function repo(remote = 'https://forge.example/demo.git'): RepositoryRecord {
  return {
    type: 'repository',
    name: 'demo',
    remote,
    mainLine: 'main',
    registeredAt: '2026-08-02T00:00:00.000Z',
  };
}

function task(partial: Pick<TaskRecord, 'prs' | 'state'>): TaskRecord {
  return {
    type: 'task',
    code: 't1',
    slug: 'x',
    openedAt: '2026-08-02T00:00:00.000Z',
    ...partial,
  };
}

function pr(
  state: PrForgeState['state'],
  reviewDecision?: PrForgeState['reviewDecision'],
  url?: string,
): PrForgeState {
  return {
    url: url ?? `https://x/pr/${state}-${reviewDecision ?? 'any'}`,
    state,
    ...(reviewDecision === undefined ? {} : { reviewDecision }),
  };
}

function status(code: string, forge: PrForgeState[] | undefined): TaskStatus {
  const record = task({ prs: (forge ?? []).map((s) => s.url), state: 'active' });
  return {
    task: { ...record, code },
    address: code, // a bare task's room IS its address (0036)
    inReview: inReview(record, forge),
    ...(forge === undefined ? {} : { forge }),
    openSessions: [],
  };
}
