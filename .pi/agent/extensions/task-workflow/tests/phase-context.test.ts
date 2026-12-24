import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it, type TestContext } from "node:test";
import taskPackage from "../package.json" with { type: "json" };
import { reviewFileHash } from "../src/change-evidence.ts";
import { taskExtension } from "./load-task-extension.ts";

const id = "context-test";
const contextMarker = "TASK_CONTEXT_CONTENT_SENTINEL";
const noteMarker = "SUPPORTING_NOTE_CONTENT_SENTINEL";
const transcriptMarker = "OLD_DISCUSSION_SENTINEL";
const stalePath = "/old/project/context/context.md";
const baselineSource = "export const value = 1;\n";
const codingDesign = "# Step 1\n\nUse the new value.\n";
const roadmap = "1. **Update value** — Update the example.\n";

type Host = Parameters<typeof taskExtension>[0];
type Command = Parameters<Host["registerCommand"]>[1];
type Handler = Command["handler"];
type CommandContext = Parameters<Handler>[1];
type Shortcut = Parameters<Host["registerShortcut"]>[1];
type ArtifactTool = Parameters<Host["registerTool"]>[0];
type Phase =
  | "review-intake"
  | "research"
  | "roadmap"
  | "prepare"
  | "implement"
  | "review"
  | "manual-review"
  | "commit"
  | "complete";
type Message = {
  customType: string;
  content: string;
  display: boolean;
  details?: unknown;
};
type Delivered = Message & { triggerTurn: boolean; session: string };
type State = {
  phase: Phase;
  currentStep?: number;
  implementationStarted?: boolean;
  commitReady?: boolean;
  interruptedSession?: string;
  completedSteps?: readonly number[];
  stepModes?: Record<string, "planned" | "guided">;
  pendingBaselineDir?: string;
  pendingFiles?: string[];
  pendingHashes?: Record<string, string | null>;
  commitPendingHashes?: Record<string, string | null>;
  commitPendingFiles?: string[];
  reviewPending?: boolean;
  reviewRound?: number;
  reviewSnapshot?: string;
  reviewFocused?: boolean;
  reviewPaused?: boolean;
  reviewDiscussionPaused?: boolean;
  reviewRepairReturns?: number;
  reviewApprovals?: string[];
  reviewDeferredFindings?: string[];
  reviewNeedsFull?: boolean;
  sessions?: Record<string, unknown>;
};

function fixture(
  t: TestContext,
  startup?: {
    global: { hotkeys: Record<string, string | null> };
    project: { hotkeys: Record<string, string | null> };
    task: { hotkeys: Record<string, string | null> };
  },
) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "phase-context-test-")));
  const cwd = join(temp, "project");
  mkdirSync(cwd);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd });
  writeFileSync(join(cwd, ".git", "info", "exclude"), "/.agents/\n");
  const previousDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = temp;
  t.after(() => {
    if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousDir;
    rmSync(temp, { recursive: true, force: true });
  });
  const runtime = join(cwd, ".agents", "task-workflow", id);
  const artifacts = join(runtime, "context");
  const statePath = join(runtime, "state.json");
  const contextPath = join(artifacts, "context.md");
  const configPath = join(temp, "settings.json");
  const source = join(cwd, "example.ts");
  if (startup) {
    mkdirSync(runtime, { recursive: true });
    writeFileSync(
      configPath,
      JSON.stringify({ "task-workflow": startup.global }),
    );
    writeFileSync(
      join(dirname(runtime), "config.json"),
      JSON.stringify(startup.project),
    );
    writeFileSync(join(runtime, "config.json"), JSON.stringify(startup.task));
  }
  const shortcuts: [string, string][] = [];
  const shortcutHandlers = new Map<string, Shortcut["handler"]>();
  const artifactChoices: string[][] = [];
  const overlays: boolean[] = [];
  const overlayStyleCalls: Array<
    [string, { fg?: unknown; bg?: unknown; bold?: boolean }]
  > = [];
  const statusScreens: string[][] = [];
  const listScreens: string[][] = [];
  const confirmationBackgrounds: string[][] = [];
  let renderOpenList: (() => string[]) | undefined;
  let onListOpen: (render: (width: number) => string[]) => void = () => {};
  const listInputs: string[][] = [];
  const renameInputs: (string | undefined)[] = [];
  let uiMode: "print" | "tui" | "rpc" = "print";
  const checkpointPrompts: { title: string; options: string[] }[] = [];
  const branchAnswers: Array<string | undefined> = [];
  const taskIdAnswers: Array<string | undefined> = [];
  const taskIdChoices: string[][] = [];
  const taskIdChoiceAnswers: Array<string | undefined> = [];
  const taskStartPrompts: { title: string; options: string[] }[] = [];
  let widgetText = "";
  const taskStartAnswers: Array<string | undefined> = [];
  const settingsChoices: string[][] = [];
  const settingsAnswers: string[] = [];
  const checkpointAnswers: Array<
    | string
    | undefined
    | ((options: string[]) => string | undefined | Promise<string | undefined>)
  > = [];
  let renderStatus = false;
  let scrollStatus = false;
  let idle = true;
  let editorText = "";
  const state = (): State => JSON.parse(readFileSync(statePath, "utf8"));
  const writeState = (values: State) =>
    writeFileSync(
      statePath,
      JSON.stringify({
        id,
        version: 1,
        currentStep: 1,
        completedSteps: [],
        projectRoot: cwd,
        contextPath,
        ...values,
      }),
    );
  const writeArtifact = (name: string, content: string) => {
    writeFileSync(join(artifacts, name), content);
    if (/^review-(\d+)-round-\d+\.md$/.test(name)) {
      const [, step] = name.match(/^review-(\d+)-round-\d+\.md$/)!;
      writeFileSync(
        join(artifacts, `step-evidence-${step}.md`),
        `## Step\n${step}\n\n## Requirements addressed\nreq-example: Task requirements.\n\n## Implemented behavior\nFixture implementation result.\n\n## Checks and results\nFixture checks passed.\n\n## Limitations and unresolved issues\nNone known.\n\n## User-approved deviations\nNone recorded.\n\n## Git revision\nNot applicable in fixture.\n`,
      );
    }
  };
  const messages: Delivered[] = [];
  const notices: string[] = [];
  const confirmations: { title: string; description: string }[] = [];
  const confirmationAnswers: boolean[] = [];
  const switches: string[] = [];
  const dispatchedCommands: string[] = [];
  const modelCalls: {
    systemPrompt: string;
    input: string;
    model: unknown;
    options?: unknown;
  }[] = [];
  let finalizedRoadmap = roadmap;
  let commitDraft = "Update example value\n\nUse the new value.";
  let failHelpCall = false;
  let transitionFailure:
    { stopReason: "error" | "aborted"; errorMessage?: string } | undefined;
  let session = join(temp, "unlinked.jsonl");
  let cancelNextSwitch = false;
  let name: string | undefined;
  let entries: unknown[] = [];
  let branch: unknown[] = [];
  function appendEntry(entry: unknown) {
    entries.push(entry);
    branch.push(entry);
    writeFileSync(session, JSON.stringify(entries));
  }
  let onStatus: (key: string, value?: string) => void = () => {};
  let onMessage: (message: Delivered) => void | Promise<void> = () => {};
  let beforeAutomaticCommand: () => void | Promise<void> = () => {};
  let intakeChanges: string[] = [];
  let manualReviewFindings: string[] = [];
  let transitionQuestions: string[] = [];
  let transitionProposal: string | ((input: string) => string) = "";
  const commitTurns: {
    input: string;
    kickoff: string;
    prompt: ReturnType<typeof prompt>;
  }[] = [];
  const selectedModels: string[] = [];
  const selectedThinkingLevels: string[] = [];
  let commitDraftAborted = false;
  const deliver = (message: Message, options?: { triggerTurn?: boolean }) => {
    const delivered = {
      ...message,
      triggerTurn: !!options?.triggerTurn,
      session,
    };
    appendEntry({ type: "custom_message", ...message });
    messages.push(delivered);
    if (
      delivered.triggerTurn &&
      message.customType === "task-workflow-commit-draft"
    )
      return runCommitTurn(delivered);
    return onMessage(delivered);
  };
  const hooks = new Map<
    string,
    (event: unknown, ctx: CommandContext) => unknown
  >();
  let handler: Handler | undefined;
  let completeArguments: Command["getArgumentCompletions"];
  let artifactTool: ArtifactTool | undefined;
  let reviewScopeTool: ArtifactTool | undefined;
  let commitDraftTool: ArtifactTool | undefined;
  let activeTools = ["read", "write"];
  let registeredTools: Pick<
    ReturnType<Host["getAllTools"]>[number],
    "name" | "exposure"
  >[] = [{ name: "read", exposure: "direct" }];
  let askToolModeChange:
    ((request: { deny(reason: string): void }) => void) | undefined;
  taskExtension({
    events: {
      on(channel: string, handler: typeof askToolModeChange) {
        assert.equal(channel, "tool-mode:before-change");
        askToolModeChange = handler;
      },
    },
    on(event: string, hook: (event: unknown, ctx: CommandContext) => unknown) {
      hooks.set(event, hook);
    },
    registerTool(tool: ArtifactTool) {
      if (tool.name === "task_write_artifact") artifactTool = tool;
      if (tool.name === "task_select_review_source") reviewScopeTool = tool;
      if (tool.name === "task_submit_commit_message") commitDraftTool = tool;
    },
    registerShortcut(key: string, definition: Shortcut) {
      shortcuts.push([key, definition.description]);
      shortcutHandlers.set(key, definition.handler);
    },
    registerCommand(command: string, definition: Command) {
      if (command === "task") {
        handler = definition.handler;
        completeArguments = definition.getArgumentCompletions;
      }
    },
    getActiveTools: () => [...activeTools],
    async setModel(model: { id: string }) {
      selectedModels.push(model.id);
      return true;
    },
    getThinkingLevel: () => "medium",
    setThinkingLevel(level: string) {
      selectedThinkingLevels.push(level);
    },
    setActiveTools: (tools: string[]) => {
      activeTools = [...tools];
    },
    getAllTools: () => registeredTools,
    getSessionName: () => name,
    setSessionName: (value: string) => {
      name = value;
    },
    sendMessage: deliver,
    async sendUserMessage(
      command: string,
      options: { expandPromptTemplates?: boolean },
    ) {
      assert.equal(options.expandPromptTemplates, true);
      assert.match(command, /^\/task next(?: --automatic=[\w-]+)?$/);
      dispatchedCommands.push("/task next");
      await beforeAutomaticCommand();
      await run(command.slice("/task ".length));
    },
  } as unknown as Host);
  const ctx = {
    cwd,
    get mode() {
      return uiMode;
    },
    get hasUI() {
      return uiMode !== "print";
    },
    isIdle: () => idle,
    model: { provider: "fixture", contextWindow: 128_000, maxTokens: 4096 },
    ui: {
      getEditorText: () => editorText,
      async input(title: string) {
        if (title === "Task ID") {
          assert.ok(taskIdAnswers.length, "Unscripted task ID prompt");
          return taskIdAnswers.shift();
        }
        assert.ok(renameInputs.length, "Rename prompt opened unexpectedly");
        return renameInputs.shift();
      },
      async select(title: string, options: string[]) {
        if (title === "Task ID from current branch") {
          taskIdChoices.push(options);
          assert.ok(taskIdChoiceAnswers.length, "Unscripted task ID chooser");
          return taskIdChoiceAnswers.shift();
        }
        if (title.startsWith("Git branch for task ")) {
          const answer = branchAnswers.length
            ? branchAnswers.shift()
            : options[0];
          assert.ok(answer === undefined || options.includes(answer));
          return answer;
        }
        if (title.startsWith("Start task ")) {
          taskStartPrompts.push({ title, options });
          assert.ok(taskStartAnswers.length, `Unscripted chooser: ${title}`);
          return taskStartAnswers.shift();
        }
        if (
          title.startsWith("Review paused — step ") ||
          title === "Defer which finding?"
        ) {
          checkpointPrompts.push({ title, options });
          assert.ok(checkpointAnswers.length, `Unscripted chooser: ${title}`);
          const answer = checkpointAnswers.shift();
          return typeof answer === "function" ? answer(options) : answer;
        }
        if (
          title === "Default mode for unstarted steps:" ||
          title.startsWith("Task settings (")
        ) {
          settingsChoices.push(options);
          const answer = settingsAnswers.shift();
          assert.ok(
            answer && options.includes(answer),
            `Unscripted settings chooser: ${title}`,
          );
          return answer;
        }
        artifactChoices.push(options);
        return "note.md";
      },
      async custom(
        factory: (
          tui: { terminal: { rows: number }; requestRender(): void },
          theme: {
            fg(key: string, value: string): string;
            inverse(value: string): string;
            bold(value: string): string;
            style(
              value: string,
              options: { fg?: unknown; bg?: unknown; bold?: boolean },
            ): string;
          },
          keys: { matches(input: string, key: string): boolean },
          done: (value: unknown) => void,
        ) => {
          render(width: number): string[];
          handleInput(input: string): void;
        },
        options: {
          overlay?: boolean;
          blocked?: { kind: string; message: string };
        },
      ) {
        const theme = {
          fg: (_key: string, value: string) => value,
          inverse: (value: string) => value,
          bold: (value: string) => value,
          style: (
            value: string,
            options: { fg?: unknown; bg?: unknown; bold?: boolean },
          ) => {
            overlayStyleCalls.push([value, options]);
            return value;
          },
        };
        if (options.overlay && options.blocked?.kind === "permission") {
          const title = options.blocked.message;
          assert.ok(
            renderOpenList,
            "Delete confirmation must leave the list open",
          );
          confirmationBackgrounds.push(renderOpenList());
          let choice: unknown;
          const highlights: string[] = [];
          const dialog = factory(
            { terminal: { rows: 24 }, requestRender() {} },
            {
              ...theme,
              inverse(value: string) {
                highlights.push(value);
                return value;
              },
            },
            {
              matches: (input, key) =>
                key === `tui.select.${input}` ||
                (input === "left" && key === "tui.editor.cursorLeft") ||
                (input === "right" && key === "tui.editor.cursorRight"),
            },
            (value) => {
              choice = value;
            },
          );
          const lines = dialog.render(300);
          if (title !== "Broken task index entry:") {
            confirmations.push({
              title,
              description: lines
                .slice(2, -3)
                .map((line) => line.slice(2, -2).trimEnd())
                .join("\n"),
            });
            for (const width of [30, 300]) {
              const screen = dialog.render(width);
              const buttons = screen.at(-3) ?? "";
              const labels = "[ No ]   [ Yes ]";
              assert.equal(
                buttons.indexOf(labels),
                Math.floor((width - labels.length) / 2),
              );
              assert.ok(screen.every((line) => line.length === width));
              assert.equal(highlights.at(-1), "[ No ]");
            }
            const yes = confirmationAnswers.shift();
            dialog.handleInput(yes ? "right" : "left");
            dialog.render(80);
            assert.equal(highlights.at(-1), yes ? "[ Yes ]" : "[ No ]");
          }
          dialog.handleInput("confirm");
          return choice;
        }
        if (options.overlay) {
          overlays.push(options.overlay);
          if (renderStatus) {
            const terminal = { rows: 60 };
            const component = factory(
              { terminal, requestRender() {} },
              theme,
              { matches: () => false },
              () => {},
            );
            statusScreens.push(component.render(100));
            assert.ok(component.render(30).every((line) => line.length === 30));
            if (scrollStatus) {
              terminal.rows = 12;
              const before = component.render(80);
              component.handleInput("j");
              const after = component.render(80);
              assert.notEqual(before[2], before[3]);
              assert.equal(after[2], before[3]);
            }
          }
          return;
        }
        let selection: unknown;
        let closed = false;
        const component = factory(
          { terminal: { rows: 24 }, requestRender() {} },
          theme,
          { matches: (input, key) => key === `tui.select.${input}` },
          (value) => {
            selection = value;
            closed = true;
            renderOpenList = undefined;
          },
        );
        renderOpenList = () => component.render(120);
        listScreens.push(renderOpenList());
        onListOpen((width) => component.render(width));
        assert.ok(component.render(30).every((line) => line.length === 30));
        while (!closed) {
          const inputs = listInputs.shift();
          assert.ok(inputs, "Task list opened unexpectedly or did not close");
          for (const input of inputs) {
            assert.ok(!closed, "List closed before consuming all inputs");
            component.handleInput(input);
            if (input === "x" && !closed)
              await new Promise<void>((resolve) => setImmediate(resolve));
          }
        }
        return selection;
      },
      async confirm(title: string, description: string) {
        confirmations.push({ title, description });
        return confirmationAnswers.shift() ?? false;
      },
      notify(message: string) {
        notices.push(message);
      },
      setStatus(key: string, value?: string) {
        onStatus(key, value);
      },
      setWidget(
        _key: string,
        render?: (
          tui: undefined,
          theme: { style: (text: string) => string },
        ) => { render(width: number): string[] },
      ) {
        if (uiMode === "tui")
          widgetText =
            render?.(undefined, { style: (text) => text })
              .render(150)
              .join("\n") ?? "";
      },
    },
    sessionManager: {
      getSessionFile: () => session,
      getLeafId: () => (entries.length ? "leaf" : null),
      getBranch: () => branch,
      getEntries: () => entries,
      appendCustomEntry(customType: string, data: unknown) {
        appendEntry({ type: "custom", customType, data });
      },
      appendCustomMessageEntry(
        customType: string,
        content: string,
        display: boolean,
      ) {
        appendEntry({ type: "custom_message", customType, content, display });
      },
    },
    async switchSession(
      file: string,
      options?: { withSession?: (context: unknown) => Promise<void> },
    ) {
      if (cancelNextSwitch) {
        cancelNextSwitch = false;
        return { cancelled: true };
      }
      switches.push(file);
      session = file;
      const saved = readFileSync(file, "utf8");
      entries = saved.startsWith("[")
        ? JSON.parse(saved)
        : saved
            .trimEnd()
            .split("\n")
            .map((line) => JSON.parse(line))
            .slice(1);
      branch = [...entries];
      await fire("session_start", { reason: "resume" });
      await options?.withSession?.({
        ...ctx,
        sendMessage: deliver,
        async sendUserMessage(
          command: string,
          options: { expandPromptTemplates?: boolean },
        ) {
          assert.equal(session, file);
          assert.equal(options.expandPromptTemplates, true);
          assert.ok(command === "/task next" || command === "/task accept");
          dispatchedCommands.push(command);
          await run(command.slice("/task ".length));
        },
      });
      return { cancelled: false };
    },
    modelRegistry: {
      find(provider: string, id: string) {
        if (provider !== "fixture") return undefined;
        return { provider, id, contextWindow: 128_000, maxTokens: 4096 };
      },
      async complete(
        model: unknown,
        request: {
          systemPrompt: string;
          messages: { content: { text: string }[] }[];
        },
        options?: unknown,
      ) {
        const { systemPrompt } = request;
        if (
          failHelpCall &&
          systemPrompt.startsWith("Explain the user's current task-workflow")
        )
          return { stopReason: "error", content: [] };
        modelCalls.push({
          systemPrompt,
          input: request.messages[0].content[0].text,
          model,
          options,
        });
        if (transitionFailure && systemPrompt.startsWith("You decide whether"))
          return { ...transitionFailure, content: [] };
        if (systemPrompt.startsWith("Assess specification coverage")) {
          const coverageInput = JSON.parse(
            request.messages[0].content[0].text,
          ) as { requirements: Array<{ id: string; requirement: string }> };
          return {
            stopReason: "stop",
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  requirements: coverageInput.requirements.map((item) => ({
                    ...item,
                    status: "covered",
                    reason: "Fixture confirms completion.",
                    artifacts: ["step-evidence-1.md"],
                  })),
                }),
              },
            ],
          };
        }
        const text = systemPrompt.startsWith("You decide whether")
          ? JSON.stringify({
              openQuestions: transitionQuestions,
              pendingProposal:
                typeof transitionProposal === "function"
                  ? transitionProposal(request.messages[0].content[0].text)
                  : transitionProposal,
              intakeChanges,
              manualReviewFindings,
              researchHandoff: {
                decisions: [],
                proposal: null,
                clarification: null,
              },
              reason: "ready",
            })
          : systemPrompt.startsWith("The transition check approved")
            ? JSON.stringify({
                researchHandoff: {
                  decisions: [{ append: "Use CSV for exports." }],
                  proposal: null,
                  clarification: null,
                },
              })
            : systemPrompt.startsWith("Verify a Research handoff entry.")
              ? "true"
              : systemPrompt.includes("Write the complete agreed roadmap")
                ? finalizedRoadmap
                : systemPrompt.includes(
                      "Write the complete agreed implementation",
                    )
                  ? codingDesign
                  : systemPrompt.startsWith(
                        "Explain the user's current task-workflow",
                      )
                    ? "The review is paused. Run /task next to choose how to proceed."
                    : assert.fail(
                        `Unexpected model call: ${systemPrompt.slice(0, 80)}`,
                      );
        return { stopReason: "stop", content: [{ type: "text", text }] };
      },
    },
  };
  function fire(event: string, payload: unknown) {
    const hook = hooks.get(event);
    assert.ok(hook, `Expected ${event} hook`);
    return hook(payload, ctx as unknown as CommandContext);
  }
  function savedPhase(phase: Phase, more: Partial<State> = {}) {
    mkdirSync(artifacts, { recursive: true });
    writeArtifact(
      "context.md",
      `# ${contextMarker}\n\n[Supporting note](note.md)\n`,
    );
    writeArtifact("spec.md", "# Specification\n\nTask requirements.\n");
    writeArtifact("note.md", noteMarker);
    writeArtifact("roadmap.md", roadmap);
    writeArtifact("step-1.md", "# Preparation draft\n");
    if (phase === "commit" && (more.completedSteps ?? []).includes(1))
      writeArtifact(
        "step-evidence-1.md",
        "## Step\n1\n\n## Requirements addressed\nreq-example: Task requirements.\n\n## Implemented behavior\nFixture implementation result.\n\n## Checks and results\nFixture checks passed.\n\n## Limitations and unresolved issues\nNone known.\n\n## User-approved deviations\nNone recorded.\n\n## Git revision\nNot applicable in fixture.\n",
      );
    const linkPhase = phase === "complete" ? "commit" : phase;
    const file = join(runtime, `${linkPhase}.jsonl`);
    const step = more.currentStep ?? 1;
    const refs =
      linkPhase === "research" || linkPhase === "roadmap"
        ? { [linkPhase]: file }
        : linkPhase === "manual-review" || linkPhase === "review"
          ? {
              [linkPhase === "manual-review" ? "manualReview" : "review"]: {
                [step]: [file],
              },
            }
          : { [linkPhase]: { [step]: file } };
    const stepModes = ["research", "roadmap", "review-intake"].includes(phase)
      ? undefined
      : Object.fromEntries(
          Array.from({ length: step }, (_, i) => [i + 1, "planned" as const]),
        );
    writeState({ phase, sessions: refs, stepModes, ...more });
    writeFileSync(
      file,
      JSON.stringify([
        {
          type: "custom",
          customType: "task-workflow-link",
          data: { id, statePath, phase: linkPhase, step },
        },
        {
          type: "custom_message",
          customType: "task-workflow-kickoff",
          content: `Read ${stalePath}`,
          display: false,
        },
        {
          type: "message",
          message: {
            role: "assistant",
            content: [{ type: "text", text: transcriptMarker }],
          },
        },
      ]),
    );
    return file;
  }
  function prompt(message?: Message, userPrompt = "Continue") {
    const systemPromptOptions = {
      sections: {} as Record<string, string>,
      selectedTools: ["read", "write"],
    };
    if (!message) fire("input", { source: "interactive", text: userPrompt });
    const result = fire("before_agent_start", {
      ...(message
        ? { messageType: "custom", message }
        : { messageType: "user", prompt: userPrompt }),
      systemPromptOptions,
    });
    assert.equal(result, undefined, "context entry does not inject a message");
    return {
      text: systemPromptOptions.sections.task_workflow,
      tools: systemPromptOptions.selectedTools,
    };
  }
  async function runCommitTurn(message: Delivered) {
    const turn = prompt(message);
    assert.deepEqual(turn.tools, ["read", "task_submit_commit_message"]);
    assert.ok(
      (fire("tool_call", { toolName: "bash" }) as { block?: boolean })?.block,
    );
    const path = /Read the supplied diff at (.+?);/.exec(message.content)?.[1];
    assert.ok(path);
    commitTurns.push({
      kickoff: message.content,
      input: readFileSync(path, "utf8"),
      prompt: turn,
    });
    await onMessage(message);
    if (commitDraft.trim()) await submitCommitDraft(commitDraft);
    await fire("agent_settled", { aborted: commitDraftAborted });
  }
  async function submitCommitDraft(message: string) {
    assert.ok(commitDraftTool);
    return commitDraftTool.execute(
      "test",
      { message },
      undefined,
      undefined,
      ctx as unknown as CommandContext,
    );
  }
  async function run(args: string, commandCwd = cwd) {
    assert.ok(handler);
    await handler(args, {
      ...ctx,
      cwd: commandCwd,
    } as unknown as CommandContext);
  }
  return {
    cwd,
    contextPath,
    configPath,
    writeGlobalConfig: (config: unknown) =>
      writeFileSync(configPath, JSON.stringify({ "task-workflow": config })),
    setHelpFailure: (value: boolean) => {
      failHelpCall = value;
    },
    activeTools: () => [...activeTools],
    toolModeDenial() {
      let denial: string | undefined;
      askToolModeChange?.({
        deny: (reason) => {
          denial = reason;
        },
      });
      return denial;
    },
    shortcuts,
    artifactChoices,
    checkpointPrompts,
    checkpointAnswers,
    taskStartPrompts,
    taskStartAnswers,
    branchAnswers,
    taskIdAnswers,
    taskIdChoices,
    taskIdChoiceAnswers,
    settingsChoices,
    settingsAnswers,
    widgetText: () => widgetText,
    setUiMode: (mode: typeof uiMode) => {
      uiMode = mode;
    },
    completeArguments: (prefix: string) => completeArguments?.(prefix),
    setFinalizedRoadmap: (value: string) => {
      finalizedRoadmap = value;
    },
    setTransitionFailure: (failure: NonNullable<typeof transitionFailure>) => {
      transitionFailure = failure;
    },
    setTransition: (
      questions: string[],
      proposal: typeof transitionProposal = "",
    ) => {
      transitionQuestions = questions;
      transitionProposal = proposal;
    },
    overlays,
    overlayStyleCalls,
    statusScreens,
    setRegisteredTools: (tools: typeof registeredTools) => {
      registeredTools = tools;
    },
    renderStatusOverlays({ scroll = false } = {}) {
      renderStatus = true;
      scrollStatus = scroll;
      uiMode = "tui";
    },
    listScreens,
    observeListOpen(observer: typeof onListOpen) {
      onListOpen = observer;
    },
    renameInputs,
    setListInputs: (...inputs: string[][]) => {
      uiMode = "tui";
      listInputs.push(...inputs);
    },
    setBusy: (mode: "print" | "tui" = "print") => {
      idle = false;
      uiMode = mode;
      editorText = "Unsent draft";
    },
    setIdle: () => {
      idle = true;
    },
    deferAutomaticCommand: (callback: typeof beforeAutomaticCommand) => {
      beforeAutomaticCommand = callback;
    },
    editorText: () => editorText,
    async pressShortcut(key: string) {
      const shortcut = shortcutHandlers.get(key);
      assert.ok(shortcut);
      await shortcut(ctx as unknown as CommandContext);
    },
    state,
    statePath,
    writeState,
    writeArtifact,
    async selectReviewSource(params: Parameters<ArtifactTool["execute"]>[1]) {
      assert.ok(reviewScopeTool);
      const result = await reviewScopeTool.execute(
        "test",
        params,
        undefined,
        undefined,
        ctx as unknown as CommandContext,
      );
      return result.content
        .map((item) => (item.type === "text" ? item.text : ""))
        .join("\n");
    },
    async editArtifact(params: Parameters<ArtifactTool["execute"]>[1]) {
      assert.ok(artifactTool);
      return artifactTool.execute(
        "test",
        params,
        undefined,
        undefined,
        ctx as unknown as CommandContext,
      );
    },
    savedPhase,
    source,
    messages,
    dispatchedCommands,
    modelCalls,
    notices,
    confirmations,
    confirmationAnswers,
    confirmationBackgrounds,
    switches,
    prompt,
    session: () => session,
    entryMessages: () =>
      branch.filter(
        (item) => (item as { type: string }).type === "custom_message",
      ) as Message[],
    compactBranch() {
      // Pi keeps raw branch entries but projects only the summary and newer messages
      // when firstKeptEntryId is the compaction's own ID (retain none).
      const id = `compact-${entries.length}`;
      appendEntry({
        type: "compaction",
        id,
        firstKeptEntryId: id,
        summary: "Repair was discussed.",
      });
    },
    selectEarlierBranch(content: string) {
      assert.equal(
        fire("session_before_tree", {}),
        undefined,
        "tree navigation is allowed",
      );
      const leaf = entries.findLastIndex(
        (entry) => (entry as Partial<Message>).content === content,
      );
      assert.ok(leaf >= 0);
      branch = entries.slice(0, leaf + 1);
    },
    saveKickoff(message: Message) {
      appendEntry({ type: "custom_message", ...message });
    },
    saveUserMessage(text: string) {
      appendEntry({
        type: "message",
        message: { role: "user", content: text },
      });
    },
    saveAssistantSummary(text: string) {
      appendEntry({
        type: "message",
        message: { role: "assistant", content: [{ type: "text", text }] },
      });
    },
    projectedMessages() {
      const compactedAt = branch.findLastIndex(
        (item) => (item as { type: string }).type === "compaction",
      );
      return branch
        .slice(compactedAt + 1)
        .filter(
          (item) => (item as { type: string }).type === "custom_message",
        ) as Message[];
    },
    setStatusObserver: (observer: typeof onStatus) => {
      onStatus = observer;
    },
    setMessageObserver: (observer: typeof onMessage) => {
      onMessage = observer;
    },
    setIntakeChanges: (changes: string[]) => {
      intakeChanges = changes;
    },
    setManualFindings: (findings: string[]) => {
      manualReviewFindings = findings;
    },
    commitTurns,
    selectedModels,
    selectedThinkingLevels,
    submitCommitDraft,
    setCommitDraft: (text: string, aborted = false) => {
      commitDraft = text;
      commitDraftAborted = aborted;
    },
    checkBash: (command: string) =>
      fire("tool_call", { toolName: "bash", input: { command } }) as
        { block: boolean; reason: string } | undefined,
    checkWrite: () =>
      fire("tool_call", { toolName: "write" }) as
        { block: boolean; reason: string } | undefined,
    cancelNextSwitch: () => {
      cancelNextSwitch = true;
    },
    open: (file: string) => ctx.switchSession(file),
    settle: (aborted = false) => fire("agent_settled", { aborted }),
    run,
  };
}

