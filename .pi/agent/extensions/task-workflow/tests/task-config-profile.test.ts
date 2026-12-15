import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  createTaskConfig,
  projectConfigPath,
  resolveModelSettings,
  taskConfigPath,
} from "../src/task-config.ts";
import type { TaskState } from "../src/phase-model.ts";

const config = createTaskConfig((value) => value);

function withSettings(t: TestContext, settings: unknown) {
  const root = mkdtempSync(join(tmpdir(), "task-config-profile-"));
  const previousDir = process.env.PI_CODING_AGENT_DIR;
  const previousProfile = process.env.PI_PROFILE;
  process.env.PI_CODING_AGENT_DIR = root;
  writeFileSync(join(root, "settings.json"), JSON.stringify(settings));
  t.after(() => {
    if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousDir;
    if (previousProfile === undefined) delete process.env.PI_PROFILE;
    else process.env.PI_PROFILE = previousProfile;
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function task(root: string): TaskState {
  return {
    version: 1,
    id: "sample",
    projectRoot: root,
    contextPath: join(
      root,
      ".agents",
      "task-workflow",
      "sample",
      "context",
      "context.md",
    ),
    phase: "implement",
    currentStep: 3,
    completedSteps: [],
  };
}

test("selected profile resolves direct and environment selectors, and merges every scope per map key", (t) => {
  const root = withSettings(t, {
    "task-workflow": {
      mode: "manual",
      phaseModels: {
        implement: { provider: "base", model: "base" },
        review: { provider: "base", model: "review" },
      },
      backgroundModels: {
        commitMessage: { provider: "base", model: "commit" },
      },
    },
    profile: "$PI_PROFILE",
    profiles: {
      work: {
        mode: "semi-auto",
        autoCommit: true,
        phaseModels: { implement: { provider: "profile", model: "profile" } },
        backgroundModels: {
          transitionCheck: { provider: "profile", model: "transition" },
        },
      },
    },
  });
  process.env.PI_PROFILE = "work";
  const state = task(root);
  mkdirSync(join(root, ".agents", "task-workflow"), { recursive: true });
  writeFileSync(
    projectConfigPath(root),
    JSON.stringify({
      mode: "manual",
      phaseModels: { implement: { provider: "project", model: "project" } },
      backgroundModels: {
        commitMessage: { provider: "project", model: "project-commit" },
      },
    }),
  );
  mkdirSync(taskConfigPath(state).replace(/\/config\.json$/, ""), {
    recursive: true,
  });
  writeFileSync(
    taskConfigPath(state),
    JSON.stringify({
      phaseModels: { implement: { provider: "task", model: "task" } },
      backgroundModels: {
        openQuestionsCheck: { provider: "task", model: "questions" },
      },
    }),
  );
  assert.deepEqual(config.effectiveConfig(state), {
    mode: "manual",
    autoCommit: true,
    phaseModels: {
      implement: { provider: "task", model: "task" },
      review: { provider: "base", model: "review" },
    },
    backgroundModels: {
      commitMessage: { provider: "project", model: "project-commit" },
      transitionCheck: { provider: "profile", model: "transition" },
      openQuestionsCheck: { provider: "task", model: "questions" },
    },
    phaseTools: {},
    additionalPhaseTools: {},
    hotkeys: {},
    statusColors: {},
  });
});

test("expands string references in global settings and the selected profile, but not in local config", (t) => {
  const root = withSettings(t, {
    "task-workflow": {
      phaseModels: { roadmap: { provider: "base", model: "$PI_PROFILE" } },
      backgroundModels: {
        transitionCheck: { model: "$TASK_WORKFLOW_TEST_MODEL" },
      },
      include: ["$PI_PROFILE"],
      ignoredSetting: "$UNUSED_MODEL",
    },
    profile: "work",
    profiles: {
      work: {
        phaseModels: {
          research: { provider: "provider", model: "prefix/$PI_PROFILE" },
          review: {
            provider: "$PI_PROFILE",
            model: "$TASK_WORKFLOW_TEST_MODEL",
            thinkingLevel: "$TASK_WORKFLOW_TEST_THINKING",
          },
          prepare: null,
        },
        backgroundModels: { help: { model: "$PI_PROFILE" } },
      },
      unused: { phaseModels: { implement: { model: "$UNUSED_MODEL" } } },
    },
  });
  process.env.PI_PROFILE = "openrouter";
  for (const [name, value] of Object.entries({
    TASK_WORKFLOW_TEST_MODEL: "vendor/review-model",
    TASK_WORKFLOW_TEST_THINKING: "high",
  })) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const state = task(root);
  mkdirSync(dirname(taskConfigPath(state)), { recursive: true });
  writeFileSync(
    projectConfigPath(root),
    JSON.stringify({
      phaseModels: { implement: { provider: "project", model: "$PI_PROFILE" } },
    }),
  );
  writeFileSync(
    taskConfigPath(state),
    JSON.stringify({ exclude: ["$PI_PROFILE"] }),
  );
  const effective = config.effectiveConfig(state);
  assert.deepEqual(effective.include, ["openrouter"]);
  assert.deepEqual(effective.exclude, ["$PI_PROFILE"]);
  assert.deepEqual(effective.phaseModels, {
    roadmap: { provider: "base", model: "openrouter" },
    research: { provider: "provider", model: "prefix/$PI_PROFILE" },
    review: {
      provider: "openrouter",
      model: "vendor/review-model",
      thinkingLevel: "high",
    },
    prepare: null,
    implement: { provider: "project", model: "$PI_PROFILE" },
  });
  assert.deepEqual(effective.backgroundModels, {
    transitionCheck: { model: "vendor/review-model" },
    help: { model: "openrouter" },
  });

  process.env.TASK_WORKFLOW_TEST_THINKING = "invalid";
  assert.throws(
    () => config.effectiveConfig(state),
    /Invalid phaseModels\.review\.thinkingLevel/,
  );
  for (const value of [undefined, "", "  "]) {
    if (value === undefined) delete process.env.TASK_WORKFLOW_TEST_THINKING;
    else process.env.TASK_WORKFLOW_TEST_THINKING = value;
    assert.throws(
      () => config.effectiveConfig(state),
      /phaseModels\.review\.thinkingLevel references unset or blank environment variable TASK_WORKFLOW_TEST_THINKING: .* \(profile work\)/,
    );
  }
});

test("decodes explicit JSON references before validation without re-expanding env values", (t) => {
  withSettings(t, {
    "task-workflow": {
      autoCommit: "$json:TASK_WORKFLOW_TEST_AUTO_COMMIT",
      reviewCyclesBeforePause: "$json:TASK_WORKFLOW_TEST_CYCLES",
      exclude: "$json:TASK_WORKFLOW_TEST_EXCLUDE",
      backgroundModels: { help: { model: "$TASK_WORKFLOW_TEST_MODEL" } },
    },
  });
  for (const [name, value] of Object.entries({
    TASK_WORKFLOW_TEST_AUTO_COMMIT: "true",
    TASK_WORKFLOW_TEST_CYCLES: "0",
    TASK_WORKFLOW_TEST_EXCLUDE: '["build/**","$LITERAL"]',
    TASK_WORKFLOW_TEST_MODEL: "123",
  })) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  assert.deepEqual(config.readConfig(), {
    autoCommit: true,
    reviewCyclesBeforePause: 0,
    exclude: ["build/**", "$LITERAL"],
    backgroundModels: { help: { model: "123" } },
  });

  process.env.TASK_WORKFLOW_TEST_AUTO_COMMIT = "yes";
  assert.throws(
    () => config.readConfig(),
    /autoCommit requires valid JSON in environment variable TASK_WORKFLOW_TEST_AUTO_COMMIT: .*settings\.json/,
  );
  process.env.TASK_WORKFLOW_TEST_AUTO_COMMIT = '"true"';
  assert.throws(() => config.readConfig(), /autoCommit must be a boolean/);
});

test("resolves each model field from the entry, workflow defaults, or session in order", (t) => {
  const root = withSettings(t, {
    "task-workflow": {
      provider: "$PI_PROFILE",
      model: "default-model",
      phaseModels: { roadmap: { model: "roadmap-model" }, research: null },
      backgroundModels: { help: {} },
    },
  });
  process.env.PI_PROFILE = "workflow-provider";
  const effective = config.effectiveConfig(task(root));
  const session = { provider: "session-provider", id: "session-model" };
  assert.deepEqual(
    resolveModelSettings(
      effective,
      effective.phaseModels?.roadmap,
      session,
      "low",
    ),
    {
      provider: "workflow-provider",
      model: "roadmap-model",
      thinkingLevel: "low",
    },
  );
  assert.deepEqual(
    resolveModelSettings(
      effective,
      effective.backgroundModels?.help,
      undefined,
      undefined,
    ),
    {
      provider: "workflow-provider",
      model: "default-model",
      thinkingLevel: undefined,
    },
  );
  assert.deepEqual(
    resolveModelSettings({}, { thinkingLevel: "off" }, session, "low"),
    {
      provider: "session-provider",
      model: "session-model",
      thinkingLevel: "off",
    },
  );
  assert.equal(
    resolveModelSettings(
      effective,
      effective.phaseModels?.research,
      session,
      "low",
    ),
    undefined,
  );
  assert.equal(
    resolveModelSettings(
      effective,
      effective.phaseModels?.review,
      session,
      "low",
    ),
    undefined,
  );
});

test("only supported settings contribute to the effective configuration", (t) => {
  const root = withSettings(t, {
    "task-workflow": {
      mode: "semi-auto",
      skills: { review: "old-review-skill" },
    },
    profile: "work",
    profiles: { work: { arbitraryProfileKey: true } },
  });
  const state = task(root);
  mkdirSync(dirname(taskConfigPath(state)), { recursive: true });
  writeFileSync(
    projectConfigPath(root),
    JSON.stringify({ arbitraryProjectKey: true }),
  );
  writeFileSync(
    taskConfigPath(state),
    JSON.stringify({ manualReview: false, arbitraryTaskKey: true }),
  );
  assert.deepEqual(config.effectiveConfig(state), {
    mode: "planned",
    manualReview: false,
    backgroundModels: {},
    phaseModels: {},
    phaseTools: {},
    additionalPhaseTools: {},
    hotkeys: {},
    statusColors: {},
  });
});

test("resolves help language and model override by scope and validates language", (t) => {
  const root = withSettings(t, {
    "task-workflow": {
      help_language: "ru",
      backgroundModels: { help: { provider: "global", model: "help" } },
    },
  });
  const state = task(root);
  mkdirSync(join(root, ".agents", "task-workflow"), { recursive: true });
  writeFileSync(
    projectConfigPath(root),
    JSON.stringify({ help_language: "en", backgroundModels: { help: null } }),
  );
  mkdirSync(dirname(taskConfigPath(state)), {
    recursive: true,
  });
  writeFileSync(taskConfigPath(state), JSON.stringify({ help_language: "ru" }));
  const effective = config.effectiveConfig(state);
  assert.equal(effective.help_language, "ru");
  assert.equal(effective.backgroundModels?.help, null);

  writeFileSync(
    projectConfigPath(root),
    JSON.stringify({ help_language: "fr" }),
  );
  assert.throws(
    () => config.effectiveConfig(state),
    /help_language must be en or ru/,
  );
});

test("rejects singleton arrays for string enum settings before merging scopes", (t) => {
  const root = withSettings(t, { profile: "work" });
  for (const [value, diagnostic] of [
    [{ mode: ["semi-auto"] }, /mode must be planned or guided/],
    [{ help_language: ["en"] }, /help_language must be en or ru/],
    [{ deleteMode: ["trash"] }, /deleteMode must be trash or permanent/],
    [
      { backgroundModels: { help: { model: "help", thinkingLevel: ["off"] } } },
      /Invalid backgroundModels\.help\.thinkingLevel/,
    ],
  ] as const) {
    writeFileSync(
      join(root, "settings.json"),
      JSON.stringify({ profile: "work", profiles: { work: value } }),
    );
    assert.throws(() => config.effectiveConfig(task(root)), diagnostic);
  }
});

test("unset or empty selector skips profiles; unknown names and invalid selectors fail", (t) => {
  withSettings(t, {
    "task-workflow": { mode: "manual" },
    profiles: { work: { mode: "semi-auto" } },
  });
  const state = task(process.env.PI_CODING_AGENT_DIR!);
  assert.equal(config.effectiveConfig(state).mode, "manual");
  const settingsPath = join(process.env.PI_CODING_AGENT_DIR!, "settings.json");
  writeFileSync(
    settingsPath,
    JSON.stringify({
      "task-workflow": {},
      profile: "",
      profiles: { work: { mode: "semi-auto" } },
    }),
  );
  assert.equal(config.effectiveConfig(state).mode, undefined);
  writeFileSync(
    settingsPath,
    JSON.stringify({ profile: "missing", profiles: {} }),
  );
  assert.throws(
    () => config.effectiveConfig(state),
    /Unknown task-workflow profile missing/,
  );
  writeFileSync(settingsPath, JSON.stringify({ profile: 42 }));
  assert.throws(
    () => config.effectiveConfig(state),
    /profile must be a string/,
  );
});

test("no selected profile preserves global, project, task, and nested-map behavior", (t) => {
  const root = withSettings(t, {
    "task-workflow": {
      mode: "semi-auto",
      phaseModels: {
        implement: { provider: "global", model: "global" },
        review: { provider: "global", model: "review" },
      },
      backgroundModels: {
        commitMessage: { provider: "global", model: "commit" },
      },
    },
  });
  const state = task(root);
  mkdirSync(join(root, ".agents", "task-workflow"), { recursive: true });
  writeFileSync(
    projectConfigPath(root),
    JSON.stringify({
      mode: "manual",
      phaseModels: { implement: { provider: "project", model: "project" } },
      backgroundModels: {
        transitionCheck: { provider: "project", model: "transition" },
      },
    }),
  );
  mkdirSync(dirname(taskConfigPath(state)), {
    recursive: true,
  });
  writeFileSync(
    taskConfigPath(state),
    JSON.stringify({
      phaseModels: { implement: { provider: "task", model: "task" } },
      backgroundModels: {
        openQuestionsCheck: { provider: "task", model: "questions" },
      },
    }),
  );

  const resolved = config.effectiveConfig(state);
  assert.equal(resolved.mode, "manual");
  assert.deepEqual(resolved.phaseModels, {
    implement: { provider: "task", model: "task" },
    review: { provider: "global", model: "review" },
  });
  assert.deepEqual(resolved.backgroundModels, {
    commitMessage: { provider: "global", model: "commit" },
    transitionCheck: { provider: "project", model: "transition" },
    openQuestionsCheck: { provider: "task", model: "questions" },
  });
});

test("selected profiles use global validation and literal-dollar selector matching", (t) => {
  const root = withSettings(t, {
    profile: "$PI_PROFILE",
    profiles: { work: { phaseTools: { unknown: [] } } },
  });
  process.env.PI_PROFILE = "work";
  assert.throws(
    () => config.effectiveConfig(task(root)),
    /Unknown phaseTools phase unknown/,
  );
  writeFileSync(
    join(root, "settings.json"),
    JSON.stringify({
      profile: "$PI_PROFILE",
      profiles: { work: { implementModel: "legacy-model" } },
    }),
  );
  assert.throws(
    () => config.effectiveConfig(task(root)),
    /Move implementModel and reviewModel to phaseModels/,
  );
  writeFileSync(
    join(root, "settings.json"),
    JSON.stringify({
      profile: "work$",
      profiles: { work$: { mode: "semi-auto" } },
    }),
  );
  assert.equal(config.effectiveConfig(task(root)).mode, "planned");
});
