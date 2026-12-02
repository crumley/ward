# 0114 — Intent feedback

> Intent frictions found while building `Dream: tidying the notes across the workspace`.

## IF-001 — Whether a dream's own task is finished work for the ground floor's reflection

- **Slice:**
  [`04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md),
  _Dream: tidying what the workspace already knows_ (as the intent change for reflection due and
  dream writes it), the bullet _It never moves a reflection cursor_.
- **Friction:** a dream is carried by a task on the ground floor. Once closed, that task is a closed
  task no reflection has covered, so by the uncovered-set rule it waits for the ground floor's next
  reflection and counts toward the ground floor's reflection cadence. A reflection's own task is
  left out of that set, because counting it would leave one more task for every next reflection
  (design 0069). The intent says a dream never moves a reflection cursor, and why: moving it would
  hide unreflected work. It does not say whether the dream's own vehicle is work to reflect on.
  Leaving it out could be read as hiding work, and counting it makes every dream add one item to the
  ground floor's reminder.
- **Assumption made to keep moving:** a dream's own task is left out of the ground floor's uncovered
  set, as a reflection's own task is, and its close adds no reflection hint. Every other task's
  coverage is unchanged, and the test asserts every floor's uncovered set is the same before, during
  and after a landed dream. The dream's reasons are in its record and its diff, which are what a
  reflection would have read.
- **Proposed revision:** add to the bullet _It never moves a reflection cursor_: _Nor is a dream
  itself finished work for a reflection to read: like a reflection's own vehicle, its product is the
  notes and its reasons are in its record, so the task that carried it does not wait for the ground
  floor's next reflection._
- **Status:** pending.

## IF-002 — The time rule needs a dream of every floor and notes that moved

- **Slice:**
  [`04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md),
  _Dream_, the bullet _It comes due too_ ("Notes grown past a size, or long enough since the last
  dream").
- **Friction:** "since the last dream" is ambiguous once a dream can be focused on one floor. A
  focused dream tidied one floor, and counting it would silence the reminder for every other floor.
  "Long enough" also fires on a workspace whose notes have not changed since the last dream, where a
  dream has nothing new to tidy and the warning would teach the human to ignore it.
- **Assumption made to keep moving:** the time rule counts from the last dream of every floor (or
  from the workspace's creation, before the first), and fires only when some floor's notes changed
  on the main line after it landed. The size rule is per floor and measured on the notes as they
  stand, so any dream that shrinks a floor's notes clears it.
- **Proposed revision:** in _It comes due too_, read: _A floor's notes grown past a size, or long
  enough since the last dream of every floor while the notes have changed since, make a dream due._
- **Status:** pending.
