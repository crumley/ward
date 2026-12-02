// When a floor is due a reflection (design/0113-reflection-due/): the cadence,
// where it is recorded, how it resolves, and the rule that judges it.
//
// The cadence is configuration on two levels of the record: defaults in the
// workspace record, and an override per floor in that floor's record, per key.
// Both travel with the workspace, because the cadence is a fact about the
// floors and not about the machine reading them. A key set nowhere is Ward's
// default. `off` turns a rule off; a floor with both rules off is never due.
//
// The judgement itself is one pure function, `judgeReflection`, so the three
// places that say a floor is due — `ward doctor`, `ward status` and the line
// `ward task close` adds — cannot disagree: each asks it through
// `reflectionDue` (src/workspace/reflection.ts) and only words the answer.
import { WardError } from '../errors.ts';
import { readDocument, writeDocument } from '../store/document.ts';
import { readFormat } from '../store/format.ts';
import { withStoreLock } from '../store/lock.ts';
import {
  type CadenceRecord,
  type CadenceRule,
  projectRecordType,
  type ReflectionCadenceRecord,
  workspaceRecordType,
} from '../store/types.ts';
import { resolveProject } from './projects.ts';
import { commitRecords } from './scan.ts';

/**
 * Ward's defaults, used for a key neither the floor nor the workspace sets.
 * Five closed tasks is the least a floor-level reflection can say anything
 * general about, and below it the reminder would arrive at nearly every close
 * and stop being read. Fourteen days bounds how stale the oldest unread work
 * gets on a floor that closes few tasks: past two weeks the sessions that did
 * it are hard to recall, and their histories may be gone.
 */
export const REFLECTION_DEFAULTS = { tasks: 5, days: 14 } as const;

/**
 * The format level that carries the cadence. A workspace below it has the
 * rule every Ward before this one applied: a count of five, no time rule, and
 * no doctor finding — so two machines sharing a workspace that has not been
 * raised, one with this Ward and one without, say the same thing.
 */
export const CADENCE_FORMAT_LEVEL = 7;

const DAY_MS = 86_400_000;

/** Which level of the record answered for a key. */
export type CadenceSource = 'floor' | 'workspace' | 'default' | 'format';

export interface CadenceSetting {
  readonly value: CadenceRule;
  readonly from: CadenceSource;
}

export interface ReflectionCadence {
  readonly tasks: CadenceSetting;
  readonly days: CadenceSetting;
}

/** The rule keys, in the order every listing gives them. */
export const REFLECTION_KEYS = ['tasks', 'days'] as const;
export type ReflectionKey = (typeof REFLECTION_KEYS)[number];

/**
 * A floor's reflection cadence: the floor's key, else the workspace's, else
 * Ward's default — or, in a workspace below `CADENCE_FORMAT_LEVEL`, the rule
 * that workspace has always had, whatever its records say.
 */
export function resolveReflectionCadence(
  level: number,
  workspace: ReflectionCadenceRecord | undefined,
  floor: ReflectionCadenceRecord | undefined,
): ReflectionCadence {
  if (level < CADENCE_FORMAT_LEVEL) {
    return {
      tasks: { value: REFLECTION_DEFAULTS.tasks, from: 'format' },
      days: { value: 'off', from: 'format' },
    };
  }
  const pick = (key: ReflectionKey): CadenceSetting => {
    const own = floor?.[key];
    if (own !== undefined) return { value: own, from: 'floor' };
    const shared = workspace?.[key];
    if (shared !== undefined) return { value: shared, from: 'workspace' };
    return { value: REFLECTION_DEFAULTS[key], from: 'default' };
  };
  return { tasks: pick('tasks'), days: pick('days') };
}

/** Both rules off: the floor is never due, and nothing says it. */
export function cadenceOff(cadence: ReflectionCadence): boolean {
  return cadence.tasks.value === 'off' && cadence.days.value === 'off';
}

/** Which rule made a floor due. */
export type DueReason = ReflectionKey;

export interface ReflectionVerdict {
  readonly due: boolean;
  /** The rules met, in key order; empty when the floor is not due. */
  readonly reasons: readonly DueReason[];
  /** The closed tasks no reflection has covered. */
  readonly unreflected: number;
  /** The oldest recorded close among them, when any carries one. */
  readonly oldestClosedAt?: string;
  /** Whole days since that close, at `now`. */
  readonly oldestDays?: number;
}

/**
 * THE rule. A floor is due a reflection when the count of its closed tasks no
 * reflection has covered reaches `tasks`, or the oldest of them closed more
 * than `days` days before `now`. A rule that is `off` is never met. Age is read
 * from each task's recorded close time, so the answer is the same on every
 * machine at the same moment; `now` is a parameter so a test fixes it. A task
 * with no recorded close time counts toward `tasks` and has no age.
 */
