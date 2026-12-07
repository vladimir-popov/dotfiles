# Context Inspector

A read-only Pi extension that estimates logical context and observes provider request attempts.
It does not save request or context text in its statistics, and does not measure transport
payload size.

## Quick start

1. Start Pi (or run `/reload` if you just installed or updated the extension).
2. Send a prompt and let Pi run. Context Inspector collects observations automatically; there is
   no start command, and inspecting the results does not send a model request.
3. Run **`/context sources`** to see what fills the context and where it grew. Type `/context `
   and press **Tab** to complete a view; `/context help` explains the output inside Pi.

## Commands

| Command                           | What it shows                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| `/context` or `/context overview` | Call counts and peak size, observed provider attempts, and saved session totals.    |
| `/context sources`                | Sources ranked by average size, peak, and up to five large increases.                |
| `/context history`                | Individual provider attempts observed since opening or reloading the session.        |
| `/context help`                   | Command guide and measurement limits.                                               |
| `/task statistic`                 | The task-wide report by phase, if `task-workflow` is loaded and a task is attached.   |

### Reading the reports

- **Overview:** the current runtime starts when you open or reload the session. Saved totals
  already include observations from this runtime that have been written to disk. Do not add the
  two sections together. A logical call is a context observation before provider serialization;
  provider attempts are counted separately. Summed context over attempts includes repeated context
  and is not the size of the current context or an actual usage total.
- **Sources:** bars rank sources by their share of the total estimated context across observed
  logical calls; a full bar is 100%. The percentages are rounded. `tool-result:read: ~2000
  tokens/call` means `read` results occupied an estimated 2,000 tokens per observed call on
  average, including calls without `read` results.
  `Peak` is the largest single observed context. `Call 12: +4,000 tokens (tool-result:read +3,500)`
  means the estimate increased by 4,000 from the previous comparable call, with `read` results
  contributing a positive change of 3,500. Only the largest positive source changes are listed;
  they may not add up to the net increase. Calls are not compared across branch switches, reloads,
  or resumes. The view uses the saved breakdown when available and current observations otherwise.
- **Knowledge base:** a separate source for successful `read` results from files under
  `~/.pi/agent/knowledge/`. This includes direct reads and unique, non-overlapping exact
  copies returned in `codemode` output (for example, `text(await tools.read({ path }))`). Each
  observed context includes the matching contribution once per result, not also under the
  original tool. Transformed, truncated-away, ambiguous, and omitted text is not attributed.
  Reads through `bash` and older observations are not reclassified. Nested read text is held
  temporarily in bounded memory for matching; paths, text, IDs, and fingerprints are not saved
  in aggregate snapshots.
- **History:** each row shows the attempt number, UTC timestamp, selected model, context estimate,
  and status. The selected model can be a virtual model such as `router/auto`, not the physical
  model that handled the request. `Outcome unknown` is shown from the start: the extension cannot
  reliably link the attempt to a response. Aggregate snapshots do not restore history rows.

## Measurements and limits

- Logical-context counts estimate the transcript visible to the extension before provider
  serialization. Named Pi sections distinguish project instructions, the skill catalog, and
  task-workflow instructions. Opaque system text is not split by guessing its origin. Tool results
  are grouped by tool name when available. Estimates are rounded per component.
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

## Aggregate storage

Aggregate-only snapshots are stored at `~/.pi/agent/context-inspector/<session-id>.json`, keyed by
immutable session ID. In-memory sessions (`--no-session`) do not read or write snapshots.
Schema 3 adds a `breakdown` with a logical-call count, source token sums,
peak size, and up to five positive changes with source deltas and call ordinals. It retains the
older attempt totals and provider-usage fields. No request or context text, paths, or tool arguments
are saved. On resume, compatible saved totals are combined with new observations. Schemas 1 and 2
retain their totals but are not retroactively given a source breakdown. Unrecognized, malformed,
or unreadable existing files are preserved and saving is skipped. Writers take a per-session
lock, merge only unsaved observations into the latest snapshot, and publish it by atomic rename.
Persistence errors are reported without failing agent hooks.

An abrupt process exit may leave an empty `<session-id>.json.lock` directory. If saves keep
failing, stop all Pi instances using that session before removing the leftover lock directory.
Snapshot cleanup is also manual: stop Pi, then remove the relevant JSON files from
`~/.pi/agent/context-inspector/`.
