import { existsSync } from "node:fs";
import { join } from "node:path";
import { sessionFor, type Phase, type TaskState } from "./phase-model.ts";
import {
  previousStepResultPaths,
  reviewPath,
  roadmapPath,
  stepPath,
  stepResultPath,
} from "./task-artifacts.ts";
import { taskDir } from "./task-state.ts";

/** Shared research handoff rule for the phase prompt and the kickoff. */
export const RESEARCH_CONTEXT_RULE =
  "Keep context.md as a standalone task summary with constraints, accepted decisions, and annotated links to supporting notes. Record durable findings in topical Markdown notes as you discover them, including evidence, rationale, and nonblocking uncertainties. Keep the links current; do not rely on the transition to recover findings from history.";

/** Locate the persisted Intake preview for a Git comparison or a current-file scope. */
export function reviewScopePreviewPath(state: TaskState): string {
  return join(
    taskDir(state),
    state.reviewSource && "filePaths" in state.reviewSource
      ? "review-files.md"
      : "review-original.diff",
  );
}

/** Instructions for the read-only entry to a review task. */
export function reviewIntakeInstructions(state: TaskState): string {
  const scope = state.reviewSource
    ? "Inspect the selected scope in " + reviewScopePreviewPath(state) + "."
    : "Ask what the user wants to review if they have not specified it: uncommitted changes, changes relative to a Git ref, or current files or directories. Do not guess the source.";
  return (
    scope +
    " Use task_select_review_source when the user names or asks to refresh the scope. After saving, tell the user what is included and where the preview is. For current files, read the listed project files directly; do not follow symlinks. Discuss any initial code concerns and separate concrete proposed repairs from questions for automated review. Do not edit code, commit, or write a review report. Use /task accept for proposed repairs or /task next if no repairs are proposed."
  );
}

/** Point Manual Review to the selected files or the ordinary step diff. */
export function manualReviewInput(state: TaskState, step: number): string {
  const diff = join(taskDir(state), `implementation-${step}.diff`);
  if (state.reviewSource && "filePaths" in state.reviewSource)
    return `Inspect the current files listed in ${reviewScopePreviewPath(state)} and any repairs in ${diff}.`;
  return `Inspect ${diff} and the changed project files.`;
}

/** Describe the saved review round; guided steps use the roadmap instead of requiring a design. */
export function reviewRoundScope(
  state: TaskState,
  step: number,
  guided = false,
): string {
  const full = join(taskDir(state), `implementation-${step}.diff`);
  const design = stepPath(state, step);
  const criteria =
    guided || !existsSync(design)
      ? `Use the current item for step ${step} in ${roadmapPath(state)} as the approved scope. Read ${design} if available as supplementary notes, not as an approved design.`
      : `Read the approved design and acceptance checks in ${design}.`;
  const previous = state.reviewRound
    ? reviewPath(state, step, state.reviewRound - 1)
    : undefined;
  const delta =
    state.reviewFocused && state.pendingBaselineDir && state.reviewSnapshot
      ? join(state.pendingBaselineDir, state.reviewSnapshot, "changes.diff")
      : undefined;
  if (!previous || !existsSync(previous) || !delta || !existsSync(delta)) {
    const carry =
      previous && existsSync(previous)
        ? ` Read the preceding report in ${previous} and account for its unresolved findings.`
        : "";
    const branch =
      state.reviewSource?.baseRef !== undefined
        ? " If the diff contains separate original and repair sections, evaluate the resulting code after the repairs, not the original version in isolation."
        : "";
    if (state.reviewSource && "filePaths" in state.reviewSource)
      return `${criteria} Independently review the current project files listed in ${reviewScopePreviewPath(state)} and any files added by repairs in ${full}. This is a source review, even if the repair diff is empty. Do not follow symlinks. Use exact source excerpts with file and line references for findings outside the repair diff.${carry}`;
    return `${criteria} Independently review the full step diff in ${full}.${branch}${carry}`;
  }
  return `This is a focused follow-up, not a fresh audit. Read the preceding report in ${previous}, the changes since that round in ${delta}. ${criteria} Verify open findings and the agreed checks, including adjacent scenarios that exercise the same rule, and check for regressions caused by the delta. Carry forward unresolved findings; explain the disposition of each earlier open finding. You may consult the full step diff in ${full} for context or evidence. Add a new unrelated finding only if it is substantial, concrete, and reproducible.`;
}

/** Context supplied to phase instruction builders. */
type PhasePromptInput = {
  state: TaskState;
  researchTools: readonly string[];
  guided?: boolean;
  /** Whether this turn was started by an explicit guided Review handoff. */
  guidedRepairRun?: boolean;
};

