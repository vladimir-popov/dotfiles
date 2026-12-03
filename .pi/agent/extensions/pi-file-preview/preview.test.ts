import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import installShortcut from "../file-open-shortcut.ts";
import { findFiles } from "./file-references.ts";
import { readPreview } from "./viewer.ts";
import { findMatches, lowerBound } from "./search.ts";

test("search matches literal text case-insensitively with source offsets", () => {
  const matches = findMatches(["界A.b a.B a-b", "no match", "😀a.b"], "A.b");
  assert.deepEqual(matches, [
    { row: 0, start: 1, end: 4 },
    { row: 0, start: 5, end: 8 },
    { row: 2, start: 2, end: 5 },
  ]);
  assert.equal(lowerBound(matches, 0), 0);
  assert.equal(lowerBound(matches, 1), 2);
  assert.equal(lowerBound(matches, 2), 2);
  assert.equal(lowerBound(matches, 3), matches.length);
  assert.deepEqual(findMatches(["foo"], ""), []);
  assert.deepEqual(findMatches(["foo"], "foobar"), []);
});

const message = (role: string, content: unknown) => ({
  type: "message",
  message: { role, content },
});

test("finds existing local files from the latest exchange and marks edit/write paths", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-file-preview-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, "src"));
  await mkdir(join(cwd, "directory.ts"));
  const names = [
    "src/a.ts",
    "from user.txt",
    "with space.ts",
    "edited.txt",
    "old.ts",
    "external.ts",
    "tool.ts",
  ];
  await Promise.all(names.map((path) => writeFile(join(cwd, path), "")));
  const files = await findFiles(
    [
      message("user", "old.ts"),
      message("user", [
        { type: "text", text: "Review `from user.txt` and ./src/a.ts" },
      ]),
      message("assistant", [
        { type: "toolCall", name: "write", arguments: { path: "edited.txt" } },
        { type: "toolCall", name: "edit", arguments: { path: "./src/a.ts" } },
      ]),
      message("toolResult", [{ type: "text", text: "tool.ts" }]),
      message("assistant", [
        {
          type: "text",
          text: "src/a.ts, then [position](./src/a.ts:42) and [space](with%20space.ts#L3). https://host/external.ts [remote](https://host/external.ts) missing.ts directory.ts",
        },
        { type: "thinking", thinking: "old.ts" },
      ]),
    ],
    cwd,
  );
  assert.deepEqual(
    files.map(({ label, line, edited }) => [label, line, edited]),
    [
      ["src/a.ts", 42, true],
      ["with space.ts", 3, false],
      ["from user.txt", undefined, false],
      ["edited.txt", undefined, true],
    ],
  );
});

test("cat is plain and bat falls back only when absent", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pi-file-preview-"));
  const previousPath = process.env.PATH;
  t.after(async () => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    await rm(dir, { recursive: true, force: true });
  });
  const file = join(dir, "-file.txt");
  await writeFile(file, "one\r\n\t\x1b[31mcolored\x1b[0m\x07\n\n");
  await symlink("/bin/cat", join(dir, "cat"));
  process.env.PATH = dir;
  const expected = { viewer: "cat", lines: ["one", "    colored", ""] };
  assert.deepEqual(await readPreview(file, "cat"), expected);
  assert.deepEqual(await readPreview(file, "bat"), expected);
  await symlink("/usr/bin/false", join(dir, "bat"));
  await assert.rejects(readPreview(file, "bat"), /bat could not read/);
  await assert.rejects(readPreview(dir, "cat"), /Not a regular file/);
  await writeFile(file, Buffer.alloc(512 * 1024 + 1));
  await assert.rejects(readPreview(file, "cat"), /512 KiB/);
});

test("Alt+O selects an available extension command without sending a prompt otherwise", async (t) => {
  const socket = process.env.PI_NVIM_SOCKET;
  t.after(() => {
    if (socket === undefined) delete process.env.PI_NVIM_SOCKET;
    else process.env.PI_NVIM_SOCKET = socket;
  });
  const dispatched: unknown[][] = [];
  const notices: string[] = [];
  let commands = ["open-in-nvim", "preview-files"];
  type Shortcut = Parameters<ExtensionAPI["registerShortcut"]>[1];
  let handler: Shortcut["handler"] | undefined;
  installShortcut({
    registerShortcut: (key: string, shortcut: Shortcut) => {
      assert.equal(key, "alt+o");
      handler = shortcut.handler;
    },
    getCommands: () => commands.map((name) => ({ name, source: "extension" })),
    sendUserMessage: async (...args: unknown[]) => {
      dispatched.push(args);
    },
  } as unknown as ExtensionAPI);
  assert.ok(handler);
  const ctx = {
    ui: { notify: (text: string) => notices.push(text) },
  } as unknown as Parameters<typeof handler>[0];
  delete process.env.PI_NVIM_SOCKET;
  await handler(ctx);
  process.env.PI_NVIM_SOCKET = "/tmp/pi-nvim.sock";
  await handler(ctx);
  commands = ["preview-files"];
  await handler(ctx);
  commands = [];
  await handler(ctx);
  assert.deepEqual(
    dispatched,
    ["/preview-files", "/open-in-nvim", "/preview-files"].map((command) => [
      command,
      { expandPromptTemplates: true },
    ]),
  );
  assert.equal(notices.length, 1);
});