type Fixture = ReturnType<typeof fixture>;

function setStatusFixtureBytes(f: Fixture, bytes: number) {
  const root = dirname(f.statePath);
  const data = join(root, "data");
  const existing = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && join(entry.parentPath, entry.name) !== data,
    )
    .reduce(
      (total, entry) =>
        total + readFileSync(join(entry.parentPath, entry.name)).length,
      0,
    );
  writeFileSync(data, Buffer.alloc(bytes - existing));
}

function assertStatusTotals(f: Fixture, size: string) {
  const screen = f.statusScreens.at(-1);
  assert.ok(screen);
  const rows = screen.map((row) => row.slice(2, -2).trimEnd());
  const index = rows.findIndex((row) => row.startsWith("Total Usage: "));
  assert.ok(index > 0);
  const sizeRow = `Task size: ${size}`;
  assert.deepEqual(rows.slice(index - 1, index + 3), [
    "",
    rows[index],
    sizeRow,
    "",
  ]);
  const styles = new Map(f.overlayStyleCalls);
  for (const row of [rows[index], sizeRow]) {
    assert.equal(styles.get(row)?.fg, "#7edad0");
    assert.equal(styles.get(row)?.bold, true);
  }
  return rows.join("\n");
}

function assertContextEntry(f: Fixture, message?: Message) {
  const prompt = f.prompt(message);
  assert.ok(prompt.text.includes(f.contextPath));
  assert.equal(prompt.text.split(f.contextPath).length - 1, 1);
  assert.match(
    prompt.text,
    /Use this path, not any older path in the conversation/,
  );
  assert.match(prompt.text, /Read it first on phase or mode entry/);
  assert.match(prompt.text, /reuse a current copy/);
  assert.match(
    prompt.text,
    /Open linked notes and other files in the task's context directory only as needed/,
  );
  assert.ok(prompt.tools.includes("task_write_artifact"));
  assert.ok(
    !message?.content.includes(f.contextPath),
    "canonical context is supplied by the system section, not the kickoff",
  );
  for (const text of [prompt.text, message?.content ?? ""])
    for (const marker of [
      contextMarker,
      noteMarker,
      transcriptMarker,
      stalePath,
    ])
      assert.ok(
        !text.includes(marker),
        `Unexpected text in the handoff: ${marker}`,
      );
  return prompt;
}

function assertReviewHandoff(f: Fixture, prompt: string) {
  const handoff = join(dirname(f.contextPath), "step-result-1.md");
  assert.ok(
    prompt.includes(
      `Read the current implementation handoff at ${handoff} if it exists, before drawing conclusions.`,
    ),
  );
}

for (const [phase, state, instruction] of [
  ["research", {}, /Gather task context/],
  ["roadmap", {}, /Discuss the roadmap/],
  ["prepare", {}, /final preparation/],
  ["implement", {}, /Implement or repair/],
  ["review", {}, /implementation diff/],
  ["manual-review", {}, /manual review phase/],
  ["commit", { commitReady: false }, /commit result is not ready/],
  ["commit", { commitReady: true }, /commit result already saved/],
  ["complete", { completedSteps: [1] }, /task is complete/],
] as const) {
  it(`quietly reopens ${phase}: ${instruction.source}`, async (t) => {
    const f = fixture(t);
    const original = f.savedPhase(phase, {
      ...state,
      ...(phase === "implement" && { pendingBaselineDir: "/saved-baseline" }),
    });
    if (phase === "review") f.writeArtifact("step-result-1.md", noteMarker);
    await f.run(id);
    assert.equal(f.session(), original, f.notices.join("\n"));
    assert.deepEqual(f.messages, []);
    assert.ok(
      f.entryMessages().some(({ content }) => content.includes(stalePath)),
    );
    const startupTools = f.activeTools();
    const prompt = assertContextEntry(f);
    assert.deepEqual(startupTools, prompt.tools);
    assert.match(f.toolModeDenial() ?? "", /task phase controls tool access/);
    assert.match(prompt.text, instruction);
    assert.doesNotMatch(prompt.text, /configured phase skill/);
    assert.ok(prompt.tools.includes("read"));
    if (phase === "review") {
      assertReviewHandoff(f, prompt.text);
      assert.match(prompt.text, /\[P3\] for nonblocking issues/);
    }
    if (phase === "implement")
      assert.match(prompt.text, /Document new or changed public APIs/);
    const writable = phase === "implement";
    if (writable || ["review", "manual-review", "commit"].includes(phase)) {
      assert.match(
        prompt.text,
        /step-result-1\.md only if there is reusable knowledge/,
      );
      assert.match(
        prompt.text,
        /Never index temporary review reports or diffs/,
      );
    } else {
      assert.doesNotMatch(prompt.text, /only if there is reusable knowledge/);
    }
    assert.equal(prompt.tools.includes("write"), writable);
    assert.equal(f.checkWrite()?.block ?? false, writable === false);
  });
}

it("does not change tools or veto mode changes in an ordinary session", async (t) => {
  const f = fixture(t);
  const ordinary = join(f.cwd, "ordinary.jsonl");
  writeFileSync(ordinary, "[]");
  await f.open(ordinary);
  assert.deepEqual(f.activeTools(), ["read", "write"]);
  assert.equal(f.toolModeDenial(), undefined);
});

it("registers global startup shortcut overrides and ignores project and task bindings", (t) => {
  const f = fixture(t, {
    global: { hotkeys: { next: "ctrl+n", status: null } },
    project: { hotkeys: { next: "ctrl+p", status: "ctrl+s" } },
    task: { hotkeys: { show: "ctrl+w", list: "ctrl+l" } },
  });
  assert.deepEqual(f.shortcuts, [
    ["ctrl+n", "/task next"],
    ["alt+a", "/task accept"],
    ["alt+w", "/task show"],
  ]);
});

it("shows status and Markdown by command while busy without repairing task state", async (t) => {
  const f = fixture(t);
  const saved = f.savedPhase("research");
  const file = join(dirname(f.statePath), "sessions", "research.jsonl");
  mkdirSync(dirname(file));
  renameSync(saved, file);
  await f.open(file);
  writeFileSync(
    file,
    [
      { type: "session", version: 3 },
      {
        type: "message",
        message: {
          role: "assistant",
          usage: {
            input: 200_000,
            output: 10_000,
            cacheRead: 1_000_000,
            cacheWrite: 0,
            cost: { total: 3.427 },
          },
        },
      },
    ]
      .map((entry) => JSON.stringify(entry))
      .join("\n") + "\n",
  );
  f.writeState({ phase: "research" });
  const state = readFileSync(f.statePath, "utf8");
  f.setBusy();
  const metadata = t.mock.method(fs, "lstat");
  rmSync(join(f.cwd, ".git"), { recursive: true });

  await f.run("status");
  assert.equal(metadata.mock.callCount(), 0);
  const notice = f.notices.at(-1) ?? "";
  const [summary] = notice.split("\n\nConfiguration:\n", 1);
  assert.equal(
    summary,
    [
      "Task status",
      "",
      `Task: ${id}`,
      "Supporting note",
      "",
      "Phase: research",
      "Phase tools: read, task_write_artifact",
      "Tools are disabled in this session. Open the task to use its phase tools.",
      "",
      "Total Usage: ~ 1.2M tokens · $3.427",
      "",
      "Git repository: no",
      "Auto-commit: off",
      "",
      "Open Pi session:",
      `  ${file}`,
      "Task session:",
      "  none",
      "Task state:",
      `  ${f.statePath}`,
    ].join("\n"),
  );
  assert.match(notice, /\n\nConfiguration:\n\{/);
  assert.match(notice, /\n\nStatistics\n\nEstimates of logical context/);
  await f.run("show note.md");
  assert.equal(f.notices.at(-1), `note.md\n\n${noteMarker}`);
  assert.equal(readFileSync(f.statePath, "utf8"), state);
  assert.deepEqual(f.messages, []);
  assert.deepEqual(f.modelCalls, []);
});

it("shows phase tools without the tool registry in plain and terminal status", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("roadmap"));
  f.setRegisteredTools([
    { name: "write", exposure: "direct" },
    { name: "read", exposure: "direct" },
    { name: "retired_tool", exposure: "hidden" },
    { name: "mcp__example__lookup", exposure: "codemode" },
  ]);

  await f.run("status");
  const plain = f.notices.at(-1) ?? "";
  assert.match(
    plain,
    /Phase tools: read, grep, find, ls, task_write_artifact\n/,
  );
  const inventory = /Available tools:|mcp__example__lookup|retired_tool/;
  assert.doesNotMatch(plain, inventory);

  f.renderStatusOverlays({ scroll: true });
  await f.run("status");
  const screen = f.statusScreens.at(-1);
  assert.ok(screen);
  const text = screen.map((row) => row.slice(2, -2).trimEnd()).join("\n");
  assert.match(text, /Phase tools: read, grep, find, ls, task_write_artifact/);
  assert.doesNotMatch(text, inventory);
});

it("renders the grouped and colored status for preparation", async (t) => {
  const f = fixture(t);
  const file = f.savedPhase("prepare", {
    currentStep: 2,
    completedSteps: [1],
    stepModes: { 1: "planned", 2: "planned", 3: "planned" },
  });
  f.writeArtifact(
    "context.md",
    `# Context\n\nKeep decisions across phases.\n${"More detail about the workflow. ".repeat(12)}\n`,
  );
  f.writeArtifact(
    "roadmap.md",
    "1. **First** — Details\n2. **Second** — Details\n3. Third — Details\n",
  );
  await f.open(file);
  setStatusFixtureBytes(f, 2560);
  const root = dirname(f.statePath);
  const opens = t.mock.method(fs, "open");
  const walks = () =>
    opens.mock.calls.filter(({ arguments: [path] }) => path === root).length;
  f.renderStatusOverlays({ scroll: true });
  rmSync(join(f.cwd, ".git"), { recursive: true });
  await f.run("status");
  assert.equal(walks(), 1);

  const screen = f.statusScreens.at(-1);
  assert.ok(screen);
  const title = `Task: ${id}`;
  assert.equal(
    screen[1].indexOf(title),
    2 + Math.floor((96 - title.length) / 2),
  );
  const text = assertStatusTotals(f, "2.5 KiB");
  assert.match(
    text,
    /Keep decisions across phases\. More detail[^\n]*\n[^\n]+\n[^\n]+…\n\nPhase: prepare\nPhase tools: read, grep, find, ls, task_write_artifact/,
  );
  assert.match(
    text,
    /Steps:\n  ☑ Step 1 \[planned\]: First\n  ➤ Step 2 \[planned\]: Second\n  ☐ Step 3 \[planned\]: Third\n\nTotal Usage:/,
  );
  assert.match(
    text,
    /\nGit repository: no\nStep mode: planned\nAuto-commit: off/,
  );
  assert.match(
    text,
    /Task session:[\s\S]*Task state:[\s\S]*Configuration:\n\{/,
  );
  assert.doesNotMatch(text, /"skills":|Version:/);
  assert.ok(
    f.statusScreens
      .at(-1)
      ?.some((row) => row.includes(`ver: ${taskPackage.version}`)),
  );
  assert.doesNotMatch(text, /Open Pi session:/);
  const styles = new Map(f.overlayStyleCalls);
  assert.equal(
    styles.get("Phase: prepare")?.fg,
    styles.get("Phase tools:")?.fg,
  );
  assert.equal(styles.get("Steps:")?.fg, styles.get("➤")?.fg);
  assert.equal(styles.get(" Step 2 [planned]: Second  ")?.bold, true);
  assert.ok(styles.get(" Step 2 [planned]: Second  ")?.bg);
  assert.equal(styles.get("Step mode:")?.fg, styles.get("Task session:")?.fg);
  assert.equal(styles.get("Git repository:")?.fg, styles.get("Step mode:")?.fg);
  assert.equal(styles.get(" planned")?.fg, "dim");
  assert.equal(styles.get("true")?.fg, styles.get("false")?.fg);

  setStatusFixtureBytes(f, 3072);
  await f.run("status");
  assert.equal(walks(), 2);
  assertStatusTotals(f, "3 KiB");
});

it("shows unavailable task size without losing the status window", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("research"));
  const root = dirname(f.statePath);
  const lstat = fs.lstat;
  const metadata = t.mock.method(
    fs,
    "lstat",
    (...args: Parameters<typeof lstat>) => {
      if (args[0] === root)
        return Promise.reject(new Error("Task directory unavailable"));
      return lstat(...args);
    },
  );
  f.renderStatusOverlays();
  await f.run("status");
  assert.equal(
    metadata.mock.calls.filter(({ arguments: [path] }) => path === root).length,
    1,
  );
  const text = assertStatusTotals(f, "—");
  assert.match(text, /Phase: research[\s\S]*Task state:[\s\S]*Configuration:/);
});

it("shows the Git branch and lists roadmap strategies without a task mode", async (t) => {
  const f = fixture(t);
  execFileSync("git", ["switch", "-qc", "feature/status"], { cwd: f.cwd });
  await f.open(f.savedPhase("roadmap"));
  await f.run("status");
  const planning = f.notices.at(-1) ?? "";
  assert.match(planning, /Git branch: feature\/status\nAuto-commit: off/);
  assert.doesNotMatch(planning, /(?:Default|Step) mode:/);
  assert.match(planning, /Step 1 \[planned\]/);
  assert.doesNotMatch(planning, /Git repository:/);

  const archived = f.savedPhase("complete", { completedSteps: [1] });
  await f.run("status");
  const complete = f.notices.at(-1) ?? "";
  assert.match(complete, /Phase: complete/);
  assert.match(complete, /Steps:/);
  assert.ok(complete.includes(archived));
  assert.match(
    complete,
    /Open Pi session:[\s\S]*Task session:[\s\S]*Task state:[\s\S]*Configuration:/,
  );

  f.renderStatusOverlays();
  await f.run("status");
  const screen = f.statusScreens
    .at(-1)
    ?.map((row) => row.slice(2, -2).trimEnd());
  assert.ok(screen);
  const sessionLabel = screen.indexOf("Task session:");
  const stateLabel = screen.indexOf("Task state:");
  assert.ok(screen.indexOf("Open Pi session:") < sessionLabel);
  assert.ok(stateLabel > sessionLabel + 2, "the long session path wraps");
  const pathRows = screen.slice(sessionLabel + 1, stateLabel);
  assert.ok(pathRows.every((row) => /^  \S/.test(row)));
  assert.equal(pathRows.map((row) => row.slice(2)).join(""), archived);
});

it("opens the inspection views from shortcuts while busy without clearing the draft", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("research"));
  f.setBusy("tui");
  await f.pressShortcut("alt+s");
  await f.pressShortcut("alt+w");
  assert.deepEqual(f.overlays, [true, true]);
  assert.equal(f.artifactChoices.length, 1);
  assert.ok(f.artifactChoices[0].includes("note.md"));
  assert.equal(f.editorText(), "Unsent draft");
  await f.pressShortcut("alt+n");
  assert.match(f.notices.at(-1) ?? "", /Wait for Pi to finish/);
  assert.deepEqual(f.messages, []);
  assert.deepEqual(f.modelCalls, []);
});

it("discovers an indexed task but refuses to advance it from an archived session", async (t) => {
  const f = fixture(t);
  const archived = f.savedPhase("research");
  const active = f.savedPhase("roadmap");
  const indexDir = join(dirname(f.configPath), "task-workflow-index");
  mkdirSync(indexDir);
  const locator = join(indexDir, "matching.json");
  const record = JSON.stringify({
    id,
    projectRoot: f.cwd,
    statePath: f.statePath,
  });
  writeFileSync(locator, record);

  const otherProject = join(dirname(f.configPath), "other-project");
  mkdirSync(otherProject);
  await f.run("list all", otherProject);
  assert.ok(f.notices.at(-1)?.includes(`${id} · project · Planning roadmap`));
  assert.ok(f.notices.at(-1)?.includes(f.statePath));
  await f.open(archived);
  assert.deepEqual(f.activeTools(), []);
  assert.ok(f.toolModeDenial());
  const before = readFileSync(f.statePath, "utf8");
  const switchCount = f.switches.length;
  await f.run("next");
  assert.match(f.notices.at(-1) ?? "", /not the active task session/i);
  assert.equal(f.session(), archived);
  assert.equal(f.switches.length, switchCount);
  assert.equal(f.modelCalls.length, 0);
  assert.equal(readFileSync(f.statePath, "utf8"), before);
  assert.equal(readFileSync(locator, "utf8"), record);
  assert.equal(f.state().sessions?.roadmap, active);
});

it("lists local or indexed tasks with time before date and retires browse", async (t) => {
  const f = fixture(t);
  const session = f.savedPhase("research");
  const lastWorked = new Date(2026, 10, 26, 14, 32);
  utimesSync(session, lastWorked, lastWorked);
  const indexDir = join(dirname(f.configPath), "task-workflow-index");
  mkdirSync(indexDir);
  writeFileSync(
    join(indexDir, "matching.json"),
    JSON.stringify({ id, projectRoot: f.cwd, statePath: f.statePath }),
  );
  writeFileSync(join(indexDir, "broken.json"), "invalid");
  const otherProject = join(dirname(f.configPath), "other-project");
  mkdirSync(otherProject);
  const metadata = t.mock.method(fs, "lstat");

  await f.run("");
  assert.equal(
    f.notices.at(-1),
    `Task list\n\n# Tasks in ${f.cwd}\n\n| Last session | Task |\n| --- | --- |\n| 14:32 26.11.26 | context-test · Researching code · Supporting note |\n\nUse /task TASK-ID to continue a task.`,
  );
  assert.doesNotMatch(f.notices.at(-1) ?? "", /broken\.json/);
  await f.run("list", otherProject);
  assert.match(f.notices.at(-1) ?? "", /No tasks found/);
  assert.doesNotMatch(f.notices.at(-1) ?? "", /context-test ·|broken\.json/);
  await f.run("list all", otherProject);
  assert.match(
    f.notices.at(-1) ?? "",
    /\| 14:32 26\.11\.26 \| context-test · project · Researching code/,
  );
  assert.match(f.notices.at(-1) ?? "", /broken\.json/);
  await f.run("list everything");
  assert.match(f.notices.at(-1) ?? "", /Usage: \/task list \[all\]/);
  await f.run("browse");
  assert.match(f.notices.at(-1) ?? "", /Use \/task list all/);
  assert.equal(metadata.mock.callCount(), 0);
});

it("inspects, continues, and confirms deletion from the shared task list", async (t) => {
  const f = fixture(t);
  const saved = f.savedPhase("research");
  const time = new Date(2026, 10, 26, 14, 32);
  utimesSync(saved, time, time);
  f.renderStatusOverlays();
  setStatusFixtureBytes(f, 1536);
  f.observeListOpen(() => {
    if (f.listScreens.length === 1) setStatusFixtureBytes(f, 4096);
  });
  f.setListInputs(["s"], ["cancel"]);
  await f.run("list");
  assert.deepEqual(f.overlays, [true], f.notices.join("\n"));
  assertStatusTotals(f, "4 KiB");
  assert.deepEqual(f.switches, []);
  const [top, , headerRule, header, row, footerRule, path, controls, bottom] =
    f.listScreens[0];
  assert.match(top, /^╭─+╮$/);
  assert.match(headerRule, /^├─+┤$/);
  assert.match(row, /^│ > +1\.5 KiB +14:32 26\.11\.26 +context-test.* │$/);
  assert.equal(header.indexOf("Task"), row.indexOf(id));
  assert.equal(footerRule, headerRule);
  assert.ok(path.startsWith(`│ ${f.cwd}/`));
  assert.match(controls, /Enter Continue/);
  assert.match(bottom, /^╰─+╯$/);

  f.setListInputs(["x", "cancel"]);
  await f.run("list");
  assert.equal(f.confirmations.length, 1);
  assert.equal(f.listScreens.length, 3, "declining does not reopen the list");
  assert.match(f.confirmationBackgrounds[0].join("\n"), /> .*context-test/);
  assert.match(
    f.confirmations[0].title,
    /Move task context-test to the OS trash/,
  );
  assert.ok(existsSync(f.statePath), "declining leaves task data untouched");

  const indexDir = join(dirname(f.configPath), "task-workflow-index");
  mkdirSync(indexDir);
  writeFileSync(
    join(indexDir, "matching.json"),
    JSON.stringify({ id, projectRoot: f.cwd, statePath: f.statePath }),
  );
  const otherProject = join(dirname(f.configPath), "other-project");
  mkdirSync(otherProject);
  f.setListInputs(["confirm"]);
  await f.run("list all", otherProject);
  assert.deepEqual(f.switches, [saved]);
  assert.deepEqual(f.messages, []);
});

it("aligns sizes from discovered historical and moved paths and skips non-task rows", async (t) => {
  const f = fixture(t);
  const agents = join(f.cwd, ".agents");
  const previousRoot = join(dirname(f.cwd), "previous-project");
  const historical = join(agents, "projects", "historical-task");
  const moved = join(agents, "task-workflow", "moved-task");
  for (const [directory, id, projectRoot, savedDirectory, bytes] of [
    [historical, "historical-task", f.cwd, historical, 842],
    [
      moved,
      "moved-task",
      previousRoot,
      join(previousRoot, ".agents", "task-workflow", "moved-task"),
      1536,
    ],
  ] as const) {
    mkdirSync(join(directory, "context"), { recursive: true });
    const state = JSON.stringify({
      version: 1,
      id,
      projectRoot,
      contextPath: join(savedDirectory, "context", "context.md"),
      phase: "research",
      currentStep: 1,
      completedSteps: [],
    });
    writeFileSync(join(directory, "state.json"), state);
    writeFileSync(
      join(directory, "logical-data"),
      Buffer.alloc(bytes - Buffer.byteLength(state)),
    );
  }
  writeFileSync(join(agents, "task-workflow", "preserved"), "not a task");
  const indexDir = join(dirname(f.configPath), "task-workflow-index");
  mkdirSync(indexDir);
  const brokenDirectory = join(agents, "task-workflow", "missing-task");
  writeFileSync(
    join(indexDir, "stale.json"),
    JSON.stringify({
      id: "missing-task",
      projectRoot: f.cwd,
      statePath: join(brokenDirectory, "state.json"),
    }),
  );

  const opens = t.mock.method(fs, "open");
  let narrow: string[] = [];
  f.observeListOpen((render) => {
    narrow = render(17);
  });
  f.setListInputs(["cancel"]);
  await f.run("list all");
  const [, , , header, first, second, index, warning] = f.listScreens[0];
  assert.match(header, /^│ {3}Size {6}Last session {5}Task/);
  assert.match(first, /^│ > {3}842 B {3}— +historical-task/);
  assert.match(second, /^│ {3}1\.5 KiB {3}— +moved-task/);
  const dateColumn = header.indexOf("Last session");
  for (const row of [first, second, index, warning])
    assert.equal(row[dateColumn], "—");
  assert.equal(
    first.indexOf("842 B") + "842 B".length,
    second.indexOf("1.5 KiB") + "1.5 KiB".length,
  );
  assert.equal(header.indexOf("Task"), first.indexOf("historical-task"));
  assert.equal(header.indexOf("Task"), second.indexOf("moved-task"));
  assert.match(index, /— {3}— +⚠ Index · missing-task/);
  assert.match(warning, /— {3}— +⚠ Preserved/);
  assert.deepEqual(
    opens.mock.calls
      .map(({ arguments: [path] }) => path)
      .filter((path) => typeof path === "string")
      .sort(),
    [historical, moved].sort(),
  );
  assert.ok(narrow.every((line) => line.length === 17));
  // The host stub clips without an ellipsis; the task label is offscreen.
  assert.equal(narrow[4], `│ ${first.slice(2, 15)} │`);

  f.renderStatusOverlays();
  opens.mock.resetCalls();
  f.setListInputs(
    ["s"],
    ["down", "s"],
    ["down", "s"],
    ["down", "s"],
    ["cancel"],
  );
  await f.run("list all");
  const paths = [
    join(historical, "state.json"),
    join(moved, "state.json"),
    join(indexDir, "stale.json"),
    join(agents, "task-workflow", "preserved"),
  ];
  assert.equal(f.statusScreens.length, paths.length);
  for (const [index, path] of paths.entries()) {
    const [, title, ...body] = f.statusScreens[index].map((row) =>
      row.slice(2, -2).trimEnd(),
    );
    assert.equal(title, "Task status");
    const text = body.join("\n");
    assert.match(text, /\*\*State or index path:\*\*/);
    assert.ok(text.replaceAll("\n", "").includes(path), text);
    assert.doesNotMatch(text, /Total Usage:|Task size:/);
  }
  const taskOpens = opens.mock.calls
    .map(({ arguments: [path] }) => path)
    .filter((path) => path === historical || path === moved);
  assert.equal(
    taskOpens.length,
    2 * 5,
    "only the five picker openings walk the two task directories",
  );
});

