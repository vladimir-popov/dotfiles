# Task Workflow

Task Workflow is a [Pi](https://pi.dev/) extension for coding tasks that need more than a single exchange with an agent. It gives research, planning, implementation, and review their own places to happen, and makes the decisions that connect them visible.

![A small waterfall flowing into a river past stepping stones](assets/task-workflow-architecture.png)

## From a conversation to a task

An agent works best when its attention stays on the current task. In one long conversation, investigation, planning, implementation, and review keep accumulating in the same context; as it grows, earlier discussion can compete with the current work and make it harder to stay focused. Task Workflow gives each phase its own session and uses artifacts to carry forward what matters—such as agreed requirements, an approved design, or the implementation diff—without bringing the previous phase’s discussion along.

In an ordinary coding-agent session, you can investigate a problem, agree on a design, change the code, and review the result without leaving the conversation. For a small change, that is often enough. A longer task asks more of the transcript: it has to preserve what you agreed to, distinguish that agreement from discarded ideas, and give the reviewer a clear account of what actually changed.

Suppose a project has a CSV export that drops its header when a filter matches no rows. The request sounds small: make empty exports usable. But the investigation might reveal two export paths, and the discussion might settle a condition that wasn't in the original request: keep non-empty exports unchanged. In Task Workflow, the accepted requirement has a place separate from the investigation that uncovered it. The roadmap organizes the work, and the implementation session gets the current scope and access to the relevant artifacts rather than the entire Research conversation.

A new Review session can then compare the code and diff against the agreed result. If it finds that one path still drops the header, the finding goes back to the implementation session that did the work. The point is not to eliminate discussion or judgment. It is to make it easier to tell which parts of the discussion became commitments, which changes were checked, and what still needs a decision.

## Choose how to work

Choose a strategy for each roadmap step. **Planned** delegates the implementation after you approve a design and requires your explicit acceptance after independent Review. **Guided** opens Implementation without starting a model turn: give Pi one edit instruction at a time and start Review yourself. A clear guided Review goes straight to Commit. New steps use planned unless you explicitly select guided. Run `/task mode` to see whether you can [switch the active step](docs/workflow.md#switch-the-strategy-without-restarting-the-step) and what would change.

## Start a task

For a local checkout, install the dependencies with `npm ci` in the extension directory. Start Pi in your Git project with the extension loaded (`/task about` shows its built-in reference), and run:

```text
/task new export-header
```

In the terminal UI, choose the current branch or create one for the task, then choose a fresh Research session. If your branch already names the task, use `/task new` to take the ID from that branch instead. See [Commands](docs/commands.md#create-or-open-a-task) for starting in a folder without a repository. Describe the outcome in a normal message: “Keep the column headers when a filtered CSV export has no rows. Preserve the output for exports with rows.” Pi can now investigate without beginning implementation. Answer material questions in the conversation. Once the discussion is settled, use `/task next` to move toward Roadmap, or `/task accept` if a specific proposal is waiting for your approval.

The phase indicator shows where you are; `/task status` gives more detail and `/task help` explains what input is needed when progress stops. If you leave Pi, `/task export-header` reopens the saved task session. To continue work explicitly paused by an interruption, use `/task resume`.

## Read further

[Workflow](docs/workflow.md) follows the export task through each phase. [Phase reference](docs/phase-reference.md) explains what the extension sends to the model, what it asks the model to read, and when it starts a turn. [Tasks and artifacts](docs/tasks-and-artifacts.md) follows the knowledge that survives each session switch; [Verification](docs/verification.md) follows the changes from the initial baseline to the point where a step can close.

For a specific answer, see [Commands](docs/commands.md) or [Configuration](docs/configuration.md). [Architecture](docs/architecture.md) explains how the extension coordinates Pi sessions, state, and tool access. Release history is in the [changelog](CHANGELOG.md).
