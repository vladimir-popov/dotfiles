import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { codexRows, parseCodexUsage } from "./codex.ts";
import { parseOpenRouterUsage, usageCredential } from "./providers.ts";

// Pi provides this module at runtime; the fixture renders plain, single-column glyphs.
const hook = registerHooks({
	resolve(specifier, context, next) {
		if (specifier !== "@earendil-works/pi-tui") return next(specifier, context);
		return {
			shortCircuit: true,
			url: `data:text/javascript,${encodeURIComponent(`
		export const visibleWidth = text => Array.from(text).length;
		export const truncateToWidth = (text, width) => Array.from(text).slice(0, width).join("");
	`)}`,
		};
	},
});
const { default: piUsage } = await import("./index.ts");
hook.deregister();

const openrouter = { provider: "openrouter", id: "or", baseUrl: "https://openrouter.ai/api/v1" };
const codex = { provider: "openai-codex", id: "codex", baseUrl: "https://chatgpt.com/backend-api" };
const quotas = {
	rate_limit: {
		primary_window: { used_percent: 30, limit_window_seconds: 604800 },
		secondary_window: { used_percent: 18, limit_window_seconds: 18000, reset_at: 1800003600 },
	},
};

function codexToken(accountId: string): string {
	const payload = Buffer.from(
		JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: accountId } }),
	);
	return `header.${payload.toString("base64url")}.signature`;
}

test("Codex uses the Pi API key and its account claim instead of overrides", () => {
	const apiKey = codexToken("active-account");
	for (const headers of [
		{
			Authorization: `Bearer ${codexToken("other-account")}`,
			"ChatGPT-Account-Id": "other-account",
		},
		{ Authorization: null, "ChatGPT-Account-Id": null },
	]) {
		const auth = usageCredential("openai-codex", codex.baseUrl, { ok: true, apiKey, headers });
		assert.equal(auth.provider, "openai-codex");
		assert.equal(auth.token, apiKey);
		assert.equal(auth.accountId, "active-account");
	}
});

test("Codex hides the five-hour window only at actual weekly exhaustion", () => {
	for (const [usedPercent, labels] of [
		[99.6, ["5h", "wk"]],
		[100, ["wk"]],
	] as const) {
		const usage = parseCodexUsage({
			rate_limit: {
				...quotas.rate_limit,
				primary_window: { ...quotas.rate_limit.primary_window, used_percent: usedPercent },
			},
		});
		assert.deepEqual(
			codexRows(usage).map((row) => row.label),
			labels,
		);
	}
});

test("Codex windows are ordered by duration, not by API slot", () => {
	assert.deepEqual(codexRows(parseCodexUsage(quotas), 1800000000000), [
		{ label: "5h", percent: 82, reset: "1h" },
		{ label: "wk", percent: 70, reset: undefined },
	]);
});

test("OpenRouter distinguishes unlimited and exhausted keys", () => {
	assert.equal(parseOpenRouterUsage({ data: { limit: null, usage: 1 } }).remaining, undefined);
	assert.equal(parseOpenRouterUsage({ data: { limit: 10, limit_remaining: 0 } }).remaining, 0);
});

test("proxy routes and revoked header credentials do not use API-key fallback", () => {
	for (const [modelUrl, baseUrl] of [
		["https://proxy.example", openrouter.baseUrl],
		[openrouter.baseUrl, "https://proxy.example"],
	]) {
		assert.throws(
			() => usageCredential("openrouter", modelUrl, { ok: true, apiKey: "test", baseUrl }),
			/official/,
		);
	}
	assert.throws(
		() =>
			usageCredential("openrouter", openrouter.baseUrl, {
				ok: true,
				apiKey: "test",
				headers: { Authorization: null },
			}),
		/credential unavailable/,
	);
});

test("widget follows the active model, marks same-account failures stale, and clears old data", async (t) => {
	type Context = typeof ctx;
	type Handler = (event: object, ctx: Context) => void;
	const events = new Map<string, Handler>();
	let run!: (args: string, ctx: Context) => Promise<void>;
	piUsage({
		on: (name: string, handler: Handler) => events.set(name, handler),
		registerCommand: (_name: string, command: { handler: typeof run }) => {
			run = command.handler;
		},
	} as unknown as Parameters<typeof piUsage>[0]);
	type Widget = { render(width: number): string[] };
	type WidgetFactory = (tui: null, theme: { fg(color: string, text: string): string }) => Widget;
	let widget: Widget | undefined;
	let token = "test-1",
		status = 200,
		cap: number | null = 50;
	const notes: { text: string; level: string }[] = [];
	const ctx = {
		model: openrouter,
		mode: "tui",
		hasUI: true,
		ui: {
			setWidget: (
				_key: string,
				factory: WidgetFactory | undefined,
				options: { placement: string },
			) => {
				assert.equal(options.placement, "aboveEditor");
				widget = factory?.(null, {
					fg: (color, text) => {
						assert.equal(color, "dim");
						return text;
					},
				});
			},
			notify: (text: string, level: string) => notes.push({ text, level }),
		},
		modelRegistry: {
			getAvailable: () => [openrouter, codex],
			getApiKeyAndHeaders: async (model: typeof codex) => ({
				ok: true,
				apiKey: model === codex ? codexToken("fixture") : token,
			}),
		},
	};
	t.after(() => events.get("session_shutdown")!({}, ctx));
	t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
		assert.equal(options.redirect, "error");
		if (url === "https://chatgpt.com/backend-api/wham/usage") return Response.json(quotas);
		assert.equal(url, "https://openrouter.ai/api/v1/key");
		return status === 200
			? Response.json({ data: { limit: cap, limit_remaining: 43.28, usage: 6.72 } })
			: new Response(null, { status });
	});
	const renderWidget = (width: number) => widget?.render(width);
	events.get("session_start")!({}, ctx);
	await run("", ctx);
	assert.deepEqual(renderWidget(20), ["          cap $43.28"]);
	assert.equal(renderWidget(6)?.[0].length, 6);
	assert.match(notes.at(-1)!.text, /Spent: \$6\.72/);
	status = 503;
	await run("", ctx);
	assert.deepEqual(renderWidget(20), ["  cap $43.28 · stale"]);
	for (const rejected of [401, 403]) {
		status = rejected;
		await run("", ctx);
		assert.equal(widget, undefined);
		assert.match(notes.at(-1)!.text, new RegExp(`failed \\(${rejected}\\)`));
		status = 503;
		await run("", ctx);
		assert.equal(widget, undefined, "transient failure must not restore a rejected snapshot");
		status = 200;
		await run("", ctx);
		assert.deepEqual(renderWidget(20), ["          cap $43.28"]);
	}
	token = "test-2";
	status = 503;
	await run("", ctx);
	assert.equal(widget, undefined);
	status = 200;
	cap = null;
	await run("", ctx);
	assert.equal(widget, undefined);
	ctx.model = codex;
	events.get("model_select")!({}, ctx);
	await run("", ctx);
	const rows = renderWidget(80);
	assert.ok(rows);
	assert.equal(rows.length, 2);
	assert.match(rows[0], /^ +5h\s+█+░+\s+82%/);
	assert.equal(rows[0].length, 80);
	assert.equal(rows[0].indexOf("█"), rows[1].indexOf("█"));
	const codexWidget = widget;
	await run("openrouter", ctx);
	assert.equal(widget, codexWidget);
});
