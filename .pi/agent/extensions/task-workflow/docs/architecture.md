# Architecture

A Task Workflow phase is not just a label in Pi. When the CSV export step moves from Implementation to Review, the conversation changes, the approved scope stays in place, and the tools that can be called change with the phase. This chapter explains how the extension keeps those changes coordinated, and which boundaries it can enforce.

## A task owns progress; a session owns a conversation

Pi loads the extension through [the root entry point](../index.ts). The [orchestration layer](../src/index.ts) registers `/task`, shortcuts, tools, and lifecycle hooks. It uses a phase model, session integration, configuration resolution, and focused persistence and evidence helpers. A command can involve several of these components, but not all records involved in the command have the same authority.

- **The task catalog** supplies candidates for discovery from known layouts and indexed roots. A candidate is not authorization to run a phase or remove files.
- **The Pi session** carries conversation history and a task link on the current branch. The link says which task, phase, and step the session refers to.
- **Task state** records which phase and step are active, which saved session belongs to them, and what is pending. Approval records an explicit strategy for every roadmap step, including steps that have not started yet. Draft tags supply the initial strategy; after approval the saved step state determines how the workflow runs. When a pre-2.19 task is opened, missing strategies are materialized from its roadmap tags and legacy effective default without rewriting sessions, scope, or completed steps.

For active-phase operations the extension checks the task and project root, then compares the link and current session with the canonical task state and expected saved session. A stale link can still identify a task without authorizing advancement. If state is unavailable or the session is not active, workflow tools are disabled until the task is restored or reopened. When an older task lacks a saved phase reference, the extension can reuse a matching session under the task's session directory or create a session for the current phase; it cannot reconstruct missing earlier conversations. Existing Preparation and Implementation conversations are reused where they already belong to the current phase.

`state.json` uses same-directory temporary writes and atomic replacement; transition rollback still restores a prior snapshot when later host/session effects fail. Specification coverage combines deterministic validation (complete inventory IDs, uniqueness, revision-bound exemptions, and current Git witness) with an LLM's semantic assessment of artifact evidence. Neither layer proves implementation correctness.

This distinction also explains why `/tree` is blocked by default. A different conversation branch does not rewind task state, artifacts, or project files. `allowTreeNavigation` permits the branch change, but all branches still share those external records.

## Follow an Implementation-to-Review transition

The step's approved scope is already in a file, and its baseline was captured before code edits. To enter Review, the extension derives the scoped diff and saves the evidence for the round. Review also maintains a separate durable step-evidence receipt; it survives cleanup of the round report and diff. It opens a new Pi session for review rather than moving the implementation transcript into that session. Ordinary phase kickoffs are hidden extension messages; Manual Review and Commit start with visible phase messages, and guided Implementation can open without starting an agent turn.

```mermaid
sequenceDiagram
    actor U as User
    participant W as Workflow orchestration
    participant S as Task state
    participant E as Change evidence
    participant P as Pi saved sessions
    U->>W: Advance the implemented step
    W->>S: Load task and expected active session
    W->>P: Check the current session against state
    W->>E: Build review evidence from the baseline
    W->>P: Create the separate Review session file
    W->>S: Save destination phase and session reference
    W->>P: Switch to the Review session
    P->>W: Start a Review turn
    W-->>P: Apply Review tools and task instructions
```

The diagram shows a successful transition. The coordinator saves the destination state before switching so the new session's hooks see the right phase. `state.json` is replaced atomically through a same-directory temporary file, so a failed write leaves the previous state intact. On cancellation or error it restores the previous state snapshot. That is not a transaction across Git, task files, and Pi: a created session file or evidence write is not necessarily rolled back. An interrupted turn can also pause the workflow without undoing earlier writes. The extension distinguishes reopening a saved conversation from explicitly resuming work and can recover a saved repair kickoff if it is no longer in the model's current context. [Verification](verification.md) explains how it checks that the evidence referenced by that kickoff is still suitable.

Transition checks outside Commit consider the phase, the command and its note, recent discussion, and applicable inputs such as the current roadmap item in Preparation or report in Review. They assess whether a discussion is ready to advance; deterministic prerequisites such as baseline capture, a current saved report, or Git evidence are separate. The phase instruction identifying `spec.md` as normative is not a universal runtime proof that every plan or code change satisfies it.

## Tools are a phase policy, not a sandbox

The extension selects tools when a phase session opens and again in Pi's `before_agent_start` hook. It adds shared task context and the current phase's instruction to Pi's assembled system prompt; kickoffs provide the immediate work inputs. Pi discovers skills from its normal catalog. The extension does not assign skills per phase. A `tool_call` hook separately checks that the active session matches state and rejects calls outside the applicable phase policy.

- By default, Roadmap, Preparation, Review, Manual Review, and ordinary Commit discussion use read/search tools (`read`, `grep`, `find`, `ls`) and `task_write_artifact`. Review Intake additionally exposes its source selector. Replan uses read/search and artifact editing.
- Research chooses available read/search tools and adds directly exposed tools with names resembling web search or fetching, excluding names suggesting mutation and tools marked non-read-only. Hidden, deferred, and codemode tools aren't discovered this way. This is tool selection, not a proof that a tool is non-mutating.
- After baseline capture, Implementation uses inherited active tools plus coding and read/search tools and artifact editing. After completion, the task exposes only `read` and artifact editing. While Commit is drafting a message, the narrow policy is `read` and the message-submission tool (read-only once submitted or while drafting is paused); drafting does not modify Git.

[Configuration](configuration.md#settings) explains how to replace or augment phase tool lists. Artifact writes have their own [path and operation checks](tasks-and-artifacts.md#editing-artifact-files) and are not general project writes. Phase ownership takes precedence over tool-mode switching by `pi-modes` (`/ro` and its shortcut). In guided Implementation, a cycle not started by a new user message is limited to the read/search and artifact tools. Whether the user’s wording actually authorizes a code change is part of the model instruction, not a shell or filesystem permission. These are Pi controls and model instructions, not operating-system file permissions: a user command, another extension, or a configured tool with side effects can still modify files.

## Where to verify a change in behavior

Start with the contract affected by the change. For handoff and tool behavior, read the [phase instructions](../src/phase-prompts.ts) and [session orchestration](../src/phase-session-workflow.ts) alongside the [phase-context tests](../tests/phase-context.test.ts). For state and discovery, compare the [state](../src/task-state.ts), [catalog](../src/task-catalog.ts), and [Pi task-session](../src/pi-task-session.ts) modules. For verification behavior, compare [change-evidence handling](../src/change-evidence.ts) with the review and commit cases in the phase-context tests. These are code-reading entry points, not a promise that the internal modules form a stable API.
