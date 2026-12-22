# pi-context-refactor

Refocus a Pi conversation at a boundary you choose. `/refactor-context` prepares a replacement, asks about consequential ambiguities, and lets you review the full result. Accepting it switches to a native summary branch **in the same session**. Pi does not delete the old branch or start another coding turn.

## Install and use

Verified against **Pi 1.10.0**. No additional runtime packages or other extensions are required. The initial release supports the interactive terminal, not RPC, JSON, or print mode.

```sh
mkdir -p "$HOME/.pi/agent/extensions"
ln -s "$HOME/Projects/pi-context-compaction" "$HOME/.pi/agent/extensions/pi-context-compaction"
```

Adjust the source path if you cloned elsewhere. Launch Pi or run `/reload` in an existing session. Wait until the primary agent is idle, then run one of:

```text
/refactor-context
/refactor-context Preserve the public API constraints and the decisions about repository errors.
```

The terminal shows a cancellable loader while the refactoring model works. If it asks a question, pick an alternative, enter a free-form answer, leave the question unresolved, or cancel. Scroll through the complete proposal with the arrow keys or Page Up/Down, press **A** to accept and apply, **R** to request a revision, or **Esc** to cancel. Acceptance is the only path that switches branches. Use `/tree` to inspect the original branch and the new summary. Continue with an explicit new request; the summary is not permission to resume work.

### Model selection

By default, the refactoring model is the current Pi model, with its existing provider and credentials. To select a different model registered with Pi, set `PI_CONTEXT_REFACTOR_MODEL` to its full `provider/model-id` **before starting Pi**:

```sh
PI_CONTEXT_REFACTOR_MODEL='anthropic/<model-id>' pi
```

Replace `<model-id>` with a model listed by Pi; the override does not change the coding model. The command sends the filtered conversation and any retrieved details to the selected provider. Only the approved summary is recorded in the primary session; clarification and model requests are separate from the coding interaction. Ordinary Pi compaction settings and hooks are not changed.

### Recover omitted information

The coding model has two read-only tools: `context_search_history` finds literal matches and returns entry IDs and excerpts; `context_read_history` reads bounded portions by ID, using the returned `nextOffset` for paging. Retrieval follows the active ancestry and the specific original paths linked by this extension's refactorings. It does not search unrelated branches or automatically restore history. The isolated model gets the same retrieval capabilities and a dedicated clarification tool, but no coding tools.

## What changes and what doesn't

Pi stores the approved text as a native `branch_summary` via its public tree navigation API. The summary becomes the active conversational context, with no retained original conversation prefix. The session ID, file, and historical entries remain. Reopening the session reconstructs the new projection from disk. Pi controls system prompts and tools as usual; **branch-local** settings or third-party state need not be inherited on a new branch. No Task Workflow integration is included.

- The modal UI prevents normal keyboard input during review. Pi has no public global session lock. If the session changes before applying, the command refuses to apply the proposal. If another extension adds an entry inside the navigation hook window, the original is preserved and the command warns that it was not summarized. A subsequent refactor includes references to those entries. Independent Pi processes writing the same session are not supported; extensions that veto or replace `session_before_tree` results can interfere. If the approved summary is not installed, inspect `/tree` rather than assuming the operation succeeded.
- Images are represented by metadata, not reconstructed. Hidden thinking, system entries, and opaque extension state are not supplied as historical text. Important image-only requirements should be restated in text before refactoring.
- If the active conversation has no safe, reachable branch point with a non-conversational prefix, the command stops without switching. Some branches previously created with ordinary `/tree` summaries can be in this category.
- Projection and model usage are different measurements. Projection size is in UTF-8 bytes; before/after conversational tokens are estimates; provider usage is reported separately. Budget checks use conservative estimates on each request; a provider can still reject a request or truncate output. The command stops on these failures and does not silently drop requirements.
- This is lossy semantic rewriting. Review non-negotiable constraints and open questions before acceptance, especially before repeated rewrites.

## Verify and evaluate

Run `bash tests/run.sh` with Node.js and Pi 1.10.0 installed. Set `PI_NODE_MODULES` to the absolute path of a different installation's `node_modules` if needed. The suite uses synthetic data, fake provider responses and temporary sessions; it does not use credentials or make provider calls. It verifies projection and retrieval, interaction failures, persisted branch replacement, repeated refactoring, a concurrent append, and the ordinary compaction path.

For a live smoke test, use a disposable project: state an exact API requirement and an autonomy limit, have the agent read a file, then invoke `/refactor-context`. Cancel the first proposal, accept the second, and exit and reopen Pi. Confirm the summary is active, the original remains accessible through `/tree`, and the next model response follows your new request rather than resuming previous work.

For a quality comparison, start three copies of a disposable chat and worktree from the same state. Seed an early API requirement, a rejected design, a superseded proposal, an ambiguity about scope, and a unique fact in a long tool result. Compare no compaction, ordinary `/compact`, and interactive refactoring with the same coding model. Ask each to recover the unique fact and explain the next change without editing. Then give each the same bounded implementation request. Record constraint and decision fidelity, unsolicited changes, recovery and repeated exploration, test outcomes, and provider usage. Repeat after another refactor to look for cumulative loss. No live quality comparison has been measured yet.
EOF