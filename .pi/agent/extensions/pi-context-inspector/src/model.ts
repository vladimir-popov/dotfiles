/** Diagnostic records for read-only observations of provider attempts. */

/** A mutually exclusive source category for heuristic logical-context estimates. */
export type ContextSourceCategory =
  | "system-instructions"
  | "project-instructions"
  | "skill-catalog"
  | "phase-instructions"
  | "tool-definitions"
  | "conversation-user"
  | "conversation-assistant"
  | "assistant-tool-call"
  | "knowledge-base"
  | "tool-result"
  | `tool-result:${string}`
  | "summary"
  | "extension-message"
  | "shell-execution"
  | "unidentified";

/** Token estimates assigned to one logical-context source category. */
export interface ContextSourceEstimate {
  category: ContextSourceCategory;
  estimatedTokens: number;
}

/** Heuristic token estimate for logical messages, not wire payload size. */
export interface LogicalContextSummary {
  /** Overall estimate; equals source estimates plus unattributedTokens. */
  estimatedTokens: number;
  /** Contributions known to exist but lacking any reliable category assignment. */
  unattributedTokens: number;
  /** Category estimates; `unidentified` means opaque provenance, not absent attribution. */
  sources: ContextSourceEstimate[];
}

/** Provider-reported usage. Omitted properties were not reported, not zero. */
export interface ProviderUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  /** Additional numeric usage fields exposed by a provider. */
  other?: Record<string, number>;
}

export type AttemptStatus = "response received" | "error" | "outcome unknown";

/** One record per outgoing request observation, including retries. */
export interface ProviderAttempt {
  /** Monotonically increasing within the observing extension's lifetime. */
  sequence: number;
  timestamp: number;
  /** Provider and ID of the selected model, which may be virtual. */
  selectedProvider?: string;
  selectedModel?: string;
  status: AttemptStatus;
  logicalContext: LogicalContextSummary;
  /** Absent usage fields remain unknown; reported zero is represented as 0. */
  usage?: ProviderUsage;
  correlation: AttemptCorrelation;
}

/** Correlation evidence; absent identifiers or links must not be guessed. */
export interface AttemptCorrelation {
  requestId?: string;
  responseId?: string;
  assistantMessageId?: string;
  /** True only when a response/usage could not safely be linked to an attempt. */
  unlinked?: boolean;
}
