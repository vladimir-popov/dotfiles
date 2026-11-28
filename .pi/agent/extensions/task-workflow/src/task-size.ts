import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import { resolve } from "node:path";
import {
  anchoredDirectoryBackend,
  directoryFlags,
} from "./anchored-directory.ts";

/**
 * Take a best-effort snapshot of a real directory's logical regular-file bytes.
 * Count each file entry and skip links and special files. Return undefined for
 * invalid roots, detected directory replacements, or failed filesystem reads.
 * Traversal is descriptor-relative; unsupported hosts return undefined.
 */
export async function measureDirectoryBytes(
  directory: string,
): Promise<number | undefined> {
  try {
    // Strip trailing separators so lstat also rejects a directory symlink there.
    const root = resolve(directory);
    const entry = await fs.lstat(root);
    if (!entry.isDirectory()) return undefined;

    const backend = await anchoredDirectoryBackend();
    const handle = await fs.open(root, directoryFlags);
    try {
      checkDirectory(await handle.stat(), entry);
      const sum = async (fd: number): Promise<number> => {
        let bytes = 0;
        for (const name of await backend.names(fd)) {
          const child = await backend.entry(fd, name);
          if (child === "directory")
            bytes += await backend.descend(fd, name, sum);
          else if (child !== undefined) bytes += child;
        }
        return bytes;
      };
      const bytes = await sum(handle.fd);
      checkDirectory(await fs.lstat(root), entry);
      return bytes;
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

function checkDirectory(actual: Stats, expected: Stats): void {
  if (
    !actual.isDirectory() ||
    actual.dev !== expected.dev ||
    actual.ino !== expected.ino
  )
    throw new Error("Task size directory changed during measurement");
}

const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB", "ZiB", "YiB"];

/** Format logical bytes with compact binary units, or `—` when unavailable. */
export function formatTaskSize(bytes: number | undefined): string {
  if (bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;

  let unit = 0;
  let value = bytes;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const rounded = Math.round(value * 10) / 10;
  if (rounded === 1024 && unit < units.length - 1)
    return `1 ${units[unit + 1]}`;
  return `${rounded} ${units[unit]}`;
}
