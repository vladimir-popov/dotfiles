import { lstat, open, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { TASK_PHASES, type Phase, type TaskState } from "./phase-model.ts";
import { sessionDirectory } from "./task-state.ts";

type Counts = Record<string, number>;
type Jump = { call: number; increase: number; contributors: Counts };
type Breakdown = {
  calls: number;
  sources: Counts;
  peak: number;
  jumps: Jump[];
};
type Snapshot = { attemptCount: number; breakdown?: Breakdown };
type Group = {
  calls: number;
  peak: number;
  sessions: number;
  covered: number;
  snapshots: number;
  sources: Map<string, number>;
};

const sourceLabels = new Map([
  ["system-instructions", "Other system instructions"],
  ["project-instructions", "Project instructions (AGENTS.md, etc.)"],
  ["skill-catalog", "Skill catalog"],
  ["phase-instructions", "Task workflow instructions"],
  ["tool-definitions", "Tool definitions and descriptions"],
  ["conversation-user", "User messages"],
  ["conversation-assistant", "Assistant messages"],
  ["assistant-tool-call", "Tool calls"],
  ["knowledge-base", "Knowledge base"],
  ["tool-result", "Tool results (unknown tool)"],
  ["summary", "Summaries"],
  ["extension-message", "Extension messages"],
  ["shell-execution", "Interactive shell output"],
  ["unidentified", "Unidentified"],
]);

function sourceLabel(key: string, markdown = true): string {
  const label = sourceLabels.get(key);
  if (label) return label;
  const tool = key.slice("tool-result:".length);
  return `Tool results: ${markdown ? `\`${tool}\`` : tool}`;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isSources(value: unknown): value is Counts {
  const sources = object(value);
  return (
    !!sources &&
    Object.entries(sources).every(
      ([key, amount]) =>
        (sourceLabels.has(key) ||
          /^tool-result:[A-Za-z0-9_-]{1,128}$/.test(key)) &&
        isCount(amount),
    )
  );
}

function isBreakdown(value: unknown): value is Breakdown {
  const data = object(value);
  if (!data) return false;
  const { calls, peak, sources, jumps } = data;
  return (
    isCount(calls) &&
    isCount(peak) &&
    isSources(sources) &&
    Array.isArray(jumps) &&
    jumps.length <= 5 &&
    jumps.every((value: unknown) => {
      const jump = object(value);
      return (
        jump &&
        isCount(jump.call) &&
        jump.call >= 2 &&
        jump.call <= calls &&
        isCount(jump.increase) &&
        jump.increase > 0 &&
        isSources(jump.contributors) &&
        Object.keys(jump.contributors).length <= 3
      );
    })
  );
}

async function readSnapshot(
  directory: string,
  id: string,
): Promise<Snapshot | undefined> {
  try {
    const file = join(directory, `${id}.json`);
    if (!(await lstat(file)).isFile()) return;
    const data = object(JSON.parse(await readFile(file, "utf8")));
    if (!data || !isCount(data.attemptCount)) return;
    if (data.schemaVersion === 1 || data.schemaVersion === 2)
      return { attemptCount: data.attemptCount };
    if (data.schemaVersion === 3 && isBreakdown(data.breakdown)) {
      return { attemptCount: data.attemptCount, breakdown: data.breakdown };
    }
  } catch {
    // A disabled inspector, pending save, or unreadable snapshot is missing coverage.
  }
}

function asPhase(value: unknown): Phase | undefined {
  if (value === "collect") return "research";
  return TASK_PHASES.find((phase) => phase === value);
}

async function readIdentity(
  file: string,
): Promise<{ id: string; phase?: Phase } | undefined> {
  try {
    if (!(await lstat(file)).isFile()) return;
    const handle = await open(file, "r");
    try {
      // The session header and initial task link come before the first message. Do not
      // load entire transcripts (which can include very large tool results) for a report.
      const buffer = Buffer.alloc(64 * 1024);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const [head, ...lines] = buffer
        .toString("utf8", 0, bytesRead)
        .split("\n");
      const header = object(JSON.parse(head));
      if (
        header?.type !== "session" ||
        typeof header.id !== "string" ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(header.id)
      )
        return;
      let phase: Phase | undefined;
      for (const line of lines) {
        if (!line.trim()) continue;
        // Do not parse conversation entries or a partially read last line.
        if (/^\s*\{\s*"type"\s*:\s*"(?:message|custom_message)"/.test(line))
          break;
        if (!line.includes('"task-workflow-link"')) continue;
        try {
          const entry = object(JSON.parse(line));
          if (
            entry?.type === "custom" &&
            entry.customType === "task-workflow-link"
          ) {
            phase = asPhase(object(entry.data)?.phase);
            if (phase) break;
          }
        } catch {
          /* Missing phase metadata can be recovered from task state. */
        }
      }
      return { id: header.id, phase };
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

async function sessionFiles(state: TaskState, currentSession?: string) {
  const files = new Map<string, Phase | undefined>();
  const add = (file?: string, phase?: Phase) => {
    if (!file) return;
    const path = resolve(file);
    files.set(path, phase ?? files.get(path));
  };
  const refs = state.sessions;
  add(refs?.reviewIntake, "review-intake");
  add(refs?.research, "research");
  add(refs?.roadmap, "roadmap");
  add(refs?.replan, "replan");
  for (const phase of ["prepare", "implement", "review", "commit"] as const) {
    for (const entry of Object.values(refs?.[phase] ?? {}).flat())
      add(entry, phase);
  }
  for (const file of Object.values(refs?.manualReview ?? {}).flat())
    add(file, "manual-review");
  add(state.interruptedSession);
  add(currentSession);
  const directory = sessionDirectory(state);
  let listingFailed = false;
  try {
    if (!(await lstat(directory)).isDirectory()) throw new Error();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (
        entry.name.endsWith(".jsonl") &&
        (entry.isFile() || entry.isSymbolicLink())
      )
        add(join(directory, entry.name));
    }
  } catch (error) {
    listingFailed = (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
  return { files, listingFailed };
}

function group(): Group {
  return {
    calls: 0,
    peak: 0,
    sessions: 0,
    covered: 0,
    snapshots: 0,
    sources: new Map(),
  };
}

function addSnapshot(totals: Group, snapshot?: Snapshot) {
  totals.sessions++;
  if (snapshot) totals.snapshots++;
  const data = snapshot?.breakdown;
  if (!data?.calls) return;
  totals.covered++;
  totals.calls += data.calls;
  totals.peak = Math.max(totals.peak, data.peak);
  for (const [key, amount] of Object.entries(data.sources)) {
    totals.sources.set(key, (totals.sources.get(key) ?? 0) + amount);
  }
}

function renderGroup(lines: string[], title: string, totals: Group) {
  lines.push(
    `## ${title}`,
    "",
    `Sessions with source data: ${totals.covered} of ${totals.sessions} identified.`,
  );
  const noBreakdown = totals.snapshots - totals.covered;
  const noSnapshot = totals.sessions - totals.snapshots;
  if (noBreakdown || noSnapshot) {
    const missing = [
      noBreakdown
        ? `${noBreakdown} with a snapshot but no source observations`
        : "",
      noSnapshot ? `${noSnapshot} without a usable snapshot` : "",
    ].filter(Boolean);
    lines.push(`Excluded from source estimates: ${missing.join("; ")}.`);
  }
  if (totals.calls) {
    lines.push(
      `${totals.calls} observed calls · peak ~${totals.peak.toLocaleString("en-US")} tokens.`,
      "",
    );
    renderChart(lines, totals);
  } else lines.push("No source breakdown available.");
  lines.push("");
}

