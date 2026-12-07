---
name: code-review
description: Review code in standalone Pi or /task Review and report verified, actionable findings.
---

# Code review

## Select the review input

- **`/task` Review:** Use the workflow-supplied diff and scope; do not substitute a fresh Git diff.
  Follow the phase's full-review or focused follow-up instructions, including the required
  disposition of prior findings. The phase prompt governs procedure, permitted tools, artifact
  format, and transitions. This skill supplements it.
- **Standalone:** Use the user-supplied diff or explicit scope as given. Do not turn a source review
  into a Git change review. If the user supplies neither a diff nor a scope, use `calculate-diff`
  when Git tools are available; otherwise, ask the user for a diff. If a requested patch cannot be
  obtained, explain what is missing and ask the user to provide it rather than guessing or widening
  the scope.

## Apply relevant guidance

Use [the reference index](../../references/README.md) under the Pi agent directory. Load only the
references that apply to the change:

- [Coding patterns](../../references/coding-patterns.md) for patterns relevant to the changed code.
- [Code refinements](../../references/code-refinements.md) for design, invariants, or API concerns.
- [Cats Effect IO](../../references/cats-effect-io.md) for Scala Cats Effect changes involving effect
  suspension, effect capabilities, blocking, cancellation, concurrency, or execution boundaries.
- [Cats Effect Resource](../../references/cats-effect-resource.md) for Scala Cats Effect changes
  involving resource acquisition, release, ownership, or lifetime.

Respect documented repository standards. Use patterns as cues to investigate, not as findings in
themselves; verify the actual impact.

Select the perspectives that fit the diff: correctness and contracts, regressions and compatibility,
reliability and security, and test coverage of changed behavior. One reviewer can apply several
perspectives; neither delegation nor a fixed reviewer count is required.

## Verify candidates

When `subagent` is available and useful, the lead may delegate focused review or independent
verification to the `reviewer` profile. Select user scope by omitting `agentScope` or setting it to
`user`. Give each fresh call a self-contained brief: the exact diff or a readable path to it, the
permitted scope and focus, relevant source and reference paths as needed, and the candidate claim
when requesting verification. Ask for file and line evidence and what the reviewer could not check.

Verify every candidate against the relevant diff or source, the applicable contract, and reachable
behavior. Consult callers or tests when relevant. The lead checks the candidate directly or
delegates verification and evaluates the returned evidence. If the evidence is insufficient, omit
the candidate from findings and state any material review limitation separately.

## Report findings

- Prioritize concrete correctness, reliability, security, and compatibility problems with a
  meaningful impact.
- Keep findings actionable and concise: explain the observed behavior and why it matters, rather
  than speculating about hypothetical risks.
- Avoid style-only comments and unrelated suggestions. Do not report as missing work something
  explicitly assigned to a later step, unless the current change creates a dependency or regression
  that needs attention now.
- Be candid about uncertainty; distinguish confirmed defects from concerns that need verification.
- Assign each finding a priority tier:
  - **Critical / Blocking (P1):** Severe logic flaws, security vulnerabilities, or data leaks with
    high impact and a clear, reachable path to failure.
  - **Important / Required (P2):** Significant defects, architectural drift, or contract violations
    that should block a merge or require targeted fixes.
  - **Minor / Suggestion / Nit (P3 / Optional):** Low-impact improvements, stylistic preferences, or
    minor cleanups that do not threaten system integrity.

The lead deduplicates verified findings, assigns severity, and owns the final report. In `/task`
Review, only the lead writes the phase-prescribed review artifact.
