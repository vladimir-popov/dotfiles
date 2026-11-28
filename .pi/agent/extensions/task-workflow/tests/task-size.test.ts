import assert from "node:assert/strict";
import { once } from "node:events";
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { it, type TestContext } from "node:test";
import { anchoredDirectoryBackend } from "../src/anchored-directory.ts";
import { formatTaskSize, measureDirectoryBytes } from "../src/task-size.ts";

function fixture(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "task-size-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

it("sums logical bytes by file entry and skips symlinks", async (t) => {
  const root = fixture(t);
  const task = join(root, "task");
  mkdirSync(task);
  assert.equal(await measureDirectoryBytes(task), 0);

  const nested = join(task, ".hidden", "baselines");
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(task, "state.json"), "{}");
  writeFileSync(join(task, ".hidden-file"), "é");
  const data = join(nested, "data");
  writeFileSync(data, "");
  truncateSync(data, 64 * 1024);
  linkSync(data, join(task, "hardlink"));
  writeFileSync(join(root, "outside"), "not counted");
  symlinkSync(join(root, "outside"), join(task, "file-link"), "file");
  symlinkSync(root, join(task, "directory-link"), "dir");
  symlinkSync(join(root, "missing"), join(task, "dangling-link"), "file");

  assert.equal(await measureDirectoryBytes(task), 2 * 64 * 1024 + 4);
  const directoryLink = join(task, "directory-link");
  assert.equal(await measureDirectoryBytes(directoryLink), undefined);
  assert.equal(await measureDirectoryBytes(directoryLink + sep), undefined);
  assert.equal(
    await measureDirectoryBytes(join(task, "state.json")),
    undefined,
  );
  assert.equal(await measureDirectoryBytes(join(root, "missing")), undefined);
});

it(
  "skips a filesystem socket without opening it",
  { skip: process.platform === "win32" },
  async (t) => {
    const { createServer } = await import("node:net");
    const root = fixture(t);
    const server = createServer();
    server.listen(join(root, "socket"));
    await once(server, "listening");
    try {
      writeFileSync(join(root, "regular"), "123");
      assert.equal(await measureDirectoryBytes(root), 3);
    } finally {
      server.close();
      await once(server, "close");
    }
  },
);

it("discards the total if an entry disappears after listing", async (t) => {
  const root = fixture(t);
  writeFileSync(join(root, "present"), "counted before failure");
  const vanished = join(root, "vanished");
  writeFileSync(vanished, "removed during the walk");
  const backend = await anchoredDirectoryBackend();
  const names = backend.names;
  t.mock.method(backend, "names", async (fd: number) => {
    const listed = await names(fd);
    rmSync(vanished);
    return listed.sort(Buffer.compare);
  });
  assert.equal(await measureDirectoryBytes(root), undefined);
});

for (const location of ["root", "child"]) {
  it(`refuses to list a ${location} directory replaced after lstat`, async (t) => {
    const fixtureRoot = fixture(t);
    const root = join(fixtureRoot, "task");
    const outside = join(fixtureRoot, "outside");
    const replaced = location === "root" ? root : join(root, "child");
    mkdirSync(replaced, { recursive: true });
    mkdirSync(outside);
    writeFileSync(join(outside, "external"), "outside the task");

    const backend = await anchoredDirectoryBackend();
    const replace = () => {
      renameSync(replaced, join(fixtureRoot, "original"));
      symlinkSync(outside, replaced, "dir");
    };
    if (location === "root") {
      const lstat = fs.lstat;
      t.mock.method(fs, "lstat", async (path: string) => {
        const stat = await lstat(path);
        if (path === replaced) replace();
        return stat;
      });
    } else {
      const inspect = backend.entry;
      t.mock.method(backend, "entry", async (fd: number, name: Buffer) => {
        const entry = await inspect(fd, name);
        if (name.toString() === "child") replace();
        return entry;
      });
    }
    const listings = t.mock.method(backend, "names");
    assert.equal(await measureDirectoryBytes(root), undefined);
    assert.equal(listings.mock.callCount(), location === "root" ? 0 : 1);
  });
}

for (const location of ["root", "child"]) {
  it(`anchors listing and file metadata across temporary ${location} symlink replacements`, async (t) => {
    const fixtureRoot = fixture(t);
    const root = join(fixtureRoot, "task");
    const outside = join(fixtureRoot, "outside");
    const replaced = location === "root" ? root : join(root, "child");
    const original = join(fixtureRoot, "original");
    mkdirSync(replaced, { recursive: true });
    mkdirSync(outside);
    writeFileSync(join(replaced, "data"), "123");
    writeFileSync(join(outside, "data"), "outside the task");
    writeFileSync(join(outside, "outside-only"), "outside the task");

    let swaps = 0;
    async function swapped<T>(visit: () => Promise<T>): Promise<T> {
      renameSync(replaced, original);
      symlinkSync(outside, replaced, "dir");
      swaps++;
      try {
        return await visit();
      } finally {
        rmSync(replaced);
        renameSync(original, replaced);
      }
    }

    const backend = await anchoredDirectoryBackend();
    const { names, entry } = backend;
    let listings = 0;
    t.mock.method(backend, "names", async (fd: number) => {
      listings++;
      if (location === "child" && listings === 1) return names(fd);
      return swapped(() => names(fd));
    });
    t.mock.method(backend, "entry", async (fd: number, name: Buffer) => {
      if (name.toString() !== "data") return entry(fd, name);
      return swapped(() => entry(fd, name));
    });
    assert.equal(await measureDirectoryBytes(root), 3);
    assert.equal(swaps, 2);
  });
}

it("formats byte and binary units with at most one decimal", () => {
  const examples = [
    [undefined, "—"],
    [0, "0 B"],
    [842, "842 B"],
    [1023, "1023 B"],
    [1024, "1 KiB"],
    [1536, "1.5 KiB"],
    [1535, "1.5 KiB"],
    [1024 ** 2 - 64, "1023.9 KiB"],
    [1024 ** 2 - 1, "1 MiB"],
    [12 * 1024 ** 2, "12 MiB"],
    [1024 ** 3, "1 GiB"],
  ] as const;
  for (const [bytes, expected] of examples)
    assert.equal(formatTaskSize(bytes), expected, String(bytes));
});
