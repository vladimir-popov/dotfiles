import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { reviewFileHash } from "../src/change-evidence.ts";
import type { TaskState, WorkflowMode } from "../src/phase-model.ts";
import {
  extractSpecificationRequirements,
  parseCoverageReport,
  type CoverageInput,
} from "../src/specification-coverage.ts";
import { taskExtension } from "./load-task-extension.ts";

const requirement =
  "Export UTF-8 CSV with headers in both foreground and background.";
const originalRoadmap = "# Roadmap\n\n1. **Export** — Implement CSV export.\n";
const covered = {
  id: extractSpecificationRequirements(requirement)[0].id,
  requirement,
  status: "covered",
  reason: "Both paths were delivered.",
  artifacts: ["step-1.md"],
};
const missing = {
  ...covered,
  status: "missing",
  reason: "The roadmap and completed work omit background export.",
};
const uncertain = {
  ...covered,
  status: "uncertain",
  reason:
    "The design includes headers, but the artifacts do not establish they were delivered.",
};

test("coverage parser requires one unique assessment for every inventory ID", () => {
  const spec = "# Specification\nFirst requirement.\n\nSecond requirement.\n";
  const requirements = extractSpecificationRequirements(spec);
  const input: CoverageInput = {
    task: { id: "test", phase: "commit", currentStep: 1, completedSteps: [1] },
    artifacts: { "spec.md": spec },
    requirements,
    missingEvidenceSteps: [],
    exemptions: [],
    specificationDigest: "digest",
  };
  const row = (item: (typeof requirements)[number]) => ({
    ...item,
    status: "covered",
    reason: "Implementation evidence supports this.",
    artifacts: [],
  });
  assert.throws(
    () =>
      parseCoverageReport(
        JSON.stringify({ requirements: [row(requirements[0])] }),
        input,
      ),
    /invalid response/,
  );
  assert.throws(
    () =>
      parseCoverageReport(
        JSON.stringify({
          requirements: [row(requirements[0]), row(requirements[0])],
        }),
        input,
      ),
    /invalid response/,
  );
  assert.throws(
    () =>
      parseCoverageReport(
        JSON.stringify({
          requirements: [
            row(requirements[0]),
            row({ id: "unknown", requirement: "Unknown" }),
          ],
        }),
        input,
      ),
    /invalid response/,
  );
  assert.equal(
    parseCoverageReport(
      JSON.stringify({ requirements: requirements.map(row) }),
      input,
    ).requirements.length,
    2,
  );
});

type Host = Parameters<typeof taskExtension>[0];
type Command = Parameters<Host["registerCommand"]>[1];
type Context = Parameters<Command["handler"]>[1];

