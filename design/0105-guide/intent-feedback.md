# 0105 — Intent feedback

> Intent frictions found while building `ward guide`.

## IF-001 — The glossary's room and dispatch are not the ones the CLI speaks

- **Slice:** [`glossary.md`](../../intent/00-foundation/glossary.md), the entries for **Floor**,
  **Room**, **Identity (slug + code)** and **Dispatch**; and through them
  [`00-domain-model.md`](../../intent/01-concepts/00-domain-model.md), which owns the terms.
- **Friction:** writing a table from what people say to what Ward calls it means writing down what
  Ward calls it, and the two sources disagree. The glossary has a room as a reusable resource that
  hosts sessions and occupies an anchor, coded like `4A12`, with a freed room's code reused. What
  the CLI and the installed guidance speak is `f7t3`: a task's address, in which the room is the
  task's number on its floor, held for the task's life and passed on when it closes — there is no
  room apart from a task. The glossary has dispatch as handing work _downward_ within a scope; the
  verb `ward task dispatch` hands a task _across_, to another floor, and the guidance calls that a
  hand-off. An agent that reads the glossary and then the guidance has two meanings for each word.
- **Assumption made to keep moving:** the table follows the CLI and the installed guidance, since
  those are what an agent acts through: a room is a number, a hand-off is a task sent to another
  floor, and "dispatch" appears only as the verb's name.
- **Proposed revision:** in the glossary, say of **Room** and **Floor** what is built — a task is
  addressed `f<floor>t<room>`, the room being its number on that floor — and mark the room as a
  scope in its own right, with codes like `4A12`, as the intended model the build has not reached.
  Add **Hand-off**: a task opened on another floor with its brief and its sender recorded. Leave
  **Dispatch** as the downward flow it names, and note that the cross-floor verb borrows the word.
- **Status:** pending.
