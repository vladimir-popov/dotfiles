import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import taskPackage from "./package.json" with { type: "json" };
import registerTaskWorkflow from "./src/index.ts";

/** Register the task workflow extension from its stable Pi entry point. */
export default function taskExtension(pi: ExtensionAPI): void {
  registerTaskWorkflow(taskPackage.version, pi);
}
