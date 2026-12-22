# Phase reference: what the model receives

Opening a phase session and sending a model request are separate operations. Some phases start a turn immediately; others wait for your message. This reference describes what Task Workflow supplies, not the full prompt assembled by Pi. For the order of phases, see [Workflow](workflow.md).

## How instructions and evidence reach a turn

- **System instructions.** On each ordinary turn in the active session, the extension adds the task ID, phase and step, the canonical `context.md` path, artifact rules, and [phase-specific instructions](../src/phase-prompts.ts). The model is told to read that path on phase or mode entry and refresh it when needed. The instructions point to files; they do not paste the files into the prompt. `spec.md` is the normative requirements source; `context.md` is the entry point for verified facts, decisions, and linked notes. Commit drafting uses a narrower instruction instead.
- **Kickoff.** A hidden extension message can start a turn and identify the immediate work. Hidden means it is not displayed in the conversation, not that it is withheld from the model. The extension can also save a hidden handoff without triggering a turn, as in guided Implementation. A visible phase announcement can appear without triggering a turn, as in Manual Review.
- **Tool reads.** The model gets the contents of a referenced artifact or diff when it reads the file. A new phase session does not inherit the previous phase's conversation. A [background request](#background-requests) can still use evidence from the outgoing discussion to decide what happens next or finalize an artifact.

Reopening an existing task normally waits for a message in the saved session. `/task resume` can send a hidden resume message for interrupted work or a pending Review. Guided Implementation still waits for an explicit request. The copied-Research option and repair returns described below deliberately reuse conversation history.

Quoted kickoffs below show the message text; placeholders stand for values filled in by the extension.

## Research

A fresh Research session waits for your description of the problem. If you choose to copy the current conversation into Research instead, the extension starts a turn with that history and tells the model to summarize what is agreed, identify unanswered questions, and investigate without assuming that earlier proposals were approved.

The phase instructions tell the model to inspect project files read-only and maintain `spec.md` and `context.md`. `/task next` or `/task accept` checks the discussion and verifies the Research handoff before opening Roadmap. Only the saved artifacts, not the Research transcript, carry forward to that session.

## Roadmap

After the Research handoff, a new session starts with this hidden kickoff:

> Propose a numbered roadmap with a short bold title and brief explanation for each step. Discuss additions and update context when we agree on them.

The system instructions tell the model to read `spec.md` and `context.md` and maintain a complete numbered draft in `roadmap.md`. A step can carry a `[planned]` or `[guided]` tag after its number to record an explicit user choice. An untagged new step uses planned. Planned scopes must be suitable for delegation; guided scopes may be larger without relaxing the specification. Once the discussion is settled, the extension finalizes that artifact in a separate request. Planned mode then opens Step Preparation; guided mode captures a baseline and opens Implementation without starting a turn.

## Step Preparation

In planned mode, the hidden kickoff identifies the step and includes the roadmap item's summary in the message itself. It points the model to `roadmap.md`, any existing `step-N.md`, and relevant earlier `step-result-N.md` files. The job is to settle the design and acceptance checks in `step-N.md`, not edit code. After a switch from guided, the instructions ask the model to inspect the partial implementation and plan the remaining work, not repeat completed work. On explicit approval, the extension finalizes the design and captures a baseline only if one does not exist. A failed baseline or cancelled switch does not start coding.

## Implementation

After baseline capture, planned Implementation normally starts in its own session with this hidden kickoff:

> Implement step `<step>` in this Pi session. The agreed design is in `<design>`. Read `<roadmap>`, the current code, and only earlier step-result artifacts relevant to this step: `<earlier results>`. Make only the agreed changes and run focused checks. Do not commit. When finished, summarize the changes and checks. I will use /task next to start review.

In planned mode the workflow can dispatch `/task next` itself once the turn settles and no decision is needed.

Guided Implementation saves a hidden handoff identifying the scope, but starts no turn. The model reads the current roadmap item and treats any saved design as supplementary notes. Neither the notes, earlier requests, nor review findings authorize edits: only the user's explicit request in the current turn does. The user starts Review with `/task next`.

A repair returns to the saved Implementation session, preserving its conversation and baseline. For automated findings the hidden handoff identifies the current report; the model reads that report. For Manual Review it includes the findings inline. Planned mode can start repairs automatically. In guided mode, advancing from Review explicitly starts one repair turn, which fixes only the agreed open findings; the workflow then waits in Implementation. Switching from Manual Review to guided mode only records the handoff and does not start a repair turn. The extension can recover the current handoff even if it has dropped out of the conversation context. A stale-review notice invalidates earlier repair instructions.

## Automated Review

Every round opens a separate session and starts a turn with a hidden kickoff. The kickoff identifies the review scope, evidence paths, and report destination. The system instructions add the procedure and report format: inspect relevant code read-only, read the current `step-result-N.md` if it exists, save `review-N-round-M.md`, and discuss findings without editing code or advancing the workflow.

- **Full review:** read the whole `implementation-N.diff` against the approved design and acceptance checks, or against the current roadmap item in guided mode. For a current-file review, read the files in the saved scope and any files added by repairs, even if the repair diff is empty.
- **Focused follow-up:** read the preceding report and the diff since that round, verify earlier findings and regressions, and carry forward unresolved findings. The full diff remains available. A changed design or missing follow-up evidence calls for a full review instead.

