// The fish shell layer (design/0025-fish-shell-layer/): `ward shell init
// fish` emits the shorthands — `wrr`, `wrcd`, `wwcd`, `wws`, and the session
// set `wsa`, `wso`, `wsr`, `wsc`, `ws`, and `we` — that work from any directory, `ward shell candidates KIND` is the feed they pick from, and
// `ward repo path` grew the shorthand ladder they lean on. The layer runs
// inside the human's shell, so the bar is the same as completion's: never
// hang, never prompt, never fail cryptically, and never be counted as usage.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCli } from '../../src/cli/in-process.ts';
import { verbPath } from '../../src/cli/telemetry.ts';
import { addRepository } from '../../src/workspace/repos.ts';
import { defaultWorkspaceSessionPurpose, readSessions } from '../../src/workspace/sessions.ts';
import { applyGitTestEnv, type CliResult, makeTempDir, NO_GH, removeDir } from '../helpers.ts';
import { preparedRemote, preparedWorkspace } from '../prepared.ts';

// -- the emitted script ----------------------------------------------------

test('`ward shell init fish` emits the shorthands, the picker seam, and their completions', async () => {
  const result = await ward(['shell', 'init', 'fish'], alpha);
  expect(result.exitCode).toBe(0);
  const script = result.stdout;

  // The set, as functions — all but wrr must run logic, not expand.
  for (const name of ['wrr', 'wrcd', 'wwcd', 'wws', 'wsa', 'wso', 'wsr', 'wsc', 'ws', 'we']) {
    expect(script).toContain(`function ${name} `);
  }
  // Thin plumbing: every shorthand ends in a real `ward` invocation.
  expect(script).toContain('command ward repo refresh $argv');
  expect(script).toContain('command ward repo path $name');
  expect(script).toContain('command ward workspace path $name');
  expect(script).toContain('command ward session open $argv');
  expect(script).toContain('command ward session attach $id');
  expect(script).toContain('command ward session observe $argv');
  expect(script).toContain('command ward session resume $argv');
  expect(script).toContain('command ward session close $argv');
  // One answer to "which workspace?": wwcd and wws both ask the shared helper,
  // and the helper sits above them (design/0034-workspace-session-shorthand/).
  expect(script.split('__ward_workspace_root').length - 1).toBe(3); // defined once, called twice
  expect(script.indexOf('function wwcd')).toBeGreaterThan(
    script.indexOf('function __ward_workspace_root'),
  );

  // fzf is named on exactly two lines of running code — the presence probe
  // and the invocation — so swapping the picker is a two-function edit
  // (tool modularity). Everything else that says "fzf" is a comment.
  const running = script
    .split('\n')
    .filter((line) => line.includes('fzf') && !line.trimStart().startsWith('#'));
  const invocations = running.filter((line) => /^\s*command (-q )?fzf\b/.test(line));
  expect(invocations.length).toBe(2);
  // And both sit above the shorthands: the seam is a prologue, not a habit.
  expect(script.indexOf('function wrr')).toBeGreaterThan(script.lastIndexOf('command fzf'));

  // Completion for the new names — wrr by wrapping the command it forwards
  // to (never a second description of ward's tree), the two cd verbs by
  // calling back into the candidate feed.
  expect(script).toContain("complete -c wrr -w 'ward repo refresh'");
  expect(script).toContain("complete -c wrcd -f -a '(ward shell candidates repos)'");
  expect(script).toContain("complete -c wwcd -f -a '(ward shell candidates workspaces)'");
  expect(script).toContain("complete -c wws -f -a '(ward shell candidates workspaces)'");
  // The session set takes an id that is exactly its verb's, so each wraps.
  for (const [name, verb] of [
    ['wsa', 'attach'],
    ['wso', 'observe'],
    ['wsr', 'resume'],
    ['wsc', 'close'],
  ]) {
    expect(script).toContain(`complete -c ${name} -w 'ward session ${verb}'`);
  }
  // And `ws` wraps the one verb it forwards to.
  expect(script).toContain('command ward status $argv');
  expect(script).toContain("complete -c ws -w 'ward status'");
  // And `we` wraps `ward edit`, whose scope completes to floors and tasks
  // (design/0142-edit-shorthand/).
  expect(script).toContain('command ward edit $argv');
  expect(script).toContain("complete -c we -w 'ward edit'");
});

