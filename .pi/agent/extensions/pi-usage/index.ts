import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { codexRows } from "./codex.ts";
import { UsageHttpError } from "./http.ts";
import { fetchReport, supported, usageCredential, type Provider, type Report } from "./providers.ts";

const WIDGET = "pi-usage";
const POLL_MS = 60_000;
const TIMEOUT_MS = 10_000;
const providers = ["openai-codex", "openrouter"] as const;
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const capDollars = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD",
	minimumFractionDigits: 0,
});

type Model = NonNullable<ExtensionContext["model"]>;

interface Snapshot {
	identity: string;
	report: Report;
}

function describe(report: Report): string {
	if (report.provider === "openai-codex") {
		return `Codex: ${codexRows(report.usage).map(({ label, percent, reset }) =>
			`${label} ${percent}%${reset ? ` ↻${reset}` : ""}`).join(" · ")}`;
	}
	const { cap, remaining, spent, today, week, month } = report.usage;
	const totals = [["Cap", cap], ["Cap left", remaining], ["Spent", spent],
		["Today", today], ["This week", week], ["This month", month]] as const;
	return ["OpenRouter API key", ...(cap === null ? ["No per-key cap"] : []),
		...totals.flatMap(([label, value]) => value == null ? [] : [`${label}: ${dollars.format(value)}`]),
	].join("\n");
}

function render(ctx: ExtensionContext, report?: Report, stale = false): void {
	const marker = stale ? " · stale" : "";
	let rows: string[] = [];
	if (report?.provider === "openrouter") {
		const { cap, remaining } = report.usage;
		if (cap != null && remaining !== undefined) {
			rows = [`${capDollars.format(cap - remaining)} / ${capDollars.format(cap)}${marker}`];
		}
	} else if (report?.provider === "openai-codex") {
		rows = [codexRows(report.usage).map(({ label, percent, reset }, index) =>
			`${label}: ${String(percent).padStart(3)}%${reset ? ` ↻${reset}` : ""}${index === 0 ? marker : ""}`
		).join("  ")];
	}
	if (!rows.length) {
		ctx.ui.setWidget(WIDGET, undefined, { placement: "aboveEditor" });
		return;
	}
	const contentWidth = Math.max(...rows.map(visibleWidth));
	ctx.ui.setWidget(WIDGET, (_tui, theme) => ({
		invalidate() {},
		render(width) {
			if (width <= 0) return [];
			const indent = " ".repeat(Math.max(0, width - contentWidth));
			return rows.map(row => indent + theme.fg("dim", truncateToWidth(row, width)));
		},
	}), { placement: "aboveEditor" });
}

async function withSignal<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
	let abort: () => void;
	const cancelled = new Promise<never>((_, reject) => {
		abort = () => reject(signal.reason);
		signal.addEventListener("abort", abort, { once: true });
		if (signal.aborted) abort();
	});
	try { return await Promise.race([operation, cancelled]); }
	finally { signal.removeEventListener("abort", abort!); }
}

