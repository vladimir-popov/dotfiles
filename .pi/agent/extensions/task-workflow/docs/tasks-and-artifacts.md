# Tasks and artifacts

A conversation records how you got to a decision. A task artifact makes that decision usable after the conversation is no longer in view. Task Workflow saves both, but a new phase does not inherit the preceding transcript. It starts from a small set of named files and reads more only when the work calls for it.

## Separate requirements from working knowledge

Consider the CSV export task: keep the header when no rows match and leave non-empty output unchanged. That belongs in `spec.md`, the normative requirements source. Finding that the project has separate download and background export paths belongs in `context.md`: it helps the next session do the work, but is not a requirement to keep those paths separate. `context.md` is also the task entry point and an index to durable notes. Keep evidence and rationale in linked topical notes when they are useful but too detailed for the entry point.

Before leaving Research, the extension checks agreed requirements and technical decisions against the discussion and the existing artifacts. It adds missing requirements to `spec.md` and missing contextual knowledge to `context.md`, preserving existing text, multiline code, and links. It does not edit supporting notes or write duplicate statements; when neither file needs an addition, no handoff write is needed. If validation or saving fails, Research stays active. These are individual writes, not a two-file transaction: on retry, the extension reassesses both artifacts, including any successful partial write.

`roadmap.md` turns the requirements into an ordered plan. Top-level steps must be numbered consecutively from 1; a short bold title with a dash explanation is preferred, and ordinary numbered Markdown steps also work. A `step-N.md` in planned mode records the agreed design and checks for one item; it is not a progress log. Guided mode instead works from the approved roadmap item. A separate `step-result-N.md`, when useful, preserves what later work should know: for example, that both export paths now rely on the same header writer and that their row serialization remains distinct.

```mermaid
flowchart LR
    R[Research discussion] -->|Agreed outcomes| S[spec.md]
    R -->|Verified facts and decisions| X[context.md]
    X -->|Links when relevant| N[Supporting notes]
    S --> P[roadmap.md]
    X --> P
    P -->|One planned item| D[step-N.md]
    P -->|One guided item| I[Implementation]
    D --> I
    I -->|Reusable knowledge| K[step-result-N.md]
    K -->|Descriptive link| X
    I -->|Changes from baseline| F[implementation-N.diff]
    F --> V[Review report]
    V -->|Open findings| I
```

The upper paths carry facts, commitments, and plans into new sessions. The lower loop carries evidence about a particular implementation round. Treating a review report as durable context would make future work depend on findings that may have changed or on a file that will be removed.

## Read by relevance; write for the next reader

Ordinary phase turns, including turns in a reopened Complete task, receive the current task entry point. Research maintains the specification; Roadmap and later roadmap-driven phases are instructed to follow it. Review Intake starts instead from a user-selected scope and its preview; Commit drafting has its own narrowed input. The extension supplies paths and identifies direct inputs such as the current step design or review diff; it does not inject the entire contents or the preceding transcript. Use the current `context.md` path from state over one in an old kickoff. Reuse a current copy already read in the same phase, but read it again on phase or mode entry, if it may have changed, or when a resume needs fresh context. Read linked notes and earlier step results only when relevant. Automated Review reads the current step result if it exists; Manual Review reads it when useful. Commit-message drafting is narrower: it uses the reviewed commit diff and implementation summary, not the task notes.

Save reusable knowledge when you learn it, whether during implementation, repair, review, or an interactive Commit discussion. Some steps finish without another turn in Commit. Extend an existing result without replacing unrelated knowledge. Explain when the finding applies and why it matters rather than copying a test log, temporary diff, or status history. Add a descriptive link in `context.md` when you create a durable artifact, and update task-wide facts there when they change.

Standard artifacts use English prose and headings; the agent discusses the work in your language. Custom artifacts may retain the user's language. This is a generation rule, not content classification. Exact code, identifiers, paths, and diff excerpts are preserved. Existing non-English prose in a standard artifact is rewritten when next updated or finalized under that guidance, not when the task is loaded.

## Storage and retention

New tasks use project-local storage:

```text
.agents/task-workflow/
├── config.json                        # Optional project settings
└── <task-id>/
    ├── config.json                    # Optional task settings
    ├── state.json                     # Progress and saved session references
    ├── sessions/
    ├── baselines/
    ├── manual-review-history/         # If archived
    └── context/
        ├── context.md
        ├── spec.md
        ├── roadmap.md
        ├── step-N.md                  # Approved design, planned mode
        ├── step-result-N.md           # Optional reusable knowledge handoff
        ├── step-evidence-N.md          # Durable implementation/review receipt
        ├── review-N-round-M.md        # Active-step report
        └── implementation-N.diff      # Active-step diff
```

The context directory can also contain supporting notes, saved roadmap drafts, or a Review Intake preview (`review-original.diff` or `review-files.md`). Completing a step removes its temporary implementation diff and automated review reports and releases its baseline. Completing the final step removes the baseline directory. Saved sessions, designs, reusable handoffs, and implementation evidence receipts remain. [Manual Review history](verification.md#manual-review-is-deliberation-not-a-new-snapshot) is stored outside the context directory and is removed with the task.

The extension recognizes historical tasks under `.agents/projects/<task-id>/`; project settings still live in `.agents/task-workflow/config.json`. The shared index is under `~/.pi/agent/task-workflow-index/` (or under `PI_CODING_AGENT_DIR`). It points discovery to known roots; it doesn't represent a recursive scan of the disk. These directories hold local task data; exclude them with `.gitignore` if appropriate. See [Commands](commands.md#deletion-and-index-recovery) for what can be listed, moved, or deleted.

## Editing artifact files

`task_write_artifact` selects the path for standard kinds `context`, `spec`, `roadmap`, `step`, `step-result`, `step-evidence`, and `review`, using the relevant step or round where applicable. For custom artifacts, specify a Markdown basename that does not collide with standard names. Every call specifies an operation:

| Operation | Contract |
| --- | --- |
| `create` | Write a new file; fail if the target already exists. |
| `append` | Add content to an existing file. |
| `replace_text` | Replace one unique, exact, partial `oldText` match in an existing file. Reject missing, ambiguous, or whole-file matches. |
| `replace` | Replace the entire content of an existing file. |

`oldText` is accepted only for `replace_text`. Writes are atomic at the file level, are confined to task Markdown files, and reject symlinks and non-regular files. The fixed context directory and its ancestors must be real directories. The tool cannot target project code, `state.json`, implementation diffs, or saved sessions. `step-evidence-N.md` is a compact, durable record from Review; it is separate from optional `step-result-N.md`, which carries reusable knowledge. Its availability is separate from permission to edit project code; see [Architecture](architecture.md#tools-are-a-phase-policy-not-a-sandbox).
