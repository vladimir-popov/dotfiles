import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import type { ExtensionAPI, ExtensionCommandContext, RegisteredCommand } from "@earendil-works/pi-coding-agent";
import {
	checkMmdcAvailability,
	default as registerExtension,
	findMermaidDiagrams,
	formatMmdcRenderFailure,
	generateMermaidSvg,
	openSvgWithSystemApplication,
	selectMermaidDiagram,
} from "../index.ts";

const SYSTEM_PATH = "/usr/bin:/bin";
const diagramSource = "%% @render: original/../../ label\ngraph TD\n  A-->B\n";

async function makeBin() {
	const root = await mkdtemp(join(tmpdir(), "render-mermaid-test-"));
	const bin = join(root, "bin");
	await mkdir(bin);
	const mmdc = `#!/bin/sh
if [ "$1" = "--version" ]; then
  if [ "$FAKE_MMDC_MODE" = "version-fail" ]; then echo 'version check failed' >&2; exit 7; fi
  echo 'fake-mmdc 1.0'
  exit 0
fi
output=''
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--output" ]; then shift; output="$1"; fi
  shift
done
cat > "$FAKE_MMDC_INPUT_LOG"
if [ "$FAKE_MMDC_MODE" = "browser-fail" ]; then echo 'Failed to launch the browser process: Chrome not found' >&2; echo partial > "$output"; exit 1; fi
if [ "$FAKE_MMDC_MODE" = "generic-fail" ]; then echo 'Syntax error in Mermaid source' >&2; echo partial > "$output"; exit 2; fi
printf '<svg xmlns="http://www.w3.org/2000/svg"><text>fake</text></svg>\\n' > "$output"
`;
	await writeFile(join(bin, "mmdc"), mmdc, { mode: 0o755 });
	for (const name of ["open", "xdg-open", "rundll32.exe"]) {
		await writeFile(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$@" > "$FAKE_OPENER_LOG"\n[ "$FAKE_OPENER_MODE" != fail ]\n`, { mode: 0o755 });
	}
	return { root, path: `${bin}:${SYSTEM_PATH}` };
}

function assistant(text: string) {
	return { type: "message", message: { role: "assistant", content: text } };
}

function captureCommand() {
	let handler: RegisteredCommand["handler"] | undefined;
	const pi: Pick<ExtensionAPI, "registerCommand"> = {
		registerCommand(name, definition) {
			assert.equal(name, "render");
			handler = definition.handler;
		},
	};
	registerExtension(pi as ExtensionAPI);

	const sessionManager: Pick<ExtensionCommandContext["sessionManager"], "getBranch"> = {
		getBranch: () => [{
			type: "message",
			id: "assistant-1",
			parentId: null,
			timestamp: "2026-01-01T00:00:00.000Z",
			message: {
				role: "assistant",
				content: [{ type: "text", text: "```mermaid\ngraph TD\n A-->B\n```" }],
				api: "test",
				provider: "test",
				model: "test",
				usage: {
					input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				},
				stopReason: "stop",
				timestamp: 0,
			},
		}],
	};
	type Notify = ExtensionCommandContext["ui"]["notify"];
	const notifications: { message: string; level: Parameters<Notify>[1] }[] = [];
	const notify: Notify = (message, level) => { notifications.push({ message, level }); };
	// Only the Pi context members used by /render are needed for this test.
	const ctx = { sessionManager, ui: { notify } } as ExtensionCommandContext;
	const commandHandler = handler;
	assert.ok(commandHandler, "expected /render to register a handler");
	return { invoke: (args = "") => commandHandler(args, ctx), notifications };
}

test("finds and selects only assistant Mermaid blocks in supplied active-branch order", () => {
	const branch = [
		{ type: "message", message: { role: "user", content: "```mermaid\nuser\n```" } },
		assistant("before\n```mermaid\n%% @render: order-flow\ngraph TD\n A-->B\n```\n```mermaid\ngraph LR\n B-->C\n```") ,
		{ type: "message", message: { role: "tool", content: "```mermaid\ntool\n```" } },
		assistant("```mermaid\n%% @render: order-flow\ngraph TD\n C-->D\n```\n```mermaid\n%% @render: overview\nflowchart LR\n D-->E\n```") ,
	];
	const diagrams = findMermaidDiagrams(branch);
	assert.deepEqual(diagrams.map(({ number, label, effectiveLabel }) => ({ number, label, effectiveLabel })), [
		{ number: 1, label: "order-flow", effectiveLabel: "order-flow-1" },
		{ number: 2, label: undefined, effectiveLabel: undefined },
		{ number: 3, label: "order-flow", effectiveLabel: "order-flow-2" },
		{ number: 4, label: "overview", effectiveLabel: "overview" },
	]);
	const [first] = diagrams;
	assert.ok(first);
	assert.match(first.source, /^%% @render: order-flow/);
	assert.equal(selectMermaidDiagram(diagrams, "1").kind, "selected");
	const overview = selectMermaidDiagram(diagrams, "overview");
	assert.equal(overview.kind, "selected");
	assert.equal(overview.diagram.number, 4);
	assert.equal(selectMermaidDiagram(diagrams, "order-flow-2").kind, "selected");
	assert.deepEqual(selectMermaidDiagram(diagrams, "order-flow"), {
		kind: "ambiguous", selector: "order-flow", aliases: ["order-flow-1", "order-flow-2"],
	});
	const latest = selectMermaidDiagram(diagrams, "");
	assert.equal(latest.kind, "selected");
	assert.equal(latest.diagram.number, 4);
	assert.equal(selectMermaidDiagram([], "").kind, "none");
	assert.equal(selectMermaidDiagram(diagrams, "missing").kind, "not-found");
});

test("checks mmdc lazily and reports missing dependency guidance through the command", async () => {
	const bin = await makeBin();
	const originalPath = process.env.PATH;
	try {
		process.env.PATH = SYSTEM_PATH;
		assert.deepEqual(await checkMmdcAvailability(), { kind: "missing" });
		process.env.PATH = bin.path;
		assert.deepEqual(await checkMmdcAvailability(), { kind: "available", version: "fake-mmdc 1.0" });
		const command = captureCommand();
		process.env.PATH = SYSTEM_PATH;
		await command.invoke();
		assert.equal(command.notifications.length, 1);
		const [notification] = command.notifications;
		assert.ok(notification);
		assert.match(notification.message, /Mermaid CLI \(mmdc\).*convert Mermaid source into an SVG/);
		assert.match(notification.message, /https:\/\/github\.com\/mermaid-js\/mermaid-cli/);
		assert.equal(notification.level, "error");
	} finally {
		if (originalPath === undefined) delete process.env.PATH;
		else process.env.PATH = originalPath;
		await rm(bin.root, { recursive: true, force: true });
	}
});

test("generates retained SVGs with stdin, unique temp directories, safe filenames, and failure cleanup", async () => {
	const bin = await makeBin();
	const inputLog = join(bin.root, "input.txt");
	const originalEnv = { PATH: process.env.PATH, FAKE_MMDC_INPUT_LOG: process.env.FAKE_MMDC_INPUT_LOG, FAKE_MMDC_MODE: process.env.FAKE_MMDC_MODE };
	const generatedDirectories: string[] = [];
	try {
		process.env.PATH = bin.path;
		process.env.FAKE_MMDC_INPUT_LOG = inputLog;
		delete process.env.FAKE_MMDC_MODE;
		const first = await generateMermaidSvg({ number: 2, effectiveLabel: "safe/../ label", source: diagramSource });
		generatedDirectories.push(dirname(first));
		assert.equal(await readFile(inputLog, "utf8"), diagramSource);
		const second = await generateMermaidSvg({ number: 3, source: "graph LR\n A-->B\n" });
		generatedDirectories.push(dirname(second));
		assert.match(first, /render-mermaid-[^/]+\/2-safe-label\.svg$/);
		assert.match(second, /render-mermaid-[^/]+\/3\.svg$/);
		assert.equal(dirname(dirname(first)), tmpdir());
		assert.equal(dirname(dirname(second)), tmpdir());
		assert.match(basename(dirname(first)), /^render-mermaid-/);
		assert.match(basename(dirname(second)), /^render-mermaid-/);
		assert.notEqual(first.split("/").slice(-2, -1)[0], second.split("/").slice(-2, -1)[0]);
		assert.equal(await readFile(inputLog, "utf8"), "graph LR\n A-->B\n");
		assert.match(await readFile(first, "utf8"), /^<svg/);
		await stat(first); // Successful output remains available for copying.
		const retainedDirs = (await readdir(tmpdir())).filter((name) => name.startsWith("render-mermaid-"));

		process.env.FAKE_MMDC_MODE = "generic-fail";
		await assert.rejects(generateMermaidSvg({ number: 4, source: "bad" }), /mmdc exited with code 2/);
		assert.match(formatMmdcRenderFailure(Object.assign(new Error("failed"), { stderr: "Syntax error in Mermaid source" })), /mmdc failed while generating/);
		process.env.FAKE_MMDC_MODE = "browser-fail";
		await assert.rejects(generateMermaidSvg({ number: 5, source: "graph TD" }), (error: unknown) => {
			assert.ok(error instanceof Error);
			assert.match(error.message, /mmdc exited with code 1/);
			const diagnostic = formatMmdcRenderFailure(error);
			assert.match(diagnostic, /could not launch Chrome\/Chromium/);
			assert.match(diagnostic, /Failed to launch the browser process: Chrome not found/);
			return true;
		});
		assert.deepEqual((await readdir(tmpdir())).filter((name) => name.startsWith("render-mermaid-")), retainedDirs);
		await stat(first); // Failed render cleanup does not remove prior successful output.
	} finally {
		for (const [name, value] of Object.entries(originalEnv)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
		await Promise.all(generatedDirectories.map((directory) => rm(directory, { recursive: true, force: true })));
		await rm(bin.root, { recursive: true, force: true });
	}
});

test("opens only existing output using platform opener mappings and retains files on opener errors", async () => {
	const bin = await makeBin();
	const svg = join(bin.root, "diagram with spaces.svg");
	const openerLog = join(bin.root, "opener args.txt");
	await writeFile(svg, "<svg/>");
	const original = { PATH: process.env.PATH, FAKE_OPENER_LOG: process.env.FAKE_OPENER_LOG, FAKE_OPENER_MODE: process.env.FAKE_OPENER_MODE };
	try {
		process.env.PATH = bin.path;
		process.env.FAKE_OPENER_LOG = openerLog;
		delete process.env.FAKE_OPENER_MODE;
		for (const platform of ["darwin", "linux", "win32"] as const) {
			await openSvgWithSystemApplication(svg, platform);
			const args = (await readFile(openerLog, "utf8")).trimEnd().split("\n");
			assert.equal(args.at(-1), svg);
			if (platform === "darwin") assert.deepEqual(args, [svg]);
			if (platform === "linux") assert.equal(args[0], svg);
			if (platform === "win32") assert.deepEqual(args, ["url.dll,FileProtocolHandler", svg]);
		}
		process.env.FAKE_OPENER_MODE = "fail";
		await assert.rejects(openSvgWithSystemApplication(svg, "darwin"));
		await stat(svg);
		process.env.PATH = "";
		await assert.rejects(openSvgWithSystemApplication(svg, "darwin"), /unavailable/);
		await stat(svg);
		await assert.rejects(openSvgWithSystemApplication(join(bin.root, "missing.svg")), /does not exist/);
	} finally {
		for (const [name, value] of Object.entries(original)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
		await rm(bin.root, { recursive: true, force: true });
	}
});

test("command opens only after successful generation and reports renderer diagnostics", async () => {
	const bin = await makeBin();
	const inputLog = join(bin.root, "rendered source.txt");
	const openerLog = join(bin.root, "opened path.txt");
	const generatedDirectories: string[] = [];
	const original = {
		PATH: process.env.PATH,
		FAKE_MMDC_INPUT_LOG: process.env.FAKE_MMDC_INPUT_LOG,
		FAKE_MMDC_MODE: process.env.FAKE_MMDC_MODE,
		FAKE_OPENER_LOG: process.env.FAKE_OPENER_LOG,
		FAKE_OPENER_MODE: process.env.FAKE_OPENER_MODE,
	};
	try {
		process.env.PATH = bin.path;
		process.env.FAKE_MMDC_INPUT_LOG = inputLog;
		process.env.FAKE_OPENER_LOG = openerLog;
		delete process.env.FAKE_MMDC_MODE;
		delete process.env.FAKE_OPENER_MODE;
		const command = captureCommand();
		await command.invoke();
		const opened = command.notifications.at(-1);
		assert.ok(opened);
		assert.equal(opened.level, "info");
		const svg = opened.message.match(/^Opened SVG: (.+)$/)?.[1];
		assert.ok(svg);
		generatedDirectories.push(dirname(svg));
		assert.equal(await readFile(openerLog, "utf8"), `${svg}\n`);
		await stat(svg);

		await rm(openerLog, { force: true });
		process.env.FAKE_MMDC_MODE = "generic-fail";
		await command.invoke();
		const failed = command.notifications.at(-1);
		assert.ok(failed);
		assert.equal(failed.level, "error");
		assert.match(failed.message, /mmdc failed while generating the SVG/);
		assert.match(failed.message, /Syntax error in Mermaid source/);
		await assert.rejects(stat(openerLog), { code: "ENOENT" });
	} finally {
		for (const [name, value] of Object.entries(original)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
		await Promise.all(generatedDirectories.map((directory) => rm(directory, { recursive: true, force: true })));
		await rm(bin.root, { recursive: true, force: true });
	}
});
