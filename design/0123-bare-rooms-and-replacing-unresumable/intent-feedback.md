# 0123 — Intent feedback

> Intent frictions found while building agents naming tasks by full address and replacing a session
> with no history at a terminal.

## IF-001 — The bare-room shorthand reads as accepted from every caller

- **Slice:** [`intent/01-concepts/00-domain-model.md`](../../intent/01-concepts/00-domain-model.md),
  _Identity_ (the paragraph on the bare room number, and the identity table's Task row), and the
  glossary's _Identity (slug + code)_ row.
- **Friction:** the slice says the bare room is "accepted while it is unique among the workspace's
  open tasks", with no caller named. The human shell's asymmetry (§8) makes the shorthand a human
  affordance, and the slice's own closing line says the shorthand is what a human types, but a
  reader of _Identity_ alone would expect an agent's bare `t1` to resolve. This build refuses it to
  a declared agent on every verb.
- **Assumption made to keep moving:** the shorthand is a human-audience affordance under the human
  shell's asymmetry, so refusing it to a declared agent honors intent rather than changing it.
- **Proposed revision:** in _Identity_, after "accepted while it is unique among the workspace's
  open tasks", add: "and only from a human: a declared agent passes the full address, and is refused
  the shorthand with the address it names now. _Why:_ what a bare room names moves as tasks open and
  close, and an agent acting on what it read earlier cannot see the move." Carry "for a human" into
  the Task row and the glossary row.
- **Status:** adjudicated — [#233](https://github.com/crumley/ward/pull/233), merged 2026-12-15: the
  bare room is a human's shorthand only, and a declared agent passes the full address

## IF-002 — Demonstrable presence names one case; a refused resume at a terminal is a second

- **Slice:**
  [`intent/02-subsystems/07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md),
  _Constraints_, the paragraph "The three constraints govern every interactive moment this layer
  takes".
- **Friction:** the paragraph says deliberate entry is satisfied by demonstrable presence, and names
  the case that establishes it: a foreground run the human just exited. This build asks a question
  in a second moment, when a human's `resume` or `attach` is refused because the session has no
  history. The human typed the command at a terminal and is waiting on its answer, so presence is as
  clear as at an exit, but the slice does not say this case counts.
- **Assumption made to keep moving:** a human whose own resume or attach was just refused at a
  terminal is demonstrably present, and the other two constraints hold literally (default no,
  `--on-unresumable` pre-answers, no agent or non-terminal caller is asked).
- **Proposed revision:** after the exit case, add: "A second: when a resume or attach the human
  typed at a terminal is refused because the session has nothing to resume, the shell may ask
  whether to close it and open a fresh one in its place. That answer is also the human's close,
  never Ward's, and since a missing history may be a lost conversation, its default keeps the
  session."
- **Status:** adjudicated — [#233](https://github.com/crumley/ward/pull/233), merged 2026-12-15: a
  resume or attach refused at a terminal is a second case of demonstrable presence, its default
  keeping the session