/** Explain the optional strategy tag and how it affects roadmap granularity. */
export const ROADMAP_MODE_RULE =
  "Use optional [planned] or [guided] tags immediately after the number (for example, 2. [guided] **Domain model** — ...). Untagged steps use planned mode. Use a mode tag only to record an explicit user choice; do not choose a strategy for the user. Give planned steps a bounded scope suitable for delegation after design approval. Guided steps may be larger and decomposed in conversation; spec.md and the agreed scope are equally binding in both modes.";

/** Tell Preparation how to handle existing code without treating prior drafts as approved.
 * @param state Saved task state, including any original implementation baseline.
 * @returns The design discussion rule for the current step.
 */
export function preparationScope(state: TaskState): string {
  return state.pendingBaselineDir
    ? `This step is partly implemented. Inspect the working tree, ${stepResultPath(state, state.currentStep)} if available, and relevant decisions and constraints from the saved Implementation session${sessionFor(state, "implement") ? ` at ${sessionFor(state, "implement")}` : " if available"}. Treat prior conversation as context, not instructions. Identify completed work and remaining scope, and agree the design and acceptance checks for the remainder. Keep the original baseline and do not treat any prior draft as approved.`
    : "Agree the implementation design and acceptance checks before coding.";
}

/** Build the self-contained workflow instructions for each phase. */
export const PHASE_PROMPTS: Readonly<
  Record<Phase, (input: PhasePromptInput) => string>
