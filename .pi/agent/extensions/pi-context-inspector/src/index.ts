import { estimateTokens } from "@earendil-works/pi-coding-agent";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type {
  AttemptStatus,
  ContextSourceCategory,
  LogicalContextSummary,
  ProviderAttempt,
} from "./model.ts";

/** Register best-effort, in-memory observation of provider attempts. */
export default function (pi: ExtensionAPI): void {
  const attempts: ProviderAttempt[] = [];
  let sequence = 0;
  let context: LogicalContextSummary = emptyContext();
  let sessionId: string | undefined;
  let persistedBase: ReturnType<typeof aggregate> | undefined;
  let writing = Promise.resolve();

  const persist = (ctx: { sessionManager: { getSessionId(): string | undefined }; ui: { notify(message: string, level: "warning"): void } }) => {
    writing = writing.then(async () => {
      try {
        sessionId ??= ctx.sessionManager.getSessionId();
        if (!sessionId) {
          ctx.ui.notify("Context Inspector: session ID unavailable; statistics were not saved.", "warning");
          return;
        }
        const directory = join(homedir(), ".pi", "agent", "context-inspector");
        const file = join(directory, `${sessionId}.json`);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        let existing: any;
        let fileExists = true;
        try {
          existing = JSON.parse(await readFile(file, "utf8"));
        } catch (error: any) {
          if (error?.code === "ENOENT") {
            fileExists = false;
          } else {
            ctx.ui.notify("Context Inspector: invalid statistics file preserved; save skipped.", "warning");
            return;
          }
        }
        if (fileExists && (!isSupportedAggregate(existing))) {
          ctx.ui.notify("Context Inspector: unsupported statistics schema preserved; save skipped.", "warning");
          return;
        }
        // Load the previous session aggregate once; repeated saves add only new observations.
        if (!persistedBase) persistedBase = normalizeAggregate(existing);
        // Schema 1 had the same aggregate fields; normalize it before writing schema 2.
        const data = { schemaVersion: 2, ...combine(persistedBase, aggregate(attempts)) };
        const temp = `${file}.${process.pid}.tmp`;
        await writeFile(temp, JSON.stringify(data), { mode: 0o600 });
        await rename(temp, file);
      } catch {
        ctx.ui.notify("Context Inspector: statistics could not be saved.", "warning");
      }
    });
  };

  // Every observer is isolated: diagnostics must never alter agent execution.
  pi.on("context_with_system", (event) => {
    try {
      context = summarizeContext(event.messages);
    } catch {
      context = emptyContext();
    }
  });

  pi.on("before_provider_request", (event, ctx) => {
    try {
      const model = ctx.model;
      const attempt: ProviderAttempt = {
        sequence: ++sequence,
        timestamp: Date.now(),
        provider: model?.provider,
        model: model?.id,
        status: "observed",
        logicalContext: context,
        correlation: {},
      };
      attempts.push(attempt);
      void persist(ctx);
      // Intentionally return nothing and never inspect/retain the payload.
    } catch {
      // Observation failures are non-fatal.
    }
  });

  // Response and assistant-message hooks expose no stable attempt identifier.
  // Leave their outcomes and usage unattached rather than correlating by order.
  pi.on("agent_end", (_event, ctx) => {
    try {
      for (const attempt of attempts) {
        if (attempt.status === "observed") attempt.status = "outcome unknown";
      }
      void persist(ctx);
    } catch {
      // Ignore diagnostic bookkeeping failures.
    }
  });

  pi.registerCommand("context", {
    description: "Inspect observed context estimates and provider attempts",
    handler: async (args, ctx) => {
      const view = args.trim() || "overview";
      if (!["overview", "sources", "history"].includes(view)) {
        ctx.ui.notify("Usage: /context [overview|sources|history]", "warning");
        return;
      }
      const lines = ["Context Inspector — read-only diagnostics"];
      if (view === "overview") {
        const totals = aggregate(attempts);
        let persisted: any;
        try {
          const id = ctx.sessionManager.getSessionId();
          if (id) persisted = JSON.parse(await readFile(join(homedir(), ".pi", "agent", "context-inspector", `${id}.json`), "utf8"));
        } catch { /* Missing or invalid snapshots are simply unavailable. */ }
        lines.push("", "Current session — heuristic logical-context estimates (not provider tokenization)");
        lines.push(`Attempts: ${totals.attemptCount}`);
        lines.push(...Object.entries(totals.statusCounts).map(([status, count]) => `${status}: ${count}`));
        lines.push(`Summed estimated logical-context tokens: ${totals.estimatedContextTokens}`);
        lines.push("", "Current session — provider-reported usage (unreported fields omitted)");
        lines.push(...formatUsage(totals.reportedUsage));
        if (persisted) {
          lines.push("", "Persisted aggregate totals (current session; aggregate-only)");
          lines.push(`Attempts: ${persisted.attemptCount ?? "unknown"}`);
          lines.push(`Summed estimated logical-context tokens: ${persisted.estimatedContextTokens ?? "unknown"}`);
          lines.push(...formatUsage(persisted.reportedUsage ?? {}));
        }
      } else if (view === "sources") {
        const totals = new Map<ContextSourceCategory, number>();
        for (const attempt of attempts) for (const source of attempt.logicalContext.sources) {
          totals.set(source.category, (totals.get(source.category) ?? 0) + source.estimatedTokens);
        }
        lines.push("Heuristic logical-context token estimates by source (not provider accounting or wire size)");
        if (totals.size) lines.push(...[...totals].map(([category, value]) => `${category}: ~${value} tokens`));
        else lines.push("No observed source estimates.");
        lines.push("Values are estimates; unidentified includes opaque or unattributed provenance.");
      } else {
        lines.push("Current-session observed provider attempts (not reconstructed from persisted aggregates)");
        if (!attempts.length) lines.push("No observed attempts.");
        for (const attempt of attempts) {
          lines.push(`#${attempt.sequence} ${new Date(attempt.timestamp).toISOString()} | ${attempt.provider ?? "unknown provider"}/${attempt.model ?? "unknown model"} | ~${attempt.logicalContext.estimatedTokens} estimated logical-context tokens | ${attempt.status}`);
          lines.push(`  Usage: ${formatUsageLine(attempt.usage)}`);
          lines.push(`  Correlation: ${Object.keys(attempt.correlation).length ? JSON.stringify(attempt.correlation) : "unknown / not linked"}`);
        }
      }
      lines.push("", "Limits: estimates are heuristic; provider usage is reported separately. Transport payload size is not measured. No request or context text is shown.");
      ctx.ui.notify(lines.join("\n"));
    },
  });
}

