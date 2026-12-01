import { createHash } from "node:crypto";
import type { ToolResultEvent } from "@earendil-works/pi-coding-agent";

type Content = ToolResultEvent["content"];
type Candidate = { text: string; knowledge: boolean };
type Pending = { reads: Candidate[]; chars: number };
type Match = { block: number; start: number; end: number; knowledge: boolean };
type Attribution = { block: number; fingerprint: string; chars: number };

const maxParents = 8;
const maxReads = 32;
const maxReadChars = 256 * 1024;
const maxOutputChars = 512 * 1024;

function fingerprint(text: string): string {
  return createHash("sha256").update(text, "utf16le").digest("hex");
}

function findMatches(reads: Candidate[], output: Content): Attribution[] {
  if (!reads.some((read) => read.knowledge)) return [];
  const blocks = output.flatMap((block, index) => {
    if (block.type !== "text") return [];
    // Pi's first text block is a tool-generated heading, not script output.
    if (
      index === 0 &&
      /^Script (?:completed|failed)\nWall time [\d.]+ seconds\nOutput:\n$/.test(
        block.text,
      )
    )
      return [];
    return [{ text: block.text, index }];
  });
  if (
    blocks.reduce((sum, block) => sum + block.text.length, 0) > maxOutputChars
  )
    return [];
  const matches: Match[] = [];
  for (const read of reads) {
    let match: Match | undefined;
    for (const block of blocks) {
      const start = block.text.indexOf(read.text);
      if (start < 0) continue;
      if (match || block.text.includes(read.text, start + 1)) {
        match = undefined;
        break;
      }
      match = {
        block: block.index,
        start,
        end: start + read.text.length,
        knowledge: read.knowledge,
      };
    }
    if (match) matches.push(match);
  }
  const chars = new Map<number, number>();
  for (const match of matches) {
    if (
      !match.knowledge ||
      matches.some(
        (other) =>
          other !== match &&
          other.block === match.block &&
          other.start < match.end &&
          match.start < other.end,
      )
    )
      continue;
    chars.set(
      match.block,
      (chars.get(match.block) ?? 0) + match.end - match.start,
    );
  }
  return blocks.flatMap(({ text, index }) => {
    const count = chars.get(index);
    return count
      ? [{ block: index, fingerprint: fingerprint(text), chars: count }]
      : [];
  });
}

/** Track exact copies of nested reads in the output of their codemode parent.
 * Candidate text is bounded and is dropped when the parent completes, or at turn cleanup.
 * Only IDs, fingerprints and counts survive for attribution in subsequent contexts.
 */
export class CodemodeKnowledge {
  private readonly pending = new Map<string, Pending | null>();
  private readonly attributed = new Map<string, Attribution[]>();

  /** Observe a successful nested text read. Keep non-knowledge reads for ambiguity checks. */
  recordRead(parentId: string, content: Content, knowledge: boolean): void {
    if (
      content.length !== 1 ||
      content[0].type !== "text" ||
      !content[0].text.trim()
    )
      return;
    if (!this.pending.has(parentId) && this.pending.size >= maxParents) return;
    const group = this.pending.get(parentId);
    if (group === null) return;
    const text = content[0].text;
    const pending = group ?? { reads: [], chars: 0 };
    if (
      pending.reads.length >= maxReads ||
      pending.chars + text.length > maxReadChars
    ) {
      this.pending.set(parentId, null);
      return;
    }
    pending.reads.push({ text, knowledge });
    pending.chars += text.length;
    this.pending.set(parentId, pending);
  }

  /** Compare only with the parent's returned output, then discard the candidate text. */
  finish(parentId: string, output: Content): void {
    const group = this.pending.get(parentId);
    this.pending.delete(parentId);
    this.attributed.delete(parentId);
    if (!group) return;
    const matches = findMatches(group.reads, output);
    if (matches.length) this.attributed.set(parentId, matches);
  }

  /** Count previously matched characters only in blocks still unchanged in context. */
  count(callId: string, content: Content): number {
    let chars = 0;
    for (const match of this.attributed.get(callId) ?? []) {
      const block = content[match.block];
      if (
        block?.type === "text" &&
        fingerprint(block.text) === match.fingerprint
      )
        chars += match.chars;
    }
    return chars;
  }

  /** Release any candidate text left over from cancelled or unobserved parent calls. */
  clearPending(): void {
    this.pending.clear();
  }
}
