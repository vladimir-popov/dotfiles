import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import registerTaskWorkflow from "./src/index.ts";

/** Register the task workflow extension from its stable Pi entry point. */
export default function taskExtension(pi: ExtensionAPI): void {
  // Pi reloads the entry point, but its loader can cache JSON imports.
  const { version } = JSON.parse(
    readFileSync(new URL("./package.json", import.meta.url), "utf8"),
  );
  registerTaskWorkflow(version, pi);
}
