import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  applyTaskArtifact,
  artifactPath,
  specPath,
} from "../src/task-artifacts.ts";
import type { TaskState } from "../src/phase-model.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

describe("task artifact paths", () => {
  it("resolves the specification beside the saved context file", () => {
    const state = {
      contextPath: "/legacy/task/context/context.md",
    } as TaskState;

    assert.equal(specPath(state), "/legacy/task/context/spec.md");
    assert.equal(artifactPath(state, "spec"), "/legacy/task/context/spec.md");
  });

  it("writes a manually placed spec beside a saved legacy context", () => {
    const projectRoot = mkdtempSync(join(tmpdir(), "task-artifacts-test-"));
    roots.push(projectRoot);
    const canonicalDirectory = join(
      projectRoot,
      ".agents",
      "task-workflow",
      "task-id",
      "context",
    );
    const savedDirectory = join(
      projectRoot,
      ".agents",
      "projects",
      "task-id",
      "context",
    );
    mkdirSync(canonicalDirectory, { recursive: true });
    mkdirSync(savedDirectory, { recursive: true });
    const contextPath = join(savedDirectory, "context.md");
    const specificationPath = join(savedDirectory, "spec.md");
    writeFileSync(contextPath, "# Context\n");
    writeFileSync(specificationPath, "# Specification\n");
    const state = {
      id: "task-id",
      projectRoot,
      contextPath,
      currentStep: 1,
    } as TaskState;

    applyTaskArtifact(state, "spec", "append", "Updated requirement");

    assert.equal(
      readFileSync(specificationPath, "utf8"),
      "# Specification\nUpdated requirement\n",
    );
  });
});
