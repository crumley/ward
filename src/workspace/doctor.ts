// Doctor: machine preconditions everywhere, record↔world integrity inside a
// workspace. Report-only — it never repairs
// (intent/01-concepts/06-workspace-lifecycle.md, the repair posture).

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pkg from '../../package.json' with { type: 'json' };
import { hostFindings } from '../agent/host-findings.ts';
import { rexFindings } from '../agent/rex-findings.ts';
import {
  type AgentProvenance,
  type Resolved,
  type ResolvedAgentConfig,
  resolveAgentConfig,
} from '../agent/settings.ts';
import { WardError } from '../errors.ts';
import { type ForgeAuth, ghExecutable, probeForgeAuth } from '../forge/gh.ts';
import {
  type GlobalConfig,
  type GlobalConfigRecord,
  globalConfigType,
  inspectConfig,
} from '../global/config.ts';
import { inspectMachine, type MachineInspection, type MachineName } from '../global/machine.ts';
import { configDir } from '../global/paths.ts';
import {
  listWorkspaces,
  readRegistry,
  registryLockPath,
  registryPath,
  resolutionOrder,
} from '../global/registry.ts';
import { listRestartNotices } from '../global/restart-notice.ts';
import type { GlobalRead } from '../global/store.ts';
import { harnessCommand, locateProgram } from '../harness/adapter.ts';
import { adapterNamed } from '../harness/index.ts';
import { PI_AT_START_EXTENSION, piAtStartExtension } from '../harness/pi.ts';
import {
  indexName,
  QMD_INSTALL,
  qmdExecutable,
  qmdVersion,
  RECORD_MASK,
  readRegistration,
} from '../search/qmd.ts';
import {
  adoptionDir,
  fishConfigured,
  inspectAdoption,
  type ShorthandInspection,
} from '../shell/adopt.ts';
import {
  fishArtifactSites,
  type InstalledArtifact,
  inspectInstalledShellArtifacts,
} from '../shell/installed.ts';
import { type DocumentType, readDocument } from '../store/document.ts';
import { checkFormat, FORMAT_LEVEL, type FormatVerdict, readFormat } from '../store/format.ts';
import { inspectLock, inspectStoreLock } from '../store/lock.ts';
import {
  baselinesType,
  catalogType,
  type RepositoryRecord,
  repositoryRecordType,
  type WorktreeRecord,
  workspaceRecordType,
} from '../store/types.ts';
import { GROUND_IDENTITY } from '../theme/palette.ts';
import { collidingRooms, distinctAddress, taskAddress, taskFloor } from './address.ts';
import { claimsOf, doubledClaims } from './affinity.ts';
import { sha256OfFile } from './baselines.ts';
import { readBrief } from './briefs.ts';
import { CADENCE_FORMAT_LEVEL, cadenceClause } from './cadence.ts';
import { checkoutLabel, resolveCheckout, unboundMessage } from './checkouts.ts';
import { type CommandKind, unknownPlaceholders } from './commands.ts';
import { type WaitingFloor, waitedFor, waitingHandOffs } from './dispatch.ts';
import { type DreamDue, dreamDue, floorsSizedOff } from './dream.ts';
import { identityClashes } from './floor-identity.ts';
import { carriesManifest, floorManifestPaths } from './floor-manifest.ts';
import { orphanFloorDirs, staleViews, strayOutsideLinks } from './floor-move.ts';
import { carriesView, floorViewDir, floorViewGaps } from './floor-views.ts';
import { git, gitAvailable, gitIdentityConfigured, hasCommits } from './git.ts';
import {
  discoverWorkspace,
  IGNORE_LINES,
  inspectClaudeGuidance,
  LEGACY_WORKTREES_DIR,
  LEGACY_WORKTREES_IGNORE,
} from './layout.ts';
import { probeProcessTable } from './occupants.ts';
import { findStandingProject, GROUND_FLOOR, readProjects } from './projects.ts';
import { dueClause, type ReflectionDue, reflectionsDue, spoken } from './reflection.ts';
import { listRepositoryNames, remoteKey } from './repos.ts';
import { dirFloor, type FoundTask, projectDirs, readTasks } from './scan.ts';
import { readOpenSessions, sharedHandles } from './sessions.ts';
import {
  absentBecause,
  inspectOutsideLink,
  openWorktreeClaims,
  planRelocation,
  readTaskWorktrees,
  standsOutside,
  worktreePlacement,
} from './worktrees.ts';

export type Severity = 'ok' | 'info' | 'warn' | 'error';

export interface Finding {
  readonly check: string;
  readonly severity: Severity;
  readonly message: string;
}

/**
 * Restarts a helper gave up on (design/0091-session-restart/), from this
 * machine's Ward state: one `warn` each, with the command that asks again —
 * a withheld restart is never silent, and it is the one place nothing else
 * would say it.
 */
async function restartNoticeFindings(workspace: string | undefined): Promise<Finding[]> {
  if (workspace === undefined) return [];
  return (await listRestartNotices(workspace)).map((notice) => ({
    check: 'restarts',
    severity: 'warn' as const,
    message:
      `the restart of session ${notice.session} was withheld at ${notice.at} (${notice.step}): ` +
      `${notice.reason} — ask again: ${notice.retry}`,
  }));
}

export interface DoctorReport {
  readonly machine: readonly Finding[];
  /** Null when no workspace encloses the working directory. */
  readonly workspaceRoot: string | null;
  readonly workspace: readonly Finding[];
  /**
   * The agent configuration as it resolves HERE, per key with its provenance
   * (design/0028-agent-configuration/) — null outside a workspace, where only
   * half the resolution exists and the answer would be a guess about a
   * workspace the caller is not standing in. Carried as structure alongside
   * the finding that renders it, because the two audiences want different
   * things from the same read: a human wants one line, an agent wants the
   * values keyed and machine-readable (§8) — and one resolution feeds both, so
   * they cannot disagree.
   */
  readonly agent: ResolvedAgentConfig | null;
  /**
   * What this machine is called and which layer named it
   * (design/0038-machine-bound-sessions/) — machine-level, so it is answered
   * outside a workspace too. Carried as structure beside the finding that
   * renders it, the same two-audiences arrangement `agent` uses: one
   * resolution feeds both, so the line and the data cannot disagree.
   */
  readonly machineName: MachineName;
  /**
   * The workspace's immutable id (design/0054-workspace-id/) — null outside a
   * workspace, and inside one whose record carries none yet (or will not
   * parse). Structure beside the `workspace id` finding, the same two-audiences
   * arrangement `machineName` uses.
   */
  readonly workspaceId: string | null;
  /**
   * The format guard's two numbers (design/0066-workspace-format-guard/):
   * the highest level this Ward reads — a fact about the binary, so answered
   * anywhere — and the level the workspace underfoot records, null outside a
   * workspace and where the marker is one this Ward cannot interpret.
   * `readable: false` is the one state in which `workspace` holds a single
   * finding and every other workspace field is null. Structure beside the
   * `workspace format` finding, so an agent routes on it rather than on prose.
   */
  readonly format: {
    readonly reads: number;
    readonly workspace: number | null;
    readonly readable: boolean;
  };
  readonly healthy: boolean;
}

/**
 * `now` is the moment the report is taken at — a floor's reflection being due
 * depends on it (design/0113-reflection-due/); the clock when absent.
 */
export async function runDoctor(cwd: string, now: Date = new Date()): Promise<DoctorReport> {
  // Read once, use twice: the machine section names the config file's own
  // state, and the workspace section resolves the agent block out of it
  // against the workspace record. Two reads could disagree; one cannot.
  const config = await inspectConfig(configDir());
  const inspection = await inspectMachine(config.config.machine);
  const name = inspection.name;
  const machine = await machineChecks(cwd, config, inspection);
  const workspaceRoot = discoverWorkspace(cwd);
  // A workspace that needs a newer Ward gets one finding and no others
  // (design/0066-workspace-format-guard/): every other check reads a record
  // this Ward may misread, and a list of findings derived from misread records
  // would bury the one that explains them all. The machine checks above still
  // ran — they are about this computer, and still true.
  const verdict = workspaceRoot === null ? null : checkFormat(workspaceRoot);
  const inside =
    workspaceRoot === null || verdict?.readable === false
      ? null
      : await workspaceChecks(workspaceRoot, config.config, now);
  const workspace =
    verdict?.readable === false
      ? [{ check: 'workspace format', severity: 'error' as const, message: verdict.message }]
      : (inside?.findings ?? []);
  const healthy = [...machine, ...workspace].every((finding) => finding.severity !== 'error');
  return {
    machine,
    workspaceRoot,
    workspace,
    agent: inside?.agent ?? null,
    machineName: name,
    workspaceId: inside?.workspaceId ?? null,
    format: {
      reads: FORMAT_LEVEL,
      workspace: verdict === null ? null : recordedLevel(verdict),
      readable: verdict?.readable !== false,
    },
    healthy,
  };
}

/** The global config as doctor read it: the resolved settings and the file's own state. */
type ConfigInspection = { config: GlobalConfig; read: GlobalRead<GlobalConfigRecord> };

// -- machine preconditions ------------------------------------------------

async function machineChecks(
  cwd: string,
  config: ConfigInspection,
  inspection: MachineInspection,
): Promise<Finding[]> {
  const findings: Finding[] = [];
  findings.push(machineNameFinding(inspection));
  findings.push(...machinePinFindings(inspection));
  if (gitAvailable()) {
    const version = git(cwd, '--version')
      .stdout.trim()
      .replace(/^git version /, '');
    findings.push({ check: 'git', severity: 'ok', message: `git ${version}` });
    findings.push(
      gitIdentityConfigured(cwd)
        ? { check: 'git identity', severity: 'ok', message: 'author identity configured' }
        : {
            check: 'git identity',
            severity: 'error',
            message: 'no author identity — set user.name and user.email (git config)',
          },
    );
  } else {
    findings.push({ check: 'git', severity: 'error', message: 'not found on PATH — required' });
  }
  // Presence reads the same WARD_GH seam the probe spawns, so doctor and
  // status always describe the same binary (design/0010-doctor-forge-auth/).
  if (ghExecutable() === null) {
    findings.push({
      check: 'gh',
      severity: 'info',
      message: 'GitHub CLI not found — optional; Ward uses it for PR tracking when present',
    });
  } else {
    findings.push({ check: 'gh', severity: 'ok', message: 'GitHub CLI available' });
    findings.push(ghAuthFinding(await probeForgeAuth()));
  }
  findings.push(await qmdFinding());

  findings.push(pickerFinding());
  findings.push(processTableFinding());
  findings.push(...(await shellFindings()));
  findings.push(globalConfigFinding(config));
  findings.push(await workspaceRegistryFinding());
  findings.push(...registryLockFindings());
  return findings;
}

/**
 * What this machine is called (design/0038-machine-bound-sessions/), and
 * where the name came from. Reported because the name is not cosmetic: it is
 * the second half of every session id allocated here (`workspace-7@gcp`), so
 * "what would my next session be called, and why?" must be answerable without
 * opening a session to find out. Never worse than `ok` — the name always
 * resolves, by construction. Doctor only reads: a name not yet pinned is
 * reported as the one the next verb that names this machine will store
 * (design/0085-machine-name-pinned/).
 */