it("shows sizes in the global delete chooser but does not measure a direct deletion", async (t) => {
  const f = fixture(t);
  const session = f.savedPhase("research");
  const bytes = [
    f.statePath,
    session,
    f.contextPath,
    ...["note.md", "roadmap.md", "step-1.md"].map((name) =>
      join(dirname(f.contextPath), name),
    ),
  ].reduce((total, path) => total + readFileSync(path).length, 0);
  writeFileSync(join(dirname(f.statePath), "data"), Buffer.alloc(4096 - bytes));
  const metadata = t.mock.method(fs, "lstat");

  f.setListInputs();
  await f.run(`delete --global ${id}`);
  assert.equal(metadata.mock.callCount(), 0);
  assert.equal(f.listScreens.length, 0);
  assert.equal(f.confirmations.length, 1);

  f.setListInputs(["confirm", "x"]);
  await f.run("delete --global");
  const screen = f.listScreens[0].join("\n");
  assert.match(screen, /Delete a global task/);
  assert.match(screen, /> +4 KiB +.*context-test/);
  assert.match(screen, /x Delete/);
  assert.doesNotMatch(screen, /Enter Continue|s Status|r Rename/);
  assert.equal(f.confirmations.length, 2);
  assert.deepEqual(f.confirmations[0], f.confirmations[1]);
  assert.ok(existsSync(f.statePath), "declining leaves task data untouched");
});

it("continues deleting from the refreshed list after leaving the deleted task's session", async (t) => {
  const f = fixture(t);
  const active = f.savedPhase("research");
  await f.open(active);
  const base = dirname(dirname(f.statePath));
  f.writeGlobalConfig({ deleteMode: "permanent" });
  const other = join(base, "second-task");
  mkdirSync(other);
  writeFileSync(
    join(other, "state.json"),
    JSON.stringify({
      version: 1,
      id: "second-task",
      projectRoot: f.cwd,
      contextPath: join(other, "context", "context.md"),
      phase: "research",
      currentStep: 1,
      completedSteps: [],
    }),
  );
  const secondState = join(other, "state.json");
  const initialBytes = readFileSync(secondState).length;
  f.observeListOpen(() => {
    if (f.listScreens.length === 1)
      writeFileSync(join(other, "data"), Buffer.alloc(4096 - initialBytes));
  });
  f.confirmationAnswers.push(true, true);
  f.setListInputs(["x"], ["s"], ["x"]);
  await f.run("list");
  assert.deepEqual(
    f.confirmations.map(({ title }) => title),
    [
      "Permanently delete task context-test?",
      "Permanently delete task second-task?",
    ],
  );
  assert.match(f.session(), /neutral-sessions/);
  assert.equal(existsSync(f.statePath), false);
  assert.equal(existsSync(other), false);
  const before = f.listScreens[0].find((row) => row.includes("second-task ·"));
  assert.match(before ?? "", new RegExp(`${initialBytes} B +— +second-task`));
  assert.equal(
    f.confirmationBackgrounds[0].find((row) => row.includes("second-task ·")),
    before,
    "redrawing the open picker during confirmation reuses its snapshot",
  );
  const refreshed = f.listScreens[1].join("\n");
  assert.match(refreshed, /> +4 KiB +— +second-task/);
  assert.doesNotMatch(refreshed, /context-test ·/);
  assert.deepEqual(
    f.overlays,
    [true, true],
    "status and empty list were shown",
  );
});

function savedRenameTask(f: ReturnType<typeof fixture>) {
  const runtime = dirname(f.statePath);
  f.savedPhase("implement");
  const sessions = join(runtime, "sessions");
  const baseline = join(runtime, "baselines", "baseline-test");
  mkdirSync(sessions);
  mkdirSync(baseline, { recursive: true });
  writeFileSync(join(baseline, "manifest.json"), '{"paths":[]}');
  writeFileSync(join(runtime, "config.json"), '{"mode":"planned"}\n');
  const parent = join(sessions, "prepare.jsonl");
  const saved = join(sessions, "implement.jsonl");
  const prose = `Historical note: ${f.contextPath}`;
  for (const [file, phase] of [
    [parent, "prepare"],
    [saved, "implement"],
  ]) {
    writeFileSync(
      file,
      [
        {
          type: "session",
          cwd: f.cwd,
          ...(file === saved ? { parentSession: parent } : {}),
        },
        {
          type: "custom",
          customType: "task-workflow-link",
          data: { id, statePath: f.statePath, phase, step: 1 },
        },
        { type: "session_info", name: `${id} · ${phase} 1` },
        {
          type: "message",
          message: {
            role: "assistant",
            content: [{ type: "text", text: prose }],
          },
        },
      ]
        .map((entry) => JSON.stringify(entry))
        .join("\n") + "\n",
    );
  }
  f.writeState({
    phase: "implement",
    sessions: { prepare: { 1: parent }, implement: { 1: saved } },
    pendingBaselineDir: baseline,
    interruptedSession: saved,
  });
  const indexDir = join(dirname(f.configPath), "task-workflow-index");
  const oldIndex = join(
    indexDir,
    `${createHash("sha256").update(`${f.cwd}\0${id}`).digest("hex")}.json`,
  );
  mkdirSync(indexDir);
  writeFileSync(
    oldIndex,
    JSON.stringify({ id, projectRoot: f.cwd, statePath: f.statePath }),
  );
  return { runtime, saved, oldIndex, indexDir, prose };
}

it("renames the selected local task and reopens its saved phase under the new ID", async (t) => {
  const f = fixture(t);
  const { runtime, saved, oldIndex, indexDir, prose } = savedRenameTask(f);
  const archive = join(runtime, "sessions", "archived.jsonl");
  writeFileSync(archive, readFileSync(saved));
  const context = readFileSync(f.contextPath);
  const unrelated = join(dirname(runtime), "unrelated");
  mkdirSync(join(unrelated, "sessions"), { recursive: true });
  const unrelatedStatePath = join(unrelated, "state.json");
  const unrelatedSession = join(unrelated, "sessions", "implement.jsonl");
  const unrelatedState = JSON.stringify({
    version: 1,
    id: "unrelated",
    projectRoot: f.cwd,
    contextPath: join(unrelated, "context", "context.md"),
    phase: "implement",
    currentStep: 1,
    completedSteps: [],
    pendingBaselineDir: join(unrelated, "baselines", "baseline-test"),
    sessions: { implement: { 1: unrelatedSession } },
  });
  writeFileSync(unrelatedStatePath, unrelatedState);
  writeFileSync(unrelatedSession, readFileSync(saved));
  const newer = new Date(Date.now() + 60_000);
  utimesSync(unrelatedSession, newer, newer);
  f.renameInputs.push("New Task");
  f.setListInputs(["j", "r"], ["confirm"]);
  await f.run("list");
  const destination = join(dirname(runtime), "New Task");
  const updatedStatePath = join(destination, "state.json");
  const updatedSession = join(destination, "sessions", "implement.jsonl");
  assert.match(f.listScreens[0].join("\n"), /> .*unrelated/);
  assert.match(f.listScreens[0].join("\n"), /r Rename/);
  assert.match(f.listScreens[1].join("\n"), /> .*New Task/);
  assert.deepEqual(f.switches, [updatedSession], f.notices.join("\n"));
  assert.equal(existsSync(runtime), false);
  assert.equal(existsSync(oldIndex), false);
  assert.equal(readFileSync(unrelatedStatePath, "utf8"), unrelatedState);
  assert.deepEqual(
    readFileSync(join(destination, "context", "context.md")),
    context,
  );
  assert.equal(
    readFileSync(join(destination, "config.json"), "utf8"),
    '{"mode":"planned"}\n',
  );
  const state = JSON.parse(readFileSync(updatedStatePath, "utf8"));
  assert.equal(state.id, "New Task");
  assert.equal(state.phase, "implement");
  assert.equal(state.contextPath, join(destination, "context", "context.md"));
  assert.equal(
    state.pendingBaselineDir,
    join(destination, "baselines", "baseline-test"),
  );
  assert.ok(existsSync(join(state.pendingBaselineDir, "manifest.json")));
  assert.equal(state.interruptedSession, updatedSession);
  assert.equal(state.sessions.implement[1], updatedSession);
  assert.equal(
    state.sessions.prepare[1],
    join(destination, "sessions", "prepare.jsonl"),
  );
  for (const file of [
    updatedSession,
    join(destination, "sessions", "archived.jsonl"),
  ]) {
    const [header, link, name, history] = readFileSync(file, "utf8")
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(header.cwd, f.cwd);
    assert.equal(header.parentSession, state.sessions.prepare[1]);
    assert.deepEqual(link.data, {
      id: "New Task",
      statePath: updatedStatePath,
      phase: "implement",
      step: 1,
    });
    assert.equal(name.name, "New Task · implement 1");
    assert.equal(history.message.content[0].text, prose);
  }
  assert.deepEqual(
    readdirSync(indexDir).map((file) =>
      JSON.parse(readFileSync(join(indexDir, file), "utf8")),
    ),
    [{ id: "New Task", projectRoot: f.cwd, statePath: updatedStatePath }],
  );
  assert.match(f.prompt().text, /New Task/);
  assert.deepEqual(f.messages, []);
});

it("keeps task data on cancel and refuses invalid IDs, occupied paths and malformed sessions", async (t) => {
  const f = fixture(t);
  const { runtime, saved, oldIndex } = savedRenameTask(f);
  const originalState = readFileSync(f.statePath);
  const originalIndex = readFileSync(oldIndex);
  symlinkSync(
    join(dirname(runtime), "missing"),
    join(dirname(runtime), "occupied"),
  );
  f.renameInputs.push(undefined, "../invalid", "occupied");
  f.setListInputs(["r"], ["r"], ["r"], ["cancel"]);
  await f.run("list");
  assert.match(f.notices.join("\n"), /Task ID may contain/);
  assert.match(f.notices.join("\n"), /already exists for occupied/);
  writeFileSync(saved, "not JSONL\n");
  f.renameInputs.push("valid");
  f.setListInputs(["r"], ["cancel"]);
  await f.run("list");
  assert.match(f.notices.at(-1) ?? "", /malformed Pi session/);
  assert.deepEqual(readFileSync(f.statePath), originalState);
  assert.deepEqual(readFileSync(oldIndex), originalIndex);
  assert.equal(existsSync(join(dirname(runtime), "valid")), false);
});

it("detaches from the selected open task before renaming it", async (t) => {
  const f = fixture(t);
  const { runtime, saved } = savedRenameTask(f);
  await f.open(saved);
  f.cancelNextSwitch();
  f.renameInputs.push("new-id");
  f.setListInputs(["r"], ["cancel"]);
  await f.run("list");
  assert.equal(f.session(), saved);
  assert.ok(existsSync(f.statePath));

  f.renameInputs.push("new-id");
  f.setListInputs(["r"]);
  await f.run("list");
  assert.match(f.session(), /neutral-sessions/);
  assert.equal(existsSync(runtime), false);
  assert.ok(existsSync(join(dirname(runtime), "new-id", "state.json")));
});

it("only offers index cleanup for a broken entry in the global task list", async (t) => {
  const f = fixture(t);
  const indexDir = join(dirname(f.configPath), "task-workflow-index");
  mkdirSync(indexDir);
  const broken = join(indexDir, "broken.json");
  writeFileSync(broken, "invalid");

  f.setListInputs(["confirm", "x"], ["cancel"]);
  await f.run("list all");
  assert.deepEqual(f.switches, []);
  assert.equal(
    f.confirmations[0]?.title,
    "Remove this broken task index entry?",
  );
  assert.ok(f.confirmations[0]?.description.includes(broken));
  assert.ok(existsSync(broken), "declining leaves the index untouched");

  f.confirmationAnswers.push(true);
  f.setListInputs(["x"]);
  await f.run("list all");
  assert.equal(existsSync(broken), false);
  assert.deepEqual(f.overlays, [true], "the refreshed global list is empty");
});

it("keeps a missing foreign project's locator out of the local list and removes only its index entry globally", async (t) => {
  const f = fixture(t);
  const indexDir = join(dirname(f.configPath), "task-workflow-index");
  const missing = join(dirname(f.configPath), "missing-project");
  const index = join(indexDir, "old-demo.json");
  mkdirSync(indexDir);
  writeFileSync(
    index,
    JSON.stringify({
      id: "demo",
      projectRoot: missing,
      statePath: join(
        missing,
        ".agents",
        "task-workflow",
        "demo",
        "state.json",
      ),
    }),
  );
  await f.run("list");
  assert.match(f.notices.at(-1) ?? "", /No tasks found/);
  assert.ok(existsSync(index));

  const saved = f.savedPhase("research");
  f.confirmationAnswers.push(true);
  f.setListInputs(["j", "x"], ["cancel"]);
  await f.run("list all");
  assert.match(
    f.listScreens[0].join("\n"),
    /⚠ Index · demo · Indexed project is missing/,
  );
  assert.doesNotMatch(f.listScreens[1].join("\n"), /⚠ Index · demo/);
  assert.equal(
    f.confirmations[0]?.title,
    "Remove this broken task index entry?",
  );
  assert.ok(f.confirmations[0]?.description.includes(index));
  assert.equal(existsSync(index), false);
  assert.ok(existsSync(f.statePath));
  assert.ok(existsSync(saved));
});

it("allows confirmed index-only cleanup of a missing local task in the local list", async (t) => {
  const f = fixture(t);
  const indexDir = join(dirname(f.configPath), "task-workflow-index");
  const index = join(indexDir, "missing-local.json");
  mkdirSync(indexDir);
  writeFileSync(
    index,
    JSON.stringify({ id, projectRoot: f.cwd, statePath: f.statePath }),
  );
  f.confirmationAnswers.push(true);
  f.setListInputs(["x"]);
  await f.run("list");
  assert.match(
    f.listScreens[0].join("\n"),
    /⚠ Index · context-test · Indexed task state is missing/,
  );
  assert.equal(
    f.confirmations[0]?.title,
    "Remove this broken task index entry?",
  );
  assert.equal(existsSync(index), false);
});

it("does not give active-task guidance to unlinked, missing-state, or archived sessions", async (t) => {
  const f = fixture(t);
  assert.equal(f.prompt().text, undefined);
  await f.run("help");
  assert.match(
    f.notices.at(-1) ?? "",
    /Warning: No task is attached.*\/task TASK-ID/,
  );
  assert.deepEqual(f.modelCalls, []);
  const old = f.savedPhase("research");
  await f.open(old);
  rmSync(f.statePath);
  assert.match(f.prompt().text, /Task state is unavailable/);
  f.savedPhase("roadmap");
  const archived = f.prompt();
  assert.match(archived.text, /archived task session/);
  assert.ok(!archived.text.includes(f.contextPath));
  assert.deepEqual(archived.tools, []);
});

it("copies the current conversation into Research and keeps the original session intact", async (t) => {
  const f = fixture(t);
  f.setUiMode("tui");
  f.saveUserMessage("Current discussion to preserve");
  f.saveAssistantSummary("Agreed requirements from the discussion");
  const originalSession = f.session();
  const originalContents = readFileSync(originalSession, "utf8");
  f.taskStartAnswers.push("Copy current session");

  await f.run(`new ${id}`);

  assert.deepEqual(f.taskStartPrompts, [
    {
      title: `Start task ${id}?`,
      options: ["Start fresh", "Copy current session"],
    },
  ]);
  assert.equal(f.state().phase, "research", f.notices.join("\n"));
  const researchSession = f.state().sessions?.research as string;
  assert.notEqual(researchSession, originalSession);
  assert.equal(f.session(), researchSession);
  assert.equal(readFileSync(originalSession, "utf8"), originalContents);
  const copiedEntries = JSON.parse(readFileSync(researchSession, "utf8")) as {
    type: string;
    message?: { content?: unknown };
    customType?: string;
    content?: string;
  }[];
  assert.ok(
    copiedEntries.some(
      (entry) =>
        entry.type === "message" &&
        JSON.stringify(entry.message).includes(
          "Current discussion to preserve",
        ),
    ),
  );
  assert.ok(
    copiedEntries.some(
      (entry) =>
        entry.type === "custom" && entry.customType === "task-workflow-link",
    ),
  );
  assert.equal(
    f.messages.at(-1)?.customType,
    "task-workflow-research-copy-kickoff",
  );
  assert.equal(f.messages.at(-1)?.triggerTurn, true);
});

it("cancels task creation from the Research start chooser before creating a branch", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  f.setUiMode("tui");
  f.branchAnswers.push(`Create branch ${id}`);
  f.taskStartAnswers.push(undefined);

  await f.run(`new ${id}`);

  assert.deepEqual(f.taskStartPrompts[0]?.options, ["Start fresh"]);
  assert.equal(existsSync(f.statePath), false);
  assert.equal(git("branch", "--list", id), "");
  assert.equal(git("branch", "--show-current"), "main");
  assert.deepEqual(f.switches, []);
});

it("starts fresh Research without a turn and preserves the interrupted Research resume kickoff", async (t) => {
  const f = fixture(t);
  await f.run(id);
  assert.equal(f.state().phase, "research", f.notices.join("\n"));
  assert.deepEqual(f.messages, []);
  assertContextEntry(f);
  const saved = f.session();
  f.writeState({ ...f.state(), interruptedSession: saved });
  await f.run("resume");
  assert.deepEqual(f.switches, [saved]);
  assert.equal(f.messages.length, 1);
  assert.equal(f.messages[0].customType, "task-workflow-research-resume");
  assert.ok(f.messages[0].triggerTurn);
  assertContextEntry(f, f.messages[0]);
});

it("opens fresh Roadmap and Implementation preparation with focused kickoffs", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("research"));
  const originalContext = readFileSync(f.contextPath, "utf8");
  await f.run("next");
  assert.equal(f.state().phase, "roadmap", f.notices.join("\n"));
  assert.equal(f.messages.length, 1);
  assert.ok(f.messages[0].triggerTurn);
  assert.match(f.messages[0].content, /Propose a numbered roadmap/);
  assertContextEntry(f, f.messages[0]);
  await f.run("next");
  assert.equal(f.state().phase, "prepare", f.notices.join("\n"));
  assert.equal(f.messages.length, 2);
  assert.ok(f.messages[1].triggerTurn);
  assert.match(f.messages[1].content, /Planned work: Update value/);
  assertContextEntry(f, f.messages[1]);
  assert.ok(f.checkWrite()?.block);
  assert.equal(readFileSync(f.contextPath, "utf8"), originalContext);
});

it("replans future steps in a saved read-only session and resumes the same implementation", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  const before = f.state();
  const implementation = f.session();
  const work = "export const value = 2;\n";
  writeFileSync(f.source, work);
  await f.settle(true);

  await f.run("replan Add tests for the new value");
  assert.equal(f.state().phase, "replan", f.notices.join("\n"));
  const draft = f.state().replan!.draftName;
  const planning = f.session();
  assert.notEqual(planning, implementation);
  assert.match(f.messages.at(-1)!.content, /Add tests for the new value/);
  assert.match(f.prompt().text ?? "", /approved.*saved draft/);
  assert.ok(f.checkWrite()?.block);
  await assert.rejects(
    f.editArtifact({
      artifact: "roadmap",
      operation: "replace",
      content: "blocked",
    }),
    /only its draft/,
  );
  const revised = roadmap + "2. **Add coverage** — Test the new value.\n";
  await f.editArtifact({
    artifact: "custom",
    filename: draft,
    operation: "replace",
    content: revised,
  });
  const approved = join(dirname(f.contextPath), "roadmap.md");
  await f.run("next");
  assert.equal(f.state().phase, "replan");
  assert.equal(readFileSync(approved, "utf8"), roadmap);

  await f.open(implementation);
  await f.run(id);
  assert.equal(f.session(), planning);
  f.cancelNextSwitch();
  await f.run("accept");
  assert.equal(f.state().phase, "replan");
  assert.equal(readFileSync(approved, "utf8"), roadmap);
  await f.run("accept");
  assert.equal(f.session(), implementation);
  assert.equal(f.state().phase, "implement");
  assert.equal(f.state().interruptedSession, implementation);
  assert.equal(f.state().pendingBaselineDir, before.pendingBaselineDir);
  assert.equal(f.state().replan, undefined);
  assert.equal(readFileSync(approved, "utf8"), revised);
  assert.equal(readFileSync(f.source, "utf8"), work);
});

it("rejects edits to earlier steps and externally changed plans, then can cancel the replan", async (t) => {
  const f = fixture(t);
  const preparation = f.savedPhase("prepare", {
    currentStep: 2,
    completedSteps: [1],
  });
  const original =
    roadmap +
    "   Keep the public API unchanged.\n2. **Add coverage** — Test the new value.\n";
  f.writeArtifact("roadmap.md", original);
  const approved = join(dirname(f.contextPath), "roadmap.md");
  await f.open(preparation);
  await f.run("replan");
  const draft = f.state().replan!.draftName;
  await f.editArtifact({
    artifact: "custom",
    filename: draft,
    operation: "replace",
    content: original.replace(
      "Keep the public API unchanged.",
      "Change the public API.",
    ),
  });
  await f.run("accept");
  assert.match(f.notices.at(-1) ?? "", /Earlier step 1 cannot be changed/);
  assert.equal(readFileSync(approved, "utf8"), original);

  const external = original + "3. **Document behavior** — Update the guide.\n";
  f.writeArtifact("roadmap.md", external);
  await f.run("accept");
  assert.match(f.notices.at(-1) ?? "", /changed outside this replan/);
  await f.run("replan cancel");
  assert.equal(f.session(), preparation);
  assert.equal(f.state().phase, "prepare");
  assert.equal(f.state().currentStep, 2);
  assert.deepEqual(f.state().completedSteps, [1]);
  assert.equal(readFileSync(approved, "utf8"), external);
});

it("replans a step from Commit without losing its baseline, but protects a committed step", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  f.writeGlobalConfig({
    mode: "planned",

    autoCommit: false,
  });
  await f.open(f.savedPhase("prepare"));
  await f.run("next");
  const baseline = f.state().pendingBaselineDir;
  assert.ok(baseline);
  const work = "export const value = 2;\n";
  writeFileSync(f.source, work);
  await f.run("next");
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\nNo remaining issues.\n",
  });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.ok(f.state().commitReady);
  assert.equal(f.state().pendingBaselineDir, baseline);
  const commit = f.session();
  const reviewed = roadmap.replace(
    "Update the example.",
    "Update and validate the example.",
  );
  await f.run("replan");
  await f.editArtifact({
    artifact: "custom",
    filename: f.state().replan!.draftName,
    operation: "replace",
    content: reviewed,
  });
  await f.run("accept");
  assert.equal(f.state().phase, "prepare", f.notices.join("\n"));
  assert.notEqual(f.session(), commit);
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.deepEqual(f.state().completedSteps, []);
  assert.equal(f.state().commitReady, undefined);
  assert.equal(readFileSync(f.source, "utf8"), work);
  await f.run("next");
  await f.run("next");
  assert.equal(f.state().phase, "review");
  assert.equal(f.state().reviewRound, 1);
  assert.equal(f.state().reviewFocused, false);
  assert.match(
    readFileSync(join(dirname(f.contextPath), "implementation-1.diff"), "utf8"),
    /\+export const value = 2;/,
  );
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\nNo remaining issues.\n",
  });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit");
  git("add", "example.ts");
  git("commit", "-qm", "Update value");
  await f.run("replan");
  const draft = f.state().replan!.draftName;
  const approved = readFileSync(
    join(dirname(f.contextPath), "roadmap.md"),
    "utf8",
  );
  await f.editArtifact({
    artifact: "custom",
    filename: draft,
    operation: "replace",
    content: approved.replace("Update value", "Redefine value"),
  });
  await f.run("accept");
  assert.match(f.notices.at(-1) ?? "", /reviewed Git revision changed/);
  await f.editArtifact({
    artifact: "custom",
    filename: draft,
    operation: "replace",
    content: approved + "2. **Validate value** — Add validation.\n",
  });
  await f.run("accept");
  await f.run("next");
  assert.equal(f.state().phase, "prepare");
  assert.equal(f.state().currentStep, 2);
  assert.equal(git("log", "-1", "--format=%s"), "Update value");
  assert.equal(existsSync(baseline), false);
});

it("opens Step preparation for the next roadmap item after Commit", async (t) => {
  const f = fixture(t);
  f.setUiMode("tui");
  await f.open(
    f.savedPhase("commit", {
      commitReady: true,
      completedSteps: [1],
      reviewRound: 2,
    }),
  );
  f.writeArtifact(
    "roadmap.md",
    roadmap.trimEnd() + "\n2. **Add coverage** — Test the updated value.\n",
  );
  const baselines = join(dirname(f.statePath), "baselines");
  const baseline = join(baselines, "implementation-step-1");
  mkdirSync(baseline, { recursive: true });
  f.writeState({ ...f.state(), pendingBaselineDir: baseline });
  await f.run("next");
  assert.equal(f.state().phase, "prepare", f.notices.join("\n"));
  assert.equal(f.state().currentStep, 2);
  assert.deepEqual(readdirSync(baselines), []);
  assert.deepEqual(f.state().sessions?.prepare, { "2": f.session() });
  assert.match(
    f.messages.at(-1)!.content,
    /preparation session for step 2 of 2.*Add coverage/,
  );
  assert.ok(f.checkWrite()?.block);
  assert.doesNotMatch(f.widgetText(), /· round /);
  await f.run("next");
  assert.match(f.widgetText(), /Implementation 2\/2 · round 1 · Add coverage/);
});

