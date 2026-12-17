# Workflow

Suppose a filtered CSV export returns no header when it returns no rows. In a single Pi conversation you can investigate the bug, agree what should happen, and fix it. But when the discussion uncovers two export paths and a compatibility requirement, the next coding turn needs to know which facts matter and which proposals were accepted. Task Workflow gives those answers a life outside the conversation. It also gives the user a say in when a discussion becomes work and when an implementation is ready to be checked.

## Turn a request into something you can check

Research starts as a saved, read-only investigation, not as a request to edit project code. A fresh Research session waits for you to describe the problem. For the CSV task, the important outcome isn't a particular helper function: it is that exports with no matching rows still include their headers, and that exports with rows remain unchanged. Which code paths generate exports is a fact about the project; what those exports must do is a requirement. Both matter, but they have different jobs in the handoff to Roadmap.

Research ends when the discussion is ready to carry forward, not merely when the agent has replied. An unresolved material question blocks `/task next` and `/task accept`; an unapproved proposal needs an explicit decision. The first command asks to continue once the discussion is settled, while the second can record agreement to a proposal. Neither substitutes for answering a question that affects the work. The extension verifies and saves agreed requirements and technical decisions before opening Roadmap. [Tasks and artifacts](tasks-and-artifacts.md#separate-requirements-from-working-knowledge) explains which files carry those decisions and what happens if saving fails.

## Let steps be boundaries, not just items in a list

Roadmap turns the accepted result into numbered work. A step might cover the empty-result behavior across both export paths; a later step might cover a separately agreed improvement to export diagnostics. The useful boundary is a change that can be understood and checked on its own. Each step has its own scope, review loop, and closeout, so a repair in the first step need not reopen the whole plan.

In **planned** mode, the default, the roadmap item begins a separate Step Preparation session. The user and agent settle the design and acceptance checks there, without editing project code. With the design settled, the extension saves it and captures an implementation baseline before opening the writable Implementation session. A failed baseline capture or cancelled switch leaves Preparation active instead of starting to code. Pi implements the approved design and can proceed to Review without another user command. In both modes, Implementation is instructed to stay within scope, run focused checks, document new or changed public APIs according to the project conventions, and leave committing to the Commit phase.

In **guided** mode, the approved roadmap item is the scope. The extension captures the baseline and opens Implementation without a model turn; you send one request at a time, and Pi waits again after each response. Between those turns the workflow doesn't prompt for automatic advancement. Use `/task next` when the whole step is ready for Review. If there is a saved design from an earlier Preparation session, it is supplementary, not approved by switching modes.

```mermaid
flowchart TD
    R[Research] -->|Agreed requirements and context| P[Roadmap]
    P -->|Planned| D[Step Preparation]
    P -->|Guided: capture baseline| I[Implementation]
    D -->|Approved design and baseline| I
    I -->|Step diff| V[Automated Review]
    V -->|Repairs needed, subject to checkpoint| I
    V -->|Clear, planned with Manual Review enabled| M[Manual Review]
    V -->|Clear, otherwise| C[Commit]
    M -->|User findings| I
    M -->|Discussion settled, no findings| C
    C -->|Next planned step| D
    C -->|Next guided step with new baseline| I
    C -->|Final step closed| T[Task complete]
```

The diagram shows the usual paths, not every approval or retry. For the instructions, artifact inputs, and requests that start model turns along these paths, see [Phase reference](phase-reference.md). Planned and guided share a baseline and independent review, but guided returns findings to the saved Implementation session as context for the next request, rather than starting a repair turn. A clear guided review goes directly to Commit. Guided implementation treats earlier requests and review findings as context rather than permission to act on them. Existing `semi-auto` settings resolve to `planned`; explicit legacy `manual` settings still use manual transitions and skip Manual Review. Reading an existing task does not rewrite its settings. To leave an active Preparation session for guided work, select `guided` with `/task config change`, then run `/task next`. The saved Preparation session and draft remain.

## Change sessions without losing the thread

If Review finds that the background export path still omits headers, the workflow returns to the Implementation session that made the change. That session has the working history; the next Review starts fresh with the relevant evidence. The separation puts continuity where it helps repair and gives review its own context. It does not guarantee that a reviewer will find every defect. [Verification](verification.md) explains what a review pass establishes, when it goes stale, and how Commit closes the step.

A fresh phase is not the same thing as reopening a phase. Saved sessions stay available, and opening one normally waits for your message. An interrupted turn leaves the workflow paused, even if you discuss the interruption in that session. `/task resume` explicitly continues paused work or a pending Review; guided Implementation still waits for a new instruction. Phase switches carry the agreed artifacts forward, not a copy of the previous phase's transcript. This is distinct from choosing to copy your current conversation into Research when creating a task.

## Revise the plan without erasing what happened

If inspection of the second export path changes the work, [replan the active step](commands.md#replan-an-active-step). Revising only future steps brings you back to the same session. Redefining the active step invalidates its review and commit approvals; planned mode returns to Preparation, while guided mode returns to Implementation and waits. The working tree remains intact, and an existing original baseline is retained so a full review can account for work already done. Earlier steps and committed work are not rewritten by a replan.

The roadmap, the current conversation, and the state of the project can therefore change on different schedules. What keeps them connected is the explicit boundary: accept a plan, authorize a step, examine its changes, then close it before starting the next. To see what travels across each boundary, continue with [Tasks and artifacts](tasks-and-artifacts.md). To start with existing code instead of Research, see [Start from code review](commands.md#start-from-code-review).