function machineNameFinding({ name, pin, pinPath, derived }: MachineInspection): Finding {
  const origin = {
    override: 'from WARD_MACHINE',
    configured: 'configured',
    stored: `pinned in ${pinPath}`,
    hostname:
      pin.state === 'unreadable'
        ? `from this machine's ${derived.from}, because the pin cannot be read`
        : `from this machine's ${derived.from}; the first verb that names this machine pins it in ${pinPath}`,
  }[name.source];
  return {
    check: 'machine',
    severity: 'ok',
    message: `named '${name.name}' (${origin}) — session ids allocated here end '@${name.name}'`,
  };
}

/**
 * The pin's own conditions (design/0085-machine-name-pinned/), said only when
 * the pin is what names the machine — under `WARD_MACHINE` or a configured
 * name it answers nothing, so nothing about it is worth a line. Two are
 * worth one, both `warn` and never `error`, because the name still resolves:
 * this machine now derives a different name than the one pinned (a
 * deliberate rename, or a host reading that moved), and a pin that cannot be
 * read (the name is then derived on every run, and can follow the network
 * again). Each names `machine:` as the way to choose the name on purpose.
 */
function machinePinFindings({ name, pin, pinPath, derived }: MachineInspection): Finding[] {
  const check = 'machine pin';
  const choose = `set machine: in ${globalConfigPath()} to name this machine on purpose`;
  if (name.source === 'stored' && pin.state === 'read' && derived.name !== pin.name) {
    return [
      {
        check,
        severity: 'warn',
        message:
          `this machine's ${derived.from} now reads '${derived.host}', but its name stays ` +
          `pinned as '${pin.name}' (${pinPath}, derived from its ${pin.from} '${pin.host}'); ` +
          `session ids keep '@${pin.name}' — ${choose}`,
      },
    ];
  }
  if (name.source === 'hostname' && pin.state === 'unreadable') {
    return [
      {
        check,
        severity: 'warn',
        message:
          `${pinPath} cannot be read — ${pin.reason}; the name is derived on every run, so it ` +
          `can change with the network — ${choose}, or delete the file to pin a name again`,
      },
    ];
  }
  return [];
}

/**
 * The picker the emitted shell layer reaches for
 * (design/0025-fish-shell-layer/). Named here because §20's loop demands it:
 * `wrcd` with no argument and no fzf degrades to "no picker installed — name
 * one of these", and an unavailability another surface reports honestly must
 * be a condition doctor can name and explain. Never worse than `info` — the
 * shorthands all work by name without it, and choosing not to install a
 * fuzzy finder is a choice, not a fault.
 */
function pickerFinding(): Finding {
  const check = 'picker';
  return Bun.which('fzf', { PATH: process.env.PATH ?? '' }) === null
    ? {
        check,
        severity: 'info',
        message:
          'fzf not found — optional; the shell layer picks a repo or workspace with it ' +
          '(without it, wrcd/wwcd list the candidates and ask you to name one)',
      }
    : { check, severity: 'ok', message: 'fzf available — the shell layer can pick interactively' };
}

/**
 * Whether this machine can list its processes
 * (design/0127-doctor-and-wording-followups/). A task close checks that no
 * process stands in a worktree it removes (design/0126-close-refuses-running-process/),
 * and where the table cannot be read it proceeds unchecked and says so at
 * every close. Doctor says it once, with the reason, so the degraded gate is
 * known before a close meets it (§20). `warn`, never `error`: closes still
 * work, without that one check.
 */
export function processTableFinding(env: NodeJS.ProcessEnv = process.env): Finding {
  const check = 'processes';
  const probe = probeProcessTable(env);
  return 'unavailable' in probe
    ? {
        check,
        severity: 'warn',
        message:
          `this machine cannot list its processes (${probe.unavailable}) — ward task close ` +
          'cannot check for a process running in a worktree it removes, and proceeds unchecked, ' +
          'saying so at each close',
      }
    : {
        check,
        severity: 'ok',
        message:
          `processes listed ${probe.read} — ward task close checks for a process running in a ` +
          'worktree before it removes it',
      };
}

/**
 * The installed shell artifacts — the emitted fish layer and ward's fish
 * completions (design/0026-shell-staleness-doctor/). Machine-level, because
 * they are per-user machine state: the files live in the human's own shell
 * configuration, and doctor is the surface that works outside a workspace.
 *
 * They are checked at all because both are installed by REDIRECT, which makes
 * each a snapshot of the ward that emitted it — and the human-shell contract
 * expects the shorthand set to churn, an expectation that means nothing if
 * nobody can see that their copy has fallen behind. Surfaced, not nagged: a
 * stale file is `warn` with the exact re-run, and everything else is quieter.
 * Never `error` — a convenience cannot make a machine unhealthy (0024's
 * posture), and declining to install one is a choice, not a fault.
 *
 * Silence is the answer when this machine keeps no fish configuration at all:
 * doctor names conditions, and "you could install a fish layer" is not one on
 * a machine that does not run fish.
 */
async function shellArtifactFindings(): Promise<Finding[]> {
  const { configured, artifacts } = await inspectInstalledShellArtifacts();
  if (!configured && artifacts.every((artifact) => artifact.state === 'absent')) return [];
  return artifacts.map(shellArtifactFinding);
}

/**
 * Everything doctor says about the human's shell: the two whole-file
 * artifacts 0026 checks, the adopted shorthands
 * (design/0027-shell-adoption/), and the one condition that only exists
 * because both install styles do.
 *
 * One function because the three readings are one subject and share a gate:
 * a machine that keeps no fish configuration and has adopted nothing hears
 * nothing at all.
 */
async function shellFindings(): Promise<Finding[]> {
  const artifacts = await shellArtifactFindings();
  const adoption = await inspectAdoption(adoptionDir(undefined));
  return [...artifacts, ...adoptedShorthandFindings(adoption), ...shadowedFindings(adoption)];
}

/**
 * One finding per **adopted** shorthand, plus at most one dim line for the
 * rest (design/0027-shell-adoption/).
 *
 * Per alias, because that is the granularity the human adopted at: `wrr` can
 * be a year old while `wrcd` is this morning's, they live in different files,
 * and their remedies name different words. The alias that changed is the
 * whole finding — it names the alias, the file, the command that shows the
 * diff, and the command that takes ward's version — because those are exactly
 * the human's three choices (ignore it, see it, take it) and a finding that
 * offered fewer would be making one of them for them.
 *
 * A shorthand ward offers that nobody adopted is never a warning and never a
 * line of its own: declining to adopt is a choice, and the whole point of
 * adoption is that ward writes only what it was asked for. It gets one dim
 * info naming the set, on the same terms 0026 gives an uninstalled layer.
 */
function adoptedShorthandFindings(adoption: readonly ShorthandInspection[]): Finding[] {
  if (!fishConfigured() && adoption.every((seen) => seen.status === 'available')) return [];
  const findings = adoption
    .filter((seen) => seen.status !== 'available')
    .map(adoptedShorthandFinding);
  const available = adoption.filter((seen) => seen.status === 'available');
  if (available.length > 0) {
    findings.push({
      check: 'fish shorthands',
      severity: 'info',
      message:
        `${available.map((seen) => seen.name).join(', ')} not adopted — optional; ` +
        '`ward shell adopt fish` lists what is offered and adopts what you name ' +
        '(or use the always-fresh `ward shell init fish` layer instead)',
    });
  }
  return findings;
}

function adoptedShorthandFinding(seen: ShorthandInspection): Finding {
  const check = `fish shorthand ${seen.name}`;
  const own = seen.files[0];
  const path = own === undefined ? seen.name : own.path;
  switch (seen.status) {
    case 'current':
      return { check, severity: 'ok', message: `${path} — matches what this ward defines` };
    case 'changed': {
      const drifted = seen.files.filter((file) => file.state !== 'current');
      const kept = drifted.filter((file) => file.state === 'yours');
      return {
        check,
        severity: 'warn',
        message:
          `${seen.name} has changed — ${listPaths(drifted)} ` +
          `differ${drifted.length === 1 ? 's' : ''} from what this ward defines. ` +
          `See it: ward shell diff fish ${seen.name}. Take it: ward shell adopt fish ` +
          `${seen.name}. Or keep yours — nothing rewrites it but you` +
          (kept.length === 0
            ? ''
            : ` (${listPaths(kept)} carries no ward marker; adopting leaves it alone)`),
      };
    }
    case 'yours':
      // The claude-guidance idiom (0017), and 0026's posture verbatim: a file
      // ward did not write is somebody's arrangement, kept. Adoption is the
      // one verb that writes, and it declines this file too (§18).
      return {
        check,
        severity: 'info',
        message:
          `${path} is present but carries no ward marker — your own \`${seen.name}\`, kept; ` +
          `ward will not overwrite what it did not write (ward shell adopt fish ${seen.name} ` +
          "--force replaces it, if it was meant to be ward's)",
      };
    case 'unreadable':
      return {
        check,
        severity: 'warn',
        message:
          `${path} could not be read — ${reasonFor(seen)}; whether the adopted copy still ` +
          'matches this ward cannot be told from here',
      };
    // A shorthand nobody adopted is reported as part of the set, not alone.
    case 'available':
      return { check, severity: 'info', message: `${seen.name} not adopted` };
  }
}

/**
 * The one condition that exists only because both install styles do: fish
 * sources `conf.d/ward.fish` at startup, which DEFINES `wrcd`, and an
 * autoloaded `functions/wrcd.fish` is only ever consulted for a function that
 * is not defined yet. So an installed layer silently wins over every adopted
 * shorthand beside it.
 *
 * It is a warning rather than a note because the failure is invisible from
 * the shell: the human's own tracked file does nothing, and the shorthand
 * they are running is the layer's. §20's loop is explicit that a condition a
 * surface can honestly report must be one doctor names — and this one no
 * surface else can see. It is never an error: both files are conveniences.
 */
function shadowedFindings(adoption: readonly ShorthandInspection[]): Finding[] {
  const adopted = adoption.filter((seen) => seen.status === 'current' || seen.status === 'changed');
  const layer = fishArtifactSites()[0];
  if (adopted.length === 0 || layer === undefined || !existsSync(layer.path)) return [];
  const { path } = layer;
  return [
    {
      check: 'fish shorthands shadowed',
      severity: 'warn',
      message:
        `${path} defines ${adopted.map((seen) => seen.name).join(', ')} too, and wins — ` +
        'fish sources conf.d at startup and only autoloads a function that is not already ' +
        'defined, so the adopted files beside it never run. Keep one style: delete the layer ' +
        'to run what you adopted, or the adopted files to run the always-fresh layer',
    },
  ];
}

function listPaths(files: readonly { readonly relativePath: string }[]): string {
  return files.map((file) => file.relativePath).join(', ');
}

function reasonFor(seen: ShorthandInspection): string {
  return seen.files.find((file) => file.reason !== undefined)?.reason ?? 'unknown';
}

