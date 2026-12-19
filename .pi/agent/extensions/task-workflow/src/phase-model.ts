import type {
  CoverageExemption,
  CoverageReport,
} from "./specification-coverage.ts";

/** Persisted workflow phases, in their usual progression order. */
export const TASK_PHASES = [
  "review-intake",
  "research",
  "roadmap",
  "replan",
  "prepare",
  "implement",
  "review",
  "manual-review",
  "commit",
  "complete",
] as const;

/** Phase identifier used by task state, sessions, and per-phase settings. */
export type Phase = (typeof TASK_PHASES)[number];

/** Implementation strategy for a single roadmap step. */
export type WorkflowMode = "planned" | "guided";

/** Saved session paths; step maps use stringified steps and rounds use append order. */
export type SessionRefs = {
  reviewIntake?: string;
  research?: string;
  roadmap?: string;
  replan?: string;
  prepare?: Record<string, string>;
  implement?: Record<string, string>;
  review?: Record<string, string[]>;
  manualReview?: Record<string, string[]>;
  commit?: Record<string, string>;
};

/** Provenance captured when the step diff is generated, not when review closes. */
export type DiffRevision = {
  /** Full Git commit used for clean paths; null for file scopes or an unborn branch. */
  gitHeadAtDiff: string | null;
  /** Provenance of the baseline; non-git-snapshot is retained for older records. */
  baselineKind:
    "git-clean" | "git-with-local-changes" | "file-scope" | "non-git-snapshot";
  /** Changed paths whose before state came from the local baseline manifest. */
  baselinePaths: string[];
};

/** Git scope fixed during Intake. Branch mode excludes unrelated pre-existing local edits. */
export type GitReviewSource = {
  head: string;
  base: string;
  baseRef?: string;
  excludedLocalPaths: string[];
  include?: string[] | null;
  exclude?: string[];
};

/** Current-file scope and the name of its Intake snapshot under the task's baselines. */
export type FileReviewSource = Pick<GitReviewSource, "include" | "exclude"> & {
  filePaths: string[];
  snapshot: string;
  baseRef?: never;
};

/** Persisted Review Intake selection: a Git comparison or a snapshot of selected files. */
export type ReviewSource = GitReviewSource | FileReviewSource;

/** Version-1 project-local workflow record, independent of the host and catalog. */
export type TaskState = {
  version: 1;
  id: string;
  projectRoot: string;
  contextPath: string;
  phase: Phase;
  currentStep: number;
  completedSteps: number[];
  /** Explicit strategy for every approved roadmap step, keyed by step number. Absent before approval. */
  stepModes?: Record<string, WorkflowMode>;
  /** Explicitly selected scope for a task created by /task review. */
  reviewSource?: ReviewSource;
  awaitingReview?: number;
  pendingFiles?: string[];
  pendingHashes?: Record<string, string | null>;
  pendingSummary?: string;
  pendingAutoCommitEligible?: boolean;
  pendingBaselineDir?: string;
  /** Provenance for the current implementation diff, absent for legacy rounds. */
  pendingDiffRevision?: DiffRevision;
  commitPendingFiles?: string[];
  commitPendingHashes?: Record<string, string | null>;
  /** Reviewed paths retained for the final Git verification witness after auto-commit. */
  commitSourceFiles?: string[];
  commitSourceHashes?: Record<string, string | null>;
  commitReady?: boolean;
  /** Message submitted by the Commit turn, retained until the outcome is saved. */
  commitDraft?: string;
  /** Legacy marker migrated to the manual-review phase when loading state. */
  manualReviewPending?: boolean;
  commitResult?: string;
  /** Final Commit was verified; retry coverage or advance a follow-up without redoing Commit. */
  commitVerified?: true;
  /** Git identity and reviewed file state captured before the final coverage request. */
  commitVerification?: {
    head: string | null;
    branch: string;
    files: Record<string, string>;
  };
  /** Latest complete coverage assessment, including covered requirements. */
  coverageReport?: CoverageReport;
  /** Explicit user exemptions, retained across follow-up steps and specification revisions. */
  coverageExemptions?: CoverageExemption[];
  reviewRound?: number;
  reviewPending?: boolean;
  /** Name of the latest round's snapshot directory inside the step baseline. */
  reviewSnapshot?: string;
  /** The current round has a delta and a preceding report to review against. */
  reviewFocused?: boolean;
  /** Repair returns under the current approved design, not the review round number. */
  reviewRepairReturns?: number;
  /** A saved checkpoint; exit only through an explicit action or a verified clean review. */
  reviewPaused?: boolean;
  /** Review discussion blocks automatic advancement until an explicit transition succeeds. */
  reviewDiscussionPaused?: boolean;
  /** Explicit /task accept decisions for the current review round, separate from report text. */
  reviewApprovals?: string[];
  /** Exact finding headings the user explicitly deferred on this step. */
  reviewDeferredFindings?: string[];
  /** Recheck the full step after a mode change, redesign, or invalidated review. */
  reviewNeedsFull?: boolean;
  /** Digest of the last clear diff when Manual Review was left without acceptance. */
  unacceptedReviewDigest?: string;
  /** Pending roadmap discussion. The source session is kept in its normal phase reference. */
  replan?: {
    from: "prepare" | "implement" | "review" | "manual-review" | "commit";
    wasInterrupted: boolean;
    roadmapDigest: string;
    draftName: string;
  };
  /** Active phase session paused by an interrupted run until explicit resume or phase exit. */
  interruptedSession?: string;
  sessions?: SessionRefs;
};

