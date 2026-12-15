// The host seam, narrowed (design/0122-rex-host-seam-narrowed/): which hosts
// answer the full seam, which optional capabilities each carries, and how a
// caller that needs a capability the host lacks is told so by name. Every
// stand-in is a real host's object with members taken away, so nothing here
// is a stub that answers for a host.
import { expect, test } from 'bun:test';
import { hostForKind } from '../../src/agent/host.ts';
import {
  FULL_HOST_KINDS,
  fullHost,
  HOST_KINDS,
  joining,
  lacks,
  type PlacementHost,
  relaunching,
  remedy,
  type SessionHost,
} from '../../src/host/host.ts';
import { DEFAULT_DETACHED_KIND, hostFor } from '../../src/host/index.ts';
import { rexHost } from '../../src/host/rex.ts';
import { CALLER_VARIABLES, tmuxHost } from '../../src/host/tmux.ts';
import { hostedKindSchema } from '../../src/store/types.ts';
import { fakeHost } from '../agent/fake-host.ts';

const tmux = tmuxHost({ WARD_TMUX_SOCKET: 'seam' });
const rex = rexHost({});

test.each<[string, PlacementHost, boolean, boolean, boolean]>([
  ['tmux answers the whole seam, every capability included', tmux, true, true, true],
  ['rex places only: no full host, so no capability of one', rex, false, false, false],
  ['a full host that keeps no window for a relaunch', without(tmux, 'hold'), true, false, true],
  ['a full host no terminal can join', without(tmux, 'enter'), true, true, false],
  [
    'a host missing a member every full host has is placement only',
    without(tmux, 'lead'),
    false,
    false,
    false,
  ],
])('%s', (_, host, full, relaunches, joins) => {
  expect(fullHost(host) !== undefined).toBe(full);
  expect(relaunching(host) !== undefined).toBe(relaunches);
  expect(joining(host) !== undefined).toBe(joins);
});

test('the default detached host is a full host, and a kind a record can name', () => {
  const host = hostFor(DEFAULT_DETACHED_KIND, {});
  expect(fullHost(host)).toBeDefined();
  expect(FULL_HOST_KINDS).toContain(DEFAULT_DETACHED_KIND);
  expect(hostedKindSchema.options).toContain(DEFAULT_DETACHED_KIND);
});

test('every host is one a launch event can name (design 0124), and only the full ones are full', () => {
  expect([...HOST_KINDS]).toEqual([...hostedKindSchema.options]);
  for (const kind of HOST_KINDS) {
    const full = (FULL_HOST_KINDS as readonly string[]).includes(kind);
    expect(fullHost(kind === 'rex' ? rex : tmux) !== undefined).toBe(full);
  }
});

test('a host handed in for one kind is never asked about another kind’s run', () => {
  const given = fakeHost();
  expect(hostForKind(given.kind, given, {})).toBe(given);
  expect(hostForKind('rex', given, {}).kind).toBe('rex');
});

test('a remedy is the host’s own command where it has one', () => {
  expect(remedy(tmux, 'endGroupCommand', 'g')).toBe(tmux.endGroupCommand('g'));
  expect(remedy(tmux, 'unlinkCommand', '@4', 'g')).toBe(tmux.unlinkCommand('@4', 'g'));
  expect(remedy(tmux, 'forgetEnvCommand', 'X')).toBe(tmux.forgetEnvCommand('X'));
});

test.each(['endGroupCommand', 'unlinkCommand', 'forgetEnvCommand'] as const)(
  'a host with no %s says so by name, and quotes no command',
  (command) => {
    const host = without(tmux, command) as SessionHost;
    const said = remedy(host, command, 'a', 'b');
    expect(said).toContain(`${host.kind} has no`);
    expect(said).not.toContain(tmux[command]('a', 'b'));
  },
);

test.each<['relaunching' | 'joining', string]>([
  ['relaunching', 'hold and relaunch a window'],
  ['joining', 'join a terminal to a window'],
])('a refusal names the host and what it cannot do: %s', (capability, what) => {
  expect(lacks(rex, capability)).toBe(`rex cannot ${what}`);
});

test('tmux places a caller by the variables it names, and by no others', () => {
  expect(tmux.callerVariables).toEqual(CALLER_VARIABLES);
  // Without them, no caller stands in a tmux window, whatever else it carries.
  expect(tmux.callerWindow({ HOME: '/h', REX_BLOCK: 'b' })).toBeUndefined();
});

/** A copy of `host` with one member taken away — what a host that lacks it is. */
function without(host: PlacementHost, member: string): PlacementHost {
  const copy: Record<string, unknown> = { ...host };
  delete copy[member];
  return copy as unknown as PlacementHost;
}
