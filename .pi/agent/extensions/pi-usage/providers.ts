import { createHash } from "node:crypto";
import { accountIdFromAccessToken, fetchCodexUsage, type CodexUsage } from "./codex.ts";
import { getJsonHeaders } from "./http.ts";

const origins = { "openai-codex": "https://chatgpt.com", openrouter: "https://openrouter.ai" };

/** Providers with a read-only usage endpoint supported by the widget. */
export type Provider = keyof typeof origins;

/** Identify providers handled by this extension. */
export function supported(provider: string | undefined): provider is Provider {
	return provider !== undefined && Object.hasOwn(origins, provider);
}

interface Auth {
	ok: boolean;
	apiKey?: string;
	headers?: Record<string, string | null>;
	baseUrl?: string;
}

/** Validated usage credential and an opaque identity used to scope cached results. */
export type Credential = { token: string; identity: string } & (
	{ provider: "openai-codex"; accountId: string } | { provider: "openrouter" }
);

/** Validate official routes and choose the same credential the provider uses for inference. */
export function usageCredential(provider: Provider, modelUrl: string, auth: Auth): Credential {
	if (!auth.ok) throw new Error("Provider authentication unavailable");
	for (const value of [modelUrl, auth.baseUrl ?? modelUrl]) {
		let url: URL;
		try { url = new URL(value); }
		catch { throw new Error("Invalid provider endpoint"); }
		if (url.origin !== origins[provider] || url.username || url.password) {
			throw new Error("Usage requires the official provider endpoint");
		}
	}
	// Pi's Codex client overwrites both auth headers using apiKey and its JWT claims.
	const authorization =
		provider === "openrouter"
			? Object.entries(auth.headers ?? {}).find(([name]) => name.toLowerCase() === "authorization")
			: undefined;
	const token = authorization
		? /^Bearer\s+([^\s]+)$/i.exec(authorization[1] ?? "")?.[1]
		: auth.apiKey;
	if (!token || /\s/.test(token)) throw new Error("Provider bearer credential unavailable");
	const accountId = provider === "openai-codex" ? accountIdFromAccessToken(token) : undefined;
	const identity = createHash("sha256").update(JSON.stringify([provider, token, accountId])).digest("hex");
	if (provider === "openrouter") return { provider, token, identity };
	if (!accountId || /\s/.test(accountId)) throw new Error("Codex account unavailable");
	return { provider, token, accountId, identity };
}

/** OpenRouter key cap and spend, in dollars; these are not account credits. */
export interface OpenRouterUsage {
	cap?: number | null;
	remaining?: number;
	spent?: number;
	today?: number;
	week?: number;
	month?: number;
}

/** A usage snapshot from the active provider or an explicit command. */
export type Report = { provider: "openai-codex"; usage: CodexUsage }
	| { provider: "openrouter"; usage: OpenRouterUsage };

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? value as Record<string, unknown> : undefined;
}

function amount(value: unknown): number | undefined {
	const number = typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
	return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

/** Parse per-key amounts without treating a missing or unlimited cap as zero. */
export function parseOpenRouterUsage(payload: unknown): OpenRouterUsage {
	const data = record(record(payload)?.data);
	if (!data) throw new Error("Invalid OpenRouter usage response");
	const cap = data.limit === null ? null : amount(data.limit);
	const usage = {
		cap,
		remaining: cap == null ? undefined : amount(data.limit_remaining),
		spent: amount(data.usage),
		today: amount(data.usage_daily),
		week: amount(data.usage_weekly),
		month: amount(data.usage_monthly),
	};
	if (Object.values(usage).every(value => value === undefined)) {
		throw new Error("OpenRouter returned no usage data");
	}
	return usage;
}

/** Fetch the report using only the validated inference credential. */
export async function fetchReport(auth: Credential, signal: AbortSignal): Promise<Report> {
	if (auth.provider === "openai-codex") {
		return { provider: auth.provider, usage: await fetchCodexUsage(auth.token, auth.accountId, signal) };
	}
	const payload = await getJsonHeaders("https://openrouter.ai/api/v1/key", {
		Authorization: `Bearer ${auth.token}`,
	}, signal);
	return { provider: auth.provider, usage: parseOpenRouterUsage(payload) };
}
