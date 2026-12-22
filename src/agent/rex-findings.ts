// Doctor's look at Rex (design/0125-rex-host-real-workspace/): what a person
// who switched a machine to `agent.host: rex` meets first — which host this
// machine places runs in, whether the Rex server answers and is new enough,
// what Ward cannot yet do with a Rex-hosted run — and then the record joined
// against what Rex holds: every open Rex-hosted session and where its run
// stands, every window in this workspace's Rex groups that no open record
// explains, each with the command that would end it. As for tmux
// (src/agent/host-findings.ts), hygiene REPORTS and never ends anything.
//
// Rex windows carry no tags, so the record is the tag
// (design/0124-rex-host-in-the-record/): a window is explained when it holds
// the block the latest launch of an open Rex-hosted session binds.
import type { PlacementHost, Survey, SurveyedWindow } from '../host/host.ts';
import { MINIMUM_API_REVISION } from '../host/rex.ts';
import type { RexBinding } from '../store/types.ts';
import type { Finding } from '../workspace/doctor.ts';
import { type OpenSessionListing, readAllSessions } from '../workspace/sessions.ts';
import {
  describeExit,
  hostedBy,
  hostOf,
  type LiveState,
  latestLaunch,
  liveStateOf,
} from './host.ts';
import { floorIdentities, readNaming } from './naming.ts';
import type { AgentHost, Resolved } from './settings.ts';

type Env = Record<string, string | undefined>;

const CAPABILITY = 'session host';
const LIMITS = 'rex hosting';
const WINDOWS = 'rex windows';

/**
 * What Ward cannot yet do with a run Rex holds, each refused by name where it
 * is asked (design/0122-rex-host-seam-narrowed/). Attach and observe left the
 * list with design/0132-rex-host-attach-and-observe/: attach brings the run's
 * tab forward in the Rex app, and observe prints its screen.
 */
export const REX_NOT_YET =
  'a restart from inside the run itself (restart it from another terminal), hand-off lines ' +
  'typed into a run, and session move';

/**
 * Every Rex finding for one workspace — none at all on a machine that neither
 * places runs in Rex nor holds an open record of one, so a tmux machine's
 * doctor reads as it did. `workspace` is the workspace's id, undefined when
 * the record carries none yet (nothing can have been placed).
 */
export async function rexFindings(
  root: string,
  workspace: string | undefined,
  configured: Resolved<AgentHost>,
  env: Env = process.env,
  given?: PlacementHost,
): Promise<Finding[]> {
  const sessions = await readAllSessions(root);
  const hosted = sessions.filter(
    ({ record }) => record.state === 'open' && hostedBy(record) === 'rex',
  );
  const wanted = configured.provenance !== 'absent' && configured.value === 'rex';
  if (!wanted && hosted.length === 0) return [];
  const host = given ?? hostOf('rex', env);
  const where =
    env.WARD_REX_SERVER === undefined || env.WARD_REX_SERVER === ''
      ? "Rex's default server"
      : `the server at ${env.WARD_REX_SERVER} (WARD_REX_SERVER)`;
  const check = host.check();
  const findings: Finding[] = [];
  if (!check.usable) {
    // A program found nowhere, or one that never answered, says nothing of the
    // server: the sentence names what Ward could not do, then why.
    const problem = check.runsUnknown
      ? `Ward cannot ask ${where} anything: ${check.reason}`
      : `${where} is not usable: ${check.reason}`;
    findings.push({
      check: CAPABILITY,
      severity: 'warn',
      message: wanted
        ? `this machine places detached runs in rex (agent.host, ${configured.provenance}), and ` +
          `${problem}. Every launch runs in the foreground ` +
          'instead and ends with its terminal'
        : `${hosted.length} open session${hosted.length === 1 ? ' runs' : 's run'} in rex, and ` +
          `${problem} — where they stand cannot be read here`,
    });
    findings.push(limits());
    return findings;
  }
  findings.push({
    check: CAPABILITY,
    severity: 'ok',
    message:
      (wanted
        ? `this machine places detached runs in rex (agent.host, ${configured.provenance}): `
        : 'agent.host is not rex here, and open sessions run in rex: ') +
      `${check.version} on ${where}, at or above the API revision Ward needs ` +
      `(${MINIMUM_API_REVISION})${check.program === undefined ? '' : `, run as ${check.program}`}; ` +
      'Ward never starts a Rex server',
  });
  findings.push(limits());
  if (workspace === undefined) return findings;
  findings.push(...(await windowFindings(root, workspace, sessions, hosted, host, env)));
  return findings;
}

function limits(): Finding {
  return {
    check: LIMITS,
    severity: 'info',
    message: `not yet on rex: ${REX_NOT_YET} — each refuses a Rex-hosted run and says so`,
  };
}

