# Workflow

Suppose a filtered CSV export returns no header when it returns no rows. In a single Pi conversation you can investigate the bug, agree what should happen, and fix it. But when the discussion uncovers two export paths and a compatibility requirement, the next coding turn needs to know which facts matter and which proposals were accepted. Task Workflow gives those answers a life outside the conversation. It also gives the user a say in when a discussion becomes work and when an implementation is ready to be checked.

## Turn a request into something you can check

Research starts as a saved, read-only investigation, not as a request to edit project code. A fresh Research session waits for you to describe the problem. For the CSV task, the important outcome isn't a particular helper function: it is that exports with no matching rows still include their headers, and that exports with rows remain unchanged. Which code paths generate exports is a fact about the project; what those exports must do is a requirement. Both matter, but they have different jobs in the handoff to Roadmap.

Research ends when the discussion is ready to carry forward, not merely when the agent has replied. An unresolved material question blocks `/task next` and `/task accept`; an unapproved proposal needs an explicit decision. The first command asks to continue once the discussion is settled, while the second can record agreement to a proposal. Neither substitutes for answering a question that affects the work. The extension verifies and saves agreed requirements and technical decisions before opening Roadmap. [Tasks and artifacts](tasks-and-artifacts.md#separate-requirements-from-working-knowledge) explains which files carry those decisions and what happens if saving fails.

## Let steps be boundaries, not just items in a list

Roadmap turns the accepted result into numbered work. A step might cover the empty-result behavior across both export paths; a later step might cover a separately agreed improvement to export diagnostics. The useful boundary is a change that can be understood and checked on its own. Each step has its own scope, review loop, and closeout, so a repair in the first step need not reopen the whole plan.

Each roadmap step has its own implementation strategy. New steps, including steps added in a replan, use `planned` unless you explicitly select `guided`. When opening an older saved task without per-step modes, the workflow migrates missing values from existing roadmap tags and the pre-2.19 task default; existing explicit step choices take precedence. This migration only fills task state and is idempotent. In a draft, record an explicit choice with a tag after the number, for example `2. [guided] **Domain model** — Implement the agreed model.` Use `/task status` to see the modes of the steps. Give planned steps a bounded scope suitable for delegation after design approval. Guided steps can be larger and broken down in conversation, but both modes must satisfy the same `spec.md` and agreed scope.

A **planned** step starts in Preparation. Settle the design and acceptance checks without editing project code. Use `/task next` to approve the settled design or `/task accept` to approve a proposed design. The extension saves the design, captures the baseline if needed, and opens Implementation. A failed baseline capture or cancelled switch leaves Preparation active instead of starting to code. Pi implements the approved design and can proceed to Review without another user command. In both modes, Implementation is instructed to stay within scope, run focused checks, document new or changed public APIs according to the project conventions, and leave committing to the Commit phase.

In **guided** mode, the approved roadmap item is the scope. The extension captures the baseline and opens Implementation without a model turn; you send one request at a time, and Pi waits again after each response. Between those turns the workflow doesn't prompt for automatic advancement. Use `/task next` when the whole step is ready for Review. If there is a saved design from an earlier Preparation session, it is supplementary, not approved by switching modes.

![Planned and Guided strategies: shared entry phases, separate review paths, and mode switching](../assets/task-workflow-modes.png)

```mermaid
flowchart TD
    R[Research] -->|Agreed requirements and context| P[Roadmap]
    P -->|Planned| D[Step Preparation]
    P -->|Guided: capture baseline| I[Implementation]
    D -->|Approved design and baseline| I
    I -->|Step diff| V[Automated Review]
    V -->|Planned repairs, subject to checkpoint| I
    V -->|Guided: user advances with agreed findings| I
    V -->|Clear, planned| M[Manual Review]
    V -->|Clear, guided: user advances| C[Commit]
    M -->|User findings| I
    M -->|User explicitly accepts settled result| C
    C -->|Next planned step| D
    C -->|Next guided step with new baseline| I
    C -->|Final step closed| T[Task complete]
```

The diagram shows the usual paths, not every retry. See [Phase reference](phase-reference.md) for the context and kickoffs used at each transition.

## Switch the strategy without restarting the step

Run `/task mode` without arguments to see the current phase and step mode, the effect of switching, and the command to use. If you cannot switch yet, the hint tells you when to try again, including what happens if Review finds issues or succeeds. This command does not change the task or start a model turn.

Use `/task mode guided` or `/task mode planned` while Pi is idle. To set an unstarted step without opening it, pass its number, for example `/task mode guided 3`, from Roadmap, Preparation, Implementation, Manual Review, or Commit. In a Roadmap draft, omitting the number selects the first draft item. Switching one step never changes the mode of another step and does not approve changes to scope or requirements.

```mermaid
flowchart LR
    P[Planned Preparation] -->|mode guided| G[Guided Implementation: wait]
    I[Planned Implementation] -->|Escape if active, then mode guided| G
    G -->|mode planned| P
    P -->|Explicit design approval| I
    M[Planned Manual Review] -->|mode guided: prior Review no longer clears step| G
    G -->|User starts fresh Review| V[Independent Review]
```

- From Preparation, switching to guided keeps the draft and session, but does not approve the design. The first Implementation entry captures the baseline.
- From Implementation, switching to guided keeps the same conversation. Earlier permissions no longer apply. Send a new explicit instruction to edit.
- To delegate a partially implemented step, switch to planned. In Preparation, review what is already done and agree on the remaining design and acceptance checks. Approval starts planned Implementation with that design and the original baseline.
- From Manual Review, switching to guided returns to Implementation with the discussion available as context. It does not accept the result. Make the guided changes and run another independent Review of the full step before Commit. An unchanged result must still be accepted in planned Manual Review.

You cannot switch the active strategy in Research, Review, Commit, or Complete. During an autonomous run, press **Escape**, wait for the interruption to settle, then switch modes or run `/task resume` to keep working in the current mode. An interrupted Review must be finished with `/task resume` before its result can advance. No source edits, artifacts, or baseline are rolled back when you stop a run.

## Change sessions without losing the thread

If Review finds that the background export path still omits headers, the workflow returns to the Implementation session that made the change. That session has the working history; the next Review starts fresh with the relevant evidence. The separation puts continuity where it helps repair and gives review its own context. It does not guarantee that a reviewer will find every defect. [Verification](verification.md) explains what a review pass establishes, when it goes stale, and how Commit closes the step.

A fresh phase is not the same thing as reopening a phase. Saved sessions stay available, and opening one normally waits for your message. An interrupted turn leaves the workflow paused, even if you discuss the interruption in that session. `/task resume` explicitly continues paused work or a pending Review; guided Implementation still waits for a new instruction. Phase switches carry the agreed artifacts forward, not a copy of the previous phase's transcript. This is distinct from choosing to copy your current conversation into Research when creating a task.

## Check the specification before finishing

After the final Commit is verified, a background [Specification Coverage Check](verification.md#specification-coverage-check) checks the completed steps against `spec.md`. It is not a separate phase. If coverage is missing or uncertain, the task stays in Commit so you can clarify evidence, explicitly exempt a specific requirement, or use Replan to append follow-up work. Your existing commits and completed steps stay in place.

## Revise the plan without erasing what happened

If inspection of the second export path changes the work, [replan the active step](commands.md#replan-an-active-step). Revising only future steps brings you back to the same session. Redefining the active step invalidates its review and commit approvals; planned mode returns to Preparation, while guided mode returns to Implementation and waits. The working tree remains intact, and an existing original baseline is retained so a full review can account for work already done. Earlier steps and committed work are not rewritten by a replan.

The roadmap, the current conversation, and the state of the project can therefore change on different schedules. What keeps them connected is the explicit boundary: accept a plan, authorize a step, examine its changes, then close it before starting the next. To see what travels across each boundary, continue with [Tasks and artifacts](tasks-and-artifacts.md). To start with existing code instead of Research, see [Start from code review](commands.md#start-from-code-review).
