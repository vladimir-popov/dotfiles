/** Deterministic, branch-scoped access to Pi's active projection and original entries. */
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { SessionEntry, SessionProjection } from "@earendil-works/pi-coding-agent";

/** Identifies native branch summaries created by this extension. */
export const REFACTOR_KIND = "pi-context-refactor/v1";

/** The read-only subset of Pi's session manager needed by history and commit checks. */
export interface HistorySource {
  getBranch(fromId?: string): SessionEntry[];
  getEntry(id: string): SessionEntry | undefined;
  getEntries(): SessionEntry[];
  buildSessionProjection(): SessionProjection;
}

/** A single attributed historical record, not a native provider message. */
interface RecordData {
  id: string;
  parentId: string | null;
  role: string;
  timestamp: string;
  [key: string]: unknown;
}

/** One API-neutral description of a tool call. */
interface Call {
  id: string;
  name: string;
  arguments: unknown;
}

/** Returns true for a branch summary marked by this extension, not an ordinary tree summary.
 * @param entry Session entry to check.
 * @returns Whether this entry can link to refactored history.
 */
export function isRefactorSummary(entry: SessionEntry | undefined): entry is Extract<SessionEntry, { type: "branch_summary" }> {
  return entry?.type === "branch_summary" && entry.fromHook === true &&
    typeof entry.details === "object" && entry.details !== null &&
    "kind" in entry.details && entry.details.kind === REFACTOR_KIND;
}

/** Text and metadata for text/image content without copying image data. */
interface ContentInfo {
  text?: string | string[];
  omittedImages?: { mimeType: unknown; encodedChars?: number }[];
}

function contentInfo(content: unknown): ContentInfo {
  if (typeof content === "string") return { text: content };
  if (!Array.isArray(content)) return {};
  const text = content.flatMap(block => block?.type === "text" && typeof block.text === "string" ? [block.text] : []);
  const images = content.flatMap(block => block?.type === "image" ? [{
    mimeType: block.mimeType,
    encodedChars: typeof block.data === "string" ? block.data.length : undefined,
  }] : []);
  return { ...(text.length ? { text } : {}), ...(images.length ? { omittedImages: images } : {}) };
}

function rememberCalls(message: AgentMessage, calls: Map<string, Call>): Call[] {
  if (message.role !== "assistant" || !Array.isArray(message.content)) return [];
  return message.content.flatMap(block => {
    if (block?.type !== "toolCall") return [];
    const call = { id: block.id, name: block.name, arguments: block.arguments };
    calls.set(call.id, call);
    return [call];
  });
}

function describe(entry: SessionEntry, message: AgentMessage, calls: Map<string, Call>, raw: boolean): RecordData | undefined {
  const base = { id: entry.id, parentId: entry.parentId, timestamp: entry.timestamp };
  switch (message.role) {
    case "user":
      return { ...base, role: "user", ...contentInfo(message.content) };
    case "assistant": {
      const toolCalls = rememberCalls(message, calls);
      const text = contentInfo(message.content);
      return Object.keys(text).length || toolCalls.length
        ? { ...base, role: "assistant", ...text, ...(toolCalls.length ? { toolCalls } : {}) }
        : undefined;
    }
    case "toolResult": {
      const info = contentInfo(message.content);
      const chars = typeof info.text === "string" ? info.text.length : info.text?.reduce((n, t) => n + t.length, 0) ?? 0;
      return {
        ...base, role: "toolResult", toolCallId: message.toolCallId, toolName: message.toolName,
        arguments: calls.get(message.toolCallId)?.arguments, isError: message.isError,
        status: message.isError ? "error" : "success", outputChars: chars,
        ...(raw ? { ...info, details: message.details } : { contentOmitted: "Use read_history", omittedImages: info.omittedImages }),
      };
    }
    case "custom":
      return { ...base, role: "extension", customType: message.customType, ...contentInfo(message.content) };
    case "compactionSummary":
    case "branchSummary":
      return { ...base, role: message.role, text: message.summary,
        ...(entry.type === "branch_summary" ? { fromId: entry.fromId } : {}) };
    case "bashExecution":
      if (!raw && message.excludeFromContext) return undefined;
      return { ...base, role: "shellTranscript", command: message.command, exitCode: message.exitCode,
        cancelled: message.cancelled, truncated: message.truncated, outputChars: message.output?.length ?? 0,
        ...(raw ? { text: message.output } : { contentOmitted: "Use read_history" }) };
    default:
      return undefined; // System state is managed by Pi, not refactored.
  }
}

/** Captures the active projection and only the raw paths explicitly linked by earlier refactorings.
 * @param source Read-only session view at the current leaf.
 * @returns An immutable-in-use view shared by the isolated interaction and read-only tools.
 */
