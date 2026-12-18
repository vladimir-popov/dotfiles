import { existsSync } from "node:fs";
import {
  sessionFor,
  setSessionFor,
  type Phase,
  type TaskState,
  type WorkflowMode,
} from "./phase-model.ts";
import { saveState } from "./task-state.ts";

/** Message for the replacement session; set triggerTurn to false to save context without running the agent. */
export type PhaseKickoff =
  | string
  | {
      customType: string;
      content: string;
      details?: unknown;
      triggerTurn?: boolean;
    };

type PhaseSessionPorts<Context, Fresh> = {
  currentFile(ctx: Context): string | undefined;
  stepMode(state: TaskState, step: number): WorkflowMode;
  notify(ctx: Context, message: string, severity: "info" | "warning"): void;
  createPhaseSession(
    state: TaskState,
    phase: Phase,
    step: number,
    parent?: string,
  ): string;
  switchSession(
    ctx: Context,
    file: string,
    kickoff?: PhaseKickoff,
    afterSwitch?: (fresh: Fresh) => Promise<void>,
  ): Promise<{ cancelled: boolean }>;
};

/** Compose phase persistence policy with host session operations. */
export function createPhaseSessionWorkflow<Context, Fresh>(
  ports: PhaseSessionPorts<Context, Fresh>,
) {
  /** Save the destination and its updates before switching; restore the entry snapshot on cancellation or error. */
  async function switchPhase(
    ctx: Context,
    state: TaskState,
    phase: Phase,
    step: number,
    kickoff: PhaseKickoff | undefined,
    existing?: string,
    afterSwitch?: (fresh: Fresh) => Promise<void>,
    destinationUpdates?: Partial<TaskState>,
  ): Promise<boolean> {
    const previous = JSON.parse(JSON.stringify(state)) as TaskState;
    const parent = ports.currentFile(ctx);
    const target = { ...state, ...destinationUpdates };
    if (
      (phase === "prepare" || phase === "implement" || phase === "review") &&
      !target.stepModes?.[String(step)]
    ) {
      destinationUpdates = {
        ...destinationUpdates,
        stepModes: {
          ...target.stepModes,
          [String(step)]: ports.stepMode(target, step),
        },
      };
    }
    const file =
      existing ||
      ports.createPhaseSession(
        { ...state, ...destinationUpdates },
        phase,
        step,
        parent,
      );
    delete state.interruptedSession;
    Object.assign(state, destinationUpdates);
    state.phase = phase;
    state.currentStep = step;
    if (!existing) setSessionFor(state, phase, file, step);
    saveState(state);
    try {
      const result = await ports.switchSession(ctx, file, kickoff, afterSwitch);
      if (result.cancelled) {
        saveState(previous);
        ports.notify(
          ctx,
          `Session switch was cancelled. Use /task ${state.id} to open its saved ${previous.phase} phase.`,
          "warning",
        );
        return false;
      }
      return true;
    } catch (error) {
      saveState(previous);
      throw error;
    }
  }

  /** Find or create the saved phase session and save a missing reference explicitly. */
  function ensurePhaseSession(
    ctx: Context,
    state: TaskState,
    phase: Phase,
    step: number,
  ): string {
    let file = sessionFor(state, phase, step);
    if (!file || !existsSync(file)) {
      // Tasks created by the previous extension have artifacts and state but no saved phase sessions.
      file = ports.createPhaseSession(
        state,
        phase,
        step,
        ports.currentFile(ctx),
      );
      setSessionFor(state, phase, file, step);
      saveState(state);
    }
    return file;
  }

  /** Open the saved phase session quietly, without requesting a kickoff. */
  async function continueTaskSession(
    ctx: Context,
    state: TaskState,
  ): Promise<void> {
    let phase = state.phase;
    let step = state.currentStep;
    if (phase === "complete") {
      step = state.completedSteps.at(-1) || step;
      phase = state.sessions?.commit?.[String(step)] ? "commit" : "review";
    }
    const file = ensurePhaseSession(ctx, state, phase, step);
    if (ports.currentFile(ctx) === file) {
      ports.notify(
        ctx,
        `Task ${state.id} is already in its ${phase} session.`,
        "info",
      );
      return;
    }
    const result = await ports.switchSession(ctx, file);
    if (result.cancelled)
      ports.notify(ctx, "⚠️ Session switch was cancelled.", "warning");
  }
  return { switchPhase, continueTaskSession, ensurePhaseSession };
}
