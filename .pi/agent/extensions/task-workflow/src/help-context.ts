/** Minimal session-entry shape used to construct a bounded contextual-help excerpt. */
export type HelpSessionEntry = {
  type: string;
  customType?: string;
  content?: unknown;
  message?: {
    role?: string;
    content?: unknown;
  };
};

type FormattedEntry = {
  role: string;
  text: string;
  tool: boolean;
  pinned: boolean;
};

const EXCLUDED_NOTICES = new Set([
  "task-workflow-transition-error", // Passed separately as structured help context.
  "task-workflow-kickoff",
  "task-workflow-repair",
  "task-workflow-stale-review",
  "task-workflow-approved-redesign",
  "task-workflow-research-resume",
]);

const RELEVANT_TOOL_LINE =
  /warning|error|failed|question|decision|next|phase|task|need|action/i;

function textContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const item = part as { type?: string; text?: string; name?: string };
      if (item.type === "text") return item.text ?? "";
      if (item.type === "toolCall")
        return `[tool call: ${item.name ?? "unknown"}]`;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function formatEntry(entry: HelpSessionEntry): FormattedEntry | undefined {
  if (entry.type === "custom_message") {
    if (EXCLUDED_NOTICES.has(entry.customType ?? "")) return undefined;
    const text = textContent(entry.content);
    return {
      role: "workflow notice",
      text,
      tool: false,
      pinned: /warning|error|failed|could not/i.test(text),
    };
  }
  if (entry.type !== "message" || !entry.message) return undefined;
  const role = entry.message.role ?? "unknown";
  if (role === "custom" || role === "system") return undefined;
  const text = textContent(entry.message.content);
  return {
    role,
    text,
    tool: role === "toolResult",
    pinned: /warning|error|failed|could not/i.test(text),
  };
}

function excerptToolResult(text: string, limit = 3200): string {
  if (text.length <= limit) return text;
  const head = text.slice(0, Math.floor(limit * 0.55));
  const relevant = text
    .split(/\r?\n/)
    .filter((line) => RELEVANT_TOOL_LINE.test(line))
    .join("\n");
  const tail = relevant.slice(-Math.ceil(limit * 0.45));
  return `${head}\n[…older tool output omitted…]\n${tail}`;
}

/**
 * Bound the excerpt from the initiating user turn through branch end. Prefer pinned events,
 * dropping the oldest after the initiating turn if they cannot all fit.
 */
export function buildHelpContext(
  branch: HelpSessionEntry[],
  maxChars = 16_000,
): string {
  if (!Number.isInteger(maxChars) || maxChars < 64)
    throw new Error("maxChars must be an integer of at least 64");
  const formatted = branch.map(formatEntry);
  const latestAssistant = formatted.findLastIndex(
    (item) => item?.role === "assistant",
  );
  let anchor = -1;
  if (latestAssistant >= 0) {
    for (let i = latestAssistant - 1; i >= 0; i--) {
      if (formatted[i]?.role === "user") {
        anchor = i;
        break;
      }
    }
  }
  if (anchor < 0)
    anchor = formatted.findLastIndex((item) => item?.role === "user");
  if (anchor < 0) anchor = Math.max(0, formatted.length - 1);

  const window = formatted
    .slice(anchor)
    .flatMap((entry) => (entry ? [entry] : []));
  if (!window.length) return "";
  window[0].pinned = true;
  if (!window.some((item) => item.pinned)) window.at(-1)!.pinned = true;
  for (const item of window) {
    if (item.tool) item.text = excerptToolResult(item.text);
  }

  const render = () =>
    window
      .filter((item) => item.text.trim())
      .map((item) => `${item.role}: ${item.text}`)
      .join("\n\n");

  while (render().length > maxChars) {
    const candidate = window.find(
      (item) => item.tool && !item.pinned && item.text.length > 240,
    );
    if (!candidate) break;
    const excess = render().length - maxChars;
    const reduced = Math.max(240, candidate.text.length - excess - 32);
    candidate.text = excerptToolResult(
      candidate.text.slice(0, reduced),
      reduced,
    );
  }

  while (render().length > maxChars) {
    const candidate = window.findIndex((item) => !item.pinned);
    if (candidate < 0) break;
    window.splice(candidate, 1);
  }

  if (render().length > maxChars) {
    const pinned = window.filter((item) => item.text.trim());
    // Account for the role, colon and space, separator, and at least one body character.
    let minimum = pinned.reduce(
      (size, item) => size + item.role.length + 5,
      -2,
    );
    let keepFrom = 1;
    while (minimum > maxChars && keepFrom < pinned.length) {
      minimum -= pinned[keepFrom++].role.length + 5;
    }
    pinned.splice(1, keepFrom - 1);
    const budget = Math.max(
      1,
      1 + Math.floor((maxChars - minimum) / pinned.length),
    );
    for (const item of pinned) {
      if (item.text.length <= budget) continue;
      const head = Math.floor((budget - 1) / 2);
      const tail = budget - 1 - head;
      item.text = `${item.text.slice(0, head)}…${tail ? item.text.slice(-tail) : ""}`;
    }
    return pinned
      .map((item) => `${item.role}: ${item.text}`)
      .join("\n\n")
      .slice(0, maxChars);
  }
  return render();
}
