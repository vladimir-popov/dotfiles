# Local reference documents

These files are local reference material for code generation and code review. They are
mostly based on selected files from `alexandru/skills`. Skill front matter, skill-specific
navigation, and links were removed from those files. The documents are intended to be read
locally and do not instruct agents to consult external sources.

## Documents and origins

- [functional-domain-design.md](functional-domain-design.md) — organizing business and infrastructure
  domains by package, separating data from operations, and choosing an object or a tagless-final
  trait in Scala.
- [scala-testing.md](scala-testing.md) — effect choices, test frameworks, integration-test modules,
  and structured assertions for Scala tests.
- `cats-effect-io.md` — based on
  `alexandru/skills/skills/coding/cats-effect-io/SKILL.md`. Covers effect suspension,
  choosing Cats Effect capabilities, blocking I/O and cancellation, structured concurrency,
  execution boundaries, and testing.
- `cats-effect-resource.md` — based on
  `alexandru/skills/skills/coding/cats-effect-resource/SKILL.md`. Covers resource
  acquisition and release, lifecycle scopes, factories, composition, Java
  `AutoCloseable` interop, and cancellation safety.
- `code-refinements.md` — based on
  `alexandru/skills/skills/engineering/code-refinements/SKILL.md`. Covers design through
  constraints, simplicity, and parametricity, plus partial operations, explicit
  signatures, unrepresentable invalid states, hot paths, and style.
- [coding-patterns.md](coding-patterns.md) — a code review reference organized by topic. Each block
  describes what to look for, what to verify, and a possible fix.

### Sources for `coding-patterns.md`

- Ohad Ravid's [The Big List of Slop](https://ohadravid.github.io/posts/2026-11-list-of-slop/)
  supplied the review patterns. Unused persisted state and Vacuous assertions were added from a
  code review.
- The smell baseline comes from `alexandru/skills`, at
  `skills/engineering/code-reviewing/references/coding-standards.md`. It draws on Martin Fowler's
  *Refactoring*, chapter 3, and attributes the smell list to Matt Pocock's
  `skills/engineering/code-review/SKILL.md`, version 1.2.3.

These origin notes are provenance only.
