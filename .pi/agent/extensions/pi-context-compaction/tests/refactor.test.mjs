import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai";
import { createAgentSession, DefaultResourceLoader, initTheme, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import install from "../index.ts";
import { captureHistory, REFACTOR_KIND } from "../history.ts";
import { propose } from "../refactor.ts";

initTheme();

const usage = { input: 20, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 30,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const text = (text) => ({ type: "text", text });
const assistant = (content, stopReason = "stop") => ({ role: "assistant", content, stopReason,
  api: "openai-completions", provider: "openai", model: "fixture", usage, timestamp: Date.now() });
const user = (content) => ({ role: "user", content, timestamp: Date.now() });
const call = (id, name, args) => ({ type: "toolCall", id, name, arguments: args });

function seed(manager) {
  const first = manager.appendMessage(user([text("Preserve the API."), text("No edits without approval.")]));
  manager.appendMessage(assistant([text("Accepted constraint."), { type: "thinking", thinking: "Private thinking" },
    call("tool-1", "arbitrary_extension_tool", { path: "service.ts" })], "toolUse"));
  const output = manager.appendMessage({ role: "toolResult", toolCallId: "tool-1", toolName: "arbitrary_extension_tool",
    content: [text("unique evidence: " + "a".repeat(6000))], isError: false, timestamp: Date.now() });
  const recent = manager.appendMessage(assistant([text("Recent response.")]));
  return { first, output, recent };
}

test("projection keeps text and relationships, omits thinking and raw results, excludes sibling branches", () => {
  const m = SessionManager.inMemory();
  const { first, output } = seed(m);
  const leaf = m.getLeafId();
  m.branch(first);
  const unrelated = m.appendMessage(user("abandoned secret"));
  m.branch(leaf);
  const h = captureHistory(m);
  assert.deepEqual(h.projection[0].text, ["Preserve the API.", "No edits without approval."]);
  assert.deepEqual(h.projection[1].text, ["Accepted constraint."]);
  assert.equal(h.projection[1].toolCalls[0].id, h.projection[2].toolCallId);
  assert.deepEqual(h.projection[2].arguments, { path: "service.ts" });
  assert.equal(h.projection[2].status, "success");
  assert.ok(h.projection[2].outputChars > 6000);
  assert.doesNotMatch(JSON.stringify(h.projection), /Private thinking|unique evidence|abandoned secret/);
  assert.match(h.read([output])[0].text, /unique evidence/);
  assert.equal(h.read([output], 0, 100)[0].nextOffset, 100);
  assert.equal(h.read([output], 100, 100)[0].offset, 100);
  assert.deepEqual(h.search("UNIQUE evidence", 1).map(r => r.id), [output]);
  assert.ok(h.read([unrelated, "invalid"] ).every(r => r.error));
  assert.deepEqual(h.search("abandoned secret"), []);
});

test("projection honors native compaction, refactor provenance, and ordinary summary boundaries", () => {
  const m = SessionManager.inMemory();
  const { output } = seed(m);
  m.appendCompaction("Old native compaction summary", null, 100);
  assert.equal(captureHistory(m).projection[0].text, "Old native compaction summary");
  const summary = m.branchWithSummary(null, "replacement", { kind: REFACTOR_KIND }, true);
  m.appendMessage(user("new request"));
  const h = captureHistory(m);
  assert.deepEqual(h.projection.map(r => r.role), ["branchSummary", "user"]);
  assert.ok(h.read([output])[0].text.includes("unique evidence"));
  assert.ok(h.anchor);
  m.branchWithSummary(null, "ordinary summary", undefined, false);
  const ordinary = captureHistory(m);
  assert.ok(ordinary.read([output, summary]).every(r => r.error));
});

test("retrieval, multiple clarifications, and revision stay inside the isolated interaction", async () => {
  const m = SessionManager.inMemory();
  const { output } = seed(m);
  const h = captureHistory(m);
  const requests = [];
  const questions = [];
  const reviews = [];
  const answers = [
    assistant([call("r1", "read_history", { ids: [output] }), call("s1", "search_history", { query: "unique" })], "toolUse"),
    assistant([call("q1", "ask_user", { question: "What scope?", background: "One method or all?" })], "toolUse"),
    assistant([call("q2", "ask_user", { question: "What about errors?", background: "Unclear", alternatives: ["Defer"] })], "toolUse"),
    assistant([text("First proposal")]), assistant([text("Revised proposal")]),
  ];
  const result = await propose(h, "Keep requirements", {
    contextWindow: 64000, maxTokens: 4000,
    async complete(context) { requests.push(structuredClone(context)); return answers.shift(); },
    async ask(question) { questions.push(question); return questions.length === 1 ? "Only one method" : "Unresolved"; },
    async review(draft) { reviews.push(draft); return reviews.length === 1 ? { action: "revise", feedback: "Keep exact wording" } : { action: "accept" }; },
  });
  assert.match(result.draft, /Revised proposal/);
  assert.equal(result.counts.clarifications, 2);
  assert.equal(result.counts.retrievals, 2);
  assert.deepEqual(requests[0].messages.map(m => m.role), ["user"]);
  assert.deepEqual(requests[0].tools.map(t => t.name), ["read_history", "search_history", "ask_user"]);
  assert.match(JSON.stringify(requests.at(-1)), /Keep exact wording/);
  assert.equal(m.getLeafEntry().message.content[0].text, "Recent response.");
});

test("oversize aborts without a provider request; model truncation aborts without review", async () => {
  const m = SessionManager.inMemory();
  m.appendMessage(user("x".repeat(9000)));
  const h = captureHistory(m);
  const interaction = { contextWindow: 4096, maxTokens: 1024,
    async complete() { assert.fail("oversized context reached model"); },
    async ask() { assert.fail("unexpected question"); },
    async review() { assert.fail("incomplete proposal reached review"); } };
  await assert.rejects(propose(h, "", interaction), /does not fit/);
  await assert.rejects(propose(h, "", { ...interaction, contextWindow: 32000,
    async complete() { return assistant([text("incomplete")], "length"); } }), /truncated/);
});

async function fixture(t, { late = false, compact = false } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "pi-context-refactor-test-"));
  const m = SessionManager.create(cwd, cwd);
  const original = seed(m);
  const calls = [];
  const faux = fauxProvider({ tokensPerSecond: 100000 });
  let response = () => assistant([text("Approved replacement.")]);
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir: cwd, noExtensions: true,
    extensionFactories: [install, pi => {
      pi.registerProvider(faux.provider);
      pi.on("session_start", (_event, ctx) => {
        ctx.modelRegistry.complete = async (model, context, options) => {
          calls.push({ model, context: structuredClone(context), options });
          return response();
        };
      });
      if (late) pi.on("session_before_tree", () => {
        pi.sendMessage({ customType: "late-test", content: "Concurrent note", display: true });
      });
      if (compact) pi.on("session_before_compact", event => ({ compaction: {
        summary: "Ordinary compaction", firstKeptEntryId: event.preparation.firstKeptEntryId,
        tokensBefore: event.preparation.tokensBefore,
      } }));
    }] });
  await resourceLoader.reload();
  const { session } = await createAgentSession({ cwd, agentDir: cwd, resourceLoader, sessionManager: m,
    model: faux.getModel(), settingsManager: SettingsManager.inMemory({ compaction: { keepRecentTokens: 6 } }) });
  t.after(() => { session.dispose(); rmSync(cwd, { recursive: true, force: true }); });
  const notifications = [];
  const errors = [];
  let review = () => "a";
  let rawListener;
  let editor = "";
  const uiContext = {
    notify(message, type) { notifications.push({ message, type }); },
    getEditorText() { return editor; },
    setEditorText(value) { editor = value; },
    onTerminalInput(listener) { rawListener = listener; return () => { rawListener = undefined; }; },
    custom(factory, opts) {
      return new Promise((resolve, reject) => {
        const tui = { terminal: { rows: 40 }, requestRender() {} };
        try {
          let component;
          const done = (value) => { component?.dispose?.(); resolve(value); };
          component = factory(tui, { fg: (_color, value) => value }, { matches: () => false }, done);
          if (opts?.blocked) {
            assert.ok(component.render(90).some(line => line.includes("Proposed context")));
            component.handleInput(review());
          }
        } catch (err) { reject(err); }
      });
    },
  };
  await session.bindExtensions({ mode: "tui", uiContext,
    onError: err => errors.push(err), commandContextActions: { navigateTree: async (id, options) => {
      assert.equal(rawListener()?.consume, true);
      const result = await session.navigateTree(id, options);
      if (!result.cancelled && result.editorText && !editor.trim()) editor = result.editorText;
      return { cancelled: result.cancelled };
    } } });
  return { session, m, original, calls, notifications, errors, faux, get editor() { return editor; },
    set response(fn) { response = fn; }, set review(fn) { review = fn; } };
}

