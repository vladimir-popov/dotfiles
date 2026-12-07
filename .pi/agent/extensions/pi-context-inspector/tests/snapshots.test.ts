import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type {
  AutocompleteProviderFactory,
  ExtensionAPI,
} from "@earendil-works/pi-coding-agent";

const stub = `export const estimateTokens = ({ content = [] }) => Math.ceil((typeof content === 'string' ? content.length : content.reduce((total, part) => total + (part.text ?? part.name ?? '').length, 0)) / 4);`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== "@earendil-works/pi-coding-agent")
      return next(specifier, context);
    return {
      shortCircuit: true,
      url: `data:text/javascript,${encodeURIComponent(stub)}`,
    };
  },
});
const { default: inspector } = await import("../index.ts").finally(() =>
  hooks.deregister(),
);

test("context completes documented views and guides users from empty reports", async () => {
  type Command = Parameters<ExtensionAPI["registerCommand"]>[1];
  const commands = new Map<string, Command>();
  inspector({
    on() {},
    registerCommand: (name: string, command: Command) =>
      commands.set(name, command),
  } as unknown as ExtensionAPI);
  const command = commands.get("context");
  assert.ok(command?.getArgumentCompletions);
  const complete = command.getArgumentCompletions;
  const items = await complete("");
  assert.deepEqual(
    items?.map(({ value }) => value),
    ["overview", "sources", "history", "help"],
  );
  assert.ok(items?.every(({ description }) => description));
  assert.deepEqual(
    (await complete("so"))?.map(({ value }) => value),
    ["sources"],
  );
  assert.equal(await complete("sources extra"), null);

  const messages: { text: string; level?: string }[] = [];
  const ctx = {
    sessionManager: {
      getSessionId: () => undefined,
      getSessionFile: () => undefined,
    },
    ui: {
      notify: (text: string, level?: string) => messages.push({ text, level }),
    },
  } as unknown as Parameters<Command["handler"]>[1];
  const run = async (args: string) => {
    await command.handler(args, ctx);
    return messages.pop()!;
  };
  const help = await run(" help ");
  for (const item of items ?? [])
    assert.ok(help.text.includes(`/context ${item.value}`));
  assert.match(help.text, /Tab/);
  assert.match(help.text, /\/task statistic/);
  assert.deepEqual(await run(""), await run("overview"));
  assert.match((await run("overview")).text, /0 observed logical calls/);
  assert.match((await run("sources")).text, /Run a model turn/);
  assert.match((await run("history")).text, /not restored from disk/);
  const invalid = await run("sources extra");
  assert.equal(invalid.level, "warning");
  assert.match(invalid.text, /See \/context help/);
});

test("Tab after /context uses command arguments instead of file completion", async () => {
  type Context = {
    mode: string;
    ui: { addAutocompleteProvider(factory: AutocompleteProviderFactory): void };
  };
  const handlers = new Map<string, (event: unknown, ctx: Context) => void>();
  inspector({
    on: (name: string, handler: (event: unknown, ctx: Context) => void) =>
      handlers.set(name, handler),
    registerCommand() {},
  } as unknown as ExtensionAPI);
  let factory: AutocompleteProviderFactory | undefined;
  const ui = {
    addAutocompleteProvider: (value: AutocompleteProviderFactory) => {
      factory = value;
    },
  };
  const start = handlers.get("session_start")!;
  start({}, { mode: "rpc", ui });
  assert.equal(factory, undefined);
  start({}, { mode: "tui", ui });
  assert.ok(factory);
  const forces: (boolean | undefined)[] = [];
  const wrap = factory as AutocompleteProviderFactory;
  const provider = wrap({
    triggerCharacters: ["#"],
    async getSuggestions(_lines, _line, _col, options) {
      forces.push(options.force);
      return null;
    },
    shouldTriggerFileCompletion: () => false,
    applyCompletion: (lines, cursorLine, cursorCol) => ({
      lines,
      cursorLine,
      cursorCol,
    }),
  });
  assert.deepEqual(provider.triggerCharacters, ["#"]);
  const options = { force: true, signal: new AbortController().signal };
  for (const input of ["/context ", "/context so"]) {
    assert.equal(
      provider.shouldTriggerFileCompletion?.([input], 0, input.length),
      true,
    );
    await provider.getSuggestions([input], 0, input.length, options);
  }
  for (const input of [
    "/task sta",
    "/context sources extra",
    "open /context so",
    "@notes",
  ]) {
    assert.equal(
      provider.shouldTriggerFileCompletion?.([input], 0, input.length),
      false,
    );
    await provider.getSuggestions([input], 0, input.length, options);
  }
  assert.deepEqual(forces, [false, false, true, true, true, true]);
});

