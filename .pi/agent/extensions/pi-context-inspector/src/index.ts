import { randomUUID } from "node:crypto";
import { CodemodeKnowledge } from "./codemode-knowledge.ts";
import {
  isBreakdown,
  mergeBreakdown,
  observe,
  summarizeContext,
  type Breakdown,
} from "./breakdown.ts";
import {
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { LogicalContextSummary, ProviderAttempt } from "./model.ts";

type Aggregate = ReturnType<typeof aggregate>;
type SavedAggregate = Aggregate &
  ({ schemaVersion: 1 | 2 } | { schemaVersion: 3; breakdown: Breakdown });

const views = [
  {
    value: "overview",
    description:
      "Observed call counts, peak context, and saved totals (default)",
  },
  {
    value: "sources",
    description: "What fills the context and where it grew most",
  },
  {
    value: "history",
    description:
      "Provider attempts observed since this session was opened or reloaded",
  },
  {
    value: "help",
    description: "Commands, output fields, and measurement limits",
  },
];

const usage = `/context [${views.map(({ value }) => value).join("|")}]`;

function helpText(): string {
  return [
    "Context Inspector — command guide",
    "",
    `Usage: ${usage}`,
    "Type /context followed by a space, then press Tab to complete a view.",
    "Observations are collected automatically. These commands only display results.",
    "",
    "/context or /context overview — Current runtime and saved session totals. The saved totals already include recorded observations from this runtime: do not add the two together.",
    "/context sources — Start here to diagnose context growth. Bars show each source's share of all estimated context tokens across observed calls. The report also shows average tokens per call, including calls where the source was absent. Peak is the largest single observed context. Up to five increases compare consecutive comparable calls; their listed sources grew, but may not explain the entire change.",
    "/context history — One row per observed provider attempt: sequence, time (UTC), selected model (which may be virtual), estimate, and status. Individual attempts are kept only in memory; a reload or reopen starts a new history. Outcomes and usage are unknown because they cannot be linked reliably.",
    "/context help — Show this guide.",
    "",
    "A logical call is one context observation before provider serialization; provider attempt counts may differ. Estimates are not provider usage, cache accounting, or wire size. Older activity without observations cannot be reconstructed.",
    "Knowledge base counts successful read results from ~/.pi/agent/knowledge/ each time they appear in observed context, including exact, unambiguous copies in codemode output. Transformed or omitted output and older reads are not attributed.",
    "For a task-workflow report across phases, use /task statistic.",
  ].join("\n");
}

async function acquireSnapshotLock(lock: string): Promise<void> {
  for (let retry = 0; ; retry++) {
    try {
      await mkdir(lock, { mode: 0o700 });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || retry === 40)
        throw error;
      await delay(25);
    }
  }
}

function emptyBreakdown(): Breakdown {
  return { calls: 0, sources: {}, peak: 0, jumps: [] };
}