function renderChart(lines: string[], totals: Group) {
  const sources = [...totals.sources].filter(([, amount]) => amount > 0);
  const sum = sources.reduce((total, [, amount]) => total + amount, 0);
  if (!sum) {
    lines.push("No source contribution to plot (0 estimated tokens).");
    return;
  }
  const width = 16;
  const partialBlocks = " ▏▎▍▌▋▊▉";
  lines.push("Share of estimated context (full bar = 100%):", "", "```text");
  for (const [key, amount] of sources.sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )) {
    const share = amount / sum;
    const percent = 100 * share;
    const label = percent < 0.05 ? "<0.1%" : `${percent.toFixed(1)}%`;
    const eighths = Math.round(share * width * 8);
    const whole = Math.floor(eighths / 8);
    const rest = eighths % 8;
    const bar =
      "█".repeat(whole) +
      (rest ? partialBlocks[rest] : "") +
      "░".repeat(width - whole - Number(rest > 0));
    const average = Math.round(amount / totals.calls).toLocaleString("en-US");
    lines.push(
      `${bar} ${label.padStart(6)}  ${sourceLabel(key, false)}: ~${average} tokens/call`,
    );
  }
  lines.push("```");
}

/** Render an optional Inspector report from saved snapshots, without changing task data. */
export async function formatTaskContextStats(
  state: TaskState,
  currentSession?: string,
  snapshotsDir = join(homedir(), ".pi", "agent", "context-inspector"),
): Promise<string> {
  const { files, listingFailed } = await sessionFiles(state, currentSession);
  let unreadable = 0;
  const sessions = new Map<string, Phase | undefined>();
  for (const [file, fallback] of files) {
    const identity = await readIdentity(file);
    if (!identity) {
      unreadable++;
      continue;
    }
    sessions.set(
      identity.id,
      sessions.get(identity.id) ?? identity.phase ?? fallback,
    );
  }
  const task = group();
  const phases = new Map<Phase | undefined, Group>();
  const jumps: (Jump & { phase?: Phase; sessionId: string })[] = [];
  let attempts = 0;
  for (const [sessionId, phase] of sessions) {
    const snapshot = await readSnapshot(snapshotsDir, sessionId);
    if (snapshot) attempts += snapshot.attemptCount;
    const totals = phases.get(phase) ?? group();
    phases.set(phase, totals);
    addSnapshot(task, snapshot);
    addSnapshot(totals, snapshot);
    if (snapshot?.breakdown?.calls) {
      jumps.push(
        ...snapshot.breakdown.jumps.map((jump) => ({
          ...jump,
          phase,
          sessionId,
        })),
      );
    }
  }

  const lines = [
    "Estimates of logical context, not provider token usage or payload size.",
    "",
    "Charts use only recorded calls with source data. Missing observations are not counted as zero, and a covered session may still lack older calls.",
    "",
  ];
  lines.push(
    `Saved snapshots: ${task.snapshots}/${sessions.size} identified sessions${task.snapshots ? ` · ${attempts} observed provider attempts` : ""}.`,
  );
  if (listingFailed || unreadable) {
    lines.push(
      `Session coverage is partial.${unreadable ? ` Unreadable or missing session files: ${unreadable}.` : ""}`,
    );
  }
  lines.push("");
  renderGroup(lines, "Task total", task);
  for (const phase of [...TASK_PHASES, undefined]) {
    const totals = phases.get(phase);
    if (totals) renderGroup(lines, phase ?? "Unknown phase", totals);
  }
  if (!task.calls) {
    lines.push(
      "Run a model turn with the updated Context Inspector loaded to collect source data. Older calls are not reconstructed.",
    );
    return lines.join("\n");
  }
  lines.push("## Largest increases", "");
  for (const jump of jumps
    .sort(
      (a, b) =>
        b.increase - a.increase ||
        a.sessionId.localeCompare(b.sessionId) ||
        a.call - b.call,
    )
    .slice(0, 5)) {
    const contributors = Object.entries(jump.contributors).map(
      ([key, amount]) =>
        `${sourceLabel(key)} +${amount.toLocaleString("en-US")}`,
    );
    lines.push(
      `- ${jump.phase ?? "unknown phase"} · session …${jump.sessionId.slice(-8)} · call ${jump.call}: +${jump.increase.toLocaleString("en-US")} tokens${contributors.length ? ` (${contributors.join("; ")})` : ""}`,
    );
  }
  if (!jumps.length)
    lines.push("No positive changes between comparable calls.");
  lines.push(
    "",
    "Only observed calls are included. Background task-workflow model calls are excluded.",
  );
  return lines.join("\n");
}