test("knowledge reads count only when matched results are present in observed context", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "inspector-knowledge-"));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  t.after(async () => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  });
  const agent = join(home, ".pi", "agent");
  const knowledge = join(agent, "knowledge");
  await mkdir(knowledge, { recursive: true });
  await mkdir(join(agent, "knowledge-other"));
  const unrelated = join(agent, "knowledge-other", "file.md");
  await writeFile(unrelated, "outside");
  await writeFile(join(knowledge, "private-note.md"), "private-content");
  await symlink(unrelated, join(knowledge, "outside-link.md"));

  type EventHandler = (event: unknown, ctx: unknown) => unknown;
  const handlers = new Map<string, EventHandler>();
  type Command = Parameters<ExtensionAPI["registerCommand"]>[1];
  const commands = new Map<string, Command>();
  inspector({
    on: (event: string, fn: EventHandler) => handlers.set(event, fn),
    registerCommand: (name: string, command: Command) =>
      commands.set(name, command),
  } as unknown as ExtensionAPI);
  const notifications: string[] = [];
  const ctx = {
    cwd: agent,
    sessionManager: {
      getSessionId: () => "knowledge-session",
      getSessionFile: () => join(agent, "knowledge-session.jsonl"),
    },
    ui: { notify: (message: string) => notifications.push(message) },
  };
  const emit = (name: string, event = {}) => handlers.get(name)!(event, ctx);
  const read = (toolCallId: string, path: string, extra = {}) =>
    emit("tool_result", {
      toolName: "read",
      toolCallId,
      input: { path },
      content: [{ type: "text", text: "private-content!" }],
      isError: false,
      ...extra,
    });
  await read("knowledge", "@~/.pi/agent/knowledge/private-note.md");
  await read("relative", "knowledge/private-note.md");
  await read("sibling", unrelated);
  await read("symlink", "knowledge/outside-link.md");
  await read("nested", "knowledge/private-note.md", {
    parentToolCallId: "codemode",
  });
  await read("failed", "knowledge/private-note.md", { isError: true });
  const message = (toolCallId: string) => ({
    role: "toolResult",
    toolName: "read",
    toolCallId,
    isError: toolCallId === "failed",
    content: [{ type: "text", text: "private-content!" }],
  });
  const ids = [
    "knowledge",
    "relative",
    "sibling",
    "symlink",
    "nested",
    "failed",
    "unobserved",
  ];
  emit("context_with_system", { messages: ids.slice(2).map(message) });
  emit("context_with_system", { messages: ids.map(message) });
  emit("context_with_system", { messages: ids.map(message) });
  emit("context_with_system", { messages: [] });
  await emit("session_shutdown");
  const raw = await readFile(
    join(agent, "context-inspector", "knowledge-session.json"),
    "utf8",
  );
  const { breakdown } = JSON.parse(raw);
  assert.equal(breakdown.calls, 4);
  assert.deepEqual(breakdown.sources, {
    "tool-result:read": 60,
    "knowledge-base": 16,
  });
  assert.deepEqual(breakdown.jumps, [
    { call: 2, increase: 8, contributors: { "knowledge-base": 8 } },
  ]);
  assert.doesNotMatch(
    raw,
    /private-note|private-content|outside-link|knowledge\//,
  );

  const command = commands.get("context")!;
  await command.handler(
    "sources",
    ctx as unknown as Parameters<Command["handler"]>[1],
  );
  assert.match(
    notifications.at(-1)!,
    /21\.1%  Knowledge base: ~4 tokens\/call/,
  );
});

