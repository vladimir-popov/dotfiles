/** A non-overlapping match, addressed by row and UTF-16 offsets in plain text. */
export type Match = { row: number; start: number; end: number };

/** Finds literal, case-insensitive matches in plain source lines, in reading order. */
export function findMatches(lines: readonly string[], query: string): Match[] {
  if (!query) return [];
  const pattern = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    "giu",
  );
  const matches: Match[] = [];
  for (const [row, line] of lines.entries()) {
    for (const match of line.matchAll(pattern)) {
      matches.push({
        row,
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }
  return matches;
}

/** Returns the first index on or after row, or matches.length if none. */
export function lowerBound(matches: readonly Match[], row: number): number {
  let lo = 0;
  let hi = matches.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (matches[mid].row < row) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
