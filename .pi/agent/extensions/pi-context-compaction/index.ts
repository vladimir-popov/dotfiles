/** Interactive, append-only session context refactoring for Pi 1.10.0. */
import { randomUUID } from "node:crypto";
import { contentText } from "@earendil-works/pi-ai";
import { estimateTokens, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { captureHistory, isRefactorSummary, REFACTOR_KIND } from "./history.ts";
import { propose, READ_PARAMETERS, RefactorCancelled, SEARCH_PARAMETERS, terminalText } from "./refactor.ts";
import { clarify, requestWithLoader, reviewDraft } from "./ui.ts";

const COMMAND = "refactor-context";

/** Session coordinates checked before and during the native tree transition. */
interface SessionStamp {
  sessionId: string;
  sessionFile: string | undefined;
  leafId: string | null;
  entryCount: number;
}

/** Supplies one approved proposal to the corresponding Pi tree event, never to normal navigation. */
interface ApplyRequest {
  anchor: string;
  proposal: string;
  stamp: SessionStamp;
  operationId: string;
  claimed: boolean;
}

function stamp(ctx: ExtensionContext): SessionStamp {
  const manager = ctx.sessionManager;
  return { sessionId: manager.getSessionId(), sessionFile: manager.getSessionFile(),
    leafId: manager.getLeafId(), entryCount: manager.getEntries().length };
}

function unchanged(ctx: ExtensionContext, before: SessionStamp) {
  const now = stamp(ctx);
  return now.sessionId === before.sessionId && now.sessionFile === before.sessionFile &&
    now.leafId === before.leafId && now.entryCount === before.entryCount;
}

function historyResult(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify({ historicalData: data }) }], details: {} };
}

/** Registers the interactive command and bounded history tools without changing Pi's compaction policy.
 * @param pi The public Pi extension API for this runtime.
 */