test("codemode splits only verified copies in the visible context", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "inspector-codemode-"));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  t.after(async () => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  });
  const agent = join(home, ".pi", "agent");
  const path = join(agent, "knowledge", "private-knowledge.md");
  await mkdir(join(agent, "knowledge"), { recursive: true });
  const excerpt = "private knowledge text";
  await writeFile(path, excerpt);
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  inspector({
    on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) =>
      handlers.set(name, handler),
    registerCommand() {},
  } as unknown as ExtensionAPI);
  const ctx = {
    cwd: agent,
    sessionManager: {
      getSessionId: () => "codemode-session",
      getSessionFile: () => join(agent, "codemode-session.jsonl"),
    },
    ui: { notify() {} },
  };
  const emit = (name: string, event = {}) => handlers.get(name)!(event, ctx);
  const text = (value: string) => ({ type: "text", text: value });
  const result = (toolCallId: string, value: string) => ({
    role: "toolResult",
    toolCallId,
    toolName: "codemode",
    content: [text(value)],
  });
  const nested = (parent: string, value = excerpt, inputPath = path) =>
    emit("tool_result", {
      toolName: "read",
      toolCallId: `${parent}/1`,
      parentToolCallId: parent,
      input: { path: inputPath },
      content: [text(value)],
      isError: false,
    });
  const visible = result("copied", `Header: ${excerpt} (other output)`);
  const transformed = result("transformed", excerpt.toUpperCase());
  const duplicate = result("duplicate", `${excerpt}\n${excerpt}`);
  for (const parent of [visible, transformed, duplicate]) {
    await nested(parent.toolCallId);
    await emit("tool_result", parent);
  }
  const outside = join(agent, "outside.md");
  await writeFile(outside, "knowledge");
  const overlap = result("overlap", `knowledge\n${excerpt}\nindependent copy`);
  await nested(overlap.toolCallId);
  await nested(overlap.toolCallId, "knowledge", outside);
  await nested(overlap.toolCallId, "independent copy");
  await emit("tool_result", overlap);
  const changed = result("copied", `Edited header: ${excerpt} (other output)`);
  const calls = [
    [visible, transformed, duplicate, overlap],
    [visible],
    [changed],
  ];
  for (const messages of calls) emit("context_with_system", { messages });
  await emit("session_shutdown");
  const raw = await readFile(
    join(agent, "context-inspector", "codemode-session.json"),
    "utf8",
  );
  const { breakdown } = JSON.parse(raw);
  const estimated = calls
    .flat()
    .reduce(
      (sum, { content }) => sum + Math.ceil(content[0].text.length / 4),
      0,
    );
  const knowledge =
    2 * Math.ceil(excerpt.length / 4) +
    Math.ceil("independent copy".length / 4);
  assert.equal(breakdown.calls, 3);
  assert.deepEqual(breakdown.sources, {
    "knowledge-base": knowledge,
    "tool-result:codemode": estimated - knowledge,
  });
  assert.doesNotMatch(
    raw,
    /private-knowledge|private knowledge text|copied|fingerprint/,
  );
});

