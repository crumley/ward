// The installed-artifact lineage (design/0020-deterministic-upgrade/): for
// every artifact Ward installs, the full history of the default content the
// binary ever shipped — so an upgrade can tell an artifact that is merely OLD
// (its bytes match some historical default: nobody ever touched it) from one
// that is CUSTOMIZED (its bytes match no default Ward ever wrote). This is
// what makes the deterministic upgrade possible on a workspace whose
// baselines document is empty: converge fingerprints only what it itself
// establishes, so a workspace created before 0005 — or converged over — has
// no per-artifact baseline exactly where the upgrade needs the answer, and
// the lineage is the answer's other source.
//
// Representation: HISTORICAL defaults are carried as sha256 fingerprints, not
// full texts — detection only ever asks "equal or not" (0005 sized detection
// at one sha256 per artifact, and this is the same question against more
// candidates), the exact texts remain recoverable from this repository's own
// git history (each entry names its introducing commit), and shipping dead
// texts in the binary would be content nothing reads. The CURRENT default is
// the exception: its text ships anyway (templates.ts installs it), so the
// lineage derives it — and its hash — from the very constants creation
// installs, one source of truth that cannot drift from what create writes.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderDocument } from '../store/document.ts';
import { catalogType, seededArtifactTypes } from '../store/types.ts';
import { sha256OfFile } from './baselines.ts';
import { AGENTS_MD, CATALOG_BODY, WARD_INTERNAL_README } from './templates.ts';

/** One superseded default: the exact bytes some older ward installed, hashed. */
export interface DefaultVersion {
  readonly sha256: string;
  /** Where the bytes came from: the introducing commit and its design entry. */
  readonly era: string;
}

export interface ArtifactLineage {
  /** Workspace-relative path of the installed artifact. */
  readonly path: string;
  /** The default as THIS build installs it — the exact bytes creation writes. */
  readonly current: () => string;
  /**
   * Every superseded default, oldest first. Maintained by hand, guarded by
   * test: when templates.ts (or the catalog seed) changes, the outgoing
   * default's hash MUST be appended here, or a workspace still carrying it
   * would read as customized and the upgrade would stop touching it.
   */
  readonly history: readonly DefaultVersion[];
}

/** sha256 of exact text bytes — the same fingerprint baselines record. */
export function sha256OfText(text: string): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex');
}

/** The catalog document exactly as creation would write it today. */
function currentCatalogText(): string {
  return renderDocument(catalogType, {
    data: { type: 'catalog', artifactTypes: seededArtifactTypes },
    body: CATALOG_BODY,
  });
}

/**
 * The lineage of every installed artifact, in the order creation installs
 * them. The historical hashes were recovered from this repository's own git
 * history (design/0020-deterministic-upgrade/, build log: the archaeology and
 * its proving commands); each era names the commit that shipped those bytes.
 */
