# Pi Context Refactoring

**Rewrite the active conversational context without deleting the original conversation.**

`/refactor-context` lets a separate model reconstruct the *useful state* of a long Pi session: requirements, decisions, rationale, implementation progress, rejected approaches, and unresolved questions. You review the entire replacement before it becomes active. The original conversation remains in the same session and is still searchable.

> Unlike automatic compaction, this is an explicit, reviewable context boundary. It does **not** continue the coding task, edit project files, or delete historical messages.

## The idea at a glance

A conversation gets longer, but not every message deserves to stay in the coding model's active context. Tool output, experiments, superseded ideas, and repeated discussion can obscure decisions that still matter.

```mermaid
flowchart LR
    A["Conversation grows<br/>requirements · experiments · tool output"] --> B["/refactor-context"]
    B --> C["Isolated refactoring model<br/>reconstructs useful context"]
    C --> D{"Review full proposal"}
    D -->|Revise| C
    D -->|Cancel| E["Keep original active branch"]
    D -->|Accept| F["Native branch summary<br/>becomes active context"]
    F --> G["Continue with a new request"]
    F -. "read-only recovery" .-> H["Original session history"]
    classDef original fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef new fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef decision fill:#fef3c7,stroke:#d97706,color:#78350f
    class A,H original
    class F,G new
    class D decision
```

## What happens to the message graph?

Pi's session history is append-only and branch-aware. Context refactoring **changes the active path through the tree**, not the history on disk.

### Before: one long active conversation

```mermaid
flowchart TD
    S((Session start)) --> U1["User: initial task"]
    U1 --> A1["Assistant: research"]
    A1 --> T1["Tool results: large logs"]
    T1 --> U2["User: clarification"]
    U2 --> A2["Assistant: alternatives"]
    A2 --> U3["User: final decision"]
    U3 --> A3["Assistant: implementation"]
    A3 --> T2["Tool results: tests"]
    T2 --> U4["User: follow-up"]
    classDef active fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef noise fill:#f1f5f9,stroke:#94a3b8,color:#334155
    class S,U1,U2,U3,U4,A1,A2,A3 active
    class T1,T2 noise
```

All these messages may contribute to the active model context, even when only a fraction of them remains useful.

### After: a new active branch, original messages preserved

```mermaid
flowchart TD
    S((Session start)) --> U1["User: initial task"]
    U1 --> A1["Assistant: research"]
    A1 --> T1["Tool results: large logs"]
    T1 --> U2["User: clarification"]
    U2 --> A2["Assistant: alternatives"]
    A2 --> U3["User: final decision"]
    U3 --> A3["Assistant: implementation"]
    A3 --> T2["Tool results: tests"]
    T2 --> U4["User: follow-up · old leaf"]
    U1 --> R["Approved branch_summary<br/>requirements · decisions · state · open questions"]
    R --> N["Next user request"]
    R -. "source: original leaf" .-> U4
    classDef old fill:#f1f5f9,stroke:#94a3b8,color:#64748b
    classDef active fill:#dcfce7,stroke:#16a34a,color:#14532d,stroke-width:2px
    classDef root fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    class S,U1 root
    class A1,T1,U2,A2,U3,A3,T2,U4 old
    class R,N active
```

The diagram is schematic: Pi inserts a native `branch_summary` through its tree navigation API at an eligible early anchor. The old leaf is recorded as the summary's source; old entries stay on disk. **The active conversational projection uses the approved summary instead of the original conversation prefix.** The session ID and file do not change.

### Repeating the operation

A later refactoring can replace the *current* active context again, while maintaining explicit links to earlier source paths.

```mermaid
flowchart LR
    A["Original messages"] -. "preserved" .-> B["Refactor #1 summary"]
    B --> C["New discussion"]
    C -. "preserved" .-> D["Refactor #2 summary"]
    D --> E["Next discussion"]
    D -. "source traversal" .-> B
    B -. "source traversal" .-> A
    classDef history fill:#f1f5f9,stroke:#94a3b8,color:#64748b
    classDef current fill:#dcfce7,stroke:#16a34a,color:#14532d
    class A,B,C history
    class D,E current
```

History retrieval follows the active branch and the source paths explicitly linked by this extension's own summaries. It does not search arbitrary sibling branches.

## What the refactoring model actually sees

Tool outputs can dominate context. The extension **projects** historical entries into structured records: it retains messages and tool-call metadata while omitting bulky tool-result bodies by default. The model can request bounded extracts if it needs specific evidence.

```mermaid
flowchart TD
    H["Active session projection"] --> P["Structured history records"]
    P --> M["User / assistant text<br/>tool names and arguments<br/>result status and size"]
    P --> O["Tool result bodies omitted<br/>image payloads omitted"]
    M --> L["Isolated refactoring model"]
    L --> Q{"Missing important evidence?"}
    Q -->|Yes| S["search_history<br/>literal match → entry IDs"]
    S --> R["read_history<br/>bounded original records"]
    R --> L
    Q -->|No| D["Propose full replacement"]
    D --> V["User review"]
    classDef muted fill:#f1f5f9,stroke:#94a3b8,color:#334155
    classDef model fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef keep fill:#dcfce7,stroke:#16a34a,color:#14532d
    class P,M,O muted
    class L,S,R model
    class D,V keep
```

This is **selective disclosure, not deletion**: large outputs are absent from the *initial rewrite request*, not necessarily from the original history. Search and read tools are available both to the isolated refactoring model and later to the coding agent.

| In the initial rewrite projection | Available through historical retrieval |
| --- | --- |
| User and assistant text | Original conversational entries |
| Tool call names and arguments | Tool result text and details |
| Tool result status and output size | Shell transcript output |
| Previously approved summaries | Explicitly linked earlier refactoring source paths |
| Image metadata (not image contents) | Textual records, not reconstructed image bytes |

