---
name: code-generation
description: Implement features, fix bugs, or refactor existing code while keeping the change focused on the requested behavior.
---

# Code generation

1. Identify what must change and what behavior must stay the same. Read the relevant repository
   instructions and nearby code and tests. For a proposed edge-case mechanism, investigate actual
   callers, execution paths, lifecycle constraints, system boundaries, and established invariants.
   Determine whether the state is reachable under the system contract, whether another component
   owns the responsibility or guarantee, and what happens if it is left unhandled. Distinguish
   verified constraints from assumptions: a state allowed by a local type or signature is not
   necessarily reachable, but do not assume it is impossible without evidence. Ask about ambiguity
   only when it affects behavior or scope and cannot be resolved from available evidence.
2. Resolve routine local implementation choices independently when they satisfy the request and
   follow project conventions. Avoid mechanisms for hypothetical requirements, unreachable states,
   duplicated responsibilities, or speculative future needs. Before making a material design
   decision—one that adds substantial complexity, extends guarantees, changes responsibilities, or
   materially departs from the agreed design—consult the user. Explain the problem, evidence of its
   reachability and relevance, the simplest viable solution and its consequences, the more complex
   alternative and guarantees, and your recommendation. Ask a concrete choice question and wait for
   an explicit answer before implementing the affected design; silence, uncertainty, or general
   authorization to do the task is not approval. Examples such as new layers, coordination or
   recovery mechanisms, expanded public contracts, substantial rare-case defenses, and
   generalization are indicators, not an approval checklist. Continue independent authorized work
   when it does not prejudge the decision. As a subagent, escalate the decision to the lead agent.
   Do not weaken required correctness, security, reliability, or boundary validation for simplicity;
   explain and discuss conflicts rather than silently dropping a guarantee.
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
