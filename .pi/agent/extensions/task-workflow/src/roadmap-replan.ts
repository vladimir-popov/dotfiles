import { fromMarkdown } from "mdast-util-from-markdown";
import type { WorkflowMode } from "./phase-model.ts";

const STEP_MODE = /^([1-9]\d*\.[ \t]+)(?:\[(planned|guided)\][ \t]+)?/;

/** A numbered roadmap item with optional strategy and a source range for tag-only edits. */
export type RoadmapItem = {
  number: number;
  title: string;
  source: string;
  mode?: WorkflowMode;
  offset: number;
};

/** Parse the explicitly numbered top-level roadmap items, including multiline scope text. */
export function parseRoadmapItems(markdown: string): RoadmapItem[] {
  const items = fromMarkdown(markdown).children.flatMap((node) =>
    node.type === "list" && node.ordered
      ? node.children.map((item) => {
          const offset = item.position!.start.offset!;
          const source = markdown
            .slice(offset, item.position!.end.offset)
            .replace(/\r\n/g, "\n")
            .trimEnd();
          const prefix = STEP_MODE.exec(source);
          const heading = source
            .slice(prefix?.[0].length ?? 0)
            .split("\n", 1)[0];
          const title =
            heading.match(/^\*\*(.+?)\*\*/)?.[1] ??
            heading.split(/\s+[-–—]\s+/, 1)[0];
          return {
            number:
              prefix && heading.trim()
                ? Number(prefix[1].split(".", 1)[0])
                : NaN,
            mode: prefix?.[2] as WorkflowMode | undefined,
            title: title.trim(),
            source,
            offset,
          };
        })
      : [],
  );
  if (!items.length || items.some(({ number }, index) => number !== index + 1))
    throw new Error(
      "roadmap.md must contain a top-level numbered list with consecutive steps starting at 1.",
    );
  return items;
}

/** Replace or insert a step’s mode tag without rewriting its scope.
 * @param markdown The numbered roadmap draft or approved roadmap.
 * @param step The one-based step number; must exist.
 * @param mode The strategy to put in the tag.
 * @returns The roadmap with only that tag changed or inserted.
 */
export function withRoadmapMode(
  markdown: string,
  step: number,
  mode: WorkflowMode,
): string {
  const item = parseRoadmapItems(markdown)[step - 1];
  if (!item) throw new Error(`Step ${step} is not present in roadmap.md.`);
  const [, number] = STEP_MODE.exec(item.source)!;
  const offset = item.offset + number.length;
  return (
    markdown.slice(0, offset) +
    `[${mode}]` +
    (item.mode ? "" : " ") +
    markdown.slice(offset + (item.mode ? item.mode.length + 2 : 0))
  );
}

/** Match the scope of a roadmap item independently of its numbering or strategy tag.
 * @param item Parsed roadmap item.
 * @returns The item’s text after its number and optional mode tag.
 */
export function roadmapItemScope(item: RoadmapItem): string {
  return item.source.replace(STEP_MODE, "");
}

/** Protect historical steps and report whether approval requires a new design for the current step. */
export function changesCurrentRoadmapStep(
  before: string,
  after: string,
  step: number,
): boolean {
  const original = parseRoadmapItems(before);
  const revised = parseRoadmapItems(after);
  if (!original[step - 1] || !revised[step - 1])
    throw new Error(`The roadmap must keep a current step at number ${step}.`);
  for (let i = 0; i < step - 1; i++) {
    if (original[i].source !== revised[i].source)
      throw new Error(
        `Earlier step ${i + 1} cannot be changed or renumbered. Add a follow-up step instead.`,
      );
  }
  return original[step - 1].source !== revised[step - 1].source;
}