test("one short exchange is replaced in the same session; persists and supports repeated replacement", async t => {
  const f = await fixture(t);
  const path = f.m.getSessionFile();
  const raw = readFileSync(path, "utf8");
  const id = f.m.getSessionId();
  const source = f.m.getLeafId();
  await f.session.prompt("/refactor-context Preserve the constraints");
  assert.deepEqual(f.errors, []);
  assert.equal(f.editor, "");
  assert.equal(f.calls.length, 1);
  const reopened = SessionManager.open(path);
  assert.equal(reopened.getSessionId(), id);
  assert.equal(reopened.getLeafEntry().fromId, source);
  assert.ok(readFileSync(path, "utf8").startsWith(raw));
  assert.deepEqual(reopened.buildSessionProjection().messages.filter(m => m.role !== "system").map(m => m.role), ["branchSummary"]);
  assert.equal(reopened.getEntry(f.original.recent).message.content[0].text, "Recent response.");
  const approved = f.m.getLeafId();
  f.response = () => assistant([text("Consolidated a second time.")]);
  await f.session.prompt("/refactor-context");
  assert.equal(f.m.getLeafEntry().fromId, approved);
  assert.match(f.calls[1].context.messages[0].content, /Approved replacement/);
  assert.ok(captureHistory(f.m).read([f.original.output])[0].text.includes("unique evidence"));
  assert.equal(f.notifications.filter(n => n.type === "info").length, 2);
  assert.equal(f.faux.state.callCount, 0, "Applying context must not start a primary turn");
  let continuation;
  f.faux.setResponses([context => {
    continuation = context;
    return fauxAssistantMessage("Ready for the next requested change.");
  }]);
  await f.session.prompt("Next explicit request");
  const serialized = JSON.stringify(continuation);
  assert.match(serialized, /Consolidated a second time/);
  assert.match(serialized, /Next explicit request/);
  assert.doesNotMatch(serialized, /Recent response|Accepted constraint|unique evidence/);
  assert.equal(f.m.getLeafEntry().message.content[0].text, "Ready for the next requested change.");
});