function shellArtifactFinding(artifact: InstalledArtifact): Finding {
  const check = artifact.what;
  const install = `${artifact.command} > ${artifact.path}`;
  switch (artifact.state) {
    case 'absent':
      return {
        check,
        severity: 'info',
        message: `not installed — optional; ward emits it and you redirect: ${install}`,
      };
    case 'current':
      return {
        check,
        severity: 'ok',
        message: `${artifact.path} — matches what this ward emits`,
      };
    case 'bootstrap':
      return {
        check,
        severity: 'ok',
        message:
          `${artifact.path} — a lazy bootstrap: it runs ${artifact.command} and sources ` +
          'the result, so every shell gets what its ward emits — nothing here to go stale',
      };
    case 'stale':
      return {
        check,
        severity: 'warn',
        message:
          `${artifact.path} differs from what this ward emits — the installed copy is a ` +
          `snapshot of an earlier ward; re-emit it: ${install}`,
      };
    case 'foreign':
      // The honest reading, and the reason it is not a warning: a file ward
      // did not write is somebody's own arrangement (the claude-guidance
      // idiom), and telling them to redirect over it would be Ward writing
      // into a human's shell configuration by proxy (§18).
      return {
        check,
        severity: 'info',
        message:
          `${artifact.path} is present but is not ward's emission — your own file, kept; ` +
          `ward will not tell you to overwrite what it did not write (were it meant to be ` +
          `ward's, ${install} replaces it)`,
      };
    case 'unreadable':
      return {
        check,
        severity: 'warn',
        message:
          `${artifact.path} could not be read — ${artifact.reason}; whether the installed ` +
          'copy is current cannot be told from here',
      };
  }
}

/**
 * The registry's own write lock, on the same terms as the store's: a held
 * lock is normal and brief, a stale one is the wedged-looking condition
 * doctor exists to explain. It is named here because the lock's own refusal
 * says "ward doctor names the lock's state" — a promise that must be true at
 * every site that borrows the primitive (§20's loop). Nothing is reported
 * when no lock file exists, which is almost always.
 */
function registryLockFindings(): Finding[] {
  const check = 'workspace registry lock';
  const path = registryLockPath();
  const seen = inspectLock(path);
  if (!seen.present) return [];
  const held = seen.heldMs === undefined ? '' : ` for ${Math.round(seen.heldMs / 1000)}s`;
  const holder =
    seen.holder === undefined
      ? 'an unreadable holder'
      : `pid ${seen.holder.pid} (ward ${seen.holder.verb}, ${seen.holder.caller})`;
  return [
    seen.verdict === 'live'
      ? {
          check,
          severity: 'info',
          message: `held by ${holder}${held} — a concurrent registry write is in flight`,
        }
      : {
          check,
          severity: 'warn',
          message:
            `stale — left by ${holder}${held}; the next registry write takes it over, ` +
            `and deleting ${path} is also safe`,
        },
  ];
}

/**
 * The global state is machine-level, so it is checked with the machine
 * (design/0024-global-config-registry/) — and it is checked at all because of
 * §20's loop: both files degrade silently to "no preferences" / "no registry"
 * at the point of use, and a degradation the diagnostic surface cannot
 * explain trains the human to distrust both. Nothing here is ever an error:
 * global state holds conveniences only, so its worst state costs a shortcut.
 */
function globalConfigFinding({ config, read }: ConfigInspection): Finding {
  const check = 'global config';
  const file = globalConfigPath();
  if (read.state === 'absent') {
    return { check, severity: 'info', message: `none at ${file} — Ward's defaults apply` };
  }
  if (read.state === 'unreadable') {
    return {
      check,
      severity: 'warn',
      message: `${file} could not be read — ${read.reason}; Ward's defaults apply meanwhile`,
    };
  }
  return {
    check,
    severity: 'ok',
    message: `${file} — repo.refresh.stash ${config.repo.refresh.stash}`,
  };
}

function globalConfigPath(): string {
  return join(configDir(), globalConfigType.relPath);
}

/**
 * The registry's own health: how many workspaces answer from anywhere, which
 * is the default, and how many entries point at a path that no longer holds a
 * workspace. Stale entries are warn — nothing is blocked (resolution skips
 * them), but they are the one state a human should act on, and the remedy is
 * one verb.
 */
async function workspaceRegistryFinding(): Promise<Finding> {
  const check = 'workspace registry';
  const file = registryPath();
  const read = await readRegistry();
  if (read.state === 'absent') {
    return {
      check,
      severity: 'info',
      message:
        `no registry at ${file} — ward answers from inside a workspace; register one to be ` +
        'answerable from anywhere: ward workspace register [PATH]',
    };
  }
  if (read.state === 'unreadable') {
    return {
      check,
      severity: 'warn',
      message:
        `${file} could not be read — ${read.reason}; ward still works from inside a workspace, ` +
        'and deleting the file loses only the shortcuts',
    };
  }
  const listings = await listWorkspaces();
  const stale = listings.filter((entry) => entry.stale);
  const fallback = resolutionOrder(listings)[0];
  const answer =
    fallback === undefined
      ? 'none can answer from outside a workspace'
      : `'${fallback.name}' answers from outside a workspace`;
  if (stale.length > 0) {
    return {
      check,
      severity: 'warn',
      message:
        `${listings.length} registered, ${stale.length} stale (${stale
          .map((entry) => entry.name)
          .join(', ')}) — no workspace at their paths; drop one: ` +
        `ward workspace unregister ${stale[0]?.name}`,
    };
  }
  return { check, severity: 'ok', message: `${listings.length} registered — ${answer}` };
}

/**
 * Presence and health are different findings (the git / git identity idiom):
 * the motivating incident (design/0010-doctor-forge-auth/) was a broken
 * token — status degraded to "forge state unavailable (gh)" while doctor
 * green-lit the installed binary. Unauthenticated is warn, not error:
 * nothing is blocked (every verb degrades honestly), but an
 * installed-and-broken tool is likelier a misconfiguration than a choice,
 * and catching that is what doctor is for. A cut check is info: doctor
 * could not verify, and claiming broken would be a guess — doctor reports,
 * it never guesses.
 */
function ghAuthFinding(auth: ForgeAuth): Finding {
  switch (auth) {
    case 'authenticated':
      return {
        check: 'gh auth',
        severity: 'ok',
        message: 'authenticated — live forge state available',
      };
    case 'unauthenticated':
      return {
        check: 'gh auth',
        severity: 'warn',
        message:
          'installed but cannot reach the forge — forge state will be unavailable; run: gh auth login',
      };
    case 'unverified':
      return {
        check: 'gh auth',
        severity: 'info',
        message: 'auth check gave no answer in time — cannot verify forge access from here',
      };
  }
}

/**
 * qmd, the optional tool `ward search` runs on (design/0095-record-search/):
 * info when absent, never warn — nothing is broken without it, and the search
 * still answers with the grep to run.
 */
async function qmdFinding(): Promise<Finding> {
  const exe = qmdExecutable();
  if (exe === null) {
    return {
      check: 'qmd',
      severity: 'info',
      message: `qmd not found — optional; ward search uses it to search the record: ${QMD_INSTALL}`,
    };
  }
  const version = await qmdVersion(exe);
  return { check: 'qmd', severity: 'ok', message: version ?? 'qmd available' };
}

/**
 * Where this workspace's own qmd index stands (design/0095-record-search/),
 * read with `collection show`, which never creates the index: doctor reports
 * and the first `ward search` creates. Every state is info at worst — the
 * index is a derived convenience, and each one names what the next search
 * will do about it.
 */
async function recordIndexFindings(root: string, id: string): Promise<Finding[]> {
  const exe = qmdExecutable();
  if (exe === null) return [];
  const check = 'record index';
  const index = indexName(id);
  try {
    const registered = await readRegistration(exe, index, root);
    if (registered === null) {
      return [
        {
          check,
          severity: 'info',
          message: `${index} not created yet — the first ward search creates it (keyword only)`,
        },
      ];
    }
    if (registered.path !== root) {
      return [
        {
          check,
          severity: 'info',
          message:
            `${index} stands at ${registered.path} — the next ward search moves it here ` +
            '(a moved workspace, or a second clone of it)',
        },
      ];
    }
    if (registered.pattern !== RECORD_MASK) {
      return [
        {
          check,
          severity: 'info',
          message: `${index} indexes another set of record files — the next ward search re-registers it`,
        },
      ];
    }
    return [{ check, severity: 'ok', message: `${index} indexes this workspace's record` }];
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    return [{ check, severity: 'info', message: `could not read ${index}: ${said}` }];
  }
}

// -- workspace integrity --------------------------------------------------

async function workspaceChecks(
  root: string,
  config: GlobalConfig,
  now: Date,
): Promise<{ findings: Finding[]; agent: ResolvedAgentConfig; workspaceId: string | null }> {
  const findings: Finding[] = [];

  const record = await checkDocument(findings, root, workspaceRecordType, 'workspace record');
  if (record !== null) {
    findings.push(
      record.wardVersion === pkg.version
        ? {
            check: 'version stamp',
            severity: 'ok',
            message: `stamped by ward ${record.wardVersion}`,
          }
        : {
            check: 'version stamp',
            severity: 'info',
            message:
              `workspace stamped by ward ${record.wardVersion}; this CLI is ${pkg.version} — ` +
              'artifact-only skew, nothing blocked',
          },
    );
    findings.push(formatFinding(record.format ?? 0));
    findings.push(workspaceIdFinding(record.id));
  }

  const catalog = await checkDocument(findings, root, catalogType, 'artifact-type catalog');
  if (catalog !== null) {
    findings.push({
      check: 'artifact-type catalog',
      severity: 'ok',
      message: `${catalog.artifactTypes.length} registered artifact types`,
    });
  }

  findings.push(...(await baselineChecks(root)));
  findings.push(claudeGuidanceFinding(root));
  findings.push(await standingProjectFinding(root));
  findings.push(...(await legacyBareTaskFinding(root)));
  findings.push(...(await roomCollisionFindings(root)));
  findings.push(...(await sharedHandleFindings(root)));
  findings.push(...(await floorCollisionFindings(root)));
  findings.push(...(await claimFindings(root)));
  findings.push(...(await floorIdentityFindings(root)));
  findings.push(...(await floorManifestFindings(root)));
  findings.push(...(await floorViewFindings(root)));
  findings.push(...(await orphanFloorFindings(root)));
  findings.push(...(await staleViewFindings(root)));
  findings.push(...(await briefFindings(root)));
  findings.push(...(await handOffFindings(root)));
  findings.push(...(await reflectionDueFindings(root, now)));
  findings.push(...(await dreamDueFindings(root, now)));
  findings.push(...(await floorSizeOffFindings(root)));

  // The agent configuration, resolved from the record just validated above
  // and the global config already read — never from a second read of either.
  // A record that would not parse is already an error finding, and its agent
  // block is simply not there: the workspace layer drops out and the global
  // one answers, which is the honest resolution rather than a second complaint
  // about the same broken file.
  const agent = resolveAgentConfig({ workspace: record?.agent, global: config.agent });
  findings.push(agentConfigFinding(agent));
  findings.push(agentCommandFinding(root, agent));
  findings.push(atStartFinding(config.whoami.atStart, agent));
  // The detached host joined against every session record
  // (design/0031-detached-session-hosting/): reported, never repaired.
  findings.push(...(await hostFindings(root, record?.id, agent.host)));
  // Rex beside it (design/0125-rex-host-real-workspace/): said only on a
  // machine that places runs there, or where an open record names it.
  findings.push(...(await rexFindings(root, record?.id, agent.host)));
  findings.push(...(await restartNoticeFindings(record?.id)));
  if (record?.id !== undefined) findings.push(...(await recordIndexFindings(root, record.id)));

  const ignoreFile = join(root, '.gitignore');
  const ignoreLines = existsSync(ignoreFile)
    ? new Set((await readFile(ignoreFile, 'utf8')).split('\n'))
    : new Set<string>();
  // `/worktrees/` is expected only while the directory exists
  // (design/0057-context-from-root/): once it is retired, its line goes too.
  const expectedIgnores = [
    ...IGNORE_LINES,
    ...(existsSync(join(root, LEGACY_WORKTREES_DIR)) ? [LEGACY_WORKTREES_IGNORE] : []),
  ];
  const missingIgnores = expectedIgnores.filter((line) => !ignoreLines.has(line));
  findings.push(
    missingIgnores.length === 0
      ? { check: 'ignore policy', severity: 'ok', message: 'checkouts and scratch are ignored' }
      : {
          check: 'ignore policy',
          severity: 'warn',
          message:
            `.gitignore is missing ${missingIgnores.join(', ')} — ` +
            'bring the workspace to this release: ward workspace upgrade',
        },
  );

  const tracked = existsSync(join(root, '.git')) && hasCommits(root);
  findings.push(
    tracked
      ? { check: 'version control', severity: 'ok', message: 'workspace tracks itself in git' }
      : {
          check: 'version control',
          severity: 'warn',
          message:
            'workspace is not tracked in git — bring the workspace to this release: ' +
            'ward workspace upgrade',
        },
  );
  if (record !== null && tracked) {
    findings.push(mainLineFinding(root, record.mainLine));
  }

  findings.push(storeLockFinding(root));
  findings.push(...telemetryFindings(root));

  for (const name of listRepositoryNames(root)) {
    findings.push(...(await repositoryChecks(root, name)));
  }
  findings.push(...repositoryCommandFindings(root, config.repositories));

  findings.push(...(await worktreeChecks(root)));
  findings.push(...(await worktreePlacementFindings(root)));
  findings.push(...(await strayLinkFindings(root)));

  return { findings, agent, workspaceId: record?.id ?? null };
}