Once the report is saved, planned mode can advance automatically or pause for a decision or at the repair checkpoint. Guided mode stays in Review until the user advances. The model writes the report; the workflow decides the transition. See [Verification](verification.md) for the checks that apply before the result can be used.

## Manual Review

After a clear automated review in planned mode, a separate session opens with a visible message but no hidden kickoff or automatic turn. The message points to the diff and changed files, or to the selected file scope for a current-file review. On your turn, the system instructions ask the model to help inspect that evidence and read `step-result-N.md` if relevant. They do not ask for another automated audit or a new report.

On `/task next` or `/task accept`, a background check extracts actionable findings. Findings go inline to the saved Implementation session; if none remain, the explicit command accepts the result and enters Commit. `/task mode guided` returns the Manual Review notes to Implementation without running the agent or accepting the result.

## Commit

Commit opens its own session with a visible phase message. If a reviewed patch needs a commit message, the extension starts an ordinary Pi turn with this hidden kickoff:

> Prepare a Git commit message. Read the supplied diff at `<diff>`; it is the complete scope for this commit. Do not discover or select other changes. Use any applicable skill available in Pi. Submit only the finished commit message with `task_submit_commit_message`; do not commit or stage files.

The diff contents are read from the named file. For a branch review, the commit diff contains only the repairs, not the original branch changes. During drafting, the extension replaces the ordinary workflow instructions with a narrow direction to draft from the supplied diff; the model does not get a task to re-read the implementation discussion or to run Git. `backgroundModels.commitMessage` selects the Commit session model even though drafting is not a background request.

The workflow publishes the result or retry instructions separately. A later ordinary discussion turn uses the shared task instructions and either explains the saved result or acknowledges that it is not ready. `/task next` retries when needed or checks that the step can close. A ready result with auto-commit can advance without another discussion turn. At the final step, verified Commit is saved before the Specification Coverage Check; a blocked or failed check leaves the same Commit session active.

## Complete

Closing the final step requires a clear [Specification Coverage Check](verification.md#specification-coverage-check), unless a Review Intake task has no normative specification. The check is a background request, not a model turn in the phase session. If you talk to the model in the completed task session, it receives the shared instructions and a reminder to read `spec.md` and `context.md` and not edit project code. Task-artifact edits remain available.

## Alternate entry and replanning

**Review Intake** opens instead of Research when you create a review task. It waits for your message. The phase instructions tell the model to ask for a scope if none is specified, or inspect the selected preview (`review-original.diff` or `review-files.md`) via its path. It can select or refresh the source, but does not edit code or write a review report. `/task next` starts Automated Review if there are no proposed repairs; `/task accept` approves proposed repairs and hands them to planned Implementation inline.

**Replan** opens a separate discussion from an active step. Its hidden kickoff names the paused phase and step and includes your reason for replanning, if supplied. The system instructions point to the approved roadmap and a separate draft; the model edits only the draft. `/task accept` applies it, while `/task replan cancel` returns without applying it. An approved change to the active scope can start a new Preparation discussion or return to guided Implementation without a turn. See [Replan an active step](commands.md#replan-an-active-step).

## Background requests

These are separate model requests with their own prompts, not turns in the phase session. Unlike a phase instruction that points to a file, a background request can include discussion excerpts and artifact text directly.

| Request | When it runs | What the extension sends |
| --- | --- | --- |
| Transition check | When `/task next` or `/task accept` needs to assess readiness, including automatic dispatch of `/task next`. | Task and phase, command and note, and a bounded window of the current discussion. Where applicable, it adds the approved roadmap item, current review report excerpt and recorded approvals. Review Intake sends the complete discussion for the current scope, rather than a recent window. |
| Open questions check | After an eligible interactive turn settles. It does not run after every turn; guided Implementation, Review and Review Intake skip this check. | The readiness inputs for a `next` check. In Research it can also ask for candidate decisions, but this check does not save the handoff or switch phases. |
| Research handoff | When leaving Research. Readiness and extraction can share a request or run separately, depending on model configuration. | Extraction receives the current context text, the command and note, and bounded discussion evidence. Verification receives a candidate decision, the target artifact text (`spec.md` or `context.md`), and supporting discussion evidence. |
| Roadmap or design finalization | After the transition check clears Roadmap or Step Preparation. | Existing draft text, the approved proposal if any, and recent phase discussion. The model returns the complete agreed artifact. |
| Specification Coverage Check | After verifying the last Commit, before Complete. | `spec.md`, `roadmap.md`, existing completed-step designs and results, `context.md` when present, completion state and applicable exemptions. No conversation or diffs. |
| Contextual help | On `/task help` in a task session. | Task status and current step context, a conversation excerpt, and a recent transition error if available. |

See [Background models](configuration.md#background-models) for model selection. For exact wording beyond the examples above, start with the [phase prompt templates](../src/phase-prompts.ts) and the kickoff and background request builders in [the orchestrator](../src/index.ts).