test('the emitted script is valid fish — checked by fish itself', async () => {
  if (!existsSync(FISH)) return; // hermetic: no fish on this machine, no claim
  const script = join(scratch, 'emitted.fish');
  writeFileSync(script, (await ward(['shell', 'init', 'fish'], alpha)).stdout);
  const parsed = Bun.spawnSync([FISH, '--no-execute', script]);
  expect(parsed.stderr.toString()).toBe('');
  expect(parsed.exitCode).toBe(0);
});

test('an unknown shell is refused with the list of what exists, exit 1', async () => {
  for (const shell of ['bash', 'zsh', 'csh', 'pwsh']) {
    const result = await ward(['shell', 'init', shell], alpha);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`no shell layer for '${shell}'`);
    expect(result.stderr).toContain('available: fish');
  }
});

// -- the candidate feed ----------------------------------------------------

test('`shell candidates repos` unions the workspaces `repo path` searches, cued by the answerer', async () => {
  await register(beta); // beta first, so it is the default
  await register(alpha);
  // From inside alpha: alpha answers `shared`, beta contributes `beta-only`.
  expect(rows(await ward(['shell', 'candidates', 'repos'], alpha))).toEqual([
    ['shared', 'alpha'],
    ['beta-only', 'beta'],
  ]);
  // From nowhere: the registry alone decides, and only beta is reachable.
  expect(rows(await ward(['shell', 'candidates', 'repos'], scratch)).map((row) => row[1])).toEqual([
    'beta',
    'beta',
  ]);
  expect(
    rows(await ward(['shell', 'candidates', 'repos'], scratch))
      .map((row) => row[0])
      .sort(),
  ).toEqual(['beta-only', 'shared']);
});

test('`shell candidates workspaces` lists the registered ones, most recently used first', async () => {
  await register(alpha);
  await register(beta);
  expect(rows(await ward(['shell', 'candidates', 'workspaces'], scratch))).toEqual([
    ['beta', beta],
    ['alpha', alpha],
  ]);
});

test('a stale entry is never offered as somewhere to cd', async () => {
  await register(alpha);
  await register(beta);
  removeDir(beta);
  expect(rows(await ward(['shell', 'candidates', 'workspaces'], scratch))).toEqual([
    ['alpha', alpha],
  ]);
});

test('nothing to offer is exit 0 and silence — never an error in the shell', async () => {
  for (const kind of ['repos', 'workspaces', 'coordinators']) {
    const result = await ward(['shell', 'candidates', kind], scratch);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  }
});

test('a registry that will not parse degrades to no candidates, never to shell noise', async () => {
  await register(alpha);
  writeFileSync(join(state, 'workspaces.md'), 'not a document at all\n');
  for (const kind of ['repos', 'workspaces', 'coordinators']) {
    const result = await ward(['shell', 'candidates', kind], scratch);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  }
});

test('`shell candidates coordinators` offers the coordinators this machine can join', async () => {
  await register(beta); // beta first, so it is the default
  await register(alpha);
  const open = async (cwd: string, purpose: string, env: Record<string, string> = {}) => {
    const result = await ward(
      ['session', 'open', '--purpose', purpose, '--handle', `test:${purpose}`],
      cwd,
      env,
    );
    expect(result.exitCode).toBe(0);
  };
  // Two coordinators here, one helper one of them started, one coordinator
  // whose history is on another computer, a floor session, and a closed one.
  await open(alpha, 'first');
  await open(alpha, 'second');
  await open(alpha, 'helper', { WARD_AGENT: 'workspace-1@test' });
  await open(alpha, 'elsewhere', { WARD_MACHINE: 'other' });
  expect(
    (
      await ward(
        ['session', 'open', '--floor', '0', '--purpose', 'f0', '--handle', 'test:f0'],
        alpha,
      )
    ).exitCode,
  ).toBe(0);
  await open(alpha, 'done');
  expect((await ward(['session', 'close', 'workspace-4@test'], alpha)).exitCode).toBe(0);
  await open(beta, 'beta coordinator');

  // From inside alpha: its two coordinators, oldest first, cued by purpose —
  // not the helper (it has a parent), not the floor's, not the closed one,
  // and not the one another machine would have to re-create.
  expect(rows(await ward(['shell', 'candidates', 'coordinators'], alpha))).toEqual([
    ['workspace-1@test', 'first'],
    ['workspace-2@test', 'second'],
  ]);
  // With a floor: that floor's attending alone (design/0089-floor-attending/) —
  // on floor 0 the coordinator, never floor 0's own session — and nothing for
  // a floor that has none.
  expect(rows(await ward(['shell', 'candidates', 'coordinators', '--floor', '0'], alpha))).toEqual([
    ['workspace-1@test', 'first'],
  ]);
  expect((await ward(['shell', 'candidates', 'coordinators', '--floor', '3'], alpha)).stdout).toBe(
    '',
  );
  // From nowhere: the workspace a human-run `ward session attach` would act
  // on, which is the registry's default.
  expect(rows(await ward(['shell', 'candidates', 'coordinators'], scratch))).toEqual([
    ['workspace-1@test', 'beta coordinator'],
  ]);
});