/**
 * Floors due a reflection (design/0113-reflection-due/), one `warn` each with
 * the command that reads what the reflection would cover. A warning, never an
 * error: an unreflected floor is work waiting, not a broken workspace, so it
 * never makes doctor unhealthy. The answer is `reflectionsDue`, the one the
 * status row and the task-close line give. A workspace below the cadence's
 * format level gets no finding, as before that level existed.
 */
async function reflectionDueFindings(root: string, now: Date): Promise<Finding[]> {
  const recorded = readFormat(root);
  if (recorded.state === 'level' && recorded.level < CADENCE_FORMAT_LEVEL) return [];
  let due: ReflectionDue[];
  try {
    due = await reflectionsDue(root, now);
  } catch {
    return []; // a record that will not read is its own finding elsewhere
  }
  return due.map((floor) => ({
    check: 'reflection due',
    severity: 'warn' as const,
    message:
      `floor ${floor.floor} is due a reflection: ${dueClause(floor)} (cadence: ` +
      `${cadenceClause(floor.cadence)}) — read what it would cover: ${floor.command}`,
  }));
}

/**
 * Hand-offs no session has picked up (design/0100-hand-off-waiting/), one
 * finding per floor that has them to do. A hand-off is typed to a floor's
 * attending only when its run is live where Ward can reach it; otherwise it
 * waits in the record, and nothing else would say so, because Ward runs
 * nothing between invocations. Information while it is fresh, a warning once
 * the oldest has waited a day. Never repaired: picking a hand-off up is
 * opening its session, which is the floor's act.
 */
async function handOffFindings(root: string): Promise<Finding[]> {
  const check = 'hand-offs';
  let floors: WaitingFloor[];
  try {
    floors = await waitingHandOffs(root);
  } catch {
    return []; // a record that will not read is its own finding elsewhere
  }
  return floors.map(({ floor, waiting, overdue }) => {
    const first = waiting[0];
    const listed = waiting
      .map((standing) => {
        const age = waitedFor(standing.record.sentAt);
        return age === undefined ? standing.address : `${standing.address} (${age})`;
      })
      .join(', ');
    return {
      check,
      severity: overdue ? ('warn' as const) : ('info' as const),
      message:
        `floor ${floor} has ${waiting.length} hand-off${waiting.length === 1 ? '' : 's'} no ` +
        `session has picked up: ${listed} — the floor's attending reads them with ward task ` +
        `dispatches --to ${floor} --state pending, and picks one up by opening its session: ` +
        `ward session open --task ${first?.address ?? 'ADDRESS'}`,
    };
  });
}

/**
 * Whether the floors' notes are due a dream (design/0114-dream/): one line,
 * a warning with the command to run when they are, and never an error —
 * untidy notes are not ill health, and the workspace stays healthy. Silent
 * while a dream is open or the cadence is off, and when it cannot be read.
 */
async function dreamDueFindings(root: string, now: Date): Promise<Finding[]> {
  let due: DreamDue | undefined;
  try {
    due = await dreamDue(root, now);
  } catch {
    return []; // a record that will not read is its own finding elsewhere
  }
  if (due === undefined) return [];
  const reasons = [
    ...due.over.map(
      (floor) =>
        `floor ${floor.floor}'s notes are ${floor.bytes} bytes, past its size of ${floor.limit}` +
        ` (${floor.from === 'floor' ? "the floor's own" : floor.from === 'workspace' ? "the workspace's" : "Ward's default"})`,
    ),
    ...(due.days === undefined
      ? []
      : [
          `${due.days} days since ${due.since === undefined ? 'the workspace began' : 'the last dream of every floor'}, and the notes have changed since`,
        ]),
  ];
  return [
    {
      check: 'dream due',
      severity: 'warn',
      message: `the notes are due a dream: ${reasons.join('; ')} — read what there is with ward dream packet, then: ${due.command}`,
    },
  ];
}

/**
 * Floors whose record still turns their dream size off
 * (design/0130-floor-size-and-brief-append/): a floor may raise or lower its
 * size but never turn it off, so such a record is read as the workspace's
 * size. One line for all of them, a warning with the command that clears
 * each: the record says something Ward no longer does.
 */
async function floorSizeOffFindings(root: string): Promise<Finding[]> {
  let floors: number[];
  try {
    floors = await floorsSizedOff(root);
  } catch {
    return []; // a record that will not read is its own finding elsewhere
  }
  if (floors.length === 0) return [];
  const named = floors.map((floor) => `floor ${floor}`).join(', ');
  const clear = floors
    .map((floor) => `ward dream cadence --floor ${floor} --bytes default`)
    .join('; ');
  return [
    {
      check: 'dream size',
      severity: 'warn',
      message:
        `${named} ${floors.length === 1 ? 'has its' : 'have their'} dream size recorded as off, ` +
        "which a floor may no longer do — held to the workspace's size instead; clear it: " +
        clear,
    },
  ];
}

/**
 * The agent configuration as it resolves in THIS workspace, per key with the
 * layer that answered (design/0028-agent-configuration/). It is a finding at
 * all because the resolution is the one thing a two-axis configuration makes
 * hard to see: the value lives in one of two files, and "which model will
 * actually run here?" is otherwise a question a human answers by opening both
 * and applying the precedence rule in their head. Doctor is where Ward already
 * answers questions about the caller's own setup, so it answers this one too —
 * reported, never repaired, and never an error: an unconfigured agent is the
 * ordinary state, not a fault.
 *
 * Info when nothing is configured on either axis, ok when something is — the
 * same distinction the global-config finding draws, for the same reason: `ok`
 * says "you have this and it is fine", `info` says "you have none of this, and
 * here is where it would go".
 */
function agentConfigFinding(agent: ResolvedAgentConfig): Finding {
  const check = 'agent configuration';
  const configured = [
    agent.harness,
    agent.host,
    agent.model,
    agent.effort,
    agent.args,
    agent.command,
  ].some((key) => key.provenance === 'workspace' || key.provenance === 'global');
  const summary = [
    describeKey('harness', agent.harness),
    describeKey('host', agent.host),
    describeKey('model', agent.model),
    describeKey('effort', agent.effort),
    describeKey('args', agent.args, renderArgs),
    describeKey('command', agent.command, renderArgs),
  ].join(' · ');
  return configured
    ? { check, severity: 'ok', message: summary }
    : {
        check,
        severity: 'info',
        message:
          `${summary} — nothing configured; set your defaults in ${globalConfigPath()} ` +
          `(agent.model, agent.effort, agent.args, agent.command) and override them per workspace in ` +
          `${workspaceRecordType.relPath}`,
      };
}

/**
 * One resolved key, for the human. An absent key reads as "not set" and
 * carries no provenance, because there is nothing to attribute — which is also
 * the point the whole entry turns on: absent is not a default, and the launch
 * will pass no flag for it.
 */
function describeKey<T>(
  name: string,
  resolved: Resolved<T>,
  render: (value: T) => string = String,
): string {
  if (resolved.provenance === 'absent') return `${name} not set`;
  return `${name} ${render(resolved.value)} (${sourceWord(resolved.provenance)})`;
}

function sourceWord(provenance: Exclude<AgentProvenance, 'absent'>): string {
  return { workspace: 'this workspace', global: 'global config', default: "ward's default" }[
    provenance
  ];
}

function renderArgs(args: readonly string[]): string {
  return args.length === 0 ? 'none' : args.join(' ');
}

/**
 * Whether a session Ward launches is shown `ward whoami` at its start
 * (design/0106-whoami-at-start/), and what would stop it. Three ways it does
 * not happen, each one a human can otherwise only discover by noticing an
 * absence: the preference is off; the configured harness is one Ward cannot
 * pass a command to; `agent.args` carries a `--settings` of its own, which
 * Claude Code reads in place of the one Ward passes — and with it goes the
 * title setting a named run relies on (design/0078-task-named-windows/); or,
 * for pi, the extension that carries the command is missing from this build
 * (design/0108-pi-start-statement/), and Ward then passes nothing rather
 * than a path pi would refuse to start with.
 */