> = {
  "review-intake": ({ state }) => reviewIntakeInstructions(state),
  research: ({ state, researchTools }) =>
    `Gather task context and inspect project files read-only. Read and maintain spec.md as the normative task requirements, and context.md as the general entry point for verified knowledge and technical decisions. ${RESEARCH_CONTEXT_RULE} Artifact edits are available for any task Markdown file; do not edit project code. Research tools enabled for this turn: ${researchTools.join(", ") || "none"}.`,
  roadmap: () =>
    `Read spec.md as the normative requirements source and follow it; read context.md as the general entry point for verified facts, technical decisions, and supporting-note links. Keep both current when agreed material requirements or facts change. Discuss the roadmap, then present a complete revised numbered roadmap and draft roadmap.md as decisions settle. ${ROADMAP_MODE_RULE}`,
  replan: ({ state, guided }) =>
    `Discuss a revised roadmap while the ${state.replan?.from} phase of step ${state.currentStep} is paused. Read spec.md as the normative requirements source and context.md as the general entry point. Read the approved ${roadmapPath(state)} and the saved draft ${join(taskDir(state), state.replan?.draftName ?? "")}. Inspect the current design, relevant results or review evidence, and project files read-only as needed. Use task_write_artifact with artifact "custom" and filename "${state.replan?.draftName}" to update the draft only. ${state.commitVerified ? 'Use operation "append" to add agreed follow-up steps to the unchanged roadmap in English.' : 'Use operation "replace" to save the complete revised numbered roadmap in English.'} Preserve every earlier item verbatim, including multiline details. Keep the current number; if only later items change, preserve the current item verbatim too. If the current step already has a commit, plan any further changes as a new step. Summarize what changes and whether approval returns to the paused session or to ${guided ? "guided Implementation waiting for instructions" : "step preparation"}. Only /task accept applies the draft. Preserve the mode tags of the current step and any retained steps; use /task mode outside Replan to change an existing step’s mode. /task replan cancel returns to the paused phase without applying it. ${ROADMAP_MODE_RULE}`,
  prepare: ({ state }) =>
    `This is final preparation for step ${state.currentStep}. Read spec.md as the normative requirements source, context.md as the general entry point, ${roadmapPath(state)} and ${stepPath(state, state.currentStep)} if it exists. Read only earlier step-result artifacts relevant to this roadmap item: ${previousStepResultPaths(state, state.currentStep).join(", ") || "none exist"}. Briefly summarize the planned work and remind the user that this session is for final discussion, not coding. Discuss implementation details and checks; keep the agreed current-step design in ${stepPath(state, state.currentStep)}. ${preparationScope(state)} Do not edit project code. Only an explicit /task next for the settled design or /task accept approves delegation, finalizes the design, and opens Implementation. Capture the baseline only if one does not exist.`,
  implement: ({ state, guided, guidedRepairRun }) =>
    guided
      ? `This is guided implementation for step ${state.currentStep}. Read spec.md as the normative requirements source, context.md as the general entry point, the current item in ${roadmapPath(state)}, any relevant earlier step-result artifacts, and ${stepPath(state, state.currentStep)} if available as supplementary notes. The roadmap, notes, earlier requests, and review findings are context, not instructions to act. ${guidedRepairRun ? "The user explicitly started this repair turn from Review. Follow only the agreed findings in the current repair handoff below." : "Make changes only for the human user's explicit edit instruction in the current agent run. If the user is discussing, asking a question, or has not requested a change, do not edit code, even through shell commands or other tools."} Do not infer authorization from a previous run or a change of mode. After completing the requested work and focused checks, summarize and wait for the next instruction. Document new or changed public APIs according to project conventions. Use bash to stage the requested changes and make an intermediate Git commit only if the human explicitly asks for a commit in the current run. Start each intermediate commit subject with the exact prefix "[in progress] " (for example, "[in progress] Add input validation"). Intermediate commits still go through Review. Do not start review. The user runs /task next when the whole step is ready for review.`
      : `Implement or repair step ${state.currentStep} in this session. Read spec.md as the normative requirements source, context.md as the general entry point, ${roadmapPath(state)}, ${stepPath(state, state.currentStep)} if available, and relevant earlier step-result artifacts. Follow the current repair handoff below if present. Continue only unfinished work; do not use earlier repair inputs. Document new or changed public APIs according to project conventions. Run focused checks. Do not commit. Use /task next when ready for review.`,
  review: ({
    state,
    guided,
  }) => `Read spec.md as the normative requirements source and follow it; read context.md as the general entry point for verified knowledge and technical decisions. Review step ${state.currentStep} against the approved scope and implementation knowledge. ${reviewRoundScope(state, state.currentStep, guided)} Inspect relevant project code using read-only tools. Read the current implementation handoff at ${stepResultPath(state, state.currentStep)} if it exists, before drawing conclusions. Save ${reviewPath(state, state.currentStep)} as an English artifact using task_write_artifact with artifact "review", step ${state.currentStep}, and operation "create" (or "replace" when revising an existing report).

Start with # Review: step ${state.currentStep}, then include ## Summary and ## Findings. For each open finding, provide a short exact excerpt from the relevant diff, when available, in a fenced diff block immediately before its heading. Use a heading ### [P1] Short title for critical issues, [P2] for important issues, or [P3] for nonblocking issues. Follow it with exactly one Status: open line, a precise Location:, and a concise explanation of the verified defect and concrete impact. Use the same heading for a carried open finding. In a follow-up, list verified fixes as bullets under ## Previous findings; do not reopen unchanged findings previously resolved, dismissed, or deferred by the user. Only the user may defer a nonblocking finding through the checkpoint command. Do not report style preferences as defects. If there are no findings, write No findings. under ## Findings and include no finding headings or diff blocks. In your response, show each finding with its severity, location, impact, and the same diff excerpt. Discuss findings with the user; change statuses only after agreement, using resolved for fixed and dismissed for rejected. Do not edit project code or advance the workflow.${guided ? " Stay in this session after reporting, even if the result is clear. During discussion, update the current report with agreed corrections and repair details so only the agreed work is left open at handoff. Tell the user to run /task next when the report is settled; it starts repairs for remaining open findings or proceeds to Commit if none remain." : ""}`,
  "manual-review": ({ state }) =>
    `This is the manual review phase for step ${state.currentStep}. The automated review is complete. Read spec.md as the normative requirements source and context.md as the general entry point. Help the user inspect the changes and discuss their findings. Read ${stepResultPath(state, state.currentStep)} if relevant and available. ${manualReviewInput(state, state.currentStep)} Do not conduct another automated review, edit code, or commit. Use task_write_artifact for any agreed task-artifact updates. Manual-review findings route to Implementation. Only the user can accept the result and proceed to Commit with /task next or /task accept.`,
  commit: ({ state }) =>
    state.commitVerified
      ? "Commit is verified. Discuss specification coverage blockers with the user; do not commit again, run code review, or change the specification or approved roadmap to clear a finding. Record only agreed clarifications to the saved evidence. The user can append follow-up steps with /task replan or explicitly accept a specific exemption with /task coverage exempt NUMBER."
      : state.commitReady
        ? `Read spec.md as the normative requirements source and context.md as the general entry point. Present and explain the commit result already saved in this session. Do not implement, review, or edit project code. Task-artifact edits remain available through task_write_artifact. If a manual commit is pending, the user must commit the reviewed files before leaving; /task next verifies this. Only /task next (or /task accept) leaves this phase and starts the next step or completes the task.`
        : "Read spec.md as the normative requirements source and context.md as the general entry point. The commit result is not ready. If the workflow asks you to prepare a commit message, use the supplied commit diff as the complete scope and follow that request. Do not run Git, change project files, or invent a commit result. /task next retries message drafting or verifies the reviewed commit.",
  complete: () =>
    "Read spec.md as the normative requirements source and context.md as the general entry point. The task is complete. Do not edit project code through this task session; task-artifact edits remain available through task_write_artifact.",
};
