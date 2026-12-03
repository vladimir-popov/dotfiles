import { randomUUID } from "node:crypto";
import {
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { validateTaskContextDirectory } from "./artifact-operations.ts";
import type { TaskState } from "./phase-model.ts";
import {
  assertSafeTaskStatePath,
  runtimeDir,
  taskDir,
  taskStatePath,
} from "./task-state.ts";

/** Per-task archive directory name, excluded from implementation evidence. */
export const MANUAL_REVIEW_HISTORY_DIR = "manual-review-history";

/** Settled feedback extracted from the current manual-review discussion only. */
export type ManualReviewFeedback = {
  agreedFindings: string[];
  positiveFeedback: string[];
};

/** Validate both lists without treating a missing model response as empty feedback. */
export function parseManualReviewFeedback(
  value: unknown,
): ManualReviewFeedback | null {
  if (!value || typeof value !== "object") return null;
  const { agreedFindings, positiveFeedback } = value as Record<string, unknown>;
  const isTextList = (items: unknown): items is string[] =>
    Array.isArray(items) &&
    items.every((item) => typeof item === "string" && item.trim());
  if (!isTextList(agreedFindings) || !isTextList(positiveFeedback)) return null;
  return {
    agreedFindings: agreedFindings.map((item) => item.trim()),
    positiveFeedback: positiveFeedback.map((item) => item.trim()),
  };
}

/** Capture the reviewed artifact, recorded diff provenance, and session identity. */
export function captureManualReviewHistory(
  state: TaskState,
  session: string,
  command: "next" | "accept",
  destination: "implement" | "commit",
  feedback: ManualReviewFeedback | null,
  discussionExcerpted: boolean,
) {
  const step = state.currentStep;
  const sessions = state.sessions?.manualReview?.[String(step)] ?? [];
  const directory = taskDir(state);
  validateTaskContextDirectory(state.projectRoot, state.id, directory);
  const path = join(directory, `implementation-${step}.diff`);
  if (!lstatSync(path).isFile())
    throw new Error(`Not a regular implementation diff: ${path}`);
  const diff = readFileSync(path, "utf8");
  return {
    version: 1,
    taskId: state.id,
    projectRoot: state.projectRoot,
    step,
    manualReviewCycle: sessions.lastIndexOf(session) + 1 || null,
    manualReviewSession: basename(session),
    automatedReviewRound: state.reviewRound ?? null,
    command,
    destination,
    diffRevision: state.pendingDiffRevision ?? null,
    diff,
    feedback,
    discussionExcerpted,
  };
}

/** Publish a complete, non-overwriting JSON record outside the task context directory. */
export function appendManualReviewHistory(
  state: TaskState,
  record: ReturnType<typeof captureManualReviewHistory>,
): void {
  assertSafeTaskStatePath(state.projectRoot, taskStatePath(state));
  const directory = join(runtimeDir(state), MANUAL_REVIEW_HISTORY_DIR);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory())
    throw new Error(`Not a real history directory: ${directory}`);
  const staging = mkdtempSync(join(directory, ".pending-"));
  try {
    const file = join(staging, "record.json");
    const completedAt = new Date().toISOString();
    writeFileSync(
      file,
      `${JSON.stringify({ ...record, completedAt }, null, 2)}\n`,
      {
        flag: "wx",
        mode: 0o600,
      },
    );
    linkSync(file, join(directory, `${randomUUID()}.json`));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