test('an unknown candidate kind is refused by the parser, naming both', async () => {
  const result = await ward(['shell', 'candidates', 'bogus'], alpha);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain('repos');
  expect(result.stderr).toContain('workspaces');
});

// -- the shorthand ladder in `repo path` -----------------------------------

test('a human reaches a repository by exact name, unique prefix, or unique substring', async () => {
  const table: ReadonlyArray<readonly [string, string, string]> = [
    ['shared', 'shared', 'exact'],
    ['sha', 'shared', 'prefix'],
    ['SHA', 'shared', 'prefix'], // the fuzzy rungs are case-insensitive
    ['are', 'shared', 'substring'],
  ];
  for (const [typed, expected, how] of table) {
    const result = await ward(['repo', 'path', typed], alpha);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe(join(alpha, 'repos', expected));
    // An inexact match is an implicit input, echoed on stderr — stdout stays
    // exactly one path, because a shell substitutes it directly.
    if (how === 'exact') expect(result.stderr).toBe('');
    else
      expect(result.stderr).toContain(`repository ${expected} — '${typed}' matched it by ${how}`);
  }
});

test('exact beats a shorthand, even one in a workspace searched earlier', async () => {
  // `shared-extra` in alpha (underfoot) and `shared` in beta: typing `shared`
  // must reach the repository actually named that, not the longer neighbour.
  await addRepository(alpha, remote, 'shared-extra');
  await register(beta);
  const only = join(alpha, 'repos', 'shared');
  expect((await ward(['repo', 'path', 'shared'], alpha)).stdout.trim()).toBe(only);
});

test('an ambiguous shorthand is refused, naming every repository it could have meant', async () => {
  await addRepository(alpha, remote, 'shared-extra');
  const result = await ward(['repo', 'path', 'share'], alpha);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("'share' matches 2 repositories in workspace 'alpha'");
  expect(result.stderr).toContain('shared, shared-extra');
  expect(result.stderr).toContain('name one exactly');
});

test('a declared agent resolves names exactly — and is told what the shorthand meant', async () => {
  const exact = await ward(['repo', 'path', 'shared'], alpha, { WARD_AGENT: 'agent-1' });
  expect(exact.exitCode).toBe(0);
  expect(exact.stdout.trim()).toBe(join(alpha, 'repos', 'shared'));

  const shorthand = await ward(['repo', 'path', 'sha'], alpha, { WARD_AGENT: 'agent-1' });
  expect(shorthand.exitCode).toBe(1);
  expect(shorthand.stderr).toContain('no repository named');
  expect(shorthand.stderr).toContain("did you mean 'shared'?");
  expect(shorthand.stderr).toContain('a declared agent resolves names exactly');
});

test('a name nothing resembles is refused without a near-miss to chase', async () => {
  const result = await ward(['repo', 'path', 'zzz'], alpha, { WARD_AGENT: 'agent-1' });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).not.toContain('did you mean');
});

// -- machinery is not usage -------------------------------------------------

