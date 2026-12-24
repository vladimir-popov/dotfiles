# Changelog

## 2.22.1

- Allow `/tree` in task sessions without extra configuration. Switching conversation branches does not rewind task state, artifacts, or project files.

## 2.22.0

- In Guided Implementation, ask the agent to make intermediate Git commits without advancing to Review. The agent prefixes their subjects with `[in progress]` to distinguish them from final commits.
- Review includes the net changes since Implementation began, even after resuming the session. The saved `implementation-N.diff` includes committed changes, local edits, and new non-ignored untracked files without staging them.

## 2.21.0

- Keep guided tasks in Review after every report, including reports with no findings. Once the discussion is settled, `/task next` starts repairs for the agreed open findings in the saved Implementation session or proceeds to Commit if none remain.
- After guided repairs, wait in Implementation for further instructions or `/task next` to start a follow-up review. Planned mode is unchanged.

## 2.20.0

- Check a saved phase session's working directory against the task project root before reopening it. After confirmation, update only that session's header; declining leaves it unchanged and cancels the switch.

## 2.19.1

- Require a complete, unique ID-based coverage assessment for the spec inventory; retain covered rows and bind exemptions to requirement IDs and the exact specification digest.
- Give each reviewed step a durable `step-evidence-N.md` implementation receipt. Missing or incomplete receipts make coverage uncertain; receipts are preserved after Review cleanup.
- Bind final Commit verification to its Git branch, history, and reviewed file contents/modes. Stale Git state blocks coverage without creating another commit.
- Materialize missing modes on older approved roadmap steps from saved tags and legacy defaults when a task is opened; new steps remain Planned by default.
- Include Git executable mode in Review digests when `core.filemode` enables it; older content-only digests require fresh Review for regular files.
- Save `state.json` through a same-directory temporary file and atomic replacement, preserving the previous state when a write fails; record Complete before deleting recovery artifacts.

## 2.19.0

- Check specification coverage after the final Commit in both Planned and Guided mode.
  Missing or uncertain requirements block completion; retry with `/task next` without
  committing again. Review Intake without a normative specification skips this check.
- Review saved blockers with `/task coverage`, explicitly exempt a requirement with
  `/task coverage exempt NUMBER`, or use `/task replan` to append follow-up steps.
  Exemptions apply to the checked specification revision, and completing follow-up
  steps runs coverage again. Configure the check with `backgroundModels.specificationCoverage`.
- Save Planned or Guided mode per approved roadmap step instead of inheriting a task-wide
  mode. New steps default to Planned unless Guided is selected. `/task mode` explains
  available changes and their effects without calling a model.

## 2.18.2

- Show an explicit waiting-for-input hint above the editor when entering
  Implementation in guided mode.

## 2.18.1

- Show phase tools in `/task status` without listing every registered Pi tool.
  Tool access is unchanged.

## 2.18.0

- Require a Git working tree for new tasks. In the terminal UI, Research creation can initialize Git with consent or create a branch named after the task. Use `/task new` without an ID to start from the current branch name.
- Start Review Intake on the current branch without changing Git branches. Current-file review remains available, including before the first commit.
- Remove repository-free implementation and the Commit skip for missing Git. Existing task files remain readable.

## 2.17.0

- Add `spec.md` as the normative requirements artifact and carry agreed Research requirements into it separately from verified context and technical decisions.
- Update phase guidance and documentation to use the specification throughout the workflow.

## 2.16.1

- Use the same optional `provider`, `model`, and `thinkingLevel` fields for phase and
  background model overrides. Each omitted field falls back to workflow defaults,
  then to the current session.
- Resolve whole-value environment references in global workflow settings and the selected
  profile. Use `$VAR` for strings or `$json:VAR` for JSON values. Project and task settings
  remain literal.

## 2.16.0

- Add `guided` mode for one request at a time. Capture a baseline and open Implementation
  without a model turn. Use `/task next` to start Review; findings return to the same
  Implementation session as context. Clear reviews go directly to Commit.
- Rename `semi-auto` to `planned` and make it the default. Keep explicit legacy `manual`
  settings working. A task already in Preparation can opt into guided mode without losing
  its saved session or approving its design draft.
- Remove per-phase skill configuration and default assignments. Pi discovers applicable
  skills from its normal catalog; phase prompts still define the workflow requirements.
- Make public API documentation and review severity explicit in the phase prompts.
  Manual Review no longer implies that automated review found no remaining issues.
- Draft the commit message in a regular Pi turn so Pi can discover an applicable skill.
  The reviewed commit diff fixes the scope; the draft does not stage or commit files.
- Show the finished message with auto-commit off. With auto-commit on, use the same
  message after rechecking the reviewed files. Keep Commit open if no message is submitted.

## 2.15.0

- Use `/task replan [NOTE]` to pause an active step and discuss a saved roadmap draft in a
  separate session. Apply it with `/task accept`, or return without changes with `/task replan cancel`.
- Resume the same session when only future steps change. If the current step changes, return
  to preparation with the working tree and original baseline intact for a full review.
  Earlier steps and committed work stay unchanged.
- Auto-commit now stages reviewed files and symlinks that can be verified as new since the
  step began. Files without that evidence still need to be staged manually.

## 2.14.1

- Archive Manual Review diffs and metadata without extracting discussion feedback or
  warning when that feedback is unavailable.

## 2.14.0

- Let users start a task with either a fresh Research session or a copy of the current conversation.
- Start a task directly in Review Intake with `/task review TASK-ID`. Review local changes
  or committed branch changes against a base ref. Explicitly accept proposed repairs, or
  continue directly to automated Review when none are proposed. For branch reviews, Commit
  includes only the repairs, not the original branch changes.