it("resumes an interrupted saved phase after switching sessions, with just its existing kickoff", async (t) => {
  const f = fixture(t);
  const file = f.savedPhase("roadmap");
  f.writeState({ ...f.state(), interruptedSession: file });
  f.cancelNextSwitch();
  await f.run("resume");
  assert.equal(f.state().interruptedSession, file);
  assert.deepEqual(f.messages, []);

  f.setMessageObserver((message) => {
    assertContextEntry(f, message);
    assert.equal(f.state().interruptedSession, undefined);
  });
  await f.run("resume");
  assert.deepEqual(f.switches, [file], f.notices.join("\n"));
  assert.equal(f.messages.length, 1);
  assert.equal(f.messages[0].customType, "task-workflow-kickoff");
  assert.ok(f.messages[0].triggerTurn);
  assertContextEntry(f, f.messages[0]);
});

it("requires the current implementation handoff when resuming a pending Review", async (t) => {
  const f = fixture(t);
  const file = f.savedPhase("review", { reviewPending: true });
  f.writeArtifact("step-result-1.md", noteMarker);
  await f.run("resume");
  assert.deepEqual(f.switches, [file], f.notices.join("\n"));
  assert.equal(f.messages.length, 1);
  const [kickoff] = f.messages;
  assert.ok(kickoff.triggerTurn);
  assert.match(kickoff.content, /The review is still pending/);
  assertReviewHandoff(f, assertContextEntry(f, kickoff).text);
});

it("opens a fresh coding session only after the baseline and design are saved", async (t) => {
  const f = fixture(t);
  const preparation = f.savedPhase("prepare");
  await f.open(preparation);
  writeFileSync(f.source, baselineSource);
  assert.ok(f.checkWrite()?.block);
  const captureChecks: boolean[] = [];
  let atDispatch:
    | { design: string; phase: Phase; baseline: string; blocked: boolean }
    | undefined;
  f.setStatusObserver((key, value) => {
    if (
      key === "task-baseline" &&
      value?.startsWith("Snapshotting project files")
    )
      captureChecks.push(
        !!f.checkWrite()?.block && f.state().phase === "prepare",
      );
  });
  f.setMessageObserver((message) => {
    if (!message.triggerTurn) return;
    const { pendingBaselineDir, phase } = f.state();
    assert.ok(pendingBaselineDir);
    const manifest = JSON.parse(
      readFileSync(join(pendingBaselineDir, "manifest.json"), "utf8"),
    );
    const snapshot = new Map<string, string>(manifest.paths).get("example.ts");
    assert.ok(snapshot);
    atDispatch = {
      design: readFileSync(join(dirname(f.contextPath), "step-1.md"), "utf8"),
      phase,
      baseline: readFileSync(join(pendingBaselineDir, snapshot), "utf8"),
      blocked: !!f.checkWrite()?.block,
    };
  });
  await f.run("next");
  const implementation = f.session();
  assert.notEqual(implementation, preparation);
  assert.deepEqual(f.switches, [preparation, implementation]);
  assert.deepEqual(f.state().sessions?.prepare, { "1": preparation });
  assert.deepEqual(f.state().sessions?.implement, { "1": implementation });
  assert.ok(captureChecks.length > 0);
  assert.ok(captureChecks.every(Boolean));
  assert.deepEqual(
    atDispatch,
    {
      design: codingDesign,
      phase: "implement",
      baseline: baselineSource,
      blocked: false,
    },
    f.notices.join("\n"),
  );
  assert.equal(f.messages.length, 1);
  assert.equal(f.messages[0].session, implementation);
  assert.match(f.messages[0].content, /Implement step 1/);
  assert.ok(assertContextEntry(f, f.messages[0]).tools.includes("write"));
  assert.ok(
    !f.entryMessages().some(({ content }) => content.includes(stalePath)),
  );
  await f.open(preparation);
  assert.ok(f.checkWrite()?.block);
  assert.match(f.prompt().text, /archived task session/);
});

it("reopens legacy preparation without replaying its kickoff and moves to a new coding session", async (t) => {
  const f = fixture(t);
  const legacy = f.savedPhase("implement", { implementationStarted: false });
  await f.run(id);
  assert.equal(f.session(), legacy, f.notices.join("\n"));
  assert.deepEqual(f.messages, []);
  assert.match(f.prompt().text, /Phase prepare/);
  assert.ok(f.checkWrite()?.block);
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.state().implementationStarted, undefined);
  assert.notEqual(f.session(), legacy);
  assert.deepEqual(f.state().sessions?.prepare, { "1": legacy });
  assert.deepEqual(f.state().sessions?.implement, { "1": f.session() });
});

it("keeps the preparation session active and recaptures the baseline after a cancelled switch", async (t) => {
  const f = fixture(t);
  const preparation = f.savedPhase("prepare");
  await f.open(preparation);
  writeFileSync(f.source, baselineSource);
  f.cancelNextSwitch();
  await f.run("next");
  assert.match(f.notices.at(-1) ?? "", /cancelled.*saved prepare phase/);
  assert.equal(f.session(), preparation);
  assert.equal(f.state().phase, "prepare");
  assert.equal(f.state().pendingBaselineDir, undefined);
  assert.equal(f.state().sessions?.implement, undefined);
  assert.deepEqual(readdirSync(join(dirname(f.statePath), "baselines")), []);
  assert.deepEqual(f.messages, []);
  assert.ok(f.checkWrite()?.block);

  writeFileSync(f.source, "export const value = 17;\n");
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  const baseline = f.state().pendingBaselineDir!;
  const { paths } = JSON.parse(
    readFileSync(join(baseline, "manifest.json"), "utf8"),
  );
  const snapshot = new Map<string, string>(paths).get("example.ts")!;
  assert.equal(
    readFileSync(join(baseline, snapshot), "utf8"),
    readFileSync(f.source, "utf8"),
  );
});

it("supports independent preparation tools and falls back to Implementation tools", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const legacy = {
    phaseTools: { implement: ["grep"] },
    additionalPhaseTools: { implement: ["find"] },
  };
  f.writeGlobalConfig(legacy);
  assert.deepEqual(f.prompt().tools, ["grep", "task_write_artifact", "find"]);
  f.writeGlobalConfig({
    phaseTools: { ...legacy.phaseTools, prepare: ["read"] },
    additionalPhaseTools: { ...legacy.additionalPhaseTools, prepare: [] },
  });
  assert.deepEqual(f.prompt().tools, ["read", "task_write_artifact"]);
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.ok(f.prompt().tools.includes("write"));
});

it("adds review tools independently to the automated and manual phases", async (t) => {
  const f = fixture(t);
  f.writeGlobalConfig({
    additionalPhaseTools: {
      review: ["automated_tool"],
      "manual-review": ["manual_tool"],
    },
  });
  const defaults = ["read", "grep", "find", "ls", "task_write_artifact"];
  await f.open(f.savedPhase("review"));
  assert.deepEqual(f.prompt().tools, [...defaults, "automated_tool"]);
  await f.open(f.savedPhase("manual-review"));
  assert.deepEqual(f.prompt().tools, [...defaults, "manual_tool"]);
});

it("initializes project and task config with the selected profile and parent overrides", async (t) => {
  const f = fixture(t);
  writeFileSync(
    f.configPath,
    JSON.stringify({
      "task-workflow": { mode: "guided", autoCommit: true },
      profile: "work",
      profiles: { work: { mode: "planned", autoCommit: false } },
    }),
  );
  const projectPath = join(dirname(dirname(f.statePath)), "config.json");
  await f.run("config init project");
  const project = JSON.parse(readFileSync(projectPath, "utf8"));
  assert.equal(Object.hasOwn(project, "mode"), false);
  assert.equal(project.autoCommit, false);

  // Task initialization should also respect project overrides.
  writeFileSync(
    projectPath,
    JSON.stringify({ mode: "guided", include: ["src/**"] }),
  );
  await f.open(f.savedPhase("prepare"));
  await f.run("config init task");
  const task = JSON.parse(
    readFileSync(join(dirname(f.statePath), "config.json"), "utf8"),
  );
  assert.equal(Object.hasOwn(task, "mode"), false);
  assert.deepEqual(task.include, ["src/**"]);
  assert.equal(task.autoCommit, false);
  await f.run("config");
  assert.doesNotMatch(f.notices.at(-1) ?? "", /"mode"/);
  f.setUiMode("tui");
  f.settingsAnswers.push("Done");
  await f.run("config change");
  assert.deepEqual(f.settingsChoices.at(-1), [
    "Deletion: trash",
    "Auto-commit: off",
    "Done",
  ]);
});

it("uses task-scoped snapshot filters, including null overriding an inherited include", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  f.writeGlobalConfig({ include: ["never.ts"], exclude: ["*.ts"] });
  writeFileSync(
    join(dirname(dirname(f.statePath)), "config.json"),
    JSON.stringify({ include: ["other.ts"] }),
  );
  writeFileSync(
    join(dirname(f.statePath), "config.json"),
    JSON.stringify({ include: null, exclude: ["other.ts"] }),
  );
  writeFileSync(f.source, baselineSource);
  writeFileSync(join(f.cwd, "other.ts"), baselineSource);
  await f.run("next");
  const dir = f.state().pendingBaselineDir;
  assert.ok(dir, f.notices.join("\n"));
  const { paths } = JSON.parse(
    readFileSync(join(dir, "manifest.json"), "utf8"),
  );
  assert.deepEqual(
    paths
      .map(([path]: [string, string]) => path)
      .filter((path: string) => path.endsWith(".ts")),
    ["example.ts"],
  );
});

it("keeps preparation read-only and does not dispatch coding on baseline failure", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  f.writeGlobalConfig({ snapshotMaxFiles: 1 });
  writeFileSync(f.source, baselineSource);
  writeFileSync(join(f.cwd, "other.ts"), baselineSource);
  await f.run("next");
  assert.match(f.notices.join("\n"), /Snapshot limit exceeded/);
  assert.equal(f.state().phase, "prepare");
  assert.equal(f.state().pendingBaselineDir, undefined);
  assert.ok(f.checkWrite()?.block);
  assert.deepEqual(f.messages, []);
});

it("uses profile and scoped deletion modes at confirmation", async (t) => {
  const f = fixture(t);
  f.savedPhase("research");
  const runtime = dirname(f.statePath);
  const previousProfile = process.env.PI_PROFILE;
  process.env.PI_PROFILE = "work";
  t.after(() => {
    if (previousProfile === undefined) delete process.env.PI_PROFILE;
    else process.env.PI_PROFILE = previousProfile;
  });
  writeFileSync(
    f.configPath,
    JSON.stringify({
      "task-workflow": { deleteMode: "trash" },
      profile: "$PI_PROFILE",
      profiles: { work: { deleteMode: "permanent" } },
    }),
  );
  await f.run(`delete ${id}`);
  assert.equal(f.confirmations.at(-1)?.title, `Permanently delete task ${id}?`);
  assert.ok(f.confirmations.at(-1)?.description.includes(runtime));

  const historical = join(f.cwd, ".agents", "projects", id);
  mkdirSync(dirname(historical), { recursive: true });
  renameSync(runtime, historical);
  const historicState = join(historical, "state.json");
  writeFileSync(
    historicState,
    JSON.stringify({
      ...JSON.parse(readFileSync(historicState, "utf8")),
      contextPath: join(historical, "context", "context.md"),
    }),
  );
  writeFileSync(
    join(historical, "config.json"),
    JSON.stringify({ deleteMode: "trash" }),
  );
  await f.run(`delete ${id}`);
  assert.equal(
    f.confirmations.at(-1)?.title,
    `Move task ${id} to the OS trash?`,
  );
  assert.ok(f.confirmations.at(-1)?.description.includes(historical));
  assert.ok(existsSync(historicState), "both confirmations were declined");
});

it(
  "preserves a written Review report when the subsequent state save fails",
  { skip: process.getuid?.() === 0 },
  async (t) => {
    const f = fixture(t);
    await f.open(f.savedPhase("review", { reviewPending: true }));
    const before = readFileSync(f.statePath, "utf8");
    chmodSync(dirname(f.statePath), 0o555);
    try {
      await assert.rejects(
        f.editArtifact({
          artifact: "review",
          operation: "create",
          content: "# Review\n",
        }),
        { code: "EACCES" },
      );
      assert.equal(
        readFileSync(
          join(dirname(f.contextPath), "review-1-round-0.md"),
          "utf8",
        ),
        "# Review\n",
      );
      assert.equal(readFileSync(f.statePath, "utf8"), before);
    } finally {
      chmodSync(dirname(f.statePath), 0o755);
    }
  },
);

it("keeps legacy non-Git task evidence readable without advancing or skipping Commit", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("commit", { completedSteps: [1] }));
  rmSync(join(f.cwd, ".git"), { recursive: true });
  const diff = join(dirname(f.contextPath), "implementation-1.diff");
  writeFileSync(diff, "# example.ts\n");
  const before = readFileSync(f.statePath, "utf8");

  await f.run("next");
  assert.match(f.notices.at(-1)!, /requires a Git working tree/);
  await f.run("accept");
  assert.match(f.notices.at(-1)!, /requires a Git working tree/);
  assert.equal(readFileSync(f.statePath, "utf8"), before);
  assert.ok(existsSync(diff));
  assert.ok(existsSync(f.contextPath));
  assert.equal(f.modelCalls.length, 0);
});

function initGit(f: Fixture) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: f.cwd, encoding: "utf8" }).trimEnd();
  git("init", "-q");
  git("config", "user.name", "Workflow Test");
  git("config", "user.email", "workflow@example.invalid");
  git("config", "commit.gpgSign", "false");
  git("config", "core.hooksPath", "/dev/null");
  writeFileSync(join(f.cwd, ".git", "info", "exclude"), "/.agents/\n");
  writeFileSync(f.source, baselineSource);
  git("add", "example.ts");
  git("commit", "-qm", "Baseline");
  return git;
}

it("requires consent to initialize Git before creating a Research task", async (t) => {
  const f = fixture(t);
  const dotGit = join(f.cwd, ".git");
  rmSync(dotGit, { recursive: true });
  writeFileSync(f.source, baselineSource);
  await f.run(`new ${id}`);
  assert.match(f.notices.at(-1)!, /requires a Git working tree/);
  assert.ok(!existsSync(dotGit));

  f.setUiMode("tui");
  f.confirmationAnswers.push(false);
  await f.run(`new ${id}`);
  assert.ok(!existsSync(dotGit));
  assert.ok(!existsSync(f.statePath));

  f.confirmationAnswers.push(true);
  f.taskStartAnswers.push("Start fresh");
  await f.run(`new ${id}`);
  assert.equal(f.state().phase, "research", f.notices.join("\n"));
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: f.cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trimEnd();
  assert.throws(() => git("rev-parse", "--verify", "HEAD"));
  assert.equal(git("ls-files", "--cached"), "");
  assert.equal(readFileSync(f.source, "utf8"), baselineSource);
});

it("uses the current branch as the default task ID without switching branches", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  git("switch", "-qc", "feature/export");
  f.setUiMode("tui");
  f.taskIdChoiceAnswers.push("Use feature-export");
  f.taskStartAnswers.push("Start fresh");

  await f.run("new");

  assert.deepEqual(f.taskIdChoices, [
    ["Use feature-export", "Enter a different task ID"],
  ]);
  assert.ok(
    existsSync(
      join(dirname(dirname(f.statePath)), "feature-export", "state.json"),
    ),
  );
  assert.equal(git("branch", "--show-current"), "feature/export");
});

it("creates a normalized task branch and leaves existing branches and local edits intact", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  const task = "Fix export.lock.";
  const branch = "Fix-export.lock-task";
  const previous = git("rev-parse", "HEAD");
  git("branch", branch);
  writeFileSync(f.source, "local change\n");
  f.setUiMode("tui");
  f.branchAnswers.push(`Create branch ${branch}`);
  f.taskStartAnswers.push("Start fresh");
  await f.run(`new "${task}"`);
  assert.match(f.notices.at(-1)!, /already exists/);
  assert.equal(git("branch", "--show-current"), "main");
  const state = join(dirname(dirname(f.statePath)), task, "state.json");
  assert.ok(!existsSync(state));

  git("branch", "-D", branch);
  f.branchAnswers.push(`Create branch ${branch}`);
  f.taskStartAnswers.push("Start fresh");
  await f.run(`new "${task}"`);
  assert.ok(existsSync(state), f.notices.join("\n"));
  assert.equal(git("branch", "--show-current"), branch);
  assert.equal(git("rev-parse", "HEAD"), previous);
  assert.equal(readFileSync(f.source, "utf8"), "local change\n");
});

it("starts Review Intake only on the current Git branch and never initializes Git", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  git("switch", "-qc", "review-source");
  git("switch", "-q", "--detach");
  f.setUiMode("tui");
  await f.run(`review ${id}`);
  assert.match(f.notices.at(-1)!, /Check out a Git branch/);
  assert.ok(!existsSync(f.statePath));
  git("switch", "-q", "review-source");
  await f.run(`review ${id}`);
  assert.equal(f.state().phase, "review-intake");
  assert.equal(git("branch", "--show-current"), "review-source");

  rmSync(join(f.cwd, ".git"), { recursive: true });
  await f.run("review another-task");
  assert.match(f.notices.at(-1)!, /requires a Git working tree/);
  assert.deepEqual(f.confirmations, []);
  assert.ok(!existsSync(join(f.cwd, ".git")));
});

it("rejects scope arguments on the command that creates a Review Intake task", async (t) => {
  const f = fixture(t);
  for (const flags of ["--worktree", "--base main"]) {
    await f.run(`review ${id} ${flags}`);
    assert.equal(f.notices.at(-1), "Usage: /task review TASK-ID");
    assert.equal(existsSync(f.statePath), false);
  }
});

it("starts read-only Review Intake, checks the selected scope, and reviews worktree changes without coding", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  await f.run("review " + id);
  assert.equal(f.state().phase, "review-intake", f.notices.join("\n"));
  assert.ok(f.checkWrite()?.block);
  await f.run("next");
  assert.match(f.notices.at(-1)!, /Select the review scope first/);

  writeFileSync(f.source, "export const value = 2;\n");
  git("add", "example.ts");
  writeFileSync(join(f.cwd, "new.ts"), "export const entry = 1;\n");
  await f.selectReviewSource({ source: "worktree" });
  const originalPath = join(dirname(f.contextPath), "review-original.diff");
  assert.match(readFileSync(originalPath, "utf8"), /value = 2/);
  assert.match(readFileSync(originalPath, "utf8"), /new\.ts/);
  await f.run("accept");
  assert.match(f.notices.at(-1)!, /No proposed repairs/);
  f.setIntakeChanges(["Use value = 4."]);
  await f.run("next");
  assert.match(f.notices.at(-1)!, /Repairs are proposed/);
  assert.equal(f.state().phase, "review-intake");
  f.setIntakeChanges([]);

  writeFileSync(f.source, "export const value = 3;\n");
  await f.run("next");
  assert.match(f.notices.at(-1)!, /diverged from the Intake preview/);
  assert.equal(f.state().phase, "review-intake");
  await f.selectReviewSource({ source: "refresh" });
  f.cancelNextSwitch();
  await f.run("next");
  assert.equal(f.state().phase, "review-intake");
  assert.equal(f.state().pendingBaselineDir, undefined);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  assert.match(
    readFileSync(join(dirname(f.contextPath), "implementation-1.diff"), "utf8"),
    /value = 3/,
  );
  assert.equal(git("diff", "--cached", "--name-only"), "example.ts");
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\n## Findings\n\nNo findings.\n",
  });
  await f.settle();
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.deepEqual(f.state().commitPendingFiles, ["example.ts", "new.ts"]);
});

for (const { source, includeChild } of [
  { source: "worktree", includeChild: false },
  { source: "worktree", includeChild: true },
  { source: "base", includeChild: false },
] as const) {
  it(`keeps Git Review Intake replacement patches within scope (${source}, include child: ${includeChild})`, async (t) => {
    const f = fixture(t);
    const git = initGit(f);
    if (!includeChild) f.writeGlobalConfig({ include: ["example.ts"] });
    if (source === "base") git("branch", "base");
    git("rm", "--", "example.ts");
    mkdirSync(f.source);
    const child = "example.ts/child.ts";
    const payload = "// Unique Intake replacement child";
    writeFileSync(join(f.cwd, child), `${payload}\n`);
    git("add", "--", child);
    if (source === "base") {
      git("commit", "-qm", "Replace tracked file with directory");
      assert.equal(git("status", "--porcelain"), "");
    }

    await f.run("review " + id);
    const selection = await f.selectReviewSource(
      source === "base" ? { source, ref: "base" } : { source },
    );
    const paths = includeChild ? ["example.ts", child] : ["example.ts"];
    assert.ok(
      selection
        .split("\n")
        .includes(
          `Reviewed paths: ${paths.map((file) => JSON.stringify(file)).join(", ")}`,
        ),
    );

    await f.run("next");
    const review = f.state();
    assert.equal(review.phase, "review", f.notices.join("\n"));
    if (source === "base") {
      assert.deepEqual(review.pendingFiles, []);
      assert.deepEqual(review.pendingHashes, {});
    } else {
      assert.deepEqual(review.pendingFiles, paths);
      assert.deepEqual(Object.keys(review.pendingHashes ?? {}), paths);
      assert.equal(review.pendingHashes?.["example.ts"], "missing");
    }

    for (const name of ["review-original.diff", "implementation-1.diff"]) {
      const diff = readFileSync(join(dirname(f.contextPath), name), "utf8");
      const headers = diff
        .split("\n")
        .filter((line) => line.startsWith("diff --git "));
      assert.deepEqual(
        headers,
        paths.map((file) => `diff --git a/${file} b/${file}`),
        name,
      );
      assert.match(diff, /^deleted file mode 100644$/m, name);
      assert.match(diff, /^-export const value = 1;$/m, name);
      assert.equal(
        diff.split("\n").filter((line) => line === `+${payload}`).length,
        includeChild ? 1 : 0,
        name,
      );
    }
  });
}

it("routes accepted Intake repairs through the normal branch review loop and proposes only a repair commit", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  git("branch", "base");
  writeFileSync(f.source, "export const value = 2;\n");
  git("commit", "-qam", "Original branch feature");
  writeFileSync(join(f.cwd, "scratch.txt"), "Do not include this in review.\n");
  await f.run("review " + id);
  assert.equal(f.state().phase, "review-intake", f.notices.join("\n"));
  const preview = await f.selectReviewSource({ source: "base", ref: "base" });
  assert.match(preview, /Excluded 1 unrelated local path/);
  f.saveUserMessage("Please use a different initializer.");
  f.setIntakeChanges(["Change the initializer to 3 in example.ts."]);
  await f.run("accept use JavaScript's literal 3");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.match(
    f.messages.at(-1)!.content,
    /Approved Intake repairs:[\s\S]+initializer to 3/,
  );
  assert.match(f.modelCalls.at(-1)!.input, /JavaScript's literal 3/);
  writeFileSync(f.source, "export const value = 3;\n");
  await f.settle();
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /Original branch changes[\s\S]+value = 2/);
  assert.match(diff, /Repairs relative to the reviewed HEAD[\s\S]+value = 3/);
  assert.doesNotMatch(diff, /scratch\.txt/);
  const clearReview = async () => {
    await f.editArtifact({
      artifact: "review",
      operation: "create",
      content: "# Review\n\n## Findings\n\nNo findings.\n",
    });
    await f.settle();
    assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  };
  await clearReview();
  f.setManualFindings(["Use value = 4 instead."]);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  writeFileSync(f.source, "export const value = 4;\n");
  await f.settle();
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.setManualFindings([]);
  await clearReview();
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  const commit = f.commitTurns.at(-1);
  assert.match(
    commit!.input,
    /-export const value = 2;\s+\+export const value = 4;/,
  );
  assert.doesNotMatch(commit!.input, /value = 1|scratch\.txt/);
  assert.deepEqual(f.state().commitPendingFiles, ["example.ts"]);
  git("commit", "-qam", "Repair branch feature");
  await f.run("next");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
});

it("reviews an already committed branch from its merge base and reaches Commit without a new patch", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  git("checkout", "-qb", "base");
  writeFileSync(
    join(f.cwd, "base-only.txt"),
    "Not part of the branch under review.\n",
  );
  git("add", "base-only.txt");
  git("commit", "-qm", "Advance base independently");
  git("checkout", "-qb", "feature", "HEAD^");
  writeFileSync(f.source, "export const value = 2;\n");
  git("commit", "-qam", "Original branch feature");
  const head = git("rev-parse", "HEAD");
  await f.run("review " + id);
  await f.selectReviewSource({ source: "base", ref: "base" });
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /value = 2/);
  assert.doesNotMatch(diff, /base-only\.txt/);
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\n## Findings\n\nNo findings.\n",
  });
  await f.settle();
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.equal(f.state().commitPendingFiles, undefined);
  await f.run("next");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.equal(git("rev-parse", "HEAD"), head);
});

it("rejects branch Intake when local work overlaps the committed scope", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  git("branch", "base");
  writeFileSync(f.source, "export const value = 2;\n");
  git("commit", "-qam", "Original branch feature");
  writeFileSync(f.source, "export const value = 3;\n");
  await f.run("review " + id);
  await assert.rejects(
    f.selectReviewSource({ source: "base", ref: "base" }),
    /Local changes overlap the branch review/,
  );
  assert.equal(f.state().phase, "review-intake");
  assert.equal(
    existsSync(join(dirname(f.contextPath), "review-original.diff")),
    false,
  );
});

it("reviews selected current files in Git without a HEAD commit or a repair diff", async (t) => {
  const f = fixture(t);
  writeFileSync(f.source, baselineSource);
  writeFileSync(join(f.cwd, "outside.ts"), "not selected\n");
  await f.run("review " + id);
  assert.ok(f.activeTools().includes("task_select_review_source"));
  assert.equal(f.completeArguments("review-scope"), null);
  await assert.rejects(
    f.selectReviewSource({ source: "worktree" }),
    /requires a repository with a HEAD commit/,
  );
  const summary = await f.selectReviewSource({
    source: "files",
    paths: ["example.ts"],
  });
  assert.match(summary, /review-files\.md/);
  const preview = join(dirname(f.contextPath), "review-files.md");
  assert.match(readFileSync(preview, "utf8"), /example\.ts/);
  assert.doesNotMatch(readFileSync(preview, "utf8"), /outside\.ts/);
  const intake = f.session();
  await f.open(intake);
  f.cancelNextSwitch();
  await f.run("next");
  assert.equal(f.state().phase, "review-intake");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  assert.match(
    f.messages.at(-1)!.content,
    /Independently review the current project files.*review-files\.md/,
  );
  assert.equal(
    readFileSync(join(dirname(f.contextPath), "implementation-1.diff"), "utf8"),
    "",
  );
  assert.ok(!f.activeTools().includes("task_select_review_source"));
  await assert.rejects(
    f.selectReviewSource({ source: "refresh" }),
    /active Review Intake/,
  );

  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\n## Findings\n\nNo findings.\n",
  });
  await f.settle();
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  await f.open(f.session());
  const manual = f
    .entryMessages()
    .find(({ customType }) => customType === "task-manual-review");
  assert.match(
    manual?.content ?? "",
    /Inspect the current files listed in .*review-files\.md/,
  );
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  await f.run("accept");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.ok(!existsSync(preview));
});