test('a candidate feed writes no telemetry row and never churns the MRU; `shell init` does both', async () => {
  await register(alpha);
  await register(beta); // beta is now most recently used
  const usage = () => {
    const dir = join(alpha, '.ward', 'telemetry');
    return Bun.spawnSync(['ls', dir]).exitCode === 0
      ? readFileSync(join(dir, monthFile()), 'utf8').trim().split('\n').filter(Boolean)
      : [];
  };

  await ward(['shell', 'candidates', 'repos'], alpha);
  await ward(['shell', 'candidates', 'workspaces'], alpha);
  expect(usage()).toEqual([]);
  // The MRU is untouched: alpha was invoked in, twice, and beta still leads.
  expect(rows(await ward(['shell', 'candidates', 'workspaces'], scratch))[0]?.[0]).toBe('beta');

  // Generating the layer is the deliberate once-per-install act, and is.
  await ward(['shell', 'init', 'fish'], alpha);
  const rowsWritten = usage().map((line) => JSON.parse(line) as { verb: string; exit: number });
  expect(rowsWritten).toEqual([expect.objectContaining({ verb: 'shell init', exit: 0 })]);
  expect(rows(await ward(['shell', 'candidates', 'workspaces'], scratch))[0]?.[0]).toBe('alpha');
});

test('the verb path splits `shell` into its two sub-verbs and nothing else', () => {
  expect(verbPath(['shell', 'init', 'fish'])).toBe('shell init');
  expect(verbPath(['shell', 'candidates', 'repos'])).toBe('shell candidates');
  expect(verbPath(['shell'])).toBe('shell');
});

// -- doctor closes the degradation loop -------------------------------------

test('doctor names the picker either way — the condition the layer degrades on (§20)', async () => {
  const withFzf = await ward(['doctor'], alpha, { PATH: `${fakeBin}:${toolBin}` });
  expect(withFzf.stdout).toContain('picker — fzf available');

  const without = await ward(['doctor'], alpha, { PATH: toolBin });
  expect(without.stdout).toContain('picker — fzf not found');
  expect(without.stdout).toContain('wrcd/wwcd list the candidates');
  // Never an error: not installing a fuzzy finder is a choice, not a fault.
  expect(without.stdout).not.toContain('✗ picker');
});

// -- the shorthands, run by a real fish -------------------------------------

test('wrcd and wwcd cd where ward says, and degrade to a listing without a picker', async () => {
  if (!existsSync(FISH)) return;
  await register(alpha);
  const script = join(scratch, 'layer.fish');
  writeFileSync(script, (await ward(['shell', 'init', 'fish'], alpha)).stdout);

  // wrcd by exact name and by shorthand; wwcd by name — with a picker on PATH
  // that is never reached, because ward resolved the name.
  const resolved = fish(
    `source ${script}; wrcd shared; and pwd; cd /; wrcd sha 2>/dev/null; and pwd; cd /; wwcd alpha; and pwd`,
    `${fakeBin}:${wardBin}:${toolBin}`,
  );
  expect(resolved.stdout.trim().split('\n')).toEqual([
    join(alpha, 'repos', 'shared'),
    join(alpha, 'repos', 'shared'),
    alpha,
  ]);

  // No picker: a listing of what could have been meant, and a non-zero
  // return — no hang, no prompt, no cryptic failure (§20).
  const bare = fish(`source ${script}; wrcd; echo "exit=$status"`, `${wardBin}:${toolBin}`);
  expect(bare.stderr).toContain('no picker installed');
  expect(bare.stderr).toContain('shared');
  expect(bare.stdout).toContain('exit=127');

  // wwcd with neither a name nor a picker takes the honest lesser answer:
  // the default workspace, said out loud.
  const home = fish(`source ${script}; cd /; wwcd; and pwd`, `${wardBin}:${toolBin}`);
  expect(home.stderr).toContain('going to the default workspace');
  expect(home.stdout.trim()).toBe(alpha);
});

