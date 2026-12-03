import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";

/** Supported non-interactive text viewers. */
export type Viewer = "bat" | "cat";

/** Renderable source lines and the program that produced them. */
export type Preview = { lines: string[]; viewer: Viewer };

const exec = promisify(execFile);
const maxFileBytes = 512 * 1024;
const maxOutputBytes = 4 * 1024 * 1024;

/** Produces a bounded text preview without a shell or pager.
 * Falls back from bat only if it cannot be found. Keeps bat's SGR styles but
 * drops non-styling terminal controls. An optional theme applies only to bat.
 */
export async function readPreview(
  path: string,
  preferred: Viewer,
  signal?: AbortSignal,
  batTheme?: string,
): Promise<Preview> {
  const info = await stat(path);
  if (!info.isFile()) throw new Error("Not a regular file.");
  if (info.size > maxFileBytes)
    throw new Error("File exceeds the 512 KiB preview limit.");
  let viewer = preferred;
  let stdout: string;
  const options = {
    signal,
    timeout: 3000,
    maxBuffer: maxOutputBytes,
    encoding: "utf8" as const,
  };
  const run = async (command: Viewer, args: string[]) => {
    try {
      return (await exec(command, args, options)).stdout;
    } catch (error) {
      const failure = error as NodeJS.ErrnoException & { killed?: boolean };
      if (signal?.aborted || failure.code === "ENOENT") throw error;
      if (failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
        throw new Error("Viewer output exceeds the 4 MiB preview limit.");
      }
      if (failure.killed) throw new Error(`${command} timed out.`);
      throw new Error(
        `${command} could not read this file (exit ${failure.code ?? "unknown"}).`,
      );
    }
  };
  if (viewer === "bat") {
    try {
      stdout = await run("bat", [
        "--no-config",
        "--color=always",
        "--decorations=never",
        "--paging=never",
        "--wrap=never",
        "--tabs=4",
        ...(batTheme ? [`--theme=${batTheme}`] : []),
        "--",
        path,
      ]);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      viewer = "cat";
      stdout = await run("cat", ["--", path]);
    }
  } else {
    stdout = await run("cat", ["--", path]);
  }
  if (stdout.includes("\0"))
    throw new Error("Binary files cannot be previewed as text.");
  const lines = stdout
    .replace(/\r\n/g, "\n")
    .replace(/\n$/, "")
    .split("\n")
    .map((line) =>
      line.replace(/\x1b\[[\d;:]*m|[\x00-\x1f\x7f-\x9f]/g, (token) => {
        if (token === "\t") return "    ";
        return viewer === "bat" && token.length > 1 ? token : "";
      }),
    );
  return { lines, viewer };
}
