// What a person at a terminal reads after `ward session attach` (and so `wsa`)
// on a Rex-hosted run (design/0132-rex-host-attach-and-observe/): the reason
// nothing was brought forward is said, not left to `--json` readers, and the
// app is named once, by its label when it has one.
import { expect, test } from 'bun:test';
import { type ShownLines, shownLines } from '../../src/cli/located.ts';
import type { ShowResult } from '../../src/host/host.ts';

const PLACE = "session 'ws-f1-alpha', tab 'f1t2 fix'";

test.each<[string, Extract<ShowResult, { outcome: 'shown' | 'not-shown' }>, ShownLines]>([
  [
    'an unlabelled app that showed it is "the Rex app", said once',
    { outcome: 'shown', where: whereabouts(), client: 'Rex' },
    { said: `brought session s-1 to the front in the Rex app: ${PLACE}` },
  ],
  [
    'a labelled app that showed it is named by its label',
    { outcome: 'shown', where: whereabouts(), client: 'laptop' },
    { said: `brought session s-1 to the front in the Rex app 'laptop': ${PLACE}` },
  ],
  [
    'a refusal says where, then the app’s reason, then what to turn on and where',
    {
      outcome: 'not-shown',
      where: whereabouts(),
      why: 'refused',
      reason:
        'the Rex app did not show it, saying: Rex.app is not accepting actions. Turn on Remote ' +
        'Control in its Settings under General.',
    },
    {
      said: `session s-1 runs in Rex: ${PLACE}`,
      nothing:
        'nothing was brought to the front: the Rex app did not show it, saying: Rex.app is not ' +
        'accepting actions. Turn on Remote Control in its Settings under General.',
      hint:
        'choose that session and tab in the app yourself; Ward can bring tabs forward only while ' +
        'the app has Remote Control on (its Settings, General) and a window open',
    },
  ],
  [
    'no app connected says so, and where to open one',
    {
      outcome: 'not-shown',
      where: { ...whereabouts(), server: 'unix:/r.sock' },
      why: 'no-app',
      reason: 'no Rex app is connected to the server',
    },
    {
      said: `session s-1 runs in Rex: ${PLACE} on server unix:/r.sock`,
      nothing: 'nothing was brought to the front: no Rex app is connected to the server',
      hint:
        "open the Rex app on this machine, or one connected to this machine's Rex server, and " +
        'choose that session and tab',
    },
  ],
])('%s', (_, shown, expected) => {
  expect(shownLines('s-1', shown)).toEqual(expected);
});

// -- below the cases --------------------------------------------------------------

function whereabouts() {
  return {
    group: 'ws-f1-alpha',
    groupId: 'session:S',
    tab: 'f1t2 fix',
    tabId: 'window:W',
    window: 'block:B1',
  };
}