test('a picked candidate yields its NAME alone — the CUE never reaches the verb', async () => {
  if (!existsSync(FISH)) return;
  await register(alpha);
  const script = join(scratch, 'layer.fish');
  writeFileSync(script, (await ward(['shell', 'init', 'fish'], alpha)).stdout);

  // A picker that SELECTS, the half the exit-1 fake never exercises: real fzf
  // prints the chosen input line in full — NAME, tab, CUE and all. `--with-nth`
  // shapes only the display, so the layer must cut the name itself; this fake
  // "picks" the first candidate exactly as fzf would hand it back.
  // Builtins only (read/printf): this PATH holds exactly the three fixture
  // dirs, so an external `head` would silently vanish and fake a cancel.
  const pickBin = join(scratch, 'picking-fzf');
  mkdirSync(pickBin, { recursive: true });
  writeFileSync(join(pickBin, 'fzf'), '#!/bin/sh\nIFS= read -r line\nprintf \'%s\\n\' "$line"\n');
  Bun.spawnSync(['chmod', '+x', join(pickBin, 'fzf')]);

  const picked = fish(
    `source ${script}; cd /; wwcd; and pwd; wrcd; and pwd`,
    `${pickBin}:${wardBin}:${toolBin}`,
  );
  expect(picked.stderr).not.toContain('no registered workspace');
  expect(picked.stderr).not.toContain('no repository named');
  expect(picked.stdout.trim().split('\n')).toEqual([alpha, join(alpha, 'repos', 'shared')]);
});

test('wws lands in a workspace and opens a session there; the rest of argv reaches `ward session open`', async () => {
  if (!existsSync(FISH)) return;
  await register(alpha);
  const script = join(scratch, 'layer.fish');
  writeFileSync(script, (await ward(['shell', 'init', 'fish'], alpha)).stdout);

  // Named, with a purpose: cd to alpha, then `ward session open` runs THERE
  // with everything after the name — `--handle` records without launching,
  // which is what keeps this hermetic. The shell is left standing in the
  // workspace, where wwcd would have left it.
  const named = fish(
    `source ${script}; cd /; wws alpha --purpose 'from the shell' --handle test:1; and pwd`,
    `${fakeBin}:${wardBin}:${toolBin}`,
  );
  expect(named.exitCode).toBe(0);
  expect(named.stdout).toContain('opened session workspace-1@test');
  expect(named.stdout.trim().split('\n').at(-1)).toBe(alpha);
  expect((await readSessions(alpha, ''))[0]).toMatchObject({
    scope: 'workspace',
    purpose: 'from the shell',
    handle: 'test:1',
  });

  // A leading flag is not a name: with no picker, wws takes the default
  // workspace (said out loud) and a purpose nobody gave is the stable default.
  const bare = fish(
    `source ${script}; cd /; wws --handle test:2; and pwd`,
    `${wardBin}:${toolBin}`,
  );
  expect(bare.exitCode).toBe(0);
  expect(bare.stderr).toContain('going to the default workspace');
  expect(bare.stdout).toContain('opened session workspace-2@test');
  expect(bare.stdout.trim().split('\n').at(-1)).toBe(alpha);
  const [, bareRecord] = await readSessions(alpha, '');
  expect(bareRecord?.purpose).toBe(defaultWorkspaceSessionPurpose(bareRecord?.openedAt ?? ''));

  // A name ward cannot resolve, and no picker: the listing, exit 127, and no
  // session — the cd never happened, so nothing ran in the wrong place.
  const unknown = fish(
    `source ${script}; cd /; wws zzz --handle test:3; echo "exit=$status"; pwd`,
    `${wardBin}:${toolBin}`,
  );
  expect(unknown.stderr).toContain('no picker installed');
  expect(unknown.stdout).toContain('exit=127');
  expect(unknown.stdout.trim().split('\n').at(-1)).toBe('/');
  expect((await readSessions(alpha, '')).length).toBe(2);
});

