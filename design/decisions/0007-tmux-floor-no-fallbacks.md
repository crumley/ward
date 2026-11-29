# 0007 — One tmux floor, and no fallbacks beneath it

> **Status:** accepted · **Date:** 2026-11-28

## Context

[ADR 0006](0006-tmux-detached-host.md) chose tmux as the detached session host, and the host adapter
holds a version floor (`MINIMUM_VERSION` in `src/host/tmux.ts`, 3.2: per-window user options, `-e`
on respawn, the read-only observe flags and `remain-on-exit failed`). Below it the host reports
itself unusable, and a launch falls back to the foreground start
([0029](../0029-launched-sessions/README.md)), which is the session-multiplexer seam's own baseline
([`intent/02-subsystems/01-session-multiplexer.md`](../../intent/02-subsystems/01-session-multiplexer.md)).
The gate proves one release above it, the pin in `mise.toml`
([0071](../0071-ci-tiers-and-pinned-tmux/README.md)).

Every host change since has met the same question: a newer tmux fixes something (a server crash
under a detaching client, a format that reads differently), and an older one inside the floor does
not. Each time the choice was between a fallback for the older release and taking the newer
behaviour as given.

## Options considered

- **Per-feature fallbacks inside the floor** — probe the version or the behaviour and branch. It
  keeps every release from 3.2 working as well as it can. It costs a second code path per case that
  the gate never runs (CI proves the pin, not the floor), so each fallback is code that is shipped
  untested and read by every later change to the adapter.
- **Raise the floor whenever a newer release is needed** — honest, and it keeps one code path. It
  turns a host that works on an older tmux into a foreground-only one for a behaviour that may
  matter in one rare case.
- **One floor, no fallbacks, and the pin proves the behaviour** — the adapter assumes what the floor
  guarantees and is written against current tmux; nothing below the floor is built for or verified.

## Decision

The third. Ward refuses hosting below its floor and builds no fallback and no workaround for a
release at or above it that behaves worse than the pin. Where a newer release fixes a defect Ward
would otherwise trip, the design avoids the construct that trips it (as the views avoid
`destroy-unattached`), rather than detecting the release.

## Why

The live tier runs against the pinned release only, so a fallback for an older one is the one kind
of host code the gate cannot hold to anything. Context is the prime directive
([principles §1](../../intent/00-foundation/01-principles.md)): an adapter full of version branches
is expensive for every agent that has to change it, and the branches protect a population, users on
an old tmux who want detached hosting, that the foreground baseline already serves.

## Consequences

Host changes are written and reviewed against one tmux. A user on a release between the floor and
the pin may meet a defect the pin does not have, and the remedy is a newer tmux, not a Ward change.
Raising the floor stays a deliberate change to `MINIMUM_VERSION`, named in a design entry. The
nightly run against each runner's own tmux ([`nightly.yml`](../../.github/workflows/nightly.yml)) is
what shows drift, without blocking anyone.