/** Observe context and attempts in memory; save only aggregates for file-backed sessions. */
export default function (pi: ExtensionAPI): void {
  const attempts: ProviderAttempt[] = [];
  // No paths or attribution metadata go into the aggregate snapshot.
  const knowledgeReads = new Set<string>();
  const codemodeKnowledge = new CodemodeKnowledge();
  let sequence = 0;
  let context: LogicalContextSummary | undefined;
  const breakdown = emptyBreakdown();
  let pendingBreakdown = emptyBreakdown();
  let savedAttempts = 0;
  let writing = Promise.resolve();
  // Coalesce bursts into at most one queued save behind the current writer.
  let saveScheduled = false;

  const persist = (ctx: Pick<ExtensionContext, "sessionManager" | "ui">) => {
    if (!ctx.sessionManager.getSessionFile() || saveScheduled) return;
    const sessionId = ctx.sessionManager.getSessionId();
    saveScheduled = true;
    writing = writing.then(async () => {
      saveScheduled = false;
      if (!pendingBreakdown.calls && savedAttempts === attempts.length) return;
      try {
        if (!sessionId || !/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)) {
          ctx.ui.notify(
            "Context Inspector: session ID unavailable; statistics were not saved.",
            "warning",
          );
          return;
        }
        const directory = join(homedir(), ".pi", "agent", "context-inspector");
        const file = join(directory, `${sessionId}.json`);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const lock = `${file}.lock`;
        await acquireSnapshotLock(lock);
        try {
          let existing: SavedAggregate | undefined;
          try {
            const data: unknown = JSON.parse(await readFile(file, "utf8"));
            if (!isSupportedAggregate(data)) {
              ctx.ui.notify(
                "Context Inspector: unsupported statistics schema preserved; save skipped.",
                "warning",
              );
              return;
            }
            existing = data;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
              ctx.ui.notify(
                "Context Inspector: invalid statistics file preserved; save skipped.",
                "warning",
              );
              return;
            }
          }
          const base =
            existing?.schemaVersion === 3 ? existing.breakdown : undefined;
          const batch = pendingBreakdown;
          const attemptEnd = attempts.length;
          const data = {
            schemaVersion: 3,
            ...combine(
              existing ?? emptyAggregate(),
              aggregate(attempts.slice(savedAttempts, attemptEnd)),
            ),
            breakdown: mergeBreakdown(
              base,
              base?.calls
                ? batch
                : {
                    ...batch,
                    // If the snapshot disappeared, the previous call may no longer be on disk.
                    jumps: batch.jumps.filter(({ call }) => call > 1),
                  },
            ),
          };
          const temp = `${file}.${randomUUID()}.tmp`;
          // Keep arrivals during the write separate from the batch being committed.
          pendingBreakdown = emptyBreakdown();
          try {
            await writeFile(temp, JSON.stringify(data), { mode: 0o600 });
            await rename(temp, file);
            savedAttempts = attemptEnd;
          } catch (error) {
            pendingBreakdown = mergeBreakdown(batch, pendingBreakdown);
            await rm(temp, { force: true }).catch(() => {});
            throw error;
          }
        } finally {
          await rmdir(lock);
        }
      } catch {
        ctx.ui.notify(
          "Context Inspector: statistics could not be saved.",
          "warning",
        );
      }
    });
  };

  // Every observer is isolated: diagnostics must never alter agent execution.
  pi.on("tool_result", async (event, ctx) => {
    if (event.toolName === "codemode") {
      codemodeKnowledge.finish(event.toolCallId, event.content);
      return;
    }
    if (event.toolName !== "read") return;
    const parent = event.parentToolCallId;
    if (!parent) knowledgeReads.delete(event.toolCallId);
    if (event.isError) return;
    const knowledge =
      typeof event.input.path === "string" &&
      (await isKnowledgePath(event.input.path, ctx.cwd));
    if (parent) codemodeKnowledge.recordRead(parent, event.content, knowledge);
    else if (knowledge) knowledgeReads.add(event.toolCallId);
  });

  pi.on("context_with_system", (event, ctx) => {
    try {
      const next = summarizeContext(
        event.messages,
        knowledgeReads,
        codemodeKnowledge,
      );
      observe(breakdown, next, context);
      if (ctx.sessionManager.getSessionFile())
        observe(pendingBreakdown, next, context);
      context = next;
      void persist(ctx);
    } catch {
      context = undefined;
    }
  });

  pi.on("session_tree", (event) => {
    if (event.newLeafId !== event.oldLeafId) context = undefined;
  });

  pi.on("session_shutdown", async () => {
    codemodeKnowledge.clearPending();
    await writing;
  });

  pi.on("before_provider_request", (event, ctx) => {
    try {
      const model = ctx.model;
      const attempt: ProviderAttempt = {
        sequence: ++sequence,
        timestamp: Date.now(),
        selectedProvider: model?.provider,
        selectedModel: model?.id,
        // There is no stable attempt identifier to link outcomes or usage.
        status: "outcome unknown",
        logicalContext: context ?? {
          estimatedTokens: 0,
          unattributedTokens: 0,
          sources: [],
        },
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
    codemodeKnowledge.clearPending();
    try {
      if (savedAttempts < attempts.length || pendingBreakdown.calls)
        void persist(ctx);
    } catch {
      // Ignore diagnostic bookkeeping failures.
    }
  });

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    // Pi 1.7 routes Tab after a command argument separator to file completion.
    // Route this one argument back through Pi's registered slash-command provider.
    ctx.ui.addAutocompleteProvider((current) => ({
      triggerCharacters: current.triggerCharacters,
      getSuggestions(lines, line, col, options) {
        return current.getSuggestions(
          lines,
          line,
          col,
          options.force && isContextArgument(lines, line, col)
            ? { ...options, force: false }
            : options,
        );
      },
      shouldTriggerFileCompletion(lines, line, col) {
        return (
          isContextArgument(lines, line, col) ||
          (current.shouldTriggerFileCompletion?.(lines, line, col) ?? true)
        );
      },
      applyCompletion(lines, line, col, item, prefix) {
        return current.applyCompletion(lines, line, col, item, prefix);
      },
    }));
  });

  pi.registerCommand("context", {
    description:
      "Inspect context size and growth; use /context help for the guide",
    getArgumentCompletions: (prefix) => {
      const items = views
        .filter(({ value }) => value.startsWith(prefix.trimStart()))
        .map((item) => ({ ...item, label: item.value }));
      return items.length ? items : null;
    },
    handler: async (args, ctx) => {
      const view = args.trim() || "overview";
      if (!views.some(({ value }) => value === view)) {
        ctx.ui.notify(
          `Usage: ${usage}\nSee /context help for what each view shows.`,
          "warning",
        );
        return;
      }
      if (view === "help") {
        ctx.ui.notify(helpText(), "info");
        return;
      }
      const lines = ["Context Inspector — read-only diagnostics"];
      let persisted: SavedAggregate | undefined;
      if (view !== "history" && ctx.sessionManager.getSessionFile()) {
        await writing;
        try {
          const id = ctx.sessionManager.getSessionId();
          if (id && /^[A-Za-z0-9_-]{1,128}$/.test(id)) {
            const snapshot: unknown = JSON.parse(
              await readFile(
                join(
                  homedir(),
                  ".pi",
                  "agent",
                  "context-inspector",
                  `${id}.json`,
                ),
                "utf8",
              ),
            );
            if (isSupportedAggregate(snapshot)) persisted = snapshot;
          }
        } catch {
          /* Missing or invalid snapshots are simply unavailable. */
        }
      }
      if (view === "overview") {
        const totals = aggregate(attempts);
        lines.push(
          "",
          "Current runtime (since opening this session or reloading)",
          logicalTotals(breakdown),
        );
        lines.push(`Observed provider attempts: ${totals.attemptCount}`);
        lines.push(
          ...Object.entries(totals.statusCounts).map(
            ([status, count]) => `${status}: ${count}`,
          ),
        );
        lines.push(
          `Estimated context summed over provider attempts: ~${totals.estimatedContextTokens} tokens`,
        );
        lines.push("", "Provider-reported usage (unreported fields omitted)");
        lines.push(...formatUsage(totals.reportedUsage));
        if (persisted) {
          lines.push(
            "",
            "Saved session totals (already include recorded observations above)",
            persisted.schemaVersion === 3
              ? logicalTotals(persisted.breakdown)
              : "Legacy snapshot: no logical-call breakdown or peak.",
            `Observed provider attempts: ${persisted.attemptCount}`,
            `Estimated context summed over provider attempts: ~${persisted.estimatedContextTokens} tokens`,
            ...formatUsage(persisted.reportedUsage),
          );
        } else lines.push("", "No saved session snapshot is available.");
        lines.push(
          "",
          "To see what fills or grows the context, use /context sources.",
        );
      } else if (view === "sources") {
        const saved =
          persisted?.schemaVersion === 3 ? persisted.breakdown : undefined;
        const data = saved ?? breakdown;
        lines.push(
          `Heuristic context breakdown (${saved ? "saved session snapshot" : "current runtime"})`,
        );
        if (data.calls) {
          lines.push(logicalTotals(data), ...sourceChart(data));
          lines.push(
            "",
            "Largest increases between comparable calls (with top positive source changes):",
          );
          if (!data.jumps.length) lines.push("No positive changes observed.");
          for (const jump of data.jumps) {
            const contributors = Object.entries(jump.contributors)
              .map(([source, delta]) => `${displaySource(source)} +${delta}`)
              .join(", ");
            lines.push(
              `Call ${jump.call}: +${jump.increase} tokens (${contributors})`,
            );
          }
        } else
          lines.push(
            "No observed source estimates. Run a model turn and try again; older calls are not reconstructed.",
          );
      } else {
        lines.push(
          "Provider attempts observed since opening this session or reloading (not restored from disk)",
        );
        if (!attempts.length) lines.push("No observed attempts.");
        for (const attempt of attempts) {
          lines.push(
            `#${attempt.sequence} ${new Date(attempt.timestamp).toISOString()} | Selected model: ${attempt.selectedProvider ?? "unknown provider"}/${attempt.selectedModel ?? "unknown model"} | ~${attempt.logicalContext.estimatedTokens} estimated logical-context tokens | ${attempt.status}`,
          );
          lines.push(`  Usage: ${formatUsageLine(attempt.usage)}`);
          lines.push(
            `  Correlation: ${Object.keys(attempt.correlation).length ? JSON.stringify(attempt.correlation) : "unknown / not linked"}`,
          );
        }
      }
      lines.push(
        "",
        "Estimates are not provider token counts or payload size. See /context help for field definitions.",
      );
      ctx.ui.notify(lines.join("\n"));
    },
  });
}

