# 0095 — Searching the workspace record

> The workspace record becomes searchable by content through qmd, an optional local index: a
> dedicated qmd index per workspace, refreshed on demand, whose hits come back named by address
> rather than by path. It is built as a Ward verb, `ward search`, searching by keyword.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28

A workspace's record grows with every task. This one holds 1,316 markdown files (5.4 MB) under
`projects/`, `sessions/`, `tasks/` and `repositories/`: task records, briefs, hand-offs, floor
notes, reflection records, session records. Ward answers questions about state well (`ward status`,
`ward task show`, `ward task list --slug`), but it has no answer for a question about content, such
as "the task where we decided X" or "which floor's notes say Y". The only route is to grep the tree,
which means knowing which words were used, and the results are paths the reader must then translate
back into addresses. Floor notes and reflections exist so the next session finds what the last one
learned ([0055](../0055-floor-manifests/README.md), [0069](../0069-floor-reflection/README.md)); a
fact that cannot be found is not found.

qmd is a local markdown search tool: a BM25 keyword index, plus optional vector embeddings and local
reranking models, kept in a SQLite file on the machine. It is already the established choice for
indexing a markdown corpus on machines Ward runs on. The usual integration pattern is to register a
collection once, keep it fresh from git hooks, and give the caller a routing search that prints a
grep line when qmd is absent. This entry takes the parts of that pattern that fit a record written
by many concurrent verbs and synced from other machines, and changes the rest.

The entry number is three past the highest on the main line when it was written, so it cannot
collide with entries being written in parallel.

## Serves intent

- [`00-metadata-store.md`](../../intent/02-subsystems/00-metadata-store.md), _Left to
  implementation_: the index is a derived cache over the record, never a second truth. It is rebuilt
  from the record, holds no fact the record lacks, and is consulted only to find records.
- [`01-principles.md`](../../intent/00-foundation/01-principles.md): **§20**, qmd is an optional
  capability and every surface says honestly when it is unavailable. **§12**, a search hit spends
  less context than walking a tree. **§4**, the index never leaves the machine. **§6**, registering
  the index is check-then-do.
- [`07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md), _A self-diagnosis command_:
  `ward doctor` names qmd among the optional tools Ward can use, and says whether this workspace's
  index can serve.
- [`06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md), _What may live
  outside the workspace_: the index is a convenience kept in machine-level storage, and nothing in
  understanding or resuming work depends on it.
- [`05-context-loading.md`](../../intent/01-concepts/05-context-loading.md): agents learn the search
  from one bullet in the workspace manifest they already read.

## Scope

- **In:**
  - **What is indexed.** The prose of the record: the root `AGENTS.md`, each floor's `project.md`,
    `notes.md` and other floor-level documents, reflection records, task records, briefs and
    hand-offs, session records at every scope, legacy bare tasks, and repository records. That is
    866 of the 1,316 files here. Closed work is indexed exactly as open work, because most of a
    workspace's decisions sit in tasks that have closed.
  - **What is not indexed.** Worktree records (432 files here) hold only a repository, a branch and
    a path. That is bookkeeping, and it outranks prose on any query that names a branch: on the
    query "qmd index", worktree and session records filled the top three hits. Also left out: the
    floor manifests (16 byte-identical copies of Ward's template, already covered by the root
    manifest), `workspace.md` and `catalog.md` (identity, no prose), the `CLAUDE.md` links, and
    everything outside the record trees: `repos/`, `floors/` (whose worktrees are repository
    checkouts), and `.ward/`. A repository indexes itself if it wants to be searched. Mixing code
    documentation into the record would swamp it, and two copies of one repository (checkout and
    worktree) would answer every query twice.
  - **Where it lives.** One dedicated qmd index per workspace, named `ward-<workspace id>`
    ([0054](../0054-workspace-id/README.md)), holding one collection, `record`, rooted at the
    workspace root. qmd keeps it in its own machine-local storage:
    `$XDG_CACHE_HOME/qmd/ward-<id>.sqlite` (default `~/.cache/qmd/`) for the index, and
    `$XDG_CONFIG_HOME/qmd/ward-<id>.yml` for the collection's root and mask. Nothing is written
    inside the workspace.
  - **Freshness.** On demand: every search runs qmd's incremental update first, so keyword search is
    always current.
  - **Addresses.** A hit names what it belongs to: a task by the address Ward speaks everywhere else
    (`f5t54`, `legacy-t2`, or the slug-qualified address where the room alone would not name it;
    [0058](../0058-room-collisions/README.md)) with its state, a floor by number, a session by its
    id, a repository by name, along with the record kind and the path.
  - **The verb.** `ward search TERM [-n|--max N] [--json]`, default 20 results, a read verb that
    takes no store lock. Its flags and its `mode` field (`qmd` or `unavailable`, with a `hint` grep
    line when unavailable) follow the routing search other qmd integrations already offer, so a
    caller who knows one knows the other.
  - **Doctor.** qmd is reported as an optional tool (`qmd`, with its version), and, where qmd is
    installed, whether this workspace's index exists and stands at this root with this mask
    (`record index`). Both are `info` at worst: nothing is broken without them.
  - **Without qmd** nothing changes, except that a search reports itself unavailable and prints the
    grep that would answer the same question.
