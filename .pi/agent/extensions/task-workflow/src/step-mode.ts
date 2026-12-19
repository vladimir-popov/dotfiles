import type { Phase, TaskState, WorkflowMode } from "./phase-model.ts";
import { parseRoadmapItems } from "./roadmap-replan.ts";

/** Materialize legacy mode precedence into explicit approved per-step state.
 * @param state Saved task state.
 * @param roadmap Approved roadmap Markdown.
 * @param legacyDefault Effective task mode from the pre-2.19 configuration.
 * @returns A migrated copy; existing explicit per-step values always win.
 */
export function migrateLegacyStepModes(
  state: TaskState,
  roadmap: string,
  legacyDefault: WorkflowMode,
): TaskState {
  if (state.phase === "research" || state.phase === "roadmap") return state;
  const items = parseRoadmapItems(roadmap);
  const stepModes = { ...(state.stepModes ?? {}) };
  let changed = false;
  for (const item of items) {
    const key = String(item.number);
    if (stepModes[key]) continue;
    stepModes[key] = item.mode ?? legacyDefault;
    changed = true;
  }
  return changed ? { ...state, stepModes } : state;
}

/** A step-mode request, or the alternative to show when no mode was requested. */
export type ModeDecision =
  | { kind: "unchanged"; step: number; mode: WorkflowMode }
  | { kind: "blocked"; reason: string; next?: string; command?: string }
  | {
      kind: "switch";
      step: number;
      mode: WorkflowMode;
      destination: "unstarted" | "prepare" | "implement";
      effect: string;
      command: string;
    };

/** Host conditions that prevent an otherwise supported mode switch. */
export type ModeBlocker = "busy" | "transition" | "session" | "git";

/** Display names for the phases in contextual mode explanations. */
export const MODE_PHASE_LABELS: Record<Phase, string> = {
  "review-intake": "Review Intake",
  research: "Research",
  roadmap: "Roadmap",
  replan: "Replan",
  prepare: "Preparation",
  implement: "Implementation",
  review: "Review",
  "manual-review": "Manual Review",
  commit: "Commit",
  complete: "Complete",
};

/** Resolve a request without changing workflow state, sessions, or artifacts.
 * @param state Current workflow state (approved step modes only).
 * @param modes Approved step modes, or the choices in a numbered Roadmap draft.
 * @param requestedMode Explicit request; omit to explain switching to the other mode.
 * @param requestedStep Explicit step; omit to use the current step (first draft item in Roadmap).
 * @param unavailable Temporary restriction in the host, if any.
 * @returns The transition to execute, a no-op, or a reason and next action.
 */