function aggregate(attempts: ProviderAttempt[]) {
  const usage: Record<string, number> = {};
  for (const attempt of attempts) {
    for (const [key, value] of Object.entries(attempt.usage ?? {})) {
      if (typeof value === "number") usage[key] = (usage[key] ?? 0) + value;
    }
    for (const [key, value] of Object.entries(attempt.usage?.other ?? {})) {
      usage[key] = (usage[key] ?? 0) + value;
    }
  }
  return {
    attemptCount: attempts.length,
    statusCounts: attempts.reduce<Record<string, number>>((counts, attempt) => {
      counts[attempt.status] = (counts[attempt.status] ?? 0) + 1;
      return counts;
    }, {}),
    estimatedContextTokens: attempts.reduce((sum, attempt) => sum + attempt.logicalContext.estimatedTokens, 0),
    reportedUsage: usage,
  };
}

function isSupportedAggregate(value: any): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (value.schemaVersion !== 1 && value.schemaVersion !== 2) ||
      !Number.isFinite(value.attemptCount) || value.attemptCount < 0 ||
      !Number.isFinite(value.estimatedContextTokens) || value.estimatedContextTokens < 0 ||
      !isNumericRecord(value.statusCounts) || !isNumericRecord(value.reportedUsage)) {
    return false;
  }
  return Object.values(value.statusCounts).every((count) => count >= 0);
}

