# 0113 — Intent feedback

> Intent frictions found while building
> `Reflection due: one rule, three surfaces, a cadence in the
> record`.

## IF-001 — Configuration resolves on two rungs, and the cadence needs a floor rung and the record

- **Slice:** [`07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md), _Opinionated
  configuration, global and workspace-local_.
- **Friction:** the slice says configuration resolves on two axes, global and workspace-local, and
  that the narrower rungs (project, task, session) are not yet built. The reflection cadence
  resolves on a different pair: the workspace record and a floor's record. It has no global rung at
  all, because whether a floor is due must read the same on every machine that shares the floor. The
  slice has no place for a setting that is about the record rather than the human's tool, nor for a
  floor rung that exists for one family of settings and not for the agent's.
- **Assumption made to keep moving:** the cadence is record configuration. It is kept in the
  workspace record (defaults) and in a floor's record (override), resolved per key from the floor to
  the workspace, set only through a verb, and never read from a machine's config. The agent settings
  keep their two axes unchanged.
- **Proposed revision:** add to the configuration bullet: _Some settings are about the work rather
  than the tool, and travel with the record: they are set in the workspace record, may be overridden
  per floor in that floor's record, resolve per key from the floor to the workspace, and have no
  global rung, so every machine sharing a workspace reads the same value. A routine's cadence is the
  first._ The line that the project rung is not yet built would then say so of the agent settings
  only.
- **Status:** pending.

## IF-002 — A key set at neither level is unset, and a cadence key set nowhere is Ward's default

- **Slice:** [`07-human-shell.md`](../../intent/02-subsystems/07-human-shell.md), the same bullet:
  _a key set at neither level is **unset** — not defaulted by either_.
- **Friction:** for an agent setting, unset means "pass nothing and let the harness decide". A
  cadence key has no harness behind it: unset has to mean some number, or the reminder would never
  fire on a workspace nobody configured. The rule as written cannot hold for it.
- **Assumption made to keep moving:** a cadence key set at neither level takes Ward's default (5
  tasks, 14 days). The verb shows each key's source (`floor`, `workspace`, `default`), so the
  default is never invisible.
- **Proposed revision:** qualify the sentence: _a key set at neither level is unset, and means
  whatever the thing configured does without it — the harness's own default for an agent setting,
  Ward's stated default for a setting Ward itself acts on._
- **Status:** pending.

## IF-003 — Cadence triggers are an open question; a count-or-age reminder answers part of it

- **Slice:**
  [`04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md), _Open
  questions_, _Cadence/boundary triggers_.
- **Friction:** the slice leaves open whether cadence reflection is triggered by time, by events, by
  the human, or a mix. This entry builds one answer for the cadence kind: Ward says a floor is due
  by count or by age, and the human (or an agent the human asks) starts it. Ward starts nothing
  itself. The intent does not yet say that a reminder, rather than a run, is the trigger, or that
  the cadence belongs to the floor.
- **Assumption made to keep moving:** cadence reflection is triggered by the human on Ward's
  reminder. The reminder fires on a count of unreflected closed tasks or on the age of the oldest,
  configurable per floor and able to be turned off, and it is said where the human already looks
  (doctor, status, a task's close), never pushed.
- **Proposed revision:** settle that open question for cadence reflection: _Cadence reflection is
  started by the human, prompted by Ward: a floor is due once enough finished work waits on it, or
  the oldest has waited long enough, by a cadence set for the workspace and overridable per floor.
  Ward says so where the human already looks and starts nothing; a floor may turn the reminder off._
  Scope-boundary and recovery triggers stay open.
- **Status:** pending.

## IF-004 — The format level gates a behavior here, not only a shape

- **Slice:** [`06-workspace-lifecycle.md`](../../intent/01-concepts/06-workspace-lifecycle.md),
  _Version skew: what a mismatched CLI may do_.
- **Friction:** the slice ties the level to shape: a newer CLI on an older workspace reads, and only
  writes of a new shape wait. The reminder's new defaults need no new shape, so by that rule a newer
  Ward could apply them to a workspace still at level 6. Then two machines sharing that workspace,
  one updated and one not, would disagree about whether the same floor is due, which is the
  disagreement the level otherwise prevents.
- **Assumption made to keep moving:** below level 7 a newer Ward applies the rule older Wards apply
  (a count of five, no age, no doctor finding), and the new rule takes effect with the upgrade. The
  cadence verb's read names the format as the source of the rule.
- **Proposed revision:** add to the newer-CLI bullet: _Where a derived answer changes with the same
  release that raises the level, the newer CLI gives the older answer until the workspace is raised,
  so every machine sharing it says the same thing about the same record._
- **Status:** pending.