function isContextArgument(
  lines: string[],
  line: number,
  col: number,
): boolean {
  return /^\s*\/context +[a-z]*$/.test((lines[line] ?? "").slice(0, col));
}

async function isKnowledgePath(path: string, cwd: string): Promise<boolean> {
  try {
    const home = homedir();
    let input = path
      .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ")
      .replace(/^@/, "");
    if (
      input.startsWith("~/") ||
      (process.platform === "win32" && input.startsWith("~\\"))
    ) {
      input = join(home, input.slice(2));
    } else if (input.startsWith("file://")) input = fileURLToPath(input);
    if (!input) return false;
    const [root, file] = await Promise.all([
      realpath(join(home, ".pi", "agent", "knowledge")),
      realpath(resolve(cwd, input)),
    ]);
    const fromRoot = relative(root, file);
    return (
      !!fromRoot &&
      fromRoot !== ".." &&
      !fromRoot.startsWith(`..${sep}`) &&
      !isAbsolute(fromRoot)
    );
  } catch {
    return false;
  }
}

function logicalTotals(data: Breakdown): string {
  return `${data.calls} observed logical calls${data.calls ? ` · peak ~${data.peak} tokens` : ""}`;
}

function sourceChart(data: Breakdown): string[] {
  const sources = Object.entries(data.sources).filter(([, sum]) => sum > 0);
  const total = sources.reduce((sum, [, tokens]) => sum + tokens, 0);
  if (!total) return ["No source contribution to plot (0 estimated tokens)."];

  const width = 16;
  const partialBlocks = " ▏▎▍▌▋▊▉";
  return [
    "Share of estimated context across observed calls (full bar = 100%):",
    ...sources
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([source, sum]) => {
        const share = sum / total;
        const percent = share * 100;
        const label = percent < 0.05 ? "<0.1%" : `${percent.toFixed(1)}%`;
        const eighths = Math.round(share * width * 8);
        const whole = Math.floor(eighths / 8);
        const rest = eighths % 8;
        const bar =
          "█".repeat(whole) +
          (rest ? partialBlocks[rest] : "") +
          "░".repeat(width - whole - Number(rest > 0));
        return `${bar} ${label.padStart(6)}  ${displaySource(source)}: ~${Math.round(sum / data.calls)} tokens/call`;
      }),
  ];
}

