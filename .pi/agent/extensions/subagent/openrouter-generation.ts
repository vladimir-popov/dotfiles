/** Forward OpenRouter response IDs through the child Pi's JSON session events. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Custom session entry used to correlate a subagent response with OpenRouter. */
export const OPENROUTER_GENERATION_ENTRY = "subagent.openrouter-generation";

/**
 * Record only the generation ID and HTTP status as soon as the child gets response headers.
 * @param pi Child extension API used to observe responses and emit session entries.
 */
export default function recordOpenRouterGeneration(pi: ExtensionAPI): void {
	pi.on("after_provider_response", (event, ctx) => {
		if (ctx.model?.provider !== "openrouter") return;
		const generationId = event.headers["x-generation-id"]?.trim();
		if (generationId) pi.appendEntry(OPENROUTER_GENERATION_ENTRY, { generationId, status: event.status });
	});
}
