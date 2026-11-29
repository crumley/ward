// How `ward whoami` reads as text (design/0104-whoami/): one head line that
// says who and where, then one labelled row per fact that is present. Rows
// that would say "none" are left out, so what is printed is what there is to
// act on, and the whole answer stays short enough to be read at the start of
// a session without being skimmed. Pure over the report: the CLI prints what
// this returns.
import { sessionScopeOf } from '../store/types.ts';
import { type DispatchStanding, describeSender, waitedFor } from '../workspace/dispatch.ts';
import type { Whoami, WhoamiCheck } from '../workspace/whoami.ts';

/** The emphasis the caller's terminal affords — identity functions for an agent. */
export interface Paint {
  readonly bold: (text: string) => string;
  readonly dim: (text: string) => string;
  readonly yellow: (text: string) => string;
}

/** No emphasis at all: what an agent, or a harness on its behalf, is given. */
export const PLAIN: Paint = { bold: (text) => text, dim: (text) => text, yellow: (text) => text };

/**
 * The one line above the answer when a harness ran it for a session
 * (design/0106-whoami-at-start/). It says what follows, how to ask again,
 * and where this build's guidance is — and it asks nothing of the agent: an
 * instruction here would be a second home for something the guidance says.
 */
export function atStartLead(version: string): string {
  return (
    `[ward ${version}] where this session stands — \`ward whoami\` says it again, ` +
    "`ward guide` has this build's guidance"
  );
}

/** The answer, one printed line per entry. */
export function whoamiLines(report: Whoami, paint: Paint): string[] {
  if (report.standing === 'human') return humanLines(report, paint);
  if (report.standing === 'unrecorded') return unrecordedLines(report, paint);
  return sessionLines(report, paint);
}

function row(label: string, value: string): string {
  return `  ${label.padEnd(12)}${value}`;
}

function humanLines(report: Whoami, paint: Paint): string[] {
  return [
    `${paint.bold('no session declared')} — a human caller, on ${report.machine}`,
    row('workspace', report.root),
    ...guidanceRows(report, paint),
    paint.dim('an agent declares its session in WARD_AGENT; open one with: ward session open'),
  ];
}

function unrecordedLines(report: Whoami, paint: Paint): string[] {
  const lines = [
    `${paint.bold(`WARD_AGENT=${report.declared ?? ''}`)} names no session in this workspace`,
    row('workspace', report.root),
  ];
  if (report.run !== undefined) lines.push(row('run', report.run));
  if (report.candidates.length > 0) {
    lines.push(
      row(
        'recorded',
        `this run is the handle of ${report.candidates.join(', ')} — set WARD_AGENT to yours`,
      ),
    );
  } else {
    lines.push(
      row(
        'next',
        'record yourself before you work: ward session open ADDRESS --purpose TEXT ' +
          '(a task session), then set WARD_AGENT to the id it returns',
      ),
    );
  }
  return [...lines, ...guidanceRows(report, paint)];
}

function sessionLines(report: Whoami, paint: Paint): string[] {
  const record = report.session?.record;
  if (record === undefined) return [];
  const closed = record.state === 'closed' ? ` ${paint.yellow('(closed)')}` : '';
  const lines = [`${paint.bold(record.id)}${closed} — ${whereOf(report)}`];
  lines.push(row('purpose', record.purpose));
  if (record.parent !== undefined) lines.push(row('parent', record.parent));
  const { task } = report;
  if (task !== undefined) {
    const brief = task.brief.standing === 'absent' ? 'no brief' : `brief ${task.brief.path}`;
    lines.push(row('task', `${task.address} ${task.slug} [${task.state}] — ${brief}`));
    for (const worktree of task.worktrees) lines.push(row('worktree', worktree.path));
  }
  if (report.waiting.length > 0) {
    lines.push(
      row(
        'waiting',
        paint.yellow(
          `${count(report.waiting.length, 'hand-off')} not picked up` +
            `${report.floor === undefined ? '' : ` on floor ${report.floor.floor}`}: ` +
            named(report.waiting, 'from'),
        ) + ' — read one: ward task show ADDRESS',
      ),
    );
  }
  if (report.sent.length > 0) {
    lines.push(
      row(
        'sent',
        `${count(report.sent.length, 'hand-off')} not picked up yet: ` + named(report.sent, 'to'),
      ),
    );
  }
  lines.push(row('read', report.read.join(', ')));
  lines.push(...guidanceRows(report, paint));
  lines.push(...checkRows(report.checks, paint));
  if (report.restartWithheld !== undefined) {
    const notice = report.restartWithheld;
    lines.push(
      row(
        'restart',
        paint.yellow(`withheld (${notice.step}): ${notice.reason} — ask again: ${notice.retry}`),
      ),
    );
  }
  return lines;
}