test('wsa joins the coordinator — opening it detached first when none is open — or a named session', async () => {
  if (!existsSync(FISH)) return;
  const script = join(scratch, 'layer.fish');
  writeFileSync(script, (await ward(['shell', 'init', 'fish'], alpha)).stdout);

  // A stub `ward` that records every call and answers the coordinator feed
  // from a file — so what wsa DECIDES is observable without a tmux server
  // (design/0059-session-shorthands/). Opening a session is what puts a
  // coordinator in the feed, exactly as the real record would.
  const stub = join(scratch, `stub-ward-${caseId}`);
  const log = join(stub, 'calls.log');
  const feed = join(stub, 'coordinators');
  // While this file exists the stub refuses `session open --detach` as ward
  // does when no host is usable: on stderr, non-zero, nothing recorded.
  const refuse = join(stub, 'refuse-detach');
  mkdirSync(stub, { recursive: true });
  writeFileSync(
    join(stub, 'ward'),
    [
      '#!/bin/sh',
      `echo "$*" >> ${log}`,
      `if [ -f ${refuse} ]; then case "$*" in *--detach) echo 'ward: cannot detach: no host is usable' >&2; exit 1 ;; esac; fi`,
      'case "$*" in',
      // Builtins only: this PATH holds the fixture dirs alone, so no `cat`.
      `  "shell candidates coordinators") [ -f ${feed} ] && while IFS= read -r l; do printf '%s\\n' "$l"; done < ${feed}; exit 0 ;;`,
      `  "session open --detach") printf 'workspace-9@test\\tCoordinating work\\n' > ${feed} ;;`,
      `  "shell candidates coordinators --floor 7") [ -f ${feed}-7 ] && while IFS= read -r l; do printf '%s\\n' "$l"; done < ${feed}-7; exit 0 ;;`,
      `  "session open --floor 7 --detach") printf 'f7-1@test\\tCoordinating floor 7\\n' > ${feed}-7 ;;`,
      // Floor 0's attending is the coordinator: the first coordinator, alone.
      `  "shell candidates coordinators --floor 0") [ -f ${feed} ] && IFS= read -r l < ${feed} && printf '%s\\n' "$l"; exit 0 ;;`,
      'esac',
      'exit 0',
      '',
    ].join('\n'),
  );
  Bun.spawnSync(['chmod', '+x', join(stub, 'ward')]);
  const calls = (): string[] => {
    if (!existsSync(log)) return [];
    const lines = readFileSync(log, 'utf8').trim().split('\n');
    writeFileSync(log, '');
    return lines.filter((line) => line !== '');
  };

  // A named session goes straight to attach: nothing is looked up.
  const named = fish(`source ${script}; wsa workspace-3@test`, `${stub}:${toolBin}`);
  expect(named.exitCode).toBe(0);
  expect(calls()).toEqual(['session attach workspace-3@test']);

  // Nothing open and ward cannot detach (no usable host): ward's refusal
  // reaches the human as it stands, with ward's status, and nothing is
  // attached — an attach would start the run a second time.
  writeFileSync(refuse, '');
  const bare = fish(`source ${script}; wsa; echo "exit=$status"`, `${stub}:${toolBin}`);
  expect(bare.stderr).toContain('cannot detach');
  expect(bare.stdout).toContain('exit=1');
  expect(calls()).toEqual(['shell candidates coordinators', 'session open --detach']);
  rmSync(refuse);

  // Nothing open: open detached, then join what was opened. No tmux is on
  // this PATH: which host places the run (tmux or Rex) is ward's to decide,
  // so the shell never looks for one.
  const fresh = fish(`source ${script}; wsa`, `${stub}:${toolBin}`);
  expect(fresh.stderr).toBe('');
  expect(fresh.exitCode).toBe(0);
  expect(calls()).toEqual([
    'shell candidates coordinators',
    'session open --detach',
    'shell candidates coordinators',
    'session attach workspace-9@test',
  ]);

  // One open — the same command after a reboot or mid-day: straight to attach
  // (which re-creates a gone run itself), never a second open.
  const again = fish(`source ${script}; wsa`, `${stub}:${toolBin}`);
  expect(again.exitCode).toBe(0);
  expect(calls()).toEqual(['shell candidates coordinators', 'session attach workspace-9@test']);

  // Several open: a pick, and the picked NAME alone reaches attach.
  writeFileSync(feed, 'workspace-9@test\tCoordinating work\nworkspace-12@test\tother\n');
  const pickBin = join(stub, 'picking-fzf');
  mkdirSync(pickBin, { recursive: true });
  writeFileSync(join(pickBin, 'fzf'), '#!/bin/sh\nIFS= read -r line\nprintf \'%s\\n\' "$line"\n');
  Bun.spawnSync(['chmod', '+x', join(pickBin, 'fzf')]);
  const picked = fish(`source ${script}; wsa`, `${pickBin}:${stub}:${toolBin}`);
  expect(picked.exitCode).toBe(0);
  // One read: the picker is fed the list already in hand, never a second
  // query that could disagree with it.
  expect(calls()).toEqual(['shell candidates coordinators', 'session attach workspace-9@test']);

  // Several open and no picker: named, exit 127, nothing attached.
  const unpicked = fish(`source ${script}; wsa; echo "exit=$status"`, `${stub}:${toolBin}`);
  expect(unpicked.stderr).toContain('no picker installed');
  expect(unpicked.stderr).toContain('workspace-12@test');
  expect(unpicked.stdout).toContain('exit=127');
  expect(calls()).toEqual(['shell candidates coordinators']);

  // A floor number means that floor's session: opened detached at floor
  // scope when the floor has none, then joined — and joined directly after.
  const floor = fish(`source ${script}; wsa 7`, `${stub}:${toolBin}`);
  expect(floor.stderr).toBe('');
  expect(floor.exitCode).toBe(0);
  expect(calls()).toEqual([
    'shell candidates coordinators --floor 7',
    'session open --floor 7 --detach',
    'shell candidates coordinators --floor 7',
    'session attach f7-1@test',
  ]);
  expect(fish(`source ${script}; wsa 7`, `${stub}:${toolBin}`).exitCode).toBe(0);
  expect(calls()).toEqual(['shell candidates coordinators --floor 7', 'session attach f7-1@test']);

  // The floor feed answers the attending alone (design/0089-floor-attending/);
  // should it ever carry several lines, wsa N still never picks: the first is
  // joined, with a picker or without one.
  writeFileSync(`${feed}-7`, 'f7-4@test\tsecond window\nf7-1@test\tthird window\n');
  for (const path of [`${pickBin}:${stub}:${toolBin}`, `${stub}:${toolBin}`]) {
    const several = fish(`source ${script}; wsa 7`, path);
    expect(several.stderr).toBe('');
    expect(several.exitCode).toBe(0);
    expect(calls()).toEqual([
      'shell candidates coordinators --floor 7',
      'session attach f7-4@test',
    ]);
  }

  // wsa 0 lands where bare wsa does: floor 0's attending is the coordinator,
  // so with none open it opens one at workspace scope — never a floor-0
  // session — and with several open it joins the first without a pick.
  rmSync(feed);
  const ground = fish(`source ${script}; wsa 0`, `${pickBin}:${stub}:${toolBin}`);
  expect(ground.stderr).toBe('');
  expect(ground.exitCode).toBe(0);
  expect(calls()).toEqual([
    'shell candidates coordinators --floor 0',
    'session open --detach',
    'shell candidates coordinators --floor 0',
    'session attach workspace-9@test',
  ]);
  writeFileSync(feed, 'workspace-9@test\tCoordinating work\nworkspace-12@test\tother\n');
  expect(fish(`source ${script}; wsa 0`, `${pickBin}:${stub}:${toolBin}`).exitCode).toBe(0);
  expect(calls()).toEqual([
    'shell candidates coordinators --floor 0',
    'session attach workspace-9@test',
  ]);
});

