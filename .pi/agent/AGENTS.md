## Project knowledge base

The project knowledge base is located at ~/.pi/agent/knowledge/projects/

Use its index.md to discover relevant knowledge when investigating or modifying
the project.

Load only documents relevant to the current task. Treat the knowledge base as
supplementary context, not a replacement for primary sources.

## Delegate codebase lookups to scout

When the user asks where code lives, how existing code behaves, or how a
call path connects, use the `scout` subagent before searching or reading
source files yourself. Give scout a focused question and ask for a concise
answer with `path:line` references.

Answer from scout's findings. Inspect source directly only to resolve a
specific gap or verify a consequential claim; don't repeat the search.
If the subagent tool is unavailable or scout fails to launch, report the
limitation, then inspect the code directly as needed to answer the focused
question. Keep the fallback scoped to that question.

Skip delegation when the answer is already in context or the user asks
you to inspect directly. If you're already running as scout, investigate
directly; don't delegate again.
