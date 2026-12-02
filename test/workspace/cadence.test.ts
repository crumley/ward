// The reflection cadence's rule and its resolution (design/0113-reflection-due/),
// as pure functions: which level of the record answers each key, and whether a
// floor is due at a fixed moment. The surfaces that word the answer are proven
// against the same rule in test/workspace/reflection-due.test.ts.
import { expect, test } from 'bun:test';
import {
  CADENCE_FORMAT_LEVEL,
  type CadenceChange,
  cadenceClause,
  cadenceOff,
  judgeReflection,
  parseCadenceChange,
  REFLECTION_DEFAULTS,
  type ReflectionCadence,
  resolveReflectionCadence,
} from '../../src/workspace/cadence.ts';

const NOW = new Date('2026-06-30T12:00:00.000Z');
const DAY = 86_400_000;
const ago = (days: number, ms = 0): string =>
  new Date(NOW.getTime() - days * DAY - ms).toISOString();
const closed = (...days: number[]) => days.map((age) => ({ closedAt: ago(age) }));

// -- the rule ------------------------------------------------------------------

const DEFAULTS = resolveReflectionCadence(CADENCE_FORMAT_LEVEL, undefined, undefined);

test.each([
  ['neither: a few tasks, all recent', DEFAULTS, closed(1, 2, 3), [], 3],
  ['nothing uncovered at all', DEFAULTS, [], [], undefined],
  ['the count alone: five recent tasks', DEFAULTS, closed(0, 1, 1, 2, 3), ['tasks'], 3],
  ['the age alone: one task, three weeks old', DEFAULTS, closed(21), ['days'], 21],
  [
    'both: five tasks, the oldest three weeks old',
    DEFAULTS,
    closed(21, 1, 1, 1, 1),
    ['tasks', 'days'],
    21,
  ],
  ['the age is the OLDEST, in whatever order they come', DEFAULTS, closed(1, 30, 2), ['days'], 30],
  ['exactly the days is not older than them', DEFAULTS, [{ closedAt: ago(14) }], [], 14],
  ['a moment past the days is', DEFAULTS, [{ closedAt: ago(14, 1) }], ['days'], 14],
  [
    'a task with no recorded close counts, and has no age',
    DEFAULTS,
    [{}, {}, {}, {}, {}],
    ['tasks'],
    undefined,
  ],
  ['the count rule off: only age can fire', rules('off', 14), closed(1, 1, 1, 1, 1, 1), [], 1],
  ['the time rule off: only the count can fire', rules(5, 'off'), closed(400), [], 400],
  ['both off: never due', rules('off', 'off'), closed(400, 1, 1, 1, 1, 1, 1), [], 400],
  ['a lower count', rules(2, 14), closed(1, 1), ['tasks'], 1],
  ['a shorter time', rules(5, 1), closed(2), ['days'], 2],
] as const)('due — %s', (_name, cadence, uncovered, reasons, oldestDays) => {
  const verdict = judgeReflection(cadence, uncovered, NOW);
  expect(verdict.reasons).toEqual([...reasons]);
  expect(verdict.due).toBe(reasons.length > 0);
  expect(verdict.unreflected).toBe(uncovered.length);
  expect(verdict.oldestDays).toBe(oldestDays);
});

test('the age is read from the recorded close and the moment given, never the clock', () => {
  const uncovered = [{ closedAt: '2020-01-01T00:00:00.000Z' }];
  expect(judgeReflection(DEFAULTS, uncovered, new Date('2020-01-10T00:00:00.000Z')).due).toBe(
    false,
  );
  expect(judgeReflection(DEFAULTS, uncovered, new Date('2020-01-20T00:00:00.000Z'))).toEqual({
    due: true,
    reasons: ['days'],
    unreflected: 1,
    oldestClosedAt: '2020-01-01T00:00:00.000Z',
    oldestDays: 19,
  });
});

// -- which level answers -------------------------------------------------------

test.each([
  ['nothing set: Ward’s defaults', 7, undefined, undefined, [5, 'default'], [14, 'default']],
  ['the workspace sets a key', 7, { days: 7 }, undefined, [5, 'default'], [7, 'workspace']],
  [
    'the floor beats the workspace, per key',
    7,
    { tasks: 10, days: 7 },
    { tasks: 2 },
    [2, 'floor'],
    [7, 'workspace'],
  ],
  ['a floor turns one rule off', 7, undefined, { days: 'off' }, [5, 'default'], ['off', 'floor']],
  [
    'the workspace turns the reminder off',
    7,
    { tasks: 'off', days: 'off' },
    undefined,
    ['off', 'workspace'],
    ['off', 'workspace'],
  ],
  [
    'a floor turns back on what the workspace turned off',
    7,
    { tasks: 'off', days: 'off' },
    { tasks: 3 },
    [3, 'floor'],
    ['off', 'workspace'],
  ],
  ['a newer level reads the same', 8, { tasks: 9 }, undefined, [9, 'workspace'], [14, 'default']],
  [
    'below level 7: the rule every Ward before had, whatever is recorded',
    6,
    { tasks: 2, days: 1 },
    { tasks: 'off' },
    [5, 'format'],
    ['off', 'format'],
  ],
  ['a workspace from before the marker', 0, undefined, undefined, [5, 'format'], ['off', 'format']],
] as const)('resolve — %s', (_name, level, workspace, floor, tasks, days) => {
  const cadence = resolveReflectionCadence(level, workspace, floor);
  expect([cadence.tasks.value, cadence.tasks.from]).toEqual([...tasks]);
  expect([cadence.days.value, cadence.days.from]).toEqual([...days]);
});

test('the defaults are five tasks and fourteen days; off is both rules off', () => {
  expect(REFLECTION_DEFAULTS).toEqual({ tasks: 5, days: 14 });
  expect(cadenceOff(DEFAULTS)).toBe(false);
  expect(cadenceOff(rules('off', 14))).toBe(false);
  expect(cadenceOff(rules('off', 'off'))).toBe(true);
  expect(cadenceClause(DEFAULTS)).toBe('5 tasks or 14 days');
  expect(cadenceClause(rules('off', 1))).toBe('1 day');
  expect(cadenceClause(rules(1, 'off'))).toBe('1 task');
  expect(cadenceClause(rules('off', 'off'))).toBe('off');
});

// -- the flags' values ---------------------------------------------------------

test.each([
  ['3', 3],
  ['14', 14],
  ['off', 'off'],
  ['default', 'default'],
] as const)('a flag value — %s', (raw, expected: CadenceChange) => {
  expect(parseCadenceChange('--tasks', raw)).toEqual(expected);
});

test.each(['0', '-1', '2.5', 'never', '', '01', 'OFF'])('a flag value refused — %p', (raw) => {
  expect(() => parseCadenceChange('--days', raw)).toThrow(
    `--days takes a whole number from 1, off (that rule never fires), or default (inherit it) — not '${raw}'`,
  );
});

function rules(tasks: number | 'off', days: number | 'off'): ReflectionCadence {
  return resolveReflectionCadence(CADENCE_FORMAT_LEVEL, undefined, { tasks, days });
}