- **Deferred:**
  - _Searching by meaning (`--deep`)._ Deep search needs `qmd embed` and then `qmd query`. The
    refusal the design asks for ("never start a download an agent did not ask the human for") cannot
    be kept by checking for vectors alone: an embedded index proves only that the 334 MB embedding
    model is on disk, and `qmd query` also loads the 639 MB reranker and the 1.3 GB expansion model,
    downloading them on first use. Keeping the promise means reading qmd's model cache, which is
    qmd's internal layout. Safe to defer: keyword search answers the questions the record is mostly
    asked, a human can run `qmd --index ward-<id> query` by hand today, and `--deep` slots into the
    same verb later without changing its other flags or its shape (a new `mode` value).
  - _A built-in search without qmd._ Ward reads every record file anyway, so a plain substring scan
    could stand behind the same verb as a baseline (§19). Safe to defer: the unavailable answer
    already prints a working grep, and a baseline worth building should be built once real searches
    show whether ranking matters for a record this size.
  - _A refresh hook as an optimization._ `post-commit` and `post-merge` hooks could keep the index
    warm so that most searches find nothing to update. Safe to defer: correctness never depends on
    them (Design, _Not git hooks_), searches cost 0.27–0.55 s of refresh today, and a hook installed
    later leaves the search's own refresh and registration check in place.
  - _Removing a deleted workspace's index._ A workspace that is deleted leaves 5–12 MB in qmd's
    cache. Safe to defer: the index is derived and inert, deleting its two files is always safe, and
    doctor run in one workspace cannot see another workspace's leftovers.
  - _Searching the record together with another qmd corpus._ A dedicated index cannot be queried
    together with qmd's default index in one call. Safe to defer: questions about the record name
    the record, and a caller who wants both runs two searches.