/** Register a two-provider usage command and an active-provider widget above the editor. */
export default function piUsage(pi: ExtensionAPI): void {
	const cache = new Map<Provider, Snapshot>();
	const pending = new Map<Provider, Promise<Report>>();
	let session = new AbortController();
	let timer: ReturnType<typeof setInterval> | undefined;

	function choose(ctx: ExtensionContext, provider: Provider): Model | undefined {
		return ctx.model?.provider === provider ? ctx.model
			: ctx.modelRegistry.getAvailable().find(model => model.provider === provider);
	}

	function update(ctx: ExtensionContext, provider: Provider, report?: Report, stale = false): void {
		if (ctx.mode === "tui" && ctx.hasUI && ctx.model?.provider === provider) render(ctx, report, stale);
	}

	async function readUsage(ctx: ExtensionContext, provider: Provider, lifetime: AbortSignal): Promise<Report> {
		const model = choose(ctx, provider);
		if (!model) throw new Error("No authenticated model configured");
		const resolve = async () => {
			const signal = AbortSignal.any([lifetime, AbortSignal.timeout(TIMEOUT_MS)]);
			const auth = await withSignal(ctx.modelRegistry.getApiKeyAndHeaders(model), signal).catch(() => {
				signal.throwIfAborted();
				throw new Error("Provider authentication unavailable");
			});
			signal.throwIfAborted();
			const current = choose(ctx, provider);
			if (!current || current.id !== model.id || current.api !== model.api ||
				current.baseUrl !== model.baseUrl || JSON.stringify(current.headers) !== JSON.stringify(model.headers)) {
				throw new Error("Provider route changed");
			}
			return usageCredential(provider, model.baseUrl, auth);
		};
		let identity: string | undefined;
		try {
			const auth = await resolve();
			identity = auth.identity;
			if (cache.get(provider)?.identity !== identity) {
				cache.delete(provider);
				update(ctx, provider);
			}
			const signal = AbortSignal.any([lifetime, AbortSignal.timeout(TIMEOUT_MS)]);
			const report = await fetchReport(auth, signal);
			signal.throwIfAborted();
			if ((await resolve()).identity !== identity) throw new Error("Provider account changed");
			lifetime.throwIfAborted();
			cache.set(provider, { identity, report });
			update(ctx, provider, report);
			return report;
		} catch (error) {
			if (lifetime.aborted) throw error;
			const last = cache.get(provider);
			const authRejected =
				error instanceof UsageHttpError && (error.status === 401 || error.status === 403);
			let same = false;
			if (!authRejected && last && last.identity === identity) {
				try { same = (await resolve()).identity === identity; } catch { /* Cannot verify old data. */ }
			}
			if (!lifetime.aborted) {
				if (!same) cache.delete(provider);
				update(ctx, provider, same ? last?.report : undefined, same);
			}
			throw error;
		}
	}

	function request(ctx: ExtensionContext, provider: Provider): Promise<Report> {
		const existing = pending.get(provider);
		if (existing) return existing;
		const promise = readUsage(ctx, provider, session.signal).finally(() => {
			if (pending.get(provider) === promise) pending.delete(provider);
		});
		pending.set(provider, promise);
		return promise;
	}

	function stop(ctx: ExtensionContext): void {
		clearInterval(timer);
		session.abort();
		pending.clear();
		cache.clear();
		if (ctx.mode === "tui" && ctx.hasUI) render(ctx);
	}

	function start(ctx: ExtensionContext): void {
		stop(ctx);
		session = new AbortController();
		const provider = ctx.model?.provider;
		if (ctx.mode !== "tui" || !ctx.hasUI || !supported(provider)) return;
		const refresh = () => { void request(ctx, provider).catch(() => {}); };
		timer = setInterval(refresh, POLL_MS);
		timer.unref?.();
		refresh();
	}

	pi.on("session_start", (_event, ctx) => { start(ctx); });
	pi.on("model_select", (_event, ctx) => { start(ctx); });
	pi.on("session_shutdown", (_event, ctx) => { stop(ctx); });
	pi.registerCommand("usage", {
		description: "Refresh usage: /usage [openai-codex|openrouter|all]",
		handler: async (args, ctx) => {
			if (!ctx.hasUI) return;
			const selected = args.trim() || ctx.model?.provider;
			if (selected !== "all" && !supported(selected)) {
				ctx.ui.notify("Usage: /usage [openai-codex|openrouter|all]", "warning");
				return;
			}
			const targets = selected === "all" ? providers.filter(provider => choose(ctx, provider)) : [selected];
			if (!targets.length) ctx.ui.notify("No authenticated usage providers configured", "warning");
			const lifetime = session.signal;
			await Promise.all(targets.map(async provider => {
				try {
					const report = await request(ctx, provider);
					if (!lifetime.aborted) ctx.ui.notify(describe(report), "info");
				} catch (error) {
					if (!lifetime.aborted) {
						ctx.ui.notify(`${provider}: ${error instanceof Error ? error.message : "Usage unavailable"}`, "error");
					}
				}
			}));
		},
	});
}
