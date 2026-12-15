// A bare room is a human's shorthand, never a declared agent's
// (design/0123-bare-rooms-and-replacing-unresumable/). A bare `t1` resolves to whichever
// open task holds room 1 on any floor, so what it names moves under the caller
// as tasks open and close. A person at a terminal sees what the echo resolved
// and keeps the shorthand; an agent acting on a listing it read a minute ago
// does not, and is told the full address instead.
//
// The check runs once, after parsing and before any verb, the way a floor slug
// is resolved (src/workspace/floor-ref.ts): the task-address value parser
// marks a bare room as a `BareRoom`, and `resolveTaskArgs` turns each one back
// into the text the caller typed, or refuses it. So every verb that takes a
// task address is covered by the one parser it already uses, and none of them
// has to remember the rule.
import { WardError } from '../errors.ts';
import { addressMatches, distinctAddress, parseTaskAddress } from '../workspace/address.ts';
import { readTasks } from '../workspace/scan.ts';

/** A task argument typed as a bare room (`t1`, `t1-my-task`): no floor, not legacy. */
export class BareRoom {
  readonly input: string;
  constructor(input: string) {
    this.input = input;
  }
}

/** What a task-address argument parses to: the text, or a bare room awaiting the check. */
export type TaskArg = string | BareRoom;

/** A bare room, or the text as typed: anything else is the resolvers' to judge. */
export function taskArg(input: string): TaskArg {
  const parsed = parseTaskAddress(input);
  const bare = parsed !== null && parsed.legacy !== true && parsed.floor === undefined;
  return bare ? new BareRoom(input) : input;
}

/** The text a task argument carries, for help and completion. */
export function taskArgText(value: TaskArg): string {
  return value instanceof BareRoom ? value.input : value;
}

type Unbare<V> = V extends readonly (infer E)[]
  ? readonly Exclude<E, BareRoom>[]
  : Exclude<V, BareRoom>;

/** Every field of a parse result with its bare rooms resolved to text. */
export type TasksResolved<T> = { [K in keyof T]: Unbare<T[K]> };

/**
 * Resolve every bare room among a parse result's own fields (and inside its
 * arrays, for a verb that takes several addresses). A person's pass through
 * as typed, and the verb resolves them as it always has. A declared agent's
 * are refused, each refusal naming the full address the room names now, or
 * every candidate when several floors hold it. The record is read only when a
 * bare room is there to refuse, and `root` is asked for lazily, as
 * `resolveFloorArgs` does, so a workspace refusal stays the verb's own.
 */
export async function resolveTaskArgs<T extends object>(
  result: T,
  agent: boolean,
  root: () => Promise<string>,
): Promise<TasksResolved<T>> {
  const entries = Object.entries(result);
  const bare = entries
    .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
    .filter((value): value is BareRoom => value instanceof BareRoom);
  if (bare.length > 0 && agent) {
    const [first] = bare;
    if (first !== undefined) throw await bareRoomRefusal(await root(), first.input);
  }
  const text = (value: unknown): unknown => (value instanceof BareRoom ? value.input : value);
  const resolved: Record<string, unknown> = {};
  for (const [key, value] of entries) {
    resolved[key] = Array.isArray(value) ? value.map(text) : text(value);
  }
  return resolved as TasksResolved<T>;
}

/**
 * The refusal a declared agent gets for a bare room: the open tasks that hold
 * the room right now, each by the address that names it alone
 * (`distinctAddress`), so the refusal spells what to type.
 */
export async function bareRoomRefusal(root: string, input: string): Promise<WardError> {
  const wanted = parseTaskAddress(input);
  const everyone = await readTasks(root);
  const holders =
    wanted === null
      ? []
      : everyone.filter((task) => task.record.state !== 'closed' && addressMatches(task, wanted));
  const typed = input.toLowerCase();
  const lead =
    `${typed} is a bare room, and a declared agent names a task by its full address ` +
    '(f<floor>t<room>)';
  const [only, ...others] = holders;
  if (only === undefined) {
    return new WardError(
      `${lead} — no open task holds that room now; see: ward task list --json (address)`,
    );
  }
  if (others.length === 0) {
    const address = distinctAddress(only, everyone);
    return new WardError(
      `${lead} — ${typed} is ${address} (${only.record.slug}) now; pass ${address}`,
    );
  }
  const named = holders
    .map((task) => `${distinctAddress(task, everyone)} (${task.record.slug})`)
    .sort()
    .join(', ');
  return new WardError(`${lead} — ${typed} is held by ${named}; pass the one you mean`);
}
