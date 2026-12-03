import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const RELOAD_COMMAND = "reload-local";

/**
 * Bind Alt+R to Pi's `/reload` flow without submitting the editor draft.
 * Pi does not expose `/reload` as a bindable action in `keybindings.json`,
 * so this extension provides the shortcut.
 */
export default function reloadShortcut(pi: ExtensionAPI): void {
  pi.registerCommand(RELOAD_COMMAND, {
    description: "Run Pi's /reload",
    handler: async (_args, ctx) => {
      await ctx.reload();
    },
  });

  pi.registerShortcut("alt+r", {
    description: "Reload Pi (/reload)",
    handler: async (ctx) => {
      if (!ctx.isIdle()) {
        ctx.ui.notify("Wait for Pi to finish before reloading.", "warning");
        return;
      }
      // Only extension commands receive a context that can reload Pi.
      await pi.sendUserMessage(`/${RELOAD_COMMAND}`, {
        expandPromptTemplates: true,
      });
    },
  });
}