export const INSTALLED_ARTIFACT_LINEAGE: readonly ArtifactLineage[] = [
  {
    path: '.ward/README.md',
    current: () => WARD_INTERNAL_README,
    history: [
      // a71b091 (design 0002) — "staging area for atomic writes, and locks
      // when they become necessary". The bytes standing in the live bootstrap
      // workspace's .ward/README.md.
      {
        sha256: '7304394516ae3f013223a7e6daa986c8f15d2141e051be4aa4dfba8ede790bd4',
        era: 'a71b091 (design 0002)',
      },
      // fd72287 (design 0005) — grew the baselines mention.
      {
        sha256: '606af55f9079b279e5be3702fec24c138eb23601f0539aeb2d6c291b4c748ae9',
        era: 'fd72287 (design 0005)',
      },
      // Current since 65f1e8b (design 0013): store lock + telemetry.
    ],
  },
  {
    path: 'catalog.md',
    current: currentCatalogText,
    history: [
      // a71b091 (design 0002) — the seeded catalog as Bun before 1.4.4 wrote
      // it, with a trailing space after `artifactTypes:`. The content never
      // changed; the serializer's output is now the same on every Bun
      // (`stableYaml`, src/store/document.ts), and this is the older spelling.
      {
        sha256: '0487e4b2d1136c28c1138e45bca3ff4411d7ebfa70ab959751b3cfa0a9b135dd',
        era: 'a71b091 (design 0002)',
      },
      // Current: the same catalog, written without the trailing space.
    ],
  },
  {
    path: 'AGENTS.md',
    current: () => AGENTS_MD,
    history: [
      {
        sha256: '7852834fb1a4d554e7ccf998a5ae3bc7d67fc0caba50f8d625e6ec20f49fc1bc',
        era: 'a71b091 (design 0002)',
      },
      {
        sha256: 'f856a1c28c6475e4339175ed17d6087ed2c17d19b2489c90a70a223318487d30',
        era: 'd5336c3 (design 0003)',
      },
      // c7962cc (design 0004) — the bytes standing in the live bootstrap
      // workspace's untouched AGENTS.md (created 2026-08-05, pre-0005).
      {
        sha256: '05eaa2760ce0320e7eca739dd9a497a9a86f10346023451186113ab1ce71750f',
        era: 'c7962cc (design 0004)',
      },
      {
        sha256: '7327254db66e98bc51137982e6ef80ab8dd8f17be230dfa064548272956aa705',
        era: 'fd72287 (design 0005)',
      },
      {
        sha256: 'aeb3ab0f31632f8532a3c234ccdfd9846476ac67688bf540dfde3043487ad9ba',
        era: 'bdd3363 (design 0008)',
      },
      {
        sha256: '3579588599476b00014fa0caed25b7ebefa85ab335b8ba3ed3bbb3e882d669cc',
        era: '5f0d4be (design 0006)',
      },
      {
        sha256: 'a2e769d576363700b8b87cbd260d8cf1dd7deff25a4f185862b8a075f5765c85',
        era: '3a9e4e0 (design 0011)',
      },
      {
        sha256: 'ccacbf3aa5800e843b13809329a7760b0a13dfc39d2ce60428353b9fde6e31e2',
        era: '65f1e8b (design 0013)',
      },
      {
        sha256: '01cefb8025e88031b2a6cd5131d66b0072ee63ceade27dcf7b4319b39806210c',
        era: '2d83363 (design 0017)',
      },
      {
        sha256: 'fe28bfc7710be5046edd1c8711e6d9d87f73ef0f08722b5898ecb5529430a1c1',
        era: 'f8cb17b (design 0015)',
      },
      {
        sha256: 'de4ee8439b3a8eab3851e7109b22a2542d41337b46efb0d0e16be7a36fc7b24b',
        era: '94e6890 (design 0018)',
      },
      // 7fa9656 (design 0029) — the Sessions section: sessions are opened BY
      // ward, which launches the agent, assigns the handle, and sets
      // WARD_AGENT; resume, locate, where the agent configuration lives, and
      // the manual --handle path for a session ward did not start.
      {
        sha256: 'ef5ffe607886ca2fea68c54f7cf72a138c5058316116b49a78d664ffa58ac510',
        era: '7fa9656 (design 0029)',
      },
      // b85124f (design 0034) — `--purpose` optional at workspace scope; the
      // manifest named the omitted purpose as 'interactive workspace session'.
      {
        sha256: 'c3632671f68f052cbe4449e81bf38618ca8a379ead3f500fae2b4346846ceefd',
        era: 'b85124f (design 0034)',
      },
      // be13037 (design 0034, follow-up) — an omitted purpose is recorded as
      // `Coordinating work · opened <time>`, and the manifest says so.
      {
        sha256: '2a2fdc448ac6ee2bd765f4056c90f47c15aa175662e55a568430bf08de84cb63',
        era: 'be13037 (design 0034)',
      },
      // design 0035 — `agent.command` joined the configuration keys the
      // Sessions section names, and doctor checks the command can be found.
      {
        sha256: '2af9f23552c0458877124333ca4fe413517257a3ba0d2e1b3dad363ff8d578f4',
        era: 'design 0035 (agent.command)',
      },
      // design 0036 — tasks are addressed `f<floor>t<room>`, the agent passes
      // the full address and reads it from `address` in --json, and the
      // glanceable listings hide settled work behind `--all`; the Sessions
      // section still said nothing about which machine a session ran on.
      {
        sha256: '146730f74a5f509e85bff76aa56c93e9eb70272212a63cbdbc03062cb251fd4d',
        era: 'design 0036 (task address)',
      },
      // design 0038 — session ids carry the machine and never reuse a number,
      // resume refuses a history another machine holds, `ward status` lists
      // the open workspace sessions, and the exit question is named with its
      // `--on-exit` pre-answer; floors could not yet claim repositories.
      {
        sha256: '56e5346e859eb390249c93f3c32d096a6ef732c1033fdd5af3bdbc294d300d27',
        era: 'design 0038 (machine-bound sessions)',
      },
      // design 0037 — a floor may claim repositories as a routing default,
      // `task open --repo` records and places, and `worktree create` reads the
      // task's single recorded repository; `tasks/` was still described as the
      // home of bare tasks opened directly under the workspace.
      {
        sha256: 'e1a0d2748cb10105e1358ef6809f796fb70e03d48ab84881d3ff4843eb21e528',
        era: 'design 0037 (repository affinity)',
      },
      // design 0041 — floor 0 is the ground floor, every task lives on a
      // floor, and `tasks/` holds legacy bare tasks only; the agent section
      // named no verb for asking where ONE task stands.
      {
        sha256: 'dfc613e4b70a5f2b3c853827c01256615923ca3c245b44f49dcf54589e8c6963',
        era: 'design 0041 (ground floor)',
      },
      // design 0043 — `ward task show ADDRESS` is the one-task surface and
      // joins the read verbs that accept `--json`; `agent.harness` still named
      // only claude, and the `--handle` example knew one prefix.
      {
        sha256: 'c0edae70b25b0926f036491dad35154e5a8cea29766ed290f489795f6b3362b3',
        era: 'design 0043 (task show)',
      },
      // design 0044 — `agent.harness` is `claude` or `pi`, and the `--handle`
      // example shows both prefixes; the manifest did not yet say that records
      // change only through `ward`, and asked an agent to spell its own handle.
      {
        sha256: 'e0dea34e469d74915a9e574d69f83b309ef67aaf6142508511e2595511628d94',
        era: 'design 0044 (pi harness)',
      },
      // design 0045 — records change only through `ward`, never by editing
      // the files; `session show ID` joins the read verbs; a task session's
      // handle is read from the harness run. A withdrawn PR could not yet
      // leave a task's PR set.
      {
        sha256: '570f38d66fefd7c380a4538a3690ff061afd801d0529823fba33a5f566c9b6a9',
        era: 'design 0045 (agent record reads)',
      },
      // design 0046 — `task pr --unlink` takes a withdrawn PR out of the set,
      // named under "Link your pull request"; `task list` could not yet be
      // filtered, so finding past work meant pulling the whole history.
      {
        sha256: '34842861a740dfc2ffe21e490967759c3cbdd05bf029ae0b6a3caaa26259e8db',
        era: 'design 0046 (task pr unlink)',
      },
      // design 0049 — `task list` filters by slug, state, floor, and repo, and
      // agents are told to filter rather than pull `--all`; sessions opened
      // only at workspace or task scope.
      {
        sha256: '4b3479735c3f694ab658e32a18185863e6d119e4b7a1c1aa3d6dcb4554c30abf',
        era: 'design 0049 (task list filters)',
      },
      // design 0051 — `session open --floor N` opens a floor's own session, and
      // a no-TASK open inside a harness run recorded that run.
      {
        sha256: '119a4e28debb359f34ee7873d33c388eee0b82079198ec861cc56a0131ab309c',
        era: 'design 0051 (floor-scope sessions)',
      },
      // the 0051 revert (2026-11-04) — at workspace or floor scope only
      // `--handle` records; without it the open always launches, even from
      // inside a harness run. A session opened from inside another did not yet
      // record its parent.
      {
        sha256: '7fe60b83fd9707011ed538f239ae4def9c5d3877bffe20d41ece06436c2dd616',
        era: 'design 0051 revert (session open always launches)',
      },
      // design 0052 — a session opened while WARD_AGENT holds a session's id
      // records it as parent, and agents are told to pass it to the agents
      // they start. Legacy bare tasks still carried a bare `t<room>`.
      {
        sha256: '1f1d055a78cc30504e9278bfc28baf939649edb2c8c4d37a21307addfa0caa25',
        era: 'design 0052 (session parent link)',
      },
      // design 0053 — legacy bare tasks are addressed `legacy-t<room>`, and
      // an ambiguous shorthand names each candidate by its full address; no
      // floor carried a manifest of its own yet.
      {
        sha256: '517b99b03e9275eb900bb1ac30dd04ce8ba9f496fcc365ec148fc3bb2486c473',
        era: 'design 0053 (legacy task address)',
      },
      // design 0055 — every open floor carries AGENTS.md and notes.md, a
      // session establishes its scope from its record and reads its floor's
      // manifest (design 0057), and notes are written with `ward project
      // note`; a task's brief was not yet named by `task show` or a verb.
      {
        sha256: '410ba2ed2bdcbc4f927300efd06c3618b699de5349d42a007540c4112d2d8789',
        era: 'design 0055 (floor manifests)',
      },
      // design 0056 — a task's brief is named by `ward task show`
      // (`brief.path`) and written with `ward task brief`; task worktrees
      // still stood under `worktrees/`, and a session read its floor's
      // manifest from `projects/` rather than reading downward.
      {
        sha256: '5f3ce047d99d5cb5d49d2a2fe5c65e5b788d721cde47ed1ef2c2559fc603f0b8',
        era: 'design 0056 (typed brief)',
      },
      // design 0057 — every session reads each AGENTS.md from the root down
      // to where it works (`ward context PATH`), and task worktrees stand
      // under their floor's view in `floors/`; detached sessions were not
      // yet taught.
      {
        sha256: 'b942afc03d90c477197b96630f25a8d9ddcfa0984549f3f7bf75b57324bf3242',
        era: 'design 0057 (context from the root)',
      },
      // design 0031 (phase 2) — the Detached sessions section: `--detach`,
      // floor hosts, the floating coordinator, attach, observe, and the
      // `window-size latest` sizing caveat. A task sharing its room with
      // another had no spelling of its own yet.
      {
        sha256: '068603e7e5d88f2e1118c9f466cf99b56ca60877078b8e5ce7b8b584c9d5f6fa',
        era: 'design 0031 phase 2 (detached sessions)',
      },
      // design 0058 — two tasks holding one room (two machines that opened
      // before their records synced) are each named by room and slug
      // (`f5t45-distill-2026-10-18`), and doctor reports the room. A floor
      // host was still named `ward-<workspace>-f<N>`.
      {
        sha256: '6426b5b942ac41946390ea812824fb55e692057c57dcebb49febed5638f47937',
        era: 'design 0058 (room collisions)',
      },
      // design 0061 — a floor host is named `<workspace>-f<N>-<floor-slug>`, a
      // window for what its session is, and a terminal is titled. A floor had
      // no color or emoji yet.
      {
        sha256: '06774a17014352c84e68a11fbaca099c03b68504c80badf7ce364d5562d6dcdc',
        era: 'design 0061 (host names and titles)',
      },
      // design 0060 — every floor has a color and an emoji, worn by its host,
      // and `ward project identity` changes them. Every canonical checkout was
      // contained, and every worktree stood under its floor.
      {
        sha256: '9d96072ad09f90e663bd4ecff2548744827a1187f3fcb6a17c4ce7da94644581',
        era: 'design 0060 (floor identity)',
      },
      // design 0065 — a repository may keep its checkout outside the workspace
      // and bring its own worktree and update commands. Open floors could
      // still share an emoji, and the ground floor took the pool's first
      // identity.
      {
        sha256: 'da8c6b261d340b4f5d8eb03a10a4a04420ea21151d5c8477456a6e9cf4cc4f7f',
        era: 'design 0065 (external checkouts and repository commands)',
      },
      // design 0064 (built after 0065) — no two open floors share an emoji, and
      // the ground floor wears 🔧 silver in every workspace. The manifest did
      // not yet say where a terminal lands when a floor host ends under it.
      {
        sha256: '716116cdadb2f40e8803aa7ee572bf9c4b079f53fc99b1516a9529fd6139774a',
        era: 'design 0064 (floor identity palette)',
      },
      // design 0031's observer follow-up — a participant whose host ends is
      // moved to a session still standing, and an observer's terminal returns
      // to the shell. The manifest said nothing of handing work to a floor.
      {
        sha256: 'c2ae1b11f1471424c7fa085b87482412d5cdb17d48706b4ddf0f46ced3c173df',
        era: "design 0031's observer follow-up (where a terminal lands when a host ends)",
      },
      // design 0067 — `ward task dispatch` hands a task to another floor, and
      // a floor reads what it was handed from the record. The manifest did not
      // yet name reflection.
      {
        sha256: '177c1d742011b8f78525a4a4cd8a2bdca64a602f2366763557906c5642eb3363',
        era: 'design 0067 (handing a task to another floor)',
      },
      // design 0069 — the three reflection verbs, and that a floor's notes are
      // edited directly in a reflection's worktree. Every hosted run's window
      // was still kept when the run ended, a clean exit included.
      {
        sha256: '7aed6ca799564ee829e8e80b5efacd03d5c262eb28e6fa3095a73b007a9d650d',
        era: 'design 0069 (floor reflection)',
      },
      // design 0070 — a run that exits cleanly closes its own window, and only
      // a failed or killed one is kept. The manifest did not yet name the bulk
      // resume.
      {
        sha256: '90dd5fd955002845c526981ff75be53e917a2efaa27c00851e8a8817bc24ac30',
        era: 'design 0070 (a clean exit closes its window)',
      },
      // design 0068 (built after 0070) — `ward session resume --all`, the
      // plan and `--go`, in the Detached sessions section. A floor always
      // took the next number.
      {
        sha256: '9765a59300f689a15883aa7beff9251b1818dadb02e62a951f8d1018abe486d3',
        era: 'design 0068 (bulk session resume)',
      },
      // design 0077 — `ward project open SLUG --floor N` opens a floor at a
      // number never spent, and doctor reports two floors on one. A task's
      // window was still `t<room> <slug>` on its own floor.
      {
        sha256: 'b87ca192617b4425f141721c6adee31b4fbf8233b6dc0f24aed9b2586971ca9c',
        era: 'design 0077 (a floor at a chosen number)',
      },
      // design 0078 — a floor's session names the task it is working
      // (`--task`, `ward session task`), a task's window is its full address
      // in every host, and the harness run wears the same name.
      {
        sha256: '94cc3a5c8dd86cc66a634e8baaea7eb0fe02359c80bff716a6da085168e403a5',
        era: 'design 0078 (task-named windows)',
      },
      // design 0080 — `ward project rename FLOOR SLUG` gives a
      // floor a new slug; its number and every address stay.
      {
        sha256: '1f862ae925cd2d57b2556e7413b7244263453cbec7bc103bee7f3edf399f8fa4',
        era: 'design 0080 (floor rename)',
      },
      // design 0088 — a floor answers to its slug wherever a
      // verb takes a floor.
      {
        sha256: '94d63cfdcca898c4ac45fc17456165a29ff971b44116c8ff0cac9f5d43fee7b9',
        era: 'design 0088 (floor by slug)',
      },
      // 0078's --new-task (build log 2026-11-22): a topic session opens its
      // task and the session working it in one step. The coordinator still
      // floated into every floor host.
      {
        sha256: 'bcbc6883c45592c0237978e811452ec0428c77c03124bcafe8fbc0991576d4ec',
        era: "0078's --new-task",
      },
      // Design 0086: the coordinator stays in the ground floor's host,
      // linked into no other.
      {
        sha256: 'b124fbe897b86da72a917af075279f3d72bb80c3f1afe5fa1b5b0363ac2bbaeb',
        era: 'design 0086 (the coordinator stays home)',
      },
      // design 0081 — a floor can be renumbered, once.
      {
        sha256: '3d4142d5dd26e5da864fbaeac357edc5be25b398797da1c17593addf5cd50dca',
        era: 'design 0081 (floor renumber)',
      },
      // Design 0084: a conversation is moved to another floor with ward
      // session move, and one handle is one open session.
      {
        sha256: 'e5e54c0cb7aca0a2d780fc3eefafba25125214847a478d21dbcab4b885ab7a9c',
        era: 'design 0084 (session move)',
      },
      // design 0089 — every floor has an attending, window 1 of
      // its host, and wsa N joins it.
      {
        sha256: '5be5a3cd7ee174f0c002539b1bdb5e422f8839b86b014cfe1f72707bf57fc3d1',
        era: "design 0089 (the floor's attending)",
      },
      // design 0082 — a task is moved to another floor with ward task move.
      {
        sha256: 'f627f8a1dcc7ec3dd0cc5317959e458dc267bd89eb2c330736cfe352a3cfc778',
        era: 'design 0082 (task move)',
      },
      // design 0092 — a mutation runs on its own before what depends on it,
      // an upgrade's two commit homes, syncing two machines, and a
      // reflection's repository lessons.
      {
        sha256: '5a28d7426e4c24e5d75296afcf2448de2b56a79f64cd8aa574cb917821e6c524',
        era: 'design 0092 (reflection repository lessons)',
      },
      // design 0093 — the attending is the earliest open floor session not
      // opened working a task.
      {
        sha256: 'ab1fd1fb5d07884903e8dd175c37d0b196a80fc426cb3e97e6fca07f05cb081a',
        era: 'design 0093 (the attending, by how a session opened)',
      },
      // design 0091 — a live run is moved onto a newer harness build with
      // ward session restart.
      {
        sha256: '877ccb9d035a107685569a06ce97a3e27e7c9151f8b1eb905fe727ebe30c8457',
        era: 'design 0091 (session restart)',
      },
      // design 0101 — a reflection names its deliveries with --delivers, and
      // is revised after review with no FILE.
      {
        sha256: '6aed85876aa4b037d7fb1634f0bc3bbe350e325bbe5ea12bb9cc4ae56eb82e3b',
        era: 'design 0101 (reflection deliveries)',
      },
      // design 0095 — the record is searched with ward search.
      {
        sha256: '3787b84a45542b3cfe7b9870c7f82ce36785a36e1adad7740562a311038535c7',
        era: 'design 0095 (record search)',
      },
      // design 0102 — a restart refuses a run holding background work, and a
      // refused restart leaves the prompt as it was.
      {
        sha256: '4a8c0e6b45445d164b806e2e8a9317fda090c0e87b0cbacb91beea68493ddcb6',
        era: 'design 0102 (restart at real prompts)',
      },
      // design 0106 — a session asks where it stands with ward whoami, is
      // shown it at its start, and reads this build's guidance with ward guide.
      {
        sha256: '8ab7b2bcda75b44848f32253cde75d15e1a46ced72209357c2e46354ec751445',
        era: 'design 0106 (whoami at start)',
      },
      // design 0108 — a pi session is shown it too, by an extension passed
      // with the run.
      {
        sha256: '2d82b22fa48011f24e52354470d98824109da9052d53740c118ef38f9a25a127',
        era: 'design 0108 (pi start statement)',
      },
      // design 0114 — a dream tidies the notes across the workspace, beside
      // reflection.
      {
        sha256: 'ecb56112b473481358898019cb9e03fe8f1a064c6941aa1cc0ca26a8e6537c37',
        era: 'design 0114 (dream)',
      },
      // design 0116 — a reflection's deliveries may be tasks on any floor,
      // opened where the repository's work lives.
      {
        sha256: '4b10a47dfea52a33444fa1723b56b34006f8df54445e5d56acfca95b01093306',
        era: 'design 0116 (cross-floor deliveries)',
      },
      // design 0115 — a restart may stand on the human's word that its runs
      // are idle (--assume-idle).
      {
        sha256: 'f136358aefa55e6a7fac5c0b16cb1b1b4458401e7484cb91bcce1c44d7687ad5',
        era: 'design 0115 (restart --assume-idle)',
      },
      // The merge rule relaxed: an agent merges a pull request, or lands a
      // stewardship branch, only on a human's explicit direction for that
      // pull request, branch or named batch.
      {
        sha256: '3df75d9480166594bff98c3e1410921e26b3f6c9efba2eefa30a8adbd1232168',
        era: 'merge on explicit direction',
      },
      // design 0119 — --assume-idle passes only a run whose idle Ward cannot
      // read; a run it reads busy is refused on the word too.
      {
        sha256: 'e7ea94d7102f25922ace49f52d97151b24a0b9037764315b106eb51425fce5f8',
        era: 'design 0119 (a measured busy refuses under --assume-idle)',
      },
      // design 0120 — a note's date is when its words were last written, Ward
      // dates an appended note, and each floor may set its own dream size. A
      // bare room still served an agent, and an unresumable session offered
      // no replacement at a terminal.
      {
        sha256: 'f7032cc96a1ef464308d211c2b7458461fc7430b9016e177533417334d1443a5',
        era: "design 0120 (note dates, a floor's dream size)",
      },
      // design 0123 — a declared agent is refused a bare room, and resume and
      // attach at a terminal offer to replace a session with no history to
      // resume (--on-unresumable).
      {
        sha256: 'af70d4557cbe11c61b2e4140ff2827675eac0a719ce5a8a8d5dd8ae0898d808e',
        era: 'design 0123 (agents refused bare rooms; replacing an unresumable session)',
      },
      // design 0126 — a close refuses while a process runs in a worktree it
      // would remove.
      {
        sha256: '83e42e641daa8e3889de0f45470e640e83a19df927835cf9584ac60a2c3392b9',
        era: 'design 0126 (a close refuses while a process runs in its worktree)',
      },
      // design 0129 — a task's close closes the floor sessions working it, and
      // resume picks their conversations up.
      {
        sha256: 'cb8a337ee908ab4e623d3945306bd8dcf524eb34ee3991f84917a6da495b8c3a',
        era: "design 0129 (a task's close closes the floor sessions working it)",
      },
      // design 0130 — `ward task brief --append` adds a dated, signed section
      // and keeps the brief as it stood.
      {
        sha256: '7e2616a2a7495ffba512d565f5b40afb96428a00163b583519af3273eb370b15',
        era: 'design 0130 (task brief --append)',
      },
      // design 0132 — a floor host in Rex: attach brings the run's tab to the
      // front in the Rex app, observe prints its screen.
      {
        sha256: 'c3008793ed03ce1c6cbe2a5c75da4403426f2286304d044ecab3b19f3e5ea2ea',
        era: 'design 0132 (a floor host in Rex)',
      },
      // design 0133 — a task opened after a reflection merged is added to it
      // with ward reflection record FLOOR --delivers ADDRESS.
      {
        sha256: '08d951eaff29b60e064d5d8908a67feeadac523f4d45caab13c09e89fc81d4d5',
        era: 'design 0133 (reflection delivery after merge)',
      },
      // design 0137 — a floor's Rex session and its tabs are named after the
      // floor's emoji.
      {
        sha256: 'f6863f2c1b95d45bf16d677c977de528ed9d2c899f9e6b65d3194dc819644ab2',
        era: "design 0137 (the floor's emoji in Rex's names)",
      },
      // Current since design 0138: a floor closes only when someone closes it
      // (ward project close); a floor with no open task is vacant.
    ],
  },
];

