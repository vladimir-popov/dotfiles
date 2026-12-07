import assert from "node:assert/strict";
import { test } from "node:test";
import readOnlyModeExtension from "./index.ts";

type Handler = (...args: any[]) => any;

function createHarness(
  options: {
    tools?: string[];
    activeTools?: string[];
    confirm?: () => Promise<boolean>;
    idle?: boolean;
    draft?: string;
    denyModeChange?: string;
    toggleShortcut?: unknown;
  } = {},
) {
  const events = new Map<string, Handler>();
  let commandHandler: Handler | undefined;
  const shortcuts = new Map<string, Handler>();
  let draft = options.draft ?? "";
  let activeTools = options.activeTools ?? ["read", "bash", "write", "custom"];
  const notifications: string[] = [];
  const statuses = new Map<string, string | undefined>();
  let confirmations = 0;

  const pi = {
    events: {
      emit(channel: string, request: { deny(reason: string): void }) {
        assert.equal(channel, "tool-mode:before-change");
        if (options.denyModeChange) request.deny(options.denyModeChange);
      },
    },
    on(name: string, handler: Handler) {
      events.set(name, handler);
    },
    registerCommand(_name: string, command: { handler: Handler }) {
      commandHandler = command.handler;
    },
    registerShortcut(key: string, shortcut: { handler: Handler }) {
      shortcuts.set(key, shortcut.handler);
    },
    getActiveTools: () => [...activeTools],
    getSettings: () => ({
      "pi-modes": {
        readOnlyTools: [
          "read",
          "grep",
          "find",
          "ls",
          "web_search",
          "fetch_content",
          "get_search_content",
          "docs_search",
          "missing_custom",
        ],
        editingTools: ["write", "edit", "bash"],
        toggleShortcut: options.toggleShortcut,
      },
    }),
    setActiveTools: (tools: string[]) => {
      activeTools = [...tools];
    },
    getAllTools: () =>
      (
        options.tools ?? [
          "read",
          "grep",
          "find",
          "ls",
          "bash",
          "write",
          "custom",
        ]
      ).map((name) => ({ name })),
  };
  const context = {
    hasUI: true,
    isIdle: () => options.idle ?? true,
    ui: {
      getEditorText: () => draft,
      setEditorText: (text: string) => {
        draft = text;
      },
      notify: (message: string) => notifications.push(message),
      setStatus: (key: string, value: string | undefined) =>
        statuses.set(key, value),
      confirm: async () => {
        confirmations++;
        return options.confirm ? options.confirm() : true;
      },
    },
  };

  readOnlyModeExtension(pi as never);
  return {
    command: async (args = "") => commandHandler!(args, context),
    press: async (key: string) => {
      const handler = shortcuts.get(key);
      assert.ok(handler, `Expected shortcut ${key}`);
      await handler(context);
    },
    shortcutKeys: () => [...shortcuts.keys()],
    setActiveTools: pi.setActiveTools,
    event: (name: string) =>
      name === "session_start"
        ? () => events.get(name)!({}, context)
        : events.get(name)!,
    request: (payload: unknown) =>
      events.get("before_provider_request")!({ payload }, context),
    context,
    notifications,
    statuses,
    activeTools: () => [...activeTools],
    confirmations: () => confirmations,
  };
}

test("/ro command toggles, sets, reports, and rejects invalid arguments", async () => {
  const harness = createHarness();
  await harness.event("session_start")();
  await harness.command();
  assert.deepEqual(harness.activeTools(), ["read", "grep", "find", "ls"]);
  await harness.command(" STATUS ");
  assert.match(harness.notifications.at(-1)!, /is on/);

  await harness.command("off");
  assert.deepEqual(harness.activeTools(), ["read", "bash", "write", "custom"]);
  await harness.command("ON");
  assert.deepEqual(harness.activeTools(), ["read", "grep", "find", "ls"]);
  const stateBeforeInvalid = harness.activeTools();
  await harness.command("invalid");
  await harness.command("off extra");
  assert.deepEqual(harness.activeTools(), stateBeforeInvalid);
  assert.match(harness.notifications.at(-1)!, /Usage:/);
});

test("restores the tools active at each entry into read-only mode", async () => {
  const harness = createHarness({
    tools: ["read", "grep", "bash", "codemode"],
    activeTools: ["read", "bash"],
  });
  await harness.event("session_start")();

  const withCodemode = ["read", "bash", "codemode"];
  harness.setActiveTools(withCodemode);
  await harness.command("off");
  assert.deepEqual(harness.activeTools(), withCodemode);

  await harness.command("on");
  await harness.command("on");
  assert.deepEqual(harness.activeTools(), ["read", "grep"]);
  await harness.command("off");
  assert.deepEqual(harness.activeTools(), withCodemode);

  harness.setActiveTools(["read", "codemode"]);
  await harness.command("on");
  await harness.command("off");
  assert.deepEqual(harness.activeTools(), ["read", "codemode"]);
});