test('wso, wsr, wsc, ws, and we forward everything to their verb', async () => {
  if (!existsSync(FISH)) return;
  const script = join(scratch, 'layer.fish');
  writeFileSync(script, (await ward(['shell', 'init', 'fish'], alpha)).stdout);
  const stub = join(scratch, `stub-ward-${caseId}`);
  const log = join(stub, 'calls.log');
  mkdirSync(stub, { recursive: true });
  writeFileSync(join(stub, 'ward'), `#!/bin/sh\necho "$*" >> ${log}\n`);
  Bun.spawnSync(['chmod', '+x', join(stub, 'ward')]);
  const run = fish(
    `source ${script}; wso a@test; wsr b@test --detach; wsc c@test --json; ws; ws --json; we; we 7; we f7t23 --no-open`,
    `${stub}:${toolBin}`,
  );
  expect(run.exitCode).toBe(0);
  expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([
    'session observe a@test',
    'session resume b@test --detach',
    'session close c@test --json',
    'status',
    'status --json',
    // Bare `we` passes nothing, so `ward edit` takes the task underfoot.
    'edit',
    'edit 7',
    'edit f7t23 --no-open',
  ]);
});

test('wrr forwards its arguments to `ward repo refresh`, from outside any workspace', async () => {
  if (!existsSync(FISH)) return;
  await register(alpha);
  const script = join(scratch, 'layer.fish');
  writeFileSync(script, (await ward(['shell', 'init', 'fish'], alpha)).stdout);
  const run = fish(`source ${script}; cd /; wrr --json`, `${wardBin}:${toolBin}`);
  expect(run.exitCode).toBe(0);
  // The registry fallback answered, and said so — and the flag reached ward.
  expect(run.stderr).toContain('from the registry');
  expect(JSON.parse(run.stdout)).toEqual(expect.arrayContaining([expect.anything()]));
});

