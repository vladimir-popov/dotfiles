import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { findFiles } from "./file-references.ts";
import { readPreview } from "./viewer.ts";
import { findMatches, lowerBound, matchColumns, visibleHighlights } from "./search.ts";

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

test("search maps partial matches to whole graphemes when revealing and painting", () => {
  const line = "界AA👩‍💻BCDE";
  const matches = findMatches([line], "💻");
  const measure = (grapheme: string) => (grapheme === "界" || grapheme === "👩‍💻" ? 2 : 1);
  assert.deepEqual(matchColumns(line, matches[0], measure), { start: 4, end: 6 });
  // Panning cuts the leading wide glyph; it does not occupy cells in the rendered slice.
  assert.deepEqual(visibleHighlights(line, matches, 0, 0, 1, 7, measure), [
    { start: 2, end: 4, current: true },
  ]);
  assert.deepEqual(visibleHighlights(line, matches, 0, 0, 0, 5, measure), []);
});

test("search clips and merges dense matches in a horizontally panned line", () => {
  const line = "x".repeat(512 * 1024);
  const matches = findMatches([line], "xx");
  assert.deepEqual(visibleHighlights(line, matches, 250_002, 0, 500_001, 9, () => 1), [
    { start: 0, end: 3, current: false },
    { start: 3, end: 5, current: true },
    { start: 5, end: 9, current: false },
  ]);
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

test("unquoted hidden directory paths do not resolve to a similarly named file", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-file-preview-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const dir of [".github/workflows", "workflows"]) {
    await mkdir(join(cwd, dir), { recursive: true });
    await writeFile(join(cwd, dir, "ci.yml"), "");
  }
  const files = await findFiles([message("user", "See .github/workflows/ci.yml:42.")], cwd);
  assert.deepEqual(files.map(({ path, line }) => [path, line]), [
    [join(cwd, ".github", "workflows", "ci.yml"), 42],
  ]);
});

test("edit/write paths support Pi's @ prefix, Unicode spaces and file URLs", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-file-preview-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const written = join(cwd, "written file.txt");
  await writeFile(written, "");
  await writeFile(join(cwd, "note file.txt"), "");
  const files = await findFiles([
    message("user", "See `note file.txt:3`."),
    message("assistant", [
      { type: "toolCall", name: "edit", arguments: { path: "@note\u202Ffile.txt" } },
      { type: "toolCall", name: "write", arguments: { path: "file:///%not-an-escape" } },
      { type: "toolCall", name: "write", arguments: { path: pathToFileURL(written).href } },
    ]),
  ], cwd);
  assert.deepEqual(files.map(({ label, line, edited }) => [label, line, edited]), [
    ["note file.txt", 3, true],
    ["written file.txt", undefined, true],
  ]);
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