for (const idle of [true, false]) {
  test(`the configured Alt+O toggles and preserves the editor draft while ${idle ? "idle" : "working"}`, async () => {
    const draft = "Inspect the implementation.\nThen explain the trade-offs.";
    const harness = createHarness({
      idle,
      draft,
      activeTools: ["read", "write"],
      toggleShortcut: "alt+o",
    });
    await harness.event("session_start")();
    assert.deepEqual(harness.shortcutKeys(), ["alt+o"]);
    const write = () =>
      harness.event("tool_call")(
        { toolName: "write", input: {} },
        harness.context,
      );

    await harness.press("alt+o");
    assert.deepEqual(harness.activeTools(), ["read", "grep", "find", "ls"]);
    assert.equal((await write())?.block, true);
    assert.equal(harness.context.ui.getEditorText(), draft);
    await harness.command("status");
    assert.match(harness.notifications.at(-1)!, /is on/);

    await harness.press("alt+o");
    assert.deepEqual(harness.activeTools(), ["read", "write"]);
    assert.equal(await write(), undefined);
    assert.equal(harness.context.ui.getEditorText(), draft);
  });
}

test("Alt+R remains the default when no shortcut is configured", async () => {
  const harness = createHarness();
  await harness.event("session_start")();
  assert.deepEqual(harness.shortcutKeys(), ["alt+r"]);
  await harness.press("alt+r");
  assert.deepEqual(harness.activeTools(), ["read", "grep", "find", "ls"]);
});

test("an empty or non-string shortcut warns and falls back to Alt+R", async () => {
  for (const toggleShortcut of [" ", 42]) {
    const harness = createHarness({ toggleShortcut });
    await harness.event("session_start")();
    assert.deepEqual(harness.shortcutKeys(), ["alt+r"]);
    assert.match(harness.notifications.at(-1)!, /pi-modes\.toggleShortcut/);
  }
});

test("the footer lists only declarations in the latest request", async () => {
  const ci = "mcp__gitlab__glab_ci_status";
  const harness = createHarness({ activeTools: ["read", "bash", "codemode"] });
  await harness.event("session_start")();
  const status = () => harness.statuses.get("pi-modes");
  assert.equal(status(), undefined);

  const first = {
    messages: [
      { role: "assistant", tool_calls: [{ function: { name: "old" } }] },
    ],
    tools: [
      {
        type: "function",
        function: { name: "codemode", description: "Can reach bash" },
      },
      { type: "function", function: { name: "tool_search" } },
    ],
  };
  assert.equal(harness.request(first), undefined);
  assert.equal(status(), "Tools: codemode, tool_search");
  harness.setActiveTools(["read", "bash", "codemode", ci]);
  assert.equal(status(), "Tools: codemode, tool_search");

  harness.request({ tools: [...first.tools, { function: { name: ci } }] });
  assert.equal(status(), `Tools: codemode, tool_search, ${ci}`);
  await harness.command("on");
  assert.equal(status(), `Tools: codemode, tool_search, ${ci}`);
  harness.request({ tools: [{ name: "read" }] });
  assert.equal(status(), "Tools: read");
  await harness.event("session_start")();
  assert.equal(status(), undefined);
});

test("an external veto blocks every toggle and explains the restriction", async () => {
  const reason = "The task phase controls tool access in this session.";
  const harness = createHarness({
    activeTools: ["read", "write"],
    denyModeChange: reason,
  });
  await harness.event("session_start")();
  harness.setActiveTools(["read"]);
  for (const attempt of [
    () => harness.press("alt+r"),
    ...["on", "off", "toggle", ""].map((args) => () => harness.command(args)),
  ]) {
    await attempt();
    assert.equal(harness.notifications.at(-1), `Mode unchanged: ${reason}`);
    assert.deepEqual(harness.activeTools(), ["read"]);
  }
  await harness.command("status");
  assert.equal(harness.notifications.at(-1), reason);
});

test("the footer replays Responses tool changes and ignores user or historical calls", () => {
  const harness = createHarness();
  const remove = (name: string) =>
    `The following tools are no longer available. Do not call them:\n- ${name}`;
  harness.request({
    input: [
      {
        type: "additional_tools",
        role: "developer",
        tools: [{ name: "read" }, { name: "bash" }],
      },
      {
        role: "developer",
        content: `Earlier instructions.\n\n${remove("bash")}`,
      },
      {
        type: "tool_search_output",
        tools: [{ name: "grep" }, { name: "read" }],
      },
      { type: "function_call", name: "historical" },
      { role: "user", content: remove("grep") },
    ],
  });
  assert.equal(harness.statuses.get("pi-modes"), "Tools: read, grep");
});