function displaySource(source: string): string {
  return source === "knowledge-base" ? "Knowledge base" : source;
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
    estimatedContextTokens: attempts.reduce(
      (sum, attempt) => sum + attempt.logicalContext.estimatedTokens,
      0,
    ),
    reportedUsage: usage,
  };
}

function isSupportedAggregate(value: unknown): value is SavedAggregate {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return (
    (data.schemaVersion === 1 ||
      data.schemaVersion === 2 ||
      (data.schemaVersion === 3 && isBreakdown(data.breakdown))) &&
    isAmount(data.attemptCount) &&
    Number.isSafeInteger(data.attemptCount) &&
    isAmount(data.estimatedContextTokens) &&
    isNumericRecord(data.statusCounts) &&
    isNumericRecord(data.reportedUsage)
  );
}

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNumericRecord(value: unknown): value is Record<string, number> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every(isAmount)
  );
}

function emptyAggregate(): ReturnType<typeof aggregate> {
  return {
    attemptCount: 0,
    statusCounts: {},
    estimatedContextTokens: 0,
    reportedUsage: {},
  };
}

function combine(
  base: ReturnType<typeof aggregate>,
  current: ReturnType<typeof aggregate>,
): ReturnType<typeof aggregate> {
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
    estimatedContextTokens:
      base.estimatedContextTokens + current.estimatedContextTokens,
    reportedUsage,
  };
}

function formatUsage(usage: Record<string, number>): string[] {
  const entries = Object.entries(usage);
  return entries.length
    ? entries.map(([key, value]) => `${key}: ${value} (provider-reported)`)
    : ["No provider-reported usage."];
}

function formatUsageLine(usage: ProviderAttempt["usage"]): string {
  if (!usage) return "unreported / unknown";
  const values = Object.entries(usage).flatMap(([key, value]) => {
    if (key === "other" || typeof value !== "number") return [];
    return [`${key}=${value}`];
  });
  for (const [key, value] of Object.entries(usage.other ?? {}))
    values.push(`${key}=${value}`);
  return values.length
    ? `${values.join(", ")} (provider-reported)`
    : "unreported / unknown";
}
