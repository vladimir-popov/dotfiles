import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import test from "node:test";
import install from "./index.ts";

type Shortcut = Parameters<ExtensionAPI["registerShortcut"]>[1];
type Command = Parameters<ExtensionAPI["registerCommand"]>[1];

function setup(config: unknown, mode = "tui") {
  const shortcuts = new Map<string, Shortcut>();
  const commands = new Map<string, Command>();
  const notices: unknown[][] = [];
  const sent: unknown[][] = [];
  const registered = [{ name: "preview-files", source: "extension" }];
  let idle = true;
  let reloads = 0;
  const ctx = {
    mode,
    ui: { notify: (...args: unknown[]) => notices.push(args) },
    isIdle: () => idle,
    reload: async () => { reloads++; },
  };
  const pending: Array<() => void> = [];
  install({
    on: (event: string, handler: (event: unknown, ctx: unknown) => void) => {
      assert.equal(event, "session_start");
      pending.push(() => handler({ type: event }, ctx));
    },
    getSettings: () => ({ "command-shortcuts": config }),
    registerShortcut: (key: string, shortcut: Shortcut) => shortcuts.set(key, shortcut),
    registerCommand: (name: string, command: Command) => commands.set(name, command),
    getCommands: () => [
      ...registered,
      ...Array.from(commands.keys(), (name) => ({ name, source: "extension" })),
    ],
    sendUserMessage: async (text: string, options: unknown) => {
      sent.push([text, options]);
      const command = commands.get(text.slice(1));
      if (command) await command.handler("", ctx as Parameters<Command["handler"]>[1]);
    },
  } as unknown as ExtensionAPI);
  pending.forEach((start) => start());
  return {
    shortcuts, registered, notices, sent,
    setIdle: (value: boolean) => { idle = value; },
    reloadCount: () => reloads,
    async press(key: string) {
      const shortcut = shortcuts.get(key);
      assert.ok(shortcut, `No registered shortcut for ${key}`);
      await shortcut.handler(ctx as ExtensionContext);
    },
  };
}

test("invokes the configured extension command with its arguments", async () => {
  const host = setup({ "alt+o": "/preview-files", "alt+shift+o": "/preview-files bat" });
  host.registered.unshift({ name: "open-in-nvim", source: "extension" });
  await host.press("alt+o");
  await host.press("alt+shift+o");
  assert.deepEqual(host.sent, [
    ["/preview-files", { expandPromptTemplates: true }],
    ["/preview-files bat", { expandPromptTemplates: true }],
  ]);
});

test("does not send a missing command or a prompt template to the model", async () => {
  const host = setup({ "alt+o": "/preview-files" });
  host.registered[0].source = "prompt";
  await host.press("alt+o");
  host.registered.length = 0;
  await host.press("alt+o");
  const warning = ["/preview-files is not available in this session.", "warning"];
  assert.deepEqual(host.notices, [warning, warning]);
  assert.deepEqual(host.sent, []);
});

test("bridges /reload through a command and reloads only while idle", async () => {
  const host = setup({ "alt+r": "/reload" });
  host.setIdle(false);
  await host.press("alt+r");
  assert.equal(host.reloadCount(), 0);
  assert.deepEqual(host.notices, [["Wait for Pi to finish before reloading.", "warning"]]);
  host.setIdle(true);
  await host.press("alt+r");
  assert.equal(host.reloadCount(), 1);
  assert.deepEqual(host.sent.at(-1), ["/reload-local", { expandPromptTemplates: true }]);
});

test("skips disabled and malformed entries without discarding valid bindings", () => {
  const host = setup({ "alt+o": null, "alt+r": "/reload", "alt+t": "plain text" });
  assert.deepEqual([...host.shortcuts.keys()], ["alt+r"]);
  assert.equal(host.notices.length, 1);
  assert.match(String(host.notices[0][0]), /alt\+t/);
  assert.equal(setup({ "alt+r": "/reload" }, "rpc").shortcuts.size, 0);
});
