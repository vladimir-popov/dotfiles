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
- [Functional domain design](../../references/functional-domain-design.md) for changes to Scala
  domain packages, data types, or operation APIs.
- [Scala testing](../../references/scala-testing.md) for changes to Scala tests or when assessing
  coverage of changed Scala behavior, even if no test files changed.
- [Code refinements](../../references/code-refinements.md) for design, invariants, or API concerns.
  If a new parameter or abstraction enables a test, check whether it also serves a production need.
- [Cats Effect IO](../../references/cats-effect-io.md) for changes to constraints on `F[_]`, or
  to Cats Effect suspension, blocking, cancellation, concurrency, or execution boundaries.
- [Cats Effect Resource](../../references/cats-effect-resource.md) for Scala Cats Effect changes
  involving resource acquisition, release, ownership, or lifetime.

Respect documented repository standards. Use patterns as cues to investigate, not as findings in
themselves; verify the actual impact.

For a full review, make a distinct maintainability pass even when the behavior is correct.
Within the requested scope, check whether responsibilities are separated along actual change
boundaries, whether related rules must be kept in sync across multiple places, and whether
unused state or speculative abstractions obscure current behavior. Do not widen the scope of a
focused follow-up review to perform this pass.

Select the perspectives that fit the diff: correctness and contracts, regressions and compatibility,
reliability and security, and test coverage of changed behavior. One reviewer can apply several
perspectives; neither delegation nor a fixed reviewer count is required.

## Share the review plan

Once the scope is clear, post a brief **Review plan** in chat before starting the detailed review
or launching reviewers. Say what the lead will cover and give each planned reviewer a concrete
scope and question. For a full review, say who will cover maintainability. If no reviewers will
be launched, briefly say why.

## Verify candidates

Once the initial review identifies candidates, post a brief **Verification** update in chat before
checking them. If reviewers were launched, use this update to mark the handoff: say how many
candidates are being taken forward and note any failed or cancelled assignments. Identify each
candidate by location and claim, say which the lead will check directly, and state which will be
delegated for independent verification and why. If there are no candidates or no independent checks
are planned, say so. Treat candidates as hypotheses, not findings.

Post both updates without waiting for approval. In `/task` Review, follow the phase prompt and keep
these updates out of the review artifact.

When `subagent` is available and useful, the lead may delegate focused review or independent
verification to the `reviewer` profile. Select user scope by omitting `agentScope` or setting it to
`user`. Give each fresh call a self-contained brief: the exact diff or a readable path to it, the
permitted scope and focus, relevant source and reference paths as needed, and the candidate claim
when requesting verification. For parallel calls, give each task a short, distinct `label` that
identifies its review topic in the progress display. Ask for file and line evidence and what the
reviewer could not check.

Verify every candidate against the relevant diff or source, the applicable contract, and reachable
behavior where applicable. For a maintainability finding, identify a concrete obstacle to
understanding, testing, or safely changing the code; a runtime defect is not required. Consult
callers or tests when relevant. The lead checks the candidate directly or
delegates verification and evaluates the returned evidence. If the evidence is insufficient, omit
the candidate from findings and state any material review limitation separately.

## Report findings

- Prioritize concrete correctness, reliability, security, and compatibility problems with a
  meaningful impact.
- Keep findings actionable and concise: explain the verified problem and why it matters, rather
  than speculating about hypothetical risks.
- Prefer the simplest viable correction and existing mechanisms.
  The proposed fix should be proportionate to the verified problem.
  Do not prescribe additional abstractions, defensive logic, or
  architectural changes without establishing their necessity.
- Avoid style-only comments and unrelated suggestions. Do not report as missing work something
  explicitly assigned to a later step, unless the current change creates a dependency or regression
  that needs attention now.
- Be candid about uncertainty; distinguish confirmed defects from concerns that need verification.
- Distinguish the required correction from the proposed implementation.
  When a fix involves a material design trade-off, explain the trade-off
  rather than prescribing a particular design as mandatory.
- Assign each finding a priority tier:
  - **Critical / Blocking (P1):** Severe logic flaws, security vulnerabilities, or data leaks with
    high impact and a clear, reachable path to failure.
  - **Important / Required (P2):** Significant defects, architectural drift, or contract violations
    that should block a merge or require targeted fixes.
  - **Minor / Suggestion / Nit (P3 / Optional):** Low-impact improvements, stylistic preferences, or
    minor cleanups that do not threaten system integrity.

Group findings by purpose, then sort each group by priority:

- **Correctness and reliability:** Defects, regressions, contract violations, and concrete risks
  involving reliability, security, compatibility, or test coverage.
- **Refactoring:** Changes that preserve intended behavior and address a verified obstacle to
  understanding, testing, or safely changing the code.

Classify each finding by the problem it addresses, not by the proposed fix. If a refactor is the
recommended fix for a behavioral defect, report it with the defect; do not duplicate it. Apply the
same P1–P3 priority scale to both groups. In a full review, if no refactoring findings are
verified, say so in one line. If the workflow prescribes a fixed artifact format, preserve it and
label refactoring findings `Refactoring` within that format where permitted.

The lead deduplicates verified findings, assigns severity, and owns the final report. In `/task`
Review, only the lead writes the phase-prescribed review artifact.
