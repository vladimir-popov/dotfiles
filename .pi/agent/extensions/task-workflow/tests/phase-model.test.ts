import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type WorkflowMode,
  sessionFor,
  setSessionFor,
  TASK_PHASES,
} from "../src/phase-model.ts";
import { parseRoadmapItems, withRoadmapMode } from "../src/roadmap-replan.ts";
import { decideModeChange, migrateLegacyStepModes } from "../src/step-mode.ts";

test("migrates legacy roadmap tags and defaults idempotently without changing explicit modes", () => {
  const saved = state({
    phase: "implement",
    currentStep: 2,
    completedSteps: [1],
    stepModes: { "1": "planned" },
  });
  const roadmap =
    "# Roadmap\n\n1. [guided] **One** — scope.\n2. **Two** — scope.\n";
  const migrated = migrateLegacyStepModes(saved, roadmap, "guided");
  assert.deepEqual(migrated.stepModes, { "1": "planned", "2": "guided" });
  assert.deepEqual(
    migrateLegacyStepModes(migrated, roadmap, "planned"),
    migrated,
  );
  assert.deepEqual(saved.completedSteps, [1]);
});

test("explains and executes the same active-step switches in every phase", () => {
  for (const phase of TASK_PHASES) {
    for (const mode of ["planned", "guided"] as const) {
      const modes: Record<string, WorkflowMode> = [
        "research",
        "roadmap",
        "review-intake",
      ].includes(phase)
        ? {}
        : { 1: mode };
      const task = state({ phase, stepModes: modes, currentStep: 1 });
      const other = mode === "planned" ? "guided" : "planned";
      const described = decideModeChange(task, modes);
      assert.deepEqual(described, decideModeChange(task, modes, other));
      const expected =
        phase === "implement"
          ? mode === "guided"
            ? "prepare"
            : "implement"
          : (phase === "prepare" || phase === "manual-review") &&
              mode === "planned"
            ? "implement"
            : undefined;
      assert.equal(
        described.kind === "switch" ? described.destination : undefined,
        expected,
        `${phase}, ${mode}`,
      );
    }
  }
});

test("parses an optional strategy tag and replaces it without changing scope or line endings", () => {
  const roadmap =
    "# Roadmap\r\n\r\n1. **One** — First.\r\n2. [planned]  **Two** — Second.\r\n   More details.\r\n";
  assert.deepEqual(
    parseRoadmapItems(roadmap).map(({ title, mode }) => [title, mode]),
    [
      ["One", undefined],
      ["Two", "planned"],
    ],
  );
  assert.equal(
    withRoadmapMode(roadmap, 1, "guided"),
    roadmap.replace("1. ", "1. [guided] "),
  );
  assert.equal(
    withRoadmapMode(roadmap, 2, "guided"),
    roadmap.replace("[planned]", "[guided]"),
  );
  assert.throws(() => withRoadmapMode(roadmap, 3, "planned"), /not present/);
});

type State = Parameters<typeof sessionFor>[0];

function state(overrides: Partial<State> = {}): State {
  return {
    version: 1,
    id: "example",
    projectRoot: "/example",
    contextPath: "/example/context.md",
    phase: "review",
    currentStep: 2,
    completedSteps: [9, 1],
    reviewRound: 99,
    ...overrides,
  };
}

test("selects phase and step references, using the last stored review round", () => {
  const task = state({
    sessions: {
      research: "research",
      roadmap: "roadmap",
      prepare: { "1": "prepare-1", "2": "prepare-2" },
      implement: { "1": "implement-1", "2": "implement-2" },
      review: { "1": [], "2": ["review-first", "review-last"] },
      manualReview: { "1": [], "2": ["manual-first", "manual-last"] },
      commit: { "2": "commit-2" },
    },
  });
  assert.equal(sessionFor(task), "review-last");
  assert.equal(sessionFor(task, "research", 42), "research");
  assert.equal(sessionFor(task, "roadmap", 42), "roadmap");
  assert.equal(sessionFor(task, "prepare"), "prepare-2");
  assert.equal(sessionFor(task, "prepare", 1), "prepare-1");
  assert.equal(sessionFor(task, "implement"), "implement-2");
  assert.equal(sessionFor(task, "implement", 1), "implement-1");
  assert.equal(sessionFor(task, "manual-review"), "manual-last");
  assert.equal(sessionFor(task, "commit"), "commit-2");
  assert.equal(sessionFor(task, "commit", 1), undefined);
  assert.equal(sessionFor(task, "review", 1), undefined);
  assert.equal(sessionFor(task, "manual-review", 1), undefined);
  assert.equal(sessionFor(state({ sessions: {} })), undefined);
  assert.equal(sessionFor(state()), undefined);
});

test("Complete prefers Commit then Review for the last completed step, or falls back to the requested step", () => {
  const task = state({
    phase: "complete",
    sessions: {
      commit: { "1": "commit-1", "9": "commit-9" },
      review: { "1": ["review-1a", "review-1b"], "2": ["review-2"] },
      manualReview: { "1": ["manual-1"], "3": ["manual-3"] },
    },
  });
  assert.equal(sessionFor(task, "complete", 9), "commit-1");
  delete task.sessions!.commit!["1"];
  assert.equal(sessionFor(task), "review-1b");
  task.completedSteps = [9, 0];
  assert.equal(sessionFor(task), "review-2");
  task.completedSteps = [];
  assert.equal(sessionFor(task, "complete", 9), "commit-9");
  assert.equal(sessionFor(task, "complete", 3), undefined);
});

test("updates only the selected reference, appends duplicate rounds, and preserves the serialized shape", () => {
  const task = state();
  const initial = JSON.stringify(task);
  assert.equal(JSON.parse(initial).sessions, undefined);
  setSessionFor(task, "complete", "ignored");
  assert.equal(JSON.stringify(task), initial.slice(0, -1) + ',"sessions":{}}');

  const expected = {
    research: "research-new",
    roadmap: "roadmap-new",
    prepare: { "2": "prepare-2" },
    implement: { "1": "implement-1", "2": "implement-new" },
    review: { "1": ["review-1"], "2": ["review-2", "review-2"] },
    manualReview: { "1": ["manual-1"], "2": ["manual-2", "manual-2"] },
    commit: { "1": "commit-new", "2": "commit-2" },
  };
  setSessionFor(task, "research", "research-old");
  setSessionFor(task, "research", expected.research);
  setSessionFor(task, "roadmap", "roadmap-old");
  setSessionFor(task, "roadmap", expected.roadmap);
  setSessionFor(task, "prepare", "prepare-2");
  setSessionFor(task, "implement", "implement-1", 1);
  setSessionFor(task, "implement", "implement-old");
  setSessionFor(task, "implement", "implement-new");
  setSessionFor(task, "review", "review-1", 1);
  setSessionFor(task, "review", "review-2");
  setSessionFor(task, "review", "review-2");
  setSessionFor(task, "manual-review", "manual-1", 1);
  setSessionFor(task, "manual-review", "manual-2");
  setSessionFor(task, "manual-review", "manual-2");
  setSessionFor(task, "commit", "commit-old", 1);
  setSessionFor(task, "commit", "commit-2");
  setSessionFor(task, "commit", "commit-new", 1);
  setSessionFor(task, "complete", "ignored");
  assert.equal(
    JSON.stringify(task),
    JSON.stringify({ ...JSON.parse(initial), sessions: expected }),
  );
});