System instructions, hidden thinking and opaque extension state are not reconstructed as historical text. Images are represented by metadata only; restate image-only requirements in text before refactoring.

## Interactive workflow

```mermaid
sequenceDiagram
    actor User
    participant Pi as Main Pi session
    participant R as Isolated refactoring model
    participant H as Read-only history
    User->>Pi: /refactor-context [guidance]
    Pi->>H: Capture stable active projection
    Pi->>R: Send structured filtered records
    opt Missing evidence
        R->>H: search_history / read_history
        H-->>R: Bounded excerpts
    end
    opt Material ambiguity
        R->>User: Ask clarification
        User-->>R: Answer or leave unresolved
    end
    R-->>User: Complete proposed summary
    alt Request revision
        User->>R: Feedback
        R-->>User: Complete revised summary
    else Cancel
        User->>Pi: Cancel
        Note over Pi: Active context unchanged
    else Accept
        User->>Pi: Accept
        Pi->>Pi: Verify session has not changed
        Pi->>Pi: Native tree navigation + branch_summary
        Note over Pi: Same session, new active projection
    end
```

The isolated interaction has history search/read and clarification tools, **not coding tools**. Nothing changes before explicit acceptance. The extension refuses to apply a stale proposal if the session changed during review and checks whether the approved summary was actually installed.

## Install and use

Tested against **Pi 1.10.0**. Requires the interactive terminal (TUI); RPC, JSON and print modes are not supported. No additional runtime packages or other extensions are required.

```sh
mkdir -p "$HOME/.pi/agent/extensions"
ln -s "$HOME/Projects/pi-context-compaction" \
  "$HOME/.pi/agent/extensions/pi-context-compaction"
```

Replace the project path with your checkout location, then start Pi or run `/reload`.

When the primary agent is **idle**, run:

```text
/refactor-context
/refactor-context Preserve the public API constraints and the decisions about repository errors.
```

The second form supplies optional **rewrite guidance**; it is not an instruction to implement changes. The terminal shows a cancellable loader. During review:

| Control | Action |
| --- | --- |
| `↑` / `↓`, `PgUp` / `PgDn` | Scroll the proposal |
| `A` | Accept the complete summary and apply it |
| `R` | Provide feedback and request a full revision |
| `Esc` | Cancel without applying |
| Clarification dialog: number / `E` / `U` | Choose an answer / type one / leave unresolved |

After acceptance, use `/tree` to inspect the new summary and original branch. **Send a new explicit request to continue work**; the summary alone does not authorize implementation.

### Model selection

By default, the extension uses the current Pi model (and its provider credentials). To select another model registered with Pi, set the environment variable **before starting Pi**:

```sh
PI_CONTEXT_REFACTOR_MODEL='anthropic/<model-id>' pi
```

The override affects only the isolated refactoring model, **not** the coding model. Its requests go to the selected provider. Normal Pi compaction settings and hooks are not changed.

## Recover details without restoring the whole conversation

The primary coding agent gets two read-only tools:

- **`context_search_history`** — case-insensitive literal search; returns matching excerpts and stable entry IDs.
- **`context_read_history`** — reads bounded parts of up to four entries by ID; paginate using `nextOffset`.

For example, after a refactor the coding agent can search for the specific test failure or constraint that was not included in the summary, then read the original entry. These tools do **not** paste the entire old conversation back into the active context. They are scoped to active ancestry and linked refactoring source paths, not unrelated branches.

## Guarantees and limitations

| Property | Behavior |
| --- | --- |
| Session identity | Same session ID and session file |
| Original history | Preserved on disk; accessible via `/tree` |
| Active context | Replaced by a native `branch_summary` on a new branch |
| Approval | Full review and explicit accept required |
| Coding | Never started by the refactoring operation |
| History access | Read-only and bounded |
| Image content | Payload omitted; metadata only |
| Unsupported conditions | Cancels or fails without intentionally switching context |
| Automation | No Task Workflow integration; no change to ordinary `/compact` |

This is **lossy semantic rewriting**, not guaranteed lossless compression. Review non-negotiable constraints, rejected approaches, what has been completed, and unresolved questions. Repeated refactoring can accumulate omissions.

A clean early branch anchor is required. Some sessions already reorganized with ordinary `/tree` summaries have no safe reachable point and cannot be refactored. There is no global session lock: competing extensions may alter or veto the native navigation. Concurrent independent Pi processes editing the same session are unsupported. If installation of the summary is uncertain, inspect `/tree`.

Projection bytes, estimated conversational tokens, and provider token usage are **different measurements**. Budget estimates are conservative but not guarantees; the provider may reject oversized input. The command stops rather than silently discarding requirements.

## Verify and evaluate

With Node.js and Pi 1.10.0 installed, run:

```sh
bash tests/run.sh
```

Set `PI_NODE_MODULES` to another installation's absolute `node_modules` path if needed. The test suite uses synthetic sessions and fake model responses, without provider credentials. It covers projection/retrieval, cancellations, persistent branch replacement, repeated refactoring, concurrent append handling, and ordinary compaction.

For a live smoke test, use a **disposable project**: establish an exact API requirement and an autonomy limit, have the agent inspect a file, run `/refactor-context`, cancel once, then accept a fresh proposal. Restart Pi and confirm the summary is active, the old branch remains in `/tree`, and no coding continues until the next user request.

For a quality comparison, try three copies of the same disposable conversation and worktree: **no compaction**, Pi's **`/compact`**, and **`/refactor-context`**. Compare requirement fidelity, retained decisions, ability to retrieve an obscure tool-output fact, scope discipline, test outcomes and model usage. Repeat after another refactor to reveal cumulative loss. No live quality benchmark has yet been reported.