async function windowFindings(
  root: string,
  workspace: string,
  sessions: readonly OpenSessionListing[],
  hosted: readonly OpenSessionListing[],
  host: PlacementHost,
  env: Env,
): Promise<Finding[]> {
  // The block each open Rex-hosted session's latest launch binds.
  const current = new Map<string, OpenSessionListing>();
  for (const listing of hosted) {
    const block = latestLaunch(listing.record)?.binding?.block;
    if (block !== undefined) current.set(block, listing);
  }
  const bound = boundBlocks(sessions);
  const survey: Survey =
    host.survey === undefined
      ? { outcome: 'unknown', reason: `${host.kind} cannot list its windows` }
      : host.survey({
          workspace,
          blocks: hosted
            .map(({ record }) => latestLaunch(record)?.binding)
            .filter((binding): binding is RexBinding => binding !== undefined),
          names: await groupNames(root, sessions),
        });
  const findings: Finding[] = [];
  const byBlock = new Map<string, SurveyedWindow>();
  if (survey.outcome === 'unknown') {
    findings.push({
      check: WINDOWS,
      severity: 'warn',
      message:
        `could not determine what Rex holds for this workspace (${survey.reason}) — stray ` +
        'windows are unchecked; this is not a clean bill',
    });
  } else {
    for (const window of survey.windows) {
      for (const block of window.blocks) byBlock.set(block, window);
      if (window.blocks.some((block) => current.has(block))) continue;
      const why = window.blocks
        .map((block) => bound.get(block))
        .find((reason) => reason !== undefined);
      findings.push({
        check: WINDOWS,
        severity: 'warn',
        message:
          `stray window ${window.window} ('${window.label}') in ${window.group} — ` +
          `${why ?? 'no record binds it (made by hand, or by another Ward)'}, and no open ` +
          `record explains it. Look at it in the Rex app; if nothing in it matters, end it: ` +
          window.closeCommand,
      });
    }
  }

  const said: string[] = [];
  for (const listing of hosted) {
    const id = listing.record.id;
    let live: LiveState | undefined;
    try {
      live = await liveStateOf(root, listing, env, host);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      live = { kind: 'rex', state: 'unknown', floor: 0, reason, strangers: [] };
    }
    if (live === undefined) continue;
    const window = live.window === undefined ? undefined : byBlock.get(live.window);
    const end = window === undefined ? '' : `; to end that window: ${window.closeCommand}`;
    said.push(`${id} (${glance(live)})`);
    if (live.state === 'unknown') {
      findings.push({
        check: WINDOWS,
        severity: 'warn',
        message: `could not determine where session ${id}'s run stands in rex (${live.reason})`,
      });
    } else if (live.restored === 'run') {
      // A restored run not yet adopted (design/0131-rex-host-restore-and-reboot/):
      // the record has not yet learned of it, and a read never writes.
      findings.push({
        check: WINDOWS,
        severity: 'info',
        message:
          `rex restarted since session ${id} was placed, and brought its conversation back in ` +
          'the same window by itself; the record does not say so yet — record it as the ' +
          `session's run, starting nothing: ward session resume ${id}`,
      });
    } else if (live.restored === 'foreign') {
      // A foreign program in one of Ward's windows: not the session's run, so
      // never ended by Ward; the session's run is started elsewhere.
      findings.push({
        check: WINDOWS,
        severity: 'warn',
        message:
          `a program that is not session ${id}'s run is running in its rex window ` +
          `${window?.window ?? live.window ?? '?'} (rex restarted, and something was started in ` +
          `the shell it left there) — Ward ends nothing in it. Look at it in the Rex app; if ` +
          `nothing in it matters, ${window === undefined ? 'close it there' : `end it: ${window.closeCommand}`}; ` +
          `start the session again: ward session resume ${id} --detach`,
      });
    } else if (live.state === 'gone') {
      const shell = live.restored === 'shell';
      findings.push({
        check: WINDOWS,
        severity: 'info',
        message: shell
          ? `session ${id} is not running: rex restarted and left an idle shell where the run ` +
            `was — start it again (which closes that shell): ward session resume ${id} --detach; ` +
            `if it is done, close it (which closes the shell too): ward session close ${id}`
          : `session ${id} is not running (no rex run) — start it again: ` +
            `ward session resume ${id} --detach; if it is done, close it: ward session close ${id}` +
            end,
      });
    } else if (live.state === 'exited') {
      findings.push({
        check: WINDOWS,
        severity: 'info',
        message:
          `session ${id}'s run ${describeExit(live)}, its window kept to show how — start it ` +
          `again (which clears the window): ward session resume ${id} --detach; if it is done, ` +
          `close it: ward session close ${id}`,
      });
    }
  }
  if (hosted.length > 0) {
    findings.push({
      check: WINDOWS,
      severity: 'ok',
      message: `${hosted.length} open session${hosted.length === 1 ? '' : 's'} in rex: ${said.join(', ')}`,
    });
  } else if (findings.length === 0 && survey.outcome === 'answered') {
    findings.push({
      check: WINDOWS,
      severity: 'ok',
      message: `no open session runs in rex, and no Rex window of this workspace is standing`,
    });
  }
  return findings;
}

/**
 * Why a block some record binds is not an open session's run now: its
 * session is closed, or it held an earlier run of an open one.
 */
function boundBlocks(sessions: readonly OpenSessionListing[]): Map<string, string> {
  const why = new Map<string, string>();
  for (const { record } of sessions) {
    const latest = latestLaunch(record);
    for (const event of record.events ?? []) {
      const block = event.binding?.block;
      if (block === undefined) continue;
      if (record.state !== 'open') why.set(block, `it held session ${record.id}, which is closed`);
      else if (event !== latest) why.set(block, `it held an earlier run of session ${record.id}`);
    }
  }
  return why;
}

/** What the workspace names each of its floors' groups — empty when the records cannot say. */
async function groupNames(
  root: string,
  sessions: readonly OpenSessionListing[],
): Promise<string[]> {
  try {
    const naming = await readNaming(root, sessions);
    return [...(await floorIdentities(root)).keys()].map((floor) => naming.group(floor).name);
  } catch {
    return [];
  }
}

/** A session's run in a few words, for the summary line. */
function glance(live: LiveState): string {
  if (live.state === 'live') {
    const back = live.restored === 'run' ? ', brought back by rex, not yet adopted' : '';
    const program = live.program;
    if (program === undefined || program.outcome === 'unreported') return `running${back}`;
    return `${program.state}${program.blockedOn === undefined ? '' : ` on ${program.blockedOn}`}${back}`;
  }
  if (live.state === 'exited') return describeExit(live);
  if (live.state === 'gone') return 'not running';
  return 'could not determine';
}
