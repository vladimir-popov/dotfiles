import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { taskExtension } from "./load-task-extension.ts";

type Host = Parameters<typeof taskExtension>[0];
type Command = Parameters<Host["registerCommand"]>[1];
type CommandContext = Parameters<Command["handler"]>[1];

test("/task status opens on Status and Tab switches views in the same overlay", async (t) => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), "task-status-")));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = cwd;
  t.after(() => {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  });
  const id = "test-task";
  const task = join(cwd, ".agents", "task-workflow", id);
  const statePath = join(task, "state.json");
  const contextPath = join(task, "context", "context.md");
  await mkdir(join(task, "context"), { recursive: true });
  await writeFile(contextPath, "# Test task\n");
  await writeFile(
    statePath,
    JSON.stringify({
      id,
      version: 1,
      projectRoot: cwd,
      contextPath,
      phase: "research",
      currentStep: 1,
      completedSteps: [],
    }),
  );

  let command: Command | undefined;
  taskExtension({
    events: { on() {} },
    on() {},
    registerTool() {},
    registerShortcut() {},
    getAllTools: () => [],
    getActiveTools: () => [],
    registerCommand(name: string, options: Command) {
      if (name === "task") command = options;
    },
  } as Host);
  assert.ok(command);
  assert.equal(command.getArgumentCompletions?.("statistic"), null);

  const notices: string[] = [];
  const frames: string[] = [];
  let overlays = 0;
  let closed = 0;
  const ctx = {
    mode: "tui",
    cwd,
    sessionManager: {
      getSessionFile: () => undefined,
      getBranch: () => [
        {
          type: "custom",
          customType: "task-workflow-link",
          data: { id, statePath, phase: "research", step: 1 },
        },
      ],
    },
    ui: {
      notify: (text: string) => notices.push(text),
      async custom(
        factory: (
          tui: unknown,
          theme: unknown,
          keys: unknown,
          done: () => void,
        ) => {
          render(width: number): string[];
          handleInput(key: string): void;
        },
      ) {
        overlays++;
        const view = factory(
          { terminal: { rows: 40 }, requestRender() {} },
          {
            style: (text: string) => text,
            fg: (_color: string, text: string) => text,
            bold: (text: string) => text,
          },
          undefined,
          () => closed++,
        );
        frames.push(view.render(100).join("\n"));
        view.handleInput("tab");
        frames.push(view.render(100).join("\n"));
        view.handleInput("tab");
        frames.push(view.render(100).join("\n"));
        view.handleInput("escape");
      },
    },
  };

  await command.handler("status", ctx as unknown as CommandContext);
  assert.deepEqual(notices, []);
  assert.equal(overlays, 1);
  assert.equal(closed, 1);
  assert.match(frames[0], /\[Status\]  Statistics/);
  assert.match(frames[0], /Phase: research/);
  assert.match(frames[0], /Tab switch/);
  assert.match(frames[1], /Status  \[Statistics\]/);
  assert.match(frames[1], /Estimates of logical context/);
  assert.doesNotMatch(frames[1], /Phase: research/);
  assert.equal(frames[2], frames[0]);

  await command.handler("status", {
    ...ctx,
    mode: "rpc",
  } as unknown as CommandContext);
  assert.equal(overlays, 1);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /Phase: research/);
  assert.match(notices[0], /Statistics\n\nEstimates of logical context/);
});