it("blocks stale file Intake and diffs only in-scope repairs against its refreshed snapshot", async (t) => {
  const f = fixture(t);
  const sourceDir = join(f.cwd, "src");
  mkdirSync(sourceDir);
  const selected = join(sourceDir, "code.ts");
  writeFileSync(selected, baselineSource);
  symlinkSync(sourceDir, join(f.cwd, "alias"));
  writeFileSync(f.source, "outside baseline\n");
  await f.run("review " + id);
  await assert.rejects(
    f.selectReviewSource({ source: "files", paths: ["../outside"] }),
    /project-relative/,
  );
  await assert.rejects(
    f.selectReviewSource({ source: "files", paths: ["alias/code.ts"] }),
    /Not a reviewable/,
  );
  await f.selectReviewSource({ source: "files", paths: ["src/"] });
  assert.doesNotMatch(
    await f.selectReviewSource({ source: "refresh" }),
    /Prior repair proposals/,
  );
  writeFileSync(selected, "export const value = 2;\n");
  writeFileSync(join(sourceDir, "new.ts"), "export {};\n");
  await f.run("next");
  assert.match(f.notices.at(-1)!, /diverged from the Intake preview/);
  assert.match(
    await f.selectReviewSource({ source: "refresh" }),
    /Prior repair proposals/,
  );
  f.setIntakeChanges(["Change the initializer to 3."]);
  await f.run("accept");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.ok(!f.activeTools().includes("task_select_review_source"));

  writeFileSync(selected, "export const value = 3;\n");
  writeFileSync(join(sourceDir, "repair.ts"), "export {};\n");
  writeFileSync(f.source, "unrelated change\n");
  await f.settle();
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /-export const value = 2;\n\+export const value = 3;/);
  assert.match(diff, /repair\.ts/);
  assert.doesNotMatch(diff, /example\.ts|new\.ts/);
});

it("lists only the reviewed step's files in the saved Manual review message", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  f.writeGlobalConfig({
    mode: "planned",

    autoCommit: false,
  });
  writeFileSync(join(f.cwd, "pre-existing.ts"), "export {};\n");
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  writeFileSync(f.source, "export const value = 2;\n");
  writeFileSync(join(f.cwd, "new, file.ts"), "export {};\n");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\n## Findings\n\nNo findings.\n",
  });
  await f.run("next");
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));

  const session = f.session();
  assert.ok(session);
  await f.open(session);
  const message = f
    .entryMessages()
    .find(({ customType }) => customType === "task-manual-review");
  assert.ok(message?.display);
  assert.match(message.content, /implementation-1\.diff/);
  assert.match(
    message.content,
    /Files to review \(relative to the project root\):\n\n- example\.ts\n- new, file\.ts\n\nUse \/task next/,
  );
  assert.doesNotMatch(message.content, /pre-existing\.ts/);
});

for (const destination of ["review", "manual-review", "commit"] as const) {
  it(`preserves caller effects when the switch to ${destination} is cancelled`, async (t) => {
    const f = fixture(t);
    await f.open(f.savedPhase("prepare"));
    initGit(f);
    f.writeGlobalConfig({
      mode: "planned",

      autoCommit: true,
    });
    await f.run("next");
    const baseline = f.state().pendingBaselineDir;
    assert.ok(baseline, f.notices.join("\n"));
    writeFileSync(f.source, "export const value = 2;\n");
    const diffPath = join(dirname(f.contextPath), "implementation-1.diff");
    if (destination !== "review") {
      await f.run("next");
      assert.equal(f.state().phase, "review", f.notices.join("\n"));
      await f.editArtifact({
        artifact: "review",
        operation: "create",
        content: "# Review\n\n## Findings\n\nNo findings.\n",
      });
    }
    if (destination === "commit") await f.run("next");
    const before = {
      file: f.session(),
      messages: f.messages.length,
      calls: f.modelCalls.length,
      switches: f.switches.length,
      dispatched: f.dispatchedCommands.length,
    };
    f.cancelNextSwitch();
    await f.run("next");
    const state = f.state();
    assert.match(f.notices.at(-1) ?? "", /Session switch was cancelled/);
    assert.equal(f.session(), before.file);
    assert.ok(
      f.messages
        .slice(before.messages)
        .every(
          (message) =>
            !message.triggerTurn && message.customType !== "task-commit",
        ),
    );
    assert.deepEqual(
      f.modelCalls
        .slice(before.calls)
        .map(({ systemPrompt }) =>
          systemPrompt.startsWith("You decide whether"),
        ),
      [true],
    );
    assert.equal(f.switches.length, before.switches);
    assert.equal(f.dispatchedCommands.length, before.dispatched);
    assert.equal(state.pendingBaselineDir, baseline);
    if (destination === "review") {
      assert.equal(state.phase, "implement");
      assert.equal(state.reviewPending, undefined);
      assert.equal(state.reviewRound, undefined);
      assert.equal(existsSync(diffPath), false);
      assert.equal(state.sessions?.review, undefined);
      assert.equal(
        readdirSync(join(dirname(f.statePath), "sessions")).length,
        2,
      );
    } else {
      assert.match(readFileSync(diffPath, "utf8"), /\+export const value = 2;/);
      assert.equal(state.phase, "manual-review");
      assert.deepEqual(state.completedSteps, [1]);
      const sessions = state.sessions?.manualReview as Record<string, string[]>;
      assert.ok(existsSync(sessions["1"][0]));
      assert.equal(state.sessions?.commit, undefined);
      assert.equal(state.commitReady, false);
      assert.ok(
        existsSync(join(dirname(f.contextPath), "review-1-round-0.md")),
      );
    }
  });
}

it("explains failed and interrupted transition checks without advancing", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("roadmap"));
  writeFileSync(
    join(dirname(f.statePath), "config.json"),
    JSON.stringify({
      backgroundModels: {
        transitionCheck: { provider: "fixture", model: "transition" },
      },
    }),
  );

  f.setTransitionFailure({
    stopReason: "error",
    errorMessage: "HTTP 429\nRate limit exceeded",
  });
  await f.run("next");
  assert.match(
    f.notices.at(-1) ?? "",
    /Background request failed\. The phase is unchanged\.\nCheck: transitionCheck\nModel: fixture\/transition\nDetails: HTTP 429 Rate limit exceeded\n\n\/task next — retry the check$/,
  );

  f.setTransitionFailure({ stopReason: "aborted" });
  await f.run('accept "Use CSV"');
  assert.match(
    f.notices.at(-1) ?? "",
    /Background request was interrupted[\s\S]*Details: No error details were returned\.\n\n\/task next +— [^\n]+\n\/task accept \[NOTE\] — retry approval with your original note$/,
  );
  assert.equal(f.state().phase, "roadmap");
});

it("shows unresolved questions as soon as an assistant turn settles", async (t) => {
  const f = fixture(t);
  const roadmap = f.savedPhase("roadmap");
  await f.open(roadmap);
  f.setUiMode("rpc");
  f.setTransition(["Which export format should be used?"]);
  f.saveAssistantSummary("Which export format should be used?");

  await f.settle();

  assert.match(
    f.notices.at(-1) ?? "",
    /Open questions:\n- Which export format should be used\?\n\nAnswer these questions in the discussion before advancing\.$/,
  );
  for (const command of ["next", "accept"]) {
    await f.run(command);
    assert.match(f.notices.at(-1) ?? "", /Open questions:/);
    assert.doesNotMatch(f.notices.at(-1) ?? "", /\/task (next|accept)/);
  }
  assert.equal(f.state().phase, "roadmap");
});

it("introduces a draft roadmap without reporting a failed transition", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("roadmap"));
  f.setUiMode("tui");
  f.saveAssistantSummary("I propose starting with export validation.");
  f.setTransition([], "Start with export validation.");

  await f.settle();
  assert.match(
    f.notices.at(-1) ?? "",
    /^A draft roadmap is ready[^\n]*\nStart with export validation\.\n\n\/task next +— [^\n]+\n\/task accept — approve the roadmap and start preparing the first step$/,
  );
  assert.deepEqual(f.dispatchedCommands, []);

  await f.run("next");
  assert.match(
    f.notices.at(-1) ?? "",
    /^The phase is unchanged\.[^\n]*\n[\s\S]*\n\/task next +— [^\n]+\n\/task accept —/,
  );
  assert.equal(f.state().phase, "roadmap");
});

it("keeps guided review open until explicit advancement and waits after repairs", async (t) => {
  const f = fixture(t);
  f.setUiMode("tui");
  const git = initGit(f);
  f.setFinalizedRoadmap(
    roadmap.replace("1. ", "1. [guided] ") +
      "2. [guided] **Add coverage** — Test the example.\n",
  );
  await f.open(f.savedPhase("roadmap"));
  const artifacts = dirname(f.contextPath);
  rmSync(join(artifacts, "step-1.md"));
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  const implementation = f.session();
  const baseline = f.state().pendingBaselineDir!;
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.ok(existsSync(join(baseline, "manifest.json")));
  assert.ok(f.activeTools().includes("write"));
  assert.equal(f.state().sessions?.prepare, undefined);
  assert.match(
    f.widgetText(),
    /Waiting for your input\. Tell Pi what to change/,
  );
  assert.equal(f.messages.length, 1);
  assert.equal(f.messages[0].triggerTurn, false);
  assert.match(f.messages[0].content, /context\.md.*roadmap\.md/);
  assert.match(
    f.prompt().text,
    /explicit edit instruction in the current agent run/,
  );
  assert.equal(existsSync(join(artifacts, "step-1.md")), false);
  assert.ok(
    !f.modelCalls.some(({ systemPrompt }) =>
      systemPrompt.includes("complete agreed implementation"),
    ),
  );

  const beforeTurns = f.modelCalls.length;
  f.setUiMode("rpc");
  for (const value of [2, 3]) {
    f.saveUserMessage(`Set the value to ${value}.`);
    writeFileSync(f.source, `export const value = ${value};\n`);
    f.saveAssistantSummary(`Set the value to ${value}.`);
    await f.settle();
  }
  assert.equal(f.session(), implementation);
  assert.equal(f.modelCalls.length, beforeTurns);
  assert.deepEqual(f.dispatchedCommands, []);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const reviewPrompt = f.messages.at(-1)?.content ?? "";
  assert.match(reviewPrompt, /roadmap\.md.*approved scope/);
  assert.doesNotMatch(reviewPrompt, /Read the approved design/);
  assert.match(
    readFileSync(join(artifacts, "implementation-1.diff"), "utf8"),
    /-export const value = 1;\n\+export const value = 3;/,
  );
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\n### [P2] Incorrect value\nStatus: open\n",
  });
  const reviewSession = f.session();
  await f.settle();
  assert.equal(f.state().phase, "review");
  assert.equal(f.session(), reviewSession);
  assert.deepEqual(f.dispatchedCommands, []);
  await f.editArtifact({
    artifact: "review",
    operation: "replace",
    content:
      "# Review\n\n### [P2] Incorrect value\nStatus: open\nAgreed fix: use 4.\n\n### [P2] Rejected finding\nStatus: dismissed\n",
  });
  await f.settle();
  assert.equal(f.session(), reviewSession);
  await f.run("next");
  assert.equal(f.session(), implementation);
  assert.equal(f.state().pendingBaselineDir, baseline);
  const repair = f.messages.at(-1)!;
  assert.equal(repair.triggerTurn, true);
  assert.ok(f.prompt(repair).tools.includes("write"));
  assert.match(
    f.prompt(repair).text,
    /Do not act on resolved or dismissed findings/,
  );
  await f.settle();
  assert.equal(f.session(), implementation);
  assert.deepEqual(f.dispatchedCommands, []);
  f.compactBranch();
  assert.match(
    f.prompt().text,
    /review-1-round-0\.md.*No findings authorize edits/,
  );
  assert.doesNotMatch(f.prompt().text, /fix findings marked/);
  await f.settle(true);
  const beforeResume = f.messages.length;
  await f.run("resume");
  assert.equal(f.messages.length, beforeResume);
  assert.equal(f.state().interruptedSession, undefined);

  writeFileSync(f.source, "export const value = 4;\n");
  await f.run("next");
  assert.match(
    f.messages.at(-1)?.content ?? "",
    /focused follow-up.*roadmap\.md/,
  );
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\nNo findings.\n",
  });
  await f.settle();
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.equal(f.state().sessions?.manualReview, undefined);
  git("add", "example.ts");
  git("commit", "-qm", "Finish the guided step");
  f.cancelNextSwitch();
  await f.run("accept");
  assert.equal(f.state().phase, "commit");
  assert.ok(existsSync(baseline));
  await f.run("accept");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.state().currentStep, 2);
  assert.deepEqual(f.state().completedSteps, [1]);
  assert.notEqual(f.state().pendingBaselineDir, baseline);
  assert.equal(existsSync(baseline), false);
  assert.equal(f.messages.at(-1)?.triggerTurn, false);
  assert.equal(f.state().sessions?.prepare, undefined);
});

it("shows contextual mode help without editing state, artifacts, or sessions or calling a model", async (t) => {
  const f = fixture(t);
  const help = async (command = "mode") => {
    const path = join(dirname(f.contextPath), "roadmap.md");
    const files = [f.statePath, path, f.session()].filter((file) =>
      existsSync(file),
    );
    const before = files.map((file) => readFileSync(file, "utf8"));
    const session = f.session();
    await f.run(command);
    assert.deepEqual(
      files.map((file) => readFileSync(file, "utf8")),
      before,
    );
    assert.equal(f.session(), session);
    assert.deepEqual(f.messages, []);
    assert.deepEqual(f.modelCalls, []);
    return f.notices.at(-1) ?? "";
  };
  await f.run("mode");
  assert.match(f.notices.at(-1) ?? "", /No task is attached/);
  f.setUiMode("tui");
  await f.open(f.savedPhase("research"));
  assert.match(
    await help(),
    /Research[\s\S]*No active roadmap step[\s\S]*New steps use Planned/,
  );
  assert.doesNotMatch(f.widgetText(), /step:|default:/);
  await f.open(f.savedPhase("roadmap"));
  const path = join(dirname(f.contextPath), "roadmap.md");
  rmSync(path);
  assert.match(await help(), /Roadmap[\s\S]*Save a numbered roadmap draft/);
  f.writeArtifact("roadmap.md", roadmap + "2. [guided] Second step.\n");
  assert.match(
    await help(),
    /Draft step 1 · Roadmap · Planned[\s\S]*\/task mode guided[\s\S]*\/task mode planned 2/,
  );
  await f.open(f.savedPhase("prepare"));
  assert.match(
    await help(),
    /Step 1 · Preparation · Planned[\s\S]*Preparation will be skipped[\s\S]*\/task mode guided/,
  );
  assert.match(f.widgetText(), /\[step: planned, auto-commit:/);
  assert.match(await help("mode planned"), /already planned/);
  assert.match(await help("mode invalid"), /Unsupported step mode/);
  assert.match(await help("mode guided 7"), /Step 7 is not present/);
  await f.open(
    f.savedPhase("implement", {
      pendingBaselineDir: join(dirname(f.statePath), "baselines", "test"),
    }),
  );
  f.setBusy("tui");
  assert.match(
    await help(),
    /Implementation · Planned[\s\S]*requires idle Pi[\s\S]*press Esc[\s\S]*\/task mode guided/,
  );
  assert.match(await help("mode guided"), /requires idle Pi/);
  f.setIdle();
  assert.match(
    await help(),
    /Implementation · Planned[\s\S]*session will be preserved[\s\S]*Automatic progression will be disabled/,
  );
  await f.run("mode guided");
  assert.match(f.widgetText(), /\[step: guided, auto-commit:/);
  assert.match(
    await help(),
    /Implementation · Guided[\s\S]*return to Preparation[\s\S]*\/task mode planned/,
  );
  await f.open(f.savedPhase("review"));
  const review = await help();
  assert.match(review, /Review · Planned[\s\S]*press Esc[\s\S]*Manual Review/);
  assert.ok(review.endsWith(await help("mode guided")));
  await f.open(f.savedPhase("review", { stepModes: { 1: "guided" } }));
  assert.match(
    await help(),
    /Review · Guided[\s\S]*If Review finds issues[\s\S]*Implementation[\s\S]*If Review succeeds[\s\S]*Commit/,
  );
  await f.open(f.savedPhase("manual-review"));
  assert.match(
    await help(),
    /Manual Review · Planned[\s\S]*return to Implementation[\s\S]*new Review/,
  );
  await f.open(
    f.savedPhase("commit", { stepModes: { 1: "planned", 2: "guided" } }),
  );
  f.writeArtifact("roadmap.md", roadmap + "2. [guided] Second step.\n");
  assert.match(
    await help(),
    /Commit · Planned[\s\S]*can no longer change[\s\S]*\/task mode planned 2/,
  );
  await f.run("mode planned 2");
  assert.deepEqual(f.state().stepModes, { 1: "planned", 2: "planned" });
  assert.equal(f.state().phase, "commit");
  await f.open(
    f.savedPhase("commit", { currentStep: 2, completedSteps: [1, 2] }),
  );
  assert.doesNotMatch(await help(), /unstarted steps/);
  assert.match(
    await help("mode guided 1"),
    /Completed steps cannot change mode/,
  );
  await f.open(f.savedPhase("complete", { completedSteps: [1] }));
  assert.match(
    await help(),
    /Complete[\s\S]*Completed steps cannot change mode/,
  );
});

it("migrates a legacy task default and tagged modes once when reopening", async (t) => {
  const f = fixture(t);
  f.setUiMode("tui");
  const session = f.savedPhase("implement", {
    stepModes: undefined,
    currentStep: 1,
    completedSteps: [],
  });
  writeFileSync(
    join(dirname(f.statePath), "config.json"),
    JSON.stringify({ mode: "guided" }),
  );
  await f.open(session);
  assert.deepEqual(f.state().stepModes, { "1": "guided" });
  const first = readFileSync(f.statePath, "utf8");
  await f.open(session);
  assert.equal(readFileSync(f.statePath, "utf8"), first);
  await f.run("mode guided");
  assert.match(f.notices.at(-1)!, /already guided/);
});

it("uses the fixed default and independent mode tags in one roadmap", async (t) => {
  const f = fixture(t);
  const planning = f.savedPhase("roadmap");
  const path = join(dirname(f.contextPath), "roadmap.md");
  f.writeGlobalConfig({ mode: "guided" });
  const scopedConfig = join(dirname(f.statePath), "config.json");
  writeFileSync(scopedConfig, JSON.stringify({ mode: "guided" }));
  f.writeArtifact(
    "roadmap.md",
    roadmap +
      "2. **Second** — More work.\n   Keep its existing scope.\n3. [planned] **Third** — Final checks.\n",
  );
  await f.open(planning);
  await f.run("mode guided 2");
  assert.equal(f.state().phase, "roadmap");
  assert.equal(f.session(), planning);
  assert.equal(f.messages.length, 0);
  const agreed = readFileSync(path, "utf8");
  assert.match(
    agreed,
    /^2\. \[guided\] \*\*Second\*\* — More work\.\n   Keep its existing scope\./m,
  );
  f.setFinalizedRoadmap(agreed);
  await f.run("next");
  assert.equal(f.state().phase, "prepare");
  assert.deepEqual(f.state().stepModes, {
    "1": "planned",
    "2": "guided",
    "3": "planned",
  });
  writeFileSync(scopedConfig, JSON.stringify({ mode: "planned" }));
  await f.run("next");
  const baseline = f.state().pendingBaselineDir;
  assert.ok(baseline);
  await f.run("next");
  await saveCheckpointReport(f, "No findings.\n");
  await f.settle();
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  await f.settle();
  assert.equal(f.state().phase, "manual-review");
  await f.run("accept");
  assert.equal(f.state().phase, "commit");
  await f.run("accept");
  assert.equal(f.state().phase, "implement");
  assert.equal(f.state().currentStep, 2);
  assert.deepEqual(f.state().stepModes, {
    "1": "planned",
    "2": "guided",
    "3": "planned",
  });
  assert.equal(f.messages.at(-1)?.triggerTurn, false);
  assert.notEqual(f.state().pendingBaselineDir, baseline);
  assert.equal(readFileSync(path, "utf8"), agreed);
  await f.run("next");
  await saveCheckpointReport(f, "No findings.\n");
  await f.settle();
  assert.equal(f.state().phase, "review");
  await f.run("next");
  assert.equal(f.state().phase, "commit");
  await f.run("accept");
  assert.equal(f.state().phase, "prepare");
  assert.equal(f.state().currentStep, 3);
  assert.deepEqual(f.state().stepModes, {
    "1": "planned",
    "2": "guided",
    "3": "planned",
  });
  assert.deepEqual(f.state().completedSteps, [1, 2]);
});

it("hands a partial step back and forth without rewriting scope, baseline, or Implementation history", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  const implementation = f.session();
  const baseline = f.state().pendingBaselineDir;
  assert.ok(baseline);
  const artifacts = dirname(f.contextPath);
  const scope = readFileSync(join(artifacts, "roadmap.md"), "utf8");
  const work = "export const value = 19;\n";
  writeFileSync(f.source, work);
  f.saveUserMessage("Preserve all existing exports.");
  f.setBusy();
  await f.run("mode guided");
  assert.match(f.notices.at(-1) ?? "", /press Esc/);
  assert.equal(f.state().stepModes?.["1"], "planned");
  f.setIdle();
  await f.settle(true);
  const before = f.messages.length;
  await f.run("mode guided");
  assert.equal(f.session(), implementation);
  assert.equal(f.messages.length, before);
  assert.equal(f.state().interruptedSession, undefined);
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.equal(f.state().stepModes?.["1"], "guided");
  f.prompt({
    customType: "external",
    content: "Edit the example",
    display: false,
  });
  assert.ok(f.checkWrite()?.block);
  assert.match(
    f.prompt().text,
    /explicit edit instruction in the current agent run/,
  );
  await f.open(implementation);
  assert.equal(f.state().stepModes?.["1"], "guided");
  await f.run("mode planned");
  assert.equal(f.state().phase, "prepare");
  assert.match(f.messages.at(-1)?.content ?? "", /partly implemented/);
  assert.ok(f.checkWrite()?.block);
  assert.equal(f.state().pendingBaselineDir, baseline);
  await f.settle();
  assert.equal(f.state().phase, "prepare");
  await f.run("accept");
  assert.equal(f.session(), implementation);
  assert.match(f.messages.at(-1)?.content ?? "", /newly approved design/);
  assert.equal(f.messages.at(-1)?.triggerTurn, true);
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.equal(readFileSync(f.source, "utf8"), work);
  assert.equal(readFileSync(join(artifacts, "roadmap.md"), "utf8"), scope);
  assert.match(
    readFileSync(implementation, "utf8"),
    /Preserve all existing exports/,
  );
  await f.run("mode guided");
  await f.run("next");
  assert.equal(f.state().phase, "review");
  await f.run("mode planned");
  assert.match(
    f.notices.at(-1) ?? "",
    /Cannot switch Step 1 to planned during Review/,
  );
  assert.match(
    readFileSync(join(artifacts, "implementation-1.diff"), "utf8"),
    /-export const value = 1;\n\+export const value = 19;/,
  );
});

it("returns from Manual Review to guided work and requires a new full Review", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  const baseline = f.state().pendingBaselineDir;
  const implementation = f.session();
  writeFileSync(f.source, "export const value = 3;\n");
  await f.run("next");
  await saveCheckpointReport(f, "No findings.\n");
  await f.settle();
  assert.equal(f.state().phase, "manual-review");
  const manual = f.session();
  f.saveUserMessage("The fallback should still return the old default.");
  await f.run("mode guided");
  assert.equal(f.session(), implementation);
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.deepEqual(f.state().completedSteps, []);
  assert.ok(existsSync(manual));
  assert.match(
    f.messages.at(-1)?.content ?? "",
    /The fallback should still return the old default/,
  );
  assert.equal(f.messages.at(-1)?.triggerTurn, false);
  assert.ok(existsSync(join(dirname(f.contextPath), "review-1-round-0.md")));
  await f.run("next");
  assert.equal(f.state().phase, "implement");
  assert.match(f.notices.at(-1) ?? "", /unchanged since Manual Review/);
  writeFileSync(f.source, "export const value = 4;\n");
  await f.run("next");
  assert.equal(f.state().phase, "review");
  assert.equal(f.state().reviewRound, 1);
  assert.equal(f.state().reviewFocused, false);
  assert.match(
    readFileSync(join(dirname(f.contextPath), "implementation-1.diff"), "utf8"),
    /-export const value = 1;\n\+export const value = 4;/,
  );
  await saveCheckpointReport(f, "No findings.\n");
  await f.settle();
  assert.equal(f.state().phase, "review");
  await f.run("next");
  assert.equal(f.state().phase, "commit");
  assert.equal(f.state().pendingBaselineDir, baseline);
});

it("discards automatic advancement when cancellation and takeover win before dispatch", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  await f.run("next");
  const implementation = f.session();
  f.deferAutomaticCommand(async () => {
    await f.settle(true);
    await f.run("mode guided");
  });
  await f.settle();
  assert.equal(f.session(), implementation);
  assert.equal(f.state().phase, "implement");
  assert.equal(f.state().stepModes?.["1"], "guided");
  assert.equal(f.state().reviewRound, undefined);
});

it("pauses automatic repairs and does not accept a report written during an interrupted Review", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  await f.run("next");
  const implementation = f.session();
  writeFileSync(f.source, "export const value = 5;\n");
  await f.run("next");
  const review = f.session();
  await saveCheckpointReport(f, "No findings.\n");
  await f.settle(true);
  assert.equal(f.state().reviewPending, true);
  await f.run("next");
  assert.match(f.notices.at(-1) ?? "", /Review was interrupted/);
  assert.equal(f.session(), review);
  await f.run("resume");
  assert.equal(f.messages.at(-1)?.triggerTurn, true);
  f.prompt(f.messages.at(-1)!);
  await saveCheckpointReport(
    f,
    "### [P2] Fix regression\nStatus: open\n",
    "replace",
  );
  await f.settle();
  assert.equal(f.session(), implementation);
  assert.equal(f.messages.at(-1)?.triggerTurn, true);
  await f.settle(true);
  assert.equal(f.state().phase, "implement");
  assert.equal(f.state().interruptedSession, implementation);
  await f.run("mode guided");
  assert.equal(f.session(), implementation);
  assert.match(f.prompt().text, /No findings authorize edits/);
});

it("switches step 2 from Preparation to guided without approving its draft", async (t) => {
  const f = fixture(t);
  const preparation = f.savedPhase("prepare", {
    currentStep: 2,
    completedSteps: [1],
  });
  f.writeArtifact(
    "roadmap.md",
    roadmap + "2. **Continue work** — Make a second change.\n",
  );
  const draft = join(dirname(f.contextPath), "step-2.md");
  writeFileSync(draft, "# Draft\nAn unapproved alternative.\n");
  await f.open(preparation);
  f.setUiMode("tui");

  assert.equal(f.state().phase, "prepare");
  assert.equal(f.session(), preparation);
  assert.ok(f.checkWrite()?.block);

  const calls = f.modelCalls.length;
  f.setTransition(["An unresolved design question"]);
  await f.run("mode guided");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.state().currentStep, 2);
  assert.deepEqual(f.state().completedSteps, [1]);
  assert.equal(f.state().sessions?.prepare?.["2"], preparation);
  assert.equal(f.modelCalls.length, calls);
  assert.equal(
    readFileSync(draft, "utf8"),
    "# Draft\nAn unapproved alternative.\n",
  );
  assert.equal(f.messages.at(-1)?.triggerTurn, false);
  assert.doesNotMatch(f.prompt().text, /approved design/);
  await f.open(preparation);
  assert.ok(f.checkWrite()?.block);
});