export function captureHistory(source: HistorySource) {
  const active = source.buildSessionProjection();
  const branch = source.getBranch();
  const pending = [branch];
  const seenLeaves = new Set(branch.length ? [branch[branch.length - 1].id] : []);
  const included = new Set<string>();
  // Mark linked paths before visiting them; never follow ordinary branch summaries or arbitrary IDs.
  for (let i = 0; i < pending.length; i++) {
    for (const entry of pending[i]) {
      included.add(entry.id);
      if (!isRefactorSummary(entry) || seenLeaves.has(entry.fromId) || !source.getEntry(entry.fromId)) continue;
      seenLeaves.add(entry.fromId);
      pending.push(source.getBranch(entry.fromId));
    }
  }
  // Native entry order breaks timestamp ties and survives a wall-clock adjustment.
  const entries = new Map(source.getEntries().filter(entry => included.has(entry.id)).map(entry => [entry.id, entry]));
  const calls = new Map<string, Call>();
  const resultCalls = new Map<string, Call>();
  for (const entry of entries.values()) {
    if (entry.type !== "message") continue;
    const message = entry.message;
    rememberCalls(message, calls);
    if (message.role === "toolResult") {
      const call = calls.get(message.toolCallId);
      if (call) resultCalls.set(entry.id, call);
    }
  }
  const original = (entry: SessionEntry): RecordData | undefined => {
    const base = { id: entry.id, parentId: entry.parentId, timestamp: entry.timestamp };
    if (entry.type === "message") {
      const call = resultCalls.get(entry.id);
      return describe(entry, entry.message, call ? new Map([[call.id, call]]) : new Map(), true);
    }
    if (entry.type === "branch_summary" || entry.type === "compaction") {
      return { ...base, role: entry.type, text: entry.summary,
        ...(entry.type === "branch_summary" ? { fromId: entry.fromId } : { firstKeptEntryId: entry.firstKeptEntryId }) };
    }
    if (entry.type === "custom_message") return { ...base, role: "extension", customType: entry.customType, ...contentInfo(entry.content) };
    return undefined; // Don't expose opaque extension state, system instructions, or edit metadata.
  };
  const activeCalls = new Map<string, Call>();
  const projected = active.entries.flatMap(({ sourceEntry, messages }) => messages.flatMap(message => {
    const call = resultCalls.get(sourceEntry.id);
    if (call && !activeCalls.has(call.id)) activeCalls.set(call.id, call);
    const data = describe(sourceEntry, message, activeCalls, false);
    if (data && isRefactorSummary(sourceEntry) && typeof sourceEntry.details === "object" && sourceEntry.details !== null &&
        "approvedSource" in sourceEntry.details && typeof sourceEntry.details.approvedSource === "string" &&
        sourceEntry.fromId !== sourceEntry.details.approvedSource) {
      const approved = new Set(source.getBranch(sourceEntry.details.approvedSource).map(entry => entry.id));
      const lateEntries = source.getBranch(sourceEntry.fromId).filter(entry => !approved.has(entry.id) && original(entry));
      data.unreviewedHistory = lateEntries.map(entry => ({ id: entry.id, type: entry.type }));
    }
    return data ? [data] : [];
  }));
  // Navigating to a user/custom message selects its parent. Require its entire prefix to be non-conversational.
  let anchor: string | undefined;
  for (const path of pending) {
    for (const entry of path) {
      if (entry.type === "custom_message" || (entry.type === "message" && entry.message.role === "user")) anchor = entry.id;
      if (entry.type === "branch_summary" || entry.type === "compaction" || entry.type === "custom_message" ||
          (entry.type === "message" && entry.message.role !== "system")) break;
    }
    if (anchor) break;
  }
  return {
    anchor,
    activeMessages: active.messages.filter(m => m.role !== "system"),
    projection: projected,
    /** Read bounded slices of pretty-printed historical records using UTF-16 offsets. */
    read(ids: string[], offset = 0, chars = 3000) {
      const start = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(offset) || 0));
      const length = Math.max(1, Math.min(4000, Math.trunc(chars) || 3000));
      return ids.slice(0, 4).map(id => {
        const entry = entries.get(id);
        const record = entry && original(entry);
        if (!record) return { id, error: "Entry unavailable in accessible conversational history" };
        const data = JSON.stringify(record, null, 2);
        const text = data.slice(start, start + length);
        return { id, role: record.role, offset: start, totalChars: data.length, text,
          nextOffset: start + text.length < data.length ? start + text.length : null };
      });
    },
    /** Find the first literal match per record, in historical order, with bounded excerpts. */
    search(query: string, limit = 8) {
      if (!query.trim() || query.length > 200) return [];
      const matches: { id: string; role: string; excerpt: string }[] = [];
      const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      for (const entry of entries.values()) {
        const record = original(entry);
        if (!record) continue;
        const text = Array.isArray(record.text) ? record.text.join("\n") : typeof record.text === "string" ? record.text : "";
        const searchable = text.search(pattern) >= 0 ? text : JSON.stringify({ ...record, text: undefined }, null, 2);
        const index = searchable.search(pattern);
        if (index < 0) continue;
        matches.push({ id: entry.id, role: record.role, excerpt: searchable.slice(Math.max(0, index - 80), index + query.length + 120) });
        if (matches.length >= Math.max(1, Math.min(12, Math.trunc(limit) || 8))) break;
      }
      return matches;
    },
  };
}

/** A provenance-preserving snapshot with bounded retrieval. */
export type History = ReturnType<typeof captureHistory>;
