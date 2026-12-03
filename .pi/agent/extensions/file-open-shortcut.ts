import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Binds Alt+O to the standalone file preview in any Pi TUI. */
export default function (pi: ExtensionAPI) {
  pi.registerShortcut("alt+o", {
    description: "Preview mentioned files in Pi",
    async handler(ctx) {
      const available = pi
        .getCommands()
        .some(
          ({ source, name }) =>
            source === "extension" && name === "preview-files",
        );
      if (!available) {
        ctx.ui.notify(
          "/preview-files is not available in this session.",
          "warning",
        );
        return;
      }
      await pi.sendUserMessage("/preview-files", {
        expandPromptTemplates: true,
      });
    },
  });
}
