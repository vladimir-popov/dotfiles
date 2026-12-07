// Path matching adapted from pi-nvim/pi/open-picker.ts; no runtime dependency on pi-nvim.
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** An existing regular file from the latest exchange and its optional 1-based line. */
export type FileReference = {
  path: string;
  label: string;
  line?: number;
  edited: boolean;
};

type Mention = { path: string; line?: number };
const extensions =
  "c|cc|cpp|cs|css|csv|cjs|cts|go|h|hpp|html|java|js|json|jsonc|jsx|lua|md|mjs|mts|php|py|rb|rs|scss|sh|sql|svg|toml|ts|tsx|txt|vue|xml|yaml|yml|zig";
const paths = new RegExp(
  `(?<![\\w@.+/-])(?:~?/|\\.\\.?/)[\\w@.+/-]+(?::\\d+)?|(?<![\\w@.+/-])\\.[\\w.+-]+(?:/[\\w@.+/-]+)?(?::\\d+)?|(?:[\\w@.+-]+/)*[\\w@.+-]+\\.(?:${extensions})(?![\\w-])(?::\\d+)?`,
  "g",
);
const external = /^(?:[a-z][a-z\d+.-]*:\/\/|\/\/|[#?])/i;

function extractMentions(text: string): Mention[] {
  const matches: Array<{ value: string; index: number }> = [];
  const mask = (s: string) => " ".repeat(s.length);
  const scanPaths = (s: string, offset = 0) => {
    for (const match of s.matchAll(paths)) {
      matches.push({
        value: match[0].replace(/\.+$/, ""),
        index: offset + match.index,
      });
    }
  };
  const prose = text
    .replace(
      /\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+[^)]*)?\)/g,
      (raw, target: string, index: number) => {
        const destination = target.replace(/^<|>$/g, "");
        let value = destination.split(/[?#]/, 1)[0];
        if (
          external.test(destination) ||
          /^[a-z][a-z\d+.-]*:(?!\d+$)/i.test(value)
        )
          return mask(raw);
        try {
          value = decodeURIComponent(value);
        } catch {
          // Keep a literal percent sign in non-URI paths.
        }
        const line = destination.match(/#L(\d+)(?:-L\d+)?$/i)?.[1];
        if (line && !/:\d+$/.test(value)) value += `:${line}`;
        matches.push({ value, index });
        return mask(raw);
      },
    )
    .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s)`]+/gi, mask)
    .replace(
      /(`+)([\s\S]*?)\1/g,
      (raw, _ticks, content: string, index: number) => {
        const value = content.trim();
        if (/^(?:~\/)?[\p{L}\p{N}_.@/ +\-]+(?::\d+)?$/u.test(value))
          matches.push({ value, index });
        else scanPaths(content, index);
        return mask(raw);
      },
    );
  scanPaths(prose);
  return matches
    .sort((a, b) => a.index - b.index)
    .flatMap(({ value }) => {
      const [, path, position] = /^(.*?)(?::(\d+))?$/.exec(value) ?? [];
      if (!path || external.test(path)) return [];
      const line = Number(position);
      return [
        { path, ...(Number.isSafeInteger(line) && line > 0 ? { line } : {}) },
      ];
    });
}

// Mirror Pi's edit/write path normalization without importing a private SDK module.
function normalizeToolPath(path: string): string {
  const normalized = path
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ")
    .replace(/^@/, "");
  if (process.platform === "win32" && !normalized.includes("\\")) {
    const drive = /^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i.exec(normalized);
    if (drive)
      return `${drive[1].toUpperCase()}:\\${(drive[2] ?? "").replaceAll("/", "\\")}`;
  }
  return normalized.startsWith("file://") ? fileURLToPath(normalized) : normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Scans the latest user message and subsequent assistant messages on the active branch.
 * Resolves paths against cwd, deduplicates normalized paths, and skips missing/non-regular files.
 * Newest messages come first; edit/write paths use Pi's tool path syntax and follow prose mentions
 * unless the same file is already listed.
 */
export async function findFiles(
  branch: readonly unknown[],
  cwd: string,
): Promise<FileReference[]> {
  const entries = branch.flatMap((entry) =>
    isRecord(entry) && entry.type === "message" && isRecord(entry.message)
      ? [entry.message]
      : [],
  );
  const start = entries.findLastIndex(({ role }) => role === "user");
  const mentions: Mention[] = [];
  const editedPaths: string[] = [];
  for (const { role, content } of entries.slice(Math.max(start, 0)).reverse()) {
    if (role !== "user" && role !== "assistant") continue;
    if (typeof content === "string") {
      for (const mention of extractMentions(content)) mentions.push(mention);
    } else if (Array.isArray(content)) {
      for (const block of content) {
        if (!isRecord(block)) continue;
        if (block.type === "text" && typeof block.text === "string") {
          for (const mention of extractMentions(block.text))
            mentions.push(mention);
        } else if (
          role === "assistant" &&
          block.type === "toolCall" &&
          (block.name === "edit" || block.name === "write") &&
          isRecord(block.arguments) &&
          typeof block.arguments.path === "string" &&
          block.arguments.path
        ) {
          editedPaths.push(block.arguments.path);
        }
      }
    }
  }

  const files = new Map<string, FileReference>();
  const add = ({ path, line }: Mention, edited: boolean) => {
    if (path === "~") path = homedir();
    else if (path.startsWith("~/") || (process.platform === "win32" && path.startsWith("~\\")))
      path = join(homedir(), path.slice(2));
    const absolute = resolve(cwd, path);
    const entry = files.get(absolute);
    if (entry) {
      entry.line ??= line;
      entry.edited ||= edited;
    } else {
      const local = relative(cwd, absolute);
      const label =
        local === ".." || local.startsWith(`..${sep}`) ? absolute : local;
      files.set(absolute, { path: absolute, label, line, edited });
    }
  };
  for (const mention of mentions) add(mention, false);
  for (const path of editedPaths) {
    // History can also contain failed calls with malformed file URLs.
    let normalized: string;
    try {
      normalized = normalizeToolPath(path);
    } catch {
      continue;
    }
    add({ path: normalized }, true);
  }
  const result: FileReference[] = [];
  for (const file of files.values()) {
    if (
      await stat(file.path).then(
        (info) => info.isFile(),
        () => false,
      )
    )
      result.push(file);
  }
  return result;
}
