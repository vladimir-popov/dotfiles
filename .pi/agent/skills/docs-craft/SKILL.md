---
name: docs-craft
description: Write, organize, update, or audit human-facing software documentation. Use for READMEs, tutorials, practical guides, technical reference, conceptual explanations, and documentation sets when readers need accurate, readable, findable information.
---

# Documentation craft

Treat documentation as a system of routes to useful knowledge, not a pile of pages. Follow the user's scope and language and the project's terminology, documentation conventions, and publishing constraints. A read-only request authorizes investigation and recommendations, not edits.

## Start with the reader and the evidence

Identify what the reader came to do or understand, what they already know, and the situation in which they will use the answer. Consider version, environment, and stakes when they make a difference. Use existing entry points and neighboring pages to infer an unstated audience; ask only if an unresolved choice materially changes the work. Define what the reader must be able to do or know when they leave the page.

Check assertions in proportion to the change. A wording edit that preserves meaning need not reopen the technical investigation. For a new or changed contract, choose evidence that answers the claim: implementation and behavior tests for what happens; schemas and parsers for accepted inputs; release records and maintained policies for support or guarantees; decision records for reasons. Check that sources describe the same version and context. If implementation and intended contract disagree, surface the discrepancy rather than quietly treating one as the other. Separate observation, promise, and interpretation. Do not invent motives, defaults, results, or guarantees to make a page feel complete.

## Find the right form and home

Use Diátaxis as a way to distinguish reader needs, not a directory scheme. Shape the material and its completion checks around the need:

- A **tutorial** builds skill through a reproducible, manageable exercise. The learner can see meaningful progress and knows where they ended up.
- A **practical guide** gets a reader who knows the basics to a real outcome. Put prerequisites and warnings before they matter; include relevant choices, a success check, and recovery if failure warrants it.
- **Reference** helps a reader find an exact answer. Organize around what they look up, use consistent entries, and check applicable defaults, constraints, failure cases, and version boundaries against the authoritative source. Check coverage in both directions for the declared scope.
- **Explanation** helps a reader form a mental model they can apply. Connect the mechanism to its effects, reasons, trade-offs, and limits. Read [Writing explanations](references/explanation.md) for substantive conceptual work.

A README, landing page, or FAQ can answer several needs. Give it a clear overall job, order its parts by reader intent, and keep enough local context to make each route useful. Split only when a new destination answers a question worth finding and reading on its own. Give each substantive fact or contract one canonical documentation home; use a short reminder or prerequisite elsewhere when a link alone gets in the way. Do not make those reminders a parallel specification.

## Choose the procedure

- **Write or revise:** Find the best existing home before adding a page. Draft to the reader's goal using the form above. Introduce concepts as readers need them; use paragraphs for reasoning, steps for ordered actions, and tables for meaningful comparisons or lookup. For conceptual material, actively consider whether a Mermaid diagram would make a key relationship, flow, lifecycle, or state transition easier to understand; follow [Writing explanations](references/explanation.md) for diagram guidance. Keep headings descriptive and formatting subordinate to meaning. Make examples plausible and distinguish illustrative output from observed output.
- **Reorganize:** Understand where readers arrive and what they cannot find or finish. Inspect the relevant page family before deciding whether to reorder, consolidate, or split. Read [Restructuring documentation](references/restructure.md) when moving or removing consequential material, or redesigning navigation.
- **Update for a behavior change:** Establish the old and new behavior and which readers or versions are affected. Search beyond the obvious page using the changed names, old values, and affected tasks. Fix the canonical account in place, then reconcile dependent wording, steps, examples, links, diagrams, or generated sources. When a dependent page only repeats a changed value and already links to its owner, keep the practical implication there instead of updating both copies of the number. Preserve exact local values when readers need them to act safely or complete the task. Remove stale claims for the changed version; keep historical or version-specific information where it still applies. Check whether the new information still fits the current document boundaries and narrative; consolidate, move, or split material only when the change exposes a real reader or maintenance problem. Keep this structural check proportionate: a factual correction alone does not justify a broad restructure. Keep the document's purpose and voice. Don't append an erratum or broaden the edit to unrelated issues by default; flag consequential out-of-scope issues separately.
- **Audit without editing:** Define the sample and verify suspected issues before promoting them to findings. Walk representative paths from entry point to answer. Look for incorrect or aging claims, conflicting copies, unclear canonical homes or maintenance ownership, hard-to-find information, uncontrolled growth, and prose that obscures meaning. Age, length, and mixed forms are clues, not defects by themselves. Report the location, evidence, reader consequence, and smallest useful remedy for each finding, ordered by impact; distinguish confirmed issues from questions requiring more evidence. Identify the scope actually checked; don't claim full coverage from a sample.

## Verify and hand off

Re-read from the reader's starting point. Check affected facts, terminology, and scope; follow changed links and anchors; review examples, diagrams, and rendering as applicable. Use available project checks or safe local trials when they answer a real question. Don't run examples that mutate shared or production state to prove the prose. Say what changed, what was checked, and what remains uncertain, without putting the edit log into the published document.
