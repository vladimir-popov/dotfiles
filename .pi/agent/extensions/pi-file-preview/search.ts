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

/** Returns the first match ending after the offset on this row, or on a later row. */
export function lowerBound(
  matches: readonly Match[],
  row: number,
  offset = 0,
): number {
  let lo = 0;
  let hi = matches.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const match = matches[mid];
    if (match.row < row || (match.row === row && match.end <= offset))
      lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

type ColumnRange = { start: number; end: number };
type Highlight = ColumnRange & { current: boolean };
type Measure = (text: string) => number;
const printableAscii = /^[ -~]*$/;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function* graphemes(line: string, measure: Measure): Generator<{
  offset: number;
  length: number;
  start: number;
  end: number;
}> {
  let column = 0;
  for (const { segment, index } of segmenter.segment(line)) {
    const start = column;
    column += measure(segment);
    yield { offset: index, length: segment.length, start, end: column };
  }
}

/** Maps a match to terminal columns, expanding partial matches to whole graphemes. */
export function matchColumns(
  line: string,
  match: Match,
  measure: Measure,
): ColumnRange {
  if (printableAscii.test(line)) return { start: match.start, end: match.end };
  let start: number | undefined;
  let end = 0;
  for (const grapheme of graphemes(line, measure)) {
    if (grapheme.offset >= match.end) break;
    if (grapheme.offset + grapheme.length <= match.start) continue;
    start ??= grapheme.start;
    end = grapheme.end;
  }
  return { start: start ?? end, end };
}

/** Returns merged highlight ranges relative to the strictly clipped viewport line.
 * If multiple matches touch a grapheme, the current match takes precedence.
 */
export function visibleHighlights(
  line: string,
  matches: readonly Match[],
  current: number,
  row: number,
  left: number,
  width: number,
  measure: Measure,
): Highlight[] {
  const ranges: Highlight[] = [];
  const add = (start: number, end: number, active: boolean) => {
    const previous = ranges.at(-1);
    if (previous?.end === start && previous.current === active) previous.end = end;
    else ranges.push({ start, end, current: active });
  };
  const right = left + width;
  if (printableAscii.test(line)) {
    for (let i = lowerBound(matches, row, left); matches[i]?.row === row; i++) {
      const { start, end } = matches[i];
      if (start >= right) break;
      add(Math.max(start, left) - left, Math.min(end, right) - left, i === current);
    }
    return ranges;
  }

  let i = lowerBound(matches, row);
  if (matches[i]?.row !== row) return ranges;
  let column = 0;
  const active = matches[current];
  for (const grapheme of graphemes(line, measure)) {
    if (grapheme.start >= right) break;
    if (
      grapheme.start < left ||
      grapheme.end > right ||
      grapheme.start === grapheme.end
    ) continue;
    const offset = grapheme.offset;
    const nextOffset = offset + grapheme.length;
    if (matches[i].end <= offset) i = lowerBound(matches, row, offset);
    if (matches[i]?.row !== row) break;
    const nextColumn = column + grapheme.end - grapheme.start;
    if (matches[i].start < nextOffset) {
      add(
        column,
        nextColumn,
        active?.row === row && active.start < nextOffset && active.end > offset,
      );
    }
    column = nextColumn;
  }
  return ranges;
}
