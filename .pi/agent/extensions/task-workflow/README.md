# Task workflow

**Version: 2.16.1**

A [Pi](https://pi.dev/) extension for LLM-assisted coding tasks with phase-specific context and tool permissions. It guides tasks through research, planning, implementation, and review, using purpose-specific sessions and artifacts to manage context while limiting tool access at each stage.

## Changelog

### 2.16.1

- Use the same optional `provider`, `model`, and `thinkingLevel` fields for phase and
  background model overrides. Each omitted field falls back to workflow defaults,
  then to the current session.
- Resolve whole-value environment references in global workflow settings and the selected
  profile. Use `$VAR` for strings or `$json:VAR` for JSON values. Project and task settings
  remain literal.

### 2.16.0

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

### 2.15.0

- Use `/task replan [NOTE]` to pause an active step and discuss a saved roadmap draft in a
  separate session. Apply it with `/task accept`, or return without changes with `/task replan cancel`.
- Resume the same session when only future steps change. If the current step changes, return
  to preparation with the working tree and original baseline intact for a full review.
  Earlier steps and committed work stay unchanged.
- Auto-commit now stages reviewed files and symlinks that can be verified as new since the
  step began. Files without that evidence still need to be staged manually.

### 2.14.1

- Archive Manual Review diffs and metadata without extracting discussion feedback or
  warning when that feedback is unavailable.

### 2.14.0

- Let users start a task with either a fresh Research session or a copy of the current conversation.
- Start a task directly in Review Intake with `/task review TASK-ID`. Review local changes
  or committed branch changes against a base ref. Explicitly accept proposed repairs, or
  continue directly to automated Review when none are proposed. For branch reviews, Commit
  includes only the repairs, not the original branch changes.
- Keep interrupted phases paused while you discuss clarifications or reopen the saved session.
  Use `/task resume` to continue in the same session without changing the workflow mode.
- Combine Status and Statistics in `/task status`. Press Tab to switch views in the terminal
  UI; plain output includes both. This replaces the separate `/task statistic` command.

### 2.13.0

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

### 2.12.0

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

### 2.11.0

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

### 2.10.0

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

### 2.9.0

- Added `/task browse` and `/task delete --global [TASK-ID]` to find and delete tasks
  across indexed project roots; the browser can also remove broken index entries.
- Added discovery and deletion support for historical tasks under
  `.agents/projects/<task-id>/`.
- Added configurable deletion modes: move task data to the OS trash by default or
  permanently delete it. If moving to trash fails, the extension can ask to retry
  the remaining paths with permanent deletion.
- Hardened task discovery and deletion with path and index validation; unrecognized or
  unsafe task data is preserved, and deletion confirmations identify the selected paths.

![A small waterfall flowing into a river past stepping stones](assets/task-flow-waterfall.png)

`/task` guides a coding task through research, roadmap, step preparation, implementation,
review, and commit.
Choose a workflow mode with `/task config change`:

- **`planned`** (default, formerly `semi-auto`): discuss and approve a design in Preparation,
  then let Pi implement the step and advance to Review. A clear review enters Manual Review
  unless `manualReview` is disabled.
- **`guided`**: after approving the roadmap, the workflow captures a baseline and opens
  Implementation without starting a model turn. Send one request at a time. Pi reads the task
  context and current roadmap item, handles the request, then waits. Run `/task next` when the
  whole step is ready for Review. Findings return to the same Implementation session as context
  without starting a turn. A clear review goes directly to Commit.

Existing `semi-auto` configs resolve to `planned`. Existing explicit `manual` configs retain
manual transitions until you choose a new mode. Updating does not rewrite saved tasks. To move
an active task from Preparation into guided Implementation, choose `guided` and run `/task next`.
The Preparation session and any draft are kept, but the draft is not approved by the switch.

Research covers task context, discussion, and code investigation in one saved Pi session.
Later phases use separate sessions, with compact task artifacts carrying agreed decisions forward.

## 🔄 Workflow

```mermaid
flowchart LR
    A["Research"] -->|/task next| B["Roadmap"]
    B -->|planned| C["Step preparation"]
    B -->|guided: capture baseline and wait| D["Implement"]
    C -->|/task next: finalize design; capture baseline| D
    D -->|/task next: full review or focused follow-up| E["Review"]
    E -->|open findings within the repair budget| D
    E -->|open findings at the limit| P["Review checkpoint"]
    P -->|continue| D
    P -->|redesign: planned only| C
    P -->|defer; no findings remain open| E
    E -->|clear: planned with manualReview enabled| F["Manual review"]
    E -->|clear: otherwise| G["Commit phase"]
    F -->|/task next: findings| D
    F -->|/task accept: accepted fix| D
    F -->|/task next: clear| G
    G -->|verify commit or skip without Git; clean up| H["Step completed"]
    H -->|next step: planned| C
    H -->|next step: guided| D
    H -->|final step| I["Task complete"]
```

In planned mode, each step has separate preparation and implementation sessions. Review findings
return directly
to the implementation session for repairs, subject to the review checkpoint. Each review round
opens a fresh session, but follow-ups focus on the previous report and changes since then. A
clear review opens a separate commit phase. In planned mode with `manualReview` enabled,
it opens a separate manual-review phase first. The next step cannot start until the commit phase
finishes. The approved design and implementation handoff remain; workflow status lives in task
state.

With `autoCommit: false`, commit the reviewed files yourself, then run `/task next`. With
`autoCommit: true`, the extension commits eligible changes and, in planned and guided modes, can finish
the phase without another assistant turn. Without a Git repository, `/task next` retries
detection and commit-message generation; `/task accept` skips the commit and continues.

New tasks use this project-local layout:

```text
.agents/task-workflow/
├── config.json                     # Optional project settings
└── <task-id>/
    ├── config.json                 # Optional task settings
    ├── state.json                  # Workflow state
    ├── sessions/
    ├── baselines/
    └── context/
        ├── context.md
        ├── roadmap.md
        ├── step-N.md                # Approved implementation design (planned)
        ├── step-result-N.md         # Implementation knowledge passed downstream
        ├── review-N-round-M.md      # Temporary; removed when the step completes
        └── implementation-N.diff   # Temporary; removed when the step completes
```

The extension also recognizes historical tasks stored under
`.agents/projects/<task-id>/`. Project settings remain in `.agents/task-workflow/config.json`.
The full task directories contain local data; add them to `.gitignore` if desired.

### Phase prompts

Each phase has its own prompt describing the work, inputs, and required artifacts. Pi can discover
applicable skills from its normal catalog, but Task Workflow does not assign skills to phases.
The phase's tool permissions, artifact format, and transitions apply independently of any skill.

## 🚀 Usage

Start Pi in the project directory and enter `/task TASK-100500`. Pi asks whether to create a missing
task or continue an existing one. When creating a task in the terminal UI, choose to start with a
fresh Research session or copy the current conversation into Research; canceling leaves the current
session unchanged. Outside the terminal UI, task creation starts with a fresh Research session.
`/task` and `/task list` show tasks in the current project. Use `/task list all` to include all indexed
projects. In the interactive picker, the selection marker comes first, followed by `Size`,
`Last session`, and `Task`. The global delete chooser (`/task delete --global`) uses the same
columns. Tasks are still sorted by most recent saved session first. `Last session` shows its
modification time in local time (`14:32 26.11.26`); `Task` shows the ID, progress, and short
description, plus the project in the global list. The non-interactive Markdown list is unchanged.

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

If you rename a project directory, close Pi and start it from the new path. In the terminal UI,
`/task` or `/task resume` can show project-local tasks marked as moved and ask for confirmation
before relocating their state and saved sessions. Declining leaves the task unchanged. Outside
the terminal UI, relocation is refused. Session/state paths are rebased, but historical prose in
the conversation or artifacts is not rewritten.

The extension shows the current phase in a small header above the editor when a task session opens. Once Pi finishes a response, the second line tells you when `/task next` is useful; a pending proposal may instead need `/task accept`. The first line colors the task name, current settings (mode, auto-commit, manual review, and extension version), phase, and phase description separately. By default, the task name is bright green, settings are bright black, and the phase and description are blue. When the project is not inside a Git repository, the widget adds a red `⚠ No Git repository` warning. Configure the other colors with `statusColors` (see Configuration). Pi's built-in footer shows the session name. For implementation preparation, implementation, review, manual review, and commit, the extension adds a short title from the current numbered roadmap step to that name. These UI labels do not enter the model conversation.

In Implementation and Review, the header also shows the round for the current step, starting at
`round 1`. Implementation and its following Review show the same number. Returning to Implementation
for fixes starts the next round; resuming the same phase keeps the current number.

Phase kickoffs are hidden extension messages. They guide Pi without appearing in the editor's ↑ history; guided Implementation saves context without starting a turn. After a session switch, ↑ browses the new session's history; the `/task next` command entered in the previous session may therefore not be the first item.

Describe the task over ordinary messages. In interactive Pi, after an assistant response settles,
the workflow notifies you if it detects open questions or a pending proposal, except between guided Implementation turns. Answer open questions
in the discussion. For a proposal, continue the discussion or use `/task accept` to advance.
Use `/task next` when the discussion is settled. Use `/task accept` to agree directly to pending
proposals; agreement is implied by the command, with no extra note needed. If Pi proposes a version
and asks whether to keep it or add an optional feature, `/task accept` keeps the proposed version.
If Pi offers several alternatives without recommending one, choose explicitly, for example
`/task accept "I prefer option B"`. If there is no pending proposal, `/task accept` advances like
`/task next`, except in Commit: it can accept differences from review on clean reviewed paths or
skip the commit when Git is unavailable. In planned Manual Review, `/task next` routes findings
to implementation or a clear review to commit; `/task accept` first accepts the proposed solution.
Both commands stop when material questions remain, and `/task next` also stops when a proposal still
needs approval. A slash command embedded in ordinary text, such as `I agree. /task next`, does not
run.

| Command                     | Action                                                                                                                                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/task new TASK-ID`         | Create a task with the given ID; in the terminal UI, choose a fresh Research session or a copy of the current session. |
| `/task TASK-ID`             | Open an existing task.                                                                                                                                                                                                                                           |
| `/task` or `/task list`      | List tasks in the current project. In the terminal UI, continue, inspect, or delete the selected task. |
| `/task list all`             | Use the same list across indexed projects; also shows broken index entries. |
| `/task delete [TASK-ID]`    | Delete a project-local task after a separate confirmation. Without an ID, choose from a selector in the terminal UI.                                                                                                                                              |
| `/task delete --global [ID]` | Select and delete a task across indexed projects after a separate confirmation. An ID is required outside the terminal UI.                                                                                                                                    |
| `/task status`              | Show task status and context statistics without adding text to the conversation. Press **Tab** to switch views in the terminal UI. |
| `/task config`              | Show the full effective configuration for the active task without changing it.                                                                                                                                                                                  |
| `/task config change`       | Edit mode, deletion mode, manual review, and auto-commit in the terminal UI and save them in the active task's `config.json`.                                                                                                                                                  |
| `/task config init project` | Create `.agents/task-workflow/config.json` with inherited settings; refuses to overwrite an existing file.                                                                                                                                                      |
| `/task config init task`    | Create `.agents/task-workflow/<task-id>/config.json` with inherited settings; refuses to overwrite an existing file.                                                                                                                                           |
| `/task resume`              | Return to the active task in this project. If multiple tasks are available, choose one in the terminal UI; outside it, use `/task TASK-ID` to select. Explicitly resume paused work or a pending review; otherwise open the saved session without starting a turn. |
| `/task show [FILE.md]`      | Select an existing Markdown artifact or show the named file without adding it to the conversation. File names have completion.                                                                                                                                   |
| `/task replan [NOTE]`       | Pause the current step and discuss a revised roadmap in a separate session. |
| `/task replan cancel`       | Return to the paused phase without applying the draft. |
| `/task next`                | Advance after checking the current discussion. In implementation preparation, finalize the design and begin work. Manual-review findings return to implementation; an empty review proceeds to commit. In commit, verify files or retry Git detection. |
| `/task accept [NOTE]`       | Agree to pending proposals and advance. In planned Manual Review, accept the proposed solution; accepted findings return to implementation, otherwise proceed to commit. In Commit, accept differences from review if all reviewed paths are clean, or skip the commit if Git is unavailable. |
| `/task help`                | Explain the active task's current stopping point and the specific user input needed, using recent session context. Supports `en` and `ru` via the scoped `help_language` setting. |
| `/task about`               | Show the static command and workflow reference. |

`/task help` summarizes the active workflow state and uses a bounded conversation excerpt to explain
why progress stopped and what input is needed next. It includes relevant workflow warnings, and it
uses the configured `help_language` (`en` by default). Without an attached task, it directs the user to
`/task TASK-ID`. The optional `backgroundModels.help` setting selects a separate model for the
explanation; if omitted, the current session model is used. `/task about` shows the static command
reference.

`/task status` shows up to three lines of the task description, tools for the current phase,
and workflow settings, starting with Git information. The roadmap checklist appears from step
preparation through commit, marking completed steps and highlighting the current step.
`Available tools` lists the tools registered in Pi, excluding hidden tools, regardless of phase.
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

### Replan an active step

Use `/task replan [NOTE]` in Step preparation, Implementation, Review, Manual review, or Commit.
The extension opens a separate read-only planning session with a saved `roadmap-draft-*.md`.
Discuss the changes there. `/task accept` applies the saved draft; `/task replan cancel` resumes the
paused session without applying it. Opening the task again returns to the saved replan while it is pending.

- **Future steps only:** add, remove, reorder, or redefine them, keeping the numbering consecutive.
  Approval returns to the same session. It does not resume an interrupted implementation turn.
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

### Start from code review

Use `/task review TASK-ID` to create a one-step task in **Review Intake**, without Research,
Roadmap, or Step preparation. The new task starts in planned mode with Manual review enabled and
auto-commit disabled. These are task settings; the normal Commit phase still applies.

Choose the source in the Intake conversation, for example:

- "Review my uncommitted changes" selects the net staged and unstaged changes relative to
  `HEAD`, including non-ignored untracked files.
- "Review this branch against `main`" selects committed changes from the merge base with
  `main` to `HEAD`. Unrelated local changes are excluded; overlapping local changes must be moved
  aside first.
- "Review the current code in `index.ts`, `src/`, and `tests/`" reviews the contents of the
  selected files and directories. No Git repository is required. Directory selections are recursive;
  symlinks and workflow artifacts are skipped. Choose source directories explicitly to avoid
  including dependencies or generated files.

All sources use the configured file filters. Git comparisons require a `HEAD` commit and save
`review-original.diff`. The current-file source saves `review-files.md` and snapshots the listed files.
Automated and Manual Review inspect the code itself; the implementation diff shows only repairs
relative to the snapshot. Repair diffs use `git diff --no-index`, which needs the Git executable
but not a repository. Without a repository, use `/task accept` in Commit to skip the commit.

To update a preview, ask to refresh the scope in the conversation. If the scope or its contents
changed, restate any repair proposals that still apply.

Discuss initial concerns read-only. Use `/task accept [NOTE]` to approve proposed repairs and go to
Implementation. Use `/task next` only when no repairs are proposed to go directly to automated
Review. Neither command leaves Intake without a selected, current preview.

From there, the usual planned review loop applies: automated Review sends findings back to
Implementation or opens Manual review; Manual review can request repairs or proceed to Commit.
For a branch task, automated and manual review see both the original branch changes and the repairs,
while Commit sees only changes made on top of the reviewed `HEAD`.

### Hotkeys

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

Set `hotkeys` under `task-workflow` in `~/.pi/agent/settings.json` to change a binding or give any `/task` command a key. Map a command string without `/task` to a Pi key name; use `null` to disable a default. Commands with arguments work too, for example `"show roadmap.md"` or `"TASK-100500"`. Reload Pi after changing the configuration.

```json
{
  "hotkeys": {
    "next": "alt+n",
    "accept": "alt+a",
    "status": "alt+s",
    "show": "alt+w",
    "list": "alt+l",
    "delete": null
  }
}
```

### Task ID parsing

An ID is required to create or open a particular task; `/task` alone opens the list. An
unquoted ID ends at a space; quote an ID with internal spaces: `/task "TASK 100500"` or
`/task 'TASK 100500'`. `/task TASK 100500` is invalid. IDs may contain ASCII letters,
digits, dots, underscores, hyphens, and internal spaces. They must begin with a letter or
digit and have no leading or trailing spaces. Slashes and quote characters are invalid.
The unquoted command words `help`, `about`, `list`, `browse`, `new`, `delete`, `status`, `log`,
`abort`, `next`, `accept`, `show`, `start`, `config`, and `resume` are reserved; quote one to use
it as an ID. The retired word `skip-commit` is rejected; quote it if you want to use it as a task
ID. Task storage paths are fixed.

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

Global discovery is bounded to the active project and project roots named by valid records in the
shared task index. It checks the current `.agents/task-workflow/<task-id>/` and recognized
historical `.agents/projects/<task-id>/` layouts; it does not recursively scan projects. Tasks or
entries with unknown layouts or invalid data are shown in a warning color and preserved.
Press **x** on an `Index` row to remove a broken index entry. `/task list` shows only broken index
entries associated with the current project; `/task list all` also shows entries from missing
projects. For missing projects, only the index entry can be removed. `Preserved` warnings are
read-only. If a valid index record identifies a recognized task directory in an existing project
but its `state.json` is missing, the selector offers to remove only the index record or also the
remaining task directory. Removing that directory
requires explicit selection and confirmation. Malformed records or unvalidated paths never
authorize deleting task data. Outside the terminal UI, use an explicit ID for task deletion;
broken index entries can only be removed in the terminal UI.

### Phases and artifacts

**Workflow lifecycle.** Tasks move through Research, Roadmap, Step preparation, Implementation,
Review, optional Manual review, and Commit. Research records normative requirements in `spec.md` and verified knowledge in `context.md`; Roadmap turns the requirements into a numbered plan. Step preparation settles the design; Implementation codes it. Review
examines the changes before optional Manual review and Commit. The step record and task state
carry the work into the next step or mark the task complete.

`state.json` tracks the active phase, current step, completion state, and saved phase-session paths.
When a new phase session is created, the extension attaches task metadata and a hidden seed with the
task ID, phase, step, and task-artifact directory. At the start of each model run in the active
session, the common system section directs the model to the canonical `context.md` from current
state and identifies `spec.md` as the normative requirements source. The extension also selects allowed tools and adds phase-specific instructions. Kickoffs give
the immediate scope and any direct work inputs. Manual review and Commit begin with visible phase
messages instead of an automatic assistant turn. Step preparation and Implementation have separate
sessions; each Review round also gets its own session.

Outside Commit, the separate transition-assessment call receives the task and phase, command and
note, recent phase discussion, and applicable context: the approved roadmap item during
Implementation preparation or the current review artifact during Review. Unresolved questions or unapproved proposals block
advancement; `/task accept` can accept the latest proposal, but does not bypass open questions.
Open Review findings and manual-review findings return to Implementation; a clear manual review
proceeds to Commit.

#### Research

Research turns an initial request into a clear, evidence-based understanding of the work before
planning begins. The model discusses the expected outcome and constraints with the user, then
inspects the project and investigates feasibility using read-only sources. Keep `context.md` as the general task entry point: record verified contextual knowledge, technical
decisions, and annotated links to supporting notes there. Record agreed requirements in `spec.md`,
the normative requirements source for every phase. Record durable supporting findings in topical
Markdown notes, including evidence, rationale, and nonblocking uncertainties, and keep links current
so later sessions can find them without the Research transcript.

**Phase instructions.** Research starts with the shared context entry point and records durable
findings in supporting notes. A fresh Research session waits for the user to describe the task;
the phase guidance lists the enabled Research tools and forbids project edits.

**Tools and artifact restrictions.** By default, Research provides `read`, `grep`, `find`, `ls`,
`task_write_artifact`, and available directly listed web, search, and fetch tools that are not
marked as mutating. The model may read project files and is instructed not to edit them. The
artifact tool remains available even when `phaseTools` replaces the phase's default tool list; it
can edit standard and custom Markdown artifacts. The `phaseTools` setting can replace other tools,
while `additionalPhaseTools` can extend it; see [Configuration](#-configuration).

**Transition.** Material questions block both `/task next` and `/task accept`. Use `/task accept`
to approve a pending proposal; an optional note clarifies the decision, even if no proposal is
pending. Before switching to a fresh Roadmap session, the extension assesses requirements and contextual
knowledge across `spec.md` and `context.md`, verifies accepted requirements and technical decisions
against the Research discussion, and avoids duplicating statements already recorded. It preserves
existing text and links, never edits supporting notes, and skips writes when nothing is missing. If
either artifact cannot be validated or saved, the task stays in Research. On retry, both artifacts are
reassessed; successful partial writes remain in place for that assessment.

If `/task accept` cannot identify what you are agreeing to, it asks a specific question and
keeps the phase unchanged. Answer in the discussion and use `/task next`, or specify the choice
with `/task accept [NOTE]`. With no proposal to approve, `/task accept` without a note behaves
like `/task next`.

Research treats everything after `/task accept` as free-form text, without requiring quotes.
When the note contains multiline code, use matching Markdown fences with the closing fence on
its own line. Pi trims whitespace at the start and
end of the terminal submission. The closing fence keeps the snippet's final indentation and
trailing spaces inside the submission instead of at its trimmed edge.

#### Roadmap

Roadmap turns confirmed findings into an ordered plan that defines the work before implementation
begins. The model discusses the proposed steps with the user, revises the plan as requirements are
agreed, and records the settled plan in `roadmap.md` for the later implementation-preparation
sessions.

**Phase instructions.** Roadmap starts with `context.md` and opens only linked notes relevant to the
planning work. As decisions settle, it updates `context.md` when agreed facts change and drafts a
complete, numbered `roadmap.md`.

**Session state and prompt context.** On entry, `state.json` records the active Roadmap phase,
step, and session path in `sessions.roadmap`. The session seed identifies the task, Roadmap phase,
step 1, and task-artifact directory. The turn's common system context includes the task ID, phase,
step, canonical `context.md` path, and artifact and language rules; the extension separately selects
the allowed tools and appends the Roadmap-specific instruction.

**Kickoff message.** The hidden kickoff starts the Roadmap turn with this request:

> Propose a numbered roadmap with a short bold title and brief explanation for each step. Discuss
> additions and update context when we agree on them.

**Tools and artifacts.** By default, Roadmap provides `read`, `grep`, `find`, `ls`, and
`task_write_artifact`. `phaseTools` can replace the default tool list;
`task_write_artifact` remains available, and `additionalPhaseTools` can add tools. As requirements
are agreed, update `context.md` with new facts and draft a complete, numbered `roadmap.md`.
Top-level steps are numbered consecutively from 1; short bold titles and dash explanations are
preferred, though ordinary numbered Markdown steps are also accepted. See
[Configuration](#-configuration) for tool settings.

**Transition.** `/task next` assesses unresolved questions and unapproved proposals. Once the
roadmap discussion is settled, the extension finalizes `roadmap.md` and opens Step preparation.

#### Step preparation (`prepare`)

Step preparation settles the design and checks for one approved roadmap item in its own saved
session. Project code is not edited in this phase.

**Phase instructions.** The model reads the context, roadmap, current design, and earlier
`step-result-N.md` artifacts relevant to the planned step. It discusses implementation details and
checks, updates only the agreed design in `step-N.md`, and does not edit project code. Step status
is held in workflow state, not in the design artifact.

**Kickoff.** A hidden message introduces the approved roadmap item and starts discussion of the
current step design without coding:

```text
This is the preparation session for step ${step}${total ? ` of ${total}` : ""}.
Planned work: ${summary}. Begin by briefly explaining this scope and making clear that this is the
final discussion before coding. Read ${roadmapPath(state)}; read
${stepPath(state, step)} if it already exists. Read earlier implementation-knowledge
artifacts only when relevant to this step. Discuss remaining implementation details and checks,
and keep the agreed current-step design in ${stepPath(state, step)}. Do not edit project code yet.
/task next checks for unresolved questions or proposals, finalizes ${stepPath(state, step)},
captures the implementation baseline, and starts coding.
```

**Transition.** `/task next` checks for unresolved questions and proposals; `/task accept` can
approve a proposal. Once settled, the extension finalizes `step-N.md`, captures the baseline, and
opens a fresh Implementation session. If baseline capture fails or the session switch is
cancelled, preparation remains active and no coding kickoff is sent.

#### Implementation (`implement`)

**Phase instructions.** The model implements or repairs only the approved step, reads relevant
prior result artifacts, runs focused checks, and does not commit. For repair, the extension
recovers the latest repair kickoff even if compaction removed it from model context or `/tree`
selected an older branch. A later stale-review notice invalidates that kickoff.

**Kickoff.** A hidden message starts coding with the approved design and initial checks:

```text
Implement step ${state.currentStep} in this Pi session. The agreed design is in
${stepPath(state, state.currentStep)}. Read ${roadmapPath(state)}, the current code, and only
earlier step-result artifacts relevant to this step. Make only the agreed changes and run focused
checks. Do not commit. When finished, summarize the changes and checks. I will use /task next
to start review.
```

**Tools and artifacts.** The internal `task_write_artifact` tool remains available in every phase,
including when `phaseTools` replaces the default allowlist, and supports all standard and custom
Markdown artifacts. Coding also receives the active Pi tools and project-editing tools after the
baseline is captured; other phases retain their existing project-code restrictions. `step-N.md`
contains only the approved design. A `step-result-N.md` is optional and holds reusable knowledge
from coding, repair, either kind of review, or commit. Review reads the current step's result
when present; later preparation reads only relevant earlier results. `/task next` writes the temporary
`implementation-N.diff` from the captured baseline.

**Transition.** After coding, `/task next` saves `implementation-N.diff` and opens Review in a
fresh session. Open review findings return to the saved Implementation session with repair
guidance. The model addresses them and runs focused checks before requesting another review.

Review acceptance routes to Manual review or Commit as described in those phase subsections.

`/task resume` returns to the active task in the current project, including from a fresh `/new`
session. If several active tasks exist, the terminal UI offers a selector; outside it, use
`/task TASK-ID` to choose one. It also detects confirmed project-directory renames for project-local
tasks.

Interrupting a running model with `Esc` pauses the workflow in its current phase. You can ask
questions and clarify details in the same session; discussion does not advance the phase, even
in `planned`. Opening the saved session with `/task TASK-ID` does not lift the pause. When ready,
run `/task resume` to continue in that session with the discussion intact. In guided Implementation,
resuming does not start a turn: send a new instruction when ready.

`/task resume` also restarts a pending Review; `/task next` remains blocked until the active
round's `review-N-round-M.md` is saved. If no work needs resuming, the command simply opens the
saved session.

Standard and custom Markdown artifacts can be created or updated in every phase, including
read-only phases, Commit, and Complete. Project code remains editable only after `/task next` starts
Implementation and captures a baseline. The extension tracks the current phase and saved sessions
in `state.json`.

The task instructions tell Pi to converse in your language, including explanations, questions, and
review discussion. Standard task artifacts use English prose and headings: Pi translates the agreed
meaning when it writes or revises `context.md`, `roadmap.md`, `step-N.md`, `step-result-N.md`, and
`review-N-round-M.md`. Custom artifacts may use the user's language and retain it when updated.
Exact code, identifiers, paths, and required diff excerpts remain unchanged. Existing non-English
prose in standard artifacts is rewritten when next updated or finalized; loading an old task does
not rewrite files automatically.

#### Review

Review begins in a fresh session that checks the implementation independently against the approved
context and step design. The reviewer inspects the generated implementation diff and relevant
project code; each later review round starts in another fresh session, so repaired changes receive
an independent review.

**System instructions.** Review-specific instructions require an independent, read-only examination
of the approved scope, step design, implementation-knowledge handoff, implementation diff, and
relevant code. They prescribe the report structure and direct the model to discuss findings
without editing project code or advancing the workflow. Whether Review is fresh, reopened, or
resumed, the shared Review instruction requires reading the current `step-result-N.md` if it
exists. Earlier step results remain optional.

**Phase-specific extension instruction.** The extension adds this Review instruction; it is a
phase-specific addition, not Pi’s full assembled system prompt:

```text
Review step ${state.currentStep} independently against the approved context, design, and
implementation knowledge. Read ${stepPath(state, state.currentStep)}, the implementation
diff, and relevant project code using read-only tools. Read the current implementation handoff at
${stepResultPath(state, state.currentStep)} if it exists, before drawing conclusions. Save
${reviewPath(state, state.currentStep)} as an English artifact using task_write_artifact with
artifact "review", step ${state.currentStep}, and operation "create" (or "replace" when revising
an existing report).

Start with # Review: step ${state.currentStep}, then include ## Summary and ## Findings.
For every finding, place one short, exact excerpt copied verbatim from
implementation-${state.currentStep}.diff in a fenced diff block immediately before its heading.
Then use a heading ### [Severity] Short title, followed by exactly one Status: open line, a
precise Location:, and a concise explanation of the defect and concrete impact. Do not report
style preferences as defects. If there are no findings, write No findings. under ## Findings and
include no finding headings or diff blocks.
In your response, show each finding with its severity, location, impact, and the same diff
excerpt. Discuss findings with the user; change statuses only after agreement, using resolved
for fixed and dismissed for rejected. Do not edit project code or advance the workflow.
```

**Kickoff message.** This hidden kickoff starts the Review turn in its new session, identifying the
approved artifacts and diff to inspect, the report to save, and the requirement to discuss findings:

```text
Review step ${step}. Read the approved design and acceptance checks. In round 0, review the full
step diff independently. In a follow-up, read the previous report and the changes since that
round. Verify fixes and regressions; consult the full step diff when needed. Save the review at
${reviewPath(state, step)} using task_write_artifact with artifact "review", step ${step},
and operation "create" (or "replace" if revising an existing report). Do not edit project code or
advance the workflow. Discuss findings with me and update their statuses only after we agree.
```

**Tools and report.** By default, Review provides `read`, `grep`, `find`, `ls`, and
`task_write_artifact`; project code is read-only. Use `additionalPhaseTools.review` to add tools
or `phaseTools.review` to replace the default list. The artifact
tool remains available. The report is saved in the task directory as `review-N-round-M.md`, with
rounds beginning at 0 and increasing for each new review session.

Each report starts with `# Review: step N`, then `## Summary` and `## Findings`. When available,
a short exact excerpt from the relevant diff appears in a fenced `diff` block immediately
before `### [Severity] Short title`. Use `P1` for critical findings, `P2` for important findings,
and `P3` for nonblocking findings. The finding then has exactly one `Status: open` line, a precise
`Location:`, and a concise explanation of the verified defect and concrete impact. Style preferences are
not defects. If there are no findings, `## Findings` contains `No findings.` and no finding headings
or diff blocks. The response also presents each finding with its severity, location, impact, and
the same excerpt. After discussion, statuses change to `resolved` for fixed findings or `dismissed`
for rejected findings.

**Transition.** `/task next` assesses the current review and report. Open findings return to the
saved Implementation session with a kickoff that identifies the exact current round's report.
The extension resolves that report under the current artifact directory, including after a project
move. In planned mode, Implementation reads it and addresses only open findings. In guided mode,
findings are context for the user's next request. If the reviewed diff has
changed, the workflow asks for a fresh review instead of handing off stale findings. After repair,
`/task next` starts a focused follow-up. It uses the preceding report, the delta between the two
review snapshots (including changes reverted to the original baseline), and the design's
acceptance checks. Carry forward unresolved findings. A new unrelated finding must be substantial,
concrete, and reproducible. The full `implementation-N.diff` remains available. A revised design
or missing prior evidence requires a full review instead.

In planned and guided modes, a ready review advances automatically. If the transition check finds an
open question or a proposal awaiting approval, the current review stays paused for discussion,
even after later replies or a session reopen. Use `/task next` when the discussion is settled or
`/task accept` to approve a proposal. This pause is separate from the repair-limit checkpoint.

**Checkpoint.** `reviewCyclesBeforePause` defaults to `2`. After two returns for automated-review
findings, the next report with open findings pauses before a third return. Set it to `0` to pause
before the first automatic return. Interactive Pi opens a chooser when the review first pauses,
in both modes. The chooser identifies the paused step, the number of open issues,
and why automatic repair did not continue. It asks what to do next:

- **View open issues** (selected by default) — see the full list of open finding titles, then
  return to the chooser. Use `/task show` from the review session to read the full report.
- **Return to implementation for fixes** — return to Implementation without resetting the
  repair budget.
- **Revisit the design** (planned or legacy manual) — return to Preparation while preserving the
  original baseline. A revised design starts a new repair budget and receives a full review.
  In guided mode, use `/task replan` to change the approved scope.
- **Defer a non-blocking issue** — available only when an open, nonblocking finding has a unique
  title in the saved report. Choose a numbered title to defer it explicitly. Long labels are
  shortened; match their numbers to the full titles in **View open issues**. Use **Next page**
  and **Previous page** to browse without deferring anything. If findings remain open, the first
  chooser reopens with the updated count.
Dismiss the chooser to keep the review paused without taking another action. Run `/task next`
to reopen it. Dismissing either chooser does not undo deferrals already recorded.

Run `/task next` in the active review to reopen the chooser. If the saved report is already clean,
or you defer the last open finding, the normal transition checks run in the same interaction. Save
missing or pending reports from the active review session first. `/task accept` still approves a
pending proposal; it does not reopen an existing checkpoint with open findings. A return because
files changed since review does not use the repair budget.

Without a UI, a checkpoint with open findings stays paused. Open the task with `/task TASK-ID` in
interactive Pi, then run `/task next`. A clear review proceeds to Manual Review only in planned
mode with `manualReview` enabled; otherwise it proceeds to Commit. Neither a pause nor a
checkpoint action itself approves a commit.

#### Manual review (optional)

Manual Review is a separate session offered only in planned mode when `manualReview` is enabled.
It follows a clear automated review and gives the user a chance to inspect the implementation
before Commit. It is skipped in manual mode or when the setting is disabled.

**System instructions.** Once automated review is complete, Manual Review helps the user inspect
`implementation-N.diff` and changed project files without repeating the automated audit. The model
reads the current `step-result-N.md` when available and relevant. Do not conduct another automated
review, edit project code, or commit. Agreed task-artifact updates remain available through
`task_write_artifact`; no separate report is automatically written or required.

**Phase-specific extension instruction.** This Manual review instruction is added by the extension;
it is distinct from the common system instructions:

```text
This is the manual review phase for step ${state.currentStep}. The automated review is complete.
Help the user inspect the changes and discuss their findings. Read
${stepResultPath(state, state.currentStep)} if relevant and available. Inspect the current diff
and the changed project files. Do not conduct another automated review, edit code, or commit.
Use task_write_artifact for any agreed task-artifact updates. Manual-review findings route to
implementation; an empty review proceeds to commit.
```

**Session message.** Manual review has no separate hidden kickoff. It starts in its own session with
a visible phase message directing the user to inspect the implementation diff and changed files;
when available, it lists the reviewed step's changed files one per line, relative to the project root.

**Tools and artifacts.** By default, the phase provides `read`, `grep`, `find`, `ls`,
and `task_write_artifact`. Use `additionalPhaseTools.manual-review` to add tools or
`phaseTools.manual-review` to replace the default list. `task_write_artifact` remains included. The model may
edit standard or custom task Markdown artifacts, but not project code, state, implementation diffs,
or saved sessions.

**Transition.** Use `/task next` when the discussion is settled, or `/task accept` to accept a
proposed solution. The standard transition checks still apply. Manual-review findings are sent to
the saved Implementation session inline in the repair kickoff. No manual review report is
created, and the cleared automated report is not a source of manual repair findings. An empty
findings result proceeds to Commit. Manual review does not recompute the diff. If the worktree
changed, explicitly ask in Manual review to return to Implementation for a fresh automated
review before proceeding. After repair or an explicit re-review request, `/task next` in
Implementation starts a new automated Review round.

**History.** After a successful `/task next` or `/task accept` transition out of Manual review,
the extension writes one new JSON record under
`.agents/task-workflow/<task-id>/manual-review-history/`, next to `context/`. It keeps the exact
reviewed implementation diff, the task, step and cycle identifiers, and the transition destination.
Its `diffRevision` records the full Git commit at diff generation (`gitHeadAtDiff`, or `null` when
unavailable), the kind of baseline (`git-clean`, `git-with-local-changes`, or `non-git-snapshot`),
and changed paths whose before state was taken from the local baseline (`baselinePaths`).
The original snapshots are not archived; older rounds without provenance use `diffRevision: null`.
No extra command or confirmation is needed; a blocked or cancelled transition records nothing.
Records are not loaded into task context or included in implementation snapshots or diffs.
New records do not include discussion feedback; existing records are left unchanged.
Archival errors are reported without preventing the transition. The history is part of the task
directory and is removed if you delete the task.

#### Commit

Commit gives each accepted step a clear closeout in its own saved session. The extension prepares
and presents a commit result for the reviewed changes; depending on `autoCommit`, it either
creates the commit or waits for the user to commit the reviewed files. Completing the phase removes
temporary step artifacts and moves to the next step or marks the task complete.

**System instructions.** The phase-specific instructions depend on whether a commit result is
ready. When one is ready, they direct the model to explain it and avoid project-code edits. They
also tell the user when a manual commit is pending. For a pending result, they direct the model not
to invent one and explain how to retry or skip if Git is unavailable. Task-artifact edits remain
available outside the drafting turn.

**Phase-specific extension instructions.** The extension adds one of these Commit instructions to
the common task context, depending on whether a result is ready. These are phase-specific additions,
not Pi’s full assembled system prompt.

Ready-result instruction:

> Present and explain the commit result already saved in this session. Do not implement, review,
> or edit project code, state, or implementation diffs. Task-artifact edits remain available through
> task_write_artifact. If a manual commit is pending, the user must commit the reviewed files before
> leaving; /task next verifies this. Only /task next (or /task accept) leaves this phase and starts
> the next step or completes the task.

Pending-result instruction:

> The commit result is not ready. If the workflow asks you to prepare a commit message, use the
> supplied commit diff as the complete scope and follow that request. Do not run Git, change
> project files, or invent a commit result. /task next retries Git detection or message drafting;
> /task accept can skip Commit when Git is unavailable.

**Commit-message preparation.** When a reviewed patch needs a commit, the extension starts an
ordinary Pi turn in the Commit session. It points the model to the exact commit diff: for a branch
review, that means only the repairs. Pi can load an applicable skill from its catalog; the extension
does not assign one by name. The model submits the finished plain-text message with
`task_submit_commit_message`, which cannot modify Git. A title alone is valid. With `autoCommit`
off, the extension displays the submitted message and waits for the user to commit. With it on,
the extension verifies the reviewed paths again and creates the commit. If no message is submitted,
Commit stays open and `/task next` retries; there is no fabricated fallback proposal.

**Session message.** Commit has a separate session. Its visible phase message introduces the phase
before the hidden drafting kickoff (if needed):

```text
Review accepted for step ${step}. This is the separate commit phase. The commit result will
appear here; use /task next to generate or retry it if needed.
```

The extension then displays the commit outcome or retry instructions as a separate visible
message. Commit writes no separate report. The approved design remains in `step-N.md`;
implementation knowledge is retained in `step-result-N.md`.

**Tools and artifacts.** Drafting uses only `read` and `task_submit_commit_message`. Outside drafting,
Commit defaults to `read`, `grep`, `find`, `ls`, and `task_write_artifact`. `phaseTools` and
`additionalPhaseTools` can configure that discussion tool set, but the artifact tool remains
available. Commit does not allow project-code edits.

**Transition and completion.** If Git is unavailable when entering Commit, the phase stays open
and the session message explains how to continue. `/task next` checks for Git again and leaves
Commit open if it is still unavailable. `/task accept` (without a note) intentionally skips the
commit and continues. Commit does not accept approval notes.
Auto-commit checks that the paths and contents still match the review, adds reviewed files
and symlinks that can be verified as new since the clean step baseline, and commits only the
reviewed paths. It does not force-add ignored files. If a path cannot be verified as new (for
example, it was ignored at step start, HEAD moved, or the baseline predates this check), the
whole auto-commit stays in Commit and lists the paths. If they belong in the commit, stage them
with `git add`, then run `/task next` to retry. Deletions of tracked files do not require a
separate `git add`. `/task accept` cannot bypass this check.
If message generation fails, `/task next` retries it. If an older saved
snapshot does not distinguish file types, auto-commit
waits and `/task next` starts a fresh automated review using the original baseline. For a manual
commit, `/task next` verifies the reviewed file contents and entry types for new snapshots before
leaving the phase. A saved legacy manual Commit retains its original content-hash comparison.
Uncommitted changes on reviewed paths block both commands; unrelated paths do not block them.
If the reviewed paths are clean but differ from review (for example, a new reviewed file was
intentionally omitted), `/task next` lists the differences and stops. `/task accept` keeps the
current result and records the differing paths in the Commit session before advancing. It does not
change Git, restore files, or rerun review.

After successful verification, acceptance of differences, or an allowed skip, the extension removes only this step's
`implementation-N.diff` and `review-N-round-M.md` files. It keeps the approved `step-N.md` and any
`step-result-N.md`, along with their durable index links. Save reusable findings when they are
learned: Commit in planned or guided mode can finish without an interactive turn. If an interactive Commit turn
identifies knowledge that still needs to be saved, record it before leaving without rerunning
Review. The extension does not copy review reports or statuses into durable files. If Git is
available and no code changes were produced, the step passes through without a commit action.
If Git is unavailable, even a no-change step remains in Commit: `/task next` retries detection,
and `/task accept` skips the commit. In planned and guided modes with `autoCommit: true`, the extension
can dispatch `/task next` itself when the commit result is ready, including for a no-change step.
If another step remains, planned opens Preparation and guided opens Implementation without
starting a turn. After the final step, the task is complete.

### 👀 What each Pi sees

Every phase starts with the current `context.md`, including Commit and reopened Complete sessions.
The file summarizes the task and indexes durable artifacts. Open linked notes and other files in
`context/` only when relevant. Reuse a current copy already read in the same phase, but read it
again on phase or mode entry, if it may have changed, or if a resume needs current context. The
shared instruction provides the current path, not file contents or the preceding phase's
transcript. The current path takes precedence over paths in saved kickoffs. Direct work inputs,
such as the approved step design and the current review diff, are identified separately. The
scripted Commit message draft still uses the reviewed diff and implementation summary, not task
notes.

Fresh phase sessions and interrupted resumes use the same context instruction. Opening a saved session normally waits for the user to send a message;
resuming interrupted work or a pending Review sends the existing resume kickoff, except in guided
Implementation, which waits for a fresh request. Research gathers
context and investigates the code in its own conversation. After the Research handoff is saved
(or no write is needed), Roadmap starts in a fresh session.

Roadmap, each step's implementation, each review round, and each commit phase have their own
saved sessions. Where used, Preparation and Manual Review have separate sessions too. Neither preparation nor implementation
inherits the previous phase's transcript.
The durable handoff is `context.md`, `roadmap.md`, the approved `step-N.md` design, and each
`step-result-N.md` containing knowledge relevant to later work. The commit session keeps the commit
result and its phase boundary.

Returning from review restores that step's Implementation session and baseline. The repair
kickoff references the current automated report or includes the manual findings inline. Review is
a separate conversation and sees task artifacts, the current implementation diff, and code it
reads. Each repeated review is a new conversation, so it checks the repaired code independently.
Sessions and baselines are saved under the task directory, separate from its `context/` artifacts.
Completing the final step removes the entire `baselines/` directory, while saved sessions and
durable artifacts are kept.
Existing tasks still in preparation reuse their saved discussion as the Step preparation session.
Tasks already coding keep their existing Implementation session. Opening an older task without a
session map creates a saved session for its current phase; earlier conversations without a saved
session cannot be reconstructed.

## ⚙️ Configuration

Global settings go under the `task-workflow` key in `~/.pi/agent/settings.json` (or in
`settings.json` in `PI_CODING_AGENT_DIR`). The examples below show the settings object without
that wrapper. Project overrides live in
`<projectRoot>/.agents/task-workflow/config.json`; task settings for current-layout tasks live in
`<projectRoot>/.agents/task-workflow/<task-id>/config.json`. For deletion-mode overrides only,
historical tasks under `.agents/projects/<task-id>/` use
`<projectRoot>/.agents/projects/<task-id>/config.json`. Settings in existing task state files are
ignored and are not migrated.
Global settings may define named profiles alongside the `task-workflow` object. Select
one with the top-level `profile` property. The selector may be a literal profile name or
`"$VARIABLE_NAME"`, which reads that environment variable. An unset or empty selector
selects no profile; selecting a name that is not defined in `profiles` is an error.
Any setting value under `task-workflow` or in the selected profile can reference an
exported environment variable. This includes nested values, such as model IDs and array items.
Use `"$VARIABLE_NAME"` to read a string, or `"$json:VARIABLE_NAME"` to parse a JSON value
(such as `true`, `3`, `null`, an array, or an object). The reference must be the entire value:
keys, partial strings, and values returned from the environment are not expanded. An unset or
blank variable is a configuration error for settings (the profile selector behaves as described
above). Resolved values must pass the usual validation. Project and task config files do not
expand environment variables, so checked-in config cannot read your environment. Use references
for configuration, not secrets: some resolved settings can be copied into local files by
`/task config init`.

For example, put this in the global `settings.json`:

```json
{
  "task-workflow": {
    "phaseModels": {
      "implement": { "provider": "openrouter", "model": "work-model" }
    },
    "backgroundModels": {
      "help": { "provider": "openrouter", "model": "$PI_HELP_MODEL" }
    },
    "autoCommit": "$json:PI_AUTO_COMMIT"
  },
  "profile": "$PI_PROFILE",
  "profiles": {
    "home": {
      "phaseModels": {
        "implement": { "provider": "openrouter", "model": "$PI_HOME_MODEL" }
      }
    },
    "work": {
      "phaseModels": {
        "implement": { "provider": "openrouter", "model": "work-model" }
      }
    }
  }
}
```

For this example, export `PI_HELP_MODEL` with a model ID and `PI_AUTO_COMMIT` with `true`
or `false` before starting Pi. To select `home`, export `PI_PROFILE=home` and set
`PI_HOME_MODEL` to your model ID. To select `work`, export `PI_PROFILE=work`. Profiles contain normal
task-workflow settings; they do not alter project or task configuration semantics.
Effective settings resolve in global base → selected global profile → project → task →
built-in-default order. `phaseModels`, `backgroundModels`, `phaseTools`, `additionalPhaseTools`,
`hotkeys`, and `statusColors` merge by key across those scopes; other values, including arrays,
are replaced by the most local setting. Missing keys inherit. Use `null` to disable a hotkey
or to use the session model instead of an inherited model override. The global file is optional; omitted
properties use the defaults below. Run `/task config init project` or `/task config init task`
to create a config without overwriting an existing file. These commands copy the current
inherited `mode`, `deleteMode`, `manualReview`, and `autoCommit`
(defaults: `manual`, `trash`, `true`, and `false`), and the `include` and
`exclude` pattern lists (both default to `[]`). An empty `include` means no allowlist;
legacy `include: null` is still accepted and is written as `[]` in new configs. An empty
`exclude` means no exclusions. The project inherits from global settings; the task inherits
from project and global settings. Delete a copied key to resume inheriting its value. Other
settings continue to inherit. `include` and `exclude` filter the baseline and implementation
diff using globs matched against project-relative paths. A file must match at least one
`include` pattern when the allowlist is nonempty. The last matching `exclude` pattern wins;
a `!` prefix removes an exclusion but does not override the allowlist. These filters do not
grant or restrict tool access. Use `/task config` to view the effective workflow settings.
Use `/task config change` in the terminal UI to change mode, deletion mode, manual review, and
auto-commit for the active task; it creates or updates the task's `config.json` and preserves
its other settings.
Edit the config file directly to change other values. Here is a complete example
with model overrides for interactive phases and background operations:

```json
{
  "mode": "planned",
  "manualReview": true,
  "reviewCyclesBeforePause": 2,
  "autoCommit": false,
  "statusColors": {
    "taskName": "brightGreen",
    "currentSettings": "brightBlack",
    "currentPhase": "blue",
    "phaseDescription": "blue"
  },
  "phaseModels": {
    "implement": {
      "provider": "openrouter",
      "model": "openai/gpt-6-luna",
      "thinkingLevel": "medium"
    },
    "review": {
      "provider": "openrouter",
      "model": "openai/gpt-6-luna",
      "thinkingLevel": "high"
    }
  },
  "backgroundModels": {
    "transitionCheck": { "provider": "my-provider", "model": "reasoning-model" },
    "openQuestionsCheck": { "provider": "my-provider", "model": "fast-model" },
    "commitMessage": { "provider": "my-provider", "model": "fast-model" },
    "decisionExtraction": { "provider": "my-provider", "model": "reasoning-model" }
  },
  "additionalPhaseTools": {
    "research": ["my_web_search"],
    "roadmap": ["my_planning_tool"],
    "implement": ["my_nvim_tool"],
    "review": ["my_review_tool"]
  },
  "allowTreeNavigation": false,
  "snapshotMaxFiles": 4000,
  "snapshotMaxMiB": 100
}
```

The model IDs above are examples. Use a provider and model available in your Pi installation.

| Property              | Type and default                                                                     | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`                | `planned` or `guided`; `planned` | Planned prepares and implements an approved design, then advances automatically to Review. Guided skips Preparation and Manual Review and waits for user instructions between implementation turns. Configure globally, per project, or per task; more local values override broader ones. |
| `help_language`       | `en` or `ru`; `en`                                                                  | Language used by contextual `/task help`; resolves task → project → global → English default. |
| `manualReview`        | Boolean; `true`                                                                      | In `planned`, pause for Manual Review after a clear automated review. Set to `false` to enter Commit directly. Ignored in `guided` and legacy `manual` mode. |
| `autoCommit`          | Boolean; `false`                                                                     | After a clear review in a Git project, `false` prepares an English commit title and body; `true` commits the reviewed code files when the step reaches commit. Automatic commit requires a clean code working tree when implementation starts. With no Git repository, neither mode creates a commit. It can be overridden per project and task.                                                                                                                                                                                                                      |
| `deleteMode`          | `trash` or `permanent`; `trash`                                                      | Controls how selected task data is deleted. `trash` moves it to the OS trash; `permanent` removes it without using the trash and cannot be undone. The value resolves task → project → global → built-in default. A trash failure stops deletion; Pi asks separately before saving `permanent` for the task and retrying remaining paths. |
| `statusColors`        | Object; bright green, bright black, blue, blue                                       | Colors for `taskName`, `currentSettings`, `currentPhase`, and `phaseDescription`, respectively. Each value accepts an ANSI color name (`black`, `red`, `green`, `yellow`, `blue`, `purple`, `cyan`, `white`, or a `bright`-prefixed variant), a 0–255 palette index, or a hex color such as `#RRGGBB`. Unspecified values use their defaults.                                                                                                                                                                                            |
| `phaseModels`         | Object; `{}`                                                                         | Model overrides by phase. Valid keys: `review-intake`, `research`, `roadmap`, `prepare`, `implement`, `review`. If `prepare` is omitted, it falls back to `implement`. Each value is a model object or `null`; omitted keys and `null` leave Pi's current model in place.                                                                                                                                                                                                                                                                     |
| `phaseTools`          | Object; built-in phase-specific tool sets                                                    | Optional replacement allowlists by phase, including `manual-review`. A configured list replaces the phase's built-in user-tool list. `prepare` falls back to the legacy `implement` list if omitted; coding does not use this allowlist. The internal `task_write_artifact` remains available in every phase, including Commit and Complete. Prefer `additionalPhaseTools` when you only want to grant extra extension tools without replacing defaults. |
| `additionalPhaseTools`| Object; `{}`                                                                               | Maps phases, including `manual-review`, to arrays of extra tool names, added to that phase's normal allowlist. This is the recommended way to enable tools from other extensions while retaining defaults (including discovered read-only web tools in Research). If `prepare` is omitted, it falls back to `implement`. Implementation also enables active Pi tools plus `read`, `bash`, `edit`, and `write`. Entries resolve by phase across global → project → task scopes; a more local list replaces the same phase's broader list. |
| `allowTreeNavigation` | Boolean; `false`                                                                     | Allows Pi's `/tree` command inside task sessions when `true`. Branches still share the same task state and artifacts.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `hotkeys`             | Object; `{ "next": "alt+n", "accept": "alt+a", "status": "alt+s", "show": "alt+w" }` | Maps `/task` command text to a key. Set a command to `null` to disable its default; omitted commands keep defaults. Each active key must be unique within this extension. Hotkey registrations are global and apply when Pi starts or reloads the extension; project/task-specific hotkeys are not supported.                                                                                                                                                                                                                            |
| `reviewCyclesBeforePause` | Nonnegative integer; `2` | Repair returns allowed per approved design before the review checkpoint. `0` pauses on the first report with open findings. Set globally or override per project or task. |
| `snapshotMaxFiles`    | Positive integer; `4000`                                                             | Maximum number of files copied for an implementation baseline or review snapshot. Without Git this covers all regular project files except the exclusions described below; with Git it covers existing changed files needing a copy. Exceeding the limit stops implementation before copying.                                                                                                                                                                                                                                                      |
| `snapshotMaxMiB`      | Integer from `1` to `1000000`; `100`                                                 | Maximum combined size, in MiB, of files copied into an implementation baseline or review snapshot.                                                                                                                                                                                                                                                                                                                                                                                                                      |

### Model settings

A model object has this shape:

```json
{
  "provider": "openrouter",
  "model": "openai/gpt-6-luna",
  "thinkingLevel": "medium"
}
```

All three fields are optional in both `phaseModels` and `backgroundModels`. For each field,
task-workflow tries the entry first, then the same field at the root of the workflow configuration
(directly inside `task-workflow` in global `settings.json`), then the current session's setting.
The resulting provider and model ID must identify a model Pi can find and authenticate.
`thinkingLevel` accepts `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, or `max`.

```json
{
  "provider": "openrouter",
  "model": "$PI_DEFAULT_WORKFLOW_MODEL",
  "thinkingLevel": "medium",
  "phaseModels": {
    "roadmap": { "model": "$PI_ROADMAP_MODEL" },
    "review": {}
  },
  "backgroundModels": {
    "help": { "thinkingLevel": "low" }
  }
}
```

An empty entry (`{}`) uses the workflow defaults and falls back to the session for anything still
unset. A `null` entry bypasses the defaults and any inherited override. A missing effective entry
leaves the session model in use, except that `prepare` falls back to `implement`. Across scopes,
a higher-precedence entry still replaces the whole lower-precedence entry; the top-level defaults
follow the normal precedence independently.

### Background models

Background operations do not change the interactive session's model. The `commitMessage` key
instead selects the model for the separate Commit session, where drafting is an ordinary Pi turn.

| Key                  | Background operation |
| -------------------- | -------------------- |
| `transitionCheck`    | Check readiness when advancing a phase, including `/task next` and `/task accept`. |
| `openQuestionsCheck` | Look for unanswered questions or pending proposals after an assistant turn settles. |
| `commitMessage`      | Select the model for the Commit session. |
| `decisionExtraction` | Extract and verify agreed Research decisions; finalize the roadmap and step design. |
| `help` | Generate contextual `/task help` explanations without changing the interactive session model. An omitted override uses the session model. |

```json
{
  "backgroundModels": {
    "transitionCheck": { "provider": "my-provider", "model": "reasoning-model" },
    "openQuestionsCheck": { "provider": "my-provider", "model": "fast-model" },
    "commitMessage": { "provider": "my-provider", "model": "fast-model" },
    "decisionExtraction": { "provider": "my-provider", "model": "reasoning-model" },
    "help": { "model": "reasoning-model" }
  }
}
```

During a Research transition, if either `transitionCheck` or `decisionExtraction` is set,
readiness is checked first. Decisions are extracted in a separate request only if the transition
can proceed. Without either override, the session model performs both in one assessment.

The research model is selected when its session opens. Other overrides apply when their new phase session opens. Reopening a session with an already applied override keeps its saved model; changing configuration does not retroactively replace it. You can also change a session's model with Pi's normal controls.

New task artifacts live under `.agents/task-workflow/<task-id>/context/`; implementation diffs
and review-round files exist only while a step is active. Runtime files live directly under the
task directory. Discovery uses the known current layout, the recognized historical
`.agents/projects/<task-id>/` layout, and records in the shared index under
`~/.pi/agent/task-workflow-index/` (or under `PI_CODING_AGENT_DIR`). Global discovery checks only
the active project and roots from valid index records; it does not broadly scan the filesystem.

## 🔧 Implementation notes

### Artifact editing

`task_write_artifact` edits standard and custom Markdown artifacts in every phase, including
Research, Review, Manual review, Commit, and Complete. Every call requires an explicit `operation`:

- `create` writes a new artifact and fails if the target exists.
- `append` adds content to an existing artifact.
- `replace_text` replaces one unique exact partial `oldText` match; it rejects whole-file matches.
- `replace` replaces the complete content of an existing artifact.

Updates require an existing file; use `create` for a missing artifact. `oldText` is valid only for
`replace_text`. Standard artifact kinds are `context`, `roadmap`, `step`, `step-result`, and
`review`; the extension selects their fixed paths from the kind and optional step number. Custom
artifacts require a Markdown basename and are confined to the task context directory. Custom names
cannot collide with standard artifact names. Writes are atomic and refuse symbolic links and
non-regular files. The fixed task-context directory and its ancestors must be real directories,
not symlinks.

The tool cannot target `state.json`, implementation diffs, saved session files, or project code.
Standard paths are fixed by the extension; custom paths accept only Markdown basenames inside the
task context directory. These path restrictions complement phase tool allowlists, which continue to
limit project-code access. Run `npm test` to exercise operation semantics, path confinement, and
phase availability.

`step-N.md` stores only the approved implementation design. Workflow status is kept in task state,
not injected into the design file. Create `step-result-N.md` only when coding, repair, automated
or manual review, or commit produces knowledge useful to later steps or later task work. Save it
before handoff or automatic advancement, and extend existing results without replacing unrelated
material. Record what matters and why or when it applies, not a change log, test log, or
review-history summary. Make the result
understandable without the temporary report or diff. Add a descriptive link in `context.md` for a
new durable artifact and surface task-wide changes there. Leave the index unchanged otherwise;
never add temporary review reports or implementation diffs to it. Review reads the current step's
result if present; later preparation reads only relevant earlier results. Existing task artifacts
are not migrated or rewritten automatically.

Standard artifacts use English prose. Custom artifacts may use the user's language and retain it
when updated. The language rule guides generation; the extension does not classify artifact content.

### Review reports

The Review phase prompt defines the scope, procedure, and report format. Pi may discover a skill
that supplements the review methodology without changing that contract. The extension does not
normalize report formatting; it
requires the current review artifact to be saved before the phase can advance. Review status
summaries recognize Markdown `###` finding headings and `Status: resolved` or `Status: dismissed`
markers when present.

### Safety mechanisms

The extension applies the phase's tool set when opening its session and selects it again in
`before_agent_start`. A `tool_call` hook still checks calls against the phase's rules. The phase
owns tool access in task sessions, so `pi-modes` refuses mode changes from `/ro` and its shortcut
with a warning.
The artifact tool is always retained in active task phases, including when
`phaseTools` replaces the default list; Complete exposes only `read` and artifact editing. Research, Roadmap,
Review Intake, Step preparation, Review, Manual review, and Commit use read-only tools by default. `/task next`
captures a baseline before switching from Step preparation to the writable Implementation session.
Implementation includes `pi.getActiveTools()` plus `read`, `bash`, `edit`, and `write`.
These are Pi tool controls, not operating system file permissions; a user command or another
extension's own code can still write files.

### Implementation diff

Before editing begins, the extension captures a baseline under the task directory. With Git, it
copies existing changed files and later combines their before/after patches with Git's diff for
newly changed files. Without Git, it snapshots regular project files except the task directory,
`.git` directories, and symbolic links. It compares changed files using `git diff --no-index`, which
requires the Git executable but not a repository. The baseline remains through repair, review,
and Commit so a replan can reuse it. It is removed when the step completes.

The defaults limit a snapshot to 4,000 files and 100 MiB. The extension checks those limits before
copying and does not start implementation when either is exceeded. `implementation-N.diff` contains
the filtered result with paths relative to the project root; large diffs can still be expensive to
review and to use for commit-message generation. The diff and temporary `review-N-round-M.md`
reports are removed when the step completes. `step-N.md` and any `step-result-N.md` remain as durable task
artifacts; step completion is recorded in `state.json`.

### Tree navigation

`/tree` changes the conversation branch but does not roll task artifacts or project code back. The extension blocks it in task sessions by default. Set `allowTreeNavigation: true` to remove this block; all branches still share the latest artifacts and state. `/task config` shows the setting.