export function judgeReflection(
  cadence: ReflectionCadence,
  uncovered: readonly { readonly closedAt?: string }[],
  now: Date,
): ReflectionVerdict {
  let oldest: { at: string; ms: number } | undefined;
  for (const task of uncovered) {
    const ms = task.closedAt === undefined ? Number.NaN : Date.parse(task.closedAt);
    if (Number.isNaN(ms) || task.closedAt === undefined) continue;
    if (oldest === undefined || ms < oldest.ms) oldest = { at: task.closedAt, ms };
  }
  const age = oldest === undefined ? undefined : now.getTime() - oldest.ms;
  const reasons: DueReason[] = [];
  const { tasks, days } = cadence;
  if (tasks.value !== 'off' && uncovered.length >= tasks.value) {
    reasons.push('tasks');
  }
  if (days.value !== 'off' && age !== undefined && age > days.value * DAY_MS) {
    reasons.push('days');
  }
  return {
    due: reasons.length > 0,
    reasons,
    unreflected: uncovered.length,
    ...(oldest === undefined || age === undefined
      ? {}
      : { oldestClosedAt: oldest.at, oldestDays: Math.max(0, Math.floor(age / DAY_MS)) }),
  };
}

// -- reading the record -----------------------------------------------------

/** What every floor's resolution shares: the workspace's level and defaults. */
export interface CadenceContext {
  readonly level: number;
  readonly workspace: ReflectionCadenceRecord | undefined;
}

export async function readCadenceContext(root: string): Promise<CadenceContext> {
  const recorded = readFormat(root);
  const level = recorded.state === 'level' ? recorded.level : Number.POSITIVE_INFINITY;
  const record = (await readDocument(root, workspaceRecordType)).data;
  return { level, workspace: record.cadence?.reflection };
}

// -- `ward reflection cadence` ----------------------------------------------

/** What a flag asks of one key: a value, `off`, or `default` (drop the key here). */
export type CadenceChange = CadenceRule | 'default';

/**
 * A flag's value: a whole number from 1, `off`, or `default`. Read after
 * parsing, so a bad value is Ward's own refusal naming the spellings rather
 * than the whole usage.
 */
export function parseCadenceChange(flag: string, raw: string): CadenceChange {
  if (raw === 'off' || raw === 'default') return raw;
  if (/^[1-9]\d{0,5}$/.test(raw)) return Number(raw);
  throw new WardError(
    `${flag} takes a whole number from 1, off (that rule never fires), or default (inherit ` +
      `it) — not '${raw}'`,
  );
}

export interface CadenceRequest {
  /** The floor whose record to read or write; absent for the workspace's defaults. */
  readonly floor?: number;
  readonly tasks?: CadenceChange;
  readonly days?: CadenceChange;
}

export interface CadenceReport {
  readonly scope: 'workspace' | 'floor';
  readonly floor?: number;
  /** `shown` — nothing was asked to change; `changed` — committed; `unchanged` — it already said this. */
  readonly outcome: 'shown' | 'changed' | 'unchanged';
  /** What this level of the record holds, after the verb. */
  readonly recorded: ReflectionCadenceRecord;
  /**
   * The cadence as it resolves at this level: a floor's, or for the workspace
   * the one a floor with no override of its own gets.
   */
  readonly effective: ReflectionCadence;
  /** Both rules resolve to off: nothing at this level is ever said to be due. */
  readonly off: boolean;
}

/**
 * `ward reflection cadence [--floor FLOOR] [--tasks V] [--days V]`: show the
 * cadence at one level, or change it there and commit. Nothing asked is a
 * read. A level whose keys all end up dropped loses its block, so a record
 * with nothing to say carries nothing — and needs no format level.
 */
