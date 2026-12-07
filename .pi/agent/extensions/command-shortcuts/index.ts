import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const RELOAD_COMMAND = "reload-local";

type Key = Parameters<ExtensionAPI["registerShortcut"]>[0];

/** Binds configured keys to extension commands and bridges Pi's built-in /reload. */
export default function commandShortcuts(pi: ExtensionAPI): void {
  // Only an extension command receives a context that can reload Pi.
  pi.registerCommand(RELOAD_COMMAND, {
    description: "Run Pi's /reload",
    async handler(_args, ctx) {
      if (!ctx.isIdle()) {
        ctx.ui.notify("Wait for Pi to finish before reloading.", "warning");
        return;
      }
      await ctx.reload();
    },
  });

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    const config = (pi.getSettings() as Record<string, unknown>)["command-shortcuts"];
    if (config === undefined) return;
    if (config === null || typeof config !== "object" || Array.isArray(config)) {
      ctx.ui.notify("command-shortcuts must be an object mapping keys to commands.", "warning");
      return;
    }

    for (const [key, value] of Object.entries(config)) {
      if (value === null) continue;
      const command = typeof value === "string" ? value.trim() : "";
      if (!key || /\s/.test(key) || !/^\/[^/\s]+(?: .*)?$/u.test(command)) {
        ctx.ui.notify(
          `Invalid command-shortcuts entry for "${key}": expected a key and /command [args].`,
          "warning",
        );
        continue;
      }

      const invocation = command === "/reload" ? `/${RELOAD_COMMAND}` : command;
      const name = invocation.slice(1).split(" ", 1)[0];
      pi.registerShortcut(key as Key, {
        description: command,
        async handler(ctx) {
          const available = pi.getCommands().some(
            (entry) => entry.source === "extension" && entry.name === name,
          );
          if (!available) {
            ctx.ui.notify(`/${name} is not available in this session.`, "warning");
            return;
          }
          await pi.sendUserMessage(invocation, { expandPromptTemplates: true });
        },
      });
    }
  });
}
