# Verification

Suppose the CSV export now keeps its header for an empty result. Before closing the step, you still need to know which changes belong to it, what the reviewer saw, and whether those are the changes you are about to keep. Task Workflow addresses those questions at different points. A clear review is an assessment of a particular scope and version of the changes, not a guarantee that the code is correct or that the worktree will stay unchanged.

## Capture what the step starts from

Implementation begins only after baseline capture succeeds in a Git working tree. The extension saves the before state of existing changed files and later combines their before/after patches with Git's diff for newly changed files. Auto-commit requires a clean code worktree at implementation start. The baseline stays through repairs and Commit, and can survive a replan of the active step.

[File filters and snapshot limits](configuration.md#file-scope-and-snapshot-limits) bound what is captured and compared. The extension checks the limits before copying; exceeding them prevents implementation from starting. The filtered `implementation-N.diff` uses project-relative paths. Large diffs can be costly to review and use for commit drafting even if they fit the snapshot limits.

```mermaid
flowchart LR
    B[Capture baseline] --> D[Build scoped diff]
    D --> R[Review a specific snapshot]
    R -->|Findings| I[Repair in Implementation]
    I -->|Compare with previous round| D
    R -->|Clear| C[Commit closeout]
    C -->|Check or explicitly accept an allowed exception| F[Finish step]
    C -->|Evidence no longer sufficient| P[Stop or request fresh review]
```

The baseline answers which changes the step introduced. A review snapshot answers which version a round examined. Neither is a substitute for checking that the result still matches at closeout.

## Review against the approved scope

Automated Review opens a fresh session, including for subsequent rounds. In the CSV task, it can compare the diff and relevant code against the requirement, the approved design or guided roadmap item, and the current implementation handoff (`step-result-N.md`) if present. The phase instructs the reviewer to inspect independently, report verified defects with concrete impact, discuss findings, and not edit code or advance the workflow. Pi can discover an applicable review skill without the extension assigning one.

### Report contract

Save the report using `task_write_artifact` with kind `review` and the current step; use `create` on first write and `replace` to revise the report. Files are named `review-N-round-M.md`: the first file round is `0`, while the phase header shows `round 1`. Reports begin with `# Review: step N`, `## Summary`, and `## Findings`. Each finding uses `### [Severity] Short title`, exactly one `Status: open` line, a precise `Location:`, and the defect and impact. Use `P1` for critical, `P2` for important, and `P3` for nonblocking findings; style preferences are not defects. Use a short, exact excerpt from the applicable diff in a fenced `diff` block before the finding when available, and show the same excerpt with the finding in discussion. An empty findings section contains `No findings.` and no finding headings or diff blocks. After agreement, mark fixed findings `resolved` and rejected findings `dismissed`. In follow-up reports, keep the titles of carried open findings, list verified fixes under `## Previous findings`, and do not reopen unchanged findings that were resolved, dismissed, or explicitly deferred.

These are reviewer instructions, not a full report validator. The extension requires the current report to be saved before advancing and derives status summaries from Markdown finding headings and status markers. If the round is pending or missing its report, use `/task resume` to restart it and save the report before trying to advance.

### Repairs, freshness, and follow-up

Open findings go to the saved Implementation session with the exact current round's report. After compaction or a conversation-branch change the extension can recover the repair kickoff; a later stale-review notice invalidates it. If the reviewed diff has changed, obtain a fresh review instead of acting on stale findings. A return because files changed since review does not spend the repair budget.

For example, suppose Review finds that the background export still drops the header. After the repair, a follow-up uses the previous report, the delta between review snapshots (including changes reverted to the original baseline), and the agreed acceptance checks. It verifies fixes and regressions and carries forward unresolved findings; a new unrelated finding should be substantial, concrete, and reproducible. The full step diff is still available. A revised design or missing prior evidence instead requires a full review.

In planned mode, a ready review advances automatically unless an open question or pending proposal pauses it for discussion. In guided mode, every result stays in Review, even when there are no findings. Discuss the result and have the agent update the report with the agreed findings and repair details. Use `/task next` once settled, or `/task accept` for an agreed proposal. If findings remain open, the command starts repairs in the saved Implementation session. When repairs finish, use `/task next` to start another Review. If no findings remain, the command advances to Commit.

### Repair checkpoint

In planned mode, `reviewCyclesBeforePause` controls how many automated repair returns can run before a checkpoint. Guided mode does not use the repair checkpoint. By default, after two returns, a third report with open findings pauses before another return; `0` pauses on the first report with findings. The interactive chooser shows why the workflow stopped and what is still open:

- **View open issues** (selected by default) shows full titles; use `/task show` in Review for the report.
- **Return to implementation for fixes** continues without resetting the repair budget.
- **Revisit the design** in planned mode returns to Preparation while keeping the original baseline. An approved revised design gets a fresh budget and full review. In guided mode, use `/task replan` to change scope instead.
- **Defer a non-blocking issue** is available only for open, nonblocking findings with a unique saved title. Match numbered choices to the full titles in **View open issues**, and use **Next page** or **Previous page** without deferring anything. If issues remain, the first chooser returns with the updated count.

Dismiss either chooser to stay paused; recorded deferrals are not undone. Use `/task next` to reopen the chooser; if the report is clean or the last open finding is deferred, normal transition checks run. `/task accept` can approve a proposal but does not reopen an existing checkpoint with open findings. Without a UI, a checkpoint with open findings remains paused; reopen the task in interactive Pi and use `/task next`. Neither a pause nor a checkpoint choice approves a commit.

## Manual Review is deliberation, not a new snapshot

A clear planned Review opens a required Manual Review session. A clear guided Review skips Manual Review and enters Commit only after explicit advancement. A visible message invites you to inspect the diff and project files and lists reviewed paths when available. The agent helps discuss what you see without conducting another automated audit, editing project code, or committing. If the worktree changed during Manual Review, return to Implementation for fresh Review. Switching to guided during Manual Review also invalidates the earlier result. After making guided changes, run another full Review against the original baseline. A switch alone does not clear an unchanged result.

There is no separate manual report. On successful advancement, any manual findings go inline to the saved Implementation session; the cleared automated report is not their source. Automated Review also saves `step-evidence-N.md`, a durable receipt based on the implementation inspected and the review. It records addressed requirement IDs, actual behavior, checks and results, limitations, user-approved deviations, and the relevant Git revision (or why none applies). This receipt survives Review cleanup and is not the reusable knowledge purpose of `step-result-N.md`. If discussion is settled with no findings, explicitly accept the result with `/task next` or `/task accept` to open Commit. At the transition the extension writes a JSON archive under `manual-review-history/` next to `context/`. It stores the exact reviewed diff, task/step/cycle identifiers, and destination. `diffRevision` records `gitHeadAtDiff` (full Git revision or `null`), the baseline kind (`git-clean`, `git-with-local-changes`, or `non-git-snapshot`), and `baselinePaths` whose before state came from the local baseline. Older rounds without provenance have `diffRevision: null`. Baseline snapshots and discussion feedback are not archived in new records. Existing records are not rewritten. No record is written on a blocked or cancelled transition; archival errors are reported but do not stop advancement. These records are not loaded into task context or included in implementation snapshots or diffs.

## Close the step with the reviewed scope

Commit is a separate saved session. When a message is needed, Pi drafts it in an ordinary turn restricted to the supplied commit diff. It can load an applicable skill and submit a plain-text message through `task_submit_commit_message` (a title alone is valid). The submission tool does not stage files or run Git. If no message is submitted, the extension does not invent one; `/task next` retries. With `autoCommit` off it presents the result and waits for you to commit. With `autoCommit` on it rechecks the diff's paths and file versions before committing only the reviewed paths.

- **Auto-commit:** the extension stages reviewed files or symlinks only when it can establish that they are new since the clean step baseline; it does not force-add ignored files. If an untracked reviewed path cannot be verified as new (for example, it was ignored at step start, `HEAD` moved, or evidence predates the check), auto-commit stops and lists the paths. If they belong in the commit, stage them explicitly and retry with `/task next`. Tracked deletions do not require separate staging by the user. `/task accept` cannot bypass this check. Review digests distinguish regular files, symlinks (including dangling links), and deletions. For older snapshots that did not capture entry types, use `/task next` to start fresh automated review using the original baseline.
- **Manual commit:** `/task next` checks that reviewed paths are clean and match reviewed contents and entry types; saved legacy manual commits retain content-hash comparison. Uncommitted changes on reviewed paths block both `/task next` and `/task accept`; unrelated paths do not. If reviewed paths are clean but differ (for example, an intentional omission), `/task next` lists the differences and stops. `/task accept` records the differing paths and advances without editing Git, restoring files, or rerunning review.

A no-change step needs no commit action. In planned or guided mode, `autoCommit` can finish a ready Commit without another assistant turn, including a no-change result.

After successful verification or an allowed acceptance of differences, intermediate steps close immediately. The final step runs the check below before closing. On step close, the workflow removes temporary review evidence and preserves durable task artifacts; see [Storage and retention](tasks-and-artifacts.md#storage-and-retention).

### Specification Coverage Check

Before entering Complete, the workflow checks whether the completed steps satisfy `spec.md`, even for a no-change final step. The check runs in the background for both Planned and Guided work, regardless of who committed. Review Intake with no normative specification skips it.

The workflow derives stable IDs from exact requirement excerpts in `spec.md` and supplies the complete inventory to the assessor. The inventory is split at Markdown paragraph and list-item boundaries; keep independently assessable requirements readable and separately listed. The reply must contain exactly one row per supplied ID, with no duplicates or unknown IDs, or the check fails closed. The validated report is saved on the task even after successful completion and retains all rows, including covered requirements.

The check covers functional and non-functional requirements, constraints, compatibility, and agreed acceptance criteria. It assesses saved artifacts, not source code or implementation diffs. A roadmap or design is not proof of delivery, and an absent `step-result-N.md` is not proof of omission. A missing or incomplete `step-evidence-N.md` makes covered assessments uncertain. Even a complete receipt is supporting evidence, not proof by itself. Only `spec.md` defines requirements; `context.md` can provide supporting evidence.

| Status | Meaning |
| --- | --- |
| `covered` | The evidence is sufficient to consider the requirement delivered. |
| `missing` | The evidence indicates that all or part of the requirement was omitted. |
| `uncertain` | The evidence does not establish whether the requirement was delivered. |
| `exempted` | You explicitly agreed not to require this item for completion. |

The extension allows completion only when there are no `missing` or `uncertain` findings. Exemptions are tied to both the requirement ID and exact specification digest. The check also revalidates the saved Commit Git witness before and after its background request; a changed branch, reset/revert, or changed reviewed path blocks progress without creating another commit. New descendant commits are allowed only while the verified result and reviewed files remain intact. It lists blockers in the saved Commit session with the specification excerpt, reason, and relevant artifacts. Use `/task coverage` to redisplay the saved list. You can:

- Clarify what was delivered in the saved evidence and run `/task next` again.
- Use `/task replan` to propose follow-up steps. Approve the append-only draft with `/task accept`, then use `/task next` in Commit to open the next step. The check runs again when the new last step finishes.
- Use `/task coverage exempt NUMBER` to accept that exact finding, then run `/task next`. The exemption is saved and applies only to the exact excerpt in the checked revision of `spec.md`. Any edit to `spec.md` requires reconfirming exemptions if they are still needed.

Request failures, invalid replies, and unreadable required artifacts leave the task in Commit. Once Commit is verified, retry with `/task next` in the same session, even after reopening it or restarting Pi. Retrying does not draft or create another commit. This check is not another code review or a proof of correctness.

### Review scope is not always commit scope

A [Review Intake task](commands.md#start-from-code-review) can begin with existing work rather than a newly implemented step. For a branch review, automated and manual review see the original branch changes and repairs, but Commit includes only repairs on top of the reviewed `HEAD`. For a current-file review, reviewers inspect the selected code itself; the implementation diff measures repairs against the file snapshot. In either case, inspect the selected preview before approving repairs. A scope you asked the agent to inspect is not automatically a set of paths it may commit. For the broader sequence after a step closes, return to [Workflow](workflow.md#revise-the-plan-without-erasing-what-happened); for how these checks fit into the extension, continue with [Architecture](architecture.md).
