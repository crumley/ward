# Rex — <https://www.superlogical.com/rex/docs>

Read on 2026-11-29 from one machine: `rex` 0.1.0-preview.21, its own help, the guide it prints, and
the hook entry it keeps in the user's Claude Code settings. Nothing here was changed, and no command
that alters a session was run.

**The technique in three sentences.** Rex is a terminal multiplexer, and it teaches an agent about
itself without a file in the project: `rex skill setup` installs a skill and, in harnesses that have
hooks, a session-start hook whose command is internal to the `rex` binary. Both take their text from
the binary each time they are used, so upgrading the tool upgrades what agents are told. The hook's
output is about the session in front of it; the skill is the long form, and `rex skill show` prints
the same guide for an agent that has no skill installed.

## What it installs

One entry under `hooks.SessionStart` in the user's settings, with no matcher, so it fires on every
source:

```text
/bin/sh -c 'rex __internal session-start --agent claude 2>/dev/null || true'    (timeout 5 s)
```

Two other tools keep hooks in the same list on that machine. The guard matters: measured in
[this entry](README.md), a hook command that is missing or exits non-zero shows the human a failure
line, and this form shows nothing.

## What the hook says

1,401 bytes in 29 lines, in this order:

- the session's own identifiers as environment variables, and how to pass them to the CLI;
- that the human may be looking at a different session or pane;
- that the identifiers are inherited and have **not been checked**, and the one command that checks
  them (`rex whoami --json`);
- one paragraph on what the CLI can do, with its two vocabulary surprises spelled out (a tab is a
  window; a pane is a block);
- where the full guide is — a skill, or `rex skill show` when the skill is not installed;
- one standing instruction, to be carried out unprompted: name the session after the work.

## The guide

`rex skill show` prints 24,129 bytes in 531 lines. What it does that a flat reference does not:

- **A table from the user's words to the tool's terms and commands** — "tab", "pane", "open a
  command in a new tab" on the left; the term and the exact command on the right.
- **Requests, not flags.** Most of its length is worked requests ("show logs below the editor and
  preserve focus"), each with the command and what to save from its output.
- **Stated limits.** It names the commands that appear in help and are not implemented yet, says
  what a timeout does not tell you, and tells the agent to check the result before retrying.
- **Verify, then report in the user's terms.**

`rex --help` lists commands under headings by purpose (common commands, layout, resources,
automation, server) instead of one flat list. `rex whoami --json` answers from the server, and
reports only what exists there. `rex wait` blocks until a pane, window or session ends; `rex events`
streams what the server does.

## What did not work

- **The standing instruction was not carried out.** In the session where the hook was noticed, the
  agent never renamed its session. The hook says to do it without being asked; the guide's own
  section on naming says to do it only when the user asks. An instruction with two homes had two
  answers, and the agent took neither.
- **It appears in every session on the machine.** The hook is in the user's settings, and its
  variables are inherited through whatever started the harness, so the message opens sessions that
  no Rex terminal is in front of.

## What Ward takes

The division of labour — a short statement about this session, a long guide from the binary, one
verb that verifies — and the stated caveat. Not the install into the user's settings, not a
capability paragraph (a Ward workspace already carries its guidance), and not an instruction in the
statement. The decisions, lesson by lesson, are in [the entry](README.md).
