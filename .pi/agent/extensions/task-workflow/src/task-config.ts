import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Phase, TaskState } from "./phase-model.ts";
import { parseArguments } from "./task-arguments.ts";
import { runtimeDir, type TaskLayout } from "./task-state.ts";

/** Optional model fields shared by workflow defaults, phases, and background operations. */
export type ModelSettings = {
  provider?: string;
  model?: string;
  thinkingLevel?:
    "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
};

/** Workflow phases that accept configurable tool lists. */
export type ToolPhase = Exclude<Phase, "complete" | "replan">;

/** Configured mechanism for removing task files. */
export type DeleteMode = "trash" | "permanent";

const BACKGROUND_MODEL_OPERATIONS = [
  "transitionCheck",
  "openQuestionsCheck",
  "commitMessage",
  "decisionExtraction",
  "specificationCoverage",
  "help",
] as const;

/** Background requests that can use a model other than the session model. */
export type BackgroundModelOperation =
  (typeof BACKGROUND_MODEL_OPERATIONS)[number];

/** Settings at any supported scope, after resolving user environment references. */
export type Config = ModelSettings & {
  help_language?: "en" | "ru";
  deleteMode?: DeleteMode;
  autoCommit?: boolean;
  /** Number of repair returns permitted before a review checkpoint. */
  reviewCyclesBeforePause?: number;
  include?: string[] | null;
  exclude?: string[];
  /** Per-operation overrides; null restores the session model. */
  backgroundModels?: Partial<
    Record<BackgroundModelOperation, ModelSettings | null>
  >;
  phaseModels?: Partial<
    Record<
      | "review-intake"
      | "research"
      | "roadmap"
      | "prepare"
      | "implement"
      | "review",
      ModelSettings | null
    >
  >;
  phaseTools?: Partial<Record<ToolPhase, string[]>>;
  additionalPhaseTools?: Partial<Record<ToolPhase, string[]>>;
  allowTreeNavigation?: boolean;
  snapshotMaxFiles?: number;
  snapshotMaxMiB?: number;
  hotkeys?: Record<string, string | null>;
  statusColors?: Partial<
    Record<
      "taskName" | "currentSettings" | "currentPhase" | "phaseDescription",
      string | number
    >
  >;
};

const ENV_REFERENCE = /^\$([A-Za-z_][A-Za-z0-9_]*)$/;
const JSON_ENV_REFERENCE = /^\$json:([A-Za-z_][A-Za-z0-9_]*)$/;

const CONFIG_KEYS = {
  provider: true,
  model: true,
  thinkingLevel: true,
  help_language: true,
  deleteMode: true,
  autoCommit: true,
  reviewCyclesBeforePause: true,
  include: true,
  exclude: true,
  backgroundModels: true,
  phaseModels: true,
  phaseTools: true,
  additionalPhaseTools: true,
  allowTreeNavigation: true,
  snapshotMaxFiles: true,
  snapshotMaxMiB: true,
  hotkeys: true,
  statusColors: true,
} satisfies Record<keyof Config, true>;

/** Resolve whole-value env references in user-owned config without changing keys. */
function resolveEnvReferences(
  value: unknown,
  setting: string,
  path: string,
): unknown {
  if (typeof value === "string") {
    const json = JSON_ENV_REFERENCE.exec(value);
    const name = (json ?? ENV_REFERENCE.exec(value))?.[1];
    if (!name) return value;
    const resolved = process.env[name];
    if (!resolved?.trim())
      throw new Error(
        `${setting} references unset or blank environment variable ${name}: ${path}`,
      );
    if (!json) return resolved;
    try {
      return JSON.parse(resolved);
    } catch {
      throw new Error(
        `${setting} requires valid JSON in environment variable ${name}: ${path}`,
      );
    }
  }
  if (Array.isArray(value))
    return value.map((item, index) =>
      resolveEnvReferences(item, `${setting}[${index}]`, path),
    );
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        resolveEnvReferences(item, `${setting}.${key}`, path),
      ]),
    );
  return value;
}

/** Default number of repair returns allowed before a review checkpoint. */
export const DEFAULT_REVIEW_CYCLES_BEFORE_PAUSE = 2;