function atStartFinding(on: boolean, agent: ResolvedAgentConfig): Finding {
  const check = 'whoami at start';
  const off = `whoami.atStart: false in ${globalConfigPath()}`;
  if (!on) {
    return {
      check,
      severity: 'info',
      message: `off (${off}) — a launched session is not shown ward whoami, and asks for itself`,
    };
  }
  const harness = agent.harness.provenance === 'absent' ? 'claude' : agent.harness.value;
  if (harness === 'pi') return piAtStartFinding(check, off);
  if (harness !== 'claude') {
    return {
      check,
      severity: 'info',
      message:
        `not passed to the ${harness} harness yet — a ${harness} session runs ward whoami ` +
        'itself, as the workspace guidance asks',
    };
  }
  const args = agent.args.provenance === 'absent' ? [] : agent.args.value;
  if (args.some((arg) => arg === '--settings' || arg.startsWith('--settings='))) {
    return {
      check,
      severity: 'warn',
      message:
        'agent.args passes --settings, and Claude Code reads only the last --settings it is ' +
        'given: the settings Ward passes a run (ward whoami at start, and the title setting of ' +
        'a named run) are dropped — move those settings into a settings file of your own, or ' +
        'accept the loss',
    };
  }
  return {
    check,
    severity: 'ok',
    message:
      'a session Ward launches is shown ward whoami when it starts, resumes, or loses its ' +
      `earlier turns to a clear or a compaction — turn it off with ${off}`,
  };
}

/** The pi half of {@link atStartFinding}: passed in an extension of this build, when it is here. */
function piAtStartFinding(check: string, off: string): Finding {
  if (piAtStartExtension() === null) {
    return {
      check,
      severity: 'warn',
      message:
        `the pi extension that carries it is missing from this build (${PI_AT_START_EXTENSION}), ` +
        'so a pi session is passed nothing and runs ward whoami itself, as the workspace ' +
        'guidance asks',
    };
  }
  return {
    check,
    severity: 'ok',
    message:
      'a pi session Ward launches is shown ward whoami when it starts or resumes, after /new, ' +
      `/resume or /fork, and after a compaction, by an extension passed with the run ` +
      `(${PI_AT_START_EXTENSION}) — turn it off with ${off}`,
  };
}

/**
 * Whether the command that would start the harness HERE can actually be
 * found (design/0035-agent-command/) — the launch's first failure, diagnosed
 * before a `session open` dies on it. Read through the same `claudeCommand`
 * the launch spawns, so doctor and the launch always describe the same
 * program: the `WARD_CLAUDE_BIN` override, else the configured
 * `agent.command`, else the adapter's default `claude`. The lookup stands in
 * the workspace root, where a launched workspace session stands; a relative
 * program is judged from there.
 *
 * Warn, never error: a workspace whose harness cannot be started is still a
 * healthy RECORD — what is broken is this machine's way of reaching the CLI,
 * and the finding names both the program and the key that fixes it. The
 * unconfigured case is checked too, because "`claude` is not on PATH, set
 * agent.command" is precisely the diagnosis a machine that needs the key is
 * waiting for.
 */
function agentCommandFinding(root: string, agent: ResolvedAgentConfig): Finding {
  const check = 'agent command';
  // The command speaks for the RESOLVED harness's adapter: its default program
  // and its own override env var, so the day pi is the workspace's harness the
  // finding names `pi` and `WARD_PI_BIN`, not claude's.
  const adapter = adapterNamed(
    agent.harness.provenance === 'absent' ? 'claude' : agent.harness.value,
  );
  const configured = agent.command.provenance === 'absent' ? undefined : agent.command.value;
  const { command, source } = harnessCommand(adapter, configured);
  const program = command[0] ?? '';
  const origin =
    source === 'override'
      ? adapter.binEnvVar
      : source === 'default' || agent.command.provenance === 'absent'
        ? `the ${adapter.name} adapter's default`
        : sourceWord(agent.command.provenance);
  const found = locateProgram(program, root);
  if (found !== null) {
    return { check, severity: 'ok', message: `${command.join(' ')} (${origin}) — ${found}` };
  }
  const remedy =
    source === 'configured'
      ? `fix the program, or the agent.command that names it`
      : `set agent.command in ${globalConfigPath()} — for example [npx, ${adapter.name}] where ` +
        `${adapter.name} is reached through a launcher — or override it per workspace in ` +
        workspaceRecordType.relPath;
  return {
    check,
    severity: 'warn',
    message:
      `${program} (${origin}) is not on PATH and not a file — ward session open would fail ` +
      `to start the agent; ${remedy}`,
  };
}

/**
 * The store write lock, named (§20): a held lock is normal and brief; a
 * stale one is exactly the wedged-looking condition doctor exists to
 * explain. Warn, never error — the next write takes a stale lock over by
 * itself, so nothing is blocked
 * (design/0013-telemetry-and-serialized-writes/).
 */
function storeLockFinding(root: string): Finding {
  const check = 'store lock';
  const seen = inspectStoreLock(root);
  if (!seen.present) {
    return { check, severity: 'ok', message: 'no writer holds the store lock' };
  }
  const holder =
    seen.holder === undefined
      ? 'an unreadable holder'
      : `pid ${seen.holder.pid} (ward ${seen.holder.verb}, ${seen.holder.caller})`;
  const held = seen.heldMs === undefined ? '' : ` for ${Math.round(seen.heldMs / 1000)}s`;
  return seen.verdict === 'live'
    ? {
        check,
        severity: 'info',
        message: `held by ${holder}${held} — concurrent writes are waiting their turn`,
      }
    : {
        check,
        severity: 'warn',
        message:
          `stale — left by ${holder}${held}; the next write takes it over, ` +
          'and deleting .ward/store.lock is also safe',
      };
}

/**
 * Telemetry must stay local (§4): a tracked telemetry file is one push from
 * leaving the workspace, which is exactly the leak the human-shell contract
 * forbids — the one condition worth a warning. Untracked is the healthy
 * state; a workspace with no telemetry yet has nothing to report.
 */
function telemetryFindings(root: string): Finding[] {
  const check = 'telemetry';
  const tracked = git(root, 'ls-files', '--', '.ward/telemetry').stdout.trim();
  if (tracked !== '') {
    return [
      {
        check,
        severity: 'warn',
        message:
          'usage telemetry is tracked in the workspace history — it is local and personal, ' +
          'never shared; untrack it: git rm -r --cached .ward/telemetry',
      },
    ];
  }
  if (!existsSync(join(root, '.ward', 'telemetry'))) return [];
  return [{ check, severity: 'ok', message: 'usage telemetry stays local (untracked)' }];
}

/**
 * Installed-artifact baselines, read-only: customization is the yours-tier
 * working as intended (info, never a warning); a missing artifact is either
 * drift or deliberate departure, and doctor reports rather than guesses
 * (intent/01-concepts/06-workspace-lifecycle.md, the repair posture).
 */
async function baselineChecks(root: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  if (!existsSync(join(root, baselinesType.relPath))) {
    findings.push({
      check: 'installed baselines',
      severity: 'info',
      message: 'no baseline record — created by an older ward; ward workspace upgrade starts one',
    });
    return findings;
  }
  const baselines = await checkDocument(findings, root, baselinesType, 'installed baselines');
  if (baselines === null) return findings;
  for (const artifact of baselines.artifacts) {
    const check = `baseline ${artifact.path}`;
    const file = join(root, artifact.path);
    if (!existsSync(file)) {
      findings.push({
        check,
        severity: 'warn',
        message:
          'installed artifact is missing — deliberate departure, or drift; ' +
          'ward workspace upgrade reinstalls the default',
      });
      continue;
    }
    findings.push(
      (await sha256OfFile(file)) === artifact.sha256
        ? {
            check,
            severity: 'ok',
            message: `untouched since install (ward ${artifact.wardVersion})`,
          }
        : {
            check,
            severity: 'info',
            message: `customized since install (ward ${artifact.wardVersion}) — yours to shape`,
          },
    );
  }
  return findings;
}

/**
 * The CLAUDE.md bridge (design/0017-claude-md-symlink/): creation symlinks
 * Claude Code's expected filename onto the harness-neutral AGENTS.md. Absent
 * is the pre-0017 workspace — the first workspace-migration target; the
 * upgrade machinery that will carry the link there does not exist yet, so
 * doctor names the gap with its one-line remedy (§20). A regular file or a
 * link aimed elsewhere is the human's own arrangement — info like any
 * customization (the yours-tier working as intended), named for the drift a
 * second guidance surface can hide (§16), never an instruction to delete
 * their content. Nothing here is broken, so nothing is ever warn or error.
 */
function claudeGuidanceFinding(root: string): Finding {
  const check = 'claude guidance';
  switch (inspectClaudeGuidance(root)) {
    case 'linked':
      return {
        check,
        severity: 'ok',
        message: 'CLAUDE.md → AGENTS.md — Claude Code reads the workspace guidance',
      };
    case 'absent':
      return {
        check,
        severity: 'info',
        message:
          'no CLAUDE.md — Claude Code will not find the workspace guidance; add the bridge: ' +
          'ln -s AGENTS.md CLAUDE.md (a future workspace upgrade will carry this)',
      };
    case 'file':
      return {
        check,
        severity: 'info',
        message:
          'CLAUDE.md is a regular file, not a link to AGENTS.md — your own arrangement, kept; ' +
          'two guidance surfaces drift apart unless tended together',
      };
    case 'elsewhere':
      return {
        check,
        severity: 'info',
        message:
          'CLAUDE.md is a symlink aimed away from AGENTS.md — your own arrangement, kept; ' +
          'Claude Code reads that target instead of the workspace guidance',
      };
  }
}

/**
 * The floor manifests (design/0055-floor-manifests/): every floor that is not
 * closed carries `AGENTS.md`, a `CLAUDE.md` link onto it, and `notes.md`. One
 * `ok` finding when all of them do; otherwise one `info` per floor naming what
 * it lacks, with the remedy that backfills it — nothing is broken (a session
 * on that floor still works, it just loads less), so never warn. A
 * `CLAUDE.md` of the floor's own is named the way the root's is, never as
 * something to delete. Closed floors are not asked about: no session loads a
 * closed floor's manifest, so its absence is not drift.
 */
async function floorManifestFindings(root: string): Promise<Finding[]> {
  const check = 'floor manifests';
  let floors: Awaited<ReturnType<typeof readProjects>>;
  try {
    floors = (await readProjects(root)).filter((project) => carriesManifest(project.record));
  } catch {
    return []; // an unreadable project record is already reported by the checks above
  }
  const findings: Finding[] = [];
  for (const project of floors) {
    const paths = floorManifestPaths(project.dir);
    const gaps: string[] = [];
    if (!existsSync(join(root, paths.agents))) gaps.push('no AGENTS.md');
    switch (inspectClaudeGuidance(join(root, paths.dir))) {
      case 'linked':
        break;
      case 'absent':
        gaps.push('no CLAUDE.md link');
        break;
      case 'file':
        gaps.push('CLAUDE.md is a regular file of its own (kept)');
        break;
      case 'elsewhere':
        gaps.push('CLAUDE.md links away from AGENTS.md (kept)');
        break;
    }
    if (!existsSync(join(root, paths.notes))) gaps.push('no notes.md');
    if (gaps.length === 0) continue;
    const missing = gaps.some((gap) => gap.startsWith('no '));
    findings.push({
      check,
      severity: 'info',
      message:
        `floor ${project.record.floor} (${project.dir}/): ${gaps.join(', ')}` +
        (missing ? ' — backfill it: ward workspace upgrade' : ''),
    });
  }
  if (findings.length > 0) return findings;
  return [
    {
      check,
      severity: 'ok',
      message:
        `${floors.length} open floor${floors.length === 1 ? '' : 's'} carr` +
        `${floors.length === 1 ? 'ies' : 'y'} AGENTS.md, CLAUDE.md, and notes.md`,
    },
  ];
}