test("schema 3 persists attribution and bounded jumps without text or double counting", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "inspector-home-"));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  t.after(async () => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  });
  const directory = join(home, ".pi", "agent", "context-inspector");
  await mkdir(directory, { recursive: true });
  const snapshot = join(directory, "session-1.json");
  const legacy = {
    schemaVersion: 2,
    attemptCount: 2,
    estimatedContextTokens: 10,
    statusCounts: { "outcome unknown": 2 },
    reportedUsage: {},
  };
  await writeFile(snapshot, JSON.stringify(legacy));
  const notifications: string[] = [];
  const ctx = {
    sessionManager: {
      getSessionId: () => "session-1",
      getSessionFile: () => join(home, "session-1.jsonl"),
    },
    ui: { notify: (message: string) => notifications.push(message) },
  };
  type EventHandler = (event: unknown, ctx: unknown) => unknown;
  type Command = Parameters<ExtensionAPI["registerCommand"]>[1];
  let command: Command | undefined;
  const runtime = () => {
    const handlers = new Map<string, EventHandler>();
    inspector({
      on: (event: string, fn: EventHandler) => handlers.set(event, fn),
      registerCommand: (_name: string, view: Command) => {
        command = view;
      },
    } as unknown as ExtensionAPI);
    return (event: string, payload = {}) => handlers.get(event)?.(payload, ctx);
  };
  const secret = "not-saved-secret";
  const observe = (emit: ReturnType<typeof runtime>, resultSize: number) =>
    emit("context_with_system", {
      messages: [
        {
          role: "system",
          content: "",
          sections: {
            project_context: secret,
            skills: "1234",
            task_workflow: "abcdefgh",
            "secret-section": "a",
          },
          toolsAdded: [{ name: "read" }],
        },
        {
          role: "assistant",
          content: [
            { type: "text", text: "text" },
            { type: "toolCall", name: "read", arguments: { path: secret } },
          ],
        },
        {
          role: "toolResult",
          toolName: "read",
          content: [{ type: "text", text: "a".repeat(resultSize) }],
        },
        {
          role: "toolResult",
          toolName: "/private/path",
          content: [{ type: "text", text: "safe" }],
        },
      ],
    });
  const first = runtime();
  for (let i = 1; i <= 8; i++) {
    observe(first, i * 4);
    first("before_provider_request", { payload: secret });
  }
  first("before_provider_request", { payload: secret }); // second attempt, same logical call
  first("session_tree", { oldLeafId: "old", newLeafId: "new" });
  observe(first, 4_000);
  first("agent_end");
  await first("session_shutdown");
  const raw = await readFile(snapshot, "utf8");
  const saved = JSON.parse(raw);
  assert.equal(saved.schemaVersion, 3);
  assert.equal(saved.attemptCount, 11);
  assert.equal(saved.breakdown.calls, 9);
  assert.equal(saved.breakdown.sources["tool-result:read"], 1_036);
  assert.equal(saved.breakdown.sources["tool-result"], 9);
  assert.equal(saved.breakdown.sources["project-instructions"], 36);
  assert.equal(saved.breakdown.sources["conversation-assistant"], 9);
  assert.equal(saved.breakdown.sources["assistant-tool-call"], 9);
  assert.deepEqual(
    saved.breakdown.jumps.map(({ call }: { call: number }) => call),
    [2, 3, 4, 5, 6],
  );
  assert.ok(saved.breakdown.peak >= 1_000);
  assert.doesNotMatch(raw, /not-saved-secret|private\/path|secret-section/);

  const resumed = runtime();
  observe(resumed, 40);
  observe(resumed, 80);
  await resumed("session_shutdown");
  const merged = JSON.parse(await readFile(snapshot, "utf8"));
  assert.equal(merged.attemptCount, 11);
  assert.equal(merged.breakdown.calls, 11);
  assert.equal(merged.breakdown.sources["tool-result:read"], 1_066);
  assert.deepEqual(merged.breakdown.jumps[0], {
    call: 11,
    increase: 10,
    contributors: { "tool-result:read": 10 },
  });
  assert.equal(merged.breakdown.peak, saved.breakdown.peak);
  assert.equal(notifications.length, 0);

  assert.ok(command);
  const chartContext = ctx as unknown as Parameters<Command["handler"]>[1];
  await command.handler("sources", chartContext);
  const chart = notifications.pop()!;
  const rows = chart.split("\n").filter((line) => /^[█░▏▎▍▌▋▊▉]/.test(line));
  const total = Object.values(
    merged.breakdown.sources as Record<string, number>,
  ).reduce((sum, value) => sum + value, 0);
  const readPercent = ((100 * 1066) / total).toFixed(1);
  assert.match(chart, /full bar = 100%/);
  assert.ok(rows.every((row) => row.split(" ")[0].length === 16));
  assert.ok(
    rows[0].endsWith(`${readPercent}%  tool-result:read: ~97 tokens/call`),
  );
  assert.match(chart, /Call 11: \+10 tokens/);

  const unsupported = JSON.stringify({ ...saved, schemaVersion: 99 });
  await writeFile(snapshot, unsupported);
  const next = runtime();
  observe(next, 40);
  await next("session_shutdown");
  assert.equal(await readFile(snapshot, "utf8"), unsupported);
  assert.match(notifications[0], /preserved/);
  await writeFile(snapshot, JSON.stringify(merged));
  observe(next, 80);
  await next("session_shutdown");
  const recovered = JSON.parse(await readFile(snapshot, "utf8"));
  assert.equal(recovered.breakdown.calls, 13);
  assert.equal(recovered.breakdown.sources["tool-result:read"], 1_096);

  const second = runtime();
  const request = (emit: ReturnType<typeof runtime>, size: number) => {
    observe(emit, size);
    emit("before_provider_request");
  };
  request(first, 20);
  request(second, 40);
  await Promise.all([first("session_shutdown"), second("session_shutdown")]);
  request(second, 80);
  await second("session_shutdown");
  request(first, 100);
  await first("session_shutdown");
  const shared = JSON.parse(await readFile(snapshot, "utf8"));
  assert.equal(shared.attemptCount, 15);
  assert.deepEqual(shared.statusCounts, { "outcome unknown": 15 });
  assert.equal(shared.breakdown.calls, 17);
  assert.equal(shared.breakdown.sources["tool-result:read"], 1_156);
  assert.equal(shared.breakdown.peak, saved.breakdown.peak);
  assert.deepEqual(shared.breakdown.jumps[0], {
    call: 17,
    increase: 20,
    contributors: { "tool-result:read": 20 },
  });
  await assert.rejects(readFile(`${snapshot}.lock`), { code: "ENOENT" });
  assert.equal(notifications.length, 1);
});

