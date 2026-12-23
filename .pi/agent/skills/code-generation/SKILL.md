---
name: code-generation
description: Implement features, fix bugs, or refactor existing code while keeping the change focused on the requested behavior.
---

# Code generation

1. Identify what must change and what behavior must stay the same. Read the relevant repository
   instructions, code, and tests. Resolve uncertainty from available evidence; ask the user when
   unresolved ambiguity materially affects behavior or scope.
2. Choose the simplest design that satisfies the contract and fits the codebase. Apply the
   complexity and decision rules below. Keep the diff focused; leave unrelated cleanup and
   speculative abstractions out.
3. Check the implementation against the contract and run relevant tests or checks. Verify that the
   diff stays within scope. Report any checks you could not run. Do not turn this step into a
   general code review.

## Validate complexity

Before adding a mechanism to handle an edge case, establish whether the scenario is relevant to
the actual system contract. Inspect callers, execution paths, lifecycle constraints, system
boundaries, and established invariants beyond the immediate change when necessary.

- Distinguish verified constraints from assumptions. A state permitted by a local type or signature
  is not necessarily reachable in the system. Lack of evidence of reachability is not proof of
  impossibility.
- Check whether an existing mechanism or another component already provides the required guarantee.
- Evaluate the consequences of leaving the scenario unhandled and the net complexity of handling it.
- Prefer existing mechanisms and straightforward local solutions. Do not add protection against
  states excluded by verified constraints or generalize for hypothetical future requirements.

Do not sacrifice required correctness, security, reliability, or boundary validation for simplicity.

## Escalate design decisions

Resolve routine local implementation choices independently. Consult the user before introducing
substantial complexity or making a material design decision not already authorized by the request
or agreed design.

New abstractions, state, coordination or recovery mechanisms, expanded contracts, and substantial
edge-case defenses are indicators of such decisions, not a mandatory approval checklist.

When consultation is required:

- Explain the problem and the evidence for its relevance and reachability.
- Present the simplest viable option, its limitations, and the alternative with its additional
  complexity and guarantees.
- Recommend an option, explain why, and ask a concrete decision question.

**Wait for an explicit decision before implementing the affected design.** General authorization
to implement a task is not authorization to expand its design. Do not interpret silence as approval.
Continue independent authorized work only if it does not prejudge the decision.

As a subagent, escalate the decision to the lead agent instead of resolving it independently.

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

