---
name: code-generation
description: Implement features, fix bugs, or refactor existing code while keeping the change focused on the requested behavior.
---

# Code generation

1. Identify what must change and what behavior must stay the same. Read the relevant repository
   instructions and nearby code and tests. Ask about ambiguity only if it affects behavior or scope
   and cannot be resolved from the available evidence.
2. Choose the simplest design that satisfies the contract and fits the codebase. Keep the diff
   focused on the task; leave unrelated cleanup and speculative abstractions out.
3. Check the implementation against the contract and run relevant tests or checks. Verify that the
   diff stays within scope. Report any checks you could not run. Do not turn this step into a
   general code review.

## Read references only when they apply

Resolve paths from this skill's directory. For a straightforward local change, no reference is
required. Repository standards take precedence over reference guidance.

- `../../references/functional-domain-design.md` — when designing or changing Scala domain
  packages, data types, or operation APIs.
- `../../references/scala-testing.md` — when deciding how to test changed Scala behavior or
  writing or changing Scala tests.
- `../../references/code-refinements.md` — when choosing between designs or deciding how to
  represent invariants, constrain an API, or keep responsibilities separate.
- `../../references/cats-effect-io.md` — when choosing capability constraints for `F[_]` or
  changing Cats Effect side-effect suspension, blocking calls, cancellation, concurrency, or
  execution boundaries.
- `../../references/cats-effect-resource.md` — when changing acquisition, release, ownership, or
  lifetime of resources managed with Cats Effect.