test("an in-memory session ignores disk snapshots and reports an unlinked request immediately", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "inspector-ephemeral-"));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  t.after(async () => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  });
  const directory = join(home, ".pi", "agent", "context-inspector");
  await mkdir(directory, { recursive: true });
  const snapshot = join(directory, "ephemeral.json");
  const existing = JSON.stringify({
    schemaVersion: 2,
    attemptCount: 42,
    estimatedContextTokens: 0,
    statusCounts: {},
    reportedUsage: {},
  });
  await writeFile(snapshot, existing);

  type Command = Parameters<ExtensionAPI["registerCommand"]>[1];
  type Context = Parameters<Command["handler"]>[1];
  const handlers = new Map<string, (event: unknown, ctx: Context) => unknown>();
  let command: Command | undefined;
  inspector({
    on: (name: string, handler: (event: unknown, ctx: Context) => unknown) =>
      handlers.set(name, handler),
    registerCommand: (_name: string, registered: Command) => {
      command = registered;
    },
  } as unknown as ExtensionAPI);
  const messages: string[] = [];
  const ctx = {
    model: { provider: "router", id: "auto" },
    sessionManager: {
      getSessionFile: () => undefined,
      getSessionId: () => "ephemeral",
    },
    ui: { notify: (message: string) => messages.push(message) },
  } as unknown as Context;
  const emit = (name: string, event = {}) => handlers.get(name)!(event, ctx);
  emit("context_with_system", {
    messages: [{ role: "user", content: "test" }],
  });
  emit("before_provider_request"); // No agent_end for an idle warm-up.
  await emit("session_shutdown");
  await command!.handler("history", ctx);
  assert.match(
    messages.pop()!,
    /Selected model: router\/auto .* outcome unknown/,
  );
  await command!.handler("overview", ctx);
  const overview = messages.pop()!;
  assert.match(overview, /1 observed logical calls/);
  assert.match(overview, /Observed provider attempts: 1/);
  assert.match(overview, /No saved session snapshot/);
  await command!.handler("sources", ctx);
  assert.match(messages.pop()!, /current runtime/);
  assert.equal(await readFile(snapshot, "utf8"), existing);
  await rm(snapshot);
  emit("before_provider_request");
  await emit("session_shutdown");
  await assert.rejects(readFile(snapshot), { code: "ENOENT" });
  assert.deepEqual(messages, []);
});