it("applies a guided replan back to the same implementation session and baseline without a turn", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("roadmap"));
  await f.run("mode guided 1");
  f.setFinalizedRoadmap(
    roadmap.replace("1. ", "1. [guided] ") +
      "2. [guided] **Check output** — Inspect the example.\n",
  );
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  const { pendingBaselineDir } = f.state();
  const implementation = f.session();
  const work = "export const value = 2;\n";
  writeFileSync(f.source, work);
  await f.run("replan Revise the current step");
  const revised =
    "1. [guided] **Revise value** — Update the example differently.\n2. **Follow up** — Add checks.\n3. [guided] **Walk through results** — Inspect manually.\n4. [guided] **Check output** — Inspect the example.\n";
  const editDraft = (content: string) =>
    f.editArtifact({
      artifact: "custom",
      filename: f.state().replan!.draftName,
      operation: "replace",
      content,
    });
  await f.run("mode");
  assert.match(
    f.notices.at(-1) ?? "",
    /Replan · Guided[\s\S]*\/task replan cancel[\s\S]*\/task mode planned/,
  );
  await editDraft(revised.replace("4. [guided]", "4. [planned]"));
  await f.run("accept");
  assert.equal(f.state().phase, "replan");
  assert.match(
    f.notices.at(-1) ?? "",
    /cannot change the mode of retained Step 2/,
  );
  await editDraft(revised);
  await f.run("accept");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.session(), implementation);
  assert.equal(f.state().pendingBaselineDir, pendingBaselineDir);
  assert.equal(f.state().reviewNeedsFull, true);
  assert.equal(f.state().replan, undefined);
  assert.deepEqual(f.state().stepModes, {
    1: "guided",
    2: "planned",
    3: "guided",
    4: "guided",
  });
  assert.equal(f.messages.at(-1)?.triggerTurn, false);
  assert.equal(readFileSync(f.source, "utf8"), work);
  assert.equal(
    readFileSync(join(dirname(f.contextPath), "roadmap.md"), "utf8"),
    revised,
  );
});

it("keeps planned implementation paused through discussion and resumes explicitly", async (t) => {
  const f = fixture(t);
  const prepare = f.savedPhase("prepare");
  await f.open(prepare);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  f.setUiMode("rpc");
  const implementation = f.session();
  await f.settle(true);
  assert.equal(f.state().interruptedSession, implementation);

  const messages = f.messages.length;
  await f.open(prepare);
  await f.run(id);
  assert.equal(f.session(), implementation);
  assert.equal(
    f.messages.length,
    messages,
    "opening the task must not start work",
  );
  assert.equal(f.state().interruptedSession, implementation);
  assert.match(f.prompt().text, /Discuss the user's questions/);
  f.saveUserMessage("CLARIFICATION: Keep the existing export.");
  f.saveAssistantSummary("Understood. The existing export stays.");
  const checks = f.modelCalls.length;
  await f.settle();
  await f.settle();
  assert.equal(f.state().phase, "implement");
  assert.equal(f.state().interruptedSession, implementation);
  assert.deepEqual(f.dispatchedCommands, []);
  assert.equal(
    f.modelCalls.length,
    checks,
    "discussion does not check for transitions",
  );

  f.setMessageObserver(async (message) => {
    if (message.session !== implementation || !message.triggerTurn) return;
    assert.equal(f.state().phase, "implement");
    assert.doesNotMatch(f.prompt(message).text, /Discuss the user's questions/);
    assert.equal(f.state().interruptedSession, undefined);
    writeFileSync(f.source, "export const value = 2;\n");
    f.saveAssistantSummary(
      "Implementation complete; the export remains in place.",
    );
    await f.settle();
  });
  await f.run("resume");
  assert.equal(f.messages[messages]?.session, implementation);
  assert.equal(f.messages[messages]?.triggerTurn, true);
  assert.ok(
    f.modelCalls
      .slice(checks)
      .some(({ input }) => input.includes("CLARIFICATION")),
  );
  assert.deepEqual(f.dispatchedCommands, ["/task next"]);
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
});

it("pauses planned implementation for a pending proposal until explicitly accepted", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  writeFileSync(
    join(dirname(f.statePath), "config.json"),
    JSON.stringify({ mode: "planned" }),
  );
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  f.setUiMode("tui");
  writeFileSync(f.source, "export const value = 2;\n");
  f.saveAssistantSummary("I propose keeping the current value.");
  f.setTransition([], "Keep the current value");

  await f.settle();
  assert.match(
    f.notices.at(-1) ?? "",
    /^A proposal is ready for discussion:\nKeep the current value\n\n\/task next +— [^\n]+\n\/task accept — approve the proposal and continue$/,
  );
  assert.deepEqual(f.dispatchedCommands, []);
  await f.run("next");
  assert.match(f.notices.at(-1) ?? "", /still needs approval/);
  assert.equal(f.state().phase, "implement");

  await f.run("accept");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
});

for (const command of ["next", "accept"] as const) {
  it(`keeps planned Review in discussion until explicit /task ${command}`, async (t) => {
    const f = fixture(t);
    await f.open(f.savedPhase("prepare"));
    writeFileSync(
      join(dirname(f.statePath), "config.json"),
      JSON.stringify({ mode: "planned" }),
    );
    await f.run("next");
    writeFileSync(f.source, "export const value = 2;\n");
    await f.run("next");
    assert.equal(f.state().phase, "review");
    f.setUiMode("tui");
    await f.editArtifact({
      artifact: "review",
      operation: "create",
      content:
        "### [Important] First\nStatus: open\n\n### [Minor] Second\nStatus: open\n",
    });
    const review = f.switches.at(-1)!;
    f.saveAssistantSummary("Both findings remain open pending agreement.");
    f.setTransition([], "Fix both findings.");
    await f.settle();
    assert.deepEqual(f.dispatchedCommands, ["/task next"]);
    assert.equal(f.state().phase, "review");
    assert.equal(f.state().reviewDiscussionPaused, true);
    assert.equal(f.state().reviewPaused, undefined);
    assert.match(f.notices.at(-1) ?? "", /still needs approval/);

    await f.open(review);
    f.saveAssistantSummary(
      "Here is a more detailed explanation of each finding.",
    );
    f.setTransition([]);
    await f.settle();
    assert.deepEqual(f.dispatchedCommands, ["/task next"]);
    assert.equal(f.state().phase, "review");
    assert.equal(f.state().reviewDiscussionPaused, true);
    assert.equal(f.state().reviewRepairReturns ?? 0, 0);
    assert.equal(f.switches.at(-1), review);

    if (command === "accept") f.setTransition([], "Fix both findings.");
    await f.run(command);
    assert.equal(f.state().phase, "implement", f.notices.join("\n"));
    assert.equal(f.state().reviewDiscussionPaused, undefined);
    assert.equal(f.state().reviewRepairReturns, 1);
  });
}

it("routes background Research checks and handoff requests independently", async (t) => {
  const f = fixture(t);
  const model = (id: string) => ({ provider: "fixture", model: id });
  const modelIds = () =>
    f.modelCalls.map(({ model }) => (model as { id?: string }).id);
  const research = f.savedPhase("research");
  f.writeGlobalConfig({
    backgroundModels: {
      openQuestionsCheck: model("global-questions"),
      transitionCheck: model("global-transition"),
      decisionExtraction: model("global-decisions"),
    },
  });
  writeFileSync(
    join(dirname(dirname(f.statePath)), "config.json"),
    JSON.stringify({
      backgroundModels: {
        openQuestionsCheck: model("project-questions"),
        decisionExtraction: model("project-decisions"),
      },
    }),
  );
  writeFileSync(
    join(dirname(f.statePath), "config.json"),
    JSON.stringify({
      backgroundModels: { transitionCheck: null },
    }),
  );
  await f.open(research);
  f.setUiMode("rpc");
  f.setTransition(["Which export format?"]);
  f.saveAssistantSummary("Which export format?");
  await f.settle();
  await f.run("next");
  assert.deepEqual(modelIds(), ["project-questions", undefined]);
  assert.equal(f.state().phase, "research");

  f.setTransition([]);
  await f.run("next");
  assert.deepEqual(modelIds().slice(2), [
    undefined,
    "project-decisions",
    "project-decisions",
  ]);
  assert.equal(f.state().phase, "roadmap", f.notices.join("\n"));
  assert.match(readFileSync(f.contextPath, "utf8"), /Use CSV for exports/);
  await f.run("next");
  assert.deepEqual(modelIds().slice(5), [undefined, "project-decisions"]);
  assert.equal(f.state().phase, "prepare", f.notices.join("\n"));
});

it("uses shared defaults for partial background and Commit model overrides", async (t) => {
  const f = fixture(t);
  f.writeGlobalConfig({
    provider: "fixture",
    model: "commit",
    thinkingLevel: "high",
    backgroundModels: {
      transitionCheck: { model: "transition" },
      commitMessage: {},
    },
  });
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  await f.run("next");
  writeFileSync(f.source, "export const value = 6;\n");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.equal(f.state().commitReady, true, f.notices.join("\n"));
  const id = ({ model }: (typeof f.modelCalls)[number]) =>
    (model as { id?: string }).id;
  assert.equal(id(f.modelCalls[0]), "transition");
  assert.deepEqual(f.modelCalls[0].options, {
    cacheRetention: "none",
    sessionId: (f.modelCalls[0].options as { sessionId: string }).sessionId,
    reasoningEffort: "high",
  });
  assert.equal(id(f.modelCalls[1]), undefined);
  assert.ok(f.modelCalls.every((call) => id(call) !== "commit"));
  assert.deepEqual(f.selectedModels, ["commit"]);
  assert.deepEqual(f.selectedThinkingLevels, ["high"]);
  assert.equal(f.commitTurns.length, 1);
});

it("applies a partial phase override but leaves null and missing entries alone", async (t) => {
  const f = fixture(t);
  f.writeGlobalConfig({
    provider: "fixture",
    model: "default-model",
    phaseModels: { roadmap: { model: "roadmap-model" }, prepare: null },
  });
  await f.open(f.savedPhase("research"));
  await f.open(f.savedPhase("roadmap"));
  await f.open(f.savedPhase("prepare"));
  assert.deepEqual(f.selectedModels, ["roadmap-model"]);
  assert.deepEqual(f.selectedThinkingLevels, ["medium"]);
});

it("shows effective background models and rejects unusable overrides", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("roadmap"));
  const missing = { provider: "unknown-provider", model: "missing" };
  f.writeGlobalConfig({ backgroundModels: { transitionCheck: missing } });
  await f.run("config");
  assert.match(f.notices.at(-1) ?? "", /"backgroundModels"/);
  assert.match(f.notices.at(-1) ?? "", /"unknown-provider"/);

  await f.run("next");
  assert.match(
    f.notices.at(-1) ?? "",
    /backgroundModels\.transitionCheck: model not found/,
  );
  assert.equal(f.state().phase, "roadmap");
  assert.deepEqual(f.modelCalls, []);

  const taskConfig = join(dirname(f.statePath), "config.json");
  writeFileSync(
    taskConfig,
    JSON.stringify({
      backgroundModels: { commitMessage: { provider: "" } },
    }),
  );
  await f.run("next");
  assert.match(
    f.notices.at(-1) ?? "",
    /backgroundModels\.commitMessage\.provider must be a nonempty string/,
  );
  assert.equal(f.state().phase, "roadmap");

  writeFileSync(
    taskConfig,
    JSON.stringify({
      backgroundModels: {
        commitMessage: {
          provider: "fixture",
          model: "commit",
          thinkingLevel: "invalid",
        },
      },
    }),
  );
  await f.run("config");
  assert.match(
    f.notices.at(-1) ?? "",
    /Invalid backgroundModels\.commitMessage\.thinkingLevel/,
  );
});

const keepReviewPaused = undefined;
const repairReviewIssues = "Return to implementation for fixes";
const deferReviewIssue = "Defer a non-blocking issue";
const viewReviewIssues = "View open issues";

it("pauses after two repair returns and requires an explicit decision after resume", async (t) => {
  const f = fixture(t);
  f.setUiMode("tui");
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  await f.run("next");
  const implementation = f.session();
  const artifacts = dirname(f.contextPath);
  const writeFinding = async (
    content = "### [Major] Incorrect value\nStatus: open\n",
  ) => f.editArtifact({ artifact: "review", operation: "create", content });
  for (let round = 0; round <= 2; round++) {
    const label = `1/1 · round ${round + 1} · Update value`;
    assert.ok(f.widgetText().includes(`Implementation ${label}`));
    writeFileSync(f.source, `export const value = ${round + 2};\n`);
    await f.run("next");
    const state = f.state();
    assert.equal(state.phase, "review", f.notices.join("\n"));
    assert.equal(state.reviewRound, round);
    assert.ok(f.widgetText().includes(`Review ${label}`));
    const kickoff = f.messages.at(-1)!.content;
    if (!round) {
      assert.match(kickoff, /full step diff/);
      assert.doesNotMatch(kickoff, /preceding report|changes\.diff/);
    } else {
      assert.match(kickoff, new RegExp(`review-1-round-${round - 1}\\.md`));
      assert.match(kickoff, /focused follow-up.*acceptance checks/);
      const delta = readFileSync(
        join(state.pendingBaselineDir!, state.reviewSnapshot!, "changes.diff"),
        "utf8",
      );
      assert.ok(delta.includes(`-export const value = ${round + 1};`));
      assert.ok(delta.includes(`+export const value = ${round + 2};`));
      assert.match(
        readFileSync(join(artifacts, "implementation-1.diff"), "utf8"),
        /-export const value = 1;/,
      );
    }
    await writeFinding();
    if (round === 2) {
      f.setUiMode("rpc");
      f.checkpointAnswers.push(() => {
        assert.equal(f.state().reviewPaused, true);
        assert.equal(f.state().reviewRepairReturns, 2);
        return undefined;
      });
    }
    await f.run("next");
  }
  assert.equal(
    f.checkpointPrompts[0].title,
    "Review paused — step 1\n\nAutomated review: 1 open issue.\n\nThe step has already been sent back for fixes 2 times. Another round needs your approval.\n\nChoose what to do next:",
  );
  assert.equal(f.state().reviewPaused, true);
  assert.equal(f.state().reviewRepairReturns, 2);
  const review = f.session();
  await f.open(implementation);
  const messages = f.messages.length;
  f.setUiMode("tui");
  await f.run("resume");
  assert.equal(f.session(), review);
  assert.match(f.widgetText(), /Review 1\/1 · round 3 · Update value/);
  f.setUiMode("rpc");
  assert.equal(
    f.messages.length,
    messages,
    "resume must not restart a paused run",
  );
  f.writeGlobalConfig({ reviewCyclesBeforePause: 20 });
  await f.run("accept");
  assert.equal(f.checkpointPrompts.length, 1);
  assert.equal(f.state().reviewPaused, true);
  assert.equal(f.session(), review);
  f.cancelNextSwitch();
  f.checkpointAnswers.push(repairReviewIssues, repairReviewIssues);
  await f.run("next");
  assert.equal(f.state().reviewPaused, true);
  assert.equal(f.state().reviewRepairReturns, 2);
  assert.equal(f.session(), review);
  await f.run("next");
  assert.equal(f.session(), implementation);
  assert.equal(f.state().reviewRepairReturns, 3);
  assert.equal(f.state().reviewPaused, undefined);
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  const state = f.state();
  const delta = readFileSync(
    join(state.pendingBaselineDir!, state.reviewSnapshot!, "changes.diff"),
    "utf8",
  );
  assert.match(delta, /-export const value = 4;/);
  assert.match(delta, /\+export const value = 1;/);
  assert.equal(
    readFileSync(join(artifacts, "implementation-1.diff"), "utf8"),
    "",
  );
  await writeFinding("No findings.\n");
  await f.run("next");
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  assert.equal(f.state().reviewRound, 3);
});

it("uses scoped checkpoint limits and defers only explicitly selected nonblocking findings", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  f.writeGlobalConfig({
    mode: "planned",

    reviewCyclesBeforePause: 3,
  });
  writeFileSync(
    join(dirname(dirname(f.statePath)), "config.json"),
    JSON.stringify({ reviewCyclesBeforePause: 1 }),
  );
  writeFileSync(
    join(dirname(f.statePath), "config.json"),
    JSON.stringify({ reviewCyclesBeforePause: 0 }),
  );
  await f.run("next");
  writeFileSync(f.source, "export const value = 2;\n");
  await f.run("next");
  const report = join(dirname(f.contextPath), "review-1-round-0.md");
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content:
      "### [Minor] First\nStatus: open\n\n### [Minor] Second\nStatus: deferred\n",
  });
  f.setUiMode("rpc");
  f.checkpointAnswers.push(() => {
    assert.equal(f.state().reviewPaused, true);
    assert.equal(f.state().reviewRepairReturns ?? 0, 0);
    return keepReviewPaused;
  });
  await f.settle();
  assert.equal(f.state().reviewPaused, true);
  assert.equal(f.checkpointPrompts.length, 1);
  const dispatched = f.dispatchedCommands.length;
  assert.ok(dispatched > 0);
  await f.settle();
  assert.equal(
    f.dispatchedCommands.length,
    dispatched,
    "planned must not advance a saved checkpoint",
  );
  const original = readFileSync(report, "utf8");
  const paused = f.state();
  f.checkpointAnswers.push(deferReviewIssue, undefined);
  await f.run("next");
  assert.deepEqual(f.checkpointPrompts.at(-1)?.options, [
    "#1 [Minor] First",
    "#2 [Minor] Second",
  ]);
  assert.deepEqual(f.state(), paused);
  assert.equal(readFileSync(report, "utf8"), original);

  f.checkpointAnswers.push(
    deferReviewIssue,
    "#1 [Minor] First",
    viewReviewIssues,
    undefined,
  );
  await f.run("next");
  assert.deepEqual(f.state(), {
    ...paused,
    reviewDeferredFindings: ["[Minor] First"],
  });
  assert.equal(
    readFileSync(report, "utf8"),
    original.replace("First\nStatus: open", "First\nStatus: deferred"),
  );
  const refreshed = f.checkpointPrompts.at(-1)?.title ?? "";
  assert.match(refreshed, /Automated review: 1 open issue\./);
  assert.equal(
    f.notices.at(-1),
    "Open findings for step 1\n\n- #1 [Minor] Second",
  );

  f.checkpointAnswers.push(deferReviewIssue, "#1 [Minor] Second");
  await f.run("next");
  assert.equal(f.state().reviewPaused, undefined);
  assert.deepEqual(f.state().reviewDeferredFindings, [
    "[Minor] First",
    "[Minor] Second",
  ]);
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
});

const minorFinding = "### [P3] Optional cleanup\nStatus: open\n";

function saveCheckpointReport(
  f: Fixture,
  content: string,
  operation: "create" | "replace" = "create",
) {
  return f.editArtifact({ artifact: "review", operation, content });
}

async function checkpointFixture(t: TestContext) {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  writeFileSync(
    join(dirname(f.statePath), "config.json"),
    JSON.stringify({
      reviewCyclesBeforePause: 0,
      mode: "planned",
    }),
  );
  await f.run("next");
  writeFileSync(f.source, "export const value = 2;\n");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.setUiMode("rpc");
  return { ...f, report: join(dirname(f.contextPath), "review-1-round-0.md") };
}

it("advances a newly clean checkpoint to mandatory Manual Review", async (t) => {
  const f = await checkpointFixture(t);
  const p2 = "### [P2] Incorrect value\nStatus: open\n";
  await saveCheckpointReport(f, p2);
  f.checkpointAnswers.push(undefined);
  await f.run("next");
  assert.equal(f.state().phase, "review");
  assert.equal(f.state().reviewPaused, true);
  assert.equal(f.state().reviewRepairReturns ?? 0, 0);
  assert.equal(readFileSync(f.report, "utf8"), p2);
  assert.ok(!f.checkpointPrompts[0].options.includes(deferReviewIssue));
  await saveCheckpointReport(f, "No findings.\n", "replace");
  await f.run("next");
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  assert.equal(f.state().reviewPaused, undefined);
  assert.equal(f.checkpointPrompts.length, 1);
});

it("ignores fenced headings and statuses when deferring a Review finding", async (t) => {
  const f = await checkpointFixture(t);
  const evidence =
    "````markdown\nStatus: resolved\n```\n### [P2] Quoted heading\nStatus: open\n````\n";
  await saveCheckpointReport(
    f,
    `### [P3] Optional cleanup\nStatus: open\n\n${evidence}`,
  );
  f.checkpointAnswers.push(deferReviewIssue, "#1 [P3] Optional cleanup");
  await f.run("next");
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  assert.match(f.checkpointPrompts[0].title, /1 open issue\./);
  assert.equal(
    readFileSync(f.report, "utf8"),
    `### [P3] Optional cleanup\nStatus: deferred\n\n${evidence}`,
  );
});

it("keeps the checkpoint action prompt bounded and shows the full open list separately", async (t) => {
  const f = await checkpointFixture(t);
  const titles = Array.from(
    { length: 30 },
    (_, index) => `[P2] Finding ${index + 1}`,
  );
  titles.push(`[P2] ${"Long title ".repeat(100).trimEnd()}`);
  const report =
    titles.map((title) => `### ${title}\nStatus: open\n\n`).join("") +
    "### [P2] Closed finding\nStatus: resolved\n";
  await saveCheckpointReport(f, report);
  f.checkpointAnswers.push(viewReviewIssues, keepReviewPaused);
  await f.run("next");
  const prompt = {
    title:
      "Review paused — step 1\n\nAutomated review: 31 open issues.\n\nThe workflow is set to pause before automatically returning this step for fixes.\n\nChoose what to do next:",
    options: [viewReviewIssues, repairReviewIssues, "Revisit the design"],
  };
  assert.deepEqual(f.checkpointPrompts, [prompt, prompt]);
  assert.equal(
    f.notices.at(-1),
    `Open findings for step 1\n\n${titles.map((title, index) => `- #${index + 1} ${title}`).join("\n")}`,
  );
  assert.equal(f.state().reviewPaused, true);
  assert.equal(readFileSync(f.report, "utf8"), report);
});

