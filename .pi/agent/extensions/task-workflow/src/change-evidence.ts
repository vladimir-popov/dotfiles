import { createHash } from "node:crypto";
import {
  constants as fsConstants,
  promises as fsPromises,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import picomatch from "picomatch";
import { MANUAL_REVIEW_HISTORY_DIR } from "./manual-review-history.ts";
import type {
  DiffRevision,
  FileReviewSource,
  GitReviewSource,
  TaskState,
} from "./phase-model.ts";
import {
  DEFAULT_SNAPSHOT_MAX_FILES,
  DEFAULT_SNAPSHOT_MAX_MIB,
  type Config,
} from "./task-config.ts";
import { git, diffNoIndex } from "./task-git.ts";
import { pathWithin, runtimeDir, taskDir } from "./task-state.ts";

function exclusions(state: TaskState): string[] {
  const paths = [taskDir(state), runtimeDir(state), state.contextPath];
  return [
    ...paths.flatMap((path) => {
      const rel = relative(state.projectRoot, path);
      return rel && rel !== ".." && !rel.startsWith(`..${sep}`)
        ? [`:(exclude)${rel}`]
        : [];
    }),
    `:(glob,exclude).agents/task-workflow/*/${MANUAL_REVIEW_HISTORY_DIR}/**`,
  ];
}

/** Local baseline manifest and snapshot paths used to reconstruct implementation changes. */
export type Baseline = {
  directory: string;
  paths: Map<string, string | null>;
  hashes: Map<string, string | null>;
  /** HEAD at capture, null for unborn Git, or absent for legacy and file-scope baselines. */
  baseSha?: string | null;
  /** True for older manifests that used filesystem snapshots instead of Git. */
  legacyFileSnapshot?: boolean;
  /** Starting HEAD and ignored entries for a clean Git baseline; absent in older manifests. */
  autoAdd?: { head: string | null; ignoredPaths: string[] };
};

function fileScopeEntry(state: TaskState, file: string) {
  const path = join(state.projectRoot, file);
  if (
    !pathWithin(state.projectRoot, path) ||
    relative(state.projectRoot, path).split(sep).includes(".git") ||
    [
      taskDir(state),
      runtimeDir(state),
      join(state.projectRoot, ".agents", "task-workflow"),
    ].some((directory) => pathWithin(directory, path))
  )
    return undefined;
  let parent = state.projectRoot;
  for (const part of relative(parent, path).split(sep).slice(0, -1)) {
    parent = join(parent, part);
    if (!worktreeEntry(parent)?.isDirectory()) return undefined;
  }
  const entry = worktreeEntry(path);
  return entry?.isDirectory() || entry?.isFile() ? entry : undefined;
}

/** Resolve literal project-relative files or directories without following symlinks. */
export function resolveReviewFilePaths(
  state: TaskState,
  paths: string[],
): string[] {
  if (!paths.length) throw new Error("Specify files or directories to review.");
  return [
    ...new Set(
      paths.map((input) => {
        const file = input.replace(/^@/, "");
        if (
          !file.trim() ||
          isAbsolute(file) ||
          file.includes("\0") ||
          file.split(sep).includes("..")
        )
          throw new Error(
            "Use a project-relative file or directory: " +
              JSON.stringify(input),
          );
        const normalized =
          relative(state.projectRoot, resolve(state.projectRoot, file)) || ".";
        if (!fileScopeEntry(state, normalized))
          throw new Error(
            "Not a reviewable file or directory: " + JSON.stringify(input),
          );
        return normalized;
      }),
    ),
  ].sort();
}

async function scopedFiles(
  state: TaskState,
  filePaths: readonly string[],
  onProgress?: (message: string) => void,
): Promise<Set<string>> {
  const files = new Set<string>();
  const excludedDirectories = new Set([
    resolve(taskDir(state)),
    resolve(runtimeDir(state)),
    join(state.projectRoot, ".agents", "task-workflow"),
  ]);
  const stack: string[] = [];
  for (const file of filePaths) {
    const entry = fileScopeEntry(state, file);
    if (entry?.isFile()) files.add(file);
    if (entry?.isDirectory()) stack.push(join(state.projectRoot, file));
  }
  let inspected = 0;
  while (stack.length) {
    const directory = stack.pop()!;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (
        excludedDirectories.has(resolve(path)) ||
        entry.isSymbolicLink() ||
        entry.name === ".git"
      )
        continue;
      if (entry.isDirectory()) {
        stack.push(path);
      } else if (entry.isFile()) {
        files.add(relative(state.projectRoot, path));
      }
      if (++inspected % 100 === 0) {
        onProgress?.(`Scanning project files: ${inspected} entries`);
        await new Promise<void>((done) => setImmediate(done));
      }
    }
  }
  return files;
}