- **Acceptance** (the numbers are this entry's measurements, below):
  1. On a machine without qmd, `ward search TEXT --json` exits 0 with `mode: "unavailable"` and a
     `hint` holding a grep over the record trees, and `ward doctor` reports qmd as an optional tool
     that is absent.
  2. In a test workspace with qmd on `PATH` and `INDEX_PATH` and `QMD_CONFIG_DIR` pointed at
     per-case scratch, a first `ward search` creates the index, and a second creates nothing.
  3. A hit in a task's brief carries that task's address. After `ward project rename`,
     `ward project renumber` or `ward task move`, the next search returns the new address and never
     the old one.
  4. After the workspace root moves, the next search re-registers the collection at the new root and
     still finds what it found before.
  5. Worktree records and floor manifests never appear in hits.
  6. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _A dedicated index per workspace, not a collection in qmd's default index._ A collection in the
    default index is what "one collection per workspace" first suggests, and it has a real
    attraction: one `qmd query` would search the record and any other corpus on the machine, and
    qmd's MCP server and skill read the default index without being told otherwise. It lost because
    the default index is shared state. Its configuration file is the one other tools register their
    collections in. An unscoped `qmd update` or `qmd embed` run for another corpus would re-index
    and embed the record too. And removing the workspace's collection means editing a file other
    tools own. A named index (`qmd --index NAME`) is qmd's own isolation: it gets its own SQLite
    file and its own configuration file, and nothing run against another index touches it. The cost:
    every qmd command aimed at the record must carry `--index ward-<id>`, so a caller has to learn
    the name, and the record cannot be searched in the same call as another corpus.
  - _The index is named by the workspace id, not by its name or path._ A name can be shared by two
    workspaces and a path changes when a workspace moves; the id is immutable and unique
    ([0054](../0054-workspace-id/README.md)). Two clones of one workspace on one machine share an id
    and so share an index. Each search re-registers the collection at its own root when it finds the
    other's there. That costs about half a second, and since the content is the same, the vectors
    are reused. The answers stay correct for whichever root asked, so no special case is needed.
    Each machine keeps its own index, so two machines sharing a workspace never meet in it.
  - _Refresh on demand, not on mutation or schedule._ The usual pattern fires an update after each
    write, which fits a corpus that changes through one tool. The record changes through every
    `ward` mutation (concurrent, from many sessions) and through syncs from other machines that no
    `ward` verb sees. Refreshing on mutation would add a spawn to every write and still miss the
    syncs. A scheduled job would be stale between runs and is machine setup Ward cannot see. An
    incremental keyword update of the whole record takes 0.27–0.55 s, so paying it at the start of
    each search makes the index exactly as fresh as the record, every time, at a cost only the
    searcher pays.
  - _Not git hooks in the workspace's own repository._ The other usual pattern refreshes from git
    hooks: `post-commit` and `post-merge` in the workspace repository, each running the update.
    Coverage looks complete at first. Every record write is a `git commit` (the journal), a
    stewardship merge is a `git merge --no-ff`, and a sync that arrives as a merge fires
    `post-merge`: measured on git 2.56, `git pull`, `git pull --rebase` with nothing local (git
    fast-forwards it as a merge), and `git merge --ff-only` all fire it, and a `pull --rebase` that
    replays local commits fires `post-commit` for each replayed commit. The attraction is that
    searches would skip the refresh.
    - _Every write pays instead._ Writes far outnumber searches: this workspace's journal took 391
      commits in its last seven days, and each would pay the 0.27–0.55 s a search now pays once.
      Running the hook in the background removes the wait, but a search issued right after a write
      can then run before the update lands. Measured: a search started beside two updates saw the
      state from before them.
    - _Some syncs fire neither hook._ `git reset --hard origin/main` fires no hook at all, and
      `git rebase origin/main` with nothing local fires only `post-checkout` (both measured). Either
      is a reasonable way for a human to bring a machine's record up to date, and an index that
      silently misses them answers from the old record. Ward's own verbs all commit or merge, so the
      gap is in how a human syncs, which is exactly what Ward cannot see.
    - _Hooks are per clone and untracked._ Ward would install them on every machine, bring them
      forward on every upgrade, report them in doctor, and coexist with hooks already in
      `.git/hooks` or a `core.hooksPath` the human set. A stewardship worktree shares the
      repository's hooks, so its commits would refresh the root's index for a record the root does
      not yet hold.
    - _The search still has to check._ The moved-root guard (Mechanisms) is needed at search time
      whatever keeps the index fresh: after a root moves, `qmd update` silently drops every file and
      exits 0. Reading the registration took 0.15–0.20 s against the update's 0.25–0.36 s on the
      same index, so a hook would save about a tenth of a second of the search's own time.

    Refreshing at search time is correct by construction: whatever changed the record, and however,
    the search sees it. A hook stays possible later as an optimization on top, with the search still
    verifying the registration (Scope, _Deferred_).
  - _Keyword search; meaning later, and never implied._ Keyword search needs no models and answers
    in under a second. Semantic search needs 1.6–2.25 GB of local models and 3–15 s per query. It
    earns that cost on paraphrase, and only there (see _Measurements_). A search must never start a
    multi-gigabyte download because an agent picked a flag, so this entry builds keyword search
    only, and defers meaning (Scope).
  - _Addresses are derived at read time, never stored in the index._ The alternative was to attach
    each task's address to its documents as qmd context, which would make raw qmd results carry
    addresses too. It lost because addresses change: under a renumber or a task move
    ([0081](../0081-floor-renumber/README.md), [0082](../0082-task-move/README.md)), any address the
    index held would be served stale until the next refresh rewrote it. Paths, by contrast, are
    exactly what qmd already tracks. Mapping a hit's path to an address at read time, against the
    record as it stands, cannot be stale. The cost: a raw `qmd` result names a path and not an
    address, so a caller who skips Ward has to read the floor and room from the path.
  - _The index lives in qmd's own storage, not under `.ward/`._ Keeping it inside the workspace
    would tie its life to the workspace's. It lost because qmd moves its database only through
    `INDEX_PATH`, an override it documents for testing. A human running `qmd --index ward-<id>` by
    hand should reach the same index Ward does. And an index outside the workspace tree can never be
    committed or swept up by a synced folder, whatever the ignore policy says. The cost is the
    deferred orphan when a workspace is deleted.
- **Layout:** a small `src/` module owns the conversation with qmd: probing it, naming the index,
  registering and re-registering the collection, updating, searching, and reading hits. It sits
  beside `src/forge/gh.ts`, the other optional external tool, which follows the same
  probe-then-degrade shape. Mapping a hit to an address belongs in `src/workspace/`, next to the
  code that already resolves task directories and slug-qualified addresses. Mapping is a fact about
  Ward's layout, not about qmd. The record-kind mask is a constant in that module, next to the
  layout code it mirrors, so a change to the layout and a change to the mask land in one diff.
- **Mechanisms:**
  - _Registration is check-then-do._ Before each update, Ward reads the collection's root and mask
    (`qmd --index ward-<id> collection show record`). A missing collection is created. A root or
    mask that differs from this workspace's is removed and re-added, which is qmd's only way to move
    a collection. Measured: this is needed, not defensive. After a root moves, `qmd update` finds no
    files at the old root, reports all 1,316 removed, and exits 0, so an unguarded search would
    answer "nothing" with no error. Re-adding costs 0.4 s, and the vectors survive because qmd keys
    them by content hash. One context string is registered for the collection (what the record is
    and what its kinds are), which qmd hands to its reranker.
  - _The mask names record kinds positively._ qmd's command line takes one include glob and no
    exclusions (ignore patterns exist only in its configuration file). So the mask lists the kinds
    that are indexed rather than the ones that are not:
    `{AGENTS.md,projects/*/!(AGENTS).md,projects/*/{reflections,sessions}/*.md,projects/*/tasks/*/*.md,projects/*/tasks/*/sessions/*.md,sessions/*.md,tasks/*/*.md,tasks/*/sessions/*.md,repositories/*.md}`.
    qmd never follows symbolic links and skips dot-directories, which keeps out the `CLAUDE.md`
    links and `.ward/`. A new record kind stays unsearched until the mask names it. That fails
    toward silence, never toward noise, and the mask's test pins the kinds.
  - _From hit to address._ qmd reports a hit as a virtual path, `qmd://record/<path>`, normalized by
    lowercasing and turning other punctuation into `-` (a session file `…-1@dstar.md` comes back as
    `…-1-dstar.md`). Ward therefore never uses that string as a filesystem path. Floor and room
    numbers and slugs survive normalization intact, so the record directory resolves from the
    layout: `projects/<N>-<slug>/tasks/t<R>-<slug>/` is a task on floor N, `tasks/t<R>-<slug>/` a
    legacy bare task, `projects/<N>-<slug>/` a floor. The task's record then gives its state, and so
    its address. A session or repository hit is matched to the real file in its directory by
    comparing names with punctuation folded; the file's name is the session's id or the repository's
    name.
  - _A hyphen is a space._ qmd's keyword syntax reads `-word` as an exclusion, and it applies that
    inside a word too: measured, `session-restart` and `ansible-lint` each found nothing while
    `session restart` and `ansible lint` found the tasks they name. Slugs are hyphenated, and a slug
    is what a session most often types, so Ward turns a hyphen joining two words into a space before
    qmd sees the term. A `-` that starts a token stays qmd's exclusion.
  - _Without qmd_, the search reports `mode: "unavailable"` and a ripgrep line over the indexed
    trees, the same answer every degraded surface gives (§20). `ward doctor` names the install.
  - _Isolation for tests and probes._ `INDEX_PATH` (the SQLite file) and `QMD_CONFIG_DIR` (the
    configuration directory) redirect qmd completely. The models directory is fixed at
    `~/.cache/qmd/models/` and is only read, so tests share it, and keyword-mode tests need no
    models at all. Every measurement below ran this way, against a copy of the record and against
    the live record read-only. qmd's default index and configuration were byte-for-byte unchanged
    afterwards.
  - _Measurements_ (qmd 2.0.1, Apple M3 Pro with Metal, load average about 4, models already on
    disk):

    | What                                       | Result                                                  |
    | ------------------------------------------ | ------------------------------------------------------- |
    | Keyword index, whole record (1,316 files)  | 0.49 s; 5.3 MB on disk                                  |
    | Keyword index, record-kind mask (866)      | 0.40 s                                                  |
    | Update, nothing changed                    | 0.55 s                                                  |
    | Update, one file changed                   | 0.27 s                                                  |
    | Update after a floor directory rename (69) | 0.29 s; 69 removed and 69 added, 0 to re-embed          |
    | First embedding (1,301 documents)          | 36.6 s; 1,562 chunks; index grows to 11.7 MB            |
    | Embedding after one file changed           | 1.3 s, mostly model load                                |
    | Keyword search                             | 0.2–1.0 s                                               |
    | Vector search (`vsearch`)                  | 2.7–14 s; uses the embedding and query-expansion models |
    | Hybrid search (`query`)                    | 5.7–14.7 s; uses all three models                       |
    | Models on disk                             | embedding 334 MB, reranker 639 MB, expansion 1,282 MB   |
    | Two updates and a search at once           | all exit 0; the search saw the state before the updates |

    Quality, on queries a session would really ask. Keyword search found the brief that set the
    floor-emoji rule from a plainly worded question about it, and found the floor notes that record
    pty exhaustion from the error text. On paraphrases that share few words with the record, keyword
    search returned nothing for a question about the multiplexer crashing when a view was torn down.
    For "two computers handed out the same task number" it returned the manifest's rule but not the
    task that built the fix. Hybrid search ranked the floor notes holding the crash fact first, and
    put the room-collision task in the top three. One paraphrase (a test timing out under load) was
    missed by all three modes: the fact is a single bullet in a long notes file. So the record's
    densest files are where meaning helps most and also where chunking dilutes it. Keyword search is
    the right default; meaning is worth keeping current only for whoever asks for it.

## Open questions

- **How much of this Ward owns** — _resolved: A, a Ward verb, aligned with how other qmd
  integrations shape their search where this entry left room._ Three shapes satisfy the scope above.
  They differ in who keeps the index right.

  **A. A Ward verb, `ward search TEXT [--deep] [--json]`.** Ward names the index, registers and
  re-registers the collection, updates it before every search, maps hits to addresses, and degrades
  to the grep line without qmd. `ward doctor` gains three findings (qmd, the index, embeddings), and
  the workspace manifest gains one bullet:

  > **Search the record before you walk it.** `ward search TEXT` finds the brief, note, reflection
  > or record that says something and names each hit by its address, which `ward task show` takes
  > next. It searches keywords; `--deep` searches meaning once the index has been embedded. Without
  > qmd it prints the grep to run instead.

  _Cost:_ one module over qmd's command line, one verb with its schema, doctor findings, the
  template bullet and its lineage entry, and the tests above. Each search pays 0.3–0.55 s of
  refresh. The coupling to qmd's text output (`collection show`, `status`) is pinned to qmd 2.x and
  named by doctor when it breaks.

  **B. A documented convention.** The manifest tells the agent how to register and search the index
  with qmd itself, and `ward doctor` prints this workspace's index name and the exact registration
  command. _Cost:_ doctor findings and template text only. But each caller must remember to update
  before searching, or get stale answers; the measured root move shows a stale registration
  answering "nothing" with exit 0. The mask, spelled out in prose, drifts when the layout changes.
  And because the manifest template is the same in every workspace, it cannot spell this workspace's
  index name: every search starts with a trip to `ward doctor`. Results are paths, and the manifest
  has to teach reading an address out of one.

  **C. Machine setup only.** Doctor mentions that qmd can index the record, and nothing else
  changes. _Cost:_ nothing to build. But nothing tells an agent the index exists, nothing keeps it
  fresh, and it serves only whoever set it up and remembers it.

  **Recommendation: A.** Its whole cost is code Ward can test, and each property that makes the
  index trustworthy is one Ward is the only party able to keep: freshness against syncs it alone can
  see, a root that has moved, a mask that follows the layout, addresses that change under rename,
  renumber and move. B hands those to every caller on every search; C hands them to no one. A is
  built keyword-first: `--deep`, with its refusal until the first embedding, can be built in the
  same entry or follow it without changing the verb.
- **Whether the first search may create the index** — _built as recommended, not yet ruled on._ A
  creates it on the first `ward search`: a sub-second, derived, machine-local write, and creating
  the index is the verb's whole job. An explicit step (`ward search --setup`, or a guided-setup
  page) would make the write a deliberate act, at the price of a refusal on the first search on
  every machine. The recommendation is to create on first search, and never to embed implicitly.
