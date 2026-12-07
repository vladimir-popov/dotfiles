import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";

const USAGE = "Usage: /ro [on|off|toggle|status]";
const DEFAULT_TOGGLE_SHORTCUT = "alt+r";

type PiModesSettings = {
  toggleShortcut?: unknown;
  readOnlyTools?: unknown;
  editingTools?: unknown;
};

function readToolList(value: unknown, settingName: string): string[] {
  if (
    !Array.isArray(value) ||
    !value.every((name) => typeof name === "string" && name.trim())
  ) {
    throw new Error(
      `pi-modes.${settingName} must be an array of non-empty tool names`,
    );
  }
  return value.map((name) => name.trim());
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function entries(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function getRequestToolNames(payload: unknown): string[] | undefined {
  const request = asRecord(payload);
  if (!request) return undefined;

  const names = new Set<string>();
  const config = asRecord(request.config);
  const context = asRecord(request.context);
  const toolConfig = asRecord(request.toolConfig);

  function addTool(value: unknown): void {
    const tool = asRecord(value);
    if (!tool || tool.defer_loading === true) return;
    const name =
      tool.name ??
      asRecord(tool.function)?.name ??
      asRecord(tool.toolSpec)?.name;
    if (typeof name === "string" && name) names.add(name);
    for (const declaration of entries(tool.functionDeclarations))
      addTool(declaration);
  }

  function removeTool(name: unknown): void {
    if (typeof name === "string") names.delete(name);
  }

  function applyMessages(value: unknown): void {
    for (const item of entries(value)) {
      const message = asRecord(item);
      if (!message) continue;
      if (
        message.type === "additional_tools" ||
        message.type === "tool_search_output"
      ) {
        entries(message.tools).forEach(addTool);
      }
      if (message.role !== "system" && message.role !== "developer") continue;

      // Some transports replay tool changes in the transcript, not in the top-level list.
      entries(message.toolsRemoved).forEach((tool) =>
        removeTool(asRecord(tool)?.name),
      );
      entries(message.toolsAdded).forEach(addTool);
      entries(message.tools).forEach(addTool);
      for (const item of entries(message.content)) {
        const block = asRecord(item);
        const tool = asRecord(block?.tool);
        if (block?.type === "tool_removal") removeTool(tool?.name);
        if (block?.type === "tool_addition") addTool(tool?.definition);
      }
      if (typeof message.content === "string") {
        // Responses encodes removals as a system/developer notice, not a typed item.
        const removal =
          /^The following tools are no longer available\. Do not call them:\n((?:- [\w.-]+(?:\n|$))+)/gm;
        for (const match of message.content.matchAll(removal)) {
          for (const line of match[1].trimEnd().split("\n"))
            removeTool(line.slice(2));
        }
      }
    }
  }

  const toolLists = [request.tools, config?.tools, toolConfig?.tools];
  const transcripts = [request.messages, request.input, context?.messages];
  const recognized = [...toolLists, ...transcripts, request.contents].some(
    Array.isArray,
  );
  if (!recognized) return undefined;
  if (
    [
      request.tool_choice,
      request.toolChoice,
      asRecord(request.options)?.toolChoice,
    ].some(
      (choice) => choice === "none" || asRecord(choice)?.type === "none",
    ) ||
    asRecord(asRecord(config?.toolConfig)?.functionCallingConfig)?.mode ===
      "NONE"
  )
    return [];

  for (const list of toolLists) entries(list).forEach(addTool);
  for (const transcript of transcripts) applyMessages(transcript);
  return [...names];
}

/**
 * Restricts the active tools with `/ro` or a shortcut and restores the previous set on exit.
 * In read-only mode, the footer lists only request tools outside the configured allowlist.
 */
export default function readOnlyModeExtension(pi: ExtensionAPI): void {
  let toolsBeforeReadOnly: string[] | undefined;
  let allowedTools = new Set<string>();
  let blockedTools = new Set<string>();

  function modeChangeDenial(): string | undefined {
    let reason: string | undefined;
    // Tool-set owners can veto synchronously without pi-modes knowing about them.
    pi.events.emit("tool-mode:before-change", {
      deny: (message: string) => {
        reason ??= message;
      },
    });
    return reason;
  }

  function updateStatus(ctx: ExtensionContext, requestTools?: string[]): void {
    const readOnly = toolsBeforeReadOnly !== undefined;
    const unexpected = requestTools?.filter((name) => !allowedTools.has(name));
    ctx.ui.setStatus(
      "pi-modes",
      readOnly ? (unexpected?.length ? `👀⁉️ ${unexpected.join(", ")}` : "👀") : "🚀",
    );
  }

  function setMode(enabled: boolean, ctx: ExtensionContext): void {
    const denial = modeChangeDenial();
    if (denial) {
      ctx.ui.notify(`Mode unchanged: ${denial}`, "warning");
      return;
    }
    if (enabled && toolsBeforeReadOnly === undefined) {
      toolsBeforeReadOnly = pi.getActiveTools();
      const knownTools = new Set(pi.getAllTools().map((tool) => tool.name));
      pi.setActiveTools(
        [...allowedTools].filter((name) => knownTools.has(name)),
      );
      updateStatus(ctx);
    } else if (!enabled && toolsBeforeReadOnly !== undefined) {
      pi.setActiveTools(toolsBeforeReadOnly);
      toolsBeforeReadOnly = undefined;
      updateStatus(ctx);
    }
    ctx.ui.notify(`Read-only mode ${enabled ? "on" : "off"}.`, "info");
  }

  function toggleMode(ctx: ExtensionContext): void {
    setMode(toolsBeforeReadOnly === undefined, ctx);
  }

  pi.on("session_start", async (_event, ctx) => {
    const settings = pi.getSettings() as Record<string, unknown>;
    const modesSettings = (settings["pi-modes"] ?? {}) as PiModesSettings;
    allowedTools = new Set(
      readToolList(modesSettings.readOnlyTools, "readOnlyTools"),
    );
    blockedTools = new Set(
      readToolList(modesSettings.editingTools, "editingTools"),
    );
    toolsBeforeReadOnly = undefined;
    updateStatus(ctx);

    const configuredShortcut = modesSettings.toggleShortcut;
    const shortcut =
      typeof configuredShortcut === "string" ? configuredShortcut.trim() : "";
    if (configuredShortcut !== undefined && !shortcut) {
      ctx.ui.notify(
        "pi-modes.toggleShortcut must be a non-empty key string; using Alt+R.",
        "warning",
      );
    }
    // Settings are available here, before Pi installs the editor shortcuts.
    pi.registerShortcut(
      (shortcut || DEFAULT_TOGGLE_SHORTCUT) as Parameters<
        ExtensionAPI["registerShortcut"]
      >[0],
      {
        description: "Toggle read-only mode (/ro)",
        handler: toggleMode,
      },
    );
  });

  pi.on("before_provider_request", (event, ctx) => {
    if (toolsBeforeReadOnly === undefined) return;
    updateStatus(ctx, getRequestToolNames(event.payload));
  });

  pi.registerCommand("ro", {
    description: "Switch read-only mode on or off",
    handler: async (args, ctx) => {
      const input = args.trim();
      const tokens = input ? input.split(/\s+/) : [];
      if (tokens.length > 1) {
        ctx.ui.notify(USAGE, "warning");
        return;
      }

      const action = (tokens[0] ?? "toggle").toLowerCase();
      switch (action) {
        case "on":
          setMode(true, ctx);
          return;
        case "off":
          setMode(false, ctx);
          return;
        case "toggle":
          toggleMode(ctx);
          return;
        case "status":
          ctx.ui.notify(
            modeChangeDenial() ??
              `Read-only mode is ${toolsBeforeReadOnly === undefined ? "off" : "on"}.`,
            "info",
          );
          return;
        default:
          ctx.ui.notify(`${USAGE}\nUnknown argument: ${tokens[0]}`, "warning");
      }
    },
  });

  pi.on("tool_call", async (event, ctx) => {
    if (toolsBeforeReadOnly === undefined) return;

    if (event.toolName === "bash") {
      const command = event.input.command;
      if (typeof command !== "string" || !ctx.hasUI) {
        return {
          block: true,
          reason:
            "Bash is blocked in read-only mode unless an interactive approval is available.",
        };
      }

      const approved = await ctx.ui.confirm(
        "Approve one Bash command?",
        `Read-only mode blocks Bash by default. Allow this exact command once?\n\n${command}`,
      );
      if (!approved || event.input.command !== command) {
        return {
          block: true,
          reason: "Bash command not approved in read-only mode.",
        };
      }
      return;
    }

    if (blockedTools.has(event.toolName) || !allowedTools.has(event.toolName)) {
      return {
        block: true,
        reason: `Tool '${event.toolName}' is blocked in read-only mode. Use /ro off to restore the previous tools.`,
      };
    }
  });
}
