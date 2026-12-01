import { estimateTokens } from "@earendil-works/pi-coding-agent";
import type { ContextWithSystemEvent } from "@earendil-works/pi-coding-agent";
import type { CodemodeKnowledge } from "./codemode-knowledge.ts";
import type { ContextSourceCategory, LogicalContextSummary } from "./model.ts";

type Sources = Record<string, number>;
type Jump = { call: number; increase: number; contributors: Sources };

/** Aggregate-only context diagnostics. Call ordinals refer only to observed contexts. */
export type Breakdown = {
  calls: number;
  sources: Sources;
  peak: number;
  jumps: Jump[];
};

const jumpLimit = 5;
const contributorLimit = 3;
const resultName = /^[A-Za-z0-9_-]{1,128}$/;
const toolResultPrefix = "tool-result:";
const sourceKeys = new Set([
  "system-instructions",
  "project-instructions",
  "skill-catalog",
  "phase-instructions",
  "tool-definitions",
  "conversation-user",
  "conversation-assistant",
  "assistant-tool-call",
  "knowledge-base",
  "tool-result",
  "summary",
  "extension-message",
  "shell-execution",
  "unidentified",
]);

/** Estimate the observed logical transcript by source, without retaining content.
 * Attributed knowledge reads and codemode copies are not counted under their tool a second time.
 */
export function summarizeContext(
  messages: ContextWithSystemEvent["messages"],
  knowledgeReads?: ReadonlySet<string>,
  codemodeKnowledge?: Pick<CodemodeKnowledge, "count">,
): LogicalContextSummary {
  const totals = new Map<ContextSourceCategory, number>();
  const add = (category: ContextSourceCategory, tokens: number) => {
    if (tokens > 0) totals.set(category, (totals.get(category) ?? 0) + tokens);
  };
  for (const message of messages) {
    switch (message.role) {
      case "system": {
        add(
          "system-instructions",
          estimateTokens({
            ...message,
            sections: undefined,
            toolsAdded: undefined,
          }),
        );
        for (const [key, section] of Object.entries(message.sections ?? {})) {
          const category =
            key === "project_context"
              ? "project-instructions"
              : key === "skills"
                ? "skill-catalog"
                : key === "task_workflow"
                  ? "phase-instructions"
                  : key === "tools"
                    ? "tool-definitions"
                    : "system-instructions";
          add(category, Math.ceil((section?.length ?? 0) / 4));
        }
        if (message.toolsAdded?.length) {
          add(
            "tool-definitions",
            Math.ceil(JSON.stringify(message.toolsAdded).length / 4),
          );
        }
        break;
      }
      case "user":
        add("conversation-user", estimateTokens(message));
        break;
      case "assistant": {
        const calls = message.content.filter(
          (part) => part.type === "toolCall",
        );
        add(
          "assistant-tool-call",
          estimateTokens({ ...message, content: calls }),
        );
        add(
          "conversation-assistant",
          estimateTokens({
            ...message,
            content: message.content.filter((part) => part.type !== "toolCall"),
          }),
        );
        break;
      }
      case "toolResult": {
        const tokens = estimateTokens(message);
        if (
          message.toolName === "read" &&
          !message.isError &&
          knowledgeReads?.has(message.toolCallId)
        ) {
          add("knowledge-base", tokens);
          break;
        }
        const chars =
          message.toolName === "codemode"
            ? (codemodeKnowledge?.count(message.toolCallId, message.content) ??
              0)
            : 0;
        const knowledgeTokens = Math.min(tokens, Math.ceil(chars / 4));
        add("knowledge-base", knowledgeTokens);
        add(
          resultName.test(message.toolName ?? "")
            ? `tool-result:${message.toolName}`
            : "tool-result",
          tokens - knowledgeTokens,
        );
        break;
      }
      case "compactionSummary":
      case "branchSummary":
        add("summary", estimateTokens(message));
        break;
      case "custom":
        add("extension-message", estimateTokens(message));
        break;
      case "bashExecution":
        add("shell-execution", estimateTokens(message));
        break;
      default:
        add("unidentified", estimateTokens(message));
    }
  }
  return {
    estimatedTokens: [...totals.values()].reduce(
      (sum, value) => sum + value,
      0,
    ),
    unattributedTokens: 0,
    sources: [...totals].map(([category, estimatedTokens]) => ({
      category,
      estimatedTokens,
    })),
  };
}

function topJumps(jumps: Jump[]): Jump[] {
  return jumps
    .sort((a, b) => b.increase - a.increase || a.call - b.call)
    .slice(0, jumpLimit);
}

/** Keep running source sums and only the largest positive changes within a branch. */
export function observe(
  breakdown: Breakdown,
  current: LogicalContextSummary,
  previous?: LogicalContextSummary,
): void {
  breakdown.calls++;
  breakdown.peak = Math.max(breakdown.peak, current.estimatedTokens);
  for (const { category, estimatedTokens } of current.sources) {
    breakdown.sources[category] =
      (breakdown.sources[category] ?? 0) + estimatedTokens;
  }
  const increase = current.estimatedTokens - (previous?.estimatedTokens ?? 0);
  if (!previous || increase <= 0) return;
  const old = new Map(
    previous.sources.map(({ category, estimatedTokens }) => [
      category,
      estimatedTokens,
    ]),
  );
  const contributors = current.sources
    .map(
      ({ category, estimatedTokens }) =>
        [category, estimatedTokens - (old.get(category) ?? 0)] as const,
    )
    .filter(([, delta]) => delta > 0)
    .sort((a, b) => b[1] - a[1]);
  breakdown.jumps = topJumps([
    ...breakdown.jumps,
    {
      call: breakdown.calls,
      increase,
      contributors: Object.fromEntries(contributors.slice(0, contributorLimit)),
    },
  ]);
}

/** Combine observations across reloads/resumes without inventing a cross-runtime jump. */
export function mergeBreakdown(
  base: Breakdown | undefined,
  current: Breakdown,
): Breakdown {
  const sources = { ...base?.sources };
  for (const [key, value] of Object.entries(current.sources)) {
    sources[key] = (sources[key] ?? 0) + value;
  }
  const offset = base?.calls ?? 0;
  return {
    calls: offset + current.calls,
    sources,
    peak: Math.max(base?.peak ?? 0, current.peak),
    jumps: topJumps([
      ...(base?.jumps ?? []),
      ...current.jumps.map((jump) => ({ ...jump, call: jump.call + offset })),
    ]),
  };
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function sourceCounts(value: unknown): value is Sources {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([key, value]) =>
        count(value) &&
        (sourceKeys.has(key) ||
          (key.startsWith(toolResultPrefix) &&
            resultName.test(key.slice(toolResultPrefix.length)))),
    )
  );
}

/** Validate a saved breakdown before merging it into new observations. */
export function isBreakdown(value: unknown): value is Breakdown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { calls, peak, sources, jumps } = value as Partial<Breakdown>;
  return (
    count(calls) &&
    count(peak) &&
    sourceCounts(sources) &&
    Array.isArray(jumps) &&
    jumps.length <= jumpLimit &&
    jumps.every(
      (jump) =>
        jump &&
        count(jump.call) &&
        jump.call >= 2 &&
        jump.call <= calls &&
        count(jump.increase) &&
        jump.increase > 0 &&
        sourceCounts(jump.contributors) &&
        Object.keys(jump.contributors).length <= contributorLimit,
    )
  );
}
