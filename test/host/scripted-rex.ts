// A scripted Rex (design/0118-rex-host-first-slice/, after
// design/0073-scripted-tmux-runner/): the runner `rexHost()` is handed in
// place of the real program, and the transcripts it plays back. A transcript
// is what one SCENARIO (rex-scenarios.ts) sent a real Rex server and what it
// answered, recorded on a private server and normalized so it reads the same
// on any machine and any run. It is kept honest from both ends:
//
// - the fast tier (rex-scripted.test.ts) runs each scenario against its
//   transcript: Ward must send exactly the recorded argv, in order, and the
//   scenario's assertions must hold over the recorded answers;
// - the live tier (rex-conformance-live.test.ts), where Rex is installed, runs
//   the same scenario against a private server and requires the fresh
//   recording to equal the committed one.
//
// Unlike tmux's, a Rex answer is a JSON document carrying far more than the
// host reads — the account name, the server's home directory, layout geometry,
// revision counters — so each answer is PROJECTED to the fields the host reads
// before it is normalized. The transcript is therefore exactly the contract
// Ward depends on: a Rex release that changes one of those fields fails the
// live tier, and one that changes anything else does not. Each transcript says
// which Rex it was recorded on (`recordedWith`), which is never compared.
//
// `WARD_RECORD_REX=1` on the live tier writes the transcripts instead.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RexReply, RexRunner } from '../../src/host/rex.ts';