it("bounds deferral labels and maps identical previews to the exact saved titles", async (t) => {
  const f = await checkpointFixture(t);
  const prefix = `[P3] ${"Long title ".repeat(200)}`;
  const first = `${prefix}first`;
  const second = `${prefix}second`;
  const blocker = "[P2] Blocking finding";
  const report = [first, blocker, second, "[P3] Short finding"]
    .map((title) => `### ${title}\nStatus: open\n`)
    .join("\n");
  await saveCheckpointReport(f, report);
  f.checkpointAnswers.push(
    viewReviewIssues,
    deferReviewIssue,
    (options) => options[1],
    keepReviewPaused,
  );
  await f.run("next");
  const options = f.checkpointPrompts[2].options;
  assert.equal(options.length, 3);
  assert.ok(
    options.every((option) => option.length <= 56 && !option.includes("\n")),
  );
  assert.match(options[0], /^#1 \[P3\]/);
  assert.match(options[1], /^#3 \[P3\]/);
  assert.equal(options[0].slice(3), options[1].slice(3));
  assert.equal(options[2], "#4 [P3] Short finding");
  assert.ok(f.notices.at(-1)?.includes(`- #3 ${second}`));
  assert.deepEqual(f.state().reviewDeferredFindings, [second]);
  assert.equal(
    readFileSync(f.report, "utf8"),
    report.replace(
      `### ${second}\nStatus: open`,
      `### ${second}\nStatus: deferred`,
    ),
  );
});

for (const [columns, rows] of [
  [40, 24],
  [80, 24],
  [40, 20],
]) {
  it(`pages deferral choices at ${columns}×${rows} without authorizing navigation`, async (t) => {
    const f = await checkpointFixture(t);
    const stdout = {
      columns: Object.getOwnPropertyDescriptor(process.stdout, "columns"),
      rows: Object.getOwnPropertyDescriptor(process.stdout, "rows"),
    };
    for (const [key, value] of Object.entries({ columns, rows }))
      Object.defineProperty(process.stdout, key, { value, configurable: true });
    t.after(() => {
      for (const [key, descriptor] of Object.entries(stdout)) {
        if (descriptor) Object.defineProperty(process.stdout, key, descriptor);
        else Reflect.deleteProperty(process.stdout, key);
      }
    });
    f.setUiMode("tui");
    const titles = Array.from(
      { length: 10 },
      (_, index) => `[P3] ${"a".repeat(100)} ${index + 1}`,
    );
    const report = titles
      .map((title) => `### ${title}\nStatus: open\n`)
      .join("\n");
    await saveCheckpointReport(f, report);
    const pageSize = rows === 24 ? 8 : 4;
    const untouched = () => {
      assert.equal(f.state().reviewDeferredFindings, undefined);
      assert.equal(readFileSync(f.report, "utf8"), report);
    };
    f.checkpointAnswers.push(
      deferReviewIssue,
      "Next page",
      () => {
        untouched();
        return "Previous page";
      },
      () => {
        untouched();
        return undefined;
      },
    );
    await f.run("next");
    untouched();
    const initial = f.checkpointPrompts[1].options;
    const second = f.checkpointPrompts[2].options;
    assert.equal(initial.length, pageSize + 1);
    assert.equal(initial.at(-1), "Next page");
    assert.equal(second[0], "Previous page");
    assert.ok(second[1].startsWith(`#${pageSize + 1} `));
    assert.deepEqual(f.checkpointPrompts[3].options, initial);

    f.checkpointAnswers.push(
      deferReviewIssue,
      ...Array.from(
        { length: Math.ceil(10 / pageSize) - 1 },
        () => "Next page",
      ),
      (options) => {
        untouched();
        return options.at(-1);
      },
      keepReviewPaused,
    );
    await f.run("next");
    const finalOptions = f.checkpointPrompts.at(-2)!.options;
    assert.match(finalOptions.at(-1) ?? "", /^#10 /);
    assert.ok(
      [...initial, ...second, ...finalOptions].every(
        (label) => label.length <= columns - 6,
      ),
    );
    assert.deepEqual(f.state().reviewDeferredFindings, [titles[9]]);
  });
}

it("carries approval beyond the review excerpt without approving a new proposal", async (t) => {
  const f = await checkpointFixture(t);
  const approval = "Keep the current value";
  const newProposal = "Rename the public export";
  const field = /User approvals recorded by the workflow[^\n]*\n([^\n]*)/;
  await saveCheckpointReport(
    f,
    `# Review\n\n${"Report detail.\n".repeat(850)}\n${minorFinding}`,
  );
  f.checkpointAnswers.push(keepReviewPaused);
  await f.run("next");
  f.saveAssistantSummary(`I propose: ${approval}.`);
  f.setTransition([], approval);
  await f.run("accept");
  assert.equal(f.checkpointPrompts.length, 1);
  assert.equal(f.state().reviewPaused, true);
  assert.deepEqual(f.state().reviewApprovals, [approval]);
  assert.ok(
    readFileSync(f.report, "utf8").indexOf("## Accepted proposal") > 10_000,
  );

  // A later unresolved proposal still blocks exit after the last deferral.
  f.saveAssistantSummary(`I also propose: ${newProposal}.`);
  f.setTransition([], (input) => {
    const recorded = JSON.parse(field.exec(input)?.[1] ?? "[]") as string[];
    return (
      [approval, newProposal].find(
        (proposal) => !recorded.includes(proposal),
      ) ?? ""
    );
  });
  f.checkpointAnswers.push(deferReviewIssue, "#1 [P3] Optional cleanup");
  await f.run("next");
  const assessment = f.modelCalls.at(-1)?.input ?? "";
  assert.match(assessment, /assistant: I propose: Keep the current value/);
  assert.deepEqual(JSON.parse(field.exec(assessment)?.[1] ?? "[]"), [approval]);
  assert.doesNotMatch(
    assessment.split("Current review artifact, if any:")[1],
    /Accepted proposal/,
  );
  assert.match(f.notices.at(-1) ?? "", new RegExp(newProposal));
  assert.equal(f.state().reviewPaused, true);
  assert.deepEqual(f.state().reviewDeferredFindings, ["[P3] Optional cleanup"]);

  // Once the new proposal is withdrawn, /task next need not reapprove the first one.
  f.setTransition([], (input) =>
    field.exec(input)?.[1] === JSON.stringify([approval]) ? "" : approval,
  );
  await f.run("next");
  assert.equal(f.state().phase, "manual-review");
  assert.equal(f.state().reviewApprovals, undefined);
});

it("excludes blocking and ambiguous titles, even when one duplicate is resolved", async (t) => {
  const f = await checkpointFixture(t);
  const others =
    "### [P2] Blocker\nStatus: open\n\n### [P3] Duplicate\nStatus: open\n\n### [P3] Duplicate\nStatus: resolved\n";
  await saveCheckpointReport(f, minorFinding + "\n" + others);
  f.checkpointAnswers.push(
    deferReviewIssue,
    "#1 [P3] Optional cleanup",
    keepReviewPaused,
  );
  await f.run("next");
  assert.deepEqual(f.checkpointPrompts[1].options, [
    "#1 [P3] Optional cleanup",
  ]);
  assert.ok(!f.checkpointPrompts[2].options.includes(deferReviewIssue));
  assert.match(
    f.checkpointPrompts[2].title,
    /Automated review: 2 open issues\./,
  );
  assert.equal(
    readFileSync(f.report, "utf8"),
    minorFinding.replace("open", "deferred") + "\n" + others,
  );
  assert.equal(f.state().reviewPaused, true);
});

for (const changed of [
  "report in action chooser",
  "report in title chooser",
  "worktree",
] as const) {
  it(`discards a selection after changing the ${changed}`, async (t) => {
    const f = await checkpointFixture(t);
    await saveCheckpointReport(f, minorFinding);
    const replacement = minorFinding + "\nCheck the latest details.\n";
    if (changed === "report in action chooser") {
      f.checkpointAnswers.push(async () => {
        await saveCheckpointReport(f, replacement, "replace");
        return repairReviewIssues;
      });
    } else {
      f.checkpointAnswers.push(deferReviewIssue, async () => {
        if (changed === "worktree") writeFileSync(f.source, baselineSource);
        else await saveCheckpointReport(f, replacement, "replace");
        return "#1 [P3] Optional cleanup";
      });
    }
    await f.run("next");
    assert.equal(f.state().reviewDeferredFindings, undefined);
    assert.equal(f.state().reviewRepairReturns ?? 0, 0);
    if (changed === "worktree") {
      assert.equal(f.state().phase, "implement");
      assert.equal(f.state().reviewPaused, undefined);
      assert.match(
        f.messages.at(-1)?.content ?? "",
        /changed since review began/,
      );
      assert.equal(readFileSync(f.report, "utf8"), minorFinding);
    } else {
      assert.equal(f.state().phase, "review");
      assert.equal(f.state().reviewPaused, true);
      assert.match(f.notices.at(-1) ?? "", /\/task next to retry/);
      assert.equal(readFileSync(f.report, "utf8"), replacement);
    }
  });
}

it("discards a checkpoint selection after leaving the active review session", async (t) => {
  const f = await checkpointFixture(t);
  await saveCheckpointReport(f, minorFinding);
  const implementation = (
    f.state().sessions?.implement as Record<string, string>
  )["1"];
  f.checkpointAnswers.push(deferReviewIssue, async () => {
    await f.open(implementation);
    return "#1 [P3] Optional cleanup";
  });
  await f.run("next");
  assert.equal(f.session(), implementation);
  assert.equal(f.state().phase, "review");
  assert.equal(f.state().reviewPaused, true);
  assert.equal(f.state().reviewDeferredFindings, undefined);
  assert.equal(readFileSync(f.report, "utf8"), minorFinding);
});

it("keeps missing and pending checkpoint reports paused", async (t) => {
  const f = await checkpointFixture(t);
  await saveCheckpointReport(f, minorFinding);
  f.checkpointAnswers.push(keepReviewPaused);
  await f.run("next");
  rmSync(f.report);
  await f.run("next");
  assert.match(
    f.notices.at(-1) ?? "",
    /Save .* from the active review session/,
  );
  assert.doesNotMatch(f.notices.at(-1) ?? "", /\/task resume/);
  assert.equal(f.state().reviewPaused, true);
  await saveCheckpointReport(f, "No findings.\n");
  f.writeState({ ...f.state(), reviewPending: true });
  await f.run("next");
  assert.match(
    f.notices.at(-1) ?? "",
    /Save .* from the active review session/,
  );
  assert.equal(f.checkpointPrompts.length, 1);
  assert.equal(f.state().phase, "review");
  assert.equal(f.state().reviewPaused, true);
});

for (const cleanByDeferral of [false, true]) {
  for (const blocker of ["question", "proposal"] as const) {
    it(`keeps a ${cleanByDeferral ? "newly deferred" : "clean"} checkpoint paused for a ${blocker}`, async (t) => {
      const f = await checkpointFixture(t);
      await saveCheckpointReport(f, minorFinding);
      f.checkpointAnswers.push(keepReviewPaused);
      await f.run("next");
      if (cleanByDeferral)
        f.checkpointAnswers.push(deferReviewIssue, "#1 [P3] Optional cleanup");
      else await saveCheckpointReport(f, "No findings.\n", "replace");
      if (blocker === "question")
        f.setTransition(["Which value is supported?"]);
      else f.setTransition([], "Keep the current value");
      await f.run("next");
      assert.equal(f.state().phase, "review");
      assert.equal(f.state().reviewPaused, true);
      assert.equal(f.checkpointPrompts.length, cleanByDeferral ? 3 : 1);
      assert.match(
        f.notices.at(-1) ?? "",
        blocker === "question"
          ? /Which value is supported\?/
          : /still needs approval:\nKeep the current value\n\n\/task next +— [^\n]+\n\/task accept —/,
      );
      assert.deepEqual(
        f.state().reviewDeferredFindings,
        cleanByDeferral ? ["[P3] Optional cleanup"] : undefined,
      );
      assert.doesNotMatch(readFileSync(f.report, "utf8"), /Accepted proposal/);
      if (blocker === "proposal") {
        await f.run("accept");
        assert.equal(f.state().phase, "manual-review");
        assert.match(
          readFileSync(f.report, "utf8"),
          /Accepted proposal\n\nKeep the current value/,
        );
      }
    });
  }
}

it("retains a final authorized deferral when the exit switch is cancelled", async (t) => {
  const f = await checkpointFixture(t);
  await saveCheckpointReport(f, minorFinding);
  f.checkpointAnswers.push(deferReviewIssue, "#1 [P3] Optional cleanup");
  f.cancelNextSwitch();
  const session = f.session();
  await f.run("next");
  assert.match(f.notices.at(-1) ?? "", /Session switch was cancelled/);
  assert.equal(f.session(), session);
  assert.equal(f.state().phase, "review");
  assert.equal(f.state().reviewPaused, true);
  assert.deepEqual(f.state().completedSteps, []);
  assert.deepEqual(f.state().reviewDeferredFindings, ["[P3] Optional cleanup"]);
  await f.run("next");
  assert.equal(f.state().phase, "manual-review");
  assert.equal(f.checkpointPrompts.length, 2);
});

it("keeps headless review paused, advertises interactive recovery, and removes the old command", async (t) => {
  const f = await checkpointFixture(t);
  await saveCheckpointReport(f, minorFinding);
  f.setUiMode("print");
  const output: string[] = [];
  const stderr = t.mock.method(process.stderr, "write", (chunk: string) => {
    output.push(chunk);
    return true;
  });
  try {
    await f.run("next");
    const paused = f.state();
    await f.run("next");
    assert.equal(paused.phase, "review");
    assert.equal(paused.reviewPaused, true);
    assert.equal(paused.reviewRepairReturns ?? 0, 0);
    assert.equal(paused.reviewDeferredFindings, undefined);
    assert.deepEqual(f.state(), paused);
    assert.equal(readFileSync(f.report, "utf8"), minorFinding);
    assert.equal(f.checkpointPrompts.length, 0);
    assert.equal(output.length, 2);
    for (const hint of output)
      assert.match(
        hint,
        /\/task "context-test" in interactive Pi, then run \/task next/,
      );

    await f.run("review-checkpoint continue");
    assert.match(f.notices.at(-1) ?? "", /Usage: \/task TASK-ID/);
    assert.deepEqual(f.state(), paused);
    await f.run("help");
    assert.match(f.notices.at(-1) ?? "", /Task help/);
    assert.match(f.notices.at(-1) ?? "", /review is paused/i);
    assert.doesNotMatch(f.notices.at(-1) ?? "", /review-checkpoint/);
    assert.deepEqual(f.modelCalls.at(-1)?.model, {
      provider: "fixture",
      contextWindow: 128_000,
      maxTokens: 4096,
    });
    f.writeGlobalConfig({
      backgroundModels: { help: { model: "help-model" } },
    });
    await f.run("help");
    assert.equal(
      (f.modelCalls.at(-1)?.model as { id?: string }).id,
      "help-model",
    );
    await f.run("about");
    assert.match(f.notices.at(-1) ?? "", /\/task help/);
    f.setHelpFailure(true);
    await f.run("help");
    assert.match(f.notices.at(-1) ?? "", /Task help generation failed/);
    assert.equal(f.completeArguments("review-checkpoint"), null);
  } finally {
    stderr.mock.restore();
  }
  f.setUiMode("tui");
  await f.open(f.session());
  assert.match(f.widgetText(), /Review paused.*\/task next/);
  assert.doesNotMatch(f.widgetText(), /\/task review-checkpoint/);
  f.checkpointAnswers.push(keepReviewPaused);
  await f.run("next");
  assert.equal(f.checkpointPrompts.length, 1);
});

it("revisits the design without discarding the original step baseline", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  f.writeGlobalConfig({ autoCommit: true });
  writeFileSync(
    join(dirname(f.statePath), "config.json"),
    JSON.stringify({ reviewCyclesBeforePause: 1 }),
  );
  await f.run("next");
  const baseline = f.state().pendingBaselineDir;
  const implementation = f.session();
  writeFileSync(f.source, "export const value = 2;\n");
  await f.run("next");
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "### [Major] Design flaw\nStatus: open\n",
  });
  await f.run("next");
  assert.equal(f.state().reviewRepairReturns, 1);
  await f.run("next");
  await saveCheckpointReport(f, "### [Major] Design flaw\nStatus: open\n");
  f.setUiMode("rpc");
  f.checkpointAnswers.push("Revisit the design");
  await f.run("next");
  assert.equal(f.state().phase, "prepare");
  assert.equal(f.state().reviewPaused, undefined);
  assert.equal(f.state().reviewRepairReturns, 0);
  assert.equal(f.state().reviewNeedsFull, true);
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.match(
    f.messages.at(-1)!.content,
    /Revisit the design.*review-1-round-1\.md/,
  );
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.equal(f.session(), implementation);
  assert.match(
    f.messages.at(-1)!.content,
    /supersedes earlier repair handoffs/,
  );
  await f.run("next");
  assert.equal(f.state().reviewRound, 2);
  assert.equal(f.state().reviewFocused, false);
  assert.match(f.messages.at(-1)!.content, /full step diff/);
});

it("carries automated and manual repairs through verified Commit and preserves reusable findings", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({
    mode: "planned",
    autoCommit: false,

    allowTreeNavigation: true,
  });
  const originalContext = readFileSync(f.contextPath, "utf8");
  await f.run("next");
  const file = f.session();
  const baseline = f.state().pendingBaselineDir;
  assert.ok(baseline, f.notices.join("\n"));
  const changeValue = (value: number) =>
    writeFileSync(f.source, `export const value = ${value};\n`);
  changeValue(2);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  assert.ok(f.checkWrite()?.block);
  const reviewKickoff = f.messages.at(-1)!;
  assertReviewHandoff(f, assertContextEntry(f, reviewKickoff).text);
  assert.match(reviewKickoff.content, /implementation-1\.diff/);
  assert.doesNotMatch(
    reviewKickoff.content,
    /step-result-1\.md/,
    "the shared Review instruction owns the handoff requirement",
  );
  const artifacts = dirname(f.contextPath);
  const diffPath = join(artifacts, "implementation-1.diff");
  assert.match(readFileSync(diffPath, "utf8"), /\+export const value = 2;/);
  const review = () => `review-1-round-${f.state().reviewRound}.md`;
  const saveReview = (finding = "No findings.") => {
    f.writeArtifact(
      review(),
      `# Review: step 1\n\n## Findings\n\n${finding}\n`,
    );
    f.writeState({ ...f.state(), reviewPending: false });
  };
  saveReview("### [Major] Stale finding\nStatus: open");
  changeValue(3);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.match(
    f.messages.at(-1)!.content,
    /changed since review began.*start another review/,
  );
  assert.doesNotMatch(
    f.messages.at(-1)!.content,
    /review-1-round-0\.md|Stale finding/,
  );

  await f.run("next");
  assert.equal(review(), "review-1-round-1.md");
  saveReview("### [Major] Incorrect value\nStatus: open");
  const reusable = `# Portability constraint\n\n${noteMarker}: Consumers require the same value across platforms.\n`;
  await f.editArtifact({
    artifact: "step-result",
    step: 1,
    operation: "create",
    content: reusable,
  });
  const indexLink =
    "- [Step 1 result](step-result-1.md) — portability constraint.";
  await f.editArtifact({
    artifact: "context",
    operation: "append",
    content: `${indexLink}\n`,
  });
  const indexedContext = readFileSync(f.contextPath, "utf8");
  assert.equal(indexedContext, `${originalContext}${indexLink}\n`);
  const resultPath = join(artifacts, "step-result-1.md");
  assert.equal(readFileSync(resultPath, "utf8"), reusable);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.equal(f.session(), file);
  const auto = f.messages.at(-1)!;
  const currentReport = join(artifacts, "review-1-round-1.md");
  assert.match(auto.content, /Automated review report: review-1-round-1\.md/);
  assert.deepEqual(auto.details, { reportName: "review-1-round-1.md" });
  assert.ok(!auto.content.includes(artifacts));
  assert.doesNotMatch(
    auto.content,
    /Incorrect value|review-1-round-0\.md|Manual-review findings/,
  );
  assert.match(auto.content, /fix findings marked Status: open/);
  assert.ok(assertContextEntry(f, auto).text.includes(currentReport));
  f.compactBranch();
  await f.open(file);
  assert.deepEqual(f.projectedMessages(), []);
  const autoPrompt = assertContextEntry(f).text;
  assert.ok(autoPrompt.includes(currentReport));
  assert.doesNotMatch(
    autoPrompt,
    /Project files changed since review began|review-1-round-0\.md/,
  );

  changeValue(4);
  await f.run("next");
  saveReview();
  const messageCount = f.messages.length;
  await f.run("next");
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  assert.equal(f.messages.length, messageCount);
  assert.ok(
    f
      .entryMessages()
      .some(
        ({ customType, display }) =>
          customType === "task-manual-review" && display,
      ),
  );
  assertContextEntry(f);
  assert.ok(f.checkWrite()?.block);

  const beforeManualRepair = readdirSync(artifacts).sort();
  const history = join(dirname(f.statePath), "manual-review-history");
  const firstDiff = readFileSync(diffPath, "utf8");
  // Manual review forwards actionable findings without recomputing the diff.
  changeValue(5);
  f.setManualFindings([
    "Use the documented example value.",
    "Keep the exported name.",
  ]);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.equal(f.session(), file);
  const manual = f.messages.at(-1)!;
  assert.match(
    manual.content,
    /Manual-review findings:\n- Use the documented example value\.\n- Keep the exported name\./,
  );
  assert.deepEqual(readdirSync(artifacts).sort(), beforeManualRepair);
  const [firstArchive] = readdirSync(history);
  const firstArchivePath = join(history, firstArchive);
  const firstArchiveText = readFileSync(firstArchivePath, "utf8");
  const firstRecord = JSON.parse(firstArchiveText);
  assert.equal(firstRecord.taskId, id);
  assert.equal(firstRecord.projectRoot, f.cwd);
  assert.equal(firstRecord.step, 1);
  assert.equal(firstRecord.manualReviewCycle, 1);
  assert.equal(firstRecord.destination, "implement");
  assert.equal(firstRecord.diff, firstDiff);
  assert.deepEqual(firstRecord.diffRevision, {
    gitHeadAtDiff: git("rev-parse", "HEAD"),
    baselineKind: "git-clean",
    baselinePaths: [],
  });
  const manualPrompt = assertContextEntry(f, manual).text;
  assert.match(manualPrompt, /Current repair handoff:/);
  assert.doesNotMatch(
    `${manual.content}\n${manualPrompt}`,
    /review-1-round-\d+\.md/,
  );
  f.compactBranch();
  f.writeState({ ...f.state(), interruptedSession: file });
  await f.run("resume");
  assert.ok(
    f.entryMessages().some(({ content }) => content === manual.content),
  );
  assert.ok(
    !f.projectedMessages().some(({ content }) => content === manual.content),
  );
  const resumed = assertContextEntry(f, f.messages.at(-1)).text;
  assert.ok(resumed.includes(manual.content));
  assert.doesNotMatch(resumed, /review-1-round-\d+\.md/);

  f.setManualFindings([]);
  changeValue(6);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  saveReview("### [Major] Do not forward this stale finding.\nStatus: open");
  changeValue(7);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.equal(f.session(), file);
  assert.deepEqual(f.state().completedSteps, []);
  const staleReview = f.messages.at(-1)!;
  assert.match(staleReview.content, /Project files changed since review began/);
  assert.doesNotMatch(staleReview.content, /Do not forward this stale finding/);
  f.compactBranch();
  await f.open(file);
  assert.deepEqual(f.projectedMessages(), []);
  const stalePrompt = assertContextEntry(f).text;
  assert.ok(stalePrompt.includes(staleReview.content));
  assert.doesNotMatch(
    stalePrompt,
    /Use the documented example value|Do not forward this stale finding|review-1-round-\d+\.md/,
  );

  f.selectEarlierBranch(manual.content);
  assert.equal(f.projectedMessages().at(-1)?.content, manual.content);
  const earlierBranchPrompt = assertContextEntry(f).text;
  assert.ok(earlierBranchPrompt.includes(staleReview.content));
  assert.doesNotMatch(earlierBranchPrompt, /Use the documented example value/);

  f.saveAssistantSummary(transcriptMarker);
  await f.run("next");
  saveReview();
  const reviewedDiff = readFileSync(diffPath, "utf8");
  assert.match(reviewedDiff, /\+export const value = 7;/);
  await f.run("next");
  const beforeCommit = f.messages.length;
  const headBeforeProposal = git("rev-parse", "HEAD");
  const stagedBeforeProposal = git("diff", "--cached");
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.equal(f.state().commitReady, true, f.notices.join("\n"));
  assert.equal(git("rev-parse", "HEAD"), headBeforeProposal);
  assert.equal(git("diff", "--cached"), stagedBeforeProposal);
  assert.ok(f.checkWrite()?.block);
  assertContextEntry(f);
  const archives = readdirSync(history);
  assert.equal(archives.length, 2);
  assert.equal(readFileSync(firstArchivePath, "utf8"), firstArchiveText);
  const secondRecord = JSON.parse(
    readFileSync(
      join(
        history,
        archives.find((name) => name !== firstArchive)!,
      ),
      "utf8",
    ),
  );
  assert.equal(secondRecord.manualReviewCycle, 2);
  assert.notEqual(
    secondRecord.manualReviewSession,
    firstRecord.manualReviewSession,
  );
  assert.equal(secondRecord.destination, "commit");
  assert.equal(secondRecord.diff, reviewedDiff);
  assert.doesNotMatch(
    JSON.stringify({
      calls: f.modelCalls,
      messages: f.messages,
      prompt: f.prompt(),
    }),
    /manual-review-history/,
  );
  assert.deepEqual(
    f.messages
      .slice(beforeCommit)
      .map(({ customType, display, triggerTurn }) => ({
        customType,
        display,
        triggerTurn,
      })),
    [
      {
        customType: "task-workflow-commit-draft",
        display: false,
        triggerTurn: true,
      },
      { customType: "task-commit", display: true, triggerTurn: false },
    ],
  );
  assert.ok(
    f
      .entryMessages()
      .some(
        ({ content, display }) =>
          display && content.startsWith("Review accepted"),
      ),
  );
  assert.ok(
    !f
      .entryMessages()
      .some(({ customType }) => customType === "task-workflow-kickoff"),
  );
  const draft = f.commitTurns.at(-1)!;
  assert.match(draft.kickoff, /complete scope for this commit/);
  assert.match(draft.kickoff, /Use any applicable skill available in Pi/);
  assert.doesNotMatch(
    draft.kickoff + draft.prompt.text,
    /configured phase skill/,
  );
  assert.match(
    f.messages.at(-1)?.content ?? "",
    /Update example value\n\nUse the new value\.$/,
  );
  assert.equal(draft.input, reviewedDiff);
  assert.ok(
    !draft.input.includes(contextMarker) && !draft.input.includes(noteMarker),
  );

  f.writeArtifact("review-2-round-0.md", "Unrelated review\n");
  f.writeArtifact("implementation-2.diff", "Unrelated diff\n");
  const temporary = [
    "implementation-1.diff",
    ...Array.from({ length: 5 }, (_, i) => `review-1-round-${i}.md`),
  ];
  const beforeCleanup = readdirSync(artifacts).sort();
  for (const name of temporary) assert.ok(beforeCleanup.includes(name));
  await f.run("next");
  assert.match(
    f.notices.join("\n"),
    /Uncommitted changes on reviewed paths: example\.ts/,
  );
  assert.equal(f.state().phase, "commit");
  assert.deepEqual(readdirSync(artifacts).sort(), beforeCleanup);

  git("add", "example.ts");
  git("commit", "-qm", "Commit reviewed value");
  await f.run("next");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.deepEqual(
    readdirSync(artifacts).sort(),
    beforeCleanup.filter((name) => !temporary.includes(name)),
  );
  assert.equal(readFileSync(f.contextPath, "utf8"), indexedContext);
  assert.equal(readFileSync(resultPath, "utf8"), reusable);
  assert.deepEqual(readdirSync(history).sort(), archives.sort());
  assert.equal(readFileSync(firstArchivePath, "utf8"), firstArchiveText);
});

for (const format of [
  "with report identity",
  "legacy absolute path",
] as const) {
  it(`recovers the same automated repair round after relocation (${format})`, async (t) => {
    const f = fixture(t);
    const file = f.savedPhase("implement", {
      implementationStarted: true,
      reviewRound: 7,
    });
    await f.open(file);
    const oldRoot = join(dirname(f.cwd), "old project");
    mkdirSync(oldRoot);
    const reportName = "review-1-round-2.md";
    const oldReport = join(oldRoot, reportName);
    const report = join(dirname(f.contextPath), reportName);
    writeFileSync(oldReport, "Exact review report from round 2.\n");
    f.saveKickoff(
      format === "with report identity"
        ? {
            customType: "task-workflow-repair",
            content: `Automated review report: ${reportName}`,
            details: { reportName },
            display: false,
          }
        : {
            customType: "task-workflow-kickoff",
            content: `Read the agreed review findings in ${oldReport}. Fix findings marked Status: open.`,
            display: false,
          },
    );
    // Model relocation's result: the canonical artifact directory is under the new
    // root, while preserved kickoff content and details have not been rewritten.
    renameSync(oldReport, report);
    rmSync(oldRoot, { recursive: true });
    f.writeArtifact("review-1-round-7.md", "A different review round.\n");
    await f.open(file);
    const prompt = assertContextEntry(f).text;
    assert.ok(prompt.includes(`Automated review report: ${report}.`));
    assert.ok(!prompt.includes(oldRoot));
    assert.doesNotMatch(prompt, /review-1-round-7\.md/);
    assert.equal(
      readFileSync(report, "utf8"),
      "Exact review report from round 2.\n",
    );
  });
}

it("auto-adds reviewed new files only after rechecking their contents", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({
    mode: "planned",
    autoCommit: true,
  });
  const exclude = join(f.cwd, ".git", "info", "exclude");
  writeFileSync(exclude, "/.agents/\n/local1.ts\n");
  await f.run("next");
  const added = join(f.cwd, "new.ts");
  writeFileSync(added, baselineSource);
  writeFileSync(join(f.cwd, "local[1].ts"), baselineSource);
  writeFileSync(join(f.cwd, "local1.ts"), "// Unrelated ignored file\n");
  git("rm", "--", "example.ts");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  f.writeState({ ...f.state(), reviewPending: false });

  f.setCommitDraft("");
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit");
  assert.match(f.notices.at(-1)!, /did not submit a commit message/);

  f.setCommitDraft("Add reviewed files and remove example");
  writeFileSync(added, "// Modified after review\n");
  await f.run("next");
  assert.equal(f.state().phase, "commit");
  assert.match(f.notices.at(-1)!, /File changed after review: new\.ts/);
  assert.equal(git("diff", "--cached", "--name-status"), "D\texample.ts");

  writeFileSync(added, baselineSource);
  await f.run("next");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.equal(git("ls-tree", "--name-only", "HEAD"), "local[1].ts\nnew.ts");
  assert.equal(git("status", "--porcelain"), "");
});