test("the footer replays Anthropic tool changes and excludes deferred definitions", () => {
  const harness = createHarness();
  harness.request({
    tools: [
      { name: "Read" },
      { name: "Bash" },
      { name: "placeholder", defer_loading: true },
    ],
    messages: [
      {
        role: "system",
        content: [
          {
            type: "tool_removal",
            tool: { type: "tool_reference", name: "Bash" },
          },
          {
            type: "tool_addition",
            tool: { type: "tool_definition", definition: { name: "Grep" } },
          },
        ],
      },
    ],
  });
  assert.equal(harness.statuses.get("pi-modes"), "Tools: Read, Grep");
});

test("the footer handles nested declarations, empty and unknown payloads", () => {
  const harness = createHarness();
  const cases = [
    [
      { config: { tools: [{ functionDeclarations: [{ name: "google" }] }] } },
      "google",
    ],
    [{ toolConfig: { tools: [{ toolSpec: { name: "bedrock" } }] } }, "bedrock"],
    [
      {
        context: {
          messages: [{ role: "system", toolsAdded: [{ name: "gateway" }] }],
        },
      },
      "gateway",
    ],
    [
      {
        messages: [{ role: "system", tools: [{ function: { name: "kimi" } }] }],
      },
      "kimi",
    ],
    [{ input: [] }, "none"],
    [{ tools: [{ name: "read" }], tool_choice: "none" }, "none"],
    [{ unrecognized: true }, "?"],
  ] as const;
  for (const [payload, expected] of cases) {
    harness.request(payload);
    assert.equal(harness.statuses.get("pi-modes"), `Tools: ${expected}`);
  }
});

test("read-only mode permits configured research tools and blocks other tools", async () => {
  const harness = createHarness({
    tools: ["read", "grep", "find", "ls", "bash", "write", "docs_search"],
  });
  await harness.event("session_start")();
  await harness.command("on");
  const toolCall = harness.event("tool_call");
  for (const toolName of ["read", "grep", "find", "ls", "docs_search"]) {
    assert.equal(
      await toolCall({ toolName, input: {} }, harness.context),
      undefined,
    );
  }
  for (const toolName of ["write", "edit", "custom"]) {
    assert.equal(
      (await toolCall({ toolName, input: {} }, harness.context))?.block,
      true,
    );
  }
});

test("configured web and custom tools work when present and absent", async () => {
  const harness = createHarness({
    tools: [
      "read",
      "bash",
      "web_search",
      "fetch_content",
      "get_search_content",
      "docs_search",
    ],
  });
  await harness.event("session_start")();
  await harness.command("on");
  const toolCall = harness.event("tool_call");
  for (const toolName of [
    "web_search",
    "fetch_content",
    "get_search_content",
  ]) {
    assert.equal(
      await toolCall({ toolName, input: {} }, harness.context),
      undefined,
    );
  }
  assert.equal(
    await toolCall({ toolName: "docs_search", input: {} }, harness.context),
    undefined,
  );
  assert.equal(
    await toolCall({ toolName: "missing_custom", input: {} }, harness.context),
    undefined,
  );
  assert.deepEqual(harness.activeTools(), [
    "read",
    "web_search",
    "fetch_content",
    "get_search_content",
    "docs_search",
  ]);
});

test("Bash approval is requested for each exact command and cannot authorize a changed command", async () => {
  let approve = true;
  const harness = createHarness({ confirm: async () => approve });
  await harness.event("session_start")();
  await harness.command("on");
  const toolCall = harness.event("tool_call");

  assert.equal(
    await toolCall(
      { toolName: "bash", input: { command: "pwd" } },
      harness.context,
    ),
    undefined,
  );
  approve = false;
  assert.equal(
    (
      await toolCall(
        { toolName: "bash", input: { command: "pwd" } },
        harness.context,
      )
    )?.block,
    true,
  );
  assert.equal(harness.confirmations(), 2);

  let resolveConfirmation!: (approved: boolean) => void;
  const pendingHarness = createHarness({
    confirm: () =>
      new Promise((resolve) => {
        resolveConfirmation = resolve;
      }),
  });
  await pendingHarness.event("session_start")();
  await pendingHarness.command("on");
  const input = { command: "pwd" };
  const pending = pendingHarness.event("tool_call")(
    { toolName: "bash", input },
    pendingHarness.context,
  );
  input.command = "rm -rf target";
  resolveConfirmation(true);
  assert.equal((await pending)?.block, true);
});

test("Bash remains blocked without an interactive UI", async () => {
  const harness = createHarness();
  await harness.event("session_start")();
  await harness.command("on");
  const result = await harness.event("tool_call")(
    { toolName: "bash", input: { command: "pwd" } },
    { ...harness.context, hasUI: false },
  );
  assert.equal(result?.block, true);
  assert.equal(harness.confirmations(), 0);
});