/**
 * Read a saved session reference without checking the file or repairing missing data.
 * Review rounds use the last stored entry. Complete prefers Commit over Review for
 * the last completed step, falling back to the requested step if that step is falsy.
 */
export function sessionFor(
  state: TaskState,
  phase = state.phase,
  step = state.currentStep,
): string | undefined {
  const sessions = state.sessions;
  if (!sessions) return undefined;
  if (phase === "review-intake") return sessions.reviewIntake;
  if (phase === "research") return sessions.research;
  if (phase === "roadmap") return sessions.roadmap;
  if (phase === "replan") return sessions.replan;
  if (phase === "prepare") return sessions.prepare?.[String(step)];
  if (phase === "implement") return sessions.implement?.[String(step)];
  if (phase === "manual-review")
    return sessions.manualReview?.[String(step)]?.at(-1);
  if (phase === "commit") return sessions.commit?.[String(step)];
  if (phase === "complete")
    return (
      sessions.commit?.[String(state.completedSteps.at(-1) || step)] ||
      sessions.review?.[String(state.completedSteps.at(-1) || step)]?.at(-1)
    );
  if (phase === "review") return sessions.review?.[String(step)]?.at(-1);
}

/**
 * Update the supplied state in memory without saving it. Review references append
 * without deduplication. Complete initializes the session map but records no path.
 */
export function setSessionFor(
  state: TaskState,
  phase: Phase,
  file: string,
  step = state.currentStep,
): void {
  const sessions = (state.sessions ??= {});
  if (phase === "review-intake") sessions.reviewIntake = file;
  else if (phase === "research") sessions.research = file;
  else if (phase === "roadmap") sessions.roadmap = file;
  else if (phase === "replan") sessions.replan = file;
  else if (phase === "prepare") (sessions.prepare ??= {})[String(step)] = file;
  else if (phase === "implement")
    (sessions.implement ??= {})[String(step)] = file;
  else if (phase === "review")
    (sessions.review ??= {})[String(step)] = [
      ...(sessions.review?.[String(step)] || []),
      file,
    ];
  else if (phase === "manual-review")
    (sessions.manualReview ??= {})[String(step)] = [
      ...(sessions.manualReview?.[String(step)] || []),
      file,
    ];
  else if (phase === "commit") (sessions.commit ??= {})[String(step)] = file;
}
