import { fromMarkdown } from "mdast-util-from-markdown";

/** Parse the explicitly numbered top-level roadmap items, including multiline scope text. */
export function parseRoadmapItems(
  markdown: string,
): { number: number; title: string; source: string }[] {
  const items = fromMarkdown(markdown).children.flatMap((node) =>
    node.type === "list" && node.ordered
      ? node.children.map((item) => {
          const source = markdown
            .slice(item.position!.start.offset, item.position!.end.offset)
            .replace(/\r\n/g, "\n")
            .trimEnd();
          const match = /^([1-9]\d*)\.[ \t]+(\S[^\n]*)/.exec(source);
          const heading = match?.[2] ?? "";
          const title =
            heading.match(/^\*\*(.+?)\*\*/)?.[1] ??
            heading.split(/\s+[-–—]\s+/, 1)[0];
          return { number: Number(match?.[1]), title: title.trim(), source };
        })
      : [],
  );
  if (!items.length || items.some(({ number }, index) => number !== index + 1))
    throw new Error(
      "roadmap.md must contain a top-level numbered list with consecutive steps starting at 1.",
    );
  return items;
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