// -- setup -----------------------------------------------------------------
// Two workspaces per case — `alpha` (repository `shared`) and `beta`
// (`shared`, `beta-only`) — a fresh global state directory so the registry
// verbs cannot see each other's cases, and a `ward` shim plus a fake `fzf` on
// a scratch PATH so the fish cases control what is installed.

const FISH = Bun.which('fish') ?? '/usr/bin/fish';
const cliPath = new URL('../../src/cli/index.ts', import.meta.url).pathname;

let scratch: string;
let remote: string;
let alpha: string;
let beta: string;
let state: string;
let wardBin: string;
let fakeBin: string;
let toolBin: string;
let caseId = 0;

/**
 * The CLI, in-process (design/0074-in-process-cli-tests/), with this case's
 * global directories and a hermetic environment. The shorthands below run the
 * real binary, through fish.
 */
function ward(
  argv: string[],
  cwd: string,
  env: Record<string, string | undefined> = {},
): Promise<CliResult> {
  return runCli({
    argv,
    cwd,
    env: {
      ...process.env,
      NO_COLOR: '1',
      WARD_GH: NO_GH,
      WARD_STATE_DIR: state,
      WARD_CONFIG_DIR: join(state, '..', 'config'),
      WARD_AGENT: undefined,
      ...env,
    },
  });
}

/** A fish one-liner with a chosen PATH — how "is fzf installed?" is varied. */
function fish(script: string, path: string) {
  const result = Bun.spawnSync([FISH, '--no-config', '-c', script], {
    cwd: scratch,
    env: {
      ...process.env,
      PATH: path,
      NO_COLOR: '1',
      WARD_GH: NO_GH,
      WARD_STATE_DIR: state,
      WARD_CONFIG_DIR: join(state, '..', 'config'),
      WARD_AGENT: undefined,
    },
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

/** The candidate feed's `NAME<TAB>CUE` lines, parsed. */
function rows(result: { stdout: string }): string[][] {
  return result.stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split('\t'));
}

async function register(path: string): Promise<void> {
  await ward(['workspace', 'register', path], scratch);
}

function monthFile(): string {
  return `usage-${new Date().toISOString().slice(0, 7)}.jsonl`;
}

beforeAll(async () => {
  applyGitTestEnv();
  scratch = makeTempDir();
  remote = join(scratch, 'remote.git');
  preparedRemote(remote, { branch: 'main', files: { 'README.md': 'demo\n' } });

  // Three one-file PATH directories, so every case states exactly what is
  // installed — the picker's presence is the variable these tests turn, and
  // inheriting the machine's PATH would let its own fzf decide the answer.
  // `toolBin` is the floor (git and nothing else); `fakeBin` adds a picker;
  // `wardBin` holds the `ward` the emitted script invokes by name.
  toolBin = join(scratch, 'tools');
  fakeBin = join(scratch, 'with-fzf');
  wardBin = join(scratch, 'bin');
  const realGit = Bun.which('git') ?? '/usr/bin/git';
  await Bun.write(join(toolBin, 'git'), `#!/bin/sh\nexec ${realGit} "$@"\n`);
  await Bun.write(join(wardBin, 'ward'), `#!/bin/sh\nexec ${process.execPath} ${cliPath} "$@"\n`);
  // The picker is never actually entered in these cases — the fish cases all
  // resolve their names — so a fake that exits is enough to be "installed".
  await Bun.write(join(fakeBin, 'fzf'), '#!/bin/sh\nexit 1\n');
  Bun.spawnSync(['chmod', '+x', join(toolBin, 'git'), join(wardBin, 'ward'), join(fakeBin, 'fzf')]);
});

beforeEach(async () => {
  caseId += 1;
  const home = join(scratch, `case-${caseId}`);
  state = join(home, 'state');
  alpha = join(home, 'alpha');
  beta = join(home, 'beta');
  await preparedWorkspace(alpha);
  await preparedWorkspace(beta);
  await addRepository(alpha, remote, 'shared');
  await addRepository(beta, remote, 'shared');
  await addRepository(beta, remote, 'beta-only');
});

afterAll(() => {
  removeDir(scratch);
});