/**
 * Each open floor's view, `floors/<N>-<slug>/` (design/0057-context-from-root/):
 * `info` per floor whose view is missing or whose links do not resolve to
 * its record, with the upgrade as the remedy — the view is derived, so
 * nothing is broken that the next converge does not put right, except a link
 * a human aimed elsewhere, which is named and kept.
 */
async function floorViewFindings(root: string): Promise<Finding[]> {
  const check = 'floor views';
  let floors: Awaited<ReturnType<typeof readProjects>>;
  try {
    floors = (await readProjects(root)).filter(carriesView);
  } catch {
    return []; // an unreadable project record is already reported above
  }
  const findings: Finding[] = [];
  for (const project of floors) {
    const gaps = floorViewGaps(root, project);
    if (gaps.length === 0) continue;
    findings.push({
      check,
      severity: 'info',
      message:
        `floor ${project.record.floor} (${floorViewDir(project.dir)}/): ${gaps.join(', ')} — ` +
        'establish it: ward workspace upgrade',
    });
  }
  if (findings.length > 0) return findings;
  return [
    {
      check,
      severity: 'ok',
      message: `${floors.length} open floor${floors.length === 1 ? '' : 's'} viewed under floors/`,
    },
  ];
}

/**
 * Floor directories with no project record (design/0080-floor-rename/): a
 * write under a floor's old name, made on another machine before its rename
 * reached it. Every reader of the floors stops at one, so it is a `warn` with
 * the act that settles it: the upgrade folds it into the floor holding its
 * number, or — with no single floor on that number — it is the human's.
 */
async function orphanFloorFindings(root: string): Promise<Finding[]> {
  const check = 'floor records';
  return (await orphanFloorDirs(root)).map((orphan) => ({
    check,
    severity: 'warn' as const,
    message:
      orphan.into === undefined
        ? `${orphan.dir}/ holds no project.md, and no single floor stands on its number to ` +
          'fold it into — give it its record back, or move what it holds onto a floor by hand'
        : `${orphan.dir}/ holds no project.md — a write under floor ${orphan.floor}'s old name; ` +
          `fold it into ${orphan.into}/: ward workspace upgrade`,
  }));
}

/**
 * Directories under `floors/` that are no open floor's view
 * (design/0080-floor-rename/): what a rename leaves behind on a machine that
 * has not yet converged. Only Ward's links in it is `info` — the upgrade
 * retires it; anything else is a `warn` naming each thing, since the upgrade
 * keeps the view while it holds what may be someone's only copy of some work.
 * Silent when every view matches an open floor.
 */
async function staleViewFindings(root: string): Promise<Finding[]> {
  const check = 'stale floor views';
  let views: Awaited<ReturnType<typeof staleViews>>;
  try {
    views = await staleViews(root);
  } catch {
    return []; // an unreadable floor record is reported above
  }
  return views.map((view) =>
    view.others.length === 0
      ? {
          check,
          severity: 'info' as const,
          message: `${view.dir}/ matches no open floor and holds only Ward's links — retire it: ward workspace upgrade`,
        }
      : {
          check,
          severity: 'warn' as const,
          message:
            `${view.dir}/ matches no open floor, and holds what is not Ward's: ` +
            `${view.others.join(', ')} — move or remove each, then: ward workspace upgrade`,
        },
  );
}

/**
 * The standing workspace project
 * (design/0018-standing-workspace-project/), which is the **ground floor** —
 * floor 0 in every workspace (design/0041-ground-floor/). Three states worth
 * reporting, and each names the act that settles it, never runs it (doctor is
 * report-only):
 * - absent — the pre-0018 workspace, a migration target exactly like 0017's
 *   missing CLAUDE.md, bridged the same way: info, never warn (nothing is
 *   broken, ordinary work is unaffected). It is also the state in which
 *   `ward task open` has nowhere to put a task, so the update remedy here is
 *   the same string that refusal carries
 *   (design/0042-upgrade-owns-convergence/: every remedy for a workspace that
 *   already exists names `ward workspace upgrade`).
 * - on floor `N ≥ 1` — a workspace created by ward 0018–0040. The update moves
 *   it down when it holds no open task, so that case is `info`: nothing is
 *   wrong, one command completes it. With an open task the move is blocked —
 *   the addresses would change under work in flight — so it is a `warn`, and
 *   the remedy is the order the two acts have to happen in.
 * - on floor 0 — ok.
 *
 * An unreadable project record surfaces as error through the same conversion
 * checkDocument applies — doctor reports what it cannot read rather than
 * guessing past it.
 */
async function standingProjectFinding(root: string): Promise<Finding> {
  const check = 'standing project';
  try {
    const standing = await findStandingProject(root);
    if (standing === undefined) {
      return {
        check,
        severity: 'info',
        message:
          'no ground floor — no standing workspace project, the home for upgrades, migrations, ' +
          'and reflections and where a task with no floor of its own opens; establish it: ' +
          'ward workspace upgrade',
      };
    }
    if (standing.record.floor === GROUND_FLOOR) {
      return {
        check,
        severity: 'ok',
        message: `floor ${GROUND_FLOOR} (${standing.dir}/) — the ground floor, the workspace's own`,
      };
    }
    const open = (await readTasks(root)).filter(
      (task) => task.dir.startsWith(`${standing.dir}/tasks/`) && task.record.state !== 'closed',
    );
    const preamble =
      `the workspace's own project is on floor ${standing.record.floor} (${standing.dir}/); ` +
      `the ground floor is floor ${GROUND_FLOOR}`;
    return open.length === 0
      ? {
          check,
          severity: 'info',
          message: `${preamble} — update to move it down: ward workspace upgrade`,
        }
      : {
          check,
          severity: 'warn',
          message:
            `${preamble}, and it cannot move while it holds open work: ` +
            `${open.map((task) => `${taskAddress(task)} (${task.record.slug})`).join(', ')} ` +
            'would change address. Close them, then update: ward workspace upgrade',
        };
  } catch (error) {
    if (error instanceof WardError) {
      return { check, severity: 'error', message: error.message };
    }
    throw error;
  }
}

/**
 * The legacy bare tasks (design/0041-ground-floor/): tasks under `tasks/` at
 * the root, opened before every task had a floor. Counted, with **no remedy**
 * — they are history and are meant to stay exactly where they are. Moving one
 * would renumber its room into the ground floor's sequence and break every
 * path that names it: its worktree directories, its branch names, and the
 * transcripts and briefs that quote them. Info, never warn: nothing is wrong
 * with a workspace that has them, they list and resolve as they always did,
 * and they settle out of the glance like any other task.
 */
async function legacyBareTaskFinding(root: string): Promise<Finding[]> {
  const check = 'legacy bare tasks';
  try {
    const bare = (await readTasks(root)).filter((task) => task.dir.startsWith('tasks/'));
    if (bare.length === 0) return [];
    const open = bare.filter((task) => task.record.state !== 'closed').length;
    return [
      {
        check,
        severity: 'info',
        message:
          `${bare.length} task${bare.length === 1 ? '' : 's'} under tasks/ from before the ` +
          `ground floor (${open} still open) — addressed legacy-t<room>, read and never written again`,
      },
    ];
  } catch (error) {
    if (!(error instanceof WardError)) throw error;
    return [{ check, severity: 'error', message: error.message }];
  }
}

/**
 * Rooms two open tasks hold at once (design/0058-room-collisions/): what two
 * machines sharing the workspace leave behind when each opened a task before
 * their records synced — each allocator read its own view and handed out the
 * same next room. Warn, not error: nothing is lost and every verb still
 * works, but the room address names neither task, so the finding spells the
 * address that does name each, and how the collision ends — it is a slot, so
 * it clears the moment all but one holder closes, with nothing to renumber.
 */
async function roomCollisionFindings(root: string): Promise<Finding[]> {
  const check = 'room collisions';
  try {
    const tasks = await readTasks(root);
    return collidingRooms(tasks).map(({ address, holders }) => {
      const named = holders.map((task) => distinctAddress(task, tasks)).sort();
      return {
        check,
        severity: 'warn' as const,
        message:
          `${address} is held by ${holders.length} open tasks: ${named.join(', ')} — the ` +
          'room was handed out twice, as two machines do when each opens a task before ' +
          'their records sync. Name each by the address shown ' +
          `(ward task show ${named[0]}); the room clears when all but one close`,
      };
    });
  } catch (error) {
    if (!(error instanceof WardError)) throw error;
    return [{ check, severity: 'error', message: error.message }];
  }
}

/**
 * One conversation held by two open records (design/0084-session-move/): two
 * open workspace- or floor-scope sessions carrying the same harness handle,
 * which `ward session resume --all` would bring back as two runs of one
 * conversation. Ward's own verbs no longer make one — `session open --handle`
 * refuses a held handle, and `session move` closes the old record in the
 * commit that opens the new — but a record written by an older Ward, or by two
 * machines, can. Warn, and name the records and both remedies; nothing is
 * closed on the session's behalf. Task sessions sharing their conversation's
 * handle are not counted: an agent records each task it works from one run.
 */
async function sharedHandleFindings(root: string): Promise<Finding[]> {
  const check = 'shared handles';
  try {
    return sharedHandles(await readOpenSessions(root)).map(({ handle, ids }) => ({
      check,
      severity: 'warn' as const,
      message:
        `handle ${handle} is held by ${ids.length} open sessions: ${ids.join(', ')} — one ` +
        'conversation recorded twice, which resume --all would start twice. Keep the one ' +
        `that belongs and close the rest (ward session close ${ids[0]}), or carry one to ` +
        `another floor with: ward session move ${ids[0]} --floor N`,
    }));
  } catch (error) {
    if (!(error instanceof WardError)) throw error;
    return [{ check, severity: 'error', message: error.message }];
  }
}

/**
 * Floor numbers two floors hold at once (design/0077-floor-chosen-number/):
 * what two machines sharing the workspace leave behind when each opened a
 * floor at the same number — the next one, or the same chosen one — before
 * their records synced. Read from the directories alone, so a record that
 * will not read is still counted. Warn, as for a room (0058): nothing is lost
 * and both floors still work, but the number names neither alone — every
 * verb that takes a floor number reaches the first by directory name, and the
 * two floors' task addresses compose with the same number. The finding names
 * each floor by its directory, which is what tells them apart meanwhile.
 * Unlike a room, a floor number does not clear when work closes: it is never
 * reused, so the collision stands until one of the floors holds another.
 */
async function floorCollisionFindings(root: string): Promise<Finding[]> {
  const check = 'floor collisions';
  const byFloor = new Map<number, string[]>();
  for (const dir of projectDirs(root)) {
    const floor = dirFloor(dir);
    if (floor === undefined) continue;
    byFloor.set(floor, [...(byFloor.get(floor) ?? []), dir]);
  }
  return [...byFloor.entries()]
    .filter(([, dirs]) => dirs.length > 1)
    .map(([floor, dirs]) => ({
      check,
      severity: 'warn' as const,
      message:
        `floor ${floor} is held by ${dirs.length} floors: ${dirs.join(', ')} — the number was ` +
        'handed out twice, as two machines do when each opens a floor before their records ' +
        'sync. Each is told apart by its directory meanwhile: a verb given floor ' +
        `${floor} reaches ${dirs[0]}, and task addresses f${floor}t<room> name rooms on ` +
        `every one of them. ${floorCollisionRemedy(floor, dirs)}`,
    }));
}