/** Default maximum number of files copied into an implementation baseline. */
export const DEFAULT_SNAPSHOT_MAX_FILES = 4_000;

/** Default total size limit for an implementation baseline. */
export const DEFAULT_SNAPSHOT_MAX_MIB = 100;

/** Default global shortcut bindings, keyed by task subcommand. */
export const DEFAULT_HOTKEYS: Record<string, string> = {
  next: "alt+n",
  accept: "alt+a",
  status: "alt+s",
  show: "alt+w",
};

const ANSI_STATUS_COLORS: Record<string, number> = {
  black: 0,
  red: 1,
  green: 2,
  yellow: 3,
  blue: 4,
  purple: 5,
  cyan: 6,
  white: 7,
  brightBlack: 8,
  brightRed: 9,
  brightGreen: 10,
  brightYellow: 11,
  brightBlue: 12,
  brightPurple: 13,
  brightCyan: 14,
  brightWhite: 15,
};

/** Return the project-wide task workflow settings path. */
export function projectConfigPath(root: string): string {
  return join(root, ".agents", "task-workflow", "config.json");
}

/** Return the settings path for a current-layout task. */
export function taskConfigPath(state: TaskState): string {
  return join(runtimeDir(state), "config.json");
}

/** Write settings explicitly, optionally refusing to replace an existing file. */
export function writeScopedConfig(
  path: string,
  config: Config,
  createOnly = false,
): void {
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, {
    encoding: "utf8",
    flag: createOnly ? "wx" : "w",
    mode: 0o600,
  });
}

/** Fill the defaults used when writing an initial scoped configuration. */
export function materializedConfig(config: Config): Config {
  return {
    ...config,
    deleteMode: config.deleteMode ?? "trash",
    autoCommit: config.autoCommit ?? false,
    reviewCyclesBeforePause:
      config.reviewCyclesBeforePause ?? DEFAULT_REVIEW_CYCLES_BEFORE_PAUSE,
    phaseModels: config.phaseModels ?? {},
    backgroundModels: config.backgroundModels ?? {},
    allowTreeNavigation: config.allowTreeNavigation ?? false,
    hotkeys: { ...DEFAULT_HOTKEYS, ...config.hotkeys },
    statusColors: {
      taskName: config.statusColors?.taskName ?? "brightGreen",
      currentSettings: config.statusColors?.currentSettings ?? "brightBlack",
      currentPhase: config.statusColors?.currentPhase ?? "blue",
      phaseDescription: config.statusColors?.phaseDescription ?? "blue",
    },
    snapshotMaxFiles: config.snapshotMaxFiles ?? DEFAULT_SNAPSHOT_MAX_FILES,
    snapshotMaxMiB: config.snapshotMaxMiB ?? DEFAULT_SNAPSHOT_MAX_MIB,
  };
}

/** Fill a configured model entry from workflow and session defaults, field by field.
 * @param defaults Effective workflow-level model defaults.
 * @param entry Phase or operation override; null or absent leaves the session unchanged.
 * @param sessionModel Current session model identity, if selected.
 * @param sessionThinkingLevel Current session thinking level, if available.
 * @returns Resolved fields (possibly still incomplete), or undefined for no override.
 */
export function resolveModelSettings(
  defaults: ModelSettings,
  entry: ModelSettings | null | undefined,
  sessionModel: { provider: string; id: string } | undefined,
  sessionThinkingLevel: ModelSettings["thinkingLevel"],
): ModelSettings | undefined {
  if (!entry) return undefined;
  return {
    provider: entry.provider ?? defaults.provider ?? sessionModel?.provider,
    model: entry.model ?? defaults.model ?? sessionModel?.id,
    thinkingLevel:
      entry.thinkingLevel ?? defaults.thinkingLevel ?? sessionThinkingLevel,
  };
}

