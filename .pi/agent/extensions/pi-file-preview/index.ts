import {
  copyToClipboard,
  type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import {
  decodePrintableKey,
  Input,
  matchesKey,
  replaceControlCharacters,
  sliceByColumn,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  type TuiMouseEvent,
} from "@earendil-works/pi-tui";
import { findFiles, type FileReference } from "./file-references.ts";
import { readPreview, type Preview } from "./viewer.ts";
import {
  findMatches,
  lowerBound,
  matchColumns,
  visibleHighlights,
  type Match,
} from "./search.ts";

type Screen =
  | { kind: "list" }
  | { kind: "loading"; controller: AbortController }
  | { kind: "error"; message: string }
  | {
      kind: "preview";
      data: Preview;
      top: number;
      left: number;
      target: number;
      plainLines?: string[];
    };

type PreviewScreen = Extract<Screen, { kind: "preview" }>;
type Search = { matches: Match[]; current: number };

type Point = { row: number; col: number };

function label(file: FileReference): string {
  return (
    replaceControlCharacters(file.label) + (file.line ? `:${file.line}` : "")
  );
}

/** Registers the standalone /preview-files command; does not bind any shortcuts. */
export default function (pi: ExtensionAPI) {
  pi.registerCommand("preview-files", {
    description:
      "Preview files from the latest exchange (optional: bat or cat)",
    async handler(args, ctx) {
      if (ctx.mode !== "tui") {
        ctx.ui.notify(
          "/preview-files requires Pi's interactive TUI.",
          "warning",
        );
        return;
      }
      const settings = pi.getSettings();
      const config: unknown =
        "pi-file-preview" in settings ? settings["pi-file-preview"] : undefined;
      const options =
        config && typeof config === "object" && !Array.isArray(config)
          ? (config as Record<string, unknown>)
          : {};
      const batTheme =
        typeof options.batTheme === "string"
          ? options.batTheme.trim()
          : undefined;
      const viewer = args.trim() || options.viewer || "bat";
      if (viewer !== "bat" && viewer !== "cat") {
        ctx.ui.notify(
          "Choose bat or cat in /preview-files [bat|cat] or pi-file-preview.viewer.",
          "warning",
        );
        return;
      }
      const files = await findFiles(ctx.sessionManager.getBranch(), ctx.cwd);
      if (!files.length) {
        ctx.ui.notify(
          "No existing files found in the latest exchange.",
          "info",
        );
        return;
      }

      await ctx.ui.custom<void>(
        (tui, theme, keys, done) => {
          let selected = 0;
          let first = 0;
          let screen: Screen = { kind: "list" };
          let search: Search | undefined;
          let editing:
            | { input: Input; previous?: Search; top: number; left: number }
            | undefined;
          let focused = false;
          let previewWidth = 0;
          const height = () =>
            Math.max(1, Math.floor(tui.terminal.rows * 0.8) - 4);
          const clamp = (value: number, max: number) =>
            Math.max(0, Math.min(value, max));
          let visible: { gutterWidth: number; lines: string[] } | undefined;
          let selection:
            { anchor: Point; focus: Point; dragging: boolean } | undefined;
          const scroll = (delta: number): boolean => {
            if (!delta) return false;
            if (screen.kind === "list") {
              const next = clamp(selected + delta, files.length - 1);
              if (next === selected) return false;
              selected = next;
            } else if (screen.kind === "preview") {
              const next = clamp(screen.top + delta, screen.data.lines.length - height());
              if (next === screen.top) return false;
              screen.top = next;
              selection = undefined;
            } else return false;
            return true;
          };
          const pointAt = (
            event: TuiMouseEvent,
            frame: NonNullable<typeof visible>,
          ): Point => {
            const row = clamp(event.y - 2, frame.lines.length - 1);
            const width = visibleWidth(frame.lines[row]);
            const col =
              event.y < 2
                ? 0
                : event.y >= frame.lines.length + 2
                  ? width
                  : clamp(event.x - 1 - frame.gutterWidth, width);
            return { row, col };
          };
          const rangeAt = (row: number, width: number) => {
            if (!selection) return;
            let { anchor, focus } = selection;
            if (
              anchor.row > focus.row ||
              (anchor.row === focus.row && anchor.col > focus.col)
            ) {
              [anchor, focus] = [focus, anchor];
            }
            if (row < anchor.row || row > focus.row) return;
            return {
              start: row === anchor.row ? anchor.col : 0,
              end: row === focus.row ? focus.col : width,
            };
          };
          const copySelection = () => {
            if (!visible || !selection) return;
            const chunks: string[] = [];
            visible.lines.forEach((line, row) => {
              const range = rangeAt(row, visibleWidth(line));
              if (range)
                chunks.push(
                  stripTerminalSequences(
                    sliceByColumn(
                      line,
                      range.start,
                      range.end - range.start,
                      true,
                    ),
                  ),
                );
            });
            const text = chunks.join("\n");
            if (text)
              void copyToClipboard(text).catch(() =>
                ctx.ui.notify("Could not copy preview selection.", "warning"),
              );
          };
          const revealMatch = (preview: PreviewScreen) => {
            const match = search?.matches[search.current];
            if (!match || !preview.plainLines) return;
            if (
              match.row < preview.top ||
              match.row >= preview.top + height()
            ) {
              preview.top = clamp(
                match.row - Math.floor(height() / 3),
                preview.data.lines.length - height(),
              );
            }
            const { start, end } = matchColumns(
              preview.plainLines[match.row],
              match,
              visibleWidth,
            );
            if (start < preview.left || end > preview.left + previewWidth)
              preview.left = start;
          };
          const paintMatches = (
            clipped: string,
            plain: string,
            row: number,
            left: number,
            width: number,
            { matches, current }: Search,
          ) => {
            const spans = visibleHighlights(
              plain, matches, current, row, left, width, visibleWidth,
            );
            if (!spans.length) return clipped;
            // Clipping can carry bat's off-screen styles along. A full reset supersedes earlier ones.
            const prefix = /^(?:\x1b\[[\d;:]*m)*/.exec(clipped)?.[0] ?? "";
            const source = clipped.slice(Math.max(0, prefix.lastIndexOf("\x1b[0m")));
            const slice = (start: number, end: number) =>
              sliceByColumn(source, start, end - start, true);
            let result = "";
            let cursor = 0;
            for (const { start, end, current } of spans) {
              if (start > cursor) result += slice(cursor, start);
              const text = stripTerminalSequences(slice(start, end));
              const highlight = theme.bg(
                "searchMatchBg",
                theme.fg("searchMatchText", text),
              );
              result += current
                ? theme.bold(theme.inverse(highlight))
                : theme.underline(highlight);
              cursor = end;
            }
            return result + slice(cursor, width);
          };
          const open = async (file: FileReference) => {
            const pending: Screen = {
              kind: "loading",
              controller: new AbortController(),
            };
            screen = pending;
            tui.requestRender();
            try {
              const data = await readPreview(
                file.path,
                viewer,
                pending.controller.signal,
                batTheme,
              );
              if (screen !== pending) return;
              const target = Math.min(
                (file.line ?? 1) - 1,
                data.lines.length - 1,
              );
              screen = {
                kind: "preview",
                data,
                top: Math.max(0, target - Math.floor(height() / 3)),
                left: 0,
                target,
              };
            } catch (error) {
              if (screen !== pending) return;
              screen = {
                kind: "error",
                message: replaceControlCharacters(
                  error instanceof Error ? error.message : String(error),
                ),
              };
            }
            tui.requestRender();
          };
          return {
            get focused() {
              return focused;
            },
            set focused(value: boolean) {
              focused = value;
              if (editing) editing.input.focused = value;
            },
            render(width) {
              visible = undefined;
              const file = files[selected];
              const rows = height();
              let title: string;
              let footer: string;
              let body: string[];
              if (screen.kind === "list") {
                title = `Files in latest exchange · ${selected + 1}/${files.length}`;
                footer =
                  "↑↓ / j k  ·  Ctrl+U/D half-page  ·  Enter preview  ·  Esc close";
                first = Math.max(
                  0,
                  selected - rows + 1,
                  Math.min(first, selected),
                );
                body = files.slice(first, first + rows).map((item, i) => {
                  const current = first + i === selected;
                  const text = `${current ? "› " : "  "}${label(item)}${item.edited ? " (edited)" : ""}`;
                  return current ? theme.fg("accent", text) : text;
                });
              } else {
                title = label(file);
                footer = "Esc close";
                if (screen.kind === "preview") {
                  const { data, left, target, plainLines } = screen;
                  const top = (screen.top = clamp(
                    screen.top,
                    data.lines.length - rows,
                  ));
                  title += ` · ${data.viewer} · ${top + 1}–${Math.min(top + rows, data.lines.length)}/${data.lines.length}`;
                  const status = search
                    ? search.matches.length
                      ? `${search.current + 1}/${search.matches.length}`
                      : "No matches"
                    : "";
                  footer = status
                    ? `${status}  ·  / search  ·  n/N next/prev  ·  Esc close`
                    : "/ search  ·  j/k line  ·  Ctrl+U/D half-page  ·  ←→ pan  ·  Esc close";
                  if (editing && width >= 3) {
                    const suffix =
                      width - 2 >= visibleWidth(status) + 12 && status
                        ? `  ${theme.fg("dim", status)}`
                        : "";
                    footer =
                      editing.input.render(
                        width - 2 - visibleWidth(suffix),
                      )[0] + suffix;
                  }
                  const digits = String(data.lines.length).length;
                  const gutterWidth = digits + 2;
                  const textWidth = Math.max(0, width - 2 - gutterWidth);
                  previewWidth = textWidth;
                  const lines = data.lines
                    .slice(top, top + rows)
                    .map((line) =>
                      textWidth
                        ? sliceByColumn(line, left, textWidth, true)
                        : "",
                    );
                  if (textWidth && tui.terminal.rows >= 5)
                    visible = { gutterWidth, lines };
                  body = lines.map((line, i) => {
                    const index = top + i;
                    const marked = !!file.line && index === target;
                    const gutter = `${marked ? "›" : " "}${String(index + 1).padStart(digits)} `;
                    if (textWidth && search?.matches.length && plainLines) {
                      line = paintMatches(
                        line,
                        plainLines[index],
                        index,
                        left,
                        textWidth,
                        search,
                      );
                    }
                    const range = rangeAt(i, visibleWidth(line));
                    if (range && range.start < range.end) {
                      const { start, end } = range;
                      line =
                        (start ? sliceByColumn(line, 0, start, true) : "") +
                        `\x1b[0;7m${stripTerminalSequences(sliceByColumn(line, start, end - start, true))}\x1b[0m` +
                        (end < textWidth
                          ? sliceByColumn(line, end, textWidth - end, true)
                          : "");
                    }
                    return theme.fg(marked ? "accent" : "dim", gutter) + line;
                  });
                } else {
                  body = [
                    screen.kind === "loading"
                      ? "Loading…"
                      : theme.fg("error", screen.message),
                  ];
                }
              }
              if (width < 3 || tui.terminal.rows < 5)
                return [truncateToWidth(title, width, "")];
              const frame = (s: string) => theme.fg("border", s);
              const row = (s: string) =>
                `${frame("│")}${truncateToWidth(s, width - 2, "…", true)}${frame("│")}`;
              const bar = "─".repeat(width - 2);
              return [
                frame(`╭${bar}╮`),
                row(theme.fg("accent", title)),
                ...body.map(row),
                row(editing ? footer : theme.fg("dim", footer)),
                frame(`╰${bar}╯`),
              ];
            },
            handleMouse(event: TuiMouseEvent) {
              if (event.type === "wheel")
                return { handled: true, render: scroll(event.wheelDelta ?? 0) };
              if (event.type === "press" && event.button === "left") {
                selection = undefined;
                const frame = visible;
                if (
                  frame &&
                  event.y >= 2 &&
                  event.y < frame.lines.length + 2 &&
                  event.x > frame.gutterWidth &&
                  event.x < event.width - 1
                ) {
                  const point = pointAt(event, frame);
                  selection = { anchor: point, focus: point, dragging: true };
                }
                // Own drags starting anywhere in the popup so Pi cannot select behind it.
                return { capture: true };
              }
              if (
                selection?.dragging &&
                visible &&
                (event.type === "drag" || event.type === "release")
              ) {
                selection.focus = pointAt(event, visible);
                if (event.type === "release") {
                  selection.dragging = false;
                  if (settings.fullscreenCopyOnSelect !== false)
                    copySelection();
                }
                return { handled: true, render: true };
              }
              return { handled: true, render: false };
            },
            handleInput(data) {
              if (screen.kind === "preview") {
                if (editing) {
                  if (keys.matches(data, "tui.select.cancel")) {
                    screen.top = editing.top;
                    screen.left = editing.left;
                    search = editing.previous;
                    editing = undefined;
                    selection = undefined;
                  } else if (keys.matches(data, "tui.select.confirm")) {
                    editing = undefined;
                  } else {
                    const before = editing.input.getValue();
                    editing.input.handleInput(data);
                    const query = editing.input.getValue();
                    if (query !== before) {
                      selection = undefined;
                      screen.top = editing.top;
                      screen.left = editing.left;
                      if (query) {
                        screen.plainLines ??= screen.data.lines.map(
                          stripTerminalSequences,
                        );
                        const matches = findMatches(screen.plainLines, query);
                        const index = lowerBound(matches, screen.top);
                        search = {
                          matches,
                          current: index < matches.length ? index : 0,
                        };
                        revealMatch(screen);
                      } else search = undefined;
                    }
                  }
                  tui.requestRender();
                  return;
                }
                if (matchesKey(data, "/")) {
                  const input = new Input({
                    prompt: "/ ",
                    placeholder: "Search file",
                    placeholderStyle: (text) => theme.fg("dim", text),
                  });
                  input.focused = focused;
                  editing = {
                    input,
                    previous: search,
                    top: screen.top,
                    left: screen.left,
                  };
                  search = undefined;
                  tui.requestRender();
                  return;
                }
                const backwards = matchesKey(data, "shift+n");
                if (backwards || matchesKey(data, "n")) {
                  if (search?.matches.length) {
                    const count = search.matches.length;
                    search.current =
                      (search.current + count + (backwards ? -1 : 1)) % count;
                    selection = undefined;
                    revealMatch(screen);
                    tui.requestRender();
                  }
                  return;
                }
              }
              if (
                screen.kind === "preview" &&
                keys.matches(data, "app.message.copy")
              ) {
                copySelection();
                return;
              }
              if (keys.matches(data, "tui.select.cancel")) return done();
              if (screen.kind === "list" || screen.kind === "preview") {
                if (
                  screen.kind === "list" &&
                  keys.matches(data, "tui.select.confirm")
                ) {
                  void open(files[selected]);
                  return;
                }
                const char = decodePrintableKey(data) ?? data;
                let delta: number;
                if (matchesKey(data, "ctrl+u"))
                  delta = -Math.max(1, Math.floor(height() / 2));
                else if (matchesKey(data, "ctrl+d"))
                  delta = Math.max(1, Math.floor(height() / 2));
                else if (
                  matchesKey(data, "k") ||
                  char === "л" ||
                  keys.matches(data, "tui.select.up")
                )
                  delta = -1;
                else if (
                  matchesKey(data, "j") ||
                  char === "о" ||
                  keys.matches(data, "tui.select.down")
                )
                  delta = 1;
                else if (keys.matches(data, "tui.select.pageUp"))
                  delta = -height();
                else if (keys.matches(data, "tui.select.pageDown"))
                  delta = height();
                else if (matchesKey(data, "home")) delta = -Infinity;
                else if (matchesKey(data, "end")) delta = Infinity;
                else if (
                  screen.kind === "preview" &&
                  (matchesKey(data, "left") || matchesKey(data, "right"))
                ) {
                  selection = undefined;
                  screen.left = Math.max(
                    0,
                    screen.left + (matchesKey(data, "left") ? -8 : 8),
                  );
                  tui.requestRender();
                  return;
                } else return;
                if (scroll(delta)) tui.requestRender();
              }
            },
            invalidate() {
              editing?.input.invalidate();
            },
            dispose() {
              if (screen.kind === "loading") screen.controller.abort();
              screen = { kind: "list" };
            },
          };
        },
        {
          overlay: true,
          overlayOptions: { width: "90%", anchor: "center" },
          blocked: { kind: "question", message: "Browsing files" },
        },
      );
    },
  });
}
