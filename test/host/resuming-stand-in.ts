// A stand-in for Claude Code that Rex brings back after its server restarts
// (design/0131-rex-host-restore-and-reboot/), compiled by the live tests into a
// binary named `claude` (`bun build --compile`): Rex trusts a resume record
// only from a process that IS the program its rule names, so a shell script
// (whose process is the shell) is never resumed (measured on Rex 1.0.1).
//
// It logs each start (`<pid> <WARD_AGENT>: <argv>`) to `starts.log` beside its
// own binary (the server's environment, which every run inherits, is the
// fixture's own); reports `claude --resume ID` with OSC 7577
// when its terminal gave it a token, unless a file `quiet` stands in that
// directory (so a test can place a run Rex brings back as a shell); reports
// idle with OSC 7501; draws Claude Code's input line between two rules; and
// exits 0 on `/exit`. No harness, network or credential is involved.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const log = dirname(process.execPath);
let conversation = '';
for (let i = 0; i < args.length - 1; i++) {
  if (args[i] === '--session-id' || args[i] === '--resume') conversation = args[i + 1] ?? '';
}
appendFileSync(
  join(log, 'starts.log'),
  `${process.pid} ${process.env.WARD_AGENT ?? ''}: ${args.join(' ')}\n`,
);

const token = process.env.OSC7577_TOKEN;
if (token !== undefined && token !== '' && conversation !== '' && !existsSync(join(log, 'quiet'))) {
  const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');
  const body = [
    `pid=${process.pid}`,
    `time=${Math.floor(Date.now() / 1000)}`,
    `argv=${['claude', '--resume', conversation].map(b64).join(',')}`,
    `cwd=${b64(process.cwd())}`,
  ].join(':');
  const mac = createHash('sha256').update(`${body}:${token}`, 'utf8').digest('hex');
  process.stdout.write(`\x1b]7577;${body}:mac=${mac}\x1b\\`);
}

const rule = '─'.repeat(40);
const draw = () =>
  process.stdout.write(
    '\x1b]7501;state=idle:app=stand-in\x1b\\' +
      `\x1b[2J\x1b[H${rule}\n❯ \n${rule}\n  stub status\n\x1b[2;3H`,
  );
draw();
for await (const line of console) {
  if (line.startsWith('/exit')) process.exit(0);
  appendFileSync(join(log, 'typed.log'), `${process.pid}: ${line}\n`);
  draw();
}