/** The head line's second half: the scope, and the session's place on its floor. */
function whereOf(report: Whoami): string {
  const record = report.session?.record;
  if (record === undefined) return '';
  const floor =
    report.floor === undefined ? undefined : `floor ${report.floor.floor} ${report.floor.slug}`;
  switch (sessionScopeOf(record)) {
    case 'workspace':
      return report.attending
        ? "workspace scope, the coordinator: the ground floor's attending"
        : 'workspace scope';
    case 'project': {
      const place = floor ?? `floor ${record.floor ?? '?'}`;
      if (report.attending) return `${place}, its attending`;
      return report.floorAttending === undefined
        ? place
        : `${place} (its attending is ${report.floorAttending})`;
    }
    case 'task': {
      const task =
        report.task === undefined ? `task ${record.task ?? '?'}` : `task ${report.task.address}`;
      return floor === undefined ? task : `${task} on ${floor}`;
    }
  }
}

function handOff(standing: DispatchStanding, direction: 'from' | 'to'): string {
  const waited = waitedFor(standing.record.sentAt);
  const other =
    direction === 'from'
      ? `from ${describeSender(standing.record)}`
      : `to floor ${standing.floor ?? standing.record.to}`;
  return `${standing.address} ${standing.task.record.slug} ${other}${waited === undefined ? '' : ` (${waited})`}`;
}

/**
 * The most hand-offs a row names. The answer is read at the start of a
 * session (design/0106-whoami-at-start/), so a floor with a long queue gets
 * the oldest few and a count of the rest; `--json` and `ward task dispatches`
 * carry them all.
 */
const NAMED_HAND_OFFS = 4;

/** The oldest hand-offs by name, then how many more there are. */
function named(handOffs: readonly DispatchStanding[], direction: 'from' | 'to'): string {
  const shown = handOffs.slice(0, NAMED_HAND_OFFS).map((standing) => handOff(standing, direction));
  const rest = handOffs.length - shown.length;
  return rest > 0 ? `${shown.join(', ')}, and ${rest} more` : shown.join(', ');
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

/** Said only when the installed guidance is not this build's: current and customized are silent. */
function guidanceRows(report: Whoami, paint: Paint): string[] {
  switch (report.guidance.standing) {
    case 'stale':
      return [
        row(
          'guidance',
          paint.yellow(
            `AGENTS.md is an older Ward's default (${report.guidance.era ?? 'an earlier build'})`,
          ) +
            " — this build's text: ward guide workspace; ward workspace upgrade brings the file forward",
        ),
      ];
    case 'missing':
      return [row('guidance', paint.yellow('no AGENTS.md at the workspace root'))];
    default:
      return [];
  }
}

/**
 * One row for what held, one per check that did not: what was confirmed is
 * named in a word, and what was not is said in full, because that is the
 * part to act on.
 */
function checkRows(checks: readonly WhoamiCheck[], paint: Paint): string[] {
  const rows: string[] = [];
  const verified = checks.filter((check) => check.outcome === 'verified').map((c) => c.check);
  if (verified.length > 0) rows.push(row('verified', verified.join(', ')));
  for (const check of checks) {
    if (check.outcome === 'mismatch') {
      rows.push(row('mismatch', paint.yellow(`${check.check}: ${check.detail}`)));
    }
  }
  const unverified = checks.filter((check) => check.outcome === 'unverified');
  if (unverified.length > 0) {
    rows.push(
      row('unverified', unverified.map((check) => `${check.check}: ${check.detail}`).join('; ')),
    );
  }
  return rows;
}