function fixture(
  t: TestContext,
  options: {
    mode?: WorkflowMode;
    commit?: "auto" | "manual";
    intake?: boolean;
    autoAdvance?: boolean;
  } = {},
) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "task-coverage-")));
  const oldAgent = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = cwd;
  t.after(() => {
    if (oldAgent === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = oldAgent;
    rmSync(cwd, { recursive: true, force: true });
  });
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Coverage Test");
  git("config", "user.email", "coverage@example.test");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(cwd, "code.txt"), "original\n");
  git("add", "code.txt");
  git("commit", "-qm", "Initial code");
  const id = "coverage";
  const runtime = join(cwd, ".agents", "task-workflow", id);
  const directory = join(runtime, "context");
  const statePath = join(runtime, "state.json");
  const contextPath = join(directory, "context.md");
  mkdirSync(directory, { recursive: true });
  const read = (name: string) => readFileSync(join(directory, name), "utf8");
  const write = (name: string, content: string) =>
    writeFileSync(join(directory, name), content);
  write(
    "spec.md",
    `# Specification\n${options.intake ? "" : `${requirement}\n`}`,
  );
  write("context.md", "# Technical context\n\nUse UTF-8.\n");
  write("step-1.md", "# Design\n\nExport and verify CSV output.\n");
  write(
    "step-evidence-1.md",
    `## Step\n1\n\n## Requirements addressed\n${requirement}\n\n## Implemented behavior\nBoth export paths produce CSV.\n\n## Checks and results\nTests passed.\n\n## Limitations and unresolved issues\nNone known.\n\n## User-approved deviations\nNone recorded.\n\n## Git revision\nNot applicable in fixture.\n`,
  );
  write("roadmap.md", originalRoadmap);
  writeFileSync(
    join(runtime, "config.json"),
    JSON.stringify({
      autoCommit: options.commit === "auto" || options.autoAdvance,
      backgroundModels: {
        specificationCoverage: { provider: "test", model: "coverage-model" },
      },
    }),
  );
  let session = join(runtime, "first-commit.jsonl");
  const entries = (state: TaskState) => [
    {
      type: "custom",
      customType: "task-workflow-link",
      data: { id, statePath, phase: state.phase, step: state.currentStep },
    },
    {
      type: "message",
      message: { role: "user", content: "private discussion not for coverage" },
    },
  ];
  const persist = (state: TaskState) =>
    writeFileSync(statePath, JSON.stringify(state));
  const state = () => JSON.parse(readFileSync(statePath, "utf8")) as TaskState;
  const initial: TaskState = {
    version: 1,
    id,
    projectRoot: cwd,
    contextPath,
    phase: "commit",
    currentStep: 1,
    completedSteps: [1],
    stepModes: { 1: options.mode ?? "planned" },
    sessions: { commit: { 1: session } },
    commitReady: true,
    commitResult: "No commit necessary.",
  };
  if (options.intake)
    initial.reviewSource = {
      head: git("rev-parse", "HEAD"),
      base: git("rev-parse", "HEAD"),
      excludedLocalPaths: [],
    };
  if (options.commit) {
    writeFileSync(join(cwd, "code.txt"), "export\n");
    const hash = reviewFileHash(cwd, "code.txt");
    if (options.commit === "manual") {
      initial.commitPendingFiles = ["code.txt"];
      initial.commitPendingHashes = { "code.txt": hash };
    } else {
      initial.commitReady = false;
      initial.commitDraft = "Implement CSV export";
      initial.pendingFiles = ["code.txt"];
      initial.pendingHashes = { "code.txt": hash };
      initial.pendingAutoCommitEligible = true;
      write("implementation-1.diff", "Reviewed patch\n");
    }
  }
  writeFileSync(session, JSON.stringify(entries(initial)));
  persist(initial);
  const requests: CoverageInput[] = [];
  const notices: string[] = [];
  const messages: string[] = [];
  let reply: (input: CoverageInput) => {
    stopReason?: string;
    text?: string;
    requirements?: unknown[];
  } = () => ({ requirements: [covered] });
  const model = {
    provider: "test",
    id: "session-model",
    contextWindow: 128_000,
    maxTokens: 4096,
  };
  const ctx = {
    cwd,
    model,
    isIdle: () => true,
    ui: {
      notify: (message: string) => notices.push(message),
      setStatus() {},
      setWidget() {},
    },
    sessionManager: {
      getSessionFile: () => session,
      getBranch: () => JSON.parse(readFileSync(session, "utf8")),
      appendCustomMessageEntry() {},
    },
    async switchSession(
      file: string,
      options?: { withSession?: (fresh: unknown) => Promise<void> },
    ) {
      session = file;
      await options?.withSession?.({ ...ctx, sendMessage });
      return { cancelled: false };
    },
    modelRegistry: {
      find: (_provider: string, id: string) => ({ ...model, id }),
      async complete(
        selected: typeof model,
        request: {
          systemPrompt: string;
          messages: { content: { text: string }[] }[];
        },
      ) {
        assert.equal(selected.id, "coverage-model");
        assert.equal(request.messages.length, 1);
        assert.match(request.systemPrompt, /spec\.md alone is normative/);
        const evidence = request.messages[0].content[0].text;
        assert.doesNotMatch(evidence, /private discussion|Reviewed patch/);
        const input = JSON.parse(evidence) as CoverageInput;
        requests.push(input);
        const { stopReason = "stop", text, requirements } = reply(input);
        return {
          stopReason,
          content: [
            { type: "text", text: text ?? JSON.stringify({ requirements }) },
          ],
        };
      },
    },
  };
  function sendMessage(
    message: { content: string },
    opts?: { triggerTurn?: boolean },
  ) {
    if (message.content.startsWith("Specification Coverage Check"))
      assert.equal(opts?.triggerTurn, false);
    messages.push(message.content);
  }
  let command: Command | undefined;
  let settled:
    ((event: { aborted: boolean }, ctx: unknown) => Promise<void>) | undefined;
  const run = (args: string) => {
    assert.ok(command);
    return command.handler(args, ctx as unknown as Context);
  };
  function restart() {
    taskExtension({
      events: { on() {} },
      on(name: string, handler: typeof settled) {
        if (name === "agent_settled") settled = handler;
      },
      registerTool() {},
      registerShortcut() {},
      registerCommand(name: string, options: Command) {
        if (name === "task") command = options;
      },
      getSessionName() {},
      setSessionName() {},
      sendMessage,
      sendUserMessage(text: string) {
        return run(text.replace(/^\/task /, ""));
      },
    } as Host);
  }
  restart();
  return {
    state,
    persist,
    read,
    write,
    git,
    requests,
    notices,
    messages,
    run,
    restart,
    settle: () => settled!({ aborted: false }, ctx),
    respond: (response: typeof reply) => {
      reply = response;
    },
    atFollowUpCommit() {
      session = join(runtime, "second-commit.jsonl");
      const before = state();
      const after: TaskState = {
        ...before,
        phase: "commit",
        completedSteps: [1, 2],
        commitReady: true,
        sessions: {
          ...before.sessions,
          commit: { ...before.sessions?.commit, 2: session },
        },
      };
      writeFileSync(session, JSON.stringify(entries(after)));
      persist(after);
    },
  };
}