/** One exchange with Rex: a call the host made, and its answer. */
export interface Step {
  readonly argv: readonly string[];
  readonly exit: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface Transcript {
  readonly scenario: string;
  /** The Rex it was recorded on — `rex 1.0.1 (api 31)` — for a human; never compared. */
  readonly recordedWith: string;
  readonly steps: readonly Step[];
}

/** What the scratch directory reads as in a transcript. */
export const SCRATCH = '<scratch>';
/** What the directory holding the servers' sockets reads as in a transcript. */
export const SOCKETS = '<sockets>';

const DIR = join(import.meta.dir, 'transcripts', 'rex');

export function transcriptNames(): string[] {
  return readdirSync(DIR)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .sort();
}

export function readTranscript(scenario: string): Transcript {
  return JSON.parse(readFileSync(join(DIR, `${scenario}.json`), 'utf8')) as Transcript;
}

export function writeTranscript(transcript: Transcript): void {
  writeFileSync(
    join(DIR, `${transcript.scenario}.json`),
    `${JSON.stringify(transcript, null, 2)}\n`,
  );
}

// -- projection: the fields the host reads, nothing else ----------------------

type Json = Record<string, unknown>;

function pick(value: unknown, keys: readonly string[]): Json | null {
  if (typeof value !== 'object' || value === null) return null;
  const out: Json = {};
  for (const key of keys) {
    if (key in (value as Json)) out[key] = (value as Json)[key];
  }
  return out;
}

const PROCESS_KEYS = ['pid', 'name'] as const;

/** The answer to `argv`, cut down to what `rexHost` reads from it. */
export function project(argv: readonly string[], stdout: string): string {
  if (stdout.trim() === '') return stdout;
  let raw: Json;
  try {
    raw = JSON.parse(stdout) as Json;
  } catch {
    return stdout;
  }
  const [verb, sub] = argv;
  let kept: unknown = raw;
  if (verb === 'whoami') {
    kept = pick(raw, ['host_id', 'instance_id', 'rex_version', 'api_revision']);
  } else if (verb === 'ls') {
    kept = {
      sessions: ((raw.sessions as Json[] | undefined) ?? []).map((session) =>
        pick(session, ['session_id', 'label']),
      ),
    };
  } else if (verb === 'block' && sub === 'inspect') {
    kept = { session_id: raw.session_id, block: pick(raw.block, ['window_id']) };
  } else if (verb === 'new') {
    kept = {
      session_id: raw.session_id,
      initial_windows: ((raw.initial_windows as Json[] | undefined) ?? []).map((w) =>
        pick(w, ['window_id', 'block_ids']),
      ),
    };
  } else if (verb === 'window' && sub === 'new') kept = pick(raw, ['window_id', 'block_ids']);
  else if (verb === 'window' && sub === 'ls') {
    kept = {
      session_id: raw.session_id,
      label: raw.label,
      windows: ((raw.windows as Json[] | undefined) ?? []).map((w) => ({
        ...pick(w, ['window_id', 'label']),
        layers: ((w.layers as Json[] | undefined) ?? []).map((layer) => ({
          blocks: ((layer.blocks as Json[] | undefined) ?? []).map((block) =>
            pick(block, ['block_id']),
          ),
        })),
      })),
    };
  } else if (verb === 'client' && sub === 'ls') {
    kept = {
      clients: ((raw.clients as Json[] | undefined) ?? []).map((client) => ({
        ...pick(client, ['client_id', 'label']),
        info: pick(client.info, ['kind', 'name']),
      })),
    };
  } else if (verb === 'session' && sub === 'inspect') {
    kept = pick(raw, ['active_window_id']);
  } else if (verb === 'block' && argv.at(-1) === 'size') {
    kept = pick(raw, ['rows']);
  } else if (verb === 'block' && argv.at(-1) === 'process') {
    kept = {
      last_exit: raw.last_exit ?? null,
      child: pick(raw.child, PROCESS_KEYS),
      foreground: pick(raw.foreground, PROCESS_KEYS),
    };
  } else if (verb === 'block' && argv.at(-1) === 'program_status') {
    kept = {
      records: ((raw.records as Json[] | undefined) ?? []).map((record) => ({
        ...pick(record, ['id', 'state', 'kind', 'updated_at']),
        owner: pick(record.owner, PROCESS_KEYS),
      })),
    };
  }
  return `${JSON.stringify(kept)}\n`;
}

// -- normalization ------------------------------------------------------------

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * A normalizer for one transcript: Rex's ids, pids and times are replaced by
 * stable names in the order they first appear, and the scratch directory and
 * the sockets' directory by placeholders — across argv and answers alike, so an
 * id Rex handed back reads the same where Ward sends it again.
 */
export function normalizer(paths: {
  readonly scratch: string;
  readonly sockets: string;
}): (text: string) => string {
  const names = new Map<string, string>();
  const counts = new Map<string, number>();
  const named = (kind: string, raw: string) => {
    const key = `${kind}\u0000${raw}`;
    let name = names.get(key);
    if (name === undefined) {
      const n = (counts.get(kind) ?? 0) + 1;
      counts.set(kind, n);
      name = `${kind}${n}`;
      names.set(key, name);
    }
    return name;
  };
  return (text) =>
    text
      .split(paths.scratch)
      .join(SCRATCH)
      .split(paths.sockets)
      .join(SOCKETS)
      .replace(new RegExp(`\\b(session|window|block|layer):(${UUID})`, 'g'), (_, kind, id) => {
        return `${kind}:${named(kind.toUpperCase(), id)}`;
      })
      .replace(new RegExp(UUID, 'g'), (id) => named('ID', id))
      .replace(/"pid":(\d+)/g, (_, pid) => `"pid":"${named('PID', pid)}"`)
      .replace(/"updated_at":"[^"]*"/g, '"updated_at":"<time>"')
      .replace(/"rex_version":"[^"]*"/g, '"rex_version":"<version>"');
}

/**
 * A pid as the host reads it after normalization: a transcript writes
 * `"pid":"PID1"`, which no longer parses as a number, so playback hands the
 * host the name's number instead — consistent within a transcript, which is
 * all the host compares.
 */
export function denormalizePids(stdout: string): string {
  return stdout.replace(/"pid":"PID(\d+)"/g, (_, n) => `"pid":${1000 + Number(n)}`);
}

// -- the two runners ------------------------------------------------------------

/**
 * A real runner, recorded: each call is projected and normalized as it is
 * answered, into `steps` — shared when two runners make one conversation.
 */
export function recordingRunner(
  real: RexRunner,
  normalize: (text: string) => string,
  steps: Step[] = [],
): { runner: RexRunner; steps: Step[] } {
  return {
    steps,
    runner: {
      run(argv) {
        const reply = real.run(argv);
        steps.push({
          argv: argv.map(normalize),
          exit: reply.exitCode,
          stdout: normalize(project(argv, reply.stdout)),
          stderr: normalize(reply.stderr),
        });
        return reply;
      },
    },
  };
}

/** Plays back a transcript; a call that strays from it throws, naming the step. */
export function playbackRunner(
  transcript: Transcript,
): RexRunner & { readonly left: () => number } {
  let at = 0;
  return {
    left: () => transcript.steps.length - at,
    run(argv): RexReply {
      const step = transcript.steps[at];
      if (step === undefined) {
        throw new Error(
          `${transcript.scenario}: the host made a call past the end of its transcript: ` +
            JSON.stringify(argv),
        );
      }
      if (JSON.stringify(argv) !== JSON.stringify(step.argv)) {
        throw new Error(
          `${transcript.scenario}: step ${at + 1} expected ${JSON.stringify(step.argv)}, ` +
            `the host sent ${JSON.stringify(argv)}`,
        );
      }
      at += 1;
      return {
        exitCode: step.exit,
        stdout: denormalizePids(step.stdout),
        stderr: step.stderr,
        timedOut: false,
      };
    },
  };
}
