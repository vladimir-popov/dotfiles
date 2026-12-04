import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import ts from "typescript";

// Load the real extension without Pi's host-only modules in npm test.
const hostModules = new Map([
  [
    "@earendil-works/pi-coding-agent",
    `
    import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
    import { randomUUID } from "node:crypto";
    import { join } from "node:path";
    export const getMarkdownTheme = () => {};
    function readBranch(path) {
      const content = readFileSync(path, "utf8").trim();
      return content.startsWith("[")
        ? JSON.parse(content)
        : content.split("\\n").map((line) => JSON.parse(line)).slice(1);
    }
    function createManager(path, branch, dir) {
      const save = () => writeFileSync(path, JSON.stringify(branch));
      return {
        getLeafId: () => branch.length ? "leaf" : null,
        createBranchedSession() {
          const copiedPath = join(dir, randomUUID() + ".jsonl");
          writeFileSync(copiedPath, JSON.stringify([...branch]));
          return copiedPath;
        },
        appendCustomEntry(customType, data) {
          branch.push({ type: "custom", customType, data });
          save();
        },
        appendSessionInfo() {}, branch() {}, getSessionFile: () => path,
        appendMessage() { save(); },
        appendCustomMessageEntry(customType, content, display) {
          branch.push({ type: "custom_message", customType, content, display });
          save();
        }
      };
    }
    export const SessionManager = {
      create(_root, dir) {
        dir ??= join(process.env.PI_CODING_AGENT_DIR, "neutral-sessions");
        mkdirSync(dir, { recursive: true });
        const path = join(dir, randomUUID() + ".jsonl");
        return createManager(path, [], dir);
      },
      open(path, _dir) {
        return createManager(path, readBranch(path), _dir);
      }
    };`,
  ],
  ["@earendil-works/pi-ai", 'export const uuidv7 = () => "test";'],
  [
    "@earendil-works/pi-tui",
    `export const truncateToWidth = (value, width) => value.slice(0, width);
    export const visibleWidth = (value) => value.length;
    export const wrapTextWithAnsi = (value, width) => {
      const lines = [];
      for (let i = 0; i < value.length; i += width) lines.push(value.slice(i, i + width));
      return lines.length ? lines : [""];
    };
    export const stripTerminalSequences = (value) => value;
    export const parseColor = (value) => value;
    export const matchesKey = (input, key) => input === key;
    export class Markdown {
      constructor(text) { this.text = text; }
      render(width) {
        return this.text.split("\\n").flatMap((line) => wrapTextWithAnsi(line, width));
      }
      invalidate() {}
    }
    export class Text extends Markdown {}
    export const ${[
      "decodeKittyPrintable",
      "getNativeClipboard",
      "sliceByColumn",
    ]
      .map((name) => `${name} = () => {}`)
      .join(", ")};`,
  ],
  ["typebox", "export const Type = new Proxy({}, { get: () => () => ({}) });"],
]);
const implementationUrl = new URL("../src/index.ts", import.meta.url);
const hooks = registerHooks({
  load(url, context, next) {
    if (url !== implementationUrl.href) return next(url, context);
    // src/index.ts uses parameter properties, which Node's strip-only loader cannot handle.
    const { outputText } = ts.transpileModule(
      readFileSync(implementationUrl, "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      },
    );
    return { shortCircuit: true, format: "module", source: outputText };
  },
  resolve(specifier, context, next) {
    if (!hostModules.has(specifier)) return next(specifier, context);
    return {
      shortCircuit: true,
      url: `data:text/javascript,${encodeURIComponent(hostModules.get(specifier))}`,
    };
  },
});

/** Load the task extension against minimal host stubs shared by command integration tests. */
export const { default: taskExtension } = await import("../index.ts").finally(
  () => hooks.deregister(),
);