export function decideModeChange(
  state: TaskState,
  modes: Readonly<Record<string, WorkflowMode>>,
  requestedMode?: WorkflowMode,
  requestedStep?: number,
  unavailable?: ModeBlocker,
): ModeDecision {
  const { phase, currentStep } = state;
  const step = requestedStep ?? currentStep;
  const current = modes[step];
  const target =
    requestedMode ?? (current === "planned" ? "guided" : "planned");
  const command = `/task mode ${target}${requestedStep === undefined ? "" : ` ${step}`}`;
  const blocked = (reason: string, next?: string): ModeDecision => ({
    kind: "blocked",
    reason,
    next,
  });
  if (requestedStep !== undefined && !current)
    return blocked(`Step ${step} is not present in the roadmap.`);
  if (
    phase === "complete" ||
    step < currentStep ||
    (step !== currentStep && state.completedSteps.includes(step))
  )
    return blocked(
      `Completed steps cannot change mode${current ? ` (Step ${step})` : ""}.`,
    );
  if (!current)
    return blocked(
      "No active roadmap step. Implementation modes belong to individual roadmap steps. New steps use Planned by default.",
      phase === "roadmap"
        ? "Save a numbered roadmap draft before setting step modes."
        : phase === "review-intake"
          ? "Select and confirm the review scope to create the review step."
          : "Finish Research and draft the roadmap to set step modes.",
    );
  if (requestedMode === current)
    return { kind: "unchanged", step, mode: current };

  const phaseName = MODE_PHASE_LABELS[phase];
  const cannot = `Cannot switch Step ${step} to ${target} during ${phaseName}.`;
  let destination: Extract<ModeDecision, { kind: "switch" }>["destination"];
  let effect: string;
  if (phase === "roadmap" || step > currentStep) {
    if (
      !["roadmap", "prepare", "implement", "manual-review", "commit"].includes(
        phase,
      )
    )
      return blocked(
        cannot,
        phase === "replan"
          ? "Apply or cancel the replan to return to the step, then set its mode when allowed."
          : "Set the unstarted step’s mode after Review, in Implementation, Manual Review, or Commit.",
      );
    destination = "unstarted";
    effect =
      "The step will use this mode when it starts. The current phase will not change.";
  } else if (phase === "implement") {
    destination = target === "planned" ? "prepare" : "implement";
    effect =
      target === "planned"
        ? "The step will return to Preparation to design and approve the remaining work."
        : "The current implementation and session will be preserved. Automatic progression will be disabled; Implementation will wait for your instructions.";
  } else if (phase === "prepare" && target === "guided") {
    destination = "implement";
    effect =
      "Remaining Preparation will be skipped. Guided Implementation will open and wait for your instructions.";
  } else if (phase === "manual-review" && target === "guided") {
    destination = "implement";
    effect =
      "The step will return to Implementation. A new Review will be required before Commit.";
  } else if (phase === "review") {
    const resume = state.interruptedSession
      ? "Use /task resume to finish the interrupted Review.\n\n"
      : state.reviewPaused
        ? "Use /task next to open the review checkpoint.\n\n"
        : state.reviewDiscussionPaused
          ? "When the Review discussion is settled, use /task next or /task accept.\n\n"
          : state.reviewPending && unavailable !== "busy"
            ? "If a report is still pending, use /task resume to finish Review.\n\n"
            : "";
    return blocked(
      cannot,
      current === "planned"
        ? `${resume}Next opportunities:\n- Implementation, if Review finds issues. Fixes can start automatically; press Esc to pause them before switching.\n- Manual Review, if Review succeeds.`
        : `${resume}If Review finds issues, switching becomes available in Implementation. If Review succeeds, the step proceeds to Commit and can no longer change mode.`,
    );
  } else if (phase === "replan") {
    const from = state.replan?.from;
    if (from) {
      const back = decideModeChange(
        { ...state, phase: from },
        modes,
        target,
        requestedStep,
      );
      const backPhase = MODE_PHASE_LABELS[from];
      if (back.kind === "switch")
        return blocked(
          cannot,
          `Cancel with /task replan cancel to switch in ${backPhase}. Then run ${back.command}.`,
        );
      if (back.kind === "blocked" && back.next)
        return blocked(
          cannot,
          `Cancel with /task replan cancel to return to ${backPhase}.\n\n${back.next}`,
        );
    }
    return blocked(
      cannot,
      "Cancel with /task replan cancel or approve with /task accept to leave Replan.",
    );
  } else {
    return blocked(
      cannot,
      phase === "commit"
        ? "The current step can no longer change its mode."
        : "Continue to Implementation to switch modes.",
    );
  }

  if (unavailable === "busy")
    return {
      kind: "blocked",
      reason: "Mode switching requires idle Pi.",
      next: "Wait for Pi to finish or press Esc to pause, then run:",
      command,
    };
  if (unavailable === "session")
    return blocked(
      "Open the active task session before switching modes.",
      `Command: /task ${state.id}`,
    );
  if (unavailable === "transition")
    return blocked(
      "Wait for the current task transition to finish, then run /task mode again.",
    );
  if (unavailable === "git")
    return blocked(
      "Task workflow requires a Git working tree before changing step modes.",
    );
  return { kind: "switch", step, mode: target, destination, effect, command };
}
