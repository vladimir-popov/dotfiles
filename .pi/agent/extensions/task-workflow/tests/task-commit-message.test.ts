import assert from "node:assert/strict";
import { it } from "node:test";
import type { TaskState } from "../src/phase-model.ts";
import { parseCommitMessage } from "../src/task-commit-message.ts";

const state: TaskState = {
  version: 1,
  id: "example",
  projectRoot: "/project",
  contextPath: "/project/context.md",
  phase: "commit",
  currentStep: 1,
  completedSteps: [],
  pendingFiles: ["src/example.ts"],
  pendingSummary: "Use the reviewed value.",
};

it("keeps a title-only response without substituting a body", () => {
  assert.deepEqual(
    parseCommitMessage(" \r\nUse the new value\r\n ", state, 1),
    {
      title: "Use the new value",
      body: "",
    },
  );
});

it("accepts a body without a separator and retains its paragraphs", () => {
  const text = "Use the new value\r\nFirst paragraph.\r\n\r\nSecond paragraph.";
  assert.deepEqual(parseCommitMessage(text, state, 1), {
    title: "Use the new value",
    body: "First paragraph.\n\nSecond paragraph.",
  });
});

it("wraps later body lines even when indentation or a list prefix fills the line", () => {
  const word = "x".repeat(100);
  for (const prefix of [
    " ".repeat(70),
    `${" ".repeat(68)}- `,
    " ".repeat(80),
  ]) {
    const { body } = parseCommitMessage(
      `Title\n\nFirst paragraph.\n${prefix}${word}`,
      state,
      1,
    );
    const [first, ...wrapped] = body.split("\n");
    assert.equal(first, "First paragraph.");
    assert.ok(wrapped.length > 1);
    assert.ok(wrapped.every((line) => line.length <= 70));
    assert.equal(wrapped.join(""), `${prefix.trim()}${word}`);
  }
});

it("keeps the list marker when a long first word wraps", () => {
  const word = "x".repeat(69);
  for (const marker of ["- ", "10. "]) {
    const capacity = 70 - marker.length;
    const { body } = parseCommitMessage(
      `Title\n\n${marker}${word} followed by text`,
      state,
      1,
    );
    assert.equal(
      body,
      `${marker}${word.slice(0, capacity)}\n${" ".repeat(marker.length)}${word.slice(capacity)} followed by text`,
    );
  }
});

it("marks the deterministic fallback when the model returns no title", () => {
  assert.deepEqual(parseCommitMessage(" \n\t\n", state, 1), {
    title: "Update example.ts",
    body: "Use the reviewed value.",
    fallback: true,
  });
});