for (const mode of ["planned", "guided"] as const) {
  for (const commit of ["manual", "auto"] as const) {
    test(`checks coverage after ${commit} Commit in ${mode} mode`, async (t) => {
      const task = fixture(t, { mode, commit });
      if (commit === "manual") {
        await task.run("next");
        assert.match(task.notices.at(-1)!, /Uncommitted changes/);
        assert.equal(task.requests.length, 0);
        task.git("commit", "-qam", "Manual step commit");
      }
      await task.run("next");
      assert.equal(task.state().phase, "complete", task.notices.join("\n"));
      assert.equal(
        task.state().coverageReport?.requirements[0].status,
        "covered",
      );
      assert.equal(task.git("rev-list", "--count", "HEAD"), "2");
      assert.equal(task.requests.length, 1);
      assert.deepEqual(Object.keys(task.requests[0].artifacts).sort(), [
        "context.md",
        "roadmap.md",
        "spec.md",
        "step-1.md",
        "step-evidence-1.md",
      ]);
      assert.equal(task.requests[0].task.stepModes?.[1], mode);
    });
  }
}

for (const row of [
  missing,
  {
    ...missing,
    reason: "Only foreground CSV was implemented; background CSV is missing.",
  },
  uncertain,
]) {
  test(`blocks completion: ${row.reason}`, async (t) => {
    const task = fixture(t);
    task.respond(() => ({ requirements: [row] }));
    await task.run("next");
    assert.equal(task.state().phase, "commit");
    assert.equal(task.state().commitVerified, true);
    assert.deepEqual(task.state().coverageReport?.blockers, [row]);
    assert.match(task.messages.at(-1)!, new RegExp(row.status));
    assert.ok(task.messages.at(-1)!.includes(row.reason));
  });
}

test("missing implementation evidence forces covered assessments to uncertain", async (t) => {
  const task = fixture(t);
  task.write("step-evidence-1.md", "");
  task.respond(() => ({ requirements: [covered] }));
  await task.run("next");
  assert.equal(task.state().phase, "commit");
  assert.equal(task.state().coverageReport?.blockers[0].status, "uncertain");
});

test("reverting a verified implementation prevents a later coverage pass from completing", async (t) => {
  const task = fixture(t, { commit: "auto" });
  task.respond(() => ({ requirements: [missing] }));
  await task.run("next");
  assert.equal(task.state().phase, "commit");
  const legacyCheckpoint = task.state();
  delete legacyCheckpoint.commitVerification;
  delete legacyCheckpoint.commitSourceFiles;
  delete legacyCheckpoint.commitSourceHashes;
  task.persist(legacyCheckpoint);
  task.git("revert", "--no-edit", "HEAD");
  task.respond(() => ({ requirements: [covered] }));
  await task.run("next");
  assert.equal(task.state().phase, "commit");
  assert.match(
    task.notices.join("\\n"),
    /old Commit result changed after verification/,
  );
});

