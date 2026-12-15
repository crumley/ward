# 0129 — Intent feedback

> Intent frictions found while building a task's close that closes the floor sessions working it.

## IF-001

**Step 6 names two ways a run is busy; the close refuses on five, and on a run it cannot read**

- **Slice:**
  [`intent/01-concepts/03-work-lifecycle.md`](../../intent/01-concepts/03-work-lifecycle.md),
  _Completion_, step 6 ("Close the sessions working it").
- **Friction:** step 6 refuses the close "while the run of such a project-scope session is in the
  middle of a turn or holding background work". Building it, three more states cut off what a close
  would end in the same way: a question or dialog waiting on its human, a draft on its input line,
  and a run whose state Ward cannot read at all (in the foreground, on another machine, or a harness
  or host whose idle this build cannot see). The step says nothing of the operator's word that such
  a run is idle, which is how the close goes through for one.
- **Assumption made to keep moving:** "busy" in step 6 means what restart's reading means by not
  idle, so the close refuses on a question and a draft too; a run Ward cannot read is refused unless
  the operator says it is idle (`--assume-idle`), the standing rule that the operator's word
  replaces only a reading Ward cannot make.
- **Proposed revision:** in step 6, replace "in the middle of a turn or holding background work"
  with "in the middle of a turn, waiting on a question, holding a draft or background work, or in a
  state Ward cannot read", and add after the refusal: "A run Ward cannot read is closed only on the
  human's word that it sits idle; a run Ward reads busy is refused on that word too. _Why:_ the word
  stands in for a reading Ward cannot make, never against one it made."
- **Status:** pending.
