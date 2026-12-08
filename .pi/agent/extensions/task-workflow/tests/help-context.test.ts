import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildHelpContext,
  type HelpSessionEntry,
} from "../src/help-context.ts";

function message(role: string, content: string): HelpSessionEntry {
  return { type: "message", message: { role, content } };
}

test("selects the prompt answered by the latest assistant and retains the following warning", () => {
  const excerpt = buildHelpContext([
    message("user", "earlier prompt"),
    message("assistant", "earlier answer"),
    message("user", "initiating question"),
    message("assistant", "answer to initiating question"),
    message("user", "/task next"),
    {
      type: "custom_message",
      customType: "task-workflow-help-warning",
      content: "Could not check the next task action: invalid response.",
    },
  ]);
  assert.match(excerpt, /user: initiating question/);
  assert.match(excerpt, /assistant: answer to initiating question/);
  assert.match(excerpt, /user: \/task next/);
  assert.match(excerpt, /Could not check the next task action/);
  assert.doesNotMatch(excerpt, /earlier prompt/);
});

test("falls back to the most recent user when no assistant association exists", () => {
  const excerpt = buildHelpContext([
    message("user", "old prompt"),
    message("toolResult", "tool output"),
    message("user", "latest prompt"),
  ]);
  assert.match(excerpt, /latest prompt/);
  assert.doesNotMatch(excerpt, /old prompt/);
});

test("keeps the excerpt bounded when pinned notice labels alone exhaust the budget", () => {
  const branch: HelpSessionEntry[] = [
    message("user", "x"),
    ...Array.from({ length: 1000 }, (_, index) => ({
      type: "custom_message",
      content: `warning ${index}: ${"Details ".repeat(10)}end${index}`,
    })),
  ];
  for (const maxChars of [64, 16_000]) {
    const excerpt = buildHelpContext(branch, maxChars);
    assert.ok(excerpt.length <= maxChars);
    assert.match(excerpt, /^user: x\n/);
    assert.match(excerpt, /workflow notice: /);
    if (maxChars === 64) assert.match(excerpt, /9$/);
  }
});

test("excludes hidden kickoff messages and prioritizes trimming older tool output", () => {
  const hugeTool = `BEGIN TOOL OUTPUT\n${"irrelevant output\n".repeat(5000)}\nEND TOOL OUTPUT`;
  const excerpt = buildHelpContext(
    [
      {
        type: "custom_message",
        customType: "task-workflow-kickoff",
        content: "hidden kickoff text",
      },
      message("user", "preserve initiating prompt"),
      {
        type: "message",
        message: {
          role: "toolResult",
          content: [{ type: "text", text: hugeTool }],
        },
      },
      message("assistant", "recent assistant response"),
      message("user", "/task next"),
      {
        type: "custom_message",
        customType: "task-workflow-help-warning",
        content: "Transition check warning: invalid response.",
      },
    ],
    1000,
  );
  assert.ok(excerpt.length <= 1000);
  assert.match(excerpt, /preserve initiating prompt/);
  assert.match(excerpt, /Transition check warning/);
  assert.doesNotMatch(excerpt, /hidden kickoff text/);
  assert.match(excerpt, /toolResult: BEGIN TOOL OUTPUT/);
  assert.match(excerpt, /assistant: recent assistant response/);
  assert.doesNotMatch(excerpt, /END TOOL OUTPUT/);
});