test("a Git change during the background coverage request invalidates its reply", async (t) => {
  const task = fixture(t, { commit: "auto" });
  task.respond(() => {
    task.git("revert", "--no-edit", "HEAD");
    return { requirements: [covered] };
  });
  await task.run("next");
  assert.equal(task.state().phase, "commit");
  assert.equal(task.state().coverageReport, undefined);
  assert.match(task.notices.join("\\n"), /verified implementation changed/);
});

test("an automatically dispatched no-change close checks only once until explicitly retried", async (t) => {
  const task = fixture(t, { mode: "guided", autoAdvance: true });
  task.respond(() => ({ requirements: [missing] }));
  await task.settle();
  assert.equal(task.state().commitVerified, true, task.notices.join("\n"));
  assert.equal(task.requests.length, 1);
  await task.settle();
  assert.equal(task.requests.length, 1);
  await task.run("accept");
  assert.equal(task.state().phase, "commit");
  assert.equal(task.requests.length, 2);
});

test("an explicit exemption survives reopening and is applied by the orchestrator", async (t) => {
  const task = fixture(t);
  task.respond(() => ({ requirements: [missing] }));
  await task.run("next");
  task.restart();
  await task.run("coverage");
  assert.match(task.messages.at(-1)!, /1\. \*\*missing\*\*/);
  await task.run("coverage exempt 1");
  assert.equal(task.state().coverageExemptions?.[0].requirement, requirement);
  await task.run("next");
  assert.deepEqual(task.requests[1].exemptions, [
    { requirementId: covered.id, requirement },
  ]);
  assert.equal(task.state().phase, "complete", task.notices.join("\n"));
});

test("editing the specification invalidates the displayed report and prior exemptions", async (t) => {
  const task = fixture(t);
  task.respond(() => ({ requirements: [missing] }));
  await task.run("next");
  await task.run("coverage exempt 1");
  const changed = requirement.replace("UTF-8", "UTF-16");
  task.write("spec.md", `# Specification\n${changed}\n`);
  await task.run("coverage exempt 1");
  assert.match(task.notices.at(-1)!, /spec\.md changed/);
  task.respond(() => ({
    requirements: [
      {
        ...missing,
        ...extractSpecificationRequirements(changed)[0],
      },
    ],
  }));
  await task.run("next");
  assert.deepEqual(task.requests[1].exemptions, []);
  assert.equal(task.state().coverageReport?.blockers[0].requirement, changed);
});

test("coverage follow-ups use approved replan, preserve step 1, and check again after step 2", async (t) => {
  const task = fixture(t, { commit: "auto" });
  task.write(
    "step-result-1.md",
    "Foreground export implemented; background is absent.\n",
  );
  const design = task.read("step-1.md");
  const result = task.read("step-result-1.md");
  task.respond(() => ({ requirements: [missing] }));
  await task.run("next");
  const head = task.git("rev-parse", "HEAD");
  const commitSession = task.state().sessions?.commit?.[1];
  await task.run("replan Add background export");
  const draft = task.state().replan?.draftName;
  assert.ok(draft, task.notices.join("\n"));
  task.write(
    draft,
    originalRoadmap.replace("Implement CSV export", "Redesign CSV export"),
  );
  await task.run("accept");
  assert.equal(task.state().phase, "replan");
  assert.match(task.notices.at(-1)!, /append follow-up/);
  const newRoadmap =
    originalRoadmap +
    "2. **Background export** — Add headers to background CSV.\n";
  task.write(draft, newRoadmap);
  await task.run("accept");
  assert.equal(task.state().phase, "commit", task.notices.join("\n"));
  await task.run("next");
  assert.equal(task.state().phase, "prepare", task.notices.join("\n"));
  assert.equal(task.state().currentStep, 2);
  assert.deepEqual(task.state().completedSteps, [1]);
  assert.equal(task.requests.length, 1);
  assert.equal(task.read("roadmap.md"), newRoadmap);
  assert.equal(task.read("step-1.md"), design);
  assert.equal(task.read("step-result-1.md"), result);
  assert.equal(task.git("rev-parse", "HEAD"), head);
  assert.equal(task.state().sessions?.commit?.[1], commitSession);
  task.write("step-result-2.md", "Background exports now include headers.\n");
  task.write(
    "step-evidence-2.md",
    "## Step\n2\n\n## Requirements addressed\nBackground export requirement.\n\n## Implemented behavior\nBackground exports include headers.\n\n## Checks and results\nTests passed.\n\n## Limitations and unresolved issues\nNone known.\n\n## User-approved deviations\nNone recorded.\n\n## Git revision\nNot applicable in fixture.\n",
  );
  task.atFollowUpCommit();
  task.respond(() => ({
    requirements: [
      { ...covered, artifacts: ["step-result-1.md", "step-result-2.md"] },
    ],
  }));
  await task.run("next");
  assert.equal(task.state().phase, "complete", task.notices.join("\n"));
  assert.deepEqual(task.requests[1].task.completedSteps, [1, 2]);
  assert.ok(task.requests[1].artifacts["step-result-2.md"]);
});