function createFileFilter(
  includes: string[] | undefined,
  excludes: string[],
): (file: string) => boolean {
  const includeMatchers = includes?.map((pattern) => picomatch(pattern));
  const excludeMatchers = excludes.map((pattern) => ({
    negated: pattern.startsWith("!"),
    matcher: picomatch(pattern.startsWith("!") ? pattern.slice(1) : pattern),
  }));
  return (file) => {
    const normalized = file.split(sep).join("/");
    const included =
      !includeMatchers ||
      includeMatchers.some((matches) => matches(normalized));
    let excluded = false;
    for (const { negated, matcher } of excludeMatchers) {
      if (matcher(normalized)) excluded = !negated;
    }
    return included && !excluded;
  };
}

/** Enumerate changed Git paths, excluding task state and artifact paths. */
export function changedPaths(state: TaskState): string[] {
  const paths = [
    ...git(state.projectRoot, [
      "ls-files",
      "-z",
      "-m",
      "-d",
      "-o",
      "--exclude-standard",
      "--",
      ".",
      ...exclusions(state),
    ]).split("\0"),
    ...git(state.projectRoot, [
      "diff",
      "--cached",
      "--name-only",
      // Keep both paths of a staged rename visible to exact-path checks.
      "--no-renames",
      "-z",
      "--",
      ".",
      ...exclusions(state),
    ]).split("\0"),
  ];
  return [...new Set(paths.filter(Boolean))];
}

/** Select which entries to copy into a Git workflow's baseline. */
type BaselineOptions = {
  /** Review Intake paths to snapshot, instead of using changed Git paths. */
  filePaths?: readonly string[];
  /** A Git Intake comparison already supplies its own starting state. */
  skipLocalChanges?: boolean;
};

/**
 * Capture the before state within configured filters and limits.
 * @param state Task whose project and runtime directories are used.
 * @param config Effective file filters and snapshot limits.
 * @param onProgress Optional receiver for scanning and copy progress.
 * @param options Defaults to preserving existing Git changes. Current-file Intake
 * copies only its selected scope; clean Git baselines also record ignored paths.
 * @returns The saved snapshot and its metadata. Throws on capture failure.
 */
