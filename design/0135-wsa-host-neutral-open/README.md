# 0135 — `wsa` leaves the host to Ward

> When nothing is open to join, `wsa` runs `ward session open --detach` without first looking for
> tmux. Which host places the run, tmux or Rex, is Ward's to decide, and `--detach` already refuses,
> saying why, when no host is usable.
>
> **Status:** built — awaiting review · **Started:** 2026-12-20

[0059](../0059-session-shorthands/README.md) had `wsa` check `command -q tmux` before it opened a
session detached, and refuse with exit 127 ("wsa hosts the coordinator in tmux, which is not
installed") when the check failed. Its reason was that `--detach` falls back to the foreground when
tmux is not usable, so a `wsa` that ran into the fallback would run the agent in the foreground and
then attach after it exited, starting it a second time.

That premise did not hold even when 0059 was written. Since
[0031](../0031-detached-session-hosting/README.md)'s first phase, an explicit `--detach` that cannot
be had is refused, with nothing recorded (`chooseHost`, `src/agent/host.ts`): only a _configured_
`agent.host` degrades to the foreground, and `wsa` always passes the flag. Once Rex became a host
([0118](../0118-rex-host-first-slice/README.md)), the check also became wrong. On a machine whose
`agent.host` is `rex` and which has no tmux installed, `wsa` refused to open a session that Ward
could have placed and shown in Rex.

**0059 is not superseded as a whole.** One of its affordances is, here: the tmux check before the
open, and its refusal. Everything else `wsa` does is unchanged.

## Serves intent

- [`human-shell`](../../intent/02-subsystems/07-human-shell.md): _all real logic lives in the Ward
  tool; this layer only plumbs to it_. Which host this machine uses is configuration `ward`
  resolves, and the shell cannot read it.
- [`principles`](../../intent/00-foundation/01-principles.md): **§20**, degrade honestly, diagnose
  precisely. Ward's own refusal says what is unusable (tmux missing, tmux too old, Rex unreachable)
  and points at `ward doctor`. The shell's check covered only the first of those, and only for tmux.

## Scope

- **In:** the `wsa` function body, and the test that pins what it calls.
- **Out:** `wso`, `wsr`, `wsc`, `ws`, `wrr`, `wrcd`, `wwcd` and `wws` make no assumption about the
  host. Each forwards to a `ward` verb, which picks the host itself. No other shell is emitted:
  `ward shell init` and `ward shell adopt` are fish only.
- **Acceptance:**
  1. With nothing open and no tmux on `PATH`, `wsa` and `wsa N` call `ward session open --detach`
     (with `--floor N` for a floor other than 0), read the feed again, and attach to what was
     opened.
  2. When `ward session open --detach` refuses, its message reaches the human unchanged, `wsa`
     returns its status, and nothing is attached (`test/cli/shell.test.ts`).
  3. `mise run check` passes.

## Design

- **Decisions:** no ADR. Entry-local choices:
  - **Drop the check rather than teach the shell about hosts.** The alternative was to keep the
    check and skip it when the host is Rex. That would mean asking `ward` which host is configured
    (one more process, and a new feed for a fish function to parse), only to repeat the readiness
    check `chooseHost` already makes, and in a weaker form: `command -q tmux` passes a tmux older
    than 3.2, which Ward then refuses anyway. Dropping the check leaves one place that decides and
    refuses.
  - **Ward's exit status, not 127.** 127 said a command was missing. `wsa` now returns whatever the
    open returned. That is a non-zero status that carries Ward's own refusal, and an attach never
    follows it.
- **Mechanisms:** with the feed empty, `wsa` runs `ward session open $scope --detach` and returns
  its status if it fails, then reads the feed again. An adopted `wsa.fish` from before this change
  reads `changed` in `ward doctor` until it is adopted again.
