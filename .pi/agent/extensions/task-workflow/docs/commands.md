# Commands

Use this reference to look up commands and terminal controls. For the first task, see [the README](../README.md#start-a-task); for the meaning of a transition, see [Workflow](workflow.md).

## Command reference

| Command | Action |
| --- | --- |
| `/task new [TASK-ID]` | Create a Research task. Without an ID, use the current Git branch to suggest one. |
| `/task TASK-ID` | Open an existing task. |
| `/task` or `/task list` | List tasks in the current project. In the terminal UI, continue, inspect, or delete the selected task. |
| `/task list all` | List tasks across indexed projects, including broken index entries. |
| `/task delete [TASK-ID]` | [Delete a local task](#deletion-and-index-recovery) after confirmation. Without an ID, use the terminal picker. |
| `/task delete --global [ID]` | [Delete across indexed projects](#deletion-and-index-recovery) after confirmation. An ID is required outside the terminal UI. |
| `/task status` | Show task status and context statistics without adding text to the conversation. Press **Tab** to switch views in the terminal UI. |
| `/task config` | Show the full effective configuration for the active task without changing it. |
| `/task config change` | Set deletion mode or auto-commit in the terminal UI. |
| `/task mode` | Explain the active step’s mode, what switching would do, or when it becomes available. Does not alter the task or call the model. |
| `/task mode planned\|guided [STEP]` | Switch the active step or set the mode of an unstarted roadmap step by number. Requires idle Pi. See [switching strategies](workflow.md#switch-the-strategy-without-restarting-the-step). |
| `/task config init project` | Create `.agents/task-workflow/config.json` with inherited settings; refuses to overwrite an existing file. |
| `/task config init task` | Create `.agents/task-workflow/<task-id>/config.json` with inherited settings; refuses to overwrite an existing file. |
| `/task resume` | Return to the active task in this project. If multiple tasks are available, choose one in the terminal UI; outside it, use `/task TASK-ID` to select. Explicitly resume paused work or a pending review; otherwise open the saved session without starting a turn. |
| `/task show [FILE.md]` | Select an existing Markdown artifact or show the named file without adding it to the conversation. File names have completion. |
| `/task replan [NOTE]` | Pause the current step and discuss a revised roadmap in a separate session. |
| `/task replan cancel` | Return to the paused phase without applying the draft. |
| `/task coverage` | Show the saved [Specification Coverage Check](verification.md#specification-coverage-check) blockers in the active Commit session. |
| `/task coverage exempt NUMBER` | Explicitly accept the numbered blocker as an exemption for that specification revision. Use `/task next` to check again. |
| `/task next` | [Advance when the phase is ready](#advance-or-resume-a-task); in Commit, verify or retry. |
| `/task accept [NOTE]` | [Agree to a proposal and advance](#advance-or-resume-a-task); in Commit, see [allowed exceptions](verification.md#close-the-step-with-the-reviewed-scope). |
| `/task help` | Explain the active task's current stopping point and the specific user input needed, using recent session context. Supports `en` and `ru` via the scoped `help_language` setting. |
| `/task review TASK-ID` | Create a one-step [code review task](#start-from-code-review) on the current Git branch. |
| `/task about` | Show the static command and workflow reference. |

## Open and manage tasks

### Create or open a task

Start Pi in your Git working tree. Use `/task new TASK-100500` to name a new Research task or
`/task TASK-100500` to open an existing task (or create it if missing). When creating with an
explicit ID in the terminal UI, choose to stay on the current branch or create a branch named
after the task. The branch name is adapted to Git's rules. Creating a branch this way does not
isolate uncommitted edits: they remain in your working tree.

Use `/task new` to stay on the current branch and use its name as the task ID (for example,
`feature/TASK-100500` suggests `feature-TASK-100500`). In the terminal UI you can enter a
different ID. If the ID already exists, the workflow offers to open that task. With a detached
`HEAD`, enter an ID and create a branch in the terminal UI, or check out a branch first. Then choose a fresh
Research session or copy the current conversation. A new branch is created only after you confirm
that session choice.

Outside a Git working tree, the terminal UI offers to run `git init` for a new Research task.
Declining cancels creation. Initialization does not stage files or create a commit. Outside the
terminal UI the command does not initialize Git or switch branches and starts new Research
sessions fresh. Existing task files remain available for inspection without Git, but phase
advancement requires Git.

### Read the task picker

`/task` and `/task list` show tasks in the current project. Use `/task list all` to include all indexed
projects. In the interactive picker, the selection marker comes first, followed by `Size`,
`Last session`, and `Task`. The global delete chooser (`/task delete --global`) uses the same
columns. Tasks are still sorted by most recent saved session first. `Last session` shows its
modification time in local time (`14:32 26.11.26`); `Task` shows the ID, progress, and short
description, plus the project in the global list. Non-interactive output is a Markdown list.

`Size` sums the logical bytes of regular files in the full discovered task directory (the one
containing `state.json`, not just `context/`). It includes saved sessions, baselines, artifacts,
and settings when present. Historical and moved tasks are measured at their discovered locations.
The measurement does not follow symlinks and is not a measure of allocated disk space. Sizes
appear as `842 B`, `1.5 KiB`, or `12 MiB`, for example. A `—` marks a warning or index row, or
an unavailable measurement. Measurement is supported on Linux and on macOS (arm64 and x64) when
the respective backend is available.

In the terminal UI, press **Enter** to continue in the saved session
without starting a new turn, **s** to inspect status without switching sessions, or **x** to start
deletion. The confirmation appears over the list with **No** selected by default. Cancelling
keeps the current selection; after deletion the list refreshes so you can select another task
without running the command again. In the local `/task list`, press **r**
on a current task to enter a new ID. Renaming
moves its saved sessions, settings, and artifacts without rewriting artifact text or past messages.
If the task is open, Pi first switches to a normal session; open the renamed task again with
`/task list`. Historical or moved tasks cannot be renamed from the list. Historical layouts can
be inspected or deleted, but cannot be continued. Existing project-local IDs also appear in
command completion.

### Reopen after a project rename

When opening a saved task session, Task Workflow checks that its saved Pi `cwd` matches the task's `projectRoot`. If they differ, it asks before updating that session header to the task root; declining leaves the session unchanged and cancels the switch. This updates only the selected session, not every historical session.

After renaming a project directory, start a fresh, idle Pi session from the new path. The old
root must no longer exist. The terminal UI can mark project-local tasks as moved and ask for
confirmation. Declining leaves the task unchanged, and relocation is refused outside the terminal
UI. Relocation is intended to rebase state and saved session paths, not rewrite historical prose.

**Current limitation:** a task can be listed as moved and still fail to reopen. The relocation
guard compares the discovered state path under the new root with a path derived from the old
root, so it can reject an ordinary directory rename before the rebase. A `moved` label is not
confirmation that the task was migrated.

### Read the phase header

The header above the editor shows the task name, settings (active step mode, if there is one,
auto-commit, and extension version), phase, and phase description. After an assistant response the second
line tells you when `/task next` is useful; a pending proposal may need `/task accept`. Outside
a Git repository, the header shows a red `⚠ No Git repository` warning. Other colors are
configurable with [`statusColors`](configuration.md#settings). Pi's footer shows the session name;
from Step Preparation through Commit, the extension adds a short title from the current roadmap
item. These UI labels do not enter the model conversation.

In Implementation and Review, the header also shows the round for the current step, starting at
`round 1`. Implementation and its following Review show the same number. Returning to Implementation
for fixes starts the next round; resuming the same phase keeps the current number.

Phase kickoffs are hidden extension messages. They guide Pi without appearing in the editor's ↑ history; guided Implementation saves context without starting a turn. After a session switch, ↑ browses the new session's history; the `/task next` command entered in the previous session may therefore not be the first item.

## Advance or resume a task

Describe the task over ordinary messages. In interactive Pi, after an assistant response settles,
the workflow notifies you if it detects open questions or a pending proposal, except between guided Implementation turns. Answer open questions
in the discussion. For a proposal, continue the discussion or use `/task accept` to advance.
Use `/task next` when the discussion is settled. Use `/task accept` to agree directly to pending
proposals; agreement is implied by the command, with no extra note needed. If Pi proposes a version
and asks whether to keep it or add an optional feature, `/task accept` keeps the proposed version.
If Pi offers several alternatives without recommending one, choose explicitly, for example
`/task accept "I prefer option B"`. If there is no pending proposal, `/task accept` ordinarily
advances like `/task next`. In Manual Review, it first accepts the proposed solution, if any.
In Commit the commands have [different verification and exception paths](verification.md#close-the-step-with-the-reviewed-scope).
Both commands stop when material questions remain, and `/task next` also stops when a proposal still
needs approval. A slash command embedded in ordinary text, such as `I agree. /task next`, does not
run.

Press **Esc** to stop a running turn. Reopening the saved session does not lift that pause; use `/task resume` when ready. It also restarts a pending Review, which cannot advance before its current report is saved. Guided Implementation still waits for a new user request.

In Research, `/task accept [NOTE]` takes the remainder as free-form text, without requiring quotes;
the note can clarify a decision even without a pending proposal. If the extension cannot tell what
you are accepting, it asks a question and leaves the phase unchanged. Answer in the discussion
and use `/task next`, or state the choice explicitly in an acceptance note. For multiline code,
enclose the snippet in matching Markdown fences with the closing fence on its own line: Pi trims
whitespace at the edges of a terminal submission. Commit does not accept approval notes; see
[Commit checks](verification.md#close-the-step-with-the-reviewed-scope).

## Help, status, and statistics

`/task help` summarizes the active workflow state and uses a bounded conversation excerpt to explain
why progress stopped and what input is needed next. It includes relevant workflow warnings, and it
uses the configured `help_language` (`en` by default). Without an attached task, it directs the user to
`/task TASK-ID`. The optional `backgroundModels.help` setting selects a separate model for the
explanation; if omitted, the current session model is used. `/task about` shows the static command
reference.

`/task status` shows up to three lines of the task description, tools for the current phase,
and workflow settings, starting with Git information. The roadmap checklist appears from step
preparation through commit, marking completed steps and highlighting the current step.
`Task session` is where the workflow resumes; `Open Pi session` is shown only when it differs.

`Total Usage` covers saved task sessions, for example `~ 1.2M tokens · $3.427`. It includes
cached tokens and abandoned branches without counting history copied by a fork twice. The dollar
amount is Pi's recorded cost estimate, not an invoice or subscription charge. If known session
data is missing or unreadable, the total is marked `(partial)`.

`/task status` opens on **Status**. Press **Tab** to switch to **Statistics** and back. Outside
the terminal UI, `/task status` reports both views together.

**Statistics** uses saved Context Inspector snapshots to chart each source's share of estimated
context across observed calls, for the task and each phase. A full bar is 100%; each row also
shows average estimated tokens per call. Tool results are grouped by tool name. `Knowledge base`
is the context occupied by attributed reads from `~/.pi/agent/knowledge/`, including exact
copies in `codemode` output. That contribution is not also counted under the original tool.
Earlier observations are not reclassified. The report shows
peak context and the five largest increases between consecutive comparable calls, with the
largest positive source changes.

`Sessions with source data: 3 of 23 identified` means three distinct sessions have recorded
source observations. The other 20 are excluded, not treated as zero. The report distinguishes
snapshots without a source breakdown from missing or unusable snapshots. A covered session can
still lack older observations. Context Inspector collects data automatically; the chart is not
provider usage or cost and excludes separate task-workflow background model calls.

The styled status window, opened with `/task status` or by pressing **s** on a normal task row,
shows `Task size` directly below `Total Usage`. It uses the same units and measurement scope as
the picker but takes a separate snapshot when opened, so the values can differ. An unavailable
measurement appears as `Task size: —`. Plain output and the separate historical, moved, index,
and warning detail views do not show this field.

## Replan an active step

Use `/task replan [NOTE]` in Step preparation, Implementation, Review, Manual review, or Commit.
The extension opens a separate read-only planning session with a saved `roadmap-draft-*.md`.
Discuss the changes there. `/task accept` applies the saved draft; `/task replan cancel` resumes the
paused session without applying it. Opening the task again returns to the saved replan while it is pending.

- **Future steps only:** add, remove, reorder, or redefine them, keeping the numbering consecutive.
  Keep earlier and current items unchanged, including multiline details. Approval returns to the
  same session. It does not resume an interrupted implementation turn.
- **Changed current step:** keep its number. Approval opens fresh Preparation in planned mode
  or returns to Implementation in guided mode without starting a turn. The working tree stays
  intact. If implementation already started, the original baseline is retained for a full review;
  prior review and commit approvals do not carry over.
- **Earlier steps or a current step that has already been committed:** leave them unchanged and add
  a follow-up step. In Commit, redefinition also requires the original baseline and the reviewed Git
  revision; older tasks may no longer have this evidence.

If `roadmap.md` was edited outside the replan session, cancel and start a new replan so the draft
cannot overwrite those edits. The command is for active roadmap steps, not completed tasks or
single-scope tasks created with `/task review`.

## Start from code review

Use `/task review TASK-ID` on the Git branch you want to review. This creates a one-step task
in **Review Intake**, without Research, Roadmap, or Step preparation. It does not initialize a
repository, create a branch, or switch branches. Its review step uses planned mode with required
Manual Review and auto-commit disabled. The normal Commit phase still applies.

Choose the source in the Intake conversation, for example:

- "Review my uncommitted changes" selects the net staged and unstaged changes relative to
  `HEAD`, including non-ignored untracked files.
- "Review this branch against `main`" selects committed changes from the merge base with
  `main` to `HEAD`. Unrelated local changes are excluded; overlapping local changes must be moved
  aside first.
- "Review the current code in `index.ts`, `src/`, and `tests/`" reviews the contents of the
  selected files and directories. Directory selections are recursive;
  symlinks and workflow artifacts are skipped. Choose source directories explicitly to avoid
  including dependencies or generated files.

All sources use the configured file filters. Git comparisons require a `HEAD` commit and save
`review-original.diff`. The current-file source works on a branch with no commits yet: it saves
`review-files.md` and snapshots the selected files. Automated and Manual Review inspect the code
itself; the implementation diff shows only repairs relative to the snapshot.

To update a preview, ask to refresh the scope in the conversation. If the scope or its contents
changed, restate any repair proposals that still apply.

Discuss initial concerns read-only. Use `/task accept [NOTE]` to approve proposed repairs and go to
Implementation. Use `/task next` only when no repairs are proposed to go directly to automated
Review. Neither command leaves Intake without a selected, current preview.

From there, the [planned review loop](verification.md) applies. The inspected scope and the
commit scope can differ; see [Review scope is not always commit scope](verification.md#review-scope-is-not-always-commit-scope).

## Hotkeys

The extension binds **Alt+N** to `/task next`, **Alt+A** to `/task accept`, **Alt+S** to
`/task status`, and **Alt+W** to `/task show` by default. Status and Show work while Pi is
working, and their shortcuts leave any unsent draft untouched. Other task shortcuts require Pi
to be idle and the editor to be empty. Run Pi's `/hotkeys` to inspect active bindings. On macOS,
your terminal may need Option configured as Meta for Alt shortcuts to work.

`/task show` and Alt+W open a selector containing the existing `.md` files directly in the task
artifact directory, including review rounds for active steps. `/task show roadmap.md` opens one
directly; `/task show ` completes existing Markdown file names. In fullscreen TUI mode, scroll the
viewer with the mouse wheel or `j`/`k` (also `о`/`л`), and drag within the text to select and copy
it without selecting the window frame or rest of the interface. Enter or Escape closes it.
Outside the terminal UI, `/task show` lists available files. Diff files are not included in this
Markdown viewer.

Bindings are configured under [Hotkeys](configuration.md#hotkeys).

## Task ID parsing

An ID is required to create or open a particular task; `/task` alone opens the list. An
unquoted ID ends at a space; quote an ID with internal spaces: `/task "TASK 100500"` or
`/task 'TASK 100500'`. `/task TASK 100500` is invalid. IDs may contain ASCII letters,
digits, dots, underscores, hyphens, and internal spaces. They must begin with a letter or
digit and have no leading or trailing spaces. Slashes and quote characters are invalid.
The unquoted command words `help`, `about`, `list`, `browse`, `new`, `delete`, `status`, `log`,
`abort`, `next`, `accept`, `show`, `start`, `config`, `resume`, `review`, and `replan` are reserved; quote one to use
it as an ID. The retired word `skip-commit` is rejected; quote it if you want to use it as a task
ID. The closing quote must be followed by whitespace or the end of the input; unmatched quotes are invalid. Task storage paths are fixed.

## Deletion and index recovery

`/task delete` lists tasks in the current project for selection. `/task delete TASK-100500`
selects one directly; quote IDs with spaces as above. `/task delete --global TASK-100500` selects a
task across indexed projects. If an ID occurs in multiple projects, use `/task list all` in the
terminal UI and select the exact project and path. You can also use `/task delete --global` with
no ID in the terminal UI. All routes require a separate confirmation that names the selected
data paths; `x` in the list begins deletion but does not confirm it.
Deletion is limited to validated task directories; project files outside them remain untouched.
Finish or cancel a running Pi response before deleting.

Deletion moves recognized task data to the OS trash by default. Set `deleteMode` to `permanent`
to delete it permanently instead; permanent deletion cannot be undone. If trashing fails,
deletion stops and the index record is retained; Pi offers a separate confirmation to set the
task's deletion mode to permanent and retry only the remaining paths. It never switches to
permanent deletion silently. When deleting a task that is open, Pi first switches to a normal
session outside its task directory.

Discovery is bounded to [known layouts and indexed roots](tasks-and-artifacts.md#storage-and-retention).
Tasks or entries with unknown layouts or invalid data are shown in a warning color and preserved.
Press **x** on an `Index` row to remove a broken index entry. `/task list` shows only broken index
entries associated with the current project; `/task list all` also shows entries from missing
projects. For missing projects, only the index entry can be removed. `Preserved` warnings are
read-only. If a valid index record identifies a recognized task directory in an existing project
but its `state.json` is missing, the selector offers to remove only the index record or also the
remaining task directory. Removing that directory
requires explicit selection and confirmation. Malformed records or unvalidated paths never
authorize deleting task data. Outside the terminal UI, use an explicit ID for task deletion;
broken index entries can only be removed in the terminal UI.