/**
 * How a floor collision ends: all but one of the floors given another number
 * (design/0081-floor-renumber/), each named by its directory, since the
 * number names them all. The number to choose is the human's.
 */
function floorCollisionRemedy(floor: number, dirs: readonly string[]): string {
  const rest = dirs.slice(1);
  return (
    `The collision stands until all but one of them holds a number other than ${floor} — ` +
    `give ${rest.length === 1 ? 'the other' : 'each other'} a number never spent: ` +
    rest.map((dir) => `ward project renumber ${dir} N`).join('; ')
  );
}

/**
 * Claims that point at nothing (design/0037-repo-floor-affinity/): a floor
 * claiming a repository the workspace no longer has registered. Warn, never
 * error — a dangling claim breaks nothing, it simply routes nothing, and the
 * ordinary way to reach one is registering a repository, claiming it, and
 * later removing it (design/0033-repo-remove/). Both remedies are named,
 * because only the human knows which they meant: put the repository back, or
 * drop the claim.
 *
 * And a repository claimed by more than one open floor
 * (design/0139-claim-held-twice/): what an older Ward's `project open --repo`
 * left, or two machines each claiming before their records sync. Warn, never
 * error, and never settle it here — routing still answers, with the lowest of
 * the floors, and which floor should keep the claim is the human's judgment.
 * The finding names the floors, the floor routing picks meanwhile, and the one
 * command that settles it: `project claim` takes the claim from every other
 * floor holding it.
 */
async function claimFindings(root: string): Promise<Finding[]> {
  const check = 'floor claims';
  const registered = new Set(listRepositoryNames(root));
  const findings: Finding[] = [];
  try {
    const projects = await readProjects(root);
    for (const [name, holders] of doubledClaims(projects)) {
      const [routed] = holders;
      if (routed === undefined) continue;
      const named = holders.map(({ record }) => `${record.floor} (${record.slug})`);
      findings.push({
        check,
        severity: 'warn',
        message:
          `'${name}' is claimed by open floors ${spoken(named)} — a claim routes to one floor, ` +
          `and until this is settled a task opened with --repo ${name} goes to floor ` +
          `${routed.record.floor}, the lowest. Keep the claim on one floor: ward project claim ` +
          `FLOOR ${name} takes it from the others (ward project claim ` +
          `${routed.record.floor} ${name} keeps today's routing)`,
      });
    }
    for (const project of projects) {
      for (const name of claimsOf(project.record)) {
        if (registered.has(name)) continue;
        findings.push({
          check,
          severity: 'warn',
          message:
            `floor ${project.record.floor} (${project.record.slug}) claims '${name}', which is ` +
            `not registered — nothing routes to it. Drop the claim: ward project release ` +
            `${project.record.floor} ${name}; or register it: ward repo add SOURCE --name ${name}`,
        });
      }
    }
  } catch (error) {
    if (!(error instanceof WardError)) throw error;
    return [{ check, severity: 'error', message: error.message }];
  }
  return findings;
}

/**
 * Open floors that cannot be told apart by their emoji
 * (design/0064-floor-identity-palette/): two wearing the same one, or an
 * ordinary floor wearing a half of the ground floor's identity. The verbs
 * refuse both, so this is what two machines leave behind when each opens a
 * floor before their records sync, each picking clear of the floors it could
 * see. Info, never more: nothing but the eye depends on a floor's emoji, the
 * hosts and every address still work, and the next `ward workspace upgrade`
 * gives a later duplicate another. The finding names the verb that settles it
 * now and changes nothing itself — which emoji a floor wears is its opener's
 * choice, not doctor's.
 */