export async function captureBaseline(
  state: TaskState,
  config: Config,
  onProgress?: (message: string) => void,
  { filePaths, skipLocalChanges }: BaselineOptions = {},
): Promise<Baseline> {
  const maxFiles = config.snapshotMaxFiles ?? DEFAULT_SNAPSHOT_MAX_FILES;
  const maxMiB = config.snapshotMaxMiB ?? DEFAULT_SNAPSHOT_MAX_MIB;
  const includes = config.include?.length ? config.include : undefined;
  const excludes = config.exclude ?? [];
  const matchesFilters = createFileFilter(includes, excludes);
  const baseSha = filePaths ? undefined : resolveGitHead(state.projectRoot);
  const gitChanges = filePaths ? [] : changedPaths(state);
  const autoAdd =
    !filePaths && gitChanges.length === 0
      ? {
          head: baseSha ?? null,
          ignoredPaths: git(state.projectRoot, [
            "ls-files",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
            "-z",
          ])
            .split("\0")
            .filter(Boolean),
        }
      : undefined;
  const files = (
    filePaths
      ? [...(await scopedFiles(state, filePaths, onProgress))]
      : skipLocalChanges
        ? []
        : gitChanges
  ).filter(matchesFilters);
  if (filePaths) files.sort();
  let copyCount = 0;
  let totalBytes = 0;
  for (const [index, file] of files.entries()) {
    const source = join(state.projectRoot, file);
    const entry = worktreeEntry(source);
    if (!entry || entry.isDirectory()) continue;
    copyCount++;
    if (copyCount > maxFiles)
      throw new Error(
        `Snapshot limit exceeded: ${copyCount} files (limit ${maxFiles}). No files were copied. Raise snapshotMaxFiles in task-workflow.json to allow this project.`,
      );
    totalBytes += entry.size;
    if (totalBytes > maxMiB * 1024 * 1024)
      throw new Error(
        `Snapshot limit exceeded: more than ${maxMiB} MiB. No files were copied. Raise snapshotMaxMiB in task-workflow.json to allow this project.`,
      );
    if (index % 100 === 0)
      onProgress?.(
        `Checking snapshot size: ${index + 1}/${files.length} files`,
      );
  }
  const baselineParent = join(runtimeDir(state), "baselines");
  mkdirSync(baselineParent, { recursive: true });
  const directory = mkdtempSync(join(baselineParent, "implementation-"));
  const paths = new Map<string, string | null>();
  const hashes = new Map<string, string | null>();
  try {
    for (const [index, file] of files.entries()) {
      const source = join(state.projectRoot, file);
      const entry = worktreeEntry(source);
      if (!entry || entry.isDirectory()) {
        paths.set(file, null);
        hashes.set(file, null);
        continue;
      }
      const snapshot = join(directory, String(index));
      const scoped = filePaths ? fileScopeEntry(state, file) : undefined;
      if (filePaths && !scoped?.isFile())
        throw new Error(
          "File changed while capturing the review scope: " +
            JSON.stringify(file),
        );
      if (entry.isSymbolicLink()) {
        const target = await fsPromises.readlink(source, {
          encoding: "buffer",
        });
        await fsPromises.symlink(target, snapshot);
      } else {
        await fsPromises.copyFile(
          source,
          snapshot,
          fsConstants.COPYFILE_FICLONE,
        );
        if (scoped) await fsPromises.chmod(snapshot, scoped.mode & 0o777);
      }
      paths.set(file, snapshot);
      hashes.set(file, fileHash(directory, String(index)));
      if (index % 100 === 0)
        onProgress?.(
          `Snapshotting project files: ${index + 1}/${files.length}`,
        );
    }
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  writeFileSync(
    join(directory, "manifest.json"),
    JSON.stringify({
      paths: [...paths].map(([file, snapshot]) => [
        file,
        snapshot ? basename(snapshot) : null,
      ]),
      hashes: [...hashes],
      baseSha,
      autoAdd,
    }),
    "utf8",
  );
  return { directory, paths, hashes, baseSha, autoAdd };
}

/** Load a previously captured baseline, including legacy manifest data. */
export function loadBaseline(directory: string): Baseline {
  const manifest = JSON.parse(
    readFileSync(join(directory, "manifest.json"), "utf8"),
  ) as {
    gitRepository?: boolean;
    paths: Array<[string, string | null]>;
    hashes?: Array<[string, string | null]>;
    baseSha?: string | null;
    autoAdd?: Baseline["autoAdd"];
  };
  return {
    directory,
    legacyFileSnapshot: manifest.gitRepository === false,
    baseSha: manifest.baseSha,
    autoAdd: manifest.autoAdd,
    paths: new Map(
      manifest.paths.map(([file, snapshot]) => [
        file,
        snapshot ? join(directory, snapshot) : null,
      ]),
    ),
    hashes: new Map(manifest.hashes || []),
  };
}

function worktreeEntry(path: string) {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch (error) {
    // A tracked descendant is also absent when an ancestor was replaced by a file.
    if ((error as NodeJS.ErrnoException).code === "ENOTDIR") return undefined;
    throw error;
  }
}

/** Return the full HEAD commit, or null if HEAD cannot be resolved. */
export function resolveGitHead(root: string): string | null {
  try {
    return git(root, ["rev-parse", "--verify", "HEAD^{commit}"]);
  } catch {
    // An unborn repository has no commit, but may still have untracked changes.
    return null;
  }
}

/** Check that selected files still match their Intake snapshot, without invoking Git. */
export async function reviewFileScopeIsCurrent(
  state: TaskState,
  baseline: Baseline,
  source: FileReviewSource,
): Promise<boolean> {
  const matches = createFileFilter(
    source.include?.length ? source.include : undefined,
    source.exclude ?? [],
  );
  const files = [...(await scopedFiles(state, source.filePaths))].filter(
    matches,
  );
  return (
    files.length === baseline.paths.size &&
    files.every((file) => {
      const snapshot = baseline.paths.get(file);
      const current = fileScopeEntry(state, file);
      if (!snapshot || !current?.isFile()) return false;
      const before = statSync(snapshot);
      return (
        current.size === before.size &&
        (current.mode & 0o111) === (before.mode & 0o111) &&
        fileHash(state.projectRoot, file) === baseline.hashes.get(file)
      );
    })
  );
}

/** Resolve a Git Intake selection without changing the index or the working tree. */
export function resolveReviewSource(
  state: TaskState,
  config: Config,
  baseRef?: string,
): GitReviewSource {
  const root = state.projectRoot;
  const head = resolveGitHead(root);
  if (!head)
    throw new Error(
      "A Git comparison requires a repository with a HEAD commit. Select current files instead.",
    );
  const filters = { include: config.include, exclude: config.exclude };
  if (baseRef === undefined)
    return { head, base: head, excludedLocalPaths: [], ...filters };
  const target = git(root, [
    "rev-parse",
    "--verify",
    "--end-of-options",
    `${baseRef}^{commit}`,
  ]);
  const base = git(root, ["merge-base", head, target]);
  return {
    head,
    base,
    baseRef,
    excludedLocalPaths: changedPaths(state).sort(),
    ...filters,
  };
}

type ChangeEvidence = {
  diff: string;
  files: string[];
  patches: Map<string, string>;
  revision: DiffRevision;
};

function exactEntryPathspecs(file: string): string[] {
  // A literal pathspec can still select descendants; exclude them explicitly.
  return [`:(top,literal)${file}`, `:(top,literal,exclude)${file}/`];
}

function pathsOverlap(a: string, b: string): boolean {
  return a === b || a.startsWith(b + "/") || b.startsWith(a + "/");
}

/** Generate one side of an Intake review against pinned Git commits. */
export function intakeDiff(
  state: TaskState,
  source: GitReviewSource,
  kind: "original" | "worktree",
): ChangeEvidence {
  const root = state.projectRoot;
  if (resolveGitHead(root) !== source.head)
    throw new Error(
      "HEAD changed since Review Intake. Restore the reviewed HEAD before continuing (or select the scope again in Intake).",
    );
  const committed = kind === "original" && source.baseRef !== undefined;
  const from = committed ? source.base : source.head;
  const revisions = committed ? [from, source.head] : [from];
  const diffOptions = ["--no-ext-diff", "--no-textconv", "--no-renames"];
  const tracked = new Set(
    git(root, [
      "diff",
      ...diffOptions,
      "--name-only",
      "-z",
      ...revisions,
      "--",
      ".",
      ...exclusions(state),
    ])
      .split("\0")
      .filter(Boolean),
  );
  const untracked = new Set(
    committed
      ? []
      : git(root, [
          "ls-files",
          "--others",
          "--exclude-standard",
          "-z",
          "--",
          ".",
          ...exclusions(state),
        ])
          .split("\0")
          .filter(Boolean),
  );
  const matches = createFileFilter(
    source.include?.length ? source.include : undefined,
    source.exclude ?? [],
  );
  const patches = new Map<string, string>();
  for (const file of [...new Set([...tracked, ...untracked])].sort()) {
    if (!matches(file)) continue;
    if (source.excludedLocalPaths.some((path) => pathsOverlap(file, path))) {
      if (committed)
        throw new Error(
          `Local changes overlap the branch review at ${JSON.stringify(file)}. Move them aside or select a worktree review.`,
        );
      continue;
    }
    if (untracked.has(file) && tracked.has(file))
      throw new Error(
        `Git index and worktree disagree about ${JSON.stringify(file)}. Resolve the staged deletion before reviewing.`,
      );
    const patch = untracked.has(file)
      ? diffNoIndex(root, null, join(root, file), file)
      : git(root, [
          "diff",
          ...diffOptions,
          "--binary",
          ...revisions,
          "--",
          ...exactEntryPathspecs(file),
        ]);
    if (patch) patches.set(file, patch);
  }
  return {
    diff: [...patches.values()].join("\n\n"),
    files: [...patches.keys()],
    patches,
    revision: {
      gitHeadAtDiff: source.head,
      baselineKind: "git-clean",
      baselinePaths: [],
    },
  };
}

/**
 * Generate a baseline-relative diff and identify the Git and local sources of its before state.
 * In Git, compare against the captured HEAD and overlay saved local before-states.
 *
 * @param state Task and project paths used to locate the worktree and artifacts.
 * @param baseline Starting Git revision and saved local entries.
 * @param config Include and exclude filters for review evidence.
 * @param onProgress Optional callback for comparison progress messages.
 * @param filePaths Explicit file scope, when reviewing without Git evidence.
 * @returns The combined patch, changed paths, per-path patches, and revision metadata.
 */
export async function implementationDiff(
  state: TaskState,
  baseline: Baseline,
  config: Config,
  onProgress?: (message: string) => void,
  filePaths?: readonly string[],
): Promise<{
  diff: string;
  files: string[];
  patches: Map<string, string>;
  revision: DiffRevision;
}> {
  if (baseline.legacyFileSnapshot && !filePaths)
    throw new Error(
      "This step has a legacy project snapshot. Start a new task in Git and reuse its task artifacts.",
    );
  const gitHeadAtDiff = filePaths ? null : resolveGitHead(state.projectRoot);
  const baseSha = filePaths ? undefined : baseline.baseSha;
  if (baseSha && baseSha !== gitHeadAtDiff) {
    try {
      git(state.projectRoot, ["merge-base", "--is-ancestor", baseSha, "HEAD"]);
    } catch {
      throw new Error(
        `Implementation baseline ${baseSha} is not an ancestor of HEAD. Restore a branch containing the baseline before reviewing.`,
      );
    }
  }
  const diffBase =
    baseSha === null
      ? git(state.projectRoot, ["mktree"])
      : (baseSha ?? gitHeadAtDiff);
  const baselineChanges =
    baseSha !== undefined && diffBase
      ? git(state.projectRoot, [
          "diff",
          "--name-only",
          "--no-renames",
          "-z",
          diffBase,
          "--",
          ".",
          ...exclusions(state),
        ])
          .split("\0")
          .filter(Boolean)
      : [];
  const patches = new Map<string, string>();
  const includes = config.include?.length ? config.include : undefined;
  const excludes = config.exclude ?? [];
  const matchesFilters = createFileFilter(includes, excludes);
  const currentFiles = filePaths
    ? await scopedFiles(state, filePaths, onProgress)
    : undefined;
  // A path can differ from its saved baseline even if it is now clean in Git.
  const candidates = [
    ...new Set(
      currentFiles
        ? [...baseline.paths.keys(), ...currentFiles]
        : [
            ...changedPaths(state),
            ...baselineChanges,
            ...baseline.paths.keys(),
          ],
    ),
  ].filter(matchesFilters);
  if (filePaths) candidates.sort();
  for (const [index, file] of candidates.entries()) {
    const current = join(state.projectRoot, file);
    let patch: string;
    if (currentFiles) {
      const snapshot = baseline.paths.get(file);
      if (snapshot && currentFiles.has(file)) {
        const before =
          baseline.hashes.get(file) ??
          fileHash(baseline.directory, basename(snapshot));
        const sameMode =
          (statSync(snapshot).mode & 0o111) ===
          (statSync(current).mode & 0o111);
        if (sameMode && before === fileHash(state.projectRoot, file)) {
          if (index % 100 === 0) {
            onProgress?.(
              `Comparing project files: ${index + 1}/${candidates.length}`,
            );
            await new Promise<void>((done) => setImmediate(done));
          }
          continue;
        }
      }
      patch = diffNoIndex(
        state.projectRoot,
        baseline.paths.get(file) || null,
        currentFiles.has(file) ? current : null,
        file,
      );
    } else {
      const after = reviewEntry(current);
      if (baseline.paths.has(file)) {
        const before = baseline.paths.get(file) ?? null;
        patch =
          before || after
            ? diffNoIndex(state.projectRoot, before, after, file)
            : "";
      } else {
        const pathspecs = exactEntryPathspecs(file);
        patch = diffBase
          ? git(state.projectRoot, [
              "diff",
              "--binary",
              diffBase,
              "--",
              ...pathspecs,
            ])
          : "";
        if (
          after &&
          !git(state.projectRoot, ["ls-files", "--", ...pathspecs])
        ) {
          if (patch)
            throw new Error(
              `Git index and worktree disagree about ${JSON.stringify(file)}. Resolve the staged deletion before reviewing.`,
            );
          patch = diffNoIndex(state.projectRoot, null, after, file);
        }
      }
    }
    if (patch) patches.set(file, patch);
    if (index % 100 === 0) {
      onProgress?.(
        `Comparing project files: ${index + 1}/${candidates.length}`,
      );
      await new Promise<void>((done) => setImmediate(done));
    }
  }
  const files = [...patches.keys()];
  return {
    diff: [...patches.values()].join("\n\n"),
    files,
    patches,
    revision: {
      gitHeadAtDiff,
      baselineKind: filePaths
        ? "file-scope"
        : baseline.paths.size
          ? "git-with-local-changes"
          : "git-clean",
      baselinePaths: files.filter((file) => baseline.paths.has(file)).sort(),
    },
  };
}

function reviewEntry(path: string): string | null {
  const entry = worktreeEntry(path);
  return entry?.isFile() || entry?.isSymbolicLink() ? path : null;
}

/** Store changed entries under the step baseline and, when possible, write the round delta.
 * Includes reverted paths, even if they no longer appear in the full step diff.
 */
export async function captureReviewSnapshot(
  state: TaskState,
  baseline: Baseline,
  patches: ReadonlyMap<string, string>,
  previous: Baseline | undefined,
  config: Config,
): Promise<string> {
  const maxFiles = config.snapshotMaxFiles ?? DEFAULT_SNAPSHOT_MAX_FILES;
  const maxBytes =
    (config.snapshotMaxMiB ?? DEFAULT_SNAPSHOT_MAX_MIB) * 1024 * 1024;
  const directory = mkdtempSync(join(baseline.directory, "review-"));
  const paths: Array<[string, string | null]> = [];
  let bytes = 0;
  let copied = 0;
  try {
    for (const file of patches.keys()) {
      const source = reviewEntry(join(state.projectRoot, file));
      if (!source) {
        paths.push([file, null]);
        continue;
      }
      const entry = lstatSync(source);
      bytes += entry.size;
      if (++copied > maxFiles || bytes > maxBytes)
        throw new Error(
          "Review snapshot exceeds snapshotMaxFiles or snapshotMaxMiB.",
        );
      const name = String(paths.length);
      const target = join(directory, name);
      if (entry.isSymbolicLink()) {
        await fsPromises.symlink(await fsPromises.readlink(source), target);
      } else {
        await fsPromises.copyFile(source, target, fsConstants.COPYFILE_FICLONE);
        await fsPromises.chmod(target, entry.mode & 0o777);
      }
      paths.push([file, name]);
    }
    writeFileSync(join(directory, "manifest.json"), JSON.stringify({ paths }));
    if (previous) {
      const snapshots = new Map(paths);
      const delta: string[] = [];
      for (const file of new Set([
        ...previous.paths.keys(),
        ...patches.keys(),
      ])) {
        if (!previous.paths.has(file)) {
          delta.push(patches.get(file)!);
          continue;
        }
        const before = previous.paths.get(file) ?? null;
        const name = snapshots.get(file);
        const after = name
          ? join(directory, name)
          : snapshots.has(file)
            ? null
            : reviewEntry(join(state.projectRoot, file));
        if (!before && !after) continue;
        const patch = diffNoIndex(state.projectRoot, before, after, file);
        if (patch) delta.push(patch);
      }
      writeFileSync(
        join(directory, "changes.diff"),
        delta.join("\n\n") + (delta.length ? "\n" : ""),
      );
    }
    return directory;
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

function fileHash(root: string, file: string): string | null {
  const path = join(root, file);
  const entry = worktreeEntry(path);
  if (!entry || entry.isDirectory()) return null;
  // Hash the link itself, as Git does, rather than the contents at its target.
  if (entry.isSymbolicLink())
    return `symlink:${createHash("sha256")
      .update(readlinkSync(path, { encoding: "buffer" }))
      .digest("hex")}`;
  const filemode = (() => {
    try {
      return (
        git(root, ["config", "--bool", "--get", "core.filemode"]) !== "false"
      );
    } catch {
      return true;
    }
  })();
  const mode = filemode && entry.mode & 0o111 ? "100755" : "100644";
  return `${mode}:${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
}

/** Hash the worktree entry with its type, including symlink or missing entries. */
export function reviewFileHash(root: string, file: string): string {
  const hash = fileHash(root, file);
  if (hash === null) return "missing";
  return hash.startsWith("symlink:") ? hash : `file:${hash}`;
}

/** Recognize an untyped legacy SHA-256 digest. */
export function isLegacyReviewDigest(
  hash: string | null | undefined,
): hash is string {
  return typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash);
}

/** Verify a saved Commit digest, retaining compatibility with legacy evidence. */
export function matchesManualCommitHash(
  root: string,
  file: string,
  expected: string | null | undefined,
): boolean {
  const actual = reviewFileHash(root, file);
  if (expected === "missing") {
    if (actual !== "missing") return false;
    // A submodule checkout looks like a directory on disk but is a gitlink in HEAD.
    const entry = git(root, [
      "--literal-pathspecs",
      "ls-tree",
      "--full-tree",
      "HEAD",
      "--",
      file,
    ]);
    return !/^\d+ (?:blob|commit) /.test(entry);
  }
  if (actual === expected) return true;
  if (expected === null) return actual === "missing";
  if (!isLegacyReviewDigest(expected)) return false;
  // A legacy content-only digest cannot prove the executable bit. Require a fresh
  // Review rather than treating an old snapshot as equivalent to the new mode-aware hash.
  if (!actual.startsWith("symlink:")) return false;
  // Older ready Commit states stored the digest of the file the symlink resolved to.
  // Keep that comparison only for legacy expectations, never for link-aware hashes.
  const path = join(root, file);
  return (
    existsSync(path) &&
    statSync(path).isFile() &&
    createHash("sha256").update(readFileSync(path)).digest("hex") === expected
  );
}

/**
 * Plan additions without modifying Git. Only reviewed entries proven absent from the
 * clean step baseline can be added automatically; tracked paths need no preparation.
 */
export function reviewedPathsToAdd(state: TaskState): string[] {
  const files = state.pendingFiles || [];
  if (!files.length) return [];
  const indexed = new Set(
    git(state.projectRoot, [
      "--literal-pathspecs",
      "ls-files",
      "--cached",
      "-z",
      "--",
      ...files,
    ]).split("\0"),
  );
  const absent = files.filter((file) => !indexed.has(file));
  if (!absent.length) return [];
  const stagedDeletions = new Set(
    git(state.projectRoot, [
      "--literal-pathspecs",
      "diff",
      "--cached",
      "--no-renames",
      "--diff-filter=D",
      "--name-only",
      "-z",
      "--",
      ...absent,
    ]).split("\0"),
  );
  const untracked = absent.filter(
    (file) =>
      state.pendingHashes?.[file] !== "missing" || !stagedDeletions.has(file),
  );
  if (!untracked.length) return [];
  const directory = state.pendingBaselineDir;
  const baseline =
    state.pendingAutoCommitEligible &&
    directory &&
    existsSync(join(directory, "manifest.json"))
      ? loadBaseline(directory).autoAdd
      : undefined;
  const blocked =
    !baseline || resolveGitHead(state.projectRoot) !== baseline.head
      ? untracked
      : untracked.filter((file) => {
          const hash = state.pendingHashes?.[file];
          if (!(hash?.startsWith("file:") || hash?.startsWith("symlink:")))
            return true;
          const ignored = baseline.ignoredPaths.some(
            (path) =>
              path === file || (path.endsWith("/") && file.startsWith(path)),
          );
          return (
            ignored ||
            !!(
              baseline.head &&
              git(state.projectRoot, [
                "--literal-pathspecs",
                "ls-tree",
                "--full-tree",
                baseline.head,
                "--",
                file,
              ])
            )
          );
        });
  if (blocked.length)
    throw new Error(
      [
        "Auto-commit is blocked. These reviewed paths are not tracked by Git and could not be verified as new in this step:",
        ...blocked.map((file) => `- ${JSON.stringify(file)}`),
        "",
        "If they belong in this commit, add them to Git yourself, then run /task next to retry.",
      ].join("\n"),
    );
  return untracked;
}

/** Verify the reviewed paths and digests, stage proven new entries, and commit only those reviewed paths. */
export function commitStep(
  state: TaskState,
  title: string,
  body: string,
): string {
  const files = state.pendingFiles || [];
  if (!files.length) throw new Error("There are no changed files to commit.");
  const expected = new Set(files);
  const current = changedPaths(state);
  if (
    current.length !== expected.size ||
    current.some((file) => !expected.has(file))
  ) {
    throw new Error(
      "The working tree changed after the implementation diff was shown. Review it before retrying the commit.",
    );
  }
  for (const file of files) {
    if (
      reviewFileHash(state.projectRoot, file) !== state.pendingHashes?.[file]
    ) {
      throw new Error(
        `File changed after review: ${file}. Review it before retrying the commit.`,
      );
    }
  }
  const additions = reviewedPathsToAdd(state);
  if (additions.length)
    git(state.projectRoot, ["--literal-pathspecs", "add", "--", ...additions]);
  git(state.projectRoot, [
    "--literal-pathspecs",
    "commit",
    "--only",
    "-m",
    title,
    ...(body ? ["-m", body] : []),
    "--",
    ...files,
  ]);
  return git(state.projectRoot, ["rev-parse", "--short", "HEAD"]);
}
