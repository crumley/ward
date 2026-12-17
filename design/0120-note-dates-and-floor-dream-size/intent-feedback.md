# 0120 — Intent feedback

> Intent frictions found while building _What a note's date says, and a dream size each floor may
> set_.

## IF-001 — Whether a floor may turn its dream size off

- **Slice:**
  [`04-reflection-and-evolution.md`](../../intent/01-concepts/04-reflection-and-evolution.md),
  _Dream_, the bullet _The size is each floor's; the clock is the workspace's_, and the
  [glossary](../../intent/00-foundation/glossary.md)'s _Dream_ row ("a workspace default a floor may
  override").
- **Friction:** the reflection cadence's intent says a floor "overrides or turns off" its cadence.
  The dream's size says only that a floor may override it. Whether overriding includes turning the
  rule off for one floor is left unsaid, and the two neighbouring settings now read differently.
- **Assumption made to keep moving:** a floor may set its size to `off`, as a floor's reflection
  cadence and the workspace's own dream cadence may. The workspace's clock still covers that floor.
- **Proposed revision:** in the bullet, "a workspace default that a floor may override **or turn
  off**", and the same three words in the glossary's _Dream_ row. If every floor should always feel
  the size's pressure instead, the bullet says a floor may raise or lower the size but not turn it
  off, and the build refuses `off` with `--floor` (one line).
- **Status:** adjudicated — [#233](https://github.com/crumley/ward/pull/233), merged 2026-12-15: the
  item's alternative, a floor may raise or lower its size but never turn it off; the build refusing
  `off` with `--floor` landed in [#235](https://github.com/crumley/ward/pull/235)
  ([design 0130](../0130-floor-size-and-brief-append/README.md))