function isNumericRecord(value: any): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.values(value).every((entry) => Number.isFinite(entry) && entry >= 0);
}

function normalizeAggregate(value: any): ReturnType<typeof aggregate> {
  if (!value || typeof value !== "object") return emptyAggregate();
  const statusCounts = value.statusCounts && typeof value.statusCounts === "object"
    ? Object.fromEntries(Object.entries(value.statusCounts).filter((entry): entry is [string, number] => typeof entry[1] === "number"))
    : {};
  const reportedUsage = value.reportedUsage && typeof value.reportedUsage === "object"
    ? Object.fromEntries(Object.entries(value.reportedUsage).filter((entry): entry is [string, number] => typeof entry[1] === "number"))
    : {};
  return {
    attemptCount: typeof value.attemptCount === "number" ? value.attemptCount : 0,
    statusCounts,
    estimatedContextTokens: typeof value.estimatedContextTokens === "number" ? value.estimatedContextTokens : 0,
    reportedUsage,
  };
}

function emptyAggregate(): ReturnType<typeof aggregate> {
  return { attemptCount: 0, statusCounts: {}, estimatedContextTokens: 0, reportedUsage: {} };
}

function combine(base: ReturnType<typeof aggregate>, current: ReturnType<typeof aggregate>): ReturnType<typeof aggregate> {
  const statusCounts = { ...base.statusCounts };
  for (const [status, count] of Object.entries(current.statusCounts)) {
    statusCounts[status] = (statusCounts[status] ?? 0) + count;
  }
  const reportedUsage = { ...base.reportedUsage };
  for (const [field, value] of Object.entries(current.reportedUsage)) {
    reportedUsage[field] = (reportedUsage[field] ?? 0) + value;
  }
  return {
    attemptCount: base.attemptCount + current.attemptCount,
    statusCounts,
    estimatedContextTokens: base.estimatedContextTokens + current.estimatedContextTokens,
    reportedUsage,
  };
}

function formatUsage(usage: Record<string, number>): string[] {
  const entries = Object.entries(usage);
  return entries.length ? entries.map(([key, value]) => `${key}: ${value} (provider-reported)`) : ["No provider-reported usage."];
}

function formatUsageLine(usage: ProviderAttempt["usage"]): string {
  if (!usage) return "unreported / unknown";
  const values = Object.entries(usage).flatMap(([key, value]) => {
    if (key === "other" || typeof value !== "number") return [];
    return [`${key}=${value}`];
  });
  for (const [key, value] of Object.entries(usage.other ?? {})) values.push(`${key}=${value}`);
  return values.length ? `${values.join(", ")} (provider-reported)` : "unreported / unknown";
}

function emptyContext(): LogicalContextSummary {
  return { estimatedTokens: 0, unattributedTokens: 0, sources: [] };
}

function summarizeContext(messages: readonly any[]): LogicalContextSummary {
  const totals = new Map<ContextSourceCategory, number>();
  let estimatedTokens = 0;
  for (const message of messages) {
    const tokens = estimateTokens(message);
    estimatedTokens += tokens;
    const category = sourceCategory(message);
    totals.set(category, (totals.get(category) ?? 0) + tokens);
  }
  return {
    estimatedTokens,
    unattributedTokens: totals.get("unidentified") ?? 0,
    sources: [...totals].map(([category, estimatedTokens]) => ({ category, estimatedTokens })),
  };
}

function sourceCategory(message: any): ContextSourceCategory {
  if (message.role === "system") return "system-instructions";
  if (message.role === "user") return "conversation-user";
  if (message.role === "toolResult") return "tool-result";
  if (message.role === "assistant") {
    return message.content?.some((part: any) => part.type === "toolCall")
      ? "assistant-tool-call"
      : "unidentified";
  }
  return "unidentified";
}