function validateModelSettings(
  value: unknown,
  key: string,
  path: string,
): void {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Invalid ${key}: ${path}`);
  const settings = value as Record<string, unknown>;
  for (const field of ["provider", "model"]) {
    const item = settings[field];
    if (item !== undefined && (typeof item !== "string" || !item.trim()))
      throw new Error(`${key}.${field} must be a nonempty string: ${path}`);
  }
  if (
    settings.thinkingLevel !== undefined &&
    (typeof settings.thinkingLevel !== "string" ||
      !["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(
        settings.thinkingLevel,
      ))
  )
    throw new Error(`Invalid ${key}.thinkingLevel: ${path}`);
}

function validateBackgroundModels(value: unknown, path: string): void {
  if (value === undefined) return;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`backgroundModels must be an object: ${path}`);
  for (const [name, model] of Object.entries(value)) {
    if (!BACKGROUND_MODEL_OPERATIONS.some((operation) => operation === name))
      throw new Error(`Unknown backgroundModels key ${name}: ${path}`);
    if (model !== null)
      validateModelSettings(model, `backgroundModels.${name}`, path);
  }
}

function validatePhaseModels(value: unknown, path: string): void {
  if (value === undefined) return;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`phaseModels must be an object: ${path}`);
  for (const [phase, model] of Object.entries(value)) {
    if (
      ![
        "review-intake",
        "research",
        "roadmap",
        "prepare",
        "implement",
        "review",
      ].includes(phase)
    )
      throw new Error(`Unknown phaseModels key ${phase}: ${path}`);
    if (model !== null)
      validateModelSettings(model, `phaseModels.${phase}`, path);
  }
}

/** Bind scoped configuration reads to the host color parser.
 * Each scope is validated when read, before any precedence rules are applied.
 */
export function createTaskConfig<Color>(
  parseColor: (value: string | number) => Color,
) {
  /** Convert a configured ANSI name or color value using the Pi TUI parser. */
  function parseStatusColor(value: string | number) {
    if (typeof value === "string" && value in ANSI_STATUS_COLORS)
      return parseColor(ANSI_STATUS_COLORS[value]);
    return parseColor(value);
  }

  function validateConfig(config: unknown, path: string): Config {
    if (!config || typeof config !== "object" || Array.isArray(config))
      throw new Error(`Invalid config: ${path}`);
    const values = config as Record<string, unknown>;
    validateModelSettings(values, "model defaults", path);
    validateBackgroundModels(values.backgroundModels, path);
    validatePhaseModels(values.phaseModels, path);
    if (
      values.help_language !== undefined &&
      values.help_language !== "en" &&
      values.help_language !== "ru"
    )
      throw new Error(`help_language must be en or ru: ${path}`);
    if (
      values.autoCommit !== undefined &&
      typeof values.autoCommit !== "boolean"
    )
      throw new Error(`autoCommit must be a boolean: ${path}`);
    if (
      values.deleteMode !== undefined &&
      values.deleteMode !== "trash" &&
      values.deleteMode !== "permanent"
    )
      throw new Error(`deleteMode must be trash or permanent: ${path}`);
    if (
      values.reviewCyclesBeforePause !== undefined &&
      (typeof values.reviewCyclesBeforePause !== "number" ||
        !Number.isSafeInteger(values.reviewCyclesBeforePause) ||
        values.reviewCyclesBeforePause < 0)
    )
      throw new Error(
        `reviewCyclesBeforePause must be a nonnegative integer: ${path}`,
      );
    for (const key of ["include", "exclude"] as const) {
      const patterns = values[key];
      if (patterns === undefined || (key === "include" && patterns === null))
        continue;
      if (
        !Array.isArray(patterns) ||
        patterns.some((item) => typeof item !== "string")
      )
        throw new Error(
          `${key} must be an array of strings${key === "include" ? " or null" : ""}: ${path}`,
        );
    }
    if (values.statusColors !== undefined) {
      if (
        !values.statusColors ||
        typeof values.statusColors !== "object" ||
        Array.isArray(values.statusColors)
      )
        throw new Error(`statusColors must be an object: ${path}`);
      const colors = values.statusColors as Record<string, unknown>;
      for (const [name, color] of Object.entries(colors)) {
        if (
          ![
            "taskName",
            "currentSettings",
            "currentPhase",
            "phaseDescription",
          ].includes(name)
        )
          throw new Error(`Unknown statusColors key ${name}: ${path}`);
        if (
          typeof color !== "string" &&
          (typeof color !== "number" ||
            !Number.isInteger(color) ||
            color < 0 ||
            color > 255)
        )
          throw new Error(`Invalid statusColors.${name}: ${path}`);
        try {
          parseStatusColor(color as string | number);
        } catch {
          throw new Error(`Invalid statusColors.${name}: ${path}`);
        }
      }
    }
    return Object.fromEntries(
      Object.entries(values).filter(([key]) => Object.hasOwn(CONFIG_KEYS, key)),
    ) as Config;
  }

  /** Read project or task settings, or return empty settings when absent. */
  function readScopedConfig(path: string): Config {
    if (!existsSync(path)) return {};
    return validateConfig(JSON.parse(readFileSync(path, "utf8")), path);
  }

  /** Merge changes into the settings saved for the current task. */
  function updateTaskConfig(state: TaskState, changes: Config): void {
    const path = taskConfigPath(state);
    writeScopedConfig(path, { ...readScopedConfig(path), ...changes });
  }

  /** Resolve global, project, and task settings in increasing precedence. */
  function effectiveConfig(state: TaskState): Config {
    const global = readConfig();
    const profile = readSelectedProfile();
    const project = readScopedConfig(projectConfigPath(state.projectRoot));
    const task = readScopedConfig(taskConfigPath(state));
    return {
      ...global,
      ...profile,
      ...project,
      ...task,
      backgroundModels: {
        ...global.backgroundModels,
        ...profile.backgroundModels,
        ...project.backgroundModels,
        ...task.backgroundModels,
      },
      phaseModels: {
        ...global.phaseModels,
        ...profile.phaseModels,
        ...project.phaseModels,
        ...task.phaseModels,
      },
      phaseTools: {
        ...global.phaseTools,
        ...profile.phaseTools,
        ...project.phaseTools,
        ...task.phaseTools,
      },
      additionalPhaseTools: {
        ...global.additionalPhaseTools,
        ...profile.additionalPhaseTools,
        ...project.additionalPhaseTools,
        ...task.additionalPhaseTools,
      },
      hotkeys: {
        ...global.hotkeys,
        ...profile.hotkeys,
        ...project.hotkeys,
        ...task.hotkeys,
      },
      statusColors: {
        ...global.statusColors,
        ...profile.statusColors,
        ...project.statusColors,
        ...task.statusColors,
      },
    };
  }

  /** Resolve deletion mode using the task settings file for the discovered layout. */
  function effectiveDeletionMode(
    state: TaskState,
    stateFile: string,
    layout: TaskLayout,
  ): DeleteMode {
    const globalMode = {
      ...readConfig(),
      ...readSelectedProfile(),
    }.deleteMode;
    const projectMode = readScopedConfig(
      projectConfigPath(state.projectRoot),
    ).deleteMode;
    const taskConfig =
      layout === "historical"
        ? join(dirname(stateFile), "config.json")
        : taskConfigPath(state);
    const taskMode = readScopedConfig(taskConfig).deleteMode;
    return taskMode ?? projectMode ?? globalMode ?? "trash";
  }

  /** Save the deletion mode at the task scope for the selected layout. */
  function setTaskDeletionMode(
    state: TaskState,
    stateFile: string,
    layout: TaskLayout,
    mode: DeleteMode,
  ): void {
    const path =
      layout === "historical"
        ? join(dirname(stateFile), "config.json")
        : taskConfigPath(state);
    writeScopedConfig(path, { ...readScopedConfig(path), deleteMode: mode });
  }

  /** Recover only the legacy default mode for one-time migration of saved tasks. */
  function effectiveLegacyMode(state: TaskState): "planned" | "guided" {
    const { settings } = settingsFile();
    const global = settings["task-workflow"];
    const selectedProfile = (() => {
      const selector = settings.profile;
      if (typeof selector !== "string" || !selector) return undefined;
      const match = ENV_REFERENCE.exec(selector);
      const name = match ? (process.env[match[1]] ?? "") : selector;
      const profiles = settings.profiles;
      return name && profiles && typeof profiles === "object"
        ? (profiles as Record<string, unknown>)[name]
        : undefined;
    })();
    const readRawMode = (path: string): unknown => {
      if (!existsSync(path)) return undefined;
      const raw = JSON.parse(readFileSync(path, "utf8")) as Record<
        string,
        unknown
      >;
      return raw.mode;
    };
    const globalMode =
      global && typeof global === "object" && !Array.isArray(global)
        ? (global as Record<string, unknown>).mode
        : undefined;
    const profileMode =
      selectedProfile &&
      typeof selectedProfile === "object" &&
      !Array.isArray(selectedProfile)
        ? (selectedProfile as Record<string, unknown>).mode
        : undefined;
    const value =
      readRawMode(taskConfigPath(state)) ??
      readRawMode(projectConfigPath(state.projectRoot)) ??
      profileMode ??
      globalMode;
    return value === "guided" ? "guided" : "planned";
  }

  /** Resolve the configured auto-commit setting. */
  function effectiveAutoCommit(state: TaskState): boolean {
    return effectiveConfig(state).autoCommit ?? false;
  }

  function settingsFile(): { path: string; settings: Record<string, unknown> } {
    const path = join(
      process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"),
      "settings.json",
    );
    if (!existsSync(path)) return { path, settings: {} };
    return {
      path,
      settings: JSON.parse(readFileSync(path, "utf8")) as Record<
        string,
        unknown
      >,
    };
  }

  /** Read and validate the selected named profile, or return empty settings when unselected. */
  function readSelectedProfile(): Config {
    const { path, settings } = settingsFile();
    const selector = settings.profile;
    if (selector === undefined || selector === "") return {};
    if (typeof selector !== "string")
      throw new Error(`profile must be a string: ${path}`);
    const match = ENV_REFERENCE.exec(selector);
    const name = match ? (process.env[match[1]] ?? "") : selector;
    if (!name) return {};
    const profiles = settings.profiles;
    if (!profiles || typeof profiles !== "object" || Array.isArray(profiles))
      throw new Error(`Unknown task-workflow profile ${name}: ${path}`);
    const selected = (profiles as Record<string, unknown>)[name];
    if (selected === undefined)
      throw new Error(`Unknown task-workflow profile ${name}: ${path}`);
    return validateGlobalConfig(selected, `${path} (profile ${name})`);
  }

  /** Resolve env references in user settings before applying global validation. */
  function validateGlobalConfig(config: unknown, path: string): Config {
    if (!config || typeof config !== "object" || Array.isArray(config))
      throw new Error(`Invalid config: ${path}`);
    const raw = config as Record<string, unknown>;
    if (raw.implementModel !== undefined || raw.reviewModel !== undefined)
      throw new Error(
        `Move implementModel and reviewModel to phaseModels.implement and phaseModels.review in ${path}.`,
      );
    const resolved = Object.fromEntries(
      Object.entries(raw)
        .filter(([key]) => Object.hasOwn(CONFIG_KEYS, key))
        .map(([key, value]) => [key, resolveEnvReferences(value, key, path)]),
    );
    const values = validateConfig(resolved, path) as Record<string, unknown>;
    if (
      values.autoCommit !== undefined &&
      typeof values.autoCommit !== "boolean"
    )
      throw new Error(`autoCommit must be a boolean: ${path}`);
    if (
      values.allowTreeNavigation !== undefined &&
      typeof values.allowTreeNavigation !== "boolean"
    )
      throw new Error(`allowTreeNavigation must be a boolean: ${path}`);
    if (values.phaseTools !== undefined) {
      if (
        !values.phaseTools ||
        typeof values.phaseTools !== "object" ||
        Array.isArray(values.phaseTools)
      )
        throw new Error(`phaseTools must be an object: ${path}`);
      for (const [phase, tools] of Object.entries(values.phaseTools)) {
        if (
          !(
            [
              "research",
              "roadmap",
              "prepare",
              "implement",
              "review",
              "manual-review",
              "commit",
            ] as string[]
          ).includes(phase)
        )
          throw new Error(`Unknown phaseTools phase ${phase}: ${path}`);
        if (
          !Array.isArray(tools) ||
          tools.some(
            (tool) =>
              typeof tool !== "string" || !/^[A-Za-z0-9_:-]+$/.test(tool),
          )
        )
          throw new Error(
            `phaseTools.${phase} must be an array of tool names: ${path}`,
          );
      }
    }
    if (values.additionalPhaseTools !== undefined) {
      if (
        !values.additionalPhaseTools ||
        typeof values.additionalPhaseTools !== "object" ||
        Array.isArray(values.additionalPhaseTools)
      )
        throw new Error(`additionalPhaseTools must be an object: ${path}`);
      for (const [phase, tools] of Object.entries(
        values.additionalPhaseTools,
      )) {
        if (
          !(
            [
              "research",
              "roadmap",
              "prepare",
              "implement",
              "review",
              "manual-review",
              "commit",
            ] as string[]
          ).includes(phase)
        )
          throw new Error(
            `Unknown additionalPhaseTools phase ${phase}: ${path}`,
          );
        if (
          !Array.isArray(tools) ||
          tools.some(
            (tool) =>
              typeof tool !== "string" || !/^[A-Za-z0-9_:-]+$/.test(tool),
          )
        )
          throw new Error(
            `additionalPhaseTools.${phase} must be an array of tool names: ${path}`,
          );
      }
    }
    if (values.hotkeys !== undefined) {
      if (
        !values.hotkeys ||
        typeof values.hotkeys !== "object" ||
        Array.isArray(values.hotkeys)
      )
        throw new Error(`hotkeys must be an object: ${path}`);
      for (const [command, key] of Object.entries(values.hotkeys)) {
        if (
          !command.trim() ||
          command !== command.trim() ||
          command.startsWith("/")
        )
          throw new Error(
            `Invalid hotkeys command ${JSON.stringify(command)}: ${path}`,
          );
        parseArguments(command);
        if (
          key !== null &&
          (typeof key !== "string" ||
            !key.trim() ||
            key !== key.trim() ||
            /\s/.test(key))
        )
          throw new Error(`Invalid hotkey for ${command}: ${path}`);
      }
    }
    if (
      values.snapshotMaxFiles !== undefined &&
      (typeof values.snapshotMaxFiles !== "number" ||
        !Number.isSafeInteger(values.snapshotMaxFiles) ||
        values.snapshotMaxFiles < 1)
    )
      throw new Error(`snapshotMaxFiles must be a positive integer: ${path}`);
    if (
      values.snapshotMaxMiB !== undefined &&
      (typeof values.snapshotMaxMiB !== "number" ||
        !Number.isSafeInteger(values.snapshotMaxMiB) ||
        values.snapshotMaxMiB < 1 ||
        values.snapshotMaxMiB > 1_000_000)
    )
      throw new Error(
        `snapshotMaxMiB must be an integer from 1 to 1000000: ${path}`,
      );
    return values as Config;
  }

  /** Read and validate global settings, including startup-only rules. */
  function readConfig(): Config {
    const { path, settings } = settingsFile();
    return validateGlobalConfig(settings["task-workflow"] ?? {}, path);
  }

  /** Resolve startup bindings from global settings and reject duplicate keys. */
  function configuredHotkeys(): Array<{ command: string; key: string }> {
    const configured = {
      ...DEFAULT_HOTKEYS,
      ...readConfig().hotkeys,
      ...readSelectedProfile().hotkeys,
    };
    const keys = new Set<string>();
    const hotkeys: Array<{ command: string; key: string }> = [];
    for (const [command, key] of Object.entries(configured)) {
      if (!key) continue;
      const normalized = key.toLowerCase();
      if (keys.has(normalized))
        throw new Error(
          `Duplicate task hotkey: ${key}. Assign each key to only one /task command.`,
        );
      keys.add(normalized);
      hotkeys.push({ command, key });
    }
    return hotkeys;
  }
  return {
    parseStatusColor,
    readScopedConfig,
    updateTaskConfig,
    effectiveConfig,
    effectiveDeletionMode,
    setTaskDeletionMode,
    effectiveAutoCommit,
    effectiveLegacyMode,
    readConfig,
    readSelectedProfile,
    configuredHotkeys,
  };
}