for (const legacy of [false, true]) {
  it(`requires manual staging when ${legacy ? "the baseline predates auto-add" : "a reviewed file was ignored at step start"}`, async (t) => {
    const f = fixture(t);
    await f.open(f.savedPhase("prepare"));
    const git = initGit(f);
    const initialHead = git("rev-parse", "HEAD");
    f.writeGlobalConfig({
      mode: "planned",
      autoCommit: true,
    });
    const exclude = join(f.cwd, ".git", "info", "exclude");
    const local = "local/existing.ts";
    if (!legacy) {
      writeFileSync(exclude, "/.agents/\n/local/\n");
      mkdirSync(join(f.cwd, "local"));
      writeFileSync(join(f.cwd, local), baselineSource);
    }
    await f.run("next");
    if (legacy) {
      const path = join(f.state().pendingBaselineDir!, "manifest.json");
      const manifest = JSON.parse(readFileSync(path, "utf8"));
      delete manifest.autoAdd;
      writeFileSync(path, JSON.stringify(manifest));
    }
    const manual = legacy ? "new.ts" : local;
    writeFileSync(exclude, "/.agents/\n");
    writeFileSync(join(f.cwd, "new.ts"), baselineSource);
    await f.run("next");
    assert.equal(f.state().phase, "review", f.notices.join("\n"));
    f.writeArtifact(
      "review-1-round-0.md",
      "# Review: step 1\n\n## Findings\n\nNo findings.\n",
    );
    f.writeState({ ...f.state(), reviewPending: false });

    await f.run("next");
    await f.run("accept");
    assert.equal(f.state().phase, "commit", f.notices.join("\n"));
    assert.ok(!f.state().commitReady);
    const notice = f.notices.at(-1)!;
    assert.match(notice, /could not be verified as new in this step/);
    assert.ok(notice.includes(`- ${JSON.stringify(manual)}`));
    if (!legacy) assert.doesNotMatch(notice, /- "new\.ts"/);
    assert.equal(git("diff", "--cached", "--name-only"), "");
    assert.equal(git("rev-parse", "HEAD"), initialHead);

    git("add", "--", manual);
    await f.run("next");
    assert.equal(f.state().phase, "complete", f.notices.join("\n"));
    assert.equal(git("status", "--porcelain"), "");
    assert.equal(git("show", "HEAD:new.ts") + "\n", baselineSource);
  });
}

it("starts Implementation with a staged file-to-directory replacement at baseline", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({ autoCommit: false, snapshotMaxFiles: 1 });
  git("rm", "--", "example.ts");
  mkdirSync(f.source);
  const child = "example.ts/child.ts";
  writeFileSync(join(f.cwd, child), "// Existing staged child\n");
  git("add", "--", child);

  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  const directory = f.state().pendingBaselineDir!;
  const manifest = JSON.parse(
    readFileSync(join(directory, "manifest.json"), "utf8"),
  );
  const paths = new Map<string, string | null>(manifest.paths);
  assert.equal(paths.get("example.ts"), null);
  assert.equal(new Map(manifest.hashes).get("example.ts"), null);
  assert.equal(
    readFileSync(join(directory, paths.get(child)!), "utf8"),
    "// Existing staged child\n",
  );
});

it("reviews a deletion staged before entering Review", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  await f.run("next");
  git("rm", "--", "example.ts");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /^deleted file mode 100644$/m);
  assert.match(diff, /^-export const value = 1;$/m);
  assert.deepEqual(f.state().pendingHashes, { "example.ts": "missing" });
});

it("blocks Review when a staged deletion leaves an edited worktree file", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  await f.run("next");
  git("rm", "--cached", "--", "example.ts");
  writeFileSync(f.source, "export const value = 2;\n");
  await f.run("next");
  assert.equal(f.state().phase, "implement");
  assert.match(
    f.notices.at(-1)!,
    /Git index and worktree disagree about "example\.ts"/,
  );
  const diffPath = join(dirname(f.contextPath), "implementation-1.diff");
  assert.ok(!existsSync(diffPath));

  git("add", "--", "example.ts");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(diffPath, "utf8");
  assert.match(diff, /^-export const value = 1;$/m);
  assert.match(diff, /^\+export const value = 2;$/m);
});

for (const filterChild of [true, false]) {
  it(`reviews a staged file-to-directory replacement without leaking or duplicating child patches (filtered: ${filterChild})`, async (t) => {
    const f = fixture(t);
    await f.open(f.savedPhase("prepare"));
    const git = initGit(f);
    if (filterChild) f.writeGlobalConfig({ include: ["example.ts"] });
    await f.run("next");
    git("rm", "--", "example.ts");
    mkdirSync(f.source);
    writeFileSync(join(f.source, "child.ts"), "// Child source\n");
    git("add", "--", "example.ts/child.ts");
    await f.run("next");
    assert.equal(f.state().phase, "review", f.notices.join("\n"));
    const diff = readFileSync(
      join(dirname(f.contextPath), "implementation-1.diff"),
      "utf8",
    );
    assert.match(diff, /^-export const value = 1;$/m);
    assert.equal(
      [...diff.matchAll(/^\+\/\/ Child source$/gm)].length,
      filterChild ? 0 : 1,
    );
    assert.deepEqual(
      Object.keys(f.state().pendingHashes ?? {}).sort(),
      filterChild ? ["example.ts"] : ["example.ts", "example.ts/child.ts"],
    );
  });
}

it("auto-commits a reviewed unstaged deletion", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({
    mode: "planned",
    autoCommit: true,
  });
  await f.run("next");
  rmSync(f.source);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.equal(git("diff", "HEAD^", "HEAD", "--name-status"), "D\texample.ts");
});

for (const destination of ["implement", "commit"] as const) {
  it(`archives Manual Review to ${destination} only after a confirmed switch`, async (t) => {
    const f = fixture(t);
    const file = f.savedPhase("manual-review", { completedSteps: [1] });
    f.writeArtifact("implementation-1.diff", "Reviewed implementation\n");
    await f.open(file);
    f.setManualFindings(
      destination === "implement" ? ["Retain the old signature."] : [],
    );
    const history = join(dirname(f.statePath), "manual-review-history");

    f.setTransition(["Which signature should be kept?"]);
    await f.run("next");
    assert.equal(f.state().phase, "manual-review");
    assert.ok(!existsSync(history));

    f.setTransition([]);
    f.cancelNextSwitch();
    await f.run("accept Keep the reviewed export.");
    assert.equal(f.state().phase, "manual-review");
    assert.deepEqual(f.state().completedSteps, [1]);
    assert.equal(f.session(), file);
    assert.ok(!existsSync(history));

    await f.run("accept Keep the reviewed export.");
    assert.equal(f.state().phase, destination, f.notices.join("\n"));
    const archives = readdirSync(history);
    assert.equal(archives.length, 1);
    const record = JSON.parse(readFileSync(join(history, archives[0]), "utf8"));
    assert.equal(record.command, "accept");
    assert.equal(record.destination, destination);
  });
}

it("archives a legacy reviewed diff without feedback fields or warnings", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("manual-review", { completedSteps: [1] }));
  f.writeArtifact("implementation-1.diff", "Reviewed implementation\n");
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  const history = join(dirname(f.statePath), "manual-review-history");
  const [file] = readdirSync(history);
  const record = JSON.parse(readFileSync(join(history, file), "utf8"));
  assert.equal(record.diff, "Reviewed implementation\n");
  assert.equal(
    record.diffRevision,
    null,
    "legacy rounds have no known revision",
  );
  assert.ok(!Object.hasOwn(record, "feedback"));
  assert.ok(!Object.hasOwn(record, "discussionExcerpted"));
  assert.doesNotMatch(f.notices.join("\n"), /feedback extraction/i);
});

it("archives Manual Review before a repair turn can advance to another session", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  f.writeGlobalConfig({ mode: "planned" });
  writeFileSync(f.source, baselineSource);
  await f.run("next");
  writeFileSync(f.source, "export const value = 2;\n");
  await f.run("next");
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  f.setManualFindings(["Restore the original value."]);
  const history = join(dirname(f.statePath), "manual-review-history");
  let archivedAtKickoff = false;
  f.setMessageObserver(async (message) => {
    if (message.customType !== "task-workflow-repair") return;
    archivedAtKickoff =
      existsSync(history) && readdirSync(history).length === 1;
    writeFileSync(f.source, baselineSource);
    await f.settle();
  });

  await f.run("next");

  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  assert.ok(archivedAtKickoff, "Archive was missing when repair started");
});

it("archives revision metadata for a Git baseline with local changes", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({
    mode: "planned",
    autoCommit: false,
  });
  writeFileSync(f.source, "export const value = 2;\n");
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  const reviewedHead = git("rev-parse", "HEAD");
  writeFileSync(f.source, "export const value = 3;\n");
  writeFileSync(join(f.cwd, "new.ts"), "export const added = true;\n");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  git("commit", "--allow-empty", "-qm", "Move HEAD during Manual Review");
  assert.notEqual(git("rev-parse", "HEAD"), reviewedHead);
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  const history = join(dirname(f.statePath), "manual-review-history");
  const [file] = readdirSync(history);
  const record = JSON.parse(readFileSync(join(history, file), "utf8"));
  assert.match(record.diff, /^-export const value = 2;$/m);
  assert.deepEqual(record.diffRevision, {
    gitHeadAtDiff: reviewedHead,
    baselineKind: "git-with-local-changes",
    baselinePaths: ["example.ts"],
  });
});

it("excludes other tasks' review archives from implementation evidence", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  const otherHistory = join(
    dirname(dirname(f.statePath)),
    "other-task",
    "manual-review-history",
  );
  mkdirSync(otherHistory, { recursive: true });
  writeFileSync(join(otherHistory, "previous.json"), "Previously archived.");
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  writeFileSync(join(otherHistory, "new.json"), "HISTORY_ONLY");
  writeFileSync(f.source, "export const value = 2;\n");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /^\+export const value = 2;$/m);
  assert.doesNotMatch(diff, /HISTORY_ONLY|manual-review-history/);
});

it("includes guided checkpoint commits and untracked files in one review diff after resume", async (t) => {
  const f = fixture(t);
  const git = initGit(f);
  f.setFinalizedRoadmap(roadmap.replace("1. ", "1. [guided] "));
  await f.open(f.savedPhase("roadmap"));
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  const implementation = f.session();

  writeFileSync(join(f.cwd, "first.ts"), "export const first = 1;\n");
  const command =
    'git add -- first.ts && git commit -m "[in progress] First checkpoint"';
  assert.ok(f.checkBash(command)?.block);
  const turn = f.prompt(undefined, "Commit first.ts as a checkpoint");
  assert.ok(turn.tools.includes("bash"));
  assert.match(
    turn.text,
    /intermediate Git commit only if the human explicitly asks/,
  );
  assert.match(turn.text, /exact prefix "\[in progress\] "/);
  assert.equal(f.checkBash(command)?.block ?? false, false);
  git("add", "first.ts");
  git("commit", "-qm", "[in progress] First checkpoint");
  writeFileSync(join(f.cwd, "second.ts"), "export const second = 2;\n");
  git("add", "second.ts");
  git("commit", "-qm", "[in progress] Second checkpoint");
  await f.open(implementation);
  await f.run("resume");
  writeFileSync(f.source, "export const value = 3;\n");
  writeFileSync(join(f.cwd, "untracked.ts"), "export const untracked = 4;\n");

  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /^\+export const first = 1;$/m);
  assert.match(diff, /^\+export const second = 2;$/m);
  assert.match(diff, /^\+export const value = 3;$/m);
  assert.match(diff, /^\+export const untracked = 4;$/m);
  assert.equal(git("ls-files", "--", "untracked.ts"), "");
});

it("reviews changes to pre-existing local paths even when Git is now clean", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  writeFileSync(f.source, "export const value = 2;\n");
  const untracked = join(f.cwd, "local.ts");
  writeFileSync(untracked, "// Pre-existing local file\n");
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  git("restore", "--", "example.ts");
  rmSync(untracked);
  assert.equal(git("status", "--porcelain"), "");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /^-export const value = 2;$/m);
  assert.match(diff, /^\+export const value = 1;$/m);
  assert.match(diff, /^-\/\/ Pre-existing local file$/m);
});

it("preserves pre-existing Git symlinks as link targets in the implementation baseline", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  symlinkSync("example.ts", join(f.cwd, "unchanged-link"));
  const dangling = join(f.cwd, "dangling");
  symlinkSync("old-missing-target", dangling);
  await f.run("next");
  assert.equal(f.state().phase, "implement", f.notices.join("\n"));
  rmSync(dangling);
  symlinkSync("new-missing-target", dangling);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /^-old-missing-target$/m);
  assert.match(diff, /^\+new-missing-target$/m);
  assert.doesNotMatch(diff, /unchanged-link|export const value/);
  assert.deepEqual(Object.keys(f.state().pendingHashes ?? {}), ["dangling"]);
});

it("uses the review path in both sections of a symlink-to-file patch", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  initGit(f);
  const path = join(f.cwd, "local link");
  symlinkSync("example.ts", path);
  await f.run("next");
  rmSync(path);
  writeFileSync(path, "++ b/content not a patch header\n");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  const header = 'diff --git "a/local link" "b/local link"';
  assert.deepEqual(
    diff.split("\n").filter((line) => line.startsWith("diff --git ")),
    [header, header],
  );
  assert.match(diff, /^--- "a\/local link"$/m);
  assert.match(diff, /^\+\+\+ "b\/local link"$/m);
  assert.match(diff, /^\+\+\+ b\/content not a patch header$/m);
});

it("reviews and commits a dangling symlink even when it is the only change", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({
    mode: "planned",
    autoCommit: true,
  });
  await f.run("next");
  const link = join(f.cwd, "dangling");
  symlinkSync("missing-target", link);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const diff = readFileSync(
    join(dirname(f.contextPath), "implementation-1.diff"),
    "utf8",
  );
  assert.match(diff, /^# dangling$/m);
  assert.match(diff, /^new file mode 120000$/m);
  assert.match(diff, /^\+missing-target$/m);
  const targetHash = createHash("sha256")
    .update("missing-target")
    .digest("hex");
  assert.deepEqual(f.state().pendingHashes, {
    dangling: `symlink:${targetHash}`,
  });
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  assert.equal(f.state().phase, "manual-review", f.notices.join("\n"));
  git("add", "dangling");
  await f.run("next");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.match(git("ls-tree", "HEAD", "dangling"), /^120000 blob /);
  assert.equal(git("show", "HEAD:dangling"), "missing-target");
});

it("finishes a saved manual Commit with a legacy symlink hash", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({ mode: "planned", autoCommit: false });
  await f.run("next");
  symlinkSync("example.ts", join(f.cwd, "reviewed-link"));
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.ok(f.state().commitReady);
  const legacy = createHash("sha256").update(baselineSource).digest("hex");
  git("add", "reviewed-link");
  git("commit", "-qm", "Commit the reviewed link");
  assert.equal(git("status", "--porcelain"), "");
  f.writeState({
    ...f.state(),
    commitPendingHashes: { "reviewed-link": "0".repeat(64) },
  });
  await f.run("next");
  assert.equal(f.state().phase, "commit");
  assert.match(
    f.notices.at(-1)!,
    /Clean paths that differ from review:\n- reviewed-link/,
  );
  f.writeState({
    ...f.state(),
    commitPendingHashes: { "reviewed-link": legacy },
  });
  await f.run("next");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
});

it("requires fresh Review before auto-committing a legacy symlink snapshot", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  const baselineCommit = git("rev-parse", "HEAD");
  f.writeGlobalConfig({
    mode: "planned",
    autoCommit: true,
  });
  await f.run("next");
  const baseline = f.state().pendingBaselineDir;
  symlinkSync("example.ts", join(f.cwd, "reviewed-link"));
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const legacy = createHash("sha256").update(baselineSource).digest("hex");
  const clearReport = "# Review: step 1\n\n## Findings\n\nNo findings.\n";
  f.writeArtifact("review-1-round-0.md", clearReport);
  f.writeState({
    ...f.state(),
    pendingHashes: { "reviewed-link": legacy },
    reviewPending: false,
  });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.ok(!f.state().commitReady);
  assert.match(
    f.notices.at(-1)!,
    /Use \/task next to start a fresh automated review/,
  );
  assert.equal(git("rev-parse", "HEAD"), baselineCommit);
  const waiting = f.state();
  const diffPath = join(dirname(f.contextPath), "implementation-1.diff");
  const reviewedDiff = readFileSync(diffPath, "utf8");
  f.cancelNextSwitch();
  await f.run("next");
  assert.deepEqual(f.state(), waiting);
  assert.equal(readFileSync(diffPath, "utf8"), reviewedDiff);
  assert.equal(git("rev-parse", "HEAD"), baselineCommit);

  git("add", "reviewed-link");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  assert.equal(f.state().reviewRound, 1);
  assert.equal(f.state().pendingBaselineDir, baseline);
  assert.match(f.state().pendingHashes?.["reviewed-link"] ?? "", /^symlink:/);
  assert.equal(git("rev-parse", "HEAD"), baselineCommit);
  f.writeArtifact("review-1-round-1.md", clearReport);
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.match(git("ls-tree", "HEAD", "reviewed-link"), /^120000 blob /);
  assert.equal(git("show", "HEAD:reviewed-link"), "example.ts");
});

it("accepts omitted reviewed files only after the reviewed paths are clean", async (t) => {
  const f = fixture(t);
  f.setUiMode("tui");
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({ mode: "planned", autoCommit: false });
  await f.run("next");
  const omitted = join(f.cwd, "omitted.ts");
  writeFileSync(omitted, baselineSource);
  writeFileSync(f.source, "export const value = 2;\n");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const report = "review-1-round-0.md";
  f.writeArtifact(report, "# Review: step 1\n\n## Findings\n\nNo findings.\n");
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  const commitSession = f.session();

  await f.run("accept");
  assert.match(
    f.notices.at(-1)!,
    /Uncommitted changes on reviewed paths:.*omitted\.ts/,
  );
  rmSync(omitted);
  git("add", "example.ts");
  await f.run("accept");
  assert.equal(f.state().phase, "commit");
  assert.match(
    f.notices.at(-1)!,
    /Uncommitted changes on reviewed paths: example\.ts/,
  );
  assert.match(
    f.notices.at(-1)!,
    /Clean paths that differ from review:\n- omitted\.ts/,
  );
  assert.doesNotMatch(f.notices.at(-1)!, /\/task (next|accept)/);

  git("commit", "-qm", "Commit without the omitted file");
  git("mv", "example.ts", "renamed.ts");
  await f.run("accept");
  assert.equal(f.state().phase, "commit");
  assert.match(
    f.notices.at(-1)!,
    /Uncommitted changes on reviewed paths: example\.ts/,
  );
  git("mv", "renamed.ts", "example.ts");
  writeFileSync(join(f.cwd, "unrelated.ts"), baselineSource);
  const head = git("rev-parse", "HEAD");

  await f.run("next");
  assert.equal(f.state().phase, "commit");
  assert.match(
    f.notices.at(-1)!,
    /Clean paths that differ from review:\n- omitted\.ts\n\n\/task next +— [^\n]+\n\/task accept — [^\n]+$/,
  );
  const artifacts = dirname(f.contextPath);
  const diff = join(artifacts, "implementation-1.diff");
  assert.ok(existsSync(diff));
  assert.ok(existsSync(join(artifacts, report)));
  assert.ok(
    !f.messages.some(({ content }) =>
      content.startsWith("Accepted differences"),
    ),
  );

  await f.run("accept");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.ok(!existsSync(diff));
  assert.ok(!existsSync(join(artifacts, report)));
  const accepted = f
    .entryMessages()
    .find(({ content }) => content.startsWith("Accepted differences"));
  assert.equal(
    accepted?.content,
    "Accepted differences from review for step 1:\n\n- omitted.ts",
  );
  assert.equal(accepted?.display, true);
  assert.ok(
    readFileSync(commitSession, "utf8").includes(
      JSON.stringify(accepted?.content),
    ),
  );
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("status", "--porcelain"), "?? unrelated.ts");
});

it("includes Git's executable mode in review evidence when core.filemode is enabled", (t) => {
  const f = fixture(t);
  initGit(f);
  const file = join(f.cwd, "mode.txt");
  writeFileSync(file, "same contents\\n");
  const before = reviewFileHash(f.cwd, "mode.txt");
  chmodSync(file, 0o755);
  const after = reviewFileHash(f.cwd, "mode.txt");
  assert.notEqual(after, before);
  execFileSync("git", ["config", "core.filemode", "false"], { cwd: f.cwd });
  assert.equal(reviewFileHash(f.cwd, "mode.txt"), before);
});

it("rejects a committed symlink in place of a newly reviewed regular file", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({ mode: "planned", autoCommit: false });
  await f.run("next");
  const path = join(f.cwd, "reviewed.ts");
  writeFileSync(path, baselineSource);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const report = "review-1-round-0.md";
  f.writeArtifact(report, "# Review: step 1\n\n## Findings\n\nNo findings.\n");
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  const digest = createHash("sha256").update(baselineSource).digest("hex");
  assert.equal(
    f.state().commitPendingHashes?.["reviewed.ts"],
    `file:100644:${digest}`,
  );
  rmSync(path);
  symlinkSync("example.ts", path);
  git("add", "reviewed.ts");
  git("commit", "-qm", "Commit a link instead of the reviewed file");
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(readFileSync(path, "utf8"), baselineSource);
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.match(
    f.notices.at(-1)!,
    /Clean paths that differ from review:\n- reviewed\.ts/,
  );
  const artifacts = readdirSync(dirname(f.contextPath));
  assert.ok(
    artifacts.includes(report) && artifacts.includes("implementation-1.diff"),
  );
});

it("rejects a committed gitlink in place of a reviewed deletion", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.writeGlobalConfig({ mode: "planned", autoCommit: false });
  await f.run("next");
  rmSync(f.source);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  const artifacts = dirname(f.contextPath);
  const report = "review-1-round-0.md";
  const diff = join(artifacts, "implementation-1.diff");
  assert.match(readFileSync(diff, "utf8"), /^deleted file mode /m);
  f.writeArtifact(report, "# Review: step 1\n\n## Findings\n\nNo findings.\n");
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.equal(f.state().commitPendingHashes?.["example.ts"], "missing");

  git("rm", "--", "example.ts");
  git(
    "-c",
    "protocol.file.allow=always",
    "submodule",
    "add",
    f.cwd,
    "example.ts",
  );
  git("commit", "-qm", "Substitute a submodule for the reviewed deletion");
  assert.equal(git("status", "--porcelain"), "");
  assert.match(git("ls-tree", "HEAD", "--", "example.ts"), /^160000 commit /);
  await f.run("next");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.match(
    f.notices.at(-1)!,
    /Clean paths that differ from review:\n- example\.ts/,
  );
  assert.ok(readdirSync(artifacts).includes(report));
  assert.match(readFileSync(diff, "utf8"), /^deleted file mode /m);

  git("rm", "-f", "--", "example.ts");
  git("commit", "-qm", "Remove the unreviewed submodule");
  assert.equal(git("ls-tree", "HEAD", "--", "example.ts"), "");
  assert.equal(git("status", "--porcelain"), "");
  await f.run("next");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.ok(!readdirSync(artifacts).includes(report));
});

it("does not auto-commit an empty model response", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  const initialHead = git("rev-parse", "HEAD");
  f.writeGlobalConfig({ autoCommit: true });
  f.setCommitDraft(" \n\n");
  await f.run("next");
  writeFileSync(join(f.cwd, "new.ts"), baselineSource);
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  f.writeState({ ...f.state(), reviewPending: false });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit", f.notices.join("\n"));
  assert.notEqual(f.state().commitReady, true);
  assert.match(f.notices.at(-1) ?? "", /did not submit a commit message/);
  assert.equal(git("ls-files", "--", "new.ts"), "");
  assert.equal(git("rev-parse", "HEAD"), initialHead);
});

it("does not commit after an aborted drafting turn and retries the saved message explicitly", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  const initialHead = git("rev-parse", "HEAD");
  f.writeGlobalConfig({ autoCommit: true });
  await f.run("next");
  const newPath = join(f.cwd, "new.ts");
  writeFileSync(newPath, baselineSource);
  await f.run("next");
  await f.editArtifact({
    artifact: "review",
    operation: "create",
    content: "# Review\n\nNo findings.\n",
  });
  f.setCommitDraft("Add new example", true);
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "commit");
  assert.equal(f.state().commitDraft, "Add new example");
  assert.equal(git("rev-parse", "HEAD"), initialHead);
  assert.equal(git("ls-files", "--", "new.ts"), "");

  writeFileSync(newPath, "// Changed after drafting\n");
  await f.run("next");
  assert.match(f.notices.at(-1) ?? "", /File changed after review: new\.ts/);
  assert.equal(git("rev-parse", "HEAD"), initialHead);
  writeFileSync(newPath, baselineSource);
  await f.run("next");
  assert.equal(f.commitTurns.length, 1);
  assert.equal(git("log", "-1", "--format=%B"), "Add new example");
  assert.equal(f.state().commitDraft, undefined);
});

it("finishes planned Commit with the title-only message submitted by the Commit turn", async (t) => {
  const f = fixture(t);
  await f.open(f.savedPhase("prepare"));
  const git = initGit(f);
  f.setCommitDraft("Update example value");
  f.writeGlobalConfig({
    mode: "planned",
    autoCommit: true,
  });
  const originalContext = readFileSync(f.contextPath, "utf8");
  const artifacts = dirname(f.contextPath);
  const durableFiles = readdirSync(artifacts).sort();
  await f.run("next");
  writeFileSync(f.source, "export const value = 6;\n");
  await f.run("next");
  assert.equal(f.state().phase, "review", f.notices.join("\n"));
  f.writeArtifact(
    "review-1-round-0.md",
    "# Review: step 1\n\n## Findings\n\nNo findings.\n",
  );
  durableFiles.push("step-evidence-1.md");
  f.writeState({ ...f.state(), reviewPending: false });
  const beforeCommit = f.messages.length;
  const beforeCommitCalls = f.modelCalls.length;
  const transitionStatuses: { session: string; value?: string }[] = [];
  f.setStatusObserver((key, value) => {
    if (key === "task-transition")
      transitionStatuses.push({ session: f.session(), value });
  });
  await f.run("next");
  await f.run("accept");
  assert.equal(f.state().phase, "complete", f.notices.join("\n"));
  assert.deepEqual(f.dispatchedCommands, ["/task next"]);
  assert.deepEqual(
    transitionStatuses
      .filter(({ session }) => session === f.session())
      .map(({ value }) => value),
    [
      "Transitioning to the next task phase…",
      "Checking specification coverage…",
      undefined,
    ],
  );
  const [draftTurn, ...commitMessages] = f.messages.slice(beforeCommit);
  assert.equal(draftTurn.customType, "task-workflow-commit-draft");
  assert.equal(draftTurn.triggerTurn, true);
  assert.equal(commitMessages.length, 2);
  assert.ok(
    commitMessages.every(
      ({ triggerTurn, session }) => !triggerTurn && session === f.session(),
    ),
  );
  assert.match(
    commitMessages[0].content,
    /Committed step 1 as .*:\n\nUpdate example value$/,
  );
  assert.match(commitMessages[1].content, /All planned steps are complete/);
  assert.equal(git("log", "-1", "--format=%B"), "Update example value");
  assert.equal(
    f.modelCalls.length,
    beforeCommitCalls + 3,
    "Review, Manual Review readiness and specification coverage run in the background",
  );
  assert.match(
    f.modelCalls.at(-1)!.systemPrompt,
    /^Assess specification coverage/,
  );
  assert.equal(git("show", "HEAD:example.ts"), "export const value = 6;");
  assert.deepEqual(readdirSync(artifacts).sort(), durableFiles);
  assert.equal(readFileSync(f.contextPath, "utf8"), originalContext);
});
