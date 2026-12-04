# Local reference documents

These files are local reference material for code generation and code review. They are
based on selected files from `alexandru/skills`. Skill front matter and skill-specific
navigation were removed; links were removed. The documents are intended to be read locally
and do not instruct agents to consult external sources.

## Documents and origins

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
- `coding-standards.md` — based on
  `alexandru/skills/skills/engineering/code-reviewing/references/coding-standards.md`.
  Contains a code-smell baseline for review, emphasizing that smells are contextual
  heuristics, repository standards take precedence, and tooling-enforced issues should
  not be repeated. The source file attributes the smell list to Matt Pocock's
  `skills/engineering/code-review/SKILL.md`, version 1.2.3.

The source repository is `alexandru/skills`; the code-review smell list's stated upstream
origin is Matt Pocock's skills repository. These origin notes are provenance only.