- Keep interrupted phases paused while you discuss clarifications or reopen the saved session.
  Use `/task resume` to continue in the same session without changing the workflow mode.
- Combine Status and Statistics in `/task status`. Press Tab to switch views in the terminal
  UI; plain output includes both. This replaces the separate `/task statistic` command.

## 2.13.0

- Archive each completed Manual Review cycle with the reviewed diff, its Git and baseline
  metadata, agreed findings, and explicit praise. The archive stays outside task context and
  is not used by later workflow phases.
- Show the current implementation and review round in the phase header.
- Keep semi-auto review paused during discussion until an explicit `/task next` or `/task accept`.
  Ask for clarification when approval is ambiguous and give clearer recovery guidance when a
  transition fails.
- Require all reviewed new paths to be tracked before auto-commit. The workflow does not stage
  new files automatically.
- List available Pi tools separately from phase tools in `/task status`, and report context
  sources across task sessions with `/task statistic`.

## 2.12.0

- Moved global configuration from `task-workflow.json` to the `task-workflow` key in Pi's
  `settings.json`. Named profiles can be selected directly or through an environment variable;
  project and task settings still take precedence. Use phase-specific tool settings instead of
  the former `reviewTools` option.
- Added per-operation background models with optional thinking levels for transition checks,
  open-question checks, Research decision extraction, commit-message drafting, and contextual
  help. Omitting the provider uses the current session model's provider.
- Added contextual `/task help` in English and Russian. It explains what is blocking progress
  and shows recent transition errors separately. Use `/task about` for the command reference.
- Added notifications for open questions, pending proposals, and draft roadmaps after assistant
  turns. Messages list available commands on separate lines, with `/task next` before
  `/task accept` when both are offered. Open questions still block advancement.
- When repeated automated review and repair rounds reach the configured limit, the checkpoint
  chooser lets you inspect findings, return to repair, revisit the design, or defer a named
  nonblocking finding. Dismiss it to stay paused or reopen it with `/task next`.
- Made failed background checks report the operation, model, and available error details.
  When a Research handoff entry fails verification, the message previews the rejected entry
  and explains how to retry without losing the current phase or changing `context.md`.
- Manual Review now lists changed files. In Commit, `/task next` retries Git detection or
  verifies the reviewed versions; `/task accept` skips the commit if Git is unavailable or
  accepts differences if the reviewed paths are clean. Review evidence is kept until the
  step advances.
- Added task directory sizes to terminal lists and status, in-place deletion confirmation,
  and renaming for current local tasks without losing progress, sessions, or artifacts.
  Status now shows effective configuration as syntax-highlighted JSON.
- Removed leftover baseline snapshots when the task completes, while keeping saved sessions
  and durable artifacts.

## 2.11.0

- Split step preparation into its own phase and saved session. Implementation starts only
  after the design is approved and the baseline is saved. Review findings return directly
  to the existing implementation session.
- Added a configurable automated-review checkpoint after two repair returns by default.
  Users can continue, revisit the design, or defer named nonblocking findings. Follow-up
  reviews focus on changes since the previous round, with the full step diff still available.
- Standardized phase prompts and default skills, with scoped overrides and explicit disabling.
  Phase tool restrictions now apply on session open; `/ro` and Alt+R cannot override them.
- Simplified commit drafting to plain text and allowed title-only auto-commits. In manual
  Commit, `/task accept` can keep intentional differences from review once all reviewed
  paths are clean; `/task next` still stops on those differences.
- Unified task browsing under `/task list` (current project) and `/task list all` (indexed
  projects), replacing `/task browse`. The interactive list sorts by session recency and
  supports resuming, inspecting status, and confirmed deletion or broken-index cleanup.
- Redesigned `/task status` to show the description, phase tools, step progress where relevant,
  Git information, and the source of explicit skill settings. It reports total tokens and
  estimated cost across saved task sessions, marking incomplete totals as `(partial)`.
- Made `/task status`, `/task show`, and their shortcuts available while Pi is working,
  without altering task state or clearing the editor draft.

## 2.10.0

- Research now appends verified decisions and `/task accept` clarifications to `context.md`
  before opening Roadmap, preserving existing notes and multiline code snippets. If verification
  or saving fails, the task stays in Research.
- Every phase uses the current `context.md` as its entry point and opens linked notes as needed.
  Coding, repair, review, and commit can record reusable findings in optional `step-result-N.md`
  files that survive step cleanup.
- Repair resumes with the exact automated review round or the inline manual-review findings,
  even after session compaction or branch changes. Stale automated findings require a fresh review.
- Review and commit verification distinguish regular files, symlinks (including dangling links),
  and deletions. Auto-commit requires a fresh review for older snapshots that lack entry types;
  saved manual commits retain their legacy verification behavior.
- Implementation starts only after the baseline is saved. Semi-auto commit can finish without
  an extra assistant turn.

## 2.9.0

- Added `/task browse` and `/task delete --global [TASK-ID]` to find and delete tasks
  across indexed project roots; the browser can also remove broken index entries.
- Added discovery and deletion support for historical tasks under
  `.agents/projects/<task-id>/`.
- Added configurable deletion modes: move task data to the OS trash by default or
  permanently delete it. If moving to trash fails, the extension can ask to retry
  the remaining paths with permanent deletion.
- Hardened task discovery and deletion with path and index validation; unrecognized or
  unsafe task data is preserved, and deletion confirmations identify the selected paths.
