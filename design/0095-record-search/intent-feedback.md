# 0095 — Intent feedback

> Intent frictions found while designing `Searching the workspace record`.

## IF-001 — The intent asks nothing of finding the record by content

- **Slice:** [`07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md), the capability
  list (beside _A self-diagnosis command_).
- **Friction:** the intent makes the record readable (markdown with typed front matter), addressable
  (`f<floor>t<room>`), and listable by state, but nothing says a human or an agent can find the
  record that says something without already knowing where it is. Floor notes and reflections exist
  so the next session finds what the last one learned
  ([`04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md)). As
  the record grows, finding by path stops scaling, and no slice names that as a need. The design
  therefore cannot cite an intent for its central affordance, only for the constraints around it:
  the derived-index bound in
  [`00-metadata-store.md`](../../intent/02-subsystems/00-metadata-store.md), and §20.
- **Assumption made to keep moving:** content search is a shell capability that serves §1 and §12.
  Its answers are addresses, so a hit leads into the verbs that already take one. Any index behind
  it is a derived cache under the metadata store's bound, and it is optional under §20.
- **Proposed revision:** add a capability bullet to `07-human-shell.md`: _The record can be searched
  by content._ A human or agent can ask which records say something and get each hit named by the
  address or id it belongs to, not only by path, because an address is what every other verb takes
  and paths change under rename, renumber and move. Any index that serves the search is derived from
  the record, machine-local and never tracked. A machine without the index's tool still gets an
  honest answer: unavailable, with what to run instead (§20). _Left to implementation:_ the index
  tool, its modes, and when it refreshes.
- **Status:** pending.