async function floorIdentityFindings(root: string): Promise<Finding[]> {
  const check = 'floor identities';
  const name = ({ record }: { record: { floor: number; slug: string } }) =>
    `${record.floor} (${record.slug})`;
  try {
    return identityClashes(await readProjects(root)).map((clash): Finding => {
      if (clash.kind === 'reserved') {
        const { floor } = clash.floor.record;
        const wears = clash.halves
          .map((half) => (half === 'emoji' ? GROUND_IDENTITY.emoji : GROUND_IDENTITY.color))
          .join(' ');
        const flags = clash.halves
          .map((half) => (half === 'emoji' ? '--emoji EMOJI' : '--color COLOR'))
          .join(' ');
        return {
          check,
          severity: 'info',
          message:
            `floor ${name(clash.floor)} wears ${wears}, the ground floor's — floor ` +
            `${GROUND_FLOOR} wears ${GROUND_IDENTITY.emoji} ${GROUND_IDENTITY.color} in every ` +
            `workspace, so the two read alike. Give it its own: ward project identity ${floor} ` +
            flags,
        };
      }
      const [keeps, ...later] = clash.floors;
      const all = clash.floors.map(name);
      const listed = `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
      const remedies = later
        .map(({ record }) => `ward project identity ${record.floor} --emoji EMOJI`)
        .join('; ');
      return {
        check,
        severity: 'info',
        message:
          `floors ${listed} ${clash.floors.length === 2 ? 'both' : 'all'} wear ${clash.emoji} ` +
          '— as two machines leave them when each opens a floor before their records sync. ' +
          `Tell them apart: ${remedies} (floor ${keeps?.record.floor} had it first; left alone, ` +
          'the next ward workspace upgrade gives the later one another)',
      };
    });
  } catch (error) {
    if (!(error instanceof WardError)) throw error;
    return [{ check, severity: 'error', message: error.message }];
  }
}

/**
 * The workspace's immutable id (design/0054-workspace-id/). Unminted is the
 * pre-0054 workspace: info, like an unrecorded main line — nothing inside the
 * record needs the id, only state kept outside it (floor hosts) does — and
 * the remedy is the upgrade whose convergence mints it, which doctor names
 * and never runs.
 */
function workspaceIdFinding(id: string | undefined): Finding {
  const check = 'workspace id';
  if (id === undefined) {
    return {
      check,
      severity: 'info',
      message:
        'no workspace id — created by an older ward; a workspace upgrade mints it once: ' +
        'ward workspace upgrade',
    };
  }
  return { check, severity: 'ok', message: id };
}

/**
 * The workspace's own main line (design/0020-deterministic-upgrade/): its
 * name is recorded in the workspace record — from the repository, never
 * assumed, the same rule every registered repository lives by — so a root
 * checkout standing elsewhere is ordinary record↔disk drift with a name,
 * instead of quietly redefining what the main line is (0019's IF-001). An
 * unrecorded name is the pre-0020 workspace: info, never warn — nothing is
 * broken, every rail falls back to the live root read — carrying the update
 * remedy doctor itself never runs. Drift is warn, not error:
 * the journal proceeds loudly and the rails aim at the recorded name, so the
 * workspace still operates; the remedy is one `git switch`.
 */
function mainLineFinding(root: string, recorded: string | undefined): Finding {
  const check = 'workspace main line';
  if (recorded === undefined) {
    return {
      check,
      severity: 'info',
      message:
        'no recorded main-line name — created by an older ward; a workspace upgrade records ' +
        'it: ward workspace upgrade',
    };
  }
  if (git(root, 'rev-parse', '--verify', '--quiet', `refs/heads/${recorded}`).exitCode !== 0) {
    return {
      check,
      severity: 'warn',
      message:
        `the record names '${recorded}' but no such branch exists in the workspace's own ` +
        'repository — record↔disk drift; restore or rename the branch, or converge the record',
    };
  }
  const head = git(root, 'symbolic-ref', '--short', 'HEAD').stdout.trim();
  if (head === '') {
    return {
      check,
      severity: 'warn',
      message:
        `the root checkout is detached, off the recorded main line '${recorded}' — ` +
        `journal commits are landing off the main line; return it: git switch ${recorded}`,
    };
  }
  if (head !== recorded) {
    return {
      check,
      severity: 'warn',
      message:
        `the root checkout stands on '${head}' but the recorded main line is '${recorded}' — ` +
        'record↔disk drift: journal commits are landing off the main line (loudly), and the ' +
        `gated merge refuses until it is back; return it: git switch ${recorded}`,
    };
  }
  return {
    check,
    severity: 'ok',
    message: `the root checkout stands on '${recorded}', the recorded main line`,
  };
}

/** Record↔disk and record↔repository drift for one registered repository. */
async function repositoryChecks(root: string, name: string): Promise<Finding[]> {
  const check = `repository ${name}`;
  const findings: Finding[] = [];
  const record = await checkDocument<RepositoryRecord>(
    findings,
    root,
    repositoryRecordType(name),
    check,
  );
  if (record === null) return findings;
  const where = resolveCheckout(root, name);
  // An external checkout (design/0065-external-checkouts-and-repo-commands/)
  // is the machine's to provide: doctor names one that is not bound here, or
  // has gone missing, with the command that binds it — never restore, which
  // would have nothing to clone it into.
  if (where.path === undefined) {
    findings.push({ check, severity: 'warn', message: unboundMessage(name) });
    return findings;
  }
  const checkout = where.path;
  if (!existsSync(checkout)) {
    findings.push({
      check,
      severity: 'warn',
      message: where.external
        ? `external checkout is missing at ${checkout} — put it back, or bind where it ` +
          `stands now: ward repo add PATH --external --name ${name}`
        : `canonical checkout repos/${name}/ is missing — re-materialize it: ` +
          `ward workspace restore (or: ward repo add ${record.remote})`,
    });
    return findings;
  }
  if (where.external) return [...findings, ...externalCheckoutFindings(check, checkout, record)];
  const origin = git(checkout, 'remote', 'get-url', 'origin').stdout.trim();
  if (origin !== record.remote) {
    findings.push({
      check,
      severity: 'warn',
      message: `checkout origin is ${origin || '(none)'} but the record says ${record.remote}`,
    });
    return findings;
  }
  if (git(checkout, 'rev-parse', '--verify', record.mainLine).exitCode !== 0) {
    findings.push({
      check,
      severity: 'warn',
      message: `main line '${record.mainLine}' does not exist in the checkout`,
    });
    return findings;
  }
  findings.push({
    check,
    severity: 'ok',
    message: `checkout present, tracking ${record.mainLine}`,
  });
  return findings;
}

/**
 * An external checkout that is present. Its origin is compared by what
 * identifies the repository, not by spelling (one machine clones over SSH,
 * another over HTTPS), and what matters about its main line is the ref Ward
 * reads — origin/<mainLine> — not which branch its owner has checked out.
 */
function externalCheckoutFindings(
  check: string,
  checkout: string,
  record: RepositoryRecord,
): Finding[] {
  const origin = git(checkout, 'config', '--get', 'remote.origin.url').stdout.trim();
  if (remoteKey(origin) !== remoteKey(record.remote)) {
    return [
      {
        check,
        severity: 'warn',
        message:
          `external checkout at ${checkout} has origin ${origin || '(none)'} but the record ` +
          `says ${record.remote} — bind the right checkout: ward repo add PATH --external ` +
          `--name ${record.name}`,
      },
    ];
  }
  const ref = `refs/remotes/origin/${record.mainLine}`;
  if (git(checkout, 'rev-parse', '--verify', '--quiet', ref).exitCode !== 0) {
    return [
      {
        check,
        severity: 'warn',
        message: `origin/${record.mainLine} does not exist in the external checkout at ${checkout}`,
      },
    ];
  }
  return [
    {
      check,
      severity: 'ok',
      message: `external checkout present at ${checkout}, reading origin/${record.mainLine}`,
    },
  ];
}

/**
 * One worktree a repository's own command made outside the workspace
 * (design/0065-external-checkouts-and-repo-commands/). On the machine that
 * made it, it is on disk with its floor's link onto it, or it has gone
 * missing; on any other machine it is neither — it stands where this one
 * cannot look, which is information, not drift.
 */
async function outsideWorktreeFinding(
  root: string,
  task: FoundTask,
  record: WorktreeRecord,
  check: string,
  source: string,
): Promise<Finding> {
  const absent = await absentBecause(record);
  if (absent !== undefined) {
    return {
      check,
      severity: 'info',
      message: `stands on machine '${absent.elsewhere}' — branch '${record.branch}' of ${source}`,
    };
  }
  if (!existsSync(record.path)) {
    return {
      check,
      severity: 'warn',
      message:
        `missing on disk — task ${taskAddress(task)} anchors branch '${record.branch}' of ` +
        `${source} there, outside the workspace; its repository's worktree command made it, and ` +
        'restore does not rerun that command (see: ward workspace restore)',
    };
  }
  const placement = worktreePlacement(task, record.branch);
  const link = inspectOutsideLink(root, placement, record.path);
  if (link !== 'linked') {
    return {
      check,
      severity: 'warn',
      message:
        link === 'absent'
          ? `on disk, but ${placement} does not link onto it — re-establish the link: ` +
            `ward worktree create ${taskAddress(task)} --repo ${record.repo ?? ''} ` +
            `--branch ${record.branch}`
          : `on disk, but ${placement} is something else (kept) — the floor's path to this ` +
            'worktree does not reach it',
    };
  }
  return {
    check,
    severity: 'ok',
    message: `on disk — branch '${record.branch}' of ${source}, linked from ${placement}`,
  };
}

/**
 * The commands this machine's configuration names for the repositories
 * registered here (design/0065-external-checkouts-and-repo-commands/): each is
 * checked for what would make it fail the moment a verb reached for it — a
 * program that cannot be found, a placeholder Ward does not provide. Reported
 * as `info` when it is sound, so "what will Ward run for this repository" has
 * an answer a human can read without opening the file.
 */
export function repositoryCommandFindings(
  root: string,
  repositories: GlobalConfig['repositories'],
): Finding[] {
  const findings: Finding[] = [];
  for (const name of listRepositoryNames(root)) {
    const commands = repositories[name];
    if (commands === undefined) continue;
    const named: [CommandKind, readonly string[] | undefined][] = [
      ['update', commands.update],
      ['worktree.create', commands.worktree?.create],
      ['worktree.remove', commands.worktree?.remove],
    ];
    for (const [kind, argv] of named) {
      if (argv === undefined) continue;
      const check = `repository ${name} ${kind} command`;
      const unknown = unknownPlaceholders(kind, argv);
      const program = argv[0] ?? '';
      if (unknown.length > 0) {
        findings.push({
          check,
          severity: 'warn',
          message:
            `uses ${unknown.map((value) => `{${value}}`).join(', ')}, which Ward does not ` +
            `provide to a ${kind} command — fix repositories.${name}.${kind} in the global config`,
        });
      } else if (Bun.which(program, { PATH: process.env.PATH ?? '' }) === null) {
        findings.push({
          check,
          severity: 'warn',
          message: `'${program}' cannot be found — repositories.${name}.${kind} cannot run on this machine`,
        });
      } else {
        // Spelled as the list it is: joined with spaces, an argument that
        // holds one would read as two.
        findings.push({ check, severity: 'info', message: `runs: ${JSON.stringify(argv)}` });
      }
    }
  }
  return findings;
}

/**
 * Record↔disk drift for the worktrees of non-closed tasks
 * (design/0021-restore-from-clone/): each record names repo (or the
 * workspace), branch, and path, and a fresh clone — or a hand-deleted
 * directory — has the record without the world. One finding per worktree,
 * the repository idiom: present is ok, missing is warn naming the
 * re-materializing verb. Doctor reports; restore is the remedy — the repair
 * posture keeps them separate verbs. Closed tasks are not asked: their
 * worktrees settled at the gated close, and reporting a correct teardown as
 * drift would manufacture noise (the 0016 posture).
 */
async function worktreeChecks(root: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  try {
    for (const task of await readTasks(root)) {
      if (task.record.state === 'closed') continue;
      for (const record of await readTaskWorktrees(root, task.dir)) {
        const check = `worktree ${record.path}`;
        const source =
          record.repo === undefined
            ? "the workspace's own repository"
            : checkoutLabel(root, record.repo);
        if (standsOutside(record)) {
          findings.push(await outsideWorktreeFinding(root, task, record, check, source));
          continue;
        }
        findings.push(
          existsSync(join(root, record.path))
            ? {
                check,
                severity: 'ok',
                message: `on disk — branch '${record.branch}' of ${source}`,
              }
            : {
                check,
                severity: 'warn',
                message:
                  `missing on disk — task ${taskAddress(task)} anchors branch ` +
                  `'${record.branch}' of ${source} there; re-materialize it: ` +
                  'ward workspace restore',
              },
        );
      }
    }
  } catch (error) {
    if (error instanceof WardError) {
      findings.push({ check: 'worktrees', severity: 'error', message: error.message });
    } else {
      throw error;
    }
  }
  return findings;
}

/**
 * Each open floor task's worktree against its placement
 * (design/0057-context-from-root/): `info` per worktree whose record or
 * checkout is not at `floors/<N>-<slug>/<address>-<branch>`, with the reason
 * the next move would refuse when one applies — the same plan the upgrade's
 * migration runs, asked read-only, so doctor and upgrade cannot disagree.
 * Silent when every worktree is placed (no `ok` row per worktree: the
 * missing-worktree check above already lists each one). Legacy bare tasks
 * have no floor and no placement to miss.
 */
async function worktreePlacementFindings(root: string): Promise<Finding[]> {
  const check = 'worktree placement';
  const findings: Finding[] = [];
  try {
    const sessions = (await readOpenSessions(root)).map((listing) => listing.record);
    const claims = await openWorktreeClaims(root);
    for (const task of await readTasks(root)) {
      if (task.record.state === 'closed' || taskFloor(task) === undefined) continue;
      for (const record of await readTaskWorktrees(root, task.dir)) {
        const plan = planRelocation(root, task, record, sessions, claims);
        if (plan.kind === 'placed') continue;
        const where =
          plan.kind === 'move' ? plan.from : plan.kind === 'refused' ? plan.at : record.path;
        const why =
          plan.kind === 'refused'
            ? ` — the move would be refused: ${plan.reason}`
            : ' — move it: ward workspace upgrade';
        findings.push({
          check,
          severity: 'info',
          message: `task ${taskAddress(task)}: ${where} belongs at ${plan.placement}${why}`,
        });
      }
    }
  } catch (error) {
    if (error instanceof WardError) return []; // already reported by the worktree checks
    throw error;
  }
  return findings;
}

/**
 * Links onto an outside worktree left in a view its task no longer stands
 * in (design/0082-task-move/): what a moved task leaves on a machine that has
 * not yet converged. `info`, since the link at the task's placement now is
 * what the floor's path reads, and the upgrade removes the old one.
 */
async function strayLinkFindings(root: string): Promise<Finding[]> {
  let stray: string[];
  try {
    stray = await strayOutsideLinks(root);
  } catch {
    return []; // an unreadable record is reported above
  }
  return stray.map((path) => ({
    check: 'outside worktree links',
    severity: 'info' as const,
    message: `${path} links onto a worktree whose task has moved off this floor — remove it: ward workspace upgrade`,
  }));
}

/**
 * Each open task's brief, read the lenient way
 * (design/0056-worktree-context-bridge/): a typed brief is what the verb
 * writes, and says nothing; an untyped one — hand-written, from before the
 * type — still serves as the brief, and is named `info` with the verb that
 * re-records it in place; front matter that is not a valid brief is a
 * `warn`, since the file claims a type it does not satisfy.
 */
async function briefFindings(root: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  let tasks: FoundTask[];
  try {
    tasks = (await readTasks(root)).filter((task) => task.record.state !== 'closed');
  } catch {
    return []; // an unreadable task record is reported by the worktree checks
  }
  for (const task of tasks) {
    const address = distinctAddress(task, tasks);
    const brief = await readBrief(root, task.dir);
    const path = `${task.dir}/brief.md`;
    if (brief.standing === 'untyped') {
      findings.push({
        check: `brief ${address}`,
        severity: 'info',
        message:
          `${path} carries no front matter — it still serves as the brief; type it in place: ` +
          `ward task brief ${address} ${path}`,
      });
    } else if (brief.standing === 'invalid') {
      findings.push({
        check: `brief ${address}`,
        severity: 'warn',
        message: brief.reason,
      });
    }
  }
  return findings;
}

/** Read and validate one record, converting failures into findings. */
/**
 * The format level the workspace records against the one this Ward reads
 * (design/0066-workspace-format-guard/). A workspace above this Ward never
 * reaches here — `runDoctor` reports that as its only finding. Below it is a
 * warning with the one remedy: nothing is blocked for this Ward, but until
 * the upgrade raises the level, an older Ward sharing this workspace is not
 * told to keep away from whatever this one writes.
 */
/** The level a verdict found recorded, or null when the marker could not be interpreted. */
function recordedLevel(verdict: FormatVerdict): number | null {
  if (verdict.readable) return verdict.level;
  return verdict.recorded.state === 'level' ? verdict.recorded.level : null;
}

function formatFinding(level: number): Finding {
  const check = 'workspace format';
  if (level >= FORMAT_LEVEL) {
    return {
      check,
      severity: 'ok',
      message: `format ${level} — this ward reads up to ${FORMAT_LEVEL}`,
    };
  }
  return {
    check,
    severity: 'warn',
    message:
      `the workspace records format ${level} and this ward writes format ${FORMAT_LEVEL} — ` +
      'raise it, so an older ward on another machine refuses instead of misreading: ' +
      'ward workspace upgrade',
  };
}

async function checkDocument<T>(
  findings: Finding[],
  root: string,
  type: DocumentType<T>,
  check: string,
): Promise<T | null> {
  try {
    const document = await readDocument(root, type);
    return document.data;
  } catch (error) {
    if (error instanceof WardError) {
      findings.push({ check, severity: 'error', message: error.message });
    } else if (isFileMissing(error)) {
      findings.push({
        check,
        severity: 'error',
        message: `${type.relPath} is missing — bring the workspace to this release: ward workspace upgrade`,
      });
    } else {
      throw error;
    }
    return null;
  }
}

function isFileMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