/**
 * How an on-disk artifact stands against its lineage:
 * - `current` — byte-identical to the default this build installs.
 * - `stale` — matches a historical default (or the fingerprint recorded at
 *   install): Ward wrote every byte, nobody touched it since — merely old,
 *   and the upgrade may replace it mechanically.
 * - `customized` — matches nothing Ward ever wrote: the yours-tier working
 *   as intended, and exactly what the upgrade must leave byte-untouched.
 * - `missing` — not on disk at all.
 */
export type ArtifactStanding = 'current' | 'stale' | 'customized' | 'missing';

export interface ArtifactClassification {
  readonly standing: ArtifactStanding;
  /** The era whose default the bytes match — present exactly when `stale`. */
  readonly era?: string;
}

/**
 * Classify one installed artifact at `root`. `baselineSha` is the fingerprint
 * the baselines document recorded at install time, when it has one: bytes
 * matching it were written by Ward even if they match no shipped default this
 * lineage knows (a defensive widening — today every baseline hash is also a
 * lineage hash). Absence of both matches reads as customized: the safe
 * direction, an artifact never mechanically overwritten on a guess (0005).
 */
export async function classifyArtifact(
  root: string,
  lineage: ArtifactLineage,
  baselineSha?: string,
): Promise<ArtifactClassification> {
  const file = join(root, lineage.path);
  if (!existsSync(file)) return { standing: 'missing' };
  const sha = await sha256OfFile(file);
  if (sha === sha256OfText(lineage.current())) return { standing: 'current' };
  const match = lineage.history.find((version) => version.sha256 === sha);
  if (match !== undefined) return { standing: 'stale', era: match.era };
  if (baselineSha !== undefined && sha === baselineSha) {
    return { standing: 'stale', era: 'the default recorded at install' };
  }
  return { standing: 'customized' };
}
