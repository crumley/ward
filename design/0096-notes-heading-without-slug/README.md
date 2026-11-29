# 0096 — A floor's notes are seeded under a heading that names no slug

> New floor notes open with `# Floor notes` instead of `# Notes — <slug>`, so a heading Ward wrote
> can no longer go stale when the floor is renamed, and Ward still never rewrites a notes file.
>
> **Status:** built — awaiting review · **Started:** 2026-11-28 · **Supersedes in part:** the seeded
> heading of [0055](../0055-floor-manifests/README.md)

[0055](../0055-floor-manifests/README.md) seeds every floor's `notes.md` once, with a heading naming
the floor's slug, and from then on the file is the floor's: Ward appends dated bullets through
`ward project note` and never rewrites a line. [0080](../0080-floor-rename/README.md) made a slug
changeable, and so left the seeded heading on the old slug, deferring the fix because a rewrite
would break 0055's rule. Two renamed floors in a working workspace now open their notes under a name
the floor no longer has, and a reader, or an agent that loads the notes into its context, sees a
floor called by its former name at the top of what it learned.

[0092](../0092-reflection-repository-lessons/README.md) set out three ways out: rewrite only the
exact seeded heading line on rename; seed new notes with a heading that carries no slug; or leave it
to reflections, which may rewrite the notes. This entry takes the second. **0055 is superseded in
part:** its seeded heading named the slug, and this one names none; everything else 0055 seeds and
rules is unchanged. It changes what Ward writes once, when it writes the file, and nothing Ward does
to a file that already exists.

## Serves intent

- [`intent/01-concepts/05-context-loading.md`](../../intent/01-concepts/05-context-loading.md): the
  floor's part of its manifest says nothing that a rename can make false.
- [`intent/00-foundation/01-principles.md`](../../intent/00-foundation/01-principles.md): **§16**,
  the slug has one home, the project record, instead of a second copy that drifts from it.

## Scope

- **In:**
  - `seedNotes` writes `# Floor notes` as the heading, and takes no slug. Every path that seeds
    notes uses it: a floor's open, convergence's backfill of a floor that lacks notes, and
    `ward project note` on a floor whose notes file is missing.
- **Deferred:**
  - _Existing headings._ Notes already seeded keep the heading they were seeded with, including the
    two renamed floors whose headings name their old slugs. Ward never rewrites a notes file, and a
    heading line that Ward once wrote is still part of that file. Safe to defer: nothing reads the
    heading, and each floor's next reflection, which may rewrite its notes, can correct it.
  - _Rewriting the seeded heading on rename._ Declined, not deferred. It would be the first rewrite
    of a notes file, and it would rest on recognising Ward's own line by its exact text, which a
    floor may have edited in a reflection to read the same way on purpose.
- **Acceptance:**
  1. `bun test test/workspace/floor-manifest.test.ts`: a new floor's notes equal `seedNotes(today)`,
     open with `# Floor notes`, and do not contain the slug.
  2. `bun test test/workspace/floor-rename.test.ts`: a rename moves the notes byte for byte.
  3. Convergence and upgrade compare no notes content. A notes file present is left as it is, and
     the backfill test's second convergence reports `satisfied` with no commit.
  4. `env -u WARD_AGENT mise run check` is green.

## Design

- **Decisions:**
  - _A heading with no slug, over one with the floor's number._ `# Notes — floor 7` would still name
    the floor and could never go stale, because a floor's number is its identity. It lost to the
    renumber verb, which changes the number once ([0081](../0081-floor-renumber/README.md)), and to
    the reader, who already reaches the notes through a floor's own directory and has no need to be
    told which floor it is. The cost is a heading that does not say which floor a pasted copy came
    from.
  - _No format level and no upgrade step._ The notes are not a record shape, and no reader parses
    the heading, so an older Ward reads a new heading as it reads any other text in the file.
- **Layout:** `NOTES_HEADING` sits beside `seedNotes` in `src/workspace/floor-manifest.ts`.
- **Mechanisms:** none new.
