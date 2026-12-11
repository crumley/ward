// The Rex transcripts against a REAL Rex server (design/0118-rex-host-first-slice/):
// every scenario of rex-scenarios.ts runs on a private server this file starts
// and stops, its assertions checked against what Rex really does, and what it
// sent and was answered is recorded — then required to equal the committed
// transcript the fast tier (rex-scripted.test.ts) plays back. Re-record with
//
//   WARD_RECORD_REX=1 bun test test/host/rex-conformance-live.test.ts
//
// and read the diff. Where `rex` is not installed (CI) the file skips itself:
// the transcripts are then the whole of what is proved.
//
// The server is never the machine's own. It is started with
// `rex server run --listen unix://… --state-dir … --config <empty>` from an
// environment of four fixed variables, every call names it with `-S` and
// `--autostart=false`, and it is stopped and its directory removed after.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rexHost } from '../../src/host/rex.ts';
import { makeTempDir, removeDir } from '../helpers.ts';
import { type PrivateRex, REX, startPrivateRex } from './private-rex.ts';
import { type RexStage, SCENARIOS, STAND_IN } from './rex-scenarios.ts';
import { normalizer, readTranscript, recordingRunner, writeTranscript } from './scripted-rex.ts';

setDefaultTimeout(60_000);

if (REX === null) {
  console.warn('test/host/rex-conformance-live.test.ts: rex is not installed — skipped');
}
const RECORD = process.env.WARD_RECORD_REX === '1';

let server: PrivateRex | undefined;

beforeAll(async () => {
  if (REX !== null) server = await startPrivateRex();
});

afterAll(async () => {
  await server?.stop();
});

describe.skipIf(REX === null)('the Rex transcripts agree with a real Rex server', () => {
  test.each(SCENARIOS.map((scenario) => [scenario.name, scenario] as const))(
    '%s',
    (name, scenario) => {
      if (server === undefined) throw new Error('no private Rex server');
      const { dir: sockets, version: recordedWith } = server;
      const scratch = makeTempDir();
      const state = makeTempDir();
      try {
        writeFileSync(join(scratch, 'stand-in.sh'), STAND_IN);
        chmodSync(join(scratch, 'stand-in.sh'), 0o755);
        const normalize = normalizer({ scratch, sockets });
        const real = server.runner();
        const recorded = recordingRunner(real, normalize);
        // One stream: the two hosts' calls interleave in the order they were made.
        const absent = recordingRunner(
          server.runner(`unix://${sockets}/none.sock`),
          normalize,
          recorded.steps,
        );
        const stage: RexStage = {
          live: true,
          scratch,
          host: () => rexHost({}, { runner: recorded.runner, stateDir: state }),
          hostWithoutServer: () => rexHost({}, { runner: absent.runner, stateDir: state }),
          cue(run, what, content = '') {
            const dir = join(scratch, `cue-${run}`);
            mkdirSync(dir, { recursive: true });
            writeFileSync(join(dir, what), content);
          },
          waitFor(what, _run, session, done) {
            const block = blockOf(state, session);
            const read = {
              program: () => real.run(['block', 'call', '-b', block, 'program_status']).stdout,
              process: () => real.run(['block', 'call', '-b', block, 'process']).stdout,
            };
            for (let tries = 0; tries < 100; tries++) {
              if (done(read)) return;
              Bun.sleepSync(50);
            }
            throw new Error(`${name}: waited for ${what} and it did not happen`);
          },
        };
        scenario.run(stage);
        const fresh = { scenario: name, recordedWith, steps: recorded.steps };
        if (RECORD) {
          writeTranscript(fresh);
          return;
        }
        const committed = readTranscript(name);
        expect(fresh.steps).toEqual([...committed.steps]);
      } finally {
        removeDir(scratch);
        removeDir(state);
      }
    },
  );
});

/** The block a session's run was placed in, read from the binding the host wrote. */
function blockOf(state: string, session: string): string {
  const dir = join(state, 'rex', 'runs', encodeURIComponent(session));
  const [file] = readdirSync(dir);
  if (file === undefined) throw new Error(`no binding for ${session}`);
  return (JSON.parse(readFileSync(join(dir, file), 'utf8')) as { block: string }).block;
}
