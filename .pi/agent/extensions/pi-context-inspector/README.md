# Context Inspector

A read-only Pi extension that estimates logical context and observes provider request attempts.
It does not retain request or context text, and it does not measure transport payload size.

## Measurements and limits

- Logical-context token counts use a heuristic estimate of messages visible to the extension.
- Provider-reported input, output, and cache usage are separate metrics. Missing fields mean
  unreported, not zero.
- Provider request hooks may expose only a delta when continuing an existing response or thread.
  The extension does not estimate serialized wire size.
- Public response and assistant-message events do not provide a stable link to each observed
  request attempt. Outcomes and usage are therefore not attached to individual attempts based on
  event order; unresolved outcomes remain unknown.
- Compaction changes subsequent logical context. A summary is not treated as the original prompt,
  and historical measurements unavailable to the extension are not reconstructed on resume.
- Branch-specific observations are session observations, not a reconstruction of an entire branch
  timeline. Model identity is retained in in-memory history; aggregate totals do not combine usage
  by model.

Use `/context`, `/context sources`, and `/context history` to inspect current-session diagnostics.

## Aggregate storage

Aggregate-only snapshots are stored at `~/.pi/agent/context-inspector/<session-id>.json`, keyed by
immutable session ID. Snapshots contain counts, estimated-context totals, and reported-usage sums;
they contain no request or context text. On resume, compatible existing totals are combined with
new observations. Schema 1 snapshots are normalized to schema 2. Newer, unrecognized, malformed,
or unreadable existing files are preserved and saving is skipped rather than risking historical
data loss. Writes
use a temporary file followed by rename. Persistence errors are reported without failing agent
hooks.

Cleanup is manual: stop Pi, then remove the relevant session JSON file(s) from
`~/.pi/agent/context-inspector/`. There is no automatic retention or cleanup UI.
