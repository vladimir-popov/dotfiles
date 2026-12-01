import assert from "node:assert/strict";
import {
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { TaskState } from "../src/phase-model.ts";
import { formatTaskContextStats } from "../src/task-context-stats.ts";
import { sessionDirectory } from "../src/task-state.ts";

test("context report weights calls, groups phases, and deduplicates session IDs", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "task-context-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state: TaskState = {
    version: 1,
    projectRoot: root,
    id: "T-1",
    contextPath: join(root, "context.md"),
    phase: "implement",
    currentStep: 1,
    completedSteps: [],
  };
  const directory = sessionDirectory(state);
  const snapshots = join(root, "inspector");
  await mkdir(directory, { recursive: true });
  await mkdir(snapshots);
  const session = async (id: string, phase?: string) => {
    const path = join(directory, `${id}.jsonl`);
    const header = JSON.stringify({ type: "session", id });
    const metadata = phase
      ? JSON.stringify({
          type: "custom",
          customType: "task-workflow-link",
          data: { phase },
        })
      : "";
    await writeFile(path, `${header}\n${metadata}\n`);
    return path;
  };
  const snapshot = (id: string, data: object) =>
    writeFile(join(snapshots, `${id}.json`), JSON.stringify(data));
  const implement = await session("id-implementation", "implement");
  await copyFile(implement, join(directory, "copy.jsonl"));
  const research = await session("id-research");
  const review = await session("id-review", "review");
  await session("id-old", "collect");
  await session("id-no-snapshot", "commit");
  await session("id-invalid", "prepare");
  await symlink(review, join(directory, "unsafe.jsonl"));
  state.sessions = { research, review: { "1": [review] } };
  await snapshot("id-implementation", {
    schemaVersion: 3,
    attemptCount: 3,
    breakdown: {
      calls: 3,
      peak: 700,
      sources: {
        "tool-result:read": 900,
        "phase-instructions": 100,
        "knowledge-base": 200,
      },
      jumps: [
        { call: 2, increase: 500, contributors: { "tool-result:read": 500 } },
      ],
    },
  });
  await snapshot("id-research", {
    schemaVersion: 3,
    attemptCount: 1,
    breakdown: {
      calls: 1,
      peak: 100,
      sources: { "skill-catalog": 100 },
      jumps: [],
    },
  });
  await snapshot("id-old", { schemaVersion: 2, attemptCount: 10 });
  await snapshot("id-invalid", {
    schemaVersion: 3,
    attemptCount: 99,
    breakdown: {
      calls: 1,
      peak: 5,
      sources: { "private/path": 5 },
      jumps: [],
    },
  });
  const report = await formatTaskContextStats(state, implement, snapshots);
  assert.match(
    report,
    /Saved snapshots: 3\/6 identified sessions · 14 observed provider attempts/,
  );
  assert.match(report, /Unreadable or missing session files: 1/);
  assert.match(
    report,
    /## Task total\n\nSessions with source data: 2 of 6 identified.\nExcluded from source estimates: 1 with a snapshot but no source observations; 3 without a usable snapshot.\n4 observed calls · peak ~700/,
  );
  assert.match(report, /full bar = 100%/);
  assert.match(report, /15\.4%  Knowledge base: ~50 tokens\/call/);
  assert.match(report, /16\.7%  Knowledge base: ~67 tokens\/call/);
  assert.match(
    report,
    /█{11}▏░{4}\s+69\.2%  Tool results: read: ~225 tokens\/call/,
  );
  assert.match(
    report,
    /## research\n\nSessions with source data: 1 of 2 identified/,
  );
  assert.match(report, /█{16}\s+100\.0%  Skill catalog: ~100 tokens\/call/);
  assert.match(
    report,
    /## implement\n\nSessions with source data: 1 of 1 identified/,
  );
  assert.match(
    report,
    /█{12}░{4}\s+75\.0%  Tool results: read: ~300 tokens\/call/,
  );
  assert.match(
    report,
    /## review\n\nSessions with source data: 0 of 1 identified/,
  );
  assert.match(
    report,
    /implement · session …entation · call 2: \+500 tokens \(Tool results: `read` \+500\)/,
  );
  assert.doesNotMatch(report, /private\/path/);

  const unavailable = await formatTaskContextStats(
    state,
    implement,
    join(root, "disabled"),
  );
  assert.match(unavailable, /Saved snapshots: 0\/6 identified sessions/);
  assert.match(unavailable, /No source breakdown available/);
  assert.match(unavailable, /## review/);
  assert.doesNotMatch(unavailable, /peak ~0|full bar = 100%/);
});