test("cancellation, model failure, and mutation before approval do not apply context", async t => {
  const f = await fixture(t);
  const path = f.m.getSessionFile();
  const raw = readFileSync(path, "utf8");
  f.review = () => "\x1b";
  await f.session.prompt("/refactor-context");
  assert.equal(readFileSync(path, "utf8"), raw);
  f.response = () => { throw new Error("Provider offline"); };
  await f.session.prompt("/refactor-context");
  assert.equal(readFileSync(path, "utf8"), raw);
  assert.match(f.notifications.at(-1).message, /Provider offline/);
  f.response = () => assistant([text("stale proposal")]);
  f.review = () => { f.m.appendCustomMessageEntry("before-commit", "new data", true); return "a"; };
  await f.session.prompt("/refactor-context");
  assert.equal(f.m.getLeafEntry().customType, "before-commit");
  assert.match(f.notifications.at(-1).message, /No context was applied/);
});

test("a late tree hook append is preserved, reported, and referenced by the next projection", async t => {
  const f = await fixture(t, { late: true });
  await f.session.prompt("/refactor-context");
  const summary = f.m.getLeafEntry();
  assert.equal(summary.type, "branch_summary");
  assert.equal(f.m.getEntry(summary.fromId).customType, "late-test");
  assert.equal(f.notifications.at(-1).type, "warning");
  const h = captureHistory(f.m);
  assert.ok(h.projection[0].unreviewedHistory.some(entry => entry.id === summary.fromId));
  assert.match(h.read([summary.fromId])[0].text, /Concurrent note/);
});

test("ordinary native compaction remains owned by Pi and other compaction handlers", async t => {
  const f = await fixture(t, { compact: true });
  await f.session.compact();
  assert.equal(f.m.getLeafEntry().type, "compaction");
  assert.equal(f.m.getLeafEntry().summary, "Ordinary compaction");
  assert.equal(f.calls.length, 0);
});