export default function contextRefactor(pi: ExtensionAPI) {
  let active = false;
  let apply: ApplyRequest | undefined;

  pi.on("input", (_event, ctx) => {
    if (!active) return;
    ctx.ui.notify("Finish or cancel context refactoring before sending a message.", "warning");
    return { action: "handled" };
  });
  pi.on("session_before_switch", () => active ? { cancel: true } : undefined);
  pi.on("session_before_fork", () => active ? { cancel: true } : undefined);
  pi.on("session_before_tree", (event, ctx) => {
    if (!active) return;
    const pending = apply;
    if (!pending || pending.claimed || event.preparation.targetId !== pending.anchor ||
        !event.preparation.userWantsSummary || event.preparation.oldLeafId !== pending.stamp.leafId ||
        event.signal.aborted || ctx.hasPendingMessages() || !unchanged(ctx, pending.stamp)) return { cancel: true };
    pending.claimed = true;
    return { summary: { summary: pending.proposal, details: {
      kind: REFACTOR_KIND, operationId: pending.operationId, approvedSource: pending.stamp.leafId,
    } } };
  });

  pi.registerTool({
    name: "context_read_history", label: "Read conversation history",
    description: "Read a bounded slice of an original session entry by ID, including source history behind context refactoring. Returns nextOffset for pagination. Does not restore messages to the conversation.",
    promptSnippet: "Recover omitted session details by stable entry ID when necessary.",
    parameters: READ_PARAMETERS,
    async execute(_id, { ids, offset, chars }, _signal, _onUpdate, ctx) {
      return historyResult(captureHistory(ctx.sessionManager).read(ids, offset, chars));
    },
  });
  pi.registerTool({
    name: "context_search_history", label: "Search conversation history",
    description: "Search original text on the active branch and its refactoring source paths by case-insensitive literal text. Returns bounded excerpts and IDs for context_read_history.",
    promptSnippet: "Find omitted evidence in this session by literal text, without restoring the original conversation.",
    parameters: SEARCH_PARAMETERS,
    async execute(_id, { query, limit }, _signal, _onUpdate, ctx) {
      return historyResult(captureHistory(ctx.sessionManager).search(query, limit));
    },
  });

  pi.registerCommand(COMMAND, {
    description: "Review and replace active context in a new branch of the same session",
    async handler(args, ctx) {
      if (ctx.mode !== "tui") return ctx.ui.notify("/refactor-context requires the interactive Pi terminal.", "error");
      if (active || !ctx.isIdle() || ctx.hasPendingMessages()) {
        return ctx.ui.notify("Wait until the session is idle with no pending messages.", "warning");
      }
      active = true;
      try {
        if (!ctx.model) throw new Error("Select a primary model before refactoring context; Pi requires one for tree summaries.");
        const before = stamp(ctx);
        const history = captureHistory(ctx.sessionManager);
        if (!history.projection.length || !history.anchor) {
          throw new Error("No conversational context with a clean branch point is available to refactor.");
        }
        const anchor = history.anchor;
        const configured = process.env.PI_CONTEXT_REFACTOR_MODEL?.trim();
        const separator = configured?.indexOf("/") ?? -1;
        if (configured && (separator <= 0 || separator === configured.length - 1)) {
          throw new Error("PI_CONTEXT_REFACTOR_MODEL must be provider/model-id.");
        }
        const model = configured
          ? ctx.modelRegistry.find(configured.slice(0, separator), configured.slice(separator + 1))
          : ctx.model;
        if (!model) throw new Error(configured ? `Unknown refactoring model: ${configured}` : "Select a model before refactoring context.");
        const runId = randomUUID();
        const { draft, counts, projectionBytes } = await propose(history, args.trim(), {
          contextWindow: model.contextWindow,
          maxTokens: model.maxTokens,
          complete: (request, maxTokens) => requestWithLoader(ctx.ui, `Refactoring with ${model.provider}/${model.id} (Esc cancels)`,
            signal => ctx.modelRegistry.complete(model, request, { signal, sessionId: runId, maxTokens, cacheRetention: "none" })),
          ask: question => clarify(ctx.ui, question),
          review: proposal => reviewDraft(ctx.ui, proposal),
        });
        if (!ctx.isIdle() || ctx.hasPendingMessages() || !unchanged(ctx, before)) {
          return ctx.ui.notify("Session changed during review. No context was applied; run /refactor-context again to include the changes.", "warning");
        }
        const originalTokens = history.activeMessages.reduce((sum, message) => sum + estimateTokens(message), 0);
        const entry = ctx.sessionManager.getEntry(anchor);
        const originalEditor = ctx.ui.getEditorText();
        const anchorText = entry?.type === "message" && entry.message.role === "user" ? contentText(entry.message.content, "")
          : entry?.type === "custom_message" ? contentText(entry.content, "") : "";
        apply = { anchor, proposal: draft, stamp: before, operationId: runId, claimed: false };
        const stopInput = ctx.ui.onTerminalInput(() => ({ consume: true }));
        let cancelled: boolean;
        try {
          ({ cancelled } = await ctx.navigateTree(anchor, { summarize: true }));
        } finally {
          stopInput();
          // Pi's tree UI loads a selected old user message into an otherwise blank editor.
          if (!originalEditor.trim() && anchorText && ctx.ui.getEditorText() === anchorText) ctx.ui.setEditorText(originalEditor);
          apply = undefined;
        }
        if (cancelled) return ctx.ui.notify("Context refactoring was cancelled during tree navigation.", "warning");
        const branch = ctx.sessionManager.getBranch();
        const saved = branch.find(entry => isRefactorSummary(entry) && entry.summary === draft &&
          typeof entry.details === "object" && entry.details !== null && "operationId" in entry.details && entry.details.operationId === runId);
        if (!isRefactorSummary(saved)) {
          return ctx.ui.notify("Pi did not install the approved summary on this branch. Inspect /tree; another tree handler may have intervened.", "error");
        }
        const after = estimateTokens({ role: "branchSummary", summary: saved.summary, fromId: saved.fromId, timestamp: Date.parse(saved.timestamp) });
        const relative = originalTokens > 0 && originalTokens !== after
          ? ` (${Math.round(100 * Math.abs(originalTokens - after) / originalTokens)}% estimated ${after < originalTokens ? "reduction" : "increase"})` : "";
        ctx.ui.notify(`Context replaced in the same session. Estimated conversational tokens: ${originalTokens} → ${after}${relative}. Projection: ${projectionBytes} bytes. Refactoring model reported ${counts.input} input / ${counts.output} output tokens across ${counts.requests} requests; ${counts.retrievals} history calls, ${counts.clarifications} clarifications.`, "info");
        if (saved.fromId !== before.leafId) {
          ctx.ui.notify("The source branch changed during the switch. New entries remain in history but were not included in the approved summary. Run /refactor-context again to review them.", "warning");
        }
      } catch (error) {
        if (error instanceof RefactorCancelled) ctx.ui.notify(error.message, "info");
        else ctx.ui.notify(terminalText(error instanceof Error ? error.message : String(error)).slice(0, 600), "error");
      } finally {
        apply = undefined;
        active = false;
      }
    },
  });
}