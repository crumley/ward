// What `ward session attach` says of a run joined from an app
// (design/0132-rex-host-attach-and-observe/), as plain lines: whether its tab
// was brought to the front, where it is either way, and — when nothing was —
// the reason and what the person can do. Kept apart from the printing so the
// words a person at a terminal reads (`wsa` among them) are testable without
// a Rex app, which no private server has.
import type { ShowResult, Whereabouts } from '../host/host.ts';
import { theRexApp } from '../host/rex.ts';

type Shown = Extract<ShowResult, { outcome: 'shown' | 'not-shown' }>;

/** The lines for one show: `said`, then (when nothing was shown) `nothing` and `hint`. */
export interface ShownLines {
  readonly said: string;
  readonly nothing?: string;
  readonly hint?: string;
}

/**
 * The refusal's hint is Ward's own, true of any refusal: Rex's guide says an
 * app performs actions only with Remote Control on and a window open, and the
 * app's words (in the reason) say which it was. Ward does not read them,
 * since they are prose, not a code.
 */
const HINT: Record<Extract<Shown, { outcome: 'not-shown' }>['why'], string> = {
  'no-app':
    "open the Rex app on this machine, or one connected to this machine's Rex server, and " +
    'choose that session and tab',
  'several-apps':
    'choose it in the Rex app you are using, or run this again from a tab that app shows',
  refused:
    'choose that session and tab in the app yourself; Ward can bring tabs forward only while ' +
    'the app has Remote Control on (its Settings, General) and a window open',
};

/** `id` arrives as it is to be printed (the CLI bolds it). */
export function shownLines(id: string, shown: Shown): ShownLines {
  const where = describeWhereabouts(shown.where);
  if (shown.outcome === 'shown') {
    return { said: `brought session ${id} to the front in ${theRexApp(shown.client)}: ${where}` };
  }
  return {
    said: `session ${id} runs in Rex: ${where}`,
    nothing: `nothing was brought to the front: ${shown.reason}`,
    hint: HINT[shown.why],
  };
}

/** `session 'ws-f1-alpha', tab 'f1t2 fix' (on server unix:…)` — where a human finds a Rex run. */
export function describeWhereabouts(where: Whereabouts): string {
  const server = where.server === undefined ? '' : ` on server ${where.server}`;
  return `session '${where.group}', tab '${where.tab}'${server}`;
}