export async function reflectionCadence(
  root: string,
  request: CadenceRequest,
): Promise<CadenceReport> {
  const asked = REFLECTION_KEYS.filter((key) => request[key] !== undefined);
  if (asked.length === 0) return readCadenceReport(root, request.floor);
  const label =
    request.floor === undefined ? 'reflection cadence' : `reflection cadence ${request.floor}`;
  return withStoreLock(root, label, async () => {
    const context = await readCadenceContext(root);
    if (request.floor === undefined) {
      const document = await readDocument(root, workspaceRecordType);
      const before = document.data.cadence?.reflection ?? {};
      const after = applyChanges(before, request);
      if (sameCadence(before, after)) {
        return report('workspace', undefined, 'unchanged', after, context.level, after, undefined);
      }
      const { cadence: _dropped, ...rest } = document.data;
      const cadence = withReflection(document.data.cadence, after);
      await writeDocument(root, workspaceRecordType, {
        data: { ...rest, ...(cadence === undefined ? {} : { cadence }) },
        body: document.body,
      });
      commitRecords(
        root,
        `Set the workspace's reflection cadence: ${describeRecorded(after)}`,
        workspaceRecordType.relPath,
      );
      return report('workspace', undefined, 'changed', after, context.level, after, undefined);
    }
    const project = await resolveProject(root, request.floor);
    if (project.record.state === 'closed') {
      throw new WardError(
        `floor ${request.floor} is closed — a closed floor is never due a reflection, so it has ` +
          'no cadence to set; see: ward project list',
      );
    }
    const type = projectRecordType(project.dir);
    const document = await readDocument(root, type);
    const before = document.data.cadence?.reflection ?? {};
    const after = applyChanges(before, request);
    if (sameCadence(before, after)) {
      return report(
        'floor',
        request.floor,
        'unchanged',
        after,
        context.level,
        context.workspace,
        after,
      );
    }
    const { cadence: _dropped, ...rest } = document.data;
    const cadence = withReflection(document.data.cadence, after);
    await writeDocument(root, type, {
      data: { ...rest, ...(cadence === undefined ? {} : { cadence }) },
      body: document.body,
    });
    commitRecords(
      root,
      `Set the reflection cadence of floor ${request.floor}: ${describeRecorded(after)}`,
      type.relPath,
    );
    return report(
      'floor',
      request.floor,
      'changed',
      after,
      context.level,
      context.workspace,
      after,
    );
  });
}

async function readCadenceReport(root: string, floor: number | undefined): Promise<CadenceReport> {
  const context = await readCadenceContext(root);
  if (floor === undefined) {
    const recorded = context.workspace ?? {};
    return report('workspace', undefined, 'shown', recorded, context.level, recorded, undefined);
  }
  const project = await resolveProject(root, floor);
  const recorded = project.record.cadence?.reflection ?? {};
  return report('floor', floor, 'shown', recorded, context.level, context.workspace, recorded);
}

function report(
  scope: CadenceReport['scope'],
  floor: number | undefined,
  outcome: CadenceReport['outcome'],
  recorded: ReflectionCadenceRecord,
  level: number,
  workspace: ReflectionCadenceRecord | undefined,
  own: ReflectionCadenceRecord | undefined,
): CadenceReport {
  const effective = resolveReflectionCadence(level, workspace, own);
  return {
    scope,
    ...(floor === undefined ? {} : { floor }),
    outcome,
    recorded,
    effective,
    off: cadenceOff(effective),
  };
}

function applyChanges(
  before: ReflectionCadenceRecord,
  request: CadenceRequest,
): ReflectionCadenceRecord {
  const after: { tasks?: CadenceRule; days?: CadenceRule } = {};
  for (const key of REFLECTION_KEYS) {
    const change = request[key];
    const value = change === undefined ? before[key] : change === 'default' ? undefined : change;
    if (value !== undefined) after[key] = value;
  }
  return after;
}

function sameCadence(a: ReflectionCadenceRecord, b: ReflectionCadenceRecord): boolean {
  return REFLECTION_KEYS.every((key) => a[key] === b[key]);
}

/**
 * The block with this routine's part replaced, keeping any other routine's
 * keys; undefined when nothing is left, so the record drops the block.
 */
function withReflection(
  cadence: CadenceRecord | undefined,
  reflection: ReflectionCadenceRecord,
): CadenceRecord | undefined {
  const { reflection: _old, ...others } = cadence ?? {};
  const next: CadenceRecord = {
    ...others,
    ...(Object.keys(reflection).length === 0 ? {} : { reflection }),
  };
  return Object.keys(next).length === 0 ? undefined : next;
}

/** `5 tasks, days off`, or `defaults` for a level that sets nothing. */
export function describeRecorded(recorded: ReflectionCadenceRecord): string {
  const parts = REFLECTION_KEYS.flatMap((key) => {
    const value = recorded[key];
    if (value === undefined) return [];
    return [value === 'off' ? `${key} off` : `${value} ${key}`];
  });
  return parts.length === 0 ? 'inherited' : parts.join(', ');
}

/** `5 tasks or 14 days`, `14 days`, `off` — a cadence as one phrase. */
export function cadenceClause(cadence: ReflectionCadence): string {
  const { tasks, days } = cadence;
  const parts = [
    ...(tasks.value === 'off' ? [] : [`${tasks.value} task${tasks.value === 1 ? '' : 's'}`]),
    ...(days.value === 'off' ? [] : [`${days.value} day${days.value === 1 ? '' : 's'}`]),
  ];
  return parts.length === 0 ? 'off' : parts.join(' or ');
}