for (const response of [
  () => {
    throw new Error("provider failed");
  },
  () => ({ stopReason: "aborted" }),
  () => ({ stopReason: "length", requirements: [covered] }),
  () => ({ text: "not JSON" }),
  () => ({ requirements: [] }),
  () => ({ requirements: [{ ...covered, status: "exempted" }] }),
  () => ({ requirements: [{ ...covered, requirement: "Not in spec.md" }] }),
]) {
  test(`failed or invalid check ${response.toString()} is safe to retry after restart`, async (t) => {
    const task = fixture(t, { commit: "auto" });
    task.respond(response);
    await task.run("next");
    assert.equal(task.state().phase, "commit");
    assert.equal(task.state().commitVerified, true);
    assert.match(task.notices.at(-1)!, /use \/task next to retry/);
    const head = task.git("rev-parse", "HEAD");
    task.restart();
    task.respond(() => ({ requirements: [covered] }));
    await task.run("next");
    assert.equal(task.state().phase, "complete", task.notices.join("\n"));
    assert.equal(task.git("rev-parse", "HEAD"), head);
    assert.equal(task.git("rev-list", "--count", "HEAD"), "2");
  });
}

test("an unreadable specification blocks completion; restoring it permits retry", async (t) => {
  const task = fixture(t);
  const path = join(
    task.state().projectRoot,
    ".agents",
    "task-workflow",
    "coverage",
    "context",
    "spec.md",
  );
  const specification = task.read("spec.md");
  rmSync(path);
  mkdirSync(path);
  await task.run("next");
  assert.equal(task.requests.length, 0);
  assert.equal(task.state().phase, "commit");
  assert.match(task.notices.at(-1)!, /spec\.md/);
  rmSync(path, { recursive: true });
  task.write("spec.md", specification);
  await task.run("next");
  assert.equal(task.state().phase, "complete");
});

test("a reply for evidence changed during the request cannot complete the task", async (t) => {
  const task = fixture(t);
  task.respond(() => {
    task.write(
      "step-result-1.md",
      "The background implementation was not delivered.\n",
    );
    return { requirements: [covered] };
  });
  await task.run("next");
  assert.equal(task.state().phase, "commit");
  assert.match(task.notices.at(-1)!, /evidence or task state changed/);
  task.respond(() => ({ requirements: [missing] }));
  await task.run("next");
  assert.ok(task.requests[1].artifacts["step-result-1.md"]);
  assert.equal(task.state().coverageReport?.blockers[0].status, "missing");
});

test("Review Intake with a normative specification runs the check", async (t) => {
  const task = fixture(t, { intake: true });
  task.write("spec.md", `# Specification\n${requirement}\n`);
  task.respond(() => ({ requirements: [uncertain] }));
  await task.run("next");
  assert.equal(task.state().phase, "commit");
  assert.equal(task.requests.length, 1);
});

test("Review Intake without a normative specification skips the check", async (t) => {
  const task = fixture(t, { intake: true });
  await task.run("next");
  assert.equal(task.state().phase, "complete", task.notices.join("\n"));
  assert.equal(task.requests.length, 0);
});
