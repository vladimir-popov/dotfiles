import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Owns the local Alt+O binding and dispatches to an available file command. */
export default function (pi: ExtensionAPI) {
  pi.registerShortcut("alt+o", {
    description: "Open mentioned files in Neovim or preview them in Pi",
    async handler(ctx) {
      const available = new Set(
        pi
          .getCommands()
          .filter(({ source }) => source === "extension")
          .map(({ name }) => name),
      );
      const preferred =
        process.env.PI_NVIM_SOCKET && available.has("open-in-nvim")
          ? "open-in-nvim"
          : "preview-files";
      if (!available.has(preferred)) {
        ctx.ui.notify(
          `/${preferred} is not available in this session.`,
          "warning",
        );
        return;
      }
      await pi.sendUserMessage(`/${preferred}`, {
        expandPromptTemplates: true,
      });
    },
  });
}
